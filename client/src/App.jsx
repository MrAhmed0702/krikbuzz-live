import { useEffect, useState } from "react";
import pitch from "./pitch.svg";

const messages = {
  checking: "Checking the API…",
  ready: "API connected",
  error: "Connection failed",
};

export default function App() {
  const [status, setStatus] = useState("checking");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    async function checkHealth() {
      setStatus("checking");
      try {
        const response = await fetch("/api/health", {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
          cache: "no-store",
        });
        const data = await response.json();
        setStatus(response.ok && data.status === "ok" ? "ready" : "error");
      } catch {
        if (!controller.signal.aborted) setStatus("error");
      }
    }

    checkHealth();
    return () => controller.abort();
  }, [attempt]);

  return (
    <main className="grid min-h-dvh place-items-center p-5 sm:p-10">
      <section className="w-full max-w-md overflow-hidden rounded-3xl bg-white shadow-lg">
        <header className="pitch">
          <img src={pitch} alt="" className="w-full" />
          <h1 className="absolute top-5 left-5 text-xl min-[380px]:top-6 min-[380px]:left-7 min-[380px]:text-2xl font-bold tracking-tight">
            Krikbuzz <span>Live</span>
          </h1>
        </header>
        <div className="space-y-5 p-7 sm:p-8">
          <div>
            <p className="font-mono text-xs font-bold tracking-widest uppercase">Connection check</p>
            <h2 role="status" className="mt-2 text-3xl font-semibold tracking-tight">
              {messages[status]}
            </h2>
          </div>
          <p className="text-sm leading-6 text-slate-600">
            {status === "error"
              ? "Check that the development server is running, then try again."
              : "This checks the match API. The simulator and live scores are still in development."}
          </p>
          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-200 pt-5">
            <a className="font-mono text-sm underline underline-offset-4" href="/api/health">
              GET /api/health
            </a>
            <button type="button" disabled={status === "checking"}
              onClick={() => setAttempt(value => value + 1)}
              className="min-h-11 cursor-pointer rounded-full bg-emerald-950 px-5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60">
              {status === "error" ? "Try again" : "Check again"}
            </button>
          </div>
        </div>
      </section>
    </main>
  );
}
