# Krikbuzz Live • Benchmark checkpoint recovery

Resume the 22 December retest from the existing `ai-check/results/retest.json` checkpoint. Keep the version 3 baseline intact. Run only one process at a time from the repository root to avoid concurrent writes to the same checkpoint.

```sh
node ai-check/resume.mjs live
```

This first copies the existing retest.json to ai-check/results/before-resume.json if the backup is absent. It retains all prior data. Only pending, complete replies with the exact reviewed facts and wording get a verdict. The original 46 pending lines all pass. The included CSV documents the 50 responses from the uploaded snapshot. Future identical pairs reuse those judgments. New wording can remain pending for review.

The runner checks the existing case IDs and prompts, updates retest.json, then sends missing moderation, Ask and commentary cases sequentially. It uses the same model, settings, synthetic data and local Wrangler login. It saves each result, including interruptions. The summary is regenerated when the command finishes or pauses. Run the same command again to continue. An already saved case is never requested again.

## Optional offline commands

- `node ai-check/resume.mjs preview` prints what the summary would look like without spending quota or writing anything.
- `node ai-check/resume.mjs apply` backs up the current results, applies pending reviews and updates the summary without calling Granite.

## Timeouts and quota

The existing 15-second deadline stays in force. A timeout is logged and the next case can proceed. The runner can requeue up to five newly timed-out cases once each at the end, with a short randomized delay. A case with an existing timeout, such as C50, gets one new attempt per invocation. Three consecutive timeouts, an HTTP error or an unexpected response pause the run. Check the dashboard and connection before restarting after a sustained outage. Repeated requests may consume quota even if no response arrives. The 75-neuron soft stop only sees known usage.

## Interpreting the results

- The supplied checkpoint contains C1–C49 plus C58. C48 succeeded after a timeout. C50 still needs a result. The 50 responses cover 10 distinct input patterns. 49 agree with the facts. C58 called a no-ball a wide.
- Five successful requests exceeded 2.8 seconds. Two additional attempts timed out. The reported p95 of 3.085 seconds uses returned responses only. Model latency is measured from the Windows client, including network time.
- The 54 saved responses include two previously measured Ask cases. Sample usage is 9.36187 estimated neurons. The new run accounts for 9.16703. Neither figure resolves the two timed-out attempts. Compare the dashboard change over the matching interval.
- Assuming 30,858 deliveries, 500 moderated messages and 100 questions per day, plus 5% extra calls and no unrelated usage, the current sample suggests 5,864.23 neurons per day. Only two chats and two questions have been measured. This projection is preliminary.

After completion, share ai-check/results/retest.json and ai-check/results/retest-summary.json. Keep real credentials private. The two JSON files are sufficient to assess remaining exceptions and failures.

## Engineering record

22 December 2026 · ChatGPT / Codex reviewed the partial experiment, checked the saved delivery facts and added a resumable companion script. The original runner and production Worker are unchanged. A simulated run verified retry limits and checkpoint preservation. Authenticated execution on Windows is pending. Ship scores independently of commentary and validate delivery type and runs before publishing a generated line.
