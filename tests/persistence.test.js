import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import worker, { MatchCoordinator } from "../server/src/index.js";

// Real SQLite, with the Worker namespace, alarm clock and transaction API simulated.
let db, storage, coordinator, due, clock, random;
beforeEach(() => {
  db = new DatabaseSync(":memory:");
  due = null;
  clock = vi.spyOn(Date, "now").mockReturnValue(1000);
  random = vi.spyOn(Math, "random").mockReturnValue(0);
  storage = {
    sql: {
      exec(query, ...values) {
        const rows = db.prepare(query).all(...values);
        return Object.assign(rows, { toArray: () => rows });
      },
    },
    deleteAlarm: async () => { due = null; },
    getAlarm: async () => due,
    setAlarm: async (time) => { due = time; },
    async transaction(run) {
      const previous = due;
      db.exec("BEGIN");
      try {
        await run();
        db.exec("COMMIT");
      } catch (error) {
        db.exec("ROLLBACK");
        due = previous;
        throw error;
      }
    },
  };
  coordinator = new MatchCoordinator({ storage, getWebSockets: () => [] });
});

afterEach(() => {
  vi.restoreAllMocks();
  db.close();
});

function request(path, method = "GET") {
  const env = { MATCHES: { getByName: id => id === "demo" ? coordinator : null } };
  return worker.fetch(new Request("https://local.test/api/matches" + path, { method }), env);
}

async function snapshot() {
  const response = await request("");
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  return (await response.json()).matches[0];
}

async function history(since) {
  const response = await request("/demo/balls?since=" + since);
  expect(response.status).toBe(200);
  return (await response.json()).balls;
}

async function tick(roll = 0) {
  clock.mockReturnValue(due);
  random.mockReturnValue(roll);
  due = null;
  await coordinator.alarm();
}

test("first read schedules once, later readers cannot move the clock", async () => {
  expect(await snapshot()).toMatchObject({ id: "demo", lastSeq: 0 });
  expect(due).toBe(3800);
  clock.mockReturnValue(2000);
  expect(await history(0)).toEqual([]);
  expect(due).toBe(3800);
});

test.each(["", "-1", "1.5", "1e3", "4&since=6", "9007199254740992"])(
  "rejects cursor %s before starting the simulator", async value => {
    expect((await request("/demo/balls?since=" + value)).status).toBe(400);
    expect(due).toBeNull();
  },
);

test("unknown matches and writes cannot start a simulator", async () => {
  expect((await request("/other/balls")).status).toBe(404);
  expect((await request("/demo/balls", "POST")).status).toBe(405);
  expect((await request("/demo/simulate", "POST")).status).toBe(401);
  expect(due).toBeNull();
});

test("restart recovers the seven-event example with the correct batting card", async () => {
  await snapshot();
  for (const roll of [0.4, 0, 0.75, 0, 0.4, 0.93, 0.6]) await tick(roll);
  const before = await snapshot();
  expect(before.scoreboard).toEqual({ score: "9/0", overs: "1.0", runRate: "9.00" });
  random.mockImplementation(() => { throw new Error("Never reroll history"); });
  coordinator = new MatchCoordinator({ storage, getWebSockets: () => [] });
  expect(await snapshot()).toEqual(before);
  const balls = await history(5);
  expect(balls.map(b => b.seq)).toEqual([6, 7]);
  expect(balls[0]).toMatchObject({ type: "ball", deliveryType: "wide", score: { legalBalls: 5 } });
  expect(balls[1].score).toEqual(before.score);
  expect(await history(7)).toEqual([]);
  expect(await history(99)).toEqual([]);
});

test("a duplicate early alarm after restart cannot score twice", async () => {
  await snapshot();
  await tick();
  const scheduled = due;
  coordinator = new MatchCoordinator({ storage, getWebSockets: () => [] });
  await coordinator.alarm();
  expect(due).toBe(scheduled);
  expect(await history(0)).toHaveLength(1);
});

test("a scheduling failure rolls back the event and leaves memory unchanged", async () => {
  const initial = await snapshot();
  vi.spyOn(storage, "setAlarm").mockRejectedValueOnce(new Error("alarm failed"));
  await expect(tick()).rejects.toThrow("alarm failed");
  expect(await snapshot()).toEqual(initial);
  expect(await history(0)).toEqual([]);
  await tick();
  expect((await snapshot()).lastSeq).toBe(1);
});

