# Exports and email

## 1. Purpose and user-visible behavior
The app exports meeting/summary material as Markdown, Word-compatible document, PDF, or print output, and creates a follow-up email draft with user-directed mail links.

## 2. Where it lives
UI: `FollowUpEmailModal.tsx`, meeting detail and Notes export controls; helpers: `services/export.ts`, `utils/bilingualExport.ts`, `momDocumentRenderer.ts`, `momPdfBuilder.ts`, `mailLinks.ts`; native save/open commands in `lib.rs` and `api.rs`.

## 3. High-level architecture diagram
```mermaid
%% Title: Exports and email architecture
%% Caption: The UI renders document formats locally, writes downloads through browser/Tauri support, and opens mail links or requests a follow-up draft.
flowchart LR
  UI[NotesScreen and FollowUpEmailModal] --> Render[services/export.ts and momDocumentRenderer.ts]
  Render --> PDF[momPdfBuilder.ts / jsPDF]
  Render --> Download[save_file_to_downloads or browser download]
  UI --> Email[api_generate_followup_email]
  Email --> LLM[summary/followup_email.rs]
  LLM --> Provider[local or configured AI provider]
  UI --> Links[mailLinks.ts]
  Links --> Client[mailto / Gmail / Outlook URL]
```

*Caption: The UI renders document formats locally, writes downloads through browser/Tauri support, and opens mail links or requests a follow-up draft.*

## 4. Main flow sequence diagram
```mermaid
%% Title: Exports and email sequence
%% Caption: The user chooses an export or email action; the frontend renders local files or requests an email body and opens a selected mail client.
sequenceDiagram
  actor User
  participant UI as NotesScreen.tsx
  participant Export as services/export.ts
  participant Rust as followup_email.rs
  participant Provider as selected AI provider
  participant Mail as mailLinks.ts
  User->>UI: Choose Markdown, Word, PDF, or Print
  UI->>Export: render from meeting/summary data
  Export-->>User: download or print document
  User->>UI: Generate follow-up email
  UI->>Rust: api_generate_followup_email
  Rust->>Provider: generate draft from meeting context
  Provider-->>Rust: subject and body
  Rust-->>UI: draft email
  UI->>Mail: build Gmail/Outlook/mailto link
  Mail-->>User: open external mail client
```

*Caption: The user chooses an export or email action; the frontend renders local files or requests an email body and opens a selected mail client.*

## 5. State machine (if any)
No persistent state machine is defined in the inspected implementation. Transient loading/editing state is described in the flow and data sections.

## 6. Data and network flow
Export rendering reads meeting title, transcript, summary, and language. The resulting document is downloaded locally; it is not uploaded by export code. Email generation can send transcript/summary context to the selected AI provider. Opening Gmail/Outlook links transfers the draft content through the browser to that service.

## 7. Commands and events used
Commands: `api_generate_followup_email`, `save_file_to_downloads`, `open_external_url`, `open_mailto`, `open_url`. Export controls also use browser Blob/download/print APIs. The exact command path varies by export format.
See the linked exhaustive inventory in [05-tauri-commands-and-events.md](../05-tauri-commands-and-events.md).

## 8. Error handling and fallbacks
UI reports generation and download errors; mail-link helper encodes subject/body/query data. Print relies on the webview/browser print surface. Provider failures are surfaced through AI errors.

## 9. Settings that affect it
Language, provider/model, include-transcript/summary selections, and email target preference keys `minomeet_last_mail_target` and `minomeet_mail_target_as_default`.

## 10. Tests that cover it
`frontend/tests/lib/pdf-export.test.ts`, `frontend/tests/components/mail-links-modal.test.tsx`, `email-modal-split-footer.test.tsx`, `frontend/tests/lib/storage-and-mailto.test.ts`, `followup-email.test.ts`.

## 11. Known limitations and Not verified items
Word compatibility is implemented by frontend render/export code; exact behavior in Microsoft Word was not visually verified. Email destinations and webhook services are external. No exported artifact was generated in this pass.