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
) -> Result<
    (
        u16,
        tokio::task::JoinHandle<Result<PendingOAuthCallback, String>>,
    ),
    String,
> {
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
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpStream;

    async fn pending_callback_pair() -> (TcpStream, PendingOAuthCallback) {
        let (_cancel_tx, cancel_rx) = oneshot::channel();
        let (port, callback_task) =
            start_oauth_listener("expected-state".to_string(), cancel_rx, "google")
                .await
                .unwrap();
        let mut browser = TcpStream::connect(("127.0.0.1", port)).await.unwrap();
        browser
            .write_all(
                b"GET /?code=authorization-code&state=expected-state HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: keep-alive\r\n\r\n",
            )
            .await
            .unwrap();
        let callback = callback_task.await.unwrap().unwrap();
        (browser, callback)
    }

    async fn read_until(browser: &mut TcpStream, response: &mut Vec<u8>, marker: &str) {
        let mut chunk = [0_u8; 2048];
        tokio::time::timeout(tokio::time::Duration::from_secs(5), async {
            loop {
                let read = browser.read(&mut chunk).await?;
                if read == 0 {
                    break;
                }
                response.extend_from_slice(&chunk[..read]);
                if String::from_utf8_lossy(response).contains(marker) {
                    break;
                }
            }
            Ok::<(), std::io::Error>(())
        })
        .await
        .expect("browser callback response timed out")
        .expect("failed to read browser callback response");
    }

    #[tokio::test]
    async fn browser_callback_stays_pending_until_failed_exchange_is_reported() {
        let (mut browser, mut callback) = pending_callback_pair().await;
        let mut response = Vec::new();
        read_until(&mut browser, &mut response, "Completing sign-in").await;

        let pending_page = String::from_utf8_lossy(&response);
        assert!(pending_page.contains("data-auth-status=\"pending\""));
        assert!(!pending_page.contains("Signed in to Minomeet"));

        callback.finish_failure().await.unwrap();
        read_until(&mut browser, &mut response, "Sign-in was not completed").await;
        let failed_page = String::from_utf8_lossy(&response);
        assert!(failed_page.contains("authStatus='failure'"));
        assert!(failed_page.contains("Sign-in was not completed"));
        assert!(!failed_page.contains("Signed in to Minomeet"));
    }

    #[tokio::test]
    async fn browser_callback_reports_success_only_when_app_finishes_verification() {
        let (mut browser, mut callback) = pending_callback_pair().await;
        let mut response = Vec::new();
        read_until(&mut browser, &mut response, "Completing sign-in").await;
        assert!(!String::from_utf8_lossy(&response).contains("Signed in to Minomeet"));

        callback.finish_success().await.unwrap();
        read_until(&mut browser, &mut response, "Signed in to Minomeet").await;
        let finished_page = String::from_utf8_lossy(&response);
        assert!(finished_page.contains("authStatus='success'"));
        assert!(finished_page.contains("verified and saved"));
    }
}
