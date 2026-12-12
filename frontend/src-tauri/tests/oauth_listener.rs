// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use app_lib::calendar::oauth::{
    generate_pkce, generate_state, start_oauth_listener, PendingOAuthCallback,
};
use base64::prelude::*;
use sha2::{Digest, Sha256};
use tokio::sync::oneshot;

fn callback_error(result: Result<PendingOAuthCallback, String>) -> String {
    match result {
        Err(error) => error,
        Ok(callback) => {
            drop(callback);
            panic!("expected OAuth callback failure")
        }
    }
}

#[test]
fn test_generate_pkce_validity() {
    let pkce = generate_pkce();
    assert!(!pkce.code_verifier.is_empty());
    assert!(!pkce.code_challenge.is_empty());
    assert!(!pkce.code_verifier.contains('='));
    assert!(!pkce.code_challenge.contains('='));

    // Verify SHA256 relationship
    let mut hasher = Sha256::new();
    hasher.update(pkce.code_verifier.as_bytes());
    let hash = hasher.finalize();
    let expected_challenge = BASE64_URL_SAFE_NO_PAD.encode(hash);
    assert_eq!(pkce.code_challenge, expected_challenge);
}

#[test]
fn test_pkce_rfc7636_test_vector() {
    // RFC 7636 Appendix B official test vector
    let verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
    let mut hasher = Sha256::new();
    hasher.update(verifier.as_bytes());
    let challenge = BASE64_URL_SAFE_NO_PAD.encode(hasher.finalize());
    assert_eq!(challenge, "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
}

#[test]
fn test_generate_state() {
    let state1 = generate_state();
    let state2 = generate_state();
    assert_ne!(state1, state2);
    assert_eq!(state1.len(), 32);
}

#[tokio::test]
async fn test_oauth_listener_success() {
    let state = "test_state_12345".to_string();
    let (_cancel_tx, cancel_rx) = oneshot::channel();
    let (port, handle) = start_oauth_listener(state.clone(), cancel_rx, "google")
        .await
        .unwrap();

    let client = reqwest::Client::new();
    let mut resp = client
        .get(format!(
            "http://127.0.0.1:{}/?code=mock_auth_code_xyz&state={}",
            port, state
        ))
        .send()
        .await
        .unwrap();

    assert_eq!(resp.status(), reqwest::StatusCode::OK);
    let pending = resp.chunk().await.unwrap().unwrap();
    let pending = String::from_utf8_lossy(&pending);
    assert!(pending.contains("Completing sign-in"));
    assert!(!pending.contains("Signed in to Minomeet"));

    let mut callback = handle.await.unwrap().unwrap();
    assert_eq!(callback.code(), "mock_auth_code_xyz");
    callback.finish_success().await.unwrap();

    let final_html = resp.text().await.unwrap();
    assert!(final_html.contains("Signed in to Minomeet"));
    assert!(final_html.contains("verified and saved"));
}

#[tokio::test]
async fn browser_callback_never_reports_success_when_desktop_authentication_fails() {
    let state = "failure_state_123".to_string();
    let (_cancel_tx, cancel_rx) = oneshot::channel();
    let (port, handle) = start_oauth_listener(state.clone(), cancel_rx, "google")
        .await
        .unwrap();

    let client = reqwest::Client::new();
    let mut response = client
        .get(format!(
            "http://127.0.0.1:{}/?code=mock_code&state={}",
            port, state
        ))
        .send()
        .await
        .unwrap();
    let pending = response.chunk().await.unwrap().unwrap();
    assert!(String::from_utf8_lossy(&pending).contains("Completing sign-in"));
    assert!(!String::from_utf8_lossy(&pending).contains("Signed in to Minomeet"));

    let mut callback = handle.await.unwrap().unwrap();
    callback.finish_failure().await.unwrap();
    let final_html = response.text().await.unwrap();
    assert!(final_html.contains("Sign-in was not completed"));
    assert!(!final_html.contains("Signed in to Minomeet"));
}

#[tokio::test]
async fn test_oauth_listener_state_mismatch() {
    let state = "expected_state".to_string();
    let (_cancel_tx, cancel_rx) = oneshot::channel();
    let (port, handle) = start_oauth_listener(state, cancel_rx, "google")
        .await
        .unwrap();

    let client = reqwest::Client::new();
    let resp = client
        .get(format!(
            "http://127.0.0.1:{}/?code=mock_code&state=wrong_state",
            port
        ))
        .send()
        .await
        .unwrap();

    assert_eq!(resp.status(), reqwest::StatusCode::BAD_REQUEST);
    let res = handle.await.unwrap();
    assert!(res.is_err());
    assert!(callback_error(res).contains("state mismatch"));
}

#[tokio::test]
async fn oauth_error_callbacks_also_require_matching_state() {
    let state = "expected_error_state".to_string();
    let (_cancel_tx, cancel_rx) = oneshot::channel();
    let (port, handle) = start_oauth_listener(state, cancel_rx, "google")
        .await
        .unwrap();

    let response = reqwest::Client::new()
        .get(format!(
            "http://127.0.0.1:{}/?error=access_denied&error_description=private-details&state=wrong",
            port
        ))
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), reqwest::StatusCode::BAD_REQUEST);
    let body = response.text().await.unwrap();
    assert!(body.contains("Invalid state"));
    assert!(!body.contains("private-details"));
    assert!(callback_error(handle.await.unwrap()).contains("state mismatch"));
}

