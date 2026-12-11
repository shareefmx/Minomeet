# 05. Tauri commands and events

`frontend/src-tauri/src/lib.rs` registers **287 unique commands** in `generate_handler!` (the `open_system_settings` entry is macOS-conditional). The table is maintained against that list and each Rust declaration. Arguments and return types are shown from function signatures; `()` is Rust’s implicit unit return when no type is declared. Frontend call sites are literal source matches; dynamic invocation may not be attributed to one command.

## Commands

Registered commands are grouped by their source feature module. Each row names the Tauri command, Rust source, arguments, return type, and literal frontend references. A “No literal frontend caller located” entry can still be reached through dynamic dispatch or another native caller.

### Analytics

#### [Source: frontend/src-tauri/src/analytics/commands.rs:103](../frontend/src-tauri/src/analytics/commands.rs#L103)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `track_meeting_deleted` | [`frontend/src-tauri/src/analytics/commands.rs:103`](../frontend/src-tauri/src/analytics/commands.rs#L103) | — | `Result<(), String>` | `frontend/src/lib/analytics.ts` |

#### [Source: frontend/src-tauri/src/analytics/commands.rs:10](../frontend/src-tauri/src/analytics/commands.rs#L10)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `init_analytics` | [`frontend/src-tauri/src/analytics/commands.rs:10`](../frontend/src-tauri/src/analytics/commands.rs#L10) | — | `Result<(), String>` | `frontend/src/lib/analytics.ts` |

#### [Source: frontend/src-tauri/src/analytics/commands.rs:117](../frontend/src-tauri/src/analytics/commands.rs#L117)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `track_settings_changed` | [`frontend/src-tauri/src/analytics/commands.rs:117`](../frontend/src-tauri/src/analytics/commands.rs#L117) | `setting_type: String` | `Result<(), String>` | `frontend/src/lib/analytics.ts` |

#### [Source: frontend/src-tauri/src/analytics/commands.rs:131](../frontend/src-tauri/src/analytics/commands.rs#L131)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `track_feature_used` | [`frontend/src-tauri/src/analytics/commands.rs:131`](../frontend/src-tauri/src/analytics/commands.rs#L131) | — | `Result<(), String>` | `frontend/src/lib/analytics.ts` |

#### [Source: frontend/src-tauri/src/analytics/commands.rs:145](../frontend/src-tauri/src/analytics/commands.rs#L145)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `is_analytics_enabled` | [`frontend/src-tauri/src/analytics/commands.rs:145`](../frontend/src-tauri/src/analytics/commands.rs#L145) | — | `bool` | `frontend/src/lib/analytics.ts` |

#### [Source: frontend/src-tauri/src/analytics/commands.rs:152](../frontend/src-tauri/src/analytics/commands.rs#L152)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `start_analytics_session` | [`frontend/src-tauri/src/analytics/commands.rs:152`](../frontend/src-tauri/src/analytics/commands.rs#L152) | — | `Result<String, String>` | `frontend/src/lib/analytics.ts` |

#### [Source: frontend/src-tauri/src/analytics/commands.rs:166](../frontend/src-tauri/src/analytics/commands.rs#L166)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `end_analytics_session` | [`frontend/src-tauri/src/analytics/commands.rs:166`](../frontend/src-tauri/src/analytics/commands.rs#L166) | — | `Result<(), String>` | `frontend/src/lib/analytics.ts` |

#### [Source: frontend/src-tauri/src/analytics/commands.rs:180](../frontend/src-tauri/src/analytics/commands.rs#L180)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `track_daily_active_user` | [`frontend/src-tauri/src/analytics/commands.rs:180`](../frontend/src-tauri/src/analytics/commands.rs#L180) | — | `Result<(), String>` | `frontend/src/lib/analytics.ts` |

#### [Source: frontend/src-tauri/src/analytics/commands.rs:194](../frontend/src-tauri/src/analytics/commands.rs#L194)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `track_user_first_launch` | [`frontend/src-tauri/src/analytics/commands.rs:194`](../frontend/src-tauri/src/analytics/commands.rs#L194) | — | `Result<(), String>` | `frontend/src/lib/analytics.ts` |

#### [Source: frontend/src-tauri/src/analytics/commands.rs:209](../frontend/src-tauri/src/analytics/commands.rs#L209)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `track_summary_generation_started` | [`frontend/src-tauri/src/analytics/commands.rs:209`](../frontend/src-tauri/src/analytics/commands.rs#L209) | `model_provider: String`<br>`model_name: String` | `Result<(), String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/analytics/commands.rs:223](../frontend/src-tauri/src/analytics/commands.rs#L223)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `track_summary_generation_completed` | [`frontend/src-tauri/src/analytics/commands.rs:223`](../frontend/src-tauri/src/analytics/commands.rs#L223) | `model_provider: String`<br>`model_name: String`<br>`success: bool`<br>`duration_seconds: Option<u64>` | `Result<(), String>` | `frontend/src/lib/analytics.ts` |

#### [Source: frontend/src-tauri/src/analytics/commands.rs:237](../frontend/src-tauri/src/analytics/commands.rs#L237)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `track_summary_regenerated` | [`frontend/src-tauri/src/analytics/commands.rs:237`](../frontend/src-tauri/src/analytics/commands.rs#L237) | `model_provider: String` | `Result<(), String>` | `frontend/src/lib/analytics.ts` |

#### [Source: frontend/src-tauri/src/analytics/commands.rs:251](../frontend/src-tauri/src/analytics/commands.rs#L251)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `track_model_changed` | [`frontend/src-tauri/src/analytics/commands.rs:251`](../frontend/src-tauri/src/analytics/commands.rs#L251) | `old_provider: String`<br>`old_model: String`<br>`new_provider: String` | `Result<(), String>` | `frontend/src/lib/analytics.ts` |

#### [Source: frontend/src-tauri/src/analytics/commands.rs:265](../frontend/src-tauri/src/analytics/commands.rs#L265)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `track_custom_prompt_used` | [`frontend/src-tauri/src/analytics/commands.rs:265`](../frontend/src-tauri/src/analytics/commands.rs#L265) | — | `Result<(), String>` | `frontend/src/lib/analytics.ts` |

#### [Source: frontend/src-tauri/src/analytics/commands.rs:26](../frontend/src-tauri/src/analytics/commands.rs#L26)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `disable_analytics` | [`frontend/src-tauri/src/analytics/commands.rs:26`](../frontend/src-tauri/src/analytics/commands.rs#L26) | — | `Result<(), String>` | `frontend/src/lib/analytics.ts` |

#### [Source: frontend/src-tauri/src/analytics/commands.rs:279](../frontend/src-tauri/src/analytics/commands.rs#L279)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `track_meeting_ended` | [`frontend/src-tauri/src/analytics/commands.rs:279`](../frontend/src-tauri/src/analytics/commands.rs#L279) | `transcription_provider: String`<br>`transcription_model: String`<br>`summary_provider: String`<br>`summary_model: String`<br>`total_duration_seconds: Option<f64>`<br>`active_duration_seconds: f64`<br>`pause_duration_seconds: f64`<br>`microphone_device_type: String`<br>`system_audio_device_type: String`<br>`chunks_processed: u64`<br>`transcript_segments_count: u64`<br>`had_fatal_error: bool` | `Result<(), String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/analytics/commands.rs:320](../frontend/src-tauri/src/analytics/commands.rs#L320)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `track_analytics_enabled` | [`frontend/src-tauri/src/analytics/commands.rs:320`](../frontend/src-tauri/src/analytics/commands.rs#L320) | — | `Result<(), String>` | `frontend/src/components/AnalyticsConsentSwitch.tsx` |

#### [Source: frontend/src-tauri/src/analytics/commands.rs:334](../frontend/src-tauri/src/analytics/commands.rs#L334)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `track_analytics_disabled` | [`frontend/src-tauri/src/analytics/commands.rs:334`](../frontend/src-tauri/src/analytics/commands.rs#L334) | — | `Result<(), String>` | `frontend/src/components/AnalyticsConsentSwitch.tsx` |

#### [Source: frontend/src-tauri/src/analytics/commands.rs:33](../frontend/src-tauri/src/analytics/commands.rs#L33)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `track_event` | [`frontend/src-tauri/src/analytics/commands.rs:33`](../frontend/src-tauri/src/analytics/commands.rs#L33) | `event_name: String` | `Result<(), String>` | `frontend/src/lib/analytics.ts` |

#### [Source: frontend/src-tauri/src/analytics/commands.rs:348](../frontend/src-tauri/src/analytics/commands.rs#L348)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `track_analytics_transparency_viewed` | [`frontend/src-tauri/src/analytics/commands.rs:348`](../frontend/src-tauri/src/analytics/commands.rs#L348) | — | `Result<(), String>` | `frontend/src/components/AnalyticsConsentSwitch.tsx` |

#### [Source: frontend/src-tauri/src/analytics/commands.rs:362](../frontend/src-tauri/src/analytics/commands.rs#L362)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `is_analytics_session_active` | [`frontend/src-tauri/src/analytics/commands.rs:362`](../frontend/src-tauri/src/analytics/commands.rs#L362) | — | `bool` | `frontend/src/lib/analytics.ts` |

#### [Source: frontend/src-tauri/src/analytics/commands.rs:47](../frontend/src-tauri/src/analytics/commands.rs#L47)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `identify_user` | [`frontend/src-tauri/src/analytics/commands.rs:47`](../frontend/src-tauri/src/analytics/commands.rs#L47) | `user_id: String` | `Result<(), String>` | `frontend/src/lib/analytics.ts` |

#### [Source: frontend/src-tauri/src/analytics/commands.rs:61](../frontend/src-tauri/src/analytics/commands.rs#L61)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `track_meeting_started` | [`frontend/src-tauri/src/analytics/commands.rs:61`](../frontend/src-tauri/src/analytics/commands.rs#L61) | — | `Result<(), String>` | `frontend/src/lib/analytics.ts` |

#### [Source: frontend/src-tauri/src/analytics/commands.rs:75](../frontend/src-tauri/src/analytics/commands.rs#L75)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `track_recording_started` | [`frontend/src-tauri/src/analytics/commands.rs:75`](../frontend/src-tauri/src/analytics/commands.rs#L75) | — | `Result<(), String>` | `frontend/src/lib/analytics.ts` |

#### [Source: frontend/src-tauri/src/analytics/commands.rs:89](../frontend/src-tauri/src/analytics/commands.rs#L89)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `track_recording_stopped` | [`frontend/src-tauri/src/analytics/commands.rs:89`](../frontend/src-tauri/src/analytics/commands.rs#L89) | `meeting_id: String` | `Result<(), String>` | `frontend/src/lib/analytics.ts` |

### Anthropic

#### [Source: frontend/src-tauri/src/anthropic/anthropic.rs:74](../frontend/src-tauri/src/anthropic/anthropic.rs#L74)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `get_anthropic_models` | [`frontend/src-tauri/src/anthropic/anthropic.rs:74`](../frontend/src-tauri/src/anthropic/anthropic.rs#L74) | — | `Result<Vec<AnthropicModel>, String>` | `frontend/src/components/ModelSettingsModal.tsx` |

### General API

#### [Source: frontend/src-tauri/src/api/api.rs:1017](../frontend/src-tauri/src/api/api.rs#L1017)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_get_meeting_transcripts` | [`frontend/src-tauri/src/api/api.rs:1017`](../frontend/src-tauri/src/api/api.rs#L1017) | `_app: AppHandle<R>`<br>`meeting_id: String`<br>`limit: i64`<br>`offset: i64`<br>`state: tauri::State<'_, AppState>` | `Result<PaginatedTranscriptsResponse, String>` | `frontend/src/hooks/meeting-details/useCopyOperations.ts`, `frontend/src/hooks/meeting-details/useSummaryGeneration.ts`, `frontend/src/hooks/usePaginatedTranscripts.ts` |

#### [Source: frontend/src-tauri/src/api/api.rs:1075](../frontend/src-tauri/src/api/api.rs#L1075)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_save_meeting_title` | [`frontend/src-tauri/src/api/api.rs:1075`](../frontend/src-tauri/src/api/api.rs#L1075) | `app: AppHandle<R>`<br>`state: tauri::State<'_, AppState>`<br>`meeting_id: String`<br>`title: String`<br>`auth_token: Option<String>` | `Result<serde_json::Value, String>` | `frontend/src/components/Sidebar/index.tsx`, `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/api/api.rs:1140](../frontend/src-tauri/src/api/api.rs#L1140)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_save_transcript` | [`frontend/src-tauri/src/api/api.rs:1140`](../frontend/src-tauri/src/api/api.rs#L1140) | `app: AppHandle<R>`<br>`state: tauri::State<'_, AppState>`<br>`meeting_title: String`<br>`transcripts: Vec<serde_json::Value>`<br>`folder_path: Option<String>`<br>`auth_token: Option<String>`<br>`id: Option<String>`<br>`duration: Option<f64>` | `Result<serde_json::Value, String>` | `frontend/src/services/api.ts`, `frontend/src/services/storageService.ts` |

#### [Source: frontend/src-tauri/src/api/api.rs:1226](../frontend/src-tauri/src/api/api.rs#L1226)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `open_meeting_folder` | [`frontend/src-tauri/src/api/api.rs:1226`](../frontend/src-tauri/src/api/api.rs#L1226) | `app: AppHandle<R>`<br>`state: tauri::State<'_, AppState>`<br>`meeting_id: String` | `Result<(), String>` | `frontend/src/hooks/meeting-details/useMeetingOperations.ts` |

#### [Source: frontend/src-tauri/src/api/api.rs:1297](../frontend/src-tauri/src/api/api.rs#L1297)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `test_backend_connection` | [`frontend/src-tauri/src/api/api.rs:1297`](../frontend/src-tauri/src/api/api.rs#L1297) | `app: AppHandle<R>`<br>`auth_token: Option<String>` | `Result<String, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/api/api.rs:1331](../frontend/src-tauri/src/api/api.rs#L1331)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `debug_backend_connection` | [`frontend/src-tauri/src/api/api.rs:1331`](../frontend/src-tauri/src/api/api.rs#L1331) | — | `Result<String, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/api/api.rs:1380](../frontend/src-tauri/src/api/api.rs#L1380)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `open_external_url` | [`frontend/src-tauri/src/api/api.rs:1380`](../frontend/src-tauri/src/api/api.rs#L1380) | — | `Result<(), String>` | `frontend/src/app/feedback/page.tsx`, `frontend/src/components/About.tsx`, `frontend/src/components/AnalyticsConsentSwitch.tsx`, `frontend/src/components/ModelSettingsModal.tsx`, `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/api/api.rs:1400](../frontend/src-tauri/src/api/api.rs#L1400)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_save_custom_openai_config` | [`frontend/src-tauri/src/api/api.rs:1400`](../frontend/src-tauri/src/api/api.rs#L1400) | `_app: AppHandle<R>`<br>`state: tauri::State<'_, AppState>`<br>`endpoint: String`<br>`api_key: Option<String>`<br>`model: String`<br>`max_tokens: Option<i32>`<br>`temperature: Option<f32>`<br>`top_p: Option<f32>` | `Result<serde_json::Value, String>` | `frontend/src/components/ModelSettingsModal.tsx`, `frontend/src/services/configService.ts` |

#### [Source: frontend/src-tauri/src/api/api.rs:1477](../frontend/src-tauri/src/api/api.rs#L1477)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_get_custom_openai_config` | [`frontend/src-tauri/src/api/api.rs:1477`](../frontend/src-tauri/src/api/api.rs#L1477) | `_app: AppHandle<R>`<br>`state: tauri::State<'_, AppState>` | `Result<Option<CustomOpenAIConfig>, String>` | `frontend/src/components/ModelSettingsModal.tsx`, `frontend/src/components/SummaryModelSettings.tsx`, `frontend/src/hooks/meeting-details/useModelConfiguration.ts`, `frontend/src/services/configService.ts` |

#### [Source: frontend/src-tauri/src/api/api.rs:1508](../frontend/src-tauri/src/api/api.rs#L1508)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_test_custom_openai_connection` | [`frontend/src-tauri/src/api/api.rs:1508`](../frontend/src-tauri/src/api/api.rs#L1508) | `_app: AppHandle<R>`<br>`endpoint: String`<br>`api_key: Option<String>`<br>`model: String` | `Result<serde_json::Value, String>` | `frontend/src/components/ModelSettingsModal.tsx`, `frontend/src/services/configService.ts` |

#### [Source: frontend/src-tauri/src/api/api.rs:1627](../frontend/src-tauri/src/api/api.rs#L1627)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_test_ai_connection` | [`frontend/src-tauri/src/api/api.rs:1627`](../frontend/src-tauri/src/api/api.rs#L1627) | `app: AppHandle<R>`<br>`state: tauri::State<'_, AppState>`<br>`provider: String`<br>`model: String`<br>`api_key: Option<String>`<br>`base_url: Option<String>` | `Result<serde_json::Value, String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/api/api.rs:389](../frontend/src-tauri/src/api/api.rs#L389)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_get_meetings` | [`frontend/src-tauri/src/api/api.rs:389`](../frontend/src-tauri/src/api/api.rs#L389) | `_app: AppHandle<R>`<br>`state: tauri::State<'_, AppState>`<br>`auth_token: Option<String>` | `Result<Vec<Meeting>, String>` | `frontend/src/components/AskMeetingsModal.tsx`, `frontend/src/components/Sidebar/SidebarProvider.tsx`, `frontend/src/services/api.ts`, `frontend/src/services/storageService.ts` |

#### [Source: frontend/src-tauri/src/api/api.rs:502](../frontend/src-tauri/src/api/api.rs#L502)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_search_transcripts` | [`frontend/src-tauri/src/api/api.rs:502`](../frontend/src-tauri/src/api/api.rs#L502) | `_app: AppHandle<R>`<br>`state: tauri::State<'_, AppState>`<br>`query: String`<br>`auth_token: Option<String>` | `Result<Vec<TranscriptSearchResult>, String>` | `frontend/src/components/Sidebar/SidebarProvider.tsx` |

#### [Source: frontend/src-tauri/src/api/api.rs:532](../frontend/src-tauri/src/api/api.rs#L532)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_get_profile` | [`frontend/src-tauri/src/api/api.rs:532`](../frontend/src-tauri/src/api/api.rs#L532) | `app: AppHandle<R>`<br>`email: String`<br>`license_key: String`<br>`auth_token: Option<String>` | `Result<Profile, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/api/api.rs:548](../frontend/src-tauri/src/api/api.rs#L548)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_save_profile` | [`frontend/src-tauri/src/api/api.rs:548`](../frontend/src-tauri/src/api/api.rs#L548) | `app: AppHandle<R>`<br>`id: String`<br>`email: String`<br>`auth_token: Option<String>` | `Result<serde_json::Value, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/api/api.rs:571](../frontend/src-tauri/src/api/api.rs#L571)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_update_profile` | [`frontend/src-tauri/src/api/api.rs:571`](../frontend/src-tauri/src/api/api.rs#L571) | `app: AppHandle<R>`<br>`email: String`<br>`license_key: String`<br>`company: String`<br>`position: String`<br>`auth_token: Option<String>` | `Result<serde_json::Value, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/api/api.rs:601](../frontend/src-tauri/src/api/api.rs#L601)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_get_model_config` | [`frontend/src-tauri/src/api/api.rs:601`](../frontend/src-tauri/src/api/api.rs#L601) | `_app: AppHandle<R>`<br>`state: tauri::State<'_, AppState>`<br>`_auth_token: Option<String>` | `Result<Option<ModelConfig>, String>` | `frontend/src/app/meeting-details/page.tsx`, `frontend/src/components/AskMeetingsModal.tsx`, `frontend/src/components/ModelSettingsModal.tsx`, `frontend/src/components/Sidebar/index.tsx`, `frontend/src/components/SummaryModelSettings.tsx`, `frontend/src/hooks/meeting-details/useModelConfiguration.ts`, `frontend/src/services/api.ts`, `frontend/src/services/configService.ts` |

