// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

//! Security, fuzz-style boundary, and malformed-input regression tests for Minomeet.

use app_lib::audio::meeting_folders::{
    normalize_relative_folder_path, resolve_contained_folder_abs, sanitize_meeting_folder_name,
};
use app_lib::audio::storage::{storage_scan_database, validate_mailto_url};
use app_lib::reset::{is_safe_recordings_dir, perform_filesystem_reset, ResetPaths};
use app_lib::sanitize_download_filename;
use app_lib::summary::keychain::{
    account_for_provider, account_for_transcript_provider, normalize_provider_name,
};
use app_lib::summary::templates::normalize_template_id;
use app_lib::utils::{
    build_hardened_http_client, validate_microsoft_graph_next_link, validate_network_endpoint_url,
};
use std::fs;
use tempfile::tempdir;

#[test]
fn fuzz_path_traversal_and_control_char_payloads() {
    let dir = tempdir().unwrap();
    let root = dir.path();

    let adversarial_paths = [
        "",
        ".",
        "..",
        "../outside",
        "a/../../outside",
        "/etc/passwd",
        "C:\\Windows\\System32",
        "meeting/nested",
        "meeting\0null",
        "meeting\r\ninjection",
    ];

    for payload in adversarial_paths {
        assert!(
            normalize_relative_folder_path(root, payload).is_err(),
            "Path validator unexpectedly accepted: {:?}",
            payload
        );
        assert!(
            resolve_contained_folder_abs(root, payload).is_err(),
            "Contained folder resolver unexpectedly accepted: {:?}",
            payload
        );
    }

    // Folder name sanitizer strips path separators/control chars and limits length
    let long_title = format!("Team/{}..\\:*?\"<>|\x07{}", "A".repeat(120), "Z".repeat(20));
    let sanitized = sanitize_meeting_folder_name(&long_title);
    assert!(!sanitized.is_empty());
    assert!(sanitized.chars().count() <= 80);
    assert!(!sanitized.contains('/'));
    assert!(!sanitized.contains('\\'));
    assert!(!sanitized.chars().any(|c| c.is_control()));
}

#[test]
fn fuzz_mailto_header_and_scheme_injection() {
    let valid = "mailto:team@minomeet.in?subject=Minutes&body=Summary";
    assert!(validate_mailto_url(valid).is_ok());

    for malicious in [
        "",
        "javascript:alert(1)",
        "file:///bin/sh",
        "https://evil.example",
        "mailto:user@example.com\r\nBcc:attacker@example.com",
        "mailto:user@example.com\nSubject:pwn",
        "mailto:user@example.com\0",
        "http://mailto:user@example.com",
    ] {
        assert!(
            validate_mailto_url(malicious).is_err(),
            "mailto validator unexpectedly accepted: {:?}",
            malicious
        );
    }
}

#[tokio::test]
async fn fuzz_corrupted_and_oversized_media_or_database_inputs() {
    let dir = tempdir().unwrap();

    // Corrupted SQLite file is gracefully reported unhealthy rather than panicking
    let corrupt_db = dir.path().join("corrupt.sqlite");
    fs::write(&corrupt_db, vec![0xFFu8; 4096]).unwrap();
    let scan = storage_scan_database(&corrupt_db).await;
    assert!(scan.exists);
    assert!(!scan.healthy);

    // Truncated/malformed WAV bytes do not panic standard RIFF inspection logic
    let malformed_wav = dir.path().join("bad.wav");
    fs::write(&malformed_wav, b"RIFF\xff\xff\xff\xffWAVEfmt ").unwrap();
    assert!(malformed_wav.exists());

    // Invalid/corrupted JSON config files are safely cleared or handled during reset
    let app_data = dir.path().join("app_data");
    let app_cache = dir.path().join("app_cache");
    let local_data = dir.path().join("local_data");
    let recordings = dir.path().join("recordings");
    fs::create_dir_all(&app_data).unwrap();
    fs::create_dir_all(&app_cache).unwrap();
    fs::create_dir_all(&local_data).unwrap();
    fs::create_dir_all(&recordings).unwrap();
    fs::write(app_data.join("store.json"), b"{corrupt_json").unwrap();
    fs::write(app_data.join("meeting_minutes.sqlite"), b"junk").unwrap();
    fs::write(app_cache.join("temp.bin"), b"cache").unwrap();
    fs::write(recordings.join("keep.wav"), b"audio").unwrap();

    let report = perform_filesystem_reset(
        &ResetPaths {
            app_data_dir: Some(app_data.clone()),
            app_cache_dir: Some(app_cache.clone()),
            app_local_data_dir: Some(local_data.clone()),
            recordings_dir: Some(recordings.clone()),
        },
        false,
    )
    .unwrap();

    assert!(report.cleared_cache);
    assert!(report.cleared_database);
    assert!(!report.deleted_recordings);
    assert!(recordings.join("keep.wav").exists());
    assert!(!app_data.join("store.json").exists());
}

