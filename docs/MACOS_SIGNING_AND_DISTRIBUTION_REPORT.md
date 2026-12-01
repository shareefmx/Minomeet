# macOS Signing and Distribution Report

Updated 2026-12-01.

## What caused “Minomeet is damaged”

The installed v0.1.24 app had a linker-generated ad-hoc signature on its executable, but no valid sealed signature for the `.app` bundle. Before the fix, `codesign --verify --deep --strict` failed with `code has no resources but signature indicates they must be present`. The bundle reported `Info.plist=not bound` and `Sealed Resources=none`. The quarantine attribute made macOS assess that invalid bundle and show the damaged-app warning.

## Changes

- Set Tauri’s macOS `signingIdentity` to `-` so Tauri seals the complete app bundle with an ad-hoc signature.
- Ad-hoc sign and verify the `ffmpeg` and `llama-helper` sidecars before Tauri bundles them.
- Build Mac artifacts on native Apple Silicon and Intel runners. No paid Apple certificate, Developer ID, Apple ID, or notarization credentials are used.
- Publish Apple Silicon (`aarch64`) and Intel (`x64`) DMGs, Windows x64 MSI and setup EXE, and a `SHA256SUMS.txt` file.
- Add first-launch instructions to the app README, website, and release notes.

## Apple Silicon build verification

Built Minomeet v0.1.25 on this Apple Silicon Mac with `scripts/build-macos-release.sh aarch64-apple-darwin`.

`codesign -dv --verbose=4` reported:

```text
Format=app bundle with Mach-O thin (arm64)
CodeDirectory ... flags=0x10002(adhoc,runtime)
Signature=adhoc
TeamIdentifier=not set
Sealed Resources version=2 rules=13 files=8
```

`codesign --verify --deep --strict --verbose=2` passed for the app and its embedded sidecars. The app reported:

```text
.../Minomeet.app: valid on disk
.../Minomeet.app: satisfies its Designated Requirement
```

`hdiutil verify` reported that the DMG checksum is valid. The build produced `Minomeet_0.1.25_aarch64.dmg` with SHA-256 `a001452cfa6c5a73a7ddca63baf824beb3facbf3e8db31008e1d2d95a8101f0d`.

## Quarantined download simulation

`scripts/test-macos-download-quarantine.sh` copied the DMG, set `com.apple.quarantine` to `0081;00000000;Safari;`, mounted it, copied the app, and applied the same quarantine metadata to the app copy. `codesign` passed. Launch Services started Minomeet with quarantine present; no damaged or unidentified-developer dialog appeared during this run. The app displayed the first-run welcome screen in the extracted-app launch check.

The local `spctl --assess --type execute` check rejected this ad-hoc app, as expected for a build that is not notarized. This Gatekeeper assessment is separate from the valid bundle signature and from the observed Launch Services launch result.

The requested `xattr -cr` check returned `Operation not permitted` on protected files in the signed bundle. A fresh app copy passed when only the quarantine attribute was removed with `xattr -dr com.apple.quarantine`; its code signature remained valid and Launch Services started it. The website and README therefore use this narrower, tested command instead of clearing every extended attribute:

```sh
xattr -dr com.apple.quarantine /Applications/Minomeet.app
```

Use that command only for the checksum-verified release app. Then Control-click Minomeet in Applications and choose **Open**.

## Test results

- Frontend: 461 passed, 0 failed.
- Rust workspace: 493 passed, 0 failed, 2 ignored; the FFmpeg build-idempotency integration suite passed 3 tests.
- Website: lint passed; 331 checks passed; typecheck reported not applicable because this is a JavaScript-only static site.
- macOS: app and nested sidecar signatures verified; DMG verified and mounted; quarantined launch and quarantine-only removal launch both started Minomeet.

Intel macOS and Windows installers are built by the release workflow on native GitHub-hosted runners. Their CI asset and signature results are recorded when the v0.1.25 release completes.

## Distribution limitation

The builds are ad-hoc signed and **not notarized by Apple**. The ad-hoc signature seals the bundle but does not identify a Developer ID or guarantee Gatekeeper acceptance on every Mac. Depending on the macOS version and local policy, a user may need to approve the verified app in **System Settings → Privacy & Security**. No step disables Gatekeeper or System Integrity Protection.
