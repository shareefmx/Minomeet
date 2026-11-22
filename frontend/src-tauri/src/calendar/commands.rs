use log::{info, warn};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager, State};

use super::google;
use super::keychain;
use super::microsoft;
use super::models::{CalendarAccount, CalendarEvent, CalendarProvidersConfig, CalendarSignInResult};
use super::oauth;
use super::CalendarState;
use crate::state::AppState;

pub async fn update_account_status(
    pool: &sqlx::SqlitePool,
    account_id: &str,
    status: &str,
) -> Result<(), String> {
    sqlx::query("UPDATE calendar_accounts SET status = ? WHERE id = ?")
        .bind(status)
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
    let tokens = match keychain::get_tokens(&account.provider, &account.id) {
        Some(t) => t,
        None => {
            let app_state = app.state::<AppState>();
            let _ = update_account_status(app_state.db_manager.pool(), &account.id, "reconnect_needed").await;
            return Err("Account tokens missing from Keychain. Reconnection required.".to_string());
        }
    };

    if tokens.expires_at - now > 120 {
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

    let current_tokens = match keychain::get_tokens(&account.provider, &account.id) {
        Some(t) => t,
        None => {
            let app_state = app.state::<AppState>();
            let _ = update_account_status(app_state.db_manager.pool(), &account.id, "reconnect_needed").await;
            return Err("Account tokens missing from Keychain.".to_string());
        }
    };

    if current_tokens.expires_at - chrono::Utc::now().timestamp() > 120 {
        return Ok(current_tokens.access_token);
    }

    let refresh_token = match current_tokens.refresh_token {
        Some(rt) if !rt.trim().is_empty() => rt,
        _ => {
            let app_state = app.state::<AppState>();
            let _ = update_account_status(app_state.db_manager.pool(), &account.id, "reconnect_needed").await;
            return Err("No refresh token available. Reconnection required.".to_string());
        }
    };

    let refreshed = match account.provider.as_str() {
        "google" => google::refresh_access_token(&state.client, &refresh_token).await,
        "microsoft" => microsoft::refresh_access_token(&state.client, &refresh_token).await,
        other => Err(format!("Unsupported provider: {}", other)),
    };

    match refreshed {
        Ok(new_tokens) => {
            let access_tok = new_tokens.access_token.clone();
            if let Err(e) = keychain::save_tokens(&account.provider, &account.id, &new_tokens) {
                warn!("Failed to save refreshed tokens in Keychain: {}", e);
            }
            let app_state = app.state::<AppState>();
            let _ = update_account_status(app_state.db_manager.pool(), &account.id, "active").await;
            Ok(access_tok)
        }
        Err(e) => {
            if e.contains("invalid_grant") || e.contains("revoked") || e.contains("expired") {
                let app_state = app.state::<AppState>();
                let _ = update_account_status(app_state.db_manager.pool(), &account.id, "reconnect_needed").await;
                Err("Session expired. Please reconnect your account.".to_string())
            } else {
                Err(format!("Token refresh transient error: {}", e))
            }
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
                return Err("Google Calendar is not configured. Set MINOMEET_GOOGLE_CLIENT_ID and MINOMEET_GOOGLE_CLIENT_SECRET.".to_string());
            }
        }
        "microsoft" => {
            if !microsoft::is_configured() {
                return Err("Microsoft Outlook is not configured. Set MINOMEET_MICROSOFT_CLIENT_ID.".to_string());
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

    let (port, join_handle) = match oauth::start_oauth_listener(oauth_state.clone(), cancel_rx).await {
        Ok(res) => res,
        Err(e) => {
            let mut active = state.active_signin.lock().await;
            *active = None;
            return Err(e);
        }
    };

    let redirect_uri = format!("http://127.0.0.1:{}/callback", port);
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
            let res = CalendarSignInResult {
                provider: prov.clone(),
                ok: false,
                account: None,
                error: Some(err.clone()),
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
            let res = CalendarSignInResult {
                provider: prov.clone(),
                ok: false,
                account: None,
                error: Some(err.clone()),
            };
            let _ = app.emit("calendar-sign-in-result", &res);
            return Ok(res);
        }
    };

    if let Err(e) = keychain::save_tokens(&account.provider, &account.id, &tokens) {
        let res = CalendarSignInResult {
            provider: prov.clone(),
            ok: false,
            account: None,
            error: Some(format!("Failed to save credentials in OS Keychain: {}", e)),
        };
        let _ = app.emit("calendar-sign-in-result", &res);
        return Ok(res);
    }

    let app_state = app.state::<AppState>();
    let pool = app_state.db_manager.pool();
    if let Err(e) = sqlx::query(
        r#"
        INSERT INTO calendar_accounts (id, provider, email, display_name, color, connected_at, status)
        VALUES (?, ?, ?, ?, ?, ?, 'active')
        ON CONFLICT(id) DO UPDATE SET
            email = excluded.email,
            display_name = excluded.display_name,
            status = 'active',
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
    let accounts = sqlx::query_as::<_, CalendarAccount>(
        "SELECT id, provider, email, display_name, color, connected_at, last_sync_at, status FROM calendar_accounts ORDER BY connected_at ASC",
    )
    .fetch_all(pool)
    .await
    .map_err(|e| format!("Failed to list calendar accounts: {}", e))?;

    Ok(accounts)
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
        "SELECT id, provider, email, display_name, color, connected_at, last_sync_at, status FROM calendar_accounts WHERE id = ?",
    )
    .bind(&account_id)
    .fetch_optional(pool)
    .await
    .map_err(|e| e.to_string())?;

    if let Some(acc) = account {
        if acc.provider == "google" {
            if let Some(tokens) = keychain::get_tokens(&acc.provider, &acc.id) {
                google::revoke_tokens(&state.client, &tokens.access_token).await;
            }
        }
        let _ = keychain::delete_tokens(&acc.provider, &acc.id);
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
pub async fn calendar_reauthenticate(
    account_id: String,
    app: AppHandle,
    state: State<'_, CalendarState>,
) -> Result<CalendarSignInResult, String> {
    let app_state = app.state::<AppState>();
    let pool = app_state.db_manager.pool();

    let account = sqlx::query_as::<_, CalendarAccount>(
        "SELECT id, provider, email, display_name, color, connected_at, last_sync_at, status FROM calendar_accounts WHERE id = ?",
    )
    .bind(&account_id)
    .fetch_optional(pool)
    .await
    .map_err(|e| e.to_string())?
    .ok_or_else(|| "Account not found".to_string())?;

    calendar_start_sign_in(account.provider, app, state).await
}

#[tauri::command]
pub async fn calendar_fetch_events(
    date_from: String,
    date_to: String,
    account_ids: Option<Vec<String>>,
    app: AppHandle,
    _state: State<'_, CalendarState>,
) -> Result<Vec<CalendarEvent>, String> {
    let app_state = app.state::<AppState>();
    let pool = app_state.db_manager.pool();

    let mut query = "SELECT id, account_id, provider, title, start_time as start, end_time as end, is_all_day, location, organizer, attendees_count, join_url, join_provider, status, web_link FROM calendar_events_cache WHERE start_time >= ? AND start_time <= ?".to_string();
    if let Some(ref ids) = account_ids {
        if !ids.is_empty() {
            let placeholders = ids.iter().map(|_| "?").collect::<Vec<_>>().join(",");
            query.push_str(&format!(" AND account_id IN ({})", placeholders));
        }
    }
    query.push_str(" ORDER BY start_time ASC");

    let mut q = sqlx::query_as::<_, CalendarEvent>(&query)
        .bind(&date_from)
        .bind(&date_to);

    if let Some(ref ids) = account_ids {
        for id in ids {
            q = q.bind(id);
        }
    }

    let events = q.fetch_all(pool).await.unwrap_or_default();
    Ok(events)
}
