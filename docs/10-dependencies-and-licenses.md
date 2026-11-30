# 10. Dependencies and licenses

## Direct dependency inventory

Declared direct dependency counts from manifests: 57 Rust runtime dependencies, 10 Rust build dependencies, 6 Rust dev dependencies, 21 target-specific Rust dependency declarations (including the single-instance plugin), 59 npm dependencies, and 16 npm devDependencies. Some crates appear in multiple target/build groups. Rust `cargo tree --locked --depth 1 -p minomeet` resolved Tauri 2.11.1, sqlx 0.8.6, whisper-rs 0.13.2, ort 2.0.0-rc.10, and other lockfile-selected versions. The complete declared package lists are in `frontend/src-tauri/Cargo.toml` and `frontend/package.json`; exact npm transitive resolutions are in `frontend/pnpm-lock.yaml`.

Rust direct runtime crates include: aes-gcm, anyhow, async-trait, base64, bytemuck, bytes, chrono, clap, cpal, crossbeam, dashmap, dirs, ebur128, esaxx-rs, flate2, futures-util, lazy_static, log, ndarray, nnnoiseless, once_cell, open, ort, rand, rayon, realfft, regex, reqwest, ringbuf, rubato, serde, serde_json, sha2, silero_rs, sqlx, symphonia, sysinfo, tar, tauri, tauri-plugin-dialog, tauri-plugin-fs, tauri-plugin-log, tauri-plugin-notification, tauri-plugin-process, tauri-plugin-store, tauri-plugin-updater, tempfile, thiserror, tokio, tokio-util, url, uuid, whatlang, which, xz2, zeroize, zip.

Frontend direct dependencies include Next, React/React DOM, Tauri JS APIs/plugins, BlockNote, Remirror, Tiptap, Radix UI, Tailwind helpers, Framer Motion, React Hook Form, date-fns, lodash, lucide-react, jsPDF, React Markdown, and Zod. The exact names and declared ranges are in `frontend/package.json`.

No Python runtime dependency manifest was found. Python appears in CI scripts for build-time JSON/asset work; those calls use Python standard-library operations in the inspected workflow excerpts.

## Models and sidecars

- FFmpeg: `THIRD_PARTY_NOTICES.md` identifies LGPL builds, gives upstream project references, and distinguishes macOS LGPL-2.1 from Windows/Linux LGPL-2.1-or-later. `frontend/src-tauri/ffmpeg-sources.json` pins URLs and SHA-256 checksums. Do not replace these with GPL-enabled builds without updating legal review and notices.
- llama-helper: Rust package `llama-helper` depends on `llama-cpp-2`; its own manifest does not declare a license. The root project has a LICENSE file, but the redistribution status of the bundled binary and linked llama.cpp components is **Not verified** from the local notice inventory.
- Whisper and Parakeet model weights and built-in GGUF models are downloaded at runtime. Source points to Hugging Face model URLs, but this repository does not include model cards or model license files. Model license and redistribution terms are **Not verified** and should be checked per model before redistribution.
- Rust crate and npm package license metadata was not consolidated into a generated inventory. Their license list is **Not verified** from the source files included here; consult the lockfile/package metadata and upstream licenses before redistribution.
- `vendor/cpal/LICENSE` is present for the vendored CPAL source. The root `LICENSE` identifies the application project license as MIT.
## Direct manifest dependency catalog

The following entries are declarations, not a generated license audit. Feature flags remain in the manifests. Cargo target groups can repeat a crate because each platform selects a distinct declaration.

### Desktop Rust runtime dependencies (`frontend/src-tauri/Cargo.toml`)

