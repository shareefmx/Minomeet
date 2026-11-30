# 04. Data and storage

## SQLite schema

The migration history contains 16 SQL files. The final schema has 13 durable tables. `settings_new` is a temporary migration table; the history also creates the `transcript_segments` view. The diagram includes all durable tables and the view.

```mermaid
%% Title: SQLite schema from migrations
%% Caption: Durable tables and declared foreign keys after all 16 migrations; transcript_segments is a view over transcripts.
erDiagram
  meetings ||--o{ transcripts : contains
  meetings ||--o| summary_processes : summarizes
  meetings ||--o| transcript_chunks : caches
  meetings ||--o| meeting_notes : notes
  calendar_accounts ||--o{ calendar_events_cache : caches
  interpreter_sessions ||--o{ interpreter_segments : emits
  meetings {
    string id PK
    string title
    string created_at
    string updated_at
    string folder_path
    real duration
  }
  transcripts {
    string id PK
    string meeting_id FK
    string transcript
    string timestamp
    string summary
    string action_items
    string key_points
    real audio_start_time
    real audio_end_time
    real duration
    string speaker
    string original_text
    integer enhanced
    string enhanced_at
  }
  summary_processes {
    string meeting_id PK,FK
    string status
    string created_at
    string updated_at
    string error
    string result
    string start_time
    string end_time
    integer chunk_count
    real processing_time
    string metadata
    string result_backup
    string result_backup_timestamp
  }
  transcript_chunks {
    string meeting_id PK,FK
    string meeting_name
    string transcript_text
    string model
    string model_name
    integer chunk_size
    integer overlap
    string created_at
  }
  settings {
    string id PK
    string provider
    string model
    string whisperModel
    string groqApiKey
    string openaiApiKey
    string anthropicApiKey
    string ollamaApiKey
    string openRouterApiKey
    string ollamaEndpoint
    string customOpenAIConfig
    string geminiApiKey
  }
  transcript_settings {
    string id PK
    string provider
    string model
    string whisperApiKey
    string deepgramApiKey
    string elevenLabsApiKey
    string groqApiKey
    string openaiApiKey
    integer live_pause_ms
    integer live_max_segment_ms
    integer live_speaker_change_cut
  }
  licensing {
    string license_key PK
    string encrypted_key
    string signature_hash
    string activation_date
    string expiry_date
    string soft_expiry_date
    string max_activation_time
    integer duration
    string generated_on
    integer is_soft_expired
    integer grace_period
  }
  meeting_notes {
    string meeting_id PK,FK
    string notes_markdown
    string notes_json
    string created_at
    string updated_at
  }
  calendar_accounts {
    string id PK
    string provider
    string email
    string display_name
    string color
    string connected_at
    string last_sync_at
    string status
    string status_reason
  }
  calendar_events_cache {
    string id PK
    string account_id FK
    string provider
    string event_id
    string title
    string start_time
    string end_time
    integer is_all_day
    string location
    string organizer
    integer attendees_count
    string join_url
    string join_provider
    string status
    string web_link
    string raw_json
    string fetched_at
  }
  interpreter_sessions {
    string id PK
    string meeting_id
    string my_language
    string participant_language
    string direction
    string processing_mode
    string translation_provider
    string tts_provider
    string status
    string settings_snapshot
    string started_at
    string ended_at
  }
  interpreter_segments {
    string id PK
    string session_id FK
    string meeting_id
    string stream_id
    string direction
    integer sequence_number
    integer revision
    string configured_source_language
    string detected_language
    string target_language
    string original_text
    string translated_text
    integer start_time_ms
    integer end_time_ms
    string translation_status
    integer is_final
    string created_at
  }
  interpreter_settings {
    string id PK
    string config_json
    string updated_at
  }
```

`transcript_segments` projects transcript text, timing, speaker, and enhancement fields from `transcripts`; it is not another table. SQL column names, nullability, defaults, indexes, and foreign keys come from `frontend/src-tauri/migrations/*.sql`.

## Locations and paths

- Database: `app.path().app_data_dir()/meeting_minutes.sqlite`; SQLite WAL/SHM files use the corresponding `meeting_minutes.sqlite-wal` and `meeting_minutes.sqlite-shm` names. A legacy `meeting_minutes.db` is detected/imported by database setup code.
- Models: app-data directory plus `models/`. Whisper, Parakeet, and GGUF model managers each resolve model storage under their app-data models directory.
- Recordings: user-configurable save folder in `recording_preferences.json`; meeting folders are safe names beneath the configured recording root. The code creates `.checkpoints` for active incremental saves and `metadata.json` for meeting folder metadata.
- Default recordings path code: Windows uses the user Music directory plus `minomeet-recordings` (Documents fallback); macOS uses Movies plus `minomeet-recordings` (Documents fallback); other targets use Documents plus `minomeet-recordings`.
- Calendar token files: the encrypted token store uses the app data directory with `calendar_tokens.enc` and `calendar.key`. The default path helper constructs `ai.minomeet.desktop` under the platform data directory.
- macOS UI fallback path: `~/Library/Application Support/ai.minomeet.desktop/meeting_minutes.sqlite` appears in `services/api.ts`. Exact resolved paths on Windows/Linux and path differences across packaging modes are **Not verified** without running those builds.

## Settings and other persistence

`settings` and `transcript_settings` store provider/model configuration and legacy API-key columns. Live segmentation timing is stored in `transcript_settings`. Recording preferences use Tauri Store key `preferences` in `recording_preferences.json`. General `AppSettings`, meetings/templates fallback data, onboarding flags, drafts, and model-download UI status use browser localStorage. `MeetingContext`, `ConfigContext`, `TranscriptContext`, and `OnboardingContext` also hold transient state in memory/sessionStorage.

## Backup, restore, purge, and verification

The JSON backup includes version, export time, meetings, templates, and settings. It does not include the SQLite file, recording folders, model weights, keychain data, or calendar token files. Restore adds meeting IDs to browser localStorage, adds templates, and calls `updateSettings`; it does not call a native SQLite meeting insert in the restore loop. Persistence of restored meetings in Tauri mode is **Not verified** and the code path is inconsistent with the normal SQLite read path.

`purgeRecordings(days)` iterates meetings and clears `audioPath` for old meetings; it estimates 18 MB per recording. That function does not remove media files, so freed-space output is an estimate and disk reclamation is not verified. The storage scan reports audio/model/database stats and runs SQLite integrity checks. Orphan-folder actions validate containment; deletion moves folders to Trash on macOS or removes them if that fails.

## Encryption

- Calendar tokens can use AES-256-GCM encrypted file storage. The 32-byte `calendar.key` is stored beside the encrypted blob and Unix file permissions are set to 0600. A system keychain backend is selectable.
- AI provider keys use the macOS Keychain helper. Other operating systems return “macOS Keychain is only supported on macOS” in that helper. Legacy SQLite columns for keys remain in the schema and API code paths.
- Database, recording, and model file encryption is **Not verified**; the inspected code uses ordinary SQLite/filesystem writes and no encryption layer was found for those payloads.
