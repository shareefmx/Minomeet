# AI interpreter

## 1. Purpose and user-visible behavior
The Beta interpreter configures languages, translation direction, processing mode, input/output devices, source/translated audio levels, mute/pause, and session controls. The native pipeline emits transcript segments and diagnostics.

## 2. Where it lives
UI: `components/modals/InterpreterConfigModal.tsx`, `components/interpreter/AudioLevelsCard.tsx`, `screens/InterpreterSettingsTab.tsx`, `services/interpreter.ts`; native: `interpreter/commands.rs`, `session.rs`, `pipeline.rs`, `providers.rs`, `tts.rs`, `tts_queue.rs`, `mixer.rs`.

## 3. High-level architecture diagram
```mermaid
%% Title: Interpreter architecture
%% Caption: Interpreter UI configures a native session; Parakeet handles speech, translation provider produces translated text, TTS/mixer routes audio, and SQLite stores session segments.
flowchart LR
  UI[InterpreterConfigModal.tsx and interpreter.ts] --> Cmd[interpreter_start_session]
  Cmd --> Session[interpreter/session.rs]
  Session --> STT[Parakeet model manager]
  STT --> Pipeline[interpreter/pipeline.rs]
  Pipeline --> Translate[interpreter/providers.rs]
  Translate --> TTS[interpreter/tts.rs and tts_queue.rs]
  TTS --> Mixer[interpreter/mixer.rs and audio output]
  Pipeline --> DB[(interpreter_sessions / interpreter_segments)]
  Pipeline --> Events[interpreter-transcript / interpreter-state-changed]
```

*Caption: Interpreter UI configures a native session; Parakeet handles speech, translation provider produces translated text, TTS/mixer routes audio, and SQLite stores session segments.*

## 4. Main flow sequence diagram
```mermaid
%% Title: Interpreter session sequence
%% Caption: The UI validates a language/device configuration, starts a session, consumes transcript/diagnostic events, and stops or pauses translation.
sequenceDiagram
  actor User
  participant UI as InterpreterConfigModal.tsx
  participant Cmd as interpreter/commands.rs
  participant Session as interpreter/session.rs
  participant Pipe as interpreter/pipeline.rs
  participant Audio as Parakeet, TTS, and mixer
  User->>UI: Select languages, direction, devices
  UI->>Cmd: interpreter_validate_config
  UI->>Cmd: interpreter_start_session
  Cmd->>Session: initialize session and audio routes
  Session->>Pipe: start capture/translation pipeline
  Pipe->>Audio: STT, translate, synthesize, mix
  Pipe-->>UI: interpreter-transcript / interpreter-diagnostics
  User->>Cmd: pause, resume, change direction, or stop
  Cmd->>Session: update session state
```

*Caption: The UI validates a language/device configuration, starts a session, consumes transcript/diagnostic events, and stops or pauses translation.*

## 5. State machine (if any)
```mermaid
%% Title: Interpreter session states
%% Caption: Native session events include initializing, interpreting, stopping, completed, and failed states; pause is a separate translation control.
stateDiagram-v2
  [*] --> Initializing: interpreter_start_session
  Initializing --> Interpreting: audio pipeline ready
  Initializing --> Failed: validation/start failure
  Interpreting --> Paused: interpreter_pause_translation
  Paused --> Interpreting: interpreter_resume_translation
  Interpreting --> Stopping: interpreter_stop_session
  Paused --> Stopping: interpreter_stop_session
  Stopping --> Completed: cleanup finished
  Interpreting --> Failed: pipeline failure
  Completed --> [*]
  Failed --> [*]
```

*Caption: Native session events include initializing, interpreting, stopping, completed, and failed states; pause is a separate translation control.*

## 6. Data and network flow
Input audio is captured and segmented locally. Translation may use a configured AI provider; when remote, transcript text is sent to that endpoint. TTS/audio output is routed through native devices, with gain, mute, mixing, and limiter logic. Session settings and segments are stored in `interpreter_sessions`, `interpreter_segments`, and `interpreter_settings`.

## 7. Commands and events used
Commands: all `interpreter_*` commands in the IPC reference, including supported languages/model status, config validation, start/stop/pause/resume, direction, devices, voices, mute/gain, diagnostics, session segments, and Parakeet download. Events: `interpreter-state-changed`, `interpreter-model-download-progress`, `interpreter-transcript`, `interpreter-diagnostics`.
See the linked exhaustive inventory in [05-tauri-commands-and-events.md](../05-tauri-commands-and-events.md).

## 8. Error handling and fallbacks
Config validation runs before startup; startup failures emit failed state. TTS queue uses cancellation/mute checks; translation text can persist when speech synthesis fails. Diagnostics expose pipeline problems.

## 9. Settings that affect it
Language pair, incoming/outgoing mode, processing mode, selected AI provider, Parakeet model readiness, audio devices, source/translated gains, and mute state.

## 10. Tests that cover it
Frontend: `ai-interpreter-m1` through `m5`, changes/incoming-only tests, `stage7-calendar-integration` not interpreter; native tests in `interpreter/pipeline.rs`, `session.rs`, `mixer.rs`, `tts_queue.rs`, `languages.rs`, `incoming_only_tests.rs`, and `stage3_tests.rs`.

## 11. Known limitations and Not verified items
The feature is explicitly marked Beta in Settings. Supported languages/modes come from the language registry and enums; this document does not claim every language pair works. Audio routing and provider behavior were not exercised.