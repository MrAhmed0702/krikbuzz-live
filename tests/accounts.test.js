import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import worker, { Accounts } from "../server/src/index.js";
import { passwordHash } from "../server/src/accounts.js";

const signup = "/api/auth/signup";
const login = "/api/auth/login";
const me = "/api/auth/me";
const simulate = "/api/matches/demo/simulate";
const fan = { name: "Fan", email: "FAN@example.org", password: "long demo password" };
let db, env, forward;

beforeEach(() => {
  db = new DatabaseSync(":memory:");
  const ctx = { storage: { sql: { exec: (q, ...args) => db.prepare(q).all(...args) } } };
  forward = vi.fn(() => Response.json({ ball: { seq: 2 } }));
  env = {
    JWT_SECRET: crypto.randomUUID(), ADMIN_EMAIL: "admin@example.org",
    ACCOUNTS: { getByName: () => new Accounts(ctx, env) },
    MATCHES: { getByName: () => ({ fetch: forward }) },
  };
});
afterEach(() => { db.close(); vi.restoreAllMocks(); });

function call(path, body, token, method = path === me ? "GET" : "POST") {
  return worker.fetch(new Request("https://example.test" + path, {
    method, headers: { "Content-Type": "application/json", ...(token && { Authorization: "Bearer " + token }) },
    body: body && JSON.stringify(body),
  }), env);
}

test("signup persists a fan, normalizes email and keeps password material private", async () => {
  const response = await call(signup, fan);
  expect(response.status).toBe(201);
  const { token, user } = await response.json();
  expect(user).toEqual({ id: expect.any(String), name: "Fan", role: "fan", email: "fan@example.org" });
  expect(db.prepare("SELECT hash FROM fans").get().hash).not.toBe(fan.password);
  expect(await (await call(me, null, token)).json()).toEqual({ user });
  expect((await call(signup, { ...fan, email: user.email })).status).toBe(409);
  expect((await call(login, { ...fan, password: "wrong password" })).status).toBe(401);
  expect((await call(login, { ...fan, email: user.email })).status).toBe(200);
});

test("signup cannot choose a role or reserve the configured admin", async () => {
  expect((await call(signup, { ...fan, role: "admin" })).status).toBe(403);
  expect((await call(signup, { ...fan, email: env.ADMIN_EMAIL })).status).toBe(403);
  expect((await call(signup, { ...fan, password: "short" })).status).toBe(400);
  expect((await call(signup, { ...fan, email: "invalid" })).status).toBe(400);
  expect((await call(signup, null, null, "GET")).status).toBe(405);
});

test("missing, invalid, fan and revoked sessions never reach the simulator", async () => {
  const { token } = await (await call(signup, fan)).json();
  expect((await call(simulate)).status).toBe(401);
  expect((await call(simulate, null, token + "x")).status).toBe(401);
  expect((await call(simulate, { role: "admin" }, token)).status).toBe(403);
  expect((await call("/api/auth/logout", null, token)).status).toBe(200);
  expect((await call(simulate, null, token)).status).toBe(401);
  expect(forward).not.toHaveBeenCalled();
});

test("admin can trigger one delivery without supplying its outcome", async () => {
  env.ADMIN_SALT = "AAAAAAAAAAAAAAAAAAAAAA";
  env.ADMIN_HASH = await passwordHash(fan.password, env.ADMIN_SALT);
  const { user, token } = await (await call(login, { ...fan, email: env.ADMIN_EMAIL })).json();
  expect(user.role).toBe("admin");
  expect((await call(simulate, { batterRuns: 6 }, token)).status).toBe(200);
  expect(forward).toHaveBeenCalledOnce();
  const request = forward.mock.calls[0][0];
  expect(request.body).toBeNull();
  expect(request.headers.has("Authorization")).toBe(false);
});

test("expired server session is denied", async () => {
  const { token } = await (await call(signup, fan)).json();
  db.exec("UPDATE sessions SET expires = 0");
  expect((await call(me, null, token)).status).toBe(401);
});

test("missing secrets disable account creation and repeated attempts get throttled", async () => {
  const key = env.JWT_SECRET;
  env.JWT_SECRET = "";
  expect((await call(signup, fan)).status).toBe(503);
  env.JWT_SECRET = key;
  for (let i = 0; i < 20; i++) expect((await call(login, {})).status).toBe(400);
  expect((await call(login, fan)).status).toBe(429);
});
