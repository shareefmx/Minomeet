// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use log::{info, warn};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager, State};

use super::google;
use super::microsoft;
use super::models::{CalendarAccount, CalendarEvent, CalendarProvidersConfig, CalendarSignInResult, RefreshError};
use super::oauth;
use super::token_store;
use super::CalendarState;
use crate::state::AppState;

pub const PROACTIVE_REFRESH_THRESHOLD_SECS: i64 = 300; // 5 minutes

pub async fn update_account_status(
    pool: &sqlx::SqlitePool,
    account_id: &str,
    status: &str,
    reason: Option<&str>,
) -> Result<(), String> {
    sqlx::query("UPDATE calendar_accounts SET status = ?, status_reason = ? WHERE id = ?")
        .bind(status)
        .bind(reason)
        .bind(account_id)
        .execute(pool)
        .await
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub async fn get_valid_access_token(
    account: &CalendarAccount,
    app: &AppHandle,
    state: &CalendarState,
) -> Result<String, String> {
    let now = chrono::Utc::now().timestamp();
    let tokens = match token_store::get_tokens_result(&account.provider, &account.id) {
        Ok(Some(t)) => t,
        Ok(None) => {
            let app_state = app.state::<AppState>();
            let _ = update_account_status(
                app_state.db_manager.pool(),
                &account.id,
                "reconnect_needed",
                Some("No saved sign-in found. Reconnection required."),
            ).await;
            return Err("No saved sign-in found. Reconnection required.".to_string());
        }
        Err(token_store::TokenStoreError::AccessDenied(_)) => {
            let app_state = app.state::<AppState>();
            let _ = update_account_status(
                app_state.db_manager.pool(),
                &account.id,
                "keychain_locked",
                Some("Keychain locked or access denied"),
            ).await;
            return Err("Keychain access denied or locked".to_string());
        }
        Err(e) => {
            // A missing or unreadable token store must NOT mark accounts expired silently!
            warn!("Token store read error for account {}: {}", account.id, e);
            let app_state = app.state::<AppState>();
            let _ = update_account_status(
                app_state.db_manager.pool(),
                &account.id,
                "store_error",
                Some("Could not read saved sign-in"),
            ).await;
            return Err("Could not read saved sign-in".to_string());
        }
    };

    if tokens.expires_at - now > PROACTIVE_REFRESH_THRESHOLD_SECS {
        return Ok(tokens.access_token);
    }

    let account_lock = {
        let entry = state
            .refresh_locks
            .entry(account.id.clone())
            .or_insert_with(|| Arc::new(tokio::sync::Mutex::new(())));
        entry.clone()
    };

    let _guard = account_lock.lock().await;

    let current_tokens = match token_store::get_tokens_result(&account.provider, &account.id) {
        Ok(Some(t)) => t,
        Ok(None) => {
            let app_state = app.state::<AppState>();
            let _ = update_account_status(
                app_state.db_manager.pool(),
                &account.id,
                "reconnect_needed",
                Some("No saved sign-in found. Reconnection required."),
            ).await;
            return Err("No saved sign-in found.".to_string());
        }
        Err(token_store::TokenStoreError::AccessDenied(_)) => {
            let app_state = app.state::<AppState>();
            let _ = update_account_status(
                app_state.db_manager.pool(),
                &account.id,
                "keychain_locked",
                Some("Keychain locked or access denied"),
            ).await;
            return Err("Keychain access denied or locked".to_string());
        }
        Err(_) => {
            let app_state = app.state::<AppState>();
            let _ = update_account_status(
                app_state.db_manager.pool(),
                &account.id,
                "store_error",
                Some("Could not read saved sign-in"),
            ).await;
            return Err("Could not read saved sign-in".to_string());
        }
    };

    if current_tokens.expires_at - chrono::Utc::now().timestamp() > PROACTIVE_REFRESH_THRESHOLD_SECS {
        return Ok(current_tokens.access_token);
    }

    let refresh_token = match current_tokens.refresh_token {
        Some(rt) if !rt.trim().is_empty() => rt,
        _ => {
            let app_state = app.state::<AppState>();
            let _ = update_account_status(
                app_state.db_manager.pool(),
                &account.id,
                "reconnect_needed",
                Some("No refresh token available. Reconnection required."),
            ).await;
            return Err("No refresh token available. Reconnection required.".to_string());
        }
    };

    let refreshed = match account.provider.as_str() {
        "google" => google::refresh_access_token(&state.client, &refresh_token).await,
        "microsoft" => microsoft::refresh_access_token(&state.client, &refresh_token).await,
        other => Err(RefreshError::InvalidClient(format!("Unsupported provider: {}", other))),
    };

    match refreshed {
        Ok(new_tokens) => {
            let access_tok = new_tokens.access_token.clone();
            if let Err(e) = token_store::save_tokens(&account.provider, &account.id, &new_tokens) {
                warn!("Failed to save refreshed tokens in store: {}", e);
            }
            let app_state = app.state::<AppState>();
            let _ = update_account_status(app_state.db_manager.pool(), &account.id, "active", None).await;
            Ok(access_tok)
        }
        Err(RefreshError::InvalidGrant { reason_display, .. }) => {
            // ONLY OAuth error invalid_grant (or invalid_client) may set reconnect_needed!
            let app_state = app.state::<AppState>();
            let _ = update_account_status(
                app_state.db_manager.pool(),
                &account.id,
                "reconnect_needed",
                Some(&reason_display),
            ).await;
            Err(reason_display)
        }
        Err(RefreshError::InvalidClient(msg)) => {
            let app_state = app.state::<AppState>();
            let _ = update_account_status(
                app_state.db_manager.pool(),
                &account.id,
                "reconnect_needed",
                Some(&format!("Invalid client: {}", msg)),
            ).await;
            Err(msg)
        }
        Err(RefreshError::Transient(msg)) => {
            // Network errors, timeouts, 5xx, 429 must KEEP the account active!
            warn!("Transient refresh error for {}: {}. Keeping account active and using cached data.", account.email, msg);
            Err(format!("Token refresh transient error: {}", msg))
        }
    }
}

#[tauri::command]
pub async fn calendar_get_providers_config() -> Result<CalendarProvidersConfig, String> {
    Ok(CalendarProvidersConfig {
        google_configured: google::is_configured(),
        microsoft_configured: microsoft::is_configured(),
        google_client_id: google::get_client_id(),
        microsoft_client_id: microsoft::get_client_id(),
    })
}

#[tauri::command]
pub async fn calendar_start_sign_in(
    provider: String,
    app: AppHandle,
    state: State<'_, CalendarState>,
) -> Result<CalendarSignInResult, String> {
    let prov = provider.to_lowercase();
    match prov.as_str() {
        "google" => {
            if !google::is_configured() {
                return Err(google::missing_oauth_config_error(
                    "Google",
                    "Set MINOMEET_GOOGLE_CLIENT_ID.",
                ));
            }
        }
        "microsoft" => {
            if !microsoft::is_configured() {
                return Err(google::missing_oauth_config_error(
                    "Microsoft",
                    "Set MINOMEET_MICROSOFT_CLIENT_ID.",
                ));
            }
        }
        _ => return Err(format!("Unsupported provider: {}", provider)),
    }

    let pkce = oauth::generate_pkce();
    let oauth_state = oauth::generate_state();

    let (cancel_tx, cancel_rx) = tokio::sync::oneshot::channel();
    {
        let mut active = state.active_signin.lock().await;
        *active = Some(cancel_tx);
    }

    let (port, join_handle) = match oauth::start_oauth_listener(oauth_state.clone(), cancel_rx, &prov).await {
        Ok(res) => res,
        Err(e) => {
            let mut active = state.active_signin.lock().await;
            *active = None;
            return Err(e);
        }
    };

    let redirect_uri = match prov.as_str() {
        "microsoft" => microsoft::build_redirect_uri(port),
        _ => google::build_redirect_uri(port),
    };
    log::info!("Starting calendar sign-in for provider '{}' with redirect_uri: {}", prov, redirect_uri);

    let auth_url = match prov.as_str() {
        "google" => google::build_auth_url(&redirect_uri, &oauth_state, &pkce),
        "microsoft" => microsoft::build_auth_url(&redirect_uri, &oauth_state, &pkce),
        _ => unreachable!(),
    };

    let auth_url = match auth_url {
        Ok(u) => u,
        Err(e) => {
            let mut active = state.active_signin.lock().await;
            *active = None;
            return Err(e);
        }
    };

    if !auth_url.starts_with("https://") {
        let mut active = state.active_signin.lock().await;
        *active = None;
        return Err("Auth URL must use https".to_string());
    }

    if let Err(e) = open::that(&auth_url) {
        let mut active = state.active_signin.lock().await;
        *active = None;
        return Err(format!("Failed to open system browser: {}", e));
    }

    let code_res = join_handle.await.map_err(|e| format!("Join error: {}", e))?;
    {
        let mut active = state.active_signin.lock().await;
        *active = None;
    }

    let code = match code_res {
        Ok(c) => c,
        Err(err) => {
            log::warn!("OAuth authorization error for {}: {}. redirect_uri used: {}", prov, err, redirect_uri);
            eprintln!("[OAuth Error] provider: {}, error: {}, redirect_uri: {}", prov, err, redirect_uri);
            let res = CalendarSignInResult {
                provider: prov.clone(),
                ok: false,
                account: None,
                error: Some(err),
            };
            let _ = app.emit("calendar-sign-in-result", &res);
            return Ok(res);
        }
    };

    let exchange_result = match prov.as_str() {
        "google" => google::exchange_code_for_tokens(&state.client, &code, &pkce.code_verifier, &redirect_uri).await,
        "microsoft" => microsoft::exchange_code_for_tokens(&state.client, &code, &pkce.code_verifier, &redirect_uri).await,
        _ => unreachable!(),
    };

    let (tokens, account) = match exchange_result {
        Ok(pair) => pair,
        Err(err) => {
            log::warn!("Token exchange error for {}: {}. redirect_uri used: {}", prov, err, redirect_uri);
            eprintln!("[Token Exchange Error] provider: {}, error: {}, redirect_uri: {}", prov, err, redirect_uri);
            let res = CalendarSignInResult {
                provider: prov.clone(),
                ok: false,
                account: None,
                error: Some(err),
            };
            let _ = app.emit("calendar-sign-in-result", &res);
            return Ok(res);
        }
    };

    if let Err(e) = token_store::save_tokens(&account.provider, &account.id, &tokens) {
        let res = CalendarSignInResult {
            provider: prov.clone(),
            ok: false,
            account: None,
            error: Some(format!("Failed to save credentials: {}", e)),
        };
        let _ = app.emit("calendar-sign-in-result", &res);
        return Ok(res);
    }

    let app_state = app.state::<AppState>();
    let pool = app_state.db_manager.pool();

    // Clean up any other account for the SAME provider (since we enforce max 1 account per provider)
    let old_accounts = sqlx::query_as::<_, CalendarAccount>(
        "SELECT id, provider, email, display_name, color, connected_at, last_sync_at, status, status_reason FROM calendar_accounts WHERE provider = ? AND id != ?",
    )
    .bind(&account.provider)
    .bind(&account.id)
    .fetch_all(pool)
    .await
    .unwrap_or_default();

    for old in old_accounts {
        let _ = token_store::delete_tokens(&old.provider, &old.id);
        let _ = sqlx::query("DELETE FROM calendar_events_cache WHERE account_id = ?").bind(&old.id).execute(pool).await;
        let _ = sqlx::query("DELETE FROM calendar_accounts WHERE id = ?").bind(&old.id).execute(pool).await;
    }

    if let Err(e) = sqlx::query(
        r#"
        INSERT INTO calendar_accounts (id, provider, email, display_name, color, connected_at, status, status_reason)
        VALUES (?, ?, ?, ?, ?, ?, 'active', NULL)
        ON CONFLICT(id) DO UPDATE SET
            email = excluded.email,
            display_name = excluded.display_name,
            status = 'active',
            status_reason = NULL,
            connected_at = excluded.connected_at
        "#,
    )
    .bind(&account.id)
    .bind(&account.provider)
    .bind(&account.email)
    .bind(&account.display_name)
    .bind(&account.color)
    .bind(&account.connected_at)
    .execute(pool)
    .await
    {
        let res = CalendarSignInResult {
            provider: prov.clone(),
            ok: false,
            account: None,
            error: Some(format!("Failed to store account record: {}", e)),
        };
        let _ = app.emit("calendar-sign-in-result", &res);
        return Ok(res);
    }

    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }

    info!("Successfully signed in calendar account: {} ({})", account.email, account.provider);
    let res = CalendarSignInResult {
        provider: prov,
        ok: true,
        account: Some(account),
        error: None,
    };
    let _ = app.emit("calendar-sign-in-result", &res);
    Ok(res)
}

