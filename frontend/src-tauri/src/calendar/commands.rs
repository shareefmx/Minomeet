// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use log::{info, warn};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager, Runtime, State};

use super::google;
use super::microsoft;
use super::models::{CalendarAccount, CalendarEvent, CalendarProvidersConfig, CalendarSignInResult, RefreshError};
use super::oauth;
use super::token_store;
use super::CalendarState;
use crate::state::AppState;

pub const PROACTIVE_REFRESH_THRESHOLD_SECS: i64 = 300; // 5 minutes

async fn clear_active_signin(state: &CalendarState) {
    *state.active_signin.lock().await = None;
}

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

pub async fn get_valid_access_token<R: Runtime>(
    account: &CalendarAccount,
    app: &AppHandle<R>,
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
pub async fn calendar_start_sign_in<R: Runtime>(
    provider: String,
    app: AppHandle<R>,
    state: State<'_, CalendarState>,
) -> Result<CalendarSignInResult, String> {
    let prov = provider.to_lowercase();
    match prov.as_str() {
        "google" => {
            if !google::is_configured() {
                return Err(google::missing_oauth_config_error(
                    "Google",
                    "Set MINOMEET_GOOGLE_CLIENT_ID to a Google Cloud Desktop app OAuth client.",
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
        if active.is_some() {
            return Err("A calendar sign-in is already in progress. Finish or cancel it before retrying.".to_string());
        }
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

    let code_res = match join_handle.await {
        Ok(result) => result,
        Err(err) => {
            let mut active = state.active_signin.lock().await;
            *active = None;
            return Err(format!("OAuth callback listener failed: {}", err));
        }
    };
    let mut callback = match code_res {
        Ok(callback) => callback,
        Err(err) => {
            clear_active_signin(state.inner()).await;
            log::warn!("OAuth authorization did not complete for provider {}", prov);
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

    let _ = app.emit(
        "calendar-sign-in-progress",
        serde_json::json!({ "provider": prov, "phase": "completing" }),
    );

    let exchange_result = match prov.as_str() {
        "google" => google::exchange_code_for_tokens(&state.client, callback.code(), &pkce.code_verifier, &redirect_uri).await,
        "microsoft" => microsoft::exchange_code_for_tokens(&state.client, callback.code(), &pkce.code_verifier, &redirect_uri).await,
        _ => unreachable!(),
    };

    let (tokens, account) = match exchange_result {
        Ok(pair) => pair,
        Err(err) => {
            log::warn!("Token exchange failed for provider {}: {}", prov, err);
            let res = CalendarSignInResult {
                provider: prov.clone(),
                ok: false,
                account: None,
                error: Some(err),
            };
            let _ = app.emit("calendar-sign-in-result", &res);
            let _ = callback.finish_failure().await;
            clear_active_signin(state.inner()).await;
            return Ok(res);
        }
    };

    let previous_tokens = match token_store::get_tokens_result(&account.provider, &account.id) {
        Ok(tokens) => tokens,
        Err(err) => {
            let res = CalendarSignInResult {
                provider: prov.clone(),
                ok: false,
                account: None,
                error: Some(format!("Could not access the saved credential store: {}", err)),
            };
            let _ = app.emit("calendar-sign-in-result", &res);
            let _ = callback.finish_failure().await;
            clear_active_signin(state.inner()).await;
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
        let _ = callback.finish_failure().await;
        clear_active_signin(state.inner()).await;
        return Ok(res);
    }

    let app_state = app.state::<AppState>();
    let pool = app_state.db_manager.pool();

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
        match previous_tokens {
            Some(previous) => {
                let _ = token_store::save_tokens(&account.provider, &account.id, &previous);
            }
            None => {
                let _ = token_store::delete_tokens(&account.provider, &account.id);
            }
        }
        let res = CalendarSignInResult {
            provider: prov.clone(),
            ok: false,
            account: None,
            error: Some(format!("Failed to store account record: {}", e)),
        };
        let _ = app.emit("calendar-sign-in-result", &res);
        let _ = callback.finish_failure().await;
        clear_active_signin(state.inner()).await;
        return Ok(res);
    }

    // Remove a prior account for this provider only after the new tokens and account row
    // have both been persisted successfully.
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

    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }

    info!("Successfully signed in calendar provider");
    let res = CalendarSignInResult {
        provider: prov,
        ok: true,
        account: Some(account),
        error: None,
    };
    let _ = app.emit("calendar-sign-in-result", &res);
    let _ = callback.finish_success().await;
    clear_active_signin(state.inner()).await;
    Ok(res)
}

#[tauri::command]
pub async fn calendar_cancel_sign_in(state: State<'_, CalendarState>) -> Result<bool, String> {
    let mut active = state.active_signin.lock().await;
    if active.as_ref().is_some_and(|tx| tx.is_closed()) {
        // The authorization callback has already completed; token exchange and persistence
        // are still running and cannot be cancelled by closing the browser dialog.
        return Ok(false);
    }
    if let Some(tx) = active.take() {
        let _ = tx.send(());
        info!("Active calendar sign-in listener cancelled");
        Ok(true)
    } else {
        Ok(false)
    }
}

#[tauri::command]
pub async fn calendar_list_accounts<R: Runtime>(app: AppHandle<R>) -> Result<Vec<CalendarAccount>, String> {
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
                            .is_some_and(|r| r.contains("saved sign-in") || r.contains("Account tokens missing")))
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
pub async fn calendar_retry_keychain_access<R: Runtime>(
    provider: String,
    account_id: String,
    app: AppHandle<R>,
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
pub async fn calendar_sign_out<R: Runtime>(
    account_id: String,
    app: AppHandle<R>,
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
pub async fn calendar_clear_cached_events<R: Runtime>(app: AppHandle<R>) -> Result<u64, String> {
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
pub async fn calendar_sign_out_all<R: Runtime>(
    app: AppHandle<R>,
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
pub async fn calendar_reauthenticate<R: Runtime>(
    account_id: String,
    app: AppHandle<R>,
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

pub async fn force_refresh_access_token<R: Runtime>(
    account: &CalendarAccount,
    app: &AppHandle<R>,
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
pub async fn calendar_proactive_refresh<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, CalendarState>,
) -> Result<(), String> {
    proactive_refresh_accounts(&app, &state).await;
    Ok(())
}

pub async fn proactive_refresh_accounts<R: Runtime>(app: &AppHandle<R>, state: &CalendarState) {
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
pub async fn calendar_fetch_events<R: Runtime>(
    date_from: String,
    date_to: String,
    account_ids: Option<Vec<String>>,
    app: AppHandle<R>,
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
    use crate::database::manager::DatabaseManager;
    use sqlx::{Row, SqlitePool};
    use std::collections::HashMap;
    use std::sync::{Arc, Mutex as StdMutex};
    use tauri::Manager;

    static COMMAND_TEST_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

    struct MissingTokenStore;

    impl token_store::TokenStore for MissingTokenStore {
        fn get_tokens(
            &self,
            _provider: &str,
            _account_id: &str,
        ) -> Result<Option<super::super::models::StoredTokens>, token_store::TokenStoreError>
        {
            Ok(None)
        }

        fn save_tokens(
            &self,
            _provider: &str,
            _account_id: &str,
            _tokens: &super::super::models::StoredTokens,
        ) -> Result<(), token_store::TokenStoreError> {
            Ok(())
        }

        fn delete_tokens(
            &self,
            _provider: &str,
            _account_id: &str,
        ) -> Result<(), token_store::TokenStoreError> {
            Ok(())
        }

        fn delete_all_tokens(&self) -> Result<(), token_store::TokenStoreError> {
            Ok(())
        }
    }

    type TokenStoreKey = (String, String);
    type TokenStoreLookup =
        Result<Option<super::super::models::StoredTokens>, token_store::TokenStoreError>;

    #[derive(Default)]
    struct MappedTokenStore {
        entries: StdMutex<HashMap<TokenStoreKey, TokenStoreLookup>>,
    }

    impl MappedTokenStore {
        fn insert(
            &self,
            provider: &str,
            account_id: &str,
            result: TokenStoreLookup,
        ) {
            self.entries
                .lock()
                .unwrap()
                .insert((provider.into(), account_id.into()), result);
        }
    }

    impl token_store::TokenStore for MappedTokenStore {
        fn get_tokens(
            &self,
            provider: &str,
            account_id: &str,
        ) -> Result<Option<super::super::models::StoredTokens>, token_store::TokenStoreError>
        {
            self.entries
                .lock()
                .unwrap()
                .get(&(provider.into(), account_id.into()))
                .cloned()
                .unwrap_or(Ok(None))
        }

        fn save_tokens(
            &self,
            provider: &str,
            account_id: &str,
            tokens: &super::super::models::StoredTokens,
        ) -> Result<(), token_store::TokenStoreError> {
            self.insert(provider, account_id, Ok(Some(tokens.clone())));
            Ok(())
        }

        fn delete_tokens(
            &self,
            provider: &str,
            account_id: &str,
        ) -> Result<(), token_store::TokenStoreError> {
            self.entries
                .lock()
                .unwrap()
                .remove(&(provider.into(), account_id.into()));
            Ok(())
        }

        fn delete_all_tokens(&self) -> Result<(), token_store::TokenStoreError> {
            self.entries.lock().unwrap().clear();
            Ok(())
        }
    }

    struct ResetTokenStoreOnDrop;

    impl Drop for ResetTokenStoreOnDrop {
        fn drop(&mut self) {
            token_store::reset_token_store_for_test();
        }
    }

    async fn test_app() -> (tempfile::TempDir, tauri::App<tauri::test::MockRuntime>) {
        let dir = tempfile::tempdir().unwrap();
        let db = DatabaseManager::new(
            dir.path().join("app.sqlite").to_str().unwrap(),
            dir.path().join("legacy.db").to_str().unwrap(),
        )
        .await
        .unwrap();
        let app = tauri::test::mock_app();
        app.manage(crate::state::AppState { db_manager: db });
        (dir, app)
    }

    async fn insert_account(
        pool: &sqlx::SqlitePool,
        id: &str,
        provider: &str,
        status: &str,
        reason: Option<&str>,
    ) {
        sqlx::query(
            "INSERT INTO calendar_accounts (id, provider, email, display_name, color, connected_at, status, status_reason) VALUES (?, ?, ?, ?, '#4285f4', '2026-12-01T00:00:00Z', ?, ?)",
        )
        .bind(id)
        .bind(provider)
        .bind(format!("{id}@example.test"))
        .bind(id)
        .bind(status)
        .bind(reason)
        .execute(pool)
        .await
        .unwrap();
    }

    async fn insert_cached_event(pool: &sqlx::SqlitePool, id: &str, account_id: &str) {
        sqlx::query(
            "INSERT INTO calendar_events_cache (id, account_id, provider, event_id, title, start_time, end_time, is_all_day, attendees_count, status, fetched_at) VALUES (?, ?, 'microsoft', ?, 'Planning', '2026-12-10T10:00:00Z', '2026-12-10T10:30:00Z', 0, 2, 'confirmed', '2026-12-09T00:00:00Z')",
        )
        .bind(id)
        .bind(account_id)
        .bind(id)
        .execute(pool)
        .await
        .unwrap();
    }

    #[tokio::test]
    async fn account_status_update_persists_and_clears_reason() {
        let pool = SqlitePool::connect("sqlite::memory:").await.unwrap();
        sqlx::query(
            "CREATE TABLE calendar_accounts (id TEXT PRIMARY KEY, status TEXT, status_reason TEXT)",
        )
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query("INSERT INTO calendar_accounts (id, status, status_reason) VALUES ('account-1', 'active', NULL)")
            .execute(&pool)
            .await
            .unwrap();

        update_account_status(
            &pool,
            "account-1",
            "reconnect_needed",
            Some("Refresh token expired"),
        )
        .await
        .unwrap();
        let row = sqlx::query(
            "SELECT status, status_reason FROM calendar_accounts WHERE id = 'account-1'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(row.get::<String, _>("status"), "reconnect_needed");
        assert_eq!(
            row.get::<String, _>("status_reason"),
            "Refresh token expired"
        );

        update_account_status(&pool, "account-1", "active", None)
            .await
            .unwrap();
        let row = sqlx::query(
            "SELECT status, status_reason FROM calendar_accounts WHERE id = 'account-1'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(row.get::<String, _>("status"), "active");
        assert!(row.get::<Option<String>, _>("status_reason").is_none());

        // Updating a deleted account is an idempotent no-op.
        update_account_status(&pool, "missing-account", "active", None)
            .await
            .unwrap();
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

    #[tokio::test]
    async fn calendar_fetch_uses_cached_events_and_account_cleanup_commands_are_consistent() {
        let _guard = COMMAND_TEST_LOCK.lock().await;
        let _reset = ResetTokenStoreOnDrop;
        token_store::set_custom_token_store_for_test(Arc::new(MissingTokenStore));
        let (_dir, app) = test_app().await;
        app.manage(CalendarState::new());
        let pool = app
            .state::<crate::state::AppState>()
            .db_manager
            .pool()
            .clone();
        insert_account(&pool, "calendar-a", "microsoft", "active", None).await;
        insert_account(&pool, "calendar-deleted", "microsoft", "deleted", None).await;
        insert_cached_event(&pool, "event-a", "calendar-a").await;
        insert_cached_event(&pool, "event-deleted", "calendar-deleted").await;

        let state = app.state::<CalendarState>();
        let cached = calendar_fetch_events(
            "2026-12-01T00:00:00Z".into(),
            "2026-12-31T23:59:59Z".into(),
            Some(vec!["calendar-a".into()]),
            app.handle().clone(),
            state.clone(),
        )
        .await
        .unwrap();
        assert_eq!(cached.len(), 1);
        assert_eq!(cached[0].id, "event-a");
        assert_eq!(cached[0].account_id, "calendar-a");
        assert_eq!(cached[0].title, "Planning");
        assert_eq!(cached[0].attendees_count, 2);

        let all_non_deleted = calendar_fetch_events(
            "2026-12-01T00:00:00Z".into(),
            "2026-12-31T23:59:59Z".into(),
            Some(Vec::new()),
            app.handle().clone(),
            state.clone(),
        )
        .await
        .unwrap();
        assert_eq!(all_non_deleted.len(), 1);
        let deleted_only = calendar_fetch_events(
            "2026-12-01T00:00:00Z".into(),
            "2026-12-31T23:59:59Z".into(),
            Some(vec!["calendar-deleted".into()]),
            app.handle().clone(),
            state.clone(),
        )
        .await
        .unwrap();
        assert!(deleted_only.is_empty());

        let account = calendar_retry_keychain_access(
            "microsoft".into(),
            "calendar-a".into(),
            app.handle().clone(),
        )
        .await
        .unwrap();
        assert_eq!(account.status, "reconnect_needed");
        assert_eq!(
            account.status_reason.as_deref(),
            Some("No saved sign-in found. Reconnection required.")
        );
        assert!(calendar_retry_keychain_access(
            "microsoft".into(),
            "missing".into(),
            app.handle().clone(),
        )
        .await
        .unwrap_err()
        .starts_with("Failed to load updated account:"));

        assert_eq!(
            calendar_clear_cached_events(app.handle().clone())
                .await
                .unwrap(),
            2
        );
        insert_cached_event(&pool, "event-again", "calendar-a").await;
        assert!(
            calendar_sign_out("calendar-a".into(), app.handle().clone(), state.clone())
                .await
                .unwrap()
        );
        assert!(
            calendar_sign_out("missing".into(), app.handle().clone(), state.clone())
                .await
                .unwrap()
        );

        insert_account(&pool, "calendar-google", "google", "active", None).await;
        insert_cached_event(&pool, "event-google", "calendar-google").await;
        assert!(calendar_sign_out_all(app.handle().clone(), state)
            .await
            .unwrap());
        let account_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM calendar_accounts")
            .fetch_one(&pool)
            .await
            .unwrap();
        let event_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM calendar_events_cache")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(account_count, 0);
        assert_eq!(event_count, 0);
    }

    #[tokio::test]
    async fn calendar_missing_credentials_and_invalid_provider_fail_without_network_calls() {
        let _guard = COMMAND_TEST_LOCK.lock().await;
        let _reset = ResetTokenStoreOnDrop;
        token_store::set_custom_token_store_for_test(Arc::new(MissingTokenStore));
        let (_dir, app) = test_app().await;
        app.manage(CalendarState::new());
        let pool = app
            .state::<crate::state::AppState>()
            .db_manager
            .pool()
            .clone();
        insert_account(
            &pool,
            "calendar-invalid",
            "invalid-provider",
            "active",
            None,
        )
        .await;

        let state = app.state::<CalendarState>();
        let unsupported = calendar_start_sign_in(
            "invalid-provider".into(),
            app.handle().clone(),
            state.clone(),
        )
        .await
        .unwrap_err();
        assert_eq!(unsupported, "Unsupported provider: invalid-provider");

        assert_eq!(
            calendar_reauthenticate("missing".into(), app.handle().clone(), state.clone())
                .await
                .unwrap_err(),
            "Account not found"
        );
        assert_eq!(
            calendar_reauthenticate(
                "calendar-invalid".into(),
                app.handle().clone(),
                state.clone(),
            )
            .await
            .unwrap_err(),
            "Unsupported provider: invalid-provider"
        );

        let account = super::super::models::CalendarAccount {
            id: "calendar-invalid".into(),
            provider: "invalid-provider".into(),
            email: "calendar@example.test".into(),
            display_name: "Calendar".into(),
            color: "#4285f4".into(),
            connected_at: "2026-12-01T00:00:00Z".into(),
            last_sync_at: None,
            status: "active".into(),
            status_reason: None,
        };
        assert_eq!(
            get_valid_access_token(&account, app.handle(), &state)
                .await
                .unwrap_err(),
            "No saved sign-in found. Reconnection required."
        );
        assert_eq!(
            force_refresh_access_token(&account, app.handle(), &state)
                .await
                .unwrap_err(),
            "Account tokens missing from store."
        );
        let status: String = sqlx::query_scalar(
            "SELECT status FROM calendar_accounts WHERE id = 'calendar-invalid'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(status, "reconnect_needed");

        proactive_refresh_accounts(app.handle(), &state).await;
        calendar_proactive_refresh(app.handle().clone(), state)
            .await
            .unwrap();
    }

    #[tokio::test]
    async fn token_access_errors_update_account_state_without_expiring_unreadable_credentials() {
        let _guard = COMMAND_TEST_LOCK.lock().await;
        let _reset = ResetTokenStoreOnDrop;
        let tokens = Arc::new(MappedTokenStore::default());
        let expired_without_refresh = super::super::models::StoredTokens {
            access_token: "expired-access".into(),
            refresh_token: None,
            expires_at: chrono::Utc::now().timestamp() - 1,
        };
        tokens.insert(
            "microsoft",
            "denied-valid",
            Err(token_store::TokenStoreError::AccessDenied("locked".into())),
        );
        tokens.insert(
            "microsoft",
            "unreadable-valid",
            Err(token_store::TokenStoreError::Io("disk unavailable".into())),
        );
        tokens.insert(
            "microsoft",
            "expired-without-refresh",
            Ok(Some(expired_without_refresh.clone())),
        );
        tokens.insert(
            "microsoft",
            "denied-force",
            Err(token_store::TokenStoreError::AccessDenied("locked".into())),
        );
        tokens.insert(
            "microsoft",
            "unreadable-force",
            Err(token_store::TokenStoreError::Io("disk unavailable".into())),
        );
        tokens.insert(
            "microsoft",
            "empty-refresh-force",
            Ok(Some(super::super::models::StoredTokens {
                access_token: "still-valid".into(),
                refresh_token: Some("  ".into()),
                expires_at: chrono::Utc::now().timestamp() + 900,
            })),
        );
        tokens.insert(
            "provider-without-refresh-api",
            "unsupported-provider",
            Ok(Some(super::super::models::StoredTokens {
                access_token: "still-valid".into(),
                refresh_token: Some("refresh".into()),
                expires_at: chrono::Utc::now().timestamp() + 900,
            })),
        );
        token_store::set_custom_token_store_for_test(tokens);

        let (_dir, app) = test_app().await;
        app.manage(CalendarState::new());
        let pool = app
            .state::<crate::state::AppState>()
            .db_manager
            .pool()
            .clone();
        for id in [
            "denied-valid",
            "unreadable-valid",
            "expired-without-refresh",
            "denied-force",
            "unreadable-force",
            "empty-refresh-force",
            "unsupported-provider",
        ] {
            insert_account(&pool, id, "microsoft", "active", None).await;
        }
        let state = app.state::<CalendarState>();

        let denied = CalendarAccount {
            id: "denied-valid".into(),
            provider: "microsoft".into(),
            email: "denied@example.test".into(),
            display_name: "Denied".into(),
            color: "#000000".into(),
            connected_at: "2026-12-01T00:00:00Z".into(),
            last_sync_at: None,
            status: "active".into(),
            status_reason: None,
        };
        assert_eq!(
            get_valid_access_token(&denied, app.handle(), &state)
                .await
                .unwrap_err(),
            "Keychain access denied or locked"
        );
        let unreadable = CalendarAccount {
            id: "unreadable-valid".into(),
            ..denied.clone()
        };
        assert_eq!(
            get_valid_access_token(&unreadable, app.handle(), &state)
                .await
                .unwrap_err(),
            "Could not read saved sign-in"
        );
        let expired = CalendarAccount {
            id: "expired-without-refresh".into(),
            ..denied.clone()
        };
        assert_eq!(
            get_valid_access_token(&expired, app.handle(), &state)
                .await
                .unwrap_err(),
            "No refresh token available. Reconnection required."
        );

        let force_denied = CalendarAccount {
            id: "denied-force".into(),
            ..denied.clone()
        };
        assert_eq!(
            force_refresh_access_token(&force_denied, app.handle(), &state)
                .await
                .unwrap_err(),
            "Keychain locked"
        );
        let force_unreadable = CalendarAccount {
            id: "unreadable-force".into(),
            ..denied.clone()
        };
        assert_eq!(
            force_refresh_access_token(&force_unreadable, app.handle(), &state)
                .await
                .unwrap_err(),
            "Could not read saved sign-in"
        );
        let force_empty_refresh = CalendarAccount {
            id: "empty-refresh-force".into(),
            ..denied.clone()
        };
        assert_eq!(
            force_refresh_access_token(&force_empty_refresh, app.handle(), &state)
                .await
                .unwrap_err(),
            "No refresh token available."
        );
        let unsupported = CalendarAccount {
            id: "unsupported-provider".into(),
            provider: "provider-without-refresh-api".into(),
            ..denied
        };
        assert_eq!(
            force_refresh_access_token(&unsupported, app.handle(), &state)
                .await
                .unwrap_err(),
            "Unsupported provider: provider-without-refresh-api"
        );

        let status: String = sqlx::query_scalar(
            "SELECT status FROM calendar_accounts WHERE id = 'unreadable-valid'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(status, "store_error");
    }

    #[tokio::test]
    async fn calendar_keychain_preference_round_trips_without_touching_os_keychain() {
        let _guard = COMMAND_TEST_LOCK.lock().await;
        assert!(!calendar_get_use_keychain().await.unwrap());
        assert!(calendar_set_use_keychain(true).await.unwrap());
        assert!(calendar_get_use_keychain().await.unwrap());
        assert!(!calendar_set_use_keychain(false).await.unwrap());
        assert!(!calendar_get_use_keychain().await.unwrap());
    }

    #[tokio::test]
    async fn account_list_and_refresh_reconcile_saved_token_states_without_network_access() {
        let _guard = COMMAND_TEST_LOCK.lock().await;
        let _reset = ResetTokenStoreOnDrop;
        let tokens = Arc::new(MappedTokenStore::default());
        let fresh_token = super::super::models::StoredTokens {
            access_token: "test-access".into(),
            refresh_token: None,
            expires_at: chrono::Utc::now().timestamp() + 900,
        };
        for id in [
            "stored-error",
            "keychain-locked",
            "saved-sign-in",
            "account-tokens-missing",
            "fresh-access",
        ] {
            tokens.insert("microsoft", id, Ok(Some(fresh_token.clone())));
        }
        tokens.insert(
            "microsoft",
            "expired-access",
            Ok(Some(super::super::models::StoredTokens {
                access_token: "expired-test-access".into(),
                refresh_token: None,
                expires_at: chrono::Utc::now().timestamp() - 10,
            })),
        );
        tokens.insert(
            "microsoft",
            "denied-access",
            Err(token_store::TokenStoreError::AccessDenied("locked".into())),
        );
        tokens.insert(
            "microsoft",
            "unreadable-access",
            Err(token_store::TokenStoreError::Io("unreadable".into())),
        );
        token_store::set_custom_token_store_for_test(tokens);

        let (_dir, app) = test_app().await;
        app.manage(CalendarState::new());
        let pool = app
            .state::<crate::state::AppState>()
            .db_manager
            .pool()
            .clone();
        insert_account(
            &pool,
            "stored-error",
            "microsoft",
            "store_error",
            Some("old error"),
        )
        .await;
        insert_account(
            &pool,
            "keychain-locked",
            "microsoft",
            "keychain_locked",
            Some("old lock"),
        )
        .await;
        insert_account(
            &pool,
            "saved-sign-in",
            "microsoft",
            "reconnect_needed",
            Some("No saved sign-in found"),
        )
        .await;
        insert_account(
            &pool,
            "account-tokens-missing",
            "microsoft",
            "reconnect_needed",
            Some("Account tokens missing from store"),
        )
        .await;
        insert_account(&pool, "fresh-access", "microsoft", "active", None).await;
        insert_account(&pool, "expired-access", "microsoft", "active", None).await;
        insert_account(&pool, "denied-access", "microsoft", "active", None).await;
        insert_account(&pool, "unreadable-access", "microsoft", "active", None).await;

        let accounts = calendar_list_accounts(app.handle().clone()).await.unwrap();
        let status_by_id: HashMap<_, _> = accounts
            .iter()
            .map(|account| (account.id.as_str(), account.status.as_str()))
            .collect();
        for id in [
            "stored-error",
            "keychain-locked",
            "saved-sign-in",
            "account-tokens-missing",
            "fresh-access",
            "expired-access",
        ] {
            assert_eq!(status_by_id.get(id), Some(&"active"));
        }
        assert_eq!(status_by_id.get("denied-access"), Some(&"keychain_locked"));
        assert_eq!(status_by_id.get("unreadable-access"), Some(&"store_error"));

        let state = app.state::<CalendarState>();
        let fresh_account = accounts
            .iter()
            .find(|account| account.id == "fresh-access")
            .unwrap();
        assert_eq!(
            get_valid_access_token(fresh_account, app.handle(), &state)
                .await
                .unwrap(),
            "test-access"
        );

        let expired_account = accounts
            .iter()
            .find(|account| account.id == "expired-access")
            .unwrap();
        assert_eq!(
            get_valid_access_token(expired_account, app.handle(), &state)
                .await
                .unwrap_err(),
            "No refresh token available. Reconnection required."
        );
        assert_eq!(
            force_refresh_access_token(expired_account, app.handle(), &state)
                .await
                .unwrap_err(),
            "No refresh token available."
        );
    }
}
