const paths = {
  close: "M6 6l12 12M18 6 6 18",
  pause: "M8 5v14M16 5v14",
  play: "M6 4l13 8-13 8Z",
  step: "M4 5l11 7-11 7ZM19 5v14",
  refresh: "M20 10a8 8 0 1 0-.6 6M20 4v6h-6",
  logout: "M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5M10 12h11m-5-5 5 5-5 5",
  admin: "M12 2 4 5v6q0 7 8 11 8-4 8-11V5ZM9 12l2 2 4-5",
  fan: "M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 20a8 7 0 0 1 16 0",
  balls: "M9 6h12M9 12h12M9 18h12M3 6h1m-1 6h1m-1 6h1",
  chat: "M3 4h18v13H9l-6 4zM8 9h8m-8 4h4",
  trophy: "M7 4h10v5a5 5 0 0 1-10 0zM7 6H3q0 6 5 6m9-6h4q0 6-5 6m-4 2v6m-4 0h8",
  score: "M3 18V9m6 9V4m6 14v-6m6 6V7",
  card: "M3 4h18v16H3zM3 10h18M3 15h18M11 10v10",
  ask: "m10 4 2.5 6L19 12l-6.5 2.5L10 21l-2.5-6.5L2 12l5.5-2zM19 2v5m-2.5-2.5h5",
};

export default function Icon({ name }) {
  return <svg className="ui-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth={name === "pause" ? 3 : 1.9} strokeLinecap="round" strokeLinejoin="round"
    aria-hidden="true"><path d={paths[name]} /></svg>;
}
