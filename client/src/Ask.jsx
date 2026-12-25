import { useState } from "react";

const prompts = ["Who is the top scorer?", "What is the run rate?", "How many extras?"];

export default function Ask({ session }) {
  const [question, setQuestion] = useState("");
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);

  async function ask(input) {
    const text = input.trim();
    if (!text || busy) return;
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
    } catch { setResult({ error: "Unable to reach the match. Please try again." }); }
    finally { setBusy(false); }
  }

  return <section className="panel card ask" aria-labelledby="ask-title">
    <h2 id="ask-title">Ask the match</h2>
    <p className="note">Ask about the score, batters, target or last delivery. Answers use recorded play.</p>
    {!session ? <p>Sign in to ask a question.</p> : <>
      <div className="suggestions">
        {prompts.map(prompt => <button key={prompt} type="button" disabled={busy}
          onClick={() => ask(prompt)}>{prompt}</button>)}
      </div>
      <form className="row" onSubmit={event => { event.preventDefault(); ask(question); }}>
        <input aria-label="Match question" placeholder="Who is on strike?" maxLength={240}
          value={question} onChange={event => setQuestion(event.target.value)} readOnly={busy} required />
        <button className="primary" disabled={busy || !question.trim()}>Ask</button>
      </form>
      <div role="status" aria-live="polite">
        {busy && <p>Checking the scorebook…</p>}
        {result?.error && <p className="chat-warning">{result.error}</p>}
        {result?.answer && <div className="answer">
          <small>{result.question}</small>
          <b>{result.answer}</b>
          <small>Match {result.source.cycle} · {result.source.innings === "match" ? "Both teams" : "Innings " + result.source.innings}
            {" · Event #" + result.source.seq} · {result.mode === "workers-ai" ? "AI + scorebook" :
              result.mode === "refused" ? "Unsupported" : "Scorebook"}</small>
        </div>}
      </div>
    </>}
  </section>;
}