#### [Source: frontend/src-tauri/src/api/api.rs:651](../frontend/src-tauri/src/api/api.rs#L651)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_save_model_config` | [`frontend/src-tauri/src/api/api.rs:651`](../frontend/src-tauri/src/api/api.rs#L651) | `_app: AppHandle<R>`<br>`state: tauri::State<'_, AppState>`<br>`provider: String`<br>`model: String`<br>`whisper_model: String`<br>`api_key: Option<String>`<br>`ollama_endpoint: Option<String>`<br>`_auth_token: Option<String>` | `Result<serde_json::Value, String>` | `frontend/src/app/meeting-details/page-content.tsx`, `frontend/src/app/meeting-details/page.tsx`, `frontend/src/components/Sidebar/index.tsx`, `frontend/src/components/SummaryModelSettings.tsx`, `frontend/src/hooks/meeting-details/useModelConfiguration.ts`, `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/api/api.rs:707](../frontend/src-tauri/src/api/api.rs#L707)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_get_api_key` | [`frontend/src-tauri/src/api/api.rs:707`](../frontend/src-tauri/src/api/api.rs#L707) | `_app: AppHandle<R>`<br>`state: tauri::State<'_, AppState>`<br>`provider: String`<br>`_auth_token: Option<String>` | `Result<String, String>` | `frontend/src/components/ModelSettingsModal.tsx`, `frontend/src/components/Sidebar/index.tsx`, `frontend/src/components/SummaryModelSettings.tsx`, `frontend/src/contexts/ConfigContext.tsx`, `frontend/src/hooks/meeting-details/useModelConfiguration.ts` |

#### [Source: frontend/src-tauri/src/api/api.rs:738](../frontend/src-tauri/src/api/api.rs#L738)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_get_transcript_config` | [`frontend/src-tauri/src/api/api.rs:738`](../frontend/src-tauri/src/api/api.rs#L738) | `_app: AppHandle<R>`<br>`state: tauri::State<'_, AppState>`<br>`_auth_token: Option<String>` | `Result<Option<TranscriptConfig>, String>` | `frontend/src/components/Sidebar/index.tsx`, `frontend/src/hooks/useRecordingStart.ts`, `frontend/src/services/api.ts`, `frontend/src/services/configService.ts` |

#### [Source: frontend/src-tauri/src/api/api.rs:788](../frontend/src-tauri/src/api/api.rs#L788)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_save_transcript_config` | [`frontend/src-tauri/src/api/api.rs:788`](../frontend/src-tauri/src/api/api.rs#L788) | `_app: AppHandle<R>`<br>`state: tauri::State<'_, AppState>`<br>`provider: String`<br>`model: String`<br>`api_key: Option<String>`<br>`_auth_token: Option<String>` | `Result<serde_json::Value, String>` | `frontend/src/components/ParakeetModelManager.tsx`, `frontend/src/components/Sidebar/index.tsx`, `frontend/src/components/WhisperModelManager.tsx`, `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/api/api.rs:826](../frontend/src-tauri/src/api/api.rs#L826)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_get_live_timing_settings` | [`frontend/src-tauri/src/api/api.rs:826`](../frontend/src-tauri/src/api/api.rs#L826) | `_app: AppHandle<R>`<br>`state: tauri::State<'_, AppState>` | `Result<crate::database::models::LiveSegmentationConfig, String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/api/api.rs:837](../frontend/src-tauri/src/api/api.rs#L837)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_save_live_timing_settings` | [`frontend/src-tauri/src/api/api.rs:837`](../frontend/src-tauri/src/api/api.rs#L837) | `_app: AppHandle<R>`<br>`state: tauri::State<'_, AppState>`<br>`live_pause_ms: u32`<br>`live_max_segment_ms: u32`<br>`live_speaker_change_cut: bool` | `Result<crate::database::models::LiveSegmentationConfig, String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/api/api.rs:856](../frontend/src-tauri/src/api/api.rs#L856)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_get_transcript_api_key` | [`frontend/src-tauri/src/api/api.rs:856`](../frontend/src-tauri/src/api/api.rs#L856) | `_app: AppHandle<R>`<br>`state: tauri::State<'_, AppState>`<br>`provider: String`<br>`_auth_token: Option<String>` | `Result<String, String>` | `frontend/src/components/TranscriptSettings.tsx` |

#### [Source: frontend/src-tauri/src/api/api.rs:913](../frontend/src-tauri/src/api/api.rs#L913)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_delete_meeting` | [`frontend/src-tauri/src/api/api.rs:913`](../frontend/src-tauri/src/api/api.rs#L913) | `app: AppHandle<R>`<br>`state: tauri::State<'_, AppState>`<br>`meeting_id: String`<br>`auth_token: Option<String>` | `Result<serde_json::Value, String>` | `frontend/src/components/Sidebar/index.tsx`, `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/api/api.rs:952](../frontend/src-tauri/src/api/api.rs#L952)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_get_meeting` | [`frontend/src-tauri/src/api/api.rs:952`](../frontend/src-tauri/src/api/api.rs#L952) | `_app: AppHandle<R>`<br>`meeting_id: String`<br>`state: tauri::State<'_, AppState>`<br>`auth_token: Option<String>` | `Result<MeetingDetails, String>` | `frontend/src/services/api.ts`, `frontend/src/services/storageService.ts` |

#### [Source: frontend/src-tauri/src/api/api.rs:984](../frontend/src-tauri/src/api/api.rs#L984)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_get_meeting_metadata` | [`frontend/src-tauri/src/api/api.rs:984`](../frontend/src-tauri/src/api/api.rs#L984) | `_app: AppHandle<R>`<br>`meeting_id: String`<br>`state: tauri::State<'_, AppState>` | `Result<MeetingMetadata, String>` | `frontend/src/hooks/usePaginatedTranscripts.ts` |

### Audio capture, import, and storage

#### [Source: frontend/src-tauri/src/audio/ffmpeg.rs:574](../frontend/src-tauri/src/audio/ffmpeg.rs#L574)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `get_ffmpeg_status` | [`frontend/src-tauri/src/audio/ffmpeg.rs:574`](../frontend/src-tauri/src/audio/ffmpeg.rs#L574) | — | `FfmpegRuntimeStatus` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/audio/ffmpeg.rs:583](../frontend/src-tauri/src/audio/ffmpeg.rs#L583)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `recheck_ffmpeg_status` | [`frontend/src-tauri/src/audio/ffmpeg.rs:583`](../frontend/src-tauri/src/audio/ffmpeg.rs#L583) | `app: AppHandle`<br>`state: State<'_, FfmpegStatusState>` | `FfmpegRuntimeStatus` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/audio/ffmpeg.rs:596](../frontend/src-tauri/src/audio/ffmpeg.rs#L596)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `download_ffmpeg_tool` | [`frontend/src-tauri/src/audio/ffmpeg.rs:596`](../frontend/src-tauri/src/audio/ffmpeg.rs#L596) | `app: AppHandle`<br>`state: State<'_, FfmpegStatusState>` | `Result<FfmpegRuntimeStatus, String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/audio/ffmpeg.rs:735](../frontend/src-tauri/src/audio/ffmpeg.rs#L735)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `pause_ffmpeg_download` | [`frontend/src-tauri/src/audio/ffmpeg.rs:735`](../frontend/src-tauri/src/audio/ffmpeg.rs#L735) | — | `()` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/audio/ffmpeg.rs:740](../frontend/src-tauri/src/audio/ffmpeg.rs#L740)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `cancel_ffmpeg_download` | [`frontend/src-tauri/src/audio/ffmpeg.rs:740`](../frontend/src-tauri/src/audio/ffmpeg.rs#L740) | `app: AppHandle` | `()` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/audio/import.rs:1625](../frontend/src-tauri/src/audio/import.rs#L1625)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `import_start` | [`frontend/src-tauri/src/audio/import.rs:1625`](../frontend/src-tauri/src/audio/import.rs#L1625) | `app: AppHandle<R>`<br>`source_path: String`<br>`title: String`<br>`language: Option<String>`<br>`model: Option<String>`<br>`provider: Option<String>`<br>`auto_summarize: Option<bool>`<br>`template_id: Option<String>`<br>`summary_provider: Option<String>`<br>`summary_model: Option<String>` | `Result<String, String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/audio/import.rs:1749](../frontend/src-tauri/src/audio/import.rs#L1749)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `import_cancel` | [`frontend/src-tauri/src/audio/import.rs:1749`](../frontend/src-tauri/src/audio/import.rs#L1749) | — | `Result<(), String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/audio/import.rs:1789](../frontend/src-tauri/src/audio/import.rs#L1789)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `import_status` | [`frontend/src-tauri/src/audio/import.rs:1789`](../frontend/src-tauri/src/audio/import.rs#L1789) | — | `Result<Option<ImportProgressPayload>, String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/audio/import.rs:1801](../frontend/src-tauri/src/audio/import.rs#L1801)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `select_and_validate_audio_command` | [`frontend/src-tauri/src/audio/import.rs:1801`](../frontend/src-tauri/src/audio/import.rs#L1801) | `app: AppHandle<R>` | `Result<Option<AudioFileInfo>, String>` | `frontend/src/hooks/useImportAudio.ts`, `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/audio/import.rs:1841](../frontend/src-tauri/src/audio/import.rs#L1841)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `validate_audio_file_command` | [`frontend/src-tauri/src/audio/import.rs:1841`](../frontend/src-tauri/src/audio/import.rs#L1841) | — | `Result<AudioFileInfo, String>` | `frontend/src/hooks/useImportAudio.ts`, `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/audio/import.rs:1848](../frontend/src-tauri/src/audio/import.rs#L1848)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `start_import_audio_command` | [`frontend/src-tauri/src/audio/import.rs:1848`](../frontend/src-tauri/src/audio/import.rs#L1848) | `app: AppHandle<R>`<br>`source_path: String`<br>`title: String`<br>`language: Option<String>`<br>`model: Option<String>`<br>`provider: Option<String>` | `Result<ImportStarted, String>` | `frontend/src/hooks/useImportAudio.ts` |

#### [Source: frontend/src-tauri/src/audio/import.rs:1876](../frontend/src-tauri/src/audio/import.rs#L1876)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `cancel_import_command` | [`frontend/src-tauri/src/audio/import.rs:1876`](../frontend/src-tauri/src/audio/import.rs#L1876) | — | `Result<(), String>` | `frontend/src/hooks/useImportAudio.ts` |

#### [Source: frontend/src-tauri/src/audio/import.rs:1882](../frontend/src-tauri/src/audio/import.rs#L1882)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `is_import_in_progress_command` | [`frontend/src-tauri/src/audio/import.rs:1882`](../frontend/src-tauri/src/audio/import.rs#L1882) | — | `bool` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/audio/incremental_saver.rs:240](../frontend/src-tauri/src/audio/incremental_saver.rs#L240)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `recover_audio_from_checkpoints` | [`frontend/src-tauri/src/audio/incremental_saver.rs:240`](../frontend/src-tauri/src/audio/incremental_saver.rs#L240) | `meeting_folder: String` | `Result<AudioRecoveryStatus, String>` | `frontend/src/hooks/useTranscriptRecovery.ts` |

#### [Source: frontend/src-tauri/src/audio/incremental_saver.rs:375](../frontend/src-tauri/src/audio/incremental_saver.rs#L375)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `cleanup_checkpoints` | [`frontend/src-tauri/src/audio/incremental_saver.rs:375`](../frontend/src-tauri/src/audio/incremental_saver.rs#L375) | — | `Result<(), String>` | `frontend/src/hooks/useTranscriptRecovery.ts` |

#### [Source: frontend/src-tauri/src/audio/incremental_saver.rs:395](../frontend/src-tauri/src/audio/incremental_saver.rs#L395)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `has_audio_checkpoints` | [`frontend/src-tauri/src/audio/incremental_saver.rs:395`](../frontend/src-tauri/src/audio/incremental_saver.rs#L395) | — | `Result<bool, String>` | `frontend/src/hooks/useTranscriptRecovery.ts` |

#### [Source: frontend/src-tauri/src/audio/meeting_folders.rs:907](../frontend/src-tauri/src/audio/meeting_folders.rs#L907)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_scan_orphan_folders` | [`frontend/src-tauri/src/audio/meeting_folders.rs:907`](../frontend/src-tauri/src/audio/meeting_folders.rs#L907) | `app: AppHandle<R>`<br>`state: State<'_, AppState>` | `Result<Vec<OrphanFolderInfo>, String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/audio/meeting_folders.rs:916](../frontend/src-tauri/src/audio/meeting_folders.rs#L916)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_trash_orphan_folders` | [`frontend/src-tauri/src/audio/meeting_folders.rs:916`](../frontend/src-tauri/src/audio/meeting_folders.rs#L916) | `app: AppHandle<R>`<br>`state: State<'_, AppState>`<br>`folder_names: Vec<String>` | `Result<OrphanTrashResult, String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/audio/meeting_folders.rs:928](../frontend/src-tauri/src/audio/meeting_folders.rs#L928)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_import_orphan_folder` | [`frontend/src-tauri/src/audio/meeting_folders.rs:928`](../frontend/src-tauri/src/audio/meeting_folders.rs#L928) | `app: AppHandle<R>`<br>`state: State<'_, AppState>`<br>`folder_name: String` | `Result<serde_json::Value, String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/audio/meeting_folders.rs:940](../frontend/src-tauri/src/audio/meeting_folders.rs#L940)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_bulk_delete_meetings` | [`frontend/src-tauri/src/audio/meeting_folders.rs:940`](../frontend/src-tauri/src/audio/meeting_folders.rs#L940) | `app: AppHandle<R>`<br>`state: State<'_, AppState>`<br>`meeting_ids: Vec<String>` | `Result<BulkDeleteResult, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/audio/permissions.rs:144](../frontend/src-tauri/src/audio/permissions.rs#L144)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `trigger_system_audio_permission_command` | [`frontend/src-tauri/src/audio/permissions.rs:144`](../frontend/src-tauri/src/audio/permissions.rs#L144) | — | `Result<bool, String>` | `frontend/src/components/onboarding/steps/PermissionsStep.tsx` |

#### [Source: frontend/src-tauri/src/audio/permissions.rs:88](../frontend/src-tauri/src/audio/permissions.rs#L88)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `check_screen_recording_permission_command` | [`frontend/src-tauri/src/audio/permissions.rs:88`](../frontend/src-tauri/src/audio/permissions.rs#L88) | — | `bool` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/audio/permissions.rs:94](../frontend/src-tauri/src/audio/permissions.rs#L94)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `request_screen_recording_permission_command` | [`frontend/src-tauri/src/audio/permissions.rs:94`](../frontend/src-tauri/src/audio/permissions.rs#L94) | — | `Result<(), String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/audio/recording_commands.rs:1462](../frontend/src-tauri/src/audio/recording_commands.rs#L1462)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `pause_recording` | [`frontend/src-tauri/src/audio/recording_commands.rs:1462`](../frontend/src-tauri/src/audio/recording_commands.rs#L1462) | — | `Result<(), String>` | `frontend/src/components/RecordingControls.tsx`, `frontend/src/services/recordingService.ts`, `frontend/src/services/speech.ts` |

#### [Source: frontend/src-tauri/src/audio/recording_commands.rs:1496](../frontend/src-tauri/src/audio/recording_commands.rs#L1496)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `resume_recording` | [`frontend/src-tauri/src/audio/recording_commands.rs:1496`](../frontend/src-tauri/src/audio/recording_commands.rs#L1496) | — | `Result<(), String>` | `frontend/src/components/RecordingControls.tsx`, `frontend/src/services/recordingService.ts`, `frontend/src/services/speech.ts` |

#### [Source: frontend/src-tauri/src/audio/recording_commands.rs:1530](../frontend/src-tauri/src/audio/recording_commands.rs#L1530)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `is_recording_paused` | [`frontend/src-tauri/src/audio/recording_commands.rs:1530`](../frontend/src-tauri/src/audio/recording_commands.rs#L1530) | — | `bool` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/audio/recording_commands.rs:1541](../frontend/src-tauri/src/audio/recording_commands.rs#L1541)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `get_recording_state` | [`frontend/src-tauri/src/audio/recording_commands.rs:1541`](../frontend/src-tauri/src/audio/recording_commands.rs#L1541) | — | `serde_json::Value` | `frontend/src/services/recordingService.ts` |

#### [Source: frontend/src-tauri/src/audio/recording_commands.rs:1571](../frontend/src-tauri/src/audio/recording_commands.rs#L1571)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `get_meeting_folder_path` | [`frontend/src-tauri/src/audio/recording_commands.rs:1571`](../frontend/src-tauri/src/audio/recording_commands.rs#L1571) | — | `Result<Option<String>, String>` | `frontend/src/contexts/TranscriptContext.tsx`, `frontend/src/hooks/useTranscriptRecovery.ts` |

#### [Source: frontend/src-tauri/src/audio/recording_commands.rs:1582](../frontend/src-tauri/src/audio/recording_commands.rs#L1582)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `switch_audio_source` | [`frontend/src-tauri/src/audio/recording_commands.rs:1582`](../frontend/src-tauri/src/audio/recording_commands.rs#L1582) | `app: AppHandle<R>`<br>`mode: String` | `Result<String, String>` | `frontend/src/services/speech.ts` |

#### [Source: frontend/src-tauri/src/audio/recording_commands.rs:1800](../frontend/src-tauri/src/audio/recording_commands.rs#L1800)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `set_recording_filters` | [`frontend/src-tauri/src/audio/recording_commands.rs:1800`](../frontend/src-tauri/src/audio/recording_commands.rs#L1800) | `app: AppHandle<R>`<br>`noise_suppression: Option<bool>`<br>`echo_cancellation: Option<bool>`<br>`auto_gain_control: Option<bool>` | `Result<(), String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/audio/recording_commands.rs:1842](../frontend/src-tauri/src/audio/recording_commands.rs#L1842)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `get_recording_engine_status` | [`frontend/src-tauri/src/audio/recording_commands.rs:1842`](../frontend/src-tauri/src/audio/recording_commands.rs#L1842) | `app: AppHandle<R>` | `Result<RecordingEngineStatus, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/audio/recording_commands.rs:1890](../frontend/src-tauri/src/audio/recording_commands.rs#L1890)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `get_active_audio_source` | [`frontend/src-tauri/src/audio/recording_commands.rs:1890`](../frontend/src-tauri/src/audio/recording_commands.rs#L1890) | `_app: AppHandle<R>` | `Result<String, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/audio/recording_commands.rs:1905](../frontend/src-tauri/src/audio/recording_commands.rs#L1905)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `get_transcript_history` | [`frontend/src-tauri/src/audio/recording_commands.rs:1905`](../frontend/src-tauri/src/audio/recording_commands.rs#L1905) | — | `Result<Vec<crate::audio::recording_saver::TranscriptSegment>, String>` | `frontend/src/services/transcriptService.ts` |