#[tauri::command]
pub async fn calendar_cancel_sign_in(state: State<'_, CalendarState>) -> Result<bool, String> {
    let mut active = state.active_signin.lock().await;
    if let Some(tx) = active.take() {
        let _ = tx.send(());
        info!("Active calendar sign-in listener cancelled");
        Ok(true)
    } else {
        Ok(false)
    }
}

#[tauri::command]
pub async fn calendar_list_accounts(app: AppHandle) -> Result<Vec<CalendarAccount>, String> {
    let app_state = app.state::<AppState>();
    let pool = app_state.db_manager.pool();
    let mut accounts = sqlx::query_as::<_, CalendarAccount>(
        "SELECT id, provider, email, display_name, color, connected_at, last_sync_at, status, status_reason FROM calendar_accounts ORDER BY connected_at ASC",
    )
    .fetch_all(pool)
    .await
    .map_err(|e| format!("Failed to list calendar accounts: {}", e))?;

    for acc in accounts.iter_mut() {
        match token_store::get_tokens_result(&acc.provider, &acc.id) {
            Ok(Some(_)) => {
                if acc.status == "store_error"
                    || acc.status == "keychain_locked"
                    || (acc.status == "reconnect_needed"
                        && acc
                            .status_reason
                            .as_deref()
                            .map_or(false, |r| r.contains("saved sign-in") || r.contains("Account tokens missing")))
                {
                    acc.status = "active".to_string();
                    acc.status_reason = None;
                    let _ = update_account_status(pool, &acc.id, "active", None).await;
                }
            }
            Ok(None) => {
                if acc.status == "active" {
                    acc.status = "reconnect_needed".to_string();
                    acc.status_reason = Some("No saved sign-in found. Reconnection required.".to_string());
                    let _ = update_account_status(pool, &acc.id, "reconnect_needed", acc.status_reason.as_deref()).await;
                }
            }
            Err(token_store::TokenStoreError::AccessDenied(_)) => {
                acc.status = "keychain_locked".to_string();
                acc.status_reason = Some("Keychain locked or access denied".to_string());
                let _ = update_account_status(pool, &acc.id, "keychain_locked", acc.status_reason.as_deref()).await;
            }
            Err(_) => {
                // A missing or unreadable token store must NOT mark accounts expired silently!
                acc.status = "store_error".to_string();
                acc.status_reason = Some("Could not read saved sign-in".to_string());
                let _ = update_account_status(pool, &acc.id, "store_error", acc.status_reason.as_deref()).await;
            }
        }
    }

    Ok(accounts)
}

