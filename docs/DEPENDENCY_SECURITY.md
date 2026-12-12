# Dependency Inventory, SBOMs & Vulnerability Monitoring

> **Current main status (checked 2026-12-12, commit `2ca30c3`):** CI's Cargo Audit, pnpm Audit, OSV-Scanner, Semgrep, and Gitleaks checks passed for the OAuth-fix source. The v0.1.32 release includes attached SPDX and CycloneDX SBOMs; their published manifests contain 2,126 SPDX packages and 2,146 CycloneDX components. The older December 7 advisory inventory below is historical and must not be used as the current dependency count. See [`QUALITY_REPORT.md`](QUALITY_REPORT.md) for current Codecov coverage and source timestamps. Scorecard data must be read from its linked, dated workflow report rather than inferred from an older commit.

Minomeet AI tracks all Rust, npm, vendored, Git-pinned, and bundled native binary dependencies using lockfiles (`Cargo.lock`, `frontend/pnpm-lock.yaml`), pinned integrity hashes, automated security scanners, and machine-readable SBOMs.

---

## 1. Machine-Readable SBOM Generation (`external_dependencies`)

- **Release CI SBOMs (`.github/workflows/release.yml`):** The release workflow generates **SPDX JSON** (`minomeet-sbom.spdx.json`) and **CycloneDX JSON** (`minomeet-sbom.cdx.json`) via `anchore/sbom-action`. Both are attached to the published [`v0.1.32` release](https://github.com/shareefmx/Minomeet/releases/tag/v0.1.32); verify the chosen release's asset list and provenance before using an SBOM.
- **Local / Developer SBOM Generator ([`scripts/generate-sbom.mjs`](../scripts/generate-sbom.mjs)):** Generates both CycloneDX 1.5 and SPDX 2.3 JSON manifests offline covering Cargo, npm, and manually staged external binaries:
  ```bash
  node scripts/generate-sbom.mjs --out-dir /tmp/minomeet-sbom
  ```
  - The release-attached `v0.1.32` manifests report **`2,126` SPDX packages** and **`2,146` CycloneDX components**. These counts use different SBOM formats and are not directly interchangeable with the local generator's combined-component count.

---

## 2. Externally Maintained & Bundled Components (`updateable_reused_components`)

| Component | Version / Pin | Upstream Source | License | Integrity & Update Procedure |
|---|---|---|---|---|
| **FFmpeg sidecar** | `8.0.1` (`b8.0.1` Windows/Linux, `macos-arm64` `master-20260405`, `macos-x64` `8.0.1`) | `BtbN/FFmpeg-Builds` & `evermeet.cx` | LGPL (`<=2.1`/`3.0` per manifest) | Pinned archive + binary SHA-256 in [`frontend/src-tauri/ffmpeg-sources.json`](../frontend/src-tauri/ffmpeg-sources.json); update URL & SHA-256 and run `cargo test --test build_idempotency` |
| **ONNX Runtime (Windows x64)** | `1.22.0` | NuGet `Microsoft.ML.OnnxRuntime` | MIT | Pinned archive + per-DLL SHA-256 in [`frontend/src-tauri/build/onnxruntime.rs`](../frontend/src-tauri/build/onnxruntime.rs); bump NuGet version & hashes cleanly |
| **`llama.cpp` (`llama-cpp-2`)** | `=0.1.146` | crates.io `llama-cpp-2` (`utilityai/llama-cpp-rs`) | MIT / Apache-2.0 | Pinned in [`llama-helper/Cargo.toml`](../llama-helper/Cargo.toml); update crate version & test `cargo build -p llama-helper` |
| **`whisper.cpp` (`whisper-rs`)** | `0.13.2` | crates.io `whisper-rs` | Unlicense / MIT | Standard Cargo dependency in `frontend/src-tauri/Cargo.toml`; portable GGML flags enforced by `.github/force-portable-ggml.cmake` |
| **CPAL audio backend** | `0.15.3` (workspace-patched) | Upstream `rustaudio/cpal` | Apache-2.0 | Isolated patch in `vendor/cpal/`; minimize diff & re-evaluate upstream upgrade in `Cargo.toml` |
| **`silero_rs` & `cidre`** | Pinned Git revisions `26a6460`, `a9587fa` | GitHub `emotechlab/silero-rs`, `yury/cidre` | MIT / Apache-2.0 | Commit revisions pinned in `Cargo.toml` / `Cargo.lock` |
| **Speech & Local AI Model Weights** | Downloaded on user opt-in | Hugging Face model repositories | Model-card licenses (`CC-BY-4.0`, `MIT`, `Apache-2.0`, Gemma/Qwen terms) | Never compiled into installer binaries; managed by user in `<AppData>/models/` |

---

## 3. Automated Dependency Monitoring & Audit Triage (`dependency_monitoring`)

Monitoring runs continuously via [`.github/dependabot.yml`](../.github/dependabot.yml) (weekly `npm`, `cargo`, `github-actions` updates) and [`.github/workflows/security.yml`](../.github/workflows/security.yml) (daily schedule + push/PR runs of `cargo audit`, `pnpm audit`, pinned **OSV-Scanner `v2.7.1`**, Semgrep CE, and Gitleaks).

### Historical scan findings & disposition (December 7, 2026)

The detailed advisories and package versions in the following list describe the December 7 scan, not the current lockfiles. For a current audit, run the `Security Scanning (Semgrep, Secrets & Dependencies)` workflow on `main` and inspect its `cargo audit`, `pnpm audit`, and OSV-Scanner job output.

1. **Cargo (`cargo audit`):**
   - **Remediated during Silver Quality pass:** Updated `anyhow` (`1.0.102 → 1.0.105`, clearing `RUSTSEC-2026-0190`) and `serde_json` (`1.0.149 → 1.0.157`, clearing `RUSTSEC-2026-0649` and `RUSTSEC-2026-0650`), reducing total advisories from `24` → `22` (plus `18` allowed unmaintained/yanked notices).
   - **Remaining `22` Rust Advisories (Honest Transitive Evaluation):**
     - `zip` (`2.4.2` & `4.6.1`, `6` CVEs each: symlink/traversal/AES edge cases): pulled transitively by Tauri/bundler build crates & DOCX handling; tracked on `ROADMAP.md` Q3 upgrade once `tauri` 2.x/ecosystem unblocks `zip >= 9.x`. Desktop app validates all user archive/file paths in `lib.rs` and `meeting_folders.rs`.
     - `quick-xml` (`0.37.5` & `0.39.4`, `RUSTSEC-2026-0194`/`0195`): XML parser DoS in transitive dependency graph (`docx`/SVG/plist tooling); untrusted external XML feeds are not parsed.
     - `rkyv` (`0.7.46`, `RUSTSEC-2026-0235`): transitive inside `ort 2.0.0-rc.10`; app does not deserialize untrusted `rkyv` payloads over network.
     - `h2` (`0.3.27`, `RUSTSEC-2026-0258`), `libsqlite3-sys` (`0.30.1`, `RUSTSEC-2026-0459`), `rsa` (`0.9.10`, `RUSTSEC-2023-0071`), `url` (`2.5.8`, `RUSTSEC-2026-0592`), `ringbuf` (`0.4.8`, `RUSTSEC-2026-0293`), `glib` (`0.18.5`, `RUSTSEC-2024-0429`), `atty` (`0.2.14`, `RUSTSEC-2021-0145`): transitive constraints inside `reqwest 0.11`, `sqlx 0.8` (which enables unused MySQL RSA feature via `sqlx-mysql` dependency graph unless removed downstream), `tauri 2.6.2`, `webkit2gtk`, and audio ring buffers (`Drop` never intentionally panics in audio callbacks). Planned upstream bump tracked on Q3 roadmap.

2. **Frontend npm (`pnpm audit`):**
   - Latest scan: **`42` advisories** (`1` critical `shell-quote`, `14` high `axios`/`form-data`/`follow-redirects`/`joi`, `23` moderate `axios`/`postcss`/`uuid`/`brace-expansion`, `4` low `@babel/core`/`postcss-selector-parser`/`joi`).
   - **Disposition:** Primarily build-time / CLI dev tooling (`eslint`, `wait-on`, `@tauri-apps/cli`, `postcss`, `@babel/core`) rather than packaged static desktop WebView execution in `frontend/out` (which runs offline static assets and dispatches HTTP via Rust/Tauri IPC). Planned incremental `next` / `@blocknote` / dev-dependency upgrades tracked without breaking ProseMirror overrides in `frontend/package.json`.

3. **Deprecated Interfaces Audit (`interfaces_current`):**
   - `cargo check --all-targets`: **`0` Rust deprecation warnings**.
   - `frontend/src`: replaced deprecated `String.prototype.substr` calls in `AISummary/index.tsx` and `analytics.ts` with `.slice()`; retained `document.execCommand('copy')` in `export.ts` strictly as a legacy WebView clipboard fallback inside a `try/catch` behind `navigator.clipboard.writeText`.
