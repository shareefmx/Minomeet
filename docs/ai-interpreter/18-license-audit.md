# 18 — Dependency & License Audit (Closed-Source Commercial Redistribution)

All candidates inspected independently for **both source code and model weights** compatibility with a closed-source / commercial desktop app redistribution.

| Candidate | Code License | Weights / Asset License | Decision | Rationale |
|---|---|---|---|---|
| **OpenAI Whisper / `whisper.cpp`** (`whisper-rs`) | MIT | MIT (`openai/whisper`) | **ACCEPTED** | Already integrated in Minomeet; permissive MIT for both code and weights. |
| **NVIDIA Parakeet TDT 0.6B v3** (`ort`) | MIT / Apache-2.0 (`ort`) | **CC-BY-4.0** | **ACCEPTED** | Already integrated; CC-BY-4.0 permits commercial use with attribution; restricted in Interpreter to its 25 supported European languages. |
| **Silero VAD** (`silero_rs`) | MIT | MIT | **ACCEPTED** | Already integrated; permissive MIT. |
| **Built-in Qwen3.5 / Ollama** | Apache-2.0 / MIT | Apache-2.0 | **ACCEPTED** | Already integrated; permits commercial closed-source use. |
| **macOS Native Speech (`say` / `AVSpeechSynthesizer`)** | Apple OS Built-in | Apple OS Built-in | **ACCEPTED** | Zero bundled binaries or model weights; invoked via OS API/binary. |
| **Cloud LLMs & Cloud TTS** (user-supplied API key) | Proprietary API | API output | **ACCEPTED (Opt-in)** | Requires explicit Cloud/Hybrid mode + user consent. |
| **Sherpa-ONNX** (`k2-fsa/sherpa-onnx`) | Apache-2.0 | Varies per upstream model (many VITS/Piper voices are GPL or CC-BY-NC) | **DEFERRED** | Not needed for M1–M5; would add native ONNX TTS weight license auditing & large downloads. |
| **Piper (`OHF-Voice/piper1-gpl`)** | **GPL-3.0** | Varies (mostly MIT/CC0) | **REJECTED** | **GPL-3.0 copyleft** is incompatible with closed-source redistribution (notice old `piper` also depended on GPLv3 `espeak-ng`). |
| **Kokoro (`hexgrad/kokoro`)** | Apache-2.0 | Apache-2.0 (82M) | **DEFERRED** | Depends on phonemizers (`espeak-ng` is **GPL-3.0**) unless replaced with a pure-Apache G2P; no Malayalam/Tamil support anyway. |
| **BlackHole (`ExistentialAudio/BlackHole`)** | **GPL-3.0** (+ trademark restriction) | N/A | **EXTERNAL ONLY (NEVER BUNDLED)** | GPL-3.0 driver; user must install externally (or via guided official package workflow with explicit consent); Minomeet enumerates it via Core Audio / `cpal`. |
| **Argos Translate** | MIT / CC0 | Varies (mostly MIT/CC0) | **REJECTED** | Requires Python runtime & Stanza/CTranslate2 packaging; weaker Malayalam/Japanese quality than existing Qwen3.5 / Cloud LLMs. |
| **CTranslate2** | MIT | Model-dependent | **REJECTED (Unnecessary)** | Existing `llm_client` + `llama-server` already covers local & cloud translation cleanly with zero new native build dependencies. |
| **Seamless Communication** (`facebookresearch/seamless_communication`) | MIT (code) | **CC-BY-NC-4.0 / Non-Commercial** | **REJECTED** | Non-commercial weights license prohibits closed-source commercial redistribution. |
| **OpenVoice** (`myshell-ai/OpenVoice`) | MIT (code) | MIT (V2 weights) | **DEFERRED** | Voice cloning explicitly deferred (privacy/consent surface; not required for M1–M5). |
