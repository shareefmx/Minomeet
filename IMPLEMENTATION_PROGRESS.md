<!-- SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors -->
<!-- SPDX-License-Identifier: MIT -->

# Minomeet v0.1.31 — Live Progress

Updated: 11/12/2026 10:06:11 IST. The initial tracking start is 10/12/2026 22:22:47 IST, when the newly supplied goal objective was read. Earlier implementation work predates this tracker; its original start timestamp was not persisted.

## Current status

| Measure | Progress |
|---|---:|
| Overall verified completion | 92% |
| Implementation | 100% |
| Testing and verification | 92% |
| Build and release | 62% |
| Website and deployment | 85% |
| Tasks completed | 21 / 28 |
| Tasks in progress | 6 |
| Tasks pending | 1 |
| Tasks failed | 0 |

**Tracking started:** 10/12/2026 22:22:47 IST (continuation; original execution start unavailable)
**Current time:** 11/12/2026 10:06:11 IST
**Elapsed under this tracker:** 11h 43m 24s
**Estimated remaining:** 4–6 hours after the updater signing key and password are repaired. This includes release preflight, cross-platform builds, manifest/SBOM/provenance validation, publication, website release updates, and final checks; the estimate is uncertain because the key repair and hosted build durations are external.
**Estimated completion:** 11/12/2026 14:06–16:06 IST after signing-secret repair; uncertain while the external repair and hosted release workflows are pending.
**Current task:** Prepare DCO-signed app and website commits, push PRs, and verify their hosted CI and deployment.
**Current task duration:** about 45 minutes since the resumed audit began (approximate).
**Last completed task:** Local verification of the tracker-removal and OAuth fixes: website 680 checks and 56 focused tests; frontend 1,696 tests and 91.08% LCOV; Rust 728 unit, 17 integration, 1 doctest, and llama-helper 2 tests; Clippy, audit/deny, Gitleaks, docs/licensing, typecheck, lint, and production Next build passed. A process-wide retranscription test race was fixed and the parallel suite now passes.
**Next task:** Push and merge the DCO-signed app and website PRs after their checks pass, verify Codecov and production no longer load tracking scripts, then resume the v0.1.31 release after the signing key pair is corrected.
**Last successful verification:** Current-main app base is `6da8d95`; its prior hosted CI and platform package checks passed and last verified Codecov remains 80.05% (frontend 91.08%, backend 75.76%). On the current local app branch: frontend 1,696/1,696 tests, 91.08%; Rust 728 unit + 17 integration + 1 doctest, with 2 ignored; helper 2/2; Rust local macOS LCOV 73.93% (not directly comparable to Linux Codecov because target-specific code differs). Website checks 680/680 and installer/metrics/CTA tests 56/56. GitHub Actions currently shows the updater signing secrets last updated Dec 9. The v0.1.31 run `48639865397` built four platform packages and attached 14 draft assets, then failed validation before checksums/SBOM/provenance/publication because the configured key ID `852B5932C6DD5802` differs from the public key embedded in `tauri.conf.json` (`6F107EE53ED893FE`).
**Blockers:** v0.1.31 cannot be published while `TAURI_SIGNING_PRIVATE_KEY` and its password do not match the existing embedded updater public key. Preserve the embedded public key so installed clients continue to verify updates; restore its matching private key pair in GitHub Actions secrets. The current privacy and OAuth PR checks and production deployment are still pending.
**Status:** IN PROGRESS

## Acceptance checklist

Percentages below reflect verified work available in the resumed execution record. “Reverify” means the older passing result remains useful evidence but must be rerun after current source edits before release.
Overall verified completion is the rounded mean of the 28 acceptance-row percentages; task counts include only 100% rows as completed.

