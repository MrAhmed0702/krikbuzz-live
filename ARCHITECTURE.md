# Krikbuzz Live architecture

[Setup and feature status](README.md) · [Scoring engine](server/src/cricket/scoring.js) · [Scoring tests](tests/scoring.test.js)

## Implementation status · 26 December 2026

| Component | Current behaviour |
|---|---|
| React and Cloudflare Worker | Deployed on 22 December. The page checks `GET /api/health` and supports retries. |
| Scoring engine | Used by both the local match coordinator and the CLI. |
| AI feasibility benchmark | A standalone runner evaluates synthetic cases. The hosted app uses the AI binding for chat review, commentary and Ask. The developer verified the hosted check locally. Public deployment checks are pending. |
| Match services | Local Durable Object alarms drive SQLite writes and two HTTP read routes. The local scoreboard also consumes a read-only WebSocket feed. Predictions and fan chat also run locally. Public verification is pending. |

## Local match and account flow

```mermaid
flowchart TD
    UI[React match centre] -->|Snapshot and socket| Worker
    UI -->|Credentials or Bearer| Worker
    Worker -->|Signup, login, session lookup| Accounts
    Accounts --> Users[(Fans and sessions)]
    Worker -->|Viewer reads and verified admin actions| MatchCoordinator
    MatchCoordinator --> Deliveries[(Deliveries)]
    MatchCoordinator -->|Replay and live events| UI
    Worker -->|Validated fan| ChatRoom
    ChatRoom -->|Moderate before publishing| AI[Workers AI]
    MatchCoordinator -->|Classify question or generate line| AI
    MatchCoordinator --> Facts[(Verified lines and Ask limits)]
```

The match snapshot includes the last 80 persisted deliveries from the current cycle in ascending order. The React feed retains those events alongside the match and appends only successfully applied events. A new cycle clears the old timeline. The screen reverses a copy for display and filters locally. Full history stays available at the balls endpoint.

A separate SQLite-backed Accounts object owns normalized, unique fan emails, generated IDs, password salts and hashes, expiring sessions and a one-minute IP throttle. Signup rejects role assignment and reserves the configured admin email. The admin identity is configured separately through Worker secrets. The local setup script uses a random password and stores only its verifier. Password derivation uses Web Crypto PBKDF2 with SHA-256, 100,000 iterations and a random 16-byte salt, matching the currently confirmed Cloudflare Workers runtime ceiling. This is a security trade-off from the previous 600,000 iterations, not a guarantee that derivation fits every production CPU limit; hosted CPU verification remains required.

Fan rows store only salt and hash, with no hash algorithm or iteration metadata. Existing 600,000-iteration fan hashes therefore cannot be verified by the 100,000-iteration code; records are retained, but those users need an explicit future password-reset/migration flow. The admin verifier is held in Worker secrets and must be regenerated with the production credential migration command before this code is deployed. The command preserves the existing signing secret and email, accepts the current password again or a rotated password through hidden terminal input, and never uploads credentials.

The Worker checks a one-hour HS256 JWT with jose via Accounts, including issuer, audience, subject, expiry and session ID. Sessions can be revoked on logout. The server obtains the role from the account lookup. Browser tokens in sessionStorage survive a tab refresh but are accessible to page scripts. Avoid untrusted scripts and raw HTML. The demo limits authentication to 20 attempts per IP per minute. A single account object is simple for this demo and may bottleneck larger deployments. Email verification, account recovery and production CPU limits remain open.

Only an authenticated admin can request a manual ball. The Worker discards the submitted body. The coordinator runs the same generation, transaction and broadcast path as an alarm. Each manual delivery sets a new due time. An earlier scheduled alarm arriving early is rescheduled. Repeated manual actions are distinct requests, so verify the timeline after a timeout before retrying.

## Predictions and standings

The Worker authenticates the fan and forwards only server-derived identity alongside the pick. The coordinator checks the last persisted delivery and inserts synchronously. A unique SQLite key covers cycle, innings, one-based over and fan. The next unstarted over is eligible, including the opening over of a chase during the final over of the first innings. A first wide or no-ball advances the lock immediately.

