// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use chrono::Utc;
use reqwest::Client;
use serde::Deserialize;
use std::collections::HashMap;
use url::Url;

use super::models::{CalendarAccount, CalendarEvent, RefreshError, StoredTokens};
use super::normalization::{extract_join_url_from_text, sanitize_join_url};
use super::oauth::PkcePair;

pub fn get_client_id() -> Option<String> {
    super::google::resolve_config_value(
        "MINOMEET_MICROSOFT_CLIENT_ID",
        "MICROSOFT_CLIENT_ID",
        crate::build_config::MINOMEET_MICROSOFT_CLIENT_ID,
        option_env!("MICROSOFT_CLIENT_ID"),
    )
}

pub fn get_tenant() -> String {
    super::google::resolve_config_value(
        "MINOMEET_MICROSOFT_TENANT_ID",
        "MICROSOFT_TENANT_ID",
        crate::build_config::MINOMEET_MICROSOFT_TENANT_ID,
        option_env!("MICROSOFT_TENANT_ID"),
    )
    .unwrap_or_else(|| "common".to_string())
}

pub fn is_configured() -> bool {
    get_client_id().is_some()
}

pub fn build_redirect_uri(port: u16) -> String {
    let no_port = std::env::var("MINOMEET_MICROSOFT_REDIRECT_NO_PORT")
        .ok()
        .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
        .or_else(|| {
            super::google::load_from_env_file("MINOMEET_MICROSOFT_REDIRECT_NO_PORT")
                .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
        })
        .unwrap_or(false);

    if no_port {
        "http://localhost".to_string()
    } else {
        format!("http://localhost:{}", port)
    }
}

pub fn build_auth_url(redirect_uri: &str, state: &str, pkce: &PkcePair) -> Result<String, String> {
    let client_id = get_client_id().ok_or_else(|| {
        super::google::missing_oauth_config_error(
            "Microsoft",
            "Please set MINOMEET_MICROSOFT_CLIENT_ID.",
        )
    })?;
    let tenant = get_tenant();

    let client_id_prefix = if client_id.len() >= 8 {
        &client_id[..8]
    } else {
        &client_id
    };

    let scope = "openid profile email offline_access User.Read Calendars.Read";
    let response_type = "code";
    let code_challenge_method = "S256";

    log::info!(
        "[Microsoft OAuth] Authorization parameters: client_id={}..., tenant={}, redirect_uri={}, scope='{}', response_type={}, code_challenge_method={}",
        client_id_prefix,
        tenant,
        redirect_uri,
        scope,
        response_type,
        code_challenge_method
    );
    eprintln!(
        "[Microsoft OAuth] Authorization parameters -> client_id: {}..., tenant: {}, redirect_uri: {}, scope: '{}', response_type: {}, code_challenge_method: {}",
        client_id_prefix,
        tenant,
        redirect_uri,
        scope,
        response_type,
        code_challenge_method
    );

    let auth_endpoint = format!("https://login.microsoftonline.com/{}/oauth2/v2.0/authorize", tenant);
    let mut url = Url::parse(&auth_endpoint)
        .map_err(|e| format!("Failed to parse Microsoft auth URL: {}", e))?;

    url.query_pairs_mut()
        .append_pair("client_id", &client_id)
        .append_pair("redirect_uri", redirect_uri)
        .append_pair("response_type", response_type)
        .append_pair("scope", scope)
        .append_pair("state", state)
        .append_pair("code_challenge", &pkce.code_challenge)
        .append_pair("code_challenge_method", code_challenge_method)
        .append_pair("prompt", "select_account");

    Ok(url.to_string())
}

#[derive(Deserialize)]
struct MicrosoftTokenResponse {
    access_token: String,
    expires_in: i64,
    refresh_token: Option<String>,
}

#[derive(Deserialize)]
struct MicrosoftUserProfile {
    id: String,
    #[serde(rename = "displayName")]
    display_name: Option<String>,
    mail: Option<String>,
    #[serde(rename = "userPrincipalName")]
    user_principal_name: Option<String>,
}

