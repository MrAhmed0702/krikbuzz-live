import { describe, expect, test } from "vitest";

import {
  createScore,
  applyDelivery,
  getScoreboard,
} from "../server/src/cricket/scoring.js";

// --------------------------------------------------
// Test fixture
// --------------------------------------------------

function createDelivery(overrides = {}) {
  return {
    seq: 1,
    deliveryType: "normal",
    batterRuns: 0,
    extras: 0,
    isWicket: false,
    ...overrides,
  };
}

// --------------------------------------------------
// Suite 01 — Score initialization
// --------------------------------------------------

describe("createScore", () => {
  test("Creates an empty score for a new innings", () => {
    const state = createScore();

    expect(state).toEqual({
      totalRuns: 0,
      wickets: 0,
      legalBalls: 0,
      lastSeq: 0,
    });
  });

  test("Preserves the sequence when a new innings starts", () => {
    const state = createScore(128);

    expect(state).toEqual({
      totalRuns: 0,
      wickets: 0,
      legalBalls: 0,
      lastSeq: 128,
    });
  });

  test.each([
    -1,
    2.5,
    "5",
    null,
    true,
    NaN,
    Infinity,
    -Infinity,
    Number.MAX_SAFE_INTEGER + 1,
  ])("Rejects invalid starting sequence: %s", (lastSeq) => {
    expect(() => createScore(lastSeq)).toThrow(RangeError);
  });

  test("Creates independent state objects", () => {
    const first = createScore();
    const second = createScore();

    expect(first).toEqual(second);
    expect(first).not.toBe(second);
  });
});

// --------------------------------------------------
// Suite 02 — Normal deliveries
// --------------------------------------------------

describe("applyDelivery — normal deliveries", () => {
  test.each([0, 1, 2, 3, 4, 6])(
    "Correctly applies a normal delivery with %i batter runs",
    (batterRuns) => {
      const state = createScore();
      const ball = createDelivery({ batterRuns });

      const result = applyDelivery(state, ball);

      expect(result).toEqual({
        totalRuns: batterRuns,
        wickets: 0,
        legalBalls: 1,
        lastSeq: 1,
      });
    },
  );

  test("Accumulates runs on an existing score", () => {
    const state = {
      totalRuns: 24,
      wickets: 1,
      legalBalls: 12,
      lastSeq: 14,
    };

    const ball = createDelivery({
      seq: 15,
      batterRuns: 4,
    });

    const result = applyDelivery(state, ball);

    expect(result).toEqual({
      totalRuns: 28,
      wickets: 1,
      legalBalls: 13,
      lastSeq: 15,
    });
  });
});

// --------------------------------------------------
// Suite 03 — Extras and illegal deliveries
// --------------------------------------------------

describe("applyDelivery — extras", () => {
  test("Applies a wide without incrementing legal balls", () => {
    const state = createScore();

    const ball = createDelivery({
      deliveryType: "wide",
      extras: 1,
    });

    const result = applyDelivery(state, ball);

    expect(result).toEqual({
      totalRuns: 1,
      wickets: 0,
      legalBalls: 0,
      lastSeq: 1,
    });
  });

  test.each([0, 1, 2, 3, 4, 6])(
    "Applies a no-ball with %i batter runs",
    (batterRuns) => {
      const state = createScore();

      const ball = createDelivery({
        deliveryType: "no-ball",
        batterRuns,
        extras: 1,
      });

      const result = applyDelivery(state, ball);

      expect(result).toEqual({
        totalRuns: batterRuns + 1,
        wickets: 0,
        legalBalls: 0,
        lastSeq: 1,
      });
    },
  );

  test("Preserves existing legal balls when a wide is applied", () => {
    const state = {
      totalRuns: 24,
      wickets: 1,
      legalBalls: 12,
      lastSeq: 14,
    };

    const ball = createDelivery({
      seq: 15,
      deliveryType: "wide",
      extras: 1,
    });

    const result = applyDelivery(state, ball);

    expect(result).toEqual({
      totalRuns: 25,
      wickets: 1,
      legalBalls: 12,
      lastSeq: 15,
    });
  });
});