At six legal balls, total all runs in that over and update pending rows once. Void outstanding rows in an ended innings. The update, delivery insert and next alarm share a transaction. Sum settled points per fan for the current cycle. The closing ball contains the top ten in its leaderboard field, keeping WebSocket replay identical to persisted history. Guests use the latest settlement in the snapshot or WebSocket feed. A signed-in fan fetches private results when the connection becomes live, after submitting, on explicit retry and when a pending pick reaches settlement. Another tab’s private changes may need a refresh. Larger audiences may require caching and reducing concurrent private reads at over boundaries. Previous cycles remain in SQLite.

## Deployed request path

The repository has one root package manifest and lockfile. [Vite](vite.config.js) serves the client and Worker on the same origin locally. In production, the Worker serves the React build through Cloudflare Workers Static Assets. Deployment uses Wrangler 4.176.2 and is manual.

```mermaid
sequenceDiagram
    participant Page as React page
    participant Route as Same-origin router
    participant API as Worker
    Page->>Route: GET /api/health
    Route->>API: Forward API request
    alt HTTP 200 with status ok
        API-->>Page: JSON response
        Page->>Page: Show API connected
    else Error, invalid response or timeout
        Page->>Page: Show Try again
    end
```

The diagram describes the health-only deployment from 22 December. [Wrangler](wrangler.jsonc) routes `/api/*` and `/ws` to the Worker first. The [handler](server/src/index.js) serves the health response with `Cache-Control: no-store`, returns 405 for another method on that path and 404 for unknown paths. The local Worker forwards valid demo upgrades to the coordinator.

The client entry is [main.jsx](client/src/main.jsx). The HTML shell and Vite configuration sit at the root. The optional local Worker inspector is disabled because port discovery failed in the isolated test environment.

## Scoring engine

The [scoring module](server/src/cricket/scoring.js) is a pure JavaScript reducer. Given the same starting score and ordered events, it produces the same result. It reads no clock, database, network or model output. The caller supplies a trusted state from the initializer, a previous successful update or a validated snapshot.

| Function | Responsibility |
|---|---|
| `createScore(lastSeq = 0)` | Start an innings with zero runs, wickets and legal balls. Carry the previous match sequence into a new innings. |
| `applyDelivery(state, ball)` | Validate the next event and return a new state. Invalid deliveries leave the input state unchanged. |
| `getScoreboard(state)` | Return three display strings for `score`, `overs` and `runRate`. Keep formatting out of the replay state. |

### Why the scorer tracks two counters

A wide changes the score but does not advance the over. A client that reconnects using the legal-ball count could request an event it already applied. The four numeric fields below preserve both the cricket score and the exact position in the event history.

| State field | Update for an accepted delivery |
|---|---|
| `totalRuns` | Add `batterRuns + extras`. |
| `wickets` | Add one if `isWicket` is true. |
| `legalBalls` | Add one for a normal delivery only. Reset at the next innings. |
| `lastSeq` | Set to the accepted `seq`, including wides and no-balls. Keep it across innings. |

### Simulator rules implemented by the scorer

Each event has `seq`, `deliveryType`, `batterRuns`, `extras` and a boolean `isWicket`. The sequence must be a positive safe integer equal to `lastSeq + 1`. The supported batter runs are 0, 1, 2, 3, 4 and 6.

| Delivery | Batter runs | Extras | Counts toward over | Wicket allowed |
|---|---|---:|---|---|
| `normal` | Any supported value | 0 | Yes | Only with zero runs |
| `wide` | 0 | 1 | No | No |
| `no-ball` | Any supported value | 1 | No | No |

These are simplified simulator rules. The tenth wicket counts as a legal delivery and closes the innings. Any subsequent delivery is rejected until the caller starts a new innings with `createScore(previous.lastSeq)`. The match controller applies over limits, chase targets and innings transitions.

Overs use the quotient and remainder of `legalBalls` divided by six. For example, 13 legal balls display as `2.1` overs. The run rate uses `totalRuns * 6 / legalBalls`, so 34 runs from 13 balls display as `15.69`. Before the first legal ball it displays `—`, even if a wide has scored. After a legal dot with no runs it displays `0.00`.

### Replay verified in memory

The [replay test](tests/scoring.test.js) processes eight events, including a wide, a no-ball and a wicket. It also saves the score after event 3 and replays events 4–8 from that state.

| Checkpoint | Runs | Wickets | Legal balls | Last sequence |
|---|---:|---:|---:|---:|
| Saved state | 10 | 0 | 1 | 3 |
| After replay | 19 | 1 | 6 | 8 |
| Uninterrupted processing | 19 | 1 | 6 | 8 |

