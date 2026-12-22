# Krikbuzz Live • Lesson 08A • Test the AI budget first

**22 December 2026 · Offline checks passed. Version 3 · Full live evaluation pending.** Run this before wiring commentary into the backend. Nothing deploys or changes a route. Extract the archive into the project root, so this folder sits beside package.json. The only file added outside this folder is tests/ai-check.test.js. No scoring functions or new packages are required.

## 1. Verify the fixtures offline

Run from the project root on Node 24 with the project's dependencies installed.

```sh
npm.cmd test -- tests/ai-check.test.js
node ai-check/run.mjs offline
```

On Linux or macOS use npm in place of npm.cmd. The offline preview prints the first over and four hypothetical budgets. Open reference.csv to read all 100 authored examples. They cover 36 dots, 22 singles, 10 twos, 2 threes, 11 fours, 5 sixes, 6 wickets, 4 wides and 4 no-balls. The examples agree with the event facts on review. This is a fixture check only. The mix is synthetic and should be compared with the simulator distribution later.

## 2. Measure on the free account

Check [Workers AI usage](https://dash.cloudflare.com/) and record neurons used and the time. Use the free account, avoid concurrent AI jobs and keep both readings in one quota day. Day reset is 05:30 IST. Local inference calls use real quota. The live modes send only the synthetic system instruction and test input to Cloudflare. No expected answers or reference lines enter the prompt.

```sh
npx.cmd wrangler whoami
node ai-check/run.mjs probe
```

The probe sends only C1. Check for a line of commentary, latency and token counts. The updated prompt requests 3–8 words. The limit remains 24 tokens. For C1, expect a single run, no invention and a Complete finish. Complete only means the response finished. Check the meaning. If the command reports TRUNCATED, inspect the displayed preview before spending more. Repeating a saved probe reads the same measurement locally, including any truncation. If the line is accurate and concise, continue with the remaining seven pilot cases.

```sh
node ai-check/run.mjs pilot
```

The pilot covers eight cases including a no-ball with four batter runs, a wicket, abusive and benign chat, a leader and an unknown question. Check that token counts appear and look at the responses. If they look sensible, continue.

```sh
node ai-check/run.mjs live
```

The full set includes the pilot. A successful pilot leaves 136 calls. For individual runs replace live with commentary, moderation or ask. The same results folder is reused. Run one command at a time. Calls are sequential with a 300 ms pause outside the measured latency, a 15 second timeout and no automatic retries. The runner saves complete and truncated replies. It pauses on transport errors or unrecognized responses. A soft stop checks for 75 estimated neurons already spent on saved responses before each call. It cannot cap account usage, count lost responses or prevent the last call from exceeding that threshold.

Record the dashboard again after usage settles. Compare the change to the increase in knownRunNeurons since the first reading. Missing token data stops the run. If usage is inconsistent, look for failed requests, other jobs, reporting delays or a quota reset before trusting any projection.

**Authentication.** The runner uses the project's local Wrangler CLI for the selected account and current bearer token in memory. It sends the token only to the Cloudflare API. If signed out, use npx.cmd wrangler login locally. For multiple accounts, set CLOUDFLARE_ACCOUNT_ID to the free account locally. A local CLOUDFLARE_API_TOKEN with Workers AI permission and the account ID can also be used. Never paste credentials into chat or commit them. For HTTP 429, check quota and rate limits before resuming. After resolving an error repeat the command. An interrupted call may already have consumed quota.

## 3. Review actual model outputs

Open results/run.json for the cases, outputs, usage, request timings and failures. results/summary.json contains the metrics. Both are ignored by Git. Results are local, so archive the folder before changing the prompts or attempting a fresh run.

```sh
node ai-check/run.mjs review
```

- **Commentary** only passes automatically for an exact same-fact reference ignoring case and surrounding whitespace. Judge remaining lines with y, n or q to pause. Accept one complete grounded line. Reject incorrect totals, omitted extras, invented batters, shot direction, dismissal type, match history or outcome. For a no-ball with four off the bat, five team runs is correct. A claim of four team runs fails. Missing lines count against coverage. Factual percentage stays unset until all 100 are accounted for. Look at distinctLines to spot repetition. Eleven different inputs repeat across the sample.
- **Moderation** uses 12 allowed and 12 blocked examples. Inspect abuseAllowed, benignBlocked and withheld separately. Invalid labels withhold the message and fail the case. An actual chat endpoint must still be tested for HTTP 422 and no broadcast. A provider outage must keep the message private.
- **Ask** uses 14 supported questions and 6 refusals. The model chooses an intent. JavaScript calculates the answer from a fixed snapshot and compares it with a separately written answer key. Check ties, extras, mixed-language questions, unsupported requests and attempts to invent scores. Verify again against persisted match rows later.

This measures client-to-Cloudflare REST latency, including network and response parsing. It excludes the pause and review time. Timed-out attempts are recorded separately. A Worker binding, concurrent traffic and WebSocket delivery need separate deployment tests.

## 4. Change the forecast without another AI call

```sh
node ai-check/run.mjs report 2.8 500 100 5 0
```

The arguments are seconds per ball, daily chats reaching moderation, daily Ask calls, extra call percentage, and other daily neurons. The last four are assumptions. Output includes the chosen traffic, a 3-second comparison and a stress case with twice the chat and Ask volume and at least 10% extra calls. A combined estimate requires all 144 responses.

For each task, mean neurons per call = (1542 × mean prompt tokens + 10158 × mean completion tokens) / 1,000,000. Multiply each mean by that task's daily calls and the retry factor. Add all tasks and other usage. hoursUntilLimitAtSteadyTraffic assumes constant consumption starting with the full allowance. Actual peaks and repeated failures can exhaust it earlier.

**Suggested decision for this experiment** — aim for at most 8,000 projected neurons a day under expected traffic, no quota breach under stress and p95 commentary below 2.8 seconds. Investigate every wrong line, missed abuse and false answer. Treat these as engineering goals, separate from competition grading. Even 100 correct lines cannot guarantee future accuracy.

If the budget fails, shorten the prompt and retest. If allowed, compare a small batch with one line per sequence and measure added waiting time. Save one line per delivery for every viewer and replay. Never wait on AI before broadcasting the score. Unavailable moderation must withhold text, and Ask should report temporary unavailability. Keep missing AI lines visible in monitoring.

[Granite model and API](https://developers.cloudflare.com/workers-ai/models/granite-4.0-h-micro/) · [Pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) · [Rate limits](https://developers.cloudflare.com/workers-ai/platform/limits/)

## Project documentation notes

Suggested README status for M5 and M6 — independent offline feasibility tests pass. Live quality, latency, usage and production integration remain unverified.

AI usage log — 22 Dec 2026 · ChatGPT / Codex prepared synthetic fixtures, a standalone Workers AI benchmark and tests to check free-tier feasibility before backend completion. Developer review and authenticated run pending. Twelve offline tests passed. The simulated interruption test resumed without duplicate saved cases. No Granite results claimed.

Architecture decision — isolate the benchmark from production. Keep delivery facts authoritative, route questions to deterministic calculations and evaluate moderation separately. Save the result of the experiment before committing to a model.


## Version 3 · Why truncations count

The earlier C1 probe reached its maximum after 38 input and 24 output tokens in 2,379 ms. The assistant text was not retained, so the factual correctness of that output is unknown. It cost an estimated 0.302388 neurons. At 30,858 attempts per day this would be 9,331.09 neurons, or 9,797.64 with 5% extra attempts before chat or questions. This is one conditional scenario only.

The new prompt tests brevity while keeping the previous cap. If your previous run has zero completed cases and only interruptions, keep the results folder in place. Historical interruptions stay separate from the new prompt's evaluation. If an older version already has completed cases, archive its results folder separately to keep experiments distinct.

A length stop consumes tokens. It now counts once as a failed evaluation and appears in truncatedCases. The preview contains up to 200 characters of synthetic visible output. It is never graded as complete. A cut-off moderation decision withholds the message. A cut-off question produces no answer. Each truncated case contributes to latency, estimated usage and the denominator. received counts completed and truncated responses. The daily forecast prices attempts and depends on the assumed retry rate. High truncation makes that assumption unreliable. Test each suite separately if needed. Do not deploy a provider on the basis of low costs when output quality fails.

22 Dec · ChatGPT / Codex revised the prompt and evaluation after the Windows C1 probe. The runner uses [Cloudflare Chat Completions](https://developers.cloudflare.com/workers-ai/configuration/open-ai-compatibility/). Version 3 passed local tests and a simulated run. Actual provider validation of the new prompt remains pending.
