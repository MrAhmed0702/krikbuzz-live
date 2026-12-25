import { complete } from "./workers-ai.js";

// Only phrases entailed by this delivery may reach the timeline.
const phrases = {
  wicket: ["Wicket! No runs scored.", "A wicket falls for no run!", "Out! The score stays put."],
  wide: ["Wide. One extra run.", "One extra from a wide.", "A wide adds one."],
  0: ["Dot ball. No run.", "No runs added.", "A scoreless delivery."],
  1: ["One run off the bat.", "A single adds one.", "One more run."],
  2: ["Two runs off the bat.", "Two more runs.", "The batter adds two."],
  3: ["Three runs off the bat.", "Three more runs.", "The batter adds three."],
  4: ["Four off the bat!", "Four runs added!", "The batter scores four."],
  6: ["Six off the bat!", "Six more runs!", "The batter scores six."],
};

export function lines(ball) {
  if (ball.deliveryType === "no-ball") {
    const n = ball.batterRuns;
    return [
      `No-ball! ${n} off the bat plus one extra.`,
      `No-ball, ${n + 1} total including one extra.`,
      `One extra for the no-ball, ${n} off the bat.`,
    ];
  }
  return phrases[ball.isWicket ? "wicket" : ball.deliveryType === "wide" ? "wide" : ball.batterRuns];
}

// Different sequences with the same input facts may reuse a verified generation.
function facts(ball) {
  const { strikerId, deliveryType, batterRuns, extras, isWicket } = ball;
  return JSON.stringify({ strikerId, deliveryType, batterRuns, extras, isWicket });
}

export class Commentary {
  constructor(sql, ai) {
    this.sql = sql;
    this.ai = ai;
    this.pending = new Map();
    this.retryAt = 0;
    sql.exec("CREATE TABLE IF NOT EXISTS commentary (facts TEXT PRIMARY KEY, line TEXT NOT NULL)");
    this.cache = new Map();
    for (const row of sql.exec("SELECT facts,line FROM commentary")) this.cache.set(row.facts, row.line);
  }

  describe(ball) {
    const options = lines(ball);
    const line = this.cache.get(facts(ball));
    return line && options.includes(line)
      ? { commentary: line, commentarySource: "workers-ai" }
      : { commentary: options[0], commentarySource: "scorebook" };
  }

  async generate(ball) {
    if (!this.ai || Date.now() < this.retryAt) return null;
    const key = facts(ball);
    const cached = this.describe(ball);
    if (cached.commentarySource === "workers-ai") return cached;
    if (!this.pending.has(key)) {
      const options = lines(ball);
      const task = complete(this.ai,
        "Write a cricket ticker from this delivery only. Return exactly one permitted line, verbatim. No quotes.",
        key + "\nPermitted lines:\n" + options.join("\n"))
        .then(text => {
          const line = options.find(item => item.toLowerCase() === text.toLowerCase());
          if (!line) throw Error("Unsupported commentary");
          this.sql.exec("INSERT OR REPLACE INTO commentary VALUES(?,?)", key, line);
          this.cache.set(key, line);
          return line;
        })
        .catch(() => {
          this.retryAt = Date.now() + 30000;
          return null;
        })
        .finally(() => this.pending.delete(key));
      this.pending.set(key, task);
    }
    return (await this.pending.get(key)) ? this.describe(ball) : null;
  }
}