test("last first-innings delivery keeps its own score as the chase starts", async () => {
  await snapshot();
  for (let i = 0; i < 30; i++) await tick(0.4);
  const [last] = await history(29);
  const chase = await snapshot();
  expect(last.score).toEqual(chase.firstInningsScore);
  expect(chase.score.totalRuns).toBe(0);
  expect(chase.target).toBe(31);
  coordinator = new MatchCoordinator({ storage, getWebSockets: () => [] });
  expect(await snapshot()).toEqual(chase);
});

test("history crosses cycles and stream chunks, stopping at the captured sequence", async () => {
  await snapshot();
  for (let i = 0; i < 130; i++) await tick();
  const response = await request("/demo/balls");
  await tick();
  const { balls } = await response.json();
  expect(balls.map(b => b.seq)).toEqual(Array.from({ length: 130 }, (_, i) => i + 1));
  expect(balls[60]).toMatchObject({ cycle: 2, seq: 61, innings: 1 });
  const current = await snapshot();
  expect(current).toMatchObject({ cycle: 3, lastSeq: 131 });
  coordinator = new MatchCoordinator({ storage, getWebSockets: () => [] });
  expect(await snapshot()).toEqual(current);
  expect((await history(130))[0].seq).toBe(131);
});

test("one broken viewer cannot block a committed ball and rollback sends nothing", async () => {
  const broken = { readyState: 1, send() { throw new Error("gone"); }, close: vi.fn() };
  const healthy = { readyState: 1, send: vi.fn() };
  coordinator = new MatchCoordinator({ storage, getWebSockets: () => [broken, healthy] });
  await snapshot();
  vi.spyOn(storage, "setAlarm").mockRejectedValueOnce(new Error("alarm failed"));
  await expect(tick()).rejects.toThrow("alarm failed");
  expect(healthy.send).not.toHaveBeenCalled();
  await tick();
  expect(broken.close).toHaveBeenCalledOnce();
  expect(healthy.send).toHaveBeenCalledExactlyOnceWith(JSON.stringify((await history(0))[0]));
});

test("invalid socket requests never start the clock", async () => {
  async function status(query, headers = { Upgrade: "websocket" }) {
    const req = new Request("https://local.test/ws?" + query, { headers });
    return (await worker.fetch(req, {})).status;
  }
  expect(await status("matchId=demo", {})).toBe(426);
  expect(await status("matchId=other")).toBe(404);
  expect(await status("matchId=demo&since=-1")).toBe(400);
  expect(await status("matchId=demo&since=1&since=2")).toBe(400);
  expect(due).toBeNull();
});

test("a manual delivery reschedules the clock and the previous alarm cannot duplicate it", async () => {
  await snapshot();
  const oldDue = due;
  clock.mockReturnValue(2400);
  const res = await coordinator.fetch(new Request("https://local.test/api/matches/demo/simulate", { method: "POST" }));
  const { ball } = await res.json();
  expect(ball.seq).toBe(1);
  expect(due).toBe(5200);
  clock.mockReturnValue(oldDue);
  await coordinator.alarm();
  expect((await snapshot()).recent).toEqual([ball]);
  await tick();
  expect((await snapshot()).recent.map(b => b.seq)).toEqual([1, 2]);
});

test("a fresh timeline starts at the new cycle", async () => {
  await snapshot();
  for (let i = 0; i < 61; i++) await tick();
  expect((await snapshot()).recent.map(b => b.seq)).toEqual([61]);
});

function pick(bucket, id = "fan", over = 1) {
  return coordinator.fetch(new Request("https://local.test/api/matches/demo/predictions", {
    method: "POST", body: JSON.stringify({ user: { id, name: id, role: "fan" }, pick: { innings: 1, over, bucket } }),
  }));
}
async function standings() {
  return (await coordinator.fetch(new Request("https://local.test/api/matches/demo/leaderboard"))).json();
}