| # | Priority | Task and measurable acceptance criteria | Status | Evidence / next action |
|---:|---|---|---:|---|
| 1 | P0 | Analyze repository paths, release assets, installers, security controls, CI, coverage, licensing, and deployment before edits. | 100% | Prior repository analysis and verified-baseline record; no project IDs or assets invented. |
| 2 | P0 | macOS installer supports architecture/OS checks, stable-release selection, checksum verification, safe install/rollback/cleanup, options, and actionable output. | 100% | `https://minomeet.in/install.sh` production response and verified dry run; tests cover installer cases. |
| 3 | P0 | Windows and Linux installer methods select only published assets and verify integrity; website and docs use consistent commands. | 100% | PowerShell 5.1/7, Linux script tests, release naming alignment, and merged website changes. |
| 4 | P0 | Production installer endpoints return the intended scripts with correct MIME and content. | 100% | `/install.sh`, `/install-linux.sh`, `/install.ps1` returned HTTP 200 and matched merged `main` bytes. |
| 5 | P0 | Manual downloads and macOS/Windows/Linux guidance accurately document integrity, warnings, updates, data preservation, and platform limits. | 100% | README/docs and live website installer guides verified against actual supported bundles. |
| 6 | P1 | Homepage has platform-aware primary installation CTAs, accessible copy command, and existing theme/responsive behavior. | 100% | Website PR checks and production route verification passed. |
| 7 | P1 | Download page lists only actual platform assets, integrity information, FAQs, and visible signing notice. | 100% | Website code/tests and release asset mapping verified. |
| 8 | P1 | README preserves requested visible and collapsed badges, accurate links, install guidance, security notice, demos, and supplied GIFs. | 100% | README review; five walkthrough GIFs byte-match supplied assets; no unsupported Go Report badge. |
| 9 | P1 | Installation, troubleshooting, release verification, security, contribution, and release notes are consistent and REUSE-compliant. | 100% | Documentation checks passed (113 Markdown files); REUSE 3.3 passes 990/990 files on PR #60. |
| 10 | P2 | Native security/trust cards use source verification links, accessible theme states, and sponsorship guidance. | 100% | Security page and original README badge destinations verified. |
| 11 | P2 | Dynamic metrics use verified data, timestamps, cache/fallback behavior, and never fabricate passing values. | 100% | Refreshed official Codecov, Scorecard, Best Practices, REUSE, workflow, and release sources at `2026-12-11T00:49:54Z`; current stable release remains v0.1.30. |
| 12 | P0/P1 | Release workflow produces supported packages, checksum manifest, signatures/attestations, SBOMs, and release notes with exact names. | 100% | Workflow and provenance naming tests passed; v0.1.30 baseline verified. Run v0.1.31 workflow after merge. |
| 13 | P3 | Frontend tests cover current source and produce genuine frontend LCOV/JUnit reports. | 100% | Current full suite passes 1,696 JUnit cases across 120 frontend files; frontend LCOV is 91.08%, with no failures/errors/skips. |
| 14 | P3 | Website installer, metrics, CTA, Linux, Windows PowerShell, responsive/static validations pass. | 100% | PR #12 passed validation, Windows installer CI, and Vercel checks. Current local branch: 680 static checks; metrics 10, CTA 4, macOS installer 26, Linux installer 16; lint and JavaScript syntax pass. |
| 15 | P3 | Rust tests, clippy, audit, deny, fuzz boundary checks, docs, and licensing pass without weakened controls. | 100% | Current local app branch: 728 Rust unit, 17 integration, 1 doctest, 2 ignored; llama-helper 2/2; Clippy no errors (existing warnings), cargo audit/deny pass with configured allowed warnings, docs (113 files), licensing (612 source/997 workspace files), and REUSE on prior CI (990/990). |
| 16 | P3 | Codecov receives frontend and backend reports and combined coverage remains above 80%. | 90% | Last verified main Codecov baseline is 80.05% (frontend 91.08%, backend 75.76%). Current frontend LCOV is 91.08%; current local macOS Rust LCOV is 73.93% and is not directly comparable with Linux Codecov due target-specific source. Current PR uploads must confirm combined coverage stays above 80%. |
| 17 | P3 | Current frontend TypeScript source passes type checking after lint remediation. | 100% | Full `pnpm typecheck` passes after fixing model and fixture types; no suppressions added. |
| 18 | P3 | Frontend lint has zero errors with existing rules retained. | 100% | Full ESLint scan across 241 files: 0 errors and 243 warnings (unused variables / hook dependencies). No lint rules or exclusions were weakened. |
| 19 | P3 | Merged app PR has passing required CI, coverage upload, security, compliance, and packaged build jobs. | 100% | PR #61 passed all 17 checks; latest main `d25d0d8` passed CI, security, licensing, CodeQL, and the Windows/Linux/Apple Silicon build matrix. |
| 20 | P3 | DCO-signed PR #57 is merged and main is the verified release base. | 100% | Commit `108d27c` signed; PR #57 merged to `2faa68bf`. |
| 21 | P3 | Release branch passes full frontend/Rust/security/compliance/coverage/build validation after current changes. | 100% | PR #61 passed all hosted checks; latest main `d25d0d8` passed full Rust and frontend CI, CodeQL, security/audit/licensing scans, coverage upload, and the three-platform build matrix. |
| 22 | P3 | Commit release changes with `git commit -s`, push branch, pass CI/Codecov, and merge authorized PR. | 100% | DCO-signed commits `dc17842`, `c3607db`, and `7d93538` are pushed. PR #58 merged as `45b65e0` after all 17 checks passed; PR Codecov was 80.03%. |
| 23 | P3 | Publish GitHub release `v0.1.31` with all available verified packages, checksums, release notes, provenance, and SBOMs. | 55% | Release run `48639865397` built all four package jobs and attached 14 assets. Validation found the configured minisign key does not match the updater public key embedded in `tauri.conf.json`; manifests, signatures, SBOMs, provenance, and publication were not completed. PR #60 adds a 10-minute preflight; restore the existing matching private key pair, then recreate and rerun the draft release. |
| 24 | P3 | Update website/README current version and live metrics, deploy to Vercel production, and verify deployment. | 85% | DCO-signed website PR #12 (`56ad7dd`) merged as `405385d`; workflow and public production pages/endpoints verified. Current production correctly shows v0.1.30 and current metrics. Update release-specific links/version for v0.1.31 after it is published. |
| 25 | P3 | Verify final Actions, Codecov, release assets, public download links, installer endpoints, and production deployment. | 0% | Final end-to-end release verification is pending. |
| 26 | P0/P2 | Ensure website privacy claims match live behavior: no analytics scripts, tracker hosts, or tracker CSP allowances. | 75% | Removed Google Tag Manager from all 10 pages that loaded it; removed the inline tag bootstrap and Google tracker CSP sources/hash; `scripts/check.mjs` now rejects tracker references in site text and both CSP configs. Local static checks pass 680/680; production deploy and live verification remain pending. |
| 27 | P0/P3 | Keep Google desktop OAuth a public-client PKCE flow without injecting, compiling, documenting, or transmitting a client secret. | 80% | Removed client-secret lookup/params and workflow injection; cleaned env examples, README, build/release docs, credential storage docs, and added regression tests for token params and workflow inputs. Google documents desktop apps as public clients using PKCE. Local Rust tests, lint, and security scans pass; hosted CI remains pending. |
| 28 | P3 | Make tests that use process-wide retranscription flags deterministic under parallel Rust test execution. | 80% | Added a Tokio mutex for the three tests that share retranscription flags. Full parallel Rust suite passes locally (728 unit, 17 integration, 1 doctest; 2 ignored); hosted CI remains pending. |

