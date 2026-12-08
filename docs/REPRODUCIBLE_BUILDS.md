# Reproducible Builds & Empirical Verification (`build_repeatable`)

This document describes Minomeet AI's deterministic build controls and reports the **actual byte-for-byte SHA-256 comparison results** across independent clean builds.

---

## 1. Deterministic Controls Implemented

- **Locked Dependency Graphs:** `Cargo.lock` (`cargo build --locked` / `cargo test --locked`) and `frontend/pnpm-lock.yaml` (`pnpm install --frozen-lockfile`).
- **Pinned CI Toolchains & Sidecars:**
  - Rust `1.99.1` pinned in `.github/workflows/build.yml` (`build-macos.yml`, `build-windows.yml`, `build-linux.yml`), MSRV `1.94` in `Cargo.toml` for the SQLx 0.9.1 SQLite security fix.
  - Node.js `20`, `pnpm 12.21.0`, pinned LGPL FFmpeg SHA-256 manifest (`ffmpeg-sources.json`), pinned ONNX Runtime NuGet SHA-256 (`build/onnxruntime.rs`), and pinned CMake/Rust crates (`llama-cpp-2 =0.1.146`, `silero-rs` rev `26a6460`, `cidre` rev `a9587fa`).
- **Deterministic Frontend Export ID (`frontend/next.config.js`):** When `SOURCE_DATE_EPOCH` is set, `generateBuildId` returns deterministic `repro-${SOURCE_DATE_EPOCH}` rather than a random Next.js build hash.
- **Deterministic Rust Path Remapping & Archive Dates:** `SOURCE_DATE_EPOCH=1700000000`, `ZERO_AR_DATE=1`, and `RUSTFLAGS="--remap-path-prefix=$PWD=/workspace --remap-path-prefix=$HOME/.cargo=/cargo"`.

---

## 2. Independent Clean Build Comparison Results (Verified December 7, 2026)

### A. Static Next.js Frontend Export (`frontend/out`)
Two completely clean builds (`rm -rf out .next && SOURCE_DATE_EPOCH=1700000000 pnpm build`):
- **Before `generateBuildId` fix:** `82 / 100` files identical (`18` differed solely due to Next.js random build ID `yx87Z1...` vs `rw5A93...`).
- **After `generateBuildId` fix (`frontend/next.config.js`):** **`100 / 100` files SHA-256 identical** (`0` diffs across all HTML, TXT, JS chunks, CSS, and font assets).

### B. Native Rust + C++ Sidecar Binary (`llama-helper`)
Two clean builds into independent target directories (`--target-dir /tmp/repro-helper-1` and `--target-dir /tmp/repro-helper-2`) with identical environment (`SOURCE_DATE_EPOCH=1700000000 ZERO_AR_DATE=1 CMAKE_DISABLE_FIND_PACKAGE_OpenSSL=TRUE --locked --release`):
- Build 1 SHA-256: `d73083590ac7474e964f3f58051dadac92253dcf118db8177c479f9890a1487b`
- Build 2 SHA-256: `d73083590ac7474e964f3f58051dadac92253dcf118db8177c479f9890a1487b`
- **Result:** **Bit-for-bit identical (`0` byte difference).**

---

## 3. Reproducibility Scope & Honest Limitations

> **OpenSSF Scope Disclosure:**
> - **Demonstrated Bit-for-Bit Reproducible:** Unsigned Next.js static frontend export (`frontend/out`, `100/100` files under `SOURCE_DATE_EPOCH`) and `llama-helper` native Rust/C++ binary (`aarch64-apple-darwin`, same host environment, `SOURCE_DATE_EPOCH` + `ZERO_AR_DATE=1` + `--remap-path-prefix`).
> - **Not Yet Verified / Nondeterministic:** Full packaged OS installers (`.dmg`, `.msi`, `-setup.exe`, `.deb`, `.AppImage`) and cross-runner `minomeet` full `.app` bundles embed OS bundler metadata (DMG HFS/APFS volume timestamps, Mach-O `LC_UUID` / code-signature timestamps when signed, NSIS/MSI timestamps, and `MINOMEET_DOODLE_URL` / OAuth build-time env configuration). Therefore, full release installer reproducibility (`build_repeatable`) remains **Unmet** until end-to-end dual clean CI installer builds pass `diffoscope`/SHA-256 normalization checks.
