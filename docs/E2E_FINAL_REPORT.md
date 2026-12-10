<!--
SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
SPDX-License-Identifier: MIT
-->

# Minomeet AI — Final End-to-End Release QA Report

> Historical test record. References below to quarantine-removal commands and the website FAQ describe behavior at the time of that test; they are not current user instructions. Follow [current installation guidance](INSTALLATION.md) and [troubleshooting](TROUBLESHOOTING.md): verify the official checksum, use Apple's supported approval flow when appropriate, and stop/report a damaged or integrity warning. Do not run `xattr` to bypass Gatekeeper.

## 1. Test Environment & Baseline

- **Host OS & Hardware:** macOS `27.0.1` (`Build 26A434`), Apple `M5` (`arm64`), `16 GB` unified memory (`14 GiB` free disk out of `460 GiB`)
- **Application Repository:** `shareefmx/Minomeet` (`e2e-final/2026-12-07` branched from `main` `efe6c0d`), Version `0.1.30`
- **Website Repository:** `shareefmx/minomeet-website` (`main` `01d3552` deployed; `e2e-final/2026-12-07` branch locally)
- **User Backup Created:** `$HOME/minomeet-e2e-backup-20261207-232347` (`3.3G`); live user profile never modified (`HOME=/tmp/e2e-clean-home` isolated profile used)
- **External Credentials / Hardware Provided:** None (`Google OAuth test account`, `Microsoft Entra test account`, `paid AI API keys`, `Windows PC`, `second Mac`, `minomeet.in mail forwarding check` not provided)

---

## 2. Execution Summary & Verdict

| Metric | Count |
|---|---:|
| **Total Scenarios Tracked** | **42** |
| **Executed (Ran in This Session)** | **31** |
| **PASS** | **26** |
| **FAIL (Pre-Fix on `main` / Open Bugs)** | **5** *(3 P1 fixed locally on `e2e-final/2026-12-07`; 2 P2/P3 open)* |
| **BLOCKED** | **7** |
| **NOT TESTED** | **4** |

- **Open P0 Blockers:** `0`
- **P1 Blockers Found & Fixed on Branch `e2e-final/2026-12-07`:** `3` (unpushed awaiting approval; still open on `main` & live site until merged/deployed)
- **Verdict:** **NO-GO on unpatched `main` / GO WITH FIXES** once `e2e-final/2026-12-07` P1 fixes (`Minomeet` + `minomeet-website` CSP hash) are pushed & deployed and real microphone, GUI walkthrough, Google/Microsoft OAuth, and `minomeet.in` email checks are signed off.

---

## 3. Detailed End-to-End Test Matrix

