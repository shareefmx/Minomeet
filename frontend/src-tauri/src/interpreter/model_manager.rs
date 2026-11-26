use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Instant;

use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, Runtime};

use crate::config::WHISPER_MODEL_CATALOG;
use crate::interpreter::languages::find_language;
use crate::parakeet_engine::commands::{parakeet_init, PARAKEET_ENGINE};
use crate::parakeet_engine::parakeet_engine::{
    is_download_cancelled as parakeet_is_download_cancelled, DownloadProgress as ParakeetDownloadProgress,
};
use crate::parakeet_engine::ModelStatus as ParakeetModelStatus;
use crate::whisper_engine::commands::{whisper_init, WHISPER_ENGINE};
use crate::whisper_engine::whisper_engine::{
    is_download_cancelled as whisper_is_download_cancelled, validate_ggml_header_file,
};
use crate::whisper_engine::ModelStatus as WhisperModelStatus;

const WHISPER_LANGUAGES: &[&str] = &[
    "en", "ml", "hi", "ta", "ja", "ko", "zh", "ar", "fr", "de", "es", "it", "pt", "nl", "pl",
    "ru", "uk", "tr", "vi", "th", "id",
];

const PARAKEET_V3_LANGUAGES: &[&str] = &[
    "bg", "cs", "da", "de", "el", "en", "es", "et", "fi", "fr", "hr", "hu", "it", "lt", "lv",
    "mt", "nl", "pl", "pt", "ro", "ru", "sk", "sl", "sv", "uk",
];

const PARAKEET_V2_LANGUAGES: &[&str] = &["en"];

const DISK_HEADROOM_BYTES: u64 = 256 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptionModelCapability {
    pub id: String,
    pub name: String,
    pub engine: String, // "whisper" | "parakeet"
    pub supported_languages: Vec<String>,
    pub multilingual: bool,
    pub supports_language_detection: bool,
    pub supports_streaming: bool,
    pub installed: bool,
    pub status: String, // "ready" | "installed" | "not_downloaded" | "downloading" | "verifying" | "incompatible" | "download_failed" | "insufficient_storage"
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
    pub compatible_installed: Vec<TranscriptionModelCapability>,
    pub compatible_downloadable: Vec<TranscriptionModelCapability>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InterpreterModelDownloadStatus {
    pub engine: String,
    pub model_id: String,
    pub status: String, // "idle" | "downloading" | "verifying" | "completed" | "cancelled" | "failed" | "insufficient_storage"
    pub progress_percent: f32,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub speed_bytes_per_sec: f64,
    pub eta_seconds: Option<u64>,
    pub error: Option<String>,
}

static DOWNLOAD_STATES: Lazy<Mutex<HashMap<String, InterpreterModelDownloadStatus>>> =
    Lazy::new(|| Mutex::new(HashMap::new()));

fn download_key(engine: &str, model_id: &str) -> String {
    format!("{}:{}", engine.trim().to_lowercase(), model_id.trim())
}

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
    Ok(())
}

pub fn normalize_engine_name(engine: &str) -> Result<&'static str, String> {
    match engine.trim().to_lowercase().as_str() {
        "whisper" | "localwhisper" => Ok("whisper"),
        "parakeet" => Ok("parakeet"),
        other => Err(format!("Unsupported transcription engine '{}'.", other)),
    }
}

fn friendly_whisper_name(id: &str) -> String {
    match id {
        "tiny" => "Whisper Tiny (Multilingual)".to_string(),
        "base" => "Whisper Base (Multilingual)".to_string(),
        "small" => "Whisper Small (Multilingual)".to_string(),
        "medium" => "Whisper Medium (Multilingual)".to_string(),
        "large-v3-turbo" => "Whisper Large V3 Turbo (Multilingual)".to_string(),
        "large-v3" => "Whisper Large V3 (Multilingual)".to_string(),
        "tiny-q5_1" => "Whisper Tiny Q5_1 (Quantized Multilingual)".to_string(),
        "base-q5_1" => "Whisper Base Q5_1 (Quantized Multilingual)".to_string(),
        "small-q5_1" => "Whisper Small Q5_1 (Quantized Multilingual)".to_string(),
        "medium-q5_0" => "Whisper Medium Q5_0 (Quantized Multilingual)".to_string(),
        "large-v3-turbo-q5_0" => "Whisper Large V3 Turbo Q5_0".to_string(),
        "large-v3-q5_0" => "Whisper Large V3 Q5_0".to_string(),
        other => format!("Whisper {}", other),
    }
}

