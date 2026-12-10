// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use crate::parakeet_engine::parakeet_engine::{is_download_cancelled, CancelDownloadOutcome};
use crate::parakeet_engine::{DownloadProgress, ModelInfo, ParakeetEngine};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri::{command, AppHandle, Emitter, Manager, Runtime};

// Global parakeet engine
pub static PARAKEET_ENGINE: Mutex<Option<Arc<ParakeetEngine>>> = Mutex::new(None);

// Global models directory path (set during app initialization)
static MODELS_DIR: Mutex<Option<PathBuf>> = Mutex::new(None);

/// Initialize the models directory path using app_data_dir
/// This should be called during app setup before parakeet_init
pub fn set_models_directory<R: Runtime>(app: &AppHandle<R>) {
    let app_data_dir = app.path().app_data_dir()
        .expect("Failed to get app data dir");

    let models_dir = app_data_dir.join("models");

    // Create directory if it doesn't exist
    if !models_dir.exists() {
        if let Err(e) = std::fs::create_dir_all(&models_dir) {
            log::error!("Failed to create models directory: {}", e);
            return;
        }
    }

    log::info!("Parakeet models directory set to: {}", models_dir.display());

    let mut guard = MODELS_DIR.lock().unwrap();
    *guard = Some(models_dir);
}

/// Get the configured models directory
fn get_models_directory() -> Option<PathBuf> {
    MODELS_DIR.lock().unwrap().clone()
}

#[command]
pub async fn parakeet_init() -> Result<(), String> {
    let mut guard = PARAKEET_ENGINE.lock().unwrap();
    if guard.is_some() {
        return Ok(());
    }

    let models_dir = get_models_directory();
    let engine = ParakeetEngine::new_with_models_dir(models_dir)
        .map_err(|e| format!("Failed to initialize Parakeet engine: {}", e))?;
    *guard = Some(Arc::new(engine));
    Ok(())
}

#[command]
pub async fn parakeet_get_available_models() -> Result<Vec<ModelInfo>, String> {
    let engine = {
        let guard = PARAKEET_ENGINE.lock().unwrap();
        guard.as_ref().cloned()
    };

    let engine = match engine {
        Some(e) => e,
        None => {
            log::info!("Parakeet engine not yet initialized, running parakeet_init()");
            parakeet_init().await?;
            let guard = PARAKEET_ENGINE.lock().unwrap();
            guard
                .as_ref()
                .cloned()
                .ok_or_else(|| "Failed to obtain Parakeet engine after initialization".to_string())?
        }
    };

    engine
        .discover_models()
        .await
        .map_err(|e| format!("Failed to discover Parakeet models: {}", e))
}

#[command]
pub async fn parakeet_load_model<R: Runtime>(
    app_handle: AppHandle<R>,
    model_name: String
) -> Result<(), String> {
    let engine = {
        let guard = PARAKEET_ENGINE.lock().unwrap();
        guard.as_ref().cloned()
    };

    if let Some(engine) = engine {
        // Emit model loading started event
        if let Err(e) = app_handle.emit(
            "parakeet-model-loading-started",
            serde_json::json!({
                "modelName": model_name
            }),
        ) {
            log::error!("Failed to emit parakeet-model-loading-started event: {}", e);
        }

        let result = engine
            .load_model(&model_name)
            .await
            .map_err(|e| format!("Failed to load Parakeet model: {}", e));

        // Emit model loading completed/failed event
        if result.is_ok() {
            if let Err(e) = app_handle.emit(
                "parakeet-model-loading-completed",
                serde_json::json!({
                    "modelName": model_name
                }),
            ) {
                log::error!("Failed to emit parakeet-model-loading-completed event: {}", e);
            }
        } else if let Err(ref error) = result {
            if let Err(e) = app_handle.emit(
                "parakeet-model-loading-failed",
                serde_json::json!({
                    "modelName": model_name,
                    "error": error
                }),
            ) {
                log::error!("Failed to emit parakeet-model-loading-failed event: {}", e);
            }
        }

        result
    } else {
        Err("Parakeet engine not initialized".to_string())
    }
}

#[command]
pub async fn parakeet_get_current_model() -> Result<Option<String>, String> {
    let engine = {
        let guard = PARAKEET_ENGINE.lock().unwrap();
        guard.as_ref().cloned()
    };

    if let Some(engine) = engine {
        Ok(engine.get_current_model().await)
    } else {
        Err("Parakeet engine not initialized".to_string())
    }
}

