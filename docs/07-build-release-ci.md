# 07. Build, release, and CI

## Local commands

Run from `frontend/` after installing the locked pnpm dependencies:

```sh
pnpm install --frozen-lockfile
pnpm dev
pnpm tauri:dev
pnpm tauri:build
```

`tauri.conf.json` runs `pnpm dev` before Tauri development and `pnpm build` before packaging. Next output is `frontend/out`. GPU-feature wrappers include `tauri:dev:cpu`, `tauri:dev:cuda`, `tauri:dev:vulkan`, `tauri:dev:metal`, `tauri:dev:coreml`, `tauri:dev:openblas`, `tauri:dev:hipblas` and corresponding `tauri:build:*` scripts. `build-gpu.sh` and `build-gpu.ps1` are platform helpers. `pnpm test` runs Bun tests.

## Sidecars and generated assets

Tauri declares `binaries/llama-helper` and `binaries/ffmpeg` as `externalBin`. `scripts/fetch-ffmpeg.mjs` reads `frontend/src-tauri/ffmpeg-sources.json`, downloads the configured target build, and checks pinned hashes. Build scripts and workflows prepare target sidecars. The current checkout contains a macOS ARM FFmpeg and llama-helper binary only; other target artifacts are not verified in this source tree. The built-in Rust helper uses `llama-cpp-2`; the model weights are downloaded at runtime.

## Environment variable names

Names observed in examples, source, scripts, and workflows (values intentionally omitted):

- App and OAuth: `MINOMEET_GOOGLE_CLIENT_ID`, `MINOMEET_MICROSOFT_CLIENT_ID`, `MINOMEET_MICROSOFT_TENANT_ID`, `MINOMEET_MICROSOFT_REDIRECT_NO_PORT`.
- Local behavior/build: `MINOMEET_DEBUG_LOG`, `MINOMEET_DOODLE_URL`, `MINOMEET_LLAMA_HELPER`, `LLAMA_IDLE_TIMEOUT`, `SKIP_FFMPEG_DOWNLOAD`, `NODE_ENV`, `PORT`, `NEXT_PUBLIC_GIT_COMMIT`.
- Acceleration: `TAURI_GPU_FEATURE`, `CUDA_HOME`, `CUDA_PATH`, `ROCM_PATH`, `VULKAN_SDK`, `BLAS_INCLUDE_DIRS`.
- OAuth build config: `MINOMEET_GOOGLE_CLIENT_ID`, `MINOMEET_GOOGLE_CLIENT_SECRET`, and `MINOMEET_MICROSOFT_CLIENT_ID`. Google desktop sign-in uses a public-client PKCE flow and includes the matching Desktop app client secret in token exchanges because Google returned `client_secret is missing` without it. The value is not considered confidential once distributed; PKCE and state remain required.

Google Calendar production sign-in requires a matching Google Cloud **Desktop app** client ID and client secret. Set both `MINOMEET_GOOGLE_CLIENT_ID` and `MINOMEET_GOOGLE_CLIENT_SECRET` in GitHub Actions; the release preflight fails if either is empty. Configure local and release builds using [Google OAuth setup](GOOGLE_OAUTH_SETUP.md). Never commit either value or use a Web application client for the native loopback flow.
- Signing/release secret names: `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, `GITHUB_TOKEN`, plus optional GPG checksum signing secrets (`GPG_PRIVATE_KEY`, `GPG_PASSPHRASE`). Optional Windows DigiCert secrets (`SM_API_KEY`, `SM_HOST`, `SM_CLIENT_CERT_FILE_B64`, `SM_CLIENT_CERT_PASSWORD`, `SM_CODE_SIGNING_CERT_SHA1_HASH`) are unused in public ad-hoc/unsigned releases (`sign-binaries: false`).

The repository has `.env` files, but their values were not read or printed. Example files supply names only.

## Signing, updater, and release flow

`tauri.conf.json` enables updater artifacts and points at the latest GitHub release manifest. macOS hardened runtime is enabled, entitlements are configured, and `signingIdentity` is `"-"` (free ad-hoc code signing with zero Apple Developer account, Team ID, or notarization credentials). Sidecars (`ffmpeg` and `llama-helper`) are signed with `scripts/sign-macos-sidecars.sh` before Tauri bundles them, and `scripts/check-dylibs.sh` fails builds if any non-system/Homebrew runtime dependency or dangling `@rpath` reference exists. CI workflows include reusable `build.yml`, platform-dispatch `build-linux.yml`, `build-macos.yml`, `build-windows.yml`, `build-test.yml`, and `release.yml`.

`release.yml` checks the required Google and Microsoft OAuth client IDs and updater signing secrets and verifies that `TAURI_SIGNING_PRIVATE_KEY` derives the public key embedded in `tauri.conf.json` before starting platform builds. It selects the version from `tauri.conf.json`, rejects an existing `v<version>` tag, creates a draft release, builds macOS ARM, macOS Intel, Windows x64, and Linux x64 (`.deb` / `.AppImage`, validated by `scripts/verify-linux-packages.sh`) packages, validates updater signatures and SHA-256 checksums, generates `latest.json` and `SHA256SUMS.txt` (optionally detached-signed into `SHA256SUMS.txt.asc` + `minomeet-release.asc` when `GPG_PRIVATE_KEY` is configured), and publishes the release. Target reverse-DNS Linux App ID for future store submissions: `io.github.shareefmx.Minomeet`.

`scripts/bump-version.mjs` updates `package.json`, `Cargo.toml`, and `tauri.conf.json` atomically; `build-changelog.mjs` generates changelog data; and `verify-release.mjs` validates a release tag and changelog.
