// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use log::{error, info, warn};
use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use std::sync::RwLock;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, Runtime, State};

use crate::state::AppState;
use crate::summary::keychain;
use crate::summary::llm_client::{generate_summary, LLMProvider};

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiHealthState {
    pub last_ok: Option<bool>,
    pub last_error: Option<String>,
    pub last_checked_at: Option<String>,
}

static AI_HEALTH_STATE: Lazy<RwLock<AiHealthState>> =
    Lazy::new(|| RwLock::new(AiHealthState::default()));

static REPAIR_NOTICE_ONCE: Lazy<RwLock<Option<String>>> =
    Lazy::new(|| RwLock::new(None));

#[cfg(test)]
pub(crate) static AI_HEALTH_TEST_LOCK: Lazy<tokio::sync::Mutex<()>> =
    Lazy::new(|| tokio::sync::Mutex::new(()));

pub fn get_cached_health_state() -> AiHealthState {
    AI_HEALTH_STATE
        .read()
        .map(|g| g.clone())
        .unwrap_or_default()
}

fn set_cached_health_state(ok: bool, err: Option<String>) -> AiHealthState {
    let state = AiHealthState {
        last_ok: Some(ok),
        last_error: err,
        last_checked_at: Some(chrono::Utc::now().to_rfc3339()),
    };
    if let Ok(mut guard) = AI_HEALTH_STATE.write() {
        *guard = state.clone();
    }
    state
}

pub fn clear_cached_health_state() {
    if let Ok(mut guard) = AI_HEALTH_STATE.write() {
        *guard = AiHealthState::default();
    }
}

/// Human-readable display name for any provider ID (backend or frontend alias).
pub fn provider_display_name(provider: &str) -> &'static str {
    match keychain::normalize_provider_name(provider).as_str() {
        "builtin-ai" => "Built-in Neural AI (Local)",
        "ollama" => "Ollama (Local)",
        "openai" => "OpenAI",
        "claude" => "Anthropic Claude",
        "gemini" => "Google Gemini",
        "groq" => "Groq",
        "openrouter" => "OpenRouter",
        "custom-openai" => "Custom OpenAI-Compatible Server",
        _ => "AI Provider",
    }
}

/// Canonical frontend provider ID matching `AI_PROVIDERS_CONFIG`.
pub fn frontend_provider_id(provider: &str) -> &'static str {
    match keychain::normalize_provider_name(provider).as_str() {
        "gemini" => "google",
        "claude" => "anthropic",
        "custom-openai" => "custom",
        "builtin-ai" => "builtin-ai",
        "openai" => "openai",
        "groq" => "groq",
        "openrouter" => "openrouter",
        "ollama" => "ollama",
        _ => "builtin-ai",
    }
}

/// Infers the owning cloud provider when a model ID unambiguously belongs to a single provider family.
pub fn infer_provider_from_model(model: &str) -> Option<&'static str> {
    let lower = model.trim().to_lowercase();
    if lower.is_empty() {
        return None;
    }
    // OpenRouter uses org/model paths like "anthropic/claude-3.5-sonnet" or "google/gemini-2.5-flash"
    if lower.contains('/') {
        return Some("openrouter");
    }
    if lower.starts_with("gemini-") || lower.starts_with("models/gemini-") {
        return Some("gemini");
    }
    if lower.starts_with("claude-") {
        return Some("claude");
    }
    if lower.starts_with("gpt-4")
        || lower.starts_with("gpt-3.5")
        || lower.starts_with("o1-")
        || lower == "o1"
        || lower.starts_with("o3-")
        || lower == "o3"
        || lower.starts_with("o4-")
    {
        return Some("openai");
    }
    None
}

