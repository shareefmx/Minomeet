# Storage and backup

## 1. Purpose and user-visible behavior
The General settings area shows recording, model, and database storage summaries, can inspect storage integrity, scan/import/trash orphan folders, run the raw-audio purge helper, and export/restore a JSON archive.

## 2. Where it lives
UI: General tab in `screens/SettingsScreen.tsx`; wrappers: `services/api.ts`; native: `audio/storage.rs`, `audio/meeting_folders.rs`, `database/manager.rs`, `database/commands.rs`.

## 3. High-level architecture diagram
```mermaid
%% Title: Storage and backup architecture
%% Caption: Settings calls native storage scans, folder reconciliation, database integrity, backup JSON helpers, and purge logic.
flowchart LR
  UI[SettingsScreen.tsx General tab] --> API[services/api.ts]
  API --> Scan[api_scan_storage / api_get_storage_stats]
  Scan --> Files[recordings and app_data/models]
  Scan --> DB[(SQLite integrity and meeting count)]
  API --> Orphan[api_scan_orphan_folders / api_import_orphan_folder]
  API --> Trash[api_trash_orphan_folders]
  API --> Backup[exportBackup / restoreBackup JSON]
  API --> Purge[purgeRecordings(days)]
```

*Caption: Settings calls native storage scans, folder reconciliation, database integrity, backup JSON helpers, and purge logic.*

## 4. Main flow sequence diagram
```mermaid
%% Title: Storage operation sequence
%% Caption: The user opens General settings, checks paths/stats, optionally scans orphans, exports/imports JSON, or requests a purge.
sequenceDiagram
  actor User
  participant UI as SettingsScreen.tsx
  participant API as services/api.ts
  participant Rust as storage.rs and meeting_folders.rs
  participant DB as SQLite / localStorage
  User->>UI: Open General storage
  UI->>API: getStorageStats(force)
  API->>Rust: api_get_storage_stats / api_scan_storage
  Rust->>DB: inspect DB integrity and counts
  Rust-->>UI: storage stats and scan results
  opt Export backup
    UI->>API: exportBackup
    API-->>UI: JSON meetings/templates/settings
  end
  opt Scan orphans
    UI->>Rust: api_scan_orphan_folders
    User->>Rust: api_import_orphan_folder or api_trash_orphan_folders
  end
  opt Run purge
    UI->>API: purgeRecordings(days)
  end
```

*Caption: The user opens General settings, checks paths/stats, optionally scans orphans, exports/imports JSON, or requests a purge.*

## 5. State machine (if any)
```mermaid
%% Title: Storage operation states
%% Caption: Storage actions have transient scan, verify, purge, export, restore, and orphan-confirmation UI states.
stateDiagram-v2
  [*] --> Idle
  Idle --> Scanning: verify or scan storage
  Scanning --> Verified: integrity and stats returned
  Scanning --> Error: inspection failure
  Idle --> Exporting: exportBackup
  Exporting --> Idle: JSON download
  Idle --> Restoring: choose JSON file
  Restoring --> Idle: parsed and merged
  Restoring --> Error: invalid JSON or merge failure
  Idle --> Purging: Run Auto-Purge Now
  Purging --> Idle: completion message
  Idle --> ConfirmTrash: select orphan folders
  ConfirmTrash --> Idle: trash or cancel
```

*Caption: Storage actions have transient scan, verify, purge, export, restore, and orphan-confirmation UI states.*

## 6. Data and network flow
Storage scan reads recording folders, recognized model extensions, SQLite file/integrity data, and meeting metadata. JSON backup contains meetings/templates/settings only. Orphan scanning compares folders to meeting references. Purge currently clears `audioPath` references and estimates space; see limitation. Storage stays local except when the user explicitly selects a backup file destination.

## 7. Commands and events used
Commands: `api_scan_storage`, `api_get_storage_stats`, `api_invalidate_storage_cache`, `api_scan_orphan_folders`, `api_trash_orphan_folders`, `api_import_orphan_folder`, `api_bulk_delete_meetings`, `get_database_directory`, `open_database_folder`, `open_models_folder`, `open_recordings_folder`. JSON methods: `exportBackup`, `restoreBackup`, `purgeRecordings`.
See the linked exhaustive inventory in [05-tauri-commands-and-events.md](../05-tauri-commands-and-events.md).

## 8. Error handling and fallbacks
Storage scan avoids following symlinks and limits recursive depth; folder deletion validates containment and refuses symlinks. If Trash cannot be used, native deletion removes the folder. Frontend shows explicit confirmation before deleting orphans.

## 9. Settings that affect it
`autoDeleteRecordingsDays` (0/off, 30, 50, 90); custom recording path; model and DB paths are app-managed and shown read-only.

## 10. Tests that cover it
`frontend/tests/components/settings-local-storage-cards.test.tsx`, `frontend/tests/lib/storage-and-mailto.test.ts`; native storage and folder tests in `audio/storage.rs` and `audio/meeting_folders.rs`.

## 11. Known limitations and Not verified items
Backup is not a full filesystem/database backup. Restore writes meetings to localStorage and native DB persistence is Not verified. Purge does not unlink the audio file and its reclaimed-size value is a fixed estimate. Storage verification UI text is broader than the measured scan response.