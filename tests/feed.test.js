import { expect, test } from "vitest";
import { createFeed } from "../client/src/feed.js";
import { createMatch, applyMatchDelivery } from "../server/src/cricket/match.js";
import { generateDelivery } from "../server/src/cricket/generator.js";

test("buffer 45, replay 42–44, ignore a duplicate and match uninterrupted play", () => {
  let match = createMatch(20);
  const balls = [];
  for (let i = 1; i <= 45; i++) {
    const ball = { type: "ball", ...generateDelivery(match, () => 0) };
    balls[i] = ball;
    match = applyMatchDelivery(match, ball);
    if (i === 41) balls[0] = match;
  }
  const feed = createFeed(balls[0]);
  feed.receive(balls[45]);
  expect(feed.current.score.lastSeq).toBe(41);
  expect(feed.hasGap).toBe(true);
  for (const seq of [42, 42, 43, 44, 45]) feed.receive(balls[seq]);
  expect(feed.hasGap).toBe(false);
  expect(feed.current).toEqual(match);
});

test("a rejected delivery cannot advance the cursor", () => {
  const feed = createFeed(createMatch());
  expect(() => feed.receive({ type: "ball", seq: 1 })).toThrow();
  expect(feed.current.score.lastSeq).toBe(0);
});

test("the timeline carries snapshot events across replay once and rolls over at 80", () => {
  let match = createMatch(20);
  const recent = [];
  for (let i = 0; i < 80; i++) {
    const ball = { type: "ball", ...generateDelivery(match, () => 0) };
    recent.push(ball);
    match = applyMatchDelivery(match, ball);
  }
  const feed = createFeed({ ...match, recent });
  const next = { type: "ball", ...generateDelivery(match, () => 0) };
  feed.receive(next);
  feed.receive(next);
  expect(feed.recent).toEqual([...recent.slice(1), next]);
});