The suite checks the expected score and equality between the two paths. A missing or repeated sequence throws. Applying one delivery takes O(1) time. Replaying k ordered events takes O(k) time and O(1) live scoring state, excluding the input history and any arrays created by the caller.

The [seven-event example](README.md#first-acceptance-example) separately checks recovery after a wide on event 6. The scoring examples run in memory. A separate persistence test now exercises the seven-event example with SQLite and coordinator reconstruction.

## Match lifecycle

The [controller](server/src/cricket/match.js) takes trusted match state and one supplied delivery. A single phase determines whether a ball or a restart is legal. Team A bats first. The configurable demo default is five overs per side, and a level finish is a tie.

```mermaid
flowchart TD
    A["FIRST_INNINGS"] -->|Limit or ten wickets| B["SECOND_INNINGS"]
    B -->|Target, limit or ten wickets| C["COMPLETE"]
    C -->|Explicit restart| A
```

- `createMatch(oversPerInnings = 5)` starts cycle 1 of `demo`. The active innings lives in `score`.
- `applyMatchDelivery(match, ball)` scores first, then checks the updated state. An ordinary ball leaves the phase unchanged. The last ball of innings one remains in `firstInningsScore`. The chase starts with zero runs, wickets and legal balls and the same last sequence.
- `getTarget(match)` derives the first total plus one. `getMatchResult(match)` returns null until completion. A wide or no-ball can win a chase. The final score remains available until `startNextCycle(match)` advances the cycle and resets the innings.
- A completed match rejects further balls. An active match rejects a restart. The controller delegates sequence and delivery validation to the scorer.

**Replay boundary.** Capture cycle and innings from the state before applying a ball. The returned state can already belong to the next innings. A restart consumes no delivery sequence. The coordinator records the new cycle on its first delivery so a returning client can reproduce the restart before applying that ball. The tests exercise this step explicitly in memory.

## Batter identity and strike rotation

The [batting module](server/src/cricket/batting.js) has a fixed order of eleven fictional players for each team. Team A is Ahmedabad Falcons and Team B is Mumbai Strikers. IDs such as `A1` and `B1` identify roster slots. Names are display labels. Keep the order stable across replays and version it before supporting roster changes.

1. Before scoring, `getDeliveryContext(match)` reads the current cycle, innings, over, team and both batter IDs. The generator puts those values on the event. The receiving controller checks them against its own state. Legacy inputs without any player IDs can still derive the pair from the batting order. A player-tagged event requires the complete context.
2. After validating the ball, credit only `batterRuns` to the original striker. Track the penalty in `batting.extras`. In this simulation fours and sixes always count as boundaries. A no-ball counts as a ball faced but a wide does not. Neither advances the over. The sum of batter runs plus extras must match the team score.
3. If the innings ended, close the card with both active indices set to null. Otherwise replace a dismissed striker with the next unused player. The simulator supports only scoreless striker dismissals on normal balls, with no run-outs, byes or crossed batters on a wicket.
4. Swap the pair for odd runs off the bat, then independently swap them when a normal ball completes the over. A single on ball six leaves the same player facing the next over. A wicket on ball six leaves the surviving partner facing, provided the innings continues.

`match.batting` contains the current card. The controller saves the finished first card in `firstInningsBatting` and opens a fresh card for B. A new cycle clears both teams' figures. `getTopScorers(card)` includes all tied leaders, even if dismissed, and returns an empty array until someone scores off the bat.

Snapshots for mid-innings recovery must include the batting state. Rebuild older score-only snapshots from complete event history before resuming. The [tests](tests/batting.test.js) verify both cards after replay across the innings break.

## Weighted delivery generation

[generateDelivery](server/src/cricket/generator.js) receives a trusted, active match and an optional random function. The default is `Math.random`. A single draw in [0, 1) selects the first outcome whose cumulative share exceeds the draw. Drawing the whole outcome together prevents a wide from receiving batter runs or a wicket.

| Outcome | Weight out of 100 |
|---|---:|
| Dot, single, two, three, four, six | 36, 22, 10, 2, 11, 5 |
| Wicket on a scoreless normal ball | 6 |
| Wide | 4 |
| No-ball with 0, 4 or 6 batter runs | 2, 1, 1 |

The weights mirror the synthetic [commentary cases](ai-check/cases.mjs) without importing the benchmark at runtime. They describe a demo distribution. Real matches can vary with players, conditions and match phase. Outcome probabilities remain independent of player identity. Only a subset of the no-ball outcomes accepted by the scorer is generated.

Each generated event records the current cycle, innings, one-based over and next sequence. The over is `Math.floor(legalBalls / BALLS_PER_OVER) + 1` before scoring. At 0.5 overs both a wide and the following legal ball belong to over 1. A completed match requires an explicit restart before another draw.

The [local demo](scripts/simulate-match.mjs) passes each ball to `applyMatchDelivery` and saves it in memory. Replay uses those saved events directly. The demo stops at the result and has a 500-event safety limit. The Worker also uses this generator, with the persistent schedule below.

## Persistent match simulation

[Worker routing](server/src/index.js) accepts only the known match and valid read requests. The `MATCHES` binding resolves `demo` to one [coordinator](server/src/match-coordinator.js). The `v1` migration creates a SQLite-backed class. Keep the migration when adding future tags.

1. A first valid match request sets an alarm if none exists. Deployment by itself does not instantiate the object. The deployment check in the README starts it. A later request can restore a missing alarm.
2. An alarm checks the next due time. An early repeat reschedules without scoring. A due invocation generates one ball, calculates the next match and schedules the next event 2,800 ms from the current invocation. Late alarms never generate a burst of fictional catch-up balls.
3. One storage transaction inserts the event and schedules the next alarm. Update the in-memory match only after success. The event score belongs to the innings that faced the ball, even if the snapshot has already opened the chase.
4. On restart, read the newest row and replay only its cycle from `cycle_start`, starting with the preceding sequence. The simulator keeps its five-over format and fixed batting orders. Version those rules before changing them for an existing cycle.
5. History freezes the current sequence and streams rows after the cursor through that sequence in batches of 128. The primary key supplies the range order. A new ball during the response belongs to the next request. Full-history downloads can still exhaust CPU, bandwidth or read quota.

| SQLite column | Meaning |
|---|---|
| `seq INTEGER PRIMARY KEY` | One event per sequence across all innings and cycles of this match |
| `cycle_start INTEGER` | Sequence of this cycle’s first ball, used for restart |
| `due_at INTEGER` | Next scheduled time in milliseconds since the Unix epoch |
| `event TEXT` | JSON with the pre-delivery context, runs, extras, wicket, timestamp and resulting innings score |

**Free-tier estimate.** Run `npm run check:capacity` to model one day with the real coordinator, seeded outcomes, in-memory SQLite, no viewers and simulated alarms. At 2.8 seconds per delivery the run produced 30,857 events, 4,847 settlements and 1,010 completed innings. Model 61,714 delivery and alarm writes plus 2,020 recap writes if every recap gets a hosted update. This leaves about 36,266 of 100,000 daily row writes before indexes, commentary, fans, retries and other account activity. An extra leaderboard fetch per viewer at each settlement would mean 242,350 fetches for 50 continuously connected viewers. The client now uses the broadcast. This estimate does not measure hosted billing, latency or load tolerance. Monitor actual [Durable Object usage](https://developers.cloudflare.com/durable-objects/platform/pricing/) and [model usage](https://developers.cloudflare.com/workers-ai/platform/pricing/). Keep all deliveries for replay and revisit storage before the object approaches 1 GB.

**Release boundaries.** Only the client asset directory is public. Static headers restrict scripts, framing, microphone access and connections. Update the explicit secure WebSocket origin if the deployed hostname changes. API handlers apply their own controls. Authentication, Ask, chat and prediction input stop at 4,096 bytes even when Content-Length is missing. Credentials stay outside the client. A browser bearer token is still accessible to scripts on this origin. Keep third-party scripts out and treat the demo as synthetic data only.

**Local evidence on 23 December.** In one Vite run, a 32-second pause in requests advanced sequence 6 to 17. All 11 events replayed to the same match and batting cards. The largest gap among those events was 2,913 ms. In a separate preview run, stopping and restarting the process retained the event log and produced a 6,876 ms gap between events 3 and 4.

**Limits.** The clock depends on alarm timing. A restart can create a delivery gap longer than three seconds. The local tests simulate rollback and retries. Verify actual timing, exhausted retries, retention and recovery in production. HTTP replay alone does not meet the WebSocket requirement.

## Target match architecture

The coordinator, generator, SQLite and HTTP replay run locally. Local broadcasting and replay are implemented. Predictions and chat run locally. Commentary and Ask have local and hosted paths.

```mermaid
flowchart TD
    Browser["React match screen"] -->|HTTP and WebSocket| Edge["Cloudflare Worker"]
    Edge -->|Route by match ID| Match["Match coordinator"]
    Alarm["Scheduled delivery"] --> Match
    Match -->|Generate once| Generator["Weighted generator"]
    Generator -->|Delivery facts| Match
    Match -->|State and delivery| Engine["Scoring engine"]
    Engine -->|Validated next state| Match
    Match -->|Commit event and score| DB[("SQLite")]
    DB -->|Commit confirmed| Send["Broadcast committed event"]
    Send -->|Live score| Browser
    Match -->|Ordered replay| Browser
    Send -->|After broadcast| AI["Workers AI"]
    AI --> Review["Validate against delivery facts"]
    Review -->|Attach by sequence| Match
```

The Worker routes requests for `demo` to one Durable Object, the match coordinator. A single writer can order deliveries, accept predictions and serve replay against the same committed event history. A failed score validation or write must leave the previously committed score visible. A slow AI response must never hold up a delivery.

### Proposed data model

| Entity | Identity and relationships | Fields and rules |
|---|---|---|
| User | User ID and unique normalized email | Name, password hash and server-assigned role. Signup always creates a fan. |
| Match | Public ID `demo` identifies the coordinator | The latest committed delivery holds the current score, innings, cycle and next due time. Start from a defined empty state. |
| Delivery | Integer sequence primary key inside the match | Cycle, innings, over, team ID, striker ID, non-striker ID, delivery type, batter runs, extras, team runs, wicket, legality, timestamp and resulting score. Increasing sequence across loops. |
| Prediction | Unique by user, cycle, innings and over within the match | Bucket, accepted time, unscored or final points. Sum final points to derive standings within the chosen period. |
| Chat message | Increasing room ID | Approved text, display name and timestamp. Withhold unmoderated messages. |
| Commentary | Match and delivery sequence | Validate one line per ball. If batching storage, key each group by first sequence and keep every individual sequence in the group. |

### Consistency and recovery

1. **Generate once.** A scheduled alarm checks the stored due time. A retry for an already processed tick must not create a second delivery. The local test forces scheduling to fail and checks that the insert rolls back.
2. **Persist before sending.** Validate the event and commit it with its resulting score. Only then publish the delivery. A viewer who missed the broadcast can recover it from the committed history.
3. **Resume from a matching snapshot.** A fresh viewer receives the score and its sequence together. A returning viewer who still has the state at event 41 requests `/ws?matchId=demo&since=41`.
4. **Handle overlap.** Register the socket and synchronously send SQLite rows through the captured sequence. No await separates registration, replay and the ready frame. The client buffers later events until earlier ones are applied.
5. **Serialize predictions.** Validate the target and insert a unique pick before the first delivery of the over. Settle each accepted pick once. Exact picks earn 10, adjacent picks 3 and other picks 0. Only exact hits count as correct. On startup version 2 recomputes settled scores from recorded runs once. Historical delivery JSON is unchanged. The client ignores embedded standings without scoringVersion 2 and uses the corrected leaderboard endpoint instead.

The [client](client/src/feed.js) handles duplicates and gaps before passing a delivery to the strict scorer.

| Incoming sequence | Connection layer action |
|---|---|
| `seq <= lastSeq` | Ignore an already applied event. |
| `seq === lastSeq + 1` | Apply the next event. Advance the cursor only on success. |
| `seq > lastSeq + 1` | Buffer the later event and request the missing range. Keep the last contiguous cursor. |

**Recovery.** The unit test injects 45 before 42–44 and repeats 42 and 45. The final state matches uninterrupted play. Live gaps trigger a reconnect with the last contiguous sequence. The ready frame carries the inclusive replay boundary in `through`. A fresh page takes a new HTTP snapshot. An interrupted page retains its state in memory.

**Limits.** The coordinator queues at most 256 historical balls per connection. Close code 4008 asks the client to continue from its updated cursor. Code 4009 refreshes a snapshot after a server reset. A 15-second silence triggers reconnect for this scheduled demo. Retry delays include jitter and cap at 10 seconds. The coordinator uses Cloudflare's hibernation API to enumerate sockets. One broadcast costs O(viewers). Slow-reader pressure, long outages and production latency still need testing.

### Authentication and client behaviour

The server verifies bearer credentials and roles for simulation. The demo admin may control synthetic matches only. Keep service credentials separate from demo logins. Enforce chat limits per fan and authorize requests before spending AI quota.

### Mobile navigation and failure recovery

The document order follows the phone layout. A two-column grid starts at 801 CSS pixels. Native links target focusable sections so keyboard users can skip long lists. On short screens the toolbar scrolls away to free space. Status messages announce connection changes and form results. The score has a text equivalent and the ball list stays outside live regions so replay does not announce every delivery.

The feed retains the last contiguous match and event cursor in memory when a connection closes. Offline events cancel the current attempt, timers and socket. Going online or choosing Retry starts a new attempt. Each attempt owns an abort signal, so superseded callbacks cannot overwrite newer state. Without a usable snapshot the client requests one first. Otherwise it resumes the original sequence, applies missed events, and enables predictions only after the ready frame and a usable standings response.

The last score stays visible during a disconnect. Chat and Ask retain drafts while the page stays mounted. A reconnect never repeats a submission. A timeout after a write can mean the server accepted it, so the UI directs the fan to check history. Offline launch is limited to the public scorecard. Drafts do not survive a reload. A paused simulator can trigger the existing 15-second quiet-feed reconnect.

### Offline scorecard

The build runs `scripts/build-sw.mjs` after Vite. It fingerprints the public HTML, bundles, manifest, icons and service worker code. The new worker installs its own versioned cache before activation. Old tabs can finish using the old version. Activation removes only obsolete Krikbuzz shell caches. The fetch handler serves allowlisted same-origin public GET requests. API calls, credentials in Authorization headers, writes and WebSocket traffic stay outside the cache.

On live updates, the client projects one scorecard into local storage. It contains the cycle, phase, innings length, batting figures, scores and device save time. No events, leaderboard, messages or account state are copied. Storage denial or invalid data leaves live operation available. After a disconnected reload the saved data is display-only. A new HTTP snapshot starts online recovery. A tab that stays open retains its existing replay cursor.

### Completed innings

The final delivery transaction stores a deterministic three-line recap from the completed batting card. The first innings uses the preserved card and score, since the current score is already zero at the change of innings. After broadcasting the ball and recap, a background model request ranks candidate highlights. The adapter accepts exactly three distinct in-range indices. All displayed numbers and the result come from the scorebook. A failed call leaves the scorebook recap intact. This limits variety and adds at most one inference request per new innings, independent of audience size.

The two-row SQLite table `recaps(innings PRIMARY KEY, seq, body)` replaces the previous entry for that side. A late update must match the same closing sequence. Reconnecting clients with `recaps=1` receive the current list before ready. These side messages never advance the ball cursor. Both hibernating socket handlers acknowledge peer closure explicitly so reconnecting clients can finish the close handshake. Older clients and the original replay log are unchanged.

### Fan chat

```mermaid
sequenceDiagram
    participant Fan
    participant Worker
    participant Room as ChatRoom
    participant Readers
    Fan->>Worker: POST chat with Bearer token
    Worker->>Worker: Verify session through Accounts
    Worker->>Room: Forward trusted identity and text
    Room->>Room: Reserve slot and moderate
    alt Allowed
        Room->>Room: Insert and trim SQLite history
        Room-->>Readers: Broadcast chat event
        Room-->>Worker: 201 with saved message
    else Rejected
        Room-->>Worker: 422, 429 or 503
    end
```

The v3 migration adds a separate SQLite-backed ChatRoom. It never calls the match coordinator. Scores and chat have independent WebSockets, IDs and recovery. The room survives simulator pauses and new match cycles. Each subscription registers before synchronously queuing the last 50 approved messages. React deduplicates HTTP acknowledgments and WebSocket echoes by ID. Rejoining replaces the list with the latest retained history. Older messages are intentionally unavailable.

The Worker checks fan identity before reading up to 4096 bytes of JSON. The room accepts 1–280 UTF-16 code units after trimming. The sliding window counts validated attempts per fan over ten seconds, including moderation rejections. A synchronous SQLite check and reservation precede any model await. Expired slots are removed on subsequent valid posts. Only approved text is inserted. Concurrent messages are ordered by completion. A public feed uses display names, which are not verified identities. Repeated posts from many separate accounts and exhaustion of any hosted quota need further production controls.

### Workers AI and grounded answers

The [provider adapter](server/src/workers-ai.js) uses the server-side AI binding for IBM Granite 4.0 H Micro. The Vite plugin supplies the binding during hosted development and production builds. Commentary and moderation have a 4.5-second application deadline. Ask allows 6.5 seconds. Timing out stops waiting locally and may still consume provider quota. No API key is delivered to React.

**Commentary.** SQLite commits the delivery, pick settlement and next alarm before any broadcast. A delivery already has a factual scorebook line or a previously validated generation. The coordinator broadcasts immediately. On a cache miss, background work asks the model for one permitted sentence for that delivery. Only a matching sentence is accepted. This limits variety but rules out invented distances, players, runs and context. The commentary table maps the exact input facts (striker ID, type, bat runs, extras and wicket flag) to a verified line. The current generator has 11 outcomes and 22 batters, so the cache can hold at most 242 different keys. Matching concurrent deliveries share one request. Failure leaves the factual line visible and pauses new attempts for 30 seconds. The next matching delivery can trigger a retry.

The ordinary replay log remains immutable. The browser opts in with `commentary=1` on the match socket. It receives separate `{type:"commentary",updates:[{seq,commentary,commentarySource}]}` frames, including a refresh of the latest 80 deliveries before the ready frame. An update can change the line and attribution only. It cannot advance the cursor or rescore a ball. The snapshot and `/api/matches/demo/balls?since=0&commentary=1` use the latest validated lines. Omit the flag to read the original events.

**Ask.** The Worker authenticates a bounded JSON request and forwards the identity and question. A rolling 60-second limit uses SQLite rows with account ID and time. Rejections for unsupported questions use a slot. The coordinator captures one immutable match state derived from committed deliveries and the latest ball. The model selects a supported lookup. A server parser independently checks the whole question and innings scope. The phase lookup uses the active batting card, even when the latest ball closed the previous innings. Completed games return the recorded winner or tie. Direct questions use a validated local lookup if inference fails. A secondary path accepts only limited paraphrases containing one approved current topic and neutral filler words. It requires an agreeing model label and otherwise refuses. Unsupported input outside both paths is refused before inference. The server computes every number and includes the source cycle, innings and sequence. The answer stays tied to that event while more balls arrive. Arbitrary player analytics, weather, future outcomes and previous match cycles are out of scope. This deliberately narrow grammar can reject valid paraphrases.

**Chat.** A local filter rejects clear abuse first. Hosted review passes the message as a JSON field and instructs the model to classify questions without answering them. Only an explicit allow or block is valid. The room logs a fixed failure category without message text, model output or user identifiers. Invalid responses withhold publication. Moderation runs in the separate chat object.

The [benchmark](ai-check/README.md) contains 100 synthetic deliveries, 24 moderation cases and 20 questions. Offline checks use controlled responses and cannot establish live accuracy, latency, availability or cost.

## Trade-offs and validation

| Choice | Benefit | Risk and check |
|---|---|---|
| Pure scoring module | Replay the same facts without external services | State must be trusted. Validate restored snapshots and test replay after restart. |
| One coordinator per match | One authority for ordering and simulation | Hot matches concentrate work. Test 50 viewers, slow readers and simultaneous reconnects. |
| SQLite in the coordinator | Local transactions and fewer services | Measure writes, storage growth, scheduling overhead and replay time against the free budget. |
| Scheduled alarms | Matches can progress with zero spectators | Check timestamps after 20 minutes without viewers and after a restart. Test retries. |
| AI after broadcast | Scoring remains independent of model latency | Measure missing commentary, response times and quota consumption across all three tasks. |
| Cloudflare runtime | One deployment for static assets and the API | Verify runtime limits and full workload cost before relying on the free tier. |

At 100,000 viewers, a 1 KB message represents about 100 MB per delivery before protocol overhead. Measure bandwidth, queue growth and connection limits before considering multiple broadcast hubs with one authoritative writer.

## References

- [NSW Cricket Umpires’ and Scorers’ Association scoring manual, linear scoring](https://nswcusa.cricketnsw.com.au/app/uploads/2020/05/Scorers-Manual-030821-w-sheets.pdf#page=47)
- [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)
- [Alarm behavior](https://developers.cloudflare.com/durable-objects/api/alarms/)
- [Workers AI allocation and token pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/)
