import { useEffect, useState } from "react";
import { target } from "../../server/src/predictions.js";

const api = "/api/matches/demo/";
export default function Picks({ match, recent, session, status }) {
  const [data, setData] = useState(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, refresh] = useState(0);
  const fan = session?.user.role === "fan" ? session : null;
  const next = target(match, recent.at(-1));
  const update = recent.findLast(b => b.leaderboard && b.scoringVersion === 2);
  const token = fan?.token;

  useEffect(() => {
    const abort = new AbortController();
    fetch(api + "leaderboard", {
      signal: abort.signal,
      headers: token ? { Authorization: "Bearer " + token } : {},
    }).then(async response => {
      if (!response.ok) throw new Error(response.status === 401 ? "Session expired. Sign in again." : "Standings unavailable.");
      const result = await response.json();
      if (!abort.signal.aborted) setData(result);
    }).catch(error => {
      if (!abort.signal.aborted) setNotice(error.message);
    });
    return () => abort.abort();
  }, [token, revision, status, update?.seq, match.cycle]);

  async function submit(bucket) {
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch(api + "predictions", {
        method: "POST", signal: AbortSignal.timeout(8000),
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ ...next, bucket }),
      });
      const result = await response.json();
      setNotice(response.ok ? "" : result.error);
    } catch { setNotice("Check your saved pick before retrying."); }
    finally { setBusy(false); refresh(n => n + 1); }
  }

  const mine = data?.mine ?? [];
  const saved = mine.find(p => p.innings === next?.innings && p.over === next?.over);
  const leaders = update?.leaderboard ?? data?.leaderboard ?? [];
  return <section className="panel card picks">
    <div className="row"><h2>Predict the over</h2><b>+10 pts</b></div>
    <p className="note">Exact +10 · Adjacent +3 · Other 0</p>
    <p className="note">{next ? "Innings " + next.innings + " · Over " + next.over + " · Total runs including extras" : "Predictions closed for this match"}</p>
    {next && <div className="filters">{["0-5","6-10","11+"].map(bucket =>
      <button key={bucket} aria-pressed={saved?.bucket === bucket}
        disabled={!token || !data || !!saved || busy || status !== "Live"}
        onClick={() => submit(bucket)}>{bucket}</button>)}</div>}
    <p role="status">{notice || (!fan ? "Sign in as a fan to predict." : saved ? "Pick saved · " + saved.bucket : next ? "One pick. Locks on the first delivery." : "")}</p>
    {mine.length > 0 && <details open><summary>My picks · {mine.reduce((n,p) => n + (p.points ?? 0),0)} pts</summary>
      {mine.map(p => <div className="row" key={p.innings + "-" + p.over}>
        <span>Inn {p.innings} · Over {p.over} · {p.bucket}</span>
        <b>{p.state === "settled" ? p.runs + " runs · +" + p.points : p.state}</b>
      </div>)}</details>}
    <h2>Leaderboard</h2>
    <p className="note">Top 10 this match · Updated after each over</p>
    {leaders.length ? <ol>{leaders.map((row,i) => <li key={row.id}>
      <b>{i+1}</b><span className="detail">{row.name}{fan?.user.id === row.id && " (you)"}</span>
      <small>{row.correct}/{row.played} correct</small><b>{row.points} pts</b>
    </li>)}</ol> : <p>Waiting for the first settled pick.</p>}
  </section>;
}
