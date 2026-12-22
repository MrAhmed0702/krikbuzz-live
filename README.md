# Krikbuzz Live

A mobile cricket match centre for fans who lose connection mid-over. The goal is to show every missed ball in order, restore the correct score and continue live play.

**22 December 2026 · Initial deployment**

- [Live application](https://krikbuzz-live.ahmedmochi.workers.dev)
- [Health endpoint](https://krikbuzz-live.ahmedmochi.workers.dev/api/health)

The React frontend and Cloudflare Worker are deployed.
The health endpoint is operational. Match simulation,
persistent storage and live scoring are under development.

See [Architecture](ARCHITECTURE.md) for technical decisions.

## Setup

Use Node.js 24 and npm. The project has one package manifest and one lockfile. Run the following commands from the folder containing this README.

```sh
npm ci
npm run check
npm run dev
```

Open the local URL printed by Vite. Expect **API connected**. Select **Check again** to repeat the request or follow **GET /api/health** to see `{"status":"ok"}`. Stop the server with Ctrl+C. After a successful build, `npm run preview` runs a local preview.

No Cloudflare account, database, paid plan, API key or environment file is required for local development at this stage. A Cloudflare account is required for deployment. [.env.example](.env.example) documents this. Keep future Worker secrets in an ignored `.dev.vars` for local development and the host's secret store for production.

| Command | What it does |
|---|---|
| `npm ci` | Installs the versions in package-lock.json. |
| `npm test` | Runs three contract tests against the Worker handler in Node. |
| `npm run build` | Builds the React site and Worker using the Cloudflare Vite plugin. |
| `npm run check` | Runs the tests, then builds if they pass. |
| `npm run dev` | Serves the client and local Worker on one origin. |

## Deployment

The application is deployed using Cloudflare Workers and
Cloudflare Workers Static Assets.

### Prerequisites

- Node.js 24
- npm
- A Cloudflare account
- Wrangler, installed as a project dependency

### Authenticate

```sh
npx wrangler login
npx wrangler whoami
```

### Test and build

```sh
npm ci
npm run check
```

### Validate deployment

```sh
npx wrangler deploy --dry-run
```

### Deploy

```sh
npx wrangler deploy
```

### Production verification

- Open the deployed application in an incognito browser window.
- Verify that the connection status displays API connected.
- Verify that GET /api/health returns HTTP 200 with {"status":"ok"}.
- Verify that unsupported API routes return HTTP 404.

Deployment is currently manual. Pushing changes to GitHub does
not automatically deploy the application.

## Read the first request

1. [App.jsx](client/src/App.jsx) starts a health request on mount and after a retry. The browser cancels stale requests and limits each attempt to eight seconds.
2. [vite.config.js](vite.config.js) integrates React, Tailwind and Cloudflare. [wrangler.jsonc](wrangler.jsonc) directs API requests to [the Worker](server/src/index.js).
3. The Worker returns the health response. Unknown API paths return 404. A different method on the health route returns 405.
4. [The tests](tests/health.test.js) exercise those three cases. They cannot prove uptime or WebSocket behaviour.

## Test logins

| Role | Access in this revision | Verification to add |
|---|---|---|
| Viewer | Public health page available without authentication | Incognito access verified. Live scoreboard verification pending. |
| Fan | Test account pending | Supply a disposable demo login. Verify predictions, chat and Ask. |
| Admin | Test account pending | Supply access to a sandboxed simulation-only demo account. Confirm a fan is denied. |

Only publish intentionally public, disposable demo credentials scoped to synthetic data. Keep all real passwords, signing secrets, tokens and infrastructure credentials out of Git.

## Feature status

| ID | Capability | Status | Evidence required before marking verified |
|---|---|---|---|
| Health | GET /api/health | Verified in production | HTTP 200, exact JSON response and incognito access verified |
| M1 | Sign-up, login and roles | Planned | Bearer auth and server rejection of fan simulation |
| M2 | Scoring and storage | Planned | Replay matches live totals, including wides |
| M3 | WebSocket delivery | Planned | 50 clients receive every live ball within one second, ordered reconnect |
| M4 | Predictions and leaderboard | Planned | One pick per fan and over, lock on start, settle once |
| M5 | Chat | Planned | Live messages, 5 per 10 seconds, abusive text blocked with 422 |
| M6 | AI commentary and Ask | Planned | One grounded line per ball, supported answers and refusals |
| M7 | Mobile and accessibility | Planned | Keyboard, screen reader, loading, empty, offline and error cases |

## First acceptance example

Five legal deliveries score 1, 0, 4, 0, 1. A wide adds one extra. A legal two completes the over. Expect seven stored events, six legal deliveries, 9/0 at 1.0 overs, run rate 9 and bucket `6-10`. Reconnect from sequence 5 and check that 6 and 7 appear once in order. This is an expected result, pending execution.

## Target public contract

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

The supplied contract lists no additional named AI tools. Recheck the portal for changes before submission.

## AI usage log

| Date and tool | Task and reason | Suggestion | Review and edits | Verification and remaining limits |
|---|---|---|---|---|
| 21 Dec · ChatGPT | Organize the competition brief and expose replay failure cases | Keep a continuous delivery sequence, recover missed balls before switching to live | Developer review pending | Compared contract with supplied screenshots. No runtime tests. |
| 21 Dec · ChatGPT | Explore ₹0 hosting, estimate load and draft documentation | Trial one match coordinator with SQLite and measure free AI usage | Adoption and developer edits pending | Reviewed provider documentation and workload arithmetic. No account, uptime, throughput or model quality verification. |
| 22 Dec · ChatGPT / Codex | Set up a reviewable first client-to-Worker request | Prepared the React connection page, Worker, tests, configuration and documentation. Pinned the Cloudflare Vite plugin to 1.72.3 for Wrangler configuration support after a build failure with 2.2.2. | Developer review pending | Three automated contract tests and production builds passed on both Linux and Windows. Local frontend-to-backend communication and GET /api/health were verified on Windows using Node.js 24.22.1 and npm 10.8.3. A simulated HTTP 503 failure and retry were verified in the Linux workspace. Local verification completed before the initial Cloudflare deployment. |
| 22 Dec · ChatGPT | Cloudflare deployment guidance and verification | Use Wrangler to deploy the React frontend and Worker together | Developer authenticated, performed a dry run and deployed through the CLI | Public application and health endpoint verified. HTTP 200, 404 and 405 responses confirmed. |

## Known limitations

- The public frontend and health endpoint have been verified.
- Match simulation, persistent storage and live scoring remain pending.
- Authentication, predictions, chat and AI features remain pending.
- Cloudflare free-tier capacity requires production workload testing.
- Over numbering, partial-over settlement and the interpretation of
  three-point prediction scoring require clarification.
- WebSocket delivery latency and reconnect recovery remain unverified.