#[tokio::test]
async fn test_oauth_listener_cancellation() {
    let (cancel_tx, cancel_rx) = oneshot::channel();
    let (_port, handle) = start_oauth_listener("state".to_string(), cancel_rx, "google")
        .await
        .unwrap();

    let _ = cancel_tx.send(());
    let res = handle.await.unwrap();
    assert!(res.is_err());
    assert!(callback_error(res).contains("cancelled"));
}

#[tokio::test]
async fn test_oauth_listener_rejects_second_callback() {
    let state = "test_single_state".to_string();
    let (_cancel_tx, cancel_rx) = oneshot::channel();
    let (port, handle) = start_oauth_listener(state.clone(), cancel_rx, "google")
        .await
        .unwrap();

    let client = reqwest::Client::new();
    let resp = client
        .get(format!(
            "http://127.0.0.1:{}/?code=first_code&state={}",
            port, state
        ))
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), reqwest::StatusCode::OK);

    let mut callback = handle.await.unwrap().unwrap();
    assert_eq!(callback.code(), "first_code");
    callback.finish_success().await.unwrap();

    // The listener must now be closed and reject a second connection
    let second = client
        .get(format!(
            "http://127.0.0.1:{}/?code=second_code&state={}",
            port, state
        ))
        .send()
        .await;
    assert!(second.is_err());
}

#[tokio::test]
async fn test_oauth_listener_microsoft_root_path_success() {
    let state = "ms_test_state_987".to_string();
    let (_cancel_tx, cancel_rx) = oneshot::channel();
    let (port, handle) = start_oauth_listener(state.clone(), cancel_rx, "microsoft")
        .await
        .unwrap();

    let client = reqwest::Client::new();
    // Microsoft redirects to root path "/" without "/callback"
    let mut resp = client
        .get(format!(
            "http://127.0.0.1:{}/?code=mock_ms_code_abc&state={}",
            port, state
        ))
        .send()
        .await
        .unwrap();

    assert_eq!(resp.status(), reqwest::StatusCode::OK);
    let pending = resp.chunk().await.unwrap().unwrap();
    assert!(String::from_utf8_lossy(&pending).contains("Completing sign-in"));
    let mut callback = handle.await.unwrap().unwrap();
    assert_eq!(callback.code(), "mock_ms_code_abc");
    callback.finish_success().await.unwrap();
    assert!(resp.text().await.unwrap().contains("Signed in to Minomeet"));
}

#[tokio::test]
async fn test_oauth_listener_microsoft_rejects_callback_path() {
    let state = "ms_test_state_callback".to_string();
    let (_cancel_tx, cancel_rx) = oneshot::channel();
    let (port, handle) = start_oauth_listener(state.clone(), cancel_rx, "microsoft")
        .await
        .unwrap();

    let client = reqwest::Client::new();
    let resp = client
        .get(format!(
            "http://127.0.0.1:{}/callback?code=mock_code&state={}",
            port, state
        ))
        .send()
        .await
        .unwrap();

    assert_eq!(resp.status(), reqwest::StatusCode::NOT_FOUND);
    let res = handle.await.unwrap();
    assert!(res.is_err());
}

#[tokio::test]
async fn google_loopback_callback_rejects_non_root_path() {
    let state = "google_root_path".to_string();
    let (_cancel_tx, cancel_rx) = oneshot::channel();
    let (port, handle) = start_oauth_listener(state.clone(), cancel_rx, "google")
        .await
        .unwrap();

    let response = reqwest::Client::new()
        .get(format!(
            "http://127.0.0.1:{}/callback?code=mock_code&state={}",
            port, state
        ))
        .send()
        .await
        .unwrap();
    assert_eq!(response.status(), reqwest::StatusCode::NOT_FOUND);
    assert!(callback_error(handle.await.unwrap()).contains("Unexpected callback path"));
}

#[tokio::test]
async fn test_oauth_listener_microsoft_redirect_error_handling() {
    let state = "ms_err_state".to_string();
    let (_cancel_tx, cancel_rx) = oneshot::channel();
    let (port, handle) = start_oauth_listener(state.clone(), cancel_rx, "microsoft")
        .await
        .unwrap();

    let client = reqwest::Client::new();
    let resp = client
        .get(format!(
            "http://127.0.0.1:{}/?error=invalid_request&error_description=The+provided+value+for+the+input+parameter+'redirect_uri'+is+not+valid&state={}",
            port, state
        ))
        .send()
        .await
        .unwrap();

    assert_eq!(resp.status(), reqwest::StatusCode::BAD_REQUEST);
    let res = handle.await.unwrap();
    assert!(res.is_err());
    let err_msg = callback_error(res);
    assert!(err_msg.contains("invalid_request"));
    assert!(
        err_msg.contains("The provided value for the input parameter 'redirect_uri' is not valid")
    );
}

#[tokio::test]
async fn test_oauth_listener_escapes_html_error_reflection() {
    let state = "xss_err_state".to_string();
    let (_cancel_tx, cancel_rx) = oneshot::channel();
    let (port, handle) = start_oauth_listener(state.clone(), cancel_rx, "google")
        .await
        .unwrap();

    let client = reqwest::Client::new();
    let resp = client
        .get(format!(
            "http://127.0.0.1:{}/?error=access_denied&error_description=%3Cscript%3Ealert(1)%3C%2Fscript%3E&state={}",
            port, state
        ))
        .send()
        .await
        .unwrap();

    assert_eq!(resp.status(), reqwest::StatusCode::BAD_REQUEST);
    let body = resp.text().await.unwrap();
    assert!(!body.contains("<script>alert(1)</script>"));
    assert!(body.contains("&lt;script&gt;alert(1)&lt;/script&gt;"));
    assert!(handle.await.unwrap().is_err());
}
