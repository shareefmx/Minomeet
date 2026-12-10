// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use crate::database::repositories::{
    meeting::MeetingsRepository,
    summary::SummaryProcessesRepository, transcript_chunk::TranscriptChunksRepository,
};
use crate::state::AppState;
use crate::summary::llm_client::LLMProvider;
use crate::summary::metadata::{
    read_detected_summary_language_from_metadata, read_summary_language_from_metadata,
    write_detected_summary_language_to_metadata, write_summary_language_to_metadata,
};
use crate::summary::language_detection::{
    detect_summary_language, SummaryLanguageDetection,
};
use crate::summary::processor::{clean_llm_markdown_detailed, contains_reasoning_marker};
use crate::summary::service::SummaryService;
use log::{error as log_error, info as log_info, warn as log_warn};
use chrono::{DateTime, Duration, SecondsFormat, Utc};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::{LazyLock, Mutex};
use tauri::{AppHandle, Manager, Runtime};


static SUMMARY_START_LOCK: LazyLock<tokio::sync::Mutex<()>> =
    LazyLock::new(|| tokio::sync::Mutex::new(()));
static LAST_SUMMARY_START: LazyLock<Mutex<Option<DateTime<Utc>>>> =
    LazyLock::new(|| Mutex::new(None));
fn next_summary_start(now: DateTime<Utc>) -> DateTime<Utc> {
    let mut last = LAST_SUMMARY_START
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    let next = match *last {
        Some(previous) if now <= previous => previous + Duration::nanoseconds(1),
        _ => now,
    };
    *last = Some(next);
    next
}
#[derive(Debug, Serialize, Deserialize)]
pub struct SummaryResponse {
    pub status: String,
    #[serde(rename = "meetingName")]
    pub meeting_name: Option<String>,
    pub meeting_id: String,
    pub start: Option<String>,
    pub end: Option<String>,
    pub data: Option<serde_json::Value>,
    pub error: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ProcessTranscriptResponse {
    pub message: String,
    pub process_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum SummaryLanguageStorage {
    Metadata,
    LocalFallback,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MeetingSummaryLanguagePreference {
    pub language: Option<String>,
    pub storage: SummaryLanguageStorage,
}

impl MeetingSummaryLanguagePreference {
    fn metadata(language: Option<String>) -> Self {
        Self {
            language,
            storage: SummaryLanguageStorage::Metadata,
        }
    }

    fn local_fallback() -> Self {
        Self {
            language: None,
            storage: SummaryLanguageStorage::LocalFallback,
        }
    }
}

enum MeetingFolderResolution {
    Folder(PathBuf),
    NoFolder,
}

/// Saves a meeting summary (Native SQLx implementation)
///
/// Expected format: { "markdown": "...", "summary_json": [...BlockNote blocks...] }
#[tauri::command]
pub async fn api_save_meeting_summary<R: Runtime>(
    _app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    meeting_id: String,
    summary: serde_json::Value,
    _auth_token: Option<String>,
) -> Result<serde_json::Value, String> {
    log_info!(
        "api_save_meeting_summary (native) called for meeting_id: {}",
        meeting_id
    );
    if !summary_is_renderable(&summary) {
        return Err("Summary contains no visible content or model reasoning markers and was not saved.".into());
    }
    let pool = state.db_manager.pool();


    match SummaryProcessesRepository::update_meeting_summary(pool, &meeting_id, &summary).await {
        Ok(true) => {
            log_info!("Summary saved successfully for meeting_id: {}", meeting_id);
            Ok(serde_json::json!({
                "success": true,
                "message": "Meeting summary saved successfully",
                "meetingId": meeting_id,
                "summary": summary
            }))
        }
        Ok(false) => {
            log_warn!(
                "Meeting not found or invalid JSON for meeting_id: {}",
                meeting_id
            );
            Err("Meeting not found or can't convert the json".into())
        }
        Err(e) => {
            log_error!("Failed to save meeting summary for {}: {}", meeting_id, e);
            Err(e.to_string())
        }
    }
}

/// Gets the per-meeting summary language override from metadata.json.
#[tauri::command]
pub async fn api_get_meeting_summary_language<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    meeting_id: String,
) -> Result<MeetingSummaryLanguagePreference, String> {
    log_info!(
        "api_get_meeting_summary_language called for meeting_id: {}",
        meeting_id
    );

    match resolve_meeting_folder(&app, state.db_manager.pool(), &meeting_id).await? {
        MeetingFolderResolution::Folder(folder) => read_summary_language_from_metadata(&folder)
            .map(MeetingSummaryLanguagePreference::metadata)
            .map_err(|e| e.to_string()),
        MeetingFolderResolution::NoFolder => Ok(MeetingSummaryLanguagePreference::local_fallback()),
    }
}

/// Saves or clears the per-meeting summary language override in metadata.json.
#[tauri::command]
pub async fn api_save_meeting_summary_language<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    meeting_id: String,
    summary_language: Option<String>,
) -> Result<MeetingSummaryLanguagePreference, String> {
    log_info!(
        "api_save_meeting_summary_language called for meeting_id: {}, language: {:?}",
        meeting_id,
        summary_language
    );

    match resolve_meeting_folder(&app, state.db_manager.pool(), &meeting_id).await? {
        MeetingFolderResolution::Folder(folder) => {
            write_summary_language_to_metadata(&folder, summary_language.as_deref())
                .map_err(|e| e.to_string())?;
            read_summary_language_from_metadata(&folder)
                .map(MeetingSummaryLanguagePreference::metadata)
                .map_err(|e| e.to_string())
        }
        MeetingFolderResolution::NoFolder => Ok(MeetingSummaryLanguagePreference::local_fallback()),
    }
}

/// Gets the cached Auto-detected summary language from metadata.json.
#[tauri::command]
pub async fn api_get_meeting_detected_summary_language<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    meeting_id: String,
) -> Result<MeetingSummaryLanguagePreference, String> {
    log_info!(
        "api_get_meeting_detected_summary_language called for meeting_id: {}",
        meeting_id
    );

    match resolve_meeting_folder(&app, state.db_manager.pool(), &meeting_id).await? {
        MeetingFolderResolution::Folder(folder) => read_detected_summary_language_from_metadata(&folder)
            .map(MeetingSummaryLanguagePreference::metadata)
            .map_err(|e| e.to_string()),
        MeetingFolderResolution::NoFolder => Ok(MeetingSummaryLanguagePreference::local_fallback()),
    }
}

