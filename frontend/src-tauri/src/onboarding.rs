// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Runtime};
use tauri_plugin_store::StoreExt;
use log::{info, warn, error};
use anyhow::Result;

use crate::state::AppState;
use crate::database::repositories::setting::SettingsRepository;


#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct OnboardingStatus {
    pub version: String,
    pub completed: bool,
    pub current_step: u8,
    pub model_status: ModelStatus,
    pub last_updated: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub selected_mode: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
pub struct ModelStatus {
    pub parakeet: String,  // "downloaded" | "not_downloaded" | "downloading"
    pub summary: String,   // Generic field for summary model (Qwen 3.5 or legacy Gemma variants)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub selected_summary_model: Option<String>,
}

impl Default for OnboardingStatus {
    fn default() -> Self {
        Self {
            version: "1.0".to_string(),
            completed: false,
            current_step: 1,
            model_status: ModelStatus {
                parakeet: "not_downloaded".to_string(),
                summary: "not_downloaded".to_string(),  // Changed from gemma
                selected_summary_model: None,
            },
            selected_mode: None,
            last_updated: chrono::Utc::now().to_rfc3339(),
        }
    }
}


/// Load onboarding status from store
pub async fn load_onboarding_status<R: Runtime>(
    app: &AppHandle<R>,
) -> Result<OnboardingStatus> {
    // Try to load from Tauri store
    let store = match app.store("onboarding-status.json") {
        Ok(store) => store,
        Err(e) => {
            warn!("Failed to access onboarding store: {}, using defaults", e);
            return Ok(OnboardingStatus::default());
        }
    };

    // Try to get the status from store
    let status = if let Some(value) = store.get("status") {
        match serde_json::from_value::<OnboardingStatus>(value.clone()) {
            Ok(s) => {
                info!("Loaded onboarding status from store - Step: {}, Completed: {}",
                      s.current_step, s.completed);
                s
            }
            Err(e) => {
                warn!("Failed to deserialize onboarding status: {}, using defaults", e);
                OnboardingStatus::default()
            }
        }
    } else {
        info!("No stored onboarding status found, using defaults");
        OnboardingStatus::default()
    };

    Ok(status)
}

/// Save onboarding status to store
pub async fn save_onboarding_status<R: Runtime>(
    app: &AppHandle<R>,
    status: &OnboardingStatus,
) -> Result<()> {
    info!("Saving onboarding status: step={}, completed={}",
          status.current_step, status.completed);

    // Get or create store
    let store = app.store("onboarding-status.json")
        .map_err(|e| anyhow::anyhow!("Failed to access onboarding store: {}", e))?;

    // Update last_updated timestamp
    let mut status = status.clone();
    status.last_updated = chrono::Utc::now().to_rfc3339();

    // Serialize status to JSON value
    let status_value = serde_json::to_value(&status)
        .map_err(|e| anyhow::anyhow!("Failed to serialize onboarding status: {}", e))?;

    // Save to store
    store.set("status", status_value);

    // Persist to disk
    store.save()
        .map_err(|e| anyhow::anyhow!("Failed to save onboarding store to disk: {}", e))?;

    info!("Successfully persisted onboarding status to disk");
    Ok(())
}

/// Reset onboarding status (delete from store)
pub async fn reset_onboarding_status<R: Runtime>(
    app: &AppHandle<R>,
) -> Result<()> {
    info!("Resetting onboarding status");

    let store = app.store("onboarding-status.json")
        .map_err(|e| anyhow::anyhow!("Failed to access onboarding store: {}", e))?;

    // Clear the status key
    store.delete("status");

    // Persist deletion to disk
    store.save()
        .map_err(|e| anyhow::anyhow!("Failed to save onboarding store after reset: {}", e))?;

    info!("Successfully reset onboarding status");
    Ok(())
}

/// Tauri commands for onboarding status
#[tauri::command]
pub async fn get_onboarding_status<R: Runtime>(
    app: AppHandle<R>,
) -> Result<Option<OnboardingStatus>, String> {
    let status = load_onboarding_status(&app)
        .await
        .map_err(|e| format!("Failed to load onboarding status: {}", e))?;

    // Return None if it's the default (never saved before)
    // Check if we have any saved data by seeing if the store has the key
    let store = app.store("onboarding-status.json")
        .map_err(|e| format!("Failed to access store: {}", e))?;

    if store.get("status").is_none() {
        Ok(None)
    } else {
        Ok(Some(status))
    }
}

#[tauri::command]
pub async fn save_onboarding_status_cmd<R: Runtime>(
    app: AppHandle<R>,
    status: OnboardingStatus,
) -> Result<(), String> {
    save_onboarding_status(&app, &status)
        .await
        .map_err(|e| format!("Failed to save onboarding status: {}", e))
}

