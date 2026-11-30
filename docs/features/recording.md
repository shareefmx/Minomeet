# Recording

## 1. Purpose and user-visible behavior
The Recording screen starts a meeting capture from microphone, system audio, or a mixed source. Controls expose pause/resume, stop, source switching, device selection, and live recording status.

## 2. Where it lives
UI: `screens/RecordingScreen.tsx`, `components/RecordingControls.tsx`; orchestration: `context/MeetingContext.tsx`, `services/recordingService.ts`, `services/speech.ts`, recording hooks; native: `audio/recording_commands.rs`, `audio/capture`, `audio/recording_saver.rs`, `audio/incremental_saver.rs`.

## 3. High-level architecture diagram
```mermaid
%% Title: Recording architecture
%% Caption: RecordingControls calls recording services; Rust owns capture, transcription workers, checkpoint saving, and meeting files.
flowchart LR
  UI[RecordingControls.tsx] --> Service[recordingService.ts and speech.ts]
  Service --> Cmd[start_recording_with_devices_and_meeting]
  Cmd --> Capture[audio/recording_commands.rs and audio/capture]
  Capture --> Worker[audio/transcription/worker.rs]
  Capture --> Saver[audio/recording_saver.rs and incremental_saver.rs]
  Worker --> DB[(transcripts in SQLite)]
  Saver --> Disk[(meeting folder and checkpoints)]
  Capture --> Devices[CPAL microphone/system capture]
```

*Caption: RecordingControls calls recording services; Rust owns capture, transcription workers, checkpoint saving, and meeting files.*

## 4. Main flow sequence diagram
```mermaid
%% Title: Recording sequence
%% Caption: User starts a session, receives capture/transcript events, can pause/resume, and stops into final save and cleanup.
sequenceDiagram
  actor User
  participant UI as RecordingControls.tsx
  participant Speech as speech.ts
  participant Rust as audio/recording_commands.rs
  participant Capture as audio/capture
  participant Save as recording_saver.rs
  User->>UI: Start recording
  UI->>Speech: startRecordingWithDevices
  Speech->>Rust: start_recording_with_devices_and_meeting
  Rust->>Capture: open selected audio streams
  Capture-->>UI: recording-started / speech-detected
  User->>UI: Pause or resume
  UI->>Rust: pause_recording / resume_recording
  Rust-->>UI: recording-paused / recording-resumed
  User->>UI: Stop
  UI->>Rust: stop_recording
  Rust->>Save: flush audio and checkpoint data
  Save-->>UI: recording-saved / recording-stopped
```

*Caption: User starts a session, receives capture/transcript events, can pause/resume, and stops into final save and cleanup.*

## 5. State machine (if any)
```mermaid
%% Title: Recording states
%% Caption: Recording commands expose running, paused, stopping, saved, and error transitions.
stateDiagram-v2
  [*] --> Starting: start_recording_with_devices_and_meeting
  Starting --> Recording: recording-started
  Starting --> Error: recording-error
  Recording --> Paused: pause_recording
  Paused --> Recording: resume_recording
  Recording --> Stopping: stop_recording
  Paused --> Stopping: stop_recording
  Stopping --> Saved: recording-saved
  Stopping --> Error: save/capture failure
  Saved --> [*]
  Error --> [*]
```

*Caption: Recording commands expose running, paused, stopping, saved, and error transitions.*

## 6. Data and network flow
Audio samples from selected input/output sources are buffered, mixed/processed as configured, segmented for speech recognition, and written as files/checkpoints; transcript rows are saved in SQLite. User-selected cloud transcription, if configured, sends recognized audio/text to that provider; local Parakeet/Whisper stays on-device. Audio source choice and recording preferences are stored locally.

## 7. Commands and events used
Commands: `get_audio_devices`, `trigger_microphone_permission`, `start_recording`, `start_recording_with_devices_and_meeting`, `stop_recording`, `pause_recording`, `resume_recording`, `switch_audio_source`, `get_recording_state`, `recover_audio_from_checkpoints`, `cleanup_checkpoints`. Events: `recording-starting`, `recording-started`, `recording-paused`, `recording-resumed`, `recording-shutdown-progress`, `recording-stopped`, `recording-saved`, `recording-error`, `mic-unavailable`, `mic-device-switched`, `audio-source-changed`, `transcript-update`.
See the linked exhaustive inventory in [05-tauri-commands-and-events.md](../05-tauri-commands-and-events.md).

## 8. Error handling and fallbacks
Rust emits progress/error events during start, device changes, flush, and cleanup. The frontend has a start timeout and shutdown guards. Incremental checkpoints support recovery when a final save did not complete. Device-loss recovery behavior depends on the selected platform backend.

## 9. Settings that affect it
`defaultAudioSource`, `selectedMicDeviceId`, `selectedSystemDeviceId`, `systemAudioBackend`, `saveAudio`, `audioFormat`, `audioBitrate`, `noiseSuppression`, `echoCancellation`, `autoGainControl`, and `recordingStartNotification`.

## 10. Tests that cover it
`frontend/tests/components/recording-controls-stop.test.tsx`, `recording-state-shutdown.test.tsx`, `wizard-recording-lifecycle-fixes.test.tsx`, `frontend/tests/lib/audio-capture-mode.test.ts`, `frontend/tests/lib/mic-cleanup.test.ts`; native recording/capture tests in `audio/recording_commands.rs`, `audio/stream.rs`, and `audio/incremental_saver.rs`.

## 11. Known limitations and Not verified items
Runtime capture permissions and device behavior were not tested. Current uncommitted edits in audio capture and recording files were present before docs were created. The `stop_recording` and pause lifecycle must be considered alongside the event contract; a crash-recovery path is best-effort.