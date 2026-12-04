<p align="center">
  <img src="frontend/src-tauri/icons/icon_512x512.png" width="112" alt="Minomeet app icon" />
</p>

<h1 align="center">Minomeet</h1>
<p align="center"><strong>Meetings in. Minutes out.</strong></p>
<p align="center">A privacy-first desktop meeting assistant for macOS, Windows, and Linux.</p>

<p align="center">
  <a href="https://www.minomeet.in">Website</a> ·
  <a href="https://www.minomeet.in/download/">Download</a> ·
  <a href="https://github.com/shareefmx/Minomeet/releases">Releases</a> ·
  <a href="docs/README.md">Documentation</a> ·
  <a href="https://github.com/shareefmx/Minomeet/issues">Report an issue</a>
</p>

<p align="center">
  <a href="https://github.com/shareefmx/Minomeet/releases/latest"><img src="https://img.shields.io/github/v/release/shareefmx/Minomeet?label=latest%20release" alt="Latest release" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/shareefmx/Minomeet?label=license" alt="MIT license" /></a>
  <a href="https://github.com/shareefmx/Minomeet/actions/workflows/release.yml"><img src="https://img.shields.io/github/actions/workflow/status/shareefmx/Minomeet/release.yml?branch=main&label=release%20workflow" alt="Release workflow status" /></a>
</p>

Minomeet helps you record meetings, create transcripts and structured minutes, and follow up from one desktop app. Audio capture and local transcription run on your device, and no meeting bot joins your calls.

## Features

- Capture every meeting, turn it into a transcript and clear minutes, draft a follow-up email in one click, and ask questions across your past meetings.
- Import audio and video files for transcription.
- Transcribe on-device with Parakeet or Whisper models.
- Generate meeting minutes with five built-in or custom templates.
- Edit notes and transcripts, and enhance transcript text.
- Export meeting notes to Markdown, Word, or PDF, or print them.
- View events from connected Google or Microsoft calendars.
- Try the Beta AI Interpreter for incoming translation or subtitles-only sessions.

## Privacy

Recordings, transcripts, notes, and downloaded models are stored locally. Minomeet does not add a bot to your meeting. Optional cloud AI providers, calendar sync, model downloads, update checks, and configured webhooks make network requests when you use those features.

## Download Minomeet

