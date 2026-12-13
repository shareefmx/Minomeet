# Security Policy

## Reporting a Vulnerability Privately

The Minomeet project takes security and user privacy seriously. **Do not disclose security vulnerabilities through public GitHub issues, pull requests, or community forums.**

Report suspected vulnerabilities privately through **either** channel:
1. **GitHub Private Vulnerability Reporting (Preferred — Enabled):**  
   https://github.com/shareefmx/Minomeet/security/advisories/new
2. **Direct Security Contact (Email):**  
   Muhammed Shareef (`@shareefmx`) — `shareef@minomeet.in`

---

## Vulnerability Reporting Scope

### In Scope
- Minomeet AI desktop application (`Windows x64`, `macOS Apple Silicon`, `macOS Intel`, `Linux x64`).
- Tauri WebView IPC boundary (`frontend/src/` ↔ `frontend/src-tauri/src/`), local SQLite database handling, path containment, and export sanitization (`PDF`, `DOCX`, `Markdown`, HTML preview).
- OAuth 2.0 loopback flow (`calendar/oauth.rs`), encrypted token store (`AES-256-GCM`), OS Keychain integration, and API key isolation.
- Update verification (`latest.json`, Minisign updater signatures, release installer integrity) and bundled sidecars (`ffmpeg`, `llama-helper`).
- Minomeet companion website (`https://www.minomeet.in/`).

### Out of Scope
- Vulnerabilities exclusively inside third-party cloud LLM providers (`OpenAI`, `Anthropic`, `Google`, `Groq`, `OpenRouter`) or third-party meeting software (`Zoom`, `Google Meet`, `Microsoft Teams`).
- Versions predating `0.1.24` where fixes have already shipped in the latest supported release.
- Social engineering, volumetric denial of service against third-party infrastructure, or self-inflicted compromises where the attacker already holds OS administrator/root privileges.

---

## Information to Include

Please provide enough technical detail for reproduction and triage:
- Description of the vulnerability and affected component(s).
- Affected Minomeet version(s) and operating system/architecture.
- Clear step-by-step reproduction instructions or minimal proof of concept.
- Potential security or privacy impact.
- Suggested remediation or patch, if available.

**Privacy Hygiene:** Remove personal information, API keys, OAuth tokens, and private meeting recordings/transcripts before sending your report.

---

## Expected Response & Remediation Targets

Minomeet AI is currently maintained independently (`MAINTAINERS.md`). We target the following realistic response schedule, documented cleanly in [docs/VULNERABILITY_RESPONSE.md](docs/VULNERABILITY_RESPONSE.md):

- **Initial Acknowledgment:** Target within **48 hours** (guaranteed maximum **14 days**, consistent with OpenSSF Passing SLA).
- **Initial Triage & Severity Assessment:** Target within **7 days** of acknowledgment.
- **Prioritization by Severity:**
  - **Critical:** Immediate prioritization toward an emergency patched release.
  - **High:** Expedited remediation.
  - **Medium:** Prioritized remediation in an upcoming minor/patch release.
  - **Low:** Scheduled according to practical risk and release cadence.

---

## Coordinated Disclosure, Confidentiality & Reporter Credit

- **Reporter Confidentiality:** Private reports are kept confidential within the security triage workflow (`GOVERNANCE.md`) while fixes are developed, tested, and packaged. Personal contact details are never exposed without consent.
- **Coordinated Disclosure:** We coordinate release timing and public advisory publication with the reporter before publishing technical details.
- **Reporter Acknowledgment:** Eligible researchers who report qualifying vulnerabilities responsibly are credited (with prior opt-in consent, or anonymously on request) in the published GitHub Security Advisory and [SECURITY_ACKNOWLEDGMENTS.md](docs/SECURITY_ACKNOWLEDGMENTS.md).
- **Full Process Details:** See [docs/VULNERABILITY_RESPONSE.md](docs/VULNERABILITY_RESPONSE.md) for the complete 14-step response lifecycle and advisory publication template.

---

## Supported Versions & Cryptographic Update Verification

Only the latest stable release (`0.1.33`) actively receives security patches. Users on older `0.1.x` versions should upgrade forward following [docs/UPGRADE.md](docs/UPGRADE.md) and [docs/VERSION_SUPPORT.md](docs/VERSION_SUPPORT.md).

| Version | Security Support Status |
|---|---|
| `0.1.33` (Latest Stable) | Supported (active security & dependency fixes) |
| `0.1.24` – `0.1.32` | No security backports; upgrade to `0.1.33`. Versions through `0.1.30` require the one-time manual install described in [docs/UPGRADE.md](docs/UPGRADE.md); `0.1.31` and later support signed in-app updates. |
| `< 0.1.24` | Unsupported; manual upgrade required |

- **Cryptographic Signatures & Checksums:** In-app updates verify Minisign signatures against the repository public key configured in `frontend/src-tauri/tauri.conf.json`. The [`v0.1.33` release](https://github.com/shareefmx/Minomeet/releases/tag/v0.1.33) attaches `SHA256SUMS.txt`, its Sigstore bundle, SPDX and CycloneDX SBOMs, GitHub build provenance, and Tauri updater signature sidecars. Check the [release assets](https://github.com/shareefmx/Minomeet/releases/tag/v0.1.33) and [Minomeet Security page](https://minomeet.in/security/) for the exact files before relying on release evidence. Never disable updater signature verification or ignore a checksum mismatch.
- **Platform Signing Limits:** macOS builds are ad-hoc signed and not Apple notarized. Windows installers are not Authenticode signed. Verify the source and checksum before installation; do not remove macOS quarantine attributes or disable Windows SmartScreen. See the [installation guide](docs/INSTALLATION.md) and [troubleshooting guide](docs/TROUBLESHOOTING.md).
- **Privileged Access & 2FA Policy:** Maintainers and release/domain admins must follow [docs/AUTH_AND_2FA_POLICY.md](docs/AUTH_AND_2FA_POLICY.md) (TOTP, Passkeys, FIDO2, or WebAuthn; SMS-only 2FA prohibited).
- **Official Releases & Advisories:**
  - Releases: https://github.com/shareefmx/Minomeet/releases
  - Advisories: https://github.com/shareefmx/Minomeet/security/advisories

---

## Project Information

- **Website:** https://www.minomeet.in/
- **Repository:** https://github.com/shareefmx/Minomeet
- **Official Security Contact:** `shareef@minomeet.in`

Thank you for helping keep Minomeet AI and its users secure.