#### [Source: frontend/src-tauri/src/audio/recording_commands.rs:1918](../frontend/src-tauri/src/audio/recording_commands.rs#L1918)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `get_recording_meeting_name` | [`frontend/src-tauri/src/audio/recording_commands.rs:1918`](../frontend/src-tauri/src/audio/recording_commands.rs#L1918) | — | `Result<Option<String>, String>` | `frontend/src/services/recordingService.ts` |

#### [Source: frontend/src-tauri/src/audio/recording_commands.rs:1935](../frontend/src-tauri/src/audio/recording_commands.rs#L1935)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `get_active_audio_output` | [`frontend/src-tauri/src/audio/recording_commands.rs:1935`](../frontend/src-tauri/src/audio/recording_commands.rs#L1935) | — | `Result<super::playback_monitor::AudioOutputInfo, String>` | `frontend/src/components/BluetoothPlaybackWarning.tsx` |

#### [Source: frontend/src-tauri/src/audio/recording_preferences.rs:478](../frontend/src-tauri/src/audio/recording_preferences.rs#L478)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `get_recording_preferences` | [`frontend/src-tauri/src/audio/recording_preferences.rs:478`](../frontend/src-tauri/src/audio/recording_preferences.rs#L478) | `app: AppHandle<R>` | `Result<RecordingPreferences, String>` | `frontend/src/components/RecordingSettings.tsx`, `frontend/src/components/screens/SettingsScreen.tsx`, `frontend/src/services/api.ts`, `frontend/src/services/configService.ts` |

#### [Source: frontend/src-tauri/src/audio/recording_preferences.rs:487](../frontend/src-tauri/src/audio/recording_preferences.rs#L487)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `set_recording_preferences` | [`frontend/src-tauri/src/audio/recording_preferences.rs:487`](../frontend/src-tauri/src/audio/recording_preferences.rs#L487) | `app: AppHandle<R>`<br>`preferences: RecordingPreferences` | `Result<(), String>` | `frontend/src/components/RecordingSettings.tsx`, `frontend/src/components/screens/SettingsScreen.tsx`, `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/audio/recording_preferences.rs:497](../frontend/src-tauri/src/audio/recording_preferences.rs#L497)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `get_default_recordings_folder_path` | [`frontend/src-tauri/src/audio/recording_preferences.rs:497`](../frontend/src-tauri/src/audio/recording_preferences.rs#L497) | — | `Result<String, String>` | `frontend/src/components/RecordingSettings.tsx`, `frontend/src/components/screens/SettingsScreen.tsx`, `frontend/src/contexts/ConfigContext.tsx`, `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/audio/recording_preferences.rs:503](../frontend/src-tauri/src/audio/recording_preferences.rs#L503)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `open_recordings_folder` | [`frontend/src-tauri/src/audio/recording_preferences.rs:503`](../frontend/src-tauri/src/audio/recording_preferences.rs#L503) | — | `Result<(), String>` | `frontend/src/components/PreferenceSettings.tsx`, `frontend/src/components/RecordingSettings.tsx`, `frontend/src/components/screens/SettingsScreen.tsx`, `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/audio/recording_preferences.rs:543](../frontend/src-tauri/src/audio/recording_preferences.rs#L543)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `select_recording_folder` | [`frontend/src-tauri/src/audio/recording_preferences.rs:543`](../frontend/src-tauri/src/audio/recording_preferences.rs#L543) | `_app: AppHandle<R>` | `Result<Option<String>, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/audio/recording_preferences.rs:557](../frontend/src-tauri/src/audio/recording_preferences.rs#L557)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `get_available_audio_backends` | [`frontend/src-tauri/src/audio/recording_preferences.rs:557`](../frontend/src-tauri/src/audio/recording_preferences.rs#L557) | — | `Result<Vec<String>, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/audio/recording_preferences.rs:573](../frontend/src-tauri/src/audio/recording_preferences.rs#L573)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `get_current_audio_backend` | [`frontend/src-tauri/src/audio/recording_preferences.rs:573`](../frontend/src-tauri/src/audio/recording_preferences.rs#L573) | — | `Result<String, String>` | `frontend/src/components/AudioBackendSelector.tsx`, `frontend/src/components/screens/SettingsScreen.tsx` |

#### [Source: frontend/src-tauri/src/audio/recording_preferences.rs:588](../frontend/src-tauri/src/audio/recording_preferences.rs#L588)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `set_audio_backend` | [`frontend/src-tauri/src/audio/recording_preferences.rs:588`](../frontend/src-tauri/src/audio/recording_preferences.rs#L588) | `app: AppHandle<R>` | `Result<(), String>` | `frontend/src/components/AudioBackendSelector.tsx`, `frontend/src/components/screens/SettingsScreen.tsx`, `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/audio/recording_preferences.rs:647](../frontend/src-tauri/src/audio/recording_preferences.rs#L647)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `get_audio_backend_status` | [`frontend/src-tauri/src/audio/recording_preferences.rs:647`](../frontend/src-tauri/src/audio/recording_preferences.rs#L647) | — | `Result<Vec<AudioBackendStatus>, String>` | `frontend/src/components/screens/SettingsScreen.tsx` |

#### [Source: frontend/src-tauri/src/audio/recording_preferences.rs:711](../frontend/src-tauri/src/audio/recording_preferences.rs#L711)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `get_audio_backend_info` | [`frontend/src-tauri/src/audio/recording_preferences.rs:711`](../frontend/src-tauri/src/audio/recording_preferences.rs#L711) | — | `Result<Vec<BackendInfo>, String>` | `frontend/src/components/AudioBackendSelector.tsx` |

#### [Source: frontend/src-tauri/src/audio/retranscription.rs:781](../frontend/src-tauri/src/audio/retranscription.rs#L781)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `start_retranscription_command` | [`frontend/src-tauri/src/audio/retranscription.rs:781`](../frontend/src-tauri/src/audio/retranscription.rs#L781) | `app: AppHandle<R>`<br>`meeting_id: String`<br>`meeting_folder_path: String`<br>`language: Option<String>`<br>`model: Option<String>`<br>`provider: Option<String>` | `Result<RetranscriptionStarted, String>` | `frontend/src/components/MeetingDetails/RetranscribeDialog.tsx` |

#### [Source: frontend/src-tauri/src/audio/retranscription.rs:824](../frontend/src-tauri/src/audio/retranscription.rs#L824)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `cancel_retranscription_command` | [`frontend/src-tauri/src/audio/retranscription.rs:824`](../frontend/src-tauri/src/audio/retranscription.rs#L824) | — | `Result<(), String>` | `frontend/src/components/MeetingDetails/RetranscribeDialog.tsx` |

#### [Source: frontend/src-tauri/src/audio/retranscription.rs:833](../frontend/src-tauri/src/audio/retranscription.rs#L833)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `is_retranscription_in_progress_command` | [`frontend/src-tauri/src/audio/retranscription.rs:833`](../frontend/src-tauri/src/audio/retranscription.rs#L833) | — | `bool` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/audio/storage.rs:1044](../frontend/src-tauri/src/audio/storage.rs#L1044)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `open_url` | [`frontend/src-tauri/src/audio/storage.rs:1044`](../frontend/src-tauri/src/audio/storage.rs#L1044) | — | `Result<(), String>` | `frontend/src/components/modals/FollowUpEmailModal.tsx` |

#### [Source: frontend/src-tauri/src/audio/storage.rs:885](../frontend/src-tauri/src/audio/storage.rs#L885)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_scan_storage` | [`frontend/src-tauri/src/audio/storage.rs:885`](../frontend/src-tauri/src/audio/storage.rs#L885) | `path: String`<br>`category: Option<String>` | `Result<StorageScanResult, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/audio/storage.rs:903](../frontend/src-tauri/src/audio/storage.rs#L903)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_invalidate_storage_cache` | [`frontend/src-tauri/src/audio/storage.rs:903`](../frontend/src-tauri/src/audio/storage.rs#L903) | — | `Result<(), String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/audio/storage.rs:911](../frontend/src-tauri/src/audio/storage.rs#L911)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_get_storage_stats` | [`frontend/src-tauri/src/audio/storage.rs:911`](../frontend/src-tauri/src/audio/storage.rs#L911) | `app: AppHandle<R>`<br>`force: Option<bool>` | `Result<StorageStatsResponse, String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/audio/storage.rs:980](../frontend/src-tauri/src/audio/storage.rs#L980)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `open_mailto` | [`frontend/src-tauri/src/audio/storage.rs:980`](../frontend/src-tauri/src/audio/storage.rs#L980) | — | `Result<(), String>` | `frontend/src/components/modals/FollowUpEmailModal.tsx` |

#### [Source: frontend/src-tauri/src/audio/system_audio_commands.rs:14](../frontend/src-tauri/src/audio/system_audio_commands.rs#L14)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `start_system_audio_capture_command` | [`frontend/src-tauri/src/audio/system_audio_commands.rs:14`](../frontend/src-tauri/src/audio/system_audio_commands.rs#L14) | — | `Result<String, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/audio/system_audio_commands.rs:26](../frontend/src-tauri/src/audio/system_audio_commands.rs#L26)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `list_system_audio_devices_command` | [`frontend/src-tauri/src/audio/system_audio_commands.rs:26`](../frontend/src-tauri/src/audio/system_audio_commands.rs#L26) | — | `Result<Vec<String>, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/audio/system_audio_commands.rs:33](../frontend/src-tauri/src/audio/system_audio_commands.rs#L33)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `check_system_audio_permissions_command` | [`frontend/src-tauri/src/audio/system_audio_commands.rs:33`](../frontend/src-tauri/src/audio/system_audio_commands.rs#L33) | — | `bool` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/audio/system_audio_commands.rs:39](../frontend/src-tauri/src/audio/system_audio_commands.rs#L39)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `start_system_audio_monitoring` | [`frontend/src-tauri/src/audio/system_audio_commands.rs:39`](../frontend/src-tauri/src/audio/system_audio_commands.rs#L39) | `app_handle: AppHandle` | `Result<(), String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/audio/system_audio_commands.rs:76](../frontend/src-tauri/src/audio/system_audio_commands.rs#L76)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `stop_system_audio_monitoring` | [`frontend/src-tauri/src/audio/system_audio_commands.rs:76`](../frontend/src-tauri/src/audio/system_audio_commands.rs#L76) | — | `Result<(), String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/audio/system_audio_commands.rs:92](../frontend/src-tauri/src/audio/system_audio_commands.rs#L92)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `get_system_audio_monitoring_status` | [`frontend/src-tauri/src/audio/system_audio_commands.rs:92`](../frontend/src-tauri/src/audio/system_audio_commands.rs#L92) | — | `Result<bool, String>` | No literal frontend caller located |

### Calendar integration

#### [Source: frontend/src-tauri/src/calendar/commands.rs:185](../frontend/src-tauri/src/calendar/commands.rs#L185)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `calendar_get_providers_config` | [`frontend/src-tauri/src/calendar/commands.rs:185`](../frontend/src-tauri/src/calendar/commands.rs#L185) | — | `Result<CalendarProvidersConfig, String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/calendar/commands.rs:195](../frontend/src-tauri/src/calendar/commands.rs#L195)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `calendar_start_sign_in` | [`frontend/src-tauri/src/calendar/commands.rs:195`](../frontend/src-tauri/src/calendar/commands.rs#L195) | `provider: String`<br>`app: AppHandle`<br>`state: State<'_, CalendarState>` | `Result<CalendarSignInResult, String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/calendar/commands.rs:394](../frontend/src-tauri/src/calendar/commands.rs#L394)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `calendar_cancel_sign_in` | [`frontend/src-tauri/src/calendar/commands.rs:394`](../frontend/src-tauri/src/calendar/commands.rs#L394) | — | `Result<bool, String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/calendar/commands.rs:406](../frontend/src-tauri/src/calendar/commands.rs#L406)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `calendar_list_accounts` | [`frontend/src-tauri/src/calendar/commands.rs:406`](../frontend/src-tauri/src/calendar/commands.rs#L406) | — | `Result<Vec<CalendarAccount>, String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/calendar/commands.rs:457](../frontend/src-tauri/src/calendar/commands.rs#L457)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `calendar_retry_keychain_access` | [`frontend/src-tauri/src/calendar/commands.rs:457`](../frontend/src-tauri/src/calendar/commands.rs#L457) | `provider: String`<br>`account_id: String`<br>`app: AppHandle` | `Result<CalendarAccount, String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/calendar/commands.rs:486](../frontend/src-tauri/src/calendar/commands.rs#L486)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `calendar_get_use_keychain` | [`frontend/src-tauri/src/calendar/commands.rs:486`](../frontend/src-tauri/src/calendar/commands.rs#L486) | — | `Result<bool, String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/calendar/commands.rs:491](../frontend/src-tauri/src/calendar/commands.rs#L491)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `calendar_set_use_keychain` | [`frontend/src-tauri/src/calendar/commands.rs:491`](../frontend/src-tauri/src/calendar/commands.rs#L491) | — | `Result<bool, String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/calendar/commands.rs:497](../frontend/src-tauri/src/calendar/commands.rs#L497)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `calendar_sign_out` | [`frontend/src-tauri/src/calendar/commands.rs:497`](../frontend/src-tauri/src/calendar/commands.rs#L497) | `account_id: String`<br>`app: AppHandle`<br>`state: State<'_, CalendarState>` | `Result<bool, String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/calendar/commands.rs:535](../frontend/src-tauri/src/calendar/commands.rs#L535)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `calendar_clear_cached_events` | [`frontend/src-tauri/src/calendar/commands.rs:535`](../frontend/src-tauri/src/calendar/commands.rs#L535) | — | `Result<u64, String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/calendar/commands.rs:547](../frontend/src-tauri/src/calendar/commands.rs#L547)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `calendar_sign_out_all` | [`frontend/src-tauri/src/calendar/commands.rs:547`](../frontend/src-tauri/src/calendar/commands.rs#L547) | `app: AppHandle`<br>`state: State<'_, CalendarState>` | `Result<bool, String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/calendar/commands.rs:575](../frontend/src-tauri/src/calendar/commands.rs#L575)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `calendar_reauthenticate` | [`frontend/src-tauri/src/calendar/commands.rs:575`](../frontend/src-tauri/src/calendar/commands.rs#L575) | `account_id: String`<br>`app: AppHandle`<br>`state: State<'_, CalendarState>` | `Result<CalendarSignInResult, String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/calendar/commands.rs:669](../frontend/src-tauri/src/calendar/commands.rs#L669)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `calendar_proactive_refresh` | [`frontend/src-tauri/src/calendar/commands.rs:669`](../frontend/src-tauri/src/calendar/commands.rs#L669) | `app: AppHandle`<br>`state: State<'_, CalendarState>` | `Result<(), String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/calendar/commands.rs:700](../frontend/src-tauri/src/calendar/commands.rs#L700)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `calendar_fetch_events` | [`frontend/src-tauri/src/calendar/commands.rs:700`](../frontend/src-tauri/src/calendar/commands.rs#L700) | `date_from: String`<br>`date_to: String`<br>`account_ids: Option<Vec<String>>`<br>`app: AppHandle`<br>`state: State<'_, CalendarState>` | `Result<Vec<CalendarEvent>, String>` | `frontend/src/services/api.ts` |

### Console Utils

#### [Source: frontend/src-tauri/src/console_utils/console_utils.rs:105](../frontend/src-tauri/src/console_utils/console_utils.rs#L105)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `toggle_console` | [`frontend/src-tauri/src/console_utils/console_utils.rs:105`](../frontend/src-tauri/src/console_utils/console_utils.rs#L105) | — | `Result<String, String>` | `frontend/src/components/ConsoleToggle.tsx` |

#### [Source: frontend/src-tauri/src/console_utils/console_utils.rs:22](../frontend/src-tauri/src/console_utils/console_utils.rs#L22)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `show_console` | [`frontend/src-tauri/src/console_utils/console_utils.rs:22`](../frontend/src-tauri/src/console_utils/console_utils.rs#L22) | — | `Result<String, String>` | `frontend/src/components/ConsoleToggle.tsx` |

#### [Source: frontend/src-tauri/src/console_utils/console_utils.rs:64](../frontend/src-tauri/src/console_utils/console_utils.rs#L64)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `hide_console` | [`frontend/src-tauri/src/console_utils/console_utils.rs:64`](../frontend/src-tauri/src/console_utils/console_utils.rs#L64) | — | `Result<String, String>` | `frontend/src/components/ConsoleToggle.tsx` |

### Database and persistence

#### [Source: frontend/src-tauri/src/database/commands.rs:109](../frontend/src-tauri/src/database/commands.rs#L109)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `check_homebrew_database` | [`frontend/src-tauri/src/database/commands.rs:109`](../frontend/src-tauri/src/database/commands.rs#L109) | — | `Result<Option<DatabaseCheckResult>, String>` | `frontend/src/components/DatabaseImport/HomebrewDatabaseDetector.tsx`, `frontend/src/contexts/OnboardingContext.tsx` |

#### [Source: frontend/src-tauri/src/database/commands.rs:146](../frontend/src-tauri/src/database/commands.rs#L146)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `import_and_initialize_database` | [`frontend/src-tauri/src/database/commands.rs:146`](../frontend/src-tauri/src/database/commands.rs#L146) | `app: AppHandle`<br>`legacy_db_path: String` | `Result<(), String>` | `frontend/src/components/DatabaseImport/HomebrewDatabaseDetector.tsx`, `frontend/src/components/DatabaseImport/LegacyDatabaseImport.tsx`, `frontend/src/contexts/OnboardingContext.tsx` |

#### [Source: frontend/src-tauri/src/database/commands.rs:177](../frontend/src-tauri/src/database/commands.rs#L177)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `initialize_fresh_database` | [`frontend/src-tauri/src/database/commands.rs:177`](../frontend/src-tauri/src/database/commands.rs#L177) | — | `Result<(), String>` | `frontend/src/components/DatabaseImport/LegacyDatabaseImport.tsx`, `frontend/src/contexts/OnboardingContext.tsx` |

#### [Source: frontend/src-tauri/src/database/commands.rs:17](../frontend/src-tauri/src/database/commands.rs#L17)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `check_first_launch` | [`frontend/src-tauri/src/database/commands.rs:17`](../frontend/src-tauri/src/database/commands.rs#L17) | — | `Result<bool, String>` | `frontend/src/contexts/OnboardingContext.tsx` |

#### [Source: frontend/src-tauri/src/database/commands.rs:227](../frontend/src-tauri/src/database/commands.rs#L227)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `get_database_directory` | [`frontend/src-tauri/src/database/commands.rs:227`](../frontend/src-tauri/src/database/commands.rs#L227) | — | `Result<String, String>` | `frontend/src/contexts/ConfigContext.tsx`, `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/database/commands.rs:238](../frontend/src-tauri/src/database/commands.rs#L238)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `open_database_folder` | [`frontend/src-tauri/src/database/commands.rs:238`](../frontend/src-tauri/src/database/commands.rs#L238) | — | `Result<(), String>` | `frontend/src/components/PreferenceSettings.tsx`, `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/database/commands.rs:25](../frontend/src-tauri/src/database/commands.rs#L25)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `select_legacy_database_path` | [`frontend/src-tauri/src/database/commands.rs:25`](../frontend/src-tauri/src/database/commands.rs#L25) | — | `Result<Option<String>, String>` | `frontend/src/components/DatabaseImport/LegacyDatabaseImport.tsx` |

