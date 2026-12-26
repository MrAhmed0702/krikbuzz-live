import { recapFacts, scorebookRecap, summarize } from "./recap.js";
import { Commentary } from "./commentary.js";
import { answerQuestion } from "./ask.js";
import { Predictions } from "./predictions.js";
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
  constructor(ctx, env = {}) {
    this.ctx = ctx;
    this.storage = ctx.storage;
    this.sql = ctx.storage.sql;
    this.ai = env.AI;
    this.commentary = new Commentary(this.sql, this.ai);
    this.sql.exec("CREATE TABLE IF NOT EXISTS asks (fan TEXT, at INTEGER)");
    this.sql.exec("CREATE INDEX IF NOT EXISTS asks_by_time ON asks(at)");
    this.sql.exec("CREATE INDEX IF NOT EXISTS asks_by_fan ON asks(fan)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS recaps (innings INTEGER PRIMARY KEY, seq INTEGER, body TEXT)");
    this.picks = new Predictions(this.sql);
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
    // Only admin transitions write this row. Later deliveries own their deadline.
    this.sql.exec(`CREATE TABLE IF NOT EXISTS simulation (
      id INTEGER PRIMARY KEY CHECK(id=1), paused INTEGER, seq INTEGER, deadline INTEGER)`);
    const [control] = this.sql.exec("SELECT * FROM simulation WHERE id=1");
    this.paused = control?.paused === 1;
    this.dueAt = control && control.seq === (last?.seq ?? 0)
      ? control.deadline : last?.due_at ?? 0;
    this.cycleStart = last?.cycle_start ?? 1;
    this.match = createMatch();
    if (last) {
      const rows = this.sql.exec(
        "SELECT seq, event FROM deliveries WHERE seq >= ? ORDER BY seq",
        this.cycleStart,
      );
      for (const row of rows) {
        const ball = JSON.parse(row.event);
        this.last = ball;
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
    const path = new URL(request.url).pathname;
    if (path === "/api/matches/demo/recaps" && request.method === "GET") {
      return Response.json({ recaps: this.recaps() }, { headers });
    }
    if (path === "/api/matches/demo/ask" && request.method === "POST") {
      const { id, question } = await request.json();
      const now = Date.now();
      this.sql.exec("DELETE FROM asks WHERE at<=?", now - 60000);
      const [row] = this.sql.exec("SELECT COUNT(*) AS n FROM asks WHERE fan=?", id);
      if (row.n >= 10) return Response.json({ error: "Ask limit reached. Try again in a minute." }, { status: 429, headers });
      this.sql.exec("INSERT INTO asks VALUES(?,?)", id, now);
      // Pin one immutable snapshot before inference. No client scores are trusted.
      const last = this.last && { ...this.last, ...this.commentary.describe(this.last) };
      return Response.json(await answerQuestion(question, this.match, last, this.ai), { headers });
    }
    if (request.method === "POST" && path.startsWith("/api/matches/demo/simulation/")) {
      return this.control(path.split("/").at(-1));
    }
    if (path.endsWith("/leaderboard") || path.endsWith("/predictions")) {
      const { user, pick } = request.method === "POST" ? await request.json() : {};
      if (path.endsWith("/leaderboard"))
        return Response.json(this.picks.read(this.match, this.last, user?.id), { headers });
      if (user?.role !== "fan") return new Response(null, { status: 403 });
      const [status, result] = this.picks.submit(user, pick, this.match, this.last);
      return Response.json(result, { status, headers });
    }
    if (request.method === "POST" && new URL(request.url).pathname === "/api/matches/demo/simulate") {
      const ball = await this.advance(true);
      return Response.json({ ball }, { headers });
    }
    // A first read starts the clock. Later readers never postpone an alarm.
    if (!this.paused && (await this.storage.getAlarm()) === null) {
      await this.storage.setAlarm(this.dueAt || Date.now() + INTERVAL_MS);
    }

    const url = new URL(request.url);
    const match = this.match;
    const lastSeq = match.score.lastSeq;
    const enhanced = url.searchParams.get("commentary") === "1";
    if (url.pathname === "/api/matches") {
      const snapshot = {
        id: match.matchId,
        ...match,
        recent: this.sql.exec("SELECT event FROM deliveries WHERE seq >= ? AND seq <= ? ORDER BY seq DESC LIMIT 80",
          this.cycleStart, lastSeq).toArray().reverse().map(row => {
            const event = JSON.parse(row.event);
            return { ...event, ...this.commentary.describe(event) };
          }),
        lastSeq,
        scoreboard: getScoreboard(match.score),
        target: getTarget(match),
        result: getMatchResult(match),
      };
      return Response.json({ matches: [snapshot] }, { headers });
    }

    const since = Number(url.searchParams.get("since"));
    if (url.pathname === "/ws") return this.subscribe(since, lastSeq, enhanced, url.searchParams.get("recaps") === "1");
    return historyResponse(this.sql, since, lastSeq, enhanced ? this.commentary : null);
  }

  // Keep one finished innings per side so the final recap survives the loop.
  recaps() {
    return this.sql.exec("SELECT body FROM recaps ORDER BY seq DESC").toArray()
      .map(row => JSON.parse(row.body));
  }

  publishRecaps() {
    this.broadcast(JSON.stringify({ type: "recaps", recaps: this.recaps() }), "recaps");
  }

  subscribe(since, through, enhanced, includeRecaps) {
    const [client, server] = Object.values(new WebSocketPair());
    const tags = enhanced ? ["commentary"] : [];
    if (includeRecaps) tags.push("recaps");
    this.ctx.acceptWebSocket(server, tags);
    const response = new Response(null, { status: 101, webSocket: client });

    // There is no await between registration, SQLite replay and the ready frame.
    // Bound the synchronous work even for a viewer returning after several days.
    if (since > through) {
      server.close(4009, "Refresh snapshot");
      return response;
    }
    const end = Math.min(through, since + 256);
    const rows = this.sql.exec(
      "SELECT seq, event FROM deliveries WHERE seq > ? AND seq <= ? ORDER BY seq",
      since, end,
    );
    let cursor = since;
    for (const row of rows) {
      if (row.seq !== cursor + 1) break;
      server.send(row.event);
      cursor = row.seq;
    }
    if (cursor !== end) server.close(1011, "History gap");
    else if (end < through) server.close(4008, "Continue replay");
    else {
      // Refresh the visible window, including lines completed during a disconnect.
      if (enhanced) {
        const updates = this.sql.exec("SELECT event FROM deliveries WHERE seq>=? AND seq<=? ORDER BY seq",
          Math.max(through - 79, this.cycleStart), through).toArray().map(row => {
            const ball = JSON.parse(row.event);
            return { seq: ball.seq, ...this.commentary.describe(ball) };
          });
        server.send(JSON.stringify({ type: "commentary", updates }));
      }
      if (includeRecaps) server.send(JSON.stringify({ type: "recaps", recaps: this.recaps() }));
      server.send(JSON.stringify({ type: "ready", through }));
    }
    return response;
  }

  webSocketMessage(socket) {
    socket.close(1008, "Read-only match feed");
  }

  // Complete the peer-initiated close handshake before a viewer rejoins.
  webSocketClose(socket) {
    socket.close(1000, "Closed");
  }

  webSocketError(socket) {
    socket.close(1011, "Connection error");
  }

  async control(action) {
    const seq = this.match.score.lastSeq;
    let deadline = await this.storage.getAlarm();
    if ((action === "pause" && (!this.paused || deadline !== null)) ||
        (action === "start" && (this.paused || deadline === null))) {
      const paused = action === "pause";
      const next = paused ? 0 : Date.now() + INTERVAL_MS;
      await this.storage.transaction(async () => {
        this.sql.exec("INSERT OR REPLACE INTO simulation VALUES (1, ?, ?, ?)",
          Number(paused), seq, next);
        if (paused) await this.storage.deleteAlarm();
        else await this.storage.setAlarm(next);
      });
      this.paused = paused;
      this.dueAt = next;
      deadline = next || null;
    }
    const mode = this.paused ? "Paused" : deadline === null ? "Idle" : "Running";
    return Response.json({ mode, seq, nextAt: deadline }, { headers });
  }

  async alarm() {
    if (this.paused) return;
    await this.advance(false);
  }

  async advance(manual) {
    const now = Date.now();
    if (!manual && now < this.dueAt) {
      await this.storage.setAlarm(this.dueAt);
      return;
    }

    const restart = this.match.phase === "COMPLETE";
    const before = restart ? startNextCycle(this.match) : this.match;
    const ball = generateDelivery(before);
    const next = applyMatchDelivery(before, ball);
    const cycleStart = restart ? ball.seq : this.cycleStart;
    const dueAt = this.paused ? 0 : now + INTERVAL_MS;

    // A final first-innings ball belongs to the side that just finished batting.
    const score = before.phase !== next.phase && ball.innings === 1
      ? next.firstInningsScore
      : next.score;
    const event = { type: "ball", ...ball, timestamp: now, score };

    Object.assign(event, this.commentary.describe(event));
    const facts = before.phase !== next.phase ? recapFacts(next, ball.innings) : null;
    let payload;
    await this.storage.transaction(async () => {
      event.leaderboard = this.picks.settle(event, next, cycleStart);
      if (event.leaderboard) event.scoringVersion = 2;
      payload = JSON.stringify(event);
      this.sql.exec(
        "INSERT INTO deliveries (seq, cycle_start, due_at, event) VALUES (?, ?, ?, ?)",
        ball.seq, cycleStart, dueAt, payload,
      );
      if (facts) {
        this.sql.exec("INSERT OR REPLACE INTO recaps VALUES(?,?,?)",
          facts.innings, facts.seq, JSON.stringify(scorebookRecap(facts)));
      }
      if (!this.paused) await this.storage.setAlarm(dueAt);
    });

    // A failed transaction must leave the in-memory score unchanged too.
    this.last = event;
    this.match = next;
    this.cycleStart = cycleStart;
    this.dueAt = dueAt;
    this.broadcast(payload);
    if (facts) {
      this.publishRecaps();
      if (this.ai) this.ctx.waitUntil(summarize(facts, this.ai).then(recap => {
        // A late result cannot replace a newer innings from a different match.
        const [saved] = this.sql.exec("UPDATE recaps SET body=? WHERE innings=? AND seq=? RETURNING seq",
          JSON.stringify(recap), facts.innings, facts.seq);
        if (saved) this.publishRecaps();
      }).catch(() => { /* Keep the committed scorebook version. */ }));
    }
    // Queue inference only after the score is committed and broadcast.
    if (this.ai && event.commentarySource !== "workers-ai") {
      this.ctx.waitUntil(this.commentary.generate(event).then(line => {
        if (line) this.broadcast(JSON.stringify({
          type: "commentary", updates: [{ seq: event.seq, ...line }],
        }), "commentary");
      }).catch(() => { /* Verified scorebook text remains visible. */ }));
    }
    return event;
  }

  broadcast(payload, tag) {
    for (const socket of this.ctx.getWebSockets(tag)) {
      if (socket.readyState !== 1) continue;
      try {
        socket.send(payload);
      } catch {
        // Isolate a broken viewer from the rest of the broadcast.
        try { socket.close(1011, "Send failed"); } catch { /* already gone */ }
      }
    }
  }
}

// Freeze the upper bound at request time. Send all rows in bounded chunks.
function historyResponse(sql, since, through, commentary) {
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
      controller.enqueue(encoder.encode(prefix + rows.map(row => {
        if (!commentary) return row.event;
        const ball = JSON.parse(row.event);
        return JSON.stringify({ ...ball, ...commentary.describe(ball) });
      }).join(",")));
    },
  });
  return new Response(stream, {
    headers: { ...headers, "Content-Type": "application/json" },
  });
}
