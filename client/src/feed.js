import { applyMatchDelivery, startNextCycle } from "../../server/src/cricket/match.js";

// Keep the state and cursor together. A wide advances seq even when overs stay still.
export function createFeed(snapshot) {
  let { recent = [], ...match } = snapshot;
  const pending = new Map();
  return {
    get current() { return match; },
    get recent() { return recent; },
    get hasGap() { return pending.size > 0; },
    annotate(updates) {
      const lines = new Map(updates.map(line => [line.seq, line]));
      recent = recent.map(ball => {
        const line = lines.get(ball.seq);
        if (!line || typeof line.commentary !== "string") return ball;
        return { ...ball, commentary: line.commentary, commentarySource: line.commentarySource };
      });
    },
    receive(ball) {
      if (ball.type !== "ball" || !Number.isSafeInteger(ball.seq)) throw new Error("Bad frame");
      if (ball.seq <= match.score.lastSeq) return;
      pending.set(ball.seq, ball);
      while (pending.has(match.score.lastSeq + 1)) {
        const next = pending.get(match.score.lastSeq + 1);
        const before = match.phase === "COMPLETE" ? startNextCycle(match) : match;
        match = applyMatchDelivery(before, next);
        recent = next.cycle === recent.at(-1)?.cycle ? [...recent.slice(-79), next] : [next];
        pending.delete(next.seq);
      }
    },
  };
}

export function watchDemo(onMatch, onStatus) {
  const controller = new AbortController();
  let feed, socket, timer, watchdog;
  let retries = 0;

  function retry() {
    if (controller.signal.aborted) return;
    onStatus("Reconnecting");
    const ceiling = Math.min(10000, 500 * 2 ** retries++);
    timer = setTimeout(connect, ceiling * (0.5 + Math.random() / 2));
  }

  async function connect() {
    try {
      if (!feed) {
        const response = await fetch("/api/matches", {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]),
        });
        if (!response.ok) throw new Error("Snapshot failed");
        const { matches } = await response.json();
        if (controller.signal.aborted) return;
        const { id, scoreboard, result, lastSeq, target, ...match } = matches[0];
        if (lastSeq !== match.score.lastSeq) throw new Error("Stale cursor");
        feed = createFeed(match);
        onMatch({ match, recent: feed.recent });
      }

      onStatus("Catching up");
      const url = new URL("/ws?matchId=demo&commentary=1&since=" + feed.current.score.lastSeq, location.href);
      url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(url);
      socket = ws;
      function armTimeout() {
        clearTimeout(watchdog);
        watchdog = setTimeout(() => ws.close(4000, "Feed stalled"), 15000);
      }
      armTimeout();
      ws.onmessage = ({ data }) => {
        if (controller.signal.aborted || ws.readyState !== WebSocket.OPEN) return;
        armTimeout();
        try {
          const frame = JSON.parse(data);
          if (frame.type === "ready") {
            if (frame.through !== feed.current.score.lastSeq || feed.hasGap) {
              ws.close(4001, "Incomplete replay");
              return;
            }
            retries = 0;
            onStatus("Live");
            return;
          }
          if (frame.type === "commentary") feed.annotate(frame.updates);
          else feed.receive(frame);
          onMatch({ match: feed.current, recent: feed.recent });
          if (feed.hasGap) ws.close(4001, "Request missing balls");
        } catch {
          ws.close(4002, "Invalid delivery");
        }
      };
      ws.onclose = ({ code }) => {
        clearTimeout(watchdog);
        if (controller.signal.aborted) return;
        if (code === 4009) feed = undefined;
        if (code === 4008) timer = setTimeout(connect, 0);
        else retry();
      };
    } catch {
      retry();
    }
  }

  connect();
  return () => {
    controller.abort();
    clearTimeout(timer);
    clearTimeout(watchdog);
    socket?.close();
  };
}
