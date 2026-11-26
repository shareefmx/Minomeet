# 07 — Model Selection & Factual Language Capability Registry

**Verification Date:** 2026-11-26 (verified against installed OS voices via `say -v '?'`, local models on disk, `whisper_engine.rs`, `parakeet_engine`, and `nvidia/parakeet-tdt-0.6b-v3` Hugging Face card).

---

## 1. Installed Models & OS Voices Verified on Host

- **Whisper (`whisper-rs 0.13.2`, Metal + CoreML)**: `ggml-base.bin` (141 MB) present locally. Supports **99 languages** (`task = transcribe`, per-utterance language detection via `state.full_lang_id()`).
- **Parakeet (`ort 2.0.0-rc.10`)**: `parakeet-tdt-0.6b-v3-int8` present locally. Supports **25 European languages only** (`bg, hr, cs, da, nl, en, et, fi, fr, de, el, hu, it, lv, lt, mt, pl, pt, ro, sk, sl, es, sv, ru, uk`). **Does NOT support Malayalam, Hindi, Tamil, Japanese, Korean, Mandarin, or Arabic.** Must be rejected by Interpreter preflight whenever either language is outside those 25 European languages!
- **Local LLM Translation**: `Qwen3.5-4B-Q4_K_M.gguf` (2.6 GB) and `Qwen3.5-2B-Q4_K_M.gguf` (135 MB) installed via Built-in AI (`llama-server` sidecar), plus user-configured Ollama or Cloud LLM providers (`gemini`, `openai`, `anthropic`, `groq`, `openrouter`, `custom`).
- **macOS `say` Native Voices Verified (`say -v '?'`)**:
  - English: **22** (`Daniel`, `Samantha`, `Rishi en_IN`, `Eddy`, etc.)
  - Hindi: **2** (`Lekha hi_IN`)
  - Tamil: **1** (`Vani ta_IN`)
  - Arabic: **1** (`Majed ar_001`)
  - Japanese: **8** (`Eddy/Flo/Grandma/Grandpa/Reed ja_JP`, etc.)
  - Korean: **8** (`ko_KR`)
  - Mandarin Chinese: **16** (`zh_CN`, `zh_TW`)
  - French: **17** (`fr_FR`, `fr_CA`)
  - German: **8** (`de_DE`)
  - Spanish: **16** (`es_ES`, `es_MX`)
  - Malayalam (`ml`): **0 local macOS voices installed**

---

## 2. Language Capability Matrix (Facts Only)

| Language | Code | Whisper STT (Local) | Parakeet v3 STT (Local) | Translation (Local Qwen/Ollama) | Translation (Cloud LLM) | TTS (Local macOS `say`) | TTS (Cloud OpenAI `/v1/audio/speech`) | Mode Classification |
|---|---|---|---|---|---|---|---|---|
| **English** | `en` | Yes | **Yes** | Yes | Yes | **Yes (22 voices)** | Yes | **Full Bidirectional Voice** (Local & Cloud) |
| **Malayalam** | `ml` | Yes | **NO** | Best-effort (Qwen3.5) | Yes | **NO (0 voices)** | Yes | **Cloud TTS / Subtitles-only for ML voice** |
| **Hindi** | `hi` | Yes | **NO** | Yes | Yes | **Yes (`Lekha`)** | Yes | **Full Bidirectional Voice** (Whisper STT + Local/Cloud) |
| **Tamil** | `ta` | Yes | **NO** | Best-effort | Yes | **Yes (`Vani`)** | Yes | **Full Bidirectional Voice** (Whisper STT + `Vani`) |
| **Japanese** | `ja` | Yes | **NO** | Yes | Yes | **Yes (8 voices)** | Yes | **Full Bidirectional Voice** (Whisper STT + Local/Cloud) |
| **Korean** | `ko` | Yes | **NO** | Yes | Yes | **Yes (8 voices)** | Yes | **Full Bidirectional Voice** (Whisper STT + Local/Cloud) |
| **Mandarin** | `zh` | Yes | **NO** | Yes | Yes | **Yes (16 voices)** | Yes | **Full Bidirectional Voice** (Whisper STT + Local/Cloud) |
| **Arabic** | `ar` | Yes | **NO** | Yes | Yes | **Yes (`Majed`)** | Yes | **Full Bidirectional Voice** (Whisper STT + `Majed`) |
| **French** | `fr` | Yes | **Yes** | Yes | Yes | **Yes (17 voices)** | Yes | **Full Bidirectional Voice** (Local & Cloud) |
| **German** | `de` | Yes | **Yes** | Yes | Yes | **Yes (8 voices)** | Yes | **Full Bidirectional Voice** (Local & Cloud) |
| **Spanish** | `es` | Yes | **Yes** | Yes | Yes | **Yes (16 voices)** | Yes | **Full Bidirectional Voice** (Local & Cloud) |

### Plain-Language Pair Summary
- **Pairs supporting Full Bidirectional Voice 100% Locally on macOS** (provided BlackHole is installed for outgoing): any pair among `{en, hi, ta, ja, ko, zh, ar, fr, de, es}` using **Whisper** (plus Parakeet for `{en, fr, de, es}`).
- **Malayalam ↔ Any Language (e.g., Malayalam ↔ Japanese)**:
  - Outgoing (You speak Malayalam -> Japanese voice to Participant): **Full Voice Local or Cloud** (Whisper `ml` STT + translation + macOS Japanese voice).
  - Incoming (Participant speaks Japanese -> Malayalam to You): **Subtitles-only in Local-Only mode** (no local Malayalam voice installed on macOS), OR **Full Voice in Hybrid/Cloud mode** if Cloud TTS is configured and consented.
