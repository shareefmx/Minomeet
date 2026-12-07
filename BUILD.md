# Building Minomeet From Source

This guide covers building Minomeet AI locally across **macOS (Apple Silicon & Intel)**, **Windows (x64)**, and **Linux (x64)** using free, open-source developer tooling alongside required OS SDKs.

## Common Prerequisites

- **Git**
- **Node.js 20** and **pnpm `12.21.0`** (`npm install --global pnpm@12.21.0`)
- **Rust toolchain** (minimum `1.82` for workspace crates; CI uses Rust `1.99.1`)
- **Bun** (for running frontend tests: `cd frontend && pnpm test`)

## Platform Prerequisites

### macOS (`aarch64-apple-darwin` & `x86_64-apple-darwin`)
- **Xcode Command Line Tools** (`xcode-select --install`) and Apple SDK frameworks (`CoreAudio`, `Metal`, `ScreenCaptureKit` on modern macOS). *(Proprietary OS SDK provided free by Apple.)*
- Metal GPU acceleration is enabled by default (`llama-helper` compiles with `--features metal`).
- Always build `xz2` with `LZMA_API_STATIC=1` so binaries do not link machine-local Homebrew `liblzma.5.dylib`.
- Release builds are ad-hoc signed (`signingIdentity: "-"`) and verified with `scripts/check-dylibs.sh`. Paid Apple Developer ID credentials are **not** required to build or run locally.

### Windows (`x86_64-pc-windows-msvc`)
- **Microsoft Visual Studio Build Tools** with the **Desktop development with C++** workload and Windows 10/11 SDK. *(Proprietary OS SDK provided free by Microsoft.)*
- **WebView2 Runtime** (pre-installed on Windows 11).
- **CMake**, **LLVM/Clang** (for bindgen crates), and **Vulkan SDK** (when building `--features vulkan` for whisper/llama GPU acceleration).

### Linux (`x86_64-unknown-linux-gnu`)
Install Tauri v2 and audio system packages (Debian/Ubuntu example):

```sh
sudo apt-get update
sudo apt-get install -y \
  build-essential pkg-config cmake clang libclang-dev \
  libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf \
  libssl-dev libasound2-dev libpulse-dev libvulkan-dev vulkan-tools \
  libsqlite3-dev fuse libfuse2
```

## Sidecars (`ffmpeg` & `llama-helper`)

Minomeet bundles two `externalBin` sidecars configured in `frontend/src-tauri/tauri.conf.json`:

1. **FFmpeg (LGPL build verified by SHA-256):**
   ```sh
   node scripts/fetch-ffmpeg.mjs --target <rust-target-triple>
   ```
2. **Built-in LLM sidecar (`llama-helper`):**
   ```sh
   # macOS (Metal)
   CMAKE_DISABLE_FIND_PACKAGE_OpenSSL=TRUE cargo build --release --target <target> -p llama-helper --features metal
   # Linux (Vulkan)
   CMAKE_DISABLE_FIND_PACKAGE_OpenSSL=TRUE cargo build --release --target x86_64-unknown-linux-gnu -p llama-helper --features vulkan
   # Windows (CPU-only helper; whisper-rs uses Vulkan)
   $env:CMAKE_DISABLE_FIND_PACKAGE_OpenSSL = "TRUE"; cargo build --release -p llama-helper
   ```
   Copy the compiled binary into `frontend/src-tauri/binaries/llama-helper-<target-triple>` (with `.exe` suffix on Windows).

## Install Frontend Dependencies & Build

```sh
cd frontend
pnpm install --frozen-lockfile
```

### Development Run
```sh
pnpm tauri:dev
```

### Production Build
```sh
# Current host machine (auto-detects GPU flags via frontend/scripts/tauri-auto.js)
LZMA_API_STATIC=1 pnpm tauri:build
```

Explicit target examples:
- macOS Apple Silicon: `LZMA_API_STATIC=1 pnpm tauri -- build --target aarch64-apple-darwin`
- macOS Intel: `LZMA_API_STATIC=1 pnpm tauri -- build --target x86_64-apple-darwin`
- Windows x64 (Vulkan): `pnpm tauri -- build --target x86_64-pc-windows-msvc -- --features vulkan`
- Linux x64 (Vulkan): `pnpm tauri -- build --target x86_64-unknown-linux-gnu --bundles deb,appimage -- --features vulkan`

## Standard Verification Commands

```sh
# Frontend type check, lint, and tests (run inside frontend/)
pnpm exec tsc --noEmit
pnpm lint
pnpm test
pnpm test:coverage

# Rust workspace formatting, linting, and tests
cargo fmt --check
cargo clippy -p minomeet --all-targets
cargo test -p minomeet

# Platform bundle verification
./scripts/check-dylibs.sh path/to/Minomeet.app arm64   # macOS
./scripts/verify-linux-packages.sh --bundle-dir target/x86_64-unknown-linux-gnu/release/bundle  # Linux
node scripts/verify-release.mjs                        # Release metadata/version parity
```

For CI automation details, see [docs/07-build-release-ci.md](docs/07-build-release-ci.md).
