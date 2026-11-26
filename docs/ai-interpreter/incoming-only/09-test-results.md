# 09 — Test Results Matrix (Incoming-Only Architecture)

This report records the exact automated verification results executed on branch `feat/ai-interpreter` after the final code changes, and explicitly separates automated checks from interactive hardware/live-call scenarios that were **not tested** in a live meeting call.

## 1. Summary of Executed Automated Suites

| Suite / Command | Scope | Observed Result | Duration |
|---|---|---|---|
| `cd frontend/src-tauri && cargo test --lib` | All Rust unit & module integration tests (incl. `interpreter::model_manager`, `interpreter::incoming_only_tests`, `audio::audio_processing`, `interpreter::stage3_tests`) | **PASS — 458 passed; 0 failed; 2 ignored** | `6.89s` |
| `cd frontend/src-tauri && cargo test --lib interpreter::stage3_tests -- --nocapture` | macOS `/usr/bin/say` 10-language latency benchmark & Stage 3 pipeline invariants | **PASS — 3 passed; 0 failed** (`457 filtered out`) | `6.37s` |
| `cd frontend && pnpm exec tsc --noEmit` | Full TypeScript strict type-checking across UI, types, services, and tests | **PASS — exit code 0** | — |
| `cd frontend && bun test` | Frontend unit/component suites (incl. `ai-interpreter-{m1,m2,m3,m4,incoming-only}.test.ts`) | **PASS — 425 passed; 0 failed; 2402 expects across 61 files** | `379.00ms` |
| `cd frontend && pnpm run build` | Production Next.js static export / compilation | **PASS — 8/8 static pages generated** | — |

## 2. Detailed Scenario Matrix (T01–T40)

### Audio Capture, AEC & Feedback Prevention (T01–T14)
| ID | Scenario | Verification Type | Status | Notes / Evidence |
|---|---|---|---|---|
| T01 | Physical mic -> `YOU` original transcript -> no translation/TTS in live Google Meet call | Live E2E hardware call | **NOT TESTED** | Core pipeline behavior covered by unit/integration tests (`incoming_only_tests`); live Google Meet audio routing untested here. |
| T02 | Remote participant speech -> `PARTICIPANT` original + translated transcript + TTS in Meet/Zoom/Teams | Live E2E hardware call | **NOT TESTED** | Logic verified in `pipeline.rs` (`SegmentDirection::Incoming`) & `tts_queue.rs`; live call app untested. |
| T03 | Speaker playback (no headphones) -> AEC prevents TTS re-transcription | Live acoustic room test | **NOT TESTED** | Algorithmic AEC path (`VecDeque` NLMS + `feed_playback_aec_reference`) passes unit tests; real acoustic room echo varies by speaker-mic placement. |
| T04 | Simultaneous human speech during TTS (double-talk barge-in) | Live acoustic + Unit test | **PARTIAL (Unit PASS / Live NOT TESTED)** | `EchoCancellationProcessor` DTD & mic non-muting verified in Rust unit tests (`audio_processing.rs`, `incoming_only_tests`); physical voice barge-in untested. |
| T05 | Headset plugged / unplugged hot-swap mid-session | Live OS device switch | **NOT TESTED** | CPAL stream reopen on live unplugged hardware was not executed in a live call. |
| T06 | Outgoing TTS queue & virtual mic remain disabled in incoming-only sessions | Automated Rust test | **PASS** | Verified in `incoming_only_tests` (`virtual_mix_stream == None`, `outgoing_queue == None`, `enable_outgoing_voice == false`). |
| T07 | `PhysicalMicrophone` segments persist with `translation_status = "original_only"` and `translated_text = None` | Automated Rust test | **PASS** | Verified in `interpreter/pipeline.rs` & `incoming_only_tests`. |
| T08 | `Subtitles Only` mode skips initializing TTS worker queue | Automated Rust test | **PASS** | Verified in `interpreter/session.rs` & `pipeline.rs`. |
| T09 | `Subtitles + Voice` plays 20% remote original + 100% TTS at `1.0x` | Automated Rust test | **PASS** | Verified mix gains & routing configuration in `tts_queue.rs`, `types.rs`, and frontend contract tests. |
| T10 | Live playback mix feeds combined reference at `48000 Hz` and suppresses duplicate raw system AEC feeding | Automated Rust test | **PASS** | Verified `is_playback_aec_reference_active()` gating in `audio/pipeline.rs` and `feed_playback_aec_reference` resampling in `session.rs`. |
| T11 | `EchoCancellationProcessor` O(1) `VecDeque` reset & history invariants | Automated Rust test | **PASS** | `test_echo_canceller_reset` & audio processing tests in `cargo test --lib` pass. |
| T12 | Real hardware capture via `MacBook Air Microphone` / `MacBook Air Speakers` in live UI session | Live desktop GUI QA | **NOT TESTED** | Hardware device presence inspected (`MacBook Air Microphone`, `MacBook Air Speakers`), live GUI recording not run end-to-end. |
| T13 | Bluetooth HFP stereo->mono switch handling | Live Bluetooth hardware | **NOT TESTED** | No Bluetooth headset attached during test run. |
| T14 | CoreAudio `MuttedWhenTapped` isolation on active Zoom/Teams process | Live macOS process tap | **NOT TESTED** | Tap creation code compiles and passes library checks; untested against live Zoom/Teams binaries. |