#[command]
pub async fn parakeet_is_model_loaded() -> Result<bool, String> {
    let engine = {
        let guard = PARAKEET_ENGINE.lock().unwrap();
        guard.as_ref().cloned()
    };

    if let Some(engine) = engine {
        Ok(engine.is_model_loaded().await)
    } else {
        Err("Parakeet engine not initialized".to_string())
    }
}

#[command]
pub async fn parakeet_has_available_models() -> Result<bool, String> {
    let engine = {
        let guard = PARAKEET_ENGINE.lock().unwrap();
        guard.as_ref().cloned()
    };

    if let Some(engine) = engine {
        let models = engine
            .discover_models()
            .await
            .map_err(|e| format!("Failed to discover Parakeet models: {}", e))?;

        // Check if at least one model is available
        let available_models: Vec<_> = models
            .iter()
            .filter(|model| matches!(model.status, crate::parakeet_engine::ModelStatus::Available))
            .collect();

        Ok(!available_models.is_empty())
    } else {
        Ok(false)
    }
}

#[command]
pub async fn parakeet_validate_model_ready() -> Result<String, String> {
    let engine = {
        let guard = PARAKEET_ENGINE.lock().unwrap();
        guard.as_ref().cloned()
    };

    if let Some(engine) = engine {
        // Check if a model is currently loaded
        if engine.is_model_loaded().await {
            if let Some(current_model) = engine.get_current_model().await {
                return Ok(current_model);
            }
        }

        // No model loaded, check if any models are available to load
        let models = engine
            .discover_models()
            .await
            .map_err(|e| format!("Failed to discover Parakeet models: {}", e))?;

        let available_models: Vec<_> = models
            .iter()
            .filter(|model| matches!(model.status, crate::parakeet_engine::ModelStatus::Available))
            .collect();

        if available_models.is_empty() {
            return Err(
                "No Parakeet models are available. Please download a model to enable fast transcription."
                    .to_string(),
            );
        }

        // Try to load the first available model (prefer int8 for speed)
        let first_model = available_models.iter()
            .find(|m| m.quantization == crate::parakeet_engine::QuantizationType::Int8)
            .or_else(|| available_models.first())
            .unwrap();

        engine
            .load_model(&first_model.name)
            .await
            .map_err(|e| format!("Failed to load Parakeet model {}: {}", first_model.name, e))?;

        Ok(first_model.name.clone())
    } else {
        Err("Parakeet engine not initialized".to_string())
    }
}

/// Internal version of parakeet_validate_model_ready that respects user's transcript config
/// This matches whisper_validate_model_ready_with_config for consistency
pub async fn parakeet_validate_model_ready_with_config<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
) -> Result<String, String> {
    let engine = {
        let guard = PARAKEET_ENGINE.lock().unwrap();
        guard.as_ref().cloned()
    };

    if let Some(engine) = engine {
        let eff_cfg = crate::audio::transcription::engine::resolve_effective_transcript_config(app).await;
        let model_to_load = if eff_cfg.provider == "parakeet" && !eff_cfg.model.is_empty() {
            Some(eff_cfg.model)
        } else {
            None
        };

        if engine.is_model_loaded().await {
            if let Some(current_model) = engine.get_current_model().await {
                if model_to_load.as_deref() == Some(current_model.as_str()) || model_to_load.is_none() {
                    log::info!("Parakeet model already loaded and matches target: {}", current_model);
                    return Ok(current_model);
                }
                let _ = engine.unload_model().await;
            }
        }

        // Check available models
        let models = engine
            .discover_models()
            .await
            .map_err(|e| format!("Failed to discover Parakeet models: {}", e))?;

        let available_models: Vec<_> = models
            .iter()
            .filter(|model| matches!(model.status, crate::parakeet_engine::ModelStatus::Available))
            .collect();

        if available_models.is_empty() {
            return Err(
                "No Parakeet models are available. Please download a model to enable fast transcription."
                    .to_string(),
            );
        }

        let has_override = crate::interpreter::session::stt_engine_override().is_some();
        let model_name = if let Some(configured_model) = model_to_load {
            if available_models.iter().any(|m| m.name == configured_model) {
                log::info!("Loading target Parakeet model: {}", configured_model);
                configured_model
            } else if has_override {
                return Err(format!(
                    "Selected Parakeet model '{}' is not installed. Download it inside the AI Interpreter popup.",
                    configured_model
                ));
            } else {
                available_models
                    .iter()
                    .find(|m| m.quantization == crate::parakeet_engine::QuantizationType::Int8)
                    .or_else(|| available_models.first())
                    .unwrap()
                    .name
                    .clone()
            }
        } else {
            available_models
                .iter()
                .find(|m| m.quantization == crate::parakeet_engine::QuantizationType::Int8)
                .or_else(|| available_models.first())
                .unwrap()
                .name
                .clone()
        };

        engine
            .load_model(&model_name)
            .await
            .map_err(|e| format!("Failed to load Parakeet model {}: {}", model_name, e))?;

        Ok(model_name)
    } else {
        Err("Parakeet engine not initialized".to_string())
    }
}