fn whisper_source_url(model_id: &str) -> Option<String> {
    crate::whisper_engine::WhisperEngine::trusted_model_url(model_id)
        .ok()
        .map(ToString::to_string)
}

fn parakeet_source_url(model_id: &str) -> Option<String> {
    match model_id {
        "parakeet-tdt-0.6b-v3-int8" => Some(
            "https://huggingface.co/istupakov/parakeet-tdt-0.6b-v3-onnx/resolve/8f23f0c03c8761650bdb5b40aaf3e40d2c15f1ce"
                .to_string(),
        ),
        "parakeet-tdt-0.6b-v2-int8" => Some(
            "https://huggingface.co/istupakov/parakeet-tdt-0.6b-v2-onnx/resolve/0bbb45a3365852604aef28b538a8f066f4ccaa85"
                .to_string(),
        ),
        _ => None,
    }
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
            .unwrap_or_else(|| PathBuf::from("/"))
    };

    let mut best_space: Option<u64> = None;
    let mut longest_prefix = 0usize;
    for disk in disks.list() {
        let mount = disk.mount_point();
        if probe.starts_with(mount) {
            let len = mount.as_os_str().len();
            if len >= longest_prefix {
                longest_prefix = len;
                best_space = Some(disk.available_space());
            }
        }
    }
    best_space
        .or_else(|| disks.list().first().map(|d| d.available_space()))
        .unwrap_or(0)
}

pub fn check_disk_space_sufficient(
    target_dir: &Path,
    required_model_bytes: u64,
    available_bytes_override: Option<u64>,
) -> Result<(), String> {
    let available = available_bytes_override.unwrap_or_else(|| available_disk_space_for_dir(target_dir));
    let needed = required_model_bytes.saturating_add(DISK_HEADROOM_BYTES);
    if available < needed {
        let avail_gb = available as f64 / (1024.0 * 1024.0 * 1024.0);
        let req_gb = needed as f64 / (1024.0 * 1024.0 * 1024.0);
        return Err(format!(
            "Insufficient storage: requires {:.2} GB (including headroom), only {:.2} GB available.",
            req_gb, avail_gb
        ));
    }
    Ok(())
}

pub fn model_supports_language_pair(
    cap: &TranscriptionModelCapability,
    my_language: &str,
    participant_language: &str,
) -> (bool, Option<String>) {
    if !cap.compatible_with_current_platform {
        return (
            false,
            Some(format!("{} is not compatible with this platform.", cap.name)),
        );
    }
    let my_norm = my_language.trim().to_lowercase();
    let part_norm = participant_language.trim().to_lowercase();

    for code in [my_norm.as_str(), part_norm.as_str()] {
        if !cap.supported_languages.iter().any(|l| l == code) {
            let lang_label = find_language(code)
                .map(|l| l.name)
                .unwrap_or(code);
            return (
                false,
                Some(format!("{} does not support {}.", cap.name, lang_label)),
            );
        }
    }
    (true, None)
}

