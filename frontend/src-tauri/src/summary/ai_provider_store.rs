use log::{error, info};
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use tauri::{AppHandle, Manager, Runtime, State};

use crate::state::AppState;
use crate::summary::keychain;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProviderStatus {
    pub provider: String,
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
    pub model: String,
    pub endpoint: Option<String>,
    #[serde(rename = "keyPresent", alias = "key_present")]
    pub key_present: bool,
    pub ready: bool,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SummaryError {
    pub code: String,
    pub message: String,
}

/// Strictly maps any summary or LLM error into a normalized { code, message } object.
/// Guaranteed to never produce an empty message or empty code.
/// Supported codes:
/// - "invalid_key"
/// - "quota"
/// - "offline"
/// - "timeout"
/// - "model_not_loaded"
/// - "context_too_long"
/// - "provider_error"
pub fn map_summary_error(err_str: &str) -> SummaryError {
    let trimmed = err_str.trim();
    if trimmed.is_empty() {
        return SummaryError {
            code: "provider_error".to_string(),
            message: "An unknown error occurred during summary generation".to_string(),
        };
    }

    let lower = trimmed.to_lowercase();
    if lower.contains("invalid_api_key")
        || lower.contains("incorrect api key")
        || lower.contains("invalid api key")
        || lower.contains("unauthorized")
        || lower.contains("authentication")
        || lower.contains("no api key")
        || lower.contains("api key is required")
        || lower.contains("401")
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
    {
        SummaryError {
            code: "offline".to_string(),
            message: "Cannot connect to AI service. Please check your internet connection or server endpoint.".to_string(),
        }
    } else if lower.contains("timeout") || lower.contains("timed out") || lower.contains("deadline has elapsed") {
        SummaryError {
            code: "timeout".to_string(),
            message: "Summary request timed out while waiting for a response from the AI model.".to_string(),
        }
    } else if lower.contains("model not loaded")
        || lower.contains("model not found")
        || lower.contains("model not installed")
        || lower.contains("failed to load model")
        || lower.contains("gguf")
        || lower.contains("cannot find model")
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
            format!("{}...", &trimmed[..197])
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
        "gemini" => "gemini-1.5-pro",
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

    // Check if new keychain location already has a key
    if keychain::get_key(norm_provider).is_some() {
        // If already in keychain, ensure SQLite column is cleaned up
        if let Some(col) = get_legacy_db_column_name(norm_provider) {
            let wipe_query = format!("UPDATE settings SET \"{}\" = NULL WHERE id = '1'", col);
            let _ = sqlx::query(&wipe_query).execute(pool).await;
        }
        return;
    }

    // If not in keychain, inspect SQLite settings column
    if let Some(col) = get_legacy_db_column_name(norm_provider) {
        let select_query = format!("SELECT \"{}\" FROM settings WHERE id = '1' LIMIT 1", col);
        if let Ok(Some(legacy_key)) = sqlx::query_scalar::<_, Option<String>>(&select_query).fetch_optional(pool).await {
            if let Some(key) = legacy_key {
                let trimmed = key.trim();
                if !trimmed.is_empty() {
                    info!("Migrating legacy SQLite API key for '{}' into secure keychain", norm_provider);
                    let _ = keychain::set_key(norm_provider, trimmed);
                    let wipe_query = format!("UPDATE settings SET \"{}\" = NULL WHERE id = '1'", col);
                    let _ = sqlx::query(&wipe_query).execute(pool).await;
                }
            }
        }
    }
}

/// Saves provider, model, endpoint to SQLite settings table, and API key to secure Keychain.
/// Returns the masked ProviderStatus.
#[tauri::command]
pub async fn ai_provider_save<R: Runtime>(
    _app: AppHandle<R>,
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
        let _ = sqlx::query(&wipe_query).execute(pool).await;
    }

    // 4. Resolve current key status from Keychain
    let saved_key = keychain::get_key(&norm);
    let has_key = saved_key.is_some();
    let masked_key = saved_key.as_deref().map(mask_api_key);

    Ok(ProviderStatus {
        provider: norm,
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

    // 1. Run legacy migration if needed
    migrate_legacy_keys_if_needed(pool, &norm).await;

    // 2. Query current SQLite settings
    let row: Option<(String, String, Option<String>)> = sqlx::query_as(
        "SELECT provider, model, ollamaEndpoint FROM settings WHERE id = '1' LIMIT 1"
    )
    .fetch_optional(pool)
    .await
    .map_err(|e| e.to_string())?;

    let (active_prov, active_model, active_endpoint) = match row {
        Some((p, m, ep)) => (p, m, ep),
        None => (norm.clone(), get_default_model_for_provider(&norm).to_string(), None),
    };

    let model = if active_prov == norm {
        active_model
    } else {
        get_default_model_for_provider(&norm).to_string()
    };

    let endpoint = if active_prov == norm {
        active_endpoint.or_else(|| get_default_endpoint_for_provider(&norm).map(|s| s.to_string()))
    } else {
        get_default_endpoint_for_provider(&norm).map(|s| s.to_string())
    };

    // 3. Retrieve key securely from Keychain
    let saved_key = keychain::get_key(&norm);
    let has_key = saved_key.is_some();
    let masked_key = saved_key.as_deref().map(mask_api_key);

    Ok(ProviderStatus {
        provider: norm,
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

    // 1. Remove from Keychain
    let _ = keychain::delete_key(&norm);

    // 2. Clear any legacy column in SQLite
    if let Some(col) = get_legacy_db_column_name(&norm) {
        let wipe_query = format!("UPDATE settings SET \"{}\" = NULL WHERE id = '1'", col);
        let _ = sqlx::query(&wipe_query).execute(pool).await;
    }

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

    // Determine the key to use: passed in, or read securely from keychain
    let effective_key = if let Some(k) = api_key.filter(|k| !k.trim().is_empty()) {
        Some(k)
    } else {
        keychain::get_key(&norm)
    };

    // Validate key presence if provider requires one
    if norm != "builtin-ai" && norm != "custom-openai" {
        let is_empty = match &effective_key {
            Some(k) => k.trim().is_empty(),
            None => true,
        };
        if is_empty {
            return Ok(serde_json::json!({
                "success": false,
                "status": "invalid",
                "latencyMs": 0,
                "message": format!("API Key is required for {}. Please enter a valid key.", provider)
            }));
        }
    }

    // Call unified tester
    crate::api::api::api_test_ai_connection(
        app,
        state,
        norm,
        model,
        effective_key,
        endpoint,
    )
    .await
}

/// Helper to check if a built-in AI model exists on disk and is ready
pub async fn check_builtin_model_ready<R: Runtime>(app: &AppHandle<R>, model: &str) -> bool {
    // 1. Try from ModelManagerState if registered
    if let Some(state) = app.try_state::<crate::summary::summary_engine::commands::ModelManagerState>() {
        let manager_lock = state.0.lock().await;
        if let Some(ref manager) = *manager_lock {
            return manager.is_model_ready(model, true).await;
        }
    }

    // 2. Direct filesystem fallback check in app data dir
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

/// Resolves DefaultLlmStatus purely from pool settings and explicit builtin readiness flag
pub async fn get_default_llm_status_from_pool(
    pool: &SqlitePool,
    is_builtin_ready: bool,
) -> Result<DefaultLlmStatus, String> {
    // Query current SQLite settings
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

    let saved_key = keychain::get_key(&norm);
    let key_present = saved_key.is_some() && !saved_key.as_deref().unwrap_or("").trim().is_empty();

    let (ready, reason) = if norm == "builtin-ai" {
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
            (
                false,
                Some("Endpoint URL not set".to_string()),
            )
        } else {
            (true, None)
        }
    } else {
        // Cloud API providers (openai, claude, gemini, groq, openrouter)
        if !key_present {
            (false, Some("No API key saved".to_string()))
        } else if model.is_empty() {
            (false, Some("Model not selected".to_string()))
        } else {
            (true, None)
        }
    };

    Ok(DefaultLlmStatus {
        provider: norm,
        model,
        endpoint,
        key_present,
        ready,
        reason,
    })
}

/// Resolves DefaultLlmStatus using AppHandle to check builtin model disk readiness
pub async fn get_default_llm_status<R: Runtime>(
    app: &AppHandle<R>,
    pool: &SqlitePool,
) -> Result<DefaultLlmStatus, String> {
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

#[cfg(test)]
mod tests {
    use super::*;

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
        assert_eq!(get_default_model_for_provider("google"), "gemini-1.5-pro");
        assert_eq!(get_default_model_for_provider("builtin"), "qwen3.5:4b");
    }

    #[test]
    fn test_default_llm_status_serialization() {
        let status = DefaultLlmStatus {
            provider: "openai".to_string(),
            model: "gpt-4o-mini".to_string(),
            endpoint: None,
            key_present: true,
            ready: true,
            reason: None,
        };
        let json = serde_json::to_string(&status).unwrap();
        assert!(json.contains("\"keyPresent\":true") || json.contains("\"key_present\":true"));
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
        let pool = sqlx::SqlitePool::connect("sqlite::memory:").await.unwrap();
        sqlx::query(
            "CREATE TABLE settings (
                id TEXT PRIMARY KEY,
                provider TEXT,
                model TEXT,
                whisperModel TEXT,
                ollamaEndpoint TEXT
            );"
        ).execute(&pool).await.unwrap();

        // 1. Built-in AI without downloaded model on disk -> ready = false, reason = "Built-in model not installed"
        sqlx::query("INSERT INTO settings (id, provider, model) VALUES ('1', 'builtin-ai', 'qwen3.5:4b')")
            .execute(&pool).await.unwrap();
        let status = get_default_llm_status_from_pool(&pool, false).await.unwrap();
        assert_eq!(status.ready, false);
        assert_eq!(status.reason, Some("Built-in model not installed".to_string()));

        // 2. Built-in AI with ready model on disk -> ready = true, reason = None
        let status_ready = get_default_llm_status_from_pool(&pool, true).await.unwrap();
        assert_eq!(status_ready.ready, true);
        assert_eq!(status_ready.reason, None);

        // 3. Cloud API without key in keychain -> ready = false, reason = "No API key saved"
        sqlx::query("UPDATE settings SET provider = 'openai', model = 'gpt-4o' WHERE id = '1'")
            .execute(&pool).await.unwrap();
        let status_api = get_default_llm_status_from_pool(&pool, false).await.unwrap();
        assert_eq!(status_api.ready, false);
        assert_eq!(status_api.reason, Some("No API key saved".to_string()));
    }
}
