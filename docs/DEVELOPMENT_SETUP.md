# Developer Setup Guide — Minomeet AI

Get a complete local development and test environment running in minutes across **macOS (Apple Silicon & Intel)**, **Windows x64**, and **Linux x64**. See [BUILD.md](../BUILD.md) for production bundling flags and sidecar generation.

---

## 1. Common Tools (All Platforms)

1. **Git** (`git --version`)
2. **Node.js `20`** (`node -v`) and **pnpm `12.21.0`**:
   ```bash
   npm install --global pnpm@12.21.0
   ```
3. **Rustup & Cargo** (workspace MSRV `1.94` for SQLx 0.9.1 and patched SQLite; CI pins `1.99.1` due to Tauri/ORT `OUT_DIR` compatibility):
   ```bash
   curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
   rustup component add rustfmt clippy
   ```
4. **Bun** (fast frontend test runner used by `pnpm test` and `pnpm test:coverage`):
   - macOS / Linux: `curl -fsSL https://bun.sh/install | bash`
   - Windows: `powershell -c "irm bun.sh/install.ps1 | iex"`

---

## 2. Platform-Specific Native Prerequisites

### macOS (Apple Silicon `aarch64` & Intel `x64`)
- Install Apple **Xcode Command Line Tools** (`xcode-select --install`). Provides `clang`, `CoreAudio`, `Metal`, and `ScreenCaptureKit`.
- Set `LZMA_API_STATIC=1` when building production bundles to avoid Homebrew `liblzma.5.dylib` references.
- When building `llama-helper`, pass `CMAKE_DISABLE_FIND_PACKAGE_OpenSSL=TRUE` if Homebrew OpenSSL headers are installed.

### Windows (`x86_64-pc-windows-msvc`)
- Install **Visual Studio Build Tools** with **Desktop development with C++** + Windows 10/11 SDK.
- Install **CMake**, **LLVM/Clang** (`bindgen`), and **WebView2** (pre-installed on Windows 11).
- Install the **Vulkan SDK** (`1.4.309.0+`) if compiling GPU-accelerated `--features vulkan`.

### Linux (`x86_64-unknown-linux-gnu`)
Install GTK/WebKitGTK, PulseAudio, ALSA, SQLite, OpenSSL, and Vulkan development libraries (Debian/Ubuntu):
```bash
sudo apt-get update && sudo apt-get install -y \
  build-essential pkg-config cmake clang libclang-dev \
  libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf \
  libssl-dev libasound2-dev libpulse-dev libvulkan-dev vulkan-tools \
  libsqlite3-dev fuse libfuse2 shellcheck
```

---

## 3. Clone, Install, Run & Test

```bash
# 1. Clone repository
git clone https://github.com/shareefmx/Minomeet.git
cd Minomeet

# 2. Install locked frontend dependencies
cd frontend
pnpm install --frozen-lockfile

# 3. Optional quick verification (UI-only dev server)
pnpm dev

# 4. Launch full Tauri desktop app in debug mode
pnpm tauri:dev

# 5. Run checks & test suites
pnpm typecheck
pnpm lint
pnpm test
pnpm test:coverage

# 6. Run Rust formatting, linter & tests (from repo root or frontend/src-tauri)
cd ..
cargo fmt --check
cargo clippy -p minomeet --tests
SKIP_FFMPEG_DOWNLOAD=1 cargo test -p minomeet --locked --test upgrade_migration --test security_fuzz --test build_idempotency
SKIP_FFMPEG_DOWNLOAD=1 cargo test -p minomeet --locked --lib

# 7. Production build
cd frontend
LZMA_API_STATIC=1 pnpm tauri:build
```

> **Note:** On headless CI or Rust-only environments where static FFmpeg download is skipped, pass `SKIP_FFMPEG_DOWNLOAD=1` with placeholder binaries in `frontend/src-tauri/binaries/` (see `.github/workflows/ci.yml`).
