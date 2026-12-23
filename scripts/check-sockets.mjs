import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";

const origin = new URL(process.argv[2] ?? "http://localhost:5173");
async function read(path) {
  const res = await fetch(new URL(path, origin), { signal: AbortSignal.timeout(8000) });
  assert.equal(res.status, 200);
  return res.json();
}

const start = (await read("/api/matches")).matches[0].lastSeq;
let failure;
const viewers = Array.from({ length: 50 }, () => ({ seq: start, events: [], times: [] }));

function connect(viewer) {
  const url = new URL("/ws?matchId=demo&since=" + viewer.seq, origin);
  url.protocol = origin.protocol === "https:" ? "wss:" : "ws:";
  const socket = new WebSocket(url);
  viewer.socket = socket;
  viewer.ready = false;
  socket.onmessage = ({ data }) => {
    if (viewer.socket !== socket) return;
    try {
      const event = JSON.parse(data);
      if (event.type === "ready") {
        assert.equal(event.through, viewer.seq);
        viewer.ready = true;
        return;
      }
      assert.equal(event.type, "ball");
      assert.equal(event.seq, viewer.seq + 1);
      viewer.seq = event.seq;
      viewer.events.push(event);
      viewer.times.push(Date.now() - event.timestamp);
    } catch (error) { failure ??= error; }
  };
  socket.onerror = () => { failure ??= new Error("WebSocket failed"); };
  socket.onclose = ({ code }) => {
    if (viewer.socket === socket) failure ??= new Error("Unexpected close " + code);
  };
}

async function until(condition) {
  const deadline = Date.now() + 20000;
  while (!condition()) {
    if (failure) throw failure;
    if (Date.now() > deadline) throw new Error("Timed out waiting for viewers");
    await sleep(20);
  }
  if (failure) throw failure;
}

try {
  viewers.forEach(connect);
  await until(() => viewers.every(v => v.ready));
  const baseline = Math.max(...viewers.map(v => v.seq));
  await until(() => viewers.every(v => v.seq >= baseline + 3));
  const delays = viewers.flatMap(v => v.times.slice(baseline - start, baseline - start + 3));
  assert.equal(delays.length, 150);
  console.log("50 viewers × 3 live balls", { maxMs: Math.max(...delays) });
  assert(delays.every(ms => ms >= 0 && ms < 1000), "Check latency and clock synchronization");

  const [returning, witness] = viewers;
  const saved = returning.seq;
  const old = returning.socket;
  returning.socket = null;
  old.close();
  await until(() => old.readyState === 3 && witness.seq >= saved + 2);
  connect(returning);
  await until(() => returning.ready);
  const through = returning.seq + 1;
  await until(() => viewers.every(v => v.seq >= through));
  const { balls } = await read("/api/matches/demo/balls?since=" + start);
  const expected = balls.filter(b => b.seq <= through);
  assert.equal(expected.length, through - start);
  for (const viewer of viewers) assert.deepEqual(viewer.events.slice(0, expected.length), expected);
  if (failure) throw failure;
  console.log("Replay and next live ball matched SQLite for all 50", { start, saved, through });
} finally {
  for (const viewer of viewers) {
    viewer.socket?.close();
    viewer.socket = null;
  }
}
