# Installation and release troubleshooting

Start with the official [download page](https://minomeet.in/download/), check the exact release asset list on the [security page](https://minomeet.in/security/), and use the [private vulnerability reporting policy](../SECURITY.md) for security issues.

## macOS installer

### The installer cannot reach GitHub or validate a release

Check the network connection, system date, and access to `github.com` and `api.github.com`. Then run the script's read-only preflight:

```sh
bash install.sh --check
```

The preflight checks the supported macOS version, required built-in tools, stable release metadata, exact architecture DMG, and the checksum manifest without downloading the DMG. If it reports a missing release asset, malformed metadata, or checksum error, stop and report the release version and exact message. Do not use a different mirror or an older installer from an unknown source.

To download and inspect the app without installing it, run:

```sh
bash install.sh --dry-run
```

### The script selects the wrong Mac architecture

The default is Apple Silicon (`aarch64`) on an Apple Silicon Mac, including under Rosetta, and Intel (`x64`) on Intel Macs. To select a different published architecture explicitly, run `bash install.sh --arch aarch64` or `bash install.sh --arch x64`. Only choose an architecture supported by the Mac and present in the release.

### macOS says it cannot verify the developer

The current app is ad-hoc signed and not notarized. First verify the DMG checksum against the manifest in the same official release. If the source and checksum match, Apple's supported **System Settings → Privacy & Security → Open Anyway** flow may allow the first launch. See [Apple's instructions](https://support.apple.com/en-us/102445).

### macOS says the app is damaged or a checksum does not match

Stop. Do not remove quarantine attributes, run an `xattr` command, or bypass Gatekeeper. Delete the downloaded file, download it again from the official release, and recheck the checksum. If the error continues, report it with the release version and checksum output in a public issue. Do not attach meeting data or credentials.

### The installer asks about replacing Minomeet

The installer asks before replacing an existing app. Declining leaves the existing installation unchanged. If an approved replacement fails validation, the installer attempts to restore the previous app. Meeting databases, recordings, credentials, and downloaded models are stored separately and are not removed by an application update.

## Windows

The official x64 MSI installer supports Windows PowerShell 5.1 or later. To test release access and checksums without installing, use the command on the [installation guide](INSTALLATION.md) with `-Check`; use `-DryRun -NoLaunch` to download and verify the MSI without installing it. The current MSI and setup EXE do not have a trusted Authenticode publisher signature, so SmartScreen may show a warning. Confirm the source and checksum; do not disable SmartScreen. If the source or hash cannot be verified or Windows reports malware or file damage, stop and report the issue.

## Linux

The official CLI installer supports Linux x86_64. Its default AppImage install is per-user under `~/.local` and uses no `sudo`; on Debian or Ubuntu, choose `--format deb` to have it verify the DEB and ask before invoking `sudo apt-get`. Use `bash install-linux.sh --check` to inspect release metadata and the checksum manifest, or `bash install-linux.sh --dry-run` to download and verify the package without installation. The stable release provides x64 DEB and AppImage files, not RPM. Include the distribution, version, package name, and exact error in a support issue; redact personal paths or meeting titles if they appear in logs.

## Application data and reset

Uninstalling or replacing Minomeet does not remove its local application data. Use **Settings → General → Reset Application, Cache & Installed Models** for the in-app reset flow, and review the platform data paths in [`INSTALLATION.md`](INSTALLATION.md) before manually removing anything. Back up important meeting data before a reset.

For suspected vulnerabilities, use [GitHub Private Vulnerability Reporting](https://github.com/shareefmx/Minomeet/security/advisories/new) instead of a public issue.
