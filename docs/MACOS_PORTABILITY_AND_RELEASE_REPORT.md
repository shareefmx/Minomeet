# Minomeet macOS Portability, Ad-Hoc Signing, and v0.1.27 Release Readiness Report

Updated: 2026-12-02

> Historical release-readiness report. The quarantine-removal step below was an experiment on a test copy and is not current user guidance. Follow [current installation](INSTALLATION.md) and [troubleshooting](TROUBLESHOOTING.md): verify the official checksum, use Apple's supported approval flow when appropriate, and stop/report a damaged or integrity warning. Do not run `xattr` to bypass Gatekeeper.

## 1. Executive Summary

Minomeet **v0.1.27** is published and verified across Apple Silicon macOS (`aarch64`), Intel macOS (`x64`), and Windows (`x64`) without any paid Apple Developer account, Team ID, Developer ID certificate, or Apple notarization dependency.

- **Root crash cause (`v0.1.25`)**: The `minomeet` Rust crate depended on `xz2` (to unpack Linux `tar.xz` FFmpeg archives in `frontend/src-tauri/src/audio/ffmpeg.rs`) and `zip` with default features. When `lzma-sys` built on a Homebrew-equipped Mac, `pkg-config` / library discovery dynamically linked against machine-local `/opt/homebrew/opt/xz/lib/liblzma.5.dylib`. Combined with incomplete bundle sealing (`Team ID` mismatch / missing Mach-O portability), macOS `dyld` terminated on launch with `EXC_CRASH (SIGABRT)` / `Library not loaded: /opt/homebrew/*/liblzma.5.dylib` / `Mapping process and mapped file have different Team IDs`.
- **Resolution (`v0.1.26` -> `v0.1.27`)**:
  - `xz2` is pinned to static linking (`features = ["static"]`) and `zip` omits `lzma` (`default-features = false, features = ["deflate"]`), while release builds clear `PKG_CONFIG_PATH`, `LIBRARY_PATH`, and set `LZMA_API_STATIC=1`.
  - All remaining Apple Developer certificate import steps (`APPLE_CERTIFICATE*`, `KEYCHAIN_PASSWORD`, `Developer ID Application`) and removed licensing env vars (`MINOMEET_RSA_PUBLIC_KEY`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`) were removed from CI workflows; `scripts/sign-dev.sh` was updated to use free ad-hoc signing (`-`) cleanly by default instead of probing Keychain for `"Apple Development:"`.
  - `scripts/check-dylibs.sh` and `scripts/test-check-dylibs.sh` were hardened to inspect `otool -L`, `LC_RPATH`, bundle-local `@rpath`/`@loader_path`/`@executable_path` resolution, and per-binary target CPU architecture (`arm64` / `x86_64`), failing the build on any non-portable or unresolved reference.
  - Published `v0.1.27` on GitHub via workflow run `46828645503` (commit `8ed310d`), downloaded and checksum-verified macOS & Windows installers locally into `~/Downloads/Minomeet-v0.1.27/`, updated `minomeet-website` (`main` commit `ec391bc`), and verified live deployment + `HTTP 200` installer URLs.

---

## 2. Root Cause Analysis (`v0.1.25` Crash)

1. **Homebrew `liblzma` leakage**: `Cargo.lock` links `minomeet` -> `xz2` -> `lzma-sys`. Without static enforcement and clean linker env vars (`PKG_CONFIG_PATH=''`, `LIBRARY_PATH=''`, `LZMA_API_STATIC=1`), `lzma-sys` discovered `/opt/homebrew/opt/xz/lib/liblzma.5.dylib` on the build host and emitted an absolute `LC_LOAD_DYLIB` path pointing to `/opt/homebrew/...`. End-user Macs without Homebrew (or with different Homebrew prefixes/library versions) crashed immediately in `dyld` (`Namespace DYLD, Code 1, Library missing`).
2. **Code-signature & Team ID validation failure**: Linking a Homebrew-signed library or leaving nested sidecars (`ffmpeg`, `llama-helper`) inconsistently signed relative to `Minomeet.app` triggered macOS library validation errors (`Code signature not valid for use in process` / `Mapping process and mapped file have different Team IDs`).

---

## 3. Source, Build, Script, and CI Changes Implemented

### Static Linking & Linker Isolation (verified in `v0.1.26`–`v0.1.27`)
- `frontend/src-tauri/Cargo.toml`:
  - `xz2 = { version = "0.1", features = ["static"] }` (direct & `[build-dependencies]`)
  - `zip = { version = "2.2", default-features = false, features = ["deflate"] }`
- `scripts/build-macos-release.sh` & `.github/workflows/build.yml`:
  - Export `PKG_CONFIG_PATH=''`, `LIBRARY_PATH=''`, `LZMA_API_STATIC=1` during macOS builds so `lzma-sys` compiles its bundled static C library rather than probing Homebrew.

### Paid Apple Developer Removal (`v0.1.27` PR `#14`)
- `.github/workflows/build.yml`: Removed the `Import Apple Developer Certificate` and `Verify certificate` steps (`APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `KEYCHAIN_PASSWORD`, `Developer ID Application` grep) and removed legacy `MINOMEET_RSA_PUBLIC_KEY`, `SUPABASE_URL`, `SUPABASE_ANON_KEY` env vars. Enforces `APPLE_SIGNING_IDENTITY: '-'`.
- `.github/workflows/build-macos.yml`, `.github/workflows/build-linux.yml`, `.github/workflows/build-windows.yml`: Removed legacy `MINOMEET_RSA_PUBLIC_KEY`, `SUPABASE_URL`, `SUPABASE_ANON_KEY` secret references.
- `scripts/sign-dev.sh`: Removed macOS Keychain auto-probing for `"Apple Development:"`; defaults directly to free ad-hoc signing (`IDENTITY="${APPLE_SIGNING_IDENTITY:--}"`) with `--timestamp=none --identifier ai.minomeet.desktop`.
- `docs/07-build-release-ci.md`: Updated to reflect ad-hoc signing (`"-"`), sidecar signing, `check-dylibs.sh`, and active GitHub secrets.

### Hardened Native Dependency & Architecture Audit Gate
- `scripts/check-dylibs.sh`:
  - Scans every Mach-O file under `Minomeet.app/Contents` using `file` and `otool`.
  - Rejects any `LC_LOAD_DYLIB` outside `/System/Library/*`, `/Library/Apple/System/Library/*`, `/usr/lib/*`, or resolved bundle-internal `@rpath/*`, `@loader_path/*`, `@executable_path/*`.
  - Extracts `LC_RPATH` entries via `otool -l` and rejects non-portable rpaths (e.g., `/opt/homebrew`, `/usr/local`, `/Users/`).
  - Resolves every `@rpath/`, `@loader_path/`, and `@executable_path/` reference to an existing regular file strictly contained inside `Minomeet.app/Contents`.
  - Supports `--arch <arm64|x86_64>` and verifies every Mach-O matches the expected architecture.
- `scripts/test-check-dylibs.sh`: Expanded to 6 automated regression cases (system framework pass, bundled `@rpath` resolution pass, unresolved `@rpath` rejection, non-portable `LC_RPATH` rejection, Homebrew `liblzma.5.dylib` rejection, and architecture mismatch rejection).
- Wired `--arch` enforcement into both `scripts/build-macos-release.sh` and `.github/workflows/build.yml`.

---

## 4. Native Dependency Audit Report (`v0.1.27`)

All 3 Mach-O executables inside both the Apple Silicon (`arm64`) and Intel (`x86_64`) `Minomeet.app` bundles were audited with `file`, `otool -L`, `otool -l`, and `scripts/check-dylibs.sh`:

| Binary | Apple Silicon (`Minomeet_0.1.27_aarch64.dmg`) | Intel (`Minomeet_0.1.27_x64.dmg`) | Non-System / Homebrew / Dev Refs | `LC_RPATH` |
|---|---|---|---|---|
| `Contents/MacOS/minomeet` | `Mach-O 64-bit executable arm64` | `Mach-O 64-bit executable x86_64` | `0` (`/System/Library/*`, `/usr/lib/*` only) | None |
| `Contents/MacOS/ffmpeg` | `Mach-O 64-bit executable arm64` | `Mach-O 64-bit executable x86_64` | `0` (`/System/Library/*`, `/usr/lib/*` only) | None |
| `Contents/MacOS/llama-helper` | `Mach-O 64-bit executable arm64` | `Mach-O 64-bit executable x86_64` | `0` (`/System/Library/*`, `/usr/lib/*` only) | None |

- `scripts/test-check-dylibs.sh`: **PASS** (all 6 mock test cases passed locally and on CI).
- `scripts/check-dylibs.sh --arch arm64`: **PASS** (checked 3 Mach-O files; 0 errors).
- `scripts/check-dylibs.sh --arch x86_64` (mounted from CI Intel DMG): **PASS** (checked 3 Mach-O files; 0 errors).

---

## 5. Code-Signing Verification Report (`v0.1.27`)

Both macOS bundles use free ad-hoc signing (`signingIdentity: "-"`, hardened runtime enabled, `frontend/src-tauri/entitlements.plist` applied) without Apple Developer credentials or notarization:

- **Apple Silicon (`Minomeet_0.1.27_aarch64.dmg`)** — verified locally on local build AND CI DMG:
  - `codesign -dv`: `Identifier=ai.minomeet.desktop`, `Format=app bundle with Mach-O thin (arm64)`, `flags=0x10002(adhoc,runtime)`, `Signature=adhoc`, `TeamIdentifier=not set`, `Sealed Resources version=2 rules=13 files=8`.
  - `codesign --verify --deep --strict --verbose=2`: **PASS** (`valid on disk`, `satisfies its Designated Requirement`, nested `ffmpeg` and `llama-helper` `--prepared` and `--validated`).
  - `hdiutil verify`: **VALID**.
  - `spctl --assess --type execute`: `rejected` (expected for ad-hoc, non-notarized software; Gatekeeper/SIP left enabled).
- **Intel (`Minomeet_0.1.27_x64.dmg`)** — verified on CI (`macos-15-intel`) AND mounted/checked locally on Apple Silicon:
  - `codesign -dv`: `Identifier=ai.minomeet.desktop`, `Format=app bundle with Mach-O thin (x86_64)`, `Signature=adhoc`, `TeamIdentifier=not set`.
  - `codesign --verify --deep --strict --verbose=2`: **PASS** (`valid on disk`, nested `ffmpeg` and `llama-helper` validated).
  - `hdiutil verify`: **VALID**.

---

## 6. Test Execution & Portability Verification Results

### Code & Unit Suites (`0.1.27` on `main`, commit `8ed310d`)
- `pnpm --dir frontend exec tsc --noEmit`: **PASS** (0 errors).
- `pnpm --dir frontend test`: **PASS** (`461 pass`, `0 fail`, `2696 expect()` calls across 66 files).
- `cargo test -p minomeet --locked --lib`: **PASS** (`495 passed`, `0 failed`, `2 ignored`, including local Metal `llama-helper` inference check).
- `cargo test -p minomeet --test build_idempotency`: **PASS** (`3 passed`, `0 failed`).
- `scripts/test-check-dylibs.sh`: **PASS**.
- `node scripts/verify-release.mjs v0.1.27`: **PASS**.
- `pnpm --dir frontend lint`: **FAIL / Not configured** (`next lint` reports `ESLint must be installed`; Next.js typechecking runs separately via `tsc --noEmit`).

### Clean-Install / Runtime Checks (Apple Silicon Mac, Isolated Profile)
User data at `~/Library/Application Support/ai.minomeet.desktop` and backup `~/minomeet-final-backup-20261129-1459` were never deleted or overwritten.
- `scripts/test-macos-download-quarantine.sh target/aarch64-apple-darwin/release/bundle/dmg/Minomeet_0.1.27_aarch64.dmg Safari`:
  - Attached Safari quarantine (`0081;00000000;Safari;`) to DMG and extracted app copy inside `/tmp`.
  - `codesign --verify --deep --strict`: **PASS**.
  - Launch Services quarantined open (`open -n --env HOME=... --env CFFIXED_USER_HOME=...`): `Minomeet process started (pid 24375)`.
  - Post quarantine removal (`xattr -cr` succeeded cleanly on copy) & relaunch: `codesign --verify --deep --strict` **PASS**, `Minomeet process started (pid 24640)`.
- **Stripped-Environment Launch (`env -i HOME=... CFFIXED_USER_HOME=... PATH=/usr/bin:/bin:/usr/sbin:/sbin`)**:
  - Launched isolated `Minomeet.app/Contents/MacOS/minomeet` cleanly without Homebrew on `PATH` or environment (`ALIVE:26930`).
  - Launched bundled `ffmpeg -version` cleanly in stripped env (`ffmpeg version 8.1.2`, built with Apple clang).
  - Note: Because `hardenedRuntime` (`flags=0x10002(adhoc,runtime)`) is active, macOS strips `DYLD_PRINT_LIBRARIES` from signed binaries at execution time; static Mach-O inspection via `otool -L` and `check-dylibs.sh` proves 0 Homebrew/non-system library dependencies exist.

---

## 7. Multi-Platform Release Artifacts & Website Verification (`v0.1.27`)

- **GitHub Actions Release Run**: [Workflow `46828645503`](https://github.com/shareefmx/Minomeet/actions/runs/46828645503) — all 6 jobs succeeded (`verify-release-config`, `create-release`, `windows-latest`, `macos-15-intel`, `macos-latest`, `validate-and-publish`), including minisign verification of updater artifacts against `tauri.conf.json` pubkey and generation of `latest.json` and `SHA256SUMS.txt`.
- **Published GitHub Release**: [Minomeet v0.1.27](https://github.com/shareefmx/Minomeet/releases/tag/v0.1.27)
- **Downloaded & SHA-256 Verified Installers (`~/Downloads/Minomeet-v0.1.27/`)**:
  - `Minomeet_0.1.27_aarch64.dmg` — 34,103,609 bytes (`SHA256SUMS.txt`: `094b53a38d5510e5cc3301a034dda11941b55d0f09bff7695ac048af868b837c` -> **OK**)
  - `Minomeet_0.1.27_x64.dmg` — 37,847,738 bytes (`SHA256SUMS.txt`: `7346603c115ff7a6fb8a5fde79dcbf6fc140d835c146cbe3d189c8a74ba75778` -> **OK**)
  - `Minomeet_0.1.27_x64_en-US.msi` — 86,081,536 bytes (`SHA256SUMS.txt`: `aac3ce066c58053cfb0745f49d2fcaa4ce7d5d3cfd6eb087fc1d1e6ba84e37b2` -> **OK**, WiX x64 MSI validated by `file`)
  - `Minomeet_0.1.27_x64-setup.exe` — 56,840,144 bytes (`SHA256SUMS.txt`: `788941d71ceaa3987eb748b1b679b6c6d56af041a418c63ebca6fef270fac674` -> **OK**, NSIS GUI executable validated by `file`)
- **Website (`shareefmx/minomeet-website`, `main` commit `ec391bc`) & Vercel Deployment**:
  - `npm run lint`: **PASS**
  - `npm run check`: **PASS** (`400 passed, 0 failed`)
  - Verified live deployment at `https://www.minomeet.in/`: `main.js` serves `minomeet_latest_release_cache_v7` and `comparison-data.js` serves `Minomeet v0.1.27`; `https://minomeet.in/download/` redirects cleanly (`HTTP 200`); `https://api.github.com/repos/shareefmx/Minomeet/releases/latest` returns `v0.1.27`; all 4 installer URLs and `SHA256SUMS.txt` return `HTTP 200`.

---

## 8. Items Not Executed Locally / Hardware Constraints

- **Fresh macOS VM literally lacking `/opt/homebrew` on disk**: Tested locally on an Apple Silicon Mac under an isolated `HOME` and empty `PATH` (`env -i PATH=/usr/bin:/bin:/usr/sbin:/sbin`), not inside a separate VM image without `/opt/homebrew` present on the root filesystem. Mach-O audit proves zero `/opt/homebrew`, `/usr/local`, or `@rpath` references exist in any bundled binary.
- **Intel (`x86_64`) macOS runtime launch**: Built cleanly on GitHub Actions (`macos-15-intel`), mounted and verified (`otool`, `check-dylibs.sh --arch x86_64`, `codesign --verify --deep --strict`, `hdiutil verify`) locally; not executed interactively on Intel hardware.
- **Windows (`x64`) installer runtime execution**: Built cleanly on GitHub Actions (`windows-latest`), downloaded, SHA-256 verified, and inspected via `file`; not executed on a Windows machine (`xwin`/`makensis` not present on this macOS host).
- **Live Chrome DevTools DOM check of `https://www.minomeet.in/download/` after `ec391bc`**: Browser DevTools connection failed (`DevToolsActivePort` absent because Chrome remote debugging was not enabled); verified via live HTTP fetches (`curl`), GitHub Releases API check, and website test suite (`400 passed, 0 failed`).
- **Gatekeeper acceptance without manual user approval**: Intentional limitation of ad-hoc, unnotarized distribution. User instructions require `SHA256SUMS.txt` verification, document Apple's supported **Open Anyway** flow, and tell users to stop/report a “damaged” warning. Historical quarantine-removal experiments in this report are not end-user instructions.

---

## 9. Release Readiness Verdict

**GO (Ad-hoc macOS + Unsigned Windows Distribution — v0.1.27 Published).**

Minomeet **v0.1.27** is free of external Homebrew/`liblzma` runtime dependencies, passes automated Mach-O portability/rpath/architecture checks across both Apple Silicon and Intel, requires zero paid Apple Developer credentials across local and CI pipelines, and has live macOS + Windows installers published on GitHub Releases and linked from `minomeet.in`.