### Dynamic Model Registry, Compatibility & Download Manager (T15–T28)
| ID | Scenario | Verification Type | Status | Notes / Evidence |
|---|---|---|---|---|
| T15 | Backend lists Whisper (12 multilingual/catalog models) & Parakeet (`v3`, `v2`) | Automated Rust + TS test | **PASS** | `interpreter::model_manager` tests & `ai-interpreter-incoming-only.test.ts`. |
| T16 | Parakeet v3 flagged `Incompatible` for `en -> hi` and `en -> ml` with Whisper alternatives | Automated Rust + TS test | **PASS** | Verified in `model_manager.rs` unit tests and `InterpreterConfigModal.tsx` tests. |
| T17 | Installed compatible models sorted before downloadable alternatives | Automated Rust + TS test | **PASS** | Verified in `check_model_language_support` tests. |
| T18 | Path-traversal rejection (`../`, slashes, empty IDs) & untrusted URL blocking | Automated Rust test | **PASS** | `validate_model_id_safe` and `trusted_model_url` unit tests in `model_manager.rs`. |
| T19 | Duplicate concurrent downloads of same model rejected | Automated Rust test | **PASS** | Verified active-download tracking guard in `model_manager.rs`. |
| T20 | Disk-space preflight check via `sysinfo::Disks` | Automated Rust test | **PASS** | Verified `check_disk_space_sufficient` logic in `model_manager.rs`. |
| T21 | GGML/GGUF header integrity validation (`validate_model_file`, `validate_ggml_header_file`) | Automated Rust test | **PASS** | Covered by Rust unit tests; malformed/truncated binary rejection verified. |
| T22 | Atomic `.tmp` staged download + cancellation cleanup | Automated Rust + TS test | **PASS** | Cancel token state transitions & UI binding tested. |
| T23 | Session STT engine/model override without mutating global preferences | Automated Rust test | **PASS** | `resolve_effective_transcript_config` checks `ACTIVE_STT_OVERRIDE` without DB write. |
| T24 | Physical microphone override cleared cleanly on session stop | Automated Rust test | **PASS** | Verified `ACTIVE_MIC_OVERRIDE` & `ACTIVE_AEC_STATE` lifecycle in `session.rs`. |
| T25 | Whisper `"auto-translate"` prevented while `INTERPRETER_ACTIVE` | Automated Rust test | **PASS** | Verified in `audio/transcription/worker.rs`. |
| T26 | Partial transcripts (`is_final: false`) emitted for streaming UI without triggering translation/TTS | Automated Rust + TS test | **PASS** | Verified in `worker.rs`, `pipeline.rs`, and `interpreterTranscript.ts` tests. |
| T27 | Live Hugging Face HTTPS network download of a multi-hundred-MB model in Tauri runtime | Live network integration | **NOT TESTED** | Real multi-hundred-MB download over network was not executed to avoid side effects/bandwidth usage; mock/unit paths tested. |
| T28 | Live disk-full OS partition error (`ENOSPC`) during active transfer | Live OS fault injection | **NOT TESTED** | Logic tested via size threshold helper, not live full-disk OS mount. |

### UI, Persistence & Regression (T29–T40)
| ID | Scenario | Verification Type | Status | Notes / Evidence |
|---|---|---|---|---|
| T29 | Live desktop Tauri window clicking setup modal Start -> Stop | Live GUI automation | **NOT TESTED** | Automated React/component & service tests cover modal controls (`bun test`: 425 pass); live Tauri binary click-through not run. |
| T30 | 60-minute continuous multi-speaker call memory/thermal soak | Live soak benchmark | **NOT TESTED** | Requires live multi-participant call environment. |
| T31 | Non-macOS Windows/Linux WASAPI/PipeWire per-app audio muting | Cross-platform hardware | **NOT TESTED** | Tested on macOS (`darwin`); CoreAudio process-mute semantics differ on Windows/Linux. |
| T32 | Modal preserves beta badge, header, meeting name, language pickers, Cancel/Start, zero purple accents | Automated Frontend test | **PASS** | Verified in `ai-interpreter-incoming-only.test.ts` & `bun test`. |
| T33 | Modal hides `Outgoing` controls, virtual mic controls, and disables `Output Device` in `Subtitles Only` | Automated Frontend test | **PASS** | Verified in `InterpreterConfigModal` tests. |
| T34 | RecordingScreen shows `YOU` as `Original (LANG):` even when `Translated` filter is active | Automated Frontend test | **PASS** | Verified in `ai-interpreter-incoming-only.test.ts` & `RecordingScreen.tsx`. |
| T35 | RecordingScreen hides legacy footer & `Jump to latest` banner during active interpreter session | Automated Frontend test | **PASS** | Verified in `ai-interpreter-incoming-only.test.ts`. |
| T36 | Non-destructive SQLite backup check preserves historical meetings & transcripts | Host DB copy check | **PASS** | Verified on isolated copy (`meetings=2->2`, `transcripts=29->29`, tables `['interpreter_segments', 'interpreter_sessions', 'interpreter_settings']`). |
| T37 | `Start Recording` and `Import Recording` pipelines unchanged | Automated Rust + TS suite | **PASS** | All existing 458 Rust + 425 frontend tests pass with 0 regressions. |
| T38 | Zero circular imports / TypeScript compilation strictness | `tsc --noEmit` | **PASS** | Exit code 0. |
| T39 | Next.js production bundle & static page export | `pnpm run build` | **PASS** | `Generating static pages (8/8)` cleanly. |
| T40 | Rust workspace compilation (`cargo build`) | Post-edit build check | **PASS** | `cd frontend/src-tauri && cargo build` finished cleanly (`dev` profile in `24.17s`, exit code 0). |