// --------------------------------------------------
// Suite 04 — Wickets and innings termination
// --------------------------------------------------

describe("applyDelivery — wickets and innings termination", () => {
  test("Applies a valid wicket delivery", () => {
    const state = createScore();

    const ball = createDelivery({
      isWicket: true,
    });

    const result = applyDelivery(state, ball);

    expect(result).toEqual({
      totalRuns: 0,
      wickets: 1,
      legalBalls: 1,
      lastSeq: 1,
    });
  });

  test("Allows the innings to continue after the ninth wicket", () => {
    const state = {
      totalRuns: 80,
      wickets: 8,
      legalBalls: 50,
      lastSeq: 55,
    };

    const ninthWicket = createDelivery({
      seq: 56,
      isWicket: true,
    });

    const updatedState = applyDelivery(state, ninthWicket);

    expect(updatedState.wickets).toBe(9);

    const nextBall = createDelivery({
      seq: 57,
      batterRuns: 4,
    });

    const result = applyDelivery(updatedState, nextBall);

    expect(result).toEqual({
      totalRuns: 84,
      wickets: 9,
      legalBalls: 52,
      lastSeq: 57,
    });
  });

  test("Successfully applies the tenth wicket", () => {
    const state = {
      totalRuns: 100,
      wickets: 9,
      legalBalls: 75,
      lastSeq: 80,
    };

    const ball = createDelivery({
      seq: 81,
      isWicket: true,
    });

    const result = applyDelivery(state, ball);

    expect(result).toEqual({
      totalRuns: 100,
      wickets: 10,
      legalBalls: 76,
      lastSeq: 81,
    });
  });

  test.each([
    ["normal", 0],
    ["wide", 1],
    ["no-ball", 1],
  ])("Rejects a %s delivery after ten wickets", (deliveryType, extras) => {
    const state = {
      totalRuns: 100,
      wickets: 10,
      legalBalls: 76,
      lastSeq: 81,
    };

    const ball = createDelivery({
      seq: 82,
      deliveryType,
      extras,
    });

    expect(() => applyDelivery(state, ball)).toThrow(RangeError);

    expect(() => applyDelivery(state, ball)).toThrow(
      "Cannot apply delivery, all wickets have fallen",
    );
  });
});

// --------------------------------------------------
// Suite 05 — Strict event ordering
// --------------------------------------------------

describe("applyDelivery — sequence validation", () => {
  test("Accepts the next expected sequence", () => {
    const state = createScore(5);
    const ball = createDelivery({ seq: 6 });

    const result = applyDelivery(state, ball);

    expect(result.lastSeq).toBe(6);
  });

  test("Rejects a duplicate delivery", () => {
    const state = createScore();
    const ball = createDelivery();

    const updatedState = applyDelivery(state, ball);

    expect(() => applyDelivery(updatedState, ball)).toThrow(RangeError);
  });

  test("Rejects a previously processed sequence", () => {
    const state = createScore(5);
    const ball = createDelivery({ seq: 3 });

    expect(() => applyDelivery(state, ball)).toThrow(RangeError);
  });

  test("Rejects a skipped sequence", () => {
    const state = createScore(5);
    const ball = createDelivery({ seq: 7 });

    expect(() => applyDelivery(state, ball)).toThrow(
      "Expected sequence 6, received 7",
    );
  });

  test.each([
    -1,
    0,
    6.5,
    "6",
    null,
    undefined,
    NaN,
    Infinity,
    Number.MAX_SAFE_INTEGER + 1,
  ])("Rejects an invalid delivery sequence: %s", (seq) => {
    const state = createScore(5);
    const ball = createDelivery({ seq });

    expect(() => applyDelivery(state, ball)).toThrow(RangeError);
  });

  test("Rejects a delivery with a missing sequence property", () => {
    const state = createScore();
    const { seq, ...ball } = createDelivery();

    expect(() => applyDelivery(state, ball)).toThrow(RangeError);
  });

  test("Rejects the next sequence when it exceeds the safe integer limit", () => {
    const state = createScore(Number.MAX_SAFE_INTEGER);
    const ball = createDelivery({
      seq: state.lastSeq + 1,
    });

    expect(() => applyDelivery(state, ball)).toThrow(RangeError);
  });
});