pub fn build_static_catalog() -> Vec<TranscriptionModelCapability> {
    let mut list = Vec::new();
    for &(id, _filename, size_mb, accuracy, speed, desc) in WHISPER_MODEL_CATALOG {
        list.push(TranscriptionModelCapability {
            id: id.to_string(),
            name: friendly_whisper_name(id),
            engine: "whisper".to_string(),
            supported_languages: WHISPER_LANGUAGES.iter().map(|s| s.to_string()).collect(),
            multilingual: true,
            supports_language_detection: true,
            supports_streaming: false,
            installed: false,
            status: "not_downloaded".to_string(),
            compatible_with_current_platform: true,
            download_size_bytes: Some((size_mb as u64) * 1024 * 1024),
            accuracy: accuracy.to_string(),
            speed: speed.to_string(),
            description: desc.to_string(),
            source_url: whisper_source_url(id),
        });
    }

    list.push(TranscriptionModelCapability {
        id: "parakeet-tdt-0.6b-v3-int8".to_string(),
        name: "Parakeet TDT 0.6B v3 (25 European Languages)".to_string(),
        engine: "parakeet".to_string(),
        supported_languages: PARAKEET_V3_LANGUAGES.iter().map(|s| s.to_string()).collect(),
        multilingual: true,
        supports_language_detection: false,
        supports_streaming: true,
        installed: false,
        status: "not_downloaded".to_string(),
        compatible_with_current_platform: true,
        download_size_bytes: Some(670 * 1024 * 1024),
        accuracy: "High".to_string(),
        speed: "Ultra Fast".to_string(),
        description: "Fast Conformer-TDT INT8 streaming model for 25 European languages.".to_string(),
        source_url: parakeet_source_url("parakeet-tdt-0.6b-v3-int8"),
    });

    list.push(TranscriptionModelCapability {
        id: "parakeet-tdt-0.6b-v2-int8".to_string(),
        name: "Parakeet TDT 0.6B v2 (English Only)".to_string(),
        engine: "parakeet".to_string(),
        supported_languages: PARAKEET_V2_LANGUAGES.iter().map(|s| s.to_string()).collect(),
        multilingual: false,
        supports_language_detection: false,
        supports_streaming: true,
        installed: false,
        status: "not_downloaded".to_string(),
        compatible_with_current_platform: true,
        download_size_bytes: Some(661 * 1024 * 1024),
        accuracy: "High".to_string(),
        speed: "Ultra Fast".to_string(),
        description: "Fast Conformer-TDT INT8 streaming model for English only.".to_string(),
        source_url: parakeet_source_url("parakeet-tdt-0.6b-v2-int8"),
    });

    list
}

fn overlay_live_statuses(
    catalog: &mut [TranscriptionModelCapability],
    whisper_statuses: Option<&Vec<crate::whisper_engine::ModelInfo>>,
    parakeet_statuses: Option<&Vec<crate::parakeet_engine::ModelInfo>>,
    loaded_whisper: Option<&str>,
    loaded_parakeet: Option<&str>,
    models_dir: Option<&Path>,
) {
    let dl_map = DOWNLOAD_STATES.lock().ok();
    for cap in catalog.iter_mut() {
        if cap.engine == "whisper" {
            if let Some(list) = whisper_statuses {
                if let Some(m) = list.iter().find(|i| i.name == cap.id) {
                    match &m.status {
                        WhisperModelStatus::Available => {
                            cap.installed = true;
                            cap.status = if loaded_whisper == Some(cap.id.as_str()) {
                                "ready".to_string()
                            } else {
                                "installed".to_string()
                            };
                        }
                        WhisperModelStatus::Downloading { .. } => {
                            cap.status = "downloading".to_string();
                        }
                        WhisperModelStatus::Corrupted { .. } | WhisperModelStatus::Error(_) => {
                            cap.status = "download_failed".to_string();
                        }
                        WhisperModelStatus::Missing => {
                            cap.status = "not_downloaded".to_string();
                        }
                    }
                }
            } else if let Some(dir) = models_dir {
                if let Some(entry) = WHISPER_MODEL_CATALOG.iter().find(|e| e.0 == cap.id) {
                    let p = dir.join(entry.1);
                    if p.exists() && std::fs::metadata(&p).map(|md| md.len() > 1024 * 1024).unwrap_or(false) {
                        cap.installed = true;
                        cap.status = "installed".to_string();
                    }
                }
            }
        } else if cap.engine == "parakeet" {
            if let Some(list) = parakeet_statuses {
                if let Some(m) = list.iter().find(|i| i.name == cap.id) {
                    match &m.status {
                        ParakeetModelStatus::Available => {
                            cap.installed = true;
                            cap.status = if loaded_parakeet == Some(cap.id.as_str()) {
                                "ready".to_string()
                            } else {
                                "installed".to_string()
                            };
                        }
                        ParakeetModelStatus::Downloading { .. } => {
                            cap.status = "downloading".to_string();
                        }
                        ParakeetModelStatus::Corrupted { .. } | ParakeetModelStatus::Error(_) => {
                            cap.status = "download_failed".to_string();
                        }
                        ParakeetModelStatus::Missing => {
                            cap.status = "not_downloaded".to_string();
                        }
                    }
                }
            } else if let Some(dir) = models_dir {
                let p = dir.join("parakeet").join(&cap.id);
                if p.exists() && p.is_dir() {
                    cap.installed = true;
                    cap.status = "installed".to_string();
                }
            }
        }

        if let Some(ref map) = dl_map {
            if let Some(dl) = map.get(&download_key(&cap.engine, &cap.id)) {
                match dl.status.as_str() {
                    "downloading" => cap.status = "downloading".to_string(),
                    "verifying" => cap.status = "verifying".to_string(),
                    "insufficient_storage" => cap.status = "insufficient_storage".to_string(),
                    "failed" => {
                        if !cap.installed {
                            cap.status = "download_failed".to_string();
                        }
                    }
                    _ => {}
                }
            }
        }
    }
}