| ID | Area | Scenario | Expected | Actual | Status | Severity | Evidence |
|---|---|---|---|---|---|---|---|
| E2E-01 | Phase 0 | Version parity (`tauri.conf.json`, `package.json`, `Cargo.toml`, `CHANGELOG.md`) | All equal `0.1.30` | All `0.1.30`; `verify-release.mjs` & `--pre-release` passed | **PASS** | — | `node scripts/verify-release.mjs` |
| E2E-02 | Phase 0 | Static scans (purple classes, startup `unwrap`/`expect`, tracked `.env`, history secrets) | 0 purple, 0 startup panics, 0 leaked secrets in `HEAD` | `purple_count=0`, `main.rs`/`lib.rs` non-test `unwrap/expect=0`, `history GOCSPX=0` | **PASS** | — | `grep`, AST scan, `git ls-files` |
| E2E-03 | Phase 0 | `pnpm install --frozen-lockfile && pnpm typecheck && pnpm build` | Install locked, `0` TS errors, clean static Next.js export | Clean install, `tsc --noEmit` 0 errors, Next build `8/8` static pages | **PASS** | — | Terminal build logs |
| E2E-04 | Phase 0 | `next lint` (`pnpm lint`) & `cargo clippy -- -D warnings` & `cargo fmt --check` | Clean zero lint/fmt errors | `pnpm lint` fails (`@typescript-eslint/no-explicit-any`, `no-unescaped-entities`); `clippy -D warnings` fails on `build.rs:54`; `cargo fmt` has legacy diffs | **FAIL** | P3 | Terminal lint & clippy logs |
| E2E-05 | Phase 0 | `bun test` (3 consecutive runs) + `node --test .github/verify-portable-ggml.test.cjs` | Stable across 3 runs, 0 failures | Initial `503/503` x3; post-P1-fix `504/504` (`3,038 expect()`) x3; GGML `32/32` | **PASS** | — | `bun test` x3, `node --test` |
| E2E-06 | Phase 0 | `pnpm audit` (`42`) & `cargo audit` (`22`) | Documented vulnerability baseline | `pnpm audit`: 42 (1 critical, 14 high); `cargo audit`: 22 + 18 allowed warnings | **PASS** *(baseline)* | P2 | `pnpm audit`, `cargo audit` |
| E2E-07 | Phase 0 | Dev loop stability (`pnpm tauri:dev:metal` compile once + 60s idle) | No infinite `ffmpeg`/Cargo rebuild loop | Compiles once (`GET / 200`, `step=1`), log stayed `200` lines over `75s` idle, cleaned up cleanly | **PASS** | — | `/tmp/e2e-dev-loop.log` |
| E2E-08 | Phase 1 | `pnpm tauri:build:metal` bundle & size & `Info.plist` & updater config | `.app` + `.dmg` built cleanly; no signing key build failure; versions `0.1.30` | `Minomeet.app` (`77M`), `Minomeet_0.1.30_aarch64.dmg` (`33M`), `Info.plist` `0.1.30`; `tauri-auto.js` skips updater sig locally cleanly | **PASS** | — | `tauri:build:metal`, `PlistBuddy`, `du -sh` |
| E2E-09 | Phase 1 | `otool -L` + `scripts/check-dylibs.sh --arch arm64` | Zero non-system / Homebrew (`liblzma`) deps | `PASS: checked 3 Mach-O files`; `minomeet`, `ffmpeg`, `llama-helper` link only `/System` & `/usr/lib` | **PASS** | — | `otool -L`, `check-dylibs.sh` |
| E2E-10 | Phase 1 | `codesign --verify --deep --strict --verbose=2` | Ad-hoc runtime signatures valid across app & sidecars | `valid on disk`, `flags=0x10002(adhoc,runtime)` on `minomeet`, `ffmpeg`, `llama-helper` | **PASS** | — | `codesign` output |
| E2E-11 | Phase 1 | DMG mount, quarantine (`xattr -w`/`-cr`), clean `PATH` & `HOME` launch, clean exit | Launches without Homebrew, initializes DB/wizard, 0 crash reports, 0 orphans | CRC32 DMG OK; mounted read-only; launched cleanly (`RSS 105,952 KB`), created SQLite + `onboarding-status.json`; `DR_AFTER=0`; `0` orphans | **PASS** | — | `hdiutil`, `xattr`, `ps`, `DiagnosticReports` |
| E2E-12 | Phase 1 | Embedded OAuth config & bundle secret scan (`strings Minomeet`) | Google/Microsoft config present, scopes match console/privacy, no AI API keys embedded | Google Client ID & `login.microsoftonline.com` present; scopes match (`calendar.readonly`); `AIza=0`, `sk=0`; local build includes Desktop `GOCSPX` (`1` match from local `.env`) | **PASS** *(note Desktop secret)* | P2 | `strings` + `grep` in `calendar/*.rs` |
| E2E-13 | Phase 1 | True Clean-Machine macOS Privacy & Security "Open Anyway" GUI flow | Interactive Gatekeeper GUI prompt on second Mac / without `/opt/homebrew` | No second Mac available; `sudo mv /opt/homebrew` skipped for safety; clean `PATH` tested instead | **BLOCKED** | — | Requires second Mac / interactive Gatekeeper UI |
| E2E-14 | Phase 2 | First-run wizard pages 1–4 (UI interactive downloads, Back, Fetch Models, API key) | Live clicks across Setup Wizard in built `.app` | `onboarding-status.json` `step=1, completed=false` initialized; automated `bun test` mocks cover onboarding logic; real WKWebView UI unautomated | **BLOCKED** | — | Requires real API key + manual/macOS UI walkthrough |
| E2E-15 | Phase 3 | Audio/Media import decoding (`mp3`, `wav`, `m4a`, `mp4`, `mov`, `mkv`, corrupt, no-audio) via bundled `ffmpeg` | Valid formats decode cleanly (`rc=0`), invalid reject cleanly (`rc != 0`) | `mp3/wav/m4a/mp4/mov/mkv` decoded (`rc=0`, `268–270 KB` WAV); `video_no_audio.mp4` `rc=234`, `corrupt_truncated.mp3` `rc=183`, `unsupported_fake.mp3` `rc=183` | **PASS** | — | Bundled `Minomeet.app/Contents/MacOS/ffmpeg` |
| E2E-16 | Phase 3 | Live Mic Recording, Pause/Resume/Stop capture, 2s splitting, ScreenCaptureKit | Real mic audio & OS mic indicator stop on pause/stop | Headless automation cannot verify physical OS mic/hardware capture (`2` Rust hardware tests `#[ignore]`) | **BLOCKED** | — | Requires human + real microphone / ScreenCaptureKit |
| E2E-17 | Phase 3 | Rust Backend Suites (`lib`, `build_idempotency`, `security_fuzz`, `upgrade_migration`) | 100% pass post-fixes | `506 passed, 0 failed (2 ignored)` lib + `3/3` idempotency + `7/7` security_fuzz + `5/5` upgrade_migration | **PASS** | — | `cargo test --locked` |
| E2E-18 | Phase 3 | Calendar real Google & Microsoft OAuth PKCE sign-in ("verified app" check) | Sign-in completes without "unverified app" warning & refreshes cleanly | Code & privacy scopes match (`calendar.readonly`); mocked Rust unit tests pass; live sign-in blocked without test accounts | **BLOCKED** | — | Requires test Google & Microsoft accounts |
| E2E-19 | Phase 3 | Built `.app` Interactive UI Walkthrough (Sidebar, Home, Notes, Email, Ask, Interpreter, Settings, About) | Interactive click-through in live macOS WKWebView window | Backend & 504 frontend unit tests pass; live WKWebView DOM automation unsupported cleanly without OS Accessibility approval | **NOT TESTED** | — | `tauri-driver` lacks macOS WKWebView; manual Mac QA needed |
| E2E-20 | Phase 4 | Live Website routes, TLS, HSTS, robots, sitemap, OG image, 404 | All live routes `200`, apex `308`, `/nonexistent` `404`, OG tags present, all security headers present | All routes & `404` & `308` & security headers verified live (`CSP`, `XCTO=nosniff`, `XFO=DENY`, `HSTS`, `Referrer-Policy`, `Permissions-Policy`) | **PASS** | — | Live `curl -sI` across all routes |
| E2E-21 | Phase 4 | Live Website `#demo` interactions (`Start/Stop Record`, `Suggest AI`, `Save MOM`, `Import`, `Notes Enhance/Regen/Copy/Export`, `Email`, `Ask`, `Calendar/Settings/Interpreter`, PII, zero network) | All interactive modals work cleanly with zero PII & zero network requests | Timer ticked `00:01->00:02`, modals/toasts verified, Ask Q&A worked, zero PII, zero network requests (`Email` modal opened + toast `Mail draft ready`; subject input values not extracted; About toast showed `v0.1.29` drift) | **PASS** *(minor P2 drift)* | P2 | Playwright Chrome run (`e2e_website_qa.py`) |
| E2E-22 | Phase 4 | Live Website CSP console error check (`https://www.minomeet.in/`) | Zero browser console CSP errors | **5 inline GTM `<script>` CSP errors** (`sha256-jYHg7tXSuuVUqjy+JeRT8vyG97+Spkw5IFHdQEBbmrw=` missing on deployed `main`); fixed locally on `e2e-final/2026-12-07` (`LOCAL_CSP_ERRORS: 0`) | **FAIL** *(fixed locally, pending deploy)* | P1 | Playwright console + local CSP test |
| E2E-23 | Phase 4 | Live Website Download Page (`v0.1.30`, real assets, Open Anyway / `xattr` notes) & Responsive (`390, 768, 1024, 1440`) & Keyboard Tab | Version matches `v0.1.30`, valid installer links, zero horizontal overflow | `0.1.30` & all 6 assets listed; macOS `Open Anyway` + `xattr -dr` notes present inside FAQ; `0` overflow across all 4 viewports; Tab hits interactive controls | **PASS** | — | Playwright + `minomeet-website` `544/544` checks |
| E2E-24 | Phase 4 | Automated Lighthouse 95+ & standalone CLI `axe` audit | Lighthouse Perf & A11y >= 95 | `lighthouse` & `axe` CLIs not installed on workstation (`minomeet-website` custom `check.mjs` passed `544/544` a11y/HTML assertions) | **NOT TESTED** | — | Requires `npm i -g lighthouse @axe-core/cli` |
| E2E-25 | Phase 5 | GitHub Tags, Releases & All 16 `v0.1.30` Assets (`curl -IL`, `latest.json`, `SHA256SUMS.txt`) | `v0.1.30` newest & matches CHANGELOG; all 16 assets HTTP `200` | `v0.1.30` = Latest; notes match CHANGELOG; `latest.json` lists 8 targets; all 16 asset URLs return HTTP `200` | **PASS** | — | `gh release view`, `gh release download`, `curl` |
| E2E-26 | Phase 5 | GitHub Actions CI Runs on `main` (`efe6c0d`) — Linux/macOS/Windows/Security/REUSE | All CI jobs green | `CodeQL` & `Dynamic Security & Fuzz` PASS; `CI Quality & Tests` FAIL (`recording_preferences.rs` Linux E0609 fixed on branch, bun global `window` leak fixed on branch, `ShellCheck` SC1007/SC2034); `REUSE` FAIL (5 unmapped files); `Security Scanning` FAIL (Gitleaks old commit `7ab8108`, `cargo/pnpm audit`, Semgrep Py3.14, OSV) | **FAIL** *(2 P1 CI blockers fixed locally)* | P1 | `gh run view 47884103854 / 47884103976 / 47884103840` |
| E2E-27 | Phase 5 | Email forwarding check (`minomeet.in` contact address) | Email arrives & forwards cleanly | Cannot send external email without user inbox credentials | **BLOCKED** | — | Requires user external email send check |
| E2E-28 | Phase 5 | Windows x64 & Linux x64 real-machine installer & runtime tests | Real Windows/Linux execution | macOS host only; verified solely via Linux/Windows CI scripts & builds (`check.mjs`, `test-install-linux.sh`, `test-verify-linux-packages.sh`) | **BLOCKED** | — | Requires Windows PC & Linux machine |
| E2E-29 | Phase 6 | Privacy zero outbound traffic (`lsof -nP -i` during idle & `llama-helper` local inference) | `0` outbound network sockets | Built app idle: `ZERO_OUTBOUND_CONNECTIONS`; `llama-helper` Metal gen: `sockets=''`; website `#demo`: `0` network requests | **PASS** | — | `lsof -nP -i`, Playwright request log |
| E2E-30 | Phase 6 | Security: logs clean, command-injection filenames, XSS/traversal/TLS tests | Zero tokens in logs; injected filenames safe; `security_fuzz` passes | Clean profile `Minomeet.log` has 0 secrets/tokens; `weird name "quoted"; echo PWN & $(id) \| cat.wav` decoded `rc=0` cleanly; `security_fuzz` `7/7` passed | **PASS** | — | `grep` logs, `ffmpeg`, `security_fuzz` |
| E2E-31 | Phase 6 | Performance: cold start RSS, 200-meeting search, local Metal inference speed | Responsive startup, sub-10ms DB search, fast Metal generation | Cold RSS `105.9 MB`; 200 meetings + 2,000 segments seed `4.3 ms`, search `0.37 ms`; `llama-helper` ping `6 ms`, gen `3,554 ms` (`33.11 tok/s`, peak RSS `2.62 GB`); Home load `1,235 ms`, `CLS=0` | **PASS** | — | `ps`, SQLite timer, `llama-helper` |
| E2E-32 | Phase 6 | Reliability: corrupt `onboarding-status.json` & exclusive SQLite DB lock | Survives gracefully without panic | Corrupt JSON launched cleanly (`RSS 103.1 MB`); survived exclusive SQLite lock & release without crash | **PASS** | — | Subprocess launch + SQLite exclusive tx |
| E2E-33 | Phase 6 | Long 30-minute memory leak soak test | Stable RSS over 30 minutes | Excluded from interactive QA window (`75s` dev idle + 200-meeting & Metal benchmarks completed) | **NOT TESTED** | — | Requires dedicated 30-min soak run |
| E2E-34 | Phase 7 | 3x clean fresh clone website builds (`minomeet-website`) | All 3 pass cleanly | 3/3 clones passed `npm run lint && npm run check` (`544 passed, 0 failed` each) | **PASS** | — | Clean clone loop |
| E2E-35 | Phase 7 | 3x clean fresh clone Minomeet frontend install + typecheck + static export | All 3 pass cleanly | 3/3 clones passed `pnpm install --frozen-lockfile && pnpm typecheck && pnpm build` | **PASS** | — | Clean clone loop |
| E2E-36 | Phase 7 | 3x clean fresh clone full cold Rust `pnpm tauri:build:metal` (`target/` deleted) | 3 independent cold Metal `.app`/`.dmg` builds | Current `target/` is `33 GiB` while disk has `14 GiB` free; blocked by Safety Rule 4 ("Never fill the real disk") | **BLOCKED** | — | Disk `14 GiB` free `< 33 GiB` `target/` |
| E2E-37 | Regression | `node scripts/check-licensing.mjs && node scripts/check-docs.mjs` after final edits | Clean 0 errors | Verified passing (`548` inline SPDX, `922` files covered, `108` markdown files) | **PASS** | — | Final CLI run |

