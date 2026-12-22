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

export function applyMatchDelivery(match, ball) {
  if (match.phase !== "FIRST_INNINGS" && match.phase !== "SECOND_INNINGS") {
    throw new RangeError("A delivery requires an active innings");
  }

  const score = applyDelivery(match.score, ball);
  const limit = match.oversPerInnings * BALLS_PER_OVER;
  const target = getTarget(match);
  const won = target !== null && score.totalRuns >= target;
  const allOut = score.wickets >= MAX_WICKETS;
  const oversComplete = score.legalBalls >= limit;

  if (!won && !allOut && !oversComplete) {
    return { ...match, score };
  }

  if (match.phase === "FIRST_INNINGS") {
    return {
      ...match,
      phase: "SECOND_INNINGS",
      firstInningsScore: score,
      score: createScore(score.lastSeq),
    };
  }

  return { ...match, phase: "COMPLETE", score };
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