#[command]
pub async fn parakeet_transcribe_audio(audio_data: Vec<f32>) -> Result<String, String> {
    let engine = {
        let guard = PARAKEET_ENGINE.lock().unwrap();
        guard.as_ref().cloned()
    };

    if let Some(engine) = engine {
        engine
            .transcribe_audio(audio_data)
            .await
            .map_err(|e| format!("Parakeet transcription failed: {}", e))
    } else {
        Err("Parakeet engine not initialized".to_string())
    }
}

#[command]
pub async fn parakeet_get_models_directory() -> Result<String, String> {
    let engine = {
        let guard = PARAKEET_ENGINE.lock().unwrap();
        guard.as_ref().cloned()
    };

    if let Some(engine) = engine {
        let path = engine.get_models_directory().await;
        Ok(path.to_string_lossy().to_string())
    } else {
        Err("Parakeet engine not initialized".to_string())
    }
}

#[command]
pub async fn parakeet_download_model<R: Runtime>(
    app_handle: AppHandle<R>,
    model_name: String,
) -> Result<(), String> {
    let engine = {
        let guard = PARAKEET_ENGINE.lock().unwrap();
        guard.as_ref().cloned()
    };

    if let Some(engine) = engine {
        // Create progress callback that emits detailed events
        let app_handle_clone = app_handle.clone();
        let model_name_clone = model_name.clone();

        let progress_callback = Box::new(move |progress: DownloadProgress| {
            log::info!(
                "Parakeet download progress for {}: {:.1} MB / {:.1} MB ({:.1} MB/s) - {}%",
                model_name_clone, progress.downloaded_mb, progress.total_mb,
                progress.speed_mbps, progress.percent
            );

            // Emit download progress event with detailed info
            if let Err(e) = app_handle_clone.emit(
                "parakeet-model-download-progress",
                serde_json::json!({
                    "modelName": model_name_clone,
                    "progress": progress.percent,
                    "downloaded_bytes": progress.downloaded_bytes,
                    "total_bytes": progress.total_bytes,
                    "downloaded_mb": progress.downloaded_mb,
                    "total_mb": progress.total_mb,
                    "speed_mbps": progress.speed_mbps,
                    "status": "downloading"
                }),
            ) {
                log::error!("Failed to emit parakeet download progress event: {}", e);
            }
        });

        // Ensure models are discovered before downloading
        // This populates available_models so we don't get "Model not found" error
        if let Err(e) = engine.discover_models().await {
            log::warn!("Failed to discover models before download: {}", e);
            // Continue anyway, maybe it will work if the model is already known
        }

        let result = engine
            .download_model_detailed(&model_name, Some(progress_callback))
            .await;

        match result {
            Ok(()) => {
                // Emit final completion progress event
                let _ = app_handle.emit(
                    "parakeet-model-download-progress",
                    serde_json::json!({
                        "modelName": model_name,
                        "progress": 100,
                        "downloaded_mb": 670.0,
                        "total_mb": 670.0,
                        "speed_mbps": 0.0,
                        "status": "completed"
                    }),
                );

                // Emit completion event
                if let Err(e) = app_handle.emit(
                    "parakeet-model-download-complete",
                    serde_json::json!({
                        "modelName": model_name
                    }),
                ) {
                    log::error!("Failed to emit parakeet download complete event: {}", e);
                }

                // Update tray menu to reflect model is now available
                log::info!("Parakeet model download complete - updating tray menu");
                crate::tray::update_tray_menu(&app_handle);

                Ok(())
            }
            Err(error) if is_download_cancelled(&error) => {
                if let Err(emit_error) = app_handle.emit(
                    "parakeet-model-download-progress",
                    serde_json::json!({
                        "modelName": model_name,
                        "progress": 0,
                        "status": "cancelled"
                    }),
                ) {
                    log::error!(
                        "Failed to emit Parakeet cancellation event: {}",
                        emit_error
                    );
                }
                log::info!("Parakeet download cancelled: {}", model_name);
                Ok(())
            }
            Err(error) => {
                if let Err(emit_error) = app_handle.emit(
                    "parakeet-model-download-error",
                    serde_json::json!({
                        "modelName": model_name,
                        "error": error.to_string()
                    }),
                ) {
                    log::error!("Failed to emit parakeet download error event: {}", emit_error);
                }
                Err(format!("Failed to download Parakeet model: {}", error))
            }
        }
    } else {
        Err("Parakeet engine not initialized".to_string())
    }
}