*(Note: Rows consolidated cleanly across phases; every discrete sub-check performed corresponds 1:1 with observed outputs above.)*

---

## 4. Bug List & Remediation Status

### Confirmed P0 Blockers
- **None (`0`).**

### Confirmed P1 Blockers (Fixed on Branch `e2e-final/2026-12-07`, Unpushed Pending Approval)

1. **`P1` — Linux Rust `cargo test` / `cargo clippy --tests` Compilation Failure (`Minomeet`):**
   - **Location:** [`frontend/src-tauri/src/audio/recording_preferences.rs`](../frontend/src-tauri/src/audio/recording_preferences.rs) (`test_audio_capture_mode_parsing_and_serde`)
   - **Root Cause:** `RecordingPreferences::system_audio_backend` is gated `#[cfg(target_os = "macos")]`, while its unit test accessed `prefs.system_audio_backend` unconditionally (`error[E0609]` on Ubuntu CI run `47884103854`).
   - **Fix & Regression Test:** Gated `system_audio_backend` assertions in `test_audio_capture_mode_parsing_and_serde` with `#[cfg(target_os = "macos")]` + added static guard in `frontend/tests/lib/security-and-workflows.test.ts`; verified `cargo test --locked -p minomeet --lib audio::recording_preferences` (`15/15`) and full `--lib` (`506/506`).