pub async fn exchange_code_for_tokens(
    client: &Client,
    code: &str,
    code_verifier: &str,
    redirect_uri: &str,
) -> Result<(StoredTokens, CalendarAccount), String> {
    log::info!("Exchanging authorization code with Microsoft using redirect_uri: {}", redirect_uri);
    let client_id = get_client_id().ok_or_else(|| {
        super::google::missing_oauth_config_error(
            "Microsoft",
            "Please set MINOMEET_MICROSOFT_CLIENT_ID.",
        )
    })?;

    let mut params = HashMap::new();
    params.insert("client_id", client_id.as_str());
    params.insert("code", code);
    params.insert("code_verifier", code_verifier);
    params.insert("grant_type", "authorization_code");
    params.insert("redirect_uri", redirect_uri);
    params.insert("scope", "openid profile email offline_access User.Read Calendars.Read");

    let tenant = get_tenant();
    let token_endpoint = format!("https://login.microsoftonline.com/{}/oauth2/v2.0/token", tenant);

    let res = client
        .post(&token_endpoint)
        .form(&params)
        .send()
        .await
        .map_err(|e| format!("Network error exchanging code with Microsoft: {}", e))?;

    if !res.status().is_success() {
        let err_body = res.text().await.unwrap_or_default();
        log::warn!(
            "Microsoft rejected redirect_uri '{}'. Error: {}",
            redirect_uri,
            err_body
        );
        eprintln!(
            "[Microsoft Token Exchange Error] redirect_uri: {}, response: {}",
            redirect_uri, err_body
        );
        return Err(format!("Microsoft token exchange error: {}", err_body));
    }

    let token_data: MicrosoftTokenResponse = res
        .json()
        .await
        .map_err(|e| format!("Failed to parse Microsoft token response: {}", e))?;

    let refresh_token = match token_data.refresh_token {
        Some(ref rt) if !rt.trim().is_empty() => rt.clone(),
        _ => {
            return Err("No refresh token was issued by Microsoft. Please reconnect your account and ensure offline access is granted.".to_string());
        }
    };

    let now_ts = Utc::now().timestamp();
    let stored_tokens = StoredTokens {
        access_token: token_data.access_token.clone(),
        refresh_token: Some(refresh_token),
        expires_at: now_ts + token_data.expires_in,
    };

    // Fetch user profile from Microsoft Graph /me
    let profile_res = client
        .get("https://graph.microsoft.com/v1.0/me")
        .bearer_auth(&stored_tokens.access_token)
        .send()
        .await
        .map_err(|e| format!("Failed to fetch Microsoft profile: {}", e))?;

    if !profile_res.status().is_success() {
        let err_body = profile_res.text().await.unwrap_or_default();
        return Err(format!("Failed to retrieve user profile from Microsoft Graph: {}", err_body));
    }

    let user_profile: MicrosoftUserProfile = profile_res
        .json()
        .await
        .map_err(|e| format!("Failed to parse Microsoft Graph profile: {}", e))?;

    let email = user_profile
        .mail
        .or(user_profile.user_principal_name)
        .unwrap_or_else(|| format!("user_{}@outlook.com", user_profile.id));

    let account = CalendarAccount {
        id: format!("microsoft-{}", user_profile.id),
        provider: "microsoft".to_string(),
        email: email.clone(),
        display_name: user_profile.display_name.unwrap_or(email),
        color: "#0284c7".to_string(),
        connected_at: Utc::now().to_rfc3339(),
        last_sync_at: None,
        status: "active".to_string(),
        status_reason: None,
    };

    Ok((stored_tokens, account))
}

pub fn extract_aadsts_code(text: &str) -> Option<String> {
    if let Some(pos) = text.find("AADSTS") {
        let remainder = &text[pos..];
        let code: String = remainder.chars().take_while(|c| c.is_ascii_alphanumeric()).collect();
        if !code.is_empty() {
            return Some(code);
        }
    }
    None
}

