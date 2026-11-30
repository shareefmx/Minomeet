# Settings

## 1. Purpose and user-visible behavior
The Settings screen has eight visible tabs. Controls configure capture, transcription, AI provider/model, MOM output, templates, calendars, interpreter, and general storage/version/notification preferences.

## 2. Where it lives
UI: `components/screens/SettingsScreen.tsx`, `MeetingsSettingsTab.tsx`, `InterpreterSettingsTab.tsx`, `SettingsComponents.tsx`; settings contract/defaults: `types/meeting.ts`, `services/api.ts`; persistence bridges: `services/api.ts`, `ConfigContext.tsx`, `recording_preferences.rs`, setting repositories.

## 3. High-level architecture diagram
```mermaid
%% Title: Settings architecture
%% Caption: SettingsScreen updates frontend settings and selectively synchronizes recording, transcript, provider, calendar, and timing values to Rust.
flowchart LR
  UI[SettingsScreen.tsx and tab components] --> API[services/api.ts updateSettings]
  API --> LS[(minomeet_settings_store localStorage)]
  API --> Provider[ai_provider_save]
  API --> Rec[get/set_recording_preferences]
  API --> Trans[api_save_transcript_config and live timing]
  Provider --> DB[(SQLite settings and transcript_settings)]
  Rec --> Store[(recording_preferences.json)]
  UI --> Cal[calendar and interpreter commands]
```

*Caption: SettingsScreen updates frontend settings and selectively synchronizes recording, transcript, provider, calendar, and timing values to Rust.*

## 4. Main flow sequence diagram
```mermaid
%% Title: Settings update sequence
%% Caption: A setting control updates frontend state; fields with native consumers are additionally synchronized through Tauri commands.
sequenceDiagram
  actor User
  participant UI as SettingsScreen.tsx
  participant API as services/api.ts
  participant Browser as localStorage
  participant Rust as Tauri command
  participant Store as SQLite or recording_preferences.json
  User->>UI: Change control
  UI->>API: updateSettings({key})
  API->>Browser: save minomeet_settings_store
  opt Provider/model field
    API->>Rust: ai_provider_save
  end
  opt Audio field
    API->>Rust: set_recording_preferences / set_audio_backend
  end
  opt Transcript/timing field
    API->>Rust: api_save_transcript_config / api_save_live_timing_settings
  end
  Rust->>Store: persist native setting
```

*Caption: A setting control updates frontend state; fields with native consumers are additionally synchronized through Tauri commands.*

## 5. State machine (if any)
No persistent state machine is defined in the inspected implementation. Transient loading/editing state is described in the flow and data sections.

## 6. Data and network flow
AppSettings is JSON in localStorage key `minomeet_settings_store`. `updateSettings` synchronizes selected AI provider/model to `ai_provider_save`, audio preferences to `recording_preferences.json`, transcript model to `transcript_settings`, and live timing to `transcript_settings`. Calendar/interpreter values use their own native/browser stores. Full field mapping is in `settings.md` (this file).

## 7. Commands and events used
Commands vary by control: `ai_provider_save`, `api_save_model_config`, `api_save_transcript_config`, `api_save_live_timing_settings`, `set_recording_preferences`, `set_audio_backend`, `set_recording_filters`, calendar and interpreter setting commands, storage commands, and notification commands. Events are documented in the command/event inventory.
See the linked exhaustive inventory in [05-tauri-commands-and-events.md](../05-tauri-commands-and-events.md).

## 8. Error handling and fallbacks
Native synchronization catches errors and logs warnings; localStorage may still hold the changed UI value after a native command failure. Settings controls include success/error toasts and provider test states.

## 9. Settings that affect it
All AppSettings fields and nested `summaryComponents`, `aiProviders`, `agentOverrides`, `calendarPreferences`; localStorage-only preferences are listed in [06-frontend](../06-frontend.md) and the settings key inventory below.

## 10. Tests that cover it
`frontend/tests/components/settings-local-storage-cards.test.tsx`, `settings-meetings-tab.test.tsx`, `settings-tab-bar.test.tsx`, `version-consistency.test.ts`, `live-segmentation-ui.test.tsx`, `frontend/tests/lib/summary-settings.test.ts`.

## 11. Known limitations and Not verified items
General AppSettings are browser localStorage, not one unified SQLite settings table. The Settings UI and native store can diverge if command synchronization fails. The beta type value has no tab button in the visible tab array.

## Visible tabs and controls

