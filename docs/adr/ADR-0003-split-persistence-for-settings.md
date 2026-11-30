# ADR-0003: Split persistence for settings and application data

- **Status:** Observed in source; original rationale Not verified.
- **Evidence:** SQLite migrations, `services/api.ts` localStorage access, `ConfigContext.tsx`, `recording_preferences.rs`, and Tauri Store usage.

## Observed architecture

The app stores meeting and feature records in SQLite, general `AppSettings` in webview localStorage, recording preferences in `recording_preferences.json`, and selected provider/calendar secrets through dedicated secure-store paths.

## Consequences visible in code

- Settings are divided across stores with separate read/write bridges.
- A failed native synchronization can leave frontend localStorage and native settings inconsistent.
- Backup/restore does not capture every store; see [data and storage](../04-data-and-storage.md).

## Rationale and trade-offs

Why settings were split across SQLite, localStorage, and Tauri Store is Not verified from repository history.