## Verified release baseline

- App main commit: `6da8d959c467bef462591739165499da29ec7c47`; PR #64 is merged; its post-merge CI, security, and three-platform package checks passed.
- Last verified Codecov main baseline is 80.05%, frontend 91.08%, backend 75.76%. New app-branch Codecov upload is pending.
- Website main commit: `405385d0e3850e7a42caa01ceb944ec859822496`; PR #12 merged and production installer scripts match main. Current privacy fix has not yet deployed.
- Release branch `release/v0.1.31` is based on verified main. Version parity, changelog, docs, licensing, and REUSE checks passed before current lint edits.
- DCO-signed PR #60 merged to `main` as `91658b8`; test-race fix commit `f6f5bb4` merged via PR #61 as `8b2ede6`; tracker PR #62 merged as `d25d0d8`. Gitleaks passed with no credentials in history. Main Codecov is 80.05%; all latest main workflows and three-platform builds passed.
- Website PR #12 (`56ad7dd`) merged as `405385d`; required validation, Windows installer, Vercel, and post-merge workflow checks passed. Production pages now show verified metrics and v0.1.30 as latest stable; all three installer endpoints return HTTP 200 and script content.
- PR #60 local coverage run passed 728 Rust unit tests and 17 integration tests (73.93% backend LCOV on macOS); frontend passed 1,696 JUnit cases across 120 files at 91.08%. PR #61 passed all 17 checks and continuous fuzzing. GitHub still reports the original updater signing secrets last updated Dec 9. There are no open PRs; Dependabot has 19 merged PRs and 15 closed PRs.