/// Saves or clears the cached Auto-detected summary language in metadata.json.
#[tauri::command]
pub async fn api_save_meeting_detected_summary_language<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    meeting_id: String,
    detected_summary_language: Option<String>,
) -> Result<MeetingSummaryLanguagePreference, String> {
    log_info!(
        "api_save_meeting_detected_summary_language called for meeting_id: {}, language: {:?}",
        meeting_id,
        detected_summary_language
    );

    match resolve_meeting_folder(&app, state.db_manager.pool(), &meeting_id).await? {
        MeetingFolderResolution::Folder(folder) => {
            write_detected_summary_language_to_metadata(&folder, detected_summary_language.as_deref())
                .map_err(|e| e.to_string())?;
            read_detected_summary_language_from_metadata(&folder)
                .map(MeetingSummaryLanguagePreference::metadata)
                .map_err(|e| e.to_string())
        }
        MeetingFolderResolution::NoFolder => Ok(MeetingSummaryLanguagePreference::local_fallback()),
    }
}

/// Detects the dominant supported summary language from transcript segments.
#[tauri::command]
pub async fn api_detect_transcript_summary_language(
    transcript_texts: Vec<String>,
) -> Result<SummaryLanguageDetection, String> {
    Ok(detect_summary_language(&transcript_texts))
}

async fn resolve_meeting_folder<R: Runtime>(
    app: &AppHandle<R>,
    pool: &sqlx::SqlitePool,
    meeting_id: &str,
) -> Result<MeetingFolderResolution, String> {
    let meeting = MeetingsRepository::get_meeting_metadata(pool, meeting_id)
        .await
        .map_err(|e| format!("Failed to load meeting metadata: {}", e))?
        .ok_or_else(|| format!("Meeting not found: {}", meeting_id))?;

    let Some(folder_path) = meeting.folder_path.filter(|p| !p.trim().is_empty()) else {
        return Ok(MeetingFolderResolution::NoFolder);
    };

    let root = crate::audio::storage::audio_dir(app).await;
    match crate::audio::meeting_folders::resolve_contained_folder_abs(&root, &folder_path) {
        Ok((abs, _)) => Ok(MeetingFolderResolution::Folder(abs)),
        Err(_) => Ok(MeetingFolderResolution::NoFolder),
    }
}

fn blocknote_has_visible_text(value: &serde_json::Value) -> bool {
    match value {
        serde_json::Value::Array(items) => items.iter().any(blocknote_has_visible_text),
        serde_json::Value::Object(object) => {
            object
                .get("text")
                .and_then(serde_json::Value::as_str)
                .is_some_and(|text| !text.trim().is_empty())
                || object
                    .get("content")
                    .is_some_and(blocknote_has_visible_text)
                || object
                    .get("children")
                    .is_some_and(blocknote_has_visible_text)
        }
        _ => false,
    }
}

