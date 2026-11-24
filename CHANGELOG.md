# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.21] - 2026-11-23

### Added
- GitHub-connected update checker in About modal with real-time semver validation, rate limit handling, and 6-hour caching.
- Offline changelog viewer bundled from build-time markdown with expandable previous versions history.
- System diagnostics card with sanitized runtime specs, GPU detection, and one-click bug report copy.
- Collapsible "How to use Minomeet" quickstart guide directly inside the About modal.
- Configurable "Check for updates automatically" setting with offline-by-default behavior.

### Changed
- Refactored version resolution to runtime Tauri API, eliminating all hard-coded version strings across the desktop UI.
- Centralized all GitHub repository coordinates and derived URLs into `src/config/app.ts`.
- Updated Onboarding Step 1 hero with refined copy, tagline, and 4 detailed feature capability rows.
- Rebuilt Step 3 success indicator with brand primary blue badge and white checkmark.

### Fixed
- Fixed AI model readiness detection across Home, Notes MOM generation, Chatbot, and Follow-up email drafts.
- Added "No Built-in AI Model Installed" download card in Settings → AI Models with real-time download progress.
- Fixed API key and cloud provider synchronization between onboarding and backend settings storage.

## [0.1.20] - 2026-11-22

### Added
- Encrypted file-based default token store with zero-popup migration.
- Auto-recovery of account status on startup when valid tokens exist in store.

### Changed
- Enforced `http://localhost` dynamic loopback redirect URI for Microsoft OAuth.
- Added Microsoft single-tenant configuration support with raw AADSTS error preservation.

### Fixed
- Eliminated repeated macOS keychain access prompts with in-memory token caching and non-blocking recovery.
- Eliminated session expired loops with proactive token renewal and resilient refresh error handling.
- Fixed startup hangs, silenced compiler warnings, and hardened calendar session recovery.

## [0.1.19] - 2026-11-22

### Added
- Calendar events fetching and normalization for Google Calendar and Microsoft Outlook.
- Full Meetings screen implementation with day navigation, week strip, and grouped event list.
- One-click "Join" and "Record & Join" action buttons with join URL allowlist validation.
- Multi-account switcher and account sign-out workflows in Settings > Meetings tab.

### Fixed
- Fixed 401 retry handling and added local SQLite event caching with automatic deduplication.

## [0.1.18] - 2026-11-22

### Added
- Meetings screen and dedicated sidebar navigation entry.
- OAuth 2.0 PKCE authentication flow executing in system browser backend with loopback listener.
- Keychain-backed secure storage for calendar access and refresh tokens.
- Calendar connection modal with Google and Microsoft provider selection.

## [0.1.17] - 2026-11-18

### Added
- Action Items webhook synchronization.
- Meeting Insights dynamics card in meeting review.
- Sidebar filter presets and tag-based search.

## [0.1.16] - 2026-11-15

### Added
- Global hotkeys for instant recording start and stop.

## [0.1.15] - 2026-11-13

### Added
- Application About modal with project credits and runtime architecture overview.

## [0.1.14] - 2026-11-10

### Added
- FollowUpEmailModal with email client launcher and tone selector.

## [0.1.13] - 2026-11-07

### Added
- Support for custom OpenAI-compatible server URLs (vLLM, LM Studio, Together AI).

## [0.1.12] - 2026-11-04

### Added
- Default MOM templates for Standup, Client Sync, Executive Review, and Brainstorm.

## [0.1.11] - 2026-10-31

### Added
- One-click copy to clipboard for executive summaries and transcripts.

## [0.1.10] - 2026-10-27

### Added
- Real-time auto-scroll with user scroll lock and catch-up button.

## [0.1.9] - 2026-10-23

### Added
- Permission warning banner and macOS security prompts for microphone and screen recording.

## [0.1.8] - 2026-10-19

### Added
- SQLite transcript segments table with timestamps and speaker tags.

## [0.1.7] - 2026-10-15

### Added
- Audio pipeline dispatchers connecting system tap to transcription engine.

## [0.1.6] - 2026-10-12

### Changed
- Optimized batch transcription inference latency on Apple Silicon with Metal.

## [0.1.5] - 2026-10-10

### Added
- NVIDIA CUDA and Intel/AMD Vulkan GPU compilation features.

## [0.1.4] - 2026-10-08

### Changed
- Circular ring buffer memory pooling to prevent GC jitter during long recordings.

## [0.1.3] - 2026-10-06

### Changed
- Thread priorities and lock-free ring buffers for system audio capture.

## [0.1.2] - 2026-10-04

### Added
- macOS screen and system audio permission check utility.

## [0.1.1] - 2026-10-02

### Added
- Linux installer and update manifest generators.

## [0.1.0] - 2026-09-29

### Added
- Initial Minomeet Desktop release with multi-source recording, Whisper transcription, and local SQLite storage.
