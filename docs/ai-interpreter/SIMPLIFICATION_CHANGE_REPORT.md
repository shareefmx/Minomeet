# AI Interpreter (Beta) — Simplification Change Report

## 1. Architectural Changes Applied

1. **Fixed Speech Recognition Engine & Model (No User Choice)**
   - Pinned AI Interpreter STT strictly to **`Parakeet TDT 0.6B v3 (INT8)`** (`parakeet-tdt-0.6b-v3-int8`) via session-only `ACTIVE_STT_OVERRIDE` without touching global `Start Recording` or `Settings > Transcript` model preferences.
   - Removed all Whisper options, `"Transcription engine"`, `"Transcription model"`, `"Processing mode"`, and `"Translation provider"` controls and pickers from `InterpreterConfigModal`, `InterpreterSettingsTab`, services, and types.
   - AI Interpreter resolves translation exclusively from `get_default_llm_status()`:
     - **Local default AI (`Built-in AI` or `Ollama`)**: used silently without prompts.
     - **Cloud default AI**: refuses to send any text off-device until the user chooses either **Use Built-in Local AI instead** (disabled with install reason + Download action when Built-in Qwen is missing) or **Allow cloud for this session** (never persisted to SQLite).
   - **TTS**: strictly local system voices (`NativeTtsProvider` / macOS `/usr/bin/say`). No cloud TTS in AI Interpreter.
   - Added read-only **Engines** summary line to `InterpreterSettingsTab`: `Speech recognition: Parakeet TDT 0.6B v3 (local) · Translation: <default AI name> · Voice: <local voice name>`.

2. **Factual Parakeet v3 Language Registry (25 Languages)**
   - Derived from `nvidia/parakeet-tdt-0.6b-v3` model card and installed vocabulary (`vocab.txt`):
     `bg` (Bulgarian), `hr` (Croatian), `cs` (Czech), `da` (Danish), `nl` (Dutch), `en` (English), `et` (Estonian — *Subtitles only* without local OS voice), `fi` (Finnish), `fr` (French), `de` (German), `el` (Greek), `hu` (Hungarian), `it` (Italian), `lv` (Latvian — *Subtitles only* without local OS voice), `lt` (Lithuanian), `mt` (Maltese — *Subtitles only* without local OS voice), `pl` (Polish), `pt` (Portuguese), `ro` (Romanian), `ru` (Russian), `sk` (Slovak), `sl` (Slovenian), `es` (Spanish), `sv` (Swedish), `uk` (Ukrainian).
   - Removed `ml` (Malayalam), `hi` (Hindi), `ta` (Tamil), `ja` (Japanese), `ko`, `zh`, and `ar` from AI Interpreter pickers and registry while leaving the rest of Minomeet unchanged.
   - Note shown under language pickers: *"AI Interpreter is a Beta. It currently supports the languages listed here, which are the ones the built-in speech model understands. More languages (for example Indian languages and Japanese) may be added in future versions."*

3. **Setup Notices, Output Device Check & Bidirectional Controls**
   - Top of `InterpreterConfigModal` displays blue/light-blue info cards (`What it does`, `Use headphones`, `Beta delay: about 2 to 5 s`, `Translations are AI-generated and may contain errors.`), mirrored by an interactive Info (`i`) popover on `RecordingScreen`.
   - Output device classification (`interpreter_classify_output_device`) flags built-in speakers with an amber warning (`Continue anyway` / `Choose another device`) and flags headphones/headsets with a green verification banner.
   - **Acoustic feedback protection caveat:** `EchoCancellationProcessor` + live playback mix AEC + `EchoGuard` (`AudioSource` provenance tagging) remain active as a second line of defense, but cannot fully prevent re-capture when playing out loud on speakers without headphones.

---

## 2. Measured Latency & Speaker-Feedback Results (Mac Hardware)

Executed on Apple Silicon macOS via `cargo test --lib interpreter -- --nocapture --test-threads=1` using real `/usr/bin/say` WAV speech -> `Parakeet TDT 0.6B v3 INT8` -> `Built-in AI (Qwen3.5-4B Q4_K_M on Metal)` -> `/usr/bin/say` TTS across 6 clips (`en -> es` & `de -> en`):

| Metric | P50 | P95 | P99 |
|---|---:|---:|---:|
| **STT (`Parakeet TDT 0.6B v3 INT8`)** | `122 ms` | `195 ms` | `195 ms` |
| **Translation (`Qwen3.5-4B Q4_K_M`)** | `907 ms` | `10206 ms` *(Clip 1 cold Metal load)* | `10206 ms` |
| **Local TTS (`macOS /usr/bin/say`)** | `708 ms` | `1078 ms` | `1078 ms` |
| **Total End-to-End** | **`1657 ms` (~`1.66 s`)** | **`11408 ms` (~`11.41 s`)** | **`11408 ms`** |

- Warm clips 2–6 ranged from **`1561 ms`** to **`1769 ms`** end-to-end (within the **"about 2 to 5 s"** target), while cold Clip 1 took **`11408 ms`** due to initial GGUF load into Metal VRAM.
- **Speaker Feedback Test (`stage3_scenario_21`):**
  - Unprotected speaker playback into mic (`raw_rms=0.0993`): Parakeet transcribed `"Please review the quarterly timeline before noon today."` (self re-capture confirmed).
  - After NLMS AEC (`clean_rms=0.0072`, 92.8% RMS drop): Parakeet still decoded the residual speaker signal as `"Please review the quarterly timeline before noon today."`; `EchoGuard` suppressed verbatim phrase (`suppressed=true`).
  - Headphones isolated (`user_stt="Yes, I will open the dashboard now."`): `misclassified_as_echo=false`.

---

## 3. Automated Test Summary & NOT TESTED Scope

- **`cargo check`**: PASS (exit code 0).
- **`cargo test --lib`** (`frontend/src-tauri`): **459 passed; 0 failed; 2 ignored** (`28.06s`).
- **`pnpm exec tsc --noEmit`** (`frontend`): PASS (exit code 0).
- **`pnpm run build`** (`frontend`): PASS (`8/8` static pages generated).
- **`bun test`** (`frontend`): **422 passed; 0 failed; 2488 expect() calls across 61 files** (`400ms`).
- **NOT TESTED:** Live multi-participant Google Meet / Zoom / Microsoft Teams call with remote audio + BlackHole virtual microphone routing, live speaker-to-mic room acoustics over physical laptop loudspeakers in the running GUI window, live Parakeet model download over HTTPS from the simplified modal, and multi-minute continuous soak.
