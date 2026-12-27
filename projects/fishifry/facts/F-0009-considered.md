# F-0009 the "considered" record, and an output that stays on the device (settled during integration, 2026-12-27)

## The considered record
- What it is: for one answered file, a list of every way of the partition (W1 to W7), in way order, each with where it stands and why. Code: `app/src/core/considered.ts` (`consider(result, context)`); the screen shows it under the two verdicts as "Every way considered (7)".
- Why it exists: the verdicts show only findings, and a finding comes only from a way that has a module and something to say. W3 and W7 were driven to termination and have no module; W4 is closed for video; W6 is silent for a file chosen alone; a way may be absent from a build. Without the record a person sees none of these, and cannot tell "asked, nothing found" from "never asked".
- An entry: `way`, `name` (the short name the screen labels findings with), `title`, `standing`, `why`, and for a closed way `requirement` (what would open it and who holds that) and `source` (where the proof or the statement is).
- The five standings:
  - `answered`: the way's module returned findings for this file; they are under the verdicts.
  - `nothing-for-this-file`: the module was asked and returned no finding (W4 for a file that is not a DNG; W6 for a file chosen alone, or whose name follows no export naming it knows).
  - `closed`: driven to its end, for every file (W3, W7: no module, the proof is `test/W3.*`, `test/W7.*`) or for this kind of file (W4 for video, in the words of W4's own `videoFindings`).
  - `not-in-this-build`: the way has no module in this build.
  - `not-asked`: no way was asked, because the file is not a readable picture or video.

## Its rule
- A record beside the verdicts, never part of them. An entry has no state and no operation. The gate does not read the record. F-0005's verdict rule is unchanged. Nothing in the record is turned into a finding, and no finding is changed by it.
- Which ways were asked is read from the answer (`GateResult.probed`), never from a list kept in `considered.ts`. Registering a way in `app/src/ways/registry.ts` moves it from `not-in-this-build` to `answered` or `nothing-for-this-file` with no other change. A way the catalogue does not know is still listed when it was asked.
- The same answer gives the same record. The record reads no file, no clock and no device.

## An output that stays on the device (addendum to the contract of F-0005)
- `Finding.deviceOutput` (`method`, `args`, `mime`, `note`): a returned original that is too large to hand over in memory. Only with DETERMINISTIC_COMPLIANCE, never together with `output`; anything else counts as a failed way (`test/contract.test.ts`).
- The screen calls `method` with `args` on the bridge the input was asked through; the device opens its own save or share sheet. The bytes never pass through the page.
- One way uses it: W1 on iOS, for a stored original above 128 MiB (`W1.share`).

## Also settled in the gate during integration
- A file whose first bytes cannot be read is INVALID_INPUT for both operations ("the file could not be read"); the gate does not throw.
- DETERMINISTIC_COMPLIANCE or DETERMINISTIC_VIOLATION with an empty evidence list counts as a failed way. A `requirement` that is not text counts as a failed way.
- DETERMINISTIC_COMPLIANCE has two meanings in F-0005. The screen words them apart: "Returned" when a deciding finding hands over a file, "Nothing to undo" when the file's own record proves no such step and the chosen file is the answer.

## Open
- An earlier file that the page itself holds (picked in a browser or from a folder) is returned as bytes in memory. W6, once a table of its layouts is stated by the exporter, would read the earlier file of a pair whole; for a video of several GiB that needs an output by reference on the page side (a file handle, not bytes). Not built: as shipped no W6 layout is stated, so W6 returns nothing. W4 reads a whole DNG (a still picture). W1 reads up to 128 MiB by design.
- Not run on a device: saving through the Filesystem and Share plugins, the library and capture flows, the content policy inside the Capacitor shells.

## Executed (2026-12-27 05:18 UTC, the Sprite, Node 24.22.1)
- `npm run typecheck`: clean.
- `npm test`: 227 tests, 227 pass (181 without way W5's two files, which were 46 at that minute and belong to W5's agent).
- `npm run build`: dist/app.js 219.0 kb, index.html, style.css. W5 not registered.
- `node test/e2e/run.mjs --playwright ~/toolchains/playwright` on a copy of that dist: 624 checks at 2 viewports (phone 390x844, desktop 1280x800), 0 failed. Chromium headless shell 1260 under Playwright 1.66.1. The page was offline from the moment it had loaded; the server was asked for `/`, `/app.js`, `/style.css` and nothing else.
- The same four steps on a throwaway copy with the W5 line of the registry switched on: types clean, 227 pass, dist/app.js 357.8 kb, end to end 672 checks, 0 failed, W5 standing `answered`.
- A virtual MP4 of 3 GiB through the registered ways: 4 reads, 70,138 bytes in all, the largest 65,536. In the browser, a sparse 3 GiB file on disk: answered, with under 64 MiB of script memory held afterwards.
