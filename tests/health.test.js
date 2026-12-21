import { expect, test } from "vitest";
import worker from "../server/src/index.js";

const healthUrl = "https://example.test/api/health";

test("GET /api/health returns the exact public contract", async () => {
  const response = await worker.fetch(new Request(healthUrl));

  expect(response.status).toBe(200);
  expect(response.headers.get("Content-Type")).toContain("application/json");
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toEqual({ status: "ok" });
});

test("POST cannot stand in for GET", async () => {
  const response = await worker.fetch(new Request(healthUrl, { method: "POST" }));

  expect(response.status).toBe(405);
  expect(response.headers.get("Allow")).toBe("GET");
});

test("unknown API paths do not report a successful health check", async () => {
  const response = await worker.fetch(new Request("https://example.test/api/missing"));

  expect(response.status).toBe(404);
});
