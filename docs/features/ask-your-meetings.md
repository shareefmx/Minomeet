# Ask your meetings

## 1. Purpose and user-visible behavior
The Ask Meetings modal lets a user ask a question over a selected meeting scope and displays an answer with citations/context references and prior conversation state.

## 2. Where it lives
UI: `components/modals/AskMeetingsModal.tsx`, top-level duplicate `components/AskMeetingsModal.tsx`; native: `summary/ask_ai.rs`, meeting/transcript repositories, provider client.

## 3. High-level architecture diagram
```mermaid
%% Title: Ask Meetings architecture
%% Caption: The modal chooses meeting scope, native code retrieves context and calls the selected provider, then returns answer/citations.
flowchart LR
  UI[AskMeetingsModal.tsx] --> Cmd[api_ask_meetings_ai]
  Cmd --> Retrieve[summary/ask_ai.rs]
  Retrieve --> DB[(meetings and transcripts SQLite)]
  Retrieve --> Prompt[scope and cited transcript context]
  Prompt --> LLM[summary/llm_client.rs]
  LLM --> Provider[local or selected cloud provider]
  Provider --> Answer[answer and citation payload]
  Answer --> UI
```

*Caption: The modal chooses meeting scope, native code retrieves context and calls the selected provider, then returns answer/citations.*

## 4. Main flow sequence diagram
```mermaid
%% Title: Ask Meetings sequence
%% Caption: The user selects scope and asks a question; native retrieval builds context and sends it to the selected model.
sequenceDiagram
  actor User
  participant UI as AskMeetingsModal.tsx
  participant Rust as summary/ask_ai.rs
  participant DB as SQLite repositories
  participant LLM as llm_client.rs
  User->>UI: Select meeting scope and ask
  UI->>Rust: api_ask_meetings_ai
  Rust->>DB: load matching meetings/transcripts
  DB-->>Rust: transcript context
  Rust->>LLM: prompt with question and context
  LLM-->>Rust: answer with citations
  Rust-->>UI: answer and source references
  UI->>UI: append conversation history
```

*Caption: The user selects scope and asks a question; native retrieval builds context and sends it to the selected model.*

## 5. State machine (if any)
```mermaid
%% Title: Ask Meetings UI states
%% Caption: The modal has transient loading/error/result states and a conversation history for the current UI session.
stateDiagram-v2
  [*] --> Idle
  Idle --> Loading: submit question
  Loading --> Answered: provider result
  Loading --> Error: retrieval/provider error
  Answered --> Loading: follow-up question
  Error --> Loading: retry
  Answered --> Idle: clear/close conversation
```

*Caption: The modal has transient loading/error/result states and a conversation history for the current UI session.*

## 6. Data and network flow
The native service reads meeting/transcript rows within the requested scope, composes context, and sends it to the selected local or cloud model. The answer and citation metadata return to the UI. Cloud mode sends meeting-derived transcript context to the configured provider. History persistence beyond current frontend state is Not verified.

## 7. Commands and events used
Command: `api_ask_meetings_ai`; related read commands include `api_get_meetings`, `api_search_transcripts`, and `api_get_model_config`. Provider health/status events may update the UI.
See the linked exhaustive inventory in [05-tauri-commands-and-events.md](../05-tauri-commands-and-events.md).

## 8. Error handling and fallbacks
Retrieval and provider errors are returned as command errors and shown in the modal/AI error surface. The native service reads model settings and transcript context before calling the provider.

## 9. Settings that affect it
Beta feature flag `betaAskMeetings`, meeting scope, selected provider/model, and provider API key/endpoint.

## 10. Tests that cover it
No dedicated Ask Meetings test filename was identified in the measured frontend test inventory. Native behavior is in `summary/ask_ai.rs`; a test-specific coverage claim is Not verified.

## 11. Known limitations and Not verified items
Citation quality and context truncation vary by provider and transcript size. No retrieval evaluation or cloud request inspection was performed.