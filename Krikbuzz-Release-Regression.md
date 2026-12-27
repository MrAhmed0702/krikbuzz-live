# Krikbuzz Live · Release regression

27 December 2026 · [Production match centre](https://krikbuzz-live.ahmedmochi.workers.dev) · [Source revision 20a68ea](https://github.com/MrAhmed0702/krikbuzz-live/tree/20a68ea563820d149706e4a56b36b16b29214fa5)

The developer reported Cloudflare version `daa71e04-9c66-47a8-a00f-209ac6788494`. Both public WebSocket runs passed. A separate one-line accessibility patch has passed local regression and awaits inclusion in the submission branch. No production changes were made during this review.

## Production checks

| Check | Evidence |
|---|---|
| Health | The public health endpoint returned HTTP 200 and status ok. |
| Persistent match | The 12-second replay check recovered five events from #13937 through #13942. The largest observed gap was 2,801 ms. The rebuilt match matched the server snapshot. |
| Standard socket check | 50 clients × 3 live deliveries. All 150 observations were under one second. Maximum 241 ms. Saved #13948, verified recovery through #13952. |
| Extended socket check | 50 clients × 10 live deliveries, #13963–13972. Out of 500 observations, minimum 182 ms, median 200 ms, p95 224 ms and maximum 225 ms. Saved #13972, verified recovery through #13976. |
| Replay integrity | Both runs disconnected one client, reconnected it, and compared the events from all 50 clients with persisted HTTP history through the next live delivery. Both comparisons passed. |
| Commentary | All 100 consecutive events #13863–13962 had permitted commentary for the recorded outcome and a Workers AI label. The label includes verified cached lines. |
| Recap | The developer's hosted check passed at #13423. An independent replay of Match 217's second innings confirmed Mumbai 33/3 after 30 legal balls, Aditi Kulkarni 15, zero extras and 17 non-boundary runs. |

The extended check used a temporary version of the repository socket script with ten measured deliveries and a 60-second wait limit. Both checks required every raw delay to be at least zero and below 1,000 ms. The figures measure event timestamp to Node.js receipt on one test machine. They exclude browser rendering and depend on the two clocks. They do not establish long-duration or worldwide performance.

Earlier diagnostic runs on the developer's original Wi-Fi recorded 4 late observations among 450 in a three-run series. Two diagnostics and one standard check on a mobile hotspot recorded 450 of 450 within the target. The reason for the intermittent delay remains unresolved. Historical commentary also had scorebook fallbacks. Preserve these limitations alongside the passing samples.

## Local regression

An isolated copy was checked against source files from GitHub. Node.js 24, Vitest 5.1.2 and Wrangler 4.176.2 were used. The same 403 tests in 15 suites passed on the baseline and with the proposed match summary landmark. Both application builds and both release dry runs passed. The local release check used an isolated home and Git index. It could not certify the owner's Git history, secrets or production configuration.

The seeded capacity simulation estimated 30,857 deliveries a day at 2.8 seconds per ball, 61,714 delivery and alarm writes and 429 MB over 37 days. This estimate does not measure total production usage or guarantee available quota.

### Proposed accessibility change

The match summary in client/src/App.jsx gets a named region. This change is isolated from score calculations and persistence. Local Chromium checks of the patched build found no horizontal page overflow at 320, 375, 390, 430, 768, 1024 or 1280 CSS pixels. The skip link moved focus to the main content. Escape restored focus to Sign in. The saved score of 1/0 at event #1 survived offline refresh and reopening in a new tab. Connectivity restored live play at #3.

The guest live and offline axe scans reported zero violations with the patch. Automated contrast assessment was incomplete. The developer reports passing the manual contrast check. This is a limited review, not a WCAG certification.

## Developer-reported manual results

| Group | Passed |
|---|---:|
| Authentication | 10 |
| Administrator controls | 12 |
| Predictions and leaderboard | 24 |
| Chat and moderation | 42 |
| AI commentary and Ask the Match | 70 |
| Moderation regression | 9 |
| Innings recap | 16 |
| Voice interaction | 25 |
| Mobile | 28 |
| PWA installation | 10 |
| Offline recovery | 25 |
| Accessibility | 25 |
| **Total** | **296** |

These results combine local and production scenarios. The original Test 2 greeting on the deployed moderation revision remains unconfirmed separately. The public chat history is a rolling window and cannot establish all historical attempts.

## Reproduce from the repository root in Windows Command Prompt

Run each check in turn. The production simulator must be running for the last two commands.

```bat
npm run check
npm run check:capacity
npm run check:release
set "SITE=https://krikbuzz-live.ahmedmochi.workers.dev"
node scripts/check-match.mjs %SITE% 12
npm run check:sockets -- %SITE%
```

## Before submission

- Check the local match summary markup before applying the patch. Skip it if already present. Keep the accessibility change in the final reviewed commit.
- Confirm the original greeting from Test 2 in production. Record the response status and whether a second browser saw the message once.
- Review the competition brief and update outdated health-only deployment statements in the README and architecture notes. Retain the dated development record.
- After any release, verify the actual deployed build and record its new Worker version.

## Release follow-up

**27 December 2026 · [9d71c04](https://github.com/MrAhmed0702/krikbuzz-live/commit/9d71c04e808fd62967a226d97545163881c5fe47)**

The observations above describe the earlier revision. The developer subsequently confirmed Test 2 could publish the greeting in production. Commit `187a877` included the named Match summary region. The developer then reported UI01–UI15 passed, pushed the account and interface changes and rebuilt before deploying. The 15 UI scenarios are a separate regression pass and can overlap earlier checks.

| Check | Result and source |
|---|---|
| Developer release log | 403 tests in 15 suites, both builds and release dry run passed. Wrangler reported Worker version `b34c5bc6-d50f-4d39-8058-ebd321f68b44`, 5 ms startup and 26.42 KiB compressed Worker upload. |
| Public assets | The live HTML and service worker referenced `index-CbjaFEAA.js` and `index-CJf4xVWQ.css`. Shell version `4e93248d9e9edb42` matched the developer build. The JavaScript contained the Match summary landmark and updated account controls. |
| Public HTTP | Health returned HTTP 200 with status ok. The 12-second check recovered six events after #15168 through #15174. Largest observed gap was 2,801 ms. The reconstructed match matched the snapshot. |
| Single public socket | From cursor #15173, events #15174–15176 replayed before ready. Live event #15177 followed. All four payloads matched HTTP history. |
| Isolated UI review | Chromium exercised account and error scenarios with simulated responses, including pick rejection and failed chat restoration. Local PWA reload, offline reopening and reconnection passed. Automated contrast assessment was incomplete. |
| Local socket check | 50 viewers × 3 measured deliveries, maximum 23 ms, with recovery matching history. The public 50-viewer samples above belong to the earlier release. |

The follow-up did not repeat production writes, a production 50-viewer run or a full Git history content scan. The earlier latency caveat remains relevant.