| Crate | Declared requirement |
|---|---|
| `aes-gcm` | 0.10.3 |
| `anyhow` | 1.0 |
| `async-trait` | 0.1 |
| `base64` | 0.22.1 |
| `bytemuck` | 1.16.1 |
| `bytes` | 1.9.0 |
| `chrono` | 0.4.31 |
| `clap` | 4.3 |
| `cpal` | 0.15.3 |
| `crossbeam` | 0.8.4 |
| `dashmap` | 6.1.0 |
| `dirs` | 5.0.1 |
| `ebur128` | 0.1 |
| `esaxx-rs` | 0.1.10 |
| `flate2` | 1.0 |
| `futures-util` | 0.3 |
| `lazy_static` | 1.4.0 |
| `log` | 0.4 |
| `ndarray` | 0.16 |
| `nnnoiseless` | 0.5 |
| `once_cell` | 1.17.1 |
| `open` | 5.3.3 |
| `ort` | 2.0.0-rc.10 |
| `rand` | 0.8.5 |
| `rayon` | 1.10 |
| `realfft` | 3.4.0 |
| `regex` | 1.11.0 |
| `reqwest` | 0.11 |
| `ringbuf` | 0.4.8 |
| `rubato` | 0.15.0 |
| `serde` | 1.0 |
| `serde_json` | 1.0 |
| `sha2` | 0.10.8 |
| `silero_rs` | git revision `26a6460` |
| `sqlx` | 0.8 |
| `symphonia` | 0.5.4 |
| `sysinfo` | 0.32 |
| `tar` | 0.4 |
| `tauri` | 2.6.2 |
| `tauri-plugin-dialog` | 2.3.0 |
| `tauri-plugin-fs` | 2.4.0 |
| `tauri-plugin-log` | 2.6.0 |
| `tauri-plugin-notification` | 2.3.1 |
| `tauri-plugin-process` | 2.3.0 |
| `tauri-plugin-store` | 2.4.0 |
| `tauri-plugin-updater` | 2.3.0 |
| `tempfile` | 3.3.0 |
| `thiserror` | 2.0.16 |
| `tokio` | 1.32.0 |
| `tokio-util` | 0.7 |
| `url` | 2.5.0 |
| `uuid` | 1.0 |
| `whatlang` | 0.16.4 |
| `which` | 6.0.1 |
| `xz2` | 0.1 |
| `zeroize` | 1.9.2 |
| `zip` | 2.2 |

### Desktop Rust build dependencies

| Crate | Declared requirement |
|---|---|
| `flate2` | 1.0 |
| `reqwest` | 0.11 |
| `serde` | 1.0 |
| `serde_json` | 1.0 |
| `sha2` | 0.10 |
| `tar` | 0.4 |
| `tauri-build` | 2.3.0 |
| `which` | 6.0.1 |
| `xz2` | 0.1 |
| `zip` | 2.2 |

### Desktop Rust development dependencies

| Crate | Declared requirement |
|---|---|
| `criterion` | 0.5.1 |
| `futures` | 0.3.31 |
| `infer` | 0.15 |
| `memory-stats` | 1.0 |
| `strsim` | 0.10.0 |
| `tempfile` | 3.3.0 |

### Target-specific Rust dependencies: All desktop targets

| Crate | Declared requirement |
|---|---|
| `tauri-plugin-single-instance` | =2.3.7 |

### Target-specific Rust dependencies: macOS

| Crate | Declared requirement |
|---|---|
| `anyhow` | 1.0 |
| `cidre` | git revision `a9587fa` |
| `core-graphics` | 0.23 |
| `dasp` | 0.11.0 |
| `futures-channel` | 0.3.31 |
| `keyring` | 3.1.1 |
| `objc` | 0.2.7 |
| `once_cell` | 1.17.1 |
| `reqwest` | 0.11 |
| `tauri` | 2.6.2 |
| `time` | 0.3 |
| `whisper-rs` | 0.13.2 |

### Target-specific Rust dependencies: Windows

| Crate | Declared requirement |
|---|---|
| `futures-channel` | 0.3.31 |
| `keyring` | 3.1.1 |
| `ort` | 2.0.0-rc.10 |
| `whisper-rs` | 0.13.2 |

### Target-specific Rust dependencies: Linux

| Crate | Declared requirement |
|---|---|
| `futures-channel` | 0.3.31 |
| `keyring` | 3.1.1 |
| `libpulse-binding` | 2.30.1 |
| `whisper-rs` | 0.13.2 |

### `llama-helper` Rust dependencies

| Crate | Declared requirement |
|---|---|
| `anyhow` | 1.0 |
| `encoding_rs` | 0.8 |
| `llama-cpp-2` | =0.1.146 |
| `serde` | 1.0 |
| `serde_json` | 1.0 |

### Desktop frontend npm dependencies: runtime

