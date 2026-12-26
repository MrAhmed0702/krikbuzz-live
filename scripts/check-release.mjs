// Read-only local checks after npm run check. Never print secret values.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parseEnv } from "node:util";
import assert from "node:assert/strict";

const read = path => readFileSync(path, "utf8");
const privateName = /(^|\/)(\.dev\.vars[^/]*|\.env(?:\..*)?|worker-secrets\.json|\.npmrc|.*\.(?:pem|key|p12|pfx)|dist|\.wrangler)(\/|$)/i;
const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
const tracked = git("ls-files", "-z").split("\0");
assert(!tracked.some(path => privateName.test(path) && path !== ".env.example"),
  "Private configuration or build output in Git index. Review git ls-files before release.");
const past = git("log", "--all", "--format=", "--name-only").split(/\r?\n/);
assert(!past.some(path => privateName.test(path) && path !== ".env.example"),
  "Possible private path in local Git history. Review before release.");
const worker = "dist/krikbuzz_live";
const config = JSON.parse(read(worker + "/wrangler.json"));
assert(config.name === "krikbuzz-live" && config.ai?.binding === "AI", "Check build name and AI binding");
assert(resolve(worker, config.assets.directory) === resolve("dist/client"), "Unexpected public directory");
for (const [name, className] of Object.entries({ MATCHES: "MatchCoordinator", CHAT: "ChatRoom", ACCOUNTS: "Accounts" })) {
  assert(config.durable_objects.bindings.some(b => b.name === name && b.class_name === className), "Missing " + name);
  assert(config.migrations.some(m => m.new_sqlite_classes?.includes(className)), "Check migration for " + name);
}
const local = existsSync(".dev.vars") ? parseEnv(read(".dev.vars")) : {};
const file = join(homedir(), ".krikbuzz-live", "worker-secrets.json");
const production = existsSync(file) ? JSON.parse(read(file)) : null;
if (production) {
  const names = ["ADMIN_EMAIL", "ADMIN_HASH", "ADMIN_SALT", "JWT_SECRET"];
  assert(Object.keys(production).sort().join() === names.join(), "Unexpected Worker secret names");
  assert(/^[^\s@]+@[^\s@]+$/.test(production.ADMIN_EMAIL), "Check admin email");
  for (const [name, length] of Object.entries({ JWT_SECRET: 64, ADMIN_SALT: 22, ADMIN_HASH: 43 })) {
    const value = production[name];
    assert(typeof value === "string" && value.length === length && /^[\w-]+$/.test(value) &&
      value !== local[name], "Expected fresh generated " + name);
  }
}
const secrets = [local, production].flatMap(vars => Object.entries(vars ?? {})
  .filter(([key, value]) => /SECRET|TOKEN|HASH|SALT|PASSWORD/.test(key) && value?.length >= 8)
  .map(([,value]) => value));
for (const name of readdirSync("dist/client", { recursive: true })) {
  assert(!privateName.test(name.replaceAll("\\","/")), "Private path in client build");
}
for (const name of ["dist/client", worker]) {
  for (const entry of readdirSync(name, { recursive: true, withFileTypes: true })) {
    if (entry.isDirectory()) continue;
    assert(!entry.isSymbolicLink(), "Unexpected build symlink");
    if (name === worker && entry.name === ".dev.vars") continue;
    const data = readFileSync(join(entry.parentPath, entry.name));
    assert(!secrets.some(secret => data.includes(secret)), "Secret value found in a deployable file");
  }
}
assert(read("dist/client/_headers").includes("Content-Security-Policy:") &&
  read("dist/client/sw.js").includes("const shell ="), "Missing static headers or offline shell");
console.log("Local path, build, binding and known-value checks passed. Remote secrets and history contents unverified.");
console.log(production ? "First-release file checked locally." : "No local production file. Verify Worker secret names separately.");
