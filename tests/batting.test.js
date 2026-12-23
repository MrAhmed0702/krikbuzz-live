import { expect, test } from "vitest";
import { getTopScorers } from "../server/src/cricket/batting.js";
import { generateDelivery } from "../server/src/cricket/generator.js";
import {
  applyMatchDelivery,
  createMatch,
  getDeliveryContext,
  startNextCycle,
} from "../server/src/cricket/match.js";

// Feed named outcomes into the real controller, independently of sampler weights.
function play(match, batterRuns = 0, deliveryType = "normal", isWicket = false) {
  return applyMatchDelivery(match, {
    seq: match.score.lastSeq + 1,
    deliveryType,
    batterRuns,
    extras: deliveryType === "normal" ? 0 : 1,
    isWicket,
  });
}

function dots(match, count) {
  for (let i = 0; i < count; i++) match = play(match);
  return match;
}

function pair(match) {
  const { strikerId, nonStrikerId } = getDeliveryContext(match);
  return [strikerId, nonStrikerId];
}

test("openers start with independent, empty cards and no leading scorer", () => {
  const match = createMatch();
  expect(pair(match)).toEqual(["A1", "A2"]);
  expect(match.batting.batters[0]).toEqual({
    id: "A1", name: "Asha Vora", runs: 0, fours: 0, sixes: 0, ballsFaced: 0, isOut: false,
  });
  expect(match.batting.batters[0]).not.toBe(createMatch().batting.batters[0]);
  expect(getTopScorers(match.batting)).toEqual([]);
});

test.each([
  [0, "A1"], [1, "A2"], [2, "A1"], [3, "A2"], [4, "A1"], [6, "A1"],
])("%i off the bat credits the facing player and puts %s on strike", (runs, next) => {
  const after = play(createMatch(), runs);
  expect(pair(after)[0]).toBe(next);
  expect(after.batting.batters[0]).toMatchObject({ runs, ballsFaced: 1 });
  expect(after.batting.batters[1]).toMatchObject({ runs: 0, ballsFaced: 0 });
});

test.each([
  [0, "A2"], [1, "A1"], [2, "A2"], [3, "A1"],
])("a last-ball %i leaves %s facing the next over", (runs, next) => {
  const after = play(dots(createMatch(), 5), runs);
  expect(getDeliveryContext(after)).toMatchObject({ over: 2, strikerId: next });
});

test("an illegal delivery at 0.0 or 1.0 cannot trigger another end-of-over swap", () => {
  for (const count of [0, 6]) {
    const before = dots(createMatch(), count);
    const wide = play(before, 0, "wide");
    const noBall = play(wide, 4, "no-ball");
    expect(pair(wide)).toEqual(pair(before));
    expect(pair(noBall)).toEqual(pair(before));
    expect(noBall.score.legalBalls).toBe(count);
    expect(noBall.score.totalRuns).toBe(6);
    expect(noBall.batting.extras).toBe(2);
    const index = before.batting.strikerIndex;
    expect(wide.batting.batters[index].ballsFaced).toBe(before.batting.batters[index].ballsFaced);
    expect(noBall.batting.batters[index]).toMatchObject({ runs: 4, ballsFaced: 1, fours: 1 });
  }
});

test("one run off a no-ball switches strike even though the team adds two", () => {
  const after = play(createMatch(), 1, "no-ball");
  expect(pair(after)).toEqual(["A2", "A1"]);
  expect(after.score).toMatchObject({ totalRuns: 2, legalBalls: 0 });
  expect(after.batting.batters[0]).toMatchObject({ runs: 1, ballsFaced: 1 });
});

test("the struck six on a no-ball earns six batter runs and one extra", () => {
  const match = play(createMatch(), 6, "no-ball");
  expect(match.batting.batters[0]).toMatchObject({ runs: 6, ballsFaced: 1, sixes: 1 });
  expect(match.batting.extras).toBe(1);
  expect(pair(match)).toEqual(["A1", "A2"]);
});

test("a dismissed striker is replaced and remains eligible for a shared lead", () => {
  const out = play(play(createMatch(), 4), 0, "normal", true);
  expect(pair(out)).toEqual(["A3", "A2"]);
  expect(out.batting.batters[0]).toMatchObject({ isOut: true, runs: 4, ballsFaced: 2 });
  const tie = play(out, 4);
  expect(getTopScorers(tie.batting).map(batter => batter.id)).toEqual(["A1", "A3"]);
});

