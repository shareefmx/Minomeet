# Build System, Native Environment Variables & Debug Preservation

Minomeet AI uses a dependency-aware, non-recursive workspace build orchestrated by **Cargo Workspace** ([`Cargo.toml`](../Cargo.toml)) and **pnpm** ([`frontend/package.json`](../frontend/package.json)) with Tauri v2 CLI bundling ([`frontend/src-tauri/tauri.conf.json`](../frontend/src-tauri/tauri.conf.json)).

---

## 1. Dependency-Aware Workspace Architecture (`build_non_recursive`)

- **Rust Workspace Root (`Cargo.toml`):** Declares `resolver = "2"` across `members = ["frontend/src-tauri", "llama-helper"]`, workspace crate patch `[patch.crates-io] cpal = { path = "vendor/cpal" }`, shared `[workspace.dependencies]`, and unified `target/` artifact DAG resolution. Cargo builds all Rust/C++ crate dependencies (`whisper-rs`, `llama-cpp-sys-2`, `ort`, `sqlx`, `vendor/cpal`) in topological order—without fragile recursive `make -C` sub-directory loops.
- **Frontend Orchestration:** `pnpm build` executes `next build` (`output: 'export'` into `frontend/out`), which Tauri embeds cleanly (`frontendDist: "../out"`).

---

## 2. Standard Native Compiler & Linker Environment Variables (`build_standard_variables`)

Cargo (`cc` / `cmake` build scripts) and Tauri honor externally supplied environment variables without overwriting caller-provided values:
- **Supported C/C++/Rust variables:** `CC`, `CXX`, `CFLAGS`, `CXXFLAGS`, `CPPFLAGS`, `LDFLAGS`, `RUSTFLAGS`, `CARGO_ENCODED_RUSTFLAGS`, and `CMAKE_PROJECT_INCLUDE`.
- **CI Preservation Guarantee:** `.github/workflows/build.yml` and `.github/workflows/build-windows.yml` append portable CPU baseline flags cleanly (`${RUSTFLAGS:+$RUSTFLAGS }-C target-cpu=x86-64-v2`) rather than overwriting caller `RUSTFLAGS`.
- **Verified Propagation Check (`cargo build -vv -p llama-helper`):** Setting `CFLAGS="-DMINOMEET_CUSTOM_CFLAG=1"`, `CXXFLAGS="-DMINOMEET_CUSTOM_CXXFLAG=1"`, and `RUSTFLAGS="-C debuginfo=2"` verified propagation directly into `llama-cpp-sys-2` CMake (`-DCMAKE_C_FLAGS=... -DMINOMEET_CUSTOM_CFLAG=1`, `-DCMAKE_CXX_FLAGS=... -DMINOMEET_CUSTOM_CXXFLAG=1`) and `rustc` (`-C debuginfo=2`).

### Documented Platform-Specific Exceptions
- **macOS OpenSSL Clash in `llama-helper`:** Pass `CMAKE_DISABLE_FIND_PACKAGE_OpenSSL=TRUE` (also set automatically by `frontend/build-gpu.sh` and `scripts/build-macos-release.sh`) because `llama.cpp`'s bundled `cpp-httplib` fails C++ compilation against macOS/Homebrew OpenSSL 3/4 `const X509_NAME` headers, while `llama-helper` does not use HTTPS.
- **macOS Homebrew Isolation:** Production macOS builds set `LZMA_API_STATIC=1` and verify via `scripts/check-dylibs.sh` that zero binaries link `/opt/homebrew` or `/usr/local`.

---

## 3. Debug Information Preservation (`build_preserve_debug`)

- **Cargo Profiles (`Cargo.toml`):**
  - `[profile.test]`: `debug-assertions = true`, `overflow-checks = true`.
  - `[profile.dev]`: Full DWARF/PDB debug symbols enabled (`cargo tauri:dev` / `cargo test`).
  - `[profile.release]`: Optimized (`opt-level = "s"`, `lto = true`, `codegen-units = 1`), with `[profile.release.build-override] strip = "none"` and **no unconditional symbol stripping** in `[profile.release]`.
  - `[profile.release-debug]`: Inherits `"release"` optimization with explicit `debug = true` and `strip = "none"`.
- **Building with Debug Information Preserved:**
  ```bash
  # Optimized binary retaining full debug symbols:
  CMAKE_DISABLE_FIND_PACKAGE_OpenSSL=TRUE cargo build --profile release-debug -p llama-helper
  # Or pass debuginfo flags explicitly via Cargo env:
  CARGO_PROFILE_RELEASE_DEBUG=true CMAKE_DISABLE_FIND_PACKAGE_OpenSSL=TRUE cargo build --release -p llama-helper
  # Verify symbol preservation on macOS (or `readelf -S` / `objdump --syms` on Linux):
  dsymutil -s target/release-debug/llama-helper
  ```
- **Packaging Script Note:** `frontend/build-gpu.sh` exports `NO_STRIP=true` for Tauri AppImage bundling so `linuxdeploy` does not strip native symbols unexpectedly.
