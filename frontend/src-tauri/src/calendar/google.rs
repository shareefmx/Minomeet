use chrono::Utc;
use log::{info, warn};
use reqwest::Client;
use serde::Deserialize;
use std::collections::HashMap;
use url::Url;

use super::models::{CalendarAccount, CalendarEvent, StoredTokens};
use super::normalization::{extract_join_url_from_text, sanitize_join_url};
use super::oauth::PkcePair;

pub fn get_client_id() -> Option<String> {
    std::env::var("MINOMEET_GOOGLE_CLIENT_ID")
        .ok()
        .filter(|s| !s.trim().is_empty())
}

pub fn get_client_secret() -> Option<String> {
    std::env::var("MINOMEET_GOOGLE_CLIENT_SECRET")
        .ok()
        .filter(|s| !s.trim().is_empty())
}

pub fn is_configured() -> bool {
    get_client_id().is_some()
}

pub fn build_auth_url(redirect_uri: &str, state: &str, pkce: &PkcePair) -> Result<String, String> {
    let client_id = get_client_id().ok_or_else(|| "Google Client ID not configured. Please set MINOMEET_GOOGLE_CLIENT_ID.".to_string())?;

    let mut url = Url::parse("https://accounts.google.com/o/oauth2/v2/auth")
        .map_err(|e| format!("Failed to parse Google auth URL: {}", e))?;

    url.query_pairs_mut()
        .append_pair("client_id", &client_id)
        .append_pair("redirect_uri", redirect_uri)
        .append_pair("response_type", "code")
        .append_pair("scope", "https://www.googleapis.com/auth/calendar.readonly openid email profile")
        .append_pair("state", state)
        .append_pair("code_challenge", &pkce.code_challenge)
        .append_pair("code_challenge_method", "S256")
        .append_pair("access_type", "offline")
        .append_pair("prompt", "consent");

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

    let now_ts = Utc::now().timestamp();
    let stored_tokens = StoredTokens {
        access_token: token_data.access_token.clone(),
        refresh_token: token_data.refresh_token,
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
    };

    Ok((stored_tokens, account))
}

pub async fn refresh_access_token(
    client: &Client,
    refresh_token: &str,
) -> Result<StoredTokens, String> {
    let client_id = get_client_id().ok_or_else(|| "Google Client ID not configured.".to_string())?;
    let client_secret = get_client_secret().unwrap_or_default();

    let mut params = HashMap::new();
    params.insert("client_id", client_id.as_str());
    if !client_secret.is_empty() {
        params.insert("client_secret", client_secret.as_str());
    }
    params.insert("refresh_token", refresh_token);
    params.insert("grant_type", "refresh_token");

    let res = client
        .post("https://oauth2.googleapis.com/token")
        .form(&params)
        .send()
        .await
        .map_err(|e| format!("Network error refreshing Google token: {}", e))?;

    if !res.status().is_success() {
        let err_text = res.text().await.unwrap_or_default();
        if err_text.contains("invalid_grant") {
            return Err("invalid_grant: Refresh token revoked or expired".to_string());
        }
        return Err(format!("Google token refresh failed: {}", err_text));
    }

    let token_data: GoogleTokenResponse = res
        .json()
        .await
        .map_err(|e| format!("Failed to parse Google refresh response: {}", e))?;

    let now_ts = Utc::now().timestamp();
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
}
