# Krikbuzz Live

Krikbuzz Live is a mobile cricket match centre for fans who lose connection mid-over. The goal is to recover every missed delivery in order, restore the score and resume live play.

[Live application](https://krikbuzz-live.ahmedmochi.workers.dev) · [Health endpoint](https://krikbuzz-live.ahmedmochi.workers.dev/api/health) · [Architecture](ARCHITECTURE.md)

**Project status · 26 December 2026**

- **Deployed on 22 December.** The React page checks the Cloudflare Worker and displays **API connected** when the health request succeeds.
- **Tested locally.** The [generator](server/src/cricket/generator.js) produces deliveries for the [match controller](server/src/cricket/match.js) and [scoring engine](server/src/cricket/scoring.js). The local demo tracks both batting cards, plays both innings and verifies replay in memory. The deployed build covers the connection check only.
- **Local match API.** One SQLite-backed Durable Object generates and stores balls after the first match read. The [replay check](scripts/check-match.mjs) compares a recovered match with a fresh snapshot. Local WebSocket delivery passed the 50-viewer check. Public verification is pending.

## Setup

Use Node.js 24 and npm. Run these commands from the repository root.

```sh
npm ci
npm run setup:local
npm run check
npm run dev
```

Open the URL printed by Vite. Watch the event number advance. The score stays visible during reconnects. Stop the server with Ctrl+C. After a successful build, `npm run preview:pwa` starts a local preview with the production client and local Worker. The regular `npm run preview` uses the build’s remote AI binding and may require Wrangler login.

The public scoreboard uses local SQLite without a Cloudflare login. The account routes require a signing key. `npm run setup:local` generates an ignored `.dev.vars` with that key and an admin password hash. Save the printed email and password privately. The command never overwrites an existing file. If you already have one, generate a new file by running `node ../scripts/setup-local.mjs` from a new empty subfolder. Copy only the missing settings into your existing file, remove the temporary secrets file and restart Vite. Keep the admin email, salt and hash together. See [.env.example](.env.example).

The timeline shows up to 80 deliveries from the current match. Choose **Boundaries** or **Wickets** to filter it. Each entry shows the score after the delivery. A wide advances the event ID while the over stays unchanged.

## Tests and build

`npm test` runs Vitest. `npm run build` builds the React client and Worker. `npm run check` runs the tests first and starts the build only if they pass.

The local build passed **388 tests** and both builds using Node.js 24.

| Test suite | Passed | What it checks |
|---|---:|---|
| [Match questions and request limits](tests/match-questions-and-request-limits.test.js) | 23 | Innings and result lookups, guarded paraphrases, refusals and bounded JSON input |
| [Offline scorecard and recaps](tests/offline-scorecard-and-recaps.test.js) | 15 | Public scorecard storage, cache isolation, recap validation, short chases and WebSocket closure |
| [Grounded AI](tests/grounded-ai.test.js) | 44 | Ask fixtures, commentary validation, cache reuse, malformed outputs, moderation and delayed responses with a model double |
| [Chat](tests/chat.test.js) | 30 | Moderation fixtures, authorization, input limits, concurrent posting, recovery, retention and simulated hosted failures |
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

**Local persistence check.** The SQLite test stores all seven events and retrieves 6 and 7 after a simulated restart. Public WebSocket recovery and settlement in bucket `6-10` are pending.

## Feature status

| ID | Capability | Status | Evidence or next check |
|---|---|---|---|
| Health | GET /api/health | Verified in production | HTTP 200, exact JSON response and incognito access verified |
| M1 | Sign-up, login and roles | Local JWT, revocable sessions, fan and admin | Local tests cover the Worker-compatible hash; production auth failed at 600,000 iterations and must be reverified after credential migration |
| M2 | Scoring and storage | Local SQLite, scheduled simulation and HTTP replay | Verify public cadence, restart recovery and the viewer scoreboard |
| M3 | WebSocket delivery | Local 50-client and reconnect checks passed | 50 clients receive every live ball within one second, ordered reconnect |
| M4 | Predictions and leaderboard | Verified locally | One pick per fan and over, lock on start, settle once |
| M5 | Chat | Verified locally | Live messages, 5 per 10 seconds, abusive text blocked with 422 |
| M6 | AI commentary and Ask | Hosted checks passed before the new innings lookup | Recheck all three Ask labels, moderation and commentary before release |
| M7 | Mobile and accessibility | Local browser checks passed | Keyboard, responsive widths, offline recovery and automated accessibility checks. Manual screen-reader and device review pending |
| Bonus | Innings summaries | Hosted recap verified locally by developer | Check the public recap on a completed innings |
| Bonus | Offline scorecard | Verified locally in Chromium | Check installed app on a physical phone |
| Bonus | Voice Ask | Simulated input, playback and denial recovery | Verify microphone and speech service on a supported device |


## Offline scorecard, innings recaps and voice

### Test the installable build

Run `npm run check` then `npm run preview:pwa`. Use **http://localhost:4173/** on the same browser profile throughout. This previews the production client with the local Worker, local moderation and a separate database in `.wrangler/pwa`. Use the existing local setup for admin access. Create a test fan here if needed. The simulator must be running for new deliveries.

1. Wait for **Scorecard available offline** under the score. The browser may offer Install or Add to Home Screen. Installation is optional.
2. Wait for a few deliveries and note the event number. Use the browser network tools to go offline, then reload normally. Check the saved time, event, score, batting figures and target. In the second innings, both cards should appear. A first visit requires connectivity.
3. Restore the network. A fresh snapshot replaces the read-only card and the socket resumes live updates. Try the installed app on a phone over HTTPS before submission. Localhost is for testing on the same device.
4. After a build update, visit online, close all app tabs and reopen to activate the new worker. Clearing site data removes the saved card. A regular development server does not register the service worker.

### Verify the next innings

Under **Card**, each completed innings has a headline and three highlights. The scorebook version appears immediately. Workers AI selects and orders verified facts when available. The two most recently completed innings remain accessible with their own match identifiers across the demo loop. Existing history from before this upgrade is not backfilled.

For a local check run `npm run check:recap -- http://localhost:4173` in another terminal. For real inference start `npm run dev:ai` on the usual development port, then run `npm run check:recap -- --hosted`. The script waits up to 150 seconds for a newly completed innings, checks the closing ball, and requires three distinct highlights. Hosted mode also requires the Workers AI label. For a different port, put the origin before `--hosted`. The simulator must be advancing. Monitor Cloudflare usage because hosted mode requests one additional selection per innings, even with no viewers.

### Voice Ask

Sign in and open **Ask**. Where supported, press **Voice input**, allow microphone access and say “Who is the top scorer?” Review or edit the transcript and press **Ask**. **Read answer** speaks the returned answer. Recognition and playback support vary independently. English (India) is requested. The browser may send audio or text to a speech service. The app sends only the submitted question to the existing Ask API. No recording is saved by the app. Typing remains available when speech is absent or denied.

## Using the match centre

The compact score and six section links stay visible in portrait view. **Score** shows the match, **Balls** filters the timeline, **Card** shows batting figures and **Picks** includes the leaderboard. **Ask** and **Chat** keep separate inputs. Each sign-in prompt opens the same account dialog.

### Local acceptance checks

1. Run `npm run dev`. Check the match at phone and desktop widths. The page should fit without horizontal scrolling. Confirm the score remains readable and each shortcut takes focus to its section.
2. Use Tab to reach **Skip to match** and press Enter. From an account prompt, use Tab and Shift+Tab inside the dialog, then Escape to return. Try the timeline filters with the keyboard. A filter with no results should explain why it is empty.
3. Sign in as a fan. Type an unsent message and question, then enable Offline in browser network tools. The last score should stay visible. Picks and sending should be disabled. Restore the network and wait for Live. Check both drafts and compare the event number with a second window. Drafts live only in the open page.
4. Block the match listing request on initial load and unblock it before selecting **Retry now**. Separately fail the leaderboard and Ask requests. Use **Retry standings** or **Retry question** after restoring access. Check history before resending any unconfirmed chat message or pick.
5. Enable reduced motion and verify the loading placeholder is still. With a screen reader, check the match status, table column names, striker, dialog name, chat and answer announcements. Record results on a real device before submission.

Local Chromium checks covered 320, 375, 390, 430, 768, 801, 960, 1024 and 1280 CSS pixels. Automated axe-core scans covered selected guest, signed-in, loading, dialog and error states. These checks do not establish full WCAG conformance.

## Commentary and Ask the match

The score panel shows **Live commentary** above the over chips. It uses the batter who faced that delivery, even after a change of strike or innings. On supported browsers **Listen** reads the current line and then new live balls. Late edits do not trigger speech again. New deliveries can interrupt a long line. Reconnecting or using Ask voice stops playback. Browser speech services may process this public text remotely.

The timeline shows one line per delivery. **Scorebook** means the server rendered the event directly. **Workers AI** means the server validated the generated line for that delivery or reused a verified line for identical facts. Scores continue even when inference is slow.

Sign in and ask “Which innings is on going now ?”, “Which team is batting?”, “Who won the match?”, “Who is the top scorer?”, “What is the score in the first innings?”, “How many extras?” or “What happened on the last ball?”. Other supported topics include wickets, overs, run rate, boundaries, striker and target. Top scorer includes both teams in this match unless an innings is specified. Other statistics default to the current innings. The answer identifies the match and event used. An unavailable fact or unrecognized phrasing receives a refusal. Try “Who will win?” or “Invent a score of 999/0.”

### Local checks

Use the existing local account setup and a running simulator. Keep Terminal 1 open. Substitute the origin Vite prints if it changes. The local smoke check creates a synthetic fan and four approved chat messages in local storage, then signs out. It sends no real credentials to the model.

| Mode | Terminal 1 | Terminal 2 |
|---|---|---|
| Offline with local moderation and no legacy chat credentials | `npm run dev` | `npm run check:ai` |
| Local app using real Workers AI | `npm run dev:ai` | `npm run check:ai -- --hosted` |
| Example for another port in hosted mode | `npm run dev:ai -- --port 5174` | `npm run check:ai -- http://localhost:5174 --hosted` |

Stop the previous Vite process before changing modes. For hosted mode, check `npx wrangler whoami` and use `npx wrangler login` if needed. Hosted dev and the production build use the **AI** binding through the Cloudflare Vite plugin. They send delivery facts, supported question text and locally accepted chat text to Workers AI and consume account quota. Use synthetic data, monitor usage and stay on the free plan. No separate AI key is needed for this binding. Verify `env.AI` in the dry run before deploying. A passing offline run alone cannot demonstrate live model behaviour.

The hosted smoke check requires Workers AI labels on the score, top-scorer and innings questions, a match reaction, three variants of “How are you” and three consecutive commentary lines. It also checks an anonymous request, refusals and a locally blocked insult. A cached verified line can satisfy the commentary check. Confirm fresh calls on the account dashboard. A missing label, unavailable provider or paused simulator can cause the strict check to fail.

The model classifies a question. The server supplies the facts. For supported direct questions, a model failure still gives a **Scorebook** answer. Other narrowly screened paraphrases, such as “Can I get a quick update on the score?”, need a matching model label. Unsupported details, future outcomes and uncertain paraphrases receive a refusal.

## Fan chat

The room is public to read. Sign in with a fan account to post one line of up to 280 characters. Sign out before switching roles. Only the latest 50 approved messages are retained for the demo room across match cycles. Pausing the simulation does not pause chat.

1. Start Vite. Open a regular and a private browser window. Create a fan account in each. Send a message and check it appears once in both windows.
2. Try a personal insult. Expect HTTP 422 and no new history entry. A rejected moderation attempt uses a rate-limit slot.
3. After ten quiet seconds send six quick messages from one fan. The sixth returns 429 with Retry-After. Another fan can still post.
4. Reload to recover recent messages. To run just the automated chat checks, use `npm test -- tests/chat.test.js`.

Local moderation runs by default with no new credentials or model calls. It combines text rules with a small naive Bayes classifier trained on synthetic phrases. False positives and misses are possible, particularly for unseen languages and disguised abuse. The 24 sample cases are regression checks, not an independent accuracy estimate.

In hosted dev and production the AI binding reviews locally accepted chat before publication. A block returns 422. A timeout, malformed verdict or service failure withholds the message with 503. The older `CHAT_AI_ACCOUNT` and `CHAT_AI_TOKEN` pair is optional for REST-only moderation when the binding is absent. Leave both unset for fully offline development.

## Predictions

Sign in as a fan. Pick a runs bucket for the displayed innings and over before the first delivery, including a wide or no-ball. Picks are final. Each completed over awards 10 points for the exact bucket, 3 for either adjacent bucket and 0 for a two-bucket miss. Runs include extras. An unfinished or unplayed over is void. The partial-over assumptions await confirmation against the brief.

The top 10 reset each demo cycle. Tie order uses display name then user ID. Use a second tab to watch live updates. Reload to verify that My picks survives. The admin can accelerate testing in a separate browser profile.

- POST /api/matches/demo/predictions with a fan Bearer token and JSON `{"innings":1,"over":2,"bucket":"6-10"}`. Use the current next target. The UI includes cycle to reject stale picks. Expect 201 on success, 400 for invalid input, 401 for missing credentials, 403 for an admin or 409 for a duplicate or closed target.
- GET /api/matches/demo/leaderboard returns cycle, next, leaderboard and mine. Only an authenticated viewer receives their own picks.

## Test logins

| Role | Access in this revision | Verification to add |
|---|---|---|
| Viewer | Open the local URL without signing in | Verify the deployed scoreboard. |
| Fan | Sign in → Create fan account. Use a unique test email and a 10–128 character password. | Sign out and sign in again. No admin controls should appear. |
| Admin | Use `admin@krikbuzz.invalid` and the password printed by local setup. | Select Admin controls → Simulate one ball. Check the recorded event ID in the timeline. |

Only publish intentionally public, disposable demo credentials scoped to synthetic data. Keep all real passwords, signing secrets, tokens and infrastructure credentials out of Git.

## Target public contract

The [Worker](server/src/index.js) implements health, match listing, ball history, the demo socket, authentication, admin simulation, predictions, standings, fan chat and Ask. Only health has been verified publicly.

| Transport and path | Input or guarantee |
|---|---|
| `GET /api/health` | `{"status":"ok"}` |
| `POST /api/auth/signup` | `{email,password,name}` returns `{token,user}` |
| `POST /api/auth/login` | `{email,password}` returns `{token,user}`. Use Bearer authentication. |
| `GET /api/auth/me` | Bearer token returns `{user}`. |
| `POST /api/auth/logout` | Revoke the current Bearer session. |
| `GET /api/matches` | Includes match ID `demo` and the latest 80 events in `recent`. |
| `GET /api/matches/:id/balls?since=<seq>` | `{"balls":[...]}` containing every ball strictly after the cursor, ascending |
| `/ws?matchId=<id>&since=<seq>` | WebSocket. Each delivery is a JSON message with `"type":"ball"` and increasing integer `seq`. |
| `POST /api/matches/:id/predictions` | `{innings,over,bucket}` with string bucket `0-5`, `6-10` or `11+` |
| `GET /api/matches/:id/leaderboard` | Return standings. Also update the UI live. |
| `GET /api/matches/demo/chat` | Public `{messages}` ordered by message ID. |
| `POST /api/matches/demo/chat` | Fan Bearer token and JSON `{text}`. Returns 201 with `{message}`, 422 for abuse or 429 for excess attempts. |
| `/ws/chat?matchId=demo` | Read-only WebSocket. A history frame followed by chat frames. |
| `GET /api/matches/demo/recaps` | Public `{recaps}` ordered newest first. Opt into live recap frames with `&recaps=1` on the match socket. |
| `POST /api/matches/:id/ask` | Bearer token and JSON `{question}` (1–240 characters). Returns `{answer,mode,source}`. Unsupported questions return 200 and `mode: "refused"`. Ten requests per account per minute, then 429. |
| `POST /api/matches/:id/simulate` | Admin Bearer token only. No body required. Generates and commits one delivery, returns `{ball}` and reschedules the next alarm. |

## Deployment

The API and static assets share one origin on Cloudflare Workers. Deployment is manual. A GitHub push does not deploy the application. Use a Cloudflare account and the Wrangler CLI installed by `npm ci`.

```sh
npx wrangler whoami
npx wrangler secret list
npm run check
npm run check:capacity
npm run check:release
```

Sign in with `npx wrangler login` if needed. Check the target account, Worker name and existing secret **names** privately. A failed listing is not proof that no secrets exist. The capacity estimate runs locally. The release check screens indexed paths, local Git history paths, build bindings and known secret values, then performs a Wrangler dry run. It cannot certify history contents or remote settings. Confirm the redirected configuration uses `dist/krikbuzz_live/wrangler.json`, assets use `dist/client` and the AI and three Durable Object bindings are present.

**First release only.** If all four account secrets are absent, run `npm run prepare:secrets` in a private terminal. Save the admin password immediately in a password manager. The command creates a fresh JSON file at `%USERPROFILE%\.krikbuzz-live\worker-secrets.json` on Windows, never overwrites a file and uploads nothing. It contains `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_SALT` and `ADMIN_HASH`. It does not contain the admin password. Restrict access to your user account and keep it outside Git. Keep local credentials separate. No extra chat token is required with the AI binding. Rerun `npm run check:release`. For an existing deployment with a partial set of keys, reconcile those keys privately first. Do not silently rotate existing secrets.

**Existing deployment authentication recovery (manual).** After reviewing this change, use an interactive terminal at the repository root and run `npm run migrate:production-credentials`. The script reads `%USERPROFILE%\.krikbuzz-live\worker-secrets.json` without printing it. Enter the current admin password unchanged to preserve it, or enter a new password twice to rotate it; input is hidden. It generates a fresh salt and 100,000-iteration PBKDF2-SHA-256 verifier, updates only `ADMIN_SALT` and `ADMIN_HASH`, and preserves `JWT_SECRET` and `ADMIN_EMAIL`. It does not change Cloudflare or fan records. Do not use the first-release setup command for this migration. A 600,000-iteration administrator verifier must be replaced because the deployed runtime cannot verify it. Existing fan rows are retained, but there is no iteration metadata or reset flow: accounts with 600,000-iteration hashes cannot log in under the new configuration until an explicit reset/migration path is provided. Do not delete the Accounts Durable Object database.

From Windows Command Prompt at the repository root, the reviewed recovery sequence is:

```cmd
npm run check
npm run migrate:production-credentials
npm run check:release
npx wrangler whoami
set "JWT_SECRET="
set "ADMIN_EMAIL="
set "ADMIN_HASH="
set "ADMIN_SALT="
npx wrangler deploy --secrets-file "%USERPROFILE%\.krikbuzz-live\worker-secrets.json"
```

The credential migration changes only the private local file; deployment uploads its account secrets with the Worker version. `check:release` must pass before deployment. `whoami` and the Worker name must identify the intended Cloudflare account. Clear any same-named environment variables in this Command Prompt so they cannot override values from the secrets file. The final command is a production operation and must be run only with explicit approval. Do not run `wrangler secret put` separately for this fix: deploy `--secrets-file` applies the changed verifier with the code and leaves the unchanged JWT secret/email available. Record the prior version and inspect migration compatibility before rollback. Never publish the whole dist folder.

Afterward, verify the health endpoint, administrator login (existing or rotated password), wrong-password rejection, fan signup, fan login and session logout in a private browser. Confirm no hash, salt, token or stack trace is returned to the browser. Check Wrangler tail for absence of PBKDF2 `NotSupportedError` messages and monitor CPU/runtime errors. This is hosted verification; passing local tests and a Wrangler dry run do not prove production CPU capacity.

### Production verification

- Open the application in an incognito window and confirm that the **Live** event number advances.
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
| 27 Dec · ChatGPT / Codex | Investigate chat 503s for greetings with a question mark | Separate chat text from model instructions and log only failure categories | Keep strict moderation and add greeting checks. Developer review pending. | The developer reported that the question forms returned 503. The original provider response is unknown. Hosted retesting pending. |

## Reproduce the 50-viewer check

Ensure the simulator is running using **Admin controls → Start / resume** if paused. Wait until the event number advances. Keep `npm run dev` running. In another terminal run `node scripts/check-sockets.mjs http://localhost:5173` with the origin printed by Vite. Node 24 includes the WebSocket client. The script exits with an error on a timeout, out-of-order ball, duplicate, payload mismatch or live delay outside [0, 1000) ms. It measures the interval from generation to receipt on one machine. Remote clocks can differ.

All 50 viewers first receive three measured live events each. One disconnects for two events and resumes from its saved cursor. The script compares every viewer with persisted HTTP history through the next live ball. Replay time is excluded from live latency.

## Known limitations

- Public match deployment and production verification of accounts, chat and Workers AI remain pending.
- Public latency, sustained traffic, password hashing CPU cost and free-tier capacity need deployment tests. The snapshot covers a maximum of 80 recent deliveries. Older balls are available via HTTP history.
- Confirm over numbering and partial-over settlement against the competition brief before submission.
