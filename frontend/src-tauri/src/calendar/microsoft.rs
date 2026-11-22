use chrono::Utc;
use reqwest::Client;
use serde::Deserialize;
use std::collections::HashMap;
use url::Url;

use super::models::{CalendarAccount, StoredTokens};
use super::oauth::PkcePair;

pub fn get_client_id() -> Option<String> {
    std::env::var("MINOMEET_MICROSOFT_CLIENT_ID")
        .ok()
        .filter(|s| !s.trim().is_empty())
}

pub fn is_configured() -> bool {
    get_client_id().is_some()
}

pub fn build_auth_url(redirect_uri: &str, state: &str, pkce: &PkcePair) -> Result<String, String> {
    let client_id = get_client_id().ok_or_else(|| "Microsoft Client ID not configured. Please set MINOMEET_MICROSOFT_CLIENT_ID.".to_string())?;

    let mut url = Url::parse("https://login.microsoftonline.com/common/oauth2/v2.0/authorize")
        .map_err(|e| format!("Failed to parse Microsoft auth URL: {}", e))?;

    url.query_pairs_mut()
        .append_pair("client_id", &client_id)
        .append_pair("redirect_uri", redirect_uri)
        .append_pair("response_type", "code")
        .append_pair("scope", "offline_access Calendars.Read User.Read")
        .append_pair("state", state)
        .append_pair("code_challenge", &pkce.code_challenge)
        .append_pair("code_challenge_method", "S256")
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
    let client_id = get_client_id().ok_or_else(|| "Microsoft Client ID not configured.".to_string())?;

    let mut params = HashMap::new();
    params.insert("client_id", client_id.as_str());
    params.insert("code", code);
    params.insert("code_verifier", code_verifier);
    params.insert("grant_type", "authorization_code");
    params.insert("redirect_uri", redirect_uri);

    let res = client
        .post("https://login.microsoftonline.com/common/oauth2/v2.0/token")
        .form(&params)
        .send()
        .await
        .map_err(|e| format!("Network error exchanging code with Microsoft: {}", e))?;

    if !res.status().is_success() {
        let err_body = res.text().await.unwrap_or_default();
        return Err(format!("Microsoft token exchange error: {}", err_body));
    }

    let token_data: MicrosoftTokenResponse = res
        .json()
        .await
        .map_err(|e| format!("Failed to parse Microsoft token response: {}", e))?;

    let now_ts = Utc::now().timestamp();
    let stored_tokens = StoredTokens {
        access_token: token_data.access_token.clone(),
        refresh_token: token_data.refresh_token,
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
    };

    Ok((stored_tokens, account))
}

pub async fn refresh_access_token(
    client: &Client,
    refresh_token: &str,
) -> Result<StoredTokens, String> {
    let client_id = get_client_id().ok_or_else(|| "Microsoft Client ID not configured.".to_string())?;

    let mut params = HashMap::new();
    params.insert("client_id", client_id.as_str());
    params.insert("grant_type", "refresh_token");
    params.insert("refresh_token", refresh_token);
    params.insert("scope", "offline_access Calendars.Read User.Read");

    let res = client
        .post("https://login.microsoftonline.com/common/oauth2/v2.0/token")
        .form(&params)
        .send()
        .await
        .map_err(|e| format!("Network error refreshing Microsoft token: {}", e))?;

    if !res.status().is_success() {
        let err_text = res.text().await.unwrap_or_default();
        if err_text.contains("invalid_grant") {
            return Err("invalid_grant: Refresh token revoked or expired".to_string());
        }
        return Err(format!("Microsoft token refresh failed: {}", err_text));
    }

    let token_data: MicrosoftTokenResponse = res
        .json()
        .await
        .map_err(|e| format!("Failed to parse Microsoft refresh response: {}", e))?;

    let now_ts = Utc::now().timestamp();
    Ok(StoredTokens {
        access_token: token_data.access_token,
        refresh_token: token_data.refresh_token.or_else(|| Some(refresh_token.to_string())),
        expires_at: now_ts + token_data.expires_in,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_microsoft_auth_url_building() {
        std::env::set_var("MINOMEET_MICROSOFT_CLIENT_ID", "mock-ms-client-id");
        let pkce = super::super::oauth::generate_pkce();
        let auth_url = build_auth_url("http://127.0.0.1:8080/callback", "xyzstate", &pkce).unwrap();

        assert!(auth_url.starts_with("https://login.microsoftonline.com/common/oauth2/v2.0/authorize"));
        assert!(auth_url.contains("client_id=mock-ms-client-id"));
        assert!(auth_url.contains("offline_access"));
        assert!(auth_url.contains("Calendars.Read"));
        assert!(auth_url.contains("code_challenge_method=S256"));
    }
}
