// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use log::{debug as log_debug, error as log_error, info as log_info, warn as log_warn};
use crate::utils::url_origin_for_log;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_store::StoreExt;

use crate::{
    database::{
        models::MeetingModel,
        repositories::{
            meeting::MeetingsRepository, setting::SettingsRepository,
            transcript::TranscriptsRepository,
        },
    },
    state::AppState,
    summary::CustomOpenAIConfig,
};

// Hardcoded server URL
const APP_SERVER_URL: &str = "http://localhost:5167";

#[derive(Debug, Serialize, Deserialize)]
pub struct ApiResponse<T> {
    pub success: bool,
    pub data: Option<T>,
    pub error: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Meeting {
    pub id: String,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub created_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub folder_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub formatted_duration: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub summary: Option<serde_json::Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub summary_status: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct SearchRequest {
    pub query: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct TranscriptSearchResult {
    pub id: String,
    pub title: String,
    #[serde(rename = "matchContext")]
    pub match_context: String,
    pub timestamp: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ProfileRequest {
    pub email: String,
    pub license_key: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct SaveProfileRequest {
    pub id: String,
    pub email: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct UpdateProfileRequest {
    pub email: String,
    pub license_key: String,
    pub company: String,
    pub position: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ModelConfig {
    pub provider: String,
    pub model: String,
    #[serde(rename = "whisperModel")]
    pub whisper_model: String,
    #[serde(rename = "apiKey")]
    pub api_key: Option<String>,
    #[serde(rename = "ollamaEndpoint")]
    pub ollama_endpoint: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct SaveModelConfigRequest {
    pub provider: String,
    pub model: String,
    #[serde(rename = "whisperModel")]
    pub whisper_model: String,
    #[serde(rename = "apiKey")]
    pub api_key: Option<String>,
    #[serde(rename = "ollamaEndpoint")]
    pub ollama_endpoint: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct GetApiKeyRequest {
    pub provider: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct TranscriptConfig {
    pub provider: String,
    pub model: String,
    #[serde(rename = "apiKey")]
    pub api_key: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct SaveTranscriptConfigRequest {
    pub provider: String,
    pub model: String,
    #[serde(rename = "apiKey")]
    pub api_key: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct DeleteMeetingRequest {
    pub meeting_id: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct MeetingDetails {
    pub id: String,
    pub title: String,
    pub created_at: String,
    pub updated_at: String,
    pub transcripts: Vec<MeetingTranscript>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub summary: Option<serde_json::Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub formatted_duration: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct MeetingTranscript {
    pub id: String,
    pub text: String,
    pub timestamp: String,
    // Recording-relative timestamps for audio-transcript synchronization
    #[serde(skip_serializing_if = "Option::is_none")]
    pub audio_start_time: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub audio_end_time: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub speaker: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub original_text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub enhanced: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub enhanced_at: Option<String>,
}

/// Meeting metadata without transcripts (for pagination)
#[derive(Debug, Serialize, Deserialize)]
pub struct MeetingMetadata {
    pub id: String,
    pub title: String,
    pub created_at: String,
    pub updated_at: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub folder_path: Option<String>,
}

/// Paginated transcripts response with total count
#[derive(Debug, Serialize, Deserialize)]
pub struct PaginatedTranscriptsResponse {
    pub transcripts: Vec<MeetingTranscript>,
    pub total_count: i64,
    pub has_more: bool,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct SaveMeetingTitleRequest {
    pub meeting_id: String,
    pub title: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct SaveMeetingSummaryRequest {
    pub meeting_id: String,
    pub summary: serde_json::Value,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct SaveTranscriptRequest {
    pub meeting_title: String,
    pub transcripts: Vec<TranscriptSegment>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct TranscriptSegment {
    pub id: String,
    pub text: String,
    pub timestamp: String,
    // NEW: Recording-relative timestamps for playback synchronization
    #[serde(skip_serializing_if = "Option::is_none")]
    pub audio_start_time: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub audio_end_time: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub speaker: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Profile {
    pub id: String,
    pub name: Option<String>,
    pub email: String,
    pub license_key: String,
    pub company: Option<String>,
    pub position: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub is_licensed: bool,
}

// Helper function to get auth token from store (optional)
#[allow(dead_code)]
async fn get_auth_token<R: Runtime>(app: &AppHandle<R>) -> Option<String> {
    let store = match app.store("store.json") {
        Ok(store) => store,
        Err(_) => return None,
    };

    match store.get("authToken") {
        Some(token) if token.as_str().is_some() => {
            log_info!("Auth token loaded from store");
            token.as_str().map(str::to_owned)
        }
        Some(_) => {
            log_warn!("Auth token in store is not a string");
            None
        }
        None => {
            log_warn!("No auth token found in store");
            None
        }
    }
}

// Helper function to get server address - now hardcoded
async fn get_server_address<R: Runtime>(_app: &AppHandle<R>) -> Result<String, String> {
    log_info!(
        "Using configured API origin={}",
        url_origin_for_log(APP_SERVER_URL)
    );
    Ok(APP_SERVER_URL.to_string())
}

// Generic API call function with optional authentication
fn reqwest_error_class(error: &reqwest::Error) -> &'static str {
    if error.is_timeout() {
        "timeout"
    } else if error.is_connect() {
        "connect"
    } else if error.is_status() {
        "status"
    } else if error.is_decode() {
        "decode"
    } else {
        "request"
    }
}
async fn make_api_request<R: Runtime, T: for<'de> Deserialize<'de>>(
    app: &AppHandle<R>,
    endpoint: &str,
    method: &str,
    body: Option<&str>,
    additional_headers: Option<HashMap<String, String>>,
    auth_token: Option<String>,
) -> Result<T, String> {
    let server_url = get_server_address(app).await?;
    make_api_request_to_server(
        &server_url,
        endpoint,
        method,
        body,
        additional_headers,
        auth_token,
    )
    .await
}

async fn make_api_request_to_server<T: for<'de> Deserialize<'de>>(
    server_url: &str,
    endpoint: &str,
    method: &str,
    body: Option<&str>,
    additional_headers: Option<HashMap<String, String>>,
    auth_token: Option<String>,
) -> Result<T, String> {
    let client = reqwest::Client::new();
    let url = format!("{}{}", server_url, endpoint);
    let origin = url_origin_for_log(&url);
    log_info!(
        "API request started; method={}, route={}, origin={}",
        method,
        endpoint.split('?').next().unwrap_or(endpoint),
        origin
    );

    let mut request = match method.to_uppercase().as_str() {
        "GET" => client.get(&url),
        "POST" => client.post(&url),
        "PUT" => client.put(&url),
        "DELETE" => client.delete(&url),
        _ => return Err(format!("Unsupported HTTP method: {}", method)),
    };

    if let Some(token) = auth_token {
        request = request.header("Authorization", format!("Bearer {}", token));
    } else {
        log_warn!("API request has no authorization token");
    }

    request = request.header("Content-Type", "application/json");
    if let Some(headers) = additional_headers {
        for (key, value) in headers {
            request = request.header(&key, &value);
        }
    }
    if let Some(body_str) = body {
        request = request.body(body_str.to_string());
    }

    let response = request.send().await.map_err(|error| {
        log_error!(
            "API request failed; method={}, route={}, origin={}, error_class={}",
            method,
            endpoint.split('?').next().unwrap_or(endpoint),
            origin,
            reqwest_error_class(&error)
        );
        format!("Request failed: {}", error)
    })?;
    let status = response.status();

    if !status.is_success() {
        let error_text = response
            .text()
            .await
            .unwrap_or_else(|_| "Unknown error".to_string());
        log_error!(
            "API response failed; method={}, route={}, origin={}, status={}, response_bytes={}",
            method,
            endpoint.split('?').next().unwrap_or(endpoint),
            origin,
            status,
            error_text.len()
        );
        return Err(format!("HTTP {}: {}", status, error_text));
    }

    let response_text = response.text().await.map_err(|error| {
        log_error!(
            "API response read failed; method={}, route={}, origin={}, error_class={}",
            method,
            endpoint.split('?').next().unwrap_or(endpoint),
            origin,
            reqwest_error_class(&error)
        );
        format!("Failed to read response: {}", error)
    })?;
    log_info!(
        "API response received; method={}, route={}, origin={}, status={}, response_bytes={}",
        method,
        endpoint.split('?').next().unwrap_or(endpoint),
        origin,
        status,
        response_text.len()
    );

    serde_json::from_str(&response_text).map_err(|error| {
        log_error!(
            "API response parse failed; method={}, route={}, origin={}, status={}, error_class=json",
            method,
            endpoint.split('?').next().unwrap_or(endpoint),
            origin,
            status
        );
        format!("Failed to parse JSON: {}", error)
    })
}

// API Commands for Tauri

#[tauri::command]
pub async fn api_get_meetings<R: Runtime>(
    _app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    auth_token: Option<String>,
) -> Result<Vec<Meeting>, String> {
    log_info!(
        "api_get_meetings called with auth_token(native) : {}",
        auth_token.is_some()
    );
    let pool = state.db_manager.pool();
    let meetings: Result<Vec<MeetingModel>, sqlx::Error> =
        MeetingsRepository::get_meetings(pool).await;

    match meetings {
        Ok(meeting_models) => {
            log_info!("Successfully got {} meetings", meeting_models.len());

            // Query existing summaries from summary_processes
            let summary_rows: Vec<(String, Option<String>, String)> = sqlx::query_as(
                "SELECT meeting_id, result, status FROM summary_processes WHERE result IS NOT NULL"
            )
            .fetch_all(pool)
            .await
            .unwrap_or_default();

            let mut summary_map: std::collections::HashMap<String, (serde_json::Value, String)> = std::collections::HashMap::new();
            for (m_id, res_str, status) in summary_rows {
                if let Some(s) = res_str {
                    if let Ok(val) = serde_json::from_str::<serde_json::Value>(&s) {
                        summary_map.insert(m_id, (val, status));
                    }
                }
            }

            // Query calculated durations for meetings that have missing/0.0 duration
            let duration_rows: Vec<(String, Option<f64>, Option<f64>, Option<f64>)> = sqlx::query_as(
                "SELECT meeting_id, MAX(audio_end_time), MAX(audio_start_time), MAX(duration) FROM transcripts GROUP BY meeting_id"
            )
            .fetch_all(pool)
            .await
            .unwrap_or_default();

            let mut dur_map: std::collections::HashMap<String, f64> = std::collections::HashMap::new();
            for (m_id, end_sec, start_sec, seg_dur) in duration_rows {
                let calc = if let Some(end) = end_sec {
                    if end > 0.0 { end } else { 0.0 }
                } else if let (Some(start), Some(dur)) = (start_sec, seg_dur) {
                    start + dur
                } else {
                    0.0
                };
                if calc > 0.0 {
                    dur_map.insert(m_id, calc);
                }
            }

            let mut result: Vec<Meeting> = Vec::new();
            for m in meeting_models {
                let mut d_val = m.duration.unwrap_or(0.0);
                if d_val <= 0.0 {
                    if let Some(&calc) = dur_map.get(&m.id) {
                        d_val = calc;
                        // Lazily persist calculated duration to meetings table
                        let _ = sqlx::query("UPDATE meetings SET duration = ? WHERE id = ?")
                            .bind(calc)
                            .bind(&m.id)
                            .execute(pool)
                            .await;
                    }
                }

                let formatted_duration = if d_val > 0.0 {
                    let total = d_val.round() as u64;
                    let h = total / 3600;
                    let min = (total % 3600) / 60;
                    let sec = total % 60;
                    if h > 0 {
                        Some(format!("{:02}:{:02}:{:02}", h, min, sec))
                    } else {
                        Some(format!("{:02}:{:02}", min, sec))
                    }
                } else {
                    Some("00:00".to_string())
                };

                let (sum_val, sum_status) = if let Some((v, st)) = summary_map.remove(&m.id) {
                    (Some(v), Some(st))
                } else {
                    (None, None)
                };

                result.push(Meeting {
                    id: m.id,
                    title: m.title,
                    created_at: Some(m.created_at.0.to_rfc3339()),
                    updated_at: Some(m.updated_at.0.to_rfc3339()),
                    folder_path: m.folder_path,
                    duration: Some(d_val),
                    formatted_duration,
                    summary: sum_val,
                    summary_status: sum_status,
                });
            }
            Ok(result)
        }
        Err(e) => {
            log_error!("Error getting meetings: {}", e);
            Err(e.to_string())
        }
    }
}

#[tauri::command]
pub async fn api_search_transcripts<R: Runtime>(
    _app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    query: String,
    auth_token: Option<String>,
) -> Result<Vec<TranscriptSearchResult>, String> {
    log_info!(
        "Transcript search requested; query_chars={}, auth_present={}",
        query.chars().count(),
        auth_token.is_some()
    );

    let pool = state.db_manager.pool();

    match TranscriptsRepository::search_transcripts(pool, &query).await {
        Ok(results) => {
            log_info!(
                "Search completed successfully with {} results.",
                results.len()
            );
            Ok(results)
        }
        Err(e) => {
            log_error!("Transcript search failed");
            Err(format!("Failed to search transcripts: {}", e))
        }
    }
}

#[tauri::command]
pub async fn api_get_profile<R: Runtime>(
    app: AppHandle<R>,
    email: String,
    license_key: String,
    auth_token: Option<String>,
) -> Result<Profile, String> {
    log_info!("Profile lookup requested; auth_present={}", auth_token.is_some());

    let profile_request = ProfileRequest { email, license_key };
    let body = serde_json::to_string(&profile_request).map_err(|e| e.to_string())?;

    make_api_request::<R, Profile>(&app, "/get-profile", "POST", Some(&body), None, auth_token)
        .await
}

#[tauri::command]
pub async fn api_save_profile<R: Runtime>(
    app: AppHandle<R>,
    id: String,
    email: String,
    auth_token: Option<String>,
) -> Result<serde_json::Value, String> {
    log_info!("Profile save requested; auth_present={}", auth_token.is_some());

    let save_request = SaveProfileRequest { id, email };
    let body = serde_json::to_string(&save_request).map_err(|e| e.to_string())?;

    make_api_request::<R, serde_json::Value>(
        &app,
        "/save-profile",
        "POST",
        Some(&body),
        None,
        auth_token,
    )
    .await
}

#[tauri::command]
pub async fn api_update_profile<R: Runtime>(
    app: AppHandle<R>,
    email: String,
    license_key: String,
    company: String,
    position: String,
    auth_token: Option<String>,
) -> Result<serde_json::Value, String> {
    log_info!("Profile update requested; auth_present={}", auth_token.is_some());

    let update_request = UpdateProfileRequest {
        email,
        license_key,
        company,
        position,
    };
    let body = serde_json::to_string(&update_request).map_err(|e| e.to_string())?;

    make_api_request::<R, serde_json::Value>(
        &app,
        "/update-profile",
        "POST",
        Some(&body),
        None,
        auth_token,
    )
    .await
}

#[tauri::command]
pub async fn api_get_model_config<R: Runtime>(
    _app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    _auth_token: Option<String>,
) -> Result<Option<ModelConfig>, String> {
    log_info!("api_get_model_config called (native)");
    let pool = state.db_manager.pool();

    match SettingsRepository::get_model_config(pool).await {
        Ok(Some(config)) => {
            log_info!(
                "Model config loaded; provider={}, model={}, whisper_model={}, endpoint_configured={}",
                config.provider,
                config.model,
                config.whisper_model,
                config.ollama_endpoint.is_some()
            );
            match SettingsRepository::get_api_key(pool, &config.provider).await {
                Ok(api_key) => {
                    log_info!("Successfully retrieved model config and API key.");
                    Ok(Some(ModelConfig {
                        provider: config.provider,
                        model: config.model,
                        whisper_model: config.whisper_model,
                        api_key,
                        ollama_endpoint: config.ollama_endpoint,
                    }))
                }
                Err(e) => {
                    log_error!(
                        "Failed to get API key for provider {}: {}",
                        &config.provider,
                        e
                    );
                    Err(e.to_string())
                }
            }
        }
        Ok(None) => {
            log_warn!("⚠️ No model config found in database - database may be empty or settings table not initialized");
            Ok(None)
        }
        Err(e) => {
            log_error!("❌ Failed to get model config from database: {}", e);
            Err(e.to_string())
        }
    }
}

#[tauri::command]
pub async fn api_save_model_config<R: Runtime>(
    _app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    provider: String,
    model: String,
    whisper_model: String,
    api_key: Option<String>,
    ollama_endpoint: Option<String>,
    _auth_token: Option<String>,
) -> Result<serde_json::Value, String> {
    let norm_provider = crate::summary::keychain::normalize_provider_name(&provider);
    log_info!(
        "Model config save requested; provider={} (normalized={}), model={}, whisper_model={}, endpoint_configured={}",
        provider,
        norm_provider,
        model,
        whisper_model,
        ollama_endpoint.is_some()
    );
    let pool = state.db_manager.pool();

    if let Err(e) = SettingsRepository::save_model_config(
        pool,
        &norm_provider,
        &model,
        &whisper_model,
        ollama_endpoint.as_deref(),
    )
    .await
    {
        log_error!("❌ Failed to save model config to database: {}", e);
        return Err(e.to_string());
    }

    if let Some(key) = api_key {
        if !key.trim().is_empty() && !key.contains("...") {
            log_info!("🔑 API key provided, securely persisting...");
            if let Err(e) = SettingsRepository::save_api_key(pool, &norm_provider, &key).await {
                log_error!("❌ Failed to save API key: {}", e);
                return Err(e.to_string());
            }
        }
    }

    // Trigger graceful shutdown of built-in AI sidecar if it's running
    if let Err(e) = crate::summary::summary_engine::client::shutdown_sidecar_gracefully().await {
        log_warn!("Failed to initiate graceful sidecar shutdown: {}", e);
    }

    log_info!("✅ Successfully saved model configuration to database and keychain");
    Ok(
        serde_json::json!({ "status": "success", "message": "Model configuration saved successfully" }),
    )
}

#[tauri::command]
pub async fn api_get_api_key<R: Runtime>(
    _app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    provider: String,
    _auth_token: Option<String>,
) -> Result<String, String> {
    let norm_provider = crate::summary::keychain::normalize_provider_name(&provider);
    log_info!(
        "api_get_api_key called for provider '{}' (normalized '{}')",
        &provider,
        &norm_provider
    );
    // Check macOS Keychain first
    if let Some(key) = crate::summary::keychain::get_key(&norm_provider) {
        if !key.trim().is_empty() {
            return Ok(key);
        }
    }

    match SettingsRepository::get_api_key(&state.db_manager.pool(), &norm_provider).await {
        Ok(key) => {
            Ok(key.unwrap_or_default())
        }
        Err(e) => {
            log_error!("Failed to get API key for provider '{}': {}", &provider, e);
            Err(e.to_string())
        }
    }
}

#[tauri::command]
pub async fn api_get_transcript_config<R: Runtime>(
    _app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    _auth_token: Option<String>,
) -> Result<Option<TranscriptConfig>, String> {
    log_info!("api_get_transcript_config called (native)");
    let pool = state.db_manager.pool();

    match SettingsRepository::get_transcript_config(pool).await {
        Ok(Some(config)) => {
            log_info!(
                "Found transcript config: provider={}, model={}",
                &config.provider,
                &config.model
            );
            match SettingsRepository::get_transcript_api_key(pool, &config.provider).await {
                Ok(api_key) => {
                    log_info!("Successfully retrieved transcript config and API key.");
                    Ok(Some(TranscriptConfig {
                        provider: config.provider,
                        model: config.model,
                        api_key,
                    }))
                }
                Err(e) => {
                    log_error!(
                        "Failed to get transcript API key for provider {}: {}",
                        &config.provider,
                        e
                    );
                    Err(e.to_string())
                }
            }
        }
        Ok(None) => {
            log_info!("No transcript config found, returning default.");
            Ok(Some(TranscriptConfig {
                provider: "parakeet".to_string(),
                model: crate::config::DEFAULT_PARAKEET_MODEL.to_string(),
                api_key: None,
            }))
        }
        Err(e) => {
            log_error!("Failed to get transcript config: {}", e);
            Err(e.to_string())
        }
    }
}

#[tauri::command]
pub async fn api_save_transcript_config<R: Runtime>(
    _app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    provider: String,
    model: String,
    api_key: Option<String>,
    _auth_token: Option<String>,
) -> Result<serde_json::Value, String> {
    log_info!(
        "Transcript config save requested; provider={}, model={}",
        provider,
        model
    );
    let pool = state.db_manager.pool();

    if let Err(e) = SettingsRepository::save_transcript_config(pool, &provider, &model).await {
        log_error!("Failed to save transcript config: {}", e);
        return Err(e.to_string());
    }

    if let Some(key) = api_key {
        if !key.is_empty() {
            log_info!("API key provided, saving for transcript provider...");
            if let Err(e) = SettingsRepository::save_transcript_api_key(pool, &provider, &key).await
            {
                log_error!("Failed to save transcript API key: {}", e);
                return Err(e.to_string());
            }
        }
    }

    log_info!("Successfully saved transcript configuration.");
    Ok(
        serde_json::json!({ "status": "success", "message": "Transcript configuration saved successfully" }),
    )
}

#[tauri::command]
pub async fn api_get_live_timing_settings<R: Runtime>(
    _app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
) -> Result<crate::database::models::LiveSegmentationConfig, String> {
    let pool = state.db_manager.pool();
    SettingsRepository::get_live_timing_settings(pool)
        .await
        .map_err(|e| format!("Failed to read live timing settings: {}", e))
}

#[tauri::command]
pub async fn api_save_live_timing_settings<R: Runtime>(
    _app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    live_pause_ms: u32,
    live_max_segment_ms: u32,
    live_speaker_change_cut: bool,
) -> Result<crate::database::models::LiveSegmentationConfig, String> {
    let pool = state.db_manager.pool();
    let cfg = crate::database::models::LiveSegmentationConfig {
        pause_ms: live_pause_ms,
        max_seg_ms: live_max_segment_ms,
        speaker_change_cut: live_speaker_change_cut,
    };
    SettingsRepository::save_live_timing_settings(pool, cfg)
        .await
        .map_err(|e| format!("Failed to save live timing settings: {}", e))
}

#[tauri::command]
pub async fn api_get_transcript_api_key<R: Runtime>(
    _app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    provider: String,
    _auth_token: Option<String>,
) -> Result<String, String> {
    log_info!(
        "api_get_transcript_api_key called (native) for provider '{}'",
        &provider
    );
    match SettingsRepository::get_transcript_api_key(&state.db_manager.pool(), &provider).await {
        Ok(key) => {
            log_info!(
                "Successfully retrieved transcript API key for provider '{}'.",
                &provider
            );
            Ok(key.unwrap_or_default())
        }
        Err(e) => {
            log_error!(
                "Failed to get transcript API key for provider '{}': {}",
                &provider,
                e
            );
            Err(e.to_string())
        }
    }
}

#[tauri::command]
pub async fn api_delete_api_key<R: Runtime>(
    _app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    provider: String,
    _auth_token: Option<String>,
) -> Result<(), String> {
    log_info!(
        "log_api_delete_api_key called (native) for provider '{}'",
        &provider
    );
    match SettingsRepository::delete_api_key(&state.db_manager.pool(), &provider).await {
        Ok(_) => {
            log_info!("Successfully deleted API key for provider '{}'.", &provider);
            Ok(())
        }
        Err(e) => {
            log_error!(
                "Failed to delete API key for provider '{}': {}",
                &provider,
                e
            );
            Err(e.to_string())
        }
    }
}

#[tauri::command]
pub async fn api_delete_meeting<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    meeting_id: String,
    auth_token: Option<String>,
) -> Result<serde_json::Value, String> {
    log_info!(
        "api_delete_meeting called for meeting_id(native): {}, auth_token: {}",
        meeting_id,
        auth_token.is_some()
    );

    let pool = state.db_manager.pool();
    let root = crate::audio::storage::audio_dir(&app).await;

    match crate::audio::meeting_folders::delete_meeting_and_folder(pool, &root, &meeting_id).await {
        Ok(true) => {
            crate::audio::storage::invalidate_storage_cache().await;
            log_info!("Successfully deleted meeting and folder for {}", meeting_id);
            Ok(serde_json::json!({
                "status": "success",
                "message": "Meeting and recording folder deleted successfully"
            }))
        }
        Ok(false) => {
            log_warn!("Meeting not found or already deleted: {}", meeting_id);
            Err(format!(
                "Meeting not found or could not be deleted: {}",
                meeting_id
            ))
        }
        Err(e) => {
            log_error!("Error deleting meeting {}: {}", meeting_id, e);
            Err(format!("Failed to delete meeting: {}", e))
        }
    }
}

#[tauri::command]
pub async fn api_get_meeting<R: Runtime>(
    _app: AppHandle<R>,
    meeting_id: String,
    state: tauri::State<'_, AppState>,
    auth_token: Option<String>,
) -> Result<MeetingDetails, String> {
    log_info!(
        "api_get_meeting called(native) for meeting_id: {}, auth_token: {}",
        meeting_id,
        auth_token.is_some()
    );

    let pool = state.db_manager.pool();

    match MeetingsRepository::get_meeting(pool, &meeting_id).await {
        Ok(Some(meeting)) => {
            log_info!("Successfully retrieved meeting {}", meeting_id);
            Ok(meeting)
        }
        Ok(None) => {
            log_warn!("Meeting not found: {}", meeting_id);
            Err(format!("Meeting not found: {}", meeting_id))
        }
        Err(e) => {
            log_error!("Error retrieving meeting {}: {}", meeting_id, e);
            Err(format!("Failed to retrieve meeting: {}", e))
        }
    }
}

/// Get meeting metadata without transcripts (for pagination)
#[tauri::command]
pub async fn api_get_meeting_metadata<R: Runtime>(
    _app: AppHandle<R>,
    meeting_id: String,
    state: tauri::State<'_, AppState>,
) -> Result<MeetingMetadata, String> {
    log_info!("api_get_meeting_metadata called for meeting_id: {}", meeting_id);

    let pool = state.db_manager.pool();

    match MeetingsRepository::get_meeting_metadata(pool, &meeting_id).await {
        Ok(Some(meeting)) => {
            log_info!("Successfully retrieved meeting metadata {}", meeting_id);
            Ok(MeetingMetadata {
                id: meeting.id,
                title: meeting.title,
                created_at: meeting.created_at.0.to_rfc3339(),
                updated_at: meeting.updated_at.0.to_rfc3339(),
                folder_path: meeting.folder_path,
            })
        }
        Ok(None) => {
            log_warn!("Meeting not found: {}", meeting_id);
            Err(format!("Meeting not found: {}", meeting_id))
        }
        Err(e) => {
            log_error!("Error retrieving meeting metadata {}: {}", meeting_id, e);
            Err(format!("Failed to retrieve meeting metadata: {}", e))
        }
    }
}

/// Get paginated transcripts for a meeting
#[tauri::command]
pub async fn api_get_meeting_transcripts<R: Runtime>(
    _app: AppHandle<R>,
    meeting_id: String,
    limit: i64,
    offset: i64,
    state: tauri::State<'_, AppState>,
) -> Result<PaginatedTranscriptsResponse, String> {
    log_info!(
        "api_get_meeting_transcripts called for meeting_id: {}, limit: {}, offset: {}",
        meeting_id,
        limit,
        offset
    );

    let pool = state.db_manager.pool();

    match MeetingsRepository::get_meeting_transcripts_paginated(pool, &meeting_id, limit, offset).await {
        Ok((transcripts, total_count)) => {
            log_info!(
                "Successfully retrieved {} transcripts for meeting {} (total: {})",
                transcripts.len(),
                meeting_id,
                total_count
            );

            // Convert Transcript to MeetingTranscript
            let meeting_transcripts = transcripts
                .into_iter()
                .map(|t| MeetingTranscript {
                    id: t.id,
                    text: t.transcript,
                    timestamp: t.timestamp,
                    audio_start_time: t.audio_start_time,
                    audio_end_time: t.audio_end_time,
                    duration: t.duration,
                    speaker: t.speaker,
                    original_text: t.original_text,
                    enhanced: t.enhanced,
                    enhanced_at: t.enhanced_at,
                })
                .collect::<Vec<_>>();

            let has_more = (offset + meeting_transcripts.len() as i64) < total_count;

            Ok(PaginatedTranscriptsResponse {
                transcripts: meeting_transcripts,
                total_count,
                has_more,
            })
        }
        Err(e) => {
            log_error!("Error retrieving transcripts for meeting {}: {}", meeting_id, e);
            Err(format!("Failed to retrieve transcripts: {}", e))
        }
    }
}

#[tauri::command]
pub async fn api_save_meeting_title<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    meeting_id: String,
    title: String,
    auth_token: Option<String>,
) -> Result<serde_json::Value, String> {
    log_info!(
        "api_save_meeting_title called for meeting_id: {}, auth_token: {}",
        meeting_id,
        auth_token.is_some()
    );
    let cleaned: String = title.chars().filter(|c| !c.is_control()).collect();
    let collapsed: String = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    let final_title = if collapsed.is_empty() {
        return Err("Meeting title cannot be empty".to_string());
    } else if collapsed.chars().count() > 120 {
        collapsed.chars().take(120).collect()
    } else {
        collapsed
    };

    let pool = state.db_manager.pool();
    let root = crate::audio::storage::audio_dir(&app).await;

    match crate::audio::meeting_folders::rename_meeting_and_folder(pool, &root, &meeting_id, &final_title).await {
        Ok((true, new_folder)) => {
            crate::audio::storage::invalidate_storage_cache().await;
            log_info!("Successfully saved meeting title and synced folder");
            Ok(serde_json::json!({
                "message": "Meeting title saved successfully",
                "title": final_title,
                "folderPath": new_folder
            }))
        }
        Ok((false, _)) => {
            // Meeting might have been created client-side; defensively create it in meetings table so title is persisted!
            let now = chrono::Utc::now();
            let ins_res = sqlx::query(
                "INSERT INTO meetings (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)
                 ON CONFLICT(id) DO UPDATE SET title = excluded.title, updated_at = excluded.updated_at",
            )
            .bind(&meeting_id)
            .bind(&final_title)
            .bind(now)
            .bind(now)
            .execute(pool)
            .await;

            if ins_res.is_ok() {
                log_info!("Defensively created/updated meeting row for title save: {}", meeting_id);
                Ok(serde_json::json!({"message": "Meeting title saved successfully", "title": final_title}))
            } else {
                log_error!("No meeting found with id {}", meeting_id);
                Err(format!("No meeting found with id {}", meeting_id))
            }
        }
        Err(e) => {
            log_error!("Failed to update meeting {}", e);
            Err(e)
        }
    }
}

#[tauri::command]
pub async fn api_save_transcript<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    meeting_title: String,
    transcripts: Vec<serde_json::Value>,
    folder_path: Option<String>,
    auth_token: Option<String>,
    id: Option<String>,
    duration: Option<f64>,
) -> Result<serde_json::Value, String> {
    log_info!(
        "Transcript save requested; transcript_count={}, folder_configured={}, auth_present={}, custom_id={:?}, duration={:?}",
        transcripts.len(),
        folder_path.is_some(),
        auth_token.is_some(),
        id,
        duration
    );

    // Convert serde_json::Value to TranscriptSegment
    let transcripts_to_save: Vec<TranscriptSegment> = transcripts
        .into_iter()
        .map(serde_json::from_value)
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| {
            log_error!("Failed to parse transcript segments: {}", e);
            format!("Invalid transcript data format: {}. Please check the data structure.", e)
        })?;

    let pool = state.db_manager.pool();
    let root = crate::audio::storage::audio_dir(&app).await;

    // Normalize provided folder path inside recordings root; if present, rename to match title
    let normalized_folder = if let Some(ref fp) = folder_path {
        if let Ok((old_abs, old_rel)) = crate::audio::meeting_folders::resolve_contained_folder_abs(&root, fp) {
            let target_rel = crate::audio::meeting_folders::resolve_unique_folder_name(&root, &meeting_title, Some(&old_rel));
            if old_abs.exists() && target_rel != old_rel {
                let target_abs = root.join(&target_rel);
                if std::fs::rename(&old_abs, &target_abs).is_ok() {
                    Some(target_rel)
                } else {
                    Some(old_rel)
                }
            } else {
                Some(old_rel)
            }
        } else {
            None
        }
    } else {
        None
    };

    // Now, call the repository with the correctly typed data.
    match TranscriptsRepository::save_transcript(
        pool,
        &meeting_title,
        &transcripts_to_save,
        normalized_folder.clone(),
        id.as_deref(),
        duration,
    )
    .await
    {
        Ok(meeting_id) => {
            crate::audio::storage::invalidate_storage_cache().await;
            log_info!(
                "Successfully saved transcript and created meeting with id: {}",
                meeting_id
            );
            Ok(serde_json::json!({
                "status": "success",
                "message": "Transcript saved successfully",
                "meeting_id": meeting_id,
                "folder_path": normalized_folder
            }))
        }
        Err(e) => {
            log_error!("Transcript save failed: {}", e);
            Err(format!("Failed to save transcript: {}", e))
        }
    }
}

/// Opens the meeting's recording folder in the system file explorer
#[tauri::command]
pub async fn open_meeting_folder<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    meeting_id: String,
) -> Result<(), String> {
    log_info!("open_meeting_folder called for meeting_id: {}", meeting_id);

    let pool = state.db_manager.pool();

    // Get meeting with folder_path
    let meeting: Option<MeetingModel> = sqlx::query_as(
        "SELECT id, title, created_at, updated_at, folder_path, duration FROM meetings WHERE id = ?",
    )
    .bind(&meeting_id)
    .fetch_optional(pool)
    .await
    .map_err(|e| format!("Database error: {}", e))?;

    match meeting {
        Some(m) => {
            if let Some(folder_path) = m.folder_path {
                log_info!("Opening meeting folder; meeting_id={}", meeting_id);

                let root = crate::audio::storage::audio_dir(&app).await;
                let (path, rel_name) = crate::audio::meeting_folders::resolve_contained_folder_abs(&root, &folder_path)?;
                if !path.exists() {
                    log_warn!("Meeting folder does not exist; meeting_id={}", meeting_id);
                    return Err(format!("Recording folder not found: {}", rel_name));
                }

                // Open folder based on OS
                #[cfg(target_os = "macos")]
                {
                    std::process::Command::new("open")
                        .arg(&path)
                        .spawn()
                        .map_err(|e| format!("Failed to open folder: {}", e))?;
                }

                #[cfg(target_os = "windows")]
                {
                    std::process::Command::new("explorer")
                        .arg(&path)
                        .spawn()
                        .map_err(|e| format!("Failed to open folder: {}", e))?;
                }

                #[cfg(target_os = "linux")]
                {
                    std::process::Command::new("xdg-open")
                        .arg(&path)
                        .spawn()
                        .map_err(|e| format!("Failed to open folder: {}", e))?;
                }

                log_info!("Meeting folder opened; meeting_id={}", meeting_id);
                Ok(())
            } else {
                log_warn!("Meeting {} has no folder_path set", meeting_id);
                Err("Recording folder path not available for this meeting".to_string())
            }
        }
        None => {
            log_warn!("Meeting not found: {}", meeting_id);
            Err("Meeting not found".to_string())
        }
    }
}

// Simple test command to check backend connectivity
#[tauri::command]
pub async fn test_backend_connection<R: Runtime>(
    app: AppHandle<R>,
    auth_token: Option<String>,
) -> Result<String, String> {
    log_debug!("Testing backend connection...");

    let client = reqwest::Client::new();
    let server_url = get_server_address(&app).await?;

    log_debug!("Testing connection to origin={}", url_origin_for_log(&server_url));

    let mut request = client.get(&format!("{}/docs", server_url));

    if let Some(token) = auth_token {
        request = request.header("Authorization", format!("Bearer {}", token));
    }

    match request.send().await {
        Ok(response) => {
            let status = response.status();
            log_debug!("Backend responded with status: {}", status);
            Ok(format!("Backend is reachable. Status: {}", status))
        }
        Err(e) => {
            log_debug!(
                "Backend connection failed; error_class={}",
                reqwest_error_class(&e)
            );
            Err(format!("Failed to connect to backend: {}", e))
        }
    }
}

#[tauri::command]
pub async fn debug_backend_connection<R: Runtime>(app: AppHandle<R>) -> Result<String, String> {
    log_debug!("=== DEBUG: Testing backend connection ===");

    // Test 1: Check server address from store
    let server_url = match get_server_address(&app).await {
        Ok(url) => {
            log_debug!("Configured backend origin={}", url_origin_for_log(&url));
            url
        }
        Err(e) => {
            log_error!("Failed to resolve configured backend origin");
            return Err(format!("Failed to get server URL: {}", e));
        }
    };

    // Test 2: Make a simple HTTP request to the backend
    let client = reqwest::Client::new();
    let test_url = format!("{}/docs", server_url); // Try the docs endpoint which should be public

    log_debug!("Testing connection to origin={}", url_origin_for_log(&test_url));

    match client.get(&test_url).send().await {
        Ok(response) => {
            let status = response.status();
            log_debug!("✓ Backend responded with status: {}", status);
            Ok(format!(
                "Backend connection successful! Status: {}, URL: {}",
                status, server_url
            ))
        }
        Err(e) => {
            log_error!(
                "Backend connection failed; error_class={}",
                reqwest_error_class(&e)
            );
            Err(format!("Backend connection failed: {}", e))
        }
    }
}

fn parse_external_url(raw: &str) -> Result<url::Url, String> {
    let url = url::Url::parse(raw).map_err(|_| "Invalid external URL".to_string())?;
    if url.scheme() != "https" || url.host_str().is_none() {
        return Err("Only HTTPS external URLs are allowed".to_string());
    }
    Ok(url)
}

#[tauri::command]
pub async fn open_external_url(url: String) -> Result<(), String> {
    let url = parse_external_url(&url)?;
    // Desktop launchers can wait for a browser; never run them on an async worker.
    tauri::async_runtime::spawn_blocking(move || {
        // This feature uses ShellExecute on Windows, not cmd /C start.
        #[cfg(windows)]
        let result = open::that_detached(url.as_str());
        #[cfg(not(windows))]
        let result = open::that(url.as_str());
        result.map_err(|error| format!("Failed to open URL: {error}"))
    })
    .await
    .map_err(|error| format!("Failed to open URL: {error}"))?
}

// ===== CUSTOM OPENAI API COMMANDS =====

/// Saves the custom OpenAI configuration
/// This configuration is stored as JSON and includes endpoint, apiKey, model, and optional parameters
#[tauri::command]
pub async fn api_save_custom_openai_config<R: Runtime>(
    _app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    endpoint: String,
    api_key: Option<String>,
    model: String,
    max_tokens: Option<i32>,
    temperature: Option<f32>,
    top_p: Option<f32>,
) -> Result<serde_json::Value, String> {
    log_info!(
        "Custom OpenAI config save requested; endpoint_origin={}, model={}",
        url_origin_for_log(&endpoint),
        model
    );

    // Validate required fields
    if endpoint.trim().is_empty() {
        return Err("Endpoint URL is required".to_string());
    }
    if model.trim().is_empty() {
        return Err("Model name is required".to_string());
    }

    // Validate endpoint URL format
    let parsed_endpoint = validate_custom_endpoint_url(&endpoint)?;

    // Validate optional numeric parameters
    if let Some(temp) = temperature {
        if !(0.0..=2.0).contains(&temp) {
            return Err("Temperature must be between 0.0 and 2.0".to_string());
        }
    }
    if let Some(top) = top_p {
        if !(0.0..=1.0).contains(&top) {
            return Err("Top P must be between 0.0 and 1.0".to_string());
        }
    }
    if let Some(tokens) = max_tokens {
        if tokens < 1 {
            return Err("Max tokens must be at least 1".to_string());
        }
    }

    let config = CustomOpenAIConfig {
        endpoint: parsed_endpoint.as_str().trim_end_matches('/').to_string(),
        api_key: api_key.filter(|k| !k.trim().is_empty()),
        model: model.trim().to_string(),
        max_tokens,
        temperature,
        top_p,
    };

    let pool = state.db_manager.pool();

    match SettingsRepository::save_custom_openai_config(pool, &config).await {
        Ok(()) => {
            log_info!(
                "Custom OpenAI config saved; endpoint_origin={}",
                url_origin_for_log(&config.endpoint)
            );
            Ok(serde_json::json!({
                "status": "success",
                "message": "Custom OpenAI configuration saved successfully"
            }))
        }
        Err(e) => {
            log_error!("Failed to save custom OpenAI config");
            Err(format!("Failed to save custom OpenAI configuration: {}", e))
        }
    }
}

/// Gets the custom OpenAI configuration
#[tauri::command]
pub async fn api_get_custom_openai_config<R: Runtime>(
    _app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
) -> Result<Option<CustomOpenAIConfig>, String> {
    log_info!("api_get_custom_openai_config called");

    let pool = state.db_manager.pool();

    match SettingsRepository::get_custom_openai_config(pool).await {
        Ok(config) => {
            if let Some(config) = &config {
                log_info!(
                    "Custom OpenAI config loaded; endpoint_origin={}, model={}",
                    url_origin_for_log(&config.endpoint),
                    config.model
                );
            } else {
                log_info!("No custom OpenAI config found");
            }
            Ok(config)
        }
        Err(e) => {
            log_error!("❌ Failed to get custom OpenAI config: {}", e);
            Err(format!("Failed to get custom OpenAI configuration: {}", e))
        }
    }
}

fn validate_custom_endpoint_url(raw_endpoint: &str) -> Result<url::Url, String> {
    crate::utils::validate_network_endpoint_url(raw_endpoint, false)
}

/// Tests the connection to a custom OpenAI-compatible endpoint
/// Makes a minimal request to verify the endpoint is reachable and responds correctly
#[tauri::command]
pub async fn api_test_custom_openai_connection<R: Runtime>(
    _app: AppHandle<R>,
    endpoint: String,
    api_key: Option<String>,
    model: String,
) -> Result<serde_json::Value, String> {
    let parsed_endpoint = validate_custom_endpoint_url(&endpoint)?;
    let endpoint_origin = url_origin_for_log(parsed_endpoint.as_str());
    log_info!(
        "Custom OpenAI connection test requested; endpoint_origin={}, model={}",
        endpoint_origin,
        model
    );

    let url = format!("{}/chat/completions", parsed_endpoint.as_str().trim_end_matches('/'));
    let test_request = serde_json::json!({
        "model": model,
        "messages": [{"role": "user", "content": "Hi"}],
        "max_tokens": 5
    });
    let client = crate::utils::build_hardened_http_client(30, parsed_endpoint.scheme() == "https")?;
    let mut request = client
        .post(&url)
        .header("Content-Type", "application/json")
        .json(&test_request);

    if let Some(key) = api_key.filter(|key| !key.trim().is_empty()) {
        request = request.header("Authorization", format!("Bearer {}", key));
    }

    match request.send().await {
        Ok(response) => {
            let status = response.status();
            let response_text = response.text().await.unwrap_or_default();
            log_info!(
                "Custom OpenAI connection response; endpoint_origin={}, status={}, response_bytes={}",
                endpoint_origin,
                status,
                response_text.len()
            );

            if status.is_success() {
                match serde_json::from_str::<serde_json::Value>(&response_text) {
                    Ok(json) if json
                        .get("choices")
                        .and_then(serde_json::Value::as_array)
                        .and_then(|choices| choices.first())
                        .and_then(|choice| choice.get("message"))
                        .and_then(|message| {
                            message
                                .get("content")
                                .or_else(|| message.get("reasoning_content"))
                        })
                        .is_some() =>
                    {
                        log_info!(
                            "Custom OpenAI connection validated; endpoint_origin={}, status={}",
                            endpoint_origin,
                            status
                        );
                        Ok(serde_json::json!({
                            "status": "success",
                            "message": "Connection successful and response validated",
                            "http_status": status.as_u16()
                        }))
                    }
                    Ok(_) => {
                        log_warn!(
                            "Custom OpenAI response is not compatible; endpoint_origin={}, status={}",
                            endpoint_origin,
                            status
                        );
                        Err("Endpoint is reachable but doesn't appear to be OpenAI-compatible. Response is missing 'choices' array or 'message.content' / 'message.reasoning_content' field.".to_string())
                    }
                    Err(error) => {
                        log_warn!(
                            "Custom OpenAI response is invalid JSON; endpoint_origin={}, status={}",
                            endpoint_origin,
                            status
                        );
                        Err(format!("Endpoint is reachable but returned invalid JSON: {}. Response: {}", error, response_text))
                    }
                }
            } else {
                log_warn!(
                    "Custom OpenAI connection failed; endpoint_origin={}, status={}",
                    endpoint_origin,
                    status
                );
                Err(format!("Connection failed with status {}: {}", status, response_text))
            }
        }
        Err(error) => {
            log_error!(
                "Custom OpenAI connection request failed; endpoint_origin={}, error_class={}",
                endpoint_origin,
                reqwest_error_class(&error)
            );
            if error.is_timeout() {
                Err("Connection timed out. Please check the endpoint URL.".to_string())
            } else if error.is_connect() {
                Err("Could not connect to endpoint. Please verify the URL is correct and the server is running.".to_string())
            } else {
                Err(format!("Connection failed: {}", error))
            }
        }
    }
}

/// Unified End-to-End AI Connection Tester for ALL 8 Providers.
/// Performs a REAL test generation with the specified model, measures exact latency,
/// and returns human-readable categorized errors.
#[tauri::command]
pub async fn api_test_ai_connection<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    provider: String,
    model: String,
    api_key: Option<String>,
    base_url: Option<String>,
) -> Result<serde_json::Value, String> {
    let norm_prov = crate::summary::keychain::normalize_provider_name(&provider);
    let start_time = std::time::Instant::now();
    let clean_model = model.trim().to_string();

    log_info!(
        "api_test_ai_connection: provider='{}' (norm='{}'), model='{}'",
        provider,
        norm_prov,
        clean_model
    );

    // 1. Built-in Neural AI (Local)
    if norm_prov == "builtin-ai" {
        use crate::summary::summary_engine::models;
        let model_def = match models::get_model_by_name(&clean_model) {
            Some(m) => m,
            None => {
                return Ok(serde_json::json!({
                    "success": false,
                    "status": "invalid",
                    "latencyMs": 0,
                    "message": format!("Model '{}' is not a recognized built-in neural model.", clean_model),
                    "fetchedModels": ["qwen3.5:4b", "qwen3.5:2b", "gemma3:4b", "gemma3:1b"]
                }));
            }
        };

        let app_data_dir = match app.path().app_data_dir() {
            Ok(d) => d,
            Err(e) => {
                return Ok(serde_json::json!({
                    "success": false,
                    "status": "error",
                    "latencyMs": 0,
                    "message": format!("Failed to resolve app data directory: {}", e),
                    "fetchedModels": []
                }));
            }
        };

        let model_path = app_data_dir.join("models").join("summary").join(&model_def.gguf_file);
        if !model_path.exists() {
            let required_gb = model_def.size_mb as f64 / 1024.0;
            return Ok(serde_json::json!({
                "success": false,
                "status": "download_required",
                "latencyMs": 0,
                "message": format!("Download required: '{}' ({:.1} GB) is not on disk yet.", model_def.display_name, required_gb),
                "fetchedModels": ["qwen3.5:4b", "qwen3.5:2b", "gemma3:4b", "gemma3:1b"]
            }));
        }

        // Test tiny generation with the local sidecar engine
        let gen_res = crate::summary::summary_engine::generate_with_builtin(
            &app_data_dir,
            &clean_model,
            "You are a test ping agent.",
            "Reply with 'OK'",
            None,
        )
        .await;

        let elapsed = start_time.elapsed().as_millis();
        return match gen_res {
            Ok(_) => {
                Ok(serde_json::json!({
                    "success": true,
                    "status": "connected",
                    "latencyMs": elapsed,
                    "message": format!("Connected ({}ms) · On-Device Neural Engine Ready & Active", elapsed),
                    "fetchedModels": ["qwen3.5:4b", "qwen3.5:2b", "gemma3:4b", "gemma3:1b"]
                }))
            }
            Err(e) => {
                Ok(serde_json::json!({
                    "success": false,
                    "status": "error",
                    "latencyMs": elapsed,
                    "message": format!("On-Device Neural Engine test failed: {}", e),
                    "fetchedModels": ["qwen3.5:4b", "qwen3.5:2b", "gemma3:4b", "gemma3:1b"]
                }))
            }
        };
    }

    // 2. Ollama (Local)
    if norm_prov == "ollama" {
        let raw_endpoint = base_url
            .unwrap_or_else(|| "http://127.0.0.1:11434".to_string())
            .trim()
            .trim_end_matches('/')
            .to_string();
        let parsed_ep = crate::utils::validate_network_endpoint_url(&raw_endpoint, false)?;
        let endpoint = parsed_ep.as_str().trim_end_matches('/').to_string();

        let client = crate::utils::build_hardened_http_client(15, parsed_ep.scheme() == "https")?;

        // Check if server reachable and fetch tags
        let tags_res = client.get(format!("{}/api/tags", endpoint)).send().await;
        let mut installed_models = Vec::new();
        match tags_res {
            Ok(res) if res.status().is_success() => {
                if let Ok(body) = res.json::<serde_json::Value>().await {
                    if let Some(arr) = body.get("models").and_then(|m| m.as_array()) {
                        for item in arr {
                            if let Some(name) = item.get("name").or_else(|| item.get("model")).and_then(|n| n.as_str()) {
                                installed_models.push(name.to_string());
                            }
                        }
                    }
                }
            }
            Ok(res) => {
                return Ok(serde_json::json!({
                    "success": false,
                    "status": "error",
                    "latencyMs": 0,
                    "message": format!("Ollama daemon returned HTTP {}. Please verify endpoint URL.", res.status()),
                    "fetchedModels": []
                }));
            }
            Err(_) => {
                return Ok(serde_json::json!({
                    "success": false,
                    "status": "error",
                    "latencyMs": 0,
                    "message": format!("Could not reach Ollama at {}. Ensure 'ollama serve' is running.", endpoint),
                    "fetchedModels": []
                }));
            }
        }

        if installed_models.is_empty() {
            return Ok(serde_json::json!({
                "success": false,
                "status": "invalid",
                "latencyMs": 0,
                "message": format!("Ollama is running at {}, but no local models are installed yet. Run 'ollama pull {}' first.", endpoint, clean_model),
                "fetchedModels": []
            }));
        }

        // Verify model is installed
        let has_model = installed_models.iter().any(|m| {
            m == &clean_model
                || m.split(':').next().unwrap_or(m) == clean_model.split(':').next().unwrap_or(&clean_model)
        });

        if !has_model {
            return Ok(serde_json::json!({
                "success": false,
                "status": "invalid",
                "latencyMs": 0,
                "message": format!("Selected Ollama model '{}' is not installed locally. Run 'ollama pull {}' or choose an installed model.", clean_model, clean_model),
                "fetchedModels": installed_models
            }));
        }

        // Run minimal generation test
        let chat_url = format!("{}/api/chat", endpoint);
        let test_body = serde_json::json!({
            "model": clean_model,
            "messages": [{"role": "user", "content": "ping"}],
            "stream": false,
            "options": {"num_predict": 1}
        });

        let chat_res = client.post(&chat_url).json(&test_body).send().await;
        let elapsed = start_time.elapsed().as_millis();
        return match chat_res {
            Ok(res) if res.status().is_success() => {
                Ok(serde_json::json!({
                    "success": true,
                    "status": "connected",
                    "latencyMs": elapsed,
                    "message": format!("Connected ({}ms) · Ollama Verified ({} models installed)", elapsed, installed_models.len()),
                    "fetchedModels": installed_models
                }))
            }
            Ok(res) => {
                let status_code = res.status();
                let err_text = res.text().await.unwrap_or_default();
                Ok(serde_json::json!({
                    "success": false,
                    "status": "error",
                    "latencyMs": elapsed,
                    "message": format!("Ollama generation error (HTTP {}): {}", status_code, err_text),
                    "fetchedModels": installed_models
                }))
            }
            Err(e) => {
                Ok(serde_json::json!({
                    "success": false,
                    "status": "error",
                    "latencyMs": elapsed,
                    "message": format!("Ollama connection error: {}", e),
                    "fetchedModels": installed_models
                }))
            }
        };
    }

    // 3. Cloud Providers & Custom Server (OpenAI, Claude, Gemini, Groq, OpenRouter, Custom)
    let key_to_use = if let Some(k) = api_key.filter(|k| !k.trim().is_empty() && !k.contains("...") && !k.contains("••••")) {
        k.trim().to_string()
    } else if let Some(k) = crate::summary::keychain::get_key(&norm_prov) {
        k
    } else {
        SettingsRepository::get_api_key(&state.db_manager.pool(), &norm_prov)
            .await
            .ok()
            .flatten()
            .unwrap_or_default()
    };

    if norm_prov != "custom-openai" && key_to_use.is_empty() {
        return Ok(serde_json::json!({
            "success": false,
            "status": "invalid",
            "latencyMs": 0,
            "message": format!("API Key is required for {}. Please enter a valid key.", provider),
            "fetchedModels": []
        }));
    }

    let custom_ep = if norm_prov == "custom-openai" {
        if let Some(ref ep) = base_url {
            let parsed = validate_custom_endpoint_url(ep)?;
            Some(parsed)
        } else {
            None
        }
    } else {
        None
    };

    let client = crate::utils::build_hardened_http_client(
        18,
        custom_ep.as_ref().map(|u| u.scheme() == "https").unwrap_or(true),
    )?;

    let llm_provider = match crate::summary::llm_client::LLMProvider::from_str(&norm_prov) {
        Ok(p) => p,
        Err(e) => {
            return Ok(serde_json::json!({
                "success": false,
                "status": "error",
                "latencyMs": 0,
                "message": e,
                "fetchedModels": []
            }));
        }
    };

    let custom_ep = base_url.as_deref();
    let app_dir = app.path().app_data_dir().ok();

    let gen_result = crate::summary::llm_client::generate_summary(
        &client,
        &llm_provider,
        &clean_model,
        &key_to_use,
        "You are a connection test ping agent.",
        "Reply with 'OK'",
        custom_ep,
        custom_ep,
        Some(5),
        Some(0.0),
        Some(1.0),
        app_dir.as_ref(),
        None,
    )
    .await;

    let elapsed = start_time.elapsed().as_millis();
    match gen_result {
        Ok(_) => {
            Ok(serde_json::json!({
                "success": true,
                "status": "connected",
                "latencyMs": elapsed,
                "message": format!("Connected ({}ms) · Verified", elapsed),
                "fetchedModels": []
            }))
        }
        Err(err) => {
            let err_lower = err.to_lowercase();
            let (status, message) = if err_lower.contains("401")
                || err_lower.contains("403")
                || err_lower.contains("invalid api key")
                || err_lower.contains("authentication")
                || err_lower.contains("unauthorized")
            {
                (
                    "invalid",
                    "Invalid API key (HTTP 401/403). Please verify your API key in Settings.".to_string(),
                )
            } else if err_lower.contains("404") || err_lower.contains("model_not_found") || err_lower.contains("not found") {
                (
                    "error",
                    format!("Model '{}' not found or access denied (HTTP 404).", clean_model),
                )
            } else if err_lower.contains("429") || err_lower.contains("rate_limit") || err_lower.contains("quota") {
                (
                    "error",
                    "Rate limit or quota exceeded (HTTP 429). Check your provider billing/credits.".to_string(),
                )
            } else if err_lower.contains("500") || err_lower.contains("502") || err_lower.contains("503") || err_lower.contains("504") {
                (
                    "error",
                    "Provider API server temporarily unavailable (5xx). Please try again shortly.".to_string(),
                )
            } else if err_lower.contains("timed out") || err_lower.contains("timeout") {
                (
                    "error",
                    "Connection timed out after 18s. Check your internet connection or proxy settings.".to_string(),
                )
            } else if err_lower.contains("connect") || err_lower.contains("refused") {
                (
                    "error",
                    "Could not connect to provider endpoint. Check endpoint URL and network.".to_string(),
                )
            } else {
                (
                    "error",
                    format!("Connection test failed: {}", err),
                )
            };

            Ok(serde_json::json!({
                "success": false,
                "status": status,
                "latencyMs": elapsed,
                "message": message,
                "fetchedModels": []
            }))
        }
    }
}

#[cfg(test)]
mod external_url_tests {
    use super::*;
    use crate::database::manager::DatabaseManager;
    use std::sync::{Arc, Mutex as StdMutex};
    use tauri::Manager;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    static FIXED_APP_API_TEST_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

    async fn serve_custom_openai_response(
        status: &str,
        body: &str,
    ) -> (String, tokio::task::JoinHandle<Option<String>>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let status = status.to_string();
        let body = body.to_string();
        let authorization = Arc::new(StdMutex::new(None));
        let captured_authorization = authorization.clone();
        let server = tokio::spawn(async move {
            let (mut stream, _) = listener.accept().await.unwrap();
            let mut request = [0_u8; 8192];
            let read = stream.read(&mut request).await.unwrap();
            let request = String::from_utf8_lossy(&request[..read]);
            let header = request
                .lines()
                .find(|line| line.to_ascii_lowercase().starts_with("authorization:"))
                .map(str::to_owned);
            *captured_authorization.lock().unwrap() = header;
            let response = format!(
                "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            stream.write_all(response.as_bytes()).await.unwrap();
            authorization.lock().unwrap().clone()
        });
        (format!("http://{address}/v1"), server)
    }

    async fn serve_api_response(
        status: &str,
        body: &str,
    ) -> (String, tokio::task::JoinHandle<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let status = status.to_string();
        let body = body.to_string();
        let server = tokio::spawn(async move {
            let (mut stream, _) = listener.accept().await.unwrap();
            let mut request = Vec::new();
            let mut buffer = [0_u8; 4096];
            loop {
                let read = stream.read(&mut buffer).await.unwrap();
                if read == 0 {
                    break;
                }
                request.extend_from_slice(&buffer[..read]);
                if let Some(header_end) =
                    request.windows(4).position(|window| window == b"\r\n\r\n")
                {
                    let headers = String::from_utf8_lossy(&request[..header_end]);
                    let content_length = headers
                        .lines()
                        .find_map(|line| {
                            let (name, value) = line.split_once(':')?;
                            name.eq_ignore_ascii_case("content-length")
                                .then(|| value.trim().parse::<usize>().ok())
                                .flatten()
                        })
                        .unwrap_or(0);
                    if request.len() >= header_end + 4 + content_length {
                        break;
                    }
                }
            }
            let captured = String::from_utf8_lossy(&request).into_owned();
            let response = format!(
                "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            stream.write_all(response.as_bytes()).await.unwrap();
            captured
        });
        (format!("http://{address}/v1"), server)
    }

    async fn serve_ollama_responses(
        responses: &[(&str, &str)],
    ) -> (String, tokio::task::JoinHandle<Vec<String>>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let responses = responses
            .iter()
            .map(|(status, body)| (status.to_string(), body.to_string()))
            .collect::<Vec<_>>();
        let server = tokio::spawn(async move {
            let mut requests = Vec::new();
            for (status, body) in responses {
                let (mut stream, _) = listener.accept().await.unwrap();
                let mut request = Vec::new();
                let mut buffer = [0_u8; 4096];
                loop {
                    let read = stream.read(&mut buffer).await.unwrap();
                    if read == 0 {
                        break;
                    }
                    request.extend_from_slice(&buffer[..read]);
                    if let Some(header_end) =
                        request.windows(4).position(|window| window == b"\r\n\r\n")
                    {
                        let headers = String::from_utf8_lossy(&request[..header_end]);
                        let content_length = headers
                            .lines()
                            .find_map(|line| {
                                let (name, value) = line.split_once(':')?;
                                name.eq_ignore_ascii_case("content-length")
                                    .then(|| value.trim().parse::<usize>().ok())
                                    .flatten()
                            })
                            .unwrap_or(0);
                        if request.len() >= header_end + 4 + content_length {
                            break;
                        }
                    }
                }
                let captured = String::from_utf8_lossy(&request).into_owned();
                requests.push(captured.lines().next().unwrap_or_default().to_string());
                let response = format!(
                    "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                stream.write_all(response.as_bytes()).await.unwrap();
            }
            requests
        });
        (format!("http://{address}"), server)
    }

    async fn test_app() -> (tempfile::TempDir, tauri::App<tauri::test::MockRuntime>) {
        let dir = tempfile::tempdir().unwrap();
        let db = DatabaseManager::new(
            dir.path().join("app.sqlite").to_str().unwrap(),
            dir.path().join("legacy.db").to_str().unwrap(),
        )
        .await
        .unwrap();
        let mut context = tauri::test::mock_context(tauri::test::noop_assets());
        context.config_mut().app.app_directories_override = Some(
            tauri::utils::config::AppDirectoriesOverride::Root(dir.path().join("app-data")),
        );
        let app = tauri::test::mock_builder()
            .plugin(tauri_plugin_store::Builder::default().build())
            .build(context)
            .unwrap();
        app.manage(AppState { db_manager: db });
        (dir, app)
    }

    #[tokio::test]
    async fn profile_commands_send_expected_payloads_to_the_configured_api_origin() {
        let _guard = FIXED_APP_API_TEST_LOCK.lock().await;
        // The production API origin is intentionally fixed to localhost:5167.
        // Bind that origin so this test exercises the actual command wrappers
        // and HTTP transport without reaching an external service.
        let listener = TcpListener::bind("127.0.0.1:5167").await.unwrap();
        let server = tokio::spawn(async move {
            let mut requests = Vec::new();
            let responses = [
                r#"{"id":"profile-1","name":"Ada Lovelace","email":"ada@example.test","license_key":"MINO-TEST","company":"Analytical Engines","position":"Engineer","created_at":"2026-12-01T00:00:00Z","updated_at":"2026-12-02T00:00:00Z","is_licensed":true}"#,
                r#"{"saved":true}"#,
                r#"{"updated":true}"#,
            ];

            for response_body in responses {
                let (mut stream, _) = listener.accept().await.unwrap();
                let mut request = Vec::new();
                let mut buffer = [0_u8; 4096];
                loop {
                    let read = stream.read(&mut buffer).await.unwrap();
                    if read == 0 {
                        break;
                    }
                    request.extend_from_slice(&buffer[..read]);
                    if let Some(header_end) = request
                        .windows(4)
                        .position(|window| window == b"\r\n\r\n")
                    {
                        let headers = String::from_utf8_lossy(&request[..header_end]);
                        let content_length = headers
                            .lines()
                            .find_map(|line| {
                                let (name, value) = line.split_once(':')?;
                                name.eq_ignore_ascii_case("content-length")
                                    .then(|| value.trim().parse::<usize>().ok())
                                    .flatten()
                            })
                            .unwrap_or(0);
                        if request.len() >= header_end + 4 + content_length {
                            break;
                        }
                    }
                }
                requests.push(String::from_utf8_lossy(&request).into_owned());
                let response = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    response_body.len(),
                    response_body
                );
                stream.write_all(response.as_bytes()).await.unwrap();
            }
            requests
        });

        let (_dir, app) = test_app().await;
        let profile = api_get_profile(
            app.handle().clone(),
            "ada@example.test".into(),
            "MINO-TEST".into(),
            Some("test-session-token".into()),
        )
        .await
        .unwrap();
        assert_eq!(profile.id, "profile-1");
        assert_eq!(profile.email, "ada@example.test");
        assert!(profile.is_licensed);

        let saved = api_save_profile(
            app.handle().clone(),
            "profile-1".into(),
            "ada@example.test".into(),
            Some("test-session-token".into()),
        )
        .await
        .unwrap();
        assert_eq!(saved["saved"], true);

        let updated = api_update_profile(
            app.handle().clone(),
            "ada@example.test".into(),
            "MINO-TEST".into(),
            "Analytical Engines".into(),
            "Engineer".into(),
            Some("test-session-token".into()),
        )
        .await
        .unwrap();
        assert_eq!(updated["updated"], true);

        let requests = server.await.unwrap();
        assert_eq!(requests.len(), 3);
        for (request, route) in requests.iter().zip([
            "POST /get-profile HTTP/1.1",
            "POST /save-profile HTTP/1.1",
            "POST /update-profile HTTP/1.1",
        ]) {
            assert!(request.starts_with(route), "unexpected request: {request}");
            assert!(request
                .to_ascii_lowercase()
                .contains("authorization: bearer test-session-token"));
        }

        let body = |request: &str| {
            let (_, body) = request.split_once("\r\n\r\n").unwrap();
            serde_json::from_str::<serde_json::Value>(body).unwrap()
        };
        assert_eq!(body(&requests[0])["email"], "ada@example.test");
        assert_eq!(body(&requests[0])["license_key"], "MINO-TEST");
        assert_eq!(body(&requests[1])["id"], "profile-1");
        assert_eq!(body(&requests[1])["email"], "ada@example.test");
        assert_eq!(body(&requests[2])["company"], "Analytical Engines");
        assert_eq!(body(&requests[2])["position"], "Engineer");
    }

    async fn insert_meeting(pool: &sqlx::SqlitePool, id: &str, title: &str, duration: Option<f64>) {
        sqlx::query(
            "INSERT INTO meetings (id, title, created_at, updated_at, duration, folder_path) VALUES (?, ?, '2026-01-02T03:04:05Z', '2026-01-02T03:04:05Z', ?, NULL)",
        )
        .bind(id)
        .bind(title)
        .bind(duration)
        .execute(pool)
        .await
        .unwrap();
    }

    async fn insert_transcript(
        pool: &sqlx::SqlitePool,
        id: &str,
        meeting_id: &str,
        text: &str,
        audio_start: Option<f64>,
        audio_end: Option<f64>,
        duration: Option<f64>,
    ) {
        sqlx::query(
            "INSERT INTO transcripts (id, meeting_id, transcript, timestamp, audio_start_time, audio_end_time, duration) VALUES (?, ?, ?, '00:00', ?, ?, ?)",
        )
        .bind(id)
        .bind(meeting_id)
        .bind(text)
        .bind(audio_start)
        .bind(audio_end)
        .bind(duration)
        .execute(pool)
        .await
        .unwrap();
    }

    #[test]
    fn external_url_preserves_https_query_parameters_and_escapes() {
        let raw = "https://example.invalid/path?a=1&b=2&literal=%25PATH%25#section";
        let url = parse_external_url(raw).unwrap();
        assert_eq!(url.as_str(), raw);
        assert_eq!(
            url.query_pairs().collect::<Vec<_>>(),
            [
                ("a".into(), "1".into()),
                ("b".into(), "2".into()),
                ("literal".into(), "%PATH%".into()),
            ]
        );
    }

    #[test]
    fn external_url_rejects_invalid_urls_and_non_https_schemes() {
        for raw in [
            "",
            "not a URL",
            "/relative",
            "//example.invalid",
            "https://",
            "http://example.invalid",
            "javascript:alert(1)",
            "data:text/html,test",
            "file:///C:/Windows/System32/cmd.exe",
            "mailto:test@example.invalid",
        ] {
            assert!(parse_external_url(raw).is_err(), "accepted {raw:?}");
        }
    }

    #[test]
    fn custom_endpoint_blocks_metadata_and_invalid_schemes() {
        assert!(validate_custom_endpoint_url("http://localhost:11434/v1").is_ok());
        assert!(validate_custom_endpoint_url("https://api.example.com/v1").is_ok());
        assert!(validate_custom_endpoint_url("http://169.254.169.254/latest/meta-data").is_err());
        assert!(validate_custom_endpoint_url("http://metadata.google.internal/").is_err());
        assert!(validate_custom_endpoint_url("file:///etc/passwd").is_err());
    }

    #[tokio::test]
    async fn api_transport_handles_supported_methods_headers_and_response_errors() {
        let (server_url, server) = serve_api_response("200 OK", r#"{"ok":true}"#).await;
        let mut headers = HashMap::new();
        headers.insert("x-test-request".to_string(), "coverage".to_string());
        let get_response = make_api_request_to_server::<serde_json::Value>(
            &server_url,
            "/profile?include=team",
            "GET",
            None,
            Some(headers),
            None,
        )
        .await
        .unwrap();
        assert_eq!(get_response["ok"], true);
        let get_request = server.await.unwrap().to_ascii_lowercase();
        assert!(get_request.starts_with("get /v1/profile?include=team http/1.1"));
        assert!(get_request.contains("x-test-request: coverage"));
        assert!(get_request.contains("content-type: application/json"));
        assert!(!get_request.contains("authorization:"));

        for method in ["POST", "PUT", "DELETE"] {
            let (server_url, server) = serve_api_response("200 OK", r#"{"saved":true}"#).await;
            let response = make_api_request_to_server::<serde_json::Value>(
                &server_url,
                "/resource",
                method,
                Some(r#"{"name":"test"}"#),
                None,
                Some("coverage-auth".to_string()),
            )
            .await
            .unwrap();
            assert_eq!(response["saved"], true);
            let request = server.await.unwrap().to_ascii_lowercase();
            assert!(request
                .starts_with(&format!("{method} /v1/resource http/1.1").to_ascii_lowercase()));
            assert!(request.contains("authorization: bearer coverage-auth"));
            assert!(request.contains("content-type: application/json"));
            assert!(request.contains(r#"{"name":"test"}"#));
        }

        let unsupported = make_api_request_to_server::<serde_json::Value>(
            "http://127.0.0.1:1",
            "/resource",
            "PATCH",
            None,
            None,
            None,
        )
        .await
        .unwrap_err();
        assert_eq!(unsupported, "Unsupported HTTP method: PATCH");

        let (server_url, server) = serve_api_response("403 Forbidden", "denied").await;
        let forbidden = make_api_request_to_server::<serde_json::Value>(
            &server_url,
            "/resource",
            "GET",
            None,
            None,
            None,
        )
        .await
        .unwrap_err();
        assert!(forbidden.contains("HTTP 403 Forbidden: denied"));
        let _ = server.await.unwrap();

        let (server_url, server) = serve_api_response("200 OK", "not-json").await;
        let invalid_json = make_api_request_to_server::<serde_json::Value>(
            &server_url,
            "/resource",
            "GET",
            None,
            None,
            None,
        )
        .await
        .unwrap_err();
        assert!(invalid_json.contains("Failed to parse JSON"));
        let _ = server.await.unwrap();

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        drop(listener);
        let connection_error = make_api_request_to_server::<serde_json::Value>(
            &format!("http://{address}"),
            "/resource",
            "GET",
            None,
            None,
            None,
        )
        .await
        .unwrap_err();
        assert!(connection_error.contains("Request failed"));
    }

    #[tokio::test]
    async fn auth_token_is_loaded_only_when_store_value_is_a_string() {
        let (_dir, app) = test_app().await;
        let unsupported = make_api_request::<_, serde_json::Value>(
            &app.handle().clone(),
            "/profile",
            "PATCH",
            None,
            None,
            None,
        )
        .await
        .unwrap_err();
        assert_eq!(unsupported, "Unsupported HTTP method: PATCH");

        assert_eq!(get_auth_token(&app.handle().clone()).await, None);

        let store = app.store("store.json").unwrap();
        store.set("authToken", serde_json::json!(42));
        store.save().unwrap();
        assert_eq!(get_auth_token(&app.handle().clone()).await, None);

        store.set("authToken", serde_json::json!("test-access-token"));
        store.save().unwrap();
        assert_eq!(
            get_auth_token(&app.handle().clone()).await.as_deref(),
            Some("test-access-token")
        );
    }

    #[tokio::test]
    async fn reqwest_error_class_distinguishes_connection_timeout_status_decode_and_request_errors() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        drop(listener);
        let connect_error = reqwest::Client::new()
            .get(format!("http://{address}/"))
            .send()
            .await
            .unwrap_err();
        assert_eq!(reqwest_error_class(&connect_error), "connect");

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            let (_socket, _) = listener.accept().await.unwrap();
            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        });
        let timeout_error = reqwest::Client::builder()
            .timeout(std::time::Duration::from_millis(10))
            .build()
            .unwrap()
            .get(format!("http://{address}/"))
            .send()
            .await
            .unwrap_err();
        assert_eq!(reqwest_error_class(&timeout_error), "timeout");
        server.await.unwrap();

        let (server_url, server) = serve_api_response("503 Service Unavailable", "down").await;
        let status_error = reqwest::Client::new()
            .get(server_url)
            .send()
            .await
            .unwrap()
            .error_for_status()
            .unwrap_err();
        assert_eq!(reqwest_error_class(&status_error), "status");
        let _ = server.await.unwrap();

        let (server_url, server) = serve_api_response("200 OK", "not-json").await;
        let decode_error = reqwest::Client::new()
            .get(server_url)
            .send()
            .await
            .unwrap()
            .json::<serde_json::Value>()
            .await
            .unwrap_err();
        assert_eq!(reqwest_error_class(&decode_error), "decode");
        let _ = server.await.unwrap();

        let request_error = reqwest::Client::new()
            .get("not a URL")
            .send()
            .await
            .unwrap_err();
        assert_eq!(reqwest_error_class(&request_error), "request");
    }

    #[tokio::test]
    async fn meeting_list_repairs_durations_and_attaches_only_valid_summaries() {
        let (_dir, app) = test_app().await;
        let pool = app.state::<AppState>().db_manager.pool().clone();

        insert_meeting(&pool, "end-time", "End time", None).await;
        insert_transcript(
            &pool,
            "t-end",
            "end-time",
            "finished",
            Some(0.0),
            Some(119.6),
            Some(2.0),
        )
        .await;
        insert_meeting(&pool, "start-duration", "Start and duration", Some(0.0)).await;
        insert_transcript(
            &pool,
            "t-start",
            "start-duration",
            "continued",
            Some(20.0),
            None,
            Some(4.0),
        )
        .await;
        insert_meeting(&pool, "stored", "Stored", Some(3600.2)).await;
        insert_meeting(&pool, "empty", "Empty", None).await;

        sqlx::query("INSERT INTO summary_processes (meeting_id, status, created_at, updated_at, result) VALUES ('end-time', 'completed', '2026-01-02T03:04:05Z', '2026-01-02T03:04:05Z', '{\"overview\":\"ready\"}')")
            .execute(&pool).await.unwrap();
        sqlx::query("INSERT INTO summary_processes (meeting_id, status, created_at, updated_at, result) VALUES ('start-duration', 'failed', '2026-01-02T03:04:05Z', '2026-01-02T03:04:05Z', 'not-json')")
            .execute(&pool).await.unwrap();

        let meetings = api_get_meetings(app.handle().clone(), app.state::<AppState>(), None)
            .await
            .unwrap();
        let by_id: HashMap<_, _> = meetings
            .into_iter()
            .map(|meeting| (meeting.id.clone(), meeting))
            .collect();

        let from_end = &by_id["end-time"];
        assert_eq!(from_end.duration, Some(119.6));
        assert_eq!(from_end.formatted_duration.as_deref(), Some("02:00"));
        assert_eq!(from_end.summary.as_ref().unwrap()["overview"], "ready");
        assert_eq!(from_end.summary_status.as_deref(), Some("completed"));

        let from_start = &by_id["start-duration"];
        assert_eq!(from_start.duration, Some(24.0));
        assert_eq!(from_start.formatted_duration.as_deref(), Some("00:24"));
        assert!(from_start.summary.is_none());
        assert!(from_start.summary_status.is_none());

        let stored = &by_id["stored"];
        assert_eq!(stored.duration, Some(3600.2));
        assert_eq!(stored.formatted_duration.as_deref(), Some("01:00:00"));
        let empty = &by_id["empty"];
        assert_eq!(empty.duration, Some(0.0));
        assert_eq!(empty.formatted_duration.as_deref(), Some("00:00"));

        let persisted: f64 =
            sqlx::query_scalar("SELECT duration FROM meetings WHERE id = 'end-time'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(persisted, 119.6);
        let persisted: f64 =
            sqlx::query_scalar("SELECT duration FROM meetings WHERE id = 'start-duration'")
                .fetch_one(&pool)
                .await
                .unwrap();
        assert_eq!(persisted, 24.0);
    }

    #[tokio::test]
    async fn transcript_search_details_metadata_and_pagination_work_together() {
        let (_dir, app) = test_app().await;
        let pool = app.state::<AppState>().db_manager.pool().clone();
        insert_meeting(&pool, "meeting-1", "Coverage review", None).await;
        let long_text = format!("{} needle {}", "before ".repeat(20), "after ".repeat(20));
        insert_transcript(
            &pool,
            "segment-1",
            "meeting-1",
            &long_text,
            Some(0.0),
            Some(5.0),
            Some(5.0),
        )
        .await;
        insert_transcript(
            &pool,
            "segment-2",
            "meeting-1",
            "A second needle appears here",
            Some(5.0),
            Some(10.0),
            Some(5.0),
        )
        .await;
        insert_transcript(
            &pool,
            "segment-3",
            "meeting-1",
            "The final line",
            Some(10.0),
            Some(12.0),
            Some(2.0),
        )
        .await;
        sqlx::query("INSERT INTO summary_processes (meeting_id, status, created_at, updated_at, result) VALUES ('meeting-1', 'completed', '2026-01-02T03:04:05Z', '2026-01-02T03:04:05Z', '{\"decisions\":[\"ship\"]}')")
            .execute(&pool).await.unwrap();

        let found = api_search_transcripts(
            app.handle().clone(),
            app.state::<AppState>(),
            "NEEDLE".into(),
            None,
        )
        .await
        .unwrap();
        assert_eq!(found.len(), 2);
        assert!(found.iter().all(|hit| hit.title == "Coverage review"));
        assert!(found
            .iter()
            .any(|hit| hit.match_context.starts_with("...") && hit.match_context.ends_with("...")));
        assert!(api_search_transcripts(
            app.handle().clone(),
            app.state::<AppState>(),
            "  ".into(),
            None,
        )
        .await
        .unwrap()
        .is_empty());

        let details = api_get_meeting(
            app.handle().clone(),
            "meeting-1".into(),
            app.state::<AppState>(),
            None,
        )
        .await
        .unwrap();
        assert_eq!(details.transcripts.len(), 3);
        assert_eq!(details.transcripts[0].id, "segment-1");
        assert_eq!(details.transcripts[1].speaker, None);
        assert_eq!(details.summary.unwrap()["decisions"][0], "ship");
        assert_eq!(details.duration, Some(12.0));
        assert_eq!(details.formatted_duration.as_deref(), Some("00:12"));
        let missing = api_get_meeting(
            app.handle().clone(),
            "missing".into(),
            app.state::<AppState>(),
            None,
        )
        .await
        .unwrap_err();
        assert_eq!(missing, "Meeting not found: missing");

        let metadata = api_get_meeting_metadata(
            app.handle().clone(),
            "meeting-1".into(),
            app.state::<AppState>(),
        )
        .await
        .unwrap();
        assert_eq!(metadata.title, "Coverage review");
        assert!(metadata.folder_path.is_none());
        let missing_metadata = api_get_meeting_metadata(
            app.handle().clone(),
            "missing".into(),
            app.state::<AppState>(),
        )
        .await
        .unwrap_err();
        assert_eq!(missing_metadata, "Meeting not found: missing");

        let first_page = api_get_meeting_transcripts(
            app.handle().clone(),
            "meeting-1".into(),
            2,
            0,
            app.state::<AppState>(),
        )
        .await
        .unwrap();
        assert_eq!(first_page.total_count, 3);
        assert_eq!(first_page.transcripts.len(), 2);
        assert!(first_page.has_more);
        let second_page = api_get_meeting_transcripts(
            app.handle().clone(),
            "meeting-1".into(),
            2,
            2,
            app.state::<AppState>(),
        )
        .await
        .unwrap();
        assert_eq!(second_page.transcripts.len(), 1);
        assert!(!second_page.has_more);
    }

    #[tokio::test]
    async fn custom_openai_config_validation_and_persistence_are_safe() {
        let (_dir, app) = test_app().await;

        let empty_endpoint = api_save_custom_openai_config(
            app.handle().clone(),
            app.state::<AppState>(),
            "  ".into(),
            None,
            "local-model".into(),
            None,
            None,
            None,
        )
        .await
        .unwrap_err();
        assert_eq!(empty_endpoint, "Endpoint URL is required");
        let empty_model = api_save_custom_openai_config(
            app.handle().clone(),
            app.state::<AppState>(),
            "http://localhost:8000/v1".into(),
            None,
            "  ".into(),
            None,
            None,
            None,
        )
        .await
        .unwrap_err();
        assert_eq!(empty_model, "Model name is required");
        let invalid_endpoint = api_save_custom_openai_config(
            app.handle().clone(),
            app.state::<AppState>(),
            "http://169.254.169.254/latest/meta-data".into(),
            None,
            "model".into(),
            None,
            None,
            None,
        )
        .await
        .unwrap_err();
        assert!(!invalid_endpoint.is_empty());
        let invalid_temperature = api_save_custom_openai_config(
            app.handle().clone(),
            app.state::<AppState>(),
            "http://localhost:8000/v1".into(),
            None,
            "model".into(),
            None,
            Some(2.1),
            None,
        )
        .await
        .unwrap_err();
        assert_eq!(
            invalid_temperature,
            "Temperature must be between 0.0 and 2.0"
        );
        let invalid_top_p = api_save_custom_openai_config(
            app.handle().clone(),
            app.state::<AppState>(),
            "http://localhost:8000/v1".into(),
            None,
            "model".into(),
            None,
            None,
            Some(1.1),
        )
        .await
        .unwrap_err();
        assert_eq!(invalid_top_p, "Top P must be between 0.0 and 1.0");
        let invalid_tokens = api_save_custom_openai_config(
            app.handle().clone(),
            app.state::<AppState>(),
            "http://localhost:8000/v1".into(),
            None,
            "model".into(),
            Some(0),
            None,
            None,
        )
        .await
        .unwrap_err();
        assert_eq!(invalid_tokens, "Max tokens must be at least 1");
        assert!(
            api_get_custom_openai_config(app.handle().clone(), app.state::<AppState>())
                .await
                .unwrap()
                .is_none()
        );

        let saved = api_save_custom_openai_config(
            app.handle().clone(),
            app.state::<AppState>(),
            "http://localhost:8000/v1/".into(),
            None,
            "  local-model  ".into(),
            Some(256),
            Some(0.7),
            Some(0.9),
        )
        .await
        .unwrap();
        assert_eq!(saved["status"], "success");
        let loaded = api_get_custom_openai_config(app.handle().clone(), app.state::<AppState>())
            .await
            .unwrap()
            .unwrap();
        assert_eq!(loaded.endpoint, "http://localhost:8000/v1");
        assert_eq!(loaded.model, "local-model");
        assert_eq!(loaded.max_tokens, Some(256));
        assert_eq!(loaded.temperature, Some(0.7));
        assert_eq!(loaded.top_p, Some(0.9));
        assert!(loaded.api_key.is_none());
    }

    #[tokio::test]
    async fn custom_openai_connection_validates_response_and_reports_local_http_failures() {
        let app = tauri::test::mock_app();
        let (endpoint, server) = serve_custom_openai_response(
            "200 OK",
            r#"{"choices":[{"message":{"content":"ready"}}]}"#,
        )
        .await;
        let success = api_test_custom_openai_connection(
            app.handle().clone(),
            endpoint,
            Some("test-only-key".into()),
            "local-model".into(),
        )
        .await
        .unwrap();
        assert_eq!(success["status"], "success");
        assert_eq!(success["http_status"], 200);
        assert!(server
            .await
            .unwrap()
            .unwrap()
            .to_ascii_lowercase()
            .starts_with("authorization: bearer test-only-key"));

        let (endpoint, server) = serve_custom_openai_response(
            "200 OK",
            r#"{"choices":[{"message":{"reasoning_content":"ready"}}]}"#,
        )
        .await;
        assert!(api_test_custom_openai_connection(
            app.handle().clone(),
            endpoint,
            None,
            "local-model".into(),
        )
        .await
        .is_ok());
        assert_eq!(server.await.unwrap(), None);

        let (endpoint, server) = serve_custom_openai_response("200 OK", "not-json").await;
        let invalid_json = api_test_custom_openai_connection(
            app.handle().clone(),
            endpoint,
            None,
            "local-model".into(),
        )
        .await
        .unwrap_err();
        assert!(invalid_json.contains("returned invalid JSON"));
        let _ = server.await.unwrap();

        let (endpoint, server) =
            serve_custom_openai_response("200 OK", r#"{"object":"models"}"#).await;
        let incompatible = api_test_custom_openai_connection(
            app.handle().clone(),
            endpoint,
            None,
            "local-model".into(),
        )
        .await
        .unwrap_err();
        assert!(incompatible.contains("doesn't appear to be OpenAI-compatible"));
        let _ = server.await.unwrap();

        let (endpoint, server) = serve_custom_openai_response("401 Unauthorized", "denied").await;
        let rejected = api_test_custom_openai_connection(
            app.handle().clone(),
            endpoint,
            None,
            "local-model".into(),
        )
        .await
        .unwrap_err();
        assert!(rejected.contains("status 401"));
        let _ = server.await.unwrap();

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        drop(listener);
        let unreachable = api_test_custom_openai_connection(
            app.handle().clone(),
            format!("http://{address}/v1"),
            None,
            "local-model".into(),
        )
        .await
        .unwrap_err();
        assert!(unreachable.contains("Could not connect to endpoint"));
    }

    #[tokio::test]
    async fn ollama_connection_check_handles_installed_and_missing_models() {
        let (_dir, app) = test_app().await;
        let (endpoint, server) = serve_ollama_responses(&[
            ("200 OK", r#"{"models":[{"model":"local-model:latest"}]}"#),
            ("200 OK", r#"{"message":{"content":"OK"}}"#),
        ])
        .await;

        let connected = api_test_ai_connection(
            app.handle().clone(),
            app.state(),
            "ollama".into(),
            "local-model".into(),
            None,
            Some(endpoint.clone()),
        )
        .await
        .unwrap();
        assert_eq!(connected["success"], true);
        assert_eq!(connected["status"], "connected");
        assert_eq!(connected["fetchedModels"][0], "local-model:latest");
        assert_eq!(
            server.await.unwrap(),
            ["GET /api/tags HTTP/1.1", "POST /api/chat HTTP/1.1"]
        );

        let (endpoint, server) = serve_ollama_responses(&[(
            "200 OK",
            r#"{"models":[{"name":"another-model:latest"}]}"#,
        )])
        .await;
        let missing = api_test_ai_connection(
            app.handle().clone(),
            app.state(),
            "ollama".into(),
            "local-model".into(),
            None,
            Some(endpoint),
        )
        .await
        .unwrap();
        assert_eq!(missing["success"], false);
        assert_eq!(missing["status"], "invalid");
        assert_eq!(missing["fetchedModels"][0], "another-model:latest");
        assert_eq!(server.await.unwrap(), ["GET /api/tags HTTP/1.1"]);
    }

    #[tokio::test]
    async fn unified_ai_connection_checks_custom_endpoints_and_maps_provider_errors() {
        let (_dir, app) = test_app().await;

        let (endpoint, success_server) =
            serve_api_response("200 OK", r#"{"choices":[{"message":{"content":"OK"}}]}"#).await;
        let success = api_test_ai_connection(
            app.handle().clone(),
            app.state(),
            "custom-openai".into(),
            "local-model".into(),
            None,
            Some(endpoint),
        )
        .await
        .unwrap();
        assert_eq!(success["success"], true);
        assert_eq!(success["status"], "connected");
        let request = success_server.await.unwrap().to_ascii_lowercase();
        assert!(
            request.starts_with("post /v1/chat/completions http/1.1"),
            "unexpected request line: {}",
            request.lines().next().unwrap_or_default()
        );
        assert!(request.contains("local-model"));

        for (status, body, expected_status, expected_message) in [
            (
                "401 Unauthorized",
                r#"{"error":{"message":"invalid api key"}}"#,
                "invalid",
                "Invalid API key",
            ),
            (
                "404 Not Found",
                r#"{"error":{"message":"model not found"}}"#,
                "error",
                "not found",
            ),
            (
                "429 Too Many Requests",
                r#"{"error":{"message":"rate limit exceeded"}}"#,
                "error",
                "Rate limit or quota",
            ),
            (
                "503 Service Unavailable",
                "provider unavailable",
                "error",
                "temporarily unavailable",
            ),
        ] {
            let (endpoint, server) = serve_api_response(status, body).await;
            let result = api_test_ai_connection(
                app.handle().clone(),
                app.state(),
                "custom-openai".into(),
                "local-model".into(),
                None,
                Some(endpoint),
            )
            .await
            .unwrap();
            assert_eq!(result["success"], false, "{status}");
            assert_eq!(result["status"], expected_status, "{status}");
            assert!(
                result["message"]
                    .as_str()
                    .unwrap()
                    .to_ascii_lowercase()
                    .contains(&expected_message.to_ascii_lowercase()),
                "{status}: {}",
                result["message"]
            );
            let request = server.await.unwrap().to_ascii_lowercase();
            assert!(request.starts_with("post /v1/chat/completions http/1.1"));
        }
    }

    #[tokio::test]
    async fn builtin_connection_check_reports_unknown_and_not_downloaded_models() {
        let (_dir, app) = test_app().await;

        let unknown = api_test_ai_connection(
            app.handle().clone(),
            app.state(),
            "builtin-ai".into(),
            "not-a-model".into(),
            None,
            None,
        )
        .await
        .unwrap();
        assert_eq!(unknown["success"], false);
        assert_eq!(unknown["status"], "invalid");
        assert!(unknown["message"]
            .as_str()
            .unwrap()
            .contains("not a recognized"));

        let not_downloaded = api_test_ai_connection(
            app.handle().clone(),
            app.state(),
            "builtin-ai".into(),
            "qwen3.5:4b".into(),
            None,
            None,
        )
        .await
        .unwrap();
        assert_eq!(not_downloaded["success"], false);
        assert_eq!(not_downloaded["status"], "download_required");
        assert!(not_downloaded["message"]
            .as_str()
            .unwrap()
            .contains("Download required"));
        assert!(not_downloaded["latencyMs"].as_u64().unwrap() == 0);
    }

    #[tokio::test]
    async fn model_transcript_and_live_timing_settings_commands_round_trip() {
        let (_dir, app) = test_app().await;

        assert!(
            api_get_model_config(app.handle().clone(), app.state::<AppState>(), None)
                .await
                .unwrap()
                .is_none()
        );
        let no_transcript_config =
            api_get_transcript_config(app.handle().clone(), app.state::<AppState>(), None)
                .await
                .unwrap()
                .unwrap();
        assert_eq!(no_transcript_config.provider, "parakeet");
        assert_eq!(
            no_transcript_config.model,
            crate::config::DEFAULT_PARAKEET_MODEL
        );
        assert!(no_transcript_config.api_key.is_none());

        let defaults = api_get_live_timing_settings(app.handle().clone(), app.state::<AppState>())
            .await
            .unwrap();
        assert_eq!(defaults.pause_ms, 2000);
        assert_eq!(defaults.max_seg_ms, 15000);
        assert!(defaults.speaker_change_cut);

        let saved_timing = api_save_live_timing_settings(
            app.handle().clone(),
            app.state::<AppState>(),
            100,
            90000,
            false,
        )
        .await
        .unwrap();
        assert_eq!(saved_timing.pause_ms, 1000);
        assert_eq!(saved_timing.max_seg_ms, 30000);
        assert!(!saved_timing.speaker_change_cut);
        let loaded_timing =
            api_get_live_timing_settings(app.handle().clone(), app.state::<AppState>())
                .await
                .unwrap();
        assert_eq!(loaded_timing, saved_timing);

        let saved_transcript = api_save_transcript_config(
            app.handle().clone(),
            app.state::<AppState>(),
            "parakeet".into(),
            crate::config::DEFAULT_PARAKEET_MODEL.into(),
            Some(String::new()),
            None,
        )
        .await
        .unwrap();
        assert_eq!(saved_transcript["status"], "success");
        let loaded_transcript =
            api_get_transcript_config(app.handle().clone(), app.state::<AppState>(), None)
                .await
                .unwrap()
                .unwrap();
        assert_eq!(loaded_transcript.provider, "parakeet");
        assert_eq!(
            loaded_transcript.model,
            crate::config::DEFAULT_PARAKEET_MODEL
        );
        assert!(loaded_transcript.api_key.is_none());
        assert_eq!(
            api_get_transcript_api_key(
                app.handle().clone(),
                app.state::<AppState>(),
                "parakeet".into(),
                None,
            )
            .await
            .unwrap(),
            ""
        );
        assert!(api_get_transcript_api_key(
            app.handle().clone(),
            app.state::<AppState>(),
            "unsupported".into(),
            None,
        )
        .await
        .is_err());

        let saved_model = api_save_model_config(
            app.handle().clone(),
            app.state::<AppState>(),
            "builtin".into(),
            "qwen3.5:4b".into(),
            "base".into(),
            Some("...".into()),
            None,
            None,
        )
        .await
        .unwrap();
        assert_eq!(saved_model["status"], "success");

        let model_config =
            api_get_model_config(app.handle().clone(), app.state::<AppState>(), None)
                .await
                .unwrap()
                .unwrap();
        assert_eq!(model_config.provider, "builtin-ai");
        assert_eq!(model_config.model, "qwen3.5:4b");
        assert_eq!(model_config.whisper_model, "base");
        assert!(model_config.api_key.is_none());
        assert_eq!(
            api_get_api_key(
                app.handle().clone(),
                app.state::<AppState>(),
                "builtin-ai".into(),
                None,
            )
            .await
            .unwrap(),
            ""
        );
        api_delete_api_key(
            app.handle().clone(),
            app.state::<AppState>(),
            "builtin-ai".into(),
            None,
        )
        .await
        .unwrap();
        assert!(api_delete_api_key(
            app.handle().clone(),
            app.state::<AppState>(),
            "unsupported".into(),
            None,
        )
        .await
        .is_err());
    }

    #[tokio::test]
    async fn transcript_save_rejects_invalid_payload_before_touching_storage() {
        let (_dir, app) = test_app().await;
        let error = api_save_transcript(
            app.handle().clone(),
            app.state::<AppState>(),
            "Review".into(),
            vec![serde_json::json!({"id": "segment-1", "unexpected": true})],
            None,
            None,
            None,
            None,
        )
        .await
        .unwrap_err();
        assert!(error.starts_with("Invalid transcript data format:"));
    }

    #[tokio::test]
    async fn transcript_save_persists_typed_segments_and_rejects_uncontained_recording_paths() {
        let (_dir, app) = test_app().await;
        let response = api_save_transcript(
            app.handle().clone(),
            app.state::<AppState>(),
            "Coverage transcript".into(),
            vec![serde_json::json!({
                "id": "coverage-segment",
                "text": "Persisted transcript text",
                "timestamp": "00:02",
                "audio_start_time": 2.0,
                "audio_end_time": 3.25,
                "duration": 1.25,
                "speaker": "Sam",
            })],
            Some("../outside-recordings".into()),
            None,
            Some("coverage-transcript".into()),
            Some(3.25),
        )
        .await
        .unwrap();

        assert_eq!(response["status"], "success");
        assert_eq!(response["meeting_id"], "coverage-transcript");
        assert!(response["folder_path"].is_null());

        let app_state = app.state::<AppState>();
        let pool = app_state.db_manager.pool();
        let row: (String, String, Option<f64>, Option<f64>, Option<String>) = sqlx::query_as(
            "SELECT transcript, timestamp, audio_start_time, audio_end_time, speaker FROM transcripts WHERE id = 'coverage-transcript:coverage-segment'",
        )
        .fetch_one(pool)
        .await
        .unwrap();
        assert_eq!(row.0, "Persisted transcript text");
        assert_eq!(row.1, "00:02");
        assert_eq!(row.2, Some(2.0));
        assert_eq!(row.3, Some(3.25));
        assert_eq!(row.4.as_deref(), Some("Sam"));
    }

    #[tokio::test]
    async fn meeting_title_save_rejects_blank_input_and_sanitizes_and_truncates_titles() {
        let (_dir, app) = test_app().await;
        let blank = api_save_meeting_title(
            app.handle().clone(),
            app.state::<AppState>(),
            "title-blank".into(),
            " \n\t ".into(),
            None,
        )
        .await
        .unwrap_err();
        assert_eq!(blank, "Meeting title cannot be empty");

        let title = format!("  Release\n  readiness\u{0007} {}  ", "x".repeat(130));
        let response = api_save_meeting_title(
            app.handle().clone(),
            app.state::<AppState>(),
            "title-sanitized".into(),
            title,
            None,
        )
        .await
        .unwrap();
        let saved_title = response["title"].as_str().unwrap();
        assert!(saved_title.starts_with("Release readiness "));
        assert_eq!(saved_title.chars().count(), 120);

        let app_state = app.state::<AppState>();
        let pool = app_state.db_manager.pool();
        let stored: String = sqlx::query_scalar("SELECT title FROM meetings WHERE id = 'title-sanitized'")
            .fetch_one(pool)
            .await
            .unwrap();
        assert_eq!(stored, saved_title);
    }

    #[tokio::test]
    async fn meeting_folder_commands_reject_missing_and_uncontained_paths_safely() {
        let (_dir, app) = test_app().await;
        let state = app.state::<AppState>();

        assert_eq!(
            open_meeting_folder(app.handle().clone(), state.clone(), "missing-folder-meeting".into())
                .await
                .unwrap_err(),
            "Meeting not found"
        );

        let pool = state.db_manager.pool().clone();
        insert_meeting(&pool, "folderless-meeting", "Folderless", None).await;
        assert_eq!(
            open_meeting_folder(app.handle().clone(), state.clone(), "folderless-meeting".into())
                .await
                .unwrap_err(),
            "Recording folder path not available for this meeting"
        );

        insert_meeting(&pool, "unsafe-folder-meeting", "Unsafe", None).await;
        sqlx::query("UPDATE meetings SET folder_path = '../outside-recordings' WHERE id = 'unsafe-folder-meeting'")
            .execute(&pool)
            .await
            .unwrap();
        let open_error = open_meeting_folder(
            app.handle().clone(),
            state.clone(),
            "unsafe-folder-meeting".into(),
        )
        .await
        .unwrap_err();
        assert!(open_error.contains("Folder path must reference a direct subfolder"));

        let delete_error = api_delete_meeting(
            app.handle().clone(),
            state.clone(),
            "unsafe-folder-meeting".into(),
            None,
        )
        .await
        .unwrap_err();
        assert!(delete_error.contains("Folder path must reference a direct subfolder"));
        let retained: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM meetings WHERE id = 'unsafe-folder-meeting'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(retained, 1, "unsafe folder metadata must not delete the meeting row");

        let deleted = api_delete_meeting(
            app.handle().clone(),
            state.clone(),
            "folderless-meeting".into(),
            None,
        )
        .await
        .unwrap();
        assert_eq!(deleted["status"], "success");
        assert!(api_delete_meeting(
            app.handle().clone(),
            state,
            "missing-folder-meeting".into(),
            None,
        )
        .await
        .unwrap_err()
        .contains("Meeting not found or could not be deleted"));
    }
}
