# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.34] - 2026-12-14

### Added
- Live recording now shows timestamped partial-word previews in their audio-time position, then replaces each preview in place with its finalized sentence.
- Transcription tests now replay paced synthesized speech through the live segmentation and worker path, checking final-segment count, timing, and word error rate against single-pass transcription.

### Improved
- Whisper and Parakeet inference runs on Tokio's blocking pool so CPU-heavy decoding does not stall asynchronous audio and UI-related tasks.
- Live audio segmentation keeps partial previews bounded while preserving the complete audio window for final transcription; bounded queues drop stale partial work under pressure while retaining final work.

### Fixed
- Stopping a recording no longer loses final transcript segments while the recording manager is shutting down. Final segments persist through a shared session handle and merge by segment ID or nonzero sequence ID.
- Out-of-order partial results cannot replace newer previews or reopen finalized sentences, and transcript rows remain ordered by audio time.
- Google Calendar token exchange and refresh requests include the configured Google Desktop client's generated secret when present, while retaining PKCE and OAuth state validation.
- Release preflight verifies the Google Desktop client ID and secret are configured before building, preventing a secret-requiring OAuth client from shipping without its matching value.
- Updated the pinned LGPL FFmpeg 8.1.4 archives for Windows and Linux after the previous upstream assets were removed.

## [0.1.33] - 2026-12-13

### Fixed
- Live transcript previews now remain on the newest in-progress segment when parallel transcription responses finish out of order. Late partial updates cannot overwrite newer words or reopen a finalized sentence.
- Google Calendar sign-in now follows the public Desktop OAuth client flow: the native app uses its client ID with PKCE and no longer requires or embeds a client secret.

### Improved
- Recording shows a timestamped live draft as partial words arrive, then replaces that draft with the finalized sentence for the same segment.

## [0.1.32] - 2026-12-12

### Fixed
- Restored Google Desktop OAuth client-secret configuration from local `.env` and GitHub Actions; Google code exchange and refresh requests now send the matching client secret while retaining PKCE and OAuth state validation.
- Release preflight now requires the Google Desktop client ID and matching client secret, preventing a release build that cannot complete Google Calendar sign-in.

## [0.1.31] - 2026-12-11

### Added
- **OpenSSF Silver Reporting & Issue Tracking:** Added documentation issue template (`.github/ISSUE_TEMPLATE/documentation_issue.yml`), GitHub triage/security labels (`security`, `confirmed`, `needs-triage`, `regression`), [SECURITY_ACKNOWLEDGMENTS.md](docs/SECURITY_ACKNOWLEDGMENTS.md), and the 14-step [Vulnerability Response Process](docs/VULNERABILITY_RESPONSE.md).
- **Upgrade & Migration Safety (`database/manager.rs`):** Added automatic atomic pre-migration SQLite snapshots (`meeting_minutes.sqlite.pre-upgrade-*.bak`, capped at the 3 newest backups) whenever pending schema migrations are detected, plus `PRAGMA quick_check(1)` validation and hardened `ALTER TABLE` error handling.
- **In-App Signed Updater UI & Recovery (`AboutModal.tsx`, `updateService.ts`):** Added release notes preview, streaming download progress reporting, cryptographic Minisign verification error classification, manual installer fallback guidance across Windows/macOS/Linux (`.deb` and `.AppImage`), and platform upgrade checks (`UPGRADE.md`, `VERSION_SUPPORT.md`).
- **Automated Upgrade Tests:** Added Rust integration tests (`tests/upgrade_migration.rs`) covering legacy schema/config upgrades, WAL corruption recovery, idempotent restarts, and fresh installs, plus frontend updater/backup preservation tests (`tests/lib/upgrade-service.test.ts`).
- **Cross-platform installation:** Added official CLI installation and verification guidance for macOS, Windows, and Linux, with equivalent download sources and platform-specific safe installation steps.
- **Product walkthrough:** Added the five application walkthrough GIFs and the requested YouTube demo link to the README.

### Changed
- Reorganized README badges and platform/security guidance; documented platform-signing limits and safe response to operating-system malware or integrity warnings.
- Hardened release publication to require its integrity evidence and aligned the GitHub provenance bundle filename with the website installers.

### Security
- Enhanced update failure handling so signature verification and corrupted archive errors fail closed cleanly without bypassing Minisign verification.
- Google desktop OAuth builds use the public-client PKCE flow without injecting or embedding a client secret.
- **One-time updater-key migration:** v0.1.31 uses the new Tauri updater public key (`4A2116F4E71DB7E9`). Existing installs through v0.1.30 cannot verify an in-app update signed by the new key, so install v0.1.31 manually once from the official release and verify the package against `SHA256SUMS.txt`. Install over the existing application without uninstalling or deleting app data; after v0.1.31 is installed, future in-app updates use the new key normally.

## [0.1.30] - 2026-12-03

### Added
- Added Linux x64 Debian and AppImage release installers, signed AppImage updates, checksums, and Linux install instructions.

### Fixed
- Corrected Google Calendar authorization to request only the approved identity and read-only calendar scopes.
- Fixed onboarding hydration and progress-state errors, plus safe cleanup of Tauri event listeners.
- Fixed Linux release builds to use consistent target paths, preserve Vulkan SDK settings, and upload both installer formats.

## [0.1.29] - 2026-12-02

### Added
- Added a clean application reset section (**Reset Application, Cache & Installed Models**) at the end of **Settings → General**, with confirmation modal and optional raw recordings toggle, wiping local caches, SQLite history, connected accounts, saved keys, and all installed AI/speech models before restarting cleanly into Setup Page 1.

