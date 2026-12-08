// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT
#![no_main]

use libfuzzer_sys::fuzz_target;

fuzz_target!(|data: &[u8]| {
    if let Ok(input) = std::str::from_utf8(data) {
        if let Ok(clean_name) = app_lib::sanitize_download_filename(input) {
            assert!(!clean_name.is_empty());
            assert!(!clean_name.contains('/'));
            assert!(!clean_name.contains('\\'));
            assert!(!clean_name.contains('\0'));
        }

        let clean_folder = app_lib::audio::meeting_folders::sanitize_meeting_folder_name(input);
        assert!(!clean_folder.contains('/'));
        assert!(!clean_folder.contains('\\'));
        assert!(!clean_folder.chars().any(|c| c.is_control()));

        let root = std::path::Path::new("/tmp/minomeet-fuzz-root");
        let _ = app_lib::audio::meeting_folders::normalize_relative_folder_path(root, input);

        if let Ok(valid_mailto) = app_lib::audio::storage::validate_mailto_url(input) {
            assert!(valid_mailto.starts_with("mailto:"));
            assert!(!valid_mailto.contains('\r'));
            assert!(!valid_mailto.contains('\n'));
            assert!(!valid_mailto.contains('\0'));
        }

        let _ = app_lib::utils::validate_network_endpoint_url(input, false);
        let _ = app_lib::utils::validate_network_endpoint_url(input, true);
        let _ = app_lib::utils::validate_microsoft_graph_next_link(input);

        let norm = app_lib::summary::keychain::normalize_provider_name(input);
        let _ = app_lib::summary::keychain::account_for_provider(&norm);
        let _ = app_lib::summary::keychain::account_for_transcript_provider(&norm);
    }
});
