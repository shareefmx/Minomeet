# TLS Protocol Security, Certificate Verification & Auth Header Protection

Covers OpenSSF Silver criteria `crypto_tls12`, `crypto_certificate_verification`, and `crypto_verification_private`.

---

## 1. TLS Version & Cipher Configuration (`crypto_tls12`)

- **Rust Backend (`utils::build_hardened_http_client`):** All hardened cloud API, calendar, Ask-AI, and health-check HTTP clients enforce `.min_tls_version(reqwest::tls::Version::TLS_1_2)` explicitly via `reqwest 0.11` (`native-tls 0.2`, negotiating TLS 1.3 or TLS 1.2 over macOS SecureTransport, Windows SChannel, and OpenSSL on Linux).
- **Updater (`tauri-plugin-updater` / `reqwest 0.13` + `rustls 0.23`):** Enforces TLS 1.2/1.3 modern cipher suites (`ring 0.17` backend) by default without legacy SSLv3 / TLS 1.0 / TLS 1.1 support.
- **WebView (`fetch`):** Uses WKWebView (macOS), WebView2 (Windows), and WebKitGTK (Linux) system TLS stacks (TLS 1.2+ enabled; SSLv3/TLS 1.0/1.1 disabled at OS policy).

---

## 2. Certificate & Hostname Verification (`crypto_certificate_verification`)

- **Strict Verification Enabled Everywhere:** Zero occurrences of `danger_accept_invalid_certs`, `danger_accept_invalid_hostnames`, `rejectUnauthorized: false`, or `NODE_TLS_REJECT_UNAUTHORIZED=0` exist in application or CI code.
- **No Unaudited Pinning Lock-In:** Standard OS CA / WebPKI validation is used cleanly without fragile hardcoded leaf pins that break on rotation.
- **Automated Verification Tests:** [`frontend/src-tauri/tests/security_fuzz.rs`](../frontend/src-tauri/tests/security_fuzz.rs) spawns an isolated local TLS test listener (self-signed untrusted certificate and wrong-hostname certificate) and empirically verifies that `build_hardened_http_client` **rejects** untrusted/invalid certificates before any HTTP request or `Authorization` header is transmitted.

---

## 3. Private Authentication Protection (`crypto_verification_private`)

1. **TLS Handshake Before Secret Transmission:** When TLS validation fails, `reqwest` aborts during the TLS handshake before sending HTTP headers (`Authorization: Bearer`, `x-api-key`, `x-goog-api-key`). Verified by local TLS failure-injection test capturing server bytes read (`0` bytes received when client rejects certificate).
2. **Header-Only Auth & Log Redaction:** Gemini API calls use `x-goog-api-key` headers cleanly (never URL `?key=` query strings), network error strings avoid leaking URLs/secrets, and anti-downgrade redirect policy stops cross-host or `https -> http` redirects.
