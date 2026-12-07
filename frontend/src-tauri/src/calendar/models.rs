// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct CalendarAccount {
    pub id: String,
    pub provider: String, // "google" | "microsoft"
    pub email: String,
    pub display_name: String,
    pub color: String,
    pub connected_at: String,
    pub last_sync_at: Option<String>,
    pub status: String, // "active" | "reconnect_needed" | "keychain_locked" | "store_error"
    #[sqlx(default)]
    #[serde(default)]
    pub status_reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CalendarProvidersConfig {
    pub google_configured: bool,
    pub microsoft_configured: bool,
    pub google_client_id: Option<String>,
    pub microsoft_client_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct CalendarEvent {
    pub id: String,
    pub account_id: String,
    pub provider: String,
    pub title: String,
    pub start: String, // ISO UTC
    pub end: String,   // ISO UTC
    pub is_all_day: bool,
    pub location: Option<String>,
    pub organizer: Option<String>,
    pub attendees_count: i64,
    pub join_url: Option<String>,
    pub join_provider: Option<String>, // "meet" | "teams" | "zoom" | "webex" | "other"
    pub status: String,                // "confirmed" | "tentative" | "cancelled"
    pub web_link: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CalendarSignInResult {
    pub provider: String,
    pub ok: bool,
    pub account: Option<CalendarAccount>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoredTokens {
    pub access_token: String,
    pub refresh_token: Option<String>,
    pub expires_at: i64, // Unix timestamp in seconds
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RefreshError {
    InvalidGrant {
        code: String,
        description: String,
        reason_display: String,
    },
    InvalidClient(String),
    Transient(String),
}

impl std::fmt::Display for RefreshError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            RefreshError::InvalidGrant { reason_display, .. } => write!(f, "{}", reason_display),
            RefreshError::InvalidClient(s) => write!(f, "Invalid client: {}", s),
            RefreshError::Transient(s) => write!(f, "Transient error: {}", s),
        }
    }
}