Get the current installers from the [Minomeet download page](https://www.minomeet.in/download/) or the [latest GitHub release](https://github.com/shareefmx/Minomeet/releases/latest). The download page follows the latest release, so installer names and availability can change between versions.

| Platform | Installer |
|---|---|
| macOS, Apple Silicon | `aarch64` DMG |
| macOS, Intel | `x64` DMG |
| Windows, x64 | MSI or setup EXE |
| Linux, x64 | Debian/Ubuntu `.deb` or AppImage |

Before installing, download `SHA256SUMS.txt` from the release and verify the installer against its checksum. Continue with an installer only when it came from the official Minomeet release and its checksum matches.

### macOS: approve the first launch

Minomeet is ad-hoc signed, but it is **not notarized by Apple**. Gatekeeper may ask for a one-time approval.

1. Choose the DMG for your Mac (`aarch64` for Apple Silicon or `x64` for Intel), verify its checksum, open it, and drag Minomeet into Applications.
2. Try to open Minomeet. If macOS says it cannot verify the app, click **Done**. Open **System Settings → Privacy & Security**, scroll to **Security**, and select **Open Anyway** next to Minomeet. Confirm **Open** in the next dialog. You may be asked for your Mac password.
3. If macOS instead reports that the app is “damaged,” open Terminal and run:

   ```sh
   xattr -dr com.apple.quarantine /Applications/Minomeet.app
   ```

   Then Control-click Minomeet in Applications, choose **Open**, and confirm. Use this only for a checksum-verified download from the official release. The command affects Minomeet only; it does not disable Gatekeeper or change other apps. See Apple's [first-launch instructions](https://support.apple.com/en-us/102445).

### Windows: SmartScreen prompt

Open the x64 MSI or setup EXE and follow the installer. The installers are currently unsigned, so Windows SmartScreen may show a warning. Choose **More info → Run anyway** only after verifying the download and only if you trust it. See [Microsoft's SmartScreen guidance](https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation).

### Linux

On Debian or Ubuntu, verify the `.deb` checksum, then install it with your software installer or run this command from the folder containing the downloaded package:

```sh
sudo apt install ./Minomeet_*.deb
```

For the AppImage, verify its checksum, make it executable in your file manager, and open it. Or use Terminal:

```sh
chmod +x ./Minomeet_*.AppImage
./Minomeet_*.AppImage
```

## First run

1. Install and open Minomeet.
2. Follow the setup steps and download the local transcription model you want to use.
3. Start a recording or import an existing audio or video file.
4. Connect a calendar from Settings if you want to see upcoming events.

## Clone and run from GitHub

### Prerequisites

- Git
- Node.js 20
- pnpm 12.21.0
- Rust (the manifests declare Rust 1.77 as the minimum; CI currently builds with Rust 1.99.1)
- The native build tools and libraries required by Tauri for your operating system. See the [Tauri v2 prerequisites](https://v2.tauri.app/start/prerequisites/).

On macOS, install Xcode Command Line Tools. Windows development needs the Visual Studio C++ build tools. Linux needs the system packages listed in Tauri's prerequisites.

### Clone, install, and launch

```sh
git clone https://github.com/shareefmx/Minomeet.git
cd Minomeet/frontend
npm install --global pnpm@12.21.0
pnpm install --frozen-lockfile
pnpm tauri:dev
```

`pnpm tauri:dev` starts the desktop app and its development frontend. To run the frontend in a browser instead, use `pnpm dev`; native desktop features require the Tauri app.

### Optional calendar configuration

Calendar sign-in is optional. A custom build can configure Google and Microsoft OAuth client IDs with `MINOMEET_GOOGLE_CLIENT_ID` and `MINOMEET_MICROSOFT_CLIENT_ID`. See the [environment examples](frontend/src-tauri/.env.example) and [build guide](docs/07-build-release-ci.md) for setup details. Installed release builds do not require you to configure these values.

Keep local `.env` files, API keys, OAuth secrets, signing keys, and other credentials out of Git. The repository ignores local `.env` files; use the tracked `.env.example` files as references and never put real credentials in an example file.

### Useful development commands

Run these from `frontend/`:

```sh
pnpm tauri:dev       # Run the desktop app in development
pnpm test            # Run frontend tests (requires Bun)
pnpm tauri:build     # Build a Tauri app for the current machine
```

Platform release packaging also needs the target platform's sidecar binaries and native dependencies. Follow the [build, release, and CI guide](docs/07-build-release-ci.md) for production builds and signing details.

## Project documentation

- [Documentation index](docs/README.md) and [product overview](docs/01-overview.md)
- [System architecture](docs/03-system-architecture.md), [data and storage](docs/04-data-and-storage.md), and [security and privacy](docs/08-security-privacy.md)
- [Tauri commands and events](docs/05-tauri-commands-and-events.md) and [frontend guide](docs/06-frontend.md)
- [Build, release, and CI](docs/07-build-release-ci.md), [testing](docs/09-testing.md), and [dependencies and licenses](docs/10-dependencies-and-licenses.md)
- [Feature guides](docs/features/) and [known issues](docs/11-known-issues-and-limitations.md)
- [macOS signing and distribution report](docs/MACOS_SIGNING_AND_DISTRIBUTION_REPORT.md)

## Contributing and license

Found a problem or have an idea? Open an [issue](https://github.com/shareefmx/Minomeet/issues). Minomeet is licensed under the MIT License; see [LICENSE](LICENSE).

---

## Support Minomeet

If Minomeet is useful to you, you can support its continued development:

<p align="center">
  <a href="https://github.com/sponsors/shareefmx"><img src="https://img.shields.io/badge/GitHub-Sponsor-ea4aaa?style=for-the-badge&logo=githubsponsors&logoColor=white" alt="Sponsor Minomeet on GitHub" /></a>
  &nbsp;
  <a href="https://buymeacoffee.com/shareefmx"><img src="https://img.shields.io/badge/Buy_Me_a_Coffee-Support-FFDD00?style=for-the-badge&logo=buymeacoffee&logoColor=black" alt="Buy Me a Coffee" /></a>
</p>

Created by [@shareefmx](https://github.com/shareefmx).