| Tab | Controls present in source |
|---|---|
| Recording | Audio source (mixed/mic/system), microphone and system device selectors, system audio backend choices, noise suppression, echo cancellation, automatic gain control, recording start notice, save-audio toggle, audio format and bitrate. The storage path and folder opener are also available. |
| Transcription | Parakeet/Whisper model selection and downloads, transcription language, live captions, speaker labels, live pause threshold, maximum segment length, source-change segmentation, model diagnostics and model-folder access. |
| AI Model | Provider, endpoint, key, model selection, model-list refresh, connection test, built-in model management, default model and agent/model overrides. |
| Summary | Default summary language/template, automatic summary behavior, summary components (executive summary, action items, key decisions), and summary model/provider. |
| Templates | Built-in template list, copy/create/edit/delete, section builder, search/filter, and default template choice. Five built-in JSON templates are present. |
| Meetings | Connected calendar accounts, default calendar view, 12/24/system time, week start, cancelled/all-day visibility, refresh interval, reminder enablement/lead time, ask-before-join, and record/join visibility. |
| AI Interpreter | Interpreter languages, direction/mode, provider readiness, output voices/devices, input/output test controls, audio gain/mute, and reset settings. |
| General | Theme/notification preferences where exposed, startup update notice, database/model/recording storage cards, storage verification, orphan scan/import/trash, auto-purge retention, backup JSON import/export, app version/about, and update check. |

## AppSettings fields

`services/api.ts` initializes `defaultSettings`, reads `minomeet_settings_store`, and merges updates through `getSettings`/`updateSettings`. This table lists every top-level field in `AppSettings` from `types/meeting.ts`; the nested objects are listed separately below. “Native mirror” means `updateSettings` additionally sends the field to a Tauri command. Other AppSettings remain in localStorage unless a distinct service is named.

| Key | Default in `defaultSettings` | Control/reader and persistence |
|---|---|---|
| `theme` | light | App setting; no visible Settings control located. `layout.tsx` currently hardcodes light theme. |
| `notifications` | true | General notification toggle; read by notification/UI preference flow. |
| `storagePath` | Default Application Recordings | Recording/storage path UI; AppSettings localStorage. Native recording root is separately read from `RecordingPreferences.save_folder`; full synchronization is Not verified. |
| `autoDeleteRecordingsDays` | 50 | General tab retention selector: Off/30/50/90; read by `MeetingContext` and `api.purgeRecordings`. |
| `saveAudio` | true | Recording settings; AppSettings localStorage. |
| `audioFormat` | MP4 | Recording format control; native preference uses `RecordingPreferences.file_format`. |
| `audioBitrate` | 256k | Recording bitrate control; AppSettings localStorage. |
| `defaultAudioSource` | mixed | Recording source cards; native mirror through `set_recording_preferences`. |
| `selectedMicDeviceId` | default | Microphone selector; native mirror through `set_recording_preferences`. |
| `selectedSystemDeviceId` | default | System device selector; native mirror through `set_recording_preferences`. |
| `systemAudioBackend` | coreaudio | Backend selector; native mirror through `set_audio_backend` and recording preferences. |
| `recordingStartNotification` | true | Recording notification setting; frontend setting and notification use. |
| `noiseSuppression` | true | Recording filter toggle; native mirror through `set_recording_filters` and `set_recording_preferences`. |
| `echoCancellation` | true | Recording filter toggle; native mirror through `set_recording_filters` and `set_recording_preferences`. |
| `autoGainControl` | true | Recording filter toggle; native mirror through `set_recording_filters` and `set_recording_preferences`. |
| `sampleRate` | 16000 | AppSettings default; no direct user control located in SettingsScreen. |
| `transcriptionEngine` | parakeet-tdt-0.6b-v3-int8 | Transcription/model selection; native mirror through `api_save_transcript_config`. |
| `liveCaptions` | true | Transcription UI; frontend setting and live transcript display. |
| `speakerLabels` | true | Transcription UI; frontend setting and transcript labels. |
| `livePauseMs` | 2000 | Transcription timing control; native mirror through `api_save_live_timing_settings`. |
| `liveMaxSegmentMs` | 15000 | Transcription timing control; native mirror through `api_save_live_timing_settings`. |
| `liveSpeakerChangeCut` | true | Transcription segmentation toggle; native mirror through `api_save_live_timing_settings`. |
| `askToNameMeetings` | true | Post-recording naming prompt preference; AppSettings localStorage. |
| `autoSummary` | true | Summary automation preference; consumed by meeting completion flow. |
| `autoSummaryOnConclude` | true | Summary automation on recording completion; consumed by `MeetingContext`. |
| `summaryComponents` | executiveSummary/actionItems/keyDecisions all true | Summary component toggles; localStorage and summary prompt construction. |
| `transcriptionLanguage` | en | Transcription language control; read by transcription/retranscription flows. |
| `summaryLanguage` | same | Summary language selection; read by summary-language helpers and generation. |
| `defaultLanguage` | English | Summary default language field; localStorage. |
| `defaultTemplate` | Standard Meeting Notes & MOM | Summary template control; template fallback by name. |
| `defaultTemplateId` | Not set | Template selector ID; localStorage and template selection helpers. |
| `selectedModel` | qwen3.5:4b | Global summary model; native mirror via `ai_provider_save` using provider-specific config. |
| `activeAIProvider` | builtin-ai | Provider selector; native mirror via `ai_provider_save`. |
| `summaryProvider` | Not set | Summary provider selection; native mirror via `ai_provider_save`. |
| `summaryModel` | Not set | Summary model selection; native mirror via `ai_provider_save`. |
| `aiProviders` | Eight provider entries; keys empty by default | AI Model provider cards. Key status is loaded from `ai_provider_load_status`; saving goes through `ai_provider_save`. |
| `agentOverrides` | Not set | Per-agent provider/model overrides; read by `utils/aiModelConfig.ts`. |
| `betaDiarization` | true | Beta feature switch; AppSettings localStorage. |
| `betaAskMeetings` | true | Ask Meetings feature switch; AppSettings localStorage. |
| `betaAutoFollowUp` | true | Follow-up feature switch; AppSettings localStorage. |
| `autoCheckUpdates` | true | Update check preference; read by update hooks. |
| `notifyOnStartup` | true | General startup notice switch; read by `useAutoUpdateNotice`. |
| `lastCheckedAt` | Not set | Update check timestamp; update helper state. |
| `lastSeenLatest` | Not set | Latest version observed; update helper state. |
| `dismissedVersion` | Not set | Dismissed update version; update notice rules. |
| `calendarPreferences` | meetings enabled; Today; 12h; Monday; auto-refresh 5m; other defaults in source | Meetings tab; AppSettings localStorage. Keychain preference is also mirrored by calendar commands. |

