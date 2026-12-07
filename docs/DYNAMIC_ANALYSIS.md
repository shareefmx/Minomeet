# Dynamic Security Analysis & Memory Safety

Minomeet applies runtime security tests, boundary/fuzz inputs, runtime integer overflow & debug assertions, and memory sanitizer checks against isolated synthetic inputs.

## Dynamic Testing & Runtime Assertions

1. **Test Profile Overflow & Debug Assertions (`Cargo.toml`)**
   - `[profile.test]` explicitly enables `debug-assertions = true` and `overflow-checks = true`, ensuring arithmetic overflow and invariant assertions panic immediately during automated tests without slowing release builds.
2. **Adversarial & Malformed Input Suite (`frontend/src-tauri/tests/security_fuzz.rs` + `.github/workflows/fuzz.yml`)**
   - Exercises adversarial path traversal strings (`../`, `\0`, `\r\n`, system roots), `mailto:` header injection payloads, corrupted SQLite files, truncated/malformed WAV (`RIFF`/`WAVE`) headers, corrupted JSON config files, and extreme title lengths (`120+` chars with disallowed filesystem characters).
3. **AddressSanitizer CI Execution (`.github/workflows/fuzz.yml`)**
   - Executes `RUSTFLAGS="-Zsanitizer=address" cargo +nightly test --target x86_64-unknown-linux-gnu -p minomeet --test security_fuzz` on Linux runners (push, PR, daily cron `05:00 UTC`, manual dispatch) to detect out-of-bounds memory access or leaks in native Rust/FFI code paths during tests.
4. **Native Bundle & Quarantine Dynamic Checks (`scripts/`)**
   - `scripts/check-dylibs.sh` inspects compiled Mach-O binaries inside `Minomeet.app` via `otool -L` / `otool -l` / `file`.
   - `scripts/test-macos-download-quarantine.sh` tests Launch Services behavior under `com.apple.quarantine` flags inside an isolated `HOME`.
   - `scripts/verify-linux-packages.sh` dynamically extracts `.deb` & `.AppImage` outputs and verifies ELF shared library resolution with `ldd`.

## Memory-Safety Audit (`dynamic_analysis_unsafe`)

Minomeet includes `unsafe` Rust blocks in platform audio/FFI wrappers (`core_audio.rs`, `system_detector.rs`, `device_monitor.rs`, `permissions.rs`, `stream.rs`, `recording_manager.rs`, `console_utils.rs`) as well as C/C++ native dependencies (`whisper-rs`, `llama-cpp-2`, `ort`). Therefore, **`dynamic_analysis_unsafe` is applicable (NOT N/A)** and is addressed through the AddressSanitizer CI job and runtime assertion suite documented above.
