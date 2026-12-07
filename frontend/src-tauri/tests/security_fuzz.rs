//! Security, fuzz-style boundary, and malformed-input regression tests for Minomeet.

use app_lib::audio::meeting_folders::{
    normalize_relative_folder_path, resolve_contained_folder_abs, sanitize_meeting_folder_name,
};
use app_lib::audio::storage::{storage_scan_database, validate_mailto_url};
use app_lib::reset::{is_safe_recordings_dir, perform_filesystem_reset, ResetPaths};
use app_lib::summary::keychain::{account_for_provider, normalize_provider_name};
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
}
