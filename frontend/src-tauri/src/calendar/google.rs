// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use chrono::Utc;
use log::{info, warn};
use reqwest::Client;
use serde::Deserialize;
use std::collections::HashMap;
use url::Url;

use super::models::{CalendarAccount, CalendarEvent, RefreshError, StoredTokens};
use super::normalization::{extract_join_url_from_text, sanitize_join_url};
use super::oauth::PkcePair;

const GOOGLE_TOKEN_ENDPOINT: &str = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_ENDPOINT: &str = "https://openidconnect.googleapis.com/v1/userinfo";
const GOOGLE_IDENTITY_SCOPES: [&str; 3] = [
    "openid",
    "https://www.googleapis.com/auth/userinfo.email",
    "https://www.googleapis.com/auth/userinfo.profile",
];
const GOOGLE_CALENDAR_SCOPES: [&str; 1] = ["https://www.googleapis.com/auth/calendar.readonly"];

fn requested_google_scopes() -> String {
    GOOGLE_IDENTITY_SCOPES
        .into_iter()
        .chain(GOOGLE_CALENDAR_SCOPES)
        .collect::<Vec<_>>()
        .join(" ")
}

pub fn load_from_env_file(key: &str) -> Option<String> {
    if let Ok(val) = std::env::var(key) {
        let trimmed = val.trim();
        if !trimmed.is_empty() {
            return Some(trimmed.to_string());
        }
    }

    let mut candidate_paths = Vec::new();

    // 1. From current working directory up 5 parents
    if let Ok(cwd) = std::env::current_dir() {
        let mut curr = Some(cwd.as_path());
        for _ in 0..5 {
            if let Some(dir) = curr {
                candidate_paths.push(dir.join(".env"));
                candidate_paths.push(dir.join(".env.local"));
                candidate_paths.push(dir.join("frontend").join(".env"));
                candidate_paths.push(dir.join("frontend").join(".env.local"));
                candidate_paths.push(dir.join("frontend").join("src-tauri").join(".env"));
                candidate_paths.push(dir.join("src-tauri").join(".env"));
                curr = dir.parent();
            } else {
                break;
            }
        }
    }

    // 2. From executable location up 5 parents
    if let Ok(exe) = std::env::current_exe() {
        let mut curr = exe.parent();
        for _ in 0..5 {
            if let Some(dir) = curr {
                candidate_paths.push(dir.join(".env"));
                candidate_paths.push(dir.join(".env.local"));
                candidate_paths.push(dir.join("frontend").join(".env"));
                candidate_paths.push(dir.join("frontend").join(".env.local"));
                candidate_paths.push(dir.join("frontend").join("src-tauri").join(".env"));
                candidate_paths.push(dir.join("src-tauri").join(".env"));
                curr = dir.parent();
            } else {
                break;
            }
        }
    }

    // 3. From app data dir
    if let Some(data_dir) = dirs::data_dir() {
        candidate_paths.push(data_dir.join("ai.minomeet.desktop").join(".env"));
        candidate_paths.push(data_dir.join("ai.minomeet.desktop").join(".env.local"));
    }

    // 4. From user home
    if let Some(home) = dirs::home_dir() {
        candidate_paths.push(home.join(".minomeet").join(".env"));
        candidate_paths.push(home.join(".minomeet").join(".env.local"));
    }

    for path in &candidate_paths {
        if let Ok(content) = std::fs::read_to_string(path) {
            if let Some(found) = parse_env_value(&content, key) {
                return Some(found);
            }
        }
    }
    None
}

pub(crate) fn non_empty(value: Option<&str>) -> Option<String> {
    value
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

pub(crate) fn parse_env_value(content: &str, key: &str) -> Option<String> {
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let trimmed = trimmed.strip_prefix("export ").map(str::trim).unwrap_or(trimmed);
        let Some((k, v)) = trimmed.split_once('=') else {
            continue;
        };
        if k.trim() == key {
            let unquoted = v.trim().trim_matches('"').trim_matches('\'').trim();
            if !unquoted.is_empty() {
                return Some(unquoted.to_string());
            }
        }
    }
    None
}

pub(crate) fn resolve_config_value(
    primary_key: &str,
    legacy_key: &str,
    compiled_primary: Option<&str>,
    compiled_legacy: Option<&str>,
) -> Option<String> {
    resolve_config_value_with(
        |k| std::env::var(k).ok(),
        compiled_primary,
        compiled_legacy,
        load_from_env_file,
        primary_key,
        legacy_key,
    )
}

pub(crate) fn resolve_config_value_with<FEnv, FFile>(
    env_lookup: FEnv,
    compiled_primary: Option<&str>,
    compiled_legacy: Option<&str>,
    file_lookup: FFile,
    primary_key: &str,
    legacy_key: &str,
) -> Option<String>
where
    FEnv: Fn(&str) -> Option<String>,
    FFile: Fn(&str) -> Option<String>,
{
    env_lookup(primary_key)
        .and_then(|v| non_empty(Some(&v)))
        .or_else(|| env_lookup(legacy_key).and_then(|v| non_empty(Some(&v))))
        .or_else(|| non_empty(compiled_primary))
        .or_else(|| non_empty(compiled_legacy))
        .or_else(|| file_lookup(primary_key).and_then(|v| non_empty(Some(&v))))
        .or_else(|| file_lookup(legacy_key).and_then(|v| non_empty(Some(&v))))
}

pub(crate) fn missing_oauth_config_error(provider: &str, dev_detail: &str) -> String {
    missing_oauth_config_error_for_mode(provider, dev_detail, cfg!(debug_assertions))
}

pub(crate) fn missing_oauth_config_error_for_mode(
    provider: &str,
    dev_detail: &str,
    is_dev: bool,
) -> String {
    if is_dev {
        format!("{} sign-in is not configured. {}", provider, dev_detail)
    } else {
        format!("This build has no {} sign-in configured", provider)
    }
}

pub fn get_client_id() -> Option<String> {
    resolve_config_value(
        "MINOMEET_GOOGLE_CLIENT_ID",
        "GOOGLE_CLIENT_ID",
        crate::build_config::MINOMEET_GOOGLE_CLIENT_ID,
        option_env!("GOOGLE_CLIENT_ID"),
    )
}

pub fn get_client_secret() -> Option<String> {
    resolve_config_value(
        "MINOMEET_GOOGLE_CLIENT_SECRET",
        "GOOGLE_CLIENT_SECRET",
        crate::build_config::MINOMEET_GOOGLE_CLIENT_SECRET,
        option_env!("GOOGLE_CLIENT_SECRET"),
    )
}

pub fn is_configured() -> bool {
    get_client_id().is_some() && get_client_secret().is_some()
}

#[derive(Clone, Copy)]
struct GoogleOAuthCredentials<'a> {
    client_id: &'a str,
    client_secret: &'a str,
}

