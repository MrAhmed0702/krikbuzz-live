// Vite has finished naming the client bundles. Only cache the public shell.
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";

const root = "dist/client";
const assets = readdirSync(root + "/assets").sort()
  .filter(file => /\.(js|css|svg|woff2|png)$/.test(file)).map(file => "/assets/" + file);
if (!assets.some(path => path.endsWith(".js"))) throw Error("Missing client bundle");
const files = ["/", "/manifest.webmanifest", "/krikbuzz-192.png", "/krikbuzz-512.png", ...assets];
const worker = readFileSync("client/src/sw.js", "utf8");
const hash = createHash("sha256").update(worker);
for (const file of files) {
  hash.update(file).update(readFileSync(root + (file === "/" ? "/index.html" : file)));
}
const version = hash.digest("hex").slice(0, 16);
writeFileSync(root + "/sw.js", "const shell = " + JSON.stringify({ version, files }) + ";\n" + worker);
console.log("Offline shell", version, files.length, "public files");
