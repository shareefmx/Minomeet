<!-- SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors -->
<!-- SPDX-License-Identifier: MIT -->

# Starter Contributor Tasks (`small_tasks`)

Minomeet welcomes new and casual contributors. Below are **genuine, scoped engineering tasks** derived directly from our codebase audit, ready for maintainers to open in [GitHub Issues](https://github.com/shareefmx/Minomeet/issues) using labels [`good first issue`](https://github.com/shareefmx/Minomeet/labels/good%20first%20issue), [`help wanted`](https://github.com/shareefmx/Minomeet/labels/help%20wanted), [`documentation`](https://github.com/shareefmx/Minomeet/labels/documentation), [`testing`](https://github.com/shareefmx/Minomeet/labels/testing), and [`accessibility`](https://github.com/shareefmx/Minomeet/labels/accessibility).

> **Note:** Open GitHub Issues currently stand at `0` until approved and published by a repository maintainer. Once published, contributors can comment `/assign` or claim an open issue directly.

---

## Task 1: Fix `prefer-const` and `no-img-element` ESLint Findings in Frontend Components
- **Labels:** `good first issue`, `help wanted`, `javascript`
- **Estimated Complexity:** Small (30–60 minutes)
- **Problem:** Running `pnpm exec eslint src` currently reports `9` `prefer-const` violations and `1` `@next/next/no-img-element` finding among legacy warnings.
- **Expected Behavior:** Replace `let` declarations that are never reassigned with `const`, and resolve or cleanly document the `<img>` warning for Next.js static export (`unoptimized: true`) without changing UI visuals.
- **Relevant Files:** `frontend/src/` (locate via `cd frontend && pnpm exec eslint src --rule 'prefer-const: error'`).
- **Acceptance Criteria:** `prefer-const` and `@next/next/no-img-element` count drops to `0`; `pnpm typecheck` and `pnpm test` remain green.
- **Testing:** `cd frontend && pnpm exec eslint src --quiet && pnpm typecheck && pnpm test`

## Task 2: Add Component Unit & Interaction Tests for `About.tsx` and `UpdateDialog.tsx`
- **Labels:** `good first issue`, `help wanted`, `testing`
- **Estimated Complexity:** Small (1–2 hours)
- **Problem:** `src/components/About.tsx` (`8.20%` line coverage) and `src/components/UpdateDialog.tsx` (`3.29%` line coverage) have minimal direct behavioral coverage.
- **Expected Behavior:** Add mocked Tauri updater & version tests verifying version display, release notes rendering, check-for-updates trigger, and error recovery states.
- **Relevant Files:** `frontend/src/components/About.tsx`, `frontend/src/components/UpdateDialog.tsx`, `frontend/tests/components/`
- **Acceptance Criteria:** New tests run cleanly offline without real GitHub network calls and measurably raise line coverage for both components.
- **Testing:** `cd frontend && pnpm test:coverage`

## Task 3: Clean Up Clippy `assert_eq!` with Literal `bool` Warnings in Rust Unit Tests
- **Labels:** `good first issue`, `help wanted`, `rust`
- **Estimated Complexity:** Small (30 minutes)
- **Problem:** `cargo clippy -p minomeet --tests` emits ~16 `used assert_eq! with a literal bool` warnings in unit tests (`audio/storage.rs` and `summary/ai_provider_store.rs`).
- **Expected Behavior:** Replace `assert_eq!(expr, true)` / `assert_eq!(expr, false)` with `assert!(expr)` / `assert!(!expr)` cleanly while preserving every assertion's intent.
- **Relevant Files:** `frontend/src-tauri/src/audio/storage.rs`, `frontend/src-tauri/src/summary/ai_provider_store.rs`
- **Acceptance Criteria:** Zero `clippy::bool_assert_comparison` warnings remain in those modules; all Rust tests pass.
- **Testing:** `cargo test --locked -p minomeet --lib && cargo clippy --locked -p minomeet --tests`

## Task 4: Audit Secondary Modal Focus Order & Muted Text Contrast (`accessibility`)
- **Labels:** `good first issue`, `help wanted`, `accessibility`
- **Estimated Complexity:** Small–Medium (1–2 hours)
- **Problem:** Tracked follow-up in [`docs/ACCESSIBILITY.md`](ACCESSIBILITY.md): secondary modal muted text tokens (e.g., light gray `#9aa2af` subtitles/badges) need a WCAG AA contrast audit (`>= 4.5:1`).
- **Expected Behavior:** Identify low-contrast secondary text pairs in secondary dialogs and replace them with WCAG AA compliant Tailwind slate/neutral equivalents while preserving design harmony.
- **Relevant Files:** `frontend/src/components/modals/`, `docs/ACCESSIBILITY.md`
- **Acceptance Criteria:** Improved contrast ratios documented; `frontend/tests/components/` & `pnpm typecheck` pass cleanly.
- **Testing:** `cd frontend && pnpm test && pnpm typecheck`

## Task 5: Expand Localized UI Translations (`es`, `de`, `fr`, `ja`) & Review Plural Keys
- **Labels:** `good first issue`, `help wanted`, `documentation`
- **Estimated Complexity:** Small (1 hour)
- **Problem:** Verify natural phrasing and completeness across localized message bundles (`es.json`, `de.json`, `fr.json`, `ja.json`) relative to English keys in `frontend/src/locales/en.json`.
- **Expected Behavior:** Every locale key resolves naturally without awkward idioms, truncation in `800px` narrow windows, or fallback drift.
- **Relevant Files:** `frontend/src/locales/`, `frontend/tests/lib/i18n.test.ts`, [`docs/LOCALIZATION.md`](LOCALIZATION.md)
- **Acceptance Criteria:** `frontend/tests/lib/i18n.test.ts` passes cleanly across all locales.
- **Testing:** `cd frontend && bun test tests/lib/i18n.test.ts`

## Task 6: Add Explicit SHA-256 Digest Verification for Downloaded Whisper & Parakeet Models
- **Labels:** `help wanted`, `security`, `rust`
- **Estimated Complexity:** Medium (2–4 hours)
- **Problem:** FFmpeg sidecars already verify pinned SHA-256 digests (`ffmpeg-sources.json`), whereas GGML Whisper and Parakeet model downloads currently validate file magic headers and byte counts only.
- **Expected Behavior:** Add an allowlist manifest of pinned SHA-256 hashes for official Hugging Face Whisper/Parakeet model files with fallback warning on custom URLs.
- **Relevant Files:** `frontend/src-tauri/src/whisper_engine/whisper_engine.rs`, `frontend/src-tauri/src/parakeet_engine/parakeet_engine.rs`
- **Acceptance Criteria:** Downloaded official models fail cleanly on SHA-256 mismatch and clean up partial files; existing mock download tests pass.
- **Testing:** `cargo test --locked -p minomeet --lib whisper_engine`
