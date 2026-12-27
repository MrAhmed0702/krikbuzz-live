# Krikbuzz Live

[Open the live match](https://krikbuzz-live.ahmedmochi.workers.dev/) · [Health](https://krikbuzz-live.ahmedmochi.workers.dev/api/health) · [Architecture](ARCHITECTURE.md) · [Test evidence](Krikbuzz-Release-Regression.md) · [AI usage log](#ai-usage-log)

Follow a simulated cricket match on your phone, lose signal mid-over and catch up ball by ball. Ahmedabad Falcons bat first and Mumbai Strikers chase. Each side gets up to five overs. The next match starts automatically, and delivery numbers keep increasing across matches.

**Deployed 27 December 2026** · [Application revision 9d71c04](https://github.com/MrAhmed0702/krikbuzz-live/tree/9d71c04e808fd62967a226d97545163881c5fe47) · **403 tests in 15 suites** · React, Cloudflare Workers, Durable Objects, SQLite and Workers AI.

## Try the live demo

1. **Watch a delivery.** Open the [match centre](https://krikbuzz-live.ahmedmochi.workers.dev/) in two browser windows. Compare the event number beside **Demo**, the score and the latest entry under **Balls**. Each entry shows the score after that ball.
2. **Miss a few balls.** Set one tab offline in its browser network tools for about 12 seconds. Keep the tab open. Restore the network and wait for **Live**. The event number and batting cards should catch up with the other window. The [socket test](#verify-realtime-delivery) checks every recovered event.
3. **Make a pick.** Create a fan account. In **Picks**, choose a runs bucket before the indicated over starts. Wait for six legal deliveries in that over. Compare **My picks** with the leaderboard. A wide adds a run and advances the event number while the legal-ball count stays put.
4. **Check an answer.** Ask “Who is the top scorer?” and compare the answer with **Card** at the cited event. The default covers both teams in this match. Try “Who will win?” to see a refusal. Under **Chat**, send a match reaction and watch it arrive in the other window.
5. **Try an offline reload.** Wait for **Scorecard available offline**, disconnect and reload. The saved scorecard shows when it was recorded. Restore the network for a fresh snapshot. Reopening a page and reconnecting an open tab use different [recovery paths](ARCHITECTURE.md#reconnection-and-replay).

## Setup

Use Node.js 24 and npm. In a fresh checkout, run these commands from the repository root.

```sh
git clone https://github.com/MrAhmed0702/krikbuzz-live.git
cd krikbuzz-live
npm ci
npm run setup:local
npm run check
npm run dev
```

Open the origin Vite prints, usually `http://localhost:5173`. Leave that terminal running. The default local mode uses SQLite, scorebook commentary, supported local question lookups and local moderation. It works without Cloudflare login. For a deterministic match without a server, run `node scripts/simulate-match.mjs --example` after installing dependencies.

### Environment

[.env.example](.env.example) documents the settings. [Local setup](scripts/setup-local.mjs) creates an ignored `.dev.vars` and prints the generated local administrator password once. It preserves an existing file. Restart Vite after configuration changes. Keep all values private.

| Setting | Purpose |
|---|---|
| `JWT_SECRET` | Signs sessions for this environment |
| `ADMIN_EMAIL`, `ADMIN_SALT`, `ADMIN_HASH` | Configure the administrator identity and password verifier together |
| `AI` | Workers AI binding supplied by the Vite plugin in hosted mode and production builds |

For the full AI path, stop Vite, sign in with Wrangler and run `npm run dev:ai`. This uses real inference quota. See [runtime modes and release procedures](docs/OPERATIONS.md) for the PWA preview, hosted checks and troubleshooting.

## Test logins

| Role | How to access | What to check |
|---|---|---|
| Guest | Open the live link in a private window | Scores, timeline, cards, recaps, public standings and chat history |
| Fan | **Sign in → Create fan account**. Choose a display name, unique test email and 10–128 character password. Use those credentials to sign back in. | Predict, chat and ask questions. The display name is public. |
| Administrator | Locally, use `admin@krikbuzz.invalid` and the password from `npm run setup:local`. Use a separate browser profile. | **Admin controls → Pause → Simulate one ball → Start / resume**. Confirm a single step while paused. |

No shared administrator password is published. Simulator controls affect every viewer in that environment. Use the local demo to test them.

## Feature status

| Brief | Implemented behaviour | Verification |
|---|---|---|
| M1 · Accounts | Server-assigned roles, one-hour bearer sessions, logout revocation and admin-only controls | [Accounts tests](tests/accounts.test.js) and developer-reported production login and role checks |
| M2 · Live feed | Persistent delivery sequence, batting cards, legal overs, extras and run rate. The simulator schedules the next ball after 2.8 seconds while running. | [Scoring](tests/scoring.test.js), [persistence](tests/persistence.test.js) and public replay |
| M3 · Realtime | Match WebSocket, ordered catch-up and duplicate suppression | [50-viewer runs](Krikbuzz-Release-Regression.md) passed on some networks. Earlier runs exceeded one second. |
| M4 · Predictions | One pick per fan per over. Exact **10**, adjacent **3**, otherwise **0**. Top ten reset each match. | [Settlement tests](tests/predictions.test.js) and manual lock and leaderboard checks |
| M5 · Chat | Live public room, latest 50 approved messages, five attempts per fan per rolling ten seconds, moderation before publication | [Chat tests](tests/chat.test.js) and production greeting retest |
| M6 · AI | Delivery commentary and match questions grounded in recorded events | [AI tests](tests/grounded-ai.test.js), hosted checks and visible source labels |
| M7 · Product quality | Responsive navigation, loading and empty states, retry actions, keyboard support and reduced motion | [Recovery tests](tests/recovery.test.js) and manual UI checks |
| G2 and bonuses | Three highlights per completed innings, installable offline scorecard, optional voice input and playback | [Offline and recap tests](tests/offline-scorecard-and-recaps.test.js), hosted recap and manual checks |

The app uses one coordinator per match. Two-instance Redis distribution and wicket push notifications are outside this release. Speech recognition and playback depend on browser support. The browser may use a remote speech service. You can review the transcript before submitting it or type instead.

### How AI is used during a match

- **Commentary.** Every delivery has a factual line immediately. Workers AI can select a validated phrase from the delivery facts. The same facts can reuse an earlier validated selection. The **Workers AI** label includes cache hits. **Scorebook** identifies the deterministic version.
- **Ask.** The model classifies a question. Server code checks the intent and innings, then computes the answer from a fixed snapshot. Direct lookups can fall back to the scorebook. Unsupported topics and ambiguous paraphrases can be refused.
- **Moderation.** In hosted mode, messages that pass the local filter still require an explicit model verdict. An unavailable verdict withholds the message. The composer restores the draft on failure.
- **Recaps.** The model ranks facts from a completed batting card. The server accepts three distinct valid choices and supplies every displayed number.

## Verify realtime delivery

With the server running, use a second terminal. Substitute the actual origin if Vite uses another port.

```sh
node scripts/check-match.mjs http://localhost:5173 12
npm run check:sockets -- http://localhost:5173
```

The [persistence check](scripts/check-match.mjs) saves a snapshot, waits, replays HTTP history and compares the result with a second snapshot. The [socket check](scripts/check-sockets.mjs) measures three live deliveries at each of 50 connections. All 150 delays must be at least zero and below 1,000 ms. One viewer disconnects for two deliveries. Every viewer's events must match persisted history through the next live delivery.

For the public endpoint, replace the local origin with `https://krikbuzz-live.ahmedmochi.workers.dev`. Use a running simulator and synchronized clocks. Timing ends at Node.js receipt and excludes browser rendering. The maximum matters because the threshold applies to every viewer.

### First acceptance example

Start with five legal balls worth 1, 0, 4, 0 and 1. Disconnect at event 5. A wide and a two follow.

| Event | Score | Legal balls | Overs | Run rate |
|---|---|---:|---:|---:|
| 5 · Single | 6/0 | 5 | 0.5 | 7.20 |
| 6 · Wide | 7/0 | 5 | 0.5 | 8.40 |
| 7 · Two | 9/0 | 6 | 1.0 | 9.00 |

The client requests `since=5` and applies 6 then 7. The over totals 9 including the wide. A pick of `6-10` earns 10 points. Either adjacent bucket earns 3. The [SQLite restart test](tests/persistence.test.js) exercises these seven events.

## API contract

The match ID is `demo`. Replace `:id` with that value. Send JSON bodies with `Content-Type: application/json`. Protected requests use `Authorization: Bearer <token>`. The [Worker router](server/src/index.js) validates access before forwarding protected operations.

| Method and path | Access | Request and response |
|---|---|---|
| `GET /api/health` | Public | `200` with `{"status":"ok"}` |
| `POST /api/auth/signup` | Public | `{email,password,name}` → `201 {token,user}`. Fan only. |
| `POST /api/auth/login` | Public | `{email,password}` → `200 {token,user}` |
| `GET /api/auth/me` | Signed in | `{user}` |
| `POST /api/auth/logout` | Signed in | Revokes the current session and returns `{ok:true}` |
| `GET /api/matches` | Public | `{matches}` with score, cards, `lastSeq` and up to 80 recent deliveries from the current cycle |
| `GET /api/matches/:id/balls?since=<seq>` | Public | `{balls}` strictly after the cursor in ascending order. Omitting it requests full history. |
| `POST /api/matches/:id/predictions` | Fan | `{innings,over,bucket}` → `201`. Include optional `cycle` to reject stale picks. |
| `GET /api/matches/:id/leaderboard` | Public or bearer | `{cycle,next,leaderboard,mine}`. A fan token includes that fan's picks. |
| `GET /api/matches/:id/chat` | Public | `{messages}` in increasing ID order |
| `POST /api/matches/:id/chat` | Fan | `{text}`, one line of 1–280 characters → `201 {message,moderation}` |
| `POST /api/matches/:id/ask` | Signed in | `{question}`, 1–240 characters → `{answer,mode,source}` with optional `fallbackReason`. A refusal is HTTP 200 with `mode: "refused"`. |
| `GET /api/matches/:id/recaps` | Public | `{recaps}`, newest first |
| `POST /api/matches/:id/simulate` | Admin | Generate one server-selected delivery → `{ball}` |
| `POST /api/matches/:id/simulation/status` | Admin | `{mode,seq,nextAt}` |
| `POST /api/matches/:id/simulation/pause` | Admin | Stop automatic deliveries and return status |
| `POST /api/matches/:id/simulation/start` | Admin | Start or resume automatic deliveries and return status |

**Picks.** Read `next` from the leaderboard. For example, if the target is innings 1, over 2, send `{"innings":1,"over":2,"bucket":"6-10"}`. Valid strings are `0-5`, `6-10` and `11+`. The first delivery locks the over, including a wide or no-ball. Completed overs include extras. The demo voids picks for unfinished or unplayed overs at innings end.

**Errors.** Invalid input can return 400, missing or expired authentication 401, wrong role 403, duplicate or closed picks 409 and oversized JSON 413. Chat returns 422 for blocked content and 503 when moderation cannot decide. Rate limits return 429. Ask allows ten attempts per account per minute.

### WebSockets

| Public subscription | Frames |
|---|---|
| `/ws?matchId=demo&since=<seq>` | Ordered `ball` frames with an increasing integer `seq`, a `ready` frame with `through`, then live deliveries |
| `/ws/chat?matchId=demo` | A `history` frame followed by `chat` frames with room-specific message IDs |

Use `wss://` on the live origin. A match cursor is the last contiguous event applied. Reconnect on close code `4008` with the updated cursor to continue a replay longer than 256 deliveries. On `4009`, fetch a fresh snapshot. Optional `&commentary=1&recaps=1` adds side messages that never advance the cursor. Both sockets are read-only.

## Tests and release evidence

`npm test` runs Vitest. `npm run check` also builds the Worker, React client and versioned offline shell. The [operations guide](docs/OPERATIONS.md) covers hosted inference, local smoke tests and release checks. See the [regression record](Krikbuzz-Release-Regression.md) for measured results and the [dated competition audit](Krikbuzz-Competition-Audit.md) for earlier findings and follow-up.

<details>
<summary>403 automated tests by suite</summary>

| Test suite | Passed | What it checks |
|---|---:|---|
| [Match questions and request limits](tests/match-questions-and-request-limits.test.js) | 23 | Innings and result lookups, guarded paraphrases, refusals and bounded JSON input |
| [Offline scorecard and recaps](tests/offline-scorecard-and-recaps.test.js) | 15 | Public scorecard storage, cache isolation, recap validation, short chases and WebSocket closure |
| [Grounded AI](tests/grounded-ai.test.js) | 44 | Ask fixtures, commentary validation, cache reuse, malformed outputs, moderation and delayed responses with a model double |
| [Chat](tests/chat.test.js) | 41 | Moderation fixtures, authorization, input limits, concurrent posting, recovery, retention and simulated hosted failures |
| [Predictions](tests/predictions.test.js) | 6 | Exact and adjacent scoring, boundaries and migration |
| [Accounts](tests/accounts.test.js) | 10 | Registration and login, Worker-compatible hashing, private password material, sanitized failures, role enforcement, sessions and throttling |
| [Recovery](tests/recovery.test.js) | 5 | Offline start, resume cursor, stale callbacks, invalid responses and retry |
| [Feed](tests/feed.test.js) | 3 | Out-of-order arrivals, duplicates and failed application |
| [Persistence](tests/persistence.test.js) | 27 | Real SQLite with simulated alarms, HTTP reads, cursor validation, rollback, cycle changes, restart, delayed AI, Ask limits and recap transactions |
| [Batting](tests/batting.test.js) | 27 | Player identity, scoring, strike changes, dismissals, tied leaders and replay |
| [Delivery generation](tests/generator.test.js) | 24 | Weighted outcomes, boundary values, event metadata and replay from a snapshot |
| [Match lifecycle](tests/match.test.js) | 23 | Innings changes, chases, results, cycle restarts and replay |
| [Scoring](tests/scoring.test.js) | 140 | Runs, extras, wickets, event order, input validation, immutability, formatting and replay |
| [Health](tests/health.test.js) | 3 | HTTP 200 with the expected JSON, 405 for POST and 404 for an unknown route |
| [AI benchmark](tests/ai-check.test.js) | 12 | Synthetic cases, answer keys, moderation labels, truncation and usage estimates |

</details>

## AI usage log

These development notes record AI assistance, developer review and verification at the time of each entry. Earlier open items remain visible for traceability. The [release follow-up](Krikbuzz-Release-Regression.md#release-follow-up) records later outcomes.

<details>
<summary>Development history and verification</summary>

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
| 23 Dec · ChatGPT / Codex | Connect the demo scoreboard and exercise 50 viewers | Commit before broadcast, replay from the last applied sequence and buffer gaps | Developer review pending. Browser rendering unverified. | 246 tests and both builds passed. Local maximum 23 ms across 150 live receipts. Recovery matched SQLite. |
| 23 Dec · ChatGPT / Codex | Build scoreboard, timeline, accounts and admin simulation | Reuse the match engine, isolate account storage and verify roles on the server | Developer review pending. The manual action produces one server-generated event. | 255 tests, both builds and Wrangler dry run passed. Chromium exercised reconnect, filters, signup, session restore, logout and admin simulation. Local 50-viewer maximum 24 ms over 150 live receipts. |
| 23 Dec · ChatGPT / Codex | Add fan predictions and live standings | Store unique picks and settle with delivery writes | Scoring and partial-over policy await developer confirmation. | 258 tests passed. Chromium verified fan submission, live leaderboard and reload. Public deployment pending. |
| 24 Dec · ChatGPT / Codex | Correct prediction scoring | Recalculate settled picks from saved runs and count exact hits separately | User clarified the 10/3 rule. Adjacent includes either direction. | Tests cover all bucket combinations, boundaries and restart. |
| 24 Dec · ChatGPT / Codex | Implement fan chat and moderation | Independent chat object, rolling limit, local classifier and optional hosted check | Developer review pending. Public history is capped at 50. | Two Chromium sessions verified live delivery while paused, rejection, reconnect and reload. The first post-resume score check timed out. Repeat passed after observing the advancing sequence, max 45 ms for 150 live receipts. |
| 24 Dec · ChatGPT / Codex | Integrate Workers AI for commentary, Ask and moderation | Validate generated lines, classify questions and derive facts from SQLite-backed state | Tightened whole-question matching after detecting a risk of answering historical questions with current scores. Developer review pending. | Vitest, local browser, socket replay and dry run checked. Provider behaviour simulated. Live accuracy and production performance remain open. |
| 25 Dec · ChatGPT / Codex | Investigate both hosted Ask fallbacks | Clarify label examples and validate exact aliases. Expose safe fallback categories. | Preserve the strict hosted assertion and server lookup. | Developer observed hosted chat and commentary labels. Developer reran the hosted check successfully for both Ask questions, moderation and all three lines. |
| 25 Dec · ChatGPT / Codex | Improve phone layout, keyboard access and recovery | Add section links, context-specific retries, connection status and in-memory draft retention | Keep the confirmed cursor through outages and avoid automatic resubmission. Developer review pending. | 347 tests, both builds, local Chromium, axe-core and 50-viewer replay checks passed. Public verification and human screen-reader review pending. |
| 25 Dec · ChatGPT / Codex | Offline scorecard, innings recaps and optional speech | Cache the public shell, save only scorecard fields and let the model select three verified facts | Handled immediate microphone denial and acknowledged peer close frames after Wrangler stalled on reconnect. Developer review pending. | Local offline reload, new offline tab, recovery and recap replay passed. Model selection and speech were simulated. The developer later verified the hosted recap. Physical device testing remains open. |
| 26 Dec · ChatGPT / Codex | Investigate refused innings questions, hidden commentary and release readiness | Add phase and result, guarded model routing, a visible ticker with optional speech, bounded JSON and release checks | Replace repeated public reads with WebSocket standings and refresh private picks on settlement. Developer review pending. | Local suite, browser checks with simulated audio and dry run passed. Hosted rerun, real audio and public checks pending. |
| 26 Dec · ChatGPT / Codex | Diagnose production authentication and review the repository | Align password derivation with the deployed runtime and use descriptive test names | Developer migrated the administrator verifier, preserved the signing secret and deployed the correction | Developer reported 392 tests and ten production authentication checks passed. Legacy fan hashes still need a separate reset path. |
| 27 Dec · ChatGPT / Codex | Investigate chat 503s for greetings with a question mark | Separate chat text from model instructions and log only failure categories | Keep strict moderation and add greeting checks. Developer review pending. | The developer reported that the question forms returned 503. The original provider response is unknown. Hosted retesting pending. |
| 27 Dec · ChatGPT / Codex | Investigate variable WebSocket delays and verify recovery | Measure all 50 viewers, keep the strict deadline and compare replay with HTTP history | Developer repeated checks on another network. Kept earlier slow runs in the evidence. | Results varied by connection. Clock differences and the cause of the slowest observations remain unresolved. |
| 27 Dec · ChatGPT / Codex | Follow up on greeting moderation and accessibility | Check punctuation variants and name the compact match summary | Developer tested the original account in production and committed the landmark in 187a877 | Hosted local checks accepted the greeting variants. Test 2 could publish again in production. |
| 27 Dec · ChatGPT / Codex | Refine the account dialogs and feedback during slow requests | Preview a pick locally, restore failed chat drafts and keep settlement and moderation on the server | Developer reported UI01–UI15 passed, pushed 9d71c04 and deployed the rebuilt client | 403 tests and release dry run passed. Live assets include the named region and new account controls. |
| 27 Dec · ChatGPT / Codex | Reconcile release evidence and prepare documentation | Check the live assets and replay, document the API, object ownership and failure paths | Documentation prepared for developer review | Public health, snapshot, HTTP replay and a single reconnecting WebSocket checked. No production form submissions or hosted AI smoke tests during the documentation review. |

</details>
