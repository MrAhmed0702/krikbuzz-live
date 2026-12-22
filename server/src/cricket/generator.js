import { BALLS_PER_OVER } from "./scoring.js";

const outcomes = [
  { weight: 36, deliveryType: "normal", batterRuns: 0 },
  { weight: 22, deliveryType: "normal", batterRuns: 1 },
  { weight: 10, deliveryType: "normal", batterRuns: 2 },
  { weight: 2, deliveryType: "normal", batterRuns: 3 },
  { weight: 11, deliveryType: "normal", batterRuns: 4 },
  { weight: 5, deliveryType: "normal", batterRuns: 6 },
  { weight: 6, deliveryType: "normal", batterRuns: 0, isWicket: true },
  { weight: 4, deliveryType: "wide", batterRuns: 0 },
  { weight: 2, deliveryType: "no-ball", batterRuns: 0 },
  { weight: 1, deliveryType: "no-ball", batterRuns: 4 },
  { weight: 1, deliveryType: "no-ball", batterRuns: 6 },
];

const totalWeight = outcomes.reduce((sum, outcome) => sum + outcome.weight, 0);

function pickOutcome(roll) {
  if (!Number.isFinite(roll) || roll < 0 || roll >= 1) {
    throw new RangeError("Expected a random number in [0, 1)");
  }

  let cumulativeWeight = 0;
  for (const outcome of outcomes) {
    cumulativeWeight += outcome.weight;
    if (roll < cumulativeWeight / totalWeight) return outcome;
  }
  throw new Error("Invalid outcome weights");
}

export function generateDelivery(match, random = Math.random) {
  if (match.phase !== "FIRST_INNINGS" && match.phase !== "SECOND_INNINGS") {
    throw new RangeError("A delivery requires an active innings");
  }
  const { lastSeq, legalBalls } = match.score;
  const seq = lastSeq + 1;
  if (
    !Number.isSafeInteger(lastSeq) ||
    lastSeq < 0 ||
    !Number.isSafeInteger(seq)
  ) {
    throw new RangeError("Invalid next delivery sequence");
  }

  const outcome = pickOutcome(random());
  
  return {
    seq,
    cycle: match.cycle,
    innings: match.phase === "FIRST_INNINGS" ? 1 : 2,
    over: Math.floor(legalBalls / BALLS_PER_OVER) + 1,
    deliveryType: outcome.deliveryType,
    batterRuns: outcome.batterRuns,
    extras: outcome.deliveryType === "normal" ? 0 : 1,
    isWicket: outcome.isWicket ?? false,
  };
}
