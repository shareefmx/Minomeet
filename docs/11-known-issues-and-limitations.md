# 11. Known issues and limitations

## Confirmed from the current source scan

1. Five frontend literal command names do not appear in `generate_handler!`: `api_get_auto_generate_setting`, `builtin_ai_get_models_directory`, `check_microphone_permission`, `check_system_audio_permission`, and `open_system_settings_pane`. The first is commented out in registration; onboarding and model UI still contain the calls. See [coverage](COVERAGE_CHECK.md).
2. The backup export is JSON for meetings, templates, and settings. Restore writes meetings into localStorage rather than invoking the native SQLite insert path. Full Tauri restore behavior is **Not verified** and is inconsistent with normal SQLite reads.
3. `purgeRecordings` clears meeting `audioPath` references and estimates 18 MB per item; it does not delete the underlying recording file. UI text promises reclaimed disk space, but file deletion is not in that helper.
4. Files `recording_commands.rs.backup`, `recording_saver_old.rs`, and `audio/core-old.rs` remain in the source tree. Their active build inclusion is not inferred merely from their presence; no active module reference to the `_old`/backup files was established in this scan.
5. `package.json` retains `main: electron/main.js` although Tauri configuration drives desktop builds. The referenced Electron file was not found in the inspected top-level tree. This appears stale; runtime effect is **Not verified**.
6. `SettingsScreen` provides a beta settings type value, but the rendered tab list does not include a Beta tab; beta flags are exposed via other UI controls.
7. The app-data paths on Windows and Linux and audio capture behavior on each OS were not runtime-verified. Release workflows/build targets do not prove end-user runtime support.
8. The security policy grants broad filesystem and network permissions. Legacy SQLite API-key columns remain for migration compatibility; the current credential helper uses macOS Keychain, Windows Credential Manager, and Linux Secret Service. Noninteractive Linux Secret Service behavior was not runtime-verified.
9. The database backup/restore UI is narrower than a complete filesystem backup: it omits audio, models, SQLite bytes, calendar tokens, and keychain data.
10. The analytics client’s current implementation records events in logs/session state; no outbound analytics HTTP transport was found in `analytics.rs`. Delivery elsewhere is **Not verified**.

## TODO/FIXME scan

A source scan found 8 TODO occurrences:

- `frontend/src/components/DeviceSelection.tsx`: monitoring TODO.
- `frontend/src-tauri/src/audio/stt.rs`: optimization TODO.
- `frontend/src-tauri/src/audio/system_audio_commands.rs`: stream storage TODO.
- `frontend/src-tauri/src/whisper_engine/system_monitor.rs`: platform temperature-reading TODO.
- `frontend/src-tauri/src/whisper_engine/parallel_processor.rs`: confidence scoring TODO.
- `frontend/src-tauri/src/audio/capture/microphone.rs`: extraction TODO.
- `llama-helper/src/main.rs`: Vulkan VRAM detection TODO and metadata heuristic TODO.

The list is literal TODO/FIXME text; it is not a complete product backlog. There are no source `FIXME` entries in the measured eight occurrences.

## Platform gaps and verification limits

The manifests and workflows declare macOS Apple Silicon, Windows x64, and Linux x64 packaging. The code has platform-specific audio capture and keychain branches. No platform build, install, audio capture session, signing, update check, or OAuth round trip was performed here. Runtime status for each OS is **Not verified**.
