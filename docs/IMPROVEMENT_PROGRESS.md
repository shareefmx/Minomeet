<!-- SPDX-License-Identifier: MIT -->

# Minomeet improvement execution checklist

This checklist tracks the work requested in `Minomeet_Improvement_Master_Prompt.md`, the supplied README prompt, the earlier README badge/GIF request, and the gated release-recovery extension. Percentages measure verified completion of each workstream; the overall percentage is the arithmetic mean of the 19 workstream values, rounded to the nearest whole percent. A workstream is complete only when its stated acceptance checks pass.

## Status

- Started: 2026-12-11 (Asia/Kolkata)
- Current task: await the user's live Google Calendar sign-in confirmation in v0.1.32
- Overall verified completion: **100%** (arithmetic mean of the 19 workstream values)
- Completed workstreams: **19 / 19** (master plan implementation, tests, DCO-signed merges, cross-platform builds, production deployment, release recovery, and final report)
- Remaining master-plan workstreams: **0 / 19**
- Elapsed time: the original master-plan report recorded **108 minutes** at drafting; OAuth, release, website, and documentation follow-up completed on 2026-12-12
- Estimated remaining time: no agent work remains; live sign-in confirmation depends on the user completing Google consent in the installed app
- Current blockers: no code, CI, release, or deployment blocker. A live Google Calendar sign-in needs an authorized user consent session; the earlier grouped Dependabot PR #33's unmerged major upgrades remain a separate carryover
- Working copies: isolated worktrees based on current `origin/main`; the user's pre-existing dirty checkout is untouched

## Checklist

| # | Workstream | Priority | Progress | Acceptance evidence |
|---:|---|---|---:|---|
| 1 | Analyze repository, install/release paths, architecture, website, documentation and CI | P0 | 100% | Source inventory, data flows, platform/release behavior and CI baseline documented; release recovery starts only after tasks 1–17 are complete |
| 2 | Move README Quick Install under Download & First Launch, remove duplicate install guidance | P1 | 100% | One cohesive install section with verified download, first-launch and upgrade guidance |
| 3 | Add exactly 12 meaningful README navigation links with valid GitHub anchors/site URLs | P1 | 100% | Exactly 12 links are present; all 8 README anchors were checked against section headings and external destinations use official site pages |
| 4 | Reorganize README badges, remove the security collapsible group, and place the YouTube demo badge in its place | P1 | 100% | Stack/platform/security/sponsor badges are ordered as requested; Go Report is omitted because the repository has no Go code |
| 5 | Verify Product Walkthrough GIFs against the five supplied files | P1 | 100% | SHA-256 hashes match all five supplied assets; README already embeds them |
| 6 | Correct project branding, attribution, copyright metadata and SPDX while retaining third-party notices | P0 | 100% | User-confirmed `site/install.sh` attribution is corrected; other Seif notices and MIT/SPDX notices are retained; app licensing check and website copyright validation pass |
| 7 | Verify macOS, Windows and Linux installer behavior, compatibility, verification, rollback, data preservation and commands | P0 | 100% | v0.1.32 release workflow and website CI verify Linux, Windows, and macOS artifacts without installing; the platform test suites pass |
| 8 | Add concise installation/security notice and sponsorship guidance to README, download site and docs | P1 | 100% | Consistent warning and active sponsor links; signing, checksum and provenance claims remain distinct |
| 9 | Reorder homepage desktop availability cards, platform quick install, warning, sponsor and links | P1 | 100% | Production homepage deployed and returns HTTP 200; current release cards, platform install controls, updater notice and sponsor are present |
| 10 | Align the dedicated download page with the same verified download/install experience | P1 | 100% | Production download route returns HTTP 200 with accessible OS tabs, updater notice, signing guidance, sponsorship and help |
| 11 | Verify and improve architecture documentation/README from actual code and IPC/data flows | P1 | 100% | Architecture diagram and command/event documentation match inspected source; local anchors and external links were checked |
| 12 | Optimize mobile layouts only, retaining desktop layout and accessibility | P1 | 100% | Homepage and download page pass 16 viewport checks at 320, 360, 375, 390, 414, 430, 768 and 1280 px with no document overflow; mobile CTA and asset-name wrapping updated |
| 13 | Synchronize README, website, docs, scripts, security/release claims and sponsor messaging | P1 | 100% | App and website changes are aligned; website PR is merged and production routes and updater notice verified |
| 14 | Run relevant lint, type, installer, frontend, Rust, security, REUSE, build, mobile and accessibility checks | P0 | 100% | Website and main-branch CI passed frontend/Rust tests, audits, CodeQL, security scans, Scorecard, coverage uploads, and macOS/Windows/Linux builds |
| 15 | Maintain this checklist, percentages, elapsed time, ETA and blockers | P0 | 100% | Checklist and progress were updated after implementation, tests, PR merges, and deployment; continue recording release recovery and final-report steps |
| 16 | DCO-sign commits, push authorized branches and verify GitHub Actions | P0 | 100% | DCO-signed website and app changes are merged to their `main` branches; all PR and main-branch checks passed |
| 17 | Deploy website to Vercel and verify routes, downloads, installers and responsive behavior | P0 | 100% | Main deployment completed successfully; production home, download and security routes return HTTP 200, and the one-time updater notice is live |
| 18 | After workstreams 1–17 reach 100%, diagnose Release #14/#13 and recover without duplicate release/tag | P0 (gated) | 100% | Failure/cancellation causes identified; later Release #20 succeeded, its v0.1.31 tag matches its commit, platform artifacts and signatures validated, and no duplicate run was created |
| 19 | Produce final execution report with task progress, tests, files, commits, CI, release, deployment and time | P0 | 100% | `docs/IMPROVEMENT_FINAL_REPORT.md` records individual task percentages, verification, commit IDs, release/deployment evidence, elapsed time, and remaining carryover |

