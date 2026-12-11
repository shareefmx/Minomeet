<!-- SPDX-License-Identifier: MIT -->

# Minomeet improvement execution checklist

This checklist tracks the work requested in `Minomeet_Improvement_Master_Prompt.md`, the supplied README prompt, the earlier README badge/GIF request, and the gated release-recovery extension. Percentages measure verified completion of each workstream; the overall percentage is the arithmetic mean of the 19 workstream values, rounded to the nearest whole percent. A workstream is complete only when its stated acceptance checks pass.

## Status

- Started: 2026-12-11 (Asia/Kolkata)
- Current task: finish security review, create DCO-signed pull requests, and verify cross-platform CI
- Overall verified completion: **74%** (arithmetic mean of the 19 workstream values)
- Completed workstreams: **7 / 19** (README hierarchy/navigation/badges, supplied GIF verification, attribution/SPDX, installation guidance, and mobile viewport behavior)
- Remaining workstreams: **13 / 19**
- Elapsed time: **42 minutes** from resumed work at 22:53 IST; time before this resumed context is not available
- Estimated remaining time: **1–3 hours**, depending on GitHub CI and Vercel deployment
- Current blockers: cross-platform GitHub installer checks, app CI, production deployment, and gated release recovery are still pending
- Working copies: isolated worktrees based on current `origin/main`; the user's pre-existing dirty checkout is untouched

## Checklist

| # | Workstream | Priority | Progress | Acceptance evidence |
|---:|---|---|---:|---|
| 1 | Analyze repository, install/release paths, architecture, website, documentation and CI | P0 | 90% | Source inventory, verified data flows, platform/release behavior and baseline status documented; release recovery is gated until workstreams 1–17 complete |
| 2 | Move README Quick Install under Download & First Launch, remove duplicate install guidance | P1 | 100% | One cohesive install section with verified download, first-launch and upgrade guidance |
| 3 | Add exactly 12 meaningful README navigation links with valid GitHub anchors/site URLs | P1 | 100% | Exactly 12 links are present; all 8 README anchors were checked against section headings and external destinations use official site pages |
| 4 | Reorganize README badges, remove the security collapsible group, and place the YouTube demo badge in its place | P1 | 100% | Stack/platform/security/sponsor badges are ordered as requested; Go Report is omitted because the repository has no Go code |
| 5 | Verify Product Walkthrough GIFs against the five supplied files | P1 | 100% | SHA-256 hashes match all five supplied assets; README already embeds them |
| 6 | Correct project branding, attribution, copyright metadata and SPDX while retaining third-party notices | P0 | 100% | User-confirmed `site/install.sh` attribution is corrected; other Seif notices and MIT/SPDX notices are retained; app licensing check and website copyright validation pass |
| 7 | Verify macOS, Windows and Linux installer behavior, compatibility, verification, rollback, data preservation and commands | P0 | 85% | macOS v0.1.31 dry run verifies checksum, Sigstore, provenance and app bundle; 44 macOS and 16 Linux installer tests pass; Windows/Linux runner verification is pending |
| 8 | Add concise installation/security notice and sponsorship guidance to README, download site and docs | P1 | 100% | Consistent warning and active sponsor links; signing, checksum and provenance claims remain distinct |
| 9 | Reorder homepage desktop availability cards, platform quick install, warning, sponsor and links | P1 | 90% | Local browser shows release cards first, then platform install controls, warning and sponsor; CI/deployment remain pending |
| 10 | Align the dedicated download page with the same verified download/install experience | P1 | 90% | Cards, accessible OS tabs, updater notice, signing, sponsorship and help match; CI/deployment remain pending |
| 11 | Verify and improve architecture documentation/README from actual code and IPC/data flows | P1 | 95% | Architecture diagram and command/event documentation match inspected source; final link/anchor check remains |
| 12 | Optimize mobile layouts only, retaining desktop layout and accessibility | P1 | 100% | Homepage and download page pass 16 viewport checks at 320, 360, 375, 390, 414, 430, 768 and 1280 px with no document overflow; mobile CTA and asset-name wrapping updated |
| 13 | Synchronize README, website, docs, scripts, security/release claims and sponsor messaging | P1 | 90% | Cross-file claims and links reviewed; remote CI and production verification remain |
| 14 | Run relevant lint, type, installer, frontend, Rust, security, REUSE, build, mobile and accessibility checks | P0 | 85% | Local website, frontend, Rust, licensing, secret scan and mobile checks pass; cross-platform GitHub CI remains |
| 15 | Maintain this checklist, percentages, elapsed time, ETA and blockers | P0 | 90% | Updated with verified local results; update again after CI, deployment and release recovery |
| 16 | DCO-sign commits, push authorized branches and verify GitHub Actions | P0 | 0% | Every new commit has sign-off; remote commit and required workflows verified |
| 17 | Deploy website to Vercel and verify routes, downloads, installers and responsive behavior | P0 | 0% | Production deployment and live-route checks pass |
| 18 | After workstreams 1–17 reach 100%, diagnose Release #14/#13 and recover without duplicate release/tag | P0 (gated) | 0% | Logs/root causes assessed; latest eligible workflow/assets verified or a concrete blocker recorded |
| 19 | Produce final execution report with task progress, tests, files, commits, CI, release, deployment and time | P0 | 0% | Report reflects verified evidence and all remaining issues |

