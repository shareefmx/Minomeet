# Application & Native Binary Hardening (`hardening`)

Minomeet AI combines memory-safe Rust, WebView sandboxing, compiler/linker hardening flags, and strict `unsafe` FFI documentation across macOS, Windows, and Linux.

---

## 1. Platform Binary Hardening Matrix

| Platform | Verified Protections & Flags | Verification Tooling & Notes |
|---|---|---|
| **macOS (Apple Silicon & Intel)** | **ASLR / PIE (`PIE` flag verified)**, **Hardware DEP/NX (ARM64 non-executable stack/heap)**, **Hardened Runtime (`hardenedRuntime: true`)**, **Minimal Entitlements** (`audio-input`, `audio-output`, `microphone`, `screen-capture`; no `allow-jit` or `disable-library-validation`), **Static `liblzma`**, `@rpath`-portable dylib resolution | Verified locally with `otool -hVv target/debug/minomeet` and `otool -hVv target/debug/llama-helper`: both report `MH_MAGIC_64 ARM64 EXECUTE ... PIE` without `ALLOW_STACK_EXECUTION` or `ALLOW_HEAP_EXECUTION`. CI enforces [`scripts/check-dylibs.sh`](../scripts/check-dylibs.sh). Release builds use ad-hoc signing (`-`). |
| **Linux (`x86_64`)** | **PIE**, **DEP/NX (`-Wl,-z,noexecstack`)**, **Full RELRO + Immediate Binding (`-Wl,-z,relro,-z,now`)** added to `.github/workflows/build.yml`, **Portable `x86-64-v2`** (`-C target-cpu=x86-64-v2`), static `.deb`/`.AppImage` library checks | Verified in CI via [`scripts/verify-linux-packages.sh`](../scripts/verify-linux-packages.sh) and `.github/verify-portable-ggml.cjs`. Local `readelf -l -d` check is run on Ubuntu CI runners rather than macOS hosts. |
| **Windows (`x64`)** | MSVC `/DYNAMICBASE` (ASLR), `/NXCOMPAT` (DEP), `/GS` stack security cookies, Rust `overflow-checks = true` in `[profile.test]` & `[profile.release]`, `x86-64-v2` portable build | `link.exe` defaults under `windows-latest` MSVC toolchain; Authenticode EV signing remains disabled cleanly (`sign-binaries: false`) until approved credentials exist. |

---

## 2. Rust Compiler Profiles & Memory Safety

- **[`Cargo.toml`](../Cargo.toml):**
  - `[profile.test]`: `debug-assertions = true`, `overflow-checks = true`
  - `[profile.release]`: `codegen-units = 1`, `lto = true`, `opt-level = "s"`, `overflow-checks = true`
  - `[profile.release-debug]`: `inherits = "release"`, `debug = true`, `strip = "none"`
- **`llama-helper` (`llama-helper/src/main.rs`):** Zero `unsafe` blocks in first-party Rust wrapper code.

---

## 3. Compiled `unsafe` Inventory (17 Total — 100% Documented with `// SAFETY:` & Null Guards)

Every compiled `unsafe` block and trait impl in `frontend/src-tauri/src/` is restricted to OS audio/display FFI and includes an explicit `// SAFETY:` invariant comment:

| Location | Count | Purpose & Documented Invariant |
|---|---:|---|
| `audio/recording_manager.rs` | 1 | `unsafe impl Send for RecordingManager` — internal handles protected by `Arc<Mutex<...>>`. |
| `audio/stream.rs` | 3 | `unsafe impl Send` for `StreamBackend`, `AudioStream`, `AudioStreamManager` — `cpal::Stream` wrapper lifetime bound cleanly. |
| `audio/device_monitor.rs` | 3 | `unsafe impl Send for DeviceChangeListenerGuard` + CoreAudio `device_list_changed_callback` & cleanup (`Box::from_raw`), null-checked before dereferencing `client_data`. |
| `audio/capture/core_audio.rs` | 1 | CoreAudio `IOProc` fallback `slice::from_raw_parts`, null-checked (`!first_buffer.data.is_null()`) and size-checked. |
| `audio/system_detector.rs` | 4 | CoreAudio property listener callbacks (`device_listener`, `system_listener`), null-checked on both `client_data` and `addresses` before slicing/dereferencing. |
| `audio/permissions.rs` | 2 | CoreGraphics `CGPreflightScreenCaptureAccess()` and `CGRequestScreenCaptureAccess()` C APIs taking zero pointer arguments. |
| `console_utils/console_utils.rs` | 3 | Win32 `#[cfg(target_os = "windows")]` `GetConsoleWindow` / `AllocConsole` / `ShowWindow` with explicit null check before `ShowWindow`. |

---

## 4. Tauri Sandbox & Attack-Surface Minimization

- WebView executes with `withGlobalTauri: false`, zero `tauri-plugin-shell` exposure, `object-src 'none'`, `frame-ancestors 'none'`, and loopback-restricted HTTP `connect-src`.
- Removed wildcard filesystem permissions (`fs:read-all`, `fs:write-all`, `fs:scope-download`) from [`frontend/src-tauri/tauri.conf.json`](../frontend/src-tauri/tauri.conf.json), retaining `"fs:default"` and `$APPDATA/*` scope cleanly.