## Audit notes

The notes below record the original 19-workstream master-plan snapshot. The dated follow-up at the end records the later OAuth fix, v0.1.32 release, and refreshed documentation state.

- The README Quick Install is now the first subsection of Download & First Launch, followed by the installation notice, support links, manual downloads, first-launch help and release verification.
- README now has exactly 12 navigation links. The security badge disclosure is removed, the YouTube demo badge occupies the former security-section position, and Go Report is omitted because this repository has no Go code.
- Homepage and download-page flows put current release cards first, followed by accessible OS tabs, the manual updater notice, platform-signing guidance, and sponsorship links. Website checks pass, and the site was inspected at all requested mobile widths plus 1280 px.
- All five README GIFs exactly match the five user-supplied files by SHA-256; no GIF replacement is needed.
- v0.1.31 Intel and Apple Silicon DMGs match the release manifest, report app bundle version 0.1.31 and `LSMinimumSystemVersion=10.13`, and pass strict codesign verification. The macOS installer now distinguishes Intel 10.13+ from Apple Silicon 11+ and rejects incompatible architecture/Rosetta selections.
- The user confirmed the Seif Hashish notice on `site/install.sh` is erroneous and that they wrote that installer. Its notice now names Muhammed Shareef M; the separate website template copyright notice remains Seif Hashish. The site checker has an explicit per-file expectation. App licensing validation passes for 612 source files and 999 workspace files; website checks validate per-file notices.
- `docs/INSTALLATION.md`, `docs/UPGRADE.md`, and `docs/RELEASE_VERIFICATION.md` were synchronized to the published v0.1.31 release at the time of the original report; see the current-version follow-up below.
- Both configured sponsor URLs returned HTTP 200 during this audit.
- Vercel's configured static-site build command (`npm run lint && npm run metrics && npm run check && npm test`) passes locally: 692 site checks, 44 macOS installer assertions, 16 Linux installer assertions, 10 security-metrics assertions, and platform-tab/keyboard/clipboard behavior.
- Frontend TypeScript, critical React hook lint, package audit, and all 120 frontend test files pass; local frontend LCOV is 91.08% line coverage. The current Codecov metrics snapshot reports 80.05% overall, 91.08% frontend, and 75.75% backend.
- Rust Clippy completes with existing warnings; `cargo llvm-cov --package minomeet --all-targets` passes 728 unit tests and 17 integration tests. The separate `llama-helper` suite passes 2 tests. Rust formatting checks pass for the changed test files; repository-wide formatting still warns on legacy files, as CI is configured to do.
- macOS v0.1.31 dry run passed with exact release-manifest SHA-256, Sigstore bundle, GitHub provenance, app version and bundle checks. It did not install or launch the app.
- Website PR #18 merged to `main` as `39d2c032e02fe25a42484bb23074b3cbeb4e9cff`; its Linux validation, macOS artifact verification, Windows PowerShell 5.1/7 and MSI verification, and Vercel production deployment all passed. Production home, download, and security routes return HTTP 200; the updater migration notice is present on the home and download pages.
- App PR #76 merged to `main` as `1d7f7c646ad3a35cf8464991f5bf877d4d372ea0`, retaining the DCO trailer. All PR and main-branch checks passed, including Rust CodeQL, cross-platform builds, Rust tests/Clippy, frontend tests, audits, secret scanning, REUSE, Scorecard, and Codecov coverage plus test-result uploads.
- Codecov logs confirm frontend test results and frontend/backend coverage reports were uploaded and queued; the main-branch report is at `https://app.codecov.io/github/shareefmx/minomeet/commit/1d7f7c646ad3a35cf8464991f5bf877d4d372ea0`. Last verified project coverage was 80.05%, above the requested 80% target; no coverage exclusions were changed.
- Main-branch workflows for `1d7f7c6` all completed successfully: Build Test (macOS ARM64, Windows x64, Linux DEB/AppImage), CI Quality & Tests, CodeQL (JavaScript, Actions, Rust), dependency/security scanning, REUSE/SPDX, SonarCloud, and Scorecard. Backend coverage uploaded to Codecov and was queued at `https://app.codecov.io/github/shareefmx/minomeet/commit/1d7f7c646ad3a35cf8464991f5bf877d4d372ea0`.
- Release #14 (`48639865397`) built every platform successfully, then failed validation because updater signature key ID `852B5932C6DD5802` did not match the embedded old public key ID `6F107EE53ED893FE`. The new key ID `4A2116F4E71DB7E9` is embedded in the v0.1.31 tag configuration; Release #20's signature-validation step passed with that configuration.
- Release #13 (`48617446792`) ended during the Intel macOS build after 45m06s. At its head, `build.yml` had a 45-minute timeout; no compiler failure was logged. The timeout was later raised to 150 minutes in DCO-signed commit `925423f`; Release #20's Intel build completed in about 61 minutes.
- Release #20 (`48769485000`) succeeded on `595c6427595177cf459a5e04054b8991fba1efc0`, which is the `v0.1.31` tag target. Its four platform build jobs and `validate-and-publish` job passed. The release contains 20 assets including macOS Intel/ARM DMGs and updater archives, Windows EXE/MSI, Linux DEB/AppImage, checksums, Sigstore bundle, SBOMs and provenance. The current main commit `1d7f7c6` is five commits ahead with documentation-only changes, so no duplicate release was triggered. Checksum, DMG, EXE, AppImage, DEB, and MSI download links returned HTTP 200.
- Prior Dependabot request audit: there are no open PRs in either repository. Of PRs #31–47 and #49, 11 are merged and 7 were closed without merge. The six single-package closed PRs are satisfied by versions at the requested level or a newer compatible replacement in current `main` (including DashMap, Tauri updater/plugin-fs/notification, and `zip` 9.0 superseding 4.6.1). PR #33's grouped update was partly replaced by PR #49 (compatible typography, Tauri CLI, and autoprefixer updates); its remaining package updates were not applied. The original PR #33 failed the frontend typecheck with missing `bun:test` declarations after its `@types/bun` update, and bundled major migrations for Next.js/React, Tailwind CSS, ESLint, and TypeScript. Those unmerged updates remain a separate dependency-migration carryover; no failed PR branch was merged and no PR remains open. BlockNote 0.57 was intentionally reverted to compatible 0.36.1 by signed commit `3c27516`.
- README navigation validation confirms 12 links and 8 resolving local anchors. Mobile navigation opens, updates its accessible label/`aria-expanded`, and closes with Escape in the browser viewport test.
- `cargo audit` exits successfully with 7 pre-allowed warnings for unmaintained or yanked crates with no available fixes; `cargo deny check advisories licenses sources` passes. The app and website diffs both pass a redacted Gitleaks stdin scan with no findings.
- Release #14 root cause: post-build validation rejected signatures produced with key ID `852B5932C6DD5802` because it differed from the embedded prior updater key ID `6F107EE53ED893FE`. The v0.1.31 tag configuration contains the migrated public key ID `4A2116F4E71DB7E9`; Release #20 passed the same signature-validation stage.
- Release #13 root cause: the Intel macOS job ended as cancelled after 45m06s at the configured 45-minute job timeout; logs show no compiler failure and GitHub reports no cancellation actor. The timeout was raised to 150 minutes, and the Intel build passed in Release #20 in about 61 minutes.
- At the time of the original report, `main` was five documentation-only commits ahead of the successful v0.1.31 release commit. A later OAuth fix was released as v0.1.32; see the follow-up below.

