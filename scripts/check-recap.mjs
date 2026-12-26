import assert from "node:assert/strict";

const args = process.argv.slice(2);
const hosted = args.includes("--hosted");
const origin = new URL(args.find(value => !value.startsWith("--")) ?? "http://localhost:5173");
const response = await fetch(new URL("/api/matches", origin), { signal: AbortSignal.timeout(12000) });
assert(response.ok, "Cannot read the match");
const start = (await response.json()).matches[0].lastSeq;
const url = new URL("/ws?matchId=demo&recaps=1&since=" + start, origin);
url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
console.log("Waiting for the next completed innings after #" + start + ". Keep the simulator running.");
const ws = new WebSocket(url);
let cursor = start;
const balls = new Map();
try {
  const recap = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("No fresh " + (hosted ? "Workers AI " : "") +
      "recap in 150 seconds. Check simulation, AI binding, output format and quota.")), 150000);
    ws.onclose = () => { clearTimeout(timer); reject(Error("Match socket closed")); };
    ws.onerror = () => { clearTimeout(timer); reject(Error("Match socket failed")); };
    ws.onmessage = ({ data }) => {
      try {
        const frame = JSON.parse(data);
        if (frame.type === "ball") {
          assert.equal(frame.seq, ++cursor);
          balls.set(frame.seq, frame);
        }
        if (frame.type !== "recaps") return;
        for (const item of frame.recaps) {
          if (item.seq <= start || (hosted && item.mode !== "workers-ai")) continue;
          const ball = balls.get(item.seq);
          assert.equal(item.cycle, ball.cycle);
          assert.equal(item.innings, ball.innings);
          assert(item.headline.includes(" " + ball.score.totalRuns + "/" + ball.score.wickets + " "));
          assert.equal(item.highlights.length, 3);
          assert.equal(new Set(item.highlights).size, 3);
          assert(item.highlights.every(line => typeof line === "string" && line.trim()));
          clearTimeout(timer);
          resolve(item);
          return;
        }
      } catch (error) { clearTimeout(timer); reject(error); }
    };
  });
  console.log(recap);
  console.log(hosted ? "Hosted recap passed" : "Recap passed");
} finally { ws.close(); }