#[command]
pub async fn parakeet_cancel_download(
    model_name: String,
) -> Result<CancelDownloadOutcome, String> {
    let engine = {
        let guard = PARAKEET_ENGINE.lock().unwrap();
        guard.as_ref().cloned()
    };

    let engine = engine.ok_or_else(|| "Parakeet engine not initialized".to_string())?;
    engine
        .cancel_download(&model_name)
        .await
        .map_err(|error| format!("Failed to cancel Parakeet download: {}", error))
}

#[command]
pub async fn parakeet_retry_download<R: Runtime>(
    app_handle: AppHandle<R>,
    model_name: String,
) -> Result<(), String> {
    log::info!("Retrying download for: {}", model_name);

    let engine = {
        let guard = PARAKEET_ENGINE.lock().unwrap();
        guard.as_ref().cloned()
    };

    if engine.is_some() {
        // Retry uses the normal download entrypoint, whose owner reservation rejects
        // a second writer until cancellation cleanup has completed.
        parakeet_download_model(app_handle, model_name).await
    } else {
        Err("Parakeet engine not initialized".to_string())
    }
}

#[command]
pub async fn parakeet_delete_corrupted_model(model_name: String) -> Result<String, String> {
    let engine = {
        let guard = PARAKEET_ENGINE.lock().unwrap();
        guard.as_ref().cloned()
    };

    if let Some(engine) = engine {
        engine
            .delete_model(&model_name)
            .await
            .map_err(|e| format!("Failed to delete Parakeet model: {}", e))
    } else {
        Err("Parakeet engine not initialized".to_string())
    }
}

/// Open the Parakeet models folder in the system file explorer
#[command]
pub async fn open_parakeet_models_folder() -> Result<(), String> {
    let models_dir = get_models_directory()
        .ok_or_else(|| "Parakeet models directory not initialized".to_string())?
        .join("parakeet");

    // Ensure directory exists before trying to open it
    if !models_dir.exists() {
        std::fs::create_dir_all(&models_dir)
            .map_err(|e| format!("Failed to create directory: {}", e))?;
    }

    let folder_path = models_dir.to_string_lossy().to_string();

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(&folder_path)
            .spawn()
            .map_err(|e| format!("Failed to open folder: {}", e))?;
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&folder_path)
            .spawn()
            .map_err(|e| format!("Failed to open folder: {}", e))?;
    }

    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(&folder_path)
            .spawn()
            .map_err(|e| format!("Failed to open folder: {}", e))?;
    }

    log::info!("Opened Parakeet models folder: {}", folder_path);
    Ok(())
}

#[cfg(test)]
mod command_tests {
    use super::*;

    static COMMANDS_TEST_MUTEX: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