#### [Source: frontend/src-tauri/src/database/commands.rs:48](../frontend/src-tauri/src/database/commands.rs#L48)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `detect_legacy_database` | [`frontend/src-tauri/src/database/commands.rs:48`](../frontend/src-tauri/src/database/commands.rs#L48) | — | `Result<Option<String>, String>` | `frontend/src/components/DatabaseImport/LegacyDatabaseImport.tsx` |

#### [Source: frontend/src-tauri/src/database/commands.rs:87](../frontend/src-tauri/src/database/commands.rs#L87)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `check_default_legacy_database` | [`frontend/src-tauri/src/database/commands.rs:87`](../frontend/src-tauri/src/database/commands.rs#L87) | — | `Result<Option<String>, String>` | `frontend/src/contexts/OnboardingContext.tsx` |

### Doodle.Rs

#### [Source: frontend/src-tauri/src/doodle.rs:144](../frontend/src-tauri/src/doodle.rs#L144)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `doodle_sync` | [`frontend/src-tauri/src/doodle.rs:144`](../frontend/src-tauri/src/doodle.rs#L144) | — | `Result<Option<String>, String>` | `frontend/src/components/Sidebar/SidebarProvider.tsx` |

### Groq

#### [Source: frontend/src-tauri/src/groq/groq.rs:72](../frontend/src-tauri/src/groq/groq.rs#L72)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `get_groq_models` | [`frontend/src-tauri/src/groq/groq.rs:72`](../frontend/src-tauri/src/groq/groq.rs#L72) | — | `Result<Vec<GroqModel>, String>` | `frontend/src/components/ModelSettingsModal.tsx` |

### AI interpreter

#### [Source: frontend/src-tauri/src/interpreter/commands.rs:190](../frontend/src-tauri/src/interpreter/commands.rs#L190)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `interpreter_test_output_device` | [`frontend/src-tauri/src/interpreter/commands.rs:190`](../frontend/src-tauri/src/interpreter/commands.rs#L190) | `output_device_id: Option<String>` | `Result<AudioDeviceTestResult, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/interpreter/commands.rs:230](../frontend/src-tauri/src/interpreter/commands.rs#L230)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `interpreter_test_translated_audio` | [`frontend/src-tauri/src/interpreter/commands.rs:230`](../frontend/src-tauri/src/interpreter/commands.rs#L230) | `language: String`<br>`voice: Option<String>`<br>`output_device_id: Option<String>`<br>`speed: Option<f32>`<br>`pitch: Option<f32>` | `Result<AudioDeviceTestResult, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/interpreter/commands.rs:302](../frontend/src-tauri/src/interpreter/commands.rs#L302)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `interpreter_open_voice_install_settings` | [`frontend/src-tauri/src/interpreter/commands.rs:302`](../frontend/src-tauri/src/interpreter/commands.rs#L302) | — | `Result<(), String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/interpreter/commands.rs:318](../frontend/src-tauri/src/interpreter/commands.rs#L318)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `interpreter_validate_config` | [`frontend/src-tauri/src/interpreter/commands.rs:318`](../frontend/src-tauri/src/interpreter/commands.rs#L318) | `app: AppHandle<R>`<br>`config: InterpreterConfig` | `Result<ValidationCheckResult, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/interpreter/commands.rs:326](../frontend/src-tauri/src/interpreter/commands.rs#L326)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `interpreter_get_settings` | [`frontend/src-tauri/src/interpreter/commands.rs:326`](../frontend/src-tauri/src/interpreter/commands.rs#L326) | `state: State<'_, AppState>` | `Result<InterpreterConfig, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/interpreter/commands.rs:33](../frontend/src-tauri/src/interpreter/commands.rs#L33)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `interpreter_get_supported_languages` | [`frontend/src-tauri/src/interpreter/commands.rs:33`](../frontend/src-tauri/src/interpreter/commands.rs#L33) | — | `Vec<LanguageCapability>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/interpreter/commands.rs:354](../frontend/src-tauri/src/interpreter/commands.rs#L354)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `interpreter_save_settings` | [`frontend/src-tauri/src/interpreter/commands.rs:354`](../frontend/src-tauri/src/interpreter/commands.rs#L354) | `state: State<'_, AppState>`<br>`config: InterpreterConfig` | `Result<(), String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/interpreter/commands.rs:374](../frontend/src-tauri/src/interpreter/commands.rs#L374)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `interpreter_reset_settings` | [`frontend/src-tauri/src/interpreter/commands.rs:374`](../frontend/src-tauri/src/interpreter/commands.rs#L374) | `state: State<'_, AppState>` | `Result<InterpreterConfig, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/interpreter/commands.rs:38](../frontend/src-tauri/src/interpreter/commands.rs#L38)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `interpreter_get_model_status` | [`frontend/src-tauri/src/interpreter/commands.rs:38`](../frontend/src-tauri/src/interpreter/commands.rs#L38) | — | `TranscriptionModelCapability` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/interpreter/commands.rs:392](../frontend/src-tauri/src/interpreter/commands.rs#L392)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `interpreter_start_session` | [`frontend/src-tauri/src/interpreter/commands.rs:392`](../frontend/src-tauri/src/interpreter/commands.rs#L392) | `app: AppHandle<R>`<br>`meeting_id: Option<String>`<br>`config: InterpreterConfig` | `Result<String, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/interpreter/commands.rs:412](../frontend/src-tauri/src/interpreter/commands.rs#L412)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `interpreter_stop_session` | [`frontend/src-tauri/src/interpreter/commands.rs:412`](../frontend/src-tauri/src/interpreter/commands.rs#L412) | — | `Result<(), String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/interpreter/commands.rs:417](../frontend/src-tauri/src/interpreter/commands.rs#L417)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `interpreter_pause_translation` | [`frontend/src-tauri/src/interpreter/commands.rs:417`](../frontend/src-tauri/src/interpreter/commands.rs#L417) | — | `Result<(), String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/interpreter/commands.rs:422](../frontend/src-tauri/src/interpreter/commands.rs#L422)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `interpreter_resume_translation` | [`frontend/src-tauri/src/interpreter/commands.rs:422`](../frontend/src-tauri/src/interpreter/commands.rs#L422) | — | `Result<(), String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/interpreter/commands.rs:427](../frontend/src-tauri/src/interpreter/commands.rs#L427)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `interpreter_set_direction` | [`frontend/src-tauri/src/interpreter/commands.rs:427`](../frontend/src-tauri/src/interpreter/commands.rs#L427) | — | `Result<(), String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/interpreter/commands.rs:432](../frontend/src-tauri/src/interpreter/commands.rs#L432)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `interpreter_list_output_devices` | [`frontend/src-tauri/src/interpreter/commands.rs:432`](../frontend/src-tauri/src/interpreter/commands.rs#L432) | — | `Vec<String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/interpreter/commands.rs:43](../frontend/src-tauri/src/interpreter/commands.rs#L43)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `interpreter_check_language_support` | [`frontend/src-tauri/src/interpreter/commands.rs:43`](../frontend/src-tauri/src/interpreter/commands.rs#L43) | `my_language: String`<br>`participant_language: String` | `ModelCompatibilityResult` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/interpreter/commands.rs:441](../frontend/src-tauri/src/interpreter/commands.rs#L441)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `interpreter_list_tts_voices` | [`frontend/src-tauri/src/interpreter/commands.rs:441`](../frontend/src-tauri/src/interpreter/commands.rs#L441) | — | `Vec<String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/interpreter/commands.rs:446](../frontend/src-tauri/src/interpreter/commands.rs#L446)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `interpreter_detect_virtual_mics` | [`frontend/src-tauri/src/interpreter/commands.rs:446`](../frontend/src-tauri/src/interpreter/commands.rs#L446) | — | `VirtualMicInfo` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/interpreter/commands.rs:451](../frontend/src-tauri/src/interpreter/commands.rs#L451)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `interpreter_run_virtual_mic_test` | [`frontend/src-tauri/src/interpreter/commands.rs:451`](../frontend/src-tauri/src/interpreter/commands.rs#L451) | `virtual_mic_device_id: Option<String>`<br>`language: Option<String>`<br>`voice: Option<String>` | `Result<VirtualMicTestResult, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/interpreter/commands.rs:460](../frontend/src-tauri/src/interpreter/commands.rs#L460)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `interpreter_set_mute` | [`frontend/src-tauri/src/interpreter/commands.rs:460`](../frontend/src-tauri/src/interpreter/commands.rs#L460) | `incoming: Option<bool>` | `Result<(), String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/interpreter/commands.rs:465](../frontend/src-tauri/src/interpreter/commands.rs#L465)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `interpreter_update_gains` | [`frontend/src-tauri/src/interpreter/commands.rs:465`](../frontend/src-tauri/src/interpreter/commands.rs#L465) | `incoming_original: f32`<br>`incoming_translated: f32`<br>`master: f32`<br>`ducking: bool`<br>`outgoing_original: Option<f32>`<br>`outgoing_translated: Option<f32>` | `Result<(), String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/interpreter/commands.rs:484](../frontend/src-tauri/src/interpreter/commands.rs#L484)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `interpreter_get_diagnostics` | [`frontend/src-tauri/src/interpreter/commands.rs:484`](../frontend/src-tauri/src/interpreter/commands.rs#L484) | — | `InterpreterDiagnostics` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/interpreter/commands.rs:489](../frontend/src-tauri/src/interpreter/commands.rs#L489)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `interpreter_attach_meeting` | [`frontend/src-tauri/src/interpreter/commands.rs:489`](../frontend/src-tauri/src/interpreter/commands.rs#L489) | `state: State<'_, AppState>`<br>`session_id: String`<br>`meeting_id: String` | `Result<(), String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/interpreter/commands.rs:51](../frontend/src-tauri/src/interpreter/commands.rs#L51)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `interpreter_download_parakeet_model` | [`frontend/src-tauri/src/interpreter/commands.rs:51`](../frontend/src-tauri/src/interpreter/commands.rs#L51) | `app: AppHandle<R>` | `Result<(), String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/interpreter/commands.rs:522](../frontend/src-tauri/src/interpreter/commands.rs#L522)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `interpreter_get_session_segments` | [`frontend/src-tauri/src/interpreter/commands.rs:522`](../frontend/src-tauri/src/interpreter/commands.rs#L522) | `state: State<'_, AppState>`<br>`meeting_id: String` | `Result<Vec<InterpreterTranscriptSegment>, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/interpreter/commands.rs:58](../frontend/src-tauri/src/interpreter/commands.rs#L58)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `interpreter_cancel_parakeet_download` | [`frontend/src-tauri/src/interpreter/commands.rs:58`](../frontend/src-tauri/src/interpreter/commands.rs#L58) | `app: AppHandle<R>` | `Result<(), String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/interpreter/commands.rs:65](../frontend/src-tauri/src/interpreter/commands.rs#L65)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `interpreter_get_parakeet_download_status` | [`frontend/src-tauri/src/interpreter/commands.rs:65`](../frontend/src-tauri/src/interpreter/commands.rs#L65) | — | `InterpreterModelDownloadStatus` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/interpreter/commands.rs:70](../frontend/src-tauri/src/interpreter/commands.rs#L70)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `interpreter_get_default_ai_status` | [`frontend/src-tauri/src/interpreter/commands.rs:70`](../frontend/src-tauri/src/interpreter/commands.rs#L70) | `app: AppHandle<R>` | `InterpreterDefaultAiStatus` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/interpreter/commands.rs:77](../frontend/src-tauri/src/interpreter/commands.rs#L77)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `interpreter_classify_output_device` | [`frontend/src-tauri/src/interpreter/commands.rs:77`](../frontend/src-tauri/src/interpreter/commands.rs#L77) | — | `DeviceClassification` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/interpreter/commands.rs:82](../frontend/src-tauri/src/interpreter/commands.rs#L82)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `interpreter_test_microphone` | [`frontend/src-tauri/src/interpreter/commands.rs:82`](../frontend/src-tauri/src/interpreter/commands.rs#L82) | `mic_device_id: Option<String>` | `Result<AudioDeviceTestResult, String>` | No literal frontend caller located |

### Application bootstrap

#### [Source: frontend/src-tauri/src/lib.rs:275](../frontend/src-tauri/src/lib.rs#L275)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `start_recording` | [`frontend/src-tauri/src/lib.rs:275`](../frontend/src-tauri/src/lib.rs#L275) | `app: AppHandle<R>`<br>`mic_device_name: Option<String>`<br>`system_device_name: Option<String>`<br>`meeting_name: Option<String>`<br>`capture_mode: Option<String>` | `Result<(), String>` | `frontend/src/services/recordingService.ts`, `frontend/src/services/speech.ts` |

#### [Source: frontend/src-tauri/src/lib.rs:338](../frontend/src-tauri/src/lib.rs#L338)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `stop_recording` | [`frontend/src-tauri/src/lib.rs:338`](../frontend/src-tauri/src/lib.rs#L338) | `app: AppHandle<R>` | `Result<audio::recording_commands::StopOutcome, String>` | `frontend/src/components/RecordingControls.tsx`, `frontend/src/services/recordingService.ts`, `frontend/src/services/speech.ts` |

#### [Source: frontend/src-tauri/src/lib.rs:397](../frontend/src-tauri/src/lib.rs#L397)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `is_recording` | [`frontend/src-tauri/src/lib.rs:397`](../frontend/src-tauri/src/lib.rs#L397) | — | `bool` | `frontend/src/components/RecordingControls.tsx`, `frontend/src/services/recordingService.ts` |

#### [Source: frontend/src-tauri/src/lib.rs:402](../frontend/src-tauri/src/lib.rs#L402)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `get_transcription_status` | [`frontend/src-tauri/src/lib.rs:402`](../frontend/src-tauri/src/lib.rs#L402) | — | `TranscriptionStatus` | `frontend/src/services/transcriptService.ts` |

#### [Source: frontend/src-tauri/src/lib.rs:411](../frontend/src-tauri/src/lib.rs#L411)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `read_audio_file` | [`frontend/src-tauri/src/lib.rs:411`](../frontend/src-tauri/src/lib.rs#L411) | — | `Result<Vec<u8>, String>` | `frontend/src/hooks/useAudioPlayer.ts` |

### Application reset

#### [Source: frontend/src-tauri/src/reset.rs:279](../frontend/src-tauri/src/reset.rs#L279)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `reset_application_data` | [`frontend/src-tauri/src/reset.rs:279`](../frontend/src-tauri/src/reset.rs#L279) | `app: AppHandle<R>`<br>`state: State<'_, AppState>`<br>`delete_recordings: Option<bool>` | `Result<ResetAppReport, String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/reset.rs:327](../frontend/src-tauri/src/reset.rs#L327)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `relaunch_application` | [`frontend/src-tauri/src/reset.rs:327`](../frontend/src-tauri/src/reset.rs#L327) | `app: AppHandle<R>` | `()` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/lib.rs:419](../frontend/src-tauri/src/lib.rs#L419)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `save_transcript` | [`frontend/src-tauri/src/lib.rs:419`](../frontend/src-tauri/src/lib.rs#L419) | `file_path: String` | `Result<(), String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/lib.rs:439](../frontend/src-tauri/src/lib.rs#L439)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `save_file_to_downloads` | [`frontend/src-tauri/src/lib.rs:439`](../frontend/src-tauri/src/lib.rs#L439) | `filename: String`<br>`content: Option<String>`<br>`bytes: Option<Vec<u8>>` | `Result<String, String>` | `frontend/src/services/export.ts` |

#### [Source: frontend/src-tauri/src/lib.rs:513](../frontend/src-tauri/src/lib.rs#L513)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `start_audio_level_monitoring` | [`frontend/src-tauri/src/lib.rs:513`](../frontend/src-tauri/src/lib.rs#L513) | `app: AppHandle<R>`<br>`device_names: Vec<String>` | `Result<(), String>` | `frontend/src/components/DeviceSelection.tsx` |

#### [Source: frontend/src-tauri/src/lib.rs:528](../frontend/src-tauri/src/lib.rs#L528)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `stop_audio_level_monitoring` | [`frontend/src-tauri/src/lib.rs:528`](../frontend/src-tauri/src/lib.rs#L528) | — | `Result<(), String>` | `frontend/src/components/DeviceSelection.tsx` |

#### [Source: frontend/src-tauri/src/lib.rs:537](../frontend/src-tauri/src/lib.rs#L537)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `is_audio_level_monitoring` | [`frontend/src-tauri/src/lib.rs:537`](../frontend/src-tauri/src/lib.rs#L537) | — | `bool` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/lib.rs:546](../frontend/src-tauri/src/lib.rs#L546)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `get_audio_devices` | [`frontend/src-tauri/src/lib.rs:546`](../frontend/src-tauri/src/lib.rs#L546) | — | `Result<Vec<AudioDevice>, String>` | `frontend/src/components/screens/SettingsScreen.tsx`, `frontend/src/hooks/usePermissionCheck.ts`, `frontend/src/lib/audioDevices.ts` |

#### [Source: frontend/src-tauri/src/lib.rs:553](../frontend/src-tauri/src/lib.rs#L553)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `trigger_microphone_permission` | [`frontend/src-tauri/src/lib.rs:553`](../frontend/src-tauri/src/lib.rs#L553) | — | `Result<bool, String>` | `frontend/src/components/onboarding/steps/PermissionsStep.tsx` |

#### [Source: frontend/src-tauri/src/lib.rs:559](../frontend/src-tauri/src/lib.rs#L559)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `start_recording_with_devices` | [`frontend/src-tauri/src/lib.rs:559`](../frontend/src-tauri/src/lib.rs#L559) | `app: AppHandle<R>`<br>`mic_device_name: Option<String>`<br>`system_device_name: Option<String>`<br>`capture_mode: Option<String>` | `Result<(), String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/lib.rs:569](../frontend/src-tauri/src/lib.rs#L569)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `start_recording_with_devices_and_meeting` | [`frontend/src-tauri/src/lib.rs:569`](../frontend/src-tauri/src/lib.rs#L569) | `app: AppHandle<R>`<br>`mic_device_name: Option<String>`<br>`system_device_name: Option<String>`<br>`meeting_name: Option<String>`<br>`capture_mode: Option<String>` | `Result<(), String>` | `frontend/src/services/recordingService.ts`, `frontend/src/services/speech.ts` |

#### [Source: frontend/src-tauri/src/lib.rs:628](../frontend/src-tauri/src/lib.rs#L628)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `set_language_preference` | [`frontend/src-tauri/src/lib.rs:628`](../frontend/src-tauri/src/lib.rs#L628) | — | `Result<(), String>` | `frontend/src/contexts/ConfigContext.tsx` |

### Notifications

