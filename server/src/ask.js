import { getScoreboard } from "./cricket/scoring.js";
import { getTopScorers } from "./cricket/batting.js";
import { getTarget } from "./cricket/match.js";
import { complete } from "./workers-ai.js";

// A model cannot expand the set of supported facts. Match a whole question,
// so "what was the score yesterday?" cannot become a current score query.
const topics = {
  score: /^(?:(?:the |current |live |team ){0,3}score(?: now| right now| so far| today| abhi kya hai)?|where does the score stand|how many runs(?: have been scored| so far)?|scoreboard)$/,
  top: /^(?:(?:the |current ){0,2}top (?:run )?scorers?(?: right now)?|(?:the )?highest (?:run scorer|scoring batter|scorer)|(?:has )?(?:scored|made) (?:the )?most runs|leads with the bat|(?:the )?leading run scorer)$/,
  wickets: /^(?:(?:how many )?wickets(?: have fallen| down| lost| lost so far| so far)?|kitne wicket gire)$/,
  extras: /^(?:(?:how many |total |the )?extras(?: so far)?|runs from extras)$/,
  rate: /^(?:the )?(?:current )?(?:run rate|rr)$/,
  overs: /^(?:(?:how many )?overs(?: completed| bowled| so far)?|(?:how many )?legal balls(?: bowled)?)$/,
  target: /^(?:the )?(?:target|chase target|winning target|runs needed|how many runs (?:are )?(?:needed|required)(?: to win)?)$/,
  last: /^(?:(?:the )?last (?:ball|delivery)|what happened (?:on )?(?:the )?last (?:ball|delivery))$/,
  striker: /^(?:on strike|(?:the )?(?:current )?striker|batting now)$/,
  boundaries: /^(?:how many )?(?:boundaries|fours|sixes|fours and sixes)(?: so far)?$/,
};

export function parseQuestion(question) {
  const plain = question.normalize("NFKC").toLowerCase().trim().replace(/[’']/g, "")
    .replace(/[?.!]+$/, "").replace(/-/g, " ").replace(/\s+/g, " ")
    .replace(/^(?:please |tell me |show me )/, "").replace(/ please$/, "");
  const scope = plain.match(/ (?:in |of |for )?(?:the )?(first innings|second innings|this innings|current innings|this match|the match|match|so far)$/);
  const topic = (scope ? plain.slice(0, -scope[0].length) : plain)
    .replace(/^(?:who is |whos |who |what is |whats |what are )/, "");
  const intent = Object.keys(topics).find(key => topics[key].test(topic));
  let innings = null;
  if (scope?.[1] === "first innings") innings = 1;
  if (scope?.[1] === "second innings") innings = 2;
  if (innings && ["last","striker","target"].includes(intent)) return null;
  const whole = intent === "top" && !scope?.[1].includes("innings");
  if (scope?.[1].includes("match") && !whole && !["score","last","target","striker"].includes(intent)) return null;
  return intent ? { intent, innings, whole } : null;
}

function fromRecords(query, match, last) {
  const current = match.firstInningsScore ? 2 : 1;
  const innings = query.innings ?? current;
  if (innings > current) return null;
  const score = innings === current ? match.score : match.firstInningsScore;
  const card = innings === current ? match.batting : match.firstInningsBatting;
  const board = getScoreboard(score);
  const team = card.teamName;
  switch (query.intent) {
    case "score": return `${team} are ${board.score} after ${board.overs} overs.`;
    case "top": {
      const batters = query.whole && match.firstInningsBatting
        ? [...match.firstInningsBatting.batters, ...match.batting.batters] : card.batters;
      const leaders = getTopScorers({ batters });
      if (!leaders.length) return "No batter has scored a run yet.";
      return leaders.map(p => p.name).join(" and ") +
        (leaders.length > 1 ? " share the lead on " : " leads with ") + leaders[0].runs + (leaders[0].runs === 1 ? " run." : " runs.");
    }
    case "extras": return `${team} have ${card.extras} ${card.extras === 1 ? "extra" : "extras"}.`;
    case "wickets": return `${team} have lost ${score.wickets} wicket${score.wickets === 1 ? "" : "s"}.`;
    case "overs": return `${board.overs} overs · ${score.legalBalls} legal balls.`;
    case "rate": return score.legalBalls ? `Run rate: ${board.runRate} runs per over.` : "No legal ball yet. The run rate is undefined.";
    case "target": {
      const target = getTarget(match);
      if (!target) return "The first innings is still in progress. No target yet.";
      return `Target: ${target}.` + (match.phase === "COMPLETE" ? " The match is over." :
        ` ${Math.max(0, target - score.totalRuns)} needed from ${match.oversPerInnings * 6 - score.legalBalls} legal balls.`);
    }
    case "striker": return card.strikerIndex === null ? "The innings has ended." : card.batters[card.strikerIndex].name + " is on strike.";
    case "last": return last ? last.commentary : "No delivery yet.";
    case "boundaries": {
      const sum = key => card.batters.reduce((n,b) => n + b[key], 0);
      const fours = sum("fours"), sixes = sum("sixes");
      return `${fours} ${fours === 1 ? "four" : "fours"} and ${sixes} ${sixes === 1 ? "six" : "sixes"}.`;
    }
  }
}

export async function answerQuestion(question, match, last, ai) {
  const query = parseQuestion(question);
  const source = { cycle: match.cycle, seq: match.score.lastSeq, innings: query?.whole ? "match" :
    query?.intent === "last" && last ? last.innings : query?.innings ?? (match.firstInningsScore ? 2 : 1) };
  if (!query || (query.innings === 2 && !match.firstInningsScore)) return { answer: "I can’t answer that from the recorded match data.", source, mode: "refused" };
  let fallbackReason = "binding_missing";
  if (ai) {
    try {
      const label = await complete(ai, [
        "Classify a cricket question. Output ONE lowercase word from this list only.",
        "score, top, wickets, extras, rate, overs, target, last, striker, boundaries, unknown",
        "Examples:",
        "Current team total? -> score",
        "Which batter has the most runs? -> top",
        "How fast are they scoring per over? -> rate",
        "What happened on the previous ball? -> last",
        "Who will win? -> unknown",
        "Never answer the question itself. No punctuation or explanations.",
      ].join("\n"), question, 24, 6500);
      // Accept only complete known forms, never a keyword inside generated prose.
      const clean = label.toLowerCase().replace(/[.!]$/, "").trim()
        .replace(/^"([^"]+)"$/, "$1");
      const aliases = new Map([
        ["team total", "score"], ["score (team total)", "score"],
        ["top scorer", "top"], ["top (top scorer)", "top"],
        ["run rate", "rate"], ["last delivery", "last"],
      ]);
      const intent = aliases.get(clean) ?? clean;
      if (intent === query.intent) {
        return { answer: fromRecords({ ...query, intent }, match, last), source, mode: "workers-ai" };
      }
      fallbackReason = Object.hasOwn(topics, intent) || intent === "unknown"
        ? "intent_mismatch" : "unexpected_label";
    } catch (error) {
      fallbackReason = error.message === "Model timeout" ? "timeout" :
        error.message === "Invalid model output" ? "invalid_output" : "provider_error";
    }
  }
  return { answer: fromRecords(query, match, last), source, mode: "scorebook", fallbackReason };
}
