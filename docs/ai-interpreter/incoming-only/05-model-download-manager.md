# 05 — Backend Model Download Manager

## Reused Existing Infrastructure
`interpreter/model_manager.rs` extends and orchestrates Minomeet's existing storage (`<app_data_dir>/models/`) and engines:
- **Whisper downloads:** Delegates to `WhisperEngine::download_model_with_detailed_progress`, reusing `.bin.part` temporary files, HTTP `Range` resume, single-owner `active_downloads` mutex locking, `CancellationToken`, >=90% byte size validation, and GGML/GGUF header verification (`validate_ggml_header_file`) prior to atomic rename.
- **Parakeet downloads:** Delegates to `ParakeetEngine::download_model_detailed` with ONNX artifact verification and cancellation.

## Tauri Commands & Events
- `interpreter_download_model(engine, model_id)`
- `interpreter_cancel_model_download(engine, model_id)`
- `interpreter_get_model_download_status(engine, model_id)`
- `interpreter_verify_model_integrity(engine, model_id)`
- `interpreter_validate_model_runtime(engine, model_id)`
- Progress event: `"interpreter-model-download-progress"` carrying `{ engine, modelId, status, progressPercent, downloadedBytes, totalBytes, speedBytesPerSec, etaSeconds, error }`.

## Security & Integrity Safeguards
1. **Path Traversal Protection:** `validate_model_id_safe` rejects `..`, `/`, `\`, empty strings, and NUL bytes.
2. **Trusted Source Allowlist:** Only pre-registered HTTPS Hugging Face URLs (`huggingface.co/ggerganov/whisper.cpp/...` and `huggingface.co/istupakov/parakeet-tdt-...`) are accepted; arbitrary user URLs are unsupported.
3. **Disk Space Check:** Uses `sysinfo::Disks` (`check_disk_space_sufficient`) requiring `model_size_bytes + 256 MB` free space before starting; surfaces `insufficient_storage` status cleanly.
4. **Independent Runtime Loading:** `resolve_effective_transcript_config` (`audio/transcription/engine.rs`) reads `ACTIVE_STT_OVERRIDE` without mutating global `transcript_config`, and both `whisper_validate_model_ready_with_config` and `parakeet_validate_model_ready_with_config` unload mismatched previously loaded models before loading the exact session target.