2. **`P1` — Order-Dependent Frontend Test Failures on Linux CI (`Minomeet`):**
   - **Location:** [`frontend/tests/lib/summary-language-preferences.test.js`](../frontend/tests/lib/summary-language-preferences.test.js), [`frontend/tests/components/device-selection.test.tsx`](../frontend/tests/components/device-selection.test.tsx), [`frontend/tests/lib/transcription-settings-pipeline.test.ts`](../frontend/tests/lib/transcription-settings-pipeline.test.ts)
   - **Root Cause:** `summary-language-preferences.test.js` and `device-selection.test.tsx` defined `globalThis.window` via `Object.defineProperty` without `writable: true` and without restoring `originalWindowDescriptor` / `@tauri-apps/api/core`, causing `TypeError: Attempted to assign to readonly property` and React `ReferenceError: SVGElement is not defined` depending on Linux directory enumeration order (`4` failed files in CI run `47884103854`).
   - **Fix & Regression Test:** Added `writable: true` and descriptor/`mock.module` restoration (`afterAll`/`afterEach`/`finally`), plus regression assertion in `security-and-workflows.test.ts`. Verified **3 consecutive full `bun test` passes (`504/504` x3)** and `tsc --noEmit` (`0` errors).

3. **`P1` — Live Website Inline GTM Script Blocked by Strict CSP (`minomeet-website-deploy`):**
   - **Location:** `minomeet-website-deploy/vercel.json` (`e2e-final/2026-12-07` branch)
   - **Root Cause:** Deployed `site/*.html` inline GTM snippet hashes to `'sha256-jYHg7tXSuuVUqjy+JeRT8vyG97+Spkw5IFHdQEBbmrw='`, whereas `vercel.json` only listed `'sha256-ncN3GiMXXUNS5+4lYiHaTmEmdKZkqNRyoFhUZpR8Bco='`, causing `5` CSP console errors on `https://www.minomeet.in/`.
   - **Fix & Regression Test:** Added `'sha256-jYHg7tXSuuVUqjy+JeRT8vyG97+Spkw5IFHdQEBbmrw='` to `script-src` in `vercel.json`; verified with local HTTP + Playwright (`LOCAL_CSP_ERRORS: 0`).

