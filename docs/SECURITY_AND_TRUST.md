<!--
SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
SPDX-License-Identifier: MIT
-->

# Minomeet AI — Security & Trust Center

This document serves as the central transparent ledger for Minomeet AI's automated security posture, certification status, release integrity verification, dependency governance, and known limitations.

---

## 1. Automated Security & Certification Status

| Program / Integration | Current State | Verification Mechanism & Scope | Link |
|---|---|---|---|
| **OpenSSF Scorecard** | Active | Weekly automated & CI-triggered supply-chain check (`ossf/scorecard-action`) scanning workflows, lockfiles, fuzzing, permissions, binary artifacts, and signed releases | [Scorecard Viewer](https://scorecard.dev/viewer/?uri=github.com/shareefmx/Minomeet) |
| **OpenSSF Best Practices** | **Silver Achieved** (`Project 17654`) | Passing (`100%`) and Silver (`100%`) self-certified criteria; Gold progress and honest blockers tracked openly in [`OPENSSF_GOLD_COMPLIANCE_REPORT.md`](OPENSSF_GOLD_COMPLIANCE_REPORT.md) | [Project 17654](https://www.bestpractices.dev/projects/17654) |
| **GitHub CodeQL** | Active | Automated SAST across `javascript-typescript`, `rust`, and `actions` on every push, PR, and daily cron | [CodeQL Workflow](../.github/workflows/codeql.yml) |
| **Semgrep CE, Gitleaks & OSV-Scanner** | Active | Daily & push static rules, full-history secret scanning, `cargo audit`, `pnpm audit`, `cargo deny`, and `osv-scanner` | [Security Workflow](../.github/workflows/security.yml) |
| **FSFE REUSE (3.3)** | **Compliant** | Machine-readable per-file SPDX headers + [`REUSE.toml`](../REUSE.toml) + [`LICENSES/`](../LICENSES/) | [REUSE API](https://api.reuse.software/info/github.com/shareefmx/Minomeet) |
| **Codecov** | Active | Automated frontend (`bun test --coverage`) and Rust (`cargo-llvm-cov`) LCOV upload; current local measurements and limits are tracked in [`QUALITY_REPORT.md`](QUALITY_REPORT.md) | [Codecov Dashboard](https://codecov.io/gh/shareefmx/Minomeet) |
| **Fuzzing (`cargo-fuzz` + `fast-check`)** | Active | Continuous ASan boundary tests, LibFuzzer targets (`fuzz_audio_processing`, `fuzz_transcript_json`, `fuzz_path_url_input`), and TypeScript property-based fuzzing | [Fuzz Workflow](../.github/workflows/fuzz.yml) |
| **SonarQube Cloud** | Configured *(awaiting owner account & `SONAR_TOKEN`)* | Quality gate, maintainability, reliability, and security hotspot scan via [`.github/workflows/sonarcloud.yml`](../.github/workflows/sonarcloud.yml) & [`sonar-project.properties`](../sonar-project.properties) | [`sonar-project.properties`](../sonar-project.properties) |

> **Important Distinction:** Automated static analyzers (`CodeQL`, `Scorecard`, `Semgrep`), self-attestation ledgers (`OpenSSF Best Practices`), and build provenance attestations do **not** replace an independent third-party penetration test or OS vendor code signing.

---

## 2. Release Integrity, Provenance & Verification

Every official release produced by [`.github/workflows/release.yml`](../.github/workflows/release.yml) publishes:
- **`SHA256SUMS.txt`**: SHA-256 digests across macOS Apple Silicon (`.dmg`), macOS Intel (`.dmg`), Windows x64 (`.msi`, `.exe`), and Linux x64 (`.deb`, `.AppImage`).
- **Keyless Sigstore Cosign bundle (`SHA256SUMS.txt.sigstore.json`)**: OIDC-bound transparency-log signature tying `SHA256SUMS.txt` to `.github/workflows/release.yml`.
- **GitHub Artifact Attestations & in-toto Provenance (`*.intoto.jsonl`)**: SLSA build provenance (`actions/attest-build-provenance`, **SLSA Build Level 2** on hosted GitHub Actions runners) proving installers were compiled cleanly from the exact tagged GitHub commit.
- **SBOMs (`minomeet-sbom.spdx.json` & `minomeet-sbom.cdx.json`)**: Software Bill of Materials in SPDX 2.3 and CycloneDX 1.5 JSON formats.

### Verifying Downloaded Releases

```bash
# 1. Verify installer SHA-256 checksum
shasum -a 256 -c SHA256SUMS.txt --ignore-missing

# 2. Verify Sigstore Cosign OIDC signature on SHA256SUMS.txt
cosign verify-blob \
  --bundle SHA256SUMS.txt.sigstore.json \
  --certificate-identity-regexp "^https://github\.com/shareefmx/Minomeet/\.github/workflows/release\.yml@" \
  --certificate-oidc-issuer "https://token.actions.githubusercontent.com" \
  SHA256SUMS.txt

# 3. Verify GitHub Build Provenance attestation
gh attestation verify Minomeet_*.dmg --repo shareefmx/Minomeet
```

### OS Code Signing Limitations
- **macOS:** Builds use free ad-hoc signing (`signingIdentity: "-"`) and are **not** Apple Developer ID signed or Apple-notarized. Always verify `SHA256SUMS.txt`, Sigstore Cosign, or `gh attestation verify` before approving via Privacy & Security.
- **Windows:** Installers are **unsigned** (`SmartScreen` prompt expected until Authenticode signing such as SignPath Foundation is added).

See [`RELEASE_VERIFICATION.md`](RELEASE_VERIFICATION.md) and [`MACOS_SIGNING_AND_DISTRIBUTION_REPORT.md`](MACOS_SIGNING_AND_DISTRIBUTION_REPORT.md) for full details.

---

## 3. Privacy & Local Data Architecture

- **Zero visible meeting bots:** Captures system + mic audio locally (`CoreAudio` tap on macOS, WASAPI on Windows, PulseAudio/PipeWire on Linux).
- **On-device STT & Local LLM:** Uses Whisper / Parakeet TDT INT8 on-device and built-in `llama-helper` (`Qwen 3.5` GGUF) with zero cloud transmission unless you explicitly configure a cloud AI provider.
- **Credential storage:** Cloud AI API keys stay in OS Keychain / Credential Store (`summary/keychain.rs`); calendar OAuth tokens use PKCE over local loopback and AES-256-GCM encryption at rest (`0600` permissions) or OS Keychain.
- **No third-party telemetry:** Outbound connections happen only for user-initiated model downloads, calendar sync, optional cloud AI inference, or GitHub update checks.

See [`PRIVACY_ARCHITECTURE.md`](PRIVACY_ARCHITECTURE.md), [`SECURITY_ARCHITECTURE.md`](SECURITY_ARCHITECTURE.md), and [`THREAT_MODEL.md`](THREAT_MODEL.md).

---

## 4. Vulnerability Disclosure

Please report security issues privately via [GitHub Private Vulnerability Reporting](https://github.com/shareefmx/Minomeet/security/advisories/new) — **never** in public issues. See [`SECURITY.md`](../SECURITY.md) and [`VULNERABILITY_RESPONSE.md`](VULNERABILITY_RESPONSE.md) for response SLAs and [`SECURITY_ACKNOWLEDGMENTS.md`](SECURITY_ACKNOWLEDGMENTS.md) for researcher credit.

---

## 5. Known Limitations & Open Gold Criteria

- **Single maintainer (`bus_factor = 1`):** Repository currently has one active maintainer (`@shareefmx`), keeping `Code-Review`, `bus_factor`, and `contributors_unassociated` honestly unmet until external independent co-maintainers join ([`MAINTAINERS.md`](MAINTAINERS.md), [`GOVERNANCE.md`](GOVERNANCE.md)).
- **Transitive Rust maintenance notices:** The current `main` Scorecard snapshot predates `quality/2026-12-08`. That branch upgrades SQLx to 0.9.1, resolves the vulnerable SQLite/RSA lock entries, and leaves four unmaintained Rust advisories (`chrono`, `zbus_names`, `zvariant`, and `zvariant_derive`) with no patched versions listed. The MSRV rises to Rust 1.94; review this before merge. See [`QUALITY_REPORT.md`](QUALITY_REPORT.md) and [`DEPENDENCY_SECURITY.md`](DEPENDENCY_SECURITY.md).
- **OSS-Fuzz eligibility:** Minomeet compiles `cargo-fuzz` continuously in CI (`.github/workflows/fuzz.yml`); upstream Google OSS-Fuzz inclusion is not claimed unless formally accepted.
- **Branch protection & Scorecard `Maintained`:** Repository was created on `2026-11-18` (`< 90` days old, so Scorecard `Maintained` remains `0` until `2027-02-16`); GitHub branch protection ruleset steps are documented for repository admin activation.