#[derive(Clone, Copy)]
struct GoogleOAuthEndpoints<'a> {
    token: &'a str,
    userinfo: &'a str,
}

const GOOGLE_OAUTH_ENDPOINTS: GoogleOAuthEndpoints<'static> = GoogleOAuthEndpoints {
    token: GOOGLE_TOKEN_ENDPOINT,
    userinfo: GOOGLE_USERINFO_ENDPOINT,
};

fn authorization_code_token_params<'a>(
    client_id: &'a str,
    client_secret: Option<&'a str>,
    code: &'a str,
    code_verifier: &'a str,
    redirect_uri: &'a str,
) -> HashMap<&'static str, &'a str> {
    let mut params = HashMap::from([
        ("client_id", client_id),
        ("code", code),
        ("code_verifier", code_verifier),
        ("grant_type", "authorization_code"),
        ("redirect_uri", redirect_uri),
    ]);
    if let Some(secret) = client_secret
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        params.insert("client_secret", secret);
    }
    params
}

fn refresh_token_params<'a>(
    client_id: &'a str,
    client_secret: Option<&'a str>,
    refresh_token: &'a str,
) -> HashMap<&'static str, &'a str> {
    let mut params = HashMap::from([
        ("client_id", client_id),
        ("refresh_token", refresh_token),
        ("grant_type", "refresh_token"),
    ]);
    if let Some(secret) = client_secret
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        params.insert("client_secret", secret);
    }
    params
}

pub fn build_redirect_uri(port: u16) -> String {
    // Google Desktop OAuth loopback redirects use the IP and ephemeral port only.
    format!("http://127.0.0.1:{}", port)
}

pub fn build_auth_url(redirect_uri: &str, state: &str, pkce: &PkcePair) -> Result<String, String> {
    let client_id = get_client_id().ok_or_else(|| {
        missing_oauth_config_error(
            "Google",
            "Please set MINOMEET_GOOGLE_CLIENT_ID and MINOMEET_GOOGLE_CLIENT_SECRET.",
        )
    })?;
    get_client_secret().ok_or_else(|| {
        missing_oauth_config_error(
            "Google",
            "Please set MINOMEET_GOOGLE_CLIENT_ID and MINOMEET_GOOGLE_CLIENT_SECRET.",
        )
    })?;
    build_auth_url_for_client(&client_id, redirect_uri, state, pkce)
}

pub fn build_auth_url_for_client(
    client_id: &str,
    redirect_uri: &str,
    state: &str,
    pkce: &PkcePair,
) -> Result<String, String> {
    let mut url = Url::parse("https://accounts.google.com/o/oauth2/v2/auth")
        .map_err(|e| format!("Failed to parse Google auth URL: {}", e))?;

    url.query_pairs_mut()
        .append_pair("client_id", client_id)
        .append_pair("redirect_uri", redirect_uri)
        .append_pair("response_type", "code")
        .append_pair("scope", &requested_google_scopes())
        // Avoid carrying scopes from any earlier authorization into the new token.
        .append_pair("include_granted_scopes", "false")
        .append_pair("state", state)
        .append_pair("code_challenge", &pkce.code_challenge)
        .append_pair("code_challenge_method", "S256")
        .append_pair("access_type", "offline")
        .append_pair("prompt", "consent")
        .append_pair("hl", "en");

    Ok(url.to_string())
}

#[derive(Deserialize)]
struct GoogleTokenResponse {
    access_token: String,
    expires_in: i64,
    refresh_token: Option<String>,
}

#[derive(Deserialize)]
struct GoogleTokenErrorResponse {
    error: Option<String>,
    error_description: Option<String>,
}

fn google_token_exchange_error(status: u16, body: &str) -> String {
    let response = serde_json::from_str::<GoogleTokenErrorResponse>(body).ok();
    let description = response
        .as_ref()
        .and_then(|response| response.error_description.as_deref())
        .unwrap_or_default();

    if description.to_ascii_lowercase().contains("client_secret is missing") {
        return "Google rejected the token exchange because this OAuth client requires its matching client secret. Configure MINOMEET_GOOGLE_CLIENT_SECRET for the same Desktop app client as MINOMEET_GOOGLE_CLIENT_ID, then rebuild. Keep PKCE enabled and do not use a Web application client for the desktop app.".to_string();
    }

    let error_code = response
        .and_then(|response| response.error)
        .map(|code| {
            code.chars()
                .filter(|character| character.is_ascii_alphanumeric() || *character == '_')
                .take(48)
                .collect::<String>()
        })
        .filter(|code| !code.is_empty())
        .unwrap_or_else(|| "unknown_error".to_string());

    format!(
        "Google token exchange failed (HTTP {}, {}). Verify the Desktop OAuth client ID, PKCE verifier, and loopback redirect URI, then retry.",
        status, error_code
    )
}

#[derive(Deserialize)]
struct GoogleUserInfo {
    sub: String,
    email: String,
    email_verified: Option<bool>,
    name: Option<String>,
}

fn validate_google_user_info(user_info: &GoogleUserInfo) -> Result<(), String> {
    if user_info.sub.trim().is_empty() {
        return Err("Google returned an invalid user profile. Please retry sign-in.".to_string());
    }
    if user_info.email.trim().is_empty() || user_info.email_verified != Some(true) {
        return Err("Google did not return a verified email address. Please review your Google account and retry sign-in.".to_string());
    }
    Ok(())
}

pub async fn exchange_code_for_tokens(
    client: &Client,
    code: &str,
    code_verifier: &str,
    redirect_uri: &str,
) -> Result<(StoredTokens, CalendarAccount), String> {
    let client_id = get_client_id().ok_or_else(|| {
        missing_oauth_config_error(
            "Google",
            "Please set MINOMEET_GOOGLE_CLIENT_ID and MINOMEET_GOOGLE_CLIENT_SECRET.",
        )
    })?;
    let client_secret = get_client_secret().ok_or_else(|| {
        missing_oauth_config_error(
            "Google",
            "Please set MINOMEET_GOOGLE_CLIENT_ID and MINOMEET_GOOGLE_CLIENT_SECRET.",
        )
    })?;
    exchange_code_for_tokens_with_config(
        client,
        GoogleOAuthCredentials {
            client_id: &client_id,
            client_secret: &client_secret,
        },
        code,
        code_verifier,
        redirect_uri,
        GOOGLE_OAUTH_ENDPOINTS,
    )
    .await
}

