import { afterEach, expect, test, vi } from "vitest";
import { watchDemo } from "../client/src/feed.js";
import { createMatch } from "../server/src/cricket/match.js";
import { generateDelivery } from "../server/src/cricket/generator.js";

const snapshot = () => Response.json({ matches: [{ ...createMatch(), lastSeq: 0, recent: [] }] });
let watcher;

function start(online = true, fetch = vi.fn(async () => snapshot())) {
  const events = new EventTarget();
  const sockets = [], states = [], views = [];
  const network = { onLine: online };
  vi.stubGlobal("window", events);
  vi.stubGlobal("navigator", network);
  vi.stubGlobal("location", new URL("https://local.test/"));
  vi.stubGlobal("fetch", fetch);
  vi.stubGlobal("WebSocket", class {
    static OPEN = 1;
    readyState = 1;
    constructor(url) { this.url = url; sockets.push(this); }
    frame(data) { this.onmessage({ data: JSON.stringify(data) }); }
    close(code = 1000) {
      this.readyState = 3;
      this.onclose?.({ code });
    }
  });
  watcher = watchDemo(view => views.push(view), state => states.push(state));
  return {
    sockets, states, views, fetch,
    setOnline(value) {
      network.onLine = value;
      events.dispatchEvent(new Event(value ? "online" : "offline"));
    },
  };
}

afterEach(() => {
  watcher?.stop();
  vi.unstubAllGlobals();
});

test("starting offline waits for the network and stopping removes listeners", async () => {
  const app = start(false);
  expect(app.states).toEqual(["Offline"]);
  expect(app.fetch).not.toHaveBeenCalled();
  app.setOnline(true);
  await vi.waitFor(() => expect(app.sockets.length).toBe(1));
  watcher.stop();
  app.setOnline(false);
  app.setOnline(true);
  expect(app.fetch).toHaveBeenCalledTimes(1);
  expect(app.sockets[0].readyState).toBe(3);
});

test("reconnect uses the last applied cursor and ignores old socket callbacks", async () => {
  const app = start();
  await vi.waitFor(() => expect(app.sockets.length).toBe(1));
  const first = app.sockets[0];
  first.frame({ type: "ready", through: 0 });
  first.frame({ type: "ball", ...generateDelivery(createMatch(), () => 0.4) });
  app.setOnline(false);
  expect(app.states.at(-1)).toBe("Offline");
  expect(app.views.at(-1).match.score.totalRuns).toBe(1);
  app.setOnline(true);
  const second = app.sockets[1];
  expect(second.url.searchParams.get("since")).toBe("1");
  expect(second.url.searchParams.get("commentary")).toBe("1");
  second.frame({ type: "ready", through: 1 });
  first.onclose({ code: 4009 });
  expect(app.states.at(-1)).toBe("Live");
  expect(app.fetch).toHaveBeenCalledTimes(1);
});

test("a superseded snapshot cannot replace a newer connection", async () => {
  let resolve;
  const fetch = vi.fn().mockImplementationOnce(() => new Promise(done => { resolve = done; }))
    .mockImplementation(async () => snapshot());
  const app = start(true, fetch);
  watcher.reconnect();
  await vi.waitFor(() => expect(app.sockets.length).toBe(1));
  resolve(snapshot());
  await new Promise(done => setTimeout(done, 10));
  expect(app.sockets).toHaveLength(1);
  expect(app.views).toHaveLength(1);
});

test.each([503, 200])("HTTP %i with no usable snapshot allows a clean retry", async status => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ matches: [] }, { status }))
    .mockImplementation(async () => snapshot());
  const app = start(true, fetch);
  await vi.waitFor(() => expect(app.states.at(-1)).toBe("Reconnecting"));
  expect(app.views).toHaveLength(0);
  watcher.reconnect();
  await vi.waitFor(() => expect(app.sockets.length).toBe(1));
  app.sockets[0].frame({ type: "ready", through: 0 });
  expect(app.states.at(-1)).toBe("Live");
});
