# Third-Party Notices

Minomeet AI bundles or incorporates third-party open-source components under their original licenses and copyright notices. **Third-party code retains its upstream license terms and is never relicensed under MIT.** Complete SPDX license texts reside in [`LICENSES/`](LICENSES/) and machine-readable mappings in [`REUSE.toml`](REUSE.toml).

## Vendored Source Code

### `cpal` (`vendor/cpal/`)
- **License:** Apache License, Version 2.0 (`Apache-2.0`) — see [`vendor/cpal/LICENSE`](vendor/cpal/LICENSE) and [`LICENSES/Apache-2.0.txt`](LICENSES/Apache-2.0.txt)
- **Upstream:** https://github.com/rustaudio/cpal (`0.15.3`)
- **Attribution:** Copyright `cpal` contributors (preserved via `[patch.crates-io]` for cross-platform audio stream handling).

## Third-Party Assets & Icons

### Font Awesome Free SVG Symbols (`frontend/public/social-icons.svg`)
- **License:** Creative Commons Attribution 4.0 International (`CC-BY-4.0`) — see [`LICENSES/CC-BY-4.0.txt`](LICENSES/CC-BY-4.0.txt)
- **Upstream:** https://fontawesome.com (`Font Awesome Free 6.7.2` by `@fontawesome`)
- **Attribution:** `Copyright 2024 Fonticons, Inc. Adapted into symbols with inherited color.`

## Bundled Native Sidecars

### FFmpeg (LGPL Builds)
Minomeet uses **LGPL** static builds of **FFmpeg** (without GPL components such as `--enable-gpl` / x264 / x265) for audio/video media conversion during import.
- **macOS (`aarch64-apple-darwin`, `x86_64-apple-darwin`):** FFmpeg `8.1.2` (`LGPL-2.1` — https://github.com/mt-mograph/ffmpeg-lgpl)
- **Windows (`x86_64-pc-windows-msvc`) & Linux (`x86_64-unknown-linux-gnu`, `aarch64-unknown-linux-gnu`):** FFmpeg `8.1.3` (`LGPL-2.1-or-later` — https://github.com/BtbN/FFmpeg-Builds)
- **License Text:** [`LICENSES/LGPL-2.1-or-later.txt`](LICENSES/LGPL-2.1-or-later.txt) · https://ffmpeg.org/legal.html
- **Manifest & Checksums:** [`frontend/src-tauri/ffmpeg-sources.json`](frontend/src-tauri/ffmpeg-sources.json)

### `llama-helper` & Upstream Libraries
- `llama-helper` (`llama-helper/`) links `llama-cpp-2` (`MIT`) and `encoding_rs` (`Apache-2.0 OR MIT`).
- Full transitive Rust (`841` Cargo crates) and frontend (`939` npm packages) inventories can be exported into CycloneDX 1.5 and SPDX 2.3 JSON using `node scripts/generate-sbom.mjs` (see [`docs/DEPENDENCY_SECURITY.md`](docs/DEPENDENCY_SECURITY.md)).
