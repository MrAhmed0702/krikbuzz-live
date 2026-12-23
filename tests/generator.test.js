import { expect, test, vi } from "vitest";
import { generateDelivery } from "../server/src/cricket/generator.js";
import {
  applyMatchDelivery,
  createMatch,
  getMatchResult,
  getTarget,
  startNextCycle,
} from "../server/src/cricket/match.js";

// Expected intervals are independent of the implementation's cumulative sums.
const ranges = [
  // start %, end %, type, runs, extras, wicket
  [0, 36, "normal", 0, 0, false],
  [36, 58, "normal", 1, 0, false],
  [58, 68, "normal", 2, 0, false],
  [68, 70, "normal", 3, 0, false],
  [70, 81, "normal", 4, 0, false],
  [81, 86, "normal", 6, 0, false],
  [86, 92, "normal", 0, 0, true],
  [92, 96, "wide", 0, 1, false],
  [96, 98, "no-ball", 0, 1, false],
  [98, 99, "no-ball", 4, 1, false],
  [99, 100, "no-ball", 6, 1, false],
];

test.each(ranges)(
  "selects the expected outcome from %i up to %i percent",
  (start, end, deliveryType, batterRuns, extras, isWicket) => {
    const match = createMatch();
    for (const roll of [start / 100, end / 100 - Number.EPSILON]) {
      const ball = generateDelivery(match, () => roll);
      expect(ball).toEqual({
        seq: 1, cycle: 1, innings: 1, over: 1,
        teamId: "A", strikerId: "A1", nonStrikerId: "A2",
        deliveryType, batterRuns, extras, isWicket,
      });
      expect(() => applyMatchDelivery(match, ball)).not.toThrow();
    }
  },
);

test("the 100 interval midpoints reproduce the planned weights exactly", () => {
  const match = createMatch();
  const balls = Array.from({ length: 100 }, (_, i) =>
    generateDelivery(match, () => (i + 0.5) / 100),
  );
  for (const [start, end, type, runs, extras, wicket] of ranges) {
    const matching = balls.filter(ball =>
      ball.deliveryType === type && ball.batterRuns === runs &&
      ball.extras === extras && ball.isWicket === wicket,
    );
    expect(matching).toHaveLength(end - start);
  }
});

test.each([-0.01, 1, 1.01, NaN, Infinity, "0.5", null, undefined])(
  "rejects an invalid random value %s",
  roll => expect(() => generateDelivery(createMatch(), () => roll)).toThrow(/random number/),
);

test("draws once and never modifies the caller's score or shares a delivery", () => {
  const match = createMatch();
  Object.freeze(match.score);
  Object.freeze(match);
  const random = vi.fn(() => 0.98);
  const ball = generateDelivery(match, random);
  expect(random).toHaveBeenCalledTimes(1);
  ball.batterRuns = 6;
  expect(generateDelivery(match, random).batterRuns).toBe(4);
  expect(match.score.lastSeq).toBe(0);
});

test("checks sequence exhaustion before consuming a random draw", () => {
  const match = createMatch();
  match.score.lastSeq = Number.MAX_SAFE_INTEGER;
  const random = vi.fn();
  expect(() => generateDelivery(match, random)).toThrow(/sequence/);
  expect(random).not.toHaveBeenCalled();
});

test("a wide on 0.5 stays in over one, as does the legal ball that follows", () => {
  let match = createMatch(2);
  for (const roll of [0, 0, 0, 0, 0, 0.94, 0.75]) {
    const ball = generateDelivery(match, () => roll);
    expect(ball.over).toBe(1);
    match = applyMatchDelivery(match, ball);
  }
  expect(generateDelivery(match, () => 0)).toMatchObject({ seq: 8, innings: 1, over: 2 });
});

test("replays a full match and resumes from a snapshot without drawing again", () => {
  const rolls = [0.4, 0, 0.75, 0, 0.4, 0.94, 0.6, 0.75, 0.4, 0, 0.6, 0.6, 0.94];
  const history = [];
  const random = vi.fn(() => rolls[history.length]);
  const initial = createMatch(1);
  let match = initial;
  let saved;
  for (let i = 0; i < rolls.length; i++) {
    const ball = generateDelivery(match, random);
    history.push(ball);
    match = applyMatchDelivery(match, ball);
    if (ball.seq === 5) saved = structuredClone(match);
  }
  expect(history[6]).toMatchObject({ seq: 7, innings: 1, over: 1 });
  expect(history[7]).toMatchObject({ seq: 8, innings: 2, over: 1 });
  expect(getTarget(match)).toBe(10);
  expect(match.score).toEqual({ totalRuns: 10, wickets: 0, legalBalls: 5, lastSeq: 13 });
  expect(getMatchResult(match)).toBe("TEAM_B_WON");

  const recorded = JSON.parse(JSON.stringify(history));
  expect(recorded.reduce(applyMatchDelivery, initial)).toEqual(match);
  const missed = recorded.filter(ball => ball.seq > saved.score.lastSeq);
  expect(missed.reduce(applyMatchDelivery, saved)).toEqual(match);
  expect(() => generateDelivery(match, random)).toThrow(/active innings/);
  expect(random).toHaveBeenCalledTimes(13);
  const next = generateDelivery(startNextCycle(match), () => 0.99);
  expect(next).toMatchObject({ seq: 14, cycle: 2, innings: 1, over: 1 });
});