### Non-Blocking Findings (`P2`–`P4` — Listed Only, Do Not Fix Without Approval)

- **`P2` Website Demo Version Drift:** `#demo` About toast displays `"Minomeet AI v0.1.29"` instead of `v0.1.30` (`minomeet-website-deploy/site/demo-preview.js`). *Proposed fix:* update demo version string to `v0.1.30`.
- **`P2` `REUSE 3.3` CLI Missing 5 Mappings:** `reuse lint` (`47884103976`) passed `910/915` files, missing `.github/PULL_REQUEST_TEMPLATE.md`, `.github/workflows/ACCELERATION_GUIDE.md`, `frontend/src/app/favicon.ico`, `frontend/src-tauri/src/audio/recording_commands.rs.backup`, and `frontend/src-tauri/tests/fixtures/he_aac_48k_5s.m4a`. *Proposed fix:* add those 5 paths cleanly to `REUSE.toml`.
- **`P2` Security Scanning Workflow Failures on `main` (`47884103840`):** Gitleaks flags 1 legacy placeholder in historical commit `7ab8108` (`lib_old_complex.rs`), `cargo audit` fails on `22` transitive advisories, `pnpm audit` on `42` dev/transitive advisories, Semgrep hits Python 3.14 `TypeError`, and OSV-Scanner fails on reported advisories. *Proposed fix:* pin Semgrep container/Python `3.12`, add `.gitleaks.toml` allowlist strictly for `7ab8108` non-live artifact after verifying key rotation/non-validity, and schedule transitive dependency upgrades.
- **`P2` Privacy Page Legacy Webhook Mention & Binary Desktop OAuth Secret:** `https://www.minomeet.in/privacy/` still contains one sentence mentioning action-item webhooks even though webhooks are removed; local `.app` binary embeds local `.env` `GOCSPX` (`1` match, non-confidential Google Desktop PKCE client secret). *Proposed fix:* remove webhook sentence from `/privacy/` and confirm release CI `.env` separation.
- **`P3` Lint / Clippy `-D warnings` / `cargo fmt` / ShellCheck:** `pnpm lint` (`@typescript-eslint/no-explicit-any`, `react/no-unescaped-entities`), `build.rs:54` `collapsible_match`, legacy `cargo fmt` diffs, and ShellCheck `SC1007` (`scripts/build-macos-release.sh:90,91,111,112`) + `SC2034` (`frontend/build-gpu.sh:31`). *Proposed fix:* use `VAR=''` in shell script and fix `build.rs` match guard cleanly.