// --------------------------------------------------
// Suite 06 — Invalid delivery validation
// --------------------------------------------------

describe("applyDelivery — invalid deliveries", () => {
  test.each([null, undefined, [], "delivery", 123, true])(
    "Rejects an invalid delivery object: %s",
    (ball) => {
      expect(() => applyDelivery(createScore(), ball)).toThrow(TypeError);
    },
  );

  test.each(["unknown", "NORMAL", "", null, undefined])(
    "Rejects an unsupported delivery type: %s",
    (deliveryType) => {
      const ball = createDelivery({ deliveryType });

      expect(() => applyDelivery(createScore(), ball)).toThrow(RangeError);
    },
  );

  test.each([-1, 5, 7, 1.5, "4", null, undefined, NaN, Infinity])(
    "Rejects unsupported batter runs: %s",
    (batterRuns) => {
      const ball = createDelivery({ batterRuns });

      expect(() => applyDelivery(createScore(), ball)).toThrow(RangeError);
    },
  );

  test.each([undefined, null, 0, 1, "true", "false"])(
    "Rejects a non-boolean wicket value: %s",
    (isWicket) => {
      const ball = createDelivery({ isWicket });

      expect(() => applyDelivery(createScore(), ball)).toThrow(TypeError);
    },
  );

  test.each([
    ["normal", 1],
    ["normal", -1],
    ["wide", 0],
    ["wide", 2],
    ["no-ball", 0],
    ["no-ball", 2],
    ["normal", "0"],
    ["wide", "1"],
    ["normal", undefined],
  ])("Rejects invalid extras for %s delivery: %s", (deliveryType, extras) => {
    const ball = createDelivery({
      deliveryType,
      extras,
    });

    expect(() => applyDelivery(createScore(), ball)).toThrow(
      "Extras do not match the delivery type",
    );
  });

  test("Rejects a wide that credits batter runs", () => {
    const ball = createDelivery({
      deliveryType: "wide",
      batterRuns: 4,
      extras: 1,
    });

    expect(() => applyDelivery(createScore(), ball)).toThrow(
      "A wide cannot credit the batter",
    );
  });

  test.each([
    ["wide", 0, 1],
    ["no-ball", 0, 1],
    ["normal", 1, 0],
    ["normal", 4, 0],
    ["normal", 6, 0],
  ])(
    "Rejects a wicket on %s with %i batter runs",
    (deliveryType, batterRuns, extras) => {
      const ball = createDelivery({
        deliveryType,
        batterRuns,
        extras,
        isWicket: true,
      });

      expect(() => applyDelivery(createScore(), ball)).toThrow(
        "The simulator only allows a dismissal on a scoreless normal ball",
      );
    },
  );
});

// --------------------------------------------------
// Suite 07 — Immutability and determinism
// --------------------------------------------------

describe("applyDelivery — immutability and determinism", () => {
  test("Does not mutate the previous scoring state", () => {
    const state = Object.freeze(createScore());

    const ball = createDelivery({
      batterRuns: 4,
    });

    applyDelivery(state, ball);

    expect(state).toEqual({
      totalRuns: 0,
      wickets: 0,
      legalBalls: 0,
      lastSeq: 0,
    });
  });

  test("Does not mutate the incoming delivery", () => {
    const state = createScore();

    const ball = Object.freeze(createDelivery({ batterRuns: 4 }));

    applyDelivery(state, ball);

    expect(ball).toEqual({
      seq: 1,
      deliveryType: "normal",
      batterRuns: 4,
      extras: 0,
      isWicket: false,
    });
  });

  test("Returns a new state reference", () => {
    const state = createScore();
    const ball = createDelivery();

    const result = applyDelivery(state, ball);

    expect(result).not.toBe(state);
  });

  test("Produces equivalent results for identical inputs", () => {
    const state = createScore();
    const ball = createDelivery({ batterRuns: 6 });

    const firstResult = applyDelivery(state, ball);
    const secondResult = applyDelivery(state, ball);

    expect(firstResult).toEqual(secondResult);
    expect(firstResult).not.toBe(secondResult);
  });

  test("Does not mutate inputs when a delivery is rejected", () => {
    const state = Object.freeze(createScore());

    const ball = Object.freeze(createDelivery({ seq: 5 }));

    expect(() => applyDelivery(state, ball)).toThrow(RangeError);

    expect(state).toEqual(createScore());

    expect(ball).toEqual({
      seq: 5,
      deliveryType: "normal",
      batterRuns: 0,
      extras: 0,
      isWicket: false,
    });
  });
});

