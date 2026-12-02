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
| PKG-07 | Simulated Safari download and launch | Quarantined app starts or presents an approval dialog; scoped quarantine removal preserves signature | Applied Safari quarantine to the DMG and extracted app. `spctl` rejected the ad-hoc, unnotarized app as expected, but Launch Services started it on this Mac and the Welcome wizard appeared without a warning. Broad `xattr -cr` failed with `Operation not permitted` on protected signature attributes; `xattr -dr com.apple.quarantine` succeeded and the copy launched again. | PASS | P2 clean-machine caveat | `scripts/test-macos-download-quarantine.sh`; `hdiutil verify`; `codesign`; `spctl`; CUA screenshot/AX showed Welcome wizard |
| PKG-08 | Gatekeeper on a genuinely clean Mac/account | Observe first-time approval behavior on an unapproved system | Not tested: the test Mac may retain a prior Gatekeeper approval; `spctl` rejection is verified, but the first-use dialog needs a clean Mac/account. | BLOCKED | P2 | Requires second Mac or clean macOS account |
| SEC-01 | Check app bundle for embedded Google OAuth client secret | No client secret in a desktop app bundle | Built bundle scan found no configured secret; build script no longer embeds it and requests use the PKCE public-client flow | PASS | P1 security issue fixed | Local bundle string scan; Rust tests `google_desktop_token_requests_use_pkce_without_a_client_secret` and `google_desktop_client_secret_is_not_compiled_from_dotenv` |
| CFG-01 | Compare Google OAuth client ID and scopes to Cloud Console | Runtime client and requested scopes match verified console configuration | Console access/verified-scope list was unavailable in this session | BLOCKED | P2 | Google Cloud Console was not connected; compare the configured desktop client ID and calendar scopes before enabling real sign-in |
| TST-01 | Frontend unit suite | Three consecutive runs pass | 461 passed, 0 failed, 2,692 assertions on each of three runs | PASS | — | `pnpm --dir frontend test` (3 runs) |
| TST-02 | Rust library unit suite | All tests pass | 495 passed, 0 failed, 2 ignored | PASS | — | `cargo test --locked --manifest-path frontend/src-tauri/Cargo.toml --lib --quiet` |
| TST-03 | TypeScript check | No type errors | Exit 0 | PASS | — | `pnpm --dir frontend exec tsc --noEmit` |
| TST-04 | Clippy | No build-stopping lint errors | Exit 0; existing warnings remain | PASS | P2 cleanup | `cargo clippy --locked --manifest-path frontend/src-tauri/Cargo.toml --lib --quiet` |
| TST-05 | ESLint | Lint completes | Could not run: ESLint is not installed; `next lint` exits 1 | BLOCKED | P2 tooling gap | `pnpm --dir frontend lint` |
| TST-06 | Production JavaScript dependency audit | No high or critical advisories | Exit 0 at high threshold; 9 advisories total (7 moderate, 2 low) | PASS | P2 dependency follow-up | `pnpm --dir frontend audit --prod --audit-level high` |
| TST-07 | Rust dependency audit | No unresolved P0/P1 issue on reachable code paths | `cargo audit` exits 1 with 31 package/version findings across 23 advisory IDs. ZIP findings include Tauri updater's Windows install path, which calls `ZipArchive::extract`; the updater verifies the Minisign signature before install. Minomeet's separate FFmpeg reader reads only the matching binary entry. `quick-xml` findings concern `NsReader`, not directly called by app code. Other transitive findings include rustls, SQLite, RSA, and OpenSSL and need dependency-level follow-up. | FAIL | P2 follow-up | `cargo audit --json`; `cargo tree -i rustls`; `cargo tree -i zip@4.6.1 --target all`; updater source verifies at `download` before `install` |
| E2E-01 | Open the exact built artifact into first-run wizard | Wizard page 1 appears and app exits cleanly | Installed the locally built `0.1.26` app at `/Applications/Minomeet.app`, then launched it with a fresh profile. The process stayed running and CUA showed “Welcome to Minomeet.” The older `07:30` crash report records the reported DYLD failure (`/opt/homebrew/*/liblzma.5.dylib`); no newer Minomeet crash report appeared after installing the fixed build. | PASS | — | `codesign --verify --deep --strict`; `open -n`; `pgrep -x minomeet`; CUA accessibility tree/screenshot; `~/Library/Logs/DiagnosticReports/minomeet-2026-12-02-073030.ips` |
| E2E-02 | Setup wizard, model download controls, permissions, provider settings | Journey behaves as specified on a fresh profile | Not exercised on the built artifact | NOT TESTED | P2 | Requires clean isolated launch and model network access; no model downloads were started |
| E2E-03 | Record, import, notes, exports, follow-up email, search, interpreter | Core journeys complete with data integrity | Not exercised end to end in this release run | NOT TESTED | P2 | Requires interactive app and microphone/files/accounts; unit tests are not a substitute |
| E2E-04 | Google/Microsoft calendar sign-in | Sign-in completes and persists | BLOCKED without account consent and verified live OAuth configuration | BLOCKED | P2 | No real Google/Microsoft sign-in performed |
| E2E-05 | Reset real profile and verify empty state | Empty local app state with no saved meetings/models | Moved the former 3.18 GiB Application Support directory, Caches, and WebKit profile into private recovery folder `minomeet-reset-backup-20261202-final`. The fresh profile is 0.23 MiB with zero local model files; the app shows the first-run Welcome page. No matching Minomeet OS Keychain credential was found. | PASS | — | Directory move after graceful app quit; profile size/model scan; service/account lookup; first-run CUA snapshot |
| NF-01 | Outbound traffic during local record/transcribe/summary | No unexpected outbound hosts | No packet/process-level traffic capture was run | NOT TESTED | P2 | Requires live journey and network capture |
| NF-02 | Performance, 30-minute memory, accessibility, shell resize, fault injection | Targets and recovery behavior meet release criteria | Not measured | NOT TESTED | P2 | No measured cold start, memory, transcription RTF, keyboard/contrast, or fault-injection results |
| DIST-01 | Intel macOS and Windows build artifacts | CI produces valid release artifacts | Windows x64 build completed successfully and uploaded MSI (86.1 MB) and setup EXE (56.8 MB), each with an updater `.sig`; Intel macOS build remains in progress. | BLOCKED | P1 release acceptance gap | [Windows CI run 46799389442](https://github.com/shareefmx/Minomeet/actions/runs/46799389442); [Intel macOS run 46799389951](https://github.com/shareefmx/Minomeet/actions/runs/46799389951) |
| DIST-02 | GitHub release and website buttons | All buttons return real current-version files | Website code is deployed and HTTP 200; it remains dynamic and will show v0.1.26 after GitHub publishes it. Current GitHub release still predates this build. | BLOCKED | P1 distribution gap | `https://minomeet.in/download/`; live `main.js` includes release cache key v5; latest release not yet created |
| DIST-03 | Three clean-clone build/install/launch runs | Three fresh environments succeed | Not run | NOT TESTED | P2 | Would require repeated clean dependency/model setup |

## Counts and defects

- PASS: 15
- BLOCKED: 6
- NOT TESTED: 5
- FAIL: 1
- Confirmed P1: the Homebrew-linked `liblzma.5.dylib` launch crash is fixed by static XZ linking, with a bundle dependency check in local packaging and macOS CI. The Google OAuth client-secret embedding issue is removed and has regression tests.
- Open P1 acceptance gaps: Intel macOS CI and a published v0.1.26 release with working download URLs have not yet been verified.
- Known P2 gaps: ESLint is not installed; `cargo audit` reports 31 package/version findings across 23 advisory IDs, including transitive TLS/SQLite findings and archive-parser findings that require dependency-level review. The JavaScript audit reports seven moderate and two low advisories. Interactive feature, privacy, performance, accessibility, and failure-recovery testing remains incomplete.

## Verdict

**NO-GO for public release until the release workflow produces Intel macOS and Windows installers and the GitHub release and live download links are checked.** The repaired Apple Silicon DMG builds locally, has no non-system dynamic library references, and opens to the first-run Welcome page on this Mac. A genuinely clean Mac Gatekeeper decision remains unverified.

macOS distribution remains ad-hoc signed and **not notarized by Apple**. Gatekeeper can require the per-app **System Settings → Privacy & Security → Open Anyway** approval. If macOS shows a damaged warning, the website and README document the app-scoped quarantine-clear and right-click Open steps.