#[tauri::command]
pub async fn calendar_retry_keychain_access(
    provider: String,
    account_id: String,
    app: AppHandle,
) -> Result<CalendarAccount, String> {
    let app_state = app.state::<AppState>();
    let pool = app_state.db_manager.pool();

    let (new_status, reason) = match token_store::get_tokens_result(&provider, &account_id) {
        Ok(Some(_)) => ("active", None),
        Ok(None) => ("reconnect_needed", Some("No saved sign-in found. Reconnection required.")),
        Err(token_store::TokenStoreError::AccessDenied(_)) => ("keychain_locked", Some("Keychain locked or access denied")),
        Err(_) => ("store_error", Some("Could not read saved sign-in")),
    };

    let _ = update_account_status(pool, &account_id, new_status, reason).await;

    let account = sqlx::query_as::<_, CalendarAccount>(
        "SELECT id, provider, email, display_name, color, connected_at, last_sync_at, status, status_reason FROM calendar_accounts WHERE id = ?",
    )
    .bind(&account_id)
    .fetch_one(pool)
    .await
    .map_err(|e| format!("Failed to load updated account: {}", e))?;

    Ok(account)
}

#[tauri::command]
pub async fn calendar_get_use_keychain() -> Result<bool, String> {
    Ok(token_store::is_use_system_keychain())
}