## Post-report follow-up — OAuth fix and v0.1.32 release (2026-12-12)

| Follow-up task | Progress | Verification |
|---|---:|---|
| Fix Google Calendar OAuth token exchange and false browser success | 100% | PR #80 merged as `2ca30c3d938edd16b1ef2c54844e7593a67834cb`; exchange and refresh requests use the configured client pair, retain PKCE/state checks, and show browser success only after credentials and account metadata persist. |
| Rebuild and publish the corrected application | 100% | Release workflow `48961022640` passed, including all four platform builds and release validation; v0.1.32 is published with 20 assets. |
| Confirm current main checks and coverage | 100% | CI, Build Test, CodeQL, security scans, fuzz, REUSE, Scorecard, and SonarCloud passed on main commit `2ca30c3`. Codecov reports 80.17% combined coverage (frontend 91.09%, backend 75.93%) with no coverage exclusions changed. |
| Refresh website release metadata and production cache | 100% | Website PR #20 merged as `754b20fc2dd6c9c1d39d050302f3a2ddf6b06160`; Vercel production deployment passed, release cache keys were advanced, and home/download/changelog/security routes return HTTP 200. |
| Synchronize release and OAuth documentation | 100% | DCO-signed commit `e895f432ea4ebf6fb408e4a6eff38257cfca9bfc` merged in PR #81 as `6e769ad7627a34540f7edeb440fdf042925f7ecb`; docs/license checks, all PR checks, and all main-branch workflows passed. |

**Follow-up progress:** 100% across five engineering tasks. **Remaining user verification:** install v0.1.32 and confirm Google Calendar sign-in after completing Google consent. This environment did not use a user Google account to perform that live sign-in. No OAuth credential value is stored in the repository.
