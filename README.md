<p align="center">
  <img src="frontend/src-tauri/icons/icon_512x512.png" width="112" alt="Minomeet" />
</p>

<h1 align="center">Minomeet</h1>
<p align="center">Meetings in. Minutes out.</p>

## Introduction

Minomeet AI is a privacy-first desktop app that records meetings, transcribes them on your device, and writes structured minutes.

<p align="center">
  <a href="https://github.com/shareefmx/Minomeet/releases/latest">Download</a> |
  <a href="https://www.minomeet.in">Website</a> |
  <a href="docs/README.md">Documentation</a> |
  <a href="CHANGELOG.md">Changelog</a> |
  <a href="https://github.com/shareefmx/Minomeet/issues">Issues</a>
</p>

<p align="center">
  <a href="https://github.com/shareefmx/Minomeet/releases/latest"><img src="https://img.shields.io/github/v/release/shareefmx/Minomeet?label=latest%20release" alt="Latest release" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/shareefmx/Minomeet?label=license" alt="MIT license" /></a>
  <img src="https://img.shields.io/badge/platform-macOS%20Apple%20Silicon%20%2B%20Intel-blue" alt="Platform: macOS Apple Silicon and Intel" />
  <a href="https://github.com/shareefmx/Minomeet/actions/workflows/release.yml"><img src="https://img.shields.io/github/actions/workflow/status/shareefmx/Minomeet/release.yml?branch=main&label=release%20workflow" alt="Release workflow status" /></a>
</p>

## Why Minomeet?

Record, transcribe, review, and follow up from one desktop app. Recordings and meeting records stay on your device, and no meeting bot joins calls.

## Features

- Capture every meeting, turn it into a transcript and clear minutes, draft a follow-up email in one click, and ask questions across your past meetings.
- Import audio and video files for transcription.
- Transcribe on-device with Parakeet or Whisper models.
- Generate meeting minutes with five built-in or custom templates.
- Edit notes and transcripts, and enhance transcript text.
- Export to Markdown, Word, PDF, or print.
- View Google or Microsoft calendar events.
- Use the Beta AI Interpreter for incoming translation or subtitles-only sessions.

## Privacy

- Recordings, transcripts, notes, and downloaded models are stored locally.
- Selected text can be sent to a configured cloud AI provider. Calendar sync, model downloads, update checks, and configured action-item webhooks also make network requests.
- No meeting bot joins calls.

## Download