#[tauri::command]
pub async fn calendar_set_use_keychain(enabled: bool) -> Result<bool, String> {
    token_store::set_use_system_keychain(enabled);
    Ok(enabled)
}

#[tauri::command]
pub async fn calendar_sign_out(
    account_id: String,
    app: AppHandle,
    state: State<'_, CalendarState>,
) -> Result<bool, String> {
    let app_state = app.state::<AppState>();
    let pool = app_state.db_manager.pool();

    let account = sqlx::query_as::<_, CalendarAccount>(
        "SELECT id, provider, email, display_name, color, connected_at, last_sync_at, status, status_reason FROM calendar_accounts WHERE id = ?",
    )
    .bind(&account_id)
    .fetch_optional(pool)
    .await
    .map_err(|e| e.to_string())?;

    if let Some(acc) = account {
        if acc.provider == "google" {
            if let Some(tokens) = token_store::get_tokens(&acc.provider, &acc.id) {
                google::revoke_tokens(&state.client, &tokens).await;
            }
        }
        let _ = token_store::delete_tokens(&acc.provider, &acc.id);
        let _ = sqlx::query("DELETE FROM calendar_events_cache WHERE account_id = ?")
            .bind(&acc.id)
            .execute(pool)
            .await;
        let _ = sqlx::query("DELETE FROM calendar_accounts WHERE id = ?")
            .bind(&acc.id)
            .execute(pool)
            .await;
        info!("Signed out calendar account {}", acc.email);
    }

    Ok(true)
}