fn legacy_section_has_visible_text(value: &serde_json::Value) -> bool {
    value
        .get("blocks")
        .and_then(serde_json::Value::as_array)
        .is_some_and(|blocks| {
            blocks.iter().any(|block| {
                block
                    .get("content")
                    .and_then(serde_json::Value::as_str)
                    .is_some_and(|content| !content.trim().is_empty())
            })
        })
}

fn summary_contains_reasoning_marker(value: &serde_json::Value) -> bool {
    match value {
        serde_json::Value::Array(items) => items.iter().any(summary_contains_reasoning_marker),
        serde_json::Value::Object(object) => object.iter().any(|(key, value)| match key.as_str() {
            "markdown" | "text" | "content" => value
                .as_str()
                .is_some_and(contains_reasoning_marker)
                || value.is_array() && summary_contains_reasoning_marker(value),
            "summary_json" | "children" => summary_contains_reasoning_marker(value),
            _ => false,
        }),
        _ => false,
    }
}

fn summary_is_renderable(value: &serde_json::Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    if summary_contains_reasoning_marker(value) {
        return false;
    }
    if let Some(markdown) = object.get("markdown") {
        return markdown
            .as_str()
            .is_some_and(|markdown| !clean_llm_markdown_detailed(markdown).markdown.is_empty());
    }
    if let Some(blocks) = object.get("summary_json") {
        return blocknote_has_visible_text(blocks);
    }
    if let Some(summary_str) = object.get("summary").and_then(|s| s.as_str()) {
        if !summary_str.trim().is_empty() {
            return true;
        }
    }
    if let Some(arr) = object.get("keyDecisions").and_then(|a| a.as_array()) {
        if !arr.is_empty() {
            return true;
        }
    }
    if let Some(arr) = object.get("actionItems").and_then(|a| a.as_array()) {
        if !arr.is_empty() {
            return true;
        }
    }
    if let Some(arr) = object.get("discussionHighlights").and_then(|a| a.as_array()) {
        if !arr.is_empty() {
            return true;
        }
    }
    object
        .iter()
        .filter(|(key, _)| !matches!(key.as_str(), "MeetingName" | "_section_order"))
        .any(|(_, value)| legacy_section_has_visible_text(value))
}

fn sanitize_markdown_value(value: Option<&mut serde_json::Value>) -> bool {
    let Some(serde_json::Value::String(markdown)) = value else {
        return false;
    };
    let cleaned = clean_llm_markdown_detailed(markdown);
    let reasoning_stripped = cleaned.reasoning_stripped;
    *markdown = cleaned.markdown;
    reasoning_stripped
}

fn redact_flagged_reasoning(mut result: serde_json::Value) -> serde_json::Value {
    let Some(object) = result.as_object_mut() else {
        return result;
    };
    let mut reasoning_stripped = object
        .get("reasoning_stripped")
        .and_then(serde_json::Value::as_bool)
        == Some(true);
    if reasoning_stripped {
        object.remove("reasoning");
    }
    reasoning_stripped |= sanitize_markdown_value(object.get_mut("markdown"));
    if let Some(cache) = object
        .get_mut("english_cache")
        .and_then(serde_json::Value::as_object_mut)
    {
        reasoning_stripped |= sanitize_markdown_value(cache.get_mut("markdown"));
    }
    if reasoning_stripped {
        object.insert("reasoning_stripped".to_string(), serde_json::Value::Bool(true));
    }
    result
}

