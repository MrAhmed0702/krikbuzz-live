import { randomBytes } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import { readFile, rename, unlink, writeFile } from "node:fs/promises";
import { stdin, stdout } from "node:process";
import { passwordHash } from "../server/src/accounts.js";

const file = join(homedir(), ".krikbuzz-live", "worker-secrets.json");

function readHidden(prompt) {
  if (!stdin.isTTY || typeof stdin.setRawMode !== "function")
    throw new Error("Run this command in an interactive terminal.");
  stdout.write(prompt);
  const wasRaw = stdin.isRaw;
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding("utf8");

  return new Promise((resolve, reject) => {
    let value = "";
    const finish = (error) => {
      stdin.off("data", onData);
      stdin.setRawMode(wasRaw);
      stdin.pause();
      stdout.write("\n");
      if (error) reject(error);
      else resolve(value);
    };
    const onData = (chunk) => {
      for (const character of chunk) {
        if (character === "\u0003") {
          finish(new Error("Credential migration cancelled."));
          return;
        }
        if (character === "\r" || character === "\n") {
          finish();
          return;
        }
        if (character === "\u0008" || character === "\u007f") {
          value = Array.from(value).slice(0, -1).join("");
        } else if (character >= " ") {
          value += character;
        }
      }
    };
    stdin.on("data", onData);
  });
}

async function main() {
  if (!stdin.isTTY || typeof stdin.setRawMode !== "function")
    throw new Error("Run this command in an interactive terminal.");
  const secrets = JSON.parse(await readFile(file, "utf8"));
  if (
    !secrets ||
    typeof secrets.JWT_SECRET !== "string" ||
    secrets.JWT_SECRET.length < 32 ||
    typeof secrets.ADMIN_EMAIL !== "string" ||
    !/^[^\s@]+@[^\s@]+$/.test(secrets.ADMIN_EMAIL) ||
    typeof secrets.ADMIN_SALT !== "string" ||
    typeof secrets.ADMIN_HASH !== "string"
  ) {
    throw new Error("The existing Worker secrets file is incomplete or invalid.");
  }

  const password = await readHidden(
    "Admin password to preserve or rotate (input hidden): ",
  );
  const confirmation = await readHidden("Confirm admin password (input hidden): ");
  if (password.length < 10 || password.length > 128)
    throw new Error("Password must be 10–128 characters.");
  if (password !== confirmation)
    throw new Error("The entered passwords did not match.");

  const salt = randomBytes(16).toString("base64url");
  const hash = await passwordHash(password, salt);
  const updated = { ...secrets, ADMIN_SALT: salt, ADMIN_HASH: hash };
  const temporary = `${file}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify(updated, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
    await rename(temporary, file);
  } finally {
    try {
      await unlink(temporary);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  console.log(
    "Updated the administrator verifier in the private secrets file. JWT_SECRET and ADMIN_EMAIL were preserved. Nothing was uploaded.",
  );
}

await main();
