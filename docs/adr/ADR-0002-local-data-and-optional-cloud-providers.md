# ADR-0002: Local meeting data with optional remote services

- **Status:** Observed in source; original rationale Not verified.
- **Evidence:** SQLite setup and migration code under `frontend/src-tauri/src/database`; local recording/model paths; local Whisper and Parakeet engines; provider clients under `frontend/src-tauri/src/{openai,openrouter,summary}`; calendar clients under `frontend/src-tauri/src/calendar`.

## Observed architecture

Meeting records, transcript data, recordings, and downloaded inference models have local storage paths. Users can also configure cloud LLM providers, calendar integrations, and webhooks. Local transcription engines and remote summary providers are separate options.

## Consequences visible in code

- Local inference can operate without sending transcript content to the configured cloud LLM provider.
- Choosing a cloud provider or calendar feature introduces outbound network requests; custom webhooks can target user-selected hosts.
- Privacy depends on feature and provider selection, so a blanket “100% privacy” claim is broader than the code paths support.

## Rationale and trade-offs

The product's historical local-first policy and data-retention rationale are Not verified.
