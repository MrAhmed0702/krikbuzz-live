export { MatchCoordinator } from "./match-coordinator.js";

export default {
  async fetch(request, env) {
    const { pathname, searchParams } = new URL(request.url);
    const health = pathname === "/api/health";
    const history = pathname === "/api/matches/demo/balls";

    if (!health && !history && pathname !== "/api/matches") {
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

    if (history) {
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
