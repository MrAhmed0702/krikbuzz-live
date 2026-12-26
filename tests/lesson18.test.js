import { afterEach, expect, test, vi } from "vitest";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createMatch, applyMatchDelivery } from "../server/src/cricket/match.js";
import { generateDelivery } from "../server/src/cricket/generator.js";
import { recapFacts, scorebookRecap, summarize } from "../server/src/recap.js";
import { saveCard, readCard } from "../client/src/offline.js";

function play(match, ...rolls) {
  return rolls.reduce((state, roll) => applyMatchDelivery(state, generateDelivery(state, () => roll)), match);
}
const chase = play(createMatch(1), 0.4, 0, 0.75, 0, 0.4, 0.93, 0.6);
const facts = recapFacts(chase, 1);
const ai = response => ({ run: vi.fn(async () => ({ response })) });

test("the closing card retains runs, extras, top scorer and the target", () => {
  expect(facts.seq).toBe(7);
  expect(facts.headline).toContain("9/0 after 1.0 overs. Mumbai need 10");
  expect(facts.highlights[0]).toContain("Mira Desai (5)");
  expect(facts.highlights[2]).toContain("1 of 9");
  expect(scorebookRecap(facts).highlights).toHaveLength(3);
  expect(() => recapFacts(chase, 2)).toThrow();
  expect(() => recapFacts(createMatch(), 1)).toThrow();
});

test("winning chase can finish on an extra and zero batting runs have no leader", () => {
  const second = play(createMatch(1), 0, 0, 0, 0, 0, 0);
  const won = play(second, 0.93);
  const recap = recapFacts(won, 2);
  expect(recap.headline).toContain("1/0 after 0.0 overs. Mumbai won.");
  expect(recap.highlights[0]).toBe("No runs off the bat");
  expect(recap.highlights[4]).toContain("No legal deliveries");
});

test("AI may select and order three facts without inventing text", async () => {
  const recap = await summarize(facts, ai("3, 1, 4"));
  expect(recap.mode).toBe("workers-ai");
  expect(recap.highlights).toEqual([2,0,3].map(i => facts.highlights[i]));
  expect(recap.headline).toBe(facts.headline);
});

test.each(["1,1,3", "1,2,9", "0,1,2", "2,3", "1,2,3,4", "1,2,3 scored 999", ""])(
  "recap rejects unverified selection %j", async text => {
    await expect(summarize(facts, ai(text))).rejects.toThrow();
  },
);

afterEach(() => vi.unstubAllGlobals());

test("only public batting and score fields make the offline round trip", () => {
  let raw;
  vi.stubGlobal("localStorage", { setItem: (_, value) => { raw = value; }, getItem: () => raw });
  const input = structuredClone(chase);
  input.token = input.batting.email = input.firstInningsScore.chat = "secret";
  input.recent = [{ leaderboard: ["secret"] }];
  expect(saveCard(input)).toBe(true);
  expect(raw).not.toContain("secret");
  const saved = readCard().match;
  expect(saved.score).toEqual(chase.score);
  expect(saved.firstInningsScore).toEqual(chase.firstInningsScore);
  for (const name of ["batting", "firstInningsBatting"]) {
    const { batters, teamName, strikerIndex, extras } = chase[name];
    expect(saved[name]).toEqual({ batters, teamName, strikerIndex, extras });
  }
  expect(saved.cycle).toBe(chase.cycle);
  expect(saved.phase).toBe("SECOND_INNINGS");
  expect(saveCard(createMatch())).toBe(true);
  expect(readCard().match.firstInningsBatting).toBeNull();
});

test("corrupt or unavailable storage cannot take down live play", () => {
  for (const text of ["{", "null", '{"savedAt":1}', '{"savedAt":2,"match":{}}']) {
    vi.stubGlobal("localStorage", { getItem: () => text });
    expect(readCard()).toBeNull();
  }
  const fail = () => { throw Error("blocked"); };
  vi.stubGlobal("localStorage", { getItem: fail, setItem: fail });
  expect(saveCard(chase)).toBe(false);
  expect(readCard()).toBeNull();
});

function worker() {
  const handlers = {};
  const self = {
    addEventListener: (name, fn) => { handlers[name] = fn; },
    location: { origin: "https://demo.test" }, clients: { claim: vi.fn() },
  };
  const caches = {
    keys: async () => ["other-app", "krikbuzz-shell-old", "krikbuzz-shell-new"],
    delete: vi.fn(), open: async () => ({ match: async path => "cached " + path }),
  };
  runInNewContext(readFileSync("client/src/sw.js","utf8"), {
    self, caches, URL, shell: { version: "new", files: ["/","/assets/site.js"] },
  });
  return { handlers, caches, self };
}

test("the service worker ignores APIs, sockets, cross-origin URLs, private requests and writes", async () => {
  const { handlers } = worker();
  function route(path, options) {
    let result = null;
    handlers.fetch({ request: new Request(new URL(path, "https://demo.test"), options),
      respondWith: promise => { result = promise; } });
    return result;
  }
  for (const path of ["/api/auth/me", "/api/matches", "/ws", "/api/matches/demo/chat", "https://other.test/"])
    expect(route(path)).toBeNull();
  expect(route("/", { method:"POST" })).toBeNull();
  expect(route("/", { headers:{ Authorization:"Bearer x" } })).toBeNull();
  expect(await route("/?source=home")).toBe("cached /");
  expect(await route("/assets/site.js")).toBe("cached /assets/site.js");
});

test("activation retires only old Krikbuzz shell caches", async () => {
  const { handlers, caches, self } = worker();
  let job;
  handlers.activate({ waitUntil: task => { job = task; } });
  await job;
  expect(caches.delete).toHaveBeenCalledExactlyOnceWith("krikbuzz-shell-old");
  expect(self.clients.claim).toHaveBeenCalledOnce();
});

test("both hibernating socket handlers acknowledge peer closure", async () => {
  const { MatchCoordinator, ChatRoom } = await import("../server/src/index.js");
  for (const handler of [MatchCoordinator, ChatRoom]) {
    const close = vi.fn();
    handler.prototype.webSocketClose({ close });
    expect(close).toHaveBeenCalledExactlyOnceWith(1000, "Closed");
  }
});
