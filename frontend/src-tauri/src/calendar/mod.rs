pub mod commands;
pub mod google;
pub mod keychain;
pub mod microsoft;
pub mod models;
pub mod normalization;
pub mod oauth;

use dashmap::DashMap;
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::{oneshot, Mutex, RwLock};

use models::CalendarEvent;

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
