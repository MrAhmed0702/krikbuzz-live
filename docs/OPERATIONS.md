# Running and verifying Krikbuzz Live

[Setup and test logins](../README.md#setup) · [Architecture](../ARCHITECTURE.md) · [Recorded results](../Krikbuzz-Release-Regression.md)

## Choose a runtime

Run commands from the repository root. Keep the server in one terminal and run checks in another. Stop the previous Vite process before changing modes. Use the actual port printed by the server.

| Task | Terminal 1 | Terminal 2 |
|---|---|---|
| Local functional checks | `npm run dev` | `npm run check:ai` |
| Match and replay | `npm run dev` | `node scripts/check-match.mjs http://localhost:5173 12` |
| 50 local viewers | `npm run dev` | `npm run check:sockets -- http://localhost:5173` |
| Hosted AI from a local app | `npm run dev:ai` | `npm run check:ai -- --hosted` |
| Hosted innings recap | `npm run dev:ai` | `npm run check:recap -- --hosted` |
| Production client with local storage | `npm run check && npm run preview:pwa` | `npm run check:recap -- http://localhost:4173` |

**Local accounts.** In a fresh checkout, `npm run setup:local` generates the settings once. If a local configuration already exists, setup leaves it untouched. Check the required names against [the template](../.env.example). For an incomplete setup, generate a separate local configuration in an empty child directory using `node ../scripts/setup-local.mjs`. Reconcile only missing local settings privately, keep the admin verifier and salt together and remove the temporary file. Restart Vite. Keep development and production credentials separate.

**Local AI checks.** The [smoke script](../scripts/check-ai.mjs) restricts its origin to loopback. It creates a synthetic fan, tests questions and refusals, sends four accepted chat messages and a blocked example, checks consecutive commentary lines and signs out. Use a test database. Leave the legacy REST moderation settings `CHAT_AI_ACCOUNT` and `CHAT_AI_TOKEN` unset for local-only moderation. The [offline benchmark](../ai-check/README.md) is separate from the app.

**Hosted inference.** Check the Wrangler account with `npx wrangler whoami` and sign in if needed. Hosted mode uses the AI binding and sends match facts, admitted question text and locally accepted messages to Workers AI. Use synthetic test data. The strict check requires Workers AI labels, including three greeting variants. Verified cached commentary can satisfy it. The [recap check](../scripts/check-recap.mjs) waits up to 150 seconds for a fresh innings. For a different origin use, for example, `npm run check:ai -- http://localhost:5174 --hosted`. Regular `npm run preview` can also use a remote AI binding.

## Reproducible checks

- **Scoring.** Run `node scripts/simulate-match.mjs --example`. The first innings finishes at 9/0. A wide wins the chase at 10/0 after five legal deliveries. Expect `TEAM_B_WON · 13 events · Replay verified`. Omit the flag for a random five-over match.
- **Persistence.** Restart Vite from the same checkout and retain its ignored local state. Compare the sequence and batting cards. A stopped local process produces no events. The [replay script](../scripts/check-match.mjs) also checks cadence. A pause of 1,200 seconds is supported by passing `1200` as the second argument.
- **Access.** In separate local profiles, check that a fan can predict and post, a guest can view and only the administrator can pause or step. Never pause the public match for a demonstration.
- **Chat.** Use two profiles to confirm a message appears once in both. Test moderation and throttling locally. Rejected moderation attempts consume a slot. A sixth valid attempt within ten seconds returns 429 with `Retry-After`.
- **Recovery.** Disable networking in one tab. The last score stays visible and writes are suspended. Reconnect and compare the sequence across windows. After a timeout check history before resending an unconfirmed pick or message.
- **Accessibility.** Use Tab and Enter for **Skip to match**, then check section links, filtering, dialog focus and Escape. Try reduced motion and a screen reader. Check loading, empty and error states at phone and desktop widths.
- **Offline.** Use `npm run preview:pwa` after building. The preview at `http://localhost:4173` uses separate state in `.wrangler/pwa`. Wait for **Scorecard available offline**, reload offline, then reopen in another tab and restore connectivity. Vite development skips service worker registration.
- **Speech.** In a supported browser, choose **Voice input**, review the transcript and submit it. Test **Read answer** and **Listen** separately. Denying permission must leave typing available. The app stores no recording. Browser speech services may process speech remotely.

## Manual release

A Git push updates source. The release owner deploys the generated output separately. For an existing configured Worker, first review the intended revision and account.

```sh
git status --short
git log -1 --oneline
npx wrangler whoami
npx wrangler secret list --name krikbuzz-live
npm run check
npm run check:capacity
npm run check:release
```

Stop on a failed check. Confirm the redirected configuration is `dist/krikbuzz_live/wrangler.json`, the public directory is `dist/client` and the dry run lists `MATCHES`, `ACCOUNTS`, `CHAT` and `AI`. Only the client asset directory is public. Never publish the entire build directory. The [release check](../scripts/check-release.mjs) screens tracked and historical paths, bindings and known local values. It cannot certify every historical file or verify remote configuration.

For an approved application release, the owner runs `npx wrangler deploy` after a successful build and dry run. Record the version, then compare the live page's hashed JS and CSS paths with the build and the shell version in `/sw.js`. A successful upload can reuse an older bundle if the build was skipped. Markdown-only edits require no application deployment.

### First installation and legacy recovery

These are separate operations for an owner managing a new environment or an old verifier. The deployed admin configuration was already migrated on 26 December. Ordinary releases do not require either procedure.

- For a **new** Worker with all four settings confirmed absent, `npm run prepare:secrets` creates a private file outside the repository. Save the generated administrator password privately. A failed listing or partial set of names needs investigation before proceeding.
- For a **legacy** administrator verifier, the interactive `npm run migrate:production-credentials` command updates the local verifier and salt together. It preserves the configured email and signing secret. The operator can retain or change the password. This utility does not migrate fan rows or upload anything.
- For either operation, check the account, local permissions and environment overrides. Repeat the release dry run. For an approved change on Windows CMD, the owner can upload the reviewed configuration and build together with `npx wrangler deploy --secrets-file "%USERPROFILE%\.krikbuzz-live\worker-secrets.json"`. Keep the file outside Git. Check compatibility with the prior version before any rollback.
- Verify administrator and fan login, wrong-password rejection, logout, signup and role boundaries privately. Monitor for unexpected exceptions. The [authentication notes](../ARCHITECTURE.md#authentication-and-roles) describe the legacy limitation.

## Monitoring

Open a fresh private window, check [health](https://krikbuzz-live.ahmedmochi.workers.dev/api/health) and confirm the [demo snapshot](https://krikbuzz-live.ahmedmochi.workers.dev/api/matches) advances. Health alone does not exercise the simulator. A match read starts the clock if idle and unpaused. Close old app tabs and reopen online to activate a waiting service worker.

Monitor alarm gaps, errors, request volume, storage, row operations, CPU and model usage. The simulator can keep writing and requesting recaps with zero viewers. Review [Durable Object usage](https://developers.cloudflare.com/durable-objects/platform/pricing/) and [Workers AI usage](https://developers.cloudflare.com/workers-ai/platform/pricing/). The [capacity estimate](../ARCHITECTURE.md#capacity-and-trade-offs) is a simulation. Actual account headroom and future uptime require ongoing checks.