pub async fn get_model_capabilities<R: Runtime>(
    app: &AppHandle<R>,
) -> Vec<TranscriptionModelCapability> {
    let mut catalog = build_static_catalog();

    let _ = whisper_init().await;
    let _ = parakeet_init().await;

    let w_engine = WHISPER_ENGINE.lock().unwrap().as_ref().cloned();
    let p_engine = PARAKEET_ENGINE.lock().unwrap().as_ref().cloned();

    let (w_models, loaded_w) = if let Some(ref w) = w_engine {
        (
            w.discover_models().await.ok(),
            w.get_current_model().await,
        )
    } else {
        (None, None)
    };

    let (p_models, loaded_p) = if let Some(ref p) = p_engine {
        (
            p.discover_models().await.ok(),
            p.get_current_model().await,
        )
    } else {
        (None, None)
    };

    let models_dir = app.path().app_data_dir().ok().map(|d| d.join("models"));
    overlay_live_statuses(
        &mut catalog,
        w_models.as_ref(),
        p_models.as_ref(),
        loaded_w.as_deref(),
        loaded_p.as_deref(),
        models_dir.as_deref(),
    );

    // Sort compatible installed models first when presenting defaults
    catalog.sort_by_key(|c| (!c.installed, c.engine != "whisper", c.download_size_bytes.unwrap_or(0)));
    catalog
}

pub fn evaluate_compatibility_from_catalog(
    catalog: &[TranscriptionModelCapability],
    engine: &str,
    model_id: &str,
    my_language: &str,
    participant_language: &str,
) -> ModelCompatibilityResult {
    let norm_engine = normalize_engine_name(engine).unwrap_or("whisper");
    let mut selected = catalog
        .iter()
        .find(|m| m.engine == norm_engine && m.id == model_id)
        .cloned();

    let mut compatible_installed = Vec::new();
    let mut compatible_downloadable = Vec::new();

    for cap in catalog {
        let (ok, _) = model_supports_language_pair(cap, my_language, participant_language);
        if ok {
            if cap.installed {
                compatible_installed.push(cap.clone());
            } else {
                compatible_downloadable.push(cap.clone());
            }
        }
    }

    // Prioritize friendly balanced options among downloadable models (`small`, `large-v3-turbo`, `medium`, `base`)
    compatible_downloadable.sort_by_key(|c| match c.id.as_str() {
        "small" => 0,
        "large-v3-turbo" => 1,
        "medium" => 2,
        "base" => 3,
        "small-q5_1" => 4,
        _ => 10,
    });

    let (compatible, reason) = if let Some(ref mut s) = selected {
        let (ok, why) = model_supports_language_pair(s, my_language, participant_language);
        if !ok {
            s.status = "incompatible".to_string();
        }
        (ok, why)
    } else {
        (
            false,
            Some(format!("Unknown model '{}' for engine '{}'.", model_id, norm_engine)),
        )
    };

    ModelCompatibilityResult {
        compatible,
        reason,
        selected_model: selected,
        compatible_installed,
        compatible_downloadable,
    }
}

