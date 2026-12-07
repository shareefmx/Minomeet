# Licensing, Copyright & REUSE Compliance (`copyright_per_file` & `license_per_file`)

Minomeet AI follows the **FSFE REUSE Specification** and declares explicit per-file copyright notices and **SPDX** license identifiers across the repository.

---

## 1. Repository License Structure

- **Primary Project License:** **MIT** ([LICENSE](../LICENSE) and [LICENSES/MIT.txt](../LICENSES/MIT.txt)).
- **Complete License Texts (`LICENSES/`):**
  - [`LICENSES/MIT.txt`](../LICENSES/MIT.txt) — Project-owned source files, build scripts, tests, workflows, and documentation.
  - [`LICENSES/Apache-2.0.txt`](../LICENSES/Apache-2.0.txt) — Vendored `cpal` audio I/O crate (`vendor/cpal/`).
  - [`LICENSES/LGPL-2.1-or-later.txt`](../LICENSES/LGPL-2.1-or-later.txt) — Bundled LGPL static FFmpeg sidecar binaries (`frontend/src-tauri/binaries/ffmpeg*`).
  - [`LICENSES/CC-BY-4.0.txt`](../LICENSES/CC-BY-4.0.txt) — Font Awesome Free SVG icon sheet (`frontend/public/social-icons.svg`).
- **Third-Party Attribution Registry:** [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md) and machine-readable SBOMs ([`scripts/generate-sbom.mjs`](../scripts/generate-sbom.mjs)).

---

## 2. Per-File SPDX Header Conventions

Every project-owned commentable source file (`.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, `.cjs`, `.rs`, `.swift`, `.css`, `.sh`, `.ps1`, `.yml`, `.yaml`, `.toml`, `.cmake`) carries explicit inline SPDX headers matching its native comment syntax:

```ts
// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT
```

Shell, PowerShell, YAML, TOML, and CMake files use `#` comments (placed right below any `#!/...` shebang or YAML `---` document marker). TypeScript/React client modules preserve `'use client'` / `'use server'` directives cleanly. CSS files use `/* ... */`. Contributors retain their personal copyright under MIT + DCO (`Signed-off-by`) and may add their own copyright line cleanly alongside existing notices.

---

## 3. Justified `REUSE.toml` Exclusions & Third-Party Files

[`REUSE.toml`](../REUSE.toml) provides explicit machine-readable SPDX copyright and license declarations for files that cannot or must not be modified inline:

| Path / Category | SPDX License | Reason Not Modified Inline |
|---|---|---|
| `vendor/cpal/**` (`39` files) | `Apache-2.0` | Third-party vendored dependency (`cpal` contributors); upstream copyright and `Apache-2.0` license preserved unmodified. |
| `frontend/src-tauri/binaries/ffmpeg*` | `LGPL-2.1-or-later` | External compiled LGPL static sidecar binary (`FFmpeg contributors`). |
| `frontend/src-tauri/binaries/llama-helper*` | `MIT` | Compiled Mach-O binary artifact. |
| `frontend/public/social-icons.svg` | `CC-BY-4.0` | Derived from Font Awesome Free (`Copyright 2024 Fonticons, Inc.`), annotated inline + in `REUSE.toml`; never relicensed under MIT. |
| `frontend/src-tauri/migrations/*.sql` (`16` files) | `MIT` | Byte-checksummed by `sqlx::migrate!` (`_sqlx_migrations` table); modifying existing migration SQL bytes breaks upgrades for existing user databases. |
| `*.json`, `*.lock`, `*.plist`, `*.xml`, dotfiles, media/icons/fixtures (`tests/fixtures/**`, `docs/**`) | `MIT` | Uncommentable configuration/lockfile formats, binary images/audio/video assets, or documentation/diagrams covered via explicit path rules in `REUSE.toml`. |

*(Note: Passing automated REUSE/SPDX checks verifies file-level copyright and license tagging; it does not audit runtime human maintainer counts (`bus_factor`) or external contributor independence (`contributors_unassociated`).)*

---

## 4. Automated Enforcement

- **Offline Repository Validator:**
  ```sh
  node scripts/check-licensing.mjs
  ```
- **CI Workflows:** Enforced automatically on pushes, pull requests, and release preparation in [`.github/workflows/reuse.yml`](../.github/workflows/reuse.yml), [`.github/workflows/ci.yml`](../.github/workflows/ci.yml), and [`.github/workflows/release.yml`](../.github/workflows/release.yml) (`node scripts/check-licensing.mjs` + `reuse lint`).
