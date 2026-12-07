# Minomeet AI Roadmap (December 2026 – December 2027)

This roadmap outlines Minomeet AI's planned engineering, security, compliance, and community milestones over the next 12 months.

> **Disclaimer:** Items are categorized as **Confirmed Commitments** (in active engineering/compliance scope) vs. **Exploratory Research** (dependent on feasibility, hardware testing, or community feedback). Delivery dates may shift based on bug triage, security priorities, and contributor capacity.

---

## Quarterly Milestones

### Q1 (December 2026 – February 2027) — Stability, Security Hardening & OpenSSF Silver Foundations
**Confirmed Commitments:**
- Complete and verify OpenSSF Silver Basics governance, DCO (`git commit -s`), continuity planning, architecture/threat-model docs, WCAG 2.2 AA accessibility improvements, and foundational i18n architecture (`en` default + initial locale catalogs).
- Validate live GitHub Actions CodeQL (`javascript-typescript`, `actions`, `rust`), Semgrep CE, Gitleaks, AddressSanitizer (`fuzz.yml`), SPDX/CycloneDX SBOMs, and SLSA Artifact Attestations across real CI runs.
- Fix remaining React ESLint style/type issues (`no-explicit-any` reduction) and Rust Clippy warnings incrementally without suppressing rules.
- Verify clean installer execution and runtime regressions across macOS ARM64/Intel, Windows x64, and Linux `.deb` / AppImage.

**Exploratory:**
- Evaluate SignPath Foundation OSS Windows signing approval or Microsoft Store (MSIX) packaging to eliminate SmartScreen warnings cleanly.

### Q2 (March 2027 – May 2027) — Cross-Platform Polish, Package Distribution & Bus Factor Growth
**Confirmed Commitments:**
- Onboard at least one trusted **Secondary Maintainer** (`MAINTAINERS.md`) and verify 7-day access continuity recovery drills (`docs/CONTINUITY.md`) to raise the project bus factor from `1` to `>= 2`.
- Add automated Playwright end-to-end UI + `axe-core` accessibility regression runs in CI against built web/frontend views.
- Harden cross-platform secret storage using `keyring` across Windows Credential Manager and Linux Secret Service so non-macOS systems avoid SQLite key storage.
- Expand verified community translations (starting with Malayalam, Hindi, Tamil, Spanish, German, French, Japanese, Korean, Arabic).

**Exploratory:**
- GPG-signed APT repository (`minomeet-archive-keyring`) or Flathub / Snap packaging exploration (`io.github.shareefmx.Minomeet`).
- Winget (`winget-pkgs`) community manifest automation.

### Q3 (June 2027 – August 2027) — Transcription Accuracy, Local AI Performance & Accessibility
**Confirmed Commitments:**
- Expand Rust & frontend behavioral test coverage across audio recovery, model download state machines, and export generators (`PDF`, `DOCX`, `Markdown`).
- Upgrade transitive Rust and npm dependencies as upstream `tauri`, `sqlx`, `ort`, and editor packages stabilize to clear remaining non-exploitable advisory debt.
- Conduct full keyboard-only & screen-reader (VoiceOver / NVDA) accessibility pass across recording, notes editor, and onboarding wizard.

**Exploratory:**
- Evaluate speaker diarization improvements on-device and optional encrypted SQLite database support (e.g., SQLCipher evaluation without breaking existing `meeting_minutes.sqlite` data).
- Evaluate Apple Developer ID notarization once project sponsorship sustains annual membership costs.

### Q4 (September 2027 – December 2027) — Ecosystem Extensibility & Silver Verification
**Confirmed Commitments:**
- Review and resolve all actionable OpenSSF Silver criteria (`bus_factor`, `access_continuity`, dependency hygiene, and coverage milestones).
- Publish an annual security & dependency audit review covering `docs/THREAT_MODEL.md` and `docs/CRYPTOGRAPHY.md`.
- Maintain strict backward compatibility and non-destructive migrations for all local user meeting archives.

**Exploratory:**
- Optional community template sharing format validation (safe schema-validated JSON MOM templates).

---

## Intentionally Out of Scope

To protect Minomeet's privacy-first, open-source identity, the following are **not** planned:
- **Bot-based meeting attendance** (joining Zoom/Meet/Teams as a virtual participant).
- **Mandatory user accounts, logins, or cloud subscriptions** to record, transcribe, or read local meetings.
- **Collection or upload of user recordings, transcripts, or analytics** to third-party telemetry servers.
- **Automatic credential/key transmission** during backup exports or bug reporting.