## Iteration log

| Iteration | Result |
|---:|---|
| 17 (inherited) | Main app PR #57 merged, all main platform builds passed, Codecov baseline 80.01%; v0.1.31 release branch and version/changelog parity created. |
| 18 | Read the complete updated goal and master plan; created this durable acceptance checklist. Replaced legacy MOM payload types with `unknown` and runtime guards; project typecheck passed before later parallel edits. Root-owned type cleanup now passes targeted ESLint with zero errors and `git diff --check`; full project check awaits stable API/component/service edits. |
| 19 | Cleared the root-owned explicit-any findings across 18 files; full repository lint remediation continues in parallel groups. |
| 20 | Stabilized API, component, and services/hook any cleanups; full ESLint now passes with 0 errors across 241 files. Typecheck found 10 errors; fixed test fixtures and requested focused component/template corrections before the next full pass. |

| 21 | Full lint and Rust suites complete; docs/license/REUSE and Rust security policy checks pass. Typecheck has 10 diagnosed errors, 6 fixture issues repaired; 4 component/form/template diagnostics are being resolved. |

| 22 | Full TypeScript check now passes; ESLint remains at 0 errors; corrected a malformed SpeechRecognition test mock and its focused 6-test suite passes. Started the full frontend coverage/JUnit run. |

| 23 | Full frontend coverage/JUnit now passes (1,688 tests, 118 files; 90.83% line coverage); all Rust and compliance checks pass locally. Combined local LCOV is 79.20%; release Codecov upload is the remaining coverage gate. |