#### [Source: frontend/src-tauri/src/notifications/commands.rs:100](../frontend/src-tauri/src/notifications/commands.rs#L100)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `show_test_notification` | [`frontend/src-tauri/src/notifications/commands.rs:100`](../frontend/src-tauri/src/notifications/commands.rs#L100) | — | `Result<(), String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/notifications/commands.rs:116](../frontend/src-tauri/src/notifications/commands.rs#L116)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `is_dnd_active` | [`frontend/src-tauri/src/notifications/commands.rs:116`](../frontend/src-tauri/src/notifications/commands.rs#L116) | — | `Result<bool, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/notifications/commands.rs:129](../frontend/src-tauri/src/notifications/commands.rs#L129)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `get_system_dnd_status` | [`frontend/src-tauri/src/notifications/commands.rs:129`](../frontend/src-tauri/src/notifications/commands.rs#L129) | — | `Result<bool, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/notifications/commands.rs:142](../frontend/src-tauri/src/notifications/commands.rs#L142)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `set_manual_dnd` | [`frontend/src-tauri/src/notifications/commands.rs:142`](../frontend/src-tauri/src/notifications/commands.rs#L142) | `enabled: bool` | `Result<(), String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/notifications/commands.rs:159](../frontend/src-tauri/src/notifications/commands.rs#L159)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `set_notification_consent` | [`frontend/src-tauri/src/notifications/commands.rs:159`](../frontend/src-tauri/src/notifications/commands.rs#L159) | `consent: bool` | `Result<(), String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/notifications/commands.rs:176](../frontend/src-tauri/src/notifications/commands.rs#L176)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `clear_notifications` | [`frontend/src-tauri/src/notifications/commands.rs:176`](../frontend/src-tauri/src/notifications/commands.rs#L176) | — | `Result<(), String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/notifications/commands.rs:192](../frontend/src-tauri/src/notifications/commands.rs#L192)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `is_notification_system_ready` | [`frontend/src-tauri/src/notifications/commands.rs:192`](../frontend/src-tauri/src/notifications/commands.rs#L192) | — | `Result<bool, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/notifications/commands.rs:205](../frontend/src-tauri/src/notifications/commands.rs#L205)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `initialize_notification_manager_manual` | [`frontend/src-tauri/src/notifications/commands.rs:205`](../frontend/src-tauri/src/notifications/commands.rs#L205) | `app: AppHandle<Wry>` | `Result<(), String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/notifications/commands.rs:234](../frontend/src-tauri/src/notifications/commands.rs#L234)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `test_notification_with_auto_consent` | [`frontend/src-tauri/src/notifications/commands.rs:234`](../frontend/src-tauri/src/notifications/commands.rs#L234) | `app: AppHandle<Wry>` | `Result<(), String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/notifications/commands.rs:272](../frontend/src-tauri/src/notifications/commands.rs#L272)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `get_notification_stats` | [`frontend/src-tauri/src/notifications/commands.rs:272`](../frontend/src-tauri/src/notifications/commands.rs#L272) | — | `Result<serde_json::Value, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/notifications/commands.rs:32](../frontend/src-tauri/src/notifications/commands.rs#L32)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `get_notification_settings` | [`frontend/src-tauri/src/notifications/commands.rs:32`](../frontend/src-tauri/src/notifications/commands.rs#L32) | — | `Result<NotificationSettings, String>` | `frontend/src/contexts/ConfigContext.tsx` |

#### [Source: frontend/src-tauri/src/notifications/commands.rs:47](../frontend/src-tauri/src/notifications/commands.rs#L47)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `set_notification_settings` | [`frontend/src-tauri/src/notifications/commands.rs:47`](../frontend/src-tauri/src/notifications/commands.rs#L47) | `settings: NotificationSettings` | `Result<(), String>` | `frontend/src/contexts/ConfigContext.tsx` |

#### [Source: frontend/src-tauri/src/notifications/commands.rs:64](../frontend/src-tauri/src/notifications/commands.rs#L64)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `request_notification_permission` | [`frontend/src-tauri/src/notifications/commands.rs:64`](../frontend/src-tauri/src/notifications/commands.rs#L64) | — | `Result<bool, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/notifications/commands.rs:80](../frontend/src-tauri/src/notifications/commands.rs#L80)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `show_notification` | [`frontend/src-tauri/src/notifications/commands.rs:80`](../frontend/src-tauri/src/notifications/commands.rs#L80) | `notification: Notification` | `Result<(), String>` | No literal frontend caller located |

### Ollama models

#### [Source: frontend/src-tauri/src/ollama/ollama.rs:260](../frontend/src-tauri/src/ollama/ollama.rs#L260)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `pull_ollama_model` | [`frontend/src-tauri/src/ollama/ollama.rs:260`](../frontend/src-tauri/src/ollama/ollama.rs#L260) | `app_handle: AppHandle<R>`<br>`model_name: String`<br>`endpoint: Option<String>` | `Result<(), String>` | `frontend/src/components/ModelSettingsModal.tsx` |

#### [Source: frontend/src-tauri/src/ollama/ollama.rs:436](../frontend/src-tauri/src/ollama/ollama.rs#L436)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `delete_ollama_model` | [`frontend/src-tauri/src/ollama/ollama.rs:436`](../frontend/src-tauri/src/ollama/ollama.rs#L436) | `model_name: String`<br>`endpoint: Option<String>` | `Result<(), String>` | `frontend/src/components/ModelSettingsModal.tsx` |

#### [Source: frontend/src-tauri/src/ollama/ollama.rs:489](../frontend/src-tauri/src/ollama/ollama.rs#L489)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `get_ollama_model_context` | [`frontend/src-tauri/src/ollama/ollama.rs:489`](../frontend/src-tauri/src/ollama/ollama.rs#L489) | `model_name: String`<br>`endpoint: Option<String>` | `Result<usize, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/ollama/ollama.rs:97](../frontend/src-tauri/src/ollama/ollama.rs#L97)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `get_ollama_models` | [`frontend/src-tauri/src/ollama/ollama.rs:97`](../frontend/src-tauri/src/ollama/ollama.rs#L97) | — | `Result<Vec<OllamaModel>, String>` | `frontend/src/app/meeting-details/page.tsx`, `frontend/src/components/ModelSettingsModal.tsx`, `frontend/src/contexts/ConfigContext.tsx`, `frontend/src/hooks/meeting-details/useSummaryGeneration.ts` |

### Onboarding.Rs

#### [Source: frontend/src-tauri/src/onboarding.rs:135](../frontend/src-tauri/src/onboarding.rs#L135)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `get_onboarding_status` | [`frontend/src-tauri/src/onboarding.rs:135`](../frontend/src-tauri/src/onboarding.rs#L135) | `app: AppHandle<R>` | `Result<Option<OnboardingStatus>, String>` | `frontend/src/app/page.tsx`, `frontend/src/contexts/OnboardingContext.tsx` |

#### [Source: frontend/src-tauri/src/onboarding.rs:155](../frontend/src-tauri/src/onboarding.rs#L155)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `save_onboarding_status_cmd` | [`frontend/src-tauri/src/onboarding.rs:155`](../frontend/src-tauri/src/onboarding.rs#L155) | `app: AppHandle<R>`<br>`status: OnboardingStatus` | `Result<(), String>` | `frontend/src/contexts/OnboardingContext.tsx` |

#### [Source: frontend/src-tauri/src/onboarding.rs:165](../frontend/src-tauri/src/onboarding.rs#L165)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `reset_onboarding_status_cmd` | [`frontend/src-tauri/src/onboarding.rs:165`](../frontend/src-tauri/src/onboarding.rs#L165) | `app: AppHandle<R>` | `Result<(), String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/onboarding.rs:180](../frontend/src-tauri/src/onboarding.rs#L180)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `get_available_disk_space` | [`frontend/src-tauri/src/onboarding.rs:180`](../frontend/src-tauri/src/onboarding.rs#L180) | — | `Result<DiskSpaceInfo, String>` | `frontend/src/contexts/OnboardingContext.tsx` |

#### [Source: frontend/src-tauri/src/onboarding.rs:212](../frontend/src-tauri/src/onboarding.rs#L212)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `complete_onboarding` | [`frontend/src-tauri/src/onboarding.rs:212`](../frontend/src-tauri/src/onboarding.rs#L212) | `app: AppHandle<R>`<br>`state: tauri::State<'_, AppState>`<br>`model: String`<br>`mode: Option<String>`<br>`provider: Option<String>`<br>`api_key: Option<String>`<br>`endpoint: Option<String>` | `Result<(), String>` | `frontend/src/contexts/OnboardingContext.tsx` |

### OpenAI integration

#### [Source: frontend/src-tauri/src/openai/openai.rs:104](../frontend/src-tauri/src/openai/openai.rs#L104)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `get_openai_models` | [`frontend/src-tauri/src/openai/openai.rs:104`](../frontend/src-tauri/src/openai/openai.rs#L104) | — | `Result<Vec<OpenAIModel>, String>` | `frontend/src/components/ModelSettingsModal.tsx` |

### OpenRouter integration

#### [Source: frontend/src-tauri/src/openrouter/openrouter.rs:42](../frontend/src-tauri/src/openrouter/openrouter.rs#L42)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `get_openrouter_models` | [`frontend/src-tauri/src/openrouter/openrouter.rs:42`](../frontend/src-tauri/src/openrouter/openrouter.rs#L42) | — | `Result<Vec<OpenRouterModel>, String>` | `frontend/src/components/ModelSettingsModal.tsx` |

### Parakeet transcription

#### [Source: frontend/src-tauri/src/parakeet_engine/commands.rs:135](../frontend/src-tauri/src/parakeet_engine/commands.rs#L135)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `parakeet_get_current_model` | [`frontend/src-tauri/src/parakeet_engine/commands.rs:135`](../frontend/src-tauri/src/parakeet_engine/commands.rs#L135) | — | `Result<Option<String>, String>` | `frontend/src/lib/parakeet.ts` |

#### [Source: frontend/src-tauri/src/parakeet_engine/commands.rs:149](../frontend/src-tauri/src/parakeet_engine/commands.rs#L149)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `parakeet_is_model_loaded` | [`frontend/src-tauri/src/parakeet_engine/commands.rs:149`](../frontend/src-tauri/src/parakeet_engine/commands.rs#L149) | — | `Result<bool, String>` | `frontend/src/lib/parakeet.ts`, `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/parakeet_engine/commands.rs:163](../frontend/src-tauri/src/parakeet_engine/commands.rs#L163)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `parakeet_has_available_models` | [`frontend/src-tauri/src/parakeet_engine/commands.rs:163`](../frontend/src-tauri/src/parakeet_engine/commands.rs#L163) | — | `Result<bool, String>` | `frontend/src/contexts/OnboardingContext.tsx`, `frontend/src/lib/parakeet.ts` |

#### [Source: frontend/src-tauri/src/parakeet_engine/commands.rs:188](../frontend/src-tauri/src/parakeet_engine/commands.rs#L188)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `parakeet_validate_model_ready` | [`frontend/src-tauri/src/parakeet_engine/commands.rs:188`](../frontend/src-tauri/src/parakeet_engine/commands.rs#L188) | — | `Result<String, String>` | `frontend/src/lib/parakeet.ts`, `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/parakeet_engine/commands.rs:324](../frontend/src-tauri/src/parakeet_engine/commands.rs#L324)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `parakeet_transcribe_audio` | [`frontend/src-tauri/src/parakeet_engine/commands.rs:324`](../frontend/src-tauri/src/parakeet_engine/commands.rs#L324) | — | `Result<String, String>` | `frontend/src/lib/parakeet.ts` |

#### [Source: frontend/src-tauri/src/parakeet_engine/commands.rs:341](../frontend/src-tauri/src/parakeet_engine/commands.rs#L341)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `parakeet_get_models_directory` | [`frontend/src-tauri/src/parakeet_engine/commands.rs:341`](../frontend/src-tauri/src/parakeet_engine/commands.rs#L341) | — | `Result<String, String>` | `frontend/src/lib/parakeet.ts`, `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/parakeet_engine/commands.rs:356](../frontend/src-tauri/src/parakeet_engine/commands.rs#L356)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `parakeet_download_model` | [`frontend/src-tauri/src/parakeet_engine/commands.rs:356`](../frontend/src-tauri/src/parakeet_engine/commands.rs#L356) | `app_handle: AppHandle<R>`<br>`model_name: String` | `Result<(), String>` | `frontend/src/components/onboarding/steps/DownloadProgressStep.tsx`, `frontend/src/contexts/OnboardingContext.tsx`, `frontend/src/lib/parakeet.ts`, `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/parakeet_engine/commands.rs:41](../frontend/src-tauri/src/parakeet_engine/commands.rs#L41)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `parakeet_init` | [`frontend/src-tauri/src/parakeet_engine/commands.rs:41`](../frontend/src-tauri/src/parakeet_engine/commands.rs#L41) | — | `Result<(), String>` | `frontend/src/contexts/OnboardingContext.tsx`, `frontend/src/lib/parakeet.ts` |

#### [Source: frontend/src-tauri/src/parakeet_engine/commands.rs:473](../frontend/src-tauri/src/parakeet_engine/commands.rs#L473)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `parakeet_cancel_download` | [`frontend/src-tauri/src/parakeet_engine/commands.rs:473`](../frontend/src-tauri/src/parakeet_engine/commands.rs#L473) | `model_name: String` | `Result<CancelDownloadOutcome, String>` | `frontend/src/components/onboarding/steps/DownloadProgressStep.tsx`, `frontend/src/lib/parakeet.ts`, `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/parakeet_engine/commands.rs:489](../frontend/src-tauri/src/parakeet_engine/commands.rs#L489)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `parakeet_retry_download` | [`frontend/src-tauri/src/parakeet_engine/commands.rs:489`](../frontend/src-tauri/src/parakeet_engine/commands.rs#L489) | `app_handle: AppHandle<R>`<br>`model_name: String` | `Result<(), String>` | `frontend/src/components/onboarding/steps/DownloadProgressStep.tsx`, `frontend/src/contexts/OnboardingContext.tsx` |

#### [Source: frontend/src-tauri/src/parakeet_engine/commands.rs:510](../frontend/src-tauri/src/parakeet_engine/commands.rs#L510)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `parakeet_delete_corrupted_model` | [`frontend/src-tauri/src/parakeet_engine/commands.rs:510`](../frontend/src-tauri/src/parakeet_engine/commands.rs#L510) | — | `Result<String, String>` | `frontend/src/lib/parakeet.ts`, `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/parakeet_engine/commands.rs:528](../frontend/src-tauri/src/parakeet_engine/commands.rs#L528)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `open_parakeet_models_folder` | [`frontend/src-tauri/src/parakeet_engine/commands.rs:528`](../frontend/src-tauri/src/parakeet_engine/commands.rs#L528) | — | `Result<(), String>` | `frontend/src/lib/parakeet.ts`, `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/parakeet_engine/commands.rs:55](../frontend/src-tauri/src/parakeet_engine/commands.rs#L55)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `parakeet_get_available_models` | [`frontend/src-tauri/src/parakeet_engine/commands.rs:55`](../frontend/src-tauri/src/parakeet_engine/commands.rs#L55) | — | `Result<Vec<ModelInfo>, String>` | `frontend/src/contexts/OnboardingContext.tsx`, `frontend/src/hooks/useTranscriptionModels.ts`, `frontend/src/lib/parakeet.ts` |

#### [Source: frontend/src-tauri/src/parakeet_engine/commands.rs:81](../frontend/src-tauri/src/parakeet_engine/commands.rs#L81)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `parakeet_load_model` | [`frontend/src-tauri/src/parakeet_engine/commands.rs:81`](../frontend/src-tauri/src/parakeet_engine/commands.rs#L81) | `app_handle: AppHandle<R>` | `Result<(), String>` | `frontend/src/lib/parakeet.ts`, `frontend/src/services/api.ts` |

### AI providers, summaries, and templates

#### [Source: frontend/src-tauri/src/summary/ai_provider_store.rs:1032](../frontend/src-tauri/src/summary/ai_provider_store.rs#L1032)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_get_default_llm` | [`frontend/src-tauri/src/summary/ai_provider_store.rs:1032`](../frontend/src-tauri/src/summary/ai_provider_store.rs#L1032) | `app: AppHandle<R>`<br>`state: State<'_, AppState>` | `Result<DefaultLlmStatus, String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/summary/ai_provider_store.rs:1042](../frontend/src-tauri/src/summary/ai_provider_store.rs#L1042)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_set_default_llm` | [`frontend/src-tauri/src/summary/ai_provider_store.rs:1042`](../frontend/src-tauri/src/summary/ai_provider_store.rs#L1042) | `app: AppHandle<R>`<br>`state: State<'_, AppState>`<br>`provider: String`<br>`model: String`<br>`endpoint: Option<String>`<br>`api_key: Option<String>` | `Result<DefaultLlmStatus, String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/summary/ai_provider_store.rs:1066](../frontend/src-tauri/src/summary/ai_provider_store.rs#L1066)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_run_ai_health_check` | [`frontend/src-tauri/src/summary/ai_provider_store.rs:1066`](../frontend/src-tauri/src/summary/ai_provider_store.rs#L1066) | `app: AppHandle<R>`<br>`state: State<'_, AppState>` | `Result<AiHealthState, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/summary/ai_provider_store.rs:1075](../frontend/src-tauri/src/summary/ai_provider_store.rs#L1075)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_query_default_llm` | [`frontend/src-tauri/src/summary/ai_provider_store.rs:1075`](../frontend/src-tauri/src/summary/ai_provider_store.rs#L1075) | `app: AppHandle<R>`<br>`state: State<'_, AppState>`<br>`system_prompt: String`<br>`user_prompt: String`<br>`max_tokens: Option<u32>`<br>`temperature: Option<f32>` | `Result<serde_json::Value, String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/summary/ai_provider_store.rs:478](../frontend/src-tauri/src/summary/ai_provider_store.rs#L478)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `ai_provider_save` | [`frontend/src-tauri/src/summary/ai_provider_store.rs:478`](../frontend/src-tauri/src/summary/ai_provider_store.rs#L478) | `app: AppHandle<R>`<br>`state: State<'_, AppState>`<br>`provider: String`<br>`model: String`<br>`endpoint: Option<String>`<br>`api_key: Option<String>` | `Result<ProviderStatus, String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/summary/ai_provider_store.rs:575](../frontend/src-tauri/src/summary/ai_provider_store.rs#L575)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `ai_provider_load_status` | [`frontend/src-tauri/src/summary/ai_provider_store.rs:575`](../frontend/src-tauri/src/summary/ai_provider_store.rs#L575) | `_app: AppHandle<R>`<br>`state: State<'_, AppState>`<br>`provider: String` | `Result<ProviderStatus, String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/summary/ai_provider_store.rs:634](../frontend/src-tauri/src/summary/ai_provider_store.rs#L634)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `ai_provider_clear` | [`frontend/src-tauri/src/summary/ai_provider_store.rs:634`](../frontend/src-tauri/src/summary/ai_provider_store.rs#L634) | `_app: AppHandle<R>`<br>`state: State<'_, AppState>`<br>`provider: String` | `Result<(), String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/summary/ai_provider_store.rs:658](../frontend/src-tauri/src/summary/ai_provider_store.rs#L658)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `ai_provider_test` | [`frontend/src-tauri/src/summary/ai_provider_store.rs:658`](../frontend/src-tauri/src/summary/ai_provider_store.rs#L658) | `app: AppHandle<R>`<br>`state: State<'_, AppState>`<br>`provider: String`<br>`model: String`<br>`endpoint: Option<String>`<br>`api_key: Option<String>` | `Result<serde_json::Value, String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/summary/ask_ai.rs:43](../frontend/src-tauri/src/summary/ask_ai.rs#L43)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_ask_meetings_ai` | [`frontend/src-tauri/src/summary/ask_ai.rs:43`](../frontend/src-tauri/src/summary/ask_ai.rs#L43) | `app: AppHandle<R>`<br>`state: tauri::State<'_, AppState>`<br>`query: String`<br>`meeting_id: Option<String>`<br>`history: Option<Vec<ChatTurn>>` | `Result<AskMeetingsAIResponse, String>` | `frontend/src/components/AskMeetingsModal.tsx`, `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/summary/commands.rs:139](../frontend/src-tauri/src/summary/commands.rs#L139)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_get_meeting_summary_language` | [`frontend/src-tauri/src/summary/commands.rs:139`](../frontend/src-tauri/src/summary/commands.rs#L139) | `app: AppHandle<R>`<br>`state: tauri::State<'_, AppState>`<br>`meeting_id: String` | `Result<MeetingSummaryLanguagePreference, String>` | `frontend/src/lib/summary-language-preferences.ts` |

