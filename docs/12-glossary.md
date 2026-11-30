# 12. Glossary

| Term | Meaning in this project |
|---|---|
| MOM | Minutes of Meeting: the structured summary with decisions, action items, discussion notes, and next steps. |
| VAD | Voice activity detection. The audio pipeline uses Silero VAD and silence/segment logic to decide when speech is present. |
| STT | Speech-to-text transcription. |
| Parakeet | NVIDIA Parakeet TDT speech-recognition model, run through ONNX Runtime in the native code. |
| Whisper | OpenAI Whisper model family, run via whisper-rs. |
| GGUF | A quantized model file format used by the built-in local summary model runtime. |
| Tauri | Desktop application framework that hosts a webview and exposes native Rust commands/events. |
| Sidecar | An executable packaged next to a Tauri app and launched as a helper process; this repository configures FFmpeg and llama-helper. |
| Loopback audio | Audio captured from a device/output path on the same machine, rather than from the microphone. |
| PKCE | Proof Key for Code Exchange, used by the calendar OAuth flow with a local callback listener. |
| SQLite | Embedded relational database used for meetings, transcript segments, settings, and cached calendar/interpreter data. |
| IPC | Inter-process communication; here the webview calls Rust through Tauri commands and listens to named events. |
| Segment | A time-bounded transcript unit with audio timing, source/speaker metadata, and partial/final state. |
| Local-first | Data and inference can remain on-device; configured cloud providers, calendar sync, downloads, updates, and webhooks still use network connections. |
| App data directory | OS-resolved private application data directory returned by Tauri or `dirs`; exact resolved paths vary by OS and are not all verified here. |
| OAuth | Delegated authorization protocol used to connect calendar accounts. |
| CSP | Content Security Policy, configured in `tauri.conf.json` to limit webview resource and connection origins. |
| ONNX Runtime | Inference runtime used by Parakeet model code. |
| CPAL | Rust audio I/O library used for audio device capture/streaming. |
| WAL | SQLite write-ahead log sidecar file used alongside the database while the database is open. |
