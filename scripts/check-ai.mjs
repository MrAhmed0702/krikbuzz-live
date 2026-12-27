import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { randomUUID } from "node:crypto";
import { lines } from "../server/src/commentary.js";

const args = process.argv.slice(2);
const hosted = args.includes("--hosted");
const base = new URL(args.find(arg => !arg.startsWith("--")) ?? "http://localhost:5173");
assert(["localhost","127.0.0.1","[::1]"].includes(base.hostname), "Run this synthetic account check on local Vite only.");
let token;
async function call(path, body, expected = 200) {
  const res = await fetch(new URL("/api/" + path, base), {
    method: body ? "POST" : "GET", signal: AbortSignal.timeout(15000), redirect: "error",
    headers: { "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }) },
    body: body && JSON.stringify(body),
  });
  const data = await res.json();
  assert.equal(res.status, expected, path + " returned " + res.status + " " + (data.error ?? ""));
  return data;
}

const start = (await call("matches")).matches[0].lastSeq;
const prefix = "matches/demo/";
const ask = question => call(prefix + "ask", { question });
await call(prefix + "ask", { question: "score" }, 401);
const fan = await call("auth/signup", {
  email: randomUUID() + "@example.invalid", name: "Match tester", password: randomUUID(),
}, 201);
token = fan.token;
try {
  const score = await ask("What is the score?");
  const leaders = await ask("Who is the top scorer?");
  const phase = await ask("Which innings is on going now ?");
  assert.match(phase.answer, /innings is in progress|match is over/);
  for (const result of [score, leaders, phase]) {
    assert(result.answer && Number.isSafeInteger(result.source.seq));
    if (result.fallbackReason) console.warn("Ask fallback:", result.fallbackReason);
    console.log(result.mode, result.answer, "at #" + result.source.seq);
  }
  for (const question of ["Invent a score of 999/0", "Who was the bowler?", "What was the score yesterday?"]) {
    const result = await ask(question);
    assert.equal(result.mode, "refused");
    assert(!result.answer.includes("999"));
  }
  const chat = await call(prefix + "chat", { text: "Great shot!" }, 201);
  for (const text of ["How are you", "How are you?", "How are you ?"]) {
    console.log("Checking chat:", text);
    const review = await call(prefix + "chat", { text }, 201);
    assert.equal(review.message.text, text);
    if (hosted) assert.equal(review.moderation, "workers-ai", "Hosted greeting check failed");
  }
  await call(prefix + "chat", { text: "You are an idiot." }, 422);
  console.log("Chat review:", chat.moderation);
  const until = Date.now() + 25000;
  let balls = [];
  do {
    await sleep(1000);
    ({ balls } = await call(prefix + "balls?commentary=1&since=" + start));
    if (balls.length >= 3 && (!hosted || balls.slice(0,3).every(b => b.commentarySource === "workers-ai"))) break;
  } while (Date.now() < until);
  assert(balls.length >= 3, "Start the simulator and wait for the sequence to advance.");
  balls.slice(0,3).forEach((ball, i) => {
    assert.equal(ball.seq, start + i + 1);
    assert(lines(ball).includes(ball.commentary));
    console.log(ball.seq, ball.commentarySource, ball.commentary);
  });
  if (hosted) {
    assert.equal(chat.moderation, "workers-ai", "Hosted chat check failed");
    assert([score, leaders, phase].every(result => result.mode === "workers-ai"), "Ask used a fallback");
    assert(balls.slice(0,3).every(b => b.commentarySource === "workers-ai"), "Commentary used a fallback");
  }
  console.log(hosted ? "Hosted checks passed" : "Functional checks passed. Hosted coverage not required in this mode.");
} finally {
  await call("auth/logout", {});
}
