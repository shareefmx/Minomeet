// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

pub fn format_timestamp(seconds: f64) -> String {
    let total_seconds = seconds as u64;
    let hours = total_seconds / 3600;
    let minutes = (total_seconds % 3600) / 60;
    let secs = total_seconds % 60;
    format!("{:02}:{:02}:{:02}", hours, minutes, secs)
}

pub(crate) const MAX_LOG_RECORD_CHARS: usize = 4_096;

struct CappedLogLine {
    value: String,
    chars: usize,
    max_chars: usize,
    truncated: bool,
}
impl CappedLogLine {
    fn new(max_chars: usize) -> Self {
        Self {
            value: String::new(),
            chars: 0,
            max_chars,
            truncated: false,
        }
    }

    fn finish(mut self) -> String {
        if self.truncated {
            self.value.push('…');
        }
        self.value
    }
}

impl std::fmt::Write for CappedLogLine {
    fn write_str(&mut self, value: &str) -> std::fmt::Result {
        for character in value.chars() {
            if self.chars == self.max_chars {
                self.truncated = true;
                break;
            }
            self.value
                .push(if character.is_control() { ' ' } else { character });
            self.chars += 1;
        }
        Ok(())
    }
}

pub(crate) fn bounded_log_line(arguments: std::fmt::Arguments<'_>) -> String {
    let mut line = CappedLogLine::new(MAX_LOG_RECORD_CHARS);
    let _ = std::fmt::write(&mut line, arguments);
    line.finish()
}

#[cfg(test)]
pub(crate) fn log_snippet(value: &str, max_chars: usize) -> String {
    use std::fmt::Write;

    let mut snippet = CappedLogLine::new(max_chars);
    let _ = snippet.write_str(value);
    snippet.finish()
}

pub(crate) fn url_origin_for_log(raw: &str) -> String {
    let Ok(url) = url::Url::parse(raw) else {
        return "<invalid-url>".to_string();
    };
    let Some(host) = url.host_str() else {
        return "<invalid-url>".to_string();
    };

    match url.port() {
        Some(port) => format!("{}://{}:{}", url.scheme(), host, port),
        None => format!("{}://{}", url.scheme(), host),
    }
}

#[cfg(test)]
mod tests {
    use super::{bounded_log_line, log_snippet, url_origin_for_log, MAX_LOG_RECORD_CHARS};

    #[test]
    fn logging_helpers_bound_content_and_strip_url_secrets() {
        assert_eq!(log_snippet("short", 10), "short");
        assert_eq!(log_snippet("résumé", 3), "rés…");
        assert_eq!(log_snippet("a\r\nb\u{7f}", 5), "a  b ");
        assert_eq!(log_snippet("nonempty", 0), "…");
        assert_eq!(
            url_origin_for_log("https://user:secret@example.com:8443/path?token=secret#fragment"),
            "https://example.com:8443"
        );
        assert_eq!(url_origin_for_log("mailto:person@example.com"), "<invalid-url>");
        assert_eq!(bounded_log_line(format_args!("a\r\nb")), "a  b");

        let endpoint = "https://user:ENDPOINT_SECRET@example.com/path?token=QUERY_SECRET";
        let line = bounded_log_line(format_args!(
            "endpoint_origin={}, response_bytes={}, meeting_name_configured={}",
            url_origin_for_log(endpoint),
            "REMOTE_BODY_SECRET".len(),
            Some("MEETING_TITLE_SECRET").is_some()
        ));
        for marker in [
            "ENDPOINT_SECRET",
            "QUERY_SECRET",
            "REMOTE_BODY_SECRET",
            "MEETING_TITLE_SECRET",
        ] {
            assert!(!line.contains(marker));
        }

        let oversized = "x".repeat(10_000_001);
        let line = bounded_log_line(format_args!("{}\r\n", oversized));
        assert_eq!(line.chars().count(), MAX_LOG_RECORD_CHARS + 1);
        assert!(line.ends_with('…'));
    }
}

/// Returns true if the given host strictly designates the local loopback interface.
pub fn is_loopback_host(host: &str) -> bool {
    matches!(
        host.trim().to_ascii_lowercase().as_str(),
        "localhost" | "127.0.0.1" | "::1" | "[::1]"
    )
}