#### [Source: frontend/src-tauri/src/summary/commands.rs:159](../frontend/src-tauri/src/summary/commands.rs#L159)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_save_meeting_summary_language` | [`frontend/src-tauri/src/summary/commands.rs:159`](../frontend/src-tauri/src/summary/commands.rs#L159) | `app: AppHandle<R>`<br>`state: tauri::State<'_, AppState>`<br>`meeting_id: String`<br>`summary_language: Option<String>` | `Result<MeetingSummaryLanguagePreference, String>` | `frontend/src/lib/summary-language-preferences.ts` |

#### [Source: frontend/src-tauri/src/summary/commands.rs:185](../frontend/src-tauri/src/summary/commands.rs#L185)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_get_meeting_detected_summary_language` | [`frontend/src-tauri/src/summary/commands.rs:185`](../frontend/src-tauri/src/summary/commands.rs#L185) | `app: AppHandle<R>`<br>`state: tauri::State<'_, AppState>`<br>`meeting_id: String` | `Result<MeetingSummaryLanguagePreference, String>` | `frontend/src/lib/summary-language-preferences.ts` |

#### [Source: frontend/src-tauri/src/summary/commands.rs:205](../frontend/src-tauri/src/summary/commands.rs#L205)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_save_meeting_detected_summary_language` | [`frontend/src-tauri/src/summary/commands.rs:205`](../frontend/src-tauri/src/summary/commands.rs#L205) | `app: AppHandle<R>`<br>`state: tauri::State<'_, AppState>`<br>`meeting_id: String`<br>`detected_summary_language: Option<String>` | `Result<MeetingSummaryLanguagePreference, String>` | `frontend/src/lib/summary-language-preferences.ts` |

#### [Source: frontend/src-tauri/src/summary/commands.rs:231](../frontend/src-tauri/src/summary/commands.rs#L231)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_detect_transcript_summary_language` | [`frontend/src-tauri/src/summary/commands.rs:231`](../frontend/src-tauri/src/summary/commands.rs#L231) | `transcript_texts: Vec<String>` | `Result<SummaryLanguageDetection, String>` | `frontend/src/lib/summary-language-preferences.ts` |

#### [Source: frontend/src-tauri/src/summary/commands.rs:385](../frontend/src-tauri/src/summary/commands.rs#L385)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_get_summary` | [`frontend/src-tauri/src/summary/commands.rs:385`](../frontend/src-tauri/src/summary/commands.rs#L385) | `_app: AppHandle<R>`<br>`state: tauri::State<'_, AppState>`<br>`meeting_id: String`<br>`_auth_token: Option<String>` | `Result<SummaryResponse, String>` | `frontend/src/app/meeting-details/page.tsx`, `frontend/src/components/Sidebar/SidebarProvider.tsx`, `frontend/src/hooks/meeting-details/useSummaryGeneration.ts` |

#### [Source: frontend/src-tauri/src/summary/commands.rs:491](../frontend/src-tauri/src/summary/commands.rs#L491)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_process_transcript` | [`frontend/src-tauri/src/summary/commands.rs:491`](../frontend/src-tauri/src/summary/commands.rs#L491) | `app: AppHandle<R>`<br>`state: tauri::State<'_, AppState>`<br>`text: String`<br>`model: String`<br>`model_name: String`<br>`meeting_id: Option<String>`<br>`_chunk_size: Option<i32>`<br>`_overlap: Option<i32>`<br>`custom_prompt: Option<String>`<br>`template_id: Option<String>`<br>`summary_language: Option<String>`<br>`_auth_token: Option<String>` | `Result<ProcessTranscriptResponse, String>` | `frontend/src/hooks/meeting-details/useSummaryGeneration.ts` |

#### [Source: frontend/src-tauri/src/summary/commands.rs:602](../frontend/src-tauri/src/summary/commands.rs#L602)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_cancel_summary` | [`frontend/src-tauri/src/summary/commands.rs:602`](../frontend/src-tauri/src/summary/commands.rs#L602) | `_app: AppHandle<R>`<br>`state: tauri::State<'_, AppState>`<br>`meeting_id: String`<br>`process_id: String` | `Result<serde_json::Value, String>` | `frontend/src/hooks/meeting-details/useSummaryGeneration.ts` |

#### [Source: frontend/src-tauri/src/summary/commands.rs:652](../frontend/src-tauri/src/summary/commands.rs#L652)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_suggest_meeting_title` | [`frontend/src-tauri/src/summary/commands.rs:652`](../frontend/src-tauri/src/summary/commands.rs#L652) | `app: AppHandle<R>`<br>`state: tauri::State<'_, AppState>`<br>`text: String`<br>`fallback_title: Option<String>` | `Result<String, String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/summary/commands.rs:96](../frontend/src-tauri/src/summary/commands.rs#L96)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_save_meeting_summary` | [`frontend/src-tauri/src/summary/commands.rs:96`](../frontend/src-tauri/src/summary/commands.rs#L96) | `_app: AppHandle<R>`<br>`state: tauri::State<'_, AppState>`<br>`meeting_id: String`<br>`summary: serde_json::Value`<br>`_auth_token: Option<String>` | `Result<serde_json::Value, String>` | `frontend/src/hooks/meeting-details/useMeetingData.ts`, `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/summary/followup_email.rs:571](../frontend/src-tauri/src/summary/followup_email.rs#L571)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_generate_followup_email` | [`frontend/src-tauri/src/summary/followup_email.rs:571`](../frontend/src-tauri/src/summary/followup_email.rs#L571) | `app: AppHandle<R>`<br>`state: tauri::State<'_, AppState>`<br>`meeting_id: String`<br>`tone: Option<String>`<br>`language: Option<String>`<br>`variant_seed: Option<i64>`<br>`allow_transcript_excerpt: Option<bool>` | `Result<FollowUpEmailResponse, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/summary/structured_mom.rs:505](../frontend/src-tauri/src/summary/structured_mom.rs#L505)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_cancel_structured_mom` | [`frontend/src-tauri/src/summary/structured_mom.rs:505`](../frontend/src-tauri/src/summary/structured_mom.rs#L505) | — | `Result<bool, String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/summary/structured_mom.rs:517](../frontend/src-tauri/src/summary/structured_mom.rs#L517)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_generate_structured_mom` | [`frontend/src-tauri/src/summary/structured_mom.rs:517`](../frontend/src-tauri/src/summary/structured_mom.rs#L517) | `app: AppHandle<R>`<br>`state: State<'_, AppState>`<br>`meeting_id: Option<String>`<br>`transcript: Vec<TranscriptInputSegment>`<br>`title: Option<String>`<br>`template_id: Option<String>`<br>`template_name: Option<String>`<br>`template_sections: Option<Vec<TemplateSectionSpec>>`<br>`table_columns: Option<Vec<String>>`<br>`prompt_instructions: Option<String>`<br>`language: Option<String>`<br>`custom_prompt: Option<String>` | `Result<StructuredMomResponse, String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/summary/summary_engine/commands.rs:102](../frontend/src-tauri/src/summary/summary_engine/commands.rs#L102)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `builtin_ai_get_model_info` | [`frontend/src-tauri/src/summary/summary_engine/commands.rs:102`](../frontend/src-tauri/src/summary/summary_engine/commands.rs#L102) | `app: AppHandle<R>`<br>`state: State<'_, ModelManagerState>`<br>`model_name: String` | `Result<Option<ModelInfo>, String>` | `frontend/src/lib/builtin-ai.ts` |

#### [Source: frontend/src-tauri/src/summary/summary_engine/commands.rs:132](../frontend/src-tauri/src/summary/summary_engine/commands.rs#L132)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `builtin_ai_download_model` | [`frontend/src-tauri/src/summary/summary_engine/commands.rs:132`](../frontend/src-tauri/src/summary/summary_engine/commands.rs#L132) | `app: AppHandle<R>`<br>`state: State<'_, ModelManagerState>`<br>`model_name: String` | `Result<(), String>` | `frontend/src/components/BuiltInModelManager.tsx`, `frontend/src/components/onboarding/steps/DownloadProgressStep.tsx`, `frontend/src/components/screens/HomeScreen.tsx`, `frontend/src/components/screens/SettingsScreen.tsx`, `frontend/src/contexts/OnboardingContext.tsx`, `frontend/src/lib/builtin-ai.ts` |

#### [Source: frontend/src-tauri/src/summary/summary_engine/commands.rs:224](../frontend/src-tauri/src/summary/summary_engine/commands.rs#L224)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `builtin_ai_cancel_download` | [`frontend/src-tauri/src/summary/summary_engine/commands.rs:224`](../frontend/src-tauri/src/summary/summary_engine/commands.rs#L224) | `app: AppHandle<R>`<br>`state: State<'_, ModelManagerState>`<br>`model_name: String` | `Result<(), String>` | `frontend/src/components/BuiltInModelManager.tsx`, `frontend/src/components/onboarding/steps/DownloadProgressStep.tsx`, `frontend/src/components/screens/HomeScreen.tsx`, `frontend/src/components/screens/SettingsScreen.tsx`, `frontend/src/lib/builtin-ai.ts` |

#### [Source: frontend/src-tauri/src/summary/summary_engine/commands.rs:256](../frontend/src-tauri/src/summary/summary_engine/commands.rs#L256)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `builtin_ai_delete_model` | [`frontend/src-tauri/src/summary/summary_engine/commands.rs:256`](../frontend/src-tauri/src/summary/summary_engine/commands.rs#L256) | `app: AppHandle<R>`<br>`state: State<'_, ModelManagerState>`<br>`model_name: String` | `Result<(), String>` | `frontend/src/components/BuiltInModelManager.tsx`, `frontend/src/lib/builtin-ai.ts` |

#### [Source: frontend/src-tauri/src/summary/summary_engine/commands.rs:281](../frontend/src-tauri/src/summary/summary_engine/commands.rs#L281)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `builtin_ai_is_model_ready` | [`frontend/src-tauri/src/summary/summary_engine/commands.rs:281`](../frontend/src-tauri/src/summary/summary_engine/commands.rs#L281) | `app: AppHandle<R>`<br>`state: State<'_, ModelManagerState>`<br>`model_name: String`<br>`refresh: Option<bool>` | `Result<bool, String>` | `frontend/src/components/AskMeetingsModal.tsx`, `frontend/src/components/screens/SettingsScreen.tsx`, `frontend/src/contexts/OnboardingContext.tsx`, `frontend/src/hooks/meeting-details/useSummaryGeneration.ts`, `frontend/src/lib/builtin-ai.ts`, `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/summary/summary_engine/commands.rs:322](../frontend/src-tauri/src/summary/summary_engine/commands.rs#L322)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `builtin_ai_get_available_summary_model` | [`frontend/src-tauri/src/summary/summary_engine/commands.rs:322`](../frontend/src-tauri/src/summary/summary_engine/commands.rs#L322) | `app: AppHandle<R>`<br>`state: State<'_, ModelManagerState>` | `Result<Option<String>, String>` | `frontend/src/lib/builtin-ai.ts` |

#### [Source: frontend/src-tauri/src/summary/summary_engine/commands.rs:401](../frontend/src-tauri/src/summary/summary_engine/commands.rs#L401)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `builtin_ai_get_recommended_model` | [`frontend/src-tauri/src/summary/summary_engine/commands.rs:401`](../frontend/src-tauri/src/summary/summary_engine/commands.rs#L401) | — | `Result<String, String>` | `frontend/src/contexts/OnboardingContext.tsx` |

#### [Source: frontend/src-tauri/src/summary/summary_engine/commands.rs:73](../frontend/src-tauri/src/summary/summary_engine/commands.rs#L73)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `builtin_ai_list_models` | [`frontend/src-tauri/src/summary/summary_engine/commands.rs:73`](../frontend/src-tauri/src/summary/summary_engine/commands.rs#L73) | `app: AppHandle<R>`<br>`state: State<'_, ModelManagerState>` | `Result<Vec<ModelInfo>, String>` | `frontend/src/components/BuiltInModelManager.tsx`, `frontend/src/components/ModelSettingsModal.tsx`, `frontend/src/lib/builtin-ai.ts` |

#### [Source: frontend/src-tauri/src/summary/template_commands.rs:108](../frontend/src-tauri/src/summary/template_commands.rs#L108)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_validate_template` | [`frontend/src-tauri/src/summary/template_commands.rs:108`](../frontend/src-tauri/src/summary/template_commands.rs#L108) | `_app: tauri::AppHandle<R>`<br>`template_json: String` | `Result<String, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/summary/template_commands.rs:43](../frontend/src-tauri/src/summary/template_commands.rs#L43)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_list_templates` | [`frontend/src-tauri/src/summary/template_commands.rs:43`](../frontend/src-tauri/src/summary/template_commands.rs#L43) | `_app: tauri::AppHandle<R>` | `Result<Vec<TemplateInfo>, String>` | `frontend/src/hooks/meeting-details/useTemplates.ts` |

#### [Source: frontend/src-tauri/src/summary/template_commands.rs:72](../frontend/src-tauri/src/summary/template_commands.rs#L72)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `api_get_template_details` | [`frontend/src-tauri/src/summary/template_commands.rs:72`](../frontend/src-tauri/src/summary/template_commands.rs#L72) | `_app: tauri::AppHandle<R>`<br>`template_id: String` | `Result<TemplateDetails, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/summary/transcript_enhance.rs:1274](../frontend/src-tauri/src/summary/transcript_enhance.rs#L1274)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `meeting_transcript_revert` | [`frontend/src-tauri/src/summary/transcript_enhance.rs:1274`](../frontend/src-tauri/src/summary/transcript_enhance.rs#L1274) | `_app: AppHandle<R>`<br>`state: State<'_, AppState>`<br>`meeting_id: String` | `Result<TranscriptRevertResult, EnhanceError>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/summary/transcript_enhance.rs:1310](../frontend/src-tauri/src/summary/transcript_enhance.rs#L1310)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `transcript_segment_revert` | [`frontend/src-tauri/src/summary/transcript_enhance.rs:1310`](../frontend/src-tauri/src/summary/transcript_enhance.rs#L1310) | `_app: AppHandle<R>`<br>`state: State<'_, AppState>`<br>`meeting_id: String`<br>`segment_id: String` | `Result<bool, EnhanceError>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/summary/transcript_enhance.rs:1339](../frontend/src-tauri/src/summary/transcript_enhance.rs#L1339)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `cancel_transcript_enhance` | [`frontend/src-tauri/src/summary/transcript_enhance.rs:1339`](../frontend/src-tauri/src/summary/transcript_enhance.rs#L1339) | — | `Result<bool, String>` | `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/summary/transcript_enhance.rs:653](../frontend/src-tauri/src/summary/transcript_enhance.rs#L653)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `transcript_enhance` | [`frontend/src-tauri/src/summary/transcript_enhance.rs:653`](../frontend/src-tauri/src/summary/transcript_enhance.rs#L653) | `app: AppHandle<R>`<br>`state: State<'_, AppState>`<br>`meeting_id: String`<br>`options: Option<EnhanceOptions>` | `Result<TranscriptEnhanceResult, EnhanceError>` | `frontend/src/services/api.ts` |

### Utilities

#### [Source: frontend/src-tauri/src/utils.rs:122](../frontend/src-tauri/src/utils.rs#L122)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `open_system_settings` | [`frontend/src-tauri/src/utils.rs:122`](../frontend/src-tauri/src/utils.rs#L122) | — | `Result<(), String>` | `frontend/src/components/PermissionWarning.tsx`, `frontend/src/components/onboarding/steps/PermissionsStep.tsx` |

### Whisper transcription

#### [Source: frontend/src-tauri/src/whisper_engine/commands.rs:127](../frontend/src-tauri/src/whisper_engine/commands.rs#L127)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `whisper_load_model` | [`frontend/src-tauri/src/whisper_engine/commands.rs:127`](../frontend/src-tauri/src/whisper_engine/commands.rs#L127) | `app_handle: tauri::AppHandle` | `Result<(), String>` | `frontend/src/lib/whisper.ts`, `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/whisper_engine/commands.rs:181](../frontend/src-tauri/src/whisper_engine/commands.rs#L181)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `whisper_get_current_model` | [`frontend/src-tauri/src/whisper_engine/commands.rs:181`](../frontend/src-tauri/src/whisper_engine/commands.rs#L181) | — | `Result<Option<String>, String>` | `frontend/src/lib/whisper.ts` |

#### [Source: frontend/src-tauri/src/whisper_engine/commands.rs:195](../frontend/src-tauri/src/whisper_engine/commands.rs#L195)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `whisper_is_model_loaded` | [`frontend/src-tauri/src/whisper_engine/commands.rs:195`](../frontend/src-tauri/src/whisper_engine/commands.rs#L195) | — | `Result<bool, String>` | `frontend/src/lib/whisper.ts`, `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/whisper_engine/commands.rs:209](../frontend/src-tauri/src/whisper_engine/commands.rs#L209)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `whisper_has_available_models` | [`frontend/src-tauri/src/whisper_engine/commands.rs:209`](../frontend/src-tauri/src/whisper_engine/commands.rs#L209) | — | `Result<bool, String>` | `frontend/src/lib/whisper.ts` |

#### [Source: frontend/src-tauri/src/whisper_engine/commands.rs:234](../frontend/src-tauri/src/whisper_engine/commands.rs#L234)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `whisper_validate_model_ready` | [`frontend/src-tauri/src/whisper_engine/commands.rs:234`](../frontend/src-tauri/src/whisper_engine/commands.rs#L234) | — | `Result<String, String>` | `frontend/src/lib/whisper.ts`, `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/whisper_engine/commands.rs:363](../frontend/src-tauri/src/whisper_engine/commands.rs#L363)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `whisper_transcribe_audio` | [`frontend/src-tauri/src/whisper_engine/commands.rs:363`](../frontend/src-tauri/src/whisper_engine/commands.rs#L363) | — | `Result<String, String>` | `frontend/src/lib/whisper.ts` |

#### [Source: frontend/src-tauri/src/whisper_engine/commands.rs:382](../frontend/src-tauri/src/whisper_engine/commands.rs#L382)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `whisper_get_models_directory` | [`frontend/src-tauri/src/whisper_engine/commands.rs:382`](../frontend/src-tauri/src/whisper_engine/commands.rs#L382) | — | `Result<String, String>` | `frontend/src/contexts/ConfigContext.tsx`, `frontend/src/lib/whisper.ts`, `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/whisper_engine/commands.rs:397](../frontend/src-tauri/src/whisper_engine/commands.rs#L397)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `whisper_download_model` | [`frontend/src-tauri/src/whisper_engine/commands.rs:397`](../frontend/src-tauri/src/whisper_engine/commands.rs#L397) | `app_handle: tauri::AppHandle`<br>`model_name: String` | `Result<(), String>` | `frontend/src/lib/whisper.ts`, `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/whisper_engine/commands.rs:41](../frontend/src-tauri/src/whisper_engine/commands.rs#L41)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `whisper_init` | [`frontend/src-tauri/src/whisper_engine/commands.rs:41`](../frontend/src-tauri/src/whisper_engine/commands.rs#L41) | — | `Result<(), String>` | `frontend/src/lib/whisper.ts` |

