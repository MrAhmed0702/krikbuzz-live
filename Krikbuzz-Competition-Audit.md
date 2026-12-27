# Krikbuzz Live · India AI Open Round 2

**27 December 2026 · Submission review**  
[Reviewed revision 187a877](https://github.com/MrAhmed0702/krikbuzz-live/tree/187a877721c177a23c10ece91220dda75afa3159) · [Live application](https://krikbuzz-live.ahmedmochi.workers.dev) · [Earlier regression evidence](https://github.com/MrAhmed0702/krikbuzz-live/blob/187a877/Krikbuzz-Release-Regression.md)

**Decision — hold submission for release alignment and documentation.** All seven mandatory areas have implementations. The main performance uncertainty is the strict one-second deadline for every viewer. The AI requirement also warrants an explicit explanation of verified reuse and fallback lines. No points are assumed.

## What changed since the regression report

- The developer confirmed Test 2 can publish the previously failing greeting in production. The screenshot and public history support successful publication. The screenshot shows a space before the question mark. No exact HTTP status is inferred from the screenshot.
- GitHub main contains the new named Match summary region and the regression record. The public JavaScript bundle checked during this review lacked that region. The last developer-reported Worker version was `daa71e04-9c66-47a8-a00f-209ac6788494`.
- The reviewed App.jsx matched the GitHub file by Git blob hash. An isolated rerun passed 403 tests in 15 suites, both builds, offline shell generation and the Wrangler dry run. The compiled client contained the new region. This environment had no production credentials or complete Git history.
- An additional local check generated 513 deliveries in memory-backed SQLite. The coordinator replayed 256, 256 and 1 in order. Each matched HTTP history. The client reducer finished with the authoritative score and batting cards. The check simulated the socket transport and manually continued after code 4008. It is separate from the 403 tests.

## Brief and evidence

| Requirement | Evidence and remaining risk |
|---|---|
| M1 · Authentication and roles | Server checks bearer sessions and fan/admin privileges. The developer reported 10 authentication and 12 admin scenarios passed after the runtime fix. Keep the prior incident in the history and describe the resolved state in the current summary. |
| M2 · Live feed | The demo schedules a delivery every 2.8 seconds while running. Each delivery gets a sequence. Legal balls alone advance overs. The earlier production replay sample measured a maximum gap of 2,801 ms. Continued operation through January requires monitoring. |
| M3 · Realtime | Earlier production runs recorded 150 and 500 receipts with maxima of 241 and 225 ms and correct replay. Other Wi-Fi runs exceeded one second. The hotspot passed. Preserve the strict threshold and report both outcomes. Timestamp-to-receipt depends on clocks and excludes rendering. |
| M4 · Predictions | One pick per fan, cycle, innings and over. The first delivery locks the over, including a wide. Exact earns 10, adjacent earns 3 and other earns 0. Completed overs settle once. The app voids unfinished overs when an innings ends. Document this interpretation. |
| M5 · Chat | The room limits attempts to five in ten seconds per fan. Abuse returns 422, excess attempts 429 and unavailable moderation 503. Test 2's successful retest closes the reported greeting failure. |
| M6 · Commentary and Ask | Scores are committed and broadcast before background inference. Verified commentary can be reused for identical facts. Scorebook text covers unavailable or pending AI. Ask uses recorded facts and refuses unsupported questions. A fresh model generation for every event is not established. |
| M7 · Product quality | The developer reported mobile, offline and accessibility checks passed. The named region still needs verification on the deployed build. Prior automated checks had incomplete contrast coverage. |
| Optional work | Hosted three-highlight innings recap, offline scorecard and browser-dependent voice Ask have evidence. Two-instance Redis fan-out and wicket push notifications are outside the demonstrated scope. |

The required health, signup, login, matches, ball history, match socket, predictions, leaderboard, chat, Ask and admin simulation routes are present for the demo. The review did not repeat production writes. For gaps over 256 deliveries, the shipped client reconnects with its last applied sequence when the server closes with 4008. Document this for independent clients that might expect a single uninterrupted socket.

## Submission checklist in priority order

1. **Align the live build.** Review the intended revision and working tree. Run the two checks below before the release owner deploys. Wrangler reads generated output. After deployment record the version ID, open a fresh incognito session and confirm that the score advances and the Match summary landmark exists. Verify the installed PWA after closing old tabs and reopening.
2. **Correct the current documentation.** The README still says only health has public verification and that authentication needs retesting. The architecture overview still presents live services as local or proposed. Update those sections, the diagram, data model, feature matrix and limitations. Preserve the dated AI log and append the moderation retest and accessibility work. Add a dated follow-up to the regression record.
3. **Make evaluator access clear.** Explain guest access, fan self-registration and the local admin setup. The repository includes the .env.example template. Keep production admin access private. Confirm the evaluator can follow the instructions in a fresh browser.
4. **Verify repository and availability.** GitHub reports a public repository. Its creation date matched the 21 December UTC filter. The 23 commits span six IST dates, 22–27 December. No full content scan of Git history was performed here. Complete that review before making the portal declaration. Keep the demo running and monitor service usage through 31 January.
5. **Rehearse and submit.** The supplied portal screenshot lists 27 December at 11:59 PM IST and says links lock on submission. Check the live portal before submitting. Only accept its authorship and understanding declaration if accurate.

### Local release checks in Windows Command Prompt

```bat
git status --short
git log -1 --oneline
npm run check && npm run check:release
```

### Browser verification after manual deployment

In a fresh production tab, run this in DevTools. Expect true.

```js
document.querySelector('[role="region"][aria-label="Match summary"]') !== null
```

## Walkthrough prompts

- **How does a fan catch up?** If event 105 arrives after 103, the client keeps its cursor at 103. It requests events after 103, applies 104 and 105 in order, ignores duplicates and checks the server's ready sequence before displaying Live.
- **How do you prevent invented statistics?** The match engine and recorded events supply numbers. The model helps identify the question or choose permitted wording. The server verifies the answer and refuses unsupported requests.
- **What breaks first at 100,000 fans?** One match coordinator sends to each socket. Fan-out and reconnect traffic are likely pressure points. Measure them before scaling. Keep one ordered writer and distribute delivery across multiple broadcasters. This scale has not been tested.

## Draft three-line portal description

Krikbuzz Live lets fans follow every ball, recover missed play, predict overs and chat during a simulated cricket match.  
React, Cloudflare Workers, Durable Objects and SQLite power the live feed. Workers AI helps with commentary, grounded answers and moderation.  
Next I would test distributed WebSocket delivery and measure reconnect performance under larger traffic spikes.

## Follow-up after the review

**27 December 2026 · Application revision 9d71c04.** The hold decision above described revision 187a877. A subsequent build and deployment aligned the public assets with the UI release. See the [release follow-up](Krikbuzz-Release-Regression.md#release-follow-up) for the Worker version, bundle identifiers and replay evidence. The [README](README.md) and [architecture guide](ARCHITECTURE.md) now describe the deployed match centre.

Before submitting, confirm evaluator access in a fresh private window, complete the private review of Git history and check the portal's current requirements. Preserve the earlier slow-network observations. The portal declaration and submission remain with the developer.
