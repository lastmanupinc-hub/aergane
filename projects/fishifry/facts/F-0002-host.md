# F-0002 host the loop started on (probed 2026-12-26)
- Not a Sprite: a Windows 11 laptop (win32, Git Bash + PowerShell). IDENTITY.md says "running on a Fly.io Sprite"; the probe says otherwise.
- RAM 15.8 GB, 1.0 GB free. 8 logical CPUs. Home drive: 2.6 GB free, health "Warning / Full Repair Needed". System drive: 7.2 GB free.
- Present: git 2.51, gh (authenticated: pass), node 22.21, npm 11.5, pnpm, JDK 17, python 3.14, docker (daemon up), wsl (2 distros), ffmpeg 8.1, ImageMagick 7.1, cargo, go, dotnet, Android SDK (platform android-35, build-tools 34.0.0 + 35.0.0, cmdline-tools, platform-tools; no NDK).
- Absent: macOS/Xcode, flutter, dart, gradle (no global), adb on PATH, exiftool, c2patool, `sprite` CLI.
- flyctl v0.4.96 present: `auth whoami` fails (not logged in); no `sprites` subcommand in this version.
- A Fly.io token is reachable by label from the owner's key store. Values never enter the record.