### Fixed
- Root startup check now verifies backend onboarding status cleanly in Tauri rather than trusting stale `localStorage` entries alone, ensuring wiped/reset states always launch from Setup Page 1.
- Fixed Onboarding Setup flow bugs: restored persisted `selected_mode` (`local` vs `api`), fixed platform step counts (`3` steps on Windows/Linux vs `4` on macOS), hid the floating summary model pill in API mode, resolved recommended local summary model before initiating download on <14 GB systems, cancelled stray local model downloads when switching to API mode, preserved download cancel state across Back/Continue navigation, wired real `Testing...` loading state + key-edit invalidation in `AIProviderConnector`, and aligned transcription download size labels cleanly.

## [0.1.28] - 2026-12-02

### Fixed
- Restored `MINOMEET_GOOGLE_CLIENT_SECRET` embedding in `build.rs` and release workflows and included `client_secret` in Google OAuth token exchange and token refresh requests when configured, resolving `invalid_request: client_secret is missing.` when connecting Google Calendar.

## [0.1.27] - 2026-12-02

### Changed
- Removed remaining paid Apple Developer certificate import steps and Keychain identity auto-probing from CI workflows and `scripts/sign-dev.sh`; macOS development and release builds now use free ad-hoc signing (`-`) exclusively by default.
- Cleaned legacy license-key environment references from GitHub Actions build workflows and updated CI documentation.

### Security
- Hardened `scripts/check-dylibs.sh` and its regression test suite to verify `LC_RPATH` portability, bundle-local `@rpath`/`@loader_path`/`@executable_path` resolution, and per-binary target CPU architecture (`arm64` / `x86_64`) across every Mach-O inside `Minomeet.app`.

## [0.1.26] - 2026-12-02

### Fixed
- Fixed a macOS launch crash caused by a Homebrew-linked `liblzma.5.dylib`; XZ support now links liblzma statically, and release CI rejects machine-local dylib references.
- Added a portable-dependency regression test for the macOS app bundle and sidecars.

### Security
- Google desktop calendar sign-in uses its PKCE public-client flow; the app no longer embeds a Google OAuth client secret.
- macOS builds remain ad-hoc signed and are **not notarized by Apple**. Gatekeeper may require manual per-app approval.

## [0.1.25] - 2026-12-01

### Added
- Ad-hoc signed macOS app bundles and DMGs for Apple Silicon and Intel, with per-architecture checksums.
- macOS first-launch instructions and a verified, per-app quarantine-removal fallback for the unsigned distribution.

### Fixed
- Fixed the macOS app bundle seal by configuring Tauri to sign the full bundle with the ad-hoc identity; sign and verify FFmpeg and llama-helper before bundling.

### Security
- macOS releases are not signed with an Apple Developer ID and are not notarized by Apple. Gatekeeper may require a one-time, per-app user approval.
- Windows installers remain unsigned and may trigger SmartScreen.

## [0.1.23] - 2026-11-24

### Added
- Meetings and calendar integration supporting Google Calendar and Microsoft Outlook / Office 365 with day navigation, week strip, and local SQLite event caching.
- One-click "Join" and "Record & Join" action buttons with join URL allowlist validation.
- Multi-account switcher and account sign-out workflows in Settings > Meetings tab.
- Encrypted file-based default token store with zero-popup migration and auto-recovery on startup.
- Dynamic loopback redirect listener with PKCE OAuth 2.0 authentication.
- Redesigned 4-page setup wizard with choice between Built-in Local AI Model (Metal GPU / CPU) and Cloud API Keys (Gemini, Claude, OpenAI, Groq, Ollama).
- Resumable model downloads with real-time download progress, pause/resume, and speed indicators.
- Automatic non-blocking "New version available" startup notice banner on Home screen with direct download and release notes links.
- Rate-limited 6-hour GitHub releases update check cache with offline-silent fallback.
- User preference for startup notifications toggleable in both About modal and Settings > General & Storage.
- "Skip this version" and "Remind me later" controls with persistent preference storage.
- Direct navigation to Settings → AI Models section from any model change button across the application.
- Real-time download card for Built-in AI model when not installed.

### Changed
- Standardized on 0.1.23 as single source of truth across tauri.conf.json, frontend/package.json, and Cargo.toml.
- Replaced hard-coded version strings with dynamic runtime version hook (useAppVersion) and build commit tags.
- Centralized GitHub repository coordinates to shareefmx/Minomeet.
- Replaced hard-coded sidebar version labels with dynamic runtime version display.
- Elevated Start Recording and Import Recording actions above search for rapid capture access.
- Responsive automatic sidebar collapse behavior tailored for compact window viewports.

### Fixed
- Fixed calendar session expiration loop with resilient refresh, store error handling, and proactive token renewal.
- Fixed startup hangs, silenced compiler warnings, and hardened calendar session recovery.
- Fixed repeated macOS keychain authorization prompts with in-memory caching and non-blocking recovery.
- Fixed AI model readiness detection across Home, Notes MOM generation, Chatbot, and Follow-up email drafts.
- Fixed background transcription model download pause/resume state synchronization.

### Security
- Replaced plaintext credential caching with encrypted file-based token storage and macOS Keychain backend.
- Enforced strict join URL allowlist validation (Google Meet, Zoom, Microsoft Teams, Webex) before opening system browser.
- Secured external links with strict HTTPS validation restricted to github.com.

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