/// Validates that the given model is compatible with the selected provider.
pub fn validate_provider_model_match(norm_provider: &str, model: &str) -> Result<(), String> {
    let trimmed = model.trim();
    if trimmed.is_empty() {
        return Ok(());
    }
    // Custom OpenAI & OpenRouter can route any model name
    if norm_provider == "custom-openai" || norm_provider == "openrouter" {
        return Ok(());
    }

    if let Some(inferred) = infer_provider_from_model(trimmed) {
        if norm_provider == "builtin-ai" {
            return Err(format!(
                "Model '{}' belongs to {} and cannot be saved under Built-in Neural AI (Local).",
                trimmed,
                provider_display_name(inferred)
            ));
        }
        if inferred != norm_provider && inferred != "openrouter" {
            return Err(format!(
                "Model '{}' belongs to {}, not {}. Please select a compatible model.",
                trimmed,
                provider_display_name(inferred),
                provider_display_name(norm_provider)
            ));
        }
    }

    // Also block saving builtin local tags like "qwen3.5:4b" accidentally under cloud API providers
    if matches!(norm_provider, "openai" | "claude" | "gemini" | "groq") {
        let lower = trimmed.to_lowercase();
        if lower.starts_with("qwen3.5:") || lower.starts_with("gemma3:") {
            return Err(format!(
                "Local on-device model '{}' cannot be saved under {}.",
                trimmed,
                provider_display_name(norm_provider)
            ));
        }
    }

    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProviderStatus {
    pub provider: String,
    #[serde(rename = "providerName")]
    pub provider_name: String,
    #[serde(rename = "frontendProvider")]
    pub frontend_provider: String,
    pub model: String,
    pub endpoint: Option<String>,
    #[serde(rename = "has_key", alias = "hasKey")]
    pub has_key: bool,
    #[serde(rename = "masked_key", alias = "maskedKey")]
    pub masked_key: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct DefaultLlmStatus {
    pub provider: String,
    #[serde(rename = "providerName")]
    pub provider_name: String,
    #[serde(rename = "frontendProvider")]
    pub frontend_provider: String,
    pub model: String,
    #[serde(rename = "modelDisplayName")]
    pub model_display_name: String,
    pub kind: String,
    pub endpoint: Option<String>,
    #[serde(rename = "keyPresent", alias = "key_present")]
    pub key_present: bool,
    pub ready: bool,
    pub reason: Option<String>,
    #[serde(rename = "lastOk", default)]
    pub last_ok: Option<bool>,
    #[serde(rename = "lastCheckOk", default)]
    pub last_check_ok: Option<bool>,
    #[serde(rename = "lastError", default)]
    pub last_error: Option<String>,
    #[serde(rename = "lastCheckedAt", default)]
    pub last_checked_at: Option<String>,
    #[serde(rename = "repairedNotice", default)]
    pub repaired_notice: Option<String>,
}

pub fn provider_kind(norm_provider: &str) -> &'static str {
    match keychain::normalize_provider_name(norm_provider).as_str() {
        "builtin-ai" | "ollama" => "local",
        _ => "cloud",
    }
}

pub fn format_model_display_name(model: &str) -> String {
    let trimmed = model.trim();
    if trimmed.is_empty() {
        return "Not selected".to_string();
    }
    match trimmed {
        "qwen3.5:4b" => "Qwen 3.5 4B".to_string(),
        "gemma3:4b" => "Gemma 3 4B".to_string(),
        "gemini-2.5-flash" => "Gemini 2.5 Flash".to_string(),
        "gemini-2.5-flash-lite" => "Gemini 2.5 Flash-Lite".to_string(),
        "gemini-2.5-pro" => "Gemini 2.5 Pro".to_string(),
        "gpt-4o" => "GPT-4o".to_string(),
        "gpt-4o-mini" => "GPT-4o mini".to_string(),
        "claude-3-5-haiku-latest" => "Claude 3.5 Haiku".to_string(),
        "claude-3-7-sonnet-latest" => "Claude 3.7 Sonnet".to_string(),
        _ => trimmed.to_string(),
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SummaryError {
    pub code: String,
    pub message: String,
}

/// Strictly maps any summary or LLM error into a normalized { code, message } object.
/// Guaranteed to never produce an empty message or empty code.
pub fn map_summary_error(err_str: &str) -> SummaryError {
    let trimmed = err_str.trim();
    if trimmed.is_empty() {
        return SummaryError {
            code: "provider_error".to_string(),
            message: "An unknown error occurred during AI processing".to_string(),
        };
    }

    let lower = trimmed.to_lowercase();
    if lower.contains("invalid_api_key")
        || lower.contains("incorrect api key")
        || lower.contains("invalid api key")
        || lower.contains("api key not valid")
        || lower.contains("api_key_invalid")
        || lower.contains("unauthorized")
        || lower.contains("authentication")
        || lower.contains("no api key")
        || lower.contains("api key is required")
        || lower.contains("401")
        || lower.contains("403")
    {
        SummaryError {
            code: "invalid_key".to_string(),
            message: "Invalid API key or authentication failed. Please verify your API key in Settings > AI Model.".to_string(),
        }
    } else if lower.contains("quota")
        || lower.contains("rate limit")
        || lower.contains("too many requests")
        || lower.contains("insufficient_quota")
        || lower.contains("429")
        || lower.contains("resource has been exhausted")
    {
        SummaryError {
            code: "quota".to_string(),
            message: "API quota or rate limit exceeded. Please check your provider account or try again later.".to_string(),
        }
    } else if lower.contains("offline")
        || lower.contains("network")
        || lower.contains("connection refused")
        || lower.contains("dns")
        || lower.contains("cannot connect")
        || lower.contains("failed to connect")
        || lower.contains("no route to host")
        || lower.contains("connection reset")
        || lower.contains("error sending request")
    {
        SummaryError {
            code: "offline".to_string(),
            message: "Cannot connect to AI service. Please check your internet connection or server endpoint.".to_string(),
        }
    } else if lower.contains("timeout") || lower.contains("timed out") || lower.contains("deadline has elapsed") {
        SummaryError {
            code: "timeout".to_string(),
            message: "AI request timed out while waiting for a response from the model.".to_string(),
        }
    } else if lower.contains("model not loaded")
        || lower.contains("model not found")
        || lower.contains("model not installed")
        || lower.contains("failed to load model")
        || lower.contains("gguf")
        || lower.contains("cannot find model")
        || lower.contains("not installed")
    {
        SummaryError {
            code: "model_not_loaded".to_string(),
            message: "AI model could not be loaded or is not installed. Check Settings > AI Model.".to_string(),
        }
    } else if lower.contains("context_length_exceeded")
        || lower.contains("context length")
        || lower.contains("maximum context length")
        || lower.contains("token limit")
        || lower.contains("prompt too long")
        || lower.contains("context too long")
    {
        SummaryError {
            code: "context_too_long".to_string(),
            message: "The transcript is too long for this model's context window.".to_string(),
        }
    } else {
        let clean_msg = if trimmed.len() > 200 {
            let mut end = 197;
            while !trimmed.is_char_boundary(end) {
                end -= 1;
            }
            format!("{}...", &trimmed[..end])
        } else {
            trimmed.to_string()
        };
        SummaryError {
            code: "provider_error".to_string(),
            message: clean_msg,
        }
    }
}

/// Applies the strict masking rules:
/// - sk-1234567890abcdef -> sk-...cdef
/// - shorter keys / other prefixes -> "••••••••" + last 4 chars
/// - very short keys (<=4 chars) -> "••••••••"
/// - never empty if a key exists
pub fn mask_api_key(key: &str) -> String {
    let trimmed = key.trim();
    if trimmed.is_empty() {
        return String::new();
    }

    let lower = trimmed.to_lowercase();
    if lower.starts_with("sk-") && trimmed.len() > 7 {
        let last4 = &trimmed[trimmed.len() - 4..];
        format!("sk-...{}", last4)
    } else if trimmed.len() > 4 {
        let last4 = &trimmed[trimmed.len() - 4..];
        format!("••••••••{}", last4)
    } else {
        "••••••••".to_string()
    }
}

pub fn get_default_model_for_provider(provider: &str) -> &'static str {
    match keychain::normalize_provider_name(provider).as_str() {
        "openai" => "gpt-4o",
        "claude" => "claude-3-5-sonnet-20241022",
        "gemini" => "gemini-2.5-flash",
        "groq" => "llama-3.3-70b-versatile",
        "openrouter" => "anthropic/claude-3.5-sonnet",
        "ollama" => "llama3.2",
        "custom-openai" => "custom-model",
        "builtin-ai" => "qwen3.5:4b",
        _ => "gpt-4o",
    }
}

pub fn get_default_endpoint_for_provider(provider: &str) -> Option<&'static str> {
    match keychain::normalize_provider_name(provider).as_str() {
        "ollama" => Some("http://127.0.0.1:11434"),
        "custom-openai" => Some("http://localhost:8000/v1"),
        _ => None,
    }
}

fn get_legacy_db_column_name(norm_provider: &str) -> Option<&'static str> {
    match norm_provider {
        "openai" => Some("openaiApiKey"),
        "claude" => Some("anthropicApiKey"),
        "gemini" => Some("geminiApiKey"),
        "groq" => Some("groqApiKey"),
        "openrouter" => Some("openRouterApiKey"),
        "ollama" => Some("ollamaApiKey"),
        _ => None,
    }
}

/// Automatically migrates keys from old locations:
/// 1. Old Keychain account (<provider>) is migrated inside keychain::get_key().
/// 2. Old SQLite database columns (openaiApiKey, anthropicApiKey, etc.) are read once,
///    persisted to Keychain under "minomeet.provider.<name>", and wiped from SQLite.
pub async fn migrate_legacy_keys_if_needed(pool: &SqlitePool, norm_provider: &str) {
    if norm_provider == "builtin-ai" {
        return;
    }

    if keychain::get_key(norm_provider).is_some() {
        if let Some(col) = get_legacy_db_column_name(norm_provider) {
            let wipe_query = format!("UPDATE settings SET \"{}\" = NULL WHERE id = '1'", col);
            // col is returned only by get_legacy_db_column_name's static provider whitelist.
            let _ = sqlx::query(sqlx::AssertSqlSafe(wipe_query)).execute(pool).await;
        }
        return;
    }

    if let Some(col) = get_legacy_db_column_name(norm_provider) {
        let select_query = format!("SELECT \"{}\" FROM settings WHERE id = '1' LIMIT 1", col);
        // col is returned only by get_legacy_db_column_name's static provider whitelist.
        if let Ok(Some(legacy_key)) = sqlx::query_scalar::<_, Option<String>>(sqlx::AssertSqlSafe(select_query)).fetch_optional(pool).await {
            if let Some(key) = legacy_key {
                let trimmed = key.trim();
                if !trimmed.is_empty() && !trimmed.contains("...") && !trimmed.contains("••••") {
                    info!("Migrating legacy SQLite API key for '{}' into secure keychain", norm_provider);
                    let _ = keychain::set_key(norm_provider, trimmed);
                    let wipe_query = format!("UPDATE settings SET \"{}\" = NULL WHERE id = '1'", col);
                    // col remains the static whitelisted database identifier.
                    let _ = sqlx::query(sqlx::AssertSqlSafe(wipe_query)).execute(pool).await;
                }
            }
        }
    }
}

