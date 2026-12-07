// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use std::collections::HashMap;
use std::path::Path;
use std::sync::Mutex;
use std::time::Instant;

use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Runtime};

use crate::interpreter::languages::{find_language, PARAKEET_V3_LANGUAGE_CODES};
use crate::interpreter::types::{FIXED_STT_DISPLAY_NAME, FIXED_STT_MODEL_ID, FIXED_STT_PROVIDER};
use crate::parakeet_engine::commands::{parakeet_init, PARAKEET_ENGINE};
use crate::parakeet_engine::parakeet_engine::{
    is_download_cancelled as parakeet_is_download_cancelled, DownloadProgress as ParakeetDownloadProgress,
};
use crate::parakeet_engine::ModelStatus as ParakeetModelStatus;

const DISK_HEADROOM_BYTES: u64 = 256 * 1024 * 1024;
const PARAKEET_V3_SIZE_BYTES: u64 = 670 * 1024 * 1024;
const PARAKEET_V3_SOURCE_URL: &str = "https://huggingface.co/istupakov/parakeet-tdt-0.6b-v3-onnx/resolve/8f23f0c03c8761650bdb5b40aaf3e40d2c15f1ce";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptionModelCapability {
    pub id: String,
    pub name: String,
    pub engine: String,
    pub supported_languages: Vec<String>,
    pub multilingual: bool,
    pub supports_language_detection: bool,
    pub supports_streaming: bool,
    pub installed: bool,
    pub status: String,
    pub compatible_with_current_platform: bool,
    pub download_size_bytes: Option<u64>,
    pub accuracy: String,
    pub speed: String,
    pub description: String,
    pub source_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelCompatibilityResult {
    pub compatible: bool,
    pub reason: Option<String>,
    pub selected_model: Option<TranscriptionModelCapability>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InterpreterModelDownloadStatus {
    pub engine: String,
    pub model_id: String,
    pub status: String,
    pub progress_percent: f32,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub speed_bytes_per_sec: f64,
    pub eta_seconds: Option<u64>,
    pub error: Option<String>,
}

static DOWNLOAD_STATES: Lazy<Mutex<HashMap<String, InterpreterModelDownloadStatus>>> =
    Lazy::new(|| Mutex::new(HashMap::new()));

pub fn validate_model_id_safe(model_id: &str) -> Result<(), String> {
    let trimmed = model_id.trim();
    if trimmed.is_empty()
        || trimmed.contains("..")
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains('\0')
    {
        return Err("Invalid model identifier: path traversal characters rejected.".to_string());
    }
    if trimmed != FIXED_STT_MODEL_ID {
        return Err(format!(
            "AI Interpreter (Beta) uses only '{}'.",
            FIXED_STT_MODEL_ID
        ));
    }
    Ok(())
}

pub fn available_disk_space_for_dir(target_dir: &Path) -> u64 {
    use sysinfo::Disks;
    let disks = Disks::new_with_refreshed_list();
    let probe = if target_dir.exists() {
        target_dir.to_path_buf()
    } else {
        target_dir
            .parent()
            .map(Path::to_path_buf)
            .unwrap_or_else(|| std::path::PathBuf::from("/"))
    };

    let mut best_space: Option<u64> = None;
    let mut longest_prefix = 0usize;
    for disk in &disks {
        let mount = disk.mount_point();
        if probe.starts_with(mount) {
            let len = mount.as_os_str().len();
            if len >= longest_prefix {
                longest_prefix = len;
                best_space = Some(disk.available_space());
            }
        }
    }
    best_space.unwrap_or_else(|| {
        disks
            .iter()
            .map(|d| d.available_space())
            .max()
            .unwrap_or(u64::MAX / 2)
    })
}

pub fn check_disk_space_sufficient(
    target_dir: &Path,
    required_bytes: u64,
    override_available_bytes: Option<u64>,
) -> Result<u64, String> {
    let available = override_available_bytes.unwrap_or_else(|| available_disk_space_for_dir(target_dir));
    let needed = required_bytes.saturating_add(DISK_HEADROOM_BYTES);
    if available < needed {
        return Err(format!(
            "Insufficient storage: need {:.1} MB free (including safety headroom), only {:.1} MB available.",
            needed as f64 / (1024.0 * 1024.0),
            available as f64 / (1024.0 * 1024.0)
        ));
    }
    Ok(available)
}

pub fn fixed_parakeet_capability(installed: bool, loaded: bool) -> TranscriptionModelCapability {
    let status = if loaded {
        "ready"
    } else if installed {
        "installed"
    } else {
        "not_downloaded"
    };

    TranscriptionModelCapability {
        id: FIXED_STT_MODEL_ID.to_string(),
        name: FIXED_STT_DISPLAY_NAME.to_string(),
        engine: FIXED_STT_PROVIDER.to_string(),
        supported_languages: PARAKEET_V3_LANGUAGE_CODES
            .iter()
            .map(|s| (*s).to_string())
            .collect(),
        multilingual: true,
        supports_language_detection: true,
        supports_streaming: true,
        installed,
        status: status.to_string(),
        compatible_with_current_platform: true,
        download_size_bytes: Some(PARAKEET_V3_SIZE_BYTES),
        accuracy: "High".to_string(),
        speed: "Ultra Fast (INT8)".to_string(),
        description: "Fixed built-in speech recognition model for 25 European languages.".to_string(),
        source_url: Some(PARAKEET_V3_SOURCE_URL.to_string()),
    }
}

pub async fn get_parakeet_v3_capability() -> TranscriptionModelCapability {
    let _ = parakeet_init().await;
    let engine_opt = PARAKEET_ENGINE.lock().unwrap().as_ref().cloned();
    if let Some(engine) = engine_opt {
        let loaded = engine
            .get_current_model()
            .await
            .as_deref()
            == Some(FIXED_STT_MODEL_ID);
        if let Ok(models) = engine.discover_models().await {
            if let Some(info) = models.into_iter().find(|m| m.name == FIXED_STT_MODEL_ID) {
                let installed = matches!(info.status, ParakeetModelStatus::Available);
                return fixed_parakeet_capability(installed, loaded);
            }
        }
    }
    fixed_parakeet_capability(false, false)
}

pub async fn check_parakeet_language_support(
    my_language: &str,
    participant_language: &str,
) -> ModelCompatibilityResult {
    let cap = get_parakeet_v3_capability().await;
    let my_ok = find_language(my_language).is_some()
        && PARAKEET_V3_LANGUAGE_CODES.contains(&my_language.trim().to_lowercase().as_str());
    let part_ok = find_language(participant_language).is_some()
        && PARAKEET_V3_LANGUAGE_CODES.contains(&participant_language.trim().to_lowercase().as_str());

    if my_ok && part_ok {
        ModelCompatibilityResult {
            compatible: true,
            reason: None,
            selected_model: Some(cap),
        }
    } else {
        ModelCompatibilityResult {
            compatible: false,
            reason: Some(format!(
                "AI Interpreter supports only the 25 Parakeet TDT 0.6B v3 European languages. Unsupported selection: '{}' / '{}'.",
                my_language, participant_language
            )),
            selected_model: Some(cap),
        }
    }
}

fn emit_download_state<R: Runtime>(app: &AppHandle<R>, state: InterpreterModelDownloadStatus) {
    if let Ok(mut map) = DOWNLOAD_STATES.lock() {
        map.insert(FIXED_STT_MODEL_ID.to_string(), state.clone());
    }
    let _ = app.emit("interpreter-model-download-progress", state);
}

pub fn get_parakeet_download_status() -> InterpreterModelDownloadStatus {
    DOWNLOAD_STATES
        .lock()
        .ok()
        .and_then(|m| m.get(FIXED_STT_MODEL_ID).cloned())
        .unwrap_or(InterpreterModelDownloadStatus {
            engine: FIXED_STT_PROVIDER.to_string(),
            model_id: FIXED_STT_MODEL_ID.to_string(),
            status: "idle".to_string(),
            progress_percent: 0.0,
            downloaded_bytes: 0,
            total_bytes: PARAKEET_V3_SIZE_BYTES,
            speed_bytes_per_sec: 0.0,
            eta_seconds: None,
            error: None,
        })
}

pub async fn download_parakeet_v3_model<R: Runtime>(app: &AppHandle<R>) -> Result<(), String> {
    validate_model_id_safe(FIXED_STT_MODEL_ID)?;
    if let Some(cur) = DOWNLOAD_STATES.lock().ok().and_then(|m| m.get(FIXED_STT_MODEL_ID).cloned()) {
        if cur.status == "downloading" || cur.status == "verifying" {
            return Err("Parakeet TDT 0.6B v3 download is already in progress.".to_string());
        }
    }

    parakeet_init().await?;
    let engine = PARAKEET_ENGINE
        .lock()
        .unwrap()
        .as_ref()
        .cloned()
        .ok_or_else(|| "Parakeet engine unavailable".to_string())?;

    let models_dir = engine.get_models_directory().await;
    if let Err(disk_err) = check_disk_space_sufficient(&models_dir, PARAKEET_V3_SIZE_BYTES, None) {
        emit_download_state(
            app,
            InterpreterModelDownloadStatus {
                engine: FIXED_STT_PROVIDER.to_string(),
                model_id: FIXED_STT_MODEL_ID.to_string(),
                status: "insufficient_storage".to_string(),
                progress_percent: 0.0,
                downloaded_bytes: 0,
                total_bytes: PARAKEET_V3_SIZE_BYTES,
                speed_bytes_per_sec: 0.0,
                eta_seconds: None,
                error: Some(disk_err.clone()),
            },
        );
        return Err(disk_err);
    }

    emit_download_state(
        app,
        InterpreterModelDownloadStatus {
            engine: FIXED_STT_PROVIDER.to_string(),
            model_id: FIXED_STT_MODEL_ID.to_string(),
            status: "downloading".to_string(),
            progress_percent: 0.0,
            downloaded_bytes: 0,
            total_bytes: PARAKEET_V3_SIZE_BYTES,
            speed_bytes_per_sec: 0.0,
            eta_seconds: None,
            error: None,
        },
    );

    let app_cb = app.clone();
    let started = Instant::now();
    let res = engine
        .download_model_detailed(
            FIXED_STT_MODEL_ID,
            Some(Box::new(move |p: ParakeetDownloadProgress| {
                let speed_bps = if p.speed_mbps > 0.0 {
                    p.speed_mbps * 1024.0 * 1024.0
                } else {
                    let secs = started.elapsed().as_secs_f64().max(0.1);
                    p.downloaded_bytes as f64 / secs
                };
                let eta = if speed_bps > 1024.0 && p.total_bytes > p.downloaded_bytes {
                    Some(((p.total_bytes - p.downloaded_bytes) as f64 / speed_bps) as u64)
                } else {
                    None
                };
                emit_download_state(
                    &app_cb,
                    InterpreterModelDownloadStatus {
                        engine: FIXED_STT_PROVIDER.to_string(),
                        model_id: FIXED_STT_MODEL_ID.to_string(),
                        status: "downloading".to_string(),
                        progress_percent: p.percent as f32,
                        downloaded_bytes: p.downloaded_bytes,
                        total_bytes: p.total_bytes,
                        speed_bytes_per_sec: speed_bps,
                        eta_seconds: eta,
                        error: None,
                    },
                );
            })),
        )
        .await;

    match res {
        Ok(()) => {
            emit_download_state(
                app,
                InterpreterModelDownloadStatus {
                    engine: FIXED_STT_PROVIDER.to_string(),
                    model_id: FIXED_STT_MODEL_ID.to_string(),
                    status: "completed".to_string(),
                    progress_percent: 100.0,
                    downloaded_bytes: PARAKEET_V3_SIZE_BYTES,
                    total_bytes: PARAKEET_V3_SIZE_BYTES,
                    speed_bytes_per_sec: 0.0,
                    eta_seconds: Some(0),
                    error: None,
                },
            );
            Ok(())
        }
        Err(e) => {
            let status = if parakeet_is_download_cancelled(&e) {
                "cancelled"
            } else {
                "failed"
            };
            let msg = e.to_string();
            emit_download_state(
                app,
                InterpreterModelDownloadStatus {
                    engine: FIXED_STT_PROVIDER.to_string(),
                    model_id: FIXED_STT_MODEL_ID.to_string(),
                    status: status.to_string(),
                    progress_percent: 0.0,
                    downloaded_bytes: 0,
                    total_bytes: PARAKEET_V3_SIZE_BYTES,
                    speed_bytes_per_sec: 0.0,
                    eta_seconds: None,
                    error: Some(msg.clone()),
                },
            );
            Err(msg)
        }
    }
}

pub async fn cancel_parakeet_download<R: Runtime>(app: &AppHandle<R>) -> Result<(), String> {
    let engine = PARAKEET_ENGINE.lock().unwrap().as_ref().cloned();
    if let Some(eng) = engine {
        let _ = eng.cancel_download(FIXED_STT_MODEL_ID).await;
    }
    emit_download_state(
        app,
        InterpreterModelDownloadStatus {
            engine: FIXED_STT_PROVIDER.to_string(),
            model_id: FIXED_STT_MODEL_ID.to_string(),
            status: "cancelled".to_string(),
            progress_percent: 0.0,
            downloaded_bytes: 0,
            total_bytes: PARAKEET_V3_SIZE_BYTES,
            speed_bytes_per_sec: 0.0,
            eta_seconds: None,
            error: None,
        },
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fixed_model_validation_rejects_traversal_and_whisper() {
        assert!(validate_model_id_safe(FIXED_STT_MODEL_ID).is_ok());
        assert!(validate_model_id_safe("../evil").is_err());
        assert!(validate_model_id_safe("small").is_err());
        assert!(validate_model_id_safe("whisper-large-v3").is_err());
    }

    #[test]
    fn disk_space_check_enforces_safety_headroom() {
        let tmp = tempfile::tempdir().unwrap();
        assert!(check_disk_space_sufficient(tmp.path(), 500_000_000, Some(200_000_000)).is_err());
        assert!(check_disk_space_sufficient(tmp.path(), 500_000_000, Some(2_000_000_000)).is_ok());
    }
}
