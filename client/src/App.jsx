import Icon from "./Icon.jsx";
import MatchLoading from "./MatchLoading.jsx";
import Listen from "./Listen.jsx";
import Recaps from "./Recaps.jsx";
import { readCard, saveCard } from "./offline.js";
import Ask from "./Ask.jsx";
import Chat from "./Chat.jsx";
import Picks from "./Picks.jsx";
import { useEffect, useState, useRef } from "react";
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
  return <span className={"chip " + style} role="img" title={title} aria-label={title}>{label}</span>;
}

function batterFor(ball, match) {
  const card = ball.teamId === match.batting.teamId ? match.batting : match.firstInningsBatting;
  return card?.batters.find(b => b.id === ball.strikerId);
}

function Commentary({ ball, match, live }) {
  const batter = ball && batterFor(ball, match);
  return <section className="commentary" aria-label="Match commentary">
    <div className="row">
      <h3 className="label">{live ? "Live commentary" : "Last commentary"}</h3>
      <Listen ball={ball} live={live} />
    </div>
    {ball ? <>
      <p><strong>{batter?.name ?? "Batter"}</strong> · {ball.commentary || outcome(ball)[1]}</p>
      <small>{ball.commentarySource === "workers-ai" ? "Workers AI" : "Scorebook"}
        {" · "}Inn {ball.innings} · Over {ball.over} · #{ball.seq}</small>
    </> : <p>Waiting for the first delivery.</p>}
  </section>;
}

function Score({ match, recent = [], saved = false, live }) {
  const board = getScoreboard(match.score);
  const target = getTarget(match);
  const remaining = match.oversPerInnings * 6 - match.score.legalBalls;
  const latest = recent.at(-1);
  const last = latest?.innings === (target ? 2 : 1) ? latest : null;
  const over = !last ? [] : recent.filter(b => b.innings === last.innings && b.over === last.over);
  return <section className="score panel" aria-label="Match score" tabIndex={-1} id="score">
    <div className="art">
      <p className="label">{target ? "2nd innings" : "1st innings"} · {match.oversPerInnings} overs</p>
      <h2>{match.batting.teamName}</h2>
      <p className="sr-only">{match.score.totalRuns} runs for {match.score.wickets} wickets after {match.score.legalBalls} legal {match.score.legalBalls === 1 ? "ball" : "balls"}</p>
      <div className="total" aria-hidden="true"><strong>{board.score}</strong><span>{board.overs} ov</span></div>
    </div>
    <div className="strip">
      <div><span>Run rate</span><b>{board.runRate}</b></div>
      <div><span>Legal balls</span><b>{match.score.legalBalls}</b></div>
      <div><span>Extras</span><b>{match.batting.extras}</b></div>
      <div><span>Target</span><b>{target ?? "—"}</b></div>
    </div>
    <p className="chase">{results[getMatchResult(match)] ?? (target
      ? "Mumbai need " + (target - match.score.totalRuns) + " from " + remaining + (remaining === 1 ? " ball" : " balls")
      : "Mumbai Strikers will bat second")}</p>
    {!saved && <Commentary ball={latest} match={match} live={live} />}
    {!saved && <div className="over">
      <span className="label">{last ? "Over " + last.over : "First ball due"}</span>
      {over.map(ball => <Chip key={ball.seq} ball={ball} />)}
    </div>}
  </section>;
}

const columns = [["Batter","Batter"],["R","Runs"],["B","Balls faced"],["4s","Fours"],["6s","Sixes"],["SR","Strike rate"]];

