# 02. Repository map and measured size

## Two-level map

```text
.
├── .github/workflows/       CI, platform build, release workflows
├── design/                  Logo and social-preview images
├── frontend/
│   ├── src/                 Next.js routes, React screens, components, contexts, services
│   ├── src-tauri/           Rust Tauri app, migrations, capabilities, sidecars, templates
│   ├── tests/               Bun frontend tests
│   ├── scripts/             Tauri wrapper and GPU-detection helpers
│   ├── public/              Static images and fonts
│   └── package.json         Frontend and desktop build scripts/dependencies
├── llama-helper/src/        Rust subprocess for llama.cpp inference
├── scripts/                 Release, version, signing, and FFmpeg fetch helpers
├── tests/fixtures/          Shared sample media used by native tests
├── vendor/cpal/             Vendored CPAL source patched by the workspace manifest
├── Cargo.toml               Rust workspace and release profile
├── Cargo.lock               Locked Rust dependency graph
├── README.md                Project quick-start and build notes
├── LICENSE                  Root project license file
└── THIRD_PARTY_NOTICES.md   FFmpeg redistribution notice
```

`frontend/node_modules`, `frontend/.next`, `frontend/out`, `target`, and `.git` were present during inspection and excluded from source counts. `.env` files were seen by name only and were not read.

## Important source files

| File | Role confirmed from source |
|---|---|
| `frontend/src-tauri/src/lib.rs` | Tauri builder, managed state, startup hooks, and `generate_handler!` command registration. |
| `frontend/src-tauri/tauri.conf.json` | App identity/version, webview window, CSP, permissions, bundle targets, sidecars, updater endpoint. |
| `frontend/src-tauri/migrations/*.sql` | SQLite schema history. |
| `frontend/src-tauri/src/audio/recording_commands.rs` | Recording start/stop/pause/resume and audio-source switching commands. |
| `frontend/src-tauri/src/audio/import.rs` | Import job pipeline, file validation, FFmpeg extraction, decoding and transcription. |
| `frontend/src-tauri/src/database/manager.rs` | SQLite pool setup, path selection, legacy migration, and migrations. |
| `frontend/src/context/MeetingContext.tsx` | Main React application state and screen/modal actions. |
| `frontend/src/services/api.ts` | Frontend API facade, Tauri invoke wrappers, localStorage fallback, import/model/storage flows. |
| `frontend/src/services/speech.ts` | Recording IPC and live transcript/event handling. |
| `scripts/fetch-ffmpeg.mjs` | Downloads configured FFmpeg builds for target triples. |
| `scripts/bump-version.mjs` | Version update helper. |
| `scripts/verify-release.mjs` | Release tag/version/changelog verifier. |

## Measured source counts

Measured with a Python source scan over frontend, scripts, tests, and llama-helper; generated/build/dependency folders and `vendor/` were excluded. JSON includes manifests, source data, and fixtures. “Lines” are newline counts, not logical-code estimates.

```text
CSS: 1 files, 194 lines, 4929 bytes
JSON: 17 files, 13717 lines, 1035550 bytes
JavaScript: 12 files, 1125 lines, 36031 bytes
PowerShell: 3 files, 191 lines, 5640 bytes
Rust: 173 files, 76792 lines, 2861136 bytes
SQL: 16 files, 299 lines, 11017 bytes
Shell: 2 files, 234 lines, 7092 bytes
TSX: 189 files, 50501 lines, 2054135 bytes
TypeScript: 114 files, 22673 lines, 804114 bytes
TOTAL: 527 files, 165726 lines, 6819644 bytes
```

## Measured directory and sidecar sizes

`du -sh` output from this checkout:

```text
2.9M  frontend/src
3.2M  frontend/src-tauri/src
64K   frontend/src-tauri/migrations
28K   llama-helper/src
28K   scripts
2.4M  tests
684K  frontend/public
27M   frontend/src-tauri/binaries
20K   frontend/src-tauri/templates
```

The measured sidecar files are `ffmpeg-aarch64-apple-darwin` (21M, 21,844,664 bytes), `llama-helper-aarch64-apple-darwin` (6.4M, 6,756,464 bytes), and a 65-byte FFmpeg checksum file. No model weight files with ONNX/GGUF/BIN extensions were found under `frontend/src-tauri`; models are downloaded to application data. Sizes are checkout-local and may change with builds or untracked files.

## Count caveats

The working tree had pre-existing edits in Rust, TypeScript, and Cargo files, plus an untracked `vendor/` directory. Measurements therefore describe the current working tree, not a clean commit. See [coverage](COVERAGE_CHECK.md).
