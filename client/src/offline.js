// One read-only public scorecard. Do not serialize the feed, chat, picks or session.
const key = "krikbuzz:demo:scorecard:v1";
const count = n => Number.isSafeInteger(n) && n >= 0;

function score({ totalRuns, wickets, legalBalls, lastSeq }) {
  if (![totalRuns, wickets, legalBalls, lastSeq].every(count) || wickets > 10 || legalBalls > lastSeq)
    throw Error("Invalid score");
  return { totalRuns, wickets, legalBalls, lastSeq };
}

function card({ teamName, extras, strikerIndex, batters }) {
  if (typeof teamName !== "string" || !count(extras) || !Array.isArray(batters) ||
      batters.length < 2 || batters.length > 11 ||
      !(strikerIndex === null || (count(strikerIndex) && strikerIndex < batters.length))) throw Error("Invalid card");
  return {
    teamName, extras, strikerIndex,
    batters: batters.map(({ id, name, runs, ballsFaced, fours, sixes, isOut }) => {
      if (typeof name !== "string" || typeof id !== "string" || typeof isOut !== "boolean" ||
          ![runs, ballsFaced, fours, sixes].every(count)) throw Error("Invalid batter");
      return { id, name, runs, ballsFaced, fours, sixes, isOut };
    }),
  };
}

function project(match) {
  const { cycle, phase, oversPerInnings } = match;
  if (!count(cycle) || !cycle || !count(oversPerInnings) || !oversPerInnings ||
      !["FIRST_INNINGS", "SECOND_INNINGS", "COMPLETE"].includes(phase)) throw Error("Invalid match");
  const first = phase === "FIRST_INNINGS";
  return {
    cycle, phase, oversPerInnings,
    score: score(match.score), batting: card(match.batting),
    firstInningsScore: first ? null : score(match.firstInningsScore),
    firstInningsBatting: first ? null : card(match.firstInningsBatting),
  };
}

export function saveCard(match) {
  try {
    const data = { savedAt: Date.now(), match: project(match) };
    localStorage.setItem(key, JSON.stringify(data));
    return true;
  } catch { return false; }
}

export function readCard() {
  try {
    const data = JSON.parse(localStorage.getItem(key));
    if (!count(data?.savedAt) || !Number.isFinite(new Date(data.savedAt).valueOf())) return null;
    return { savedAt: data.savedAt, match: project(data.match) };
  } catch { return null; }
}
