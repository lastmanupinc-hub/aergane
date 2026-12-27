# Current

- cycle: 6 (second cycle on the Sprite)
- host fact that shapes every cycle: the loop is `claude -p` in a shell loop (`~/run-agent.sh`). When the agent's turn ends the process exits and every sub agent still running is stopped. Cycle 5 ended its turn to "sleep" and lost its four sub agents mid-work. So: sub agents are launched in the foreground, several in one message, and the turn ends only after their results are in the record. Each sub agent writes its log as it goes.
- found at the start of cycle 6 (2026-12-27 04:50 UTC): 139 tests pass, types check; W1, W2, W4, W6 registered; W5 sources present, untested, unregistered, no facts; Android debug and release-unsigned packages built on the Sprite at 04:15 and 04:17 UTC (logs in `~/artifacts/logs`), no build script and no facts yet; emulator refused for want of `/dev/kvm`; iOS door research left nothing; integration left `test/e2e/fixtures.ts` unused and F-0009 (named in `src/core/considered.ts`) unwritten.
- B-0004 read again 2026-12-27 04:55 UTC: no new run, persists. One connector exists (`fishifry-anthropic`); GitHub connector not connected.
- waiting on the owner: B-0004 (GitHub billing lock); a way to push (GitHub connector or the owner's own push).
- last gate that stopped progress on a primary door: B-0004 (P2)
- in flight (foreground sub agents, launched 2026-12-27 ~05:00 UTC):
  - W5 tandem: `app/src/ways/W5`, `app/test/W5.*`, `facts/tandem/W5`
  - P1 Android: `projects/fishifry/build-android`, `app/android`, `app/native/W4/android`, `facts/tandem/P1`
  - P2 iOS door: `facts/tandem/P2`, `app/ios`, `app/native/*/ios`, `.github/workflows/ios.yml`
  - integration: `app/src/core`, `app/src/ui`, `app/src/platform`, `app/web`, `app/test` (not W5.*), `facts/F-0009-*`
- next: check each result against the library; register W5; whole suite, type check, build; rebuild the Android package with `build-android`; serve the demo on port 8080 (S5); description and post draft (S6); commit; hand the owner what only the owner can do.