/// Gets summary status and data (Native SQLx implementation)
///
/// Returns summary status (pending/processing/completed/failed) and parsed result data
#[tauri::command]
pub async fn api_get_summary<R: Runtime>(
    _app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    meeting_id: String,
    _auth_token: Option<String>,
) -> Result<SummaryResponse, String> {
    log_info!(
        "api_get_summary (native) called for meeting_id: {}",
        meeting_id
    );
    let pool = state.db_manager.pool();

    match SummaryProcessesRepository::get_summary_data_for_meeting(pool, &meeting_id).await {
        Ok(Some(process)) => {
            let mut status = process.status.to_lowercase();
            let mut error = process.error;

            // Parse result data if it exists (regardless of status) so restored
            // summaries remain available after cancellation or failure.
            let mut data = if let Some(result_str) = process.result {
                match serde_json::from_str::<serde_json::Value>(&result_str) {
                    Ok(parsed) => Some(redact_flagged_reasoning(parsed)),
                    Err(e) => {
                        log_error!("Failed to parse summary result JSON: {}", e);
                        None
                    }
                }
            } else {
                None
            };
            if status == "completed" && !data.as_ref().is_some_and(summary_is_renderable) {
                status = "error".to_string();
                error = Some(
                    "Stored summary data is missing or invalid. Generate the summary again."
                        .to_string(),
                );
                data = None;
            }

            // Fetch meeting title from database
            let meeting_name = match MeetingsRepository::get_meeting(pool, &meeting_id).await {
                Ok(Some(meeting_details)) => {
                    log_info!("Fetched meeting title for meeting_id: {}", meeting_id);
                    Some(meeting_details.title)
                }
                Ok(None) => {
                    log_warn!("Meeting not found for meeting_id: {}", meeting_id);
                    None
                }
                Err(e) => {
                    log_error!("Failed to fetch meeting title: {}", e);
                    None
                }
            };

            let response = SummaryResponse {
                status: status.clone(),
                meeting_name,
                meeting_id: meeting_id.clone(),
                start: process
                    .start_time
                    .map(|time| time.to_rfc3339_opts(SecondsFormat::Nanos, true)),
                end: process.end_time.map(|time| time.to_rfc3339()),
                data,
                error,
            };

            log_info!(
                "Summary status for {}: {}, has_data: {}, meeting_name_found: {}",
                meeting_id,
                status,
                response.data.is_some(),
                response.meeting_name.is_some()
            );
            Ok(response)
        }
        Ok(None) => {
            log_info!("No summary process found for meeting_id: {}", meeting_id);

            // Still fetch meeting title for idle state
            let meeting_name = match MeetingsRepository::get_meeting(pool, &meeting_id).await {
                Ok(Some(meeting_details)) => Some(meeting_details.title),
                _ => None,
            };

            Ok(SummaryResponse {
                status: "idle".to_string(),
                meeting_name,
                meeting_id,
                start: None,
                end: None,
                data: None,
                error: None,
            })
        }
        Err(e) => {
            log_error!("Error retrieving summary for {}: {}", meeting_id, e);
            Err(format!("Failed to retrieve summary: {}", e))
        }
    }
}

/// Processes transcript and generates summary (Native SQLx implementation)
///
/// Spawns a background task and returns immediately with process_id
#[tauri::command]
pub async fn api_process_transcript<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    text: String,
    model: String,
    model_name: String,
    meeting_id: Option<String>,
    _chunk_size: Option<i32>,
    _overlap: Option<i32>,
    custom_prompt: Option<String>,
    template_id: Option<String>,
    summary_language: Option<String>,
    _auth_token: Option<String>,
) -> Result<ProcessTranscriptResponse, String> {
    use uuid::Uuid;

    let m_id = meeting_id.unwrap_or_else(|| format!("meeting-{}", Uuid::new_v4()));
    log_info!(
        "api_process_transcript (native) called for meeting_id: {}, model: {}",
        &m_id,
        &model
    );

    let pool = state.db_manager.pool().clone();

    // Always resolve default AI from unified ai_provider_store if caller passed empty/default or mismatch
    let (resolved_provider, resolved_model) = match crate::summary::ai_provider_store::get_default_llm_status(&app, &pool).await {
        Ok(def) => {
            if model.trim().is_empty() || model.trim() == "default" {
                (def.provider, def.model)
            } else {
                let norm = crate::summary::keychain::normalize_provider_name(&model);
                let chosen_model = if model_name.trim().is_empty() { def.model } else { model_name.clone() };
                (norm, chosen_model)
            }
        }
        Err(_) => (model.clone(), model_name.clone()),
    };

    let final_prompt = custom_prompt.unwrap_or_else(|| "".to_string());
    let final_template_id = template_id.unwrap_or_else(|| "daily_standup".to_string());

    // Normalise empty / whitespace-only to None so "" and null behave identically
    let summary_language = summary_language.and_then(|s| {
        let t = s.trim();
        if t.is_empty() { None } else { Some(t.to_string()) }
    });

    // ponytail: summary starts are rare; use per-meeting locks only if start contention is measured.
    let _start_guard = SUMMARY_START_LOCK.lock().await;
    let started_at = next_summary_start(Utc::now());
    SummaryProcessesRepository::create_or_reset_process(&pool, &m_id, started_at)
        .await
        .map_err(|e| format!("Failed to initialize process: {}", e))?;

    let chunk_size = _chunk_size.unwrap_or(40000);
    let overlap = _overlap.unwrap_or(1000);
    if let Err(error) = TranscriptChunksRepository::save_transcript_data(
        &pool,
        &m_id,
        &text,
        &resolved_provider,
        &resolved_model,
        chunk_size,
        overlap,
    )
    .await
    {
        let message = format!("Failed to save transcript data: {}", error);
        let _ = SummaryProcessesRepository::update_process_failed(
            &pool,
            &m_id,
            started_at,
            &message,
        )
        .await;
        return Err(message);
    }

    let cancellation_token =
        SummaryService::register_cancellation_token(&m_id, started_at);
    let meeting_id_clone = m_id.clone();
    tauri::async_runtime::spawn(async move {
        SummaryService::process_transcript_background(
            app,
            pool,
            meeting_id_clone,
            started_at,
            cancellation_token,
            text,
            resolved_provider,
            resolved_model,
            final_prompt,
            final_template_id,
            summary_language,
        )
        .await;
    });

    log_info!("🚀 Background task spawned for meeting_id: {}", &m_id);
    Ok(ProcessTranscriptResponse {
        message: "Summary generation started".to_string(),
        process_id: started_at.to_rfc3339_opts(SecondsFormat::Nanos, true),
    })
}