async fn exchange_code_for_tokens_with_config(
    client: &Client,
    credentials: GoogleOAuthCredentials<'_>,
    code: &str,
    code_verifier: &str,
    redirect_uri: &str,
    endpoints: GoogleOAuthEndpoints<'_>,
) -> Result<(StoredTokens, CalendarAccount), String> {
    let params = authorization_code_token_params(
        credentials.client_id,
        Some(credentials.client_secret),
        code,
        code_verifier,
        redirect_uri,
    );

    let res = client
        .post(endpoints.token)
        .form(&params)
        .send()
        .await
        .map_err(|e| format!("Network error exchanging code with Google: {}", e))?;

    if !res.status().is_success() {
        let status = res.status().as_u16();
        let err_body = res.text().await.unwrap_or_default();
        return Err(google_token_exchange_error(status, &err_body));
    }

    let token_data: GoogleTokenResponse = res
        .json()
        .await
        .map_err(|e| format!("Failed to parse Google token response: {}", e))?;

    if token_data.access_token.trim().is_empty() || token_data.expires_in <= 0 {
        return Err("Google returned an invalid token response. Please retry sign-in.".to_string());
    }

    let refresh_token = match token_data.refresh_token {
        Some(ref rt) if !rt.trim().is_empty() => rt.clone(),
        _ => {
            return Err("No refresh token was issued by Google. Please reconnect your account and ensure offline consent is granted.".to_string());
        }
    };

    let now_ts = Utc::now().timestamp();
    let stored_tokens = StoredTokens {
        access_token: token_data.access_token.clone(),
        refresh_token: Some(refresh_token),
        expires_at: now_ts + token_data.expires_in,
    };

    // Fetch user profile from OpenID Connect userinfo
    let profile_res = client
        .get(endpoints.userinfo)
        .bearer_auth(&stored_tokens.access_token)
        .send()
        .await
        .map_err(|e| format!("Failed to fetch Google user profile: {}", e))?;

    if !profile_res.status().is_success() {
        return Err(format!(
            "Google user profile request failed (HTTP {}). Please retry sign-in.",
            profile_res.status().as_u16()
        ));
    }

    let user_info: GoogleUserInfo = profile_res
        .json()
        .await
        .map_err(|e| format!("Failed to parse userinfo from Google: {}", e))?;

    validate_google_user_info(&user_info)?;

    let account = CalendarAccount {
        id: format!("google-{}", user_info.sub),
        provider: "google".to_string(),
        email: user_info.email.clone(),
        display_name: user_info.name.unwrap_or(user_info.email),
        color: "#2563eb".to_string(),
        connected_at: Utc::now().to_rfc3339(),
        last_sync_at: None,
        status: "active".to_string(),
        status_reason: None,
    };

    Ok((stored_tokens, account))
}

pub async fn refresh_access_token(
    client: &Client,
    refresh_token: &str,
) -> Result<StoredTokens, RefreshError> {
    let client_id = match get_client_id() {
        Some(id) => id,
        None => {
            return Err(RefreshError::Transient(missing_oauth_config_error(
                "Google",
                "Please set MINOMEET_GOOGLE_CLIENT_ID and MINOMEET_GOOGLE_CLIENT_SECRET.",
            )))
        }
    };
    let client_secret = match get_client_secret() {
        Some(secret) => secret,
        None => {
            return Err(RefreshError::Transient(missing_oauth_config_error(
                "Google",
                "Please set MINOMEET_GOOGLE_CLIENT_ID and MINOMEET_GOOGLE_CLIENT_SECRET.",
            )))
        }
    };
    refresh_access_token_with_config(
        client,
        GoogleOAuthCredentials {
            client_id: &client_id,
            client_secret: &client_secret,
        },
        refresh_token,
        GOOGLE_TOKEN_ENDPOINT,
    )
    .await
}

async fn refresh_access_token_with_config(
    client: &Client,
    credentials: GoogleOAuthCredentials<'_>,
    refresh_token: &str,
    token_endpoint: &str,
) -> Result<StoredTokens, RefreshError> {
    let params = refresh_token_params(
        credentials.client_id,
        Some(credentials.client_secret),
        refresh_token,
    );

    log::debug!("Attempting Google token refresh");

    let res = client
        .post(token_endpoint)
        .form(&params)
        .send()
        .await
        .map_err(|e| {
            log::warn!("Network error refreshing Google token: {}", e);
            RefreshError::Transient(format!("Network error: {}", e))
        })?;

    let status = res.status();
    log::debug!("Google token refresh HTTP status: {}", status);

    if !status.is_success() {
        let err_text = res.text().await.unwrap_or_default();
        log::warn!(
            "Google token refresh failed with status {}: {}",
            status,
            err_text
        );

        if err_text.contains("invalid_grant") {
            let reason_display = if err_text.contains("revoked") {
                "Access revoked".to_string()
            } else {
                "Google refresh token expired (testing mode, 7 days)".to_string()
            };
            return Err(RefreshError::InvalidGrant {
                code: "invalid_grant".to_string(),
                description: err_text,
                reason_display,
            });
        }

        if err_text.contains("invalid_client") {
            return Err(RefreshError::InvalidClient(err_text));
        }

        if status.is_server_error() || status.as_u16() == 429 {
            return Err(RefreshError::Transient(format!(
                "Server error {}: {}",
                status, err_text
            )));
        }

        return Err(RefreshError::Transient(format!(
            "Google token refresh error {}: {}",
            status, err_text
        )));
    }

    let token_data: GoogleTokenResponse = res.json().await.map_err(|e| {
        RefreshError::Transient(format!("Failed to parse Google refresh response: {}", e))
    })?;

    let now_ts = Utc::now().timestamp();
    let rotated = token_data.refresh_token.is_some();
    log::info!(
        "Google token refresh successful: rotated_rt={}, expires_in={}",
        rotated,
        token_data.expires_in
    );

    Ok(StoredTokens {
        access_token: token_data.access_token,
        refresh_token: token_data
            .refresh_token
            .or_else(|| Some(refresh_token.to_string())),
        expires_at: now_ts + token_data.expires_in,
    })
}

fn token_for_revocation(tokens: &StoredTokens) -> &str {
    tokens
        .refresh_token
        .as_deref()
        .filter(|token| !token.trim().is_empty())
        .unwrap_or(&tokens.access_token)
}

pub async fn revoke_tokens(client: &Client, tokens: &StoredTokens) {
    let mut params = HashMap::new();
    params.insert("token", token_for_revocation(tokens));

    if let Err(e) = client
        .post("https://oauth2.googleapis.com/revoke")
        .form(&params)
        .send()
        .await
    {
        warn!("Failed to revoke token at Google: {}", e);
    } else {
        info!("Successfully revoked token at Google");
    }
}

#[derive(Deserialize)]
pub struct GoogleEventsListResponse {
    pub items: Option<Vec<GoogleEventItem>>,
    #[serde(rename = "nextPageToken")]
    pub next_page_token: Option<String>,
}

