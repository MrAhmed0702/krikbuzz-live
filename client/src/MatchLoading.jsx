// Use the same columns and spacing as the live match, without placeholder scores.
export default function MatchLoading() {
  return <div role="status" aria-busy="true">
    <span className="sr-only">Loading the scoreboard…</span>
    <div className="layout loading" aria-hidden="true">
      <div className="stack">
        <div className="panel">
          <div className="art">
            <div className="bone short-line" />
            <div className="bone team-line" />
            <div className="bone score-line" />
          </div>
          <div className="strip">{[1,2,3,4].map(n => <div key={n} className="bone" />)}</div>
          <div className="chase"><div className="bone team-line" /></div>
          <div className="commentary">
            <div className="bone short-line" />
            <div className="bone" /><div className="bone team-line" />
          </div>
          <div className="over"><div className="bone short-line" /></div>
        </div>
        <div className="panel card"><div className="bone short-line" /><SkeletonRows /></div>
      </div>
      <div className="stack">
        <div className="panel card">
          <div className="bone team-line" /><div className="bone" />
          <div className="bone action-line" /><SkeletonRows />
        </div>
        <div className="panel card">
          <div className="bone short-line" /><div className="bone" /><div className="bone action-line" />
        </div>
      </div>
    </div>
  </div>;
}

export function SkeletonRows() {
  return <div aria-hidden="true" className="skeleton-rows">{[1,2,3].map(n =>
    <div className="bone" key={n} />)}</div>;
}
