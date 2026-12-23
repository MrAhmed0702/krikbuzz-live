const choices = ["0-5", "6-10", "11+"];
export function bucket(runs) {
  return choices[runs <= 5 ? 0 : runs <= 10 ? 1 : 2];
}

export function target(match, last) {
  if (match.phase === "COMPLETE") return null;
  const innings = match.phase === "FIRST_INNINGS" ? 1 : 2;
  const over = last?.innings === innings ? last.over + 1 : 1;
  if (over <= match.oversPerInnings) return { cycle: match.cycle, innings, over };
  return innings === 1 ? { cycle: match.cycle, innings: 2, over: 1 } : null;
}

// Use the same expression for new settlements and the one-time correction.
// The middle bucket is adjacent to both outside buckets.
const pointsFor = (total) => `CASE
  WHEN bucket = CASE WHEN ${total} <= 5 THEN '0-5' WHEN ${total} <= 10 THEN '6-10' ELSE '11+' END THEN 10
  WHEN bucket = '6-10' OR ${total} BETWEEN 6 AND 10 THEN 3
  ELSE 0 END`;

export class Predictions {
  constructor(sql) {
    this.sql = sql;
    sql.exec(`CREATE TABLE IF NOT EXISTS picks (
      cycle INTEGER, innings INTEGER, over_no INTEGER, fan TEXT, name TEXT,
      bucket TEXT, accepted INTEGER, runs INTEGER, points INTEGER, state TEXT DEFAULT 'pending',
      PRIMARY KEY(cycle, innings, over_no, fan))`);
    sql.exec("CREATE INDEX IF NOT EXISTS fan_picks ON picks(cycle,fan)");
    sql.exec("CREATE TABLE IF NOT EXISTS pick_migrations (version INTEGER PRIMARY KEY)");
    const [done] = sql.exec("SELECT version FROM pick_migrations WHERE version=2");
    if (!done) {
      // Recalculate from recorded runs so a retry cannot double the award.
      sql.exec(`UPDATE picks SET points=${pointsFor("runs")} WHERE state='settled' AND runs IS NOT NULL`);
      sql.exec("INSERT INTO pick_migrations VALUES(2)");
    }
  }

  submit(user, pick, match, last) {
    const next = target(match, last);
    if (!choices.includes(pick?.bucket) || !Number.isInteger(pick.innings) || !Number.isInteger(pick.over))
      return [400, { error: "Invalid prediction." }];
    if (!next || next.innings !== pick.innings || next.over !== pick.over ||
        (pick.cycle !== undefined && pick.cycle !== next.cycle))
      return [409, { error: "That over is closed. Refresh your pick." }];
    const [saved] = this.sql.exec(`INSERT INTO picks(cycle,innings,over_no,fan,name,bucket,accepted)
      VALUES(?,?,?,?,?,?,?) ON CONFLICT DO NOTHING RETURNING bucket`,
      next.cycle, next.innings, next.over, user.id, user.name, pick.bucket, Date.now());
    return saved ? [201, { ...next, bucket: saved.bucket }] : [409, { error: "Already picked for this over." }];
  }

  leaderboard(cycle) {
    return this.sql.exec(`SELECT fan AS id, name, SUM(points) AS points, COUNT(*) AS played,
      SUM(points=10) AS correct FROM picks WHERE cycle=? AND state='settled'
      GROUP BY fan,name ORDER BY points DESC, name COLLATE NOCASE, fan LIMIT 10`, cycle).toArray();
  }

  read(match, last, fan) {
    const mine = fan ? this.sql.exec(`SELECT innings,over_no AS "over",bucket,runs,points,state
      FROM picks WHERE cycle=? AND fan=? ORDER BY innings DESC,over_no DESC`, match.cycle, fan).toArray() : [];
    return { cycle: match.cycle, next: target(match,last), leaderboard: this.leaderboard(match.cycle), mine };
  }

  // Called within the delivery transaction. A leading wide counts towards runs and locks the over.
  settle(ball, next, cycleStart) {
    const complete = ball.deliveryType === "normal" && ball.score.legalBalls % 6 === 0;
    const ended = next.phase === "COMPLETE" || (ball.innings === 1 && next.phase === "SECOND_INNINGS");
    if (!complete && !ended) return;
    const { cycle, innings, over } = ball;
    if (complete) {
      let runs = ball.batterRuns + ball.extras;
        for (const row of this.sql.exec("SELECT event FROM deliveries WHERE seq>=? ORDER BY seq DESC", cycleStart)) {
          const prior = JSON.parse(row.event);
          if (prior.innings !== innings || prior.over !== over) break;
          runs += prior.batterRuns + prior.extras;
        }
      // SQLite evaluates SET expressions against the old row, so bind the new run total.
      this.sql.exec(`UPDATE picks SET state='settled', runs=?1, points=${pointsFor("?1")}
        WHERE cycle=? AND innings=? AND over_no=? AND state='pending'`, runs, cycle, innings, over);
    }
    if (ended) this.sql.exec("UPDATE picks SET state='void' WHERE cycle=? AND innings=? AND state='pending'",cycle,innings);
    return this.leaderboard(cycle);
  }
}
