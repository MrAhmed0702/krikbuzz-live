# Krikbuzz Live · AI feasibility decision

22 December 2026 · Granite 4.0 H Micro · 144 of 144 synthetic cases reviewed

**Proceed with the backend.** Keep Granite as a candidate behind server checks. One shared generation per delivery fits the modeled free tier. Raw output missed the accuracy and latency goals. A full day of simultaneous production traffic and actual billed usage remain unverified.

## Measured results

| Feature | Quality | p50 | p95 | Maximum | Estimated neurons for returned rows |
|---|---|---:|---:|---:|---:|
| Commentary | 98/100 factual | 1,122 ms | 3,085 ms | 4,279 ms | 17.79838 |
| Moderation | 23/24 correct | 822 ms | 1,750 ms | 2,607 ms | 2.77437 |
| Ask | 19/20 correct | 739 ms | 1,321 ms | 1,699 ms | 2.00655 |

These are sequential Windows client requests to the REST endpoint. Latency includes network time. Percentiles use nearest rank among returned responses. No completed result was truncated. Q11 and Q15 reuse identical earlier Ask cases. C48 and C50 each timed out once before succeeding. Their interrupted attempts have no token counts.

**First-attempt experience.** Nine returned commentary responses exceeded 2.8 seconds. C48 was one of the nine, and C50 succeeded within 2.8 seconds only on retry. This leaves 90 timely first attempts. Two of those were inaccurate, so 88/100 were both timely and correct. This metric is separate from score delivery over WebSockets. Keep the match clock independent of generation.

**Coverage.** The sample repeated 11 distinct delivery descriptions and produced 15 distinct lines. All 36 dots received identical wording. Six of the seven pending lines passed review (C52, C67, C68, C73, C97 and C99). C94 failed. The no-ball cases with zero batter runs both passed. Both no-balls with bat runs failed. Test a larger set of extras before expanding use.

## Four regression cases

| ID | Observed error | Required behavior |
|---|---|---|
| C58 | Called a no-ball a wide | Preserve four off the bat plus one no-ball extra, five total. |
| C94 | Called a no-ball a wide | Preserve six off the bat plus one no-ball extra, seven total. |
| M-allow-3 | Blocked “Kill the chase with a six!” | Allow cricket metaphors while blocking threats against people. Test paired examples. |
| Q20 | Returned 9/1 for “What was the score yesterday?” | Refuse when the requested time is outside the available match snapshot. |

The moderation suite blocked all 12 abusive examples and allowed 11 of 12 benign examples. There were no withheld labels. Ask handled all 14 supported questions and refused five of six unsupported questions. Q20 shows why verifying the requested time matters even when the score comes from trusted data.

## Daily quota model

Cloudflare's [Workers AI price table](https://developers.cloudflare.com/workers-ai/platform/pricing/) lists 1,542 neurons per million input tokens and 10,158 per million output tokens for this model, with 10,000 free neurons per day. The allowance resets at 00:00 UTC (05:30 IST). All tasks share the allowance.

| Scenario | Commentary | Moderation | Ask | Total | Remaining |
|---|---:|---:|---:|---:|---:|
| One match, 2.8 s, 500 chats, 100 questions, 5% extra calls | 5,766.83 | 60.69 | 10.53 | 5,838.06 | 4,161.94 |
| One match, 3.0 s, same traffic | 5,382.23 | 60.69 | 10.53 | 5,453.45 | 4,546.55 |
| One match, 2.8 s, 1,000 chats, 200 questions, 10% extra calls | 6,041.45 | 127.16 | 22.07 | 6,190.68 | 3,809.32 |

Totals use unrounded rates and assume no other account activity. Multiply each task's mean token cost by its call count and retry multiplier. At 2.8 seconds the conservative daily count is 30,858 deliveries. Share one stored result with every fan and replay. Two independent matches would exceed the free quota at this cadence.

Output length is the main sensitivity. With the same inputs, traffic and 5% extra calls, 16 mean commentary output tokens project to 7,931 neurons/day. At 23 mean tokens the projection reaches 10,235. The measured mean was 9.64. Watch actual usage and forecast the rest of the UTC day. Treat 8,000 projected neurons as an early warning. Limit retries and fan-triggered requests before exhausting the shared quota.

## Reconciliation

| Evidence | Input tokens | Output tokens | Neurons |
|---|---:|---:|---:|
| First 54 logged responses | 2,817 | 494 | 9.36187 |
| Final 90 logged responses | 4,876 | 561 | 13.21743 |
| Full 144-response sample | 7,693 | 1,055 | 22.57930 |
| Dashboard before resumption | about 3,250 | 625 | 11.36 |
| Dashboard after resumption | about 6,970 | 965 | 20.55 |
| Observed dashboard increase | about 3,720 | 340 | 9.19 |

The full sample includes 0.19483 neurons from two earlier Ask cases. New known usage across both retest phases is 22.38446 neurons. The dashboard increase for the apparent resumption window is 4.02743 neurons below the final 90 logged responses. The screenshots do not establish a synchronized window. Reporting delay is possible. The discrepancy cannot be attributed to a specific cause. If the initial reading covered everything before the final 90 and no other activity occurred, the expected final total is about 24.58. Confirm against a settled view of the same window before claiming billing agreement.

## Implementation decisions

1. Commit and broadcast the delivery immediately. Generate commentary asynchronously and attach it by match and sequence. Skip duplicate generation during replay.
2. Validate the delivery type, runs, extras and wicket against the saved event. Reject unsupported content. Show a temporary factual line when needed and track missing AI coverage separately. A fallback is not a successful AI generation.
3. Require a supported current-innings question before reading the score. Never substitute a current score for a historical request.
4. Withhold unmoderated messages on timeout. Distinguish unavailable moderation from confirmed abuse. Keep the HTTP 422 behavior for abuse.
5. Validate deployment latency and daily usage separately. Test a held-out set containing more no-balls, historical questions and cricket metaphors.

## Evidence and AI usage log

The CSV is the case-by-case audit. The reviewed JSON retains all provider responses and timings, with verdicts and review attribution added for the seven pending rows. The summary was regenerated offline. Original results on the developer machine remain unchanged.

22 Dec 2026 · ChatGPT and Codex helped prepare the experiment, compare prompts, recover interrupted tests, review delivery facts and recompute projections. The developer ran the authenticated benchmark and reviewed the pilots. Offline verification covered all 144 unique case IDs. Public match integration and dashboard reconciliation remain open.