pub async fn check_model_language_support<R: Runtime>(
    app: &AppHandle<R>,
    engine: &str,
    model_id: &str,
    my_language: &str,
    participant_language: &str,
) -> ModelCompatibilityResult {
    let catalog = get_model_capabilities(app).await;
    evaluate_compatibility_from_catalog(&catalog, engine, model_id, my_language, participant_language)
}

fn update_and_emit_progress<R: Runtime>(app: &AppHandle<R>, st: InterpreterModelDownloadStatus) {
    if let Ok(mut map) = DOWNLOAD_STATES.lock() {
        map.insert(download_key(&st.engine, &st.model_id), st.clone());
    }
    let _ = app.emit("interpreter-model-download-progress", st);
}

pub fn get_model_download_status(engine: &str, model_id: &str) -> InterpreterModelDownloadStatus {
    let norm = normalize_engine_name(engine).unwrap_or("whisper");
    if let Ok(map) = DOWNLOAD_STATES.lock() {
        if let Some(st) = map.get(&download_key(norm, model_id)) {
            return st.clone();
        }
    }
    InterpreterModelDownloadStatus {
        engine: norm.to_string(),
        model_id: model_id.to_string(),
        status: "idle".to_string(),
        progress_percent: 0.0,
        downloaded_bytes: 0,
        total_bytes: 0,
        speed_bytes_per_sec: 0.0,
        eta_seconds: None,
        error: None,
    }
}

