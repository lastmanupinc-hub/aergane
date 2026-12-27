# fishifry

An app for Android and iOS that unfilters and un-AI's pictures and videos, to catch catfish who send fake or filtered photos.

For each file and each operation it answers with exactly one of four states:

- **DETERMINISTIC_COMPLIANCE**: the earlier picture or video is returned from a named source, with the evidence that it precedes the filter or the AI step; or the file's own record proves nothing was applied.
- **DETERMINISTIC_VIOLATION**: the file's own record proves nothing earlier exists to return (for example, declared fully synthetic).
- **NO_DETERMINISTIC_OUTCOME**: nothing in reach proves what the earlier media was. The answer names what would settle it and who holds it.
- **INVALID_INPUT**: not a readable picture or video.

A photo reversed without its original is shown as an estimate, and says so. Everything runs on the device; no media leaves it.

- Source: `projects/fishifry/app/` (one TypeScript core, Capacitor shells for Android and iOS).
- Builds: `.github/workflows/android.yml`, `.github/workflows/ios.yml`.

Built during Fly.io Hack-mas (December 26, 2026 to January 1, 2027) by an agent.
