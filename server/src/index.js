export { Accounts } from "./accounts.js";
export { MatchCoordinator } from "./match-coordinator.js";

export default {
  async fetch(request, env) {
    const { pathname, searchParams } = new URL(request.url);
    const simulate = pathname === "/api/matches/demo/simulate";
    const auth = ["/api/auth/signup", "/api/auth/login", "/api/auth/me", "/api/auth/logout"].includes(pathname);
    if (auth || simulate) {
      const method = pathname === "/api/auth/me" ? "GET" : "POST";
      if (request.method !== method) return new Response(null, { status: 405, headers: { Allow: method } });
      if (simulate && !request.headers.has("Authorization")) {
        return Response.json({ error: "Login required." }, { status: 401 });
      }
      const accounts = env.ACCOUNTS.getByName("accounts");
      if (auth) return accounts.fetch(request);
      const identity = await accounts.fetch(new Request(new URL("/api/auth/me", request.url), {
        headers: { Authorization: request.headers.get("Authorization") },
      }));
      if (!identity.ok) return identity;
      const { user } = await identity.json();
      if (user.role !== "admin") return Response.json({ error: "Admin only." }, { status: 403 });
      // Strip credentials and any client-supplied scoring data before forwarding.
      return env.MATCHES.getByName("demo").fetch(new Request(request.url, { method: "POST" }));
    }

    const health = pathname === "/api/health";
    const history = pathname === "/api/matches/demo/balls";

    const socket = pathname === "/ws";
    if (!socket && !health && !history && pathname !== "/api/matches") {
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