/// One-time repair on load:
/// If `settings.model` belongs to a known cloud provider (e.g. `gemini-2.5-flash`) while `settings.provider`
/// is `builtin-ai` (or mismatched) AND a key exists for that inferred provider, repair `settings.provider`.
pub async fn repair_provider_mismatch_if_needed(pool: &SqlitePool) -> Option<String> {
    let row: Option<(String, String)> = sqlx::query_as(
        "SELECT provider, model FROM settings WHERE id = '1' LIMIT 1",
    )
    .fetch_optional(pool)
    .await
    .ok()
    .flatten();

    let (raw_prov, raw_model) = row?;
    let norm_prov = keychain::normalize_provider_name(&raw_prov);
    let clean_model = raw_model.trim();

    let inferred = infer_provider_from_model(clean_model)?;
    if norm_prov == inferred {
        return None;
    }
    if norm_prov == "openrouter" || norm_prov == "custom-openai" {
        return None;
    }

    migrate_legacy_keys_if_needed(pool, inferred).await;
    let has_key = keychain::get_key(inferred)
        .map(|k| !k.trim().is_empty())
        .unwrap_or(false);

    if has_key {
        let _ = sqlx::query("UPDATE settings SET provider = ? WHERE id = '1'")
            .bind(inferred)
            .execute(pool)
            .await;

        let msg = format!(
            "Repaired AI configuration: switched default provider from {} to {} to match your saved key and model '{}'.",
            provider_display_name(&norm_prov),
            provider_display_name(inferred),
            clean_model
        );
        warn!("{}", msg);
        if let Ok(mut guard) = REPAIR_NOTICE_ONCE.write() {
            *guard = Some(msg.clone());
        }
        return Some(msg);
    }

    None
}

/// Helper to load the active API key directly from the unified keychain store (with legacy SQLite fallback).
pub async fn get_active_api_key(pool: &SqlitePool, norm_provider: &str) -> Option<String> {
    if norm_provider == "builtin-ai" {
        return None;
    }
    migrate_legacy_keys_if_needed(pool, norm_provider).await;
    keychain::get_key(norm_provider).filter(|k| !k.trim().is_empty())
}

/// Saves provider, model, endpoint to SQLite settings table, and API key to secure Keychain.
/// Validates that provider and model belong together (rejects incompatible states).
#[tauri::command]
pub async fn ai_provider_save<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    provider: String,
    model: String,
    endpoint: Option<String>,
    api_key: Option<String>,
) -> Result<ProviderStatus, String> {
    let norm = keychain::normalize_provider_name(&provider);
    let pool = state.db_manager.pool();
    let clean_model = if model.trim().is_empty() {
        get_default_model_for_provider(&norm).to_string()
    } else {
        model.trim().to_string()
    };

    // Enforce provider-model consistency
    validate_provider_model_match(&norm, &clean_model)?;

    let clean_endpoint = endpoint.as_deref().map(|s| s.trim()).filter(|s| !s.is_empty());

    info!(
        "ai_provider_save: provider='{}' (norm='{}'), model='{}', endpoint_set={}",
        provider,
        norm,
        clean_model,
        clean_endpoint.is_some()
    );

    // 1. Save provider, model, endpoint in SQLite settings table (id = '1')
    sqlx::query(
        r#"
        INSERT INTO settings (id, provider, model, whisperModel, ollamaEndpoint)
        VALUES ('1', $1, $2, 'large-v3', $3)
        ON CONFLICT(id) DO UPDATE SET
            provider = excluded.provider,
            model = excluded.model,
            ollamaEndpoint = excluded.ollamaEndpoint
        "#,
    )
    .bind(&norm)
    .bind(&clean_model)
    .bind(clean_endpoint)
    .execute(pool)
    .await
    .map_err(|e| {
        error!("ai_provider_save DB error: {}", e);
        e.to_string()
    })?;

    // 2. Handle API key persistence (guard against overwriting real key with masked placeholder)
    if let Some(key) = api_key {
        let trimmed = key.trim();
        if !trimmed.is_empty() && !trimmed.contains("...") && !trimmed.contains("••••") {
            keychain::set_key(&norm, trimmed).map_err(|e| {
                error!("ai_provider_save Keychain error: {}", e);
                e
            })?;
        }
    }

    // 3. Ensure any legacy plaintext column in SQLite is cleared for this provider
    if let Some(col) = get_legacy_db_column_name(&norm) {
        let wipe_query = format!("UPDATE settings SET \"{}\" = NULL WHERE id = '1'", col);
        // col is returned only by get_legacy_db_column_name's static provider whitelist.
        let _ = sqlx::query(sqlx::AssertSqlSafe(wipe_query)).execute(pool).await;
    }

    // 4. Clear stale health state, notify UI listeners, and run non-blocking post-save health check
    clear_cached_health_state();
    let _ = app.emit("ai-settings-changed", ());
    let app_clone = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Some(st) = app_clone.try_state::<AppState>() {
            let _ = run_ai_health_check_inner(&app_clone, st.db_manager.pool()).await;
            let _ = app_clone.emit("ai-settings-changed", ());
        }
    });

    // 5. Resolve current key status from Keychain
    let saved_key = keychain::get_key(&norm);
    let has_key = saved_key.is_some();
    let masked_key = saved_key.as_deref().map(mask_api_key);

    Ok(ProviderStatus {
        provider: norm.clone(),
        provider_name: provider_display_name(&norm).to_string(),
        frontend_provider: frontend_provider_id(&norm).to_string(),
        model: clean_model,
        endpoint: clean_endpoint.map(|s| s.to_string()),
        has_key,
        masked_key,
    })
}

/// Loads the configuration and masked status for a provider.
/// Never returns the plaintext key.
#[tauri::command]
pub async fn ai_provider_load_status<R: Runtime>(
    _app: AppHandle<R>,
    state: State<'_, AppState>,
    provider: String,
) -> Result<ProviderStatus, String> {
    let norm = keychain::normalize_provider_name(&provider);
    let pool = state.db_manager.pool();

    migrate_legacy_keys_if_needed(pool, &norm).await;

    let row: Option<(String, String, Option<String>)> = sqlx::query_as(
        "SELECT provider, model, ollamaEndpoint FROM settings WHERE id = '1' LIMIT 1",
    )
    .fetch_optional(pool)
    .await
    .map_err(|e| e.to_string())?;

    let (active_prov, active_model, active_endpoint) = match row {
        Some((p, m, ep)) => (keychain::normalize_provider_name(&p), m, ep),
        None => (
            norm.clone(),
            get_default_model_for_provider(&norm).to_string(),
            None,
        ),
    };

    let model = if active_prov == norm {
        if validate_provider_model_match(&norm, &active_model).is_ok() {
            active_model
        } else {
            get_default_model_for_provider(&norm).to_string()
        }
    } else {
        get_default_model_for_provider(&norm).to_string()
    };

    let endpoint = if active_prov == norm {
        active_endpoint.or_else(|| get_default_endpoint_for_provider(&norm).map(|s| s.to_string()))
    } else {
        get_default_endpoint_for_provider(&norm).map(|s| s.to_string())
    };

    let saved_key = keychain::get_key(&norm);
    let has_key = saved_key.is_some();
    let masked_key = saved_key.as_deref().map(mask_api_key);

    Ok(ProviderStatus {
        provider: norm.clone(),
        provider_name: provider_display_name(&norm).to_string(),
        frontend_provider: frontend_provider_id(&norm).to_string(),
        model,
        endpoint,
        has_key,
        masked_key,
    })
}

/// Wipes the provider's API key from Keychain and clears any residual SQLite column.
#[tauri::command]
pub async fn ai_provider_clear<R: Runtime>(
    _app: AppHandle<R>,
    state: State<'_, AppState>,
    provider: String,
) -> Result<(), String> {
    let norm = keychain::normalize_provider_name(&provider);
    let pool = state.db_manager.pool();

    info!("ai_provider_clear for provider '{}'", norm);

    let _ = keychain::delete_key(&norm);

    if let Some(col) = get_legacy_db_column_name(&norm) {
        let wipe_query = format!("UPDATE settings SET \"{}\" = NULL WHERE id = '1'", col);
        // col is returned only by get_legacy_db_column_name's static provider whitelist.
        let _ = sqlx::query(sqlx::AssertSqlSafe(wipe_query)).execute(pool).await;
    }

    clear_cached_health_state();
    let _ = _app.emit("ai-settings-changed", ());
    Ok(())
}

