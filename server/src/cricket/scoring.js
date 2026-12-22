export const BALLS_PER_OVER = 6;
export const MAX_WICKETS = 10;

export function createScore(lastSeq = 0) {
  if (!Number.isSafeInteger(lastSeq) || lastSeq < 0) {
    throw new RangeError("Invalid lastSeq value");
  }

  return {
    totalRuns: 0,
    wickets: 0,
    legalBalls: 0,
    lastSeq,
  };
}

function validateDelivery(ball, expectedSeq) {
  if (!ball || typeof ball !== "object" || Array.isArray(ball)) {
    throw new TypeError("Expected a delivery object");
  }

  const { seq, deliveryType, batterRuns, extras, isWicket } = ball;

  if (!Number.isSafeInteger(seq) || seq <= 0) {
    throw new RangeError(
      `Expected sequence ${expectedSeq}, received an invalid sequence`,
    );
  }

  if (seq !== expectedSeq) {
    throw new RangeError(`Expected sequence ${expectedSeq}, received ${seq}`);
  }

  if (!["normal", "wide", "no-ball"].includes(deliveryType)) {
    throw new RangeError("Unknown delivery type");
  }

  if (![0, 1, 2, 3, 4, 6].includes(batterRuns)) {
    throw new RangeError("Unsupported batter runs");
  }

  if (typeof isWicket !== "boolean") {
    throw new TypeError("isWicket must be a boolean");
  }

  const expectedExtras = deliveryType === "normal" ? 0 : 1;

  if (extras !== expectedExtras) {
    throw new RangeError("Extras do not match the delivery type");
  }

  if (deliveryType === "wide" && batterRuns !== 0) {
    throw new RangeError("A wide cannot credit the batter");
  }

  if (isWicket && (deliveryType !== "normal" || batterRuns !== 0)) {
    throw new RangeError(
      "The simulator only allows a dismissal on a scoreless normal ball",
    );
  }
}

function isLegalDelivery(deliveryType) {
  return deliveryType === "normal";
}

function getDeliveryRuns(ball) {
  return ball.batterRuns + ball.extras;
}

export function applyDelivery(state, ball) {
  if (state.wickets >= MAX_WICKETS) {
    throw new RangeError("Cannot apply delivery, all wickets have fallen");
  }

  const expectedSeq = state.lastSeq + 1;

  validateDelivery(ball, expectedSeq);

  const updatedTotalRuns = state.totalRuns + getDeliveryRuns(ball);

  const updatedWickets = state.wickets + (ball.isWicket ? 1 : 0);

  const updatedLegalBalls =
    state.legalBalls + (isLegalDelivery(ball.deliveryType) ? 1 : 0);

  return {
    totalRuns: updatedTotalRuns,
    wickets: updatedWickets,
    legalBalls: updatedLegalBalls,
    lastSeq: ball.seq,
  };
}

function formatOvers(legalBalls) {
  if (!Number.isSafeInteger(legalBalls) || legalBalls < 0) {
    throw new RangeError("Invalid legal balls value");
  }

  const completedOvers = Math.floor(legalBalls / BALLS_PER_OVER);
  const remainingBalls = legalBalls % BALLS_PER_OVER;
  return `${completedOvers}.${remainingBalls}`;
}

function calculateRunRate(totalRuns, legalBalls) {
  if (!Number.isSafeInteger(totalRuns) || totalRuns < 0) {
    throw new RangeError("Invalid total runs value");
  }

  if (!Number.isSafeInteger(legalBalls) || legalBalls < 0) {
    throw new RangeError("Invalid legal balls value");
  }

  if (legalBalls === 0) {
    return null;
  }

  return (totalRuns * BALLS_PER_OVER) / legalBalls;
}

export function getScoreboard(state) {
  const { totalRuns, wickets, legalBalls } = state;

  const runRate = calculateRunRate(totalRuns, legalBalls);

  return {
    score: `${totalRuns}/${wickets}`,
    overs: formatOvers(legalBalls),
    runRate: runRate?.toFixed(2) ?? "—",
  };
}
