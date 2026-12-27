import { SkeletonRows } from "./MatchLoading.jsx";
import Voice from "./Voice.jsx";
import { useState } from "react";

const prompts = ["Who is the top scorer?", "What is the run rate?", "Which innings is going on?"];

export default function Ask({ session, offline, signIn }) {
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);

  async function ask(input) {
    const text = input.trim();
    if (!text || busy || offline) return;
    setQuestion(text);
    setBusy(true);
    setResult(null);
    try {
      const res = await fetch("/api/matches/demo/ask", {
        method: "POST", signal: AbortSignal.timeout(10000),
        headers: { Authorization: "Bearer " + session.token, "Content-Type": "application/json" },
        body: JSON.stringify({ question: text }),
      });
      const data = await res.json();
      setResult(res.ok ? { ...data, question: text } : { error: data.error || "Please try again." });
    } catch { setResult({ error: "Unable to reach the match. Please try again.", retry: text }); }
    finally { setBusy(false); }
  }

  return <section id="ask" tabIndex={-1} className="panel card ask" aria-labelledby="ask-title">
    <h2 id="ask-title">Ask the match</h2>
    <p className="note">Get answers from the scorebook about batters, scores and recent play.</p>
    {!session ? <button className="prompt" onClick={signIn}>Sign in to ask a question</button> : <>
      <div className="suggestions">
        {prompts.map(prompt => <button key={prompt} type="button" disabled={offline || busy}
          onClick={() => ask(prompt)}>{prompt}</button>)}
      </div>
      <form className="row" onSubmit={event => { event.preventDefault(); ask(question); }}>
        <input aria-label="Match question" placeholder="Who is on strike?" maxLength={240}
          value={question} onChange={event => setQuestion(event.target.value)} readOnly={busy} required />
        <button className="primary" disabled={offline || busy || !question.trim()}>Ask</button>
      </form>
      <Voice disabled={offline || busy} setQuestion={setQuestion} answer={result?.answer} />
      <div role="status" aria-live="polite">
        {offline && <p>Offline. Your question will stay here until you send it.</p>}
        {busy && <div className="answer"><small>Checking the scorebook…</small><SkeletonRows /></div>}
        {result?.error && <p className="chat-warning">{result.error}</p>}
        {result?.answer && <div className="answer">
          <small>{result.question}</small>
          <b>{result.answer}</b>
          {result.mode === "refused" && <small>Try a suggestion above or ask “What happened on the last ball?”</small>}
          <small>Match {result.source.cycle} · {result.source.innings === "match" ? "Both teams" : "Innings " + result.source.innings}
            {" · Event #" + result.source.seq} · {result.mode === "workers-ai" ? "AI + scorebook" :
              result.mode === "refused" ? "Unsupported" : "Scorebook"}</small>
        </div>}
      </div>
      {result?.retry === question.trim() && !offline &&
        <button className="retry" onClick={() => ask(question)}>Retry question</button>}
    </>}
  </section>;
}
