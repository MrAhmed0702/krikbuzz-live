import { localBlock, moderate } from "./moderation.js";

function json(data, status = 200, headers = {}) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

const historyLimit = 50;
const windowMs = 10000;

export class ChatRoom {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY, author TEXT NOT NULL, text TEXT NOT NULL, sent INTEGER NOT NULL
    )`);
    this.sql.exec("CREATE TABLE IF NOT EXISTS attempts (fan TEXT NOT NULL, at INTEGER NOT NULL)");
    this.sql.exec("CREATE INDEX IF NOT EXISTS by_time ON attempts(at)");
    this.sql.exec("CREATE INDEX IF NOT EXISTS by_fan ON attempts(fan,at)");
  }

  history() {
    return this.sql.exec(`SELECT id, author, text, sent AS timestamp FROM messages
      ORDER BY id DESC LIMIT ?`, historyLimit).toArray().reverse();
  }

  async fetch(request) {
    if (new URL(request.url).pathname === "/ws/chat") {
      const [client, server] = Object.values(new WebSocketPair());
      this.ctx.acceptWebSocket(server);
      // No await between registration and the ordered snapshot.
      server.send(JSON.stringify({ type: "history", messages: this.history() }));
      return new Response(null, { status: 101, webSocket: client });
    }
    if (request.method === "GET") return json({ messages: this.history() });
    const { user, text: raw } = await request.json();
    if (user?.role !== "fan" || !user.id) return json({ error: "Fans only." }, 403);
    const text = typeof raw === "string" ? raw.trim() : "";
    if (!text || text.length > 280 || /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(text) ||
        !text.replace(/[\s\p{Cf}]/gu, ""))
      return json({ error: "Write one line of 1–280 characters." }, 400);

    // Reserve a slot before asynchronous moderation, including rejected attempts.
    const now = Date.now();
    this.sql.exec("DELETE FROM attempts WHERE at<=?", now - windowMs);
    const [usage] = this.sql.exec("SELECT COUNT(*) AS n, MIN(at) AS oldest FROM attempts WHERE fan=?", user.id);
    if (usage.n >= 5) {
      const wait = Math.ceil((usage.oldest + windowMs - now) / 1000);
      return json({ error: "Slow down. Try again in " + wait + "s." }, 429, { "Retry-After": String(wait) });
    }
    this.sql.exec("INSERT INTO attempts VALUES (?,?)", user.id, now);
    try {
      if (!await moderate(text, this.env))
        return json({ error: "Message blocked. Keep it respectful." }, 422);
    } catch (error) {
      // Log only fixed categories. Provider errors may contain private input.
      const reason = error?.message === "Model timeout" || error?.name === "TimeoutError" ? "timeout"
        : error?.message === "Invalid model output" ? "invalid_output"
        : error?.message === "Invalid moderation verdict" ? "invalid_verdict"
        : "provider_error";
      console.warn("Chat moderation unavailable", { reason });
      return json({ error: "Moderation unavailable. Message withheld." }, 503);
    }

    const author = localBlock(user.name) ? "Fan" : user.name;
    const [message] = this.sql.exec(`INSERT INTO messages(author,text,sent) VALUES(?,?,?)
      RETURNING id,author,text,sent AS timestamp`, author, text, Date.now());
    this.sql.exec("DELETE FROM messages WHERE id<=?", message.id - historyLimit);
    const payload = JSON.stringify({ type: "chat", message });
    for (const socket of this.ctx.getWebSockets()) {
      if (socket.readyState !== 1) continue;
      try { socket.send(payload); }
      catch { try { socket.close(1011, "Send failed"); } catch { /* disconnected */ } }
    }
    return json({ message, moderation: this.env.AI || this.env.CHAT_AI_TOKEN ? "workers-ai" : "local" }, 201);
  }

  webSocketMessage(socket) {
    socket.close(1008, "Use HTTP to send chat");
  }

  // Complete the peer-initiated close handshake before a viewer rejoins.
  webSocketClose(socket) {
    socket.close(1000, "Closed");
  }

  webSocketError(socket) {
    socket.close(1011, "Chat disconnected");
  }
}