test("first wide locks the over, extras count, and standings survive a restart", async () => {
  await snapshot();
  expect((await pick("6-10")).status).toBe(201);
  expect((await pick("11+")).status).toBe(409);
  expect((await pick("0-5","second")).status).toBe(201);
  await tick(0.93);
  expect((await pick("6-10","late")).status).toBe(409);
  for (let i=0;i<6;i++) await tick(0.4);
  const board = await standings();
  expect(board.leaderboard.map(x=>x.points)).toEqual([10,3]);
  expect(board.leaderboard.map(x=>x.correct)).toEqual([1,0]);
  expect((await history(6))[0].leaderboard).toEqual(board.leaderboard);
  coordinator = new MatchCoordinator({ storage, getWebSockets: () => [] });
  await coordinator.alarm();
  expect(await standings()).toEqual(board);
});

test("settlement rolls back together with a failed alarm write", async () => {
  await snapshot();
  await pick("0-5");
  for (let i=0;i<5;i++) await tick();
  vi.spyOn(storage,"setAlarm").mockRejectedValueOnce(new Error("failed"));
  await expect(tick()).rejects.toThrow("failed");
  expect((await standings()).leaderboard).toEqual([]);
  await coordinator.alarm();
  expect((await standings()).leaderboard[0].points).toBe(10);
});

test("reject invalid and distant picks and void a short chase", async () => {
  await snapshot();
  expect((await pick("bad")).status).toBe(400);
  expect((await pick("11+","fan",4)).status).toBe(409);
  for (let i=0;i<30;i++) await tick();
  expect(coordinator.picks.submit({id:"a",name:"A"},{innings:2,over:1,bucket:"0-5"},coordinator.match,coordinator.last)[0]).toBe(201);
  await tick(0.4);
  expect(db.prepare("SELECT state FROM picks").get().state).toBe("void");
  expect((await standings()).next).toBeNull();
});

async function control(action) {
  const response = await coordinator.fetch(new Request(
    "https://local.test/api/matches/demo/simulation/" + action, { method: "POST" }));
  return response.json();
}

test("pause survives reads, late alarms, a manual ball and restart", async () => {
  await snapshot();
  await control("pause");
  await control("pause");
  await coordinator.alarm();
  expect((await snapshot()).lastSeq).toBe(0);
  await coordinator.fetch(new Request("https://local.test/api/matches/demo/simulate", { method: "POST" }));
  coordinator = new MatchCoordinator({ storage, getWebSockets: () => [] });
  await coordinator.alarm();
  expect((await snapshot()).lastSeq).toBe(1);
  expect(await control("status")).toEqual({ mode: "Paused", seq: 1, nextAt: null });
  expect(due).toBeNull();
  clock.mockReturnValue(50000);
  await control("start");
  clock.mockReturnValue(51000);
  await control("start");
  coordinator = new MatchCoordinator({ storage, getWebSockets: () => [] });
  await coordinator.alarm();
  expect(due).toBe(52800);
  expect((await snapshot()).lastSeq).toBe(1);
  await tick();
  expect((await snapshot()).lastSeq).toBe(2);
});

test("anonymous clients cannot control the clock", async () => {
  for (const action of ["pause", "start", "status"])
    expect((await request("/demo/simulation/" + action, "POST")).status).toBe(401);
});

test("pending AI cannot hold a delivery, rewrite its replay or race an Ask snapshot", async () => {
  const work = [], frames = [], finish = [];
  const AI = { run: () => new Promise(resolve => finish.push(response => resolve({ response }))) };
  coordinator = new MatchCoordinator({
    storage, waitUntil: task => work.push(task),
    getWebSockets: tag => [{ readyState: 1, send: data => frames.push([tag, JSON.parse(data)]) }],
  }, { AI });
  await snapshot();
  await tick(0.4);
  expect(frames[0][1]).toMatchObject({ type: "ball", seq: 1, commentarySource: "scorebook" });
  const ask = coordinator.fetch(new Request("https://local/api/matches/demo/ask", {
    method: "POST", body: JSON.stringify({ id: "one", question: "score" }),
  }));
  await vi.waitFor(() => expect(finish.length).toBe(2));
  await tick(0);
  expect(frames[1][1].seq).toBe(2);
  finish[2]("No runs added.");
  await work[1];
  finish[1]("score");
  finish[0]("A single adds one.");
  await Promise.all(work);
  expect((await (await ask).json()).source.seq).toBe(1);
  expect(frames.slice(2).map(([tag,frame]) => [tag, frame.updates[0].seq])).toEqual([["commentary",2],["commentary",1]]);
  coordinator = new MatchCoordinator({ storage, getWebSockets: () => [] }, { AI });
  expect((await snapshot()).recent[0].commentary).toBe("A single adds one.");
  const enhanced = await (await request("/demo/balls?since=0&commentary=1")).json();
  expect(enhanced.balls[1].commentary).toBe("No runs added.");
  expect(await history(0)).toEqual(frames.slice(0,2).map(([,frame]) => frame));
});