pub async fn download_interpreter_model<R: Runtime>(
    app: &AppHandle<R>,
    engine: &str,
    model_id: &str,
) -> Result<(), String> {
    validate_model_id_safe(model_id)?;
    let norm_engine = normalize_engine_name(engine)?;
    let catalog = build_static_catalog();
    let spec = catalog
        .iter()
        .find(|m| m.engine == norm_engine && m.id == model_id)
        .cloned()
        .ok_or_else(|| format!("Unsupported model '{}' for '{}'.", model_id, norm_engine))?;

    if spec.source_url.is_none() {
        return Err("Model has no trusted download source.".to_string());
    }

    // Prevent concurrent duplicate download of the same model
    {
        let map = DOWNLOAD_STATES.lock().unwrap();
        if let Some(cur) = map.get(&download_key(norm_engine, model_id)) {
            if matches!(cur.status.as_str(), "downloading" | "verifying") {
                return Err(format!("Download already in progress for '{}'.", model_id));
            }
        }
    }

    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to locate app data dir: {}", e))?;
    let models_dir = app_data.join("models");
    let _ = std::fs::create_dir_all(&models_dir);

    if let Some(size_bytes) = spec.download_size_bytes {
        if let Err(err) = check_disk_space_sufficient(&models_dir, size_bytes, None) {
            update_and_emit_progress(
                app,
                InterpreterModelDownloadStatus {
                    engine: norm_engine.to_string(),
                    model_id: model_id.to_string(),
                    status: "insufficient_storage".to_string(),
                    progress_percent: 0.0,
                    downloaded_bytes: 0,
                    total_bytes: size_bytes,
                    speed_bytes_per_sec: 0.0,
                    eta_seconds: None,
                    error: Some(err.clone()),
                },
            );
            return Err(err);
        }
    }

    let started = Instant::now();
    let app_cb = app.clone();
    let model_cb = model_id.to_string();
    let eng_cb = norm_engine.to_string();
    let fallback_total = spec.download_size_bytes.unwrap_or(0);

    update_and_emit_progress(
        app,
        InterpreterModelDownloadStatus {
            engine: norm_engine.to_string(),
            model_id: model_id.to_string(),
            status: "downloading".to_string(),
            progress_percent: 0.0,
            downloaded_bytes: 0,
            total_bytes: fallback_total,
            speed_bytes_per_sec: 0.0,
            eta_seconds: None,
            error: None,
        },
    );

    if norm_engine == "whisper" {
        whisper_init().await?;
        let w = WHISPER_ENGINE
            .lock()
            .unwrap()
            .as_ref()
            .cloned()
            .ok_or_else(|| "Whisper engine unavailable".to_string())?;

        let dl_res = w
            .download_model_with_detailed_progress(model_id, move |downloaded, total, pct| {
                let effective_total = if total > 0 { total } else { fallback_total };
                let elapsed = started.elapsed().as_secs_f64().max(0.25);
                let speed = downloaded as f64 / elapsed;
                let eta = if speed > 1024.0 && effective_total > downloaded {
                    Some(((effective_total - downloaded) as f64 / speed).ceil() as u64)
                } else {
                    None
                };
                update_and_emit_progress(
                    &app_cb,
                    InterpreterModelDownloadStatus {
                        engine: eng_cb.clone(),
                        model_id: model_cb.clone(),
                        status: "downloading".to_string(),
                        progress_percent: pct as f32,
                        downloaded_bytes: downloaded,
                        total_bytes: effective_total,
                        speed_bytes_per_sec: speed,
                        eta_seconds: eta,
                        error: None,
                    },
                );
            })
            .await;

        match dl_res {
            Ok(()) => {
                update_and_emit_progress(
                    app,
                    InterpreterModelDownloadStatus {
                        engine: norm_engine.to_string(),
                        model_id: model_id.to_string(),
                        status: "verifying".to_string(),
                        progress_percent: 100.0,
                        downloaded_bytes: fallback_total,
                        total_bytes: fallback_total,
                        speed_bytes_per_sec: 0.0,
                        eta_seconds: Some(0),
                        error: None,
                    },
                );
                let verify = verify_model_integrity(app, norm_engine, model_id).await;
                match verify {
                    Ok(true) => {
                        update_and_emit_progress(
                            app,
                            InterpreterModelDownloadStatus {
                                engine: norm_engine.to_string(),
                                model_id: model_id.to_string(),
                                status: "completed".to_string(),
                                progress_percent: 100.0,
                                downloaded_bytes: fallback_total,
                                total_bytes: fallback_total,
                                speed_bytes_per_sec: 0.0,
                                eta_seconds: Some(0),
                                error: None,
                            },
                        );
                        Ok(())
                    }
                    Ok(false) | Err(_) => {
                        let msg = "Downloaded model failed integrity validation.".to_string();
                        update_and_emit_progress(
                            app,
                            InterpreterModelDownloadStatus {
                                engine: norm_engine.to_string(),
                                model_id: model_id.to_string(),
                                status: "failed".to_string(),
                                progress_percent: 0.0,
                                downloaded_bytes: 0,
                                total_bytes: fallback_total,
                                speed_bytes_per_sec: 0.0,
                                eta_seconds: None,
                                error: Some(msg.clone()),
                            },
                        );
                        Err(msg)
                    }
                }
            }
            Err(e) if whisper_is_download_cancelled(&e) => {
                update_and_emit_progress(
                    app,
                    InterpreterModelDownloadStatus {
                        engine: norm_engine.to_string(),
                        model_id: model_id.to_string(),
                        status: "cancelled".to_string(),
                        progress_percent: 0.0,
                        downloaded_bytes: 0,
                        total_bytes: fallback_total,
                        speed_bytes_per_sec: 0.0,
                        eta_seconds: None,
                        error: None,
                    },
                );
                Ok(())
            }
            Err(e) => {
                let msg = e.to_string();
                update_and_emit_progress(
                    app,
                    InterpreterModelDownloadStatus {
                        engine: norm_engine.to_string(),
                        model_id: model_id.to_string(),
                        status: "failed".to_string(),
                        progress_percent: 0.0,
                        downloaded_bytes: 0,
                        total_bytes: fallback_total,
                        speed_bytes_per_sec: 0.0,
                        eta_seconds: None,
                        error: Some(msg.clone()),
                    },
                );
                Err(msg)
            }
        }
    } else {
        parakeet_init().await?;
        let p = PARAKEET_ENGINE
            .lock()
            .unwrap()
            .as_ref()
            .cloned()
            .ok_or_else(|| "Parakeet engine unavailable".to_string())?;
        let _ = p.discover_models().await;

        let dl_res = p
            .download_model_detailed(
                model_id,
                Some(Box::new(move |prog: ParakeetDownloadProgress| {
                    let eta = if prog.speed_mbps > 0.01 && prog.total_mb > prog.downloaded_mb {
                        Some(((prog.total_mb - prog.downloaded_mb) / prog.speed_mbps).ceil() as u64)
                    } else {
                        None
                    };
                    update_and_emit_progress(
                        &app_cb,
                        InterpreterModelDownloadStatus {
                            engine: eng_cb.clone(),
                            model_id: model_cb.clone(),
                            status: "downloading".to_string(),
                            progress_percent: prog.percent as f32,
                            downloaded_bytes: prog.downloaded_bytes,
                            total_bytes: prog.total_bytes,
                            speed_bytes_per_sec: prog.speed_mbps as f64 * 1024.0 * 1024.0,
                            eta_seconds: eta,
                            error: None,
                        },
                    );
                })),
            )
            .await;

        match dl_res {
            Ok(()) => {
                update_and_emit_progress(
                    app,
                    InterpreterModelDownloadStatus {
                        engine: norm_engine.to_string(),
                        model_id: model_id.to_string(),
                        status: "completed".to_string(),
                        progress_percent: 100.0,
                        downloaded_bytes: fallback_total,
                        total_bytes: fallback_total,
                        speed_bytes_per_sec: 0.0,
                        eta_seconds: Some(0),
                        error: None,
                    },
                );
                Ok(())
            }
            Err(e) if parakeet_is_download_cancelled(&e) => {
                update_and_emit_progress(
                    app,
                    InterpreterModelDownloadStatus {
                        engine: norm_engine.to_string(),
                        model_id: model_id.to_string(),
                        status: "cancelled".to_string(),
                        progress_percent: 0.0,
                        downloaded_bytes: 0,
                        total_bytes: fallback_total,
                        speed_bytes_per_sec: 0.0,
                        eta_seconds: None,
                        error: None,
                    },
                );
                Ok(())
            }
            Err(e) => {
                let msg = e.to_string();
                update_and_emit_progress(
                    app,
                    InterpreterModelDownloadStatus {
                        engine: norm_engine.to_string(),
                        model_id: model_id.to_string(),
                        status: "failed".to_string(),
                        progress_percent: 0.0,
                        downloaded_bytes: 0,
                        total_bytes: fallback_total,
                        speed_bytes_per_sec: 0.0,
                        eta_seconds: None,
                        error: Some(msg.clone()),
                    },
                );
                Err(msg)
            }
        }
    }
}