| 24 | Local frontend production build and all local test/security/compliance gates pass; current release PR Codecov and platform package workflows remain pending. |
| 25 | Retrieved the exact PR CI failure (`window is not defined` in the 500 ms calendar URL callback); guarded browser fallback, added a deterministic 550 ms regression case, and removed explicit `any` from the touched test file. Focused test passes 10/10; all 118 frontend files pass with 90.84% LCOV. Typecheck, configured lint, and production build pass. The prior PR Rust/security/CodeQL/audit/compliance jobs passed; fresh CI/Codecov awaits push. |
| 26 | Confirmed Codecov’s project total on `c3607db` is 79.97% (60,540/75,700). Added isolated behavioral tests for ConfigService and useTemplates covering 29 and 30 production lines, respectively. Full frontend suite now passes 805 tests across 120 files; frontend LCOV is 91.08%. Typecheck, configured lint, targeted test ESLint, and diff checks pass. Standalone `eslint src tests` also surfaced 173 existing test-only errors and 268 warnings outside the configured lint command; no repo lint config was changed. |
| 27 | Merged PR #58 to `main` as `45b65e0` after all 17 PR checks passed. PR Codecov was 80.03% (60,587/75,700); initial main snapshot was 79.92% while Rust upload was pending. |
| 28 | Verified the final main Codecov total at 80.05% with frontend/backend reports, and confirmed all post-merge workflows and Linux/Windows/Apple Silicon package tests passed. Release secret/migration checks passed; Windows and Apple Silicon v0.1.31 packages are in the draft release, with Linux and Intel builds still running. |
| 29 | The v0.1.31 release secret and migration checks passed, and Windows/Linux/Apple Silicon assets built. Both Intel macOS attempts were cancelled at the 45-minute Tauri build timeout without a compiler error; extending the reusable timeout before recreating the draft and rerunning the release. |
| 30 | Increased the reusable timeout in PR #59; fresh v0.1.31 run `48639865397` built all four package jobs and attached 14 assets, then failed validation on an updater-key ID mismatch. Added `scripts/check-updater-signing-key.py` and an early release job in PR #60; matching, mismatching, encrypted-key, and wrong-password harness cases passed without emitting key material. Local actionlint/Ruff/docs/licensing/REUSE, frontend typecheck/lint/1,696 tests/91.08% coverage, Rust Clippy, 728 unit + 17 integration tests, and LCOV generation passed. PR #60 has 10/14 required checks passing and four pending. Release publication waits for the existing matching key pair to be restored in GitHub Actions secrets. |
| 31 | Fixed parallel Rust test port contention in `doodle.rs` and merged DCO-signed PR #61 as `8b2ede6`. All 17 PR checks passed, including Rust tests/Clippy/Codecov, frontend, fuzz, CodeQL, audit, REUSE, Gitleaks, DCO, and security scans. Codecov accepted the PR report at 80.04% (60,591/75,697) and the main report at 80.05% (60,599/75,696). The post-merge CI and three-platform build matrix are running. Overall verified completion is 93% (20/25 tasks complete; four in progress; one pending). Release remains blocked by the unmatched updater key pair; GitHub still reports Dec 9 secret timestamps. |
| 31 | Fixed parallel Rust test port contention in `doodle.rs` and merged DCO-signed PR #61 as `8b2ede6`. All 17 PR checks passed, including Rust tests/Clippy/Codecov, frontend, fuzz, CodeQL, audit, REUSE, Gitleaks, DCO, and security scans. Codecov accepted the PR report at 80.04% (60,591/75,697) and the main report at 80.05% (60,599/75,696). The post-merge CI and three-platform build matrix are running. Overall verified completion is 93% (20/25 tasks complete; four in progress; one pending). Release remains blocked by the unmatched updater key pair; GitHub still reports Dec 9 secret timestamps. |
| 32 | Merged the DCO-signed progress update as PR #62 (`d25d0d8`). On that latest main SHA, Rust/frontend CI, coverage upload, all CodeQL languages, security scans, REUSE, Scorecard, SonarCloud, and the Windows/Linux/Apple Silicon package matrix passed. Codecov is 80.05% (60,603/75,697), including frontend 91.08% and backend 75.76%. Overall verified completion is 93% (22/25 tasks complete; two in progress; one pending). The only release blocker is the updater key mismatch; GitHub secrets remain unchanged since Dec 9. |
| 33 | Refreshed website metrics from official sources, corrected the stable-release fallback to v0.1.30 and coverage fallbacks to Codecov’s 80.05% / 91.08% / 75.76%. `npm run check` (678), lint, typecheck, and `npm test` (10 metrics, 4 CTA, 26 macOS installer, 16 Linux installer assertions) pass. DCO-signed website commit `56ad7dd` merged via PR #12 as `405385d`; all required CI and post-merge checks passed, and production content/endpoints were verified. The v0.1.31 release remains blocked by unchanged GitHub updater signing secrets. |
| 34 | Fresh audit found Google Tag Manager still loaded on 10 production pages despite the privacy policy saying there is no tracking, and Google desktop OAuth client-secret wiring remained in build inputs. Removed website tracker scripts/CSP allowances and Google desktop client-secret inputs, added static/Rust regression checks, and fixed a shared-state race in parallel retranscription tests. Local website (680 checks, 56 focused tests), frontend (1,696 tests, 91.08% LCOV), Rust (728 unit + 17 integration + 1 doctest; 2 ignored), helper (2/2), Next production build, typecheck, lint, Clippy, audit/deny, docs/licensing, actionlint YAML, and Gitleaks pass. DCO-signed app/website PRs, Codecov PR result, and website deployment are pending. |

## Next actions

1. Commit and push the app and website fixes with DCO sign-off, merge after required checks pass, verify Codecov remains above 80%, and confirm the privacy fix is live in production.
2. Restore the private key and password that match the existing embedded updater key; confirm the secret metadata changes without exposing the values.
3. Run the fast release preflight, recreate the unpublished draft/tag, then run v0.1.31 and validate checksums, updater signatures, Sigstore, SBOMs, and provenance before publishing.
4. Update website release links and version for v0.1.31, deploy production, and verify public URLs after release publication.
5. Update this tracker to final verified status, merge its DCO-signed PR, and verify resulting main workflows and Codecov remain green.