/// Cancels an ongoing summary generation process
///
/// This command triggers the cancellation token for the specified meeting,
/// stopping the summary generation gracefully.
#[tauri::command]
pub async fn api_cancel_summary<R: Runtime>(
    _app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    meeting_id: String,
    process_id: String,
) -> Result<serde_json::Value, String> {
    let started_at = DateTime::parse_from_rfc3339(&process_id)
        .map_err(|_| "Invalid summary process ID".to_string())?
        .with_timezone(&Utc);
    log_info!("api_cancel_summary called for meeting_id: {}", meeting_id);

    let cancellation_requested = SummaryService::cancel_summary(&meeting_id, started_at);
    let cancelled = if cancellation_requested {
        let pool = state.db_manager.pool();
        match SummaryProcessesRepository::update_process_cancelled(pool, &meeting_id, started_at)
            .await
        {
            Ok(true) => {
                log_info!("Successfully cancelled summary generation for meeting_id: {}", meeting_id);
                true
            }
            Ok(false) => {
                log_info!("Summary generation was already terminal for meeting_id: {}", meeting_id);
                false
            }
            Err(error) => {
                log_error!("Failed to update cancellation status for {}: {}", meeting_id, error);
                return Err(format!("Failed to update cancellation status: {}", error));
            }
        }
    } else {
        false
    };

    Ok(serde_json::json!({
        "cancelled": cancelled,
        "message": if cancelled {
            "Summary generation cancelled successfully"
        } else if cancellation_requested {
            "Summary generation was already terminal"
        } else {
            "No active summary generation to cancel"
        },
        "meeting_id": meeting_id,
    }))
}

/// Analyzes meeting transcript content and generates a short, professional title (3 to 6 words)
/// using the configured AI model or smart semantic analysis.
#[tauri::command]
pub async fn api_suggest_meeting_title<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    text: String,
    fallback_title: Option<String>,
) -> Result<String, String> {
    log_info!("api_suggest_meeting_title called with {} characters", text.len());
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Ok(fallback_title.unwrap_or_else(|| {
            format!("Meeting {}", Utc::now().format("%Y-%m-%d"))
        }));
    }

    let sample: String = trimmed.chars().take(3500).collect();
    let pool = state.db_manager.pool();
    let llm_status = crate::summary::ai_provider_store::get_default_llm_status(&app, pool)
        .await
        .map_err(|e| format!("Failed to resolve default AI: {}", e))?;

    if !llm_status.ready {
        let reason = llm_status.reason.unwrap_or_else(|| "AI model not ready".to_string());
        let mapped = crate::summary::ai_provider_store::map_summary_error(&reason);
        return Err(serde_json::to_string(&mapped).unwrap_or(mapped.message));
    }

    let system_prompt = "You are an executive meeting assistant. Analyze the meeting transcript excerpt and create a concise, professional title (3 to 6 words) that captures the core topic and purpose. Respond with ONLY the title. Do not include quotes, markdown, prefixes like 'Title:', or trailing punctuation.";
    let user_prompt = format!("Meeting transcript excerpt:\n{}\n\nConcise meeting title:", sample);

    let provider = LLMProvider::from_str(llm_status.provider.trim())
        .map_err(|e| serde_json::to_string(&crate::summary::ai_provider_store::map_summary_error(&e)).unwrap_or(e))?;
    let app_data_dir = app.path().app_data_dir().ok();
    let api_key = crate::summary::ai_provider_store::get_active_api_key(pool, &llm_status.provider)
        .await
        .unwrap_or_default();

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(30))
        .build()
        .unwrap_or_default();

    match crate::summary::llm_client::generate_summary(
        &client,
        &provider,
        &llm_status.model,
        &api_key,
        system_prompt,
        &user_prompt,
        llm_status.endpoint.as_deref(),
        llm_status.endpoint.as_deref(),
        Some(60),
        Some(0.3),
        None,
        app_data_dir.as_ref(),
        None,
    )
    .await
    {
        Ok(completion) => {
            let cleaned = clean_suggested_title(&completion.content);
            if !cleaned.is_empty() && cleaned.len() >= 2 {
                return Ok(cleaned);
            }
            Ok(semantic_title_fallback(&sample, fallback_title))
        }
        Err(err) => {
            let mapped = crate::summary::ai_provider_store::map_summary_error(&err);
            Err(serde_json::to_string(&mapped).unwrap_or(mapped.message))
        }
    }
}

