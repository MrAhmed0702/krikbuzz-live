export { ChatRoom } from "./chat.js";
export { Accounts } from "./accounts.js";
export { MatchCoordinator } from "./match-coordinator.js";

export default {
  async fetch(request, env) {
    const { pathname, searchParams } = new URL(request.url);
    const ask = pathname === "/api/matches/demo/ask";
    const chat = pathname === "/api/matches/demo/chat";
    if (pathname === "/ws/chat") {
      if (request.method !== "GET") return new Response(null, { status: 405, headers: { Allow: "GET" } });
      const ids = searchParams.getAll("matchId");
      if (ids.length !== 1 || ids[0] !== "demo") return new Response(null, { status: 404 });
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket")
        return new Response("WebSocket required", { status: 426 });
      return env.CHAT.getByName("demo").fetch(request);
    }
    if (chat && request.method === "GET") return env.CHAT.getByName("demo").fetch(new Request(request.url));
    const simulate = ["simulate", "simulation/start", "simulation/pause", "simulation/status"]
      .some(action => pathname === "/api/matches/demo/" + action);
    const auth = ["/api/auth/signup", "/api/auth/login", "/api/auth/me", "/api/auth/logout"].includes(pathname);
    const predict = pathname === "/api/matches/demo/predictions";
    const board = pathname === "/api/matches/demo/leaderboard";
    if (board && request.method === "GET" && !request.headers.has("Authorization"))
      return env.MATCHES.getByName("demo").fetch(new Request(request.url));
    if (auth || simulate || predict || board || chat || ask) {
      const method = board || pathname === "/api/auth/me" ? "GET" : "POST";
      if (request.method !== method) return new Response(null, { status: 405, headers: { Allow: chat ? "GET, POST" : method } });
      if (!auth && !request.headers.has("Authorization")) {
        return Response.json({ error: "Login required." }, { status: 401 });
      }
      const accounts = env.ACCOUNTS.getByName("accounts");
      if (auth) return accounts.fetch(request);
      const identity = await accounts.fetch(new Request(new URL("/api/auth/me", request.url), {
        headers: { Authorization: request.headers.get("Authorization") },
      }));
      if (!identity.ok) return identity;
      const { user } = await identity.json();
      if (chat || ask) {
        if (chat && user.role !== "fan") return Response.json({ error: "Fans only." }, { status: 403 });
        if (!/^application\/json(?:;|$)/i.test(request.headers.get("Content-Type") ?? ""))
          return Response.json({ error: "Send JSON." }, { status: 415 });
        let text;
        try {
          const reader = request.body.getReader();
          const decoder = new TextDecoder("utf-8", { fatal: true });
          let size = 0, body = "";
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > 4096) {
              reader.cancel().catch(() => {});
              return Response.json({ error: "Request too large." }, { status: 413 });
            }
            body += decoder.decode(value, { stream: true });
          }
          const input = JSON.parse(body + decoder.decode());
          text = ask ? input?.question : input?.text;
        } catch { return Response.json({ error: "Invalid JSON." }, { status: 400 }); }
        if (ask) {
          if (typeof text !== "string" || !text.trim() || text.length > 240)
            return Response.json({ error: "Enter a question of 1–240 characters." }, { status: 400 });
          return env.MATCHES.getByName("demo").fetch(new Request(request.url, {
            method: "POST", body: JSON.stringify({ id: user.id, question: text.trim() }),
          }));
        }
        const { id, name, role } = user;
        return env.CHAT.getByName("demo").fetch(new Request(request.url, {
          method: "POST", body: JSON.stringify({ user: { id, name, role }, text }),
        }));
      }
      if (predict || board) {
        if (predict && user.role !== "fan") return Response.json({ error: "Fans only." }, { status: 403 });
        let pick;
        if (predict) {
          try { pick = await request.json(); }
          catch { return Response.json({ error: "Invalid JSON." }, { status: 400 }); }
        }
        return env.MATCHES.getByName("demo").fetch(new Request(request.url, {
          method: "POST", body: JSON.stringify({ user, pick }),
        }));
      }
      if (user.role !== "admin") return Response.json({ error: "Admin only." }, { status: 403 });
      // Strip credentials and any client-supplied scoring data before forwarding.
      return env.MATCHES.getByName("demo").fetch(new Request(request.url, { method: "POST" }));
    }

    const health = pathname === "/api/health";
    const recaps = pathname === "/api/matches/demo/recaps";
    const history = pathname === "/api/matches/demo/balls";

    const socket = pathname === "/ws";
    if (!recaps && !socket && !health && !history && pathname !== "/api/matches") {
      return Response.json({ error: "Not found" }, { status: 404 });
    }

    if (request.method !== "GET") {
      return Response.json(
        { error: "Method not allowed" },
        { status: 405, headers: { Allow: "GET" } },
      );
    }

    if (health) {
      return Response.json(
        { status: "ok" },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    if (socket) {
      const ids = searchParams.getAll("matchId");
      if (ids.length !== 1 || ids[0] !== "demo") {
        return Response.json({ error: "Unknown match" }, { status: 404 });
      }
      if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
        return new Response("WebSocket required", { status: 426 });
      }
    }

    if (history || socket) {
      const values = searchParams.getAll("since");
      const cursor = values[0] ?? "0";
      if (values.length > 1 || !/^\d+$/.test(cursor) || !Number.isSafeInteger(Number(cursor))) {
        return Response.json({ error: "Invalid since cursor" }, { status: 400 });
      }
    }

    // Only the demo match exists. Unknown IDs cannot start more simulators.
    return env.MATCHES.getByName("demo").fetch(request);
  },
};