#[tauri::command]
pub async fn calendar_clear_cached_events(app: AppHandle) -> Result<u64, String> {
    let app_state = app.state::<AppState>();
    let pool = app_state.db_manager.pool();
    let res = sqlx::query("DELETE FROM calendar_events_cache")
        .execute(pool)
        .await
        .map_err(|e| format!("Failed to clear calendar events cache: {}", e))?;
    info!("Cleared {} cached calendar events", res.rows_affected());
    Ok(res.rows_affected())
}

#[tauri::command]
pub async fn calendar_sign_out_all(
    app: AppHandle,
    state: State<'_, CalendarState>,
) -> Result<bool, String> {
    let app_state = app.state::<AppState>();
    let pool = app_state.db_manager.pool();
    let accounts = sqlx::query_as::<_, CalendarAccount>(
        "SELECT id, provider, email, display_name, color, connected_at, last_sync_at, status, status_reason FROM calendar_accounts",
    )
    .fetch_all(pool)
    .await
    .unwrap_or_default();

    for acc in accounts {
        if acc.provider == "google" {
            if let Some(tokens) = token_store::get_tokens(&acc.provider, &acc.id) {
                google::revoke_tokens(&state.client, &tokens).await;
            }
        }
        let _ = token_store::delete_tokens(&acc.provider, &acc.id);
    }
    let _ = sqlx::query("DELETE FROM calendar_events_cache").execute(pool).await;
    let _ = sqlx::query("DELETE FROM calendar_accounts").execute(pool).await;
    info!("Signed out of all calendar accounts and deleted all calendar data");
    Ok(true)
}

