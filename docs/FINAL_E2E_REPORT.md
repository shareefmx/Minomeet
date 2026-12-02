# Final release QA report — Minomeet 0.1.26

## Environment

- macOS 27.0.1, Apple Silicon (Apple M5); local target `aarch64-apple-darwin`.
- Source commit under test: `015d7a3` (`fix: make macOS release bundle portable`), branch `release-final/2026-12-02`.
- App version: `0.1.26` in `tauri.conf.json`, `package.json`, `Cargo.toml`, and the built app's `Info.plist`.
- Built app: `target/aarch64-apple-darwin/release/bundle/macos/Minomeet.app` (75 MB).
- Built DMG: `target/aarch64-apple-darwin/release/bundle/dmg/Minomeet_0.1.26_aarch64.dmg` (33 MB); SHA-256 `f54bf7f88730b1e175578f8c9e431b1dda58c60e8beafc0132ef6c2409dce583`.
- The local user's app profile and saved meeting were preserved. A backup exists; no real-profile reset was performed during this QA run.

## Results

| ID | Area / scenario | Expected | Actual | Status | Severity | Evidence |
|---|---|---|---|---|---|---|
| PKG-01 | Build Apple Silicon release and compare versions | Build succeeds; all version sources agree | Build succeeded; all report `0.1.26` | PASS | P1 crash fix verified | `scripts/build-macos-release.sh aarch64-apple-darwin`; `Info.plist`; `node scripts/verify-release.mjs v0.1.26` |
| PKG-02 | Inspect app, ffmpeg, and llama-helper dylibs | No non-system/Homebrew paths | Three Mach-O files inspected; no dependency outside `/System`, `/usr/lib`, `@executable_path`, or `@rpath` | PASS | P1 crash fix verified | `scripts/check-dylibs.sh target/aarch64-apple-darwin/release/bundle/macos/Minomeet.app`; `otool -L`; `scripts/test-check-dylibs.sh` |
| PKG-03 | Trace liblzma source | Identify the dynamic dependency | `cargo tree` traced `minomeet -> xz2 -> lzma-sys`; `xz2` now enables `static`, and ZIP defaults no longer pull in XZ | PASS | P1 fixed | `cargo tree --manifest-path frontend/src-tauri/Cargo.toml -i xz2 --locked`; `... -i lzma-sys --locked` |
| PKG-04 | Verify app signature | Strict bundle verification succeeds | `codesign --verify --deep --strict --verbose=2` reports valid on disk and satisfies designated requirement | PASS | P1 fixed | `codesign --verify --deep --strict --verbose=2 <Minomeet.app>` |
| PKG-05 | Verify sidecar signatures | Both sidecars are signed | ffmpeg and llama-helper each verify; both report `Signature=adhoc` | PASS | — | `codesign --verify --strict`; `codesign -dv --verbose=2` |
| PKG-06 | Validate DMG | Disk image is valid and reproducible by checksum | `hdiutil verify` returned valid; local SHA-256 recorded above | PASS | — | `scripts/build-macos-release.sh`; `hdiutil verify`; `shasum -a 256 <DMG>` |
| PKG-07 | Quarantine/Gatekeeper behavior | Downloaded app shows documented approval path; clearing quarantine permits local assessment | Safari-style quarantine was applied to copied DMG and extracted app. Signature remained valid. `spctl` rejected the ad-hoc, unnotarized app as expected; `xattr -cr` removed quarantine. The copy was not launched because the installed app was already running under the same single-instance identity. | BLOCKED | P2 validation gap | Quarantine simulation (`xattr`, `hdiutil`, `codesign`, `spctl`); existing process prevented isolated launch |
| SEC-01 | Check app bundle for embedded Google OAuth client secret | No client secret in a desktop app bundle | Built bundle scan found no configured secret; build script no longer embeds it and requests use the PKCE public-client flow | PASS | P1 security issue fixed | Local bundle string scan; Rust tests `google_desktop_token_requests_use_pkce_without_a_client_secret` and `google_desktop_client_secret_is_not_compiled_from_dotenv` |
| CFG-01 | Compare Google OAuth client ID and scopes to Cloud Console | Runtime client and requested scopes match verified console configuration | Console access/verified-scope list was unavailable in this session | BLOCKED | P2 | Google Cloud Console was not connected; compare the configured desktop client ID and calendar scopes before enabling real sign-in |
| TST-01 | Frontend unit suite | All tests pass | 461 passed, 0 failed, 2,692 assertions | PASS | — | `pnpm --dir frontend test` |
| TST-02 | Rust library unit suite | All tests pass | 495 passed, 0 failed, 2 ignored | PASS | — | `cargo test --locked --manifest-path frontend/src-tauri/Cargo.toml --lib --quiet` |
| TST-03 | TypeScript check | No type errors | Exit 0 | PASS | — | `pnpm --dir frontend exec tsc --noEmit` |
| TST-04 | Clippy | No build-stopping lint errors | Exit 0; existing warnings remain | PASS | P2 cleanup | `cargo clippy --locked --manifest-path frontend/src-tauri/Cargo.toml --lib --quiet` |
| TST-05 | ESLint | Lint completes | Could not run: ESLint is not installed; `next lint` exits 1 | BLOCKED | P2 tooling gap | `pnpm --dir frontend lint` |
| TST-06 | Production JavaScript dependency audit | No high or critical advisories | Exit 0 at high threshold; 9 advisories total (7 moderate, 2 low) | PASS | P2 dependency follow-up | `pnpm --dir frontend audit --prod --audit-level high` |
| TST-07 | Rust dependency audit | No known vulnerable crate versions | Tool unavailable on this machine | BLOCKED | P2 tooling gap | `cargo-audit` not installed |
| E2E-01 | Open the exact built artifact into first-run wizard | Wizard page 1 appears and app exits cleanly | Not run: the installed app is already active with the same single-instance ID; no process was killed and no real profile was cleared | BLOCKED | P1 release acceptance gap | Process list showed existing `minomeet`; `scripts/test-macos-download-quarantine.sh` intentionally declined launch |
| E2E-02 | Setup wizard, model download controls, permissions, provider settings | Journey behaves as specified on a fresh profile | Not exercised on the built artifact | NOT TESTED | P2 | Requires clean isolated launch and model network access; no model downloads were started |
| E2E-03 | Record, import, notes, exports, follow-up email, search, interpreter | Core journeys complete with data integrity | Not exercised end to end in this release run | NOT TESTED | P2 | Requires interactive app and microphone/files/accounts; unit tests are not a substitute |
| E2E-04 | Google/Microsoft calendar sign-in | Sign-in completes and persists | BLOCKED without account consent and verified live OAuth configuration | BLOCKED | P2 | No real Google/Microsoft sign-in performed |
| E2E-05 | Reset real profile and verify empty state | Empty local app state with no saved meetings/models | Not performed; real profile and its data were preserved | NOT TESTED | P2 | Existing profile backup retained; no confirmed clean-profile run |
| NF-01 | Outbound traffic during local record/transcribe/summary | No unexpected outbound hosts | No packet/process-level traffic capture was run | NOT TESTED | P2 | Requires live journey and network capture |
| NF-02 | Performance, 30-minute memory, accessibility, shell resize, fault injection | Targets and recovery behavior meet release criteria | Not measured | NOT TESTED | P2 | No measured cold start, memory, transcription RTF, keyboard/contrast, or fault-injection results |
| DIST-01 | Intel macOS and Windows build artifacts | CI produces valid release artifacts | Not built from this branch yet; requires merged release workflow | BLOCKED | P1 release acceptance gap | GitHub Actions release run pending PR merge |
| DIST-02 | GitHub release and website buttons | All buttons return real current-version files | Website code is deployed and HTTP 200; it remains dynamic and will show v0.1.26 after GitHub publishes it. Current GitHub release still predates this build. | BLOCKED | P1 distribution gap | `https://minomeet.in/download/`; live `main.js` includes release cache key v5; latest release not yet created |
| DIST-03 | Three clean-clone build/install/launch runs | Three fresh environments succeed | Not run | NOT TESTED | P2 | Would require repeated clean dependency/model setup |

## Counts and defects

- PASS: 12
- BLOCKED: 8
- NOT TESTED: 6
- Confirmed P1: the Homebrew-linked `liblzma.5.dylib` launch crash is fixed by static XZ linking, with a bundle dependency check in local packaging and macOS CI. The Google OAuth client-secret embedding issue is removed and has regression tests.
- Open P1 acceptance gaps: launch of this exact artifact, Intel/Windows CI artifacts, and a published v0.1.26 release with working download URLs have not yet been verified.
- Known P2 gaps: ESLint and `cargo-audit` are unavailable; the JS audit reports seven moderate and two low advisories; interactive feature, privacy, performance, accessibility, and failure-recovery testing remains incomplete.

## Verdict

**NO-GO for public release until the release workflow produces Intel macOS and Windows installers, the GitHub release and live download links are checked, and the built Apple Silicon app is launched from a clean isolated profile.** The repaired Apple Silicon DMG builds locally and has no non-system dynamic library references, but its first-run GUI was not observed in this pass.

macOS distribution remains ad-hoc signed and **not notarized by Apple**. Gatekeeper can require the per-app **System Settings → Privacy & Security → Open Anyway** approval. If macOS shows a damaged warning, the website and README document the app-scoped quarantine-clear and right-click Open steps.
