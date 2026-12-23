import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { applyMatchDelivery, startNextCycle } from "../server/src/cricket/match.js";
import { getScoreboard } from "../server/src/cricket/scoring.js";

const base = new URL(process.argv[2] ?? "http://localhost:5173");
const seconds = Number(process.argv[3] ?? 12);
assert(Number.isInteger(seconds) && seconds >= 6 && seconds <= 3600, "Use 6–3600 seconds");

async function get(path) {
  const res = await fetch(new URL(path, base), { signal: AbortSignal.timeout(30000) });
  assert.equal(res.status, 200, path + " returned " + res.status);
  return res.json();
}

async function snapshot() {
  const { matches } = await get("/api/matches");
  const current = matches.find(match => match.id === "demo");
  const { id, scoreboard, lastSeq, result, target, recent, ...match } = current;
  assert.equal(lastSeq, match.score.lastSeq);
  assert.deepEqual(scoreboard, getScoreboard(match.score));
  return match;
}

const before = await snapshot();
const since = before.score.lastSeq;
console.log("Saved sequence", since, "— no requests for", seconds, "seconds");
await wait(seconds * 1000);
const after = await snapshot();
const through = after.score.lastSeq;
assert(through > since, "No deliveries during the pause");
const { balls } = await get("/api/matches/demo/balls?since=" + since);
let replay = before;
let previousTime;
let maxGapMs = 0;
for (const ball of balls) {
  if (ball.seq > through) break; // A new event may arrive between the two requests.
  assert.equal(ball.type, "ball");
  if (replay.phase === "COMPLETE") replay = startNextCycle(replay);
  replay = applyMatchDelivery(replay, ball);
  if (previousTime !== undefined) maxGapMs = Math.max(maxGapMs, ball.timestamp - previousTime);
  previousTime = ball.timestamp;
}
assert.deepEqual(replay, after);
console.log("Replay matched", { since, through, count: through - since, maxGapMs });
if (through - since < Math.floor(seconds / 3) || maxGapMs > 3000) {
  console.error("Check cadence. Too few balls or a gap over 3 seconds.");
  process.exitCode = 1;
}