pub async fn refresh_access_token(
    client: &Client,
    refresh_token: &str,
) -> Result<StoredTokens, RefreshError> {
    let client_id = match get_client_id() {
        Some(id) => id,
        None => return Err(RefreshError::Transient("Microsoft Client ID not configured.".to_string())),
    };

    let mut params = HashMap::new();
    params.insert("client_id", client_id.as_str());
    params.insert("grant_type", "refresh_token");
    params.insert("refresh_token", refresh_token);
    params.insert("scope", "openid profile email offline_access User.Read Calendars.Read");

    let tenant = get_tenant();
    let token_endpoint = format!("https://login.microsoftonline.com/{}/oauth2/v2.0/token", tenant);

    log::debug!("Attempting Microsoft token refresh for tenant {}", tenant);

    let res = client
        .post(&token_endpoint)
        .form(&params)
        .send()
        .await
        .map_err(|e| {
            log::warn!("Network error refreshing Microsoft token: {}", e);
            RefreshError::Transient(format!("Network error: {}", e))
        })?;

    let status = res.status();
    log::debug!("Microsoft token refresh HTTP status: {}", status);

    if !status.is_success() {
        let err_text = res.text().await.unwrap_or_default();
        log::warn!("Microsoft token refresh failed with status {}: {}", status, err_text);

        if err_text.contains("invalid_grant") {
            let reason_display = if let Some(code) = extract_aadsts_code(&err_text) {
                format!("Microsoft: sign-in required by your organization policy ({})", code)
            } else if err_text.contains("revoked") {
                "Access revoked".to_string()
            } else {
                "Microsoft: sign-in required by your organization policy".to_string()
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

        return Err(RefreshError::Transient(format!("Microsoft token refresh error {}: {}", status, err_text)));
    }

    let token_data: MicrosoftTokenResponse = res
        .json()
        .await
        .map_err(|e| RefreshError::Transient(format!("Failed to parse Microsoft refresh response: {}", e)))?;

    let now_ts = Utc::now().timestamp();
    let rotated = token_data.refresh_token.is_some();
    log::info!("Microsoft token refresh successful: rotated_rt={}, expires_in={}", rotated, token_data.expires_in);

    Ok(StoredTokens {
        access_token: token_data.access_token,
        refresh_token: token_data.refresh_token.or_else(|| Some(refresh_token.to_string())),
        expires_at: now_ts + token_data.expires_in,
    })
}

#[derive(Deserialize)]
pub struct MicrosoftEventsListResponse {
    pub value: Option<Vec<MicrosoftEventItem>>,
    #[serde(rename = "@odata.nextLink")]
    pub next_link: Option<String>,
}

#[derive(Deserialize)]
pub struct MicrosoftEventItem {
    pub id: String,
    pub subject: Option<String>,
    pub start: Option<MicrosoftDateTimeTimeZone>,
    pub end: Option<MicrosoftDateTimeTimeZone>,
    #[serde(rename = "isAllDay")]
    pub is_all_day: Option<bool>,
    #[serde(rename = "isCancelled")]
    pub is_cancelled: Option<bool>,
    pub location: Option<MicrosoftLocation>,
    #[serde(rename = "onlineMeeting")]
    pub online_meeting: Option<MicrosoftOnlineMeetingInfo>,
    #[serde(rename = "onlineMeetingUrl")]
    pub online_meeting_url: Option<String>,
    pub organizer: Option<MicrosoftRecipient>,
    pub attendees: Option<Vec<MicrosoftAttendee>>,
    #[serde(rename = "webLink")]
    pub web_link: Option<String>,
    #[serde(rename = "bodyPreview")]
    pub body_preview: Option<String>,
}

#[derive(Deserialize)]
pub struct MicrosoftDateTimeTimeZone {
    #[serde(rename = "dateTime")]
    pub date_time: Option<String>,
}

#[derive(Deserialize)]
pub struct MicrosoftLocation {
    #[serde(rename = "displayName")]
    pub display_name: Option<String>,
}

#[derive(Deserialize)]
pub struct MicrosoftOnlineMeetingInfo {
    #[serde(rename = "joinUrl")]
    pub join_url: Option<String>,
}

#[derive(Deserialize)]
pub struct MicrosoftRecipient {
    #[serde(rename = "emailAddress")]
    pub email_address: Option<MicrosoftEmailAddress>,
}

#[derive(Deserialize)]
pub struct MicrosoftAttendee {
    pub r#type: Option<String>,
}

#[derive(Deserialize)]
pub struct MicrosoftEmailAddress {
    pub name: Option<String>,
    pub address: Option<String>,
}

pub fn parse_retry_after(headers: &reqwest::header::HeaderMap) -> Option<u64> {
    headers
        .get("Retry-After")
        .and_then(|h| h.to_str().ok())
        .and_then(|s| s.parse::<u64>().ok())
}

fn normalize_event_item(
    item: MicrosoftEventItem,
    account_id: &str,
    time_min: &str,
    time_max: &str,
) -> CalendarEvent {
    let is_all_day = item.is_all_day.unwrap_or(false);
    let start = item
        .start
        .as_ref()
        .and_then(|value| value.date_time.as_ref())
        .cloned()
        .unwrap_or_else(|| time_min.to_string());
    let end = item
        .end
        .as_ref()
        .and_then(|value| value.date_time.as_ref())
        .cloned()
        .unwrap_or_else(|| time_max.to_string());

    let mut detected_join = item
        .online_meeting
        .as_ref()
        .and_then(|meeting| meeting.join_url.as_deref())
        .and_then(sanitize_join_url);
    if detected_join.is_none() {
        detected_join = item
            .online_meeting_url
            .as_deref()
            .and_then(sanitize_join_url);
    }
    if detected_join.is_none() {
        let location = item
            .location
            .as_ref()
            .and_then(|value| value.display_name.as_deref())
            .unwrap_or("");
        let body = item.body_preview.as_deref().unwrap_or("");
        detected_join = extract_join_url_from_text(&format!("{} {}", location, body));
    }
    let (join_url, join_provider) = match detected_join {
        Some((url, provider)) => (Some(url), Some(provider)),
        None => (None, None),
    };
    let status = if item.is_cancelled == Some(true) {
        "cancelled"
    } else {
        "confirmed"
    };
    let location = item.location.and_then(|value| value.display_name);
    let organizer = item
        .organizer
        .and_then(|value| value.email_address)
        .map(|email| email.name.or(email.address).unwrap_or_default());
    let attendees_count = item.attendees.map(|attendees| attendees.len() as i64).unwrap_or(0);

    CalendarEvent {
        id: format!("{}_{}", account_id, item.id),
        account_id: account_id.to_string(),
        provider: "microsoft".to_string(),
        title: item.subject.unwrap_or_else(|| "Untitled Meeting".to_string()),
        start,
        end,
        is_all_day,
        location,
        organizer,
        attendees_count,
        join_url,
        join_provider,
        status: status.to_string(),
        web_link: item.web_link,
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
        "https://graph.microsoft.com/v1.0/me/calendarView",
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
    let mut next_link = Some(format!(
        "{}?startDateTime={}&endDateTime={}&$select=id,subject,start,end,isAllDay,isCancelled,location,onlineMeeting,onlineMeetingUrl,organizer,attendees,webLink,bodyPreview",
        endpoint,
        url::form_urlencoded::byte_serialize(time_min.as_bytes()).collect::<String>(),
        url::form_urlencoded::byte_serialize(time_max.as_bytes()).collect::<String>()
    ));

    while let Some(url_str) = next_link {
        let res = client
            .get(&url_str)
            .bearer_auth(access_token)
            .header("Prefer", "outlook.timezone=\"UTC\"")
            .send()
            .await
            .map_err(|e| format!("Microsoft Graph API request failed: {}", e))?;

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
            return Err(format!("Microsoft Graph API error (status {}): {}", status, err_body));
        }

        let data: MicrosoftEventsListResponse = res.json().await.map_err(|e| format!("Failed to parse Microsoft events: {}", e))?;

        if let Some(items) = data.value {
            for item in items {
                events.push(normalize_event_item(item, account_id, time_min, time_max));
            }
        }

        next_link = match data.next_link {
            Some(ref candidate) => Some(crate::utils::validate_microsoft_graph_next_link(candidate)?),
            None => None,
        };
    }

    Ok(events)
}

#[cfg(test)]
mod tests {
    use super::*;
    use once_cell::sync::Lazy;
    use std::sync::Mutex;

    static TEST_ENV_MUTEX: Lazy<Mutex<()>> = Lazy::new(|| Mutex::new(()));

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
        let endpoint = format!("http://{}/calendarView", listener.local_addr().unwrap());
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

    #[tokio::test]
    async fn event_fetch_sends_utc_auth_and_normalizes_graph_response() {
        let (endpoint, requests, server) = event_response_server(vec![(
            200,
            "OK",
            "Content-Type: application/json\r\n",
            r#"{"value":[{"id":"event-1","subject":"Planning","start":{"dateTime":"2026-12-10T10:00:00"},"end":{"dateTime":"2026-12-10T10:30:00"},"onlineMeeting":{"joinUrl":"https://teams.microsoft.com/l/meetup-join/abc"},"attendees":[{},{}]}]}"#,
        )])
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

        assert_eq!(events.len(), 1);
        assert_eq!(events[0].id, "account-1_event-1");
        assert_eq!(events[0].title, "Planning");
        assert_eq!(events[0].attendees_count, 2);
        assert_eq!(events[0].status, "confirmed");
        assert!(events[0].join_url.as_deref().unwrap().contains("teams.microsoft.com"));
        let requests = requests.lock().unwrap();
        assert_eq!(requests.len(), 1);
        assert!(requests[0].contains("authorization: Bearer calendar-access-token"));
        assert!(requests[0].contains("prefer: outlook.timezone=\"UTC\""));
        assert!(requests[0].contains("startDateTime=2026-12-01T00%3A00%3A00Z"));
    }

    #[tokio::test]
    async fn event_fetch_maps_auth_rate_limit_server_parse_and_unsafe_next_link_errors() {
        let cases = [
            (401, "Unauthorized", "", "{}", "UNAUTHORIZED_401"),
            (429, "Too Many Requests", "Retry-After: 7\r\n", "busy", "RATE_LIMITED_429: Retry after 7 seconds"),
            (503, "Service Unavailable", "", "busy", "Microsoft Graph API error"),
            (200, "OK", "Content-Type: application/json\r\n", "{", "Failed to parse Microsoft events"),
            (200, "OK", "Content-Type: application/json\r\n", r#"{"value":[],"@odata.nextLink":"https://evil.example/path"}"#, "Refusing Microsoft Graph pagination URL outside https://graph.microsoft.com"),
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
    fn test_microsoft_auth_url_building() {
        let _lock = TEST_ENV_MUTEX.lock().unwrap();
        std::env::set_var("MINOMEET_MICROSOFT_CLIENT_ID", "mock-ms-client-id");
        std::env::remove_var("MINOMEET_MICROSOFT_TENANT_ID");
        std::env::remove_var("MINOMEET_MICROSOFT_REDIRECT_NO_PORT");
        let pkce = super::super::oauth::generate_pkce();
        let redirect_uri = build_redirect_uri(8080);
        let auth_url = build_auth_url(&redirect_uri, "xyzstate", &pkce).unwrap();

        assert!(auth_url.starts_with("https://login.microsoftonline.com/common/oauth2/v2.0/authorize"));
        assert!(auth_url.contains("client_id=mock-ms-client-id"));
        assert!(auth_url.contains("redirect_uri=http%3A%2F%2Flocalhost%3A8080"));
        assert!(auth_url.contains("openid"));
        assert!(auth_url.contains("profile"));
        assert!(auth_url.contains("email"));
        assert!(auth_url.contains("offline_access"));
        assert!(auth_url.contains("User.Read"));
        assert!(auth_url.contains("Calendars.Read"));
        assert!(auth_url.contains("code_challenge_method=S256"));
    }

    #[test]
    fn test_microsoft_redirect_uri_starts_with_localhost_and_is_identical() {
        let _lock = TEST_ENV_MUTEX.lock().unwrap();
        std::env::set_var("MINOMEET_MICROSOFT_CLIENT_ID", "mock-ms-client-id");
        std::env::remove_var("MINOMEET_MICROSOFT_TENANT_ID");
        std::env::remove_var("MINOMEET_MICROSOFT_REDIRECT_NO_PORT");
        let port = 8080;
        let redirect_uri = build_redirect_uri(port);
        assert_eq!(redirect_uri, "http://localhost:8080");
        assert!(redirect_uri.starts_with("http://localhost:"));
        assert!(!redirect_uri.ends_with('/'));
        assert!(!redirect_uri.contains("127.0.0.1"));

        let pkce = PkcePair {
            code_verifier: "test-verifier-val".to_string(),
            code_challenge: "test-challenge-val".to_string(),
        };
        let auth_url = build_auth_url(&redirect_uri, "mock-state", &pkce).unwrap();

        let parsed_auth_url = Url::parse(&auth_url).unwrap();
        let auth_redirect_param = parsed_auth_url
            .query_pairs()
            .find(|(k, _)| k == "redirect_uri")
            .map(|(_, v)| v.to_string())
            .expect("redirect_uri parameter must be in auth URL");

        assert_eq!(auth_redirect_param, redirect_uri);
        assert_eq!(auth_redirect_param, "http://localhost:8080");

        // The exact same redirect_uri string is passed to token exchange
        let token_exchange_redirect_uri = redirect_uri.clone();
        assert_eq!(auth_redirect_param, token_exchange_redirect_uri);
    }

    #[test]
    fn test_microsoft_redirect_uri_encoding_is_once_not_twice() {
        let _lock = TEST_ENV_MUTEX.lock().unwrap();
        std::env::set_var("MINOMEET_MICROSOFT_CLIENT_ID", "mock-ms-client-id");
        std::env::remove_var("MINOMEET_MICROSOFT_TENANT_ID");
        std::env::remove_var("MINOMEET_MICROSOFT_REDIRECT_NO_PORT");
        let pkce = super::super::oauth::generate_pkce();
        let redirect_uri = build_redirect_uri(51234);
        let auth_url = build_auth_url(&redirect_uri, "mock-state", &pkce).unwrap();

        // Exactly one level of URL encoding: http%3A%2F%2Flocalhost%3A51234
        assert!(auth_url.contains("redirect_uri=http%3A%2F%2Flocalhost%3A51234"));
        // Never double-encoded (%253A or %252F)
        assert!(!auth_url.contains("%253A"));
        assert!(!auth_url.contains("%252F"));
    }

    #[test]
    fn test_microsoft_custom_tenant_used() {
        let _lock = TEST_ENV_MUTEX.lock().unwrap();
        std::env::set_var("MINOMEET_MICROSOFT_CLIENT_ID", "mock-ms-client-id");
        std::env::set_var("MINOMEET_MICROSOFT_TENANT_ID", "custom-tenant-uuid-456");
        std::env::remove_var("MINOMEET_MICROSOFT_REDIRECT_NO_PORT");
        let pkce = super::super::oauth::generate_pkce();
        let redirect_uri = build_redirect_uri(8080);
        let auth_url = build_auth_url(&redirect_uri, "mock-state", &pkce).unwrap();

        assert!(auth_url.starts_with("https://login.microsoftonline.com/custom-tenant-uuid-456/oauth2/v2.0/authorize"));
        std::env::remove_var("MINOMEET_MICROSOFT_TENANT_ID");
    }

    #[test]
    fn test_microsoft_redirect_no_port() {
        let _lock = TEST_ENV_MUTEX.lock().unwrap();
        std::env::set_var("MINOMEET_MICROSOFT_REDIRECT_NO_PORT", "true");
        let redirect_uri = build_redirect_uri(8080);
        assert_eq!(redirect_uri, "http://localhost");
        std::env::remove_var("MINOMEET_MICROSOFT_REDIRECT_NO_PORT");
    }

    #[test]
    fn test_microsoft_event_json_normalization() {
        let mock_json = r#"{
            "@odata.nextLink": "https://graph.microsoft.com/v1.0/me/calendarView?$skip=10",
            "value": [
                {
                    "id": "ms_event_all_day_1",
                    "subject": "Company Offsite",
                    "start": { "dateTime": "2026-11-25T00:00:00", "timeZone": "UTC" },
                    "end": { "dateTime": "2026-11-26T00:00:00", "timeZone": "UTC" },
                    "isAllDay": true,
                    "isCancelled": false,
                    "responseStatus": { "response": "accepted" }
                },
                {
                    "id": "ms_event_teams_2",
                    "subject": "Architecture Review",
                    "start": { "dateTime": "2026-11-22T15:00:00", "timeZone": "UTC" },
                    "end": { "dateTime": "2026-11-22T16:00:00", "timeZone": "UTC" },
                    "isAllDay": false,
                    "isCancelled": false,
                    "onlineMeeting": {
                        "joinUrl": "https://teams.microsoft.com/l/meetup-join/19%3ameeting"
                    },
                    "responseStatus": { "response": "tentativelyAccepted" },
                    "attendees": [
                        { "type": "required", "status": { "response": "accepted" }, "emailAddress": { "address": "colleague@office.com", "name": "Colleague" } }
                    ]
                },
                {
                    "id": "ms_event_cancelled_3",
                    "subject": "Cancelled Standup",
                    "start": { "dateTime": "2026-11-22T09:00:00", "timeZone": "UTC" },
                    "end": { "dateTime": "2026-11-22T09:15:00", "timeZone": "UTC" },
                    "isAllDay": false,
                    "isCancelled": true,
                    "responseStatus": { "response": "declined" }
                }
            ]
        }"#;

        let parsed: MicrosoftEventsListResponse = serde_json::from_str(mock_json).unwrap();
        assert_eq!(parsed.next_link, Some("https://graph.microsoft.com/v1.0/me/calendarView?$skip=10".to_string()));
        let items = parsed.value.unwrap();
        assert_eq!(items.len(), 3);

        let ev1 = &items[0];
        assert_eq!(ev1.is_all_day, Some(true));
        assert_eq!(ev1.is_cancelled, Some(false));

        let ev2 = &items[1];
        assert_eq!(ev2.online_meeting.as_ref().unwrap().join_url, Some("https://teams.microsoft.com/l/meetup-join/19%3ameeting".to_string()));
        assert_eq!(ev2.attendees.as_ref().unwrap().len(), 1);

        let ev3 = &items[2];
        assert_eq!(ev3.is_cancelled, Some(true));

        let normalized: Vec<_> = serde_json::from_str::<MicrosoftEventsListResponse>(mock_json)
            .unwrap()
            .value
            .unwrap()
            .into_iter()
            .map(|item| normalize_event_item(
                item,
                "microsoft-account",
                "from-start",
                "through-end",
            ))
            .collect();
        assert_eq!(normalized[0].id, "microsoft-account_ms_event_all_day_1");
        assert_eq!(normalized[0].title, "Company Offsite");
        assert!(normalized[0].is_all_day);
        assert_eq!(normalized[0].attendees_count, 0);
        assert_eq!(normalized[1].start, "2026-11-22T15:00:00");
        assert_eq!(normalized[1].status, "confirmed");
        assert_eq!(normalized[1].attendees_count, 1);
        assert!(normalized[1].join_url.as_deref().unwrap().contains("teams.microsoft.com"));
        assert_eq!(normalized[2].status, "cancelled");

        let fallback: MicrosoftEventItem = serde_json::from_str(
            r#"{
                "id": "fallback",
                "onlineMeetingUrl": "javascript:alert(1)",
                "bodyPreview": "Join at https://teams.microsoft.com/l/meetup-join/fallback",
                "organizer": { "emailAddress": { "address": "organizer@example.test" } },
                "location": { "displayName": "Conference room" }
            }"#,
        )
        .unwrap();
        let fallback = normalize_event_item(fallback, "microsoft-account", "from-start", "through-end");
        assert_eq!(fallback.start, "from-start");
        assert_eq!(fallback.end, "through-end");
        assert_eq!(fallback.title, "Untitled Meeting");
        assert_eq!(fallback.organizer.as_deref(), Some("organizer@example.test"));
        assert_eq!(fallback.location.as_deref(), Some("Conference room"));
        assert_eq!(fallback.join_provider.as_deref(), Some("teams"));
    }

    #[test]
    fn test_parse_retry_after_header() {
        use reqwest::header::{HeaderMap, HeaderValue};
        let mut headers = HeaderMap::new();
        headers.insert("Retry-After", HeaderValue::from_static("60"));
        assert_eq!(parse_retry_after(&headers), Some(60));

        let empty = HeaderMap::new();
        assert_eq!(parse_retry_after(&empty), None);
    }

    #[test]
    fn test_microsoft_pagination_parsing() {
        let page1_json = r#"{
            "@odata.nextLink": "https://graph.microsoft.com/v1.0/me/calendarView?$skip=50",
            "value": [
                { "id": "ev_1", "subject": "Review" }
            ]
        }"#;
        let parsed: MicrosoftEventsListResponse = serde_json::from_str(page1_json).unwrap();
        assert_eq!(parsed.next_link, Some("https://graph.microsoft.com/v1.0/me/calendarView?$skip=50".to_string()));
        assert_eq!(parsed.value.unwrap().len(), 1);
    }

    #[test]
    fn test_response_without_refresh_token_is_detected() {
        let no_rt_json = r#"{
            "token_type": "Bearer",
            "scope": "openid email Calendars.Read",
            "expires_in": 3600,
            "ext_expires_in": 3600,
            "access_token": "mock_access_token"
        }"#;
        let token_data: MicrosoftTokenResponse = serde_json::from_str(no_rt_json).unwrap();
        assert!(token_data.refresh_token.is_none());
    }

    #[test]
    fn test_extract_aadsts_code() {
        let err_sample = "AADSTS50076: Due to a configuration change made by your administrator, you must use MFA.";
        assert_eq!(extract_aadsts_code(err_sample), Some("AADSTS50076".to_string()));

        let err_sample2 = "Error: AADSTS700084 The refresh token was issued to a different tenant.";
        assert_eq!(extract_aadsts_code(err_sample2), Some("AADSTS700084".to_string()));

        let no_aadsts = "Some generic error without code";
        assert_eq!(extract_aadsts_code(no_aadsts), None);
    }
}
