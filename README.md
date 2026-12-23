# Krikbuzz Live

Krikbuzz Live is a mobile cricket match centre for fans who lose connection mid-over. The goal is to recover every missed delivery in order, restore the score and resume live play.

[Live application](https://krikbuzz-live.ahmedmochi.workers.dev) · [Health endpoint](https://krikbuzz-live.ahmedmochi.workers.dev/api/health) · [Architecture](ARCHITECTURE.md)

**Project status · 23 December 2026**

- **Deployed on 22 December.** The React page checks the Cloudflare Worker and displays **API connected** when the health request succeeds.
- **Tested locally.** The [generator](server/src/cricket/generator.js) produces deliveries for the [match controller](server/src/cricket/match.js) and [scoring engine](server/src/cricket/scoring.js). The local demo tracks both batting cards, plays both innings and verifies replay in memory. The deployed build covers the connection check only.
- **Local match API.** One SQLite-backed Durable Object generates and stores balls after the first match read. The [replay check](scripts/check-match.mjs) compares a recovered match with a fresh snapshot. Public verification and WebSocket delivery are pending.

## Setup

Use Node.js 24 and npm. Run these commands from the repository root.

```sh
npm ci
npm run check
npm run dev
```

Open the URL printed by Vite. Select **Check again** to repeat the health check or follow **GET /api/health** to see `{"status":"ok"}`. Stop the server with Ctrl+C. After a successful build, `npm run preview` starts a local preview.

Local SQLite runs inside the Cloudflare development environment. No external database, account, API key or environment file is required. See [.env.example](.env.example). Keep future Worker secrets in an ignored `.dev.vars` locally and the host's secret store in production.

## Tests and build

`npm test` runs Vitest. `npm run build` builds the React client and Worker. `npm run check` runs the tests first and starts the build only if they pass.

The local persistence revision passed **242 tests** and both builds using Node.js 24.

| Test suite | Passed | What it checks |
|---|---:|---|
| [Persistence](tests/persistence.test.js) | 13 | Real SQLite with simulated alarms, HTTP reads, cursor validation, rollback, cycle changes and restart |
| [Batting](tests/batting.test.js) | 27 | Player identity, scoring, strike changes, dismissals, tied leaders and replay |
| [Delivery generation](tests/generator.test.js) | 24 | Weighted outcomes, boundary values, event metadata and replay from a snapshot |
| [Match lifecycle](tests/match.test.js) | 23 | Innings changes, chases, results, cycle restarts and replay |
| [Scoring](tests/scoring.test.js) | 140 | Runs, extras, wickets, event order, input validation, immutability, formatting and replay |
| [Health](tests/health.test.js) | 3 | HTTP 200 with the expected JSON, 405 for POST and 404 for an unknown route |
| [AI benchmark](tests/ai-check.test.js) | 12 | Synthetic cases, answer keys, moderation labels, truncation and usage estimates |

Run the scoring tests alone with `npm test -- tests/scoring.test.js`. The replay test saves the score at sequence 3 (10/0), applies events 4–8 and checks that the result matches uninterrupted processing (19/1 after 1.0 overs).

The [AI benchmark](ai-check/README.md) is separate from the application. Run `node ai-check/run.mjs offline` to inspect sample data without calling a model. The optional live modes require a Cloudflare account and consume AI quota.

## Check the persistent match API

With `npm run dev` running, open `/api/matches` on the local origin. The first match request starts the clock. Reading the health endpoint alone leaves it idle. The home page still shows the connection check.

In another terminal, substitute the origin Vite printed if the port differs.

```sh
node scripts/check-match.mjs http://localhost:5173
```

The script saves the demo state, makes no requests for 12 seconds, then compares a new snapshot with replay from the saved sequence. It reports the largest gap between returned balls. For a longer check close all viewers and pass `1200` as the second argument. A matching replay and a timely feed are separate checks.

- `GET /api/matches` returns `{matches: [...]}`. Each entry includes `id`, `lastSeq`, the numeric score, formatted scoreboard, batting cards, phase, target and result.
- `GET /api/matches/demo/balls?since=5` returns `{balls: [...]}` in ascending order starting at 6 if available. Omitting the cursor requests the full history. Use a recent cursor for routine checks.
- Stop Vite and restart it in the same project with the same command. Verify that the last stored sequence and scores survive. A stopped local server produces no deliveries. Keep the ignored `.wrangler` directory for this test.

## Simulate a match locally

Run these from the repository root. The [demo](scripts/simulate-match.mjs) prints each delivery immediately, checks the final state against a replay and exits. No account or network connection is needed.

```sh
node scripts/simulate-match.mjs --example
node scripts/simulate-match.mjs
npm test -- tests/generator.test.js
```

The first command uses fixed draws for one over per team. Team A scores 9/0. Team B wins with a wide at 10/0 after five legal balls. The last line reads `TEAM_B_WON · 13 events · Replay verified`. The second command plays a random match with five overs per team. The [weights](ARCHITECTURE.md#weighted-delivery-generation) are synthetic. The third command runs the deterministic generator tests.

### Read the batting cards

The asterisk marks the player facing that delivery. Each innings ends with a table of runs, balls faced, fours, sixes and dismissals. In the fixed example, Asha Vora scores 3 and Mira Desai scores 5. One extra makes Ahmedabad Falcons' 9/0. Sara Kale scores 5 and Neha Rao scores 4. A wide wins the chase for Mumbai Strikers at 10/0.

Run `npm test -- tests/batting.test.js` for the [strike rotation rules](ARCHITECTURE.md#batter-identity-and-strike-rotation), including a wicket on ball six. The rosters are fictional. The deployed page still shows the connection check.

## Match lifecycle

Run `npm test -- tests/match.test.js`. The default is five overs per side. A one-over test starts a chase of 10 after event 7. A wide wins the chase on event 13 at 10/0 after five legal balls. An explicit restart clears both scores and preserves the sequence so the next ball is event 14. See the [transition rules](ARCHITECTURE.md#match-lifecycle).

## First acceptance example

Five legal balls score 1, 0, 4, 0 and 1. A wide adds a run without finishing the over. The next legal ball scores two. A viewer who disconnects after event 5 needs both events 6 and 7.

| Last event | Delivery | Score | Legal balls | Overs | Run rate |
|---:|---|---:|---:|---:|---:|
| 5 | Single | 6/0 | 5 | 0.5 | 7.20 |
| 6 | Wide | 7/0 | 5 | 0.5 | 8.40 |
| 7 | Two runs | 9/0 | 6 | 1.0 | 9.00 |

**Reproduce the in-memory check.** From the repository root, start `node` and paste the following code. It uses the first seven delivery facts from the [offline fixtures](ai-check/cases.mjs). Exit with `.exit`.

```js
const { createScore, applyDelivery, getScoreboard } = require("./server/src/cricket/scoring.js");
const { cases } = require("./ai-check/cases.mjs");
const { deepStrictEqual } = require("node:assert/strict");
const balls = cases.filter(c => c.task === "commentary").slice(0, 7).map(c => c.facts);
const saved = balls.slice(0, 5).reduce(applyDelivery, createScore());
deepStrictEqual(saved, { totalRuns: 6, wickets: 0, legalBalls: 5, lastSeq: 5 });
const missed = balls.filter(ball => ball.seq > saved.lastSeq);
const recovered = missed.reduce(applyDelivery, saved);
deepStrictEqual(missed.map(ball => ball.seq), [6, 7]);
deepStrictEqual(recovered, balls.reduce(applyDelivery, createScore()));
deepStrictEqual(recovered, { totalRuns: 9, wickets: 0, legalBalls: 6, lastSeq: 7 });
deepStrictEqual(getScoreboard(recovered), { score: "9/0", overs: "1.0", runRate: "9.00" });
console.log(getScoreboard(recovered));
```

Expected output is `{ score: '9/0', overs: '1.0', runRate: '9.00' }`. The assertions throw if replay loses an event or produces a different state.

**Local persistence check.** The SQLite test stores all seven events and retrieves 6 and 7 after a simulated restart. WebSocket recovery and settlement in bucket `6-10` are pending.

## Feature status

| ID | Capability | Status | Evidence or next check |
|---|---|---|---|
| Health | GET /api/health | Verified in production | HTTP 200, exact JSON response and incognito access verified |
| M1 | Sign-up, login and roles | Planned | Bearer auth and server rejection of fan simulation |
| M2 | Scoring and storage | Local SQLite, scheduled simulation and HTTP replay | Verify public cadence, restart recovery and the viewer scoreboard |
| M3 | WebSocket delivery | Planned | 50 clients receive every live ball within one second, ordered reconnect |
| M4 | Predictions and leaderboard | Planned | One pick per fan and over, lock on start, settle once |
| M5 | Chat | Planned | Live messages, 5 per 10 seconds, abusive text blocked with 422 |
| M6 | AI commentary and Ask | Offline benchmark available | Verify one factual line per ball, supported answers, refusals and usage under load |
| M7 | Mobile and accessibility | Planned | Keyboard, screen reader, loading, empty, offline and error cases |

## Test logins

| Role | Access in this revision | Verification to add |
|---|---|---|
| Viewer | Public health page available without authentication | Incognito access verified. Live scoreboard verification pending. |
| Fan | Test account pending | Supply a disposable demo login. Verify predictions, chat and Ask. |
| Admin | Test account pending | Supply access to a sandboxed simulation-only demo account. Confirm a fan is denied. |

Only publish intentionally public, disposable demo credentials scoped to synthetic data. Keep all real passwords, signing secrets, tokens and infrastructure credentials out of Git.

## Target public contract

The [Worker](server/src/index.js) implements health, match listing and ball history. Only health has been verified publicly. The other routes are planned.

| Transport and path | Input or guarantee |
|---|---|
| `GET /api/health` | `{"status":"ok"}` |
| `POST /api/auth/signup` | `{email,password,name}` returns `{token,user}` |
| `POST /api/auth/login` | `{email,password}` returns `{token,user}`. Use Bearer authentication. |
| `GET /api/matches` | Include match ID `demo`. |
| `GET /api/matches/:id/balls?since=<seq>` | `{"balls":[...]}` containing every ball strictly after the cursor, ascending |
| `/ws?matchId=<id>&since=<seq>` | WebSocket. Each delivery is a JSON message with `"type":"ball"` and increasing integer `seq`. |
| `POST /api/matches/:id/predictions` | `{innings,over,bucket}` with string bucket `0-5`, `6-10` or `11+` |
| `GET /api/matches/:id/leaderboard` | Return standings. Also update the UI live. |
| `POST /api/matches/:id/chat` | `{text}`. Abuse must return HTTP 422. |
| `POST /api/matches/:id/ask` | `{question}` returns `{answer}` |
| `POST /api/matches/:id/simulate` | Admin only. Exact operation unspecified. |

## Deployment

The API and static assets share one origin on Cloudflare Workers. Deployment is manual. A GitHub push does not deploy the application. Use a Cloudflare account and the Wrangler CLI installed by `npm ci`.

```sh
npx wrangler login
npx wrangler whoami
npm run check
npx wrangler deploy --dry-run
```

Review the account and dry-run output. To publish the build, run `npx wrangler deploy`.

### Production verification

- Open the application in an incognito window and confirm **API connected**.
- Check that `GET /api/health` returns HTTP 200 and `{"status":"ok"}`.
- Check that `POST /api/health` returns 405 and an unknown API route returns 404.
- After deploying the match API, **initialize the simulator** by running `node scripts/check-match.mjs https://YOUR-WORKER.workers.dev` with your own origin. Verify the binding, alarm activity and account usage. The simulator keeps scheduling new balls after viewers leave.

## AI usage log

| Date and tool | Task and reason | Suggestion | Review and edits | Verification and remaining limits |
|---|---|---|---|---|
| 21 Dec · ChatGPT | Organize the competition brief and expose replay failure cases | Keep a continuous delivery sequence, recover missed balls before switching to live | Developer review pending | Compared contract with supplied screenshots. No runtime tests. |
| 21 Dec · ChatGPT | Explore ₹0 hosting, estimate load and draft documentation | Trial one match coordinator with SQLite and measure free AI usage | Adoption and developer edits pending | Reviewed provider documentation and workload arithmetic. No account, uptime, throughput or model quality verification. |
| 22 Dec · ChatGPT / Codex | Set up a reviewable first client-to-Worker request | Prepared the React connection page, Worker, tests, configuration and documentation. Pinned the Cloudflare Vite plugin to 1.72.3 for Wrangler configuration support after a build failure with 2.2.2. | Developer review pending | Three automated contract tests and production builds passed on both Linux and Windows. Local frontend-to-backend communication and GET /api/health were verified on Windows using Node.js 24.22.1 and npm 10.8.3. A simulated HTTP 503 failure and retry were verified in the Linux workspace. Local verification completed before the initial Cloudflare deployment. |
| 22 Dec · ChatGPT | Cloudflare deployment guidance and verification | Use Wrangler to deploy the React frontend and Worker together | Developer authenticated, performed a dry run and deployed through the CLI | Public application and health endpoint verified. HTTP 200, 404 and 405 responses confirmed. |
| 22 Dec · ChatGPT / Codex | Assess AI feasibility before integration | Prepare synthetic commentary, chat and Ask cases and estimate usage. | The initial probe reached the output limit. The revised benchmark records truncated replies as failures. | 12 offline tests pass. See the [benchmark notes](ai-check/README.md) for the measurement procedure and limitations. |
| 22–23 Dec · ChatGPT / Codex | Implement scoring and review AI-generated Vitest cases | Separate the event sequence from legal balls and check that replay reproduces uninterrupted scoring. | The developer revised scoreboard formatting, traced missed events and added a safe-integer boundary case after a deliberate change to validation went undetected. | 140 scoring tests pass. Storage and socket recovery still need integration tests. |
| 23 Dec · ChatGPT / Codex | Update the README and architecture after the scoring commit | Separate the deployed health check, local scoring and proposed match design. | Checked the documented examples against the committed engine and fixtures. Developer review of these edits is pending. | Local checks passed at `d0bf8a9`. No deployment or live AI call was part of this review. |
| 23 Dec · ChatGPT / Codex | Model the match lifecycle and generate tests | Keep one phase, derive the target and result, and preserve delivery order across innings and cycles. | Reviewed local scenarios against the scoring module. Developer review pending. | 23 match tests and the full local check passed. At that revision, automatic generation and scheduling were pending. |
| 23 Dec · ChatGPT / Codex | Generate synthetic deliveries and verify replay | Sample a single weighted outcome per event and capture innings and over before scoring. | Used the offline fixture mix. Developer review pending. | 24 generator tests, deterministic and random demos, and the full local check passed. Live scheduling remains pending. |
| 23 Dec · ChatGPT / Codex | Track batter identity and strike changes | Record the pre-delivery pair, then update batting figures and rotate ends. | Fixed two fictional XIs and documented the simplified dismissal rules. Developer review pending. | 27 batting tests and the full local check passed. The CLI verifies both cards on replay. No live persistence yet. |
| 23 Dec · ChatGPT / Codex | Persist the demo and recover after disconnection | One named coordinator, transactional event and alarm, snapshot plus ordered history | Developer review pending. Added a restart test and an HTTP replay check. | 13 new tests and both builds passed locally. Wrangler dry run detected MATCHES. Local preview resumed after a restart with a timing gap. Public behaviour remains unverified. |

## Known limitations

- Public match deployment, the match UI, WebSockets, authentication, predictions, chat and integrated AI remain pending.
- Delivery latency, recovery during live traffic and free-tier capacity require workload tests.
- Confirm over numbering, partial-over settlement and the three-point prediction rule against the competition brief before submission.