/// Validates an external or local AI/webhook HTTP endpoint URL:
/// - Rejects embedded userinfo (`user:pass@host`) and non-http(s) schemes.
/// - Blocks link-local cloud metadata (`169.254.*`, `metadata.google.internal`, `100.100.100.200`),
///   unspecified (`0.0.0.0`, `::`, `[::]`), and link-local IPv6 (`fe80:`).
/// - Requires `https://` for remote hosts; allows `http://` only for loopback interfaces
///   unless `allow_remote_http` is explicitly true.
pub fn validate_network_endpoint_url(
    raw_url: &str,
    allow_remote_http: bool,
) -> Result<url::Url, String> {
    let trimmed = raw_url.trim();
    let parsed = url::Url::parse(trimmed)
        .map_err(|_| "Endpoint must be a valid http:// or https:// URL".to_string())?;
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err("Endpoint URL must not contain embedded credentials".to_string());
    }
    let scheme = parsed.scheme();
    if scheme != "http" && scheme != "https" {
        return Err("Endpoint must start with http:// or https://".to_string());
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| "Endpoint URL must contain a valid host".to_string())?
        .to_ascii_lowercase();
    if host == "169.254.169.254"
        || host.starts_with("169.254.")
        || host == "metadata.google.internal"
        || host == "100.100.100.200"
        || host == "0.0.0.0"
        || host == "::"
        || host == "[::]"
        || host.starts_with("fe80:")
        || host.starts_with("[fe80:")
    {
        return Err("Refusing link-local metadata or unspecified endpoint host".to_string());
    }
    if scheme == "http" && !is_loopback_host(&host) && !allow_remote_http {
        return Err(
            "Cleartext http:// is restricted to localhost loopback; remote endpoints must use https://"
                .to_string(),
        );
    }
    Ok(parsed)
}

/// Builds a hardened reqwest HTTP client with TLS >= 1.2 enforced, optional strict HTTPS-only
/// mode, Referer disabled, bounded timeouts, and an anti-downgrade redirect policy that stops
/// any HTTPS->HTTP downgrade or cross-host redirect.
pub fn build_hardened_http_client(
    timeout_secs: u64,
    https_only: bool,
) -> Result<reqwest::Client, String> {
    let policy = reqwest::redirect::Policy::custom(|attempt| {
        if attempt.previous().len() >= 5 {
            return attempt.stop();
        }
        if let Some(prev) = attempt.previous().last() {
            let same_scheme = prev.scheme() == attempt.url().scheme();
            let same_host = prev.host_str() == attempt.url().host_str();
            let same_port = prev.port_or_known_default() == attempt.url().port_or_known_default();
            if !same_scheme || !same_host || !same_port {
                return attempt.stop();
            }
        }
        attempt.follow()
    });

    reqwest::Client::builder()
        .min_tls_version(reqwest::tls::Version::TLS_1_2)
        .https_only(https_only)
        .referer(false)
        .redirect(policy)
        .timeout(std::time::Duration::from_secs(timeout_secs))
        .build()
        .map_err(|e| format!("Failed to create hardened HTTP client: {}", e))
}

/// Validates a Microsoft Graph `@odata.nextLink` pagination URL to prevent token forwarding
/// to third-party domains.
pub fn validate_microsoft_graph_next_link(raw_url: &str) -> Result<String, String> {
    let parsed = url::Url::parse(raw_url.trim())
        .map_err(|_| "Invalid Microsoft Graph pagination URL".to_string())?;
    let host = parsed
        .host_str()
        .ok_or_else(|| "Microsoft Graph pagination URL missing host".to_string())?
        .to_ascii_lowercase();
    if parsed.scheme() != "https" || host != "graph.microsoft.com" {
        return Err(
            "Refusing Microsoft Graph pagination URL outside https://graph.microsoft.com"
                .to_string(),
        );
    }
    Ok(parsed.to_string())
}

/// Opens macOS System Settings to a specific privacy preference pane
#[cfg(target_os = "macos")]
#[tauri::command]
pub async fn open_system_settings(preference_pane: String) -> Result<(), String> {
    use std::process::Command;

    const ALLOWED_PANES: &[&str] = &[
        "Privacy_Microphone",
        "Privacy_ScreenCapture",
        "Privacy_ListenEvent",
        "Privacy_AllFiles",
        "Privacy_Accessibility",
        "Privacy_Camera",
        "Privacy",
    ];
    let trimmed = preference_pane.trim();
    if !ALLOWED_PANES.contains(&trimmed) {
        return Err(format!("Unsupported macOS privacy preference pane: '{}'", trimmed));
    }

    // Construct the URL for System Settings
    let url = format!("x-apple.systempreferences:com.apple.preference.security?{}", trimmed);

    // Use the 'open' command on macOS to open the URL
    Command::new("open")
        .arg(&url)
        .spawn()
        .map_err(|e| format!("Failed to open system settings: {}", e))?;

    Ok(())
} 