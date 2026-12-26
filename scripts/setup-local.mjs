import { randomBytes } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { passwordHash } from "../server/src/accounts.js";

const production = process.argv.includes("--production");
const directory = join(homedir(), ".krikbuzz-live");
const email = "admin@krikbuzz.invalid";
const password = randomBytes(18).toString("base64url");
const salt = randomBytes(16).toString("base64url");
const hash = await passwordHash(password, salt);
const vars = [
  "JWT_SECRET=" + randomBytes(48).toString("base64url"),
  "ADMIN_EMAIL=" + email, "ADMIN_SALT=" + salt, "ADMIN_HASH=" + hash,
];
if (production) {
  // First deployment only. JSON avoids shell expansion and stays outside the project.
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const file = join(directory, "worker-secrets.json");
  const secrets = Object.fromEntries(vars.map(entry => entry.split("=")));
  try {
    await writeFile(file, JSON.stringify(secrets) + "\n", { flag: "wx", mode: 0o600 });
    console.log("Created private Worker secrets outside the repo. Nothing uploaded.");
    console.log("Save privately. Do not share or screenshot.\nAdmin email:", email, "\nAdmin password:", password);
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    console.error("Worker secrets file already exists. Preserved. No credentials generated for use.");
    process.exitCode = 1;
  }
} else {
  try {
    await writeFile(".dev.vars", vars.join("\n") + "\n", { flag: "wx", mode: 0o600 });
    console.log("Local admin (save privately)\nEmail:", email, "\nPassword:", password);
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    console.log("Existing .dev.vars preserved. See README if authentication settings are missing.");
  }
}
