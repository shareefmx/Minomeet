use chrono::Utc;
use log::{info, warn};
use reqwest::Client;
use serde::Deserialize;
use std::collections::HashMap;
use url::Url;

use super::models::{CalendarAccount, CalendarEvent, RefreshError, StoredTokens};
use super::normalization::{extract_join_url_from_text, sanitize_join_url};
use super::oauth::PkcePair;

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
            for line in content.lines() {
                let trimmed = line.trim();
                if trimmed.starts_with('#') || !trimmed.contains('=') {
                    continue;
                }
                let mut parts = trimmed.splitn(2, '=');
                if let (Some(k), Some(v)) = (parts.next(), parts.next()) {
                    if k.trim() == key {
                        let unquoted = v.trim().trim_matches('"').trim_matches('\'').trim();
                        if !unquoted.is_empty() {
                            return Some(unquoted.to_string());
                        }
                    }
                }
            }
        }
    }
    None
}

pub fn get_client_id() -> Option<String> {
    std::env::var("MINOMEET_GOOGLE_CLIENT_ID")
        .or_else(|_| std::env::var("GOOGLE_CLIENT_ID"))
        .ok()
        .filter(|s| !s.trim().is_empty())
        .or_else(|| load_from_env_file("MINOMEET_GOOGLE_CLIENT_ID"))
        .or_else(|| load_from_env_file("GOOGLE_CLIENT_ID"))
}

pub fn get_client_secret() -> Option<String> {
    std::env::var("MINOMEET_GOOGLE_CLIENT_SECRET")
        .or_else(|_| std::env::var("GOOGLE_CLIENT_SECRET"))
        .ok()
        .filter(|s| !s.trim().is_empty())
        .or_else(|| load_from_env_file("MINOMEET_GOOGLE_CLIENT_SECRET"))
        .or_else(|| load_from_env_file("GOOGLE_CLIENT_SECRET"))
}

pub fn is_configured() -> bool {
    get_client_id().is_some()
}

pub fn build_redirect_uri(port: u16) -> String {
    format!("http://127.0.0.1:{}/callback", port)
}

pub fn build_auth_url(redirect_uri: &str, state: &str, pkce: &PkcePair) -> Result<String, String> {
    let client_id = get_client_id().ok_or_else(|| "Google Client ID not configured. Please set MINOMEET_GOOGLE_CLIENT_ID.".to_string())?;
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
        .append_pair("scope", "https://www.googleapis.com/auth/calendar.readonly openid email profile")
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
struct GoogleUserInfo {
    sub: String,
    email: String,
    name: Option<String>,
}

pub async fn exchange_code_for_tokens(
    client: &Client,
    code: &str,
    code_verifier: &str,
    redirect_uri: &str,
) -> Result<(StoredTokens, CalendarAccount), String> {
    let client_id = get_client_id().ok_or_else(|| "Google Client ID not configured.".to_string())?;
    let client_secret = get_client_secret().unwrap_or_default();

    let mut params = HashMap::new();
    params.insert("client_id", client_id.as_str());
    if !client_secret.is_empty() {
        params.insert("client_secret", client_secret.as_str());
    }
    params.insert("code", code);
    params.insert("code_verifier", code_verifier);
    params.insert("grant_type", "authorization_code");
    params.insert("redirect_uri", redirect_uri);

    let res = client
        .post("https://oauth2.googleapis.com/token")
        .form(&params)
        .send()
        .await
        .map_err(|e| format!("Network error exchanging code with Google: {}", e))?;

    if !res.status().is_success() {
        let err_body = res.text().await.unwrap_or_default();
        return Err(format!("Google token exchange error: {}", err_body));
    }

    let token_data: GoogleTokenResponse = res
        .json()
        .await
        .map_err(|e| format!("Failed to parse Google token response: {}", e))?;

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
        .get("https://openidconnect.googleapis.com/v1/userinfo")
        .bearer_auth(&stored_tokens.access_token)
        .send()
        .await
        .map_err(|e| format!("Failed to fetch Google user profile: {}", e))?;

    if !profile_res.status().is_success() {
        let err_body = profile_res.text().await.unwrap_or_default();
        return Err(format!("Failed to retrieve userinfo from Google: {}", err_body));
    }

    let user_info: GoogleUserInfo = profile_res
        .json()
        .await
        .map_err(|e| format!("Failed to parse userinfo from Google: {}", e))?;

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
        None => return Err(RefreshError::Transient("Google Client ID not configured.".to_string())),
    };
    let client_secret = get_client_secret().unwrap_or_default();

    let mut params = HashMap::new();
    params.insert("client_id", client_id.as_str());
    if !client_secret.is_empty() {
        params.insert("client_secret", client_secret.as_str());
    }
    params.insert("refresh_token", refresh_token);
    params.insert("grant_type", "refresh_token");

    log::debug!("Attempting Google token refresh: client_id_len={}, refresh_tok_len={}", client_id.len(), refresh_token.len());

    let res = client
        .post("https://oauth2.googleapis.com/token")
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
        log::warn!("Google token refresh failed with status {}: {}", status, err_text);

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
            return Err(RefreshError::Transient(format!("Server error {}: {}", status, err_text)));
        }

        return Err(RefreshError::Transient(format!("Google token refresh error {}: {}", status, err_text)));
    }

    let token_data: GoogleTokenResponse = res
        .json()
        .await
        .map_err(|e| RefreshError::Transient(format!("Failed to parse Google refresh response: {}", e)))?;

    let now_ts = Utc::now().timestamp();
    let rotated = token_data.refresh_token.is_some();
    log::info!("Google token refresh successful: access_tok_len={}, rotated_rt={}, expires_in={}",
        token_data.access_token.len(), rotated, token_data.expires_in);

    Ok(StoredTokens {
        access_token: token_data.access_token,
        refresh_token: token_data.refresh_token.or_else(|| Some(refresh_token.to_string())),
        expires_at: now_ts + token_data.expires_in,
    })
}