#### [Source: frontend/src-tauri/src/whisper_engine/commands.rs:470](../frontend/src-tauri/src/whisper_engine/commands.rs#L470)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `whisper_cancel_download` | [`frontend/src-tauri/src/whisper_engine/commands.rs:470`](../frontend/src-tauri/src/whisper_engine/commands.rs#L470) | — | `Result<CancelDownloadOutcome, String>` | `frontend/src/lib/whisper.ts`, `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/whisper_engine/commands.rs:487](../frontend/src-tauri/src/whisper_engine/commands.rs#L487)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `whisper_delete_corrupted_model` | [`frontend/src-tauri/src/whisper_engine/commands.rs:487`](../frontend/src-tauri/src/whisper_engine/commands.rs#L487) | — | `Result<String, String>` | `frontend/src/lib/whisper.ts`, `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/whisper_engine/commands.rs:505](../frontend/src-tauri/src/whisper_engine/commands.rs#L505)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `open_models_folder` | [`frontend/src-tauri/src/whisper_engine/commands.rs:505`](../frontend/src-tauri/src/whisper_engine/commands.rs#L505) | — | `Result<(), String>` | `frontend/src/components/PreferenceSettings.tsx`, `frontend/src/lib/whisper.ts`, `frontend/src/services/api.ts` |

#### [Source: frontend/src-tauri/src/whisper_engine/commands.rs:55](../frontend/src-tauri/src/whisper_engine/commands.rs#L55)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `whisper_get_available_models` | [`frontend/src-tauri/src/whisper_engine/commands.rs:55`](../frontend/src-tauri/src/whisper_engine/commands.rs#L55) | — | `Result<Vec<ModelInfo>, String>` | `frontend/src/hooks/useTranscriptionModels.ts`, `frontend/src/lib/whisper.ts` |

#### [Source: frontend/src-tauri/src/whisper_engine/parallel_commands.rs:110](../frontend/src-tauri/src/whisper_engine/parallel_commands.rs#L110)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `stop_parallel_processing` | [`frontend/src-tauri/src/whisper_engine/parallel_commands.rs:110`](../frontend/src-tauri/src/whisper_engine/parallel_commands.rs#L110) | `state: State<'_, ParallelProcessorState>` | `Result<String, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/whisper_engine/parallel_commands.rs:122](../frontend/src-tauri/src/whisper_engine/parallel_commands.rs#L122)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `get_parallel_processing_status` | [`frontend/src-tauri/src/whisper_engine/parallel_commands.rs:122`](../frontend/src-tauri/src/whisper_engine/parallel_commands.rs#L122) | `state: State<'_, ParallelProcessorState>` | `Result<ProcessingStatus, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/whisper_engine/parallel_commands.rs:134](../frontend/src-tauri/src/whisper_engine/parallel_commands.rs#L134)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `get_system_resources` | [`frontend/src-tauri/src/whisper_engine/parallel_commands.rs:134`](../frontend/src-tauri/src/whisper_engine/parallel_commands.rs#L134) | `state: State<'_, ParallelProcessorState>` | `Result<serde_json::Value, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/whisper_engine/parallel_commands.rs:150](../frontend/src-tauri/src/whisper_engine/parallel_commands.rs#L150)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `check_resource_constraints` | [`frontend/src-tauri/src/whisper_engine/parallel_commands.rs:150`](../frontend/src-tauri/src/whisper_engine/parallel_commands.rs#L150) | `state: State<'_, ParallelProcessorState>` | `Result<serde_json::Value, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/whisper_engine/parallel_commands.rs:162](../frontend/src-tauri/src/whisper_engine/parallel_commands.rs#L162)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `calculate_optimal_workers` | [`frontend/src-tauri/src/whisper_engine/parallel_commands.rs:162`](../frontend/src-tauri/src/whisper_engine/parallel_commands.rs#L162) | `state: State<'_, ParallelProcessorState>` | `Result<usize, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/whisper_engine/parallel_commands.rs:172](../frontend/src-tauri/src/whisper_engine/parallel_commands.rs#L172)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `prepare_audio_chunks` | [`frontend/src-tauri/src/whisper_engine/parallel_commands.rs:172`](../frontend/src-tauri/src/whisper_engine/parallel_commands.rs#L172) | `audio_data: Vec<f32>`<br>`sample_rate: u32`<br>`chunk_duration_ms: Option<f64>` | `Result<Vec<AudioChunk>, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/whisper_engine/parallel_commands.rs:204](../frontend/src-tauri/src/whisper_engine/parallel_commands.rs#L204)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `test_parallel_processing_setup` | [`frontend/src-tauri/src/whisper_engine/parallel_commands.rs:204`](../frontend/src-tauri/src/whisper_engine/parallel_commands.rs#L204) | `state: State<'_, ParallelProcessorState>` | `Result<String, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/whisper_engine/parallel_commands.rs:27](../frontend/src-tauri/src/whisper_engine/parallel_commands.rs#L27)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `initialize_parallel_processor` | [`frontend/src-tauri/src/whisper_engine/parallel_commands.rs:27`](../frontend/src-tauri/src/whisper_engine/parallel_commands.rs#L27) | `state: State<'_, ParallelProcessorState>`<br>`max_workers: Option<usize>`<br>`memory_budget_mb: Option<u64>` | `Result<String, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/whisper_engine/parallel_commands.rs:62](../frontend/src-tauri/src/whisper_engine/parallel_commands.rs#L62)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `start_parallel_processing` | [`frontend/src-tauri/src/whisper_engine/parallel_commands.rs:62`](../frontend/src-tauri/src/whisper_engine/parallel_commands.rs#L62) | `state: State<'_, ParallelProcessorState>`<br>`audio_chunks: Vec<serde_json::Value>`<br>`model_name: String` | `Result<String, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/whisper_engine/parallel_commands.rs:86](../frontend/src-tauri/src/whisper_engine/parallel_commands.rs#L86)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `pause_parallel_processing` | [`frontend/src-tauri/src/whisper_engine/parallel_commands.rs:86`](../frontend/src-tauri/src/whisper_engine/parallel_commands.rs#L86) | `state: State<'_, ParallelProcessorState>` | `Result<String, String>` | No literal frontend caller located |

#### [Source: frontend/src-tauri/src/whisper_engine/parallel_commands.rs:98](../frontend/src-tauri/src/whisper_engine/parallel_commands.rs#L98)