test("on ball six, replace the wicket first, then give the surviving partner strike", () => {
  const after = play(dots(createMatch(), 5), 0, "normal", true);
  expect(pair(after)).toEqual(["A2", "A3"]);
  expect(after.batting.batters[2].ballsFaced).toBe(0);
});

test("a final-ball wicket closes the card without admitting a third player", () => {
  const chase = play(dots(createMatch(1), 5), 0, "normal", true);
  expect(chase.firstInningsBatting.batters).toHaveLength(2);
  expect(chase.firstInningsBatting.batters[0]).toMatchObject({ isOut: true, ballsFaced: 6 });
  expect(chase.firstInningsBatting.strikerIndex).toBeNull();
  expect(pair(chase)).toEqual(["B1", "B2"]);
});

test("two all-out innings use exactly 22 distinct players and never request a twelfth", () => {
  let match = createMatch(2);
  for (let i = 0; i < 20; i++) match = play(match, 0, "normal", true);
  expect(match.phase).toBe("COMPLETE");
  const ids = new Set();
  for (const card of [match.firstInningsBatting, match.batting]) {
    expect(card.batters).toHaveLength(11);
    expect(card.batters.filter(player => player.isOut)).toHaveLength(10);
    expect(card.strikerIndex).toBeNull();
    expect(card.nonStrikerIndex).toBeNull();
    for (const player of card.batters) {
      expect(player.name).toBeTruthy();
      ids.add(player.id);
    }
  }
  expect(ids.size).toBe(22);
  const next = startNextCycle(match);
  expect(next.batting).toEqual(createMatch().batting);
  expect(next.firstInningsBatting).toBeNull();
  expect(next.score.lastSeq).toBe(20);
});

test.each([
  ["teamId", "B"], ["strikerId", "A2"], ["nonStrikerId", "A3"],
  ["cycle", 9], ["innings", 2], ["over", 2],
])("rejects conflicting event metadata for %s", (key, wrong) => {
  const match = createMatch();
  const ball = generateDelivery(match, () => 0.4);
  expect(() => applyMatchDelivery(match, { ...ball, [key]: wrong })).toThrow(key);
  expect(match).toEqual(createMatch());
});

test("a partially tagged event is rejected", () => {
  const match = createMatch();
  const { nonStrikerId, ...partial } = generateDelivery(match, () => 0);
  expect(() => applyMatchDelivery(match, partial)).toThrow(/nonStrikerId/);
});

test("a wicket preserves the saved array and every original player record", () => {
  const before = createMatch();
  const saved = structuredClone(before);
  before.batting.batters.forEach(Object.freeze);
  Object.freeze(before.batting.batters);
  Object.freeze(before.batting);
  const after = play(before, 0, "normal", true);
  expect(before).toEqual(saved);
  expect(after.batting.batters).toHaveLength(3);
});

test("replay from a saved pair reproduces both complete scorecards and a winning wide", () => {
  const draws = [0.4, 0, 0.75, 0, 0.4, 0.94, 0.6, 0.75, 0.4, 0, 0.6, 0.6, 0.94];
  const history = [];
  let match = createMatch(1);
  let saved;
  for (const draw of draws) {
    const ball = generateDelivery(match, () => draw);
    history.push(ball);
    match = applyMatchDelivery(match, ball);
    if (ball.seq === 1) saved = structuredClone(match);
  }
  expect(history[0].strikerId).toBe("A1");
  expect(history[1].strikerId).toBe("A2");
  expect(history[6].strikerId).toBe("A1");
  expect(history[7].strikerId).toBe("B1");
  const remaining = JSON.parse(JSON.stringify(history.slice(1)));
  expect(remaining.reduce(applyMatchDelivery, saved)).toEqual(match);
  expect(match.firstInningsBatting.batters.map(p => p.runs)).toEqual([3, 5]);
  expect(match.batting.batters.map(p => p.runs)).toEqual([5, 4]);
  expect(match.batting.batters.map(p => p.ballsFaced)).toEqual([2, 3]);
  expect(match.batting.extras).toBe(1);
  expect(match.batting.strikerIndex).toBeNull();
  expect(match.score.totalRuns).toBe(10);
});
