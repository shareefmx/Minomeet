# Install, update, and uninstall Minomeet

Use the official [Minomeet download page](https://minomeet.in/download/) or the [latest stable GitHub release](https://github.com/shareefmx/Minomeet/releases/latest). The public [security page](https://minomeet.in/security/) lists the files and verification evidence actually attached to the current release. For help diagnosing an installer or platform warning, see the [troubleshooting guide](TROUBLESHOOTING.md).

> **Platform signing notice:** Minomeet is independently developed and open source. Current macOS releases do not have Apple Developer ID distribution signing or notarization because the project does not currently have a paid Apple Developer Program membership. Current Windows releases do not have publicly trusted publisher signing through Microsoft Azure Artifact Signing or another trusted certificate. Your operating system may ask for additional approval because it cannot establish publisher identity or notarization status, or because the application has insufficient reputation. Download only from official sources and verify release integrity. If the OS reports malware, an invalid signature, a damaged app, or another genuine integrity problem, stop and report it.

Ad-hoc signing, SHA-256 checksums, Sigstore/Cosign, build attestations, SBOMs, and OpenSSF badges do not replace platform signing or notarization. Lack of platform signing alone does not establish safety or danger. Sponsorship can help fund signing and maintenance ([GitHub Sponsors](https://github.com/sponsors/shareefmx)).

## Quick install commands

Choose the command for your operating system. Each installer checks the latest stable release's exact package against `SHA256SUMS.txt` and verifies any attached Sigstore or GitHub provenance evidence.

> **One-time v0.1.31 updater-key migration:** When v0.1.31 is published, installed versions through v0.1.30 cannot verify its new updater signature. Download the correct official installer, verify it against the release `SHA256SUMS.txt`, and install it over your existing Minomeet app once. Do not uninstall the app or delete its data. After v0.1.31 is installed, future in-app updates can be installed normally. See the [upgrade guide](UPGRADE.md#one-time-v031-updater-key-migration).

### macOS quick install

The official installer supports macOS 10.13 or later and detects Apple Silicon, Intel, and Rosetta. It downloads the latest stable, architecture-specific DMG from GitHub Releases, verifies its exact SHA-256 manifest entry, checks the mounted app bundle, asks before replacing an existing app, and rolls back if a replacement fails. It never uses `sudo` and does not remove quarantine attributes.

```sh
(d=$(mktemp -d) && trap 'rm -rf "$d"' EXIT && curl -fsSL https://minomeet.in/install.sh -o "$d/install.sh" && bash "$d/install.sh")
```

The script and help are published at [`https://minomeet.in/install.sh`](https://minomeet.in/install.sh). It can also be downloaded and inspected before execution. Options include:

| Option | Action |
|---|---|
| `--help` | Show usage. |
| `--version` | Print the installer script version. |
| `--version vX.Y.Z` or `--app-version vX.Y.Z` | Select a specific stable release. |
| `--arch aarch64` or `--arch x64` | Override architecture detection. |
| `--check` | Check macOS, required utilities, the latest stable release, and the matching checksum without downloading the DMG. |
| `--dry-run` | Download and verify the DMG, mount it, and inspect the app without installing. |
| `--no-launch` | Install without offering to launch the app afterward. |

To verify the public endpoint without installing, append `--dry-run` to the command after the script path, or download the script and run `bash install.sh --check`. The first-time installation may ask whether to copy Minomeet into Applications. A replacement always requires confirmation.

### Linux x86_64 quick install

The default is a per-user AppImage installation under `~/.local`, with no administrator privileges. Debian and Ubuntu users can select `--format deb`; that option asks before running `sudo apt-get`.

```sh
(d=$(mktemp -d) && trap 'rm -rf "$d"' EXIT && curl -fsSL https://minomeet.in/install-linux.sh -o "$d/install-linux.sh" && bash "$d/install-linux.sh")
```

Inspect the [Linux installer source](https://minomeet.in/install-linux.sh) before running it. To check release metadata and the checksum manifest without downloading the package, download the script and run `bash install-linux.sh --check`. Add `--dry-run` to download and verify the AppImage without installing it. Use `--format deb` with either option to select the Debian package.

### Windows x64 quick install

Use Windows PowerShell 5.1 or later. The script verifies the x64 MSI and uses the regular Windows Installer/UAC flow. It does not change PowerShell execution policy, disable SmartScreen, or launch Minomeet after installation.

```powershell
& ([scriptblock]::Create((Invoke-WebRequest -UseBasicParsing -Uri 'https://minomeet.in/install.ps1').Content))
```

Review the [PowerShell installer source](https://minomeet.in/install.ps1) first if you want to inspect the script. Append `-Check` to validate release metadata and the checksum manifest without downloading the MSI, or `-DryRun -NoLaunch` to download and verify it without installing.

## Manual platform installation

All platform files must be downloaded from the official release page. Verify the downloaded installer with `SHA256SUMS.txt` before opening it. This detects corruption or a mismatch with the published manifest; for a stronger publisher check, use a signed bundle or build attestation only when the current release page lists one.

### macOS

- Choose `aarch64.dmg` for Apple Silicon or `x64.dmg` for Intel.
- Check the manifest with `shasum -a 256 -c --ignore-missing SHA256SUMS.txt`, open the verified DMG, and drag Minomeet to Applications.
- Current macOS builds are ad-hoc signed and are **not Developer ID signed or notarized by Apple**. After verifying the source and checksum, an “Apple cannot check it for malicious software” message can be handled through **System Settings → Privacy & Security → Open Anyway**, using [Apple's instructions](https://support.apple.com/en-us/102445).
- If macOS says the app is “damaged”, or the checksum does not match, stop. Do not remove quarantine or bypass Gatekeeper. Delete the download, fetch it again from the official release, verify it again, and [report the issue](https://github.com/shareefmx/Minomeet/issues/new/choose) if the warning remains.

### Windows

Choose the x64 setup `.exe` or `.msi`, then follow the installer prompts, or use the verified MSI quick installer above. These installers do not have a trusted Authenticode publisher signature, so Windows SmartScreen may warn. Verify the checksum and source before proceeding; do not disable SmartScreen. Stop and report a malware or file-damage warning. See [Microsoft's SmartScreen guidance](https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation).

### Linux

- Debian or Ubuntu: use the verified quick installer with `--format deb`, or choose the x64 `.deb`, verify it, then install with `sudo apt install ./Minomeet_<version>_amd64.deb`.
- Other supported distributions: choose the x64 AppImage, verify it, then follow your desktop environment's instructions for allowing the file to run.
- The current stable release does not attach an RPM package.

## User data, updates, and removal

Removing or replacing the application does not remove meeting databases, recordings, credentials, or downloaded models. Minomeet's known platform data locations are:

| Platform | Application data |
|---|---|
| Windows | `%APPDATA%\\ai.minomeet.desktop\\` and the configured recordings folder. |
| macOS | `~/Library/Application Support/ai.minomeet.desktop/`, Keychain items, and `~/Movies/minomeet-recordings`. |
| Linux | `~/.local/share/ai.minomeet.desktop/` and `~/Documents/minomeet-recordings`. |

Install a newer stable release using the same platform's package. For macOS, the official script preserves user data and requests confirmation before replacing the existing app. To remove Minomeet, use the platform's normal uninstall method or move the macOS app bundle to Trash. Back up data first; deleting the application data folders is a separate, destructive action. In-app **Settings → General → Reset Application, Cache & Installed Models** provides the supported reset flow.

## POSIX staged installation

For Linux packaging tests, [`scripts/install-linux.sh`](../scripts/install-linux.sh) implements standard staging and prefix variables:

- `DESTDIR`: staging directory prepended to install paths.
- `PREFIX`: install prefix (default `/usr` for the packaging workflow).
- `BINDIR` and `DATADIR`: executable and shared-data locations below the prefix.

```bash
DESTDIR=/tmp/stage PREFIX=/usr ./scripts/install-linux.sh --appimage Minomeet_0.1.30_amd64.AppImage
DESTDIR=/tmp/stage PREFIX=/usr ./scripts/install-linux.sh --uninstall
./scripts/test-install-linux.sh
```

Windows installers and macOS DMG drag-and-drop use native platform installation behavior rather than POSIX staging variables.
