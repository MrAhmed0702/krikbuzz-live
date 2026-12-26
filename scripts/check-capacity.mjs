import { DatabaseSync } from "node:sqlite";
import { MatchCoordinator } from "../server/src/match-coordinator.js";

// Simulate the database contents only. No remote storage, viewers or inference.
const db = new DatabaseSync(":memory:");
const storage = {
  sql: {
    exec(query, ...values) {
      const rows = db.prepare(query).all(...values);
      return Object.assign(rows, { toArray: () => rows });
    },
  },
  transaction: run => run(),
  setAlarm: async () => {},
};
const coordinator = new MatchCoordinator({ storage, getWebSockets: () => [] });
const deliveries = Math.floor(86400000 / 2800);
const random = Math.random;
let seed = 721, settlements = 0, innings = 0;
try {
  Math.random = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
  for (let i = 0; i < deliveries; i++) {
    const before = coordinator.match.phase;
    const ball = await coordinator.advance(true);
    if (ball.leaderboard) settlements++;
    if (before !== coordinator.match.phase && before !== "COMPLETE") innings++;
  }
  const { size } = db.prepare("SELECT page_size * page_count AS size FROM pragma_page_count,pragma_page_size").get();
  console.log("Seeded SQLite estimate at 2.8 seconds per delivery", {
    deliveries, settlements, innings,
    deliveryAndAlarmWrites: deliveries * 2, recapWritesIfAllHosted: innings * 2,
    simulatedDatabaseBytes: size, projected37DayMB: Math.ceil(size * 37 / 1e6),
    previousOverRefreshesFor50Tabs: settlements * 50,
  });
} finally {
  Math.random = random;
  db.close();
}