## Nested setting objects

| Object | Keys | Storage/reader |
|---|---|---|
| `summaryComponents` | `executiveSummary`, `actionItems`, `keyDecisions` | `minomeet_settings_store`; summary prompt/UI. |
| `ProviderCredential` under `aiProviders` | `apiKey`, `baseUrl`, `selectedModel`, `customModelName`, `fetchedModels`, `status`, `statusMessage`, `lastTested` | UI status is held in ConfigContext/AppSettings; native provider status returns a masked key. Do not treat a local frontend string as authoritative secret storage. |
| `AIAgentOverride` under `agentOverrides` | `agentId`, `useGlobal`, `providerId`, `modelId` | AppSettings localStorage; read by `utils/aiModelConfig.ts`. |
| `ModelConfig` | `provider`, `model`, `whisperModel`, deprecated optional `apiKey`, `ollamaEndpoint`, `customOpenAIEndpoint`, `customOpenAIModel`, `customOpenAIApiKey`, `maxTokens`, `temperature`, `topP` | Tauri config service contract in `services/configService.ts`; native values are persisted through the API and SQLite settings paths. The deprecated key field may be stale and is not the preferred key store. |
| `CustomOpenAIConfig` | `endpoint`, `apiKey`, `model`, `maxTokens`, `temperature`, `topP` | Tauri config service contract; saved/tested by custom OpenAI commands. Secret values are intentionally not copied here. |
| `CalendarPreferences` | `meetingsEnabled`, `defaultView`, `timeFormat`, `weekStartsOn`, `showCancelled`, `showAllDay`, `autoRefreshInterval`, `remindersEnabled`, `reminderLeadTimeMinutes`, `askBeforeJoin`, `showRecordAndJoin`, `useSystemKeychain` | AppSettings localStorage; Meetings settings and calendar token-store selection. |
| `NotificationSettings` | `recording_notifications`, `time_based_reminders`, `meeting_reminders`, `respect_do_not_disturb`, `notification_sound`, `system_permission_granted`, `consent_given`, `manual_dnd_mode`; nested `notification_preferences`: `show_recording_started`, `show_recording_stopped`, `show_recording_paused`, `show_recording_resumed`, `show_transcription_complete`, `show_meeting_reminders`, `show_system_errors`, `meeting_reminder_minutes` | Loaded through `get_notification_settings`; saved through `set_notification_settings`. Rust constructs `dirs::config_dir()/minomeet/notifications.json`; resolved platform paths are Not verified without running each OS. |
| `InterpreterConfig` | `enabled`, `meetingName`, `myLanguage`, `participantLanguage`, `autoDetectSourceLanguage`, `direction`, `incomingVoice`, `outgoingVoice`, `micDeviceId`, `outputDeviceId`, `virtualMicDeviceId`, `incomingOriginalVolume`, `incomingTranslatedVolume`, `outgoingOriginalVolume`, `outgoingTranslatedVolume`, `masterVolume`, `voicePitch`, `voiceSpeed`, `audioDucking`, `echoCancellation`, `noiseSuppression`, `volumeNormalization`, `enableLiveTranscription`, `enableTranslatedTranscript`, `enableIncomingVoice`, `enableOutgoingVoice`, `saveOriginalAudio`, `saveTranslatedAudio`, `generateMeetingSummary`, `summaryLanguage`, `allowCloudThisSession`, `useBuiltinLocalThisSession`, `allowSpeakerOutputWarning`, `maxQueueSize` | Stored as `interpreter_settings.config_json`; sanitized frontend copy uses localStorage key `minomeet_interpreter_settings_v2`. Native settings commands read/write the default config. No provider credentials are fields of this interface; provider readiness is resolved separately. |
| `RecordingPreferences` | `save_folder`, `auto_save`, `file_format`, `device_selection_version`, `preferred_mic_device`, `preferred_system_device`, `default_audio_source`, `noise_suppression`, `echo_cancellation`, `auto_gain_control`, macOS-only `system_audio_backend` | Tauri Store file `recording_preferences.json`, object key `preferences`; read by recording setup and `audio/storage.rs`. Internal migration bookkeeping fields are `serde(skip)` and are not serialized. |

