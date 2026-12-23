import { expect, test } from "vitest";
import { createBatting } from "../server/src/cricket/batting.js";
import {
  applyMatchDelivery,
  createMatch,
  getMatchResult,
  getTarget,
  startNextCycle,
} from "../server/src/cricket/match.js";

function normal(seq, batterRuns = 0) {
  return {
    seq,
    deliveryType: "normal",
    batterRuns,
    extras: 0,
    isWicket: false,
  };
}

function extra(seq, deliveryType, batterRuns = 0) {
  return { ...normal(seq, batterRuns), deliveryType, extras: 1 };
}

function wickets(firstSeq) {
  return Array.from({ length: 10 }, (_, index) => ({
    ...normal(firstSeq + index),
    isWicket: true,
  }));
}

// One over per side keeps this example short. The wide is event 6.
const firstInnings = [
  normal(1, 1),
  normal(2),
  normal(3, 4),
  normal(4),
  normal(5, 1),
  extra(6, "wide"),
  normal(7, 2),
];
const chase = [
  normal(8, 4),
  normal(9, 1),
  normal(10),
  normal(11, 2),
  normal(12, 2),
];

function beginChase() {
  return firstInnings.reduce(applyMatchDelivery, createMatch(1));
}

test("a new demo starts with five overs, no target and no result", () => {
  const match = createMatch();
  expect(match).toEqual({
    matchId: "demo",
    cycle: 1,
    phase: "FIRST_INNINGS",
    oversPerInnings: 5,
    firstInningsScore: null,
    firstInningsBatting: null,
    batting: createBatting("A"),
    score: { totalRuns: 0, wickets: 0, legalBalls: 0, lastSeq: 0 },
  });
  expect(getTarget(match)).toBeNull();
  expect(getMatchResult(match)).toBeNull();
  expect(match.score).not.toBe(createMatch().score);
});

test.each([0, -1, 1.5, "5", null, NaN, Infinity, Number.MAX_SAFE_INTEGER])(
  "rejects invalid overs per innings %s",
  (value) => expect(() => createMatch(value)).toThrow(/overs per innings/),
);

test("a wide does not complete the over and the final two set the target", () => {
  const before = firstInnings
    .slice(0, 6)
    .reduce(applyMatchDelivery, createMatch(1));
  expect(before.phase).toBe("FIRST_INNINGS");
  expect(before.score).toEqual({
    totalRuns: 7,
    wickets: 0,
    legalBalls: 5,
    lastSeq: 6,
  });
  Object.freeze(before.score);
  Object.freeze(before);
  const next = applyMatchDelivery(before, firstInnings[6]);
  expect(next.phase).toBe("SECOND_INNINGS");
  expect(next.firstInningsScore).toEqual({
    totalRuns: 9,
    wickets: 0,
    legalBalls: 6,
    lastSeq: 7,
  });
  expect(next.score).toEqual({
    totalRuns: 0,
    wickets: 0,
    legalBalls: 0,
    lastSeq: 7,
  });
  expect(getTarget(next)).toBe(10);
  expect(getMatchResult(next)).toBeNull();
});

test.each([
  ["wide", 0, 10],
  ["no-ball", 0, 10],
  ["no-ball", 4, 14],
])(
  "a %s with %i off the bat can win before the last legal ball",
  (type, runs, total) => {
    const before = chase.reduce(applyMatchDelivery, beginChase());
    expect(before.phase).toBe("SECOND_INNINGS");
    expect(getMatchResult(before)).toBeNull();
    const done = applyMatchDelivery(before, extra(13, type, runs));
    expect(done.phase).toBe("COMPLETE");
    expect(done.score).toEqual({
      totalRuns: total,
      wickets: 0,
      legalBalls: 5,
      lastSeq: 13,
    });
    expect(getMatchResult(done)).toBe("TEAM_B_WON");
  },
);

test.each([
  [0, "TIE"],
  [1, "TEAM_B_WON"],
  [4, "TEAM_B_WON"],
])("decides the result on a final legal ball worth %i", (runs, result) => {
  const done = [...chase, normal(13, runs)].reduce(
    applyMatchDelivery,
    beginChase(),
  );
  expect(done.phase).toBe("COMPLETE");
  expect(done.score.legalBalls).toBe(6);
  expect(getMatchResult(done)).toBe(result);
});