// --------------------------------------------------
// Suite 08 — Overs formatting
// --------------------------------------------------

describe("getScoreboard — overs formatting", () => {
  test.each([
    [0, "0.0"],
    [1, "0.1"],
    [5, "0.5"],
    [6, "1.0"],
    [7, "1.1"],
    [11, "1.5"],
    [12, "2.0"],
    [17, "2.5"],
    [119, "19.5"],
    [120, "20.0"],
  ])("Formats %i legal balls as %s overs", (legalBalls, expectedOvers) => {
    const state = {
      ...createScore(),
      legalBalls,
      lastSeq: legalBalls,
    };

    const scoreboard = getScoreboard(state);

    expect(scoreboard.overs).toBe(expectedOvers);
  });

  test.each([
    -1,
    2.5,
    "12",
    null,
    undefined,
    NaN,
    Infinity,
    Number.MAX_SAFE_INTEGER + 1,
  ])("Rejects an invalid legal ball count: %s", (legalBalls) => {
    const state = {
      ...createScore(),
      legalBalls,
    };

    expect(() => getScoreboard(state)).toThrow("Invalid legal balls value");
  });
});

// --------------------------------------------------
// Suite 09 — Run rate calculation
// --------------------------------------------------

describe("getScoreboard — run rate calculation", () => {
  test.each([
    [0, 0, "—"],
    [5, 0, "—"],
    [0, 6, "0.00"],
    [12, 6, "12.00"],
    [29, 12, "14.50"],
    [45, 17, "15.88"],
    [180, 120, "9.00"],
    [1, 7, "0.86"],
  ])(
    "Formats %i runs from %i legal balls as %s",
    (totalRuns, legalBalls, expectedRunRate) => {
      const state = {
        ...createScore(),
        totalRuns,
        legalBalls,
        lastSeq: legalBalls,
      };

      const scoreboard = getScoreboard(state);

      expect(scoreboard.runRate).toBe(expectedRunRate);
    },
  );

  test.each([
    -1,
    2.5,
    "24",
    null,
    undefined,
    NaN,
    Infinity,
    Number.MAX_SAFE_INTEGER + 1,
  ])("Rejects an invalid total runs value: %s", (totalRuns) => {
    const state = {
      ...createScore(),
      totalRuns,
    };

    expect(() => getScoreboard(state)).toThrow("Invalid total runs value");
  });
});

// --------------------------------------------------
// Suite 10 — Scoreboard representation
// --------------------------------------------------

describe("getScoreboard — output representation", () => {
  test("Returns the scoreboard for a new innings", () => {
    const scoreboard = getScoreboard(createScore());

    expect(scoreboard).toEqual({
      score: "0/0",
      overs: "0.0",
      runRate: "—",
    });
  });

  test("Returns the complete formatted scoreboard", () => {
    const state = {
      totalRuns: 45,
      wickets: 2,
      legalBalls: 17,
      lastSeq: 20,
    };

    const scoreboard = getScoreboard(state);

    expect(scoreboard).toEqual({
      score: "45/2",
      overs: "2.5",
      runRate: "15.88",
    });
  });

  test("Returns all scoreboard properties as strings", () => {
    const scoreboard = getScoreboard(createScore());

    expect(typeof scoreboard.score).toBe("string");
    expect(typeof scoreboard.overs).toBe("string");
    expect(typeof scoreboard.runRate).toBe("string");
  });

  test("Does not expose internal scoring properties", () => {
    const scoreboard = getScoreboard(createScore());

    expect(scoreboard).not.toHaveProperty("lastSeq");
    expect(scoreboard).not.toHaveProperty("legalBalls");
    expect(scoreboard).not.toHaveProperty("totalRuns");
    expect(scoreboard).not.toHaveProperty("wickets");
  });

  test("Does not mutate the internal scoring state", () => {
    const state = Object.freeze({
      totalRuns: 45,
      wickets: 2,
      legalBalls: 17,
      lastSeq: 20,
    });

    getScoreboard(state);

    expect(state).toEqual({
      totalRuns: 45,
      wickets: 2,
      legalBalls: 17,
      lastSeq: 20,
    });
  });
});