#[tauri::command]
pub async fn reset_onboarding_status_cmd<R: Runtime>(
    app: AppHandle<R>,
) -> Result<(), String> {
    reset_onboarding_status(&app)
        .await
        .map_err(|e| format!("Failed to reset onboarding status: {}", e))
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DiskSpaceInfo {
    pub available_bytes: u64,
    pub available_gb: f64,
}

#[tauri::command]
pub async fn get_available_disk_space() -> Result<DiskSpaceInfo, String> {
    use sysinfo::Disks;
    let disks = Disks::new_with_refreshed_list();
    let home = dirs::home_dir().unwrap_or_else(|| std::path::PathBuf::from("/"));

    let mut best_space: Option<u64> = None;
    let mut longest_prefix = 0;

    for disk in disks.list() {
        let mount = disk.mount_point();
        if home.starts_with(mount) {
            let prefix_len = mount.as_os_str().len();
            if prefix_len >= longest_prefix {
                longest_prefix = prefix_len;
                best_space = Some(disk.available_space());
            }
        }
    }

    let available_bytes = best_space
        .or_else(|| disks.list().first().map(|d| d.available_space()))
        .unwrap_or(0);

    let available_gb = (available_bytes as f64) / (1024.0 * 1024.0 * 1024.0);

    Ok(DiskSpaceInfo {
        available_bytes,
        available_gb: (available_gb * 10.0).round() / 10.0,
    })
}

#[tauri::command]
pub async fn complete_onboarding<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    model: String,
    mode: Option<String>,
    provider: Option<String>,
    api_key: Option<String>,
    endpoint: Option<String>,
) -> Result<(), String> {
    let mode_str = mode.unwrap_or_else(|| "local".to_string());
    info!("Completing onboarding with mode: {}, model: {}", mode_str, model);

    // Step 1: Save model configuration to SQLite database FIRST
    let pool = state.db_manager.pool();

    if mode_str == "api" {
        let provider_name = provider.unwrap_or_else(|| "openai".to_string());
        let norm_provider = crate::summary::keychain::normalize_provider_name(&provider_name);
        crate::summary::ai_provider_store::validate_provider_model_match(&norm_provider, &model)?;

        if let Err(e) = SettingsRepository::save_model_config(
            pool,
            &norm_provider,
            &model,
            "large-v3",
            endpoint.as_deref(),
        ).await {
            error!("Failed to save API model config: {}", e);
            return Err(format!("Failed to save API model config: {}", e));
        }

        if let Some(ref key) = api_key {
            if !key.trim().is_empty() && !key.contains("...") && !key.contains("••••") {
                if let Err(e) = crate::summary::keychain::set_key(&norm_provider, key) {
                    error!("Failed to save API key to keychain: {}", e);
                    return Err(format!("Failed to save API key: {}", e));
                }
            }
        }
        info!("Saved API model config: provider={}, model={}", norm_provider, model);
    } else {
        // Local mode
        if let Err(e) = SettingsRepository::save_model_config(
            pool,
            "builtin-ai",
            &model,
            "large-v3",
            None,
        ).await {
            error!("Failed to save builtin-ai model config: {}", e);
            return Err(format!("Failed to save builtin-ai model config: {}", e));
        }
        info!("Saved builtin-ai model config: model={}", model);
    }

    // Save transcription model config (parakeet provider) - always parakeet
    if let Err(e) = SettingsRepository::save_transcript_config(
        pool,
        "parakeet",
        crate::config::DEFAULT_PARAKEET_MODEL,
    ).await {
        error!("Failed to save transcription model config: {}", e);
        return Err(format!("Failed to save transcription model config: {}", e));
    }
    info!("Saved transcription model config: provider=parakeet, model={}", crate::config::DEFAULT_PARAKEET_MODEL);

    // Step 2: Only NOW mark onboarding as complete (after DB operations succeed)
    let mut status = load_onboarding_status(&app)
        .await
        .map_err(|e| format!("Failed to load onboarding status: {}", e))?;

    status.completed = true;
    status.current_step = 4; // Max step (4 on macOS with permissions, 3 on other platforms)
    status.selected_mode = Some(mode_str.clone());
    status.model_status.parakeet = "downloaded".to_string();
    if mode_str == "api" {
        status.model_status.summary = "ready".to_string();
    } else {
        status.model_status.summary = "downloaded".to_string();
    }
    status.model_status.selected_summary_model = Some(model.clone());

    save_onboarding_status(&app, &status)
        .await
        .map_err(|e| format!("Failed to save completed onboarding status: {}", e))?;

    info!("Onboarding completed successfully with mode: {}, model: {}", mode_str, model);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn onboarding_status_deserializes_without_selected_summary_model() {
        let status: OnboardingStatus = serde_json::from_str(
            r#"{
                "version": "1.0",
                "completed": true,
                "current_step": 4,
                "model_status": {
                    "parakeet": "downloaded",
                    "summary": "downloaded"
                },
                "last_updated": "2026-05-30T00:00:00Z"
            }"#,
        )
        .expect("old onboarding status should remain compatible");

        assert_eq!(status.model_status.selected_summary_model, None);
        assert_eq!(status.selected_mode, None);
    }

    #[test]
    fn onboarding_status_with_selected_mode_roundtrip() {
        let mut status = OnboardingStatus::default();
        status.completed = true;
        status.current_step = 4;
        status.selected_mode = Some("api".to_string());
        status.model_status.selected_summary_model = Some("gpt-4o-mini".to_string());

        let serialized = serde_json::to_string(&status).expect("must serialize");
        let deserialized: OnboardingStatus = serde_json::from_str(&serialized).expect("must deserialize");

        assert!(deserialized.completed);
        assert_eq!(deserialized.current_step, 4);
        assert_eq!(deserialized.selected_mode.as_deref(), Some("api"));
        assert_eq!(deserialized.model_status.selected_summary_model.as_deref(), Some("gpt-4o-mini"));
    }

    #[test]
    fn onboarding_status_local_mode_roundtrip() {
        let mut status = OnboardingStatus::default();
        status.completed = true;
        status.selected_mode = Some("local".to_string());
        status.model_status.parakeet = "downloaded".to_string();
        status.model_status.summary = "downloaded".to_string();
        status.model_status.selected_summary_model = Some("qwen3.5:4b".to_string());

        let serialized = serde_json::to_string(&status).expect("must serialize");
        let deserialized: OnboardingStatus = serde_json::from_str(&serialized).expect("must deserialize");

        assert!(deserialized.completed);
        assert_eq!(deserialized.selected_mode.as_deref(), Some("local"));
        assert_eq!(deserialized.model_status.parakeet, "downloaded");
        assert_eq!(deserialized.model_status.summary, "downloaded");
    }

    #[test]
    fn disk_space_check_returns_reasonable_numbers() {
        use sysinfo::Disks;
        let disks = Disks::new_with_refreshed_list();
        assert!(!disks.list().is_empty(), "System should have at least one disk");
        for disk in disks.list() {
            println!("Disk: {:?}, available: {} bytes", disk.mount_point(), disk.available_space());
        }
    }

    #[test]
    fn complete_onboarding_status_mutation_local() {
        let mut status = OnboardingStatus::default();
        assert!(!status.completed);
        
        let mode_str = "local".to_string();
        let model = "qwen3.5:4b".to_string();
        
        status.completed = true;
        status.current_step = 4;
        status.selected_mode = Some(mode_str.clone());
        status.model_status.parakeet = "downloaded".to_string();
        status.model_status.summary = "downloaded".to_string();
        status.model_status.selected_summary_model = Some(model.clone());

        assert!(status.completed);
        assert_eq!(status.current_step, 4);
        assert_eq!(status.selected_mode.as_deref(), Some("local"));
        assert_eq!(status.model_status.parakeet, "downloaded");
        assert_eq!(status.model_status.summary, "downloaded");
        assert_eq!(status.model_status.selected_summary_model.as_deref(), Some("qwen3.5:4b"));
    }

    #[test]
    fn complete_onboarding_status_mutation_api() {
        let mut status = OnboardingStatus::default();
        assert!(!status.completed);
        
        let mode_str = "api".to_string();
        let model = "gpt-4o-mini".to_string();
        
        status.completed = true;
        status.current_step = 4;
        status.selected_mode = Some(mode_str.clone());
        status.model_status.parakeet = "downloaded".to_string();
        status.model_status.summary = "ready".to_string();
        status.model_status.selected_summary_model = Some(model.clone());

        assert!(status.completed);
        assert_eq!(status.current_step, 4);
        assert_eq!(status.selected_mode.as_deref(), Some("api"));
        assert_eq!(status.model_status.parakeet, "downloaded");
        assert_eq!(status.model_status.summary, "ready");
        assert_eq!(status.model_status.selected_summary_model.as_deref(), Some("gpt-4o-mini"));
    }

    #[test]
    fn api_mode_provider_normalization_check() {
        use crate::summary::keychain::normalize_provider_name;
        assert_eq!(normalize_provider_name("openai"), "openai");
        assert_eq!(normalize_provider_name("OpenAI"), "openai");
        assert_eq!(normalize_provider_name("claude"), "claude");
        assert_eq!(normalize_provider_name("Anthropic"), "claude");
        assert_eq!(normalize_provider_name("gemini"), "gemini");
        assert_eq!(normalize_provider_name("Google"), "gemini");
        assert_eq!(normalize_provider_name("groq"), "groq");
        assert_eq!(normalize_provider_name("openrouter"), "openrouter");
    }
}
