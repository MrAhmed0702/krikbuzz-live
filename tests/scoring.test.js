import { expect, test } from "vitest";
import { createScore } from "../server/src/cricket/scoring.js";

test("Creates an empty score for a new innings", () => {
    const state = createScore();

    expect(state).toEqual({
        totalRuns: 0,
        wickets: 0,
        legalBalls: 0,
        lastSeq: 0
    })
});

test("Preserves the sequence when a new innings starts", () => {
    const state = createScore(128);

    expect(state).toEqual({
        totalRuns: 0,
        wickets: 0,
        legalBalls: 0,
        lastSeq: 128
    })
})

test("Reject a negative starting sequence", () => {
    expect(() => createScore(-1)).toThrow(RangeError);
})