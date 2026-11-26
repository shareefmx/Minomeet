use chrono::Utc;
use tauri::{AppHandle, Manager, Runtime, State};

use cpal::traits::{DeviceTrait, HostTrait};
use crate::interpreter::languages::{LanguageCapability, SUPPORTED_LANGUAGES};
use crate::interpreter::model_manager::{
    cancel_model_download, check_model_language_support, download_interpreter_model,
    get_model_capabilities, get_model_download_status, normalize_engine_name,
    validate_model_runtime, verify_model_integrity, InterpreterModelDownloadStatus,
    ModelCompatibilityResult, TranscriptionModelCapability,
};
use crate::interpreter::session::{
    get_interpreter_diagnostics, set_interpreter_mute, set_interpreter_paused,
    start_interpreter_session, stop_interpreter_session, update_interpreter_gains,
    validate_interpreter_config,
};
use crate::interpreter::tts::NativeTtsProvider;
use crate::interpreter::types::{
    InterpreterConfig, InterpreterDiagnostics, InterpreterTranscriptSegment, SegmentDirection,
    ValidationCheckResult,
};
use crate::interpreter::virtual_mic::{
    detect_virtual_mics, run_virtual_mic_self_test, VirtualMicInfo, VirtualMicTestResult,
};
use crate::state::AppState;

#[tauri::command]
pub fn interpreter_get_supported_languages() -> Vec<LanguageCapability> {
    SUPPORTED_LANGUAGES.to_vec()
}

#[tauri::command]
pub async fn interpreter_list_models<R: Runtime>(
    app: AppHandle<R>,
    engine: Option<String>,
) -> Vec<TranscriptionModelCapability> {
    let all = get_model_capabilities(&app).await;
    if let Some(eng) = engine.filter(|e| !e.trim().is_empty()) {
        if let Ok(norm) = normalize_engine_name(&eng) {
            return all.into_iter().filter(|m| m.engine == norm).collect();
        }
    }
    all
}

#[tauri::command]
pub async fn interpreter_get_model_capabilities<R: Runtime>(
    app: AppHandle<R>,
) -> Vec<TranscriptionModelCapability> {
    get_model_capabilities(&app).await
}

#[tauri::command]
pub async fn interpreter_check_model_language_support<R: Runtime>(
    app: AppHandle<R>,
    engine: String,
    model_id: String,
    my_language: String,
    participant_language: String,
) -> ModelCompatibilityResult {
    check_model_language_support(&app, &engine, &model_id, &my_language, &participant_language).await
}

#[tauri::command]
pub async fn interpreter_download_model<R: Runtime>(
    app: AppHandle<R>,
    engine: String,
    model_id: String,
) -> Result<(), String> {
    download_interpreter_model(&app, &engine, &model_id).await
}

#[tauri::command]
pub async fn interpreter_cancel_model_download<R: Runtime>(
    app: AppHandle<R>,
    engine: String,
    model_id: String,
) -> Result<(), String> {
    cancel_model_download(&app, &engine, &model_id).await
}

#[tauri::command]
pub fn interpreter_get_model_download_status(
    engine: String,
    model_id: String,
) -> InterpreterModelDownloadStatus {
    get_model_download_status(&engine, &model_id)
}

#[tauri::command]
pub async fn interpreter_verify_model_integrity<R: Runtime>(
    app: AppHandle<R>,
    engine: String,
    model_id: String,
) -> Result<bool, String> {
    verify_model_integrity(&app, &engine, &model_id).await
}

#[tauri::command]
pub async fn interpreter_validate_model_runtime<R: Runtime>(
    app: AppHandle<R>,
    engine: String,
    model_id: String,
) -> Result<bool, String> {
    validate_model_runtime(&app, &engine, &model_id).await
}

#[tauri::command]
pub async fn interpreter_validate_config<R: Runtime>(
    app: AppHandle<R>,
    config: InterpreterConfig,
) -> Result<ValidationCheckResult, String> {
    Ok(validate_interpreter_config(&app, &config).await)
}

#[tauri::command]
pub async fn interpreter_get_settings(
    state: State<'_, AppState>,
) -> Result<InterpreterConfig, String> {
    let pool = state.db_manager.pool();
    let row: Option<(String,)> = sqlx::query_as(
        "SELECT config_json FROM interpreter_settings WHERE id = 'default' LIMIT 1",
    )
    .fetch_optional(pool)
    .await
    .map_err(|e| format!("Failed to load interpreter settings: {}", e))?;

    if let Some((json,)) = row {
        if let Ok(cfg) = serde_json::from_str::<InterpreterConfig>(&json) {
            return Ok(cfg);
        }
    }
    Ok(InterpreterConfig::default())
}

#[tauri::command]
pub async fn interpreter_save_settings(
    state: State<'_, AppState>,
    config: InterpreterConfig,
) -> Result<(), String> {
    config.validate_invariants()?;
    let json = serde_json::to_string(&config)
        .map_err(|e| format!("Failed to serialize interpreter settings: {}", e))?;
    sqlx::query(
        "INSERT OR REPLACE INTO interpreter_settings (id, config_json, updated_at) VALUES ('default', ?, ?)",
    )
    .bind(json)
    .bind(Utc::now().to_rfc3339())
    .execute(state.db_manager.pool())
    .await
    .map_err(|e| format!("Failed to save interpreter settings: {}", e))?;
    Ok(())
}

#[tauri::command]
pub async fn interpreter_reset_settings(
    state: State<'_, AppState>,
) -> Result<InterpreterConfig, String> {
    let default_cfg = InterpreterConfig::default();
    let json = serde_json::to_string(&default_cfg)
        .map_err(|e| format!("Failed to serialize defaults: {}", e))?;
    sqlx::query(
        "INSERT OR REPLACE INTO interpreter_settings (id, config_json, updated_at) VALUES ('default', ?, ?)",
    )
    .bind(json)
    .bind(Utc::now().to_rfc3339())
    .execute(state.db_manager.pool())
    .await
    .map_err(|e| format!("Failed to reset interpreter settings: {}", e))?;
    Ok(default_cfg)
}

#[tauri::command]
pub async fn interpreter_start_session<R: Runtime>(
    app: AppHandle<R>,
    meeting_id: Option<String>,
    config: InterpreterConfig,
) -> Result<String, String> {
    if let Some(app_state) = app.try_state::<AppState>() {
        if let Ok(json) = serde_json::to_string(&config) {
            let _ = sqlx::query(
                "INSERT OR REPLACE INTO interpreter_settings (id, config_json, updated_at) VALUES ('default', ?, ?)",
            )
            .bind(json)
            .bind(Utc::now().to_rfc3339())
            .execute(app_state.db_manager.pool())
            .await;
        }
    }
    start_interpreter_session(&app, meeting_id, config).await
}

#[tauri::command]
pub async fn interpreter_stop_session<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    stop_interpreter_session(&app).await
}

#[tauri::command]
pub fn interpreter_pause_translation() -> Result<(), String> {
    set_interpreter_paused(true)
}

#[tauri::command]
pub fn interpreter_resume_translation() -> Result<(), String> {
    set_interpreter_paused(false)
}

#[tauri::command]
pub fn interpreter_list_output_devices() -> Vec<String> {
    let host = cpal::default_host();
    let Ok(devices) = host.output_devices() else {
        return Vec::new();
    };
    devices.filter_map(|d| d.name().ok()).collect()
}

#[tauri::command]
pub fn interpreter_list_tts_voices(language: Option<String>) -> Vec<String> {
    NativeTtsProvider::list_voices(language.as_deref())
}

#[tauri::command]
pub fn interpreter_detect_virtual_mics() -> VirtualMicInfo {
    detect_virtual_mics()
}

