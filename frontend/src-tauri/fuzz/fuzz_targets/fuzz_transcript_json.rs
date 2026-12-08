// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT
#![no_main]

use libfuzzer_sys::fuzz_target;

fuzz_target!(|data: &[u8]| {
    if let Ok(text) = std::str::from_utf8(data) {
        let _ = app_lib::summary::structured_mom::parse_structured_mom_json(text, "Untitled");
        let _ = app_lib::summary::structured_mom::extract_grounding_keywords(text);
        let _ = app_lib::summary::templates::validate_and_parse_template(text);

        let sanitized_tpl = app_lib::summary::templates::normalize_template_id(text);
        assert!(!sanitized_tpl.contains(".."));
        assert!(!sanitized_tpl.contains('/'));
        assert!(!sanitized_tpl.contains('\\'));
    }

    if data.len() >= 8 {
        let val = f64::from_le_bytes([
            data[0], data[1], data[2], data[3], data[4], data[5], data[6], data[7],
        ]);
        let _ = app_lib::utils::format_timestamp(val);
    }
});
