# 01. Overview

## What the source implements

Minomeet AI is a Tauri v2 desktop app with a Next.js/React frontend, Rust native services, and a SQLite database. The frontend is built to a static output directory and loaded into a Tauri webview. Audio capture and speech recognition are native Rust responsibilities. The app can use local speech and summary models, configured AI APIs, calendar providers, and optional action-item webhooks.

The repository contains no product persona or user research document. Intended audiences beyond people who record, review, and summarize meetings are **Not verified**.

## User-facing areas

- First-run setup, provider selection, model downloads, and permission checks.
- Recording microphone audio, system audio, or a mixed source; pausing, resuming, and live transcription.
- Importing audio or video files for transcription.
- Managing Whisper, Parakeet, and built-in summary models.
- Editing notes and transcripts, generating structured meeting minutes (MOM), and asking questions over meetings.
- Exporting meeting material and drafting follow-up email.
- Connecting Google or Microsoft calendars; running an AI interpreter (marked Beta in Settings).
- Storage inspection, backup JSON export/import, update notices, and notifications.

## Stack and declared versions

| Area | Evidence in this checkout |
|---|---|
| Desktop shell | Tauri 2; Tauri configuration is 2.6.2 in Cargo.toml and the lockfile resolves 2.11.1 in the measured `cargo tree --locked --depth 1` output. |
| Native code | Rust 2021 workspace; declared minimum Rust version 1.77. |
| UI | Next.js 15.5.29, React 18 declared `^18.2.0` / resolved 18.3.1, TypeScript declared `^5.7.2` / resolved 5.9.3, Tailwind declared `^3.4.1` / resolved 3.4.19. |
| Storage | SQLite through sqlx 0.8; Tauri Store JSON for recording preferences; browser localStorage for frontend settings and fallback state. |
| Speech | whisper-rs 0.13.2, ONNX Runtime ort 2.0.0-rc.10, Silero VAD dependency, and audio capture through CPAL plus platform-specific modules. |
| Summary inference | Built-in GGUF model managed in Rust and a separate llama-helper executable; cloud and local-compatible providers are also selectable. |
| Media | FFmpeg sidecar for media extraction and conversion; Symphonia is also a direct Rust dependency for audio decoding. |

Manifest versions are declarations. Resolved crate versions can differ; see `cargo tree` notes in [dependencies](10-dependencies-and-licenses.md).

## Operating systems and hardware

Tauri bundle targets include macOS app/DMG, Windows MSI/NSIS, and Linux DEB/AppImage. Release workflow matrices build Apple Silicon macOS, Windows x64, and Linux x64. Linux Tauri packages declare Vulkan and PulseAudio dependencies; target-specific Rust dependencies include CoreAudio/macOS, Windows, and PulseAudio/Linux code.

These are build declarations, not proof of runtime support. No platform build or runtime session was verified during this documentation pass. The minimum CPU, RAM, and GPU requirements are **Not verified**: model metadata includes per-model hints, but the source does not declare one universal minimum. Larger local models require more storage and memory.

## Repository variants

A sibling repository named `minomeet-website` identifies itself as the Minomeet AI static marketing and download website and was inspected read-only. Its source-derived documentation is in [web companion](web-companion/README.md). The desktop frontend contains web-mode API fallback code, but no `frontend/src/app/api` handlers were found in this checkout; whether those paths target the website or another service is Not verified.