| Package | Declared requirement |
|---|---|
| `@blocknote/core` | 0.36.0 |
| `@blocknote/react` | 0.36.0 |
| `@blocknote/shadcn` | 0.36.0 |
| `@heroicons/react` | ^2.2.0 |
| `@hookform/resolvers` | ^5.1.1 |
| `@radix-ui/react-accordion` | ^1.2.12 |
| `@radix-ui/react-dialog` | ^1.1.14 |
| `@radix-ui/react-dropdown-menu` | ^2.1.16 |
| `@radix-ui/react-label` | ^2.1.7 |
| `@radix-ui/react-popover` | ^1.1.15 |
| `@radix-ui/react-progress` | ^1.1.8 |
| `@radix-ui/react-scroll-area` | ^1.2.9 |
| `@radix-ui/react-select` | ^2.2.5 |
| `@radix-ui/react-separator` | ^1.1.7 |
| `@radix-ui/react-slot` | ^1.2.3 |
| `@radix-ui/react-switch` | ^1.2.5 |
| `@radix-ui/react-tabs` | ^1.1.12 |
| `@radix-ui/react-tooltip` | ^1.2.8 |
| `@remirror/core` | ^3.0.1 |
| `@remirror/extension-bold` | ^3.0.1 |
| `@remirror/extension-italic` | ^3.0.1 |
| `@remirror/extension-list` | ^3.0.1 |
| `@remirror/extension-markdown` | ^3.0.1 |
| `@remirror/extension-mention` | ^3.0.1 |
| `@remirror/extension-underline` | ^3.0.1 |
| `@remirror/pm` | ^3.0.0 |
| `@remirror/react` | ^3.0.1 |
| `@tanstack/react-virtual` | ^3.13.13 |
| `@tauri-apps/api` | ^2.6.0 |
| `@tauri-apps/plugin-fs` | ^2.4.0 |
| `@tauri-apps/plugin-notification` | ~2.3.1 |
| `@tauri-apps/plugin-os` | ^2.3.2 |
| `@tauri-apps/plugin-process` | ^2.3.0 |
| `@tauri-apps/plugin-store` | ^2.4.0 |
| `@tauri-apps/plugin-updater` | ^2.3.0 |
| `@tiptap/pm` | ^2.10.4 |
| `@tiptap/react` | ^2.10.4 |
| `@tiptap/starter-kit` | ^2.10.4 |
| `@types/lodash` | ^4.17.13 |
| `class-variance-authority` | ^0.7.1 |
| `clsx` | ^2.1.1 |
| `cmdk` | ^1.1.1 |
| `date-fns` | ^4.1.0 |
| `framer-motion` | ^11.15.0 |
| `jspdf` | 4.2.1 |
| `jspdf-autotable` | ^3.8.4 |
| `lodash` | ^4.17.21 |
| `lucide-react` | ^0.469.0 |
| `next` | 15.5.29 |
| `radix-ui` | ^1.4.3 |
| `react` | ^18.2.0 |
| `react-dom` | ^18.2.0 |
| `react-hook-form` | ^7.59.0 |
| `react-markdown` | ^9.0.1 |
| `remark-gfm` | ^4.0.1 |
| `sonner` | ^2.0.7 |
| `tailwind-merge` | ^3.3.1 |
| `tailwindcss-animate` | ^1.0.7 |
| `zod` | ^3.25.71 |

### Desktop frontend npm dependencies: development

| Package | Declared requirement |
|---|---|
| `@tailwindcss/container-queries` | ^0.1.1 |
| `@tailwindcss/typography` | ^0.5.15 |
| `@tauri-apps/cli` | ^2.1.0 |
| `@tauri-apps/plugin-fs` | ~2.4.0 |
| `@types/bun` | 1.3.14 |
| `@types/node` | ^20 |
| `@types/react` | ^18.3.18 |
| `@types/react-dom` | ^18.3.5 |
| `@types/react-test-renderer` | 18.3.1 |
| `autoprefixer` | ^10.0.1 |
| `concurrently` | ^8.2.2 |
| `postcss` | ^8 |
| `react-test-renderer` | 18.3.1 |
| `tailwindcss` | ^3.4.1 |
| `typescript` | ^5.7.2 |
| `wait-on` | ^7.2.0 |

### Web companion npm dependencies: runtime

| Package | Declared requirement |
|---|---|
| `lucide-react` | ^0.468.0 |
| `next` | ^14.2.28 |
| `react` | ^18.3.1 |
| `react-dom` | ^18.3.1 |

### Web companion npm dependencies: development

| Package | Declared requirement |
|---|---|
| `@types/node` | ^22.10.0 |
| `@types/react` | ^18.3.18 |
| `@types/react-dom` | ^18.3.5 |
| `autoprefixer` | ^10.4.20 |
| `eslint` | ^8.57.0 |
| `eslint-config-next` | ^14.2.28 |
| `postcss` | ^8.4.49 |
| `tailwindcss` | ^3.4.17 |
| `typescript` | ^5.6.2 |

## Resolved-version command excerpts

The following lines are excerpts from the measured commands; host-specific working-directory text is omitted.

`cargo tree --locked --depth 1 -p minomeet`:

```text
minomeet v0.1.23
├── ort v2.0.0-rc.10
├── sqlx v0.8.6
├── tauri v2.11.1
└── whisper-rs v0.13.2
[build-dependencies]
└── tauri-build v2.6.1
```

`pnpm list --depth 0` (selected resolved versions):

```text
next 15.5.29
react 18.3.1
react-dom 18.3.1
@tauri-apps/api 2.11.0
typescript 5.9.3
```
