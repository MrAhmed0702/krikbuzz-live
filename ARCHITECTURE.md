# Krikbuzz Live architecture

[Run the app](README.md#setup) · [API contract](README.md#api-contract) · [Release procedures](docs/OPERATIONS.md) · [Regression evidence](Krikbuzz-Release-Regression.md)

**One match has one writer.** A Durable Object owns the sequence, computes the score and stores each delivery before it publishes the result. An interrupted viewer can recover from that same ordered history even if the original socket disappears. Chat and accounts have their own objects so message review and password checks stay outside the delivery transaction.

## Deployed system

The [React entry point](client/src/main.jsx) and [Worker router](server/src/index.js) share one origin. [Wrangler](wrangler.jsonc) sends API and socket requests to the Worker first. Static assets come from the built client directory. The [Vite configuration](vite.config.js) also serves both sides together during development.

```mermaid
flowchart TB
    Browser["React match centre"] -->|HTML and bundles| Assets["Worker static assets"]
    Browser -->|HTTP and WebSocket| Router["Worker router"]
    Router -->|Sessions and roles| Accounts["Accounts"]
    Router -->|Match and picks| Match["MatchCoordinator"]
    Router -->|Room and messages| Chat["ChatRoom"]
    Alarm["Scheduled alarm"] --> Match
    Accounts --> Users[("Account SQLite")]
    Match --> Events[("Match SQLite")]
    Chat --> Messages[("Chat SQLite")]
    Match -->|Commentary, Ask and recaps| AI["Workers AI"]
    Chat -->|Moderation| AI
```

| Binding | Class and instance name | SQLite migration | Responsibility |
|---|---|---|---|
| `MATCHES` | [MatchCoordinator](server/src/match-coordinator.js) · `demo` | `v1` | Clock, deliveries, replay, picks, standings, Ask limits and recaps |
| `ACCOUNTS` | [Accounts](server/src/accounts.js) · `accounts` | `v2` | Fan records, login throttling, session validation and revocation |
| `CHAT` | [ChatRoom](server/src/chat.js) · `demo` | `v3` | Approved chat history, rolling rate limit and room sockets |

Only the match ID `demo` is routed. The two objects named `demo` belong to different namespaces. Their clocks, sequence numbers and SQLite tables are independent. The `AI` binding is accessed server-side. The initial health-only deployment on 22 December was superseded by the full match centre.

## Data model

Each object creates its own tables. IDs shared between objects are application references. No transaction spans two objects.

| Owner | Table and key | Contents and lifetime |
|---|---|---|
| Match | `deliveries(seq)` | Append-only event JSON, `cycle_start` and next `due_at`. The sequence survives innings and match boundaries. |
| Match | `simulation(id)` | A single row with ID 1 stores the pause flag, sequence and deadline of the latest control change. |
| Match | `picks(cycle, innings, over_no, fan)` | Display name, bucket, acceptance time, runs, points and state. Settled rows supply the leaderboard. |
| Match | `pick_migrations(version)` | Records the one-time correction of settled scores to the 10/3/0 rule. |
| Match | `commentary(facts)` | Validated line keyed by the striker and delivery facts. The event log remains unchanged. |
| Match | `recaps(innings)` | Closing sequence and recap JSON. Retains the latest completed innings for each side. |
| Match | `asks` | Account and time of each admitted question, indexed by account and time. |
| Accounts | `fans(id)` | Unique normalized email, name, salt and verifier. Administrator configuration is separate. |
| Accounts | `sessions(id)` | Token ID, user ID and expiry. Logout deletes the session. |
| Accounts | `attempts(ip)` | Fixed authentication window with expiry and hit count. |
| Chat | `messages(id)` | Author display name, approved text and time. The room retains 50 messages across match cycles. |
| Chat | `attempts` | Fan ID and attempt time for the ten-second window. |

## From an alarm to a live delivery

1. A match snapshot, history read or match socket can start the clock when no alarm exists and the simulator is active. Health checks leave it alone. The target interval is **2,800 ms**. An early alarm reschedules. A late alarm produces one delivery and starts the next interval from that invocation.
2. If the previous cycle finished, start the next cycle while retaining the sequence. The [generator](server/src/cricket/generator.js) captures the striker, partner, innings and one-based over before the [match controller](server/src/cricket/match.js) applies the outcome.
3. A storage transaction settles eligible picks, inserts the sequenced event, writes a deterministic recap at an innings boundary and schedules the next alarm unless paused. A failed transaction leaves the previous in-memory score intact.
4. After the commit, the coordinator publishes the new state in memory and sends one serialized event to open sockets returned by `ctx.getWebSockets()`. A failed send is isolated to that socket. A client that misses a committed delivery recovers it by sequence.
5. Background commentary and recap selection can update presentation later. These frames never change the score. A closing delivery carries the score of the innings just played, even if the new snapshot has already opened the chase.

**Restart.** Read the newest event and its `cycle_start`. Rebuild only that cycle from stored facts, seeding the sequence immediately before its first delivery. Never reroll outcomes. A control row at the latest sequence overrides the stored deadline. A newer delivery supplies its own deadline. Keep roster order and scoring rules compatible with historical events.

**Manual controls.** The Worker accepts an administrator command and discards any client-supplied ball. Pause persists the control state and removes the alarm. A manual step follows the regular transaction path and stays paused if already paused. Resume schedules a new deadline. A repeated manual request is a new delivery, so check the timeline after an ambiguous timeout.

## Reconnection and replay

A fresh page fetches a snapshot including the batting cards, score and up to 80 recent deliveries in the current cycle. The [feed](client/src/feed.js) stores the score and its cursor together. Only successful application advances the cursor. The visible list is newest first, while recovery always runs oldest first.

```mermaid
sequenceDiagram
    participant Fan as Returning tab
    participant Match as MatchCoordinator
    participant DB as Match SQLite
    Note over Fan,Match: Tab last applied event 41
    Fan->>Match: Open match socket with since=41
    Match->>Match: Register socket and capture boundary 44
    Match->>DB: Read events 42 through 44 in order
    DB-->>Match: Committed rows
    loop Each missed event
        Match-->>Fan: Ball with next sequence
        Fan->>Fan: Apply then advance cursor
    end
    Match-->>Fan: Ready through 44
    Fan->>Fan: Check cursor and absence of gaps
    Match->>DB: Commit delivery 45
    Match-->>Fan: Live ball 45
```

The coordinator registers each socket with `ctx.acceptWebSocket()`. Once it starts subscription, it performs registration, the SQLite range read and queuing of the replay and ready frames without an intervening await. This closes the gap between the HTTP snapshot and the live subscription.

| Situation | Recovery rule |
|---|---|
| Duplicate or old sequence | Ignore it. |
| Exactly the next sequence | Apply it and drain any contiguous buffered events. |
| A gap | Buffer the later event and reconnect from the last applied sequence. |
| Replay exceeds 256 balls | Server closes with `4008` after a batch. Continue from the new cursor immediately. |
| Cursor ahead of server | `4009` discards the in-memory feed and fetches a new snapshot. |
| Ready boundary disagrees with local state | Reconnect instead of declaring the feed live. |
| Silence for 15 seconds | Reconnect, including during a long administrative pause. Ordinary retries use jitter and exponential backoff capped at ten seconds. |

The separate HTTP history path fixes its upper bound at request time, reads at most 128 rows per query and streams a single JSON object. A later delivery belongs to the next read. Prefer recent cursors because an unbounded history request grows with the entire demo.

## Predictions and standings

The [prediction store](server/src/predictions.js) determines the next eligible over from the latest delivery. During the final over of the first innings it can offer the opening over of the chase. A first wide or no-ball locks an over immediately. The server verifies the target and inserts synchronously. A composite primary key prevents two submissions from the same fan for that over, including concurrent requests from separate tabs.

When a normal ball completes an over, sum bat runs and extras, including the closing delivery. Update pending rows once. Exact hits earn **10** points, either neighbouring bucket earns **3**, and a two-bucket miss earns **0**. The demo voids uncompleted or unplayed overs at innings end. The top ten come from settled rows in the current cycle, ordered by points descending, then name and fan ID.

Closing events include the standings. A migration recalculates previously settled picks from stored runs. The client ignores older embedded standings that lack `scoringVersion: 2`. A fan also reads personal results on connection, submission, retry and relevant settlement. The [pick preview](client/src/Picks.jsx) is scoped to the target cycle, innings and over. A rejected submission clears it. Only the server awards points.

## Authentication and roles

The [account object](server/src/accounts.js) reserves the configured administrator email and rejects role assignment during signup. It normalizes fan email addresses and limits signup and login to 20 attempts per IP in a one-minute window. JSON input is [bounded](server/src/read-json.js) at 4,096 bytes. The router checks the session and derives the role server-side before allowing a pick, chat post, question or simulation command.

Sessions use one-hour HS256 tokens verified through `jose`. Checks include issuer, audience, subject, expiry and an active session ID. Logout revokes the session. The browser stores the token in `sessionStorage`, so a refresh preserves it and same-origin scripts can read it. [Static headers](public/_headers) restrict scripts, embedding and connection destinations. Keep real credentials out of web assets.

**Production incident, 26 December.** The deployed runtime rejected the original 600,000-iteration PBKDF2 configuration. The application uses PBKDF2-SHA-256 with a random 16-byte salt and 100,000 iterations. The administrator verifier was migrated and the developer reported ten passing production authentication checks. The lower work factor is a trade-off. Legacy fan records contain no iteration metadata and require a separate reset or migration if they used the old setting. The demo has no self-service password recovery or email verification.

## Fan chat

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

The [composer](client/src/Chat.jsx) clears the field during review and restores the draft after a failure. Only a confirmed HTTP response or an approved socket message can populate the public log. If delivery is uncertain, check the room before retrying.

## Workers AI and grounded answers

The [provider adapter](server/src/workers-ai.js) uses `@cf/ibm-granite/granite-4.0-h-micro`. The server owns the facts. The model chooses among bounded alternatives. The application waits up to 4.5 seconds for commentary, moderation and recap selection, and 6.5 seconds for Ask. A local timeout can still consume provider quota.

| Path | Model responsibility | Validation and recovery |
|---|---|---|
| [Commentary](server/src/commentary.js) | Select one of three phrases justified by this delivery | Match the entire line against allowed choices. Fall back immediately to scorebook text. Cache only validated selections. |
| [Ask](server/src/ask.js) | Classify a supported question into one topic | Verify the label against a server-parsed topic and scope. Compute the answer from the snapshot and include cycle, innings and sequence. |
| [Recap](server/src/recap.js) | Rank three server-written highlights | Require three distinct in-range indices. Update only the matching closing sequence. Otherwise retain the deterministic recap. |
| [Chat](server/src/moderation.js) | Review locally accepted text as data | Publish only after explicit approval. A block returns 422. A timeout or invalid verdict returns 503 and withholds the text. |

**Commentary reuse.** A key contains striker ID, delivery type, bat runs, extras and wicket flag. Concurrent identical requests share one in-flight call. A failure pauses new attempts for 30 seconds. A validated cache hit can supply a Workers AI line immediately. The original JSON stays immutable. The optional commentary stream patches recent lines by sequence. The recap stream supplies the two latest completed innings when available.

**Ask example.** A question about the top scorer defaults to both teams in the current cycle. The server finds all tied leaders in the recorded batting cards, including dismissed batters. An explicit innings limits the lookup. A direct supported question can use scorebook mode during an outage. A screened paraphrase needs an agreeing model label. Requests for future scores, untracked bowlers or unsupported history receive a refusal. This strict grammar also rejects some legitimate rephrasings.

**Local mode.** The default development path uses scorebook answers and a local rule-based and statistical chat filter when no provider is configured. The [synthetic benchmark](ai-check/README.md) and model doubles exercise failure cases. They cannot establish live moderation accuracy.

## Browser and offline behaviour

The [match screen](client/src/App.jsx) switches to two columns at 801 CSS pixels. Native section links target focusable elements. Loading placeholders reserve space for incoming data. Connection changes and form outcomes use status regions. The delivery list stays outside a live region to avoid announcing the entire replay. Reduced-motion preferences disable nonessential transitions.

The [build script](scripts/build-sw.mjs) fingerprints six public shell files and the service worker source. The [service worker](client/src/sw.js) caches allowlisted same-origin public GET requests and excludes requests with an Authorization header. Activation removes old Krikbuzz shell versions. An existing tab can continue using the previous version until closed.

The [offline projection](client/src/offline.js) stores a single public scorecard and save time in local storage. It excludes chat, tokens, picks, delivery history and leaderboard entries. Offline reload is read-only. An open tab keeps its contiguous cursor and drafts in memory. A fresh page fetches a new snapshot once online. No write is automatically replayed.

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

The [local demo](scripts/simulate-match.mjs) passes each ball to `applyMatchDelivery` and saves it in memory. Replay uses those saved events directly. The demo stops at the result and has a 500-event safety limit. The Worker also uses this generator, with the [alarm schedule](#from-an-alarm-to-a-live-delivery) described above.

## Capacity and trade-offs

The [capacity script](scripts/check-capacity.mjs) runs a seeded simulation against in-memory SQLite with simulated alarms, no viewers and no live inference. At one ball per 2.8 seconds, the earlier run modelled 30,857 deliveries, 4,847 settlement events and 1,010 completed innings per day. Its 37-day storage projection was 429 MB. This is a planning estimate. It excludes real fan traffic, retries, platform overhead and sustained AI usage. See [operational monitoring](docs/OPERATIONS.md#monitoring).

| Design choice | Benefit | Cost or failure mode |
|---|---|---|
| One writer per match | Ordered deliveries and atomic pick settlement | All subscriptions for a popular match concentrate on one object. |
| Append-only history | Recover from the exact cursor and reproduce results | Storage and full-history reads grow over time. |
| Alarm-driven simulation | The match continues without a connected browser | Delayed alarms and restarts can exceed the target interval. |
| Broadcast standings with the closing ball | Avoid a public HTTP refresh per fan per settlement | Signed-in fans can still cause a burst of private reads. |
| Constrained AI outputs | Numbers and outcomes come from recorded play | Less varied commentary and refusal of some valid paraphrases. |
| One accounts object | Simple session revocation and unique email checks | Password derivation and simultaneous sign-ins compete for capacity. |

### What changes at 100,000 viewers?

The likely pressure point for a single popular match is its socket fan-out. Each delivery costs O(connected viewers) sends. At an illustrative 1 KB per event, 100,000 viewers require about 100 MB per delivery before protocol overhead. A network interruption can also cause many concurrent replay requests. The measured tests used 50 connections.

First measure send time, slow clients, reconnect volume, replay reads and per-viewer delay. A possible next design keeps one sequencer and gives several broadcast nodes the committed stream. Each node would need a recovery cursor, duplicate handling and access to durable history if a publication is missed. This release has no Redis cluster or distributed broadcast layer.

## Historical timing observations

**Local evidence on 23 December.** In one Vite run, a 32-second pause in requests advanced sequence 6 to 17. All 11 events replayed to the same match and batting cards. The largest gap among those events was 2,913 ms. In a separate preview run, stopping and restarting the process retained the event log and produced a 6,876 ms gap between events 3 and 4.

The [regression record](Krikbuzz-Release-Regression.md) separates public timing samples from local tests, including earlier one-second misses. Delivery cadence, network delay and browser rendering are distinct measurements.
