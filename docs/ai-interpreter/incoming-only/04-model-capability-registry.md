# 04 — Centralized Model Capability Registry

## Authoritative Backend Registry (`interpreter/model_manager.rs`)
Language compatibility and installation states live in `interpreter/model_manager.rs` as the single source of truth exposed via Tauri IPC:
- `interpreter_list_models(engine?: string)`
- `interpreter_get_model_capabilities()`
- `interpreter_check_model_language_support(engine, model_id, my_language, participant_language)`

## Registered Engines & Models
1. **Whisper (`whisper-rs` / `whisper.cpp`, multilingual 99 languages, language detection supported):**
   - Full precision: `tiny` (74 MB), `base` (142 MB), `small` (466 MB), `medium` (1463 MB), `large-v3-turbo` (1549 MB), `large-v3` (2951 MB).
   - Quantized: `tiny-q5_1` (31 MB), `base-q5_1` (57 MB), `small-q5_1` (181 MB), `medium-q5_0` (514 MB), `large-v3-turbo-q5_0` (547 MB), `large-v3-q5_0` (1031 MB).
   - Verified support includes `en, ml, hi, ta, ja, ko, zh, ar, fr, de, es` and additional European/Asian locales.
2. **Parakeet (`parakeet_engine` INT8 ONNX, streaming supported, no auto-language-detection):**
   - `parakeet-tdt-0.6b-v3-int8` (670 MB): 25 European languages (`bg, cs, da, de, el, en, es, et, fi, fr, hr, hu, it, lt, lv, mt, nl, pl, pt, ro, ru, sk, sl, sv, uk`) — **explicitly excludes** `ml`, `hi`, `ta`, `ja`, `ko`, `zh`, `ar`.
   - `parakeet-tdt-0.6b-v2-int8` (661 MB): English (`en`) only.

## Compatibility Resolution & Alternatives
`evaluate_compatibility_from_catalog` returns:
- `compatible` & explicit human-readable `reason` (e.g., `"Parakeet TDT 0.6B v3 does not support Malayalam."`)
- `compatibleInstalled` (sorted installed-first)
- `compatibleDownloadable` (sorted balanced defaults: `small`, `large-v3-turbo`, `medium`, `base`)