| Command | Rust file | Arguments | Returns | Frontend references |
|---|---|---|---|---|
| `resume_parallel_processing` | [`frontend/src-tauri/src/whisper_engine/parallel_commands.rs:98`](../frontend/src-tauri/src/whisper_engine/parallel_commands.rs#L98) | `state: State<'_, ParallelProcessorState>` | `Result<String, String>` | No literal frontend caller located |

## Events

Literal event names emitted by Rust or listened to by the frontend are grouped by the source module. Payload entries show the source-level expression or declared fields; dynamic event names may not be captured.

### AI interpreter

| Event | Payload shape from emitter | Emitter(s) | Frontend listener(s) |
|---|---|---|---|
| `interpreter-diagnostics` | expression: d.clone() | [`frontend/src-tauri/src/interpreter/pipeline.rs:467`](../frontend/src-tauri/src/interpreter/pipeline.rs#L467), [`frontend/src-tauri/src/interpreter/pipeline.rs:566`](../frontend/src-tauri/src/interpreter/pipeline.rs#L566) | `frontend/src/context/MeetingContext.tsx` |
| `interpreter-model-download-progress` | expression: state | [`frontend/src-tauri/src/interpreter/model_manager.rs:218`](../frontend/src-tauri/src/interpreter/model_manager.rs#L218) | `frontend/src/components/modals/InterpreterConfigModal.tsx` |
| `interpreter-state-changed` | expression: InterpreterSessionState::Failed; expression: InterpreterSessionState::Initializing; expression: InterpreterSessionState::Interpreting; expression: InterpreterSessionState::Stopping; expression: InterpreterSessionState::Completed | [`frontend/src-tauri/src/interpreter/session.rs:525`](../frontend/src-tauri/src/interpreter/session.rs#L525), [`frontend/src-tauri/src/interpreter/session.rs:530`](../frontend/src-tauri/src/interpreter/session.rs#L530), [`frontend/src-tauri/src/interpreter/session.rs:591`](../frontend/src-tauri/src/interpreter/session.rs#L591), [`frontend/src-tauri/src/interpreter/session.rs:662`](../frontend/src-tauri/src/interpreter/session.rs#L662), [`frontend/src-tauri/src/interpreter/session.rs:677`](../frontend/src-tauri/src/interpreter/session.rs#L677), [`frontend/src-tauri/src/interpreter/session.rs:702`](../frontend/src-tauri/src/interpreter/session.rs#L702) | No literal frontend listener located |
| `interpreter-transcript` | InterpreterTranscriptEvent { segment } | [`frontend/src-tauri/src/interpreter/pipeline.rs:444`](../frontend/src-tauri/src/interpreter/pipeline.rs#L444), [`frontend/src-tauri/src/interpreter/pipeline.rs:492`](../frontend/src-tauri/src/interpreter/pipeline.rs#L492) | `frontend/src/context/MeetingContext.tsx` |

### AI providers and summaries

| Event | Payload shape from emitter | Emitter(s) | Frontend listener(s) |
|---|---|---|---|
| `ai-health-updated` | expression: &state | [`frontend/src-tauri/src/summary/ai_provider_store.rs:899`](../frontend/src-tauri/src/summary/ai_provider_store.rs#L899), [`frontend/src-tauri/src/summary/ai_provider_store.rs:905`](../frontend/src-tauri/src/summary/ai_provider_store.rs#L905), [`frontend/src-tauri/src/summary/ai_provider_store.rs:1026`](../frontend/src-tauri/src/summary/ai_provider_store.rs#L1026) | `frontend/src/components/screens/HomeScreen.tsx` |
| `ai-settings-changed` | () | [`frontend/src-tauri/src/summary/ai_provider_store.rs:547`](../frontend/src-tauri/src/summary/ai_provider_store.rs#L547), [`frontend/src-tauri/src/summary/ai_provider_store.rs:552`](../frontend/src-tauri/src/summary/ai_provider_store.rs#L552), [`frontend/src-tauri/src/summary/ai_provider_store.rs:652`](../frontend/src-tauri/src/summary/ai_provider_store.rs#L652), [`frontend/src-tauri/src/summary/ai_provider_store.rs:685`](../frontend/src-tauri/src/summary/ai_provider_store.rs#L685), [`frontend/src-tauri/src/summary/ai_provider_store.rs:709`](../frontend/src-tauri/src/summary/ai_provider_store.rs#L709), [`frontend/src-tauri/src/summary/summary_engine/commands.rs:194`](../frontend/src-tauri/src/summary/summary_engine/commands.rs#L194), [`frontend/src-tauri/src/summary/summary_engine/commands.rs:275`](../frontend/src-tauri/src/summary/summary_engine/commands.rs#L275) | `frontend/src/components/screens/HomeScreen.tsx` |
| `builtin-ai-download-progress` | JSON fields: model, progress, downloaded_mb, total_mb, speed_mbps, status; JSON fields: model, progress, downloaded_mb, total_mb, speed_mbps, status, error; JSON fields: model, progress, status | [`frontend/src-tauri/src/summary/summary_engine/commands.rs:160`](../frontend/src-tauri/src/summary/summary_engine/commands.rs#L160), [`frontend/src-tauri/src/summary/summary_engine/commands.rs:183`](../frontend/src-tauri/src/summary/summary_engine/commands.rs#L183), [`frontend/src-tauri/src/summary/summary_engine/commands.rs:204`](../frontend/src-tauri/src/summary/summary_engine/commands.rs#L204), [`frontend/src-tauri/src/summary/summary_engine/commands.rs:242`](../frontend/src-tauri/src/summary/summary_engine/commands.rs#L242) | `frontend/src/components/BuiltInModelManager.tsx`, `frontend/src/components/screens/HomeScreen.tsx`, `frontend/src/context/MeetingContext.tsx` |
| `mom_generation_progress` | MomProgressEvent { meeting_id, stage, stage_label, elapsed_ms } | [`frontend/src-tauri/src/summary/structured_mom.rs:491`](../frontend/src-tauri/src/summary/structured_mom.rs#L491) | `frontend/src/components/screens/NotesScreen.tsx` |
| `transcript_enhance_progress` | EnhanceProgressEvent { job_id, meeting_id, done, total, changed_count, partial_segments, phase, phase_percent, overall_percent, message, elapsed_ms }; EnhanceProgressEvent { job_id, meeting_id, done, total, partial_segments, phase, phase_percent, overall_percent, message, elapsed_ms } | [`frontend/src-tauri/src/summary/transcript_enhance.rs:773`](../frontend/src-tauri/src/summary/transcript_enhance.rs#L773), [`frontend/src-tauri/src/summary/transcript_enhance.rs:900`](../frontend/src-tauri/src/summary/transcript_enhance.rs#L900), [`frontend/src-tauri/src/summary/transcript_enhance.rs:1114`](../frontend/src-tauri/src/summary/transcript_enhance.rs#L1114), [`frontend/src-tauri/src/summary/transcript_enhance.rs:1185`](../frontend/src-tauri/src/summary/transcript_enhance.rs#L1185), [`frontend/src-tauri/src/summary/transcript_enhance.rs:1238`](../frontend/src-tauri/src/summary/transcript_enhance.rs#L1238) | `frontend/src/components/screens/NotesScreen.tsx` |

### Application lifecycle

| Event | Payload shape from emitter | Emitter(s) | Frontend listener(s) |
|---|---|---|---|
| `ffmpeg-download-progress` | expression: &checked; expression: &status; expression: &updated | [`frontend/src-tauri/src/lib.rs:688`](../frontend/src-tauri/src/lib.rs#L688), [`frontend/src-tauri/src/audio/ffmpeg.rs:570`](../frontend/src-tauri/src/audio/ffmpeg.rs#L570), [`frontend/src-tauri/src/audio/ffmpeg.rs:591`](../frontend/src-tauri/src/audio/ffmpeg.rs#L591) | `frontend/src/components/settings/AudioToolsCard.tsx` |

### Audio capture and transcription

| Event | Payload shape from emitter | Emitter(s) | Frontend listener(s) |
|---|---|---|---|
| `audio-levels` | expression: &update | [`frontend/src-tauri/src/audio/simple_level_monitor.rs:70`](../frontend/src-tauri/src/audio/simple_level_monitor.rs#L70), [`frontend/src-tauri/src/audio/level_monitor.rs:107`](../frontend/src-tauri/src/audio/level_monitor.rs#L107) | `frontend/src/components/DeviceSelection.tsx` |
| `audio-source-changed` | JSON fields: mode, has_mic, has_system | [`frontend/src-tauri/src/audio/recording_commands.rs:1607`](../frontend/src-tauri/src/audio/recording_commands.rs#L1607), [`frontend/src-tauri/src/audio/recording_commands.rs:1760`](../frontend/src-tauri/src/audio/recording_commands.rs#L1760) | No literal frontend listener located |
| `import-cancelled` | JSON fields: jobId, message | [`frontend/src-tauri/src/audio/import.rs:1723`](../frontend/src-tauri/src/audio/import.rs#L1723) | No literal frontend listener located |
| `import-complete` | JSON fields: jobId, meetingId, title, segmentsCount, durationSeconds, summaryStatus, summaryReason, summaryError, warning, meeting_id, segments_count, duration_seconds | [`frontend/src-tauri/src/audio/import.rs:1686`](../frontend/src-tauri/src/audio/import.rs#L1686) | `frontend/src/hooks/useImportAudio.ts` |
| `import-error` | JSON fields: jobId, error | [`frontend/src-tauri/src/audio/import.rs:1732`](../frontend/src-tauri/src/audio/import.rs#L1732) | `frontend/src/hooks/useImportAudio.ts` |
| `import-progress` | expression: &payload | [`frontend/src-tauri/src/audio/import.rs:321`](../frontend/src-tauri/src/audio/import.rs#L321) | `frontend/src/hooks/useImportAudio.ts` |
| `import-progress-legacy` | ImportProgress { stage, progress_percentage, message, elapsed_seconds } | [`frontend/src-tauri/src/audio/import.rs:324`](../frontend/src-tauri/src/audio/import.rs#L324) | No literal frontend listener located |
| `import-saved` | JSON fields: jobId, meetingId, segmentCount, hasSpeech | [`frontend/src-tauri/src/audio/import.rs:1276`](../frontend/src-tauri/src/audio/import.rs#L1276) | No literal frontend listener located |
| `linux-audio-notice` | JSON fields: error, message | [`frontend/src-tauri/src/audio/recording_commands.rs:395`](../frontend/src-tauri/src/audio/recording_commands.rs#L395), [`frontend/src-tauri/src/audio/recording_commands.rs:638`](../frontend/src-tauri/src/audio/recording_commands.rs#L638), [`frontend/src-tauri/src/audio/recording_commands.rs:684`](../frontend/src-tauri/src/audio/recording_commands.rs#L684), [`frontend/src-tauri/src/audio/recording_commands.rs:893`](../frontend/src-tauri/src/audio/recording_commands.rs#L893), [`frontend/src-tauri/src/audio/recording_commands.rs:939`](../frontend/src-tauri/src/audio/recording_commands.rs#L939), [`frontend/src-tauri/src/audio/recording_commands.rs:1079`](../frontend/src-tauri/src/audio/recording_commands.rs#L1079), [`frontend/src-tauri/src/audio/recording_commands.rs:2176`](../frontend/src-tauri/src/audio/recording_commands.rs#L2176), [`frontend/src-tauri/src/audio/recording_commands.rs:2183`](../frontend/src-tauri/src/audio/recording_commands.rs#L2183), [`frontend/src-tauri/src/audio/recording_commands.rs:2304`](../frontend/src-tauri/src/audio/recording_commands.rs#L2304), [`frontend/src-tauri/src/audio/recording_commands.rs:2336`](../frontend/src-tauri/src/audio/recording_commands.rs#L2336), [`frontend/src-tauri/src/audio/recording_commands.rs:2340`](../frontend/src-tauri/src/audio/recording_commands.rs#L2340), [`frontend/src-tauri/src/audio/recording_commands.rs:2441`](../frontend/src-tauri/src/audio/recording_commands.rs#L2441), [`frontend/src-tauri/src/audio/recording_commands.rs:2445`](../frontend/src-tauri/src/audio/recording_commands.rs#L2445) | No literal frontend listener located |
| `mic-device-switched` | JSON fields: device_name, device_label | [`frontend/src-tauri/src/audio/recording_commands.rs:288`](../frontend/src-tauri/src/audio/recording_commands.rs#L288), [`frontend/src-tauri/src/audio/recording_commands.rs:690`](../frontend/src-tauri/src/audio/recording_commands.rs#L690), [`frontend/src-tauri/src/audio/recording_commands.rs:945`](../frontend/src-tauri/src/audio/recording_commands.rs#L945), [`frontend/src-tauri/src/audio/recording_commands.rs:1971`](../frontend/src-tauri/src/audio/recording_commands.rs#L1971), [`frontend/src-tauri/src/audio/recording_commands.rs:1988`](../frontend/src-tauri/src/audio/recording_commands.rs#L1988) | No literal frontend listener located |
| `mic-recovery-exhausted` | JSON fields: device_name, device_label | [`frontend/src-tauri/src/audio/recording_commands.rs:2571`](../frontend/src-tauri/src/audio/recording_commands.rs#L2571), [`frontend/src-tauri/src/audio/recording_commands.rs:2613`](../frontend/src-tauri/src/audio/recording_commands.rs#L2613), [`frontend/src-tauri/src/audio/recording_commands.rs:2632`](../frontend/src-tauri/src/audio/recording_commands.rs#L2632), [`frontend/src-tauri/src/audio/recording_commands.rs:2711`](../frontend/src-tauri/src/audio/recording_commands.rs#L2711) | No literal frontend listener located |
| `mic-swap-failed` | JSON fields: error, device_name, device_label | [`frontend/src-tauri/src/audio/recording_commands.rs:1997`](../frontend/src-tauri/src/audio/recording_commands.rs#L1997), [`frontend/src-tauri/src/audio/recording_commands.rs:2561`](../frontend/src-tauri/src/audio/recording_commands.rs#L2561), [`frontend/src-tauri/src/audio/recording_commands.rs:2603`](../frontend/src-tauri/src/audio/recording_commands.rs#L2603), [`frontend/src-tauri/src/audio/recording_commands.rs:2622`](../frontend/src-tauri/src/audio/recording_commands.rs#L2622) | No literal frontend listener located |
| `mic-unavailable` | expression: serde_json::json!({}) | [`frontend/src-tauri/src/audio/recording_commands.rs:297`](../frontend/src-tauri/src/audio/recording_commands.rs#L297) | `frontend/src/services/recordingService.ts` |
| `recording-error` | expression: error.user_message() | [`frontend/src-tauri/src/audio/recording_commands.rs:636`](../frontend/src-tauri/src/audio/recording_commands.rs#L636), [`frontend/src-tauri/src/audio/recording_commands.rs:891`](../frontend/src-tauri/src/audio/recording_commands.rs#L891) | No literal frontend listener located |
| `recording-paused` | JSON fields: message | [`frontend/src-tauri/src/audio/recording_commands.rs:1476`](../frontend/src-tauri/src/audio/recording_commands.rs#L1476) | `frontend/src/services/recordingService.ts`, `frontend/src/services/speech.ts` |
| `recording-resumed` | JSON fields: message | [`frontend/src-tauri/src/audio/recording_commands.rs:1510`](../frontend/src-tauri/src/audio/recording_commands.rs#L1510) | `frontend/src/services/recordingService.ts`, `frontend/src/services/speech.ts` |
| `recording-saved` | expression: &save_event | [`frontend/src-tauri/src/audio/recording_saver.rs:389`](../frontend/src-tauri/src/audio/recording_saver.rs#L389), [`frontend/src-tauri/src/audio/recording_saver.rs:462`](../frontend/src-tauri/src/audio/recording_saver.rs#L462), [`frontend/src-tauri/src/audio/recording_saver_old.rs:384`](../frontend/src-tauri/src/audio/recording_saver_old.rs#L384) | `frontend/src/services/speech.ts` |
| `recording-shutdown-progress` | JSON fields: stage, message, progress; JSON fields: stage, message, progress, detailed, elapsed_seconds | [`frontend/src-tauri/src/audio/recording_commands.rs:1037`](../frontend/src-tauri/src/audio/recording_commands.rs#L1037), [`frontend/src-tauri/src/audio/recording_commands.rs:1085`](../frontend/src-tauri/src/audio/recording_commands.rs#L1085), [`frontend/src-tauri/src/audio/recording_commands.rs:1113`](../frontend/src-tauri/src/audio/recording_commands.rs#L1113), [`frontend/src-tauri/src/audio/recording_commands.rs:1161`](../frontend/src-tauri/src/audio/recording_commands.rs#L1161), [`frontend/src-tauri/src/audio/recording_commands.rs:1353`](../frontend/src-tauri/src/audio/recording_commands.rs#L1353), [`frontend/src-tauri/src/audio/recording_commands.rs:1419`](../frontend/src-tauri/src/audio/recording_commands.rs#L1419) | `frontend/src/contexts/RecordingStateContext.tsx` |
| `recording-started` | JSON fields: message, devices, workers | [`frontend/src-tauri/src/audio/recording_commands.rs:725`](../frontend/src-tauri/src/audio/recording_commands.rs#L725), [`frontend/src-tauri/src/audio/recording_commands.rs:980`](../frontend/src-tauri/src/audio/recording_commands.rs#L980) | `frontend/src/services/recordingService.ts` |
| `recording-starting` | JSON fields: message | [`frontend/src-tauri/src/audio/recording_commands.rs:537`](../frontend/src-tauri/src/audio/recording_commands.rs#L537), [`frontend/src-tauri/src/audio/recording_commands.rs:801`](../frontend/src-tauri/src/audio/recording_commands.rs#L801) | `frontend/src/services/recordingService.ts` |
| `recording-stopped` | JSON fields: message, folder_path, meeting_name | [`frontend/src-tauri/src/audio/recording_commands.rs:1429`](../frontend/src-tauri/src/audio/recording_commands.rs#L1429) | `frontend/src/services/recordingService.ts` |
| `retranscription-complete` | JSON fields: meeting_id, segments_count, duration_seconds, language | [`frontend/src-tauri/src/audio/retranscription.rs:116`](../frontend/src-tauri/src/audio/retranscription.rs#L116) | `frontend/src/components/MeetingDetails/RetranscribeDialog.tsx` |
| `retranscription-error` | RetranscriptionError { meeting_id, error } | [`frontend/src-tauri/src/audio/retranscription.rs:127`](../frontend/src-tauri/src/audio/retranscription.rs#L127) | `frontend/src/components/MeetingDetails/RetranscribeDialog.tsx` |
| `retranscription-progress` | RetranscriptionProgress { meeting_id, stage, progress_percentage, message } | [`frontend/src-tauri/src/audio/retranscription.rs:510`](../frontend/src-tauri/src/audio/retranscription.rs#L510) | `frontend/src/components/MeetingDetails/RetranscribeDialog.tsx` |
| `segment-open` | expression: &open_event | [`frontend/src-tauri/src/audio/transcription/worker.rs:557`](../frontend/src-tauri/src/audio/transcription/worker.rs#L557) | `frontend/src/services/speech.ts` |
| `speech-detected` | JSON fields: message | [`frontend/src-tauri/src/audio/transcription/worker.rs:351`](../frontend/src-tauri/src/audio/transcription/worker.rs#L351) | `frontend/src/components/RecordingControls.tsx`, `frontend/src/components/TranscriptView.tsx`, `frontend/src/services/recordingService.ts` |
| `system-audio-started` | expression: apps | [`frontend/src-tauri/src/audio/system_audio_commands.rs:59`](../frontend/src-tauri/src/audio/system_audio_commands.rs#L59) | No literal frontend listener located |
| `system-audio-stopped` | () | [`frontend/src-tauri/src/audio/system_audio_commands.rs:62`](../frontend/src-tauri/src/audio/system_audio_commands.rs#L62) | No literal frontend listener located |
| `transcript-chunk-loss-detected` | JSON fields: chunks_queued, chunks_completed, chunks_lost, message | [`frontend/src-tauri/src/audio/transcription/worker.rs:613`](../frontend/src-tauri/src/audio/transcription/worker.rs#L613) | No literal frontend listener located |
| `transcript-update` | expression: &update | [`frontend/src-tauri/src/audio/transcription/worker.rs:471`](../frontend/src-tauri/src/audio/transcription/worker.rs#L471) | `frontend/src/services/speech.ts`, `frontend/src/services/transcriptService.ts` |
| `transcription-error` | JSON fields: error, userMessage, actionable, phase | [`frontend/src-tauri/src/audio/recording_commands.rs:230`](../frontend/src-tauri/src/audio/recording_commands.rs#L230), [`frontend/src-tauri/src/audio/recording_commands.rs:525`](../frontend/src-tauri/src/audio/recording_commands.rs#L525), [`frontend/src-tauri/src/audio/recording_commands.rs:789`](../frontend/src-tauri/src/audio/recording_commands.rs#L789), [`frontend/src-tauri/src/audio/transcription/worker.rs:230`](../frontend/src-tauri/src/audio/transcription/worker.rs#L230), [`frontend/src-tauri/src/audio/transcription/worker.rs:674`](../frontend/src-tauri/src/audio/transcription/worker.rs#L674), [`frontend/src-tauri/src/audio/transcription/worker.rs:692`](../frontend/src-tauri/src/audio/transcription/worker.rs#L692), [`frontend/src-tauri/src/audio/transcription/worker.rs:715`](../frontend/src-tauri/src/audio/transcription/worker.rs#L715) | `frontend/src/components/RecordingControls.tsx`, `frontend/src/hooks/useModalState.ts`, `frontend/src/services/transcriptService.ts` |
| `transcription-progress` | JSON fields: worker_id, chunks_completed, chunks_queued, progress_percentage, message | [`frontend/src-tauri/src/audio/transcription/worker.rs:528`](../frontend/src-tauri/src/audio/transcription/worker.rs#L528) | No literal frontend listener located |
| `transcription-queue-complete` | JSON fields: total_chunks, message | [`frontend/src-tauri/src/audio/transcription/worker.rs:587`](../frontend/src-tauri/src/audio/transcription/worker.rs#L587) | No literal frontend listener located |
| `transcription-warning` | expression: error.to_string() | [`frontend/src-tauri/src/audio/transcription/worker.rs:510`](../frontend/src-tauri/src/audio/transcription/worker.rs#L510), [`frontend/src-tauri/src/audio/transcription/worker.rs:515`](../frontend/src-tauri/src/audio/transcription/worker.rs#L515) | No literal frontend listener located |

### Calendar

| Event | Payload shape from emitter | Emitter(s) | Frontend listener(s) |
|---|---|---|---|
| `calendar-sign-in-result` | expression: &res | [`frontend/src-tauri/src/calendar/commands.rs:289`](../frontend/src-tauri/src/calendar/commands.rs#L289), [`frontend/src-tauri/src/calendar/commands.rs:311`](../frontend/src-tauri/src/calendar/commands.rs#L311), [`frontend/src-tauri/src/calendar/commands.rs:323`](../frontend/src-tauri/src/calendar/commands.rs#L323), [`frontend/src-tauri/src/calendar/commands.rs:373`](../frontend/src-tauri/src/calendar/commands.rs#L373), [`frontend/src-tauri/src/calendar/commands.rs:389`](../frontend/src-tauri/src/calendar/commands.rs#L389) | No literal frontend listener located |

### Database and startup

| Event | Payload shape from emitter | Emitter(s) | Frontend listener(s) |
|---|---|---|---|
| `database-initialized` | () | [`frontend/src-tauri/src/database/commands.rs:169`](../frontend/src-tauri/src/database/commands.rs#L169), [`frontend/src-tauri/src/database/commands.rs:219`](../frontend/src-tauri/src/database/commands.rs#L219) | No literal frontend listener located |
| `first-launch-detected` | () | [`frontend/src-tauri/src/database/setup.rs:30`](../frontend/src-tauri/src/database/setup.rs#L30) | No literal frontend listener located |

### Frontend-listened or unlocated events

| Event | Payload shape from emitter | Emitter(s) | Frontend listener(s) |
|---|---|---|---|
| `chunk-drop-warning` | No literal Rust emitter located | — | `frontend/src/hooks/useModalState.ts`, `frontend/src/services/recordingService.ts` |
| `model-config-updated` | No literal Rust emitter located | — | `frontend/src/components/AskMeetingsModal.tsx`, `frontend/src/components/Sidebar/index.tsx`, `frontend/src/components/SummaryModelSettings.tsx`, `frontend/src/contexts/ConfigContext.tsx`, `frontend/src/hooks/meeting-details/useModelConfiguration.ts` |
| `segment-final` | No literal Rust emitter located | — | `frontend/src/services/speech.ts` |
| `segment-partial` | No literal Rust emitter located | — | `frontend/src/services/speech.ts` |
| `transcript-error` | No literal Rust emitter located | — | `frontend/src/components/RecordingControls.tsx`, `frontend/src/services/transcriptService.ts` |
| `transcription-complete` | No literal Rust emitter located | — | `frontend/src/hooks/useRecordingStop.ts`, `frontend/src/services/transcriptService.ts` |

### Ollama models

| Event | Payload shape from emitter | Emitter(s) | Frontend listener(s) |
|---|---|---|---|
| `ollama-model-download-complete` | JSON fields: modelName | [`frontend/src-tauri/src/ollama/ollama.rs:423`](../frontend/src-tauri/src/ollama/ollama.rs#L423) | `frontend/src/contexts/OllamaDownloadContext.tsx` |
| `ollama-model-download-error` | JSON fields: modelName, error | [`frontend/src-tauri/src/ollama/ollama.rs:317`](../frontend/src-tauri/src/ollama/ollama.rs#L317), [`frontend/src-tauri/src/ollama/ollama.rs:344`](../frontend/src-tauri/src/ollama/ollama.rs#L344), [`frontend/src-tauri/src/ollama/ollama.rs:402`](../frontend/src-tauri/src/ollama/ollama.rs#L402) | No literal frontend listener located |
| `ollama-model-download-progress` | JSON fields: modelName, progress | [`frontend/src-tauri/src/ollama/ollama.rs:379`](../frontend/src-tauri/src/ollama/ollama.rs#L379) | No literal frontend listener located |

### Parakeet models

| Event | Payload shape from emitter | Emitter(s) | Frontend listener(s) |
|---|---|---|---|
| `parakeet-model-download-complete` | JSON fields: modelName | [`frontend/src-tauri/src/parakeet_engine/commands.rs:422`](../frontend/src-tauri/src/parakeet_engine/commands.rs#L422) | `frontend/src/components/ParakeetModelManager.tsx`, `frontend/src/components/onboarding/steps/DownloadProgressStep.tsx`, `frontend/src/components/shared/DownloadProgressToast.tsx`, `frontend/src/context/MeetingContext.tsx`, `frontend/src/contexts/OnboardingContext.tsx`, `frontend/src/services/transcriptService.ts` |
| `parakeet-model-download-error` | JSON fields: modelName, error | [`frontend/src-tauri/src/parakeet_engine/commands.rs:455`](../frontend/src-tauri/src/parakeet_engine/commands.rs#L455) | `frontend/src/context/MeetingContext.tsx` |
| `parakeet-model-download-progress` | JSON fields: modelName, progress, downloaded_bytes, total_bytes, downloaded_mb, total_mb, speed_mbps, status; JSON fields: modelName, progress, downloaded_mb, total_mb, speed_mbps, status; JSON fields: modelName, progress, status | [`frontend/src-tauri/src/parakeet_engine/commands.rs:378`](../frontend/src-tauri/src/parakeet_engine/commands.rs#L378), [`frontend/src-tauri/src/parakeet_engine/commands.rs:409`](../frontend/src-tauri/src/parakeet_engine/commands.rs#L409), [`frontend/src-tauri/src/parakeet_engine/commands.rs:438`](../frontend/src-tauri/src/parakeet_engine/commands.rs#L438) | `frontend/src/components/ParakeetModelManager.tsx`, `frontend/src/components/onboarding/steps/DownloadProgressStep.tsx`, `frontend/src/components/shared/DownloadProgressToast.tsx`, `frontend/src/context/MeetingContext.tsx`, `frontend/src/contexts/OnboardingContext.tsx` |
| `parakeet-model-loading-completed` | JSON fields: modelName | [`frontend/src-tauri/src/parakeet_engine/commands.rs:108`](../frontend/src-tauri/src/parakeet_engine/commands.rs#L108) | No literal frontend listener located |
| `parakeet-model-loading-failed` | JSON fields: modelName, error | [`frontend/src-tauri/src/parakeet_engine/commands.rs:117`](../frontend/src-tauri/src/parakeet_engine/commands.rs#L117) | No literal frontend listener located |
| `parakeet-model-loading-started` | JSON fields: modelName | [`frontend/src-tauri/src/parakeet_engine/commands.rs:92`](../frontend/src-tauri/src/parakeet_engine/commands.rs#L92) | No literal frontend listener located |

### Tray

| Event | Payload shape from emitter | Emitter(s) | Frontend listener(s) |
|---|---|---|---|
| `recording-stop-complete` | true | [`frontend/src-tauri/src/tray.rs:110`](../frontend/src-tauri/src/tray.rs#L110), [`frontend/src-tauri/src/tray.rs:208`](../frontend/src-tauri/src/tray.rs#L208), [`frontend/src-tauri/src/audio/recording_commands.rs:2179`](../frontend/src-tauri/src/audio/recording_commands.rs#L2179) | `frontend/src/contexts/RecordingPostProcessingProvider.tsx` |

### Whisper models

| Event | Payload shape from emitter | Emitter(s) | Frontend listener(s) |
|---|---|---|---|
| `model-download-complete` | JSON fields: modelName | [`frontend/src-tauri/src/whisper_engine/commands.rs:433`](../frontend/src-tauri/src/whisper_engine/commands.rs#L433) | `frontend/src/components/WhisperModelManager.tsx`, `frontend/src/context/MeetingContext.tsx`, `frontend/src/hooks/useModalState.ts`, `frontend/src/services/transcriptService.ts` |
| `model-download-error` | JSON fields: modelName, error | [`frontend/src-tauri/src/whisper_engine/commands.rs:452`](../frontend/src-tauri/src/whisper_engine/commands.rs#L452) | `frontend/src/context/MeetingContext.tsx` |
| `model-download-progress` | JSON fields: modelName, progress | [`frontend/src-tauri/src/whisper_engine/commands.rs:415`](../frontend/src-tauri/src/whisper_engine/commands.rs#L415) | `frontend/src/context/MeetingContext.tsx` |
| `model-loading-completed` | JSON fields: modelName | [`frontend/src-tauri/src/whisper_engine/commands.rs:154`](../frontend/src-tauri/src/whisper_engine/commands.rs#L154) | No literal frontend listener located |
| `model-loading-failed` | JSON fields: modelName, error | [`frontend/src-tauri/src/whisper_engine/commands.rs:163`](../frontend/src-tauri/src/whisper_engine/commands.rs#L163) | No literal frontend listener located |
| `model-loading-started` | JSON fields: modelName | [`frontend/src-tauri/src/whisper_engine/commands.rs:138`](../frontend/src-tauri/src/whisper_engine/commands.rs#L138) | No literal frontend listener located |

## Registration and event notes

- Registered commands extracted: **287**; missing Rust declarations: **0**.
- Distinct literal event names in this scan: **69** (63 emitted names and 42 listened names).
- A frontend command with no literal caller can still be invoked through a dynamic wrapper; `services/interpreter.ts` is one such wrapper.
- Five frontend literal command names were not in the native registration list: `api_get_auto_generate_setting`, `builtin_ai_get_models_directory`, `check_microphone_permission`, `check_system_audio_permission`, and `open_system_settings_pane`.
