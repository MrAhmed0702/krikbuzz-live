import { createBatting, updateBatting } from "./batting.js";
import {
  applyDelivery,
  BALLS_PER_OVER,
  createScore,
  MAX_WICKETS,
} from "./scoring.js";

export function createMatch(oversPerInnings = 5) {
  if (
    !Number.isSafeInteger(oversPerInnings) ||
    oversPerInnings < 1 ||
    !Number.isSafeInteger(oversPerInnings * BALLS_PER_OVER)
  ) {
    throw new RangeError("Invalid overs per innings");
  }

  return {
    matchId: "demo",
    cycle: 1,
    phase: "FIRST_INNINGS",
    oversPerInnings,
    firstInningsScore: null,
    firstInningsBatting: null,
    batting: createBatting("A"),
    score: createScore(),
  };
}

export function getTarget(match) {
  if (match.firstInningsScore === null) return null;
  return match.firstInningsScore.totalRuns + 1;
}

export function getMatchResult(match) {
  if (match.phase !== "COMPLETE") return null;

  const first = match.firstInningsScore.totalRuns;
  const second = match.score.totalRuns;

  if (first > second) return "TEAM_A_WON";
  if (second > first) return "TEAM_B_WON";
  return "TIE";
}

// Generation and replay both read the pair BEFORE this ball changes ends.
export function getDeliveryContext(match) {
  if (match.phase !== "FIRST_INNINGS" && match.phase !== "SECOND_INNINGS") {
    throw new RangeError("A delivery requires an active innings");
  }

  const { batters, strikerIndex, nonStrikerIndex, teamId } = match.batting;
  return {
    cycle: match.cycle,
    innings: match.phase === "FIRST_INNINGS" ? 1 : 2,
    over: Math.floor(match.score.legalBalls / BALLS_PER_OVER) + 1,
    teamId,
    strikerId: batters[strikerIndex].id,
    nonStrikerId: batters[nonStrikerIndex].id,
  };
}

export function applyMatchDelivery(match, ball) {
  const context = getDeliveryContext(match);
  const score = applyDelivery(match.score, ball);

  // Legacy scoring fixtures omit player IDs. A tagged ball needs the full trio.
  const tagged = "teamId" in ball || "strikerId" in ball || "nonStrikerId" in ball;
  for (const key of Object.keys(context)) {
    if ((tagged || key in ball) && ball[key] !== context[key]) {
      throw new RangeError("Delivery does not match " + key);
    }
  }

  const limit = match.oversPerInnings * BALLS_PER_OVER;
  const target = getTarget(match);
  const won = target !== null && score.totalRuns >= target;
  const allOut = score.wickets >= MAX_WICKETS;
  const oversComplete = score.legalBalls >= limit;

  const inningsEnded = won || allOut || oversComplete;
  const batting = updateBatting(match.batting, ball, score.legalBalls, inningsEnded);

  if (!inningsEnded) {
    return { ...match, score, batting };
  }

  if (match.phase === "FIRST_INNINGS") {
    return {
      ...match,
      phase: "SECOND_INNINGS",
      firstInningsScore: score,
      firstInningsBatting: batting,
      batting: createBatting("B"),
      score: createScore(score.lastSeq),
    };
  }

  return { ...match, phase: "COMPLETE", score, batting };
}

export function startNextCycle(match) {
  if (match.phase !== "COMPLETE") {
    throw new RangeError("Finish the current match before restarting");
  }

  const cycle = match.cycle + 1;
  if (!Number.isSafeInteger(cycle)) {
    throw new RangeError("Invalid next cycle");
  }

  return {
    ...createMatch(match.oversPerInnings),
    cycle,
    score: createScore(match.score.lastSeq),
  };
}
