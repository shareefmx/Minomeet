// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use base64::prelude::*;
use rand::RngCore;
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::oneshot;
use url::Url;
use zeroize::Zeroize;

pub struct PkcePair {
    pub code_verifier: String,
    pub code_challenge: String,
}

impl Drop for PkcePair {
    fn drop(&mut self) {
        self.code_verifier.zeroize();
        self.code_challenge.zeroize();
    }
}

/// A validated authorization callback whose browser response remains pending until the
/// desktop app finishes exchanging and storing the authenticated session.
pub struct PendingOAuthCallback {
    code: String,
    stream: TcpStream,
    page_nonce: String,
    provider_label: &'static str,
}

impl Drop for PendingOAuthCallback {
    fn drop(&mut self) {
        self.code.zeroize();
        self.page_nonce.zeroize();
    }
}

impl PendingOAuthCallback {
    pub fn code(&self) -> &str {
        &self.code
    }

    pub async fn finish_success(&mut self) -> std::io::Result<()> {
        self.finish(true).await
    }

    pub async fn finish_failure(&mut self) -> std::io::Result<()> {
        self.finish(false).await
    }

    async fn finish(&mut self, success: bool) -> std::io::Result<()> {
        let script = if success {
            format!("document.body.dataset.authStatus='success';document.title='Minomeet - Calendar Connected';document.getElementById('icon').textContent='✓';document.getElementById('title').textContent='Signed in to Minomeet';document.getElementById('detail').textContent='Your {} Calendar session is verified and saved. You can return to the app.';", self.provider_label)
        } else {
            "document.body.dataset.authStatus='failure';document.title='Minomeet - Sign-in Failed';document.getElementById('icon').textContent='!';document.getElementById('title').textContent='Sign-in was not completed';document.getElementById('detail').textContent='Return to Minomeet to review the error and retry sign-in.'".to_string()
        };
        let final_html = format!(
            "<script nonce=\"{}\">{}</script></body></html>",
            self.page_nonce, script
        );
        write_http_chunk(&mut self.stream, final_html.as_bytes()).await?;
        self.stream.write_all(b"0\r\n\r\n").await?;
        self.stream.flush().await
    }
}

async fn write_http_chunk(stream: &mut TcpStream, chunk: &[u8]) -> std::io::Result<()> {
    stream
        .write_all(format!("{:X}\r\n", chunk.len()).as_bytes())
        .await?;
    stream.write_all(chunk).await?;
    stream.write_all(b"\r\n").await?;
    stream.flush().await
}

fn provider_label(provider: &str) -> &'static str {
    if provider.eq_ignore_ascii_case("microsoft") {
        "Microsoft"
    } else {
        "Google"
    }
}

