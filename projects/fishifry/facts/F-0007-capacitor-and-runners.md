# F-0007 Capacitor shells and the hosts that build them (researched by the V1 sub agent, 2026-12-26)

## The framework's own requirements
- Current release: Capacitor 9.2.1 (`@capacitor/core`, `cli`, `android`, `ios`; npm registry, dist-tag `latest`). Official plugins used: `@capacitor/filesystem` 9.0.0, `@capacitor/share` 9.0.3 (peer `@capacitor/core >=9.0.0`).
- Node: "you will need NodeJS 24 or higher installed." (https://capacitorjs.com/docs/getting-started/environment-setup; the CLI's `engines` says `>=24.0.0`)
- iOS: "iOS 16+ is supported. Xcode 27.0+ is required." (https://capacitorjs.com/docs/ios) "We recommend using Swift Package Manager (SPM) as the dependency manager for iOS." "Since Capacitor 8, the default has been replaced with SPM" (environment-setup). Capacitor 9 builds from source in `node_modules/@capacitor/ios`; the CocoaPods repositories became read-only on December 2, 2026 (https://capacitorjs.com/docs/updating/9-0).
- Android: "API 26+ (Android 8 or later) is supported." "Capacitor requires an Android WebView with Chrome version 60 or later." (https://capacitorjs.com/docs/android) "Capacitor 9 requires a minimum of Android Studio 2026.1.4." (environment-setup)
- What `npx cap add android` generates in 9.2.1 (read from the generated files): Android Gradle Plugin 9.4.1, Gradle wrapper 9.8.2, `minSdkVersion 26`, `compileSdkVersion 37`, `targetSdkVersion 37`, Java source and target 21. So the build needs JDK 21 and SDK platform 37. The update guide states the same numbers (updating/9-0).
- What `npx cap add ios` generates: `ios/App/App.xcodeproj` with one target `App` (no scheme file; xcodebuild creates scheme `App`), deployment target iOS 16.0, a local Swift package `ios/App/CapApp-SPM` whose `Package.swift` the CLI rewrites on every sync. No `.xcworkspace`, no Podfile.
- The bundle on iOS is `App.app` (product name is the target name); the name people see is `CFBundleDisplayName` = fishifry, identifier `com.fishifry.app`. On Android the label is fishifry, applicationId `com.fishifry.app`.

## The build hosts (GitHub-hosted runners)
- Labels today: `ubuntu-latest` = Ubuntu 26.04 x64; `macos-latest` = macOS 26 arm64; a separate image "Xcode 27" with label `xcode-27`. (https://github.com/actions/runner-images README)
- `macos-26` carries Xcode 26.0.1 to 26.6 only, which is below Capacitor 9's minimum. `xcode-27` is macOS 27.0.1 with Xcode 27.0, 27.1 (default), 27.2, 27.3 RC; iOS SDKs 27.0 to 27.3; Node 24.24.0. "[macOS] Xcode 27 is now generally available." (images/macos/macos-26-arm64-Readme.md, images/macos/xcode-27-arm64-Readme.md)
- `ubuntu-latest` carries Java 11, 17, 21 and 25 (default 25; `JAVA_HOME_21_X64` points at 21), Node 24.24.0, Android SDK platforms up to 37.x, build-tools 37.0.0, at `/usr/local/lib/android/sdk`. (images/ubuntu/Ubuntu2604-Readme.md)
- Action releases used, pinned by exact tag: `actions/checkout` v7.0.1, `actions/setup-node` v7.2.0, `actions/upload-artifact` v7.0.2 (each repository's releases page).

## The host the loop started on
- Node there is 22.21; the Capacitor 9 CLI refuses below 24. A portable Node 24.24.0 from nodejs.org (checksum verified against its SHASUMS256.txt) is kept outside the home; it is the version the runners carry.
- `npm install` on the home drive failed (EPERM and ENOENT while writing `node_modules`); on the system drive it took 25 seconds. Dependencies are installed in a working copy outside the home; only sources, the lockfile and the generated shells are copied back. `node_modules` is never in the home.
- `npx cap add ios` on Windows writes the Xcode project, then fails at its last step: "EPERM: operation not permitted, symlink". The committed `Package.swift` is the template's first version; `npx cap sync ios` on the macOS runner rewrites it and makes the links before every build.
- The generated shells carry the template files' own dates (December 22) because npm unpacks them with the dates from the Capacitor package. They are a dependency's output, not earlier writing of this project.

## Settled in the shell
- Tests run on Node's built-in runner straight from the TypeScript sources (type stripping, erasable syntax only, `.ts` import suffixes); `tsc` only checks types; esbuild makes one browser bundle. Three build-time packages besides Capacitor: `typescript` 7.1.2, `esbuild` 0.28.2, `@types/node` 24.19.5.
- The web build is `dist/` (index.html, style.css, app.js): the same files go into both shells and can be served as they are.
- iOS `Info.plist` gains three usage strings (camera, microphone, add to photo library): without them iOS ends the app when the person picks "Take Photo or Video" in the file chooser or "Save Image" in the share sheet.
- Left as generated and not verified on a device: the Android manifest's INTERNET permission (the app makes no network call; the page's content policy allows connections to itself only), and saving through the Filesystem and Share plugins.

## Executed (2026-12-26, Node 24.24.0, working copy outside the home)
- `npm test`: 27 tests pass. `npm run typecheck`: clean. `npm run build`: dist/ (index.html, style.css, app.js).
- The web build in a headless browser with three fixed files: a JPEG and an MP4 came out NO_DETERMINISTIC_OUTCOME for both operations, naming what would settle it; a text file came out INVALID_INPUT for both.
- Settled beyond F-0005: `MediaInput` is `name`, `size`, `read(offset, length)`, plus `container` (set by the gate) and optional `ref` and `platform`. "No way could read F" means the signature check fails, or every finding for that operation is INVALID_INPUT. A way that throws or breaks the contract yields NO_DETERMINISTIC_OUTCOME.
- A way is registered by one line in `app/src/ways/registry.ts`: `export { way as W1 } from './W1/index.ts';`

## GitHub Actions (probed 2026-12-26; statuses only)
- In a private repository of the owner's account a run ends `startup_failure` before any job exists, for the android workflow and for a one-job probe alike; the fault is not in a workflow file. Runs in the account's public repositories start.
- "The use of standard GitHub-hosted runners is free: In public repositories." "If your account does not have a valid payment method on file, usage is blocked once you consume the included compute usage." (https://docs.github.com/en/billing/concepts/product-billing/github-actions)
- The account's billing state cannot be read with the token the CLI holds.
