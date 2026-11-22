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
        let accounts = sqlx::query_as::<_, CalendarAccount>(
            "SELECT id, provider, email, display_name, color, connected_at, last_sync_at, status FROM calendar_accounts WHERE status != 'deleted'",
        )
        .fetch_all(pool)
        .await
        .unwrap_or_default();

        log::info!("Calendar startup: restored {} account(s) from SQLite", accounts.len());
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
            let has_token = token_store::get_tokens(&acc.provider, &acc.id).is_some();
            log::debug!("Calendar startup: account={} provider={} has_tokens={}", acc.id, acc.provider, has_token);
        }
    }
}
