import { deepStrictEqual } from "node:assert/strict";
import { getTopScorers } from "../server/src/cricket/batting.js";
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
  const { batters, strikerIndex, nonStrikerIndex } = match.batting;
  const striker = batters[strikerIndex].name;
  const partner = batters[nonStrikerIndex].name;
  const next = applyMatchDelivery(match, ball);
  history.push(ball);

  // At the innings break, next.score already belongs to the chasing team.
  const changedEnds = ball.innings === 1 && next.phase === "SECOND_INNINGS";
  const { score, overs } = getScoreboard(changedEnds ? next.firstInningsScore : next.score);
  const outcome = ball.isWicket ? "wicket" : ball.deliveryType;
  console.log(
    `#${(ball.seq).toString().padStart(3, "0")}  Inning ${ball.innings}  Over ${ball.over}  ${striker}* / ${partner}  ${outcome} +${ball.batterRuns + ball.extras}  ${score} (${overs})`,
  );
  if (changedEnds || next.phase === "COMPLETE") {
    const card = changedEnds ? next.firstInningsBatting : next.batting;
    console.log(card.teamName, "·", score, "· Extras", card.extras);
    console.table(card.batters);
    const leaders = getTopScorers(card);
    if (leaders.length) {
      console.log("Top scorer(s)", leaders.map(b => b.name).join(" and "), leaders[0].runs);
    }
  }
  match = next;
}

const replayed = history.reduce(applyMatchDelivery, initial);
deepStrictEqual(replayed, match);
console.log(getMatchResult(match), "·", history.length, "events · Replay verified");