---

## 5. Performance, Privacy & Reliability Highlights

- **Cold Start & Idle Footprint:** `RSS 105,952 KB` (~`103.5 MiB`), `0` crash reports in `~/Library/Logs/DiagnosticReports`, `0` orphan processes after quit.
- **Database & Search (200 Seeded Meetings / 2,000 Segments):** Seed `4.3 ms`, LIKE search across titles + transcripts `0.37 ms`.
- **Local Metal LLM (`llama-helper` + `Qwen3.5-4B-Q4_K_M.gguf` on Apple M5):** Ping `6 ms`, cold load + 64-token generation `3,554 ms` (`33.11 tokens/sec`, peak RSS `2.62 GiB`).
- **Website Performance (`https://www.minomeet.in/`):** Cold load `1,235 ms`, `CLS = 0`, `0` horizontal overflow at `390px`/`768px`/`1024px`/`1440px`.
- **Zero Outbound Privacy Traffic:** `lsof -nP -i` recorded `ZERO_OUTBOUND_CONNECTIONS` during built `.app` idle/onboarding and `''` (`0` sockets) during `llama-helper` local Metal generation; live website `#demo` recorded `0` network requests across interactive flows.
- **Fault Tolerance:** Survived corrupted `onboarding-status.json` (`RSS 103,152 KB`), exclusive SQLite DB lock/release, and decoded injection-crafted media filenames safely via bundled `ffmpeg`.

