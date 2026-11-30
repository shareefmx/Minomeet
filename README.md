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
  <img src="https://img.shields.io/badge/platform-macOS%20Apple%20Silicon-blue" alt="Platform: macOS Apple Silicon" />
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

The latest GitHub release is `v0.1.23`. It has no published assets.

| Platform | Latest release asset |
|---|---|
| macOS (Apple Silicon) | Not published in v0.1.23 |
| Windows | Not published in v0.1.23 |
| Linux | Not published in v0.1.23 |

No installer published yet. See [GitHub Releases](https://github.com/shareefmx/Minomeet/releases).

## Getting started

1. Check [GitHub Releases](https://github.com/shareefmx/Minomeet/releases) for an installer. The current release does not include one.
2. Complete first-run setup and download the local transcription model you choose.
3. Start a recording or import an audio or video file.

## Build from source

Prerequisites: Node.js 20 and pnpm 9.15.9 from CI; Rust 1.77 minimum from the manifest (CI uses 1.99.1); Xcode Command Line Tools on macOS. The repository does not pin an Xcode version.

Run from the repository root. Lines beginning with `#` are shell comments; the shell ignores them.

```sh
# Move into the frontend project
cd frontend
# Install frontend dependencies
pnpm install
# Run the macOS app in development mode with Metal
pnpm tauri:dev:metal
# Build the macOS app with Metal
pnpm tauri:build:metal
```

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

## Contributing, license and credit

Report bugs and request changes on [GitHub Issues](https://github.com/shareefmx/Minomeet/issues).

Licensed under MIT. See [LICENSE](LICENSE). Created by @shareefmx.
