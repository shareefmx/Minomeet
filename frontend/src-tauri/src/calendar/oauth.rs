// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use base64::prelude::*;
use rand::RngCore;
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::oneshot;
use url::Url;

pub struct PkcePair {
    pub code_verifier: String,
    pub code_challenge: String,
}

pub fn generate_pkce() -> PkcePair {
    let mut random_bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut random_bytes);
    let code_verifier = BASE64_URL_SAFE_NO_PAD.encode(random_bytes);

    let mut hasher = Sha256::new();
    hasher.update(code_verifier.as_bytes());
    let hash = hasher.finalize();
    let code_challenge = BASE64_URL_SAFE_NO_PAD.encode(hash);

    PkcePair {
        code_verifier,
        code_challenge,
    }
}

pub fn generate_state() -> String {
    let mut random_bytes = [0u8; 24];
    rand::thread_rng().fill_bytes(&mut random_bytes);
    BASE64_URL_SAFE_NO_PAD.encode(random_bytes)
}

async fn accept_connection(
    l4: &TcpListener,
    l6: Option<&TcpListener>,
) -> std::io::Result<(tokio::net::TcpStream, std::net::SocketAddr)> {
    if let Some(l6_ref) = l6 {
        tokio::select! {
            res4 = l4.accept() => res4,
            res6 = l6_ref.accept() => res6,
        }
    } else {
        l4.accept().await
    }
}

fn html_escape(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '<' => out.push_str("&lt;"),
            '>' => out.push_str("&gt;"),
            '"' => out.push_str("&quot;"),
            '\'' => out.push_str("&#39;"),
            _ => out.push(ch),
        }
    }
    out
}

