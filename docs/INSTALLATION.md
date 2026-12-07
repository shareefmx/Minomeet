# Installation, Uninstallation & Staging Variables (`installation_common` & `installation_standard_variables`)

Minomeet AI installs cleanly using standard platform package conventions across **Windows**, **macOS**, and **Linux** without deleting personal meeting databases or audio archives upon uninstall.

---

## 1. Platform Installation & Removal (`installation_common`)

| Platform | Formats & Default Location | Standard Uninstallation | Personal Data Preservation |
|---|---|---|---|
| **Windows (`x64`)** | `.msi` (`Windows Installer`) & `-setup.exe` (`NSIS`) installing under `%ProgramFiles%\Minomeet\` / `%LOCALAPPDATA%\Programs\Minomeet\` | Windows **Settings → Apps → Installed apps → Minomeet → Uninstall** (or `msiexec /x`) | `%APPDATA%\ai.minomeet.desktop\` (`meeting_minutes.sqlite`), recordings folder, and models remain untouched |
| **macOS (`aarch64` & `x64`)** | `.dmg` disk image dragged into `/Applications/Minomeet.app` | Move `/Applications/Minomeet.app` to Trash | `~/Library/Application Support/ai.minomeet.desktop/`, Keychain items, and `~/Movies/minomeet-recordings` remain untouched |
| **Linux (`x64`)** | `.deb` (`sudo apt install ./Minomeet_<ver>_amd64.deb`, prefix `/usr`) & `.AppImage` | `sudo apt remove minomeet` (for `.deb`) or remove `.AppImage` / `scripts/install-linux.sh --uninstall` | `~/.local/share/ai.minomeet.desktop/` and `~/Documents/minomeet-recordings` remain untouched |

> **Explicit Optional Data Removal:** Only when a user explicitly initiates **Settings → General → Reset Application, Cache & Installed Models** (or manually deletes their AppData & Recordings directories) are SQLite databases, settings, credentials, and cached models wiped.

---

## 2. POSIX Staged Installation (`installation_standard_variables`)

For Linux AppImage/portable packaging, [`scripts/install-linux.sh`](../scripts/install-linux.sh) implements standard POSIX staging and prefix conventions:
- **`DESTDIR`**: Staging directory prepended to all install paths without touching host system directories during packaging.
- **`PREFIX`** (default `/usr/local`), **`BINDIR`** (`$PREFIX/bin`), and **`DATADIR`** (`$PREFIX/share`).

```bash
# Staged POSIX installation example:
DESTDIR=/tmp/stage PREFIX=/usr ./scripts/install-linux.sh --appimage Minomeet_0.1.30_amd64.AppImage

# Uninstallation preserving user data:
DESTDIR=/tmp/stage PREFIX=/usr ./scripts/install-linux.sh --uninstall

# Automated staging & data-preservation test:
./scripts/test-install-linux.sh
```

**Applicability Note:** Windows `.msi`/`.exe` installers and macOS `.dmg` drag-and-drop bundles follow native OS installer semantics rather than POSIX `DESTDIR`/`PREFIX` environment variables.