test("team A wins when the chase finishes below its total", () => {
  const dots = Array.from({ length: 6 }, (_, i) => normal(8 + i));
  const done = dots.reduce(applyMatchDelivery, beginChase());
  expect(getMatchResult(done)).toBe("TEAM_A_WON");
});

test("ten wickets close either innings early and a zero total sets a target of one", () => {
  const second = wickets(1).reduce(applyMatchDelivery, createMatch(2));
  expect(getTarget(second)).toBe(1);
  expect(second.firstInningsScore.wickets).toBe(10);
  const done = wickets(11).reduce(applyMatchDelivery, second);
  expect(done.score.wickets).toBe(10);
  expect(getMatchResult(done)).toBe("TIE");
});

test("an active match cannot restart and a completed match cannot accept a ball", () => {
  expect(() => startNextCycle(createMatch())).toThrow(/before restarting/);
  const second = beginChase();
  expect(() => startNextCycle(second)).toThrow(/before restarting/);
  const done = [...chase, normal(13, 1)].reduce(applyMatchDelivery, second);
  expect(() => applyMatchDelivery(done, normal(14))).toThrow(/active innings/);
});

test("a new cycle preserves the last sequence and over limit, then accepts event 14", () => {
  const done = [...chase, extra(13, "wide")].reduce(
    applyMatchDelivery,
    beginChase(),
  );
  const next = startNextCycle(Object.freeze(done));
  expect(next).toEqual({
    matchId: "demo",
    cycle: 2,
    phase: "FIRST_INNINGS",
    oversPerInnings: 1,
    firstInningsScore: null,
    firstInningsBatting: null,
    batting: createBatting("A"),
    score: { totalRuns: 0, wickets: 0, legalBalls: 0, lastSeq: 13 },
  });
  expect(getTarget(next)).toBeNull();
  expect(getMatchResult(next)).toBeNull();
  expect(() => applyMatchDelivery(next, normal(13))).toThrow(
    /Expected sequence 14/,
  );
  expect(() => applyMatchDelivery(next, normal(15))).toThrow(
    /Expected sequence 14/,
  );
  expect(applyMatchDelivery(next, normal(14, 4)).score.totalRuns).toBe(4);
});

test("replay from event 5 crosses the innings break and matches continuous play", () => {
  const history = [...firstInnings, ...chase, extra(13, "wide")];
  const saved = history.slice(0, 5).reduce(applyMatchDelivery, createMatch(1));
  const restored = JSON.parse(JSON.stringify(saved));
  const missed = history.filter((ball) => ball.seq > restored.score.lastSeq);
  const replayed = missed.reduce(applyMatchDelivery, restored);
  expect(replayed).toEqual(history.reduce(applyMatchDelivery, createMatch(1)));
  expect(getMatchResult(replayed)).toBe("TEAM_B_WON");
});

test("the default innings ends on legal ball 30 even when event 30 is a wide", () => {
  const dots = Array.from({ length: 29 }, (_, i) => normal(i + 1));
  const before = [...dots, extra(30, "wide")].reduce(
    applyMatchDelivery,
    createMatch(),
  );
  expect(before.phase).toBe("FIRST_INNINGS");
  expect(before.score.legalBalls).toBe(29);
  const next = applyMatchDelivery(before, normal(31, 4));
  expect(next.phase).toBe("SECOND_INNINGS");
  expect(next.score.lastSeq).toBe(31);
  expect(getTarget(next)).toBe(6);
});

test("replaying the explicit restart before event 14 keeps the new cycle separate", () => {
  const throughTwelve = [...firstInnings, ...chase].reduce(
    applyMatchDelivery,
    createMatch(1),
  );
  const saved = JSON.parse(JSON.stringify(throughTwelve));
  const finish = extra(13, "wide");
  const newBall = normal(14, 2);
  const replayed = applyMatchDelivery(
    startNextCycle(applyMatchDelivery(saved, finish)),
    newBall,
  );
  expect(replayed.cycle).toBe(2);
  expect(replayed.score).toEqual({
    totalRuns: 2,
    wickets: 0,
    legalBalls: 1,
    lastSeq: 14,
  });
});