#[tauri::command]
pub async fn interpreter_run_virtual_mic_test(
    virtual_mic_device_id: Option<String>,
    language: Option<String>,
    voice: Option<String>,
) -> Result<VirtualMicTestResult, String> {
    Ok(run_virtual_mic_self_test(virtual_mic_device_id, language, voice).await)
}

#[tauri::command]
pub fn interpreter_set_mute(incoming: Option<bool>, outgoing: Option<bool>) -> Result<(), String> {
    set_interpreter_mute(incoming, outgoing)
}

#[tauri::command]
pub fn interpreter_update_gains(
    incoming_original: f32,
    incoming_translated: f32,
    master: f32,
    ducking: bool,
    outgoing_original: Option<f32>,
    outgoing_translated: Option<f32>,
) -> Result<(), String> {
    update_interpreter_gains(
        incoming_original,
        incoming_translated,
        master,
        ducking,
        outgoing_original,
        outgoing_translated,
    )
}

#[tauri::command]
pub fn interpreter_get_diagnostics() -> InterpreterDiagnostics {
    get_interpreter_diagnostics()
}

#[tauri::command]
pub async fn interpreter_attach_meeting(
    state: State<'_, AppState>,
    session_id: String,
    meeting_id: String,
) -> Result<(), String> {
    let pool = state.db_manager.pool();
    let mut tx = pool
        .begin()
        .await
        .map_err(|e| format!("Failed to start transaction: {}", e))?;

    sqlx::query("UPDATE interpreter_sessions SET meeting_id = ? WHERE id = ?")
        .bind(&meeting_id)
        .bind(&session_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| format!("Failed to attach interpreter session: {}", e))?;

    sqlx::query("UPDATE interpreter_segments SET meeting_id = ? WHERE session_id = ?")
        .bind(&meeting_id)
        .bind(&session_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| format!("Failed to attach interpreter segments: {}", e))?;

    tx.commit()
        .await
        .map_err(|e| format!("Failed to commit attachment transaction: {}", e))?;

    Ok(())
}

#[tauri::command]
pub async fn interpreter_get_session_segments(
    state: State<'_, AppState>,
    meeting_id: String,
) -> Result<Vec<InterpreterTranscriptSegment>, String> {
    let rows: Vec<(
        String,
        String,
        Option<String>,
        String,
        String,
        i64,
        i64,
        String,
        Option<String>,
        String,
        String,
        Option<String>,
        i64,
        i64,
        String,
        i64,
    )> = sqlx::query_as(
        "SELECT id, session_id, meeting_id, stream_id, direction, sequence_number, revision, \
         configured_source_language, detected_language, target_language, original_text, \
         translated_text, start_time_ms, end_time_ms, translation_status, is_final \
         FROM interpreter_segments WHERE meeting_id = ? \
         ORDER BY start_time_ms ASC, sequence_number ASC, id ASC",
    )
    .bind(&meeting_id)
    .fetch_all(state.db_manager.pool())
    .await
    .map_err(|e| format!("Failed to fetch interpreter segments: {}", e))?;

    Ok(rows
        .into_iter()
        .map(|r| InterpreterTranscriptSegment {
            segment_id: r.0,
            session_id: r.1,
            meeting_id: r.2,
            stream_id: r.3,
            direction: if r.4 == "outgoing" {
                SegmentDirection::Outgoing
            } else {
                SegmentDirection::Incoming
            },
            sequence_number: r.5.max(0) as u64,
            revision: r.6.max(1) as u32,
            configured_source_language: r.7,
            detected_language: r.8,
            target_language: r.9,
            original_text: r.10,
            translated_text: r.11,
            start_time_ms: r.12.max(0) as u64,
            end_time_ms: r.13.max(0) as u64,
            translation_status: r.14,
            is_final: r.15 != 0,
            translation_latency_ms: None,
        })
        .collect())
}