The key lists above are source field names. Credential values are intentionally omitted; optional fields are marked where the source type makes them optional.

## Native SQL settings columns

The SQLite `settings` row contains `provider`, `model`, `whisperModel`, `ollamaEndpoint`, `customOpenAIConfig`, and legacy provider-key columns: `groqApiKey`, `openaiApiKey`, `anthropicApiKey`, `ollamaApiKey`, `openRouterApiKey`, `geminiApiKey`. The `transcript_settings` row contains provider/model, legacy transcription-key columns, and `live_pause_ms`, `live_max_segment_ms`, `live_speaker_change_cut`. See [schema](../04-data-and-storage.md). Unified AI keys are written to the macOS Keychain by the current provider-store path; legacy columns remain.

## Browser and session storage key inventory

Literal key scan over frontend source, plus constant values resolved from `services/api.ts`, `interpreter.ts`, and `ActionItemSyncModal.tsx`:

| Key | Use |
|---|---|
| `minomeet_settings_store` | AppSettings. |
| `minomeet_meetings_store` | Browser fallback meetings. |
| `minomeet_templates_store` | Browser fallback templates. |
| `minomeet_unsaved_draft` / `minomeet_draft` | Unsaved meeting/recording recovery. |
| `minomeet_interpreter_settings_v2` | Sanitized interpreter configuration. |
| `minomeet_action_items_webhook_url` | User-configured action-item webhook URL. |
| `minomeet_actions_${meetingId}` | Action items cached per meeting. |
| `betaFeatures` | `importAndRetranscribe` beta flag. |
| `minomeet_first_time_setup_completed`, `is_first_launch` | Onboarding/first-launch state. |
| `minomeet_has_seen_meetings` | Sidebar navigation hint. |
| `minomeet_calendar_accounts` | Calendar account fallback cache. |
| `minomeet_download_state_${canonical}` / `minomeet_download_state_${canonicalId}`, `downloading-models`, `minomeet_active_transcription_model` | Model download and active-model UI state. |
| `providerModelMap` | Provider-to-model UI selection. |
| `primaryLanguage`, `showConfidenceIndicator`, `isAutoSummary` | ConfigContext UI preferences. |
| `minomeet_last_mail_target`, `minomeet_mail_target_as_default` | Email target preference. |
| `minomeet_last_viewed_meeting_date`, `minomeet_user_id` | Meeting navigation and analytics identity value. |
| `last_recording_folder_path`, `last_recording_meeting_name`, `transcription_progress` | Recording/recovery/progress UI state. |
| `minomeet_storage_items_${meetingId}` | Transcript/IndexedDB chunk storage key family. |
| Session: `autoStartRecording`, `indexeddb_current_meeting_id` | One-session auto-start and transcript restoration. |

Storage key names do not imply encryption. localStorage and sessionStorage are webview storage. `analytics.json` is opened through Tauri Store in `lib/analytics.ts`; its exact path is plugin-managed and Not verified.