The [latest GitHub release](https://github.com/shareefmx/Minomeet/releases/latest) provides these installers:

| Platform | Latest release asset |
|---|---|
| macOS, Apple Silicon | DMG containing the `aarch64` app |
| macOS, Intel | DMG containing the `x64` app |
| Windows x64 | MSI and setup EXE |

Use `SHA256SUMS.txt` from the release to verify an installer before opening it.

### Install on macOS

Minomeet is ad-hoc signed and **not notarized by Apple**. macOS may require a one-time, per-app approval; this does not disable Gatekeeper.

1. Download the DMG for your Mac (`aarch64` for Apple Silicon or `x64` for Intel), verify it against `SHA256SUMS.txt`, open it, and drag Minomeet to Applications.
2. If macOS says it cannot verify Minomeet, click **Done**, open **System Settings → Privacy & Security**, scroll to **Security**, choose **Open Anyway** for Minomeet, then confirm **Open**. Enter your Mac password if asked.
3. If macOS shows the “damaged” warning instead, open Terminal and remove the app's quarantine attribute:

   ```sh
   xattr -dr com.apple.quarantine /Applications/Minomeet.app
   ```

4. In Applications, Control-click Minomeet, choose **Open**, then confirm **Open** again. Use these steps only for the checksum-verified download from the official release. This command applies only to Minomeet; do not disable Gatekeeper or System Integrity Protection. Apple explains first-launch approval in [Safely open apps on your Mac](https://support.apple.com/en-us/102445).

### Install on Windows

Download either the x64 MSI or setup EXE and follow its prompts. SmartScreen may warn because the installer is unsigned; choose **More info → Run anyway** only if you trust the verified download. See [Microsoft’s SmartScreen guidance](https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation).

## Getting started

1. Download and install Minomeet using the instructions above.
2. Complete first-run setup and download the local transcription model you choose.
3. Start a recording or import an audio or video file.

## Build from source

Prerequisites: Node.js 20, pnpm 12, Rust 1.77 minimum (CI uses 1.99.1), and Xcode Command Line Tools on macOS.

Run the production macOS build script from the repository root on a Mac of the matching architecture. It fetches pinned sidecars, signs them ad-hoc before bundling, builds with Metal, verifies the app and DMG, and writes a SHA-256 checksum and report.

```sh
./scripts/build-macos-release.sh aarch64-apple-darwin  # Apple Silicon
./scripts/build-macos-release.sh x86_64-apple-darwin   # Intel Mac
```

The script also runs `APPLE_SIGNING_IDENTITY=- pnpm tauri:build:metal`. Ad-hoc signing verifies app integrity but does not identify a Developer ID or notarize the app. See [the macOS signing and distribution report](docs/MACOS_SIGNING_AND_DISTRIBUTION_REPORT.md) for verification results and limits.

Calendar sign-in is optional. To enable it in a custom build, configure the provider's client ID: `MINOMEET_GOOGLE_CLIENT_ID` for Google or `MINOMEET_MICROSOFT_CLIENT_ID` for Microsoft. Users installing a prebuilt app do not set these build variables.

## System architecture

The app uses a Tauri desktop shell, a Next.js frontend, and a Rust backend. The native app entry and command registration are in [`frontend/src-tauri/src/lib.rs`](frontend/src-tauri/src/lib.rs). See the [system architecture guide](docs/03-system-architecture.md) and [Tauri commands and events](docs/05-tauri-commands-and-events.md).

## Future

AI Interpreter is marked Beta in Settings. The current selectable modes are incoming translation and subtitles-only. The planned direction is live two-way interpretation: choose your language and the other speaker's language, then translate speech in both directions with an AI model. Language support and behavior remain part of the Beta.

## Tech stack

| Area | Technology |
|---|---|
| Desktop | Tauri 2.6.2, Rust 2021 (minimum Rust 1.77) |
| Frontend | Next.js 15.5.29, React `^18.2.0`, TypeScript `^5.7.2` |
| Storage | SQLite through SQLx 0.8 |
| Transcription | Parakeet TDT 0.6B v3 and Whisper (`whisper-rs` 0.13.2) |
| Local language model | llama.cpp through `llama-cpp-2` 0.1.146 |

## Documentation

- [Documentation index](docs/README.md), [overview](docs/01-overview.md), [architecture](docs/03-system-architecture.md), and [data and storage](docs/04-data-and-storage.md).
- [Tauri commands and events](docs/05-tauri-commands-and-events.md), [frontend](docs/06-frontend.md), [build and release](docs/07-build-release-ci.md), and [security and privacy](docs/08-security-privacy.md).
- [Testing](docs/09-testing.md), [dependencies and licenses](docs/10-dependencies-and-licenses.md), [known issues](docs/11-known-issues-and-limitations.md), [feature guides](docs/features/), and [web companion](docs/web-companion/README.md).
- [macOS signing and distribution report](docs/MACOS_SIGNING_AND_DISTRIBUTION_REPORT.md).

## Contributing, license and credit

Report bugs and request changes on [GitHub Issues](https://github.com/shareefmx/Minomeet/issues).

Licensed under MIT. See [LICENSE](LICENSE). Created by @shareefmx.

---

## Support Minomeet

If Minomeet is useful to you, consider supporting its continued development:

[![GitHub Sponsors](https://img.shields.io/badge/GitHub-Sponsor-ea4aaa?style=for-the-badge&logo=githubsponsors)](https://github.com/sponsors/shareefmx) &nbsp; [![Buy Me a Coffee](https://img.shields.io/badge/Buy_Me_a_Coffee-Support-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/shareefmx)