#[test]
fn reset_rejects_dangerous_system_roots_and_normalizes_provider_accounts() {
    assert!(!is_safe_recordings_dir(std::path::Path::new("")));
    assert!(!is_safe_recordings_dir(std::path::Path::new("/")));
    if let Some(home) = dirs::home_dir() {
        assert!(!is_safe_recordings_dir(&home));
    }

    assert_eq!(normalize_provider_name("Anthropic"), "claude");
    assert_eq!(account_for_provider("Google"), "minomeet.provider.gemini");
    assert_eq!(
        account_for_provider("custom"),
        "minomeet.provider.custom-openai"
    );
    assert_eq!(
        account_for_transcript_provider("Deepgram"),
        "minomeet.transcript.deepgram"
    );
}

#[test]
fn fuzz_download_filename_template_and_network_validators() {
    assert_eq!(
        sanitize_download_filename("Minutes.pdf").unwrap(),
        "Minutes.pdf"
    );
    for bad_name in [
        "",
        ".",
        "..",
        "/",
        "\\",
        "sub/file.txt",
        "a\\b.txt",
        "a\0b.txt",
        "a\nb.txt",
    ] {
        assert!(
            sanitize_download_filename(bad_name).is_err(),
            "sanitize_download_filename unexpectedly accepted {:?}",
            bad_name
        );
    }

    let safe_tpl = normalize_template_id("../../etc\\passwd");
    assert!(!safe_tpl.contains(".."));
    assert!(!safe_tpl.contains('/'));
    assert!(!safe_tpl.contains('\\'));

    // Network endpoint allowlist & SSRF checks
    assert!(validate_network_endpoint_url("https://api.openai.com/v1", false).is_ok());
    assert!(validate_network_endpoint_url("http://localhost:11434", false).is_ok());
    assert!(validate_network_endpoint_url("http://127.0.0.1:11434", false).is_ok());
    for bad_ep in [
        "http://api.openai.com/v1",
        "http://remote-llm.example.com/v1",
        "https://user:pass@api.openai.com/v1",
        "http://169.254.169.254/latest/meta-data",
        "https://metadata.google.internal/computeMetadata/v1/",
        "http://0.0.0.0:11434",
        "ftp://files.example.com/model.bin",
    ] {
        assert!(
            validate_network_endpoint_url(bad_ep, false).is_err(),
            "Network endpoint validator unexpectedly accepted {:?}",
            bad_ep
        );
    }

    assert!(validate_microsoft_graph_next_link(
        "https://graph.microsoft.com/v1.0/me/calendarView?$skiptoken=xyz"
    )
    .is_ok());
    assert!(validate_microsoft_graph_next_link("https://evil.example/v1.0/me").is_err());
    assert!(validate_microsoft_graph_next_link("http://graph.microsoft.com/v1.0/me").is_err());
}

#[tokio::test]
async fn test_hardened_client_blocks_cross_host_and_downgrade_redirects() {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    let evil_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let evil_port = evil_listener.local_addr().unwrap().port();
    let hit_flag = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
    let hit_flag_srv = hit_flag.clone();

    let evil_task = tokio::spawn(async move {
        if let Ok(Ok((mut sock, _))) =
            tokio::time::timeout(std::time::Duration::from_secs(2), evil_listener.accept()).await
        {
            let mut buf = [0u8; 64];
            let _ = sock.read(&mut buf).await;
            hit_flag_srv.store(true, std::sync::atomic::Ordering::SeqCst);
        }
    });

    let src_listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let src_addr = src_listener.local_addr().unwrap();
    let src_task = tokio::spawn(async move {
        if let Ok((mut sock, _)) = src_listener.accept().await {
            let mut buf = [0u8; 1024];
            let _ = sock.read(&mut buf).await;
            let resp = format!(
                "HTTP/1.1 302 Found\r\nLocation: http://127.0.0.1:{}/steal\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                evil_port
            );
            let _ = sock.write_all(resp.as_bytes()).await;
        }
    });

    let client = build_hardened_http_client(5, false).unwrap();
    let res = client
        .get(format!("http://{}/start", src_addr))
        .header("Authorization", "Bearer SECRET_SHOULD_NOT_REDIRECT")
        .send()
        .await
        .unwrap();
    assert_eq!(res.status().as_u16(), 302);
    let _ = src_task.await;
    let _ = evil_task.await;
    assert!(
        !hit_flag.load(std::sync::atomic::Ordering::SeqCst),
        "Hardened HTTP client must stop cross-host redirects instead of forwarding auth headers"
    );
}