async fn start_pending_browser_response(
    stream: &mut TcpStream,
    provider: &str,
) -> std::io::Result<String> {
    let page_nonce = generate_state();
    let headers = format!(
        "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nTransfer-Encoding: chunked\r\nConnection: close\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nX-Content-Type-Options: nosniff\r\nContent-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-{}'; base-uri 'none'; form-action 'none'\r\n\r\n",
        page_nonce
    );
    stream.write_all(headers.as_bytes()).await?;
    let pending_html = r##"<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Minomeet - Completing Sign-in</title>
<style>body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:#f9fafb;color:#111827;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0}.card{background:#fff;border:1px solid #e5e7eb;border-radius:16px;padding:32px;max-width:440px;text-align:center;box-shadow:0 4px 8px #0000000d}.icon{width:48px;height:48px;margin:0 auto 16px;background:#eff6ff;color:#2563eb;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:24px}h1{font-size:18px;margin:0 0 8px}p{font-size:14px;color:#6b7280;margin:0;line-height:1.5}</style>
<script nonce="__PAGE_NONCE__">setTimeout(()=>{if(document.body.dataset.authStatus==='pending'){document.body.dataset.authStatus='timeout';document.title='Minomeet - Sign-in Pending';document.getElementById('icon').textContent='!';document.getElementById('title').textContent='Sign-in could not be confirmed';document.getElementById('detail').textContent='Return to Minomeet to check its status. Retry sign-in if the app reports an error.'}},60000);</script></head>
<body data-auth-status="pending"><main class="card" aria-live="polite"><div class="icon" id="icon">…</div><h1 id="title">Completing sign-in</h1><p id="detail">Minomeet is verifying your __PROVIDER__ account and securely saving the calendar session. This page will update when sign-in is complete.</p></main>
"##.replace("__PROVIDER__", provider_label(provider)).replace("__PAGE_NONCE__", &page_nonce);
    write_http_chunk(stream, pending_html.as_bytes()).await?;
    Ok(page_nonce)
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
) -> Result<(u16, tokio::task::JoinHandle<Result<PendingOAuthCallback, String>>), String> {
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

                        // Google Desktop OAuth uses a loopback redirect URI containing only
                        // the IP and dynamically allocated port. Microsoft also uses `/`.
                        let is_valid_path = parsed_url.path() == "/" || parsed_url.path().is_empty();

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

                        // Validate state for both success and error callbacks before using any
                        // provider-supplied query parameters.
                        if state_param.as_deref() != Some(&expected_state) {
                            let html = r##"<!DOCTYPE html><html><body style="font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;background:#f9fafb;"><div style="background:#fff;border:1px solid #fee2e2;border-radius:16px;padding:32px;max-width:400px;text-align:center;"><h1 style="color:#dc2626;font-size:18px;">Invalid state</h1><p style="color:#6b7280;font-size:14px;">State mismatch. Authorization aborted for security.</p></div></body></html>"##;
                            let resp = format!("HTTP/1.1 400 Bad Request\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{}", html.len(), html);
                            let _ = stream.write_all(resp.as_bytes()).await;
                            return Err("OAuth state mismatch".to_string());
                        }

                        if let Some(err) = error_param {
                            let desc = error_desc_param.unwrap_or_default();
                            let display_err = if !desc.is_empty() {
                                format!("{}: {}", err, desc)
                            } else {
                                format!("Authorization error from provider: {}", err)
                            };

                            eprintln!(
                                "[OAuth Error Callback] provider: {}, error: {}",
                                provider_name, err
                            );
                            log::warn!(
                                "OAuth error callback for {}: error={}",
                                provider_name,
                                err
                            );

                            let escaped_err = html_escape(&display_err);
                            let html = format!(r##"<!DOCTYPE html><html><body style="font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;background:#f9fafb;"><div style="background:#fff;border:1px solid #fee2e2;border-radius:16px;padding:32px;max-width:540px;text-align:center;"><h1 style="color:#dc2626;font-size:18px;">Sign-in error</h1><p style="color:#111827;font-size:13px;word-break:break-word;line-height:1.5;">{}</p></div></body></html>"##, escaped_err);
                            let resp = format!("HTTP/1.1 400 Bad Request\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{}", html.len(), html);
                            let _ = stream.write_all(resp.as_bytes()).await;
                            return Err(display_err);
                        }

                        let code = match code_param {
                            Some(c) if !c.is_empty() => c,
                            _ => {
                                let html = r##"<!DOCTYPE html><html><body style="font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;background:#f9fafb;"><div style="background:#fff;border:1px solid #fee2e2;border-radius:16px;padding:32px;max-width:400px;text-align:center;"><h1 style="color:#dc2626;font-size:18px;">Missing code</h1><p style="color:#6b7280;font-size:14px;">No authorization code returned.</p></div></body></html>"##;
                                let resp = format!("HTTP/1.1 400 Bad Request\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{}", html.len(), html);
                                let _ = stream.write_all(resp.as_bytes()).await;
                                return Err("No authorization code found in callback query".to_string());
                            }
                        };

                        let page_nonce = start_pending_browser_response(&mut stream, &provider_name)
                            .await
                            .map_err(|e| format!("Failed to show sign-in progress in browser: {}", e))?;

                        Ok(PendingOAuthCallback {
                            code,
                            stream,
                            page_nonce,
                            provider_label: provider_label(&provider_name),
                        })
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
        let (port, handle) = start_oauth_listener(state.clone(), cancel_rx, "google").await.unwrap();

        let client = reqwest::Client::new();
        let mut resp = client
            .get(format!("http://127.0.0.1:{}/?code=mock_auth_code_xyz&state={}", port, state))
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
        let (port, handle) = start_oauth_listener(state.clone(), cancel_rx, "google").await.unwrap();

        let client = reqwest::Client::new();
        let mut response = client
            .get(format!("http://127.0.0.1:{}/?code=mock_code&state={}", port, state))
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
        let (port, handle) = start_oauth_listener(state, cancel_rx, "google").await.unwrap();

        let client = reqwest::Client::new();
        let resp = client
            .get(format!("http://127.0.0.1:{}/?code=mock_code&state=wrong_state", port))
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
        let (port, handle) = start_oauth_listener(state, cancel_rx, "google").await.unwrap();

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
        let (_port, handle) = start_oauth_listener("state".to_string(), cancel_rx, "google").await.unwrap();

        let _ = cancel_tx.send(());
        let res = handle.await.unwrap();
        assert!(res.is_err());
        assert!(callback_error(res).contains("cancelled"));
    }

    #[tokio::test]
    async fn test_oauth_listener_rejects_second_callback() {
        let state = "test_single_state".to_string();
        let (_cancel_tx, cancel_rx) = oneshot::channel();
        let (port, handle) = start_oauth_listener(state.clone(), cancel_rx, "google").await.unwrap();

        let client = reqwest::Client::new();
        let resp = client
            .get(format!("http://127.0.0.1:{}/?code=first_code&state={}", port, state))
            .send()
            .await
            .unwrap();
        assert_eq!(resp.status(), reqwest::StatusCode::OK);

        let mut callback = handle.await.unwrap().unwrap();
        assert_eq!(callback.code(), "first_code");
        callback.finish_success().await.unwrap();

        // The listener must now be closed and reject a second connection
        let second = client
            .get(format!("http://127.0.0.1:{}/?code=second_code&state={}", port, state))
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
        let mut resp = client
            .get(format!("http://127.0.0.1:{}/?code=mock_ms_code_abc&state={}", port, state))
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
    async fn google_loopback_callback_rejects_non_root_path() {
        let state = "google_root_path".to_string();
        let (_cancel_tx, cancel_rx) = oneshot::channel();
        let (port, handle) = start_oauth_listener(state.clone(), cancel_rx, "google").await.unwrap();

        let response = reqwest::Client::new()
            .get(format!("http://127.0.0.1:{}/callback?code=mock_code&state={}", port, state))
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
        let err_msg = callback_error(res);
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
}
