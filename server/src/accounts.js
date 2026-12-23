import { SignJWT, jwtVerify, base64url } from "jose";

const headers = { "Cache-Control": "no-store" };
const reply = (value, status = 200) =>
  Response.json(value, { status, headers });
const denied = () => reply({ error: "Please sign in again." }, 401);
const utf8 = new TextEncoder();
const lifetime = 3600;

export async function passwordHash(password, salt) {
  const key = await crypto.subtle.importKey(
    "raw",
    utf8.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: base64url.decode(salt),
      iterations: 600000,
      hash: "SHA-256",
    },
    key,
    256,
  );
  return base64url.encode(new Uint8Array(bits));
}

function equalHash(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Keep account writes and expensive password checks separate from the match clock.
export class Accounts {
  constructor(ctx, env) {
    this.sql = ctx.storage.sql;
    this.env = env;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS fans (
      id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
      salt TEXT NOT NULL, hash TEXT NOT NULL
    )`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires INTEGER NOT NULL
    )`);
    this.sql.exec("CREATE INDEX IF NOT EXISTS expiry ON sessions(expires)");
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS attempts (ip TEXT PRIMARY KEY, until_ms INTEGER, hits INTEGER)",
    );
  }

  async fetch(request) {
    const path = new URL(request.url).pathname;
    const { JWT_SECRET, ADMIN_EMAIL, ADMIN_HASH, ADMIN_SALT } = this.env;
    const secret = utf8.encode(JWT_SECRET ?? "");
    if (
      !request.headers.has("Authorization") &&
      !["/api/auth/login", "/api/auth/signup"].includes(path)
    )
      return denied();
    if (secret.length < 32)
      return reply(
        {
          error:
            "Account setup required. Run npm run setup:local and restart Vite.",
        },
        503,
      );
    const adminEmail = ADMIN_EMAIL?.trim().toLowerCase();
    const admin =
      adminEmail && ADMIN_HASH && ADMIN_SALT
        ? {
            id: "admin",
            email: adminEmail,
            name: "Match admin",
            salt: ADMIN_SALT,
            hash: ADMIN_HASH,
          }
        : null;
    const now = Math.floor(Date.now() / 1000);

    if (path === "/api/auth/me" || path === "/api/auth/logout") {
      const token = /^Bearer (\S+)$/i.exec(
        request.headers.get("Authorization"),
      )?.[1];
      if (!token) return denied();
      let claims;
      try {
        ({ payload: claims } = await jwtVerify(token, secret, {
          algorithms: ["HS256"],
          issuer: "krikbuzz",
          audience: "demo",
          requiredClaims: ["sub", "exp", "jti"],
        }));
      } catch {
        return denied();
      }
      const [session] = this.sql.exec(
        "SELECT user_id FROM sessions WHERE id=? AND expires>?",
        claims.jti,
        now,
      );
      if (session?.user_id !== claims.sub) return denied();
      if (path.endsWith("/logout")) {
        this.sql.exec("DELETE FROM sessions WHERE id=?", claims.jti);
        return reply({ ok: true });
      }
      const [row] =
        claims.sub === "admin"
          ? [admin]
          : this.sql.exec(
              "SELECT id,email,name FROM fans WHERE id=?",
              claims.sub,
            );
      if (!row || row.email !== claims.email) return denied();
      return reply({
        user: {
          id: row.id,
          email: row.email,
          name: row.name,
          role: row.id === "admin" ? "admin" : "fan",
        },
      });
    }

    const signup = path === "/api/auth/signup";
    if (!signup && path !== "/api/auth/login") return denied();
    const ip = request.headers.get("CF-Connecting-IP") || "local";
    this.sql.exec("DELETE FROM attempts WHERE until_ms <= ?", Date.now());
    const [rate] = this.sql.exec(
      `INSERT INTO attempts VALUES(?,?,1)
      ON CONFLICT(ip) DO UPDATE SET hits=hits+1 RETURNING hits`,
      ip,
      Date.now() + 60000,
    );
    if (rate.hits > 20)
      return reply({ error: "Too many attempts. Wait one minute." }, 429);
    if (
      !/^application\/json(?:;|$)/i.test(
        request.headers.get("Content-Type") || "",
      )
    ) {
      return reply({ error: "Send JSON." }, 415);
    }
    if (Number(request.headers.get("content-length")) > 4096)
      return reply({ error: "Request too large." }, 413);
    let body;
    try {
      const bytes = await request.bytes();
      if (bytes.length > 4096)
        return reply({ error: "Request too large." }, 413);
      body = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      return reply({ error: "Invalid JSON." }, 400);
    }
    const email =
      typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const password = body?.password;
    if (
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      typeof password !== "string" ||
      password.length < 10 ||
      password.length > 128 ||
      (signup && (!name || name.length > 50))
    ) {
      return reply(
        { error: "Check your email, name and password (10–128 characters)." },
        400,
      );
    }

    let row;
    if (signup) {
      if ("role" in body || email === adminEmail)
        return reply({ error: "Account unavailable." }, 403);
      const salt = base64url.encode(crypto.getRandomValues(new Uint8Array(16)));
      const hash = await passwordHash(password, salt);
      [row] = this.sql.exec(
        `INSERT INTO fans VALUES (?,?,?,?,?) ON CONFLICT(email) DO NOTHING
        RETURNING id,email,name`,
        crypto.randomUUID(),
        email,
        name,
        salt,
        hash,
      );
      if (!row) return reply({ error: "Email already registered." }, 409);
    } else {
      [row] =
        email === adminEmail
          ? [admin]
          : this.sql.exec("SELECT * FROM fans WHERE email=?", email);
      const hash = await passwordHash(
        password,
        row?.salt ?? "AAAAAAAAAAAAAAAAAAAAAA",
      );
      if (!row || !equalHash(hash, row.hash))
        return reply({ error: "Incorrect email or password." }, 401);
    }
    const user = {
      id: row.id,
      email: row.email,
      name: row.name,
      role: row.id === "admin" ? "admin" : "fan",
    };
    const session = crypto.randomUUID();
    const token = await new SignJWT({ email, role: user.role })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(user.id)
      .setJti(session)
      .setIssuer("krikbuzz")
      .setAudience("demo")
      .setIssuedAt(now)
      .setExpirationTime(now + lifetime)
      .sign(secret);
    this.sql.exec("DELETE FROM sessions WHERE expires<=?", now);
    this.sql.exec(
      "INSERT INTO sessions VALUES(?,?,?)",
      session,
      row.id,
      now + lifetime,
    );
    return reply({ token, user }, signup ? 201 : 200);
  }
}
