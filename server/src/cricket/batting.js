import { BALLS_PER_OVER } from "./scoring.js";

// Fixed fictional batting orders. IDs are unique across both teams.
const teams = {
  A: {
    name: "Ahmedabad Falcons",
    order: [
      "Asha Vora",
      "Mira Desai",
      "Isha Patel",
      "Zoya Shah",
      "Tara Amin",
      "Dia Rao",
      "Noor Mehta",
      "Riya Joshi",
      "Nia Roy",
      "Anya Sen",
      "Pia Dave",
    ],
  },
  B: {
    name: "Mumbai Strikers",
    order: [
      "Sara Kale",
      "Neha Rao",
      "Aditi Kulkarni",
      "Jia Singh",
      "Reva Bose",
      "Sana Ali",
      "Uma Nair",
      "Ira Jain",
      "Rhea Gill",
      "Kavya Das",
      "Mahi Shah",
    ],
  },
};

function newBatter(teamId, index) {
  return {
    id: teamId + (index + 1),
    name: teams[teamId].order[index],
    runs: 0,
    ballsFaced: 0,
    fours: 0,
    sixes: 0,
    isOut: false,
  };
}

export function createBatting(teamId) {
  return {
    teamId,
    teamName: teams[teamId].name,
    strikerIndex: 0,
    nonStrikerIndex: 1,
    batters: [newBatter(teamId, 0), newBatter(teamId, 1)],
    extras: 0,
  };
}

// The match controller has already validated the delivery and updated the score.
export function updateBatting(card, ball, legalBalls, inningsEnded) {
  let { strikerIndex, nonStrikerIndex } = card;
  const batters = [...card.batters];
  const facing = batters[strikerIndex];
  batters[strikerIndex] = {
    ...facing,
    runs: facing.runs + ball.batterRuns,
    ballsFaced: facing.ballsFaced + (ball.deliveryType === "wide" ? 0 : 1),
    fours: facing.fours + (ball.batterRuns === 4 ? 1 : 0),
    sixes: facing.sixes + (ball.batterRuns === 6 ? 1 : 0),
    isOut: ball.isWicket,
  };
  const updated = { ...card, batters, extras: card.extras + ball.extras };

  // Retain the final ball's statistics without inventing a next batter.
  if (inningsEnded) {
    return { ...updated, strikerIndex: null, nonStrikerIndex: null };
  }

  if (ball.isWicket) {
    strikerIndex = batters.length;
    batters.push(newBatter(card.teamId, strikerIndex));
  }

  // Extras are penalties. Only runs off the bat can switch ends in this model.
  if (ball.batterRuns % 2 === 1) {
    [strikerIndex, nonStrikerIndex] = [nonStrikerIndex, strikerIndex];
  }

  // These swaps are independent. A last-ball single swaps the pair twice.
  if (ball.deliveryType === "normal" && legalBalls % BALLS_PER_OVER === 0) {
    [strikerIndex, nonStrikerIndex] = [nonStrikerIndex, strikerIndex];
  }

  return { ...updated, strikerIndex, nonStrikerIndex };
}

// Keep every tied leader, including dismissed players. No leader before a run.
export function getTopScorers(card) {
  const run = card.batters.map((batter) => batter.runs);
  const best = Math.max(...run);
  return best === 0
    ? []
    : card.batters.filter((batter) => batter.runs === best);
}