#[tauri::command]
pub async fn calendar_reauthenticate(
    account_id: String,
    app: AppHandle,
    state: State<'_, CalendarState>,
) -> Result<CalendarSignInResult, String> {
    let app_state = app.state::<AppState>();
    let pool = app_state.db_manager.pool();

    let account = sqlx::query_as::<_, CalendarAccount>(
        "SELECT id, provider, email, display_name, color, connected_at, last_sync_at, status, status_reason FROM calendar_accounts WHERE id = ?",
    )
    .bind(&account_id)
    .fetch_optional(pool)
    .await
    .map_err(|e| e.to_string())?
    .ok_or_else(|| "Account not found".to_string())?;

    calendar_start_sign_in(account.provider, app, state).await
}

pub async fn force_refresh_access_token(
    account: &CalendarAccount,
    app: &AppHandle,
    state: &CalendarState,
) -> Result<String, String> {
    let account_lock = {
        let entry = state
            .refresh_locks
            .entry(account.id.clone())
            .or_insert_with(|| Arc::new(tokio::sync::Mutex::new(())));
        entry.clone()
    };
    let _guard = account_lock.lock().await;

    let current_tokens = match token_store::get_tokens_result(&account.provider, &account.id) {
        Ok(Some(t)) => t,
        Ok(None) => {
            let app_state = app.state::<AppState>();
            let _ = update_account_status(app_state.db_manager.pool(), &account.id, "reconnect_needed", Some("No saved sign-in found.")).await;
            return Err("Account tokens missing from store.".to_string());
        }
        Err(token_store::TokenStoreError::AccessDenied(_)) => {
            let app_state = app.state::<AppState>();
            let _ = update_account_status(app_state.db_manager.pool(), &account.id, "keychain_locked", Some("Keychain locked")).await;
            return Err("Keychain locked".to_string());
        }
        Err(_) => {
            let app_state = app.state::<AppState>();
            let _ = update_account_status(app_state.db_manager.pool(), &account.id, "store_error", Some("Could not read saved sign-in")).await;
            return Err("Could not read saved sign-in".to_string());
        }
    };

    let refresh_token = match current_tokens.refresh_token {
        Some(rt) if !rt.trim().is_empty() => rt,
        _ => {
            let app_state = app.state::<AppState>();
            let _ = update_account_status(app_state.db_manager.pool(), &account.id, "reconnect_needed", Some("No refresh token available.")).await;
            return Err("No refresh token available.".to_string());
        }
    };

    let refreshed = match account.provider.as_str() {
        "google" => google::refresh_access_token(&state.client, &refresh_token).await,
        "microsoft" => microsoft::refresh_access_token(&state.client, &refresh_token).await,
        other => Err(RefreshError::InvalidClient(format!("Unsupported provider: {}", other))),
    };

    match refreshed {
        Ok(new_tokens) => {
            let access_tok = new_tokens.access_token.clone();
            let _ = token_store::save_tokens(&account.provider, &account.id, &new_tokens);
            let app_state = app.state::<AppState>();
            let _ = update_account_status(app_state.db_manager.pool(), &account.id, "active", None).await;
            Ok(access_tok)
        }
        Err(RefreshError::InvalidGrant { reason_display, .. }) => {
            let app_state = app.state::<AppState>();
            let _ = update_account_status(app_state.db_manager.pool(), &account.id, "reconnect_needed", Some(&reason_display)).await;
            Err(reason_display)
        }
        Err(RefreshError::InvalidClient(msg)) => {
            let app_state = app.state::<AppState>();
            let _ = update_account_status(app_state.db_manager.pool(), &account.id, "reconnect_needed", Some(&format!("Invalid client: {}", msg))).await;
            Err(msg)
        }
        Err(RefreshError::Transient(msg)) => {
            warn!("Transient error during force refresh for {}: {}", account.email, msg);
            Err(msg)
        }
    }
}

#[tauri::command]
pub async fn calendar_proactive_refresh(
    app: AppHandle,
    state: State<'_, CalendarState>,
) -> Result<(), String> {
    proactive_refresh_accounts(&app, &state).await;
    Ok(())
}

