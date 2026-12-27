# F-0006 evidence that selects a delivery way (2026-12-26)
1. Rule: "Each submission needs a link to your code, a demo, and a short description". The form asks for the demo as a public URL. A Sprite serves HTTP on port 8080 at a URL that can be made public (F-0004). A core that runs in a browser is its own demo.
2. The agent can call a step compliant only after executing it. On the substrate (Linux Sprite; this host) the one engine language that also ships unchanged to both phones is JavaScript: Node here, WebView on Android, WKWebView on iOS.
3. Every way needs macOS + Xcode for iOS, so that does not select.
4. Host: 2.6 GB / 7.2 GB free disk, 1.0 GB free RAM (F-0002). V1 adds npm packages only; V2 needs the NDK, V3 the Flutter SDK, V5 Kotlin/Native, V6 MAUI workloads.
Selected: V1 (web core in native shells, Capacitor). V2-V6 stay exposed and untaken; they reopen if V1 terminates.
Identity: name `fishifry`, application id `com.fishifry.app`.
