# Upgrade Guide — Minomeet AI

**Latest Stable Release (verified 2026-12-13):** `0.1.33`
**Related Policies:** [Version Support Policy](VERSION_SUPPORT.md) · [Changelog](../CHANGELOG.md) · [Security Policy](../SECURITY.md)

Minomeet AI is designed so you can upgrade between releases **without losing local meetings, transcripts, summaries, action items, audio recordings, downloaded AI/speech models, preferences, calendar connections, or API credentials**.

## One-time v0.1.31 updater-key migration

The v0.1.31 release introduced Tauri updater public key ID `4A2116F4E71DB7E9`; v0.1.33 is the latest release using that key. Any installation through v0.1.30 has the previous key embedded and cannot accept an in-app update signed by the new key. Download the latest official platform package, verify it against that release's `SHA256SUMS.txt`, and install it manually over the existing application once. Do not uninstall the app or delete application data. After v0.1.31 or later is installed, future signed in-app updates can be installed normally.

This is a signing-key transition, not a database reset. Meeting data, recordings, models, preferences, and credentials remain in their existing user data locations when the installer replaces the application. See the platform-specific steps below and the [release verification guide](RELEASE_VERIFICATION.md).

---

## 1. Supported Upgrade Paths

| Installed Version | Target Version | Recommended Upgrade Method | Data Preservation |
|---|---|---|---|
| **Any version through `0.1.30`** (all platforms) | **`0.1.33`** | One-time manual install of the latest official package after checking `SHA256SUMS.txt`; the older in-app updater cannot verify the new signing key | Preserved when installing over the existing app; automatic pre-migration `.bak` SQLite snapshot; do not uninstall or delete app data |
| **`0.1.31+`** (macOS ARM64/Intel, Windows x64, Linux x64 `.AppImage`) | Future releases | Signed in-app update via **About → Check for Updates → Install Update** (Minisign verified) or manual installer | Preserved + automatic pre-migration `.bak` SQLite snapshot |
| **`0.1.31+`** (Linux x64 `.deb`) | Future releases | Manual `sudo apt install ./Minomeet_<version>_amd64.deb` | Preserved + automatic pre-migration `.bak` SQLite snapshot |
| **Legacy `meeting_minutes.db`** | **`0.1.31`** | One-time manual installer, then automatic legacy `.db` import and forward SQLite migrations | Legacy data imported; automatic pre-migration `.bak` snapshot |

---

## 2. How to Check Your Installed Version

1. Open Minomeet and click **About** at the bottom of the left sidebar (also shown at the bottom of the sidebar footer).
2. Inside the **About** modal, the release badge displays your active desktop version.

---

## 3. Automatic & Interactive In-App Updates

1. **Startup Check:** When **Notify me about new versions on startup** is enabled (default `ON` in **Settings → General** or **About**), Minomeet checks GitHub once per session without sending personal data.
2. **Manual Check & Signed Install:**
   - Open **About** → click **Check for Updates**.
   - If a newer release exists, Minomeet displays your current version vs. the new version and expandable **Release Notes**.
   - In the desktop app on supported auto-updater targets, click **Install Update**. Minomeet streams download progress, **verifies the Minisign cryptographic signature** against the embedded public key in `tauri.conf.json`, installs the replacement binary, and relaunches.
   - Verification is **never bypassed**—if a signature or archive hash check fails, Minomeet rejects the package and shows manual recovery steps.

The previous signing key embedded in v0.1.30 and earlier cannot verify updater signatures made with the key introduced in v0.1.31. Use the one-time manual installation above to move to v0.1.33; do not weaken or bypass signature verification. The new embedded key verifies in-app updates from v0.1.31 onward.

---

## 4. Platform-Specific Manual Upgrade Procedures