## Audit notes

- The README Quick Install is now the first subsection of Download & First Launch, followed by the installation notice, support links, manual downloads, first-launch help and release verification.
- README now has exactly 12 navigation links. The security badge disclosure is removed, the YouTube demo badge occupies the former security-section position, and Go Report is omitted because this repository has no Go code.
- Homepage and download-page flows put current release cards first, followed by accessible OS tabs, the manual updater notice, platform-signing guidance, and sponsorship links. Website checks pass, and the site was inspected at all requested mobile widths plus 1280 px.
- All five README GIFs exactly match the five user-supplied files by SHA-256; no GIF replacement is needed.
- v0.1.31 Intel and Apple Silicon DMGs match the release manifest, report app bundle version 0.1.31 and `LSMinimumSystemVersion=10.13`, and pass strict codesign verification. The macOS installer now distinguishes Intel 10.13+ from Apple Silicon 11+ and rejects incompatible architecture/Rosetta selections.
- The user confirmed the Seif Hashish notice on `site/install.sh` is erroneous and that they wrote that installer. Its notice now names Muhammed Shareef M; the separate website template copyright notice remains Seif Hashish. The site checker has an explicit per-file expectation. App licensing validation passes for 612 source files and 999 workspace files; website checks validate per-file notices.
- `docs/INSTALLATION.md`, `docs/UPGRADE.md`, and `docs/RELEASE_VERIFICATION.md` are being synchronized to the published v0.1.31 release and its attached evidence.
- Both configured sponsor URLs returned HTTP 200 during this audit.
- Vercel's configured static-site build command (`npm run lint && npm run metrics && npm run check && npm test`) passes locally: 692 site checks, 44 macOS installer assertions, 16 Linux installer assertions, 10 security-metrics assertions, and platform-tab/keyboard/clipboard behavior.
- Frontend TypeScript, critical React hook lint, package audit, and all 120 frontend test files pass; local frontend LCOV is 91.08% line coverage. The current Codecov metrics snapshot reports 80.05% overall, 91.08% frontend, and 75.75% backend.
- Rust Clippy completes with existing warnings; `cargo llvm-cov --package minomeet --all-targets` passes 728 unit tests and 17 integration tests. The separate `llama-helper` suite passes 2 tests. Rust formatting checks pass for the changed test files; repository-wide formatting still warns on legacy files, as CI is configured to do.
- macOS v0.1.31 dry run passed with exact release-manifest SHA-256, Sigstore bundle, GitHub provenance, app version and bundle checks. It did not install or launch the app.
- Website Vercel config uses the verified static-site command and `site` output directory; production deployment and route checks remain pending.
- README navigation validation confirms 12 links and 8 resolving local anchors. Mobile navigation opens, updates its accessible label/`aria-expanded`, and closes with Escape in the browser viewport test.
- `cargo audit` exits successfully with 7 pre-allowed warnings for unmaintained or yanked crates with no available fixes; `cargo deny check advisories licenses sources` passes. The app and website diffs both pass a redacted Gitleaks stdin scan with no findings.