test("Ask quota survives restart, is per user and expires at 60 seconds", async () => {
  const ask = id => coordinator.fetch(new Request("https://local/api/matches/demo/ask", {
    method: "POST", body: JSON.stringify({ id, question: "Who will win?" }),
  }));
  for (let i=0; i<10; i++) expect((await ask("a")).status).toBe(200);
  coordinator = new MatchCoordinator({ storage, getWebSockets: () => [] });
  expect((await ask("a")).status).toBe(429);
  expect((await ask("b")).status).toBe(200);
  clock.mockReturnValue(61000);
  expect((await ask("a")).status).toBe(200);
});

test("recap commits once, survives a restart and rolls back with the closing ball", async () => {
  await snapshot();
  const read = async () => (await (await request("/demo/recaps")).json()).recaps;
  for (let i=0; i<29; i++) await tick();
  expect(await read()).toEqual([]);
  vi.spyOn(storage, "setAlarm").mockRejectedValueOnce(new Error("alarm failed"));
  await expect(tick()).rejects.toThrow("alarm failed");
  expect(await read()).toEqual([]);
  await coordinator.fetch(new Request("https://local/api/matches/demo/simulate", { method: "POST" }));
  const rows = await read();
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ innings:1, seq:30, cycle:1, mode:"scorebook" });
  expect(rows[0].highlights).toHaveLength(3);
  coordinator = new MatchCoordinator({ storage, getWebSockets: () => [] });
  expect(await read()).toEqual(rows);
  expect((await request("/demo/recaps", "POST")).status).toBe(405);
});

test("inference after broadcast can finish late without replacing the next match recap", async () => {
  await snapshot();
  for (let i=0; i<29; i++) await tick();
  let resolve;
  const AI = { run: async (_, input) => input.messages[0].content.startsWith("Edit a cricket")
    ? new Promise(done => { resolve = done; }) : { response: "No runs added." } };
  const work = [], frames = [];
  coordinator = new MatchCoordinator({
    storage, waitUntil: task => work.push(task),
    getWebSockets: tag => [{ readyState:1, send: raw => frames.push([tag, JSON.parse(raw)]) }],
  }, { AI });
  await tick();
  expect(frames[0][1].type).toBe("ball");
  expect(frames[1][0]).toBe("recaps");
  expect(frames[1][1].recaps[0].mode).toBe("scorebook");
  const oldResult = resolve;
  coordinator = new MatchCoordinator({ storage, getWebSockets: () => [] });
  await tick(0.93);
  for (let i=0; i<30; i++) await tick();
  oldResult({ response:"3,2,1" });
  await Promise.all(work);
  expect(coordinator.recaps()).toMatchObject([
    { cycle:2, innings:1, seq:61, mode:"scorebook" },
    { cycle:1, innings:2, seq:31 },
  ]);
});

test("verified summary replaces only the recap and is sent to opted-in viewers", async () => {
  await snapshot();
  for (let i=0; i<29; i++) await tick();
  const frames = [], work = [];
  const AI = { run: async (_, input) => input.messages[0].content.startsWith("Edit a cricket")
    ? { response:"4,5,1" } : { response:"No runs added." } };
  coordinator = new MatchCoordinator({
    storage, waitUntil: task => work.push(task),
    getWebSockets: tag => [{ readyState:1, send: raw => frames.push([tag, JSON.parse(raw)]) }],
  }, { AI });
  await tick();
  await Promise.all(work);
  const updates = frames.filter(([tag]) => tag === "recaps").map(([, frame]) => frame.recaps[0]);
  expect(updates.map(r => r.mode)).toEqual(["scorebook", "workers-ai"]);
  expect(updates[1].highlights).toEqual(["Wickets lost · 0", "Run rate · 0.00", "No runs off the bat"]);
  expect(await history(29)).toEqual([frames[0][1]]);
  coordinator = new MatchCoordinator({ storage, getWebSockets: () => [] });
  expect(coordinator.recaps()).toEqual([updates[1]]);
});