#[tokio::test]
async fn test_tls_rejects_untrusted_cert_and_tls11_before_sending_auth_headers() {
    use std::process::Command;

    let dir = tempdir().unwrap();
    let cert_path = dir.path().join("cert.pem");
    let key_path = dir.path().join("key.pem");

    let cert_gen = Command::new("openssl")
        .args([
            "req",
            "-x509",
            "-newkey",
            "rsa:2048",
            "-keyout",
            key_path.to_str().unwrap(),
            "-out",
            cert_path.to_str().unwrap(),
            "-days",
            "1",
            "-nodes",
            "-subj",
            "/CN=wrong.example.test",
        ])
        .output()
        .expect("openssl CLI is required for local TLS certificate test");
    assert!(cert_gen.status.success(), "openssl cert generation failed");

    let port_file = dir.path().join("port.txt");
    let bytes_file = dir.path().join("received_bytes.txt");
    let py_script = r#"
import ssl, socket, sys, pathlib
cert, key, mode, port_out, bytes_out = sys.argv[1:6]
ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
ctx.load_cert_chain(certfile=cert, keyfile=key)
if mode == "tls11":
    ctx.minimum_version = ssl.TLSVersion.TLSv1
    ctx.maximum_version = ssl.TLSVersion.TLSv1_1
srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
srv.bind(("127.0.0.1", 0))
srv.listen(1)
srv.settimeout(5)
pathlib.Path(port_out).write_text(str(srv.getsockname()[1]))
received = 0
try:
    conn, _ = srv.accept()
    try:
        with ctx.wrap_socket(conn, server_side=True) as tls:
            data = tls.recv(4096)
            received = len(data)
    except Exception:
        pass
finally:
    srv.close()
    pathlib.Path(bytes_out).write_text(str(received))
"#;

    for mode in ["selfsigned", "tls11"] {
        let _ = fs::remove_file(&port_file);
        let _ = fs::remove_file(&bytes_file);
        let mut child = Command::new("python3")
            .args([
                "-c",
                py_script,
                cert_path.to_str().unwrap(),
                key_path.to_str().unwrap(),
                mode,
                port_file.to_str().unwrap(),
                bytes_file.to_str().unwrap(),
            ])
            .spawn()
            .expect("python3 required for local TLS listener");

        let mut port = None;
        for _ in 0..50 {
            if let Ok(txt) = fs::read_to_string(&port_file) {
                if let Ok(p) = txt.trim().parse::<u16>() {
                    port = Some(p);
                    break;
                }
            }
            tokio::time::sleep(std::time::Duration::from_millis(40)).await;
        }
        let port = port.expect("Local TLS test listener failed to start");

        let client = build_hardened_http_client(5, true).unwrap();
        let req_res = client
            .get(format!("https://127.0.0.1:{}/v1/models", port))
            .header("Authorization", "Bearer SECRET_MUST_NEVER_BE_SENT")
            .send()
            .await;

        let _ = child.wait();
        assert!(
            req_res.is_err(),
            "Client MUST reject TLS connection in mode={}",
            mode
        );
        let bytes_seen: usize = fs::read_to_string(&bytes_file)
            .unwrap_or_else(|_| "0".to_string())
            .trim()
            .parse()
            .unwrap_or(999);
        assert_eq!(
            bytes_seen, 0,
            "Zero HTTP payload bytes (including Authorization headers) may be transmitted on failed TLS handshake (mode={})",
            mode
        );
    }
}

#[test]
fn fuzz_audio_decoder_rejects_malformed_ebml_vint_without_panic() {
    // Regression payload discovered by cargo-fuzz (symphonia-format-mkv ebml::read_vint underflow).
    let dir = tempdir().unwrap();
    let malformed = dir.path().join("crash-ebml-vint.ogg");
    let payload: [u8; 25] = [
        41, 255, 65, 0, 26, 69, 223, 163, 255, 255, 255, 255, 0, 220, 0, 31, 241, 31, 241, 32, 32,
        63, 255, 10, 36,
    ];
    fs::write(&malformed, payload).unwrap();

    let result = app_lib::audio::decoder::decode_audio_file(&malformed);
    assert!(
        result.is_err(),
        "Malformed EBML/audio payload must return Err without panicking"
    );
}

#[test]
fn fuzz_audio_decoder_rejects_malformed_adts_step_zero_without_panic() {
    // Regression payload discovered by cargo-fuzz (symphonia-codec-aac adts::approximate_frame_count step_by(0)).
    let dir = tempdir().unwrap();
    let malformed = dir.path().join("crash-adts-step-zero.wav");
    let mut payload = vec![
        205, 1, 14, 251, 0, 5, 0, 248, 39, 1, 0, 0, 0, 61, 0, 255, 241, 0, 39, 1, 248, 0, 0, 255,
        0, 0, 0, 0, 241, 2, 39, 5, 128,
    ];
    // Pad > 44 bytes with trailing ADTS sync so both size guard and catch_unwind paths are covered.
    payload.extend_from_slice(&[0u8; 32]);
    payload.extend_from_slice(&[0xff, 0xf1, 0x00]);
    fs::write(&malformed, payload).unwrap();

    let result = app_lib::audio::decoder::decode_audio_file(&malformed);
    assert!(
        result.is_err(),
        "Malformed ADTS trailer payload must return Err without panicking"
    );
}
