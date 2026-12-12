# Version Support & Maintenance Policy

This policy defines how Minomeet AI versions, security fixes, release channels, and backward compatibility are maintained for an independently maintained open-source desktop application.

---

## 1. Versioning Scheme

Minomeet AI adheres to [Semantic Versioning (`MAJOR.MINOR.PATCH`)](https://semver.org/):
- **`0.1.x` (Current Pre-1.0 Production Series):** Regular feature, security, packaging, and bug-fix patch increments (`0.1.24`, `0.1.25`, ..., `0.1.32`) maintaining forward-compatible local data storage.
- **Version Synchronization:** App version parity is enforced across `frontend/package.json`, `frontend/src-tauri/tauri.conf.json`, `frontend/src-tauri/Cargo.toml`, and `CHANGELOG.md` via `scripts/bump-version.mjs`, `scripts/verify-release.mjs`, and `scripts/check-docs.mjs`.

---

## 2. Supported Versions & Maintenance Windows

As an independently maintained MIT project, maintenance focus concentrates on the latest release branch rather than long-term backporting of multiple historical `0.1.x` branches.

| Version Range | Support Status | Security Updates & Bug Fixes | Notes |
|---|---|---|---|
| **Latest Stable (`0.1.32`)** | **Actively Supported** | Security patches, bug fixes, dependency updates, signed `latest.json` releases | Supported across Windows x64, macOS Apple Silicon, macOS Intel, and Linux x64 (`.deb` / `.AppImage`) |
| **`0.1.24` – `0.1.31`** | **Upgrade Supported (EOL for patches)** | No backported patch builds; upgrade forward to `0.1.32+` | Eligible for signed in-app updater (`latest.json` + Minisign `.sig`) or manual installer |
| **`0.1.0` – `0.1.23`** | **Unsupported (Legacy)** | No patches or signed updater manifests (`latest.json`) | Manual upgrade required; forward SQLite & preference migrations still preserve user data |

**v0.1.31 updater-key transition:** Install the latest release manually once from any version through v0.1.30. Those older apps cannot verify an update signed by the updater key introduced in v0.1.31. Installing over the existing app preserves user data; in-app updates work again after v0.1.31 or later is installed. See the [upgrade guide](UPGRADE.md#one-time-v031-updater-key-migration).

---

## 3. Release Cadence & End-of-Life (EOL)

- **Patch Releases (`0.1.x`):** Released on demand for bug fixes, platform packaging fixes, and dependency/security updates.
- **Critical Security Fixes:** Private advisories reported via [SECURITY.md](../SECURITY.md) are targeted for acknowledgment within **14 days** and patched cleanly in the next release on `main` (users upgrade forward to receive fixes).
- **Advance Notice of Breaking Data Changes:** Any future change requiring manual migration or dropping support for legacy schemas (`20250916100000` onward) will be documented in [CHANGELOG.md](../CHANGELOG.md) and [UPGRADE.md](UPGRADE.md) prior to release, with automatic pre-migration SQLite snapshots created before schema updates.

---

## 4. Compatibility & Migration Guarantees

1. **Forward Schema Compatibility:** Existing SQLite meeting records (`meetings`, `transcripts`, `summary_processes`, `meeting_notes`, `settings`, `calendar_accounts`, `interpreter_*`) migrate forward automatically (`sqlx::migrate!`) with an atomic pre-migration backup (`meeting_minutes.sqlite.pre-upgrade-*.bak`).
2. **Preferences & Legacy Files:** Legacy `RecordingPreferences` JSON keys (`device_selection_version`, audio capture mode aliases) and `meeting_minutes.db` files migrate forward without deleting user folders or models.
3. **Downgrades:** Running an older Minomeet binary against a newer migrated SQLite database is **not supported**; see [UPGRADE.md](UPGRADE.md#7-breaking-changes--unsupported-downgrades).