// --------------------------------------------------
// Suite 11 — Sequential processing and event replay
// --------------------------------------------------

describe("Scoring engine — sequential processing and replay", () => {
  const deliveries = [
    createDelivery({
      seq: 1,
      batterRuns: 4,
    }),

    createDelivery({
      seq: 2,
      deliveryType: "wide",
      extras: 1,
    }),

    createDelivery({
      seq: 3,
      deliveryType: "no-ball",
      batterRuns: 4,
      extras: 1,
    }),

    createDelivery({
      seq: 4,
      batterRuns: 1,
    }),

    createDelivery({
      seq: 5,
      isWicket: true,
    }),

    createDelivery({
      seq: 6,
      batterRuns: 6,
    }),

    createDelivery({
      seq: 7,
      batterRuns: 0,
    }),

    createDelivery({
      seq: 8,
      batterRuns: 2,
    }),
  ];

  test("Processes multiple deliveries in sequence", () => {
    const state = deliveries.reduce(applyDelivery, createScore());

    expect(state).toEqual({
      totalRuns: 19,
      wickets: 1,
      legalBalls: 6,
      lastSeq: 8,
    });
  });

  test("Produces the correct scoreboard after multiple deliveries", () => {
    const state = deliveries.reduce(applyDelivery, createScore());

    expect(getScoreboard(state)).toEqual({
      score: "19/1",
      overs: "1.0",
      runRate: "19.00",
    });
  });

  test("Produces identical results after replaying the same events", () => {
    const firstResult = deliveries.reduce(applyDelivery, createScore());

    const secondResult = deliveries.reduce(applyDelivery, createScore());

    expect(firstResult).toEqual(secondResult);
  });

  test("Recovers the correct score by replaying missed deliveries", () => {
    const continuousState = deliveries.reduce(applyDelivery, createScore());

    const savedState = deliveries
      .slice(0, 3)
      .reduce(applyDelivery, createScore());

    expect(savedState).toEqual({
      totalRuns: 10,
      wickets: 0,
      legalBalls: 1,
      lastSeq: 3,
    });

    const missedDeliveries = deliveries.slice(3);

    const recoveredState = missedDeliveries.reduce(applyDelivery, savedState);

    expect(recoveredState).toEqual(continuousState);

    expect(getScoreboard(recoveredState)).toEqual(
      getScoreboard(continuousState),
    );
  });

  test("Rejects replay when a delivery is missing", () => {
    const incompleteDeliveries = deliveries.filter((ball) => ball.seq !== 3);

    expect(() =>
      incompleteDeliveries.reduce(applyDelivery, createScore()),
    ).toThrow("Expected sequence 3, received 4");
  });

  test("Rejects replay when a delivery is duplicated", () => {
    const duplicateDeliveries = [
      deliveries[0],
      deliveries[0],
      ...deliveries.slice(1),
    ];

    expect(() =>
      duplicateDeliveries.reduce(applyDelivery, createScore()),
    ).toThrow("Expected sequence 2, received 1");
  });

  test("Preserves sequence continuity across innings", () => {
    const previousState = deliveries.reduce(applyDelivery, createScore());

    const newInnings = createScore(previousState.lastSeq);

    expect(newInnings).toEqual({
      totalRuns: 0,
      wickets: 0,
      legalBalls: 0,
      lastSeq: 8,
    });

    const firstDelivery = createDelivery({
      seq: 9,
      batterRuns: 4,
    });

    expect(applyDelivery(newInnings, firstDelivery)).toEqual({
      totalRuns: 4,
      wickets: 0,
      legalBalls: 1,
      lastSeq: 9,
    });
  });
});