pub async fn start_oauth_listener(
    expected_state: String,
    cancel_rx: oneshot::Receiver<()>,
    provider: &str,
) -> Result<(u16, tokio::task::JoinHandle<Result<String, String>>), String> {
    let ipv4_listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|e| format!("Failed to bind loopback TCP listener on 127.0.0.1: {}", e))?;
    let port = ipv4_listener
        .local_addr()
        .map_err(|e| format!("Failed to get listener port: {}", e))?
        .port();

    // Bind on ::1 as well so requests directed to "localhost" succeed whether the OS resolves to IPv4 or IPv6
    let ipv6_listener = TcpListener::bind(format!("[::1]:{}", port)).await.ok();
    let provider_name = provider.to_lowercase();

    let handle = tokio::spawn(async move {
        tokio::select! {
            _ = cancel_rx => {
                Err("OAuth sign-in was cancelled by user".to_string())
            }
            _ = tokio::time::sleep(tokio::time::Duration::from_secs(180)) => {
                Err("Sign-in timed out after 3 minutes. Please try again.".to_string())
            }
            res = accept_connection(&ipv4_listener, ipv6_listener.as_ref()) => {
                match res {
                    Ok((mut stream, _)) => {
                        let mut buffer = Vec::with_capacity(4096);
                        let mut chunk = [0u8; 2048];
                        loop {
                            let n = match stream.read(&mut chunk).await {
                                Ok(0) => break,
                                Ok(bytes) => bytes,
                                Err(e) => return Err(format!("Socket read error: {}", e)),
                            };
                            buffer.extend_from_slice(&chunk[..n]);
                            if buffer.windows(4).any(|w| w == b"\r\n\r\n") || buffer.len() >= 16_384 {
                                break;
                            }
                        }
                        let req_text = String::from_utf8_lossy(&buffer);

                        let first_line = req_text.lines().next().unwrap_or("");
                        let parts: Vec<&str> = first_line.split_whitespace().collect();
                        if parts.len() < 2 || parts[0] != "GET" {
                            let resp = "HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
                            let _ = stream.write_all(resp.as_bytes()).await;
                            return Err("Invalid HTTP request".to_string());
                        }

                        let target_url = format!("http://127.0.0.1:{}{}", port, parts[1]);
                        let parsed_url = match Url::parse(&target_url) {
                            Ok(u) => u,
                            Err(_) => {
                                let resp = "HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
                                let _ = stream.write_all(resp.as_bytes()).await;
                                return Err("Invalid URL format".to_string());
                            }
                        };

                        let is_valid_path = if provider_name == "microsoft" {
                            parsed_url.path() == "/" || parsed_url.path().is_empty()
                        } else {
                            parsed_url.path() == "/callback"
                        };

                        if !is_valid_path {
                            let resp = "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
                            let _ = stream.write_all(resp.as_bytes()).await;
                            return Err(format!("Unexpected callback path '{}' for provider '{}'", parsed_url.path(), provider_name));
                        }

                        let mut code_param = None;
                        let mut state_param = None;
                        let mut error_param = None;
                        let mut error_desc_param = None;

                        for (k, v) in parsed_url.query_pairs() {
                            if k == "code" {
                                code_param = Some(v.to_string());
                            } else if k == "state" {
                                state_param = Some(v.to_string());
                            } else if k == "error" {
                                error_param = Some(v.to_string());
                            } else if k == "error_description" {
                                error_desc_param = Some(v.to_string());
                            }
                        }

                        if let Some(err) = error_param {
                            let desc = error_desc_param.unwrap_or_default();
                            let display_err = if !desc.is_empty() {
                                format!("{}: {}", err, desc)
                            } else {
                                format!("Authorization error from provider: {}", err)
                            };

                            let redirect_uri_for_log = if provider_name == "microsoft" {
                                format!("http://localhost:{}", port)
                            } else {
                                format!("http://127.0.0.1:{}/callback", port)
                            };

                            eprintln!(
                                "[OAuth Error Callback] provider: {}, error: {}, desc: {}, redirect_uri: {}",
                                provider_name, err, desc, redirect_uri_for_log
                            );
                            log::warn!(
                                "OAuth error callback for {}: error={}, desc={}. redirect_uri sent: {}",
                                provider_name,
                                err,
                                desc,
                                redirect_uri_for_log
                            );

                            let escaped_err = html_escape(&display_err);
                            let html = format!(r##"<!DOCTYPE html><html><body style="font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;background:#f9fafb;"><div style="background:#fff;border:1px solid #fee2e2;border-radius:16px;padding:32px;max-width:540px;text-align:center;"><h1 style="color:#dc2626;font-size:18px;">Sign-in error</h1><p style="color:#111827;font-size:13px;word-break:break-word;line-height:1.5;">{}</p></div></body></html>"##, escaped_err);
                            let resp = format!("HTTP/1.1 400 Bad Request\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", html.len(), html);
                            let _ = stream.write_all(resp.as_bytes()).await;
                            return Err(display_err);
                        }

                        if state_param.as_deref() != Some(&expected_state) {
                            let html = r##"<!DOCTYPE html><html><body style="font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;background:#f9fafb;"><div style="background:#fff;border:1px solid #fee2e2;border-radius:16px;padding:32px;max-width:400px;text-align:center;"><h1 style="color:#dc2626;font-size:18px;">Invalid state</h1><p style="color:#6b7280;font-size:14px;">State mismatch. Authorization aborted for security.</p></div></body></html>"##;
                            let resp = format!("HTTP/1.1 400 Bad Request\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", html.len(), html);
                            let _ = stream.write_all(resp.as_bytes()).await;
                            return Err("OAuth state mismatch".to_string());
                        }

                        let code = match code_param {
                            Some(c) if !c.is_empty() => c,
                            _ => {
                                let html = r##"<!DOCTYPE html><html><body style="font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;background:#f9fafb;"><div style="background:#fff;border:1px solid #fee2e2;border-radius:16px;padding:32px;max-width:400px;text-align:center;"><h1 style="color:#dc2626;font-size:18px;">Missing code</h1><p style="color:#6b7280;font-size:14px;">No authorization code returned.</p></div></body></html>"##;
                                let resp = format!("HTTP/1.1 400 Bad Request\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", html.len(), html);
                                let _ = stream.write_all(resp.as_bytes()).await;
                                return Err("No authorization code found in callback query".to_string());
                            }
                        };

                        let success_html = r##"<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Minomeet - Calendar Connected</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; background: #f9fafb; color: #111827; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; }
    .card { background: #ffffff; border: 1px solid #e5e7eb; border-radius: 16px; padding: 32px; max-width: 400px; text-align: center; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05); }
    .icon { width: 48px; height: 48px; margin: 0 auto 16px; background: #eff6ff; color: #2563eb; border-radius: 50%; display: flex; align-items: center; justify-content: center; }
    h1 { font-size: 18px; font-weight: 600; margin: 0 0 8px; color: #111827; }
    p { font-size: 14px; color: #6b7280; margin: 0; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#2563eb" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
        <path d="M20 6L9 17l-5-5"/>
      </svg>
    </div>
    <h1>Signed in to Minomeet</h1>
    <p>You can close this tab and return to the app.</p>
  </div>
</body>
</html>"##;
                        let resp = format!("HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", success_html.len(), success_html);
                        let _ = stream.write_all(resp.as_bytes()).await;
                        let _ = stream.flush().await;

                        Ok(code)
                    }
                    Err(e) => Err(format!("Listener accept error: {}", e)),
                }
            }
        }
    });

    Ok((port, handle))
}

#[cfg(test)]
mod tests {
    use super::*;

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
        let (port, handle) = start_oauth_listener(state.clone(), cancel_rx, "google").await.unwrap();

        let client = reqwest::Client::new();
        let resp = client
            .get(format!("http://127.0.0.1:{}/callback?code=mock_auth_code_xyz&state={}", port, state))
            .send()
            .await
            .unwrap();

        assert_eq!(resp.status(), reqwest::StatusCode::OK);
        let body = resp.text().await.unwrap();
        assert!(body.contains("Signed in to Minomeet"));

        let code = handle.await.unwrap().unwrap();
        assert_eq!(code, "mock_auth_code_xyz");
    }

    #[tokio::test]
    async fn test_oauth_listener_state_mismatch() {
        let state = "expected_state".to_string();
        let (_cancel_tx, cancel_rx) = oneshot::channel();
        let (port, handle) = start_oauth_listener(state, cancel_rx, "google").await.unwrap();

        let client = reqwest::Client::new();
        let resp = client
            .get(format!("http://127.0.0.1:{}/callback?code=mock_code&state=wrong_state", port))
            .send()
            .await
            .unwrap();

        assert_eq!(resp.status(), reqwest::StatusCode::BAD_REQUEST);
        let res = handle.await.unwrap();
        assert!(res.is_err());
        assert!(res.unwrap_err().contains("state mismatch"));
    }

    #[tokio::test]
    async fn test_oauth_listener_cancellation() {
        let (cancel_tx, cancel_rx) = oneshot::channel();
        let (_port, handle) = start_oauth_listener("state".to_string(), cancel_rx, "google").await.unwrap();

        let _ = cancel_tx.send(());
        let res = handle.await.unwrap();
        assert!(res.is_err());
        assert!(res.unwrap_err().contains("cancelled"));
    }

    #[tokio::test]
    async fn test_oauth_listener_rejects_second_callback() {
        let state = "test_single_state".to_string();
        let (_cancel_tx, cancel_rx) = oneshot::channel();
        let (port, handle) = start_oauth_listener(state.clone(), cancel_rx, "google").await.unwrap();

        let client = reqwest::Client::new();
        let resp = client
            .get(format!("http://127.0.0.1:{}/callback?code=first_code&state={}", port, state))
            .send()
            .await
            .unwrap();
        assert_eq!(resp.status(), reqwest::StatusCode::OK);

        let code = handle.await.unwrap().unwrap();
        assert_eq!(code, "first_code");

        // The listener must now be closed and reject a second connection
        let second = client
            .get(format!("http://127.0.0.1:{}/callback?code=second_code&state={}", port, state))
            .send()
            .await;
        assert!(second.is_err());
    }

    #[tokio::test]
    async fn test_oauth_listener_microsoft_root_path_success() {
        let state = "ms_test_state_987".to_string();
        let (_cancel_tx, cancel_rx) = oneshot::channel();
        let (port, handle) = start_oauth_listener(state.clone(), cancel_rx, "microsoft").await.unwrap();

        let client = reqwest::Client::new();
        // Microsoft redirects to root path "/" without "/callback"
        let resp = client
            .get(format!("http://127.0.0.1:{}/?code=mock_ms_code_abc&state={}", port, state))
            .send()
            .await
            .unwrap();

        assert_eq!(resp.status(), reqwest::StatusCode::OK);
        let body = resp.text().await.unwrap();
        assert!(body.contains("Signed in to Minomeet"));

        let code = handle.await.unwrap().unwrap();
        assert_eq!(code, "mock_ms_code_abc");
    }

    #[tokio::test]
    async fn test_oauth_listener_microsoft_rejects_callback_path() {
        let state = "ms_test_state_callback".to_string();
        let (_cancel_tx, cancel_rx) = oneshot::channel();
        let (port, handle) = start_oauth_listener(state.clone(), cancel_rx, "microsoft").await.unwrap();

        let client = reqwest::Client::new();
        let resp = client
            .get(format!("http://127.0.0.1:{}/callback?code=mock_code&state={}", port, state))
            .send()
            .await
            .unwrap();

        assert_eq!(resp.status(), reqwest::StatusCode::NOT_FOUND);
        let res = handle.await.unwrap();
        assert!(res.is_err());
    }

    #[tokio::test]
    async fn test_oauth_listener_microsoft_redirect_error_handling() {
        let state = "ms_err_state".to_string();
        let (_cancel_tx, cancel_rx) = oneshot::channel();
        let (port, handle) = start_oauth_listener(state.clone(), cancel_rx, "microsoft").await.unwrap();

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
        let err_msg = res.unwrap_err();
        assert!(err_msg.contains("invalid_request"));
        assert!(err_msg.contains("The provided value for the input parameter 'redirect_uri' is not valid"));
    }

    #[tokio::test]
    async fn test_oauth_listener_escapes_html_error_reflection() {
        let state = "xss_err_state".to_string();
        let (_cancel_tx, cancel_rx) = oneshot::channel();
        let (port, handle) = start_oauth_listener(state.clone(), cancel_rx, "google").await.unwrap();

        let client = reqwest::Client::new();
        let resp = client
            .get(format!(
                "http://127.0.0.1:{}/callback?error=access_denied&error_description=%3Cscript%3Ealert(1)%3C%2Fscript%3E&state={}",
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
}
