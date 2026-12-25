import Ask from "./Ask.jsx";
import Chat from "./Chat.jsx";
import Picks from "./Picks.jsx";
import { useEffect, useState } from "react";
import { watchDemo } from "./feed.js";
import { getScoreboard } from "../../server/src/cricket/scoring.js";
import { getMatchResult, getTarget } from "../../server/src/cricket/match.js";
import Account from "./Account.jsx";

const results = { TEAM_A_WON: "Ahmedabad won", TEAM_B_WON: "Mumbai won", TIE: "Match tied" };

function outcome(ball) {
  if (ball.isWicket) return ["W", "Wicket", "out"];
  if (ball.deliveryType === "wide") return ["Wd", "Wide · 1 extra", "extra"];
  if (ball.deliveryType === "no-ball") return ["Nb", "No-ball · " + (1 + ball.batterRuns) + " total", "extra"];
  if (ball.batterRuns === 0) return ["•", "Dot ball", ""];
  if (ball.batterRuns === 4) return ["4", "Four", "four"];
  if (ball.batterRuns === 6) return ["6", "Six", "six"];
  return [ball.batterRuns, ball.batterRuns === 1 ? "Single" : ball.batterRuns + " runs", ""];
}

function Chip({ ball }) {
  const [label, title, style] = outcome(ball);
  return <span className={"chip " + style} title={title} aria-label={title}>{label}</span>;
}

function Score({ match, recent }) {
  const board = getScoreboard(match.score);
  const target = getTarget(match);
  const remaining = match.oversPerInnings * 6 - match.score.legalBalls;
  const last = recent.at(-1);
  const over = recent.filter(b => b.innings === last.innings && b.over === last.over);
  return <section className="score panel" aria-label="Live score">
    <div className="art">
      <p className="label">{target ? "2nd innings" : "1st innings"} · {match.oversPerInnings} overs</p>
      <h2>{match.batting.teamName}</h2>
      <div className="total"><strong>{board.score}</strong><span>{board.overs} ov</span></div>
    </div>
    <div className="strip">
      <div><span>Run rate</span><b>{board.runRate}</b></div>
      <div><span>Legal balls</span><b>{match.score.legalBalls}</b></div>
      <div><span>Extras</span><b>{match.batting.extras}</b></div>
      <div><span>Target</span><b>{target ?? "—"}</b></div>
    </div>
    <p className="chase">{results[getMatchResult(match)] ?? (target
      ? "Mumbai need " + (target - match.score.totalRuns) + " from " + remaining + " balls"
      : "Mumbai Strikers will bat second")}</p>
    <div className="over">
      <span className="label">{last ? "Over " + last.over + " · Inn " + last.innings : "First ball due"}</span>
      {over.map(ball => <Chip key={ball.seq} ball={ball} />)}
    </div>
  </section>;
}

function Batting({ card, score }) {
  return <section className="panel card">
    <div className="row"><h2>{card.teamName}</h2><b>{getScoreboard(score).score}</b></div>
    <table aria-label={card.teamName + " batting"}>
      <thead><tr>{["Batter","R","B","4s","6s","SR"].map(key => <th key={key}>{key}</th>)}</tr></thead>
      <tbody>{card.batters.map((b,i) => <tr key={b.id}>
        <th scope="row">{b.name}{card.strikerIndex === i ? " *" : b.isOut ? " (out)" : ""}</th>
        <td>{b.runs}</td><td>{b.ballsFaced}</td><td>{b.fours}</td><td>{b.sixes}</td>
        <td>{b.ballsFaced ? (100 * b.runs / b.ballsFaced).toFixed(1) : "—"}</td>
      </tr>)}</tbody>
    </table>
    <p className="note">{card.strikerIndex !== null && "* On strike · "}Extras {card.extras} · {getScoreboard(score).overs} overs</p>
  </section>;
}

function Timeline({ recent, match }) {
  const [filter, setFilter] = useState("All");
  const shown = recent.filter(ball => filter === "All" || (filter === "Wickets" ? ball.isWicket : ball.batterRuns >= 4));
  return <section className="panel timeline">
    <div className="row"><h2>Ball by ball</h2><span className="label">Latest first</span></div>
    <div className="filters">
      {["All","Boundaries","Wickets"].map(label => <button key={label} aria-pressed={filter === label}
        onClick={() => setFilter(label)}>{label}</button>)}
    </div>
    <ol tabIndex={0} aria-label="Latest 80 deliveries in this match">
      {shown.toReversed().map(ball => {
        const card = ball.teamId === match.batting.teamId ? match.batting : match.firstInningsBatting;
        const batter = card?.batters.find(b => b.id === ball.strikerId);
        const board = getScoreboard(ball.score);
        return <li key={ball.seq}>
          <div className="stamp">{board.overs}<small>#{ball.seq}</small></div>
          <Chip ball={ball} />
          <div className="detail">
            <b>{ball.commentary || outcome(ball)[1]}</b>
            <small>{batter?.name} · Inn {ball.innings} · {ball.commentarySource === "workers-ai" ? "Workers AI" : "Scorebook"}</small>
          </div>
          <b>{board.score}</b>
        </li>;
      })}
      {!shown.length && <li>No {filter === "All" ? "deliveries" : filter.toLowerCase()} yet.</li>}
    </ol>
    <p className="note">Up to 80 recent deliveries · Overs shown after each ball</p>
  </section>;
}

export default function App() {
  const [session, setSession] = useState(null);
  const [status, setStatus] = useState("Connecting");
  const [view, setView] = useState(null);
  useEffect(() => watchDemo(setView, setStatus), []);
  const match = view?.match;
  return <>
    <header><nav className="row"><h1>Krikbuzz <em>Live</em></h1><Account session={session} setSession={setSession} /></nav></header>
    <main>
      <div className="row meta">
        <span className="label">Demo match {match?.cycle} {match && "· #" + match.score.lastSeq}</span>
        <span role="status" className={status === "Live" ? "live" : "waiting"}>{status}</span>
      </div>
      {match ? <div className="layout">
        <div className="stack">
          <Score {...view} />
          <Ask key={session?.user.id ?? "guest"} session={session} />
          <Picks key={match.cycle + (session?.user.id ?? "guest")} {...view} session={session} status={status} />
          <Batting card={match.batting} score={match.score} />
          {match.firstInningsBatting && <Batting card={match.firstInningsBatting} score={match.firstInningsScore} />}
        </div>
        <div className="stack">
          <Timeline {...view} />
          <Chat session={session} />
        </div>
      </div> : <p>{status === "Reconnecting" ? "Match unavailable. Retrying automatically…" : "Loading the scoreboard…"}</p>}
    </main>
  </>;
}
