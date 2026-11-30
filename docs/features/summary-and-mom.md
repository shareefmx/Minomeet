# Summary and MOM

## 1. Purpose and user-visible behavior
The Notes screen generates or regenerates structured meeting minutes from transcript context, supports five built-in JSON templates plus custom templates, language choices, participants, title suggestions, and progress.

## 2. Where it lives
UI: `screens/NotesScreen.tsx`, `MeetingDetails/SummaryPanel.tsx`, `hooks/meeting-details/useSummaryGeneration.ts`, `utils/momTemplates.ts`; Rust: `summary/structured_mom.rs`, `summary/processor.rs`, `summary/templates`, `summary/commands.rs`.

## 3. High-level architecture diagram
```mermaid
%% Title: Summary and MOM architecture
%% Caption: NotesScreen invokes native MOM/summary commands; Rust chunks transcript context, selects the provider, and persists summary process/results.
flowchart LR
  UI[NotesScreen.tsx and useSummaryGeneration.ts] --> Cmd[api_generate_structured_mom]
  Cmd --> MOM[summary/structured_mom.rs]
  MOM --> Chunk[summary/processor.rs and templates]
  Chunk --> LLM[summary/llm_client.rs]
  LLM --> Local[Built-in / Ollama]
  LLM --> Cloud[Selected cloud provider]
  MOM --> DB[(summary_processes and transcripts)]
  MOM --> Events[mom_generation_progress]
```

*Caption: NotesScreen invokes native MOM/summary commands; Rust chunks transcript context, selects the provider, and persists summary process/results.*

## 4. Main flow sequence diagram
```mermaid
%% Title: Summary and MOM sequence
%% Caption: The user chooses template/language and generates a summary; progress events update the UI and the result is saved.
sequenceDiagram
  actor User
  participant UI as NotesScreen.tsx
  participant Hook as useSummaryGeneration.ts
  participant Rust as structured_mom.rs
  participant LLM as llm_client.rs
  participant DB as SQLite
  User->>UI: Choose template and language
  UI->>Hook: generate MOM
  Hook->>Rust: api_generate_structured_mom
  Rust->>DB: load transcript and provider config
  Rust->>LLM: process transcript chunks and prompt
  LLM-->>Rust: structured result
  Rust-->>UI: mom_generation_progress events
  Rust->>DB: save summary_processes result
  Rust-->>UI: final summary result
```

*Caption: The user chooses template/language and generates a summary; progress events update the UI and the result is saved.*

## 5. State machine (if any)
```mermaid
%% Title: MOM generation states
%% Caption: Summary process records status, errors, timestamps, chunk count, result, and a regeneration backup.
stateDiagram-v2
  [*] --> idle
  idle --> processing: api_generate_structured_mom
  processing --> completed: result saved
  processing --> error: provider or parse failure
  processing --> cancelled: api_cancel_structured_mom
  completed --> processing: regenerate with backup
  error --> processing: retry
  completed --> [*]
  cancelled --> [*]
```

*Caption: Summary process records status, errors, timestamps, chunk count, result, and a regeneration backup.*

## 6. Data and network flow
Input is transcript text and meeting metadata, plus template instructions, language, participant data, and provider configuration. Output is a structured MOM saved in `summary_processes.result` and related meeting state. A cloud provider receives prompt/transcript content; built-in model/Ollama can be local. Five built-in templates: Standard Meeting Notes, Daily Standup, Project Sync / Status Update, Retrospective (Agile), Client / Sales Meeting.

## 7. Commands and events used
Commands: `api_generate_structured_mom`, `api_cancel_structured_mom`, `api_suggest_meeting_title`, `api_get_summary`, `api_save_meeting_summary`, `api_list_templates`, `api_get_template_details`, `api_validate_template`, `api_detect_transcript_summary_language`. Event: `mom_generation_progress`.
See the linked exhaustive inventory in [05-tauri-commands-and-events.md](../05-tauri-commands-and-events.md).

## 8. Error handling and fallbacks
Progress and cancellation are reported to the UI. Summary errors are classified; previous summary backup columns support restoring an earlier result after failed/cancelled regeneration. Provider/model errors can surface as AI error notices.

## 9. Settings that affect it
Default template/id, summary language, selected provider/model, per-agent override, `summaryComponents`, `autoSummary`, and `autoSummaryOnConclude`.

## 10. Tests that cover it
`frontend/tests/hooks/summary-generation.test.tsx`, `frontend/tests/lib/templates.test.ts`, `summary-content.test.ts`, `mom-and-progress-fixes.test.ts`, `empty-state-summary.test.tsx`; native tests in `summary/structured_mom.rs`, `summary/processor.rs`, and `summary/service.rs`.

## 11. Known limitations and Not verified items
Prompt outputs depend on provider and model. The phrase “five built-in” is supported by five template JSON files in `src-tauri/templates`; custom templates are user-defined. Exact token limits and model quality are Not verified across providers.