# Project Continuity & Bus Factor Plan

This document defines operational recovery procedures, succession considerations, and an honest assessment of Minomeet AI's current bus factor.

## 1. Honest Bus Factor & OpenSSF Status Assessment

- **Current Actual Bus Factor:** **`1`** (all GitHub admin, release, signing, domain/DNS, and security responsibilities currently sit with a single individual: Muhammed Shareef / `@shareefmx`; see [MAINTAINERS.md](MAINTAINERS.md)).
- **OpenSSF Silver Status Guidance:**
  - `bus_factor` (`>= 2` active maintainers with commit/admin access): **Unmet** until at least one additional trusted maintainer holds active commit/recovery privileges and contributes regularly.
  - `access_continuity` (documented & verified recovery allowing another trusted individual to resume operations within 7 days): **Unmet** until offline encrypted succession escrow / GitHub emergency delegate + DNS/domain/signing recovery arrangements are established with a verified secondary holder.

## 2. Recovery Target: Resuming Operations Within 7 Days

The procedures below describe how project operations are structured so that, once a trusted Secondary Maintainer (or designated successor) is onboarded with encrypted recovery access, full operations can resume within **7 calendar days**.

| Operational Area | Current Control | 7-Day Recovery & Succession Procedure | Requires External / Legal / Manual Action? |
|---|---|---|---|
| **GitHub Repo Admin** | Owner `@shareefmx` | Transfer ownership or activate Secondary Maintainer with GitHub **Admin** role + GitHub account successor settings; failing that, fork `shareefmx/Minomeet` (MIT License allows clean fork) | Yes — adding trusted secondary Admin & configuring GitHub Account Successor |
| **Issue Management** | GitHub Issues (`shareefmx/Minomeet/issues`) | Secondary Maintainer with `Triage` / `Maintain` / `Admin` role continues triaging `.github/ISSUE_TEMPLATE/` reports | Yes — role assignment in GitHub Settings |
| **PR Review & Merging** | Protected `main` + CI checks | Secondary Maintainer merges PRs passing `ci.yml`, `dco.yml`, `codeql.yml`, `security.yml`, `fuzz.yml` | Yes — branch ruleset / maintainer grant |
| **Release Publishing** | `.github/workflows/release.yml` (manual dispatch) | Run `scripts/bump-version.mjs` + trigger `Release` workflow using repository Secrets | Yes — GitHub Actions access + repository secrets backup |
| **Domain Ownership (`minomeet.in`)** | Registrar account (`@shareefmx`) | Designated successor / Secondary Maintainer accesses registrar via offline recovery vault or legal succession authorization | Yes — registrar delegate/legal authorization |
| **DNS Management** | DNS provider for `minomeet.in` | Update DNS records (GitHub Pages / hosting records, verification TXT records) using registrar/DNS recovery kit | Yes — registrar/DNS delegate |
| **Website Deployment** | Sibling `minomeet-website-deploy` repo / host | Deploy static `site/` bundle via repository CI/hosting provider with collaborator access | Yes — collaborator invite on website repo/host |
| **CI/CD Infrastructure** | GitHub Actions workflows in `.github/workflows/` | All build/test/security pipelines live in Git; zero external self-hosted servers required | Minimal — runs natively on GitHub-hosted runners |
| **Signing & Updater Keys** | `TAURI_SIGNING_PRIVATE_KEY`, optional `GPG_PRIVATE_KEY`, optional DigiCert/Apple signing credentials; Google Desktop client ID and generated client secret are public app configuration | Restore encrypted Minisign updater key (`tauri.conf.json` `pubkey` cannot change silently without breaking updates), GPG key, and optional signing credentials from offline encrypted backup | **Critical manual arrangement** — offline encrypted key escrow with trusted delegate |
| **Security Incident Management** | `SECURITY.md` + GitHub Private Vulnerability Reporting | Secondary Maintainer with Security Admin access views Advisories and publishes patched releases | Yes — GitHub Security Manager / Admin role |
| **Backups & Source Recovery** | Git distributed clones + `git bundle` | Public MIT repo is mirrored across maintainer/contributor clones; periodic offline `git bundle` snapshot alongside encrypted secret escrow | Regular maintainer habit |

## 3. Private Recovery Checklist Template (Keep Offline — Never Commit Real Values)

Maintain the filled version of this template inside an encrypted password manager / offline encrypted volume shared with the designated backup maintainer or legal executor. **Never commit secrets, recovery codes, passwords, or keys to Git.**

```text
MINOMEET AI — PRIVATE CONTINUITY & RECOVERY KIT (TEMPLATE)
Last Verified Date: YYYY-MM-DD
Primary Maintainer: Muhammed Shareef (@shareefmx)
Designated Secondary Maintainer / Successor: [TBD — Full Name / GitHub Handle / Verified Email]

[ ] 1. GitHub Account Successor configured in GitHub Account Settings
[ ] 2. Secondary Admin collaborator invited on shareefmx/Minomeet and website repo
[ ] 3. Registrar & DNS (minomeet.in):
      - Registrar Provider Name: [e.g. ...]
      - Account Identifier (NOT password): [...]
      - Emergency Delegate / MFA Recovery Codes stored in: [Encrypted Vault Location]
[ ] 4. Website Hosting Access:
      - Repo / Host: [minomeet-website-deploy / ...]
      - Collaborator Role Verified: [Yes/No]
[ ] 5. Release & Updater Signing Secrets (Encrypted Offline Backup):
      - TAURI_SIGNING_PRIVATE_KEY + Password (matches pubkey in tauri.conf.json)
      - GPG_PRIVATE_KEY + Passphrase (when enabled for SHA256SUMS.txt.asc)
      - OAuth Desktop Client IDs & Secret references (MINOMEET_GOOGLE_CLIENT_*, MINOMEET_MICROSOFT_*)
      - Optional Windows/Apple signing accounts (if enrolled later)
[ ] 6. Offline Git Mirror Snapshot:
      - Backup command: git bundle create minomeet-backup-YYYYMMDD.bundle --all
[ ] 7. 7-Day Emergency Drill Completed:
      - Date Tested: [TBD]
      - Verified by: [TBD]
```
