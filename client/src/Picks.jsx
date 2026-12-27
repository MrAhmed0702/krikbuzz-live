import Icon from "./Icon.jsx";
import { SkeletonRows } from "./MatchLoading.jsx";
import { useEffect, useState } from "react";
import { target } from "../../server/src/predictions.js";

const api = "/api/matches/demo/";
export default function Picks({ match, recent, session, status, signIn }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(session?.user.role === "fan");
  const [failure, setFailure] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(null);
  const busy = !!pending;
  const [revision, refresh] = useState(0);
  const fan = session?.user.role === "fan" ? session : null;
  const next = target(match, recent.at(-1));
  const update = recent.findLast(b => b.leaderboard && b.scoringVersion === 2);
  const token = fan?.token;
  const mine = data?.cycle === match.cycle ? data.mine : [];
  // Public standings already arrive on the match socket. Only a fan with a
  // pending pick for a finished over needs a fresh private points breakdown.
  const settlement = mine.some(p => p.state === "pending" && update &&
    (p.innings < update.innings || (p.innings === update.innings && p.over <= update.over) ||
      match.phase === "COMPLETE")) ? update.seq : null;

  useEffect(() => {
    if (!token || status !== "Live") return;
    setLoading(true);
    setFailure("");
    const abort = new AbortController();
    fetch(api + "leaderboard", {
      signal: AbortSignal.any([abort.signal, AbortSignal.timeout(8000)]),
      headers: token ? { Authorization: "Bearer " + token } : {},
    }).then(async response => {
      if (!response.ok) throw new Error(response.status === 401 ? "Session expired. Sign in again." : "Standings unavailable.");
      const result = await response.json();
      if (!Array.isArray(result.leaderboard) || !Array.isArray(result.mine)) throw Error("Standings unavailable.");
      if (!abort.signal.aborted) setData(result);
    }).catch(error => {
      if (!abort.signal.aborted) setFailure(error.message.startsWith("Session expired")
        ? error.message : "Couldn’t load standings.");
    }).finally(() => {
      if (!abort.signal.aborted) setLoading(false);
    });
    return () => abort.abort();
  }, [token, revision, status]);

  useEffect(() => {
    if (settlement != null) refresh(n => n + 1);
  }, [settlement]);

  // An optimistic selection belongs only to the over the fan actually tapped.
  const saved = mine.find(p => p.innings === next?.innings && p.over === next?.over);
  const preview = pending && next && pending.cycle === next.cycle &&
    pending.innings === next.innings && pending.over === next.over ? pending : null;

  async function submit(bucket) {
    if (!next || saved || !token || busy || loading || failure || status !== "Live") return;
    setPending({ ...next, bucket });
    setNotice("");
    try {
      const response = await fetch(api + "predictions", {
        method: "POST", signal: AbortSignal.timeout(8000),
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ ...next, bucket }),
      });
      const result = await response.json();
      if (!response.ok) {
        setNotice(result.error || "Pick declined. Check your saved picks.");
      } else {
        // Only an acknowledged pick enters history. Settlement stays server-owned.
        setData(previous => {
          if (!previous || previous.cycle !== result.cycle || previous.mine.some(p =>
            p.innings === result.innings && p.over === result.over)) return previous;
          return { ...previous, mine: [{ ...result, state: "pending" }, ...previous.mine] };
        });
      }
    } catch { setNotice("Check your saved pick before retrying."); }
    finally { setLoading(true); setPending(null); refresh(n => n + 1); }
  }

  useEffect(() => { setNotice(""); }, [match.cycle, next?.innings, next?.over]);
  const waitingForPicks = loading && !data && !failure && status === "Live";
  const leaders = update?.leaderboard ?? (data?.cycle === match.cycle ? data.leaderboard : []);

  function pickStatus() {
    if (busy) return "Saving " + pending.bucket + " for over " + pending.over + "…";
    if (status !== "Live") return "Picks paused until the live feed returns.";
    if (notice) return notice;
    if (!fan) return session ? "Only fans can predict." : "";
    if (saved) return "Pick saved · " + saved.bucket;
    if (loading || failure || !next) return "";
    return "One pick. Locks on the first delivery.";
  }

  return <section id="picks" tabIndex={-1} aria-label="Predictions and leaderboard" className="panel card picks">
    <div className="row"><h2>Predict the over</h2><span className="reward">Exact +10 · Adjacent +3</span></div>
    <p className="note">{next ? "Innings " + next.innings + " · Over " + next.over + " · Runs including extras" : "Predictions closed for this match"}</p>
    <div className="filters" role="group" aria-label="Runs in the next over" aria-busy={busy}>
      {["0-5","6-10","11+"].map(bucket =>
        <button key={bucket} aria-pressed={(saved ?? preview)?.bucket === bucket}
          className={preview?.bucket === bucket ? "pending-pick" : ""}
          disabled={!next || loading || !!failure || !token || !data || !!saved || busy || status !== "Live"}
          onClick={() => submit(bucket)}>{bucket}</button>)}
    </div>
    <p role="status" className="pick-feedback">{pickStatus()}</p>
    {!session && <button className="prompt" onClick={signIn}>Sign in to predict</button>}
    {mine.length > 0 && <details open><summary>My picks · {mine.reduce((n,p) => n + (p.points ?? 0),0)} pts</summary>
      {mine.map(p => <div className="row" key={p.innings + "-" + p.over}>
        <span>Inn {p.innings} · Over {p.over} · {p.bucket}</span>
        <b>{p.state === "settled" ? p.runs + " runs · +" + p.points : p.state}</b>
      </div>)}</details>}
    <div className="row standings-title"><h2>Leaderboard</h2><small>Top 10 this match</small></div>
    <div role="status">
      {status === "Offline" ? "Offline. Standings may be out of date." :
        failure || (waitingForPicks && <span className="sr-only">Loading standings…</span>)}
    </div>
    {failure && status !== "Offline" && <button className="retry" onClick={() => refresh(n => n + 1)}>Retry standings</button>}
    {!leaders.length && waitingForPicks && <SkeletonRows />}
    {leaders.length ? <ol>{leaders.map((row,i) => <li key={row.id}>
      <b>{i+1}</b><span className="detail">{row.name}{fan?.user.id === row.id && " (you)"}</span>
      <small>{row.correct}/{row.played} correct</small><b>{row.points} pts</b>
    </li>)}</ol> : !failure && !loading && <div className="empty"><Icon name="trophy" />
      <span>Standings appear after the first pick settles.</span>
    </div>}
  </section>;
}