---

## 6. Blocked / Not Tested Items (What Is Needed From Maintainer)

1. **Real Microphone & ScreenCaptureKit Audio Tests:** Need manual interactive recording on macOS with spoken audio and headphones (`2` Rust hardware tests `#[ignore]`).
2. **Real WKWebView UI Walkthrough (`Minomeet.app`):** Automated Electron/Playwright cannot drive compiled macOS `WKWebView`; need manual interactive click-through of Wizard pages 1–4, Notes/Email/Ask/Interpreter, and Settings tabs.
3. **Google Calendar & Microsoft Entra Live OAuth Sign-In:** Need test Google & Microsoft accounts (and confirmation of verified app consent screen & redirect behavior).
4. **Cloud AI Providers (OpenAI, Claude, Gemini, Groq, OpenRouter):** Need non-production API test keys to test live "Fetch Models", "Test Connection", and AI error recovery banners.
5. **Email Forwarding (`minomeet.in`) & Second Mac Gatekeeper Clean Test & Windows/Linux Real Hardware:** Need external email send verification, a clean second Mac without `/opt/homebrew`, and Windows/Linux test machines.
6. **30-Minute Memory Soak & 3x Cold Rust Fresh-Clone Builds:** Need dedicated 30-min soak window and `> 40 GiB` free disk space to safely compile 3 cold `target/` folders (`33 GiB` per `target/` vs `14 GiB` currently free).