fn clean_suggested_title(raw: &str) -> String {
    let mut title = raw.trim();
    title = title.trim_matches(|c| c == '"' || c == '\'' || c == '`' || c == '*' || c == '#');
    for prefix in &["Meeting Title:", "meeting title:", "Title:", "title:", "Subject:", "subject:"] {
        if let Some(stripped) = title.strip_prefix(prefix) {
            title = stripped.trim();
        }
    }
    title = title.trim_end_matches('.');
    let words: Vec<&str> = title.split_whitespace().collect();
    if words.is_empty() {
        return String::new();
    }
    let result = words.join(" ");
    if result.len() > 120 {
        let mut end = 120;
        while !result.is_char_boundary(end) {
            end -= 1;
        }
        result[..end].to_string()
    } else {
        result
    }
}

fn semantic_title_fallback(sample: &str, fallback_title: Option<String>) -> String {
    let lower = sample.to_lowercase();
    if lower.contains("sprint") || lower.contains("backlog") || lower.contains("scrum") || lower.contains("standup") {
        return "Sprint Planning & Standup Sync".to_string();
    }
    if lower.contains("roadmap") || lower.contains("release") || lower.contains("milestone") || lower.contains("launch") {
        return "Product Roadmap & Release Review".to_string();
    }
    if lower.contains("architecture") || lower.contains("database") || lower.contains("api") || lower.contains("backend") || lower.contains("refactor") {
        return "Technical Architecture & System Sync".to_string();
    }
    if lower.contains("budget") || lower.contains("revenue") || lower.contains("financial") || lower.contains("fiscal") || lower.contains("quarterly") {
        return "Quarterly Financial & Strategy Review".to_string();
    }
    if lower.contains("design") || lower.contains("figma") || lower.contains("ui") || lower.contains("ux") || lower.contains("prototype") {
        return "Design Review & UI/UX Alignment".to_string();
    }
    if lower.contains("client") || lower.contains("customer") || lower.contains("contract") || lower.contains("feedback") {
        return "Client Strategy & Project Sync".to_string();
    }
    if lower.contains("hiring") || lower.contains("interview") || lower.contains("candidate") || lower.contains("recruiting") {
        return "Team Operations & Hiring Sync".to_string();
    }
    if lower.contains("security") || lower.contains("compliance") || lower.contains("audit") {
        return "Security & Compliance Review".to_string();
    }
    if lower.contains("marketing") || lower.contains("campaign") || lower.contains("social media") {
        return "Marketing & Growth Campaign Review".to_string();
    }

    fallback_title.unwrap_or_else(|| format!("Meeting {}", Utc::now().format("%Y-%m-%d")))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use tauri::Manager;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    async fn test_app() -> (tempfile::TempDir, tauri::App<tauri::test::MockRuntime>) {
        let dir = tempfile::tempdir().unwrap();
        let db = crate::database::manager::DatabaseManager::new(
            dir.path().join("app.sqlite").to_str().unwrap(),
            dir.path().join("legacy.db").to_str().unwrap(),
        )
        .await
        .unwrap();
        let app = tauri::test::mock_app();
        app.manage(AppState { db_manager: db });
        (dir, app)
    }

    async fn serve_title_completion(content: &str) -> (String, tokio::task::JoinHandle<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let content = content.to_string();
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
            let body = serde_json::json!({
                "choices": [{"message": {"content": content}}]
            })
            .to_string();
            let response = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            stream.write_all(response.as_bytes()).await.unwrap();
            captured
        });
        (format!("http://{address}/v1"), server)
    }

    #[test]
    fn redacts_only_flagged_historical_reasoning() {
        assert_eq!(
            redact_flagged_reasoning(json!({
                "reasoning_stripped": true,

                "reasoning": "private",
                "markdown": "visible",
            })),
            json!({"reasoning_stripped": true, "markdown": "visible"})
        );
        assert_eq!(
            redact_flagged_reasoning(json!({"reasoning": "custom", "markdown": "visible"})),
            json!({"reasoning": "custom", "markdown": "visible"})
        );
    }

    #[test]
    fn summary_start_tokens_are_monotonic_with_identical_clock_inputs() {
        let first = next_summary_start(Utc::now());
        assert_eq!(
            next_summary_start(first),
            first + Duration::nanoseconds(1)
        );
    }

    #[test]
    fn summary_validation_rejects_blank_and_reasoning_content() {
        assert!(!summary_is_renderable(&json!({"markdown": "   "})));
        assert!(!summary_is_renderable(&json!({"markdown": "```\r\n```"})));
        assert!(!summary_is_renderable(&json!({
            "summary_json": [{"content": [{"type": "text", "text": "<think>private</think>"}]}]
        })));
        assert!(summary_is_renderable(&json!({
            "summary_json": [{"content": [{"type": "text", "text": "Visible"}]}]
        })));
        assert!(summary_is_renderable(&json!({
            "summary": "Meeting reviewed sprint deliverables and approved roadmap."
        })));
        assert!(summary_is_renderable(&json!({
            "keyDecisions": ["Approved Q4 budget"]
        })));
        assert!(summary_is_renderable(&json!({
            "actionItems": [{"task": "Deploy release", "owner": "Dev"}]
        })));
    }

    #[test]
    fn response_redaction_strips_closed_markdown_envelopes() {
        let redacted = redact_flagged_reasoning(json!({
            "markdown": "Visible\n<think>private</think>\nTail"
        }));
        assert_eq!(redacted["markdown"], "Visible\n\nTail");
        assert!(redacted["reasoning_stripped"].as_bool().unwrap());
    }

    #[test]
    fn suggested_title_cleanup_and_semantic_fallback_cover_topic_categories() {
        assert_eq!(clean_suggested_title("  **Title:  Sprint Planning.**  "), "Sprint Planning");
        assert_eq!(clean_suggested_title("Subject: Release Review."), "Release Review");
        assert_eq!(clean_suggested_title(" "), "");
        assert_eq!(clean_suggested_title(&"x".repeat(140)).len(), 120);
        let unicode_title = clean_suggested_title(&"会議計画 ".repeat(40));
        assert!(unicode_title.len() <= 120);
        assert!(unicode_title.is_char_boundary(unicode_title.len()));

        for (transcript, expected) in [
            ("backlog grooming", "Sprint Planning & Standup Sync"),
            ("release milestone", "Product Roadmap & Release Review"),
            ("database architecture", "Technical Architecture & System Sync"),
            ("quarterly revenue", "Quarterly Financial & Strategy Review"),
            ("Figma prototype", "Design Review & UI/UX Alignment"),
            ("client feedback", "Client Strategy & Project Sync"),
            ("candidate interview", "Team Operations & Hiring Sync"),
            ("security audit", "Security & Compliance Review"),
            ("social media campaign", "Marketing & Growth Campaign Review"),
        ] {
            assert_eq!(semantic_title_fallback(transcript, None), expected);
        }
        assert_eq!(semantic_title_fallback("general discussion", Some("Weekly Sync".into())), "Weekly Sync");
    }

    #[tokio::test]
    async fn suggested_title_returns_fallback_for_empty_text_and_reports_unready_ai() {
        let (_dir, app) = test_app().await;
        assert_eq!(
            api_suggest_meeting_title(
                app.handle().clone(),
                app.state::<AppState>(),
                "  \n ".into(),
                Some("Fallback title".into()),
            )
            .await
            .unwrap(),
            "Fallback title"
        );

        let error = api_suggest_meeting_title(
            app.handle().clone(),
            app.state::<AppState>(),
            "The team reviewed the rollout plan.".into(),
            None,
        )
        .await
        .unwrap_err();
        assert!(error.contains("not installed"));
    }

    #[tokio::test]
    async fn summary_command_restores_valid_results_and_normalizes_corrupt_completed_data() {
        let (_dir, app) = test_app().await;
        let pool = app.state::<AppState>().db_manager.pool().clone();
        sqlx::query("INSERT INTO meetings (id, title, created_at, updated_at) VALUES ('summary-coverage', 'Coverage Summary', '2026-12-09T00:00:00Z', '2026-12-09T00:00:00Z')")
            .execute(&pool)
            .await
            .unwrap();

        let idle = api_get_summary(
            app.handle().clone(),
            app.state::<AppState>(),
            "summary-coverage".into(),
            None,
        )
        .await
        .unwrap();
        assert_eq!(idle.status, "idle");
        assert_eq!(idle.meeting_name.as_deref(), Some("Coverage Summary"));

        let saved = api_save_meeting_summary(
            app.handle().clone(),
            app.state::<AppState>(),
            "summary-coverage".into(),
            json!({"markdown": "Visible meeting summary"}),
            None,
        )
        .await
        .unwrap();
        assert!(saved["success"].as_bool().unwrap());

        let completed = api_get_summary(
            app.handle().clone(),
            app.state::<AppState>(),
            "summary-coverage".into(),
            None,
        )
        .await
        .unwrap();
        assert_eq!(completed.status, "completed");
        assert_eq!(completed.data.unwrap()["markdown"], "Visible meeting summary");

        sqlx::query("UPDATE summary_processes SET status = 'failed', error = 'provider unavailable', result = 'not-json' WHERE meeting_id = 'summary-coverage'")
            .execute(&pool)
            .await
            .unwrap();
        let failed = api_get_summary(
            app.handle().clone(),
            app.state::<AppState>(),
            "summary-coverage".into(),
            None,
        )
        .await
        .unwrap();
        assert_eq!(failed.status, "failed");
        assert!(failed.data.is_none());
        assert_eq!(failed.error.as_deref(), Some("provider unavailable"));

        sqlx::query("UPDATE summary_processes SET status = 'completed', error = NULL, result = '{\"markdown\":\"<think>private reasoning</think>\"}' WHERE meeting_id = 'summary-coverage'")
            .execute(&pool)
            .await
            .unwrap();
        let corrupt = api_get_summary(
            app.handle().clone(),
            app.state::<AppState>(),
            "summary-coverage".into(),
            None,
        )
        .await
        .unwrap();
        assert_eq!(corrupt.status, "error");
        assert!(corrupt.data.is_none());
        assert_eq!(
            corrupt.error.as_deref(),
            Some("Stored summary data is missing or invalid. Generate the summary again.")
        );
    }

    #[tokio::test]
    async fn meeting_language_commands_use_local_fallback_without_a_recording_folder() {
        let (_dir, app) = test_app().await;
        let pool = app.state::<AppState>().db_manager.pool().clone();
        sqlx::query("INSERT INTO meetings (id, title, created_at, updated_at) VALUES ('language-coverage', 'Language coverage', '2026-12-09T00:00:00Z', '2026-12-09T00:00:00Z')")
            .execute(&pool)
            .await
            .unwrap();

        let preferences = [
            api_get_meeting_summary_language(
                app.handle().clone(), app.state::<AppState>(), "language-coverage".into(),
            ).await.unwrap(),
            api_save_meeting_summary_language(
                app.handle().clone(), app.state::<AppState>(), "language-coverage".into(), Some("fr".into()),
            ).await.unwrap(),
            api_get_meeting_detected_summary_language(
                app.handle().clone(), app.state::<AppState>(), "language-coverage".into(),
            ).await.unwrap(),
            api_save_meeting_detected_summary_language(
                app.handle().clone(), app.state::<AppState>(), "language-coverage".into(), Some("es".into()),
            ).await.unwrap(),
        ];
        assert!(preferences.iter().all(|preference| {
            preference.language.is_none()
                && preference.storage == SummaryLanguageStorage::LocalFallback
        }));

        let missing = api_get_meeting_summary_language(
            app.handle().clone(),
            app.state::<AppState>(),
            "missing-language-meeting".into(),
        )
        .await
        .unwrap_err();
        assert_eq!(missing, "Meeting not found: missing-language-meeting");
    }

    #[tokio::test]
    async fn suggested_title_command_uses_ai_output_and_semantic_fallback() {
        let _health_lock = crate::summary::ai_provider_store::AI_HEALTH_TEST_LOCK
            .lock()
            .await;
        crate::summary::ai_provider_store::clear_cached_health_state();
        let (_dir, app) = test_app().await;
        let pool = app.state::<AppState>().db_manager.pool().clone();

        let (endpoint, server) = serve_title_completion("**Title: Release Readiness.**").await;
        sqlx::query("INSERT INTO settings (id, provider, model, whisperModel, ollamaEndpoint) VALUES ('1', 'custom-openai', 'local-title-model', 'large-v3', ?) ON CONFLICT(id) DO UPDATE SET provider = excluded.provider, model = excluded.model, whisperModel = excluded.whisperModel, ollamaEndpoint = excluded.ollamaEndpoint")
            .bind(&endpoint)
            .execute(&pool)
            .await
            .unwrap();
        let title = api_suggest_meeting_title(
            app.handle().clone(),
            app.state::<AppState>(),
            "The release team reviewed the rollout checklist.".into(),
            None,
        )
        .await
        .unwrap();
        let request = server.await.unwrap().to_ascii_lowercase();
        assert!(request.starts_with("post /v1/chat/completions http/1.1"));
        assert!(request.contains("local-title-model"));
        assert!(request.contains("rollout checklist"));
        assert_eq!(title, "Release Readiness");

        let (endpoint, server) = serve_title_completion("   ").await;
        sqlx::query("UPDATE settings SET ollamaEndpoint = ? WHERE id = '1'")
            .bind(&endpoint)
            .execute(&pool)
            .await
            .unwrap();
        let fallback = api_suggest_meeting_title(
            app.handle().clone(),
            app.state::<AppState>(),
            "The release launch plan needs a final owner.".into(),
            Some("Custom fallback".into()),
        )
        .await
        .unwrap();
        assert!(server
            .await
            .unwrap()
            .starts_with("POST /v1/chat/completions HTTP/1.1"));
        assert_eq!(fallback, "Product Roadmap & Release Review");
        crate::summary::ai_provider_store::clear_cached_health_state();
    }
}