function Batting({ card, score }) {
  return <section className="panel card">
    <div className="row"><h2>{card.teamName}</h2><b>{getScoreboard(score).score}</b></div>
    <table aria-label={card.teamName + " batting"}>
      <thead><tr>{columns.map(([key,name]) => <th scope="col" key={key} aria-label={name}>{key}</th>)}</tr></thead>
      <tbody>{card.batters.map((b,i) => <tr key={b.id}>
        <th scope="row">{b.name}{card.strikerIndex === i ? <><span aria-hidden="true"> *</span><span className="sr-only"> on strike</span></> : b.isOut ? " (out)" : ""}</th>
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
  return <section className="panel timeline" id="balls" tabIndex={-1} aria-label="Ball by ball">
    <div className="row"><h2>Ball by ball</h2><span className="label">Latest first</span></div>
    <div className="filters" role="group" aria-label="Filter deliveries">
      {["All","Boundaries","Wickets"].map(label => <button key={label} aria-pressed={filter === label}
        onClick={() => setFilter(label)}>{label}</button>)}
    </div>
    {!shown.length && <div className="empty timeline-empty" role="status">
      <Icon name="balls" />
      <strong>{!recent.length ? "Waiting for the first ball" : "No " + filter.toLowerCase() + " in recent play"}</strong>
      {recent.length ? <button onClick={() => setFilter("All")}>Show all deliveries</button>
        : <span>Deliveries will appear here as play begins.</span>}
    </div>}
    {shown.length > 0 && <ol tabIndex={0} aria-label="Latest 80 deliveries in this match">
      {shown.toReversed().map(ball => {
        const batter = batterFor(ball, match);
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
    </ol>}
  </section>;
}

// Native fragment links also work with keyboard, history and zoom.
const sections = [
  ["score", "Score"], ["balls", "Balls"], ["card", "Card"],
  ["picks", "Picks"], ["ask", "Ask"], ["chat", "Chat"],
];

function Shortcuts() {
  const [active, setActive] = useState(location.hash || "#score");
  useEffect(() => {
    const sync = () => setActive(location.hash || "#score");
    window.addEventListener("hashchange", sync);
    if (sections.some(([id]) => "#" + id === location.hash)) {
      document.getElementById(location.hash.slice(1))?.scrollIntoView();
    }
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  return <nav aria-label="Match sections">{sections.map(([id,label]) =>
    <a key={id} href={"#" + id} aria-current={active === "#" + id ? "location" : undefined}>
      <Icon name={id === "picks" ? "trophy" : id} />{label}
    </a>)}</nav>;
}

function SavedScore({ saved }) {
  if (!saved) return <p className="empty">No saved scorecard yet. Connect once to save the score on this device.</p>;
  const { savedAt, match } = saved;
  return <section className="stack saved" aria-label="Saved scorecard">
    <div>
      <h2>Saved scorecard</h2>
      <p>Match {match.cycle} · Event #{match.score.lastSeq}</p>
      <small>Saved {new Date(savedAt).toLocaleString()} · Read only</small>
    </div>
    <Score match={match} saved />
    <Batting card={match.batting} score={match.score} />
    {match.firstInningsBatting && <Batting card={match.firstInningsBatting} score={match.firstInningsScore} />}
  </section>;
}

function OfflineStatus({ match }) {
  const [available, setAvailable] = useState(false);
  const [stored, setStored] = useState(false);
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let active = true;
    navigator.serviceWorker.ready.then(() => { if (active) setAvailable(true); });
    return () => { active = false; };
  }, []);
  useEffect(() => { setStored(saveCard(match)); }, [match]);
  return <p className="offline-state">{!stored ? "Scorecard storage unavailable" :
    available ? "✓ Scorecard available offline" : "Offline launch not ready"}</p>;
}

export default function App() {
  const [session, setSession] = useState(null);
  const [status, setStatus] = useState("Connecting");
  const [saved] = useState(readCard);
  const [recaps, setRecaps] = useState([]);
  const [view, setView] = useState(null);
  const dialog = useRef(null);
  const signIn = () => dialog.current.showModal();
  const watcher = useRef(null);
  useEffect(() => {
    watcher.current = watchDemo(setView, setStatus, setRecaps);
    return () => watcher.current.stop();
  }, []);
  const match = view?.match;
  const board = match && getScoreboard(match.score);
  const offline = status === "Offline";
  const trouble = offline || status === "Reconnecting";
  const live = status === "Live";
  return <>
    <a href="#main" className="skip">Skip to match</a>
    <header><div className="row masthead">
      <h1>
        <svg viewBox="0 0 32 32" aria-hidden="true">
          <circle cx="16" cy="16" r="15" fill="#10583d" />
          <path d="M5 26Q12 14 27 6" stroke="#d2fa87" strokeWidth="3" fill="none" />
          <path d="M3 22Q11 10 23 4M9 29Q17 17 29 10" stroke="#fff" strokeWidth="1.5"
            strokeDasharray="2 2" fill="none" />
        </svg>
        Krikbuzz <em>Live</em>
      </h1>
      {(match || !offline) && <Account dialog={dialog} session={session} setSession={setSession} />}
    </div></header>
    <div className="dock">
      <div className="toolbar">
        <div className="row meta" role="region" aria-label="Match summary">
          <span className="label">{match ? "Demo " + match.cycle + " · #" + match.score.lastSeq : "Demo match"}</span>
          {board && <strong>{board.score} <small>{board.overs} ov</small></strong>}
          <span role="status" className={live ? "live" : "waiting"}>{status}</span>
        </div>
        {match ? <Shortcuts /> : !trouble && <div className="nav-loading" aria-hidden="true">
          {sections.map(([id]) => <span className="bone" key={id} />)}
        </div>}
      </div>
    </div>
    <main id="main" tabIndex={-1}>
      {trouble && <div className="notice row">
        <p role="status">{offline ? "You’re offline. " : "Match connection lost. "}
          {match && "Showing the last saved score. Picks are paused. "}
          {offline ? "We’ll reconnect when you’re back online." : "Retrying automatically."}</p>
        {!offline && <button onClick={() => watcher.current.reconnect()}>Retry now</button>}
      </div>}
      {!match && trouble && <SavedScore saved={saved} />}
      {match ? <div className="layout">
        <div className="stack">
          <div>
            <Score {...view} live={live} />
            {import.meta.env.PROD && <div className="offline-slot">{live && <OfflineStatus match={match} />}</div>}
          </div>
          <Timeline {...view} />
          <section className="stack" id="card" tabIndex={-1} aria-label="Batting scorecard">
            <Recaps recaps={recaps} />
            <Batting card={match.batting} score={match.score} />
            {match.firstInningsBatting && <Batting card={match.firstInningsBatting} score={match.firstInningsScore} />}
          </section>
        </div>
        <div className="stack">
          <Picks signIn={signIn} key={"picks-" + (session?.user.id ?? "guest")} {...view} session={session} status={status} />
          <Ask signIn={signIn} key={session?.user.id ?? "guest"} session={session} offline={offline} />
          <Chat signIn={signIn} session={session} offline={offline} />
        </div>
      </div> : !trouble && <MatchLoading />}
    </main>
  </>;
}
