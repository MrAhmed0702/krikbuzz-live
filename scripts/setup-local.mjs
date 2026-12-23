import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { passwordHash } from "../server/src/accounts.js";

const email = "admin@krikbuzz.invalid";
const password = randomBytes(18).toString("base64url");
const salt = randomBytes(16).toString("base64url");
const hash = await passwordHash(password, salt);
const vars = [
  "JWT_SECRET=" + randomBytes(48).toString("base64url"),
  "ADMIN_EMAIL=" + email, "ADMIN_SALT=" + salt, "ADMIN_HASH=" + hash,
];
try {
  await writeFile(".dev.vars", vars.join("\n") + "\n", { flag: "wx", mode: 0o600 });
  console.log("Local admin (save privately)\nEmail:", email, "\nPassword:", password);
} catch (error) {
  if (error.code !== "EEXIST") throw error;
  console.log("Existing .dev.vars preserved. See README if authentication settings are missing.");
}