#[derive(Deserialize)]
pub struct GoogleEventItem {
    pub id: String,
    pub summary: Option<String>,
    pub description: Option<String>,
    pub location: Option<String>,
    pub start: Option<GoogleEventDateTime>,
    pub end: Option<GoogleEventDateTime>,
    pub status: Option<String>,
    #[serde(rename = "htmlLink")]
    pub html_link: Option<String>,
    #[serde(rename = "hangoutLink")]
    pub hangout_link: Option<String>,
    pub organizer: Option<GoogleOrganizer>,
    pub attendees: Option<Vec<GoogleAttendee>>,
    #[serde(rename = "conferenceData")]
    pub conference_data: Option<GoogleConferenceData>,
}

#[derive(Deserialize)]
pub struct GoogleEventDateTime {
    pub date: Option<String>,
    #[serde(rename = "dateTime")]
    pub date_time: Option<String>,
}

#[derive(Deserialize)]
pub struct GoogleOrganizer {
    pub email: Option<String>,
    #[serde(rename = "displayName")]
    pub display_name: Option<String>,
}

#[derive(Deserialize)]
pub struct GoogleAttendee {
    pub email: Option<String>,
}

#[derive(Deserialize)]
pub struct GoogleConferenceData {
    #[serde(rename = "entryPoints")]
    pub entry_points: Option<Vec<GoogleEntryPoint>>,
}

#[derive(Deserialize)]
pub struct GoogleEntryPoint {
    #[serde(rename = "entryPointType")]
    pub entry_point_type: Option<String>,
    pub uri: Option<String>,
}

pub fn parse_retry_after(headers: &reqwest::header::HeaderMap) -> Option<u64> {
    headers
        .get("Retry-After")
        .and_then(|h| h.to_str().ok())
        .and_then(|s| s.parse::<u64>().ok())
}

fn normalize_event_item(
    item: GoogleEventItem,
    account_id: &str,
    time_min: &str,
    time_max: &str,
) -> CalendarEvent {
    let is_all_day = item.start.as_ref().and_then(|s| s.date.as_ref()).is_some();
    let start_iso = match &item.start {
        Some(s) => {
            if let Some(ref dt) = s.date_time {
                dt.clone()
            } else if let Some(ref d) = s.date {
                format!("{}T00:00:00Z", d)
            } else {
                time_min.to_string()
            }
        }
        None => time_min.to_string(),
    };
    let end_iso = match &item.end {
        Some(e) => {
            if let Some(ref dt) = e.date_time {
                dt.clone()
            } else if let Some(ref d) = e.date {
                format!("{}T23:59:59Z", d)
            } else {
                time_max.to_string()
            }
        }
        None => time_max.to_string(),
    };

    let mut detected_join = None;
    if let Some(ref conf) = item.conference_data {
        if let Some(ref eps) = conf.entry_points {
            for ep in eps {
                if let Some(ref uri) = ep.uri {
                    if let Some(sanitized) = sanitize_join_url(uri) {
                        detected_join = Some(sanitized);
                        break;
                    }
                }
            }
        }
    }
    if detected_join.is_none() {
        if let Some(ref hl) = item.hangout_link {
            if let Some(sanitized) = sanitize_join_url(hl) {
                detected_join = Some(sanitized);
            }
        }
    }
    if detected_join.is_none() {
        let search_blob = format!(
            "{} {}",
            item.location.as_deref().unwrap_or(""),
            item.description.as_deref().unwrap_or("")
        );
        detected_join = extract_join_url_from_text(&search_blob);
    }
    let (join_url, join_provider) = match detected_join {
        Some((url, provider)) => (Some(url), Some(provider)),
        None => (None, None),
    };
    let status = match item.status.as_deref() {
        Some("cancelled") => "cancelled",
        Some("tentative") => "tentative",
        _ => "confirmed",
    };
    let attendees_count = item.attendees.map(|attendees| attendees.len() as i64).unwrap_or(0);
    let organizer = item.organizer.and_then(|organizer| organizer.display_name.or(organizer.email));

    CalendarEvent {
        id: format!("{}_{}", account_id, item.id),
        account_id: account_id.to_string(),
        provider: "google".to_string(),
        title: item.summary.unwrap_or_else(|| "Untitled Meeting".to_string()),
        start: start_iso,
        end: end_iso,
        is_all_day,
        location: item.location,
        organizer,
        attendees_count,
        join_url,
        join_provider,
        status: status.to_string(),
        web_link: item.html_link,
    }
}

pub async fn fetch_events(
    client: &Client,
    access_token: &str,
    account_id: &str,
    time_min: &str,
    time_max: &str,
) -> Result<Vec<CalendarEvent>, String> {
    fetch_events_from_endpoint(
        client,
        "https://www.googleapis.com/calendar/v3/calendars/primary/events",
        access_token,
        account_id,
        time_min,
        time_max,
    )
    .await
}

