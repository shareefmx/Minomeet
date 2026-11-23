pub mod commands;
pub mod google;
pub mod keychain;
pub mod microsoft;
pub mod models;
pub mod normalization;
pub mod oauth;
pub mod token_store;

use dashmap::DashMap;
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::{oneshot, Mutex, RwLock};

use models::{CalendarAccount, CalendarEvent};
use tauri::{AppHandle, Manager};
use crate::state::AppState;

pub struct CalendarState {
    pub client: reqwest::Client,
    pub active_signin: Arc<Mutex<Option<oneshot::Sender<()>>>>,
    pub refresh_locks: Arc<DashMap<String, Arc<Mutex<()>>>>,
    pub cached_events: Arc<RwLock<HashMap<String, Vec<CalendarEvent>>>>,
}

impl CalendarState {
    pub fn new() -> Self {
        Self {
            client: reqwest::Client::builder()
                .timeout(std::time::Duration::from_secs(15))
                .build()
                .unwrap_or_else(|_| reqwest::Client::new()),
            active_signin: Arc::new(Mutex::new(None)),
            refresh_locks: Arc::new(DashMap::new()),
            cached_events: Arc::new(RwLock::new(HashMap::new())),
        }
    }
}

pub async fn init_startup_accounts(app: &AppHandle) {
    if let Some(app_state) = app.try_state::<AppState>() {
        let pool = app_state.db_manager.pool();

        // Ensure status_reason column exists safely
        let _ = sqlx::query("ALTER TABLE calendar_accounts ADD COLUMN status_reason TEXT")
            .execute(pool)
            .await;

        let accounts = sqlx::query_as::<_, CalendarAccount>(
            "SELECT id, provider, email, display_name, color, connected_at, last_sync_at, status, status_reason FROM calendar_accounts WHERE status != 'deleted'",
        )
        .fetch_all(pool)
        .await
        .unwrap_or_default();

        log::info!("Calendar startup: restored {} account(s) from SQLite", accounts.len());
        let now = chrono::Utc::now().timestamp();

        for acc in &accounts {
            // Attempt one-time migration from legacy keychain item to default encrypted file if present
            if !token_store::is_use_system_keychain() {
                token_store::migrate_keychain_to_encrypted_file(
                    keychain::get_backend().as_ref(),
                    &token_store::DEFAULT_ENCRYPTED_STORE,
                    &acc.provider,
                    &acc.id,
                );
            }

            match token_store::get_tokens_result(&acc.provider, &acc.id) {
                Ok(Some(tokens)) => {
                    let has_rt = tokens.refresh_token.is_some();
                    let rt_len = tokens.refresh_token.as_ref().map(|s| s.len()).unwrap_or(0);
                    let remaining = tokens.expires_at - now;
                    log::info!(
                        "Calendar startup account: id={}, provider={}, email={}, access_tok_len={}, has_rt={}, rt_len={}, expires_in_secs={}, status={}",
                        acc.id, acc.provider, acc.email, tokens.access_token.len(), has_rt, rt_len, remaining, acc.status
                    );

                    let is_revoked = acc.status_reason.as_deref().map_or(false, |r| r.contains("revoked") || r.contains("expired (testing mode"));
                    if has_rt && (!is_revoked || acc.status != "reconnect_needed") {
                        if acc.status != "active" || acc.status_reason.is_some() {
                            log::info!("Calendar startup: restoring account {} ({}) to active", acc.email, acc.provider);
                            let _ = commands::update_account_status(pool, &acc.id, "active", None).await;
                        }
                    }
                }
                Ok(None) => {
                    log::warn!(
                        "Calendar startup account: id={}, provider={}, email={}, tokens NOT found in store",
                        acc.id, acc.provider, acc.email
                    );
                }
                Err(e) => {
                    log::warn!(
                        "Calendar startup account: id={}, provider={}, email={}, token store read error: {}",
                        acc.id, acc.provider, acc.email, e
                    );
                }
            }
        }

        // Proactively refresh tokens for any accounts expiring soon in the background (non-blocking)
        let app_handle = app.clone();
        tauri::async_runtime::spawn(async move {
            if let Some(cal_state) = app_handle.try_state::<CalendarState>() {
                commands::proactive_refresh_accounts(&app_handle, &cal_state).await;
            }
        });
    }
}
