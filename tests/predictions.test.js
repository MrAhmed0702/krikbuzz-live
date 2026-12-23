import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, test } from "vitest";
import { Predictions } from "../server/src/predictions.js";

let db, sql, picks;
beforeEach(() => {
  db = new DatabaseSync(":memory:");
  sql = { exec(query, ...args) {
    const rows = db.prepare(query).all(...args);
    return Object.assign(rows, { toArray: () => rows });
  }};
  picks = new Predictions(sql);
  sql.exec("CREATE TABLE deliveries(seq INTEGER, event TEXT)");
  for (const choice of ["0-5", "6-10", "11+"]) {
    picks.submit({ id: choice, name: choice }, { innings: 1, over: 1, bucket: choice },
      { cycle: 1, phase: "FIRST_INNINGS", oversPerInnings: 5 });
  }
});
afterEach(() => db.close());

test.each([[0,10,3,0],[5,10,3,0],[6,3,10,3],[10,3,10,3],[11,0,3,10]])(
  "score all three predictions for %i runs", (runs, low, middle, high) => {
    for (let i=1; i<=5; i++) {
      sql.exec("INSERT INTO deliveries VALUES(?,?)", i, JSON.stringify({
        innings: 1, over: 1, batterRuns: Math.min(3, Math.max(0, runs - 3*(i-1))), extras: 0,
      }));
    }
    const board = picks.settle({ cycle: 1, innings: 1, over: 1, deliveryType: "normal",
      score: { legalBalls: 6 }, batterRuns: 0, extras: 0 }, { phase: "FIRST_INNINGS" }, 1);
    expect(Object.fromEntries(board.map(r => [r.id,r.points]))).toEqual({
      "0-5": low, "6-10": middle, "11+": high,
    });
    expect(board.map(r => r.correct)).toEqual([1,0,0]);
  });

test("upgrade old scores once without awarding void picks", () => {
  sql.exec("DELETE FROM pick_migrations");
  sql.exec("UPDATE picks SET state='settled',runs=5,points=CASE WHEN bucket='0-5' THEN 3 ELSE 0 END");
  sql.exec("UPDATE picks SET state='void',points=NULL WHERE bucket='11+'");
  for (let i=0; i<2; i++) {
    const restored = new Predictions(sql);
    expect(restored.leaderboard(1).map(r => r.points)).toEqual([10,3]);
    expect(restored.read({cycle:1,phase:"COMPLETE"},null,"11+").mine[0].points).toBeNull();
  }
});
