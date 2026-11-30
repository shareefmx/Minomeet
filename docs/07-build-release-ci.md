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

- App and OAuth: `MINOMEET_GOOGLE_CLIENT_ID`, `MINOMEET_GOOGLE_CLIENT_SECRET`, `MINOMEET_MICROSOFT_CLIENT_ID`, `MINOMEET_MICROSOFT_TENANT_ID`, `MINOMEET_MICROSOFT_REDIRECT_NO_PORT`.
- Local behavior/build: `MINOMEET_DEBUG_LOG`, `MINOMEET_DOODLE_URL`, `MINOMEET_LLAMA_HELPER`, `LLAMA_IDLE_TIMEOUT`, `SKIP_FFMPEG_DOWNLOAD`, `NODE_ENV`, `PORT`, `NEXT_PUBLIC_GIT_COMMIT`, `MINOMEET_RSA_PUBLIC_KEY`.
- Acceleration: `TAURI_GPU_FEATURE`, `CUDA_HOME`, `CUDA_PATH`, `ROCM_PATH`, `VULKAN_SDK`, `BLAS_INCLUDE_DIRS`.
- Signing/release secret names: `TAURI_SIGNING_PRIVATE_KEY`, `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_ID`, `APPLE_ID_PASSWORD`, `APPLE_TEAM_ID`, `KEYCHAIN_PASSWORD`, `SM_API_KEY`, `SM_HOST`, `SM_CLIENT_CERT_FILE_B64`, `SM_CLIENT_CERT_PASSWORD`, `SM_CODE_SIGNING_CERT_SHA1_HASH`, `GITHUB_TOKEN`.
- Build workflow also uses `SUPABASE_URL` and `SUPABASE_ANON_KEY` names for online license verification.

The repository has `.env` files, but their values were not read or printed. Example files supply names only.

## Signing, updater, and release flow

`tauri.conf.json` enables updater artifacts and points at the latest GitHub release manifest. macOS hardened runtime is enabled and entitlements are configured; the manifest signing identity is null. Windows bundles use `frontend/src-tauri/scripts/sign-windows.ps1`. CI workflows include reusable `build.yml`, platform-dispatch `build-linux.yml`, `build-macos.yml`, `build-windows.yml`, `build-test.yml`, and `release.yml`.

`release.yml` checks required OAuth secret names, selects the version from `tauri.conf.json`, rejects an existing `v<version>` tag, creates a draft release, builds macOS ARM/Linux x64/Windows x64 packages, downloads and verifies signed assets, generates `latest.json`, and has a later publication step. Manual release execution and signing secrets are required by that workflow. Exact remote release outcomes are **Not verified**.

`package.json`, `Cargo.toml`, and `tauri.conf.json` all declare 0.1.23 in this checkout. `scripts/bump-version.mjs` updates version sources, `build-changelog.mjs` generates changelog data, and `verify-release.mjs` checks a release tag and changelog. The release workflow tags with `v` plus the configured version.
