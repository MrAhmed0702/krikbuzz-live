# Krikbuzz Live development guide

Explain the reasoning behind each change so the maintainer can review its impact on the match centre.

## Scope and approach

- Work on the requested feature only. Explain the user-visible outcome, files affected and expected failure cases before making a substantial change.
- Keep changes small and explain new APIs in plain JavaScript terms. Prefer a working example over unused abstractions.
- Keep the React client in `client/src`, the Worker in `server/src` and tests in `tests`. Use one root npm lockfile. Introduce shared code only when two callers need it.
- Keep the API contract in README.md stable. The match identifier is `demo`. Keep all server decisions authoritative.
- Stay on free services. Keep credentials and local configuration out of Git. Keep the release and Git operations under the developer's control.

## Invariants for the match implementation

- Advance the sequence for every delivery, including wides. Advance legal balls only on valid deliveries.
- Persist a delivery before broadcasting. Replay from the last contiguous applied sequence. Buffer new arrivals during replay.
- Never let AI calls delay score delivery. Take numerical answers from persisted match data.
- Enforce fan and admin privileges on the server. Check the next over's lock and uniqueness before accepting predictions.

## Verification

Run `npm run check` for code changes and exercise affected flows. Report the commands, actual results and anything untested. Keep README.md feature status and AI log accurate. Record significant design decisions and limitations in ARCHITECTURE.md. Distinguish local evidence from public deployment results.
