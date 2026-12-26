import { useState } from "react";

export default function Recaps({ recaps }) {
  const [selected, select] = useState(null);
  if (!recaps.length) return null;
  const recap = recaps.find(r => r.seq === selected) ?? recaps[0];
  return <section className="panel card recap" aria-label="Innings recaps">
    <div className="row"><h2>Innings recap</h2>
      <small>{recap.mode === "workers-ai" ? "AI picks" : "Scorebook"}</small></div>
    <div className="filters" role="group" aria-label="Completed innings">
      {recaps.map(item => <button key={item.seq} aria-pressed={item.seq === recap.seq}
        onClick={() => select(item === recaps[0] ? null : item.seq)}>
        Match {item.cycle} · Inn {item.innings}
      </button>)}
    </div>
    <p>{recap.headline}</p>
    <ol aria-label="Three highlights">
      {recap.highlights.map((line,i) => <li key={line}><b>{i+1}</b>{line}</li>)}
    </ol>
    <small>Through event #{recap.seq} · {recap.mode === "workers-ai" ? "Selected by Workers AI" : "From the recorded innings"}</small>
  </section>;
}
