# W1 log (tandem for way W1, 2026-12-26)

1. Researched with the agencies: Apple's PhotoKit and PhotosUI pages, Android's MediaStore reference and shared-storage guides, Capacitor 9's custom-code pages (facts.md).
2. Wrote the way in `app/src/ways/W1/` (`index.ts` exports `way`; `protocol.ts` names every device method and answer; `base64.ts`). Also exported for the UI: `pickFromLibrary`, `libraryInput`, `withNetwork`.
3. Wrote the iOS device side, `app/native/W1/ios/FishifryW1Plugin.swift` (jsName `FishifryW1`; methods access, requestAccess, pick, describe, adjustment, copyOut, read, release, share). UNBUILT: no macOS host (B-0004). Android needs none.
4. Executed, Node 24.24.0: `test/W1.*.test.ts` 20 of 20 pass (17 on the way against a library made in the test, 3 on base64). Types check clean with the pinned TypeScript in a scratch copy outside the home. The whole suite as it stood (other tandems' tests included): 105 of 105 pass.

## Outcome
- iOS, pictures and videos, both operations: SUCCESS in the core (DETERMINISTIC_COMPLIANCE returned with the stored original, byte for byte, against the mock library); the device side is written and unbuilt, so on a real iPhone it is unproven until the first Xcode build and a run on a device.
- Android: TERMINATED, NO_DETERMINISTIC_OUTCOME for the way. The platform keeps no pre-edit original; what would settle it is the editing app's own kept original, which the platform does not expose.
- Web: NO_DETERMINISTIC_OUTCOME, names the iOS library as where the original is.

## What the way answers
- no bridge: NO_DETERMINISTIC_OUTCOME (web page).
- Android: NO_DETERMINISTIC_OUTCOME, without asking the device.
- iOS, no library identifier / no permission (notDetermined, denied, restricted) / item outside a limited selection / item gone: NO_DETERMINISTIC_OUTCOME naming who can supply it. The way never triggers the permission prompt itself.
- iOS, library records no edit: NO_DETERMINISTIC_OUTCOME (the picked item is already the library's original; earlier history is not the library's to tell).
- iOS, edit recorded and original on the device: DETERMINISTIC_COMPLIANCE for unfilter and un-AI with the `photo` / `video` resource as output; over 128 MiB: COMPLIANCE with no output, saved by the device (`W1.share`).
- iOS, original only in iCloud: NO_DETERMINISTIC_OUTCOME until the person allows the download (`withNetwork`).
- a short or failed copy, or a library that does not answer: NO_DETERMINISTIC_OUTCOME, never a partial original.

## Left open, for the integrator
- F-0005: `Output.bytes` cannot carry a multi-gigabyte video. W1 returns COMPLIANCE without `output` above 128 MiB and points at the device-side save; a by-reference output would state that in the contract.
- F-0005 wording: the library proves the original precedes every recorded edit; it does not say whether any of them was a filter or an AI step, nor what happened before import. W1 says exactly that in each finding instead of claiming a kind.
- For the other ways: on iOS the web file chooser gives no library identifier and the system may transcode what it hands over; `W1.pick` uses `preferredAssetRepresentationMode = .current` and hands the stored current file in ranges, which is what byte-parsing ways need.