/// Tests AI connection directly. Uses saved Keychain key if api_key is None or empty.
#[tauri::command]
pub async fn ai_provider_test<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    provider: String,
    model: String,
    endpoint: Option<String>,
    api_key: Option<String>,
) -> Result<serde_json::Value, String> {
    let norm = keychain::normalize_provider_name(&provider);

    let effective_key = if let Some(k) = api_key.filter(|k| {
        let t = k.trim();
        !t.is_empty() && !t.contains("...") && !t.contains("••••")
    }) {
        Some(k)
    } else {
        keychain::get_key(&norm)
    };

    if norm != "builtin-ai" && norm != "ollama" && norm != "custom-openai" {
        let is_empty = match &effective_key {
            Some(k) => k.trim().is_empty(),
            None => true,
        };
        if is_empty {
            let msg = format!("API Key is required for {}. Please enter a valid key.", provider_display_name(&norm));
            set_cached_health_state(false, Some(msg.clone()));
            let _ = app.emit("ai-settings-changed", ());
            return Ok(serde_json::json!({
                "success": false,
                "status": "invalid",
                "latencyMs": 0,
                "message": msg
            }));
        }
    }

    let app_for_emit = app.clone();
    let res = crate::api::api::api_test_ai_connection(
        app,
        state,
        norm,
        model,
        effective_key,
        endpoint,
    )
    .await?;

    let ok = res.get("success").and_then(|v| v.as_bool()).unwrap_or(false);
    let msg = res.get("message").and_then(|v| v.as_str()).map(|s| s.to_string());
    set_cached_health_state(ok, if ok { None } else { msg });
    let _ = app_for_emit.emit("ai-settings-changed", ());

    Ok(res)
}

