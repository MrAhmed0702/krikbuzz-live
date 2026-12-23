import { generateDelivery } from "./cricket/generator.js";
import {
  applyMatchDelivery,
  createMatch,
  getMatchResult,
  getTarget,
  startNextCycle,
} from "./cricket/match.js";
import { createScore, getScoreboard } from "./cricket/scoring.js";

const INTERVAL_MS = 2800;
const headers = { "Cache-Control": "no-store" };

export class MatchCoordinator {
  constructor(ctx) {
    this.storage = ctx.storage;
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS deliveries (
      seq INTEGER PRIMARY KEY,
      cycle_start INTEGER NOT NULL,
      due_at INTEGER NOT NULL,
      event TEXT NOT NULL
    )`);

    // Restore the latest cycle, including both batting cards, without rerolling.
    const [last] = this.sql.exec(
      "SELECT seq, cycle_start, due_at FROM deliveries ORDER BY seq DESC LIMIT 1",
    );
    this.dueAt = last?.due_at ?? 0;
    this.cycleStart = last?.cycle_start ?? 1;
    this.match = createMatch();
    if (last) {
      const rows = this.sql.exec(
        "SELECT seq, event FROM deliveries WHERE seq >= ? ORDER BY seq",
        this.cycleStart,
      );
      for (const row of rows) {
        const ball = JSON.parse(row.event);
        if (row.seq === this.cycleStart) {
          this.match.cycle = ball.cycle;
          this.match.score = createScore(row.seq - 1);
        }
        this.match = applyMatchDelivery(this.match, ball);
      }
      if (this.match.score.lastSeq !== last.seq) throw new Error("Incomplete replay");
    }
  }

  async fetch(request) {
    // A first read starts the clock. Later readers never postpone an alarm.
    if ((await this.storage.getAlarm()) === null) {
      await this.storage.setAlarm(this.dueAt || Date.now() + INTERVAL_MS);
    }

    const url = new URL(request.url);
    const match = this.match;
    const lastSeq = match.score.lastSeq;
    if (url.pathname === "/api/matches") {
      const snapshot = {
        id: match.matchId,
        ...match,
        lastSeq,
        scoreboard: getScoreboard(match.score),
        target: getTarget(match),
        result: getMatchResult(match),
      };
      return Response.json({ matches: [snapshot] }, { headers });
    }

    const since = Number(url.searchParams.get("since"));
    return historyResponse(this.sql, since, lastSeq);
  }

  async alarm() {
    const now = Date.now();
    if (now < this.dueAt) {
      await this.storage.setAlarm(this.dueAt);
      return;
    }

    const restart = this.match.phase === "COMPLETE";
    const before = restart ? startNextCycle(this.match) : this.match;
    const ball = generateDelivery(before);
    const next = applyMatchDelivery(before, ball);
    const cycleStart = restart ? ball.seq : this.cycleStart;
    const dueAt = now + INTERVAL_MS;

    // A final first-innings ball belongs to the side that just finished batting.
    const score = before.phase !== next.phase && ball.innings === 1
      ? next.firstInningsScore
      : next.score;
    const event = { type: "ball", ...ball, timestamp: now, score };

    await this.storage.transaction(async () => {
      this.sql.exec(
        "INSERT INTO deliveries (seq, cycle_start, due_at, event) VALUES (?, ?, ?, ?)",
        ball.seq, cycleStart, dueAt, JSON.stringify(event),
      );
      await this.storage.setAlarm(dueAt);
    });

    // A failed transaction must leave the in-memory score unchanged too.
    this.match = next;
    this.cycleStart = cycleStart;
    this.dueAt = dueAt;
  }
}

// Freeze the upper bound at request time. Send all rows in bounded chunks.
function historyResponse(sql, since, through) {
  let cursor = since;
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode('{"balls":['));
    },
    pull(controller) {
      if (cursor >= through) {
        controller.enqueue(encoder.encode("]}"));
        controller.close();
        return;
      }
      const rows = sql.exec(
        "SELECT seq, event FROM deliveries WHERE seq > ? AND seq <= ? ORDER BY seq LIMIT 128",
        cursor, through,
      ).toArray();
      if (!rows.length) throw new Error("Missing delivery history");
      const prefix = cursor === since ? "" : ",";
      for (const row of rows) {
        if (row.seq !== cursor + 1) throw new Error("Delivery gap");
        cursor = row.seq;
      }
      controller.enqueue(encoder.encode(prefix + rows.map(row => row.event).join(",")));
    },
  });
  return new Response(stream, {
    headers: { ...headers, "Content-Type": "application/json" },
  });
}
