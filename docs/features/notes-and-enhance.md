# Notes and transcript enhancement

## 1. Purpose and user-visible behavior
The Notes screen combines transcript review/editing with summary content. Enhance asks the selected AI provider to improve transcript wording while preserving source segments and offers undo/revert paths.

## 2. Where it lives
UI: `screens/NotesScreen.tsx`, `BlockNoteEditor/Editor.tsx`, `TranscriptPanel.tsx`, `utils/momEditHelpers.ts`; Rust: `summary/transcript_enhance.rs`, `summary/commands.rs`, transcript repositories.

## 3. High-level architecture diagram
```mermaid
%% Title: Notes and Enhance architecture
%% Caption: Notes UI edits BlockNote content and invokes enhancement; native code stores originals, enhanced text, and progress.
flowchart LR
  UI[NotesScreen.tsx and BlockNote Editor] --> Editor[transcript and summary editor state]
  UI --> Cmd[transcript_enhance]
  Cmd --> Rust[summary/transcript_enhance.rs]
  Rust --> LLM[summary/llm_client.rs]
  LLM --> Provider[local or configured AI provider]
  Rust --> DB[(transcripts.original_text / enhanced / enhanced_at)]
  Rust --> Events[transcript_enhance_progress]
  UI --> Revert[meeting_transcript_revert / transcript_segment_revert]
```

*Caption: Notes UI edits BlockNote content and invokes enhancement; native code stores originals, enhanced text, and progress.*

## 4. Main flow sequence diagram
```mermaid
%% Title: Notes and Enhance sequence
%% Caption: User edits or requests Enhance; Rust emits progress, stores original text, and returns a result that can be reverted.
sequenceDiagram
  actor User
  participant UI as NotesScreen.tsx
  participant Rust as transcript_enhance.rs
  participant LLM as selected AI provider
  participant DB as transcripts table
  User->>UI: Edit notes/transcript or click Enhance
  UI->>Rust: transcript_enhance
  Rust->>DB: read transcript segments and preserve originals
  Rust->>LLM: improve selected text chunks
  LLM-->>Rust: enhanced segments
  Rust-->>UI: transcript_enhance_progress
  Rust->>DB: save enhanced text and timestamps
  User->>UI: Undo/revert
  UI->>Rust: meeting_transcript_revert or transcript_segment_revert
```

*Caption: User edits or requests Enhance; Rust emits progress, stores original text, and returns a result that can be reverted.*

## 5. State machine (if any)
```mermaid
%% Title: Enhancement states
%% Caption: Enhance operations may be queued, progressing, completed, cancelled, or failed; transcript edits also have an unsaved state in the UI.
stateDiagram-v2
  [*] --> Editing
  Editing --> Unsaved: local edit
  Unsaved --> Saving: save changes
  Saving --> Editing: save succeeded
  Editing --> Enhancing: transcript_enhance
  Enhancing --> Completed: all work done
  Enhancing --> Partial: safe fallback/partial result
  Enhancing --> Cancelled: cancel_transcript_enhance
  Enhancing --> Error: fatal provider or database error
  Completed --> Editing: revert or edit
  Partial --> Editing: review result
```

*Caption: Enhance operations may be queued, progressing, completed, cancelled, or failed; transcript edits also have an unsaved state in the UI.*

## 6. Data and network flow
Edited transcript/notes are persisted through transcript/meeting APIs and the SQLite transcript/notes rows. Enhancement stores `original_text`, `enhanced`, and `enhanced_at`, allowing safe reverting. Cloud enhancement sends selected transcript content to the chosen provider; local provider paths keep processing local.

## 7. Commands and events used
Commands: `transcript_enhance`, `cancel_transcript_enhance`, `meeting_transcript_revert`, `transcript_segment_revert`, `api_save_transcript`, `api_get_meeting_transcripts`. Event: `transcript_enhance_progress`.
See the linked exhaustive inventory in [05-tauri-commands-and-events.md](../05-tauri-commands-and-events.md).

## 8. Error handling and fallbacks
Native enhancement classifies cancellation, provider/model, parse, and DB errors. Partial successes can retain locally prepared/original text. The UI confirms destructive replacement and exposes undo/revert.

## 9. Settings that affect it
Provider/model and agent override, selected meeting, summary language/template, transcription language, and local editor state.

## 10. Tests that cover it
`frontend/tests/components/toolbar-unification-and-enhance.test.tsx`, `notes-screen-redesign.test.tsx`, `frontend/tests/lib/blocknote-markdown.test.ts`, `mom-and-progress-fixes.test.ts`; native tests in `summary/transcript_enhance.rs`.

## 11. Known limitations and Not verified items
Enhancement is a provider-dependent operation; no quality benchmark was run. The persisted `original_text` backup applies to enhanced transcript segments, not an independent full database backup.