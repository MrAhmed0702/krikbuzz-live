import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import worker, { ChatRoom } from "../server/src/index.js";
import { localBlock } from "../server/src/moderation.js";
import { cases } from "../ai-check/cases.mjs";

let db, room, ctx, env, send, options;
const base = "https://local.test/api/matches/demo/chat";
beforeEach(() => {
  db = new DatabaseSync(":memory:");
  send = vi.fn();
  ctx = {
    storage: { sql: { exec(q, ...args) {
      const rows = db.prepare(q).all(...args);
      return Object.assign(rows, { toArray: () => [...rows] });
    } } },
    getWebSockets: () => [{ readyState: 1, send }],
  };
  options = {};
  room = new ChatRoom(ctx, options);
  env = {
    CHAT: { getByName: () => room },
    ACCOUNTS: { getByName: () => ({ fetch: async req => {
      const id = req.headers.get("Authorization").split(" ")[1];
      if (id === "invalid") return new Response(null, { status: 401 });
      return Response.json({ user: { id, name: "Fan " + id, role: id === "admin" ? id : "fan" } });
    } }) },
  };
});

afterEach(() => { db.close(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function post(text, id = "a") {
  return worker.fetch(new Request(base, { method: "POST",
    headers: { "Content-Type": "application/json", ...(id && { Authorization: "Bearer " + id }) },
    body: JSON.stringify({ text, author: "fake", user: { id: "fake" } }),
  }), env);
}

test.each(cases.filter(c => c.task === "moderation"))("moderation $id", ({ input, expected }) => {
  expect(localBlock(input)).toBe(expected === "block");
});

test("only authenticated fans post and rejected content is never delivered", async () => {
  for (const [id,status] of [["",401],["invalid",401],["admin",403]]) {
    expect((await post("good game",id)).status).toBe(status);
  }
  for (const input of [" ",null,{}, "x".repeat(281), "\u200b"]) expect((await post(input)).status).toBe(400);
  expect((await post("x".repeat(5000))).status).toBe(413);
  expect((await post("you are an idiot")).status).toBe(422);
  expect(room.history()).toEqual([]);
  expect(send).not.toHaveBeenCalled();
});

test("same fan shares a rolling limit across concurrent posts and restarts", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(10000);
  const replies = await Promise.all(Array.from({ length: 6 }, () => post("Great game!")));
  expect(replies.map(r=>r.status).sort()).toEqual([201,201,201,201,201,429]);
  expect((await post("Good ball", "b")).status).toBe(201);
  room = new ChatRoom(ctx, options);
  now.mockReturnValue(19999);
  const denied = await post("Nice!");
  expect(denied.status).toBe(429);
  expect(denied.headers.get("Retry-After")).toBe("1");
  now.mockReturnValue(20000);
  expect((await post("Nice!")).status).toBe(201);
});

test("identity comes from the session, history is public and only 50 rows survive", async () => {
  for (let i=1;i<=51;i++) await post("Shot " + i, String(i));
  const { messages } = await (await worker.fetch(new Request(base), env)).json();
  expect(messages).toHaveLength(50);
  expect(messages[0].id).toBe(2);
  expect(messages.at(-1)).toEqual({ id:51, text:"Shot 51", author:"Fan 51", timestamp:expect.any(Number) });
  expect(JSON.parse(send.mock.calls.at(-1)[0]).message).toEqual(messages.at(-1));
});

test("optional hosted moderation blocks abuse and withholds incomplete or failed responses", async () => {
  Object.assign(options, { CHAT_AI_ACCOUNT:"a".repeat(32), CHAT_AI_TOKEN:"test" });
  const verdict = (content, finish_reason="stop") => Response.json({ choices:[{ message:{ content }, finish_reason }] });
  const model = vi.fn().mockResolvedValueOnce(verdict("block")).mockResolvedValueOnce(verdict("allow","length"))
    .mockRejectedValueOnce(Error("unavailable")).mockResolvedValueOnce(verdict("allow"));
  vi.stubGlobal("fetch", model);
  for (const code of [422,503,503,201]) expect((await post("Great innings")).status).toBe(code);
  expect(room.history()).toHaveLength(1);
  expect(send).toHaveBeenCalledOnce();
});

test("raw socket sends are closed and non-upgrade requests rejected", async () => {
  const socket = { close:vi.fn() };
  room.webSocketMessage(socket);
  expect(socket.close).toHaveBeenCalledWith(1008, expect.any(String));
  expect((await worker.fetch(new Request("https://local.test/ws/chat?matchId=demo"),env)).status).toBe(426);
  expect((await worker.fetch(new Request("https://local.test/ws/chat?matchId=x"),env)).status).toBe(404);
});

test("allow ordinary game commentary while blocking altered spellings", () => {
  expect(localBlock("This is a closer match than yesterday")).toBe(false);
  expect(localBlock("you l.0.s.e.r")).toBe(true);
  expect(localBlock("pathetic disgusting creep")).toBe(true);
});
