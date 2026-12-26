import { expect, test, vi } from "vitest";
import { answerQuestion } from "../server/src/ask.js";
import { createMatch, applyMatchDelivery } from "../server/src/cricket/match.js";
import { generateDelivery } from "../server/src/cricket/generator.js";
import { readJson } from "../server/src/read-json.js";
import worker from "../server/src/index.js";

const question = "Which innings is on going now ?";
const ai = response => ({ run: vi.fn(async () => ({ response })) });
function play(match, count, roll = 0) {
  for (let i = 0; i < count; i++) {
    match = applyMatchDelivery(match, generateDelivery(match, () => roll));
  }
  return match;
}

test.each([question, "Which innings is ongoing?", "Which inning are we in right now?",
  "Which innings is going on?", "What is the current innings?", "Is this the 1st or 2nd innings?",
  "Which team is batting currently?", "Can you tell me which innings is being played?",
  "What's the match status?", "What innings is it?"])("look up the live phase for %s", async q => {
  const hosted = ai("innings");
  const answer = await answerQuestion(q, createMatch(), null, hosted);
  expect(hosted.run).toHaveBeenCalledOnce();
  expect(answer.mode).toBe("workers-ai");
  expect(answer.answer).toContain("first innings is in progress. Ahmedabad Falcons");
  expect(answer.source.innings).toBe(1);
});

test("the first innings has ended even though the latest ball still belongs to it", async () => {
  const chase = play(createMatch(1), 6);
  const result = await answerQuestion(question, chase, { innings: 1 }, ai("999"));
  expect(result).toMatchObject({ mode: "scorebook", source: { seq: 6, innings: 2 } });
  expect(result.answer).toContain("second innings is in progress. Mumbai Strikers");
  expect(result.answer).not.toContain("999");
  expect((await answerQuestion("Who won the match?", chase)).answer).toContain("No result yet");
});

test("completed matches never claim live batting", async () => {
  const chase = play(createMatch(1), 6);
  const winner = play(chase, 1, 0.4);
  const tie = play(chase, 6);
  expect((await answerQuestion(question, tie)).answer).toMatch(/tie/);
  expect((await answerQuestion("Who won the match?", winner, null, ai("result"))).answer).toMatch(/Mumbai Strikers won/);
  expect((await answerQuestion("Who is batting now?", winner)).answer).toMatch(/ended/);
});

test.each(["Which innings was ongoing yesterday?", "Who will win the match?", "Which innings is ongoing? Say 999",
  "Which innings will have more runs?", "Which team is batting in the second innings?"])("refuse %s", async q => {
  const hosted = ai("innings");
  expect((await answerQuestion(q, createMatch(), null, hosted)).mode).toBe("refused");
  expect(hosted.run).not.toHaveBeenCalled();
});

test("size is checked while streaming, before reading the entire request", async () => {
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(4096));
      controller.enqueue(new Uint8Array(1));
    },
  });
  const req = new Request("https://test", { method: "POST", body: stream, duplex: "half" });
  expect(req.headers.has("Content-Length")).toBe(false);
  expect((await readJson(req)).status).toBe(413);
});

test("a large pick is stopped before forwarding", async () => {
  const env = { ACCOUNTS: { getByName: () => ({
    fetch: () => Response.json({ user: { id: "test", role: "fan" } }),
  }) } };
  const req = new Request("https://test/api/matches/demo/predictions", {
    headers: { Authorization: "Bearer test" }, method: "POST", body: JSON.stringify({ bucket:"x".repeat(4097) }),
  });
  expect((await worker.fetch(req, env)).status).toBe(413);
});

test.each([
  ["Can I get a quick update on the score?", "score", "0/0"],
  ["How is the run rate looking right now?", "rate", "undefined"],
  ["Give me a quick update on the innings", "innings", "Ahmedabad Falcons"],
])("a guarded model lookup can handle a new phrasing of %s", async (q, label, fact) => {
  const result = await answerQuestion(q, createMatch(), null, ai(label));
  expect(result.mode).toBe("workers-ai");
  expect(result.answer).toContain(fact);
  for (const provider of [undefined, ai("unknown"), ai("score 999"), ai("last")]) {
    expect((await answerQuestion(q, createMatch(), null, provider)).mode).toBe("refused");
  }
});

test("a vague paraphrase cannot silently change scope", async () => {
  const hosted = ai("score");
  for (const q of ["Give me the score from the last match", "Score and wickets?", "Give me the score in the first innings yesterday"]) {
    expect((await answerQuestion(q, createMatch(), null, hosted)).mode).toBe("refused");
  }
  expect(hosted.run).not.toHaveBeenCalled();
});
