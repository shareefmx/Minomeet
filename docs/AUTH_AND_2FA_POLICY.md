<!-- SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors -->
<!-- SPDX-License-Identifier: MIT -->

# Authentication & Two-Factor Authentication Policy (`secure_2FA`)

Minomeet AI requires cryptographically based two-factor authentication (2FA) for **all** accounts holding privileged repository, release, signing, website hosting, or domain administration access.

---

## 1. Approved & Prohibited 2FA Methods

| Factor Type | Allowed for Privileged Access? | Notes |
|---|---|---|
| **FIDO2 / WebAuthn Security Keys** (YubiKey, hardware passkeys) | **Recommended (Phishing-Resistant)** | Highest assurance for GitHub Admin, Release Signing, DNS Registrar, and Vercel hosting accounts. |
| **Synced / Device Passkeys** (WebAuthn platform authenticator) | **Recommended (Phishing-Resistant)** | Acceptable cryptographic hardware-backed WebAuthn alternative. |
| **TOTP Authenticator Apps** (RFC 6238 HMAC-OTP apps) | **Allowed** | Cryptographically derived time-based one-time passcodes stored offline cleanly. |
| **SMS / Voice / Email-Only Codes** | **Prohibited as Primary/Sufficient 2FA** | Vulnerable to SIM-swapping and carrier interception; **not** accepted to satisfy `secure_2FA`. |

---

## 2. Covered Privileged Systems

1. **GitHub (`shareefmx/Minomeet`):** Repository admins, maintainers with push/merge/release privileges, GitHub Actions secrets/environment approvers, and Security Advisory managers.
2. **Website Hosting & Domain (`minomeet.in`):** Registrar, DNS control panel, and Vercel deployment collaborators (`minomeet-website` / `minomeet-website-deploy`).
3. **Artifact Signing & OAuth Apps:** Holders of offline GPG signing keys (`scripts/sign-release-offline.sh`), `TAURI_SIGNING_PRIVATE_KEY` backups, and Google/Microsoft OAuth developer consoles.

---

## 3. Verification Status & Required Maintainer Actions (`secure_2FA`)

- **Repository Policy Status:** Formal policy published here and referenced in [`SECURITY.md`](../SECURITY.md) and [`MAINTAINERS.md`](../MAINTAINERS.md).
- **Live Verification Limitation:** The public GitHub REST API (`/users/shareefmx`) intentionally returns `two_factor_authentication: null` without organization/account private audit scope. Additionally, `shareefmx/Minomeet` is a personal-user repository rather than a GitHub Organization (where org-wide *"Require two-factor authentication for everyone in your organization"* policy enforcement can be verified via org API/settings).
- **Manual Maintainer Actions Required:**
  1. Confirm and maintain active **TOTP / FIDO2 / Passkey** 2FA on `@shareefmx` GitHub, DNS registrar, Vercel, Google Cloud, and Azure accounts (never store SMS-only as primary 2FA, and keep backup recovery codes strictly offline).
  2. When expanding into a GitHub Organization or adding co-maintainers (`bus_factor >= 2`), enable GitHub's organization-wide *"Require two-factor authentication"* setting cleanly and verify each maintainer's cryptographic 2FA compliance before granting commit/admin access.
