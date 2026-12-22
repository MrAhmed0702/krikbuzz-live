# Krikbuzz Live architecture

## Running locally · 22 December 2026

Vite serves a React client and a local Cloudflare Worker at the same origin. The repository has one root package.json. A single request verifies the client and server connection. No external database, AI model or Cloudflare account participates in this path.

## Initial deployment — 22 December 2026

- Hosting platform — Cloudflare Workers
- Frontend — React and Vite static assets
- Backend — Cloudflare Worker
- Deployment tool — Wrangler 4.176.2
- Deployment strategy — Manual deployment
- Public endpoint — GET /api/health

The frontend and backend share one origin.
Persistent storage, match coordination, WebSockets
and AI integration remain under development.

```mermaid
sequenceDiagram
    participant Page as React page
    participant Route as Vite and Cloudflare
    participant API as Worker
    Page->>Route: GET /api/health
    Route->>API: Forward API request
    API-->>Page: HTTP 200 with JSON
    alt Healthy response
        Page->>Page: Show API connected
    else Invalid response or timeout
        Page->>Page: Show retry action
    end
```

The client entry is `client/src/main.jsx`. Its HTML shell and Vite config sit at the repository root to keep one build command. The Worker entry is `server/src/index.js`. The optional local Worker inspector is disabled because automatic port discovery failed in the isolated test environment. The application still serves HTTP requests.

## Proposed match architecture

The frontend and health endpoint are deployed on Cloudflare Workers.

The following match architecture is proposed for subsequent
implementation. Durable Objects, WebSockets, the simulator,
SQLite storage and AI bindings still require implementation
and production verification.

## How a delivery reaches a fan

```mermaid
flowchart TD
    Browser[React match screen] -->|HTTP and WebSocket| Edge[Cloudflare Worker]
    Edge -->|Route by match ID| Match[Durable Object for demo]
    Alarm[Scheduled delivery] --> Match
    Match -->|Commit delivery and score| DB[(SQLite)]
    DB -->|Confirmed write| Match
    Match -->|Live balls and replay| Browser
    Match -->|After broadcast| AI[Workers AI]
    AI -->|Check against ball facts| Review[Validate commentary]
    Review -->|Attach by sequence| Match
```

A Durable Object is a JavaScript object with persistent storage and a stable identity. All requests for the same match reach the same coordinator. This gives one place to order deliveries, accept predictions and serve replay. A Worker routes HTTP requests and WebSocket upgrades. One match is enough for the first deployment.

## Data model

| Entity | Identity and relationships | Fields and rules |
|---|---|---|
| User | User ID and unique normalized email | Name, password hash and server-assigned role. Signup always creates a fan. |
| Match | Public ID `demo` identifies the coordinator | The latest committed delivery holds the current score, innings, cycle and next due time. Start from a defined empty state. |
| Delivery | Integer sequence primary key inside the match | Cycle, innings, over, striker, batter runs, extras, team runs, wicket, legality, timestamp and resulting score. Increasing sequence across loops. |
| Prediction | Unique by user, cycle, innings and over within the match | Bucket, accepted time, unscored or final points. Sum final points to derive standings within the chosen period. |
| Chat message | Message ID in the match, linked to user ID | Approved text and timestamp. Withhold unmoderated messages. |
| Commentary | Match and delivery sequence | Validate one line per ball. If batching storage, key each group by first sequence and keep every individual sequence in the group. |

A wide advances sequence and adds extras. Count only valid deliveries toward the over. Display the integer quotient and remainder after division by six. Run rate is six times team runs divided by legal balls, or a dash before the first valid ball.

## Consistency and recovery

1. A scheduled alarm checks the stored due time and calculates the next delivery. A repeated alarm for an already processed tick must not create a duplicate. Persist the new row and arrange the next alarm atomically where supported. Test failure between both operations.
2. Send the committed ball immediately. The browser only advances its cursor after applying the next contiguous sequence. Ignore duplicates and recover gaps.
3. A fresh viewer gets the score and matching sequence from one snapshot. A returning viewer opens `/ws?matchId=demo&since=41`. Register the socket for buffering, capture the latest committed sequence, replay through that point, discard overlap and drain newer events in order before switching to live.
4. Test a disconnect after 41, missed events 42–44 and event 45 arriving during replay. Expect exactly 42, 43, 44, 45 and the same final score as a continuously connected viewer.
5. Serialize prediction acceptance and the first delivery in the same coordinator. Validate the target and insert the unique pick in one transaction. Settle each pick once. Clarify the three-point rule before finalizing it.

## Trust boundaries and AI

Verify bearer credentials and the server-side role on protected requests. The admin demo account only controls simulated data. Keep exposed demo access separate from service credentials. Validate inputs, enforce chat limits per fan and check authorization before spending AI quota.

Generate one commentary line per ball and share it across viewers. Send only facts for that ball. Reject unsupported claims, retry missing lines within the free quota and continue scoring independently. For Ask, let the model identify a supported question, then calculate the answer from stored data. Refuse unsupported requests. Moderate chat before storage or broadcast. Reject abuse with HTTP 422. If moderation fails, keep the text private and offer retry.

## Client

One match screen contains a score header, recent deliveries, prediction form, standings, chat and Ask. Keep connection state and ordered delivery handling in a single React hook. Render loading, empty, stale, reconnecting and error states. Preserve keyboard focus and avoid reading every feed update aloud.

## Trade-offs and validation

| Choice | Benefit | Cost or test |
|---|---|---|
| One coordinator per match | Simple ordering and one simulator | Hot matches concentrate work. Measure delivery to 50 clients, slow readers and reconnect bursts. |
| SQLite inside the coordinator | Local transactions and fewer services | Free write limits include alarms and indexes. Record actual usage, storage growth and replay time. |
| Scheduled alarms | Progress with zero spectators | Scheduling delays and retries are possible. Inspect timestamps after 20 minutes without spectators and after restart. |
| AI after broadcast | Score updates stay independent of model latency | Commentary may lag. Track coverage, missing sequences and quota consumption across all three AI tasks. |
| Cloudflare runtime over a conventional Node server | A free candidate for autonomous events and public WebSockets | New APIs and platform limits. Test before committing to the platform. |

At 100,000 fans, even a 1 KB message is about 100 MB per delivery before overhead. Measure connection limits, bandwidth and queue growth. Consider distributing fan-out across multiple hubs while keeping one authoritative writer and durable replay.

## References

- [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)
- [Alarm behavior](https://developers.cloudflare.com/durable-objects/api/alarms/)
- [Workers AI allocation and token pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/)