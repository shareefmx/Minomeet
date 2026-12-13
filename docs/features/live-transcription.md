# Live transcription

## 1. Purpose and user-visible behavior
During recording, partial transcript updates appear while segments are processed; final updates replace/settle the matching segment. The segmenter can close work at pauses, maximum duration, or audio-source/speaker changes.

The recording screen shows an accessible, timestamped **Live draft** for the active segment. Its words update as speech recognition returns partial results. When recognition finishes, the final sentence replaces the draft at the same timestamp. If parallel segments finish out of order, older partial results are ignored so they cannot replace a newer draft or reopen a completed line.

## 2. Where it lives
UI: `services/speech.ts`, `utils/liveTranscriptReducer.ts`, `context/MeetingContext.tsx`, `components/TranscriptView.tsx`, `components/LiveTranscriptPreview.tsx`; native: `audio/segment_cutter.rs`, `audio/transcription/worker.rs`, `audio/vad.rs`, Parakeet and Whisper engine command modules.

## 3. High-level architecture diagram
```mermaid
%% Title: Live transcription architecture
%% Caption: Audio streams feed the segment cutter and worker queue; events update the React transcript reducer and persistent transcript rows.
flowchart LR
  UI[TranscriptView.tsx and MeetingContext.tsx] --> Speech[speech.ts listeners]
  Speech --> Reducer[liveTranscriptReducer.ts]
  Capture[audio capture streams] --> Cutter[audio/segment_cutter.rs]
  Cutter --> Worker[audio/transcription/worker.rs]
  Worker --> STT[Parakeet or Whisper engine]
  Worker --> Events[segment-open / segment-partial / transcript-update]
  Events --> Speech
  Worker --> DB[(transcripts table)]
  Settings[api_get_live_timing_settings] --> Cutter
```

*Caption: Audio streams feed the segment cutter and worker queue; events update the React transcript reducer and persistent transcript rows.*

## 4. Main flow sequence diagram
```mermaid
%% Title: Live transcription sequence
%% Caption: The native worker sends open, partial, and final segment updates; the frontend reconciles updates by segment ID and sequence.
sequenceDiagram
  participant Capture as audio capture
  participant Cutter as segment_cutter.rs
  participant Worker as transcription/worker.rs
  participant STT as Parakeet or Whisper
  participant UI as speech.ts and liveTranscriptReducer.ts
  Capture->>Cutter: audio frames and source changes
  Cutter->>Worker: SegmentWork partial/final
  Worker->>STT: transcribe segment samples
  STT-->>Worker: text and confidence
  Worker-->>UI: segment-open / segment-partial / transcript-update
  UI->>UI: reducer merges by segmentId and sequenceId
  Worker->>UI: transcript error/warning if processing fails
```

*Caption: The native worker sends open, partial, and final segment updates; the frontend reconciles updates by segment ID and sequence.*

## 5. State machine (if any)
```mermaid
%% Title: Live transcript segment lifecycle
%% Caption: Partial revisions can be superseded by a final result; reducer ignores stale sequence updates.
stateDiagram-v2
  [*] --> Open: segment-open
  Open --> Partial: segment-partial
  Partial --> Partial: newer partial sequence
  Partial --> Final: final transcript-update
  Open --> Final: final transcript-update
  Partial --> Superseded: newer final or segment ID replacement
  Final --> [*]
  Superseded --> [*]
```

*Caption: Partial revisions can be superseded by a final result; reducer ignores stale sequence updates.*

## 6. Data and network flow
Audio frames are segmented, sent to the selected local or configured remote STT engine, and returned as event payloads with text, timing, source, sequence, and partial/final metadata. Final segments are persisted as transcript rows. `livePauseMs` defaults to 2000 ms, `liveMaxSegmentMs` defaults to 15000 ms, and `liveSpeakerChangeCut` controls source-change closure. The audio sent to cloud STT depends on the selected transcript provider.

## 7. Commands and events used
Commands: `start_recording_with_devices_and_meeting`, `api_get_transcript_config`, `api_get_live_timing_settings`, `api_save_live_timing_settings`, `get_transcript_history`. Events: `segment-open`, `segment-partial`, `transcript-update`, `transcription-error`, `transcription-warning`, `speech-detected`, `transcription-progress`, `transcription-queue-complete`.
See the linked exhaustive inventory in [05-tauri-commands-and-events.md](../05-tauri-commands-and-events.md).

## 8. Error handling and fallbacks
The worker coalesces stale partials and tracks finalized IDs. Transcription failures emit errors/warnings; recovery can expose saved history after reload. The reducer filters stale sequence IDs and avoids duplicate finalized IDs.

## 9. Settings that affect it
`transcriptionEngine`, `transcriptionLanguage`, `liveCaptions`, `speakerLabels`, `livePauseMs`, `liveMaxSegmentMs`, `liveSpeakerChangeCut`, and selected transcript provider.

## 10. Tests that cover it
`frontend/tests/components/live-segmentation-ui.test.tsx`, `frontend/tests/lib/transcription-settings-pipeline.test.ts`, `frontend/tests/hooks/paginated-transcripts.test.tsx`; native VAD/segment/worker tests in `audio/vad.rs`, `audio/segment_cutter.rs`, and `audio/transcription/worker.rs`.

## 11. Known limitations and Not verified items
Speaker is derived from microphone/system source in the data model; speaker diarization is a separate beta capability and does not mean general diarization is always active. Exact latency and real-time quality are Not verified without a live capture run.