pub async fn cancel_model_download<R: Runtime>(
    app: &AppHandle<R>,
    engine: &str,
    model_id: &str,
) -> Result<(), String> {
    validate_model_id_safe(model_id)?;
    let norm = normalize_engine_name(engine)?;
    if norm == "whisper" {
        let w_opt = WHISPER_ENGINE.lock().unwrap().as_ref().cloned();
        if let Some(w) = w_opt {
            w.cancel_download(model_id)
                .await
                .map_err(|e| format!("Failed to cancel Whisper download: {}", e))?;
        }
    } else {
        let p_opt = PARAKEET_ENGINE.lock().unwrap().as_ref().cloned();
        if let Some(p) = p_opt {
            p.cancel_download(model_id)
                .await
                .map_err(|e| format!("Failed to cancel Parakeet download: {}", e))?;
        }
    }

    update_and_emit_progress(
        app,
        InterpreterModelDownloadStatus {
            engine: norm.to_string(),
            model_id: model_id.to_string(),
            status: "cancelled".to_string(),
            progress_percent: 0.0,
            downloaded_bytes: 0,
            total_bytes: 0,
            speed_bytes_per_sec: 0.0,
            eta_seconds: None,
            error: None,
        },
    );
    Ok(())
}

pub async fn verify_model_integrity<R: Runtime>(
    app: &AppHandle<R>,
    engine: &str,
    model_id: &str,
) -> Result<bool, String> {
    validate_model_id_safe(model_id)?;
    let norm = normalize_engine_name(engine)?;
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("App data dir unavailable: {}", e))?;
    let models_dir = app_data.join("models");

    if norm == "whisper" {
        let entry = WHISPER_MODEL_CATALOG
            .iter()
            .find(|m| m.0 == model_id)
            .ok_or_else(|| format!("Unknown Whisper model '{}'.", model_id))?;
        let path = models_dir.join(entry.1);
        if !path.exists() {
            return Ok(false);
        }
        let min_bytes = ((entry.2 as f64 * 0.9) as u64) * 1024 * 1024;
        let meta = std::fs::metadata(&path).map_err(|e| e.to_string())?;
        if meta.len() < min_bytes {
            return Err(format!(
                "Corrupted Whisper model '{}': {} bytes (expected >= {}).",
                model_id,
                meta.len(),
                min_bytes
            ));
        }
        validate_ggml_header_file(&path)
            .await
            .map_err(|e| format!("Corrupted Whisper model '{}': {}", model_id, e))?;
        Ok(true)
    } else {
        let _ = parakeet_init().await;
        let p_opt = PARAKEET_ENGINE.lock().unwrap().as_ref().cloned();
        if let Some(p) = p_opt {
            let models = p.discover_models().await.map_err(|e| e.to_string())?;
            if let Some(m) = models.into_iter().find(|i| i.name == model_id) {
                return match m.status {
                    ParakeetModelStatus::Available => Ok(true),
                    ParakeetModelStatus::Corrupted { .. } => {
                        Err(format!("Corrupted Parakeet model '{}'.", model_id))
                    }
                    _ => Ok(false),
                };
            }
        }
        Ok(false)
    }
}