/// Helper to check if a built-in AI model exists on disk and is ready
pub async fn check_builtin_model_ready<R: Runtime>(app: &AppHandle<R>, model: &str) -> bool {
    if let Some(state) = app.try_state::<crate::summary::summary_engine::commands::ModelManagerState>() {
        let manager_lock = state.0.lock().await;
        if let Some(ref manager) = *manager_lock {
            return manager.is_model_ready(model, true).await;
        }
    }

    if let Ok(app_dir) = app.path().app_data_dir() {
        for dir in &[app_dir.join("models").join("summary"), app_dir.join("models")] {
            if dir.is_dir() {
                if let Ok(entries) = std::fs::read_dir(dir) {
                    for entry in entries.flatten() {
                        let path = entry.path();
                        if path.is_file() {
                            let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
                            if name.ends_with(".gguf") {
                                if let Ok(meta) = entry.metadata() {
                                    if meta.len() > 10_000_000 {
                                        return true;
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    false
}

/// Resolves DefaultLlmStatus purely from pool settings and explicit builtin readiness flag.
pub async fn get_default_llm_status_from_pool(
    pool: &SqlitePool,
    is_builtin_ready: bool,
) -> Result<DefaultLlmStatus, String> {
    let row: Option<(String, String, Option<String>)> = sqlx::query_as(
        "SELECT provider, model, ollamaEndpoint FROM settings WHERE id = '1' LIMIT 1",
    )
    .fetch_optional(pool)
    .await
    .map_err(|e| e.to_string())?;

    let (raw_provider, raw_model, endpoint) = match row {
        Some((p, m, ep)) if !p.trim().is_empty() => (p, m, ep),
        _ => ("builtin-ai".to_string(), "qwen3.5:4b".to_string(), None),
    };

    let norm = keychain::normalize_provider_name(&raw_provider);
    let model = if raw_model.trim().is_empty() {
        get_default_model_for_provider(&norm).to_string()
    } else {
        raw_model.trim().to_string()
    };

    let saved_key = if norm == "builtin-ai" {
        None
    } else {
        keychain::get_key(&norm)
    };
    let key_present = saved_key.is_some() && !saved_key.as_deref().unwrap_or("").trim().is_empty();

    let (mut ready, mut reason) = if norm == "builtin-ai" {
        if is_builtin_ready {
            (true, None)
        } else {
            (
                false,
                Some("Built-in model not installed".to_string()),
            )
        }
    } else if norm == "ollama" {
        (true, None)
    } else if norm == "custom-openai" {
        if endpoint.as_deref().unwrap_or("").trim().is_empty() {
            (false, Some("Endpoint URL not set".to_string()))
        } else {
            (true, None)
        }
    } else {
        if !key_present {
            (false, Some("No API key saved".to_string()))
        } else if model.is_empty() {
            (false, Some("Model not selected".to_string()))
        } else {
            (true, None)
        }
    };

    let mut health = get_cached_health_state();
    if norm == "builtin-ai"
        && is_builtin_ready
        && health.last_ok == Some(false)
        && health
            .last_error
            .as_deref()
            .map(|e| {
                let lower = e.to_ascii_lowercase();
                lower.contains("not installed") || lower.contains("missing")
            })
            .unwrap_or(false)
    {
        // Live disk check confirmed the model is now installed; heal the stale pre-download cache.
        health = set_cached_health_state(true, None);
    }

    if ready && health.last_ok == Some(false) {
        if let Some(ref herr) = health.last_error {
            if !herr.trim().is_empty() {
                ready = false;
                reason = Some(herr.clone());
            }
        }
    }

    let repaired_notice = REPAIR_NOTICE_ONCE
        .write()
        .ok()
        .and_then(|mut g| g.take());

    Ok(DefaultLlmStatus {
        provider: norm.clone(),
        provider_name: provider_display_name(&norm).to_string(),
        frontend_provider: frontend_provider_id(&norm).to_string(),
        model_display_name: format_model_display_name(&model),
        kind: provider_kind(&norm).to_string(),
        model,
        endpoint,
        key_present,
        ready,
        reason,
        last_ok: health.last_ok,
        last_check_ok: health.last_ok,
        last_error: health.last_error,
        last_checked_at: health.last_checked_at,
        repaired_notice,
    })
}

/// Resolves DefaultLlmStatus using AppHandle (running one-time repair if needed)
pub async fn get_default_llm_status<R: Runtime>(
    app: &AppHandle<R>,
    pool: &SqlitePool,
) -> Result<DefaultLlmStatus, String> {
    let _ = repair_provider_mismatch_if_needed(pool).await;

    let row: Option<(String, String)> = sqlx::query_as(
        "SELECT provider, model FROM settings WHERE id = '1' LIMIT 1",
    )
    .fetch_optional(pool)
    .await
    .unwrap_or(None);

    let (prov, model) = match row {
        Some((p, m)) => (p, m),
        None => ("builtin-ai".to_string(), "qwen3.5:4b".to_string()),
    };

    let norm = keychain::normalize_provider_name(&prov);
    let is_builtin_ready = if norm == "builtin-ai" {
        check_builtin_model_ready(app, &model).await
    } else {
        false
    };

    get_default_llm_status_from_pool(pool, is_builtin_ready).await
}

/// Performs a lightweight, non-blocking health check on the currently configured default LLM.
pub async fn run_ai_health_check_inner<R: Runtime>(
    app: &AppHandle<R>,
    pool: &SqlitePool,
) -> Result<AiHealthState, String> {
    let _ = repair_provider_mismatch_if_needed(pool).await;
    let status = get_default_llm_status(app, pool).await?;

    if status.provider == "builtin-ai" {
        let ready = check_builtin_model_ready(app, &status.model).await;
        let state = set_cached_health_state(
            ready,
            if ready { None } else { Some("Built-in model not installed".to_string()) },
        );
        let _ = app.emit("ai-health-updated", &state);
        return Ok(state);
    }

    if status.provider != "ollama" && status.provider != "custom-openai" && !status.key_present {
        let state = set_cached_health_state(false, Some("No API key saved".to_string()));
        let _ = app.emit("ai-health-updated", &state);
        return Ok(state);
    }

    let client = crate::utils::build_hardened_http_client(8, status.provider != "ollama" && status.provider != "custom-openai")
        .unwrap_or_default();

    let api_key = keychain::get_key(&status.provider).unwrap_or_default();
    let check_res: Result<(), String> = match status.provider.as_str() {
        "gemini" => {
            let url = "https://generativelanguage.googleapis.com/v1beta/models";
            match client
                .get(url)
                .header("x-goog-api-key", api_key.trim())
                .send()
                .await
            {
                Ok(r) if r.status().is_success() => Ok(()),
                Ok(r) => {
                    let code = r.status().as_u16();
                    let body = r.text().await.unwrap_or_default();
                    Err(map_summary_error(&format!("{} {}", code, body)).message)
                }
                Err(_) => Err(map_summary_error("Gemini connectivity check failed (network/TLS error)").message),
            }
        }
        "openai" => {
            match client
                .get("https://api.openai.com/v1/models")
                .bearer_auth(api_key.trim())
                .send()
                .await
            {
                Ok(r) if r.status().is_success() => Ok(()),
                Ok(r) => Err(map_summary_error(&format!("{} {}", r.status(), r.text().await.unwrap_or_default())).message),
                Err(e) => Err(map_summary_error(&e.to_string()).message),
            }
        }
        "claude" => {
            // Minimal Anthropic ping using tiny completion
            match LLMProvider::from_str("claude") {
                Ok(prov) => {
                    match generate_summary(
                        &client,
                        &prov,
                        &status.model,
                        &api_key,
                        "Ping",
                        "Reply OK",
                        None,
                        None,
                        Some(4),
                        Some(0.0),
                        None,
                        None,
                        None,
                    )
                    .await
                    {
                        Ok(_) => Ok(()),
                        Err(e) => Err(map_summary_error(&e).message),
                    }
                }
                Err(e) => Err(e),
            }
        }
        "groq" => {
            match client
                .get("https://api.groq.com/openai/v1/models")
                .bearer_auth(api_key.trim())
                .send()
                .await
            {
                Ok(r) if r.status().is_success() => Ok(()),
                Ok(r) => Err(map_summary_error(&format!("{} {}", r.status(), r.text().await.unwrap_or_default())).message),
                Err(e) => Err(map_summary_error(&e.to_string()).message),
            }
        }
        "openrouter" => {
            match client
                .get("https://openrouter.ai/api/v1/auth/key")
                .bearer_auth(api_key.trim())
                .send()
                .await
            {
                Ok(r) if r.status().is_success() => Ok(()),
                Ok(r) => Err(map_summary_error(&format!("{} {}", r.status(), r.text().await.unwrap_or_default())).message),
                Err(e) => Err(map_summary_error(&e.to_string()).message),
            }
        }
        "ollama" => {
            let ep = status
                .endpoint
                .as_deref()
                .unwrap_or("http://127.0.0.1:11434")
                .trim_end_matches('/');
            match client.get(format!("{}/api/tags", ep)).send().await {
                Ok(r) if r.status().is_success() => Ok(()),
                Ok(r) => Err(format!("Ollama returned status {}", r.status())),
                Err(e) => Err(map_summary_error(&e.to_string()).message),
            }
        }
        "custom-openai" => {
            let ep = status
                .endpoint
                .as_deref()
                .unwrap_or("http://localhost:8000/v1")
                .trim_end_matches('/');
            match client.get(format!("{}/models", ep)).send().await {
                Ok(r) if r.status().is_success() || r.status().as_u16() == 401 => Ok(()),
                Ok(r) => Err(format!("Endpoint returned status {}", r.status())),
                Err(e) => Err(map_summary_error(&e.to_string()).message),
            }
        }
        _ => Ok(()),
    };

    let state = match check_res {
        Ok(()) => set_cached_health_state(true, None),
        Err(msg) => set_cached_health_state(false, Some(msg)),
    };
    let _ = app.emit("ai-health-updated", &state);
    Ok(state)
}

/// Tauri command to get the global default LLM status across the app
#[tauri::command]
pub async fn api_get_default_llm<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
) -> Result<DefaultLlmStatus, String> {
    let pool = state.db_manager.pool();
    get_default_llm_status(&app, pool).await
}

/// Tauri command to update the global default LLM (persisting in SQLite & Keychain)
#[tauri::command]
pub async fn api_set_default_llm<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    provider: String,
    model: String,
    endpoint: Option<String>,
    api_key: Option<String>,
) -> Result<DefaultLlmStatus, String> {
    ai_provider_save(
        app.clone(),
        state.clone(),
        provider,
        model,
        endpoint,
        api_key,
    )
    .await?;

    let pool = state.db_manager.pool();
    get_default_llm_status(&app, pool).await
}

/// Tauri command to run a lightweight health check on the default AI configuration.
#[tauri::command]
pub async fn api_run_ai_health_check<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
) -> Result<AiHealthState, String> {
    run_ai_health_check_inner(&app, state.db_manager.pool()).await
}

/// Unified LLM query command for any frontend AI caller (uses default LLM + Keychain key securely).
#[tauri::command]
pub async fn api_query_default_llm<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    system_prompt: String,
    user_prompt: String,
    max_tokens: Option<u32>,
    temperature: Option<f32>,
) -> Result<serde_json::Value, String> {
    let pool = state.db_manager.pool();
    let status = get_default_llm_status(&app, pool).await?;
    if !status.ready {
        let reason = status.reason.unwrap_or_else(|| "AI model not ready".to_string());
        return Err(serde_json::to_string(&map_summary_error(&reason)).unwrap_or(reason));
    }

    let provider = LLMProvider::from_str(&status.provider)?;
    let api_key = keychain::get_key(&status.provider).unwrap_or_default();
    let app_data_dir = app.path().app_data_dir().ok();
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(|e| e.to_string())?;

    match generate_summary(
        &client,
        &provider,
        &status.model,
        &api_key,
        &system_prompt,
        &user_prompt,
        status.endpoint.as_deref(),
        status.endpoint.as_deref(),
        max_tokens.or(Some(2048)),
        temperature.or(Some(0.3)),
        None,
        app_data_dir.as_ref(),
        None,
    )
    .await
    {
        Ok(completion) => {
            set_cached_health_state(true, None);
            Ok(serde_json::json!({
                "content": completion.content,
                "provider": status.provider,
                "providerName": status.provider_name,
                "model": status.model
            }))
        }
        Err(err) => {
            let mapped = map_summary_error(&err);
            set_cached_health_state(false, Some(mapped.message.clone()));
            Err(serde_json::to_string(&mapped).unwrap_or(mapped.message))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::manager::DatabaseManager;
    use tauri::Manager;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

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

    async fn serve_provider_status(status: u16) -> (String, tokio::task::JoinHandle<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            let (mut stream, _) = listener.accept().await.unwrap();
            let mut request = Vec::new();
            let mut buffer = [0_u8; 1024];
            loop {
                let read = stream.read(&mut buffer).await.unwrap();
                if read == 0 {
                    break;
                }
                request.extend_from_slice(&buffer[..read]);
                if request.windows(4).any(|window| window == b"\r\n\r\n") {
                    break;
                }
            }
            let body = if status == 200 { "{}" } else { "unavailable" };
            let reason = if status == 200 { "OK" } else { "Unavailable" };
            let response = format!(
                "HTTP/1.1 {status} {reason}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            stream.write_all(response.as_bytes()).await.unwrap();
            String::from_utf8_lossy(&request).into_owned()
        });
        (format!("http://{address}"), server)
    }

    async fn set_default_provider(pool: &SqlitePool, provider: &str, endpoint: Option<&str>) {
        sqlx::query(
            "INSERT INTO settings (id, provider, model, whisperModel, ollamaEndpoint) VALUES ('1', ?, 'test-model', 'whisper-base', ?) ON CONFLICT(id) DO UPDATE SET provider = excluded.provider, model = excluded.model, ollamaEndpoint = excluded.ollamaEndpoint",
        )
        .bind(provider)
        .bind(endpoint)
        .execute(pool)
        .await
        .unwrap();
    }

    #[test]
    fn test_mask_api_key_openai_format() {
        assert_eq!(mask_api_key("sk-1234567890abcdef"), "sk-...cdef");
        assert_eq!(mask_api_key("sk-proj-abcde12345xyz9"), "sk-...xyz9");
    }

    #[test]
    fn test_mask_api_key_other_providers() {
        assert_eq!(mask_api_key("AIzaSyB1234567890"), "••••••••7890");
        assert_eq!(mask_api_key("gsk_12345678abcdef"), "••••••••cdef");
    }

    #[test]
    fn test_mask_api_key_short() {
        assert_eq!(mask_api_key("1234"), "••••••••");
        assert_eq!(mask_api_key("abc"), "••••••••");
        assert_eq!(mask_api_key(""), "");
        assert_eq!(mask_api_key("   "), "");
    }

    #[test]
    fn test_default_models() {
        assert_eq!(get_default_model_for_provider("openai"), "gpt-4o");
        assert_eq!(get_default_model_for_provider("Claude"), "claude-3-5-sonnet-20241022");
        assert_eq!(get_default_model_for_provider("google"), "gemini-2.5-flash");
        assert_eq!(get_default_model_for_provider("builtin"), "qwen3.5:4b");
    }

    #[test]
    fn test_provider_model_validation_blocks_mismatch() {
        assert!(validate_provider_model_match("builtin-ai", "gemini-2.5-flash").is_err());
        assert!(validate_provider_model_match("builtin-ai", "gpt-4o").is_err());
        assert!(validate_provider_model_match("gemini", "qwen3.5:4b").is_err());
        assert!(validate_provider_model_match("gemini", "gemini-2.5-flash").is_ok());
        assert!(validate_provider_model_match("openai", "gpt-4o").is_ok());
        assert!(validate_provider_model_match("builtin-ai", "qwen3.5:4b").is_ok());
    }

    #[test]
    fn test_default_llm_status_serialization() {
        let status = DefaultLlmStatus {
            provider: "openai".to_string(),
            provider_name: "OpenAI".to_string(),
            frontend_provider: "openai".to_string(),
            model: "gpt-4o-mini".to_string(),
            model_display_name: "GPT-4o mini".to_string(),
            kind: "cloud".to_string(),
            endpoint: None,
            key_present: true,
            ready: true,
            reason: None,
            last_ok: Some(true),
            last_check_ok: Some(true),
            last_error: None,
            last_checked_at: None,
            repaired_notice: None,
        };
        let json = serde_json::to_string(&status).unwrap();
        assert!(json.contains("\"keyPresent\":true") || json.contains("\"key_present\":true"));
        assert!(json.contains("\"providerName\":\"OpenAI\""));
        assert!(json.contains("\"ready\":true"));
    }

    #[test]
    fn test_map_summary_error_all_7_codes() {
        assert_eq!(map_summary_error("401 Unauthorized invalid_api_key").code, "invalid_key");
        assert_eq!(map_summary_error("Rate limit reached. Quota exceeded: 429").code, "quota");
        assert_eq!(map_summary_error("Network offline or connection refused").code, "offline");
        assert_eq!(map_summary_error("Request timed out after 120s").code, "timeout");
        assert_eq!(map_summary_error("Model not loaded: gguf file missing").code, "model_not_loaded");
        assert_eq!(map_summary_error("maximum context length exceeded").code, "context_too_long");
        assert_eq!(map_summary_error("Unknown downstream service internal error").code, "provider_error");
    }

    #[test]
    fn test_map_summary_error_empty_non_empty_guarantee() {
        let err1 = map_summary_error("");
        assert_eq!(err1.code, "provider_error");
        assert!(!err1.message.trim().is_empty());

        let err2 = map_summary_error("   ");
        assert_eq!(err2.code, "provider_error");
        assert!(!err2.message.trim().is_empty());
    }

    #[test]
    fn test_summary_error_camelcase_serialization() {
        let err = SummaryError {
            code: "invalid_key".to_string(),
            message: "Key is invalid".to_string(),
        };
        let json = serde_json::to_string(&err).unwrap();
        assert_eq!(json, r#"{"code":"invalid_key","message":"Key is invalid"}"#);
    }

    #[tokio::test]
    async fn test_get_default_llm_status_truthful_readiness() {
        let _health_state_guard = AI_HEALTH_TEST_LOCK.lock().await;
        clear_cached_health_state();
        let pool = sqlx::SqlitePool::connect("sqlite::memory:").await.unwrap();
        sqlx::query(
            "CREATE TABLE settings (
                id TEXT PRIMARY KEY,
                provider TEXT,
                model TEXT,
                whisperModel TEXT,
                ollamaEndpoint TEXT
            );",
        )
        .execute(&pool)
        .await
        .unwrap();

        sqlx::query("INSERT INTO settings (id, provider, model) VALUES ('1', 'builtin-ai', 'qwen3.5:4b')")
            .execute(&pool)
            .await
            .unwrap();
        let status = get_default_llm_status_from_pool(&pool, false).await.unwrap();
        assert!(!status.ready);
        assert_eq!(status.provider_name, "Built-in Neural AI (Local)");
        assert_eq!(status.reason, Some("Built-in model not installed".to_string()));

        let status_ready = get_default_llm_status_from_pool(&pool, true).await.unwrap();
        assert!(status_ready.ready);
        assert_eq!(status_ready.reason, None);

        sqlx::query("UPDATE settings SET provider = 'openai', model = 'gpt-4o' WHERE id = '1'")
            .execute(&pool)
            .await
            .unwrap();
        let status_api = get_default_llm_status_from_pool(&pool, false).await.unwrap();
        assert!(!status_api.ready);
        assert_eq!(status_api.provider_name, "OpenAI");
        assert_eq!(status_api.kind, "cloud");
        assert_eq!(status_api.model_display_name, "GPT-4o");
        assert_eq!(status_api.reason, Some("No API key saved".to_string()));

        for (prov, mod_id, exp_name, exp_kind) in [
            ("gemini", "gemini-2.5-flash", "Google Gemini", "cloud"),
            ("claude", "claude-3-5-haiku-latest", "Anthropic Claude", "cloud"),
            ("groq", "llama-3.1-8b-instant", "Groq", "cloud"),
            ("openrouter", "openai/gpt-4o", "OpenRouter", "cloud"),
            ("ollama", "llama3", "Ollama (Local)", "local"),
            ("custom-openai", "my-model", "Custom OpenAI-Compatible Server", "cloud"),
        ] {
            sqlx::query("UPDATE settings SET provider = ?, model = ? WHERE id = '1'")
                .bind(prov)
                .bind(mod_id)
                .execute(&pool)
                .await
                .unwrap();
            let st = get_default_llm_status_from_pool(&pool, false).await.unwrap();
            assert_eq!(st.provider_name, exp_name);
            assert_eq!(st.kind, exp_kind);
            let serialized = serde_json::to_string(&st).unwrap();
            assert!(!serialized.contains("AIza"));
            assert!(!serialized.contains("sk-"));
        }
    }

    #[tokio::test]
    async fn test_builtin_model_ready_clears_stale_not_installed_health_cache() {
        let _health_state_guard = AI_HEALTH_TEST_LOCK.lock().await;
        let pool = sqlx::SqlitePool::connect("sqlite::memory:").await.unwrap();
        sqlx::query(
            "CREATE TABLE settings (
                id TEXT PRIMARY KEY,
                provider TEXT,
                model TEXT,
                whisperModel TEXT,
                ollamaEndpoint TEXT
            );",
        )
        .execute(&pool)
        .await
        .unwrap();

        sqlx::query("INSERT INTO settings (id, provider, model) VALUES ('1', 'builtin-ai', 'qwen3.5:4b')")
            .execute(&pool)
            .await
            .unwrap();

        // Simulate startup/post-save health check running while model download was still in progress
        set_cached_health_state(false, Some("Built-in model not installed".to_string()));

        // Once disk check reports the model is ready, status must become ready and heal the stale cache
        let status = get_default_llm_status_from_pool(&pool, true).await.unwrap();
        assert!(status.ready);
        assert_eq!(status.reason, None);
        assert_eq!(status.last_ok, Some(true));
        assert_eq!(status.last_error, None);

        clear_cached_health_state();
    }

    #[test]
    fn test_provider_aliases_model_ownership_kinds_and_defaults() {
        let cases = [
            (
                "builtin",
                "Built-in Neural AI (Local)",
                "builtin-ai",
                "local",
            ),
            ("ollama", "Ollama (Local)", "ollama", "local"),
            ("openai", "OpenAI", "openai", "cloud"),
            ("anthropic", "Anthropic Claude", "anthropic", "cloud"),
            ("google", "Google Gemini", "google", "cloud"),
            ("groq", "Groq", "groq", "cloud"),
            ("openrouter", "OpenRouter", "openrouter", "cloud"),
            (
                "custom",
                "Custom OpenAI-Compatible Server",
                "custom",
                "cloud",
            ),
            ("unknown-provider", "AI Provider", "builtin-ai", "cloud"),
        ];
        for (provider, display, frontend, kind) in cases {
            assert_eq!(provider_display_name(provider), display, "{provider}");
            assert_eq!(frontend_provider_id(provider), frontend, "{provider}");
            assert_eq!(provider_kind(provider), kind, "{provider}");
        }

        for (model, provider) in [
            ("  gemini-2.5-flash  ", "gemini"),
            ("models/gemini-2.5-pro", "openrouter"),
            ("claude-3-5-haiku-latest", "claude"),
            ("gpt-4o", "openai"),
            ("gpt-3.5-turbo", "openai"),
            ("o1", "openai"),
            ("o1-preview", "openai"),
            ("o3", "openai"),
            ("o3-mini", "openai"),
            ("o4-mini", "openai"),
            ("anthropic/claude-3.5-sonnet", "openrouter"),
        ] {
            assert_eq!(infer_provider_from_model(model), Some(provider), "{model}");
        }
        assert_eq!(infer_provider_from_model(" "), None);
        assert_eq!(infer_provider_from_model("qwen3.5:4b"), None);

        assert!(validate_provider_model_match("openai", " ").is_ok());
        assert!(validate_provider_model_match("custom-openai", "any/model").is_ok());
        assert!(validate_provider_model_match("openrouter", "any/model").is_ok());
        assert!(validate_provider_model_match("openai", "google/gemini-2.5-flash").is_ok());
        assert!(validate_provider_model_match("openai", "gemini-2.5-flash").is_err());
        assert!(validate_provider_model_match("claude", "qwen3.5:4b").is_err());
        assert!(validate_provider_model_match("groq", "gemma3:4b").is_err());

        assert_eq!(
            get_default_endpoint_for_provider("ollama"),
            Some("http://127.0.0.1:11434")
        );
        assert_eq!(
            get_default_endpoint_for_provider("custom"),
            Some("http://localhost:8000/v1")
        );
        assert_eq!(get_default_endpoint_for_provider("openai"), None);
        assert_eq!(
            get_default_model_for_provider("groq"),
            "llama-3.3-70b-versatile"
        );
        assert_eq!(
            get_default_model_for_provider("openrouter"),
            "anthropic/claude-3.5-sonnet"
        );
        assert_eq!(get_default_model_for_provider("ollama"), "llama3.2");
        assert_eq!(get_default_model_for_provider("custom"), "custom-model");
        assert_eq!(get_default_model_for_provider("unknown"), "gpt-4o");
    }

    #[test]
    fn test_model_display_names_and_summary_error_synonyms_and_length_limit() {
        for (model, expected) in [
            ("", "Not selected"),
            ("  qwen3.5:4b  ", "Qwen 3.5 4B"),
            ("gemma3:4b", "Gemma 3 4B"),
            ("gemini-2.5-flash", "Gemini 2.5 Flash"),
            ("gemini-2.5-flash-lite", "Gemini 2.5 Flash-Lite"),
            ("gemini-2.5-pro", "Gemini 2.5 Pro"),
            ("gpt-4o", "GPT-4o"),
            ("gpt-4o-mini", "GPT-4o mini"),
            ("claude-3-5-haiku-latest", "Claude 3.5 Haiku"),
            ("claude-3-7-sonnet-latest", "Claude 3.7 Sonnet"),
            ("  provider/custom-model  ", "provider/custom-model"),
        ] {
            assert_eq!(format_model_display_name(model), expected, "{model}");
        }

        let categories = [
            ("incorrect api key", "invalid_key"),
            ("api key not valid", "invalid_key"),
            ("api_key_invalid", "invalid_key"),
            ("authentication failed", "invalid_key"),
            ("api key is required", "invalid_key"),
            ("insufficient_quota", "quota"),
            ("too many requests", "quota"),
            ("resource has been exhausted", "quota"),
            ("dns lookup failed", "offline"),
            ("cannot connect to host", "offline"),
            ("failed to connect", "offline"),
            ("no route to host", "offline"),
            ("connection reset", "offline"),
            ("error sending request", "offline"),
            ("deadline has elapsed", "timeout"),
            ("model not found", "model_not_loaded"),
            ("model not installed", "model_not_loaded"),
            ("failed to load model", "model_not_loaded"),
            ("cannot find model", "model_not_loaded"),
            ("token limit exceeded", "context_too_long"),
            ("prompt too long", "context_too_long"),
            ("context too long", "context_too_long"),
        ];
        for (message, expected_code) in categories {
            assert_eq!(map_summary_error(message).code, expected_code, "{message}");
        }
        let long = "x".repeat(250);
        let mapped = map_summary_error(&long);
        assert_eq!(mapped.code, "provider_error");
        assert_eq!(mapped.message.len(), 200);
        assert!(mapped.message.ends_with("..."));
    }

    #[test]
    fn long_unicode_provider_error_is_truncated_at_a_utf8_boundary() {
        let input = "é".repeat(120);
        let error = map_summary_error(&input);
        assert_eq!(error.code, "provider_error");
        assert!(error.message.ends_with("..."));
        assert!(error.message.is_char_boundary(error.message.len() - 3));
        assert!(error.message.len() <= 200);
    }

    #[tokio::test]
    async fn test_default_status_custom_endpoint_empty_values_and_health_override() {
        let _health_state_guard = AI_HEALTH_TEST_LOCK.lock().await;
        clear_cached_health_state();
        let pool = sqlx::SqlitePool::connect("sqlite::memory:").await.unwrap();
        sqlx::query(
            "CREATE TABLE settings (id TEXT PRIMARY KEY, provider TEXT, model TEXT, whisperModel TEXT, ollamaEndpoint TEXT)",
        )
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query("INSERT INTO settings (id, provider, model, ollamaEndpoint) VALUES ('1', 'custom-openai', 'custom-model', NULL)")
            .execute(&pool)
            .await
            .unwrap();

        let missing_endpoint = get_default_llm_status_from_pool(&pool, false)
            .await
            .unwrap();
        assert!(!missing_endpoint.ready);
        assert_eq!(
            missing_endpoint.reason.as_deref(),
            Some("Endpoint URL not set")
        );
        assert_eq!(missing_endpoint.frontend_provider, "custom");

        sqlx::query("UPDATE settings SET provider = '', model = '' WHERE id = '1'")
            .execute(&pool)
            .await
            .unwrap();
        let fallback = get_default_llm_status_from_pool(&pool, false)
            .await
            .unwrap();
        assert_eq!(fallback.provider, "builtin-ai");
        assert_eq!(fallback.model, "qwen3.5:4b");
        assert!(!fallback.ready);

        sqlx::query("UPDATE settings SET provider = 'ollama', model = '', ollamaEndpoint = 'http://127.0.0.1:11434' WHERE id = '1'")
            .execute(&pool)
            .await
            .unwrap();
        let mut ollama = get_default_llm_status_from_pool(&pool, false)
            .await
            .unwrap();
        assert_eq!(ollama.model, "llama3.2");
        assert_eq!(ollama.kind, "local");
        assert!(ollama.ready);

        set_cached_health_state(false, Some("Provider health check failed".into()));
        ollama = get_default_llm_status_from_pool(&pool, false)
            .await
            .unwrap();
        assert!(!ollama.ready);
        assert_eq!(
            ollama.reason.as_deref(),
            Some("Provider health check failed")
        );
        clear_cached_health_state();
    }

    #[tokio::test]
    async fn test_default_llm_commands_return_status_and_normalized_not_ready_error() {
        let _health_state_guard = AI_HEALTH_TEST_LOCK.lock().await;
        clear_cached_health_state();
        let dir = tempfile::tempdir().unwrap();
        let db = crate::database::manager::DatabaseManager::new(
            dir.path().join("app.sqlite").to_str().unwrap(),
            dir.path().join("legacy.db").to_str().unwrap(),
        )
        .await
        .unwrap();
        let pool = db.pool();
        sqlx::query("INSERT INTO settings (id, provider, model, whisperModel, ollamaEndpoint) VALUES ('1', 'custom-openai', 'custom-model', 'whisper-base', NULL)")
            .execute(pool)
            .await
            .unwrap();

        let app = tauri::test::mock_app();
        app.manage(AppState { db_manager: db });
        let app_state = app.state::<AppState>();
        let status = api_get_default_llm(app.handle().clone(), app_state.clone())
            .await
            .unwrap();
        assert!(!status.ready);
        assert_eq!(status.reason.as_deref(), Some("Endpoint URL not set"));

        let error = api_query_default_llm(
            app.handle().clone(),
            app_state,
            "system prompt".into(),
            "user prompt".into(),
            None,
            None,
        )
        .await
        .unwrap_err();
        let mapped: SummaryError = serde_json::from_str(&error).unwrap();
        assert_eq!(mapped.code, "provider_error");
        assert_eq!(mapped.message, "Endpoint URL not set");
        clear_cached_health_state();
    }

    #[tokio::test]
    async fn health_check_handles_local_providers_and_builtin_readiness() {
        let _health_state_guard = AI_HEALTH_TEST_LOCK.lock().await;
        clear_cached_health_state();
        let (_dir, app) = test_app().await;
        let pool = app.state::<AppState>().db_manager.pool().clone();

        let (ollama_endpoint, ollama_server) = serve_provider_status(200).await;
        set_default_provider(&pool, "ollama", Some(&format!("{ollama_endpoint}/"))).await;
        let healthy_ollama = run_ai_health_check_inner(app.handle(), &pool)
            .await
            .unwrap();
        assert_eq!(healthy_ollama.last_ok, Some(true));
        assert!(ollama_server
            .await
            .unwrap()
            .starts_with("GET /api/tags HTTP/1.1"));

        let (custom_endpoint, custom_server) = serve_provider_status(401).await;
        set_default_provider(
            &pool,
            "custom-openai",
            Some(&format!("{custom_endpoint}/v1/")),
        )
        .await;
        let healthy_custom = run_ai_health_check_inner(app.handle(), &pool)
            .await
            .unwrap();
        assert_eq!(healthy_custom.last_ok, Some(true));
        assert!(custom_server
            .await
            .unwrap()
            .starts_with("GET /v1/models HTTP/1.1"));

        let (failed_endpoint, failed_server) = serve_provider_status(503).await;
        set_default_provider(&pool, "ollama", Some(&failed_endpoint)).await;
        let failed_ollama = run_ai_health_check_inner(app.handle(), &pool)
            .await
            .unwrap();
        assert_eq!(failed_ollama.last_ok, Some(false));
        assert!(failed_ollama
            .last_error
            .as_deref()
            .is_some_and(|error| error.contains("Ollama returned status 503")));
        let _ = failed_server.await.unwrap();

        set_default_provider(&pool, "builtin-ai", None).await;
        let builtin_not_installed = run_ai_health_check_inner(app.handle(), &pool)
            .await
            .unwrap();
        assert_eq!(builtin_not_installed.last_ok, Some(false));
        assert_eq!(
            builtin_not_installed.last_error.as_deref(),
            Some("Built-in model not installed")
        );

        clear_cached_health_state();
    }

    #[tokio::test]
    async fn provider_commands_validate_and_persist_builtin_settings_without_keys() {
        let _health_state_guard = AI_HEALTH_TEST_LOCK.lock().await;
        clear_cached_health_state();
        let (_dir, app) = test_app().await;
        let app_state = app.state::<AppState>();

        let invalid = ai_provider_save(
            app.handle().clone(),
            app_state.clone(),
            "builtin-ai".into(),
            "gemini-2.5-flash".into(),
            None,
            None,
        )
        .await
        .unwrap_err();
        assert!(invalid.contains("belongs to Google Gemini"), "{invalid}");

        let saved = ai_provider_save(
            app.handle().clone(),
            app_state.clone(),
            "builtin-ai".into(),
            "   ".into(),
            None,
            Some("••••••••".into()),
        )
        .await
        .unwrap();
        assert_eq!(saved.provider, "builtin-ai");
        assert_eq!(saved.model, "qwen3.5:4b");
        assert!(!saved.has_key);
        assert_eq!(saved.masked_key, None);

        let loaded =
            ai_provider_load_status(app.handle().clone(), app_state.clone(), "builtin-ai".into())
                .await
                .unwrap();
        assert_eq!(loaded.model, "qwen3.5:4b");
        assert!(!loaded.has_key);
        assert_eq!(loaded.endpoint, None);

        ai_provider_clear(app.handle().clone(), app_state.clone(), "builtin-ai".into())
            .await
            .unwrap();
        let loaded_after_clear =
            ai_provider_load_status(app.handle().clone(), app_state, "builtin-ai".into())
                .await
                .unwrap();
        assert!(!loaded_after_clear.has_key);
        clear_cached_health_state();
    }

    #[tokio::test]
    async fn provider_test_rejects_missing_keys_and_default_command_returns_saved_status() {
        let _health_state_guard = AI_HEALTH_TEST_LOCK.lock().await;
        clear_cached_health_state();
        let (_dir, app) = test_app().await;
        let state = app.state::<AppState>();

        // Use an unrecognized provider so the test cannot read an existing
        // developer key or accidentally make an external network request.
        let test_result = ai_provider_test(
            app.handle().clone(),
            state.clone(),
            "coverage-provider-without-key".into(),
            "model".into(),
            None,
            None,
        )
        .await
        .unwrap();
        assert_eq!(test_result["success"], false);
        assert_eq!(test_result["status"], "invalid");
        assert_eq!(
            test_result["message"],
            "API Key is required for AI Provider. Please enter a valid key."
        );

        let builtin_result = ai_provider_test(
            app.handle().clone(),
            state.clone(),
            "builtin-ai".into(),
            "not-a-built-in-model".into(),
            None,
            None,
        )
        .await
        .unwrap();
        assert_eq!(builtin_result["success"], false);
        assert_eq!(builtin_result["status"], "invalid");
        assert!(builtin_result["message"]
            .as_str()
            .unwrap()
            .contains("not a recognized built-in neural model"));

        let status = api_set_default_llm(
            app.handle().clone(),
            state,
            "builtin-ai".into(),
            "".into(),
            None,
            None,
        )
        .await
        .unwrap();
        assert_eq!(status.provider, "builtin-ai");
        assert_eq!(status.model, "qwen3.5:4b");
        assert!(!status.ready);
        clear_cached_health_state();
    }

    #[tokio::test]
    async fn builtin_readiness_requires_a_present_nontrivial_gguf_file() {
        let (_dir, app) = test_app().await;
        assert!(!check_builtin_model_ready(app.handle(), "qwen3.5:4b").await);

        let app_data = app.path().app_data_dir().unwrap();
        let model_dir = app_data.join("models").join("summary");
        std::fs::create_dir_all(&model_dir).unwrap();
        let model_path = model_dir.join("qwen3.5-4b.gguf");
        let model = std::fs::File::create(model_path).unwrap();
        model.set_len(10_000_001).unwrap();

        assert!(check_builtin_model_ready(app.handle(), "qwen3.5:4b").await);
    }
}
