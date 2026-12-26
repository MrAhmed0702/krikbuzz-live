import { getScoreboard } from "./cricket/scoring.js";
import { getTopScorers } from "./cricket/batting.js";
import { getMatchResult } from "./cricket/match.js";
import { complete } from "./workers-ai.js";

// Capture the side that just finished, even when the chase has already opened.
export function recapFacts(match, innings) {
  const first = innings === 1;
  const score = first ? match.firstInningsScore : match.score;
  const card = first ? match.firstInningsBatting : match.batting;
  if (!score || ![1, 2].includes(innings) || (!first && match.phase !== "COMPLETE")) {
    throw Error("Innings still open");
  }
  const board = getScoreboard(score);
  const leaders = getTopScorers(card);
  const total = key => card.batters.reduce((sum, batter) => sum + batter[key], 0);
  const runs = score.totalRuns - card.extras;
  const fours = total("fours"), sixes = total("sixes");
  const result = { TEAM_A_WON: "Ahmedabad won.", TEAM_B_WON: "Mumbai won.", TIE: "Match tied." };
  const finish = first ? "Mumbai need " + (score.totalRuns + 1) + " to win." : result[getMatchResult(match)];
  const top = leaders.length ? "Top score · " + leaders.map(b => b.name).join(" and ") +
    " (" + leaders[0].runs + ")" : "No runs off the bat";
  const highlights = [
    top,
    `Boundaries · ${fours} ${fours === 1 ? "four" : "fours"} and ${sixes} ${sixes === 1 ? "six" : "sixes"}`,
    `Extras · ${card.extras} of ${score.totalRuns} ${score.totalRuns === 1 ? "run" : "runs"}`,
    "Wickets lost · " + score.wickets,
    "Run rate · " + (score.legalBalls ? board.runRate : "No legal deliveries"),
  ];
  if (runs > 0) highlights.push("Non-boundary runs off the bat · " + (runs - 4 * fours - 6 * sixes));
  return {
    cycle: match.cycle, innings, seq: score.lastSeq, team: card.teamName,
    headline: card.teamName + " finished on " + board.score + " after " + board.overs + " overs. " + finish,
    highlights,
  };
}

export function scorebookRecap(facts) {
  return { ...facts, highlights: facts.highlights.slice(0, 3), mode: "scorebook" };
}

// Extractive summarization. The model decides which facts matter most.
// The only outputs allowed into the UI are three different server-written lines.
export async function summarize(facts, ai) {
  const options = facts.highlights.map((line, i) => (i + 1) + ". " + line);
  const text = await complete(ai,
    "Edit a cricket innings recap. Pick the three most noteworthy distinct highlights in order of importance. " +
    "Return only three different list numbers separated by commas, for example 2,1,4. No prose.",
    [facts.headline, ...options].join("\n"), 20);
  if (!/^\d\s*,\s*\d\s*,\s*\d$/.test(text)) throw Error("Invalid recap selection");
  const ids = text.split(",").map(Number);
  if (new Set(ids).size !== 3 || ids.some(id => id < 1 || id > options.length)) {
    throw Error("Invalid highlight index");
  }
  return { ...facts, highlights: ids.map(id => facts.highlights[id - 1]), mode: "workers-ai" };
}