pub async fn proactive_refresh_accounts(app: &AppHandle, state: &CalendarState) {
    if let Some(app_state) = app.try_state::<AppState>() {
        let pool = app_state.db_manager.pool();
        let accounts = sqlx::query_as::<_, CalendarAccount>(
            "SELECT id, provider, email, display_name, color, connected_at, last_sync_at, status, status_reason FROM calendar_accounts WHERE status = 'active'",
        )
        .fetch_all(pool)
        .await
        .unwrap_or_default();

        let now = chrono::Utc::now().timestamp();
        for acc in accounts {
            if let Ok(Some(tokens)) = token_store::get_tokens_result(&acc.provider, &acc.id) {
                if tokens.expires_at - now <= PROACTIVE_REFRESH_THRESHOLD_SECS {
                    info!("Proactively refreshing token for account {} ({}s until expiry)", acc.email, tokens.expires_at - now);
                    let _ = get_valid_access_token(&acc, app, state).await;
                }
            }
        }
    }
}

#[tauri::command]
pub async fn calendar_fetch_events(
    date_from: String,
    date_to: String,
    account_ids: Option<Vec<String>>,
    app: AppHandle,
    state: State<'_, CalendarState>,
) -> Result<Vec<CalendarEvent>, String> {
    let app_state = app.state::<AppState>();
    let pool = app_state.db_manager.pool();

    let mut account_query = sqlx::QueryBuilder::<sqlx::Sqlite>::new(
        "SELECT id, provider, email, display_name, color, connected_at, last_sync_at, status, status_reason FROM calendar_accounts WHERE status != 'deleted'",
    );
    if let Some(ids) = account_ids.as_deref().filter(|ids| !ids.is_empty()) {
        account_query.push(" AND id IN (");
        {
            let mut separated = account_query.separated(",");
            for id in ids {
                separated.push_bind(id);
            }
        }
        account_query.push(")");
    }
    account_query.push(" ORDER BY connected_at ASC");

    let accounts = account_query
        .build_query_as::<CalendarAccount>()
        .fetch_all(pool)
        .await
        .unwrap_or_default();
    if accounts.is_empty() {
        return Ok(Vec::new());
    }

    let mut merged_events: Vec<CalendarEvent> = Vec::new();
    let now_iso = chrono::Utc::now().to_rfc3339();

    for account in accounts {
        let mut fetched_events: Option<Vec<CalendarEvent>> = None;

        match get_valid_access_token(&account, &app, &state).await {
            Ok(mut access_token) => {
                let mut attempts = 0;
                while attempts < 2 {
                    attempts += 1;
                    let result = match account.provider.as_str() {
                        "google" => google::fetch_events(&state.client, &access_token, &account.id, &date_from, &date_to).await,
                        "microsoft" => microsoft::fetch_events(&state.client, &access_token, &account.id, &date_from, &date_to).await,
                        _ => Err("Unknown provider".to_string()),
                    };

                    match result {
                        Ok(evs) => {
                            fetched_events = Some(evs);
                            break;
                        }
                        Err(ref e) if e == "UNAUTHORIZED_401" && attempts == 1 => {
                            warn!("401 received for {}, attempting force refresh", account.email);
                            if let Ok(new_tok) = force_refresh_access_token(&account, &app, &state).await {
                                access_token = new_tok;
                                continue;
                            } else {
                                break;
                            }
                        }
                        Err(e) => {
                            warn!("Error fetching calendar events for {}: {}", account.email, e);
                            break;
                        }
                    }
                }
            }
            Err(e) => {
                warn!("Cannot get valid access token for {}: {}", account.email, e);
            }
        }

        if let Some(evs) = fetched_events {
            let _ = sqlx::query("DELETE FROM calendar_events_cache WHERE account_id = ? AND start_time >= ? AND start_time <= ?")
                .bind(&account.id)
                .bind(&date_from)
                .bind(&date_to)
                .execute(pool)
                .await;

            for ev in &evs {
                let _ = sqlx::query(
                    r#"
                    INSERT INTO calendar_events_cache (
                        id, account_id, provider, event_id, title, start_time, end_time,
                        is_all_day, location, organizer, attendees_count, join_url,
                        join_provider, status, web_link, fetched_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                        title = excluded.title,
                        start_time = excluded.start_time,
                        end_time = excluded.end_time,
                        is_all_day = excluded.is_all_day,
                        location = excluded.location,
                        organizer = excluded.organizer,
                        attendees_count = excluded.attendees_count,
                        join_url = excluded.join_url,
                        join_provider = excluded.join_provider,
                        status = excluded.status,
                        web_link = excluded.web_link,
                        fetched_at = excluded.fetched_at
                    "#,
                )
                .bind(&ev.id)
                .bind(&ev.account_id)
                .bind(&ev.provider)
                .bind(&ev.id)
                .bind(&ev.title)
                .bind(&ev.start)
                .bind(&ev.end)
                .bind(if ev.is_all_day { 1 } else { 0 })
                .bind(&ev.location)
                .bind(&ev.organizer)
                .bind(ev.attendees_count)
                .bind(&ev.join_url)
                .bind(&ev.join_provider)
                .bind(&ev.status)
                .bind(&ev.web_link)
                .bind(&now_iso)
                .execute(pool)
                .await;
            }

            let _ = sqlx::query("UPDATE calendar_accounts SET last_sync_at = ? WHERE id = ?")
                .bind(&now_iso)
                .bind(&account.id)
                .execute(pool)
                .await;

            merged_events.extend(evs);
        } else {
            let cached = sqlx::query_as::<_, CalendarEvent>(
                "SELECT id, account_id, provider, title, start_time as start, end_time as end, is_all_day, location, organizer, attendees_count, join_url, join_provider, status, web_link FROM calendar_events_cache WHERE account_id = ? AND start_time >= ? AND start_time <= ? ORDER BY start_time ASC",
            )
            .bind(&account.id)
            .bind(&date_from)
            .bind(&date_to)
            .fetch_all(pool)
            .await
            .unwrap_or_default();

            merged_events.extend(cached);
        }
    }

    let deduped = super::normalization::deduplicate_and_sort_events(merged_events);
    Ok(deduped)
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::{Row, SqlitePool};

    #[tokio::test]
    async fn account_status_update_persists_and_clears_reason() {
        let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
        sqlx::query("CREATE TABLE calendar_accounts (id TEXT PRIMARY KEY, status TEXT, status_reason TEXT)")
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query("INSERT INTO calendar_accounts (id, status, status_reason) VALUES ('account-1', 'active', NULL)")
            .execute(&pool)
            .await
            .unwrap();

        update_account_status(&pool, "account-1", "reconnect_needed", Some("Refresh token expired"))
            .await
            .unwrap();
        let row = sqlx::query("SELECT status, status_reason FROM calendar_accounts WHERE id = 'account-1'")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(row.get::<String, _>("status"), "reconnect_needed");
        assert_eq!(row.get::<String, _>("status_reason"), "Refresh token expired");

        update_account_status(&pool, "account-1", "active", None).await.unwrap();
        let row = sqlx::query("SELECT status, status_reason FROM calendar_accounts WHERE id = 'account-1'")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(row.get::<String, _>("status"), "active");
        assert!(row.get::<Option<String>, _>("status_reason").is_none());

        // Updating a deleted account is an idempotent no-op.
        update_account_status(&pool, "missing-account", "active", None).await.unwrap();
    }

    #[tokio::test]
    async fn calendar_sign_in_cancellation_reports_idle_and_signals_active_listener() {
        let app = tauri::test::mock_app();
        app.manage(CalendarState::new());
        let state = app.state::<CalendarState>();

        assert!(!calendar_cancel_sign_in(state.clone()).await.unwrap());

        let (sender, receiver) = tokio::sync::oneshot::channel();
        *state.active_signin.lock().await = Some(sender);
        assert!(calendar_cancel_sign_in(state.clone()).await.unwrap());
        receiver.await.unwrap();
        assert!(!calendar_cancel_sign_in(state).await.unwrap());
    }
}