pub async fn validate_model_runtime<R: Runtime>(
    app: &AppHandle<R>,
    engine: &str,
    model_id: &str,
) -> Result<bool, String> {
    let ok = verify_model_integrity(app, engine, model_id).await?;
    if !ok {
        return Err(format!(
            "Model '{}' ({}) is not installed.",
            model_id, engine
        ));
    }
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registry_flags_parakeet_incompatible_for_hindi_and_malayalam_with_whisper_alternatives() {
        let mut catalog = build_static_catalog();
        for m in catalog.iter_mut() {
            if m.id == "base" {
                m.installed = true;
                m.status = "installed".to_string();
            }
        }

        let hi_check = evaluate_compatibility_from_catalog(
            &catalog,
            "parakeet",
            "parakeet-tdt-0.6b-v3-int8",
            "en",
            "hi",
        );
        assert!(!hi_check.compatible);
        assert!(hi_check.reason.unwrap().contains("Hindi"));
        assert!(hi_check
            .compatible_installed
            .iter()
            .any(|m| m.engine == "whisper" && m.id == "base"));
        assert!(hi_check
            .compatible_downloadable
            .iter()
            .any(|m| m.engine == "whisper" && m.id == "small"));

        let ml_check = evaluate_compatibility_from_catalog(
            &catalog,
            "parakeet",
            "parakeet-tdt-0.6b-v3-int8",
            "en",
            "ml",
        );
        assert!(!ml_check.compatible);
        assert!(ml_check.reason.unwrap().contains("Malayalam"));
    }

    #[test]
    fn rejects_path_traversal_and_insufficient_disk_space() {
        assert!(validate_model_id_safe("../ggml-base.bin").is_err());
        assert!(validate_model_id_safe("whisper/small").is_err());
        assert!(validate_model_id_safe("").is_err());
        assert!(validate_model_id_safe("large-v3-turbo").is_ok());

        let tmp = tempfile::tempdir().unwrap();
        // 1.5 GB model requires 1.5GB + 256MB headroom
        let err = check_disk_space_sufficient(tmp.path(), 1500 * 1024 * 1024, Some(500 * 1024 * 1024));
        assert!(err.is_err());
        assert!(err.unwrap_err().contains("Insufficient storage"));
    }

    #[tokio::test]
    async fn corrupted_ggml_header_is_rejected_and_valid_header_passes() {
        let tmp = tempfile::tempdir().unwrap();
        let bad = tmp.path().join("ggml-bad.bin");
        std::fs::write(&bad, b"NOTAGGMLFILE0000").unwrap();
        assert!(validate_ggml_header_file(&bad).await.is_err());

        let good = tmp.path().join("ggml-good.bin");
        std::fs::write(&good, b"ggml\x01\x00\x00\x00").unwrap();
        assert!(validate_ggml_header_file(&good).await.is_ok());
    }
}