pub async fn revoke_tokens(client: &Client, token_or_refresh: &str) {
    let mut params = HashMap::new();
    params.insert("token", token_or_refresh);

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

pub async fn fetch_events(
    client: &Client,
    access_token: &str,
    account_id: &str,
    time_min: &str,
    time_max: &str,
) -> Result<Vec<CalendarEvent>, String> {
    let mut events = Vec::new();
    let mut page_token: Option<String> = None;

    loop {
        let mut req = client
            .get("https://www.googleapis.com/calendar/v3/calendars/primary/events")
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
                    let search_blob = format!("{} {}", item.location.as_deref().unwrap_or(""), item.description.as_deref().unwrap_or(""));
                    detected_join = extract_join_url_from_text(&search_blob);
                }

                let (join_url, join_provider) = match detected_join {
                    Some((url, prov)) => (Some(url), Some(prov)),
                    None => (None, None),
                };

                let status = match item.status.as_deref() {
                    Some("cancelled") => "cancelled",
                    Some("tentative") => "tentative",
                    _ => "confirmed",
                };

                let attendees_count = item.attendees.map(|a| a.len() as i64).unwrap_or(0);
                let organizer = item.organizer.and_then(|o| o.display_name.or(o.email));

                events.push(CalendarEvent {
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
                });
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

    #[test]
    fn test_google_auth_url_building() {
        std::env::set_var("MINOMEET_GOOGLE_CLIENT_ID", "mock-google-client-id");
        let pkce = super::super::oauth::generate_pkce();
        let auth_url = build_auth_url("http://127.0.0.1:8080/callback", "xyzstate", &pkce).unwrap();

        assert!(auth_url.starts_with("https://accounts.google.com/o/oauth2/v2/auth"));
        assert!(auth_url.contains("client_id=mock-google-client-id"));
        assert!(auth_url.contains("access_type=offline"));
        assert!(auth_url.contains("prompt=consent"));
        assert!(auth_url.contains("code_challenge_method=S256"));
        assert!(auth_url.contains("calendar.readonly"));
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
            "http://127.0.0.1:43210/oauth/callback",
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
            Some("https://www.googleapis.com/auth/calendar.readonly openid email profile")
        );
        assert_eq!(params.get("code_challenge_method").map(String::as_str), Some("S256"));
        assert_eq!(params.get("access_type").map(String::as_str), Some("offline"));
        assert_eq!(params.get("prompt").map(String::as_str), Some("consent"));
    }
}