    #[tokio::test]
    async fn model_commands_cover_uninitialized_and_empty_engine_states() {
        let _serial = COMMANDS_TEST_MUTEX.lock().await;
        struct RestoreCommandGlobals {
            engine: Option<Arc<ParakeetEngine>>,
            models_dir: Option<PathBuf>,
        }
        impl Drop for RestoreCommandGlobals {
            fn drop(&mut self) {
                *PARAKEET_ENGINE.lock().unwrap() = self.engine.take();
                *MODELS_DIR.lock().unwrap() = self.models_dir.take();
            }
        }

        let previous_engine = PARAKEET_ENGINE.lock().unwrap().take();
        let previous_models_dir = MODELS_DIR.lock().unwrap().take();
        let _restore = RestoreCommandGlobals {
            engine: previous_engine,
            models_dir: previous_models_dir,
        };

        let root = tempfile::tempdir().unwrap();
        let models_dir = root.path().join("models");
        std::fs::create_dir_all(&models_dir).unwrap();
        *MODELS_DIR.lock().unwrap() = Some(models_dir.clone());
        let app = tauri::test::mock_app();

        assert_eq!(
            parakeet_get_current_model().await.unwrap_err(),
            "Parakeet engine not initialized"
        );
        assert_eq!(
            parakeet_is_model_loaded().await.unwrap_err(),
            "Parakeet engine not initialized"
        );
        assert!(!parakeet_has_available_models().await.unwrap());
        assert_eq!(
            parakeet_validate_model_ready().await.unwrap_err(),
            "Parakeet engine not initialized"
        );
        assert_eq!(
            parakeet_get_models_directory().await.unwrap_err(),
            "Parakeet engine not initialized"
        );
        assert_eq!(
            parakeet_transcribe_audio(vec![]).await.unwrap_err(),
            "Parakeet engine not initialized"
        );
        assert_eq!(
            parakeet_cancel_download("parakeet-tdt-0.6b-v3-int8".into())
                .await
                .unwrap_err(),
            "Parakeet engine not initialized"
        );
        assert_eq!(
            parakeet_delete_corrupted_model("unknown".into())
                .await
                .unwrap_err(),
            "Parakeet engine not initialized"
        );
        assert_eq!(
            parakeet_load_model(app.handle().clone(), "unknown".into())
                .await
                .unwrap_err(),
            "Parakeet engine not initialized"
        );
        assert_eq!(
            parakeet_download_model(app.handle().clone(), "unknown".into())
                .await
                .unwrap_err(),
            "Parakeet engine not initialized"
        );
        assert_eq!(
            parakeet_retry_download(app.handle().clone(), "unknown".into())
                .await
                .unwrap_err(),
            "Parakeet engine not initialized"
        );

        let models = parakeet_get_available_models().await.unwrap();
        assert_eq!(models.len(), 2);
        assert!(models
            .iter()
            .all(|model| matches!(model.status, crate::parakeet_engine::ModelStatus::Missing)));
        assert!(parakeet_init().await.is_ok());
        assert_eq!(
            parakeet_get_models_directory().await.unwrap(),
            models_dir.join("parakeet").to_string_lossy()
        );
        assert_eq!(parakeet_get_current_model().await.unwrap(), None);
        assert!(!parakeet_is_model_loaded().await.unwrap());
        assert!(!parakeet_has_available_models().await.unwrap());
        assert!(parakeet_validate_model_ready()
            .await
            .unwrap_err()
            .contains("No Parakeet models are available"));
        assert_eq!(
            parakeet_cancel_download("parakeet-tdt-0.6b-v3-int8".into())
                .await
                .unwrap(),
            CancelDownloadOutcome::Cancelled
        );

        let app_dir = tempfile::tempdir().unwrap();
        let db_manager = crate::database::manager::DatabaseManager::new(
            app_dir.path().join("app.sqlite").to_str().unwrap(),
            app_dir.path().join("legacy.db").to_str().unwrap(),
        )
        .await
        .unwrap();
        let managed_app = tauri::test::mock_builder()
            .plugin(tauri_plugin_store::Builder::default().build())
            .build(tauri::test::mock_context(tauri::test::noop_assets()))
            .unwrap();
        managed_app.manage(crate::state::AppState { db_manager });
        assert!(
            parakeet_validate_model_ready_with_config(managed_app.handle())
                .await
                .unwrap_err()
                .contains("No Parakeet models are available")
        );
        assert!(
            parakeet_load_model(managed_app.handle().clone(), "unknown".into())
                .await
                .unwrap_err()
                .contains("Failed to load Parakeet model")
        );
        assert!(
            parakeet_download_model(managed_app.handle().clone(), "unknown".into())
                .await
                .unwrap_err()
                .contains("Failed to download Parakeet model")
        );
        assert!(
            parakeet_retry_download(managed_app.handle().clone(), "unknown".into())
                .await
                .unwrap_err()
                .contains("Failed to download Parakeet model")
        );
        assert!(parakeet_delete_corrupted_model("unknown".into())
            .await
            .unwrap_err()
            .contains("Failed to delete Parakeet model"));
    }
}