Download from [minomeet.in/download](https://minomeet.in/download/) or [GitHub Releases](https://github.com/shareefmx/Minomeet/releases/latest). Check the [security page](https://minomeet.in/security/) for the verification files attached to that exact release. As of 2026-12-13, the current `v0.1.33` release includes `SHA256SUMS.txt`, a Sigstore manifest bundle, SPDX and CycloneDX SBOMs, and a GitHub build provenance bundle.

### macOS (Apple Silicon `aarch64` & Intel `x64`)
1. Quit Minomeet completely (`Cmd+Q`).
2. Verify the downloaded DMG checksum against `SHA256SUMS.txt`:
   ```bash
   shasum -a 256 Minomeet_<version>_aarch64.dmg   # or x64.dmg
   ```
3. Open the DMG and replace **Minomeet.app** inside `/Applications`. *(Do not delete your `~/Library/Application Support/ai.minomeet.desktop/` or recordings folders.)*
4. **Ad-hoc signature note:** macOS builds are ad-hoc signed and not notarized. After checking the source and checksum, follow **System Settings → Privacy & Security → Open Anyway** if macOS blocks the first launch ([Apple instructions](https://support.apple.com/en-us/102445)). If macOS says the app is damaged or the checksum does not match, stop. Do not remove quarantine or bypass Gatekeeper; download again from the official release and report the problem if it continues.

### Windows (`x64`)
1. Quit Minomeet cleanly from the system tray and task bar.
2. Verify the `.msi` or `-setup.exe` checksum against `SHA256SUMS.txt` (`Get-FileHash -Algorithm SHA256 <installer>`).
3. Run `Minomeet_<version>_x64-setup.exe` or `Minomeet_<version>_x64_en-US.msi` directly over your existing installation. Your `%APPDATA%\ai.minomeet.desktop\` database, models, and recordings are preserved automatically.

### Linux (`x64` — `.AppImage` & `.deb`)
- **AppImage:**
  1. Use in-app **Install Update** if your installed version is `0.1.31` or later, OR download the new `.AppImage` and verify `sha256sum -c SHA256SUMS.txt --ignore-missing`.
  2. Mark executable (`chmod +x Minomeet_<version>_amd64.AppImage`) and launch—data in `~/.local/share/ai.minomeet.desktop/` (or `$XDG_DATA_HOME/ai.minomeet.desktop/`) stays intact.
- **Debian / Ubuntu (`.deb`):**
  1. Root-owned `/usr/bin` binaries cannot self-replace from the GUI updater; upgrade cleanly via APT:
     ```bash
     sha256sum -c SHA256SUMS.txt --ignore-missing
     sudo apt install ./Minomeet_<version>_amd64.deb
     ```

---

## 5. Data Preservation, Backups & Automatic Migrations

Minomeet keeps user data completely separate from application executables:

| Data Category | Storage Location | Upgrade Behavior |
|---|---|---|
| **Meetings, Transcripts, Summaries, Action Items, Notes, Calendar Cache, Interpreter Segments** | `<AppData>/meeting_minutes.sqlite` (schema across `16` migrations + `transcript_segments` view) | Forward-only transactional migrations via `sqlx::migrate!`. **Automatic pre-migration backup** created before any schema change runs. |
| **Raw Audio Recordings & Meeting Folders** | User-configured folder in `recording_preferences.json` | Never touched or wiped during installer or in-app upgrades. |
| **Downloaded STT & LLM Models** | `<AppData>/models/` (Parakeet, Whisper, Qwen/Gemma GGUF) | Reused across versions without re-downloading. |
| **App Settings & Device Preferences** | `<AppData>/recording_preferences.json`, `onboarding-status.json`, `localStorage`, SQLite `settings` | Serde defaults (`device_selection_version`, audio processing flags) migrate legacy preferences automatically. |
| **AI Provider API Keys & Calendar OAuth Tokens** | macOS Keychain (`security -i`) + `<AppData>/calendar_tokens.enc` (`AES-256-GCM`) & `calendar.key` (`0600`) | Preserved across upgrades; backups never contain plaintext API keys. |

### Recommended Manual Backup Before Major Upgrades
1. In Minomeet, go to **Settings → General → Export JSON Backup** (exports meetings metadata, custom templates, and settings without API keys).
2. For complete archival backup including audio and SQLite databases, copy:
   - Your configured **Recordings Folder**
   - `<AppData>/meeting_minutes.sqlite` (`~/Library/Application Support/ai.minomeet.desktop/` on macOS, `%APPDATA%\ai.minomeet.desktop\` on Windows, `~/.local/share/ai.minomeet.desktop/` on Linux).

---

## 6. Recovery from Failed or Interrupted Upgrades

1. **Interrupted App/Binary Update:** Re-download the manual installer for your platform from [GitHub Releases](https://github.com/shareefmx/Minomeet/releases/latest), verify `SHA256SUMS.txt`, and install over the broken binary.
2. **Failed Signature or Corrupted Package Error:** Do not bypass verification. Check your network/proxy, re-download directly over HTTPS from `github.com/shareefmx/Minomeet/releases`, and verify `SHA256SUMS.txt`.
3. **Database Migration or Crashed Startup Recovery:**
   - On startup, Minomeet automatically clears orphaned/corrupted `-wal`/`-shm` files if needed and retries opening `meeting_minutes.sqlite`.
   - Before running new SQLite migrations on any existing database, Minomeet writes an atomic pre-migration snapshot (`meeting_minutes.sqlite.pre-upgrade-<timestamp>-v<version>.bak`, keeping up to the last `3` snapshots) inside `<AppData>/`.
   - To manually restore a pre-migration snapshot, quit Minomeet, copy the `.bak` file back to `meeting_minutes.sqlite`, and launch the matching version.

---

## 7. Breaking Changes & Unsupported Downgrades

- **Unsupported Downgrades:** SQLite migrations (`20250916100000` through `20261127000000`) are **forward-only**. Launching an older binary (for example, `0.1.22` after running `0.1.30`) against a newer `_sqlx_migrations` schema is unsupported and will fail SQLite migration checksum/version validation safely without dropping user data. If reverting to an older release is ever necessary, restore the corresponding `meeting_minutes.sqlite.pre-upgrade-*.bak` snapshot.
- **v0.1.27 Signing Change (macOS):** Removed paid Developer ID certificates in favor of free ad-hoc signing (`-`); macOS upgrades across `0.1.26` → `0.1.27+` may prompt Gatekeeper once.
- **v0.1.30 OAuth Scope Tightening:** Google Calendar moved strictly to approved identity + `calendar.readonly` scopes; reconnect Google Calendar once in **Settings → Meetings** only if upgrading from an older broad-scope session.
- **v0.1.31 Updater Key Migration:** The embedded Tauri updater public key changed to ID `4A2116F4E71DB7E9`; installations through v0.1.30 must install v0.1.33 manually once. Future in-app updates are verified by the new key.
