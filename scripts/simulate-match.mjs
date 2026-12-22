import { deepStrictEqual } from "node:assert/strict";
import { generateDelivery } from "../server/src/cricket/generator.js";
import { applyMatchDelivery, createMatch, getMatchResult } from "../server/src/cricket/match.js";
import { getScoreboard } from "../server/src/cricket/scoring.js";

// The example reproduces a nine-run first innings and a chase won by a wide.
const example = process.argv.includes("--example");
const rolls = [0.4, 0, 0.75, 0, 0.4, 0.94, 0.6, 0.75, 0.4, 0, 0.6, 0.6, 0.94];
const history = [];
const random = example ? () => rolls[history.length] : Math.random;
const initial = createMatch(example ? 1 : 5);
let match = initial;

while (match.phase !== "COMPLETE") {
  if (history.length >= 500) throw new Error("Local demo exceeded 500 deliveries");
  const ball = generateDelivery(match, random);
  const next = applyMatchDelivery(match, ball);
  history.push(ball);

  // At the innings break, next.score already belongs to the chasing team.
  const changedEnds = ball.innings === 1 && next.phase === "SECOND_INNINGS";
  const { score, overs } = getScoreboard(changedEnds ? next.firstInningsScore : next.score);
  const outcome = ball.isWicket ? "wicket" : ball.deliveryType;
  console.log(
    `#${(ball.seq).toString().padStart(3, "0")}  Inning ${ball.innings}  Over ${ball.over}  ${outcome} +${ball.batterRuns + ball.extras}  ${score} (${overs})`,
  );
  match = next;
}

const replayed = history.reduce(applyMatchDelivery, initial);
deepStrictEqual(replayed, match);
console.log(getMatchResult(match), "·", history.length, "events · Replay verified");