async fn fetch_events_from_endpoint(
    client: &Client,
    endpoint: &str,
    access_token: &str,
    account_id: &str,
    time_min: &str,
    time_max: &str,
) -> Result<Vec<CalendarEvent>, String> {
    let mut events = Vec::new();
    let mut page_token: Option<String> = None;

    loop {
        let mut req = client
            .get(endpoint)
            .bearer_auth(access_token)
            .query(&[
                ("timeMin", time_min),
                ("timeMax", time_max),
                ("singleEvents", "true"),
                ("orderBy", "startTime"),
                ("maxResults", "250"),
            ]);

        if let Some(ref pt) = page_token {
            req = req.query(&[("pageToken", pt.as_str())]);
        }

        let res = req.send().await.map_err(|e| format!("Google Calendar API request failed: {}", e))?;

        let status = res.status();
        if status.as_u16() == 401 {
            return Err("UNAUTHORIZED_401".to_string());
        }
        if status.as_u16() == 429 {
            let retry_after = parse_retry_after(res.headers()).unwrap_or(5);
            return Err(format!("RATE_LIMITED_429: Retry after {} seconds", retry_after));
        }

        if !status.is_success() {
            let err_body = res.text().await.unwrap_or_default();
            return Err(format!("Google Calendar API error (status {}): {}", status, err_body));
        }

        let data: GoogleEventsListResponse = res.json().await.map_err(|e| format!("Failed to parse Google events: {}", e))?;

        if let Some(items) = data.items {
            for item in items {
                events.push(normalize_event_item(item, account_id, time_min, time_max));
            }
        }

        match data.next_page_token {
            Some(token) if !token.trim().is_empty() => {
                page_token = Some(token);
            }
            _ => break,
        }
    }

    Ok(events)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct GoogleOAuthEnvGuard {
        previous: Vec<(&'static str, Option<std::ffi::OsString>)>,
    }

    impl GoogleOAuthEnvGuard {
        fn new() -> Self {
            let keys = [
                "MINOMEET_GOOGLE_CLIENT_ID",
                "GOOGLE_CLIENT_ID",
                "MINOMEET_GOOGLE_CLIENT_SECRET",
                "GOOGLE_CLIENT_SECRET",
            ];
            let previous = keys
                .into_iter()
                .map(|key| (key, std::env::var_os(key)))
                .collect();
            let guard = Self { previous };
            guard.configure(None, None);
            guard
        }

        fn configure(&self, client_id: Option<&str>, client_secret: Option<&str>) {
            for (key, value) in [
                ("MINOMEET_GOOGLE_CLIENT_ID", client_id),
                ("GOOGLE_CLIENT_ID", None),
                ("MINOMEET_GOOGLE_CLIENT_SECRET", client_secret),
                ("GOOGLE_CLIENT_SECRET", None),
            ] {
                if let Some(value) = value {
                    std::env::set_var(key, value);
                } else {
                    std::env::remove_var(key);
                }
            }
        }
    }

    impl Drop for GoogleOAuthEnvGuard {
        fn drop(&mut self) {
            for (key, value) in &self.previous {
                if let Some(value) = value {
                    std::env::set_var(key, value);
                } else {
                    std::env::remove_var(key);
                }
            }
        }
    }

    async fn event_response_server(
        responses: Vec<(u16, &'static str, &'static str, &'static str)>,
    ) -> (
        String,
        std::sync::Arc<std::sync::Mutex<Vec<String>>>,
        tokio::task::JoinHandle<()>,
    ) {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        use tokio::net::TcpListener;

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let endpoint = format!("http://{}/events", listener.local_addr().unwrap());
        let requests = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let captured = std::sync::Arc::clone(&requests);
        let task = tokio::spawn(async move {
            for (status, reason, headers, body) in responses {
                let (mut socket, _) = listener.accept().await.unwrap();
                let mut buffer = [0_u8; 8192];
                let read = socket.read(&mut buffer).await.unwrap();
                captured
                    .lock()
                    .unwrap()
                    .push(String::from_utf8_lossy(&buffer[..read]).to_string());
                let response = format!(
                    "HTTP/1.1 {status} {reason}\r\nContent-Length: {}\r\nConnection: close\r\n{headers}\r\n{body}",
                    body.len()
                );
                socket.write_all(response.as_bytes()).await.unwrap();
            }
        });
        (endpoint, requests, task)
    }

    #[test]
    fn google_desktop_token_requests_include_client_secret_and_retain_pkce() {
        let redirect_uri = build_redirect_uri(43210);
        assert_eq!(redirect_uri, "http://127.0.0.1:43210");
        let code_params = authorization_code_token_params(
            "public-client-id",
            Some("desktop-client-secret"),
            "authorization-code",
            "pkce-verifier",
            &redirect_uri,
        );
        assert_eq!(code_params.get("client_id"), Some(&"public-client-id"));
        assert_eq!(
            code_params.get("client_secret"),
            Some(&"desktop-client-secret")
        );
        assert_eq!(code_params.get("code_verifier"), Some(&"pkce-verifier"));
        assert_eq!(code_params.get("grant_type"), Some(&"authorization_code"));
        let refresh_params = refresh_token_params(
            "public-client-id",
            Some("desktop-client-secret"),
            "refresh-token",
        );
        assert_eq!(refresh_params.get("client_id"), Some(&"public-client-id"));
        assert_eq!(
            refresh_params.get("client_secret"),
            Some(&"desktop-client-secret")
        );
        assert_eq!(refresh_params.get("refresh_token"), Some(&"refresh-token"));
        assert_eq!(refresh_params.get("grant_type"), Some(&"refresh_token"));
        let blank_secret_params = authorization_code_token_params(
            "public-client-id",
            Some("   "),
            "authorization-code",
            "pkce-verifier",
            &redirect_uri,
        );
        assert!(!blank_secret_params.contains_key("client_secret"));
    }

    #[tokio::test]
    async fn google_oauth_configuration_requires_client_id_and_matching_secret() {
        let env = GoogleOAuthEnvGuard::new();
        let client = Client::new();
        let pkce = PkcePair {
            code_verifier: "test-verifier".to_string(),
            code_challenge: "test-challenge".to_string(),
        };

        let build_has_client_id = get_client_id().is_some();
        let build_has_client_secret = get_client_secret().is_some();
        if !build_has_client_id {
            assert!(!is_configured());
            assert!(build_auth_url("http://127.0.0.1:43210", "state", &pkce).is_err());
            assert!(exchange_code_for_tokens(
                &client,
                "authorization-code",
                &pkce.code_verifier,
                "http://127.0.0.1:43210",
            )
            .await
            .is_err());
            assert!(matches!(
                refresh_access_token(&client, "refresh-token").await,
                Err(RefreshError::Transient(_))
            ));
        }

        if !build_has_client_secret {
            env.configure(Some("test-google-client-id"), None);
            assert_eq!(get_client_secret(), None);
            assert!(!is_configured());
            assert!(build_auth_url("http://127.0.0.1:43210", "state", &pkce).is_err());
            assert!(exchange_code_for_tokens(
                &client,
                "authorization-code",
                &pkce.code_verifier,
                "http://127.0.0.1:43210",
            )
            .await
            .is_err());
            assert!(matches!(
                refresh_access_token(&client, "refresh-token").await,
                Err(RefreshError::Transient(_))
            ));
        }

        env.configure(
            Some("test-google-client-id"),
            Some("test-google-client-secret"),
        );
        assert_eq!(
            get_client_secret().as_deref(),
            Some("test-google-client-secret")
        );
        assert!(is_configured());
        let auth_url =
            Url::parse(&build_auth_url("http://127.0.0.1:43210", "state", &pkce).unwrap()).unwrap();
        assert_eq!(
            auth_url.query_pairs().find(|(key, _)| key == "client_id"),
            Some(("client_id".into(), "test-google-client-id".into()))
        );
    }

    #[tokio::test]
    async fn google_code_exchange_posts_secret_and_pkce_then_verifies_profile() {
        let (endpoint, requests, server) = event_response_server(vec![
            (
                200,
                "OK",
                "Content-Type: application/json\r\n",
                r#"{"access_token":"access-token","expires_in":3600,"refresh_token":"refresh-token"}"#,
            ),
            (
                200,
                "OK",
                "Content-Type: application/json\r\n",
                r#"{"sub":"google-user","email":"owner@example.test","email_verified":true,"name":"Owner"}"#,
            ),
        ])
        .await;

        let (tokens, account) = exchange_code_for_tokens_with_config(
            &Client::new(),
            GoogleOAuthCredentials {
                client_id: "public-client-id",
                client_secret: "desktop-client-secret",
            },
            "authorization-code",
            "pkce-verifier",
            "http://127.0.0.1:43210",
            GoogleOAuthEndpoints {
                token: &endpoint,
                userinfo: &endpoint,
            },
        )
        .await
        .unwrap();
        server.await.unwrap();

        assert_eq!(tokens.access_token, "access-token");
        assert_eq!(tokens.refresh_token.as_deref(), Some("refresh-token"));
        assert_eq!(account.id, "google-google-user");
        assert_eq!(account.email, "owner@example.test");

        let requests = requests.lock().unwrap();
        assert_eq!(requests.len(), 2);
        let token_request = requests[0].to_ascii_lowercase();
        assert!(token_request.contains("client_id=public-client-id"));
        assert!(token_request.contains("client_secret=desktop-client-secret"));
        assert!(token_request.contains("code=authorization-code"));
        assert!(token_request.contains("code_verifier=pkce-verifier"));
        assert!(token_request.contains("grant_type=authorization_code"));
        assert!(token_request.contains("redirect_uri=http%3a%2f%2f127.0.0.1%3a43210"));
        assert!(requests[1]
            .to_ascii_lowercase()
            .contains("authorization: bearer access-token"));
    }

    #[tokio::test]
    async fn google_refresh_posts_client_secret_and_preserves_existing_refresh_token() {
        let (endpoint, requests, server) = event_response_server(vec![(
            200,
            "OK",
            "Content-Type: application/json\r\n",
            r#"{"access_token":"new-access-token","expires_in":3600}"#,
        )])
        .await;

        let tokens = refresh_access_token_with_config(
            &Client::new(),
            GoogleOAuthCredentials {
                client_id: "public-client-id",
                client_secret: "desktop-client-secret",
            },
            "existing-refresh-token",
            &endpoint,
        )
        .await
        .unwrap();
        server.await.unwrap();

        assert_eq!(tokens.access_token, "new-access-token");
        assert_eq!(
            tokens.refresh_token.as_deref(),
            Some("existing-refresh-token")
        );
        let requests = requests.lock().unwrap();
        assert_eq!(requests.len(), 1);
        let token_request = requests[0].to_ascii_lowercase();
        assert!(token_request.contains("client_id=public-client-id"));
        assert!(token_request.contains("client_secret=desktop-client-secret"));
        assert!(token_request.contains("refresh_token=existing-refresh-token"));
        assert!(token_request.contains("grant_type=refresh_token"));
    }

    #[test]
    fn google_client_secret_error_points_to_matching_desktop_config_without_echoing_body() {
        let error = google_token_exchange_error(
            400,
            r#"{"error":"invalid_request","error_description":"client_secret is missing","debug":"do-not-echo-this"}"#,
        );
        assert!(error.contains("MINOMEET_GOOGLE_CLIENT_SECRET"));
        assert!(error.contains("MINOMEET_GOOGLE_CLIENT_ID"));
        assert!(error.contains("Keep PKCE enabled"));
        assert!(!error.contains("do-not-echo-this"));
    }

    #[test]
    fn google_token_exchange_errors_do_not_log_or_return_raw_descriptions() {
        let error = google_token_exchange_error(
            400,
            r#"{"error":"invalid_grant","error_description":"private-response-details"}"#,
        );
        assert!(error.contains("HTTP 400, invalid_grant"));
        assert!(!error.contains("private-response-details"));
    }

    #[test]
    fn google_userinfo_requires_subject_and_verified_email() {
        let valid = GoogleUserInfo {
            sub: "google-user-subject".to_string(),
            email: "owner@example.test".to_string(),
            email_verified: Some(true),
            name: Some("Owner".to_string()),
        };
        assert!(validate_google_user_info(&valid).is_ok());

        let unverified = GoogleUserInfo {
            email_verified: Some(false),
            ..valid
        };
        assert!(validate_google_user_info(&unverified)
            .unwrap_err()
            .contains("verified email"));

        let missing_subject = GoogleUserInfo {
            sub: " ".to_string(),
            email: "owner@example.test".to_string(),
            email_verified: Some(true),
            name: None,
        };
        assert!(validate_google_user_info(&missing_subject)
            .unwrap_err()
            .contains("invalid user profile"));
    }

    #[test]
    fn google_desktop_client_secret_is_loaded_from_build_config_and_release_secrets() {
        let build_script = include_str!("../../build.rs");
        assert!(build_script.contains("MINOMEET_GOOGLE_CLIENT_SECRET"));
        assert!(build_script.contains("oauth_config.rs"));
        assert!(!build_script.contains("cargo:rustc-env="));

        let build_workflows = [
            include_str!("../../../../.github/workflows/build.yml"),
            include_str!("../../../../.github/workflows/build-macos.yml"),
            include_str!("../../../../.github/workflows/release.yml"),
        ];
        assert!(build_workflows
            .iter()
            .all(|workflow| workflow.contains("secrets.MINOMEET_GOOGLE_CLIENT_SECRET")));
    }

    #[test]
    fn test_google_auth_url_building() {
        let pkce = PkcePair {
            code_verifier: "verifier_123".to_string(),
            code_challenge: "challenge_456".to_string(),
        };
        let auth_url = build_auth_url_for_client(
            "mock-google-client-id",
            "http://127.0.0.1:8080",
            "xyzstate",
            &pkce,
        )
        .unwrap();
        let parsed = Url::parse(&auth_url).unwrap();
        let params: std::collections::HashMap<String, String> = parsed
            .query_pairs()
            .map(|(key, value)| (key.into_owned(), value.into_owned()))
            .collect();
        let actual_scopes: Vec<&str> = params["scope"].split_whitespace().collect();
        let approved_scopes = [
            "openid",
            "https://www.googleapis.com/auth/userinfo.email",
            "https://www.googleapis.com/auth/userinfo.profile",
            "https://www.googleapis.com/auth/calendar.readonly",
        ];

        assert_eq!(parsed.host_str(), Some("accounts.google.com"));
        assert_eq!(actual_scopes, approved_scopes.to_vec());
        assert_eq!(params.get("include_granted_scopes").map(String::as_str), Some("false"));
        assert_eq!(params.get("state").map(String::as_str), Some("xyzstate"));
        assert_eq!(params.get("code_challenge").map(String::as_str), Some("challenge_456"));
        assert_eq!(params.get("code_challenge_method").map(String::as_str), Some("S256"));
        assert_eq!(params.get("access_type").map(String::as_str), Some("offline"));
        assert_eq!(params.get("prompt").map(String::as_str), Some("consent"));
    }

    #[test]
    fn test_google_event_json_normalization() {
        let mock_json = r#"{
            "items": [
                {
                    "id": "event_all_day_1",
                    "summary": "Company Holiday",
                    "start": { "date": "2026-12-25" },
                    "end": { "date": "2026-12-26" },
                    "status": "confirmed"
                },
                {
                    "id": "event_timed_2",
                    "summary": "1:1 Sync",
                    "start": { "dateTime": "2026-11-22T14:00:00Z" },
                    "end": { "dateTime": "2026-11-22T14:30:00Z" },
                    "status": "tentative",
                    "conferenceData": {
                        "entryPoints": [
                            {
                                "entryPointType": "video",
                                "uri": "https://meet.google.com/abc-defg-hij"
                            }
                        ]
                    },
                    "attendees": [
                        { "email": "alice@example.com", "responseStatus": "accepted" },
                        { "email": "bob@example.com", "responseStatus": "tentative" }
                    ]
                },
                {
                    "id": "event_cancelled_3",
                    "summary": "Cancelled Workshop",
                    "start": { "dateTime": "2026-11-22T16:00:00Z" },
                    "end": { "dateTime": "2026-11-22T17:00:00Z" },
                    "status": "cancelled"
                }
            ]
        }"#;

        let parsed: GoogleEventsListResponse = serde_json::from_str(mock_json).unwrap();
        let items = parsed.items.unwrap();
        assert_eq!(items.len(), 3);

        // First item is all day
        let ev1 = &items[0];
        assert_eq!(ev1.id, "event_all_day_1");
        assert_eq!(ev1.start.as_ref().unwrap().date, Some("2026-12-25".to_string()));
        assert_eq!(ev1.start.as_ref().unwrap().date_time, None);

        // Second item is timed with conferenceData
        let ev2 = &items[1];
        assert_eq!(ev2.status, Some("tentative".to_string()));
        let conf = ev2.conference_data.as_ref().unwrap();
        assert_eq!(conf.entry_points.as_ref().unwrap()[0].uri, Some("https://meet.google.com/abc-defg-hij".to_string()));
        assert_eq!(ev2.attendees.as_ref().unwrap().len(), 2);

        // Third item is cancelled
        let ev3 = &items[2];
        assert_eq!(ev3.status, Some("cancelled".to_string()));

        let normalized: Vec<_> = serde_json::from_str::<GoogleEventsListResponse>(mock_json)
            .unwrap()
            .items
            .unwrap()
            .into_iter()
            .map(|item| normalize_event_item(
                item,
                "google-account",
                "2026-11-01T00:00:00Z",
                "2026-12-01T00:00:00Z",
            ))
            .collect();
        assert_eq!(normalized[0].id, "google-account_event_all_day_1");
        assert!(normalized[0].is_all_day);
        assert_eq!(normalized[0].start, "2026-12-25T00:00:00Z");
        assert_eq!(normalized[0].end, "2026-12-26T23:59:59Z");
        assert_eq!(normalized[0].status, "confirmed");
        assert_eq!(normalized[0].attendees_count, 0);
        assert_eq!(normalized[1].start, "2026-11-22T14:00:00Z");
        assert_eq!(normalized[1].end, "2026-11-22T14:30:00Z");
        assert_eq!(normalized[1].status, "tentative");
        assert_eq!(normalized[1].attendees_count, 2);
        assert!(normalized[1].join_url.as_deref().unwrap().contains("meet.google.com"));
        assert_eq!(normalized[2].status, "cancelled");

        let fallback: GoogleEventItem = serde_json::from_str(
            r#"{
                "id": "fallback",
                "location": "Join via https://teams.microsoft.com/l/meetup-join/fallback",
                "organizer": { "email": "organizer@example.test" },
                "hangoutLink": "javascript:alert(1)"
            }"#,
        )
        .unwrap();
        let fallback = normalize_event_item(
            fallback,
            "google-account",
            "from-start",
            "through-end",
        );
        assert_eq!(fallback.start, "from-start");
        assert_eq!(fallback.end, "through-end");
        assert_eq!(fallback.title, "Untitled Meeting");
        assert_eq!(fallback.organizer.as_deref(), Some("organizer@example.test"));
        assert_eq!(fallback.join_provider.as_deref(), Some("teams"));
    }

    #[test]
    fn test_parse_retry_after_header() {
        use reqwest::header::{HeaderMap, HeaderValue};
        let mut headers = HeaderMap::new();
        headers.insert("Retry-After", HeaderValue::from_static("30"));
        assert_eq!(parse_retry_after(&headers), Some(30));

        let empty = HeaderMap::new();
        assert_eq!(parse_retry_after(&empty), None);
    }

    #[test]
    fn test_google_pagination_parsing() {
        let page1_json = r#"{
            "nextPageToken": "token_page_2",
            "items": [
                { "id": "event_1", "summary": "Part 1", "start": { "dateTime": "2026-11-22T10:00:00Z" } }
            ]
        }"#;
        let parsed: GoogleEventsListResponse = serde_json::from_str(page1_json).unwrap();
        assert_eq!(parsed.next_page_token, Some("token_page_2".to_string()));
        assert_eq!(parsed.items.unwrap().len(), 1);
    }

    #[tokio::test]
    async fn event_fetch_sends_auth_paginates_and_normalizes_empty_pages() {
        let (endpoint, requests, server) = event_response_server(vec![
            (
                200,
                "OK",
                "Content-Type: application/json\r\n",
                r#"{"items":[{"id":"first"}],"nextPageToken":"page2"}"#,
            ),
            (
                200,
                "OK",
                "Content-Type: application/json\r\n",
                r#"{"items":[{"id":"second","summary":"Second"}]}"#,
            ),
        ])
        .await;
        let events = fetch_events_from_endpoint(
            &Client::new(),
            &endpoint,
            "calendar-access-token",
            "account-1",
            "2026-12-01T00:00:00Z",
            "2026-12-31T00:00:00Z",
        )
        .await
        .unwrap();
        server.await.unwrap();

        assert_eq!(events.len(), 2);
        assert_eq!(events[0].id, "account-1_first");
        assert_eq!(events[0].start, "2026-12-01T00:00:00Z");
        assert_eq!(events[1].title, "Second");
        let requests = requests.lock().unwrap();
        assert_eq!(requests.len(), 2);
        assert!(requests[0].contains("authorization: Bearer calendar-access-token"));
        assert!(requests[0].contains("timeMin=2026-12-01T00%3A00%3A00Z"));
        assert!(requests[1].contains("pageToken=page2"));
    }

    #[tokio::test]
    async fn event_fetch_maps_auth_rate_limit_server_and_json_errors() {
        let cases = [
            (401, "Unauthorized", "", "{}", "UNAUTHORIZED_401"),
            (429, "Too Many Requests", "", "busy", "RATE_LIMITED_429: Retry after 5 seconds"),
            (429, "Too Many Requests", "Retry-After: 13\r\n", "busy", "RATE_LIMITED_429: Retry after 13 seconds"),
            (503, "Service Unavailable", "", "busy", "Google Calendar API error"),
            (200, "OK", "Content-Type: application/json\r\n", "{", "Failed to parse Google events"),
        ];
        for (status, reason, headers, body, expected) in cases {
            let (endpoint, _, server) = event_response_server(vec![(status, reason, headers, body)]).await;
            let error = fetch_events_from_endpoint(
                &Client::new(),
                &endpoint,
                "token",
                "account",
                "from",
                "to",
            )
            .await
            .unwrap_err();
            server.await.unwrap();
            assert!(error.contains(expected), "unexpected error: {error}");
        }
    }

    #[test]
    fn test_response_without_refresh_token_is_detected() {
        let no_rt_json = r#"{
            "access_token": "ya29.mock_access_token",
            "expires_in": 3600
        }"#;
        let token_data: GoogleTokenResponse = serde_json::from_str(no_rt_json).unwrap();
        assert!(token_data.refresh_token.is_none());
    }

    #[test]
    fn test_build_auth_url_forces_english_and_preserves_client_id_and_calendar_scope() {
        let pkce = PkcePair {
            code_verifier: "verifier_123".to_string(),
            code_challenge: "challenge_456".to_string(),
        };
        let url_str = build_auth_url_for_client(
            "123456-test.apps.googleusercontent.com",
            "http://127.0.0.1:43210",
            "state_xyz",
            &pkce,
        )
        .unwrap();
        let parsed = Url::parse(&url_str).unwrap();
        let params: std::collections::HashMap<String, String> = parsed
            .query_pairs()
            .map(|(k, v)| (k.into_owned(), v.into_owned()))
            .collect();

        assert_eq!(parsed.host_str(), Some("accounts.google.com"));
        assert_eq!(
            params.get("client_id").map(String::as_str),
            Some("123456-test.apps.googleusercontent.com")
        );
        assert_eq!(params.get("hl").map(String::as_str), Some("en"));
        assert_eq!(
            params.get("scope").map(String::as_str),
            Some("openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile https://www.googleapis.com/auth/calendar.readonly")
        );
        assert_eq!(params.get("include_granted_scopes").map(String::as_str), Some("false"));
        assert_eq!(params.get("code_challenge_method").map(String::as_str), Some("S256"));
        assert_eq!(params.get("access_type").map(String::as_str), Some("offline"));
        assert_eq!(params.get("prompt").map(String::as_str), Some("consent"));
    }

    #[test]
    fn google_revocation_prefers_refresh_token_and_falls_back_to_access_token() {
        let with_refresh = StoredTokens {
            access_token: "access-value".into(),
            refresh_token: Some("refresh-value".into()),
            expires_at: 0,
        };
        assert_eq!(token_for_revocation(&with_refresh), "refresh-value");

        let without_refresh = StoredTokens {
            access_token: "access-value".into(),
            refresh_token: None,
            expires_at: 0,
        };
        assert_eq!(token_for_revocation(&without_refresh), "access-value");
    }

    #[test]
    fn test_resolve_config_value_precedence_and_missing() {
        let missing = resolve_config_value_with(
            |_| None,
            None,
            None,
            |_| None,
            "MINOMEET_GOOGLE_CLIENT_ID",
            "GOOGLE_CLIENT_ID",
        );
        assert_eq!(missing, None);

        let blank_ignored = resolve_config_value_with(
            |_| Some("   ".to_string()),
            Some(""),
            None,
            |_| Some("\n".to_string()),
            "MINOMEET_GOOGLE_CLIENT_ID",
            "GOOGLE_CLIENT_ID",
        );
        assert_eq!(blank_ignored, None);

        let from_compiled = resolve_config_value_with(
            |_| None,
            Some("compiled-client-id"),
            None,
            |_| Some("file-client-id".to_string()),
            "MINOMEET_GOOGLE_CLIENT_ID",
            "GOOGLE_CLIENT_ID",
        );
        assert_eq!(from_compiled.as_deref(), Some("compiled-client-id"));

        let env_overrides_compiled = resolve_config_value_with(
            |k| {
                if k == "MINOMEET_GOOGLE_CLIENT_ID" {
                    Some("runtime-env-id".to_string())
                } else {
                    None
                }
            },
            Some("compiled-client-id"),
            None,
            |_| None,
            "MINOMEET_GOOGLE_CLIENT_ID",
            "GOOGLE_CLIENT_ID",
        );
        assert_eq!(env_overrides_compiled.as_deref(), Some("runtime-env-id"));

        let from_file_fallback = resolve_config_value_with(
            |_| None,
            None,
            None,
            |k| {
                if k == "MINOMEET_GOOGLE_CLIENT_ID" {
                    Some("dotenv-client-id".to_string())
                } else {
                    None
                }
            },
            "MINOMEET_GOOGLE_CLIENT_ID",
            "GOOGLE_CLIENT_ID",
        );
        assert_eq!(from_file_fallback.as_deref(), Some("dotenv-client-id"));
    }

    #[test]
    fn test_missing_oauth_config_error_formats_release_and_dev() {
        let release_google = missing_oauth_config_error_for_mode(
            "Google",
            "Set MINOMEET_GOOGLE_CLIENT_ID and MINOMEET_GOOGLE_CLIENT_SECRET.",
            false,
        );
        assert_eq!(release_google, "This build has no Google sign-in configured");
        assert!(!release_google.contains("MINOMEET_"));

        let release_ms = missing_oauth_config_error_for_mode(
            "Microsoft",
            "Set MINOMEET_MICROSOFT_CLIENT_ID.",
            false,
        );
        assert_eq!(release_ms, "This build has no Microsoft sign-in configured");
        assert!(!release_ms.contains("MINOMEET_"));

        let dev_google = missing_oauth_config_error_for_mode(
            "Google",
            "Set MINOMEET_GOOGLE_CLIENT_ID and MINOMEET_GOOGLE_CLIENT_SECRET.",
            true,
        );
        assert!(dev_google.contains("MINOMEET_GOOGLE_CLIENT_ID"));
        assert!(dev_google.contains("MINOMEET_GOOGLE_CLIENT_SECRET"));
    }

    #[test]
    fn test_parse_env_value_handles_export_and_quotes() {
        let content = r#"
# comment
MINOMEET_GOOGLE_CLIENT_ID=""
export MINOMEET_MICROSOFT_CLIENT_ID="abc-123"
MINOMEET_MICROSOFT_TENANT_ID='common'
"#;
        assert_eq!(parse_env_value(content, "MINOMEET_GOOGLE_CLIENT_ID"), None);
        assert_eq!(
            parse_env_value(content, "MINOMEET_MICROSOFT_CLIENT_ID").as_deref(),
            Some("abc-123")
        );
        assert_eq!(
            parse_env_value(content, "MINOMEET_MICROSOFT_TENANT_ID").as_deref(),
            Some("common")
        );
    }
}
