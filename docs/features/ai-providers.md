# AI providers

## 1. Purpose and user-visible behavior
The AI Model settings select local built-in inference, Ollama, or supported hosted providers; the UI stores model/endpoint settings, tests connectivity, and shows readiness or error status.

## 2. Where it lives
UI: `ModelSettingsModal.tsx`, `SummaryModelSettings.tsx`, `ConfigContext.tsx`, `utils/aiModelConfig.ts`; Rust: `summary/ai_provider_store.rs`, `summary/keychain.rs`, `summary/llm_client.rs`, and provider model-list modules.

## 3. High-level architecture diagram
```mermaid
%% Title: AI provider architecture
%% Caption: Provider selection flows through the unified provider store; local providers stay local and hosted providers use provider HTTPS APIs.
flowchart LR
  UI[ModelSettingsModal.tsx] --> Config[utils/aiModelConfig.ts]
  Config --> Cmd[ai_provider_save / ai_provider_test]
  Cmd --> Store[summary/ai_provider_store.rs]
  Store --> DB[(settings table: provider/model/endpoint)]
  Store --> Keychain[summary/keychain.rs]
  Store --> Client[summary/llm_client.rs]
  Client --> Local[Built-in model or Ollama]
  Client --> Cloud[OpenAI / Anthropic / Gemini / Groq / OpenRouter / custom endpoint]
```

*Caption: Provider selection flows through the unified provider store; local providers stay local and hosted providers use provider HTTPS APIs.*

## 4. Main flow sequence diagram
```mermaid
%% Title: AI provider sequence
%% Caption: The user configures a provider, native code validates and saves the model/endpoint, stores a key when supported, then tests health.
sequenceDiagram
  actor User
  participant UI as ModelSettingsModal.tsx
  participant Rust as ai_provider_store.rs
  participant DB as SQLite settings
  participant Secret as Keychain helper
  participant Provider as selected provider endpoint
  User->>UI: Select provider/model and enter key
  UI->>Rust: ai_provider_save
  Rust->>DB: save provider, model, endpoint
  Rust->>Secret: set_key when a new key is provided
  UI->>Rust: ai_provider_test
  Rust->>Provider: provider-specific test request
  Provider-->>Rust: health/model response
  Rust-->>UI: masked key and status
```

*Caption: The user configures a provider, native code validates and saves the model/endpoint, stores a key when supported, then tests health.*

## 5. State machine (if any)
```mermaid
%% Title: AI provider status
%% Caption: ProviderCredential exposes not-configured, testing, loading, connected, invalid, and error UI states.
stateDiagram-v2
  [*] --> not_configured
  not_configured --> testing: test connection
  testing --> connected: request succeeds
  testing --> invalid: auth/model mismatch
  testing --> error: transport or provider failure
  connected --> testing: re-test or model change
  invalid --> testing: update credentials
  error --> testing: retry
  connected --> not_configured: clear provider
```

*Caption: ProviderCredential exposes not-configured, testing, loading, connected, invalid, and error UI states.*

## 6. Data and network flow
Provider IDs in code include builtin-ai, ollama, openai, claude/anthropic, gemini/google, groq, openrouter, and custom OpenAI-compatible. `ai_provider_save` writes provider/model/endpoint to SQLite and stores key material through the keychain helper; successful cloud calls send prompts/transcripts to the configured provider. Built-in and local Ollama inference can remain on-device.

## 7. Commands and events used
Commands: `ai_provider_save`, `ai_provider_load_status`, `ai_provider_clear`, `ai_provider_test`, `api_get_default_llm`, `api_set_default_llm`, `api_run_ai_health_check`, `api_query_default_llm`, `api_get_model_config`, `api_save_model_config`, `api_test_ai_connection`, provider model-list commands. Events: `ai-settings-changed`, `ai-health-updated`.
See the linked exhaustive inventory in [05-tauri-commands-and-events.md](../05-tauri-commands-and-events.md).

## 8. Error handling and fallbacks
Provider/model matching is validated; keys are masked in status responses. Health state stores last check/result. Errors are reported to UI and the AI error notifier. Local model readiness is checked separately from API-key readiness.

## 9. Settings that affect it
Provider, model, endpoint, API key, `activeAIProvider`, `selectedModel`, `summaryProvider`, `summaryModel`, and per-agent overrides. Provider defaults are in `services/api.ts` and `utils/aiModelConfig.ts`.

## 10. Tests that cover it
`frontend/tests/lib/ai-model-provider-pipeline.test.ts`, `default-llm-stage2.test.ts`, `frontend/tests/components/ai-model-navigation.test.ts`; native tests in `summary/ai_provider_store.rs`.

## 11. Known limitations and Not verified items
AI key persistence helper is macOS-specific; non-macOS behavior is Not verified beyond its explicit unsupported return. Legacy SQLite key columns remain. A custom endpoint can be user-supplied; egress is not restricted to provider hosts.