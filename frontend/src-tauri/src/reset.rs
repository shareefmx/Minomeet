// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use log::{info, warn};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_store::StoreExt;

use crate::audio::ffmpeg::FfmpegStatusState;
use crate::state::AppState;
use crate::summary::summary_engine::commands::ModelManagerState;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ResetAppReport {
    pub removed_entries: usize,
    pub removed_models: bool,
    pub cleared_cache: bool,
    pub cleared_database: bool,
    pub deleted_recordings: bool,
}

#[derive(Debug, Clone, Default)]
pub struct ResetPaths {
    pub app_data_dir: Option<PathBuf>,
    pub app_cache_dir: Option<PathBuf>,
    pub app_local_data_dir: Option<PathBuf>,
    pub recordings_dir: Option<PathBuf>,
}

const KNOWN_AI_KEYCHAIN_PROVIDERS: [&str; 10] = [
    "openai",
    "claude",
    "anthropic",
    "google",
    "gemini",
    "groq",
    "openrouter",
    "ollama",
    "custom",
    "custom-openai",
];

const STORE_FILENAMES: [&str; 3] = [
    "onboarding-status.json",
    "store.json",
    "recording_preferences.json",
];

/// Validates that a recordings directory path is safe to delete recursively.
/// Rejects empty paths, filesystem roots, home directory itself, and top-level OS folders.
pub fn is_safe_recordings_dir(path: &Path) -> bool {
    let raw = path.to_string_lossy();
    if raw.trim().is_empty() {
        return false;
    }

    if path.parent().is_none() {
        return false;
    }

    if let Some(home) = dirs::home_dir() {
        if path == home {
            return false;
        }
        // Reject common top-level user directories directly (e.g. ~/Movies, ~/Documents, ~/Desktop)
        for protected_child in ["Desktop", "Documents", "Downloads", "Movies", "Music", "Pictures", "Library"] {
            if path == home.join(protected_child) {
                return false;
            }
        }
    }

    path.file_name().is_some()
}

/// Removes every file and subdirectory inside `dir`.
/// When `ignore_locked` is true (e.g. active WebView cache on Windows), skips entries
/// whose handles remain open until process exit/relaunch.
pub fn clear_directory_contents(dir: &Path, ignore_locked: bool) -> Result<usize, String> {
    if !dir.exists() {
        return Ok(0);
    }
    let entries = std::fs::read_dir(dir)
        .map_err(|e| format!("Failed reading directory '{}': {}", dir.display(), e))?;

    let mut removed = 0usize;
    for entry in entries {
        let entry = entry.map_err(|e| format!("Failed iterating '{}': {}", dir.display(), e))?;
        let path = entry.path();
        let file_type = entry
            .file_type()
            .map_err(|e| format!("Failed inspecting '{}': {}", path.display(), e))?;

        let result = if file_type.is_dir() {
            std::fs::remove_dir_all(&path)
        } else {
            std::fs::remove_file(&path)
        };

        match result {
            Ok(()) => removed += 1,
            Err(e) if ignore_locked => {
                warn!("Skipping locked entry '{}' during cleanup (will clear on relaunch): {}", path.display(), e);
            }
            Err(e) => {
                return Err(format!("Failed removing '{}': {}", path.display(), e));
            }
        }
    }

    Ok(removed)
}

/// Pure filesystem reset helper tested independently of Tauri runtime handles.
pub fn perform_filesystem_reset(
    paths: &ResetPaths,
    delete_recordings: bool,
) -> Result<ResetAppReport, String> {
    let mut removed_entries = 0usize;
    let mut removed_models = false;
    let mut cleared_cache = false;
    let mut cleared_database = false;
    let mut deleted_recordings = false;

    if let Some(ref data_dir) = paths.app_data_dir {
        if data_dir.join("models").exists() {
            removed_models = true;
        }
        if data_dir.join("meeting_minutes.sqlite").exists()
            || data_dir.join("meeting_minutes.sqlite-wal").exists()
            || data_dir.join("meeting_minutes.sqlite-shm").exists()
            || data_dir.join("meeting_minutes.db").exists()
        {
            cleared_database = true;
        }
        removed_entries += clear_directory_contents(data_dir, false)?;
    }

    if let Some(ref cache_dir) = paths.app_cache_dir {
        let should_clear = paths
            .app_data_dir
            .as_ref()
            .map(|d| d != cache_dir)
            .unwrap_or(true);
        if should_clear && cache_dir.exists() {
            removed_entries += clear_directory_contents(cache_dir, true)?;
            cleared_cache = true;
        }
    }

    if let Some(ref local_dir) = paths.app_local_data_dir {
        let distinct_from_data = paths
            .app_data_dir
            .as_ref()
            .map(|d| d != local_dir)
            .unwrap_or(true);
        let distinct_from_cache = paths
            .app_cache_dir
            .as_ref()
            .map(|c| c != local_dir)
            .unwrap_or(true);
        if distinct_from_data && distinct_from_cache && local_dir.exists() {
            removed_entries += clear_directory_contents(local_dir, true)?;
            cleared_cache = true;
        }
    }

    if delete_recordings {
        if let Some(ref rec_dir) = paths.recordings_dir {
            if is_safe_recordings_dir(rec_dir) && rec_dir.exists() {
                removed_entries += clear_directory_contents(rec_dir, false)?;
                deleted_recordings = true;
            }
        }
    }

    Ok(ResetAppReport {
        removed_entries,
        removed_models,
        cleared_cache,
        cleared_database,
        deleted_recordings,
    })
}

async fn cancel_active_downloads_and_sidecars<R: Runtime>(app: &AppHandle<R>) {
    // 1. Parakeet downloads
    let parakeet_engine = {
        let guard = crate::parakeet_engine::commands::PARAKEET_ENGINE.lock().unwrap();
        guard.as_ref().cloned()
    };
    if let Some(engine) = parakeet_engine {
        for model_name in ["parakeet-tdt-0.6b-v3-int8", "parakeet-tdt-0.6b-v2-int8"] {
            let _ = engine.cancel_download(model_name).await;
        }
    }

    // 2. Whisper downloads
    let whisper_engine = {
        let guard = crate::whisper_engine::commands::WHISPER_ENGINE.lock().unwrap();
        guard.as_ref().cloned()
    };
    if let Some(engine) = whisper_engine {
        if let Ok(models) = engine.discover_models().await {
            for model in models {
                let _ = engine.cancel_download(&model.name).await;
            }
        }
    }

    // 3. Built-in AI downloads & running sidecar
    if let Some(model_state) = app.try_state::<ModelManagerState>() {
        let manager_opt = {
            let mut lock = model_state.0.lock().await;
            lock.take()
        };
        if let Some(manager) = manager_opt {
            let models = manager.list_models().await;
            for model in models {
                let _ = manager.cancel_download(&model.name).await;
            }
        }
    }
    let _ = crate::summary::summary_engine::force_shutdown_sidecar().await;

    // 4. FFmpeg runtime download
    if let Some(ffmpeg_state) = app.try_state::<FfmpegStatusState>() {
        ffmpeg_state.cancel_flag.store(true, Ordering::SeqCst);
        ffmpeg_state.pause_flag.store(false, Ordering::SeqCst);
    }

    // 5. Clear cached engine instances so post-reset access starts clean
    {
        let mut guard = crate::parakeet_engine::commands::PARAKEET_ENGINE.lock().unwrap();
        *guard = None;
    }
    {
        let mut guard = crate::whisper_engine::commands::WHISPER_ENGINE.lock().unwrap();
        *guard = None;
    }
}

async fn clear_credentials_and_stores<R: Runtime>(app: &AppHandle<R>, state: &AppState) {
    // Delete calendar account tokens (both encrypted file store & OS Keychain if enabled)
    if let Ok(rows) = sqlx::query_as::<_, (String, String)>("SELECT provider, id FROM calendar_accounts")
        .fetch_all(state.db_manager.pool())
        .await
    {
        for (provider, account_id) in rows {
            let _ = crate::calendar::token_store::delete_tokens(&provider, &account_id);
            let kc_acct = crate::calendar::keychain::keychain_account_name(&provider, &account_id);
            let _ = crate::calendar::keychain::get_backend()
                .delete_password(crate::calendar::keychain::SERVICE_NAME, &kc_acct);
        }
    }
    let _ = crate::calendar::token_store::delete_all_tokens();

    // Clear saved AI provider API keys from Keychain
    for provider in KNOWN_AI_KEYCHAIN_PROVIDERS {
        let _ = crate::summary::keychain::delete_key(provider);
    }

    // Clear Tauri Store plugin files in memory & disk
    for filename in STORE_FILENAMES {
        if let Ok(store) = app.store(filename) {
            store.clear();
            let _ = store.save();
        }
    }
    let _ = crate::onboarding::reset_onboarding_status(app).await;
}

/// Resets all application data, caches, settings, connected accounts, and installed models
/// back to a fresh first-launch state. Call `relaunch_application` immediately afterward.
#[tauri::command]
pub async fn reset_application_data<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    delete_recordings: Option<bool>,
) -> Result<ResetAppReport, String> {
    if crate::audio::recording_commands::is_recording().await {
        return Err("Cannot reset while a recording is active. Stop the recording first.".to_string());
    }

    info!(
        "Starting full application reset (delete_recordings={})",
        delete_recordings.unwrap_or(false)
    );

    // Resolve saved recordings folder BEFORE removing recording_preferences.json
    let recordings_dir = crate::audio::storage::audio_dir(&app).await;

    // 1. Cancel active downloads & stop llama-helper sidecar
    cancel_active_downloads_and_sidecars(&app).await;

    // 2. Remove Keychain credentials, calendar tokens, and plugin stores
    clear_credentials_and_stores(&app, &state).await;

    // 3. Close SQLite pool so OS file handles (especially on Windows) release cleanly
    state.db_manager.pool().close().await;
    tokio::time::sleep(tokio::time::Duration::from_millis(75)).await;

    // 4. Delete app_data_dir (DB, models, logs, doodle cache, ffmpeg downloads, tokens, stores),
    //    app_cache_dir, app_local_data_dir, and optionally raw audio recordings
    let paths = ResetPaths {
        app_data_dir: app.path().app_data_dir().ok(),
        app_cache_dir: app.path().app_cache_dir().ok(),
        app_local_data_dir: app.path().app_local_data_dir().ok(),
        recordings_dir: Some(recordings_dir),
    };

    let report = perform_filesystem_reset(&paths, delete_recordings.unwrap_or(false))?;

    // 5. Clear WebView caches / cookies / storage when main window is open
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.clear_all_browsing_data();
    }

    info!("Application reset complete: {:?}", report);
    Ok(report)
}

#[tauri::command]
pub fn relaunch_application<R: Runtime>(app: AppHandle<R>) {
    info!("Relaunching Minomeet into fresh setup state...");
    app.restart();
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::TempDir;

    #[test]
    fn reset_wipes_app_data_models_and_caches_while_preserving_recordings_when_unchecked() {
        let temp = TempDir::new().unwrap();
        let data_dir = temp.path().join("app_data");
        let cache_dir = temp.path().join("app_cache");
        let local_dir = temp.path().join("app_local");
        let recordings_dir = temp.path().join("minomeet-recordings");

        std::fs::create_dir_all(data_dir.join("models/parakeet/parakeet-tdt-0.6b-v3-int8")).unwrap();
        std::fs::create_dir_all(data_dir.join("models/summary")).unwrap();
        std::fs::create_dir_all(data_dir.join("logs")).unwrap();
        std::fs::create_dir_all(data_dir.join("doodle")).unwrap();
        std::fs::create_dir_all(data_dir.join("ffmpeg")).unwrap();
        std::fs::create_dir_all(&cache_dir).unwrap();
        std::fs::create_dir_all(&local_dir).unwrap();
        std::fs::create_dir_all(recordings_dir.join("Meeting 1")).unwrap();

        std::fs::write(data_dir.join("meeting_minutes.sqlite"), b"db").unwrap();
        std::fs::write(data_dir.join("meeting_minutes.sqlite-wal"), b"wal").unwrap();
        std::fs::write(data_dir.join("meeting_minutes.sqlite-shm"), b"shm").unwrap();
        std::fs::write(data_dir.join("onboarding-status.json"), b"{}").unwrap();
        std::fs::write(data_dir.join("store.json"), b"{}").unwrap();
        std::fs::write(data_dir.join("recording_preferences.json"), b"{}").unwrap();
        std::fs::write(data_dir.join("calendar.key"), b"key").unwrap();
        std::fs::write(data_dir.join("calendar_tokens.enc"), b"enc").unwrap();
        std::fs::write(
            data_dir.join("models/parakeet/parakeet-tdt-0.6b-v3-int8/encoder-model.int8.onnx"),
            b"onnx",
        )
        .unwrap();
        std::fs::write(data_dir.join("models/summary/Qwen3.5-4B-Q4_K_M.gguf"), b"gguf").unwrap();
        std::fs::write(data_dir.join("models/ggml-base.bin"), b"whisper").unwrap();
        std::fs::write(cache_dir.join("http_cache.bin"), b"cache").unwrap();
        std::fs::write(local_dir.join("webview_cache.dat"), b"webview").unwrap();
        std::fs::write(recordings_dir.join("Meeting 1/audio.wav"), b"wav").unwrap();

        let paths = ResetPaths {
            app_data_dir: Some(data_dir.clone()),
            app_cache_dir: Some(cache_dir.clone()),
            app_local_data_dir: Some(local_dir.clone()),
            recordings_dir: Some(recordings_dir.clone()),
        };

        let report = perform_filesystem_reset(&paths, false).unwrap();

        assert!(report.removed_models);
        assert!(report.cleared_database);
        assert!(report.cleared_cache);
        assert!(!report.deleted_recordings);
        assert_eq!(std::fs::read_dir(&data_dir).unwrap().count(), 0);
        assert_eq!(std::fs::read_dir(&cache_dir).unwrap().count(), 0);
        assert_eq!(std::fs::read_dir(&local_dir).unwrap().count(), 0);
        assert!(recordings_dir.join("Meeting 1/audio.wav").exists());
    }

    #[test]
    fn reset_deletes_recordings_when_explicitly_requested() {
        let temp = TempDir::new().unwrap();
        let data_dir = temp.path().join("app_data");
        let recordings_dir = temp.path().join("minomeet-recordings");
        std::fs::create_dir_all(&data_dir).unwrap();
        std::fs::create_dir_all(recordings_dir.join("Meeting 1")).unwrap();
        std::fs::write(data_dir.join("meeting_minutes.sqlite"), b"db").unwrap();
        std::fs::write(recordings_dir.join("Meeting 1/audio.wav"), b"wav").unwrap();

        let paths = ResetPaths {
            app_data_dir: Some(data_dir.clone()),
            app_cache_dir: None,
            app_local_data_dir: None,
            recordings_dir: Some(recordings_dir.clone()),
        };

        let report = perform_filesystem_reset(&paths, true).unwrap();
        assert!(report.deleted_recordings);
        assert_eq!(std::fs::read_dir(&data_dir).unwrap().count(), 0);
        assert_eq!(std::fs::read_dir(&recordings_dir).unwrap().count(), 0);
    }

    #[test]
    fn is_safe_recordings_dir_rejects_root_and_home() {
        assert!(!is_safe_recordings_dir(Path::new("/")));
        assert!(!is_safe_recordings_dir(Path::new("")));
        if let Some(home) = dirs::home_dir() {
            assert!(!is_safe_recordings_dir(&home));
            assert!(!is_safe_recordings_dir(&home.join("Movies")));
            assert!(is_safe_recordings_dir(&home.join("Movies/minomeet-recordings")));
        }
    }
}
