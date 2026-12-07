// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use serde::{Deserialize, Serialize};
use std::collections::HashSet;

use crate::interpreter::tts::NativeTtsProvider;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LanguageCapability {
    pub code: &'static str,
    pub name: &'static str,
    pub native_name: &'static str,
    pub stt_parakeet: bool,
    pub translation_supported: bool,
    pub tts_local_available: bool,
    pub tts_local_macos: bool,
    pub subtitles_only_fallback: bool,
    pub notes: &'static str,
}

/// Factual Parakeet TDT 0.6B v3 (`nvidia/parakeet-tdt-0.6b-v3` / INT8 ONNX) 25 European languages.
/// Derived directly from the model card + vocabulary metadata. Unsupported languages (Malayalam,
/// Hindi, Tamil, Japanese, Korean, Mandarin, Arabic, etc.) are intentionally excluded.
pub const PARAKEET_V3_LANGUAGE_CODES: [&str; 25] = [
    "bg", "hr", "cs", "da", "nl", "en", "et", "fi", "fr", "de", "el", "hu", "it", "lv", "lt",
    "mt", "pl", "pt", "ro", "ru", "sk", "sl", "es", "sv", "uk",
];

pub static SUPPORTED_LANGUAGES: &[LanguageCapability] = &[
    LanguageCapability { code: "bg", name: "Bulgarian", native_name: "Български", stt_parakeet: true, translation_supported: true, tts_local_available: true, tts_local_macos: true, subtitles_only_fallback: false, notes: "Parakeet TDT v3 + default AI translation + local voice (bg_BG)" },
    LanguageCapability { code: "hr", name: "Croatian", native_name: "Hrvatski", stt_parakeet: true, translation_supported: true, tts_local_available: true, tts_local_macos: true, subtitles_only_fallback: false, notes: "Parakeet TDT v3 + default AI translation + local voice (hr_HR)" },
    LanguageCapability { code: "cs", name: "Czech", native_name: "Čeština", stt_parakeet: true, translation_supported: true, tts_local_available: true, tts_local_macos: true, subtitles_only_fallback: false, notes: "Parakeet TDT v3 + default AI translation + local voice (cs_CZ)" },
    LanguageCapability { code: "da", name: "Danish", native_name: "Dansk", stt_parakeet: true, translation_supported: true, tts_local_available: true, tts_local_macos: true, subtitles_only_fallback: false, notes: "Parakeet TDT v3 + default AI translation + local voice (da_DK)" },
    LanguageCapability { code: "nl", name: "Dutch", native_name: "Nederlands", stt_parakeet: true, translation_supported: true, tts_local_available: true, tts_local_macos: true, subtitles_only_fallback: false, notes: "Parakeet TDT v3 + default AI translation + local voice (nl_NL/nl_BE)" },
    LanguageCapability { code: "en", name: "English", native_name: "English", stt_parakeet: true, translation_supported: true, tts_local_available: true, tts_local_macos: true, subtitles_only_fallback: false, notes: "Parakeet TDT v3 + default AI translation + local voices (en_*)" },
    LanguageCapability { code: "et", name: "Estonian", native_name: "Eesti", stt_parakeet: true, translation_supported: true, tts_local_available: false, tts_local_macos: false, subtitles_only_fallback: true, notes: "Subtitles only unless an OS system voice is installed for Estonian" },
    LanguageCapability { code: "fi", name: "Finnish", native_name: "Suomi", stt_parakeet: true, translation_supported: true, tts_local_available: true, tts_local_macos: true, subtitles_only_fallback: false, notes: "Parakeet TDT v3 + default AI translation + local voice (fi_FI)" },
    LanguageCapability { code: "fr", name: "French", native_name: "Français", stt_parakeet: true, translation_supported: true, tts_local_available: true, tts_local_macos: true, subtitles_only_fallback: false, notes: "Parakeet TDT v3 + default AI translation + local voices (fr_FR/fr_CA)" },
    LanguageCapability { code: "de", name: "German", native_name: "Deutsch", stt_parakeet: true, translation_supported: true, tts_local_available: true, tts_local_macos: true, subtitles_only_fallback: false, notes: "Parakeet TDT v3 + default AI translation + local voices (de_DE)" },
    LanguageCapability { code: "el", name: "Greek", native_name: "Ελληνικά", stt_parakeet: true, translation_supported: true, tts_local_available: true, tts_local_macos: true, subtitles_only_fallback: false, notes: "Parakeet TDT v3 + default AI translation + local voice (el_GR)" },
    LanguageCapability { code: "hu", name: "Hungarian", native_name: "Magyar", stt_parakeet: true, translation_supported: true, tts_local_available: true, tts_local_macos: true, subtitles_only_fallback: false, notes: "Parakeet TDT v3 + default AI translation + local voice (hu_HU)" },
    LanguageCapability { code: "it", name: "Italian", native_name: "Italiano", stt_parakeet: true, translation_supported: true, tts_local_available: true, tts_local_macos: true, subtitles_only_fallback: false, notes: "Parakeet TDT v3 + default AI translation + local voices (it_IT)" },
    LanguageCapability { code: "lv", name: "Latvian", native_name: "Latviešu", stt_parakeet: true, translation_supported: true, tts_local_available: false, tts_local_macos: false, subtitles_only_fallback: true, notes: "Subtitles only unless an OS system voice is installed for Latvian" },
    LanguageCapability { code: "lt", name: "Lithuanian", native_name: "Lietuvių", stt_parakeet: true, translation_supported: true, tts_local_available: true, tts_local_macos: true, subtitles_only_fallback: false, notes: "Parakeet TDT v3 + default AI translation + local voice (lt_LT)" },
    LanguageCapability { code: "mt", name: "Maltese", native_name: "Malti", stt_parakeet: true, translation_supported: true, tts_local_available: false, tts_local_macos: false, subtitles_only_fallback: true, notes: "Subtitles only unless an OS system voice is installed for Maltese" },
    LanguageCapability { code: "pl", name: "Polish", native_name: "Polski", stt_parakeet: true, translation_supported: true, tts_local_available: true, tts_local_macos: true, subtitles_only_fallback: false, notes: "Parakeet TDT v3 + default AI translation + local voice (pl_PL)" },
    LanguageCapability { code: "pt", name: "Portuguese", native_name: "Português", stt_parakeet: true, translation_supported: true, tts_local_available: true, tts_local_macos: true, subtitles_only_fallback: false, notes: "Parakeet TDT v3 + default AI translation + local voices (pt_PT/pt_BR)" },
    LanguageCapability { code: "ro", name: "Romanian", native_name: "Română", stt_parakeet: true, translation_supported: true, tts_local_available: true, tts_local_macos: true, subtitles_only_fallback: false, notes: "Parakeet TDT v3 + default AI translation + local voice (ro_RO)" },
    LanguageCapability { code: "ru", name: "Russian", native_name: "Русский", stt_parakeet: true, translation_supported: true, tts_local_available: true, tts_local_macos: true, subtitles_only_fallback: false, notes: "Parakeet TDT v3 + default AI translation + local voice (ru_RU)" },
    LanguageCapability { code: "sk", name: "Slovak", native_name: "Slovenčina", stt_parakeet: true, translation_supported: true, tts_local_available: true, tts_local_macos: true, subtitles_only_fallback: false, notes: "Parakeet TDT v3 + default AI translation + local voice (sk_SK)" },
    LanguageCapability { code: "sl", name: "Slovenian", native_name: "Slovenščina", stt_parakeet: true, translation_supported: true, tts_local_available: true, tts_local_macos: true, subtitles_only_fallback: false, notes: "Parakeet TDT v3 + default AI translation + local voice (sl_SI)" },
    LanguageCapability { code: "es", name: "Spanish", native_name: "Español", stt_parakeet: true, translation_supported: true, tts_local_available: true, tts_local_macos: true, subtitles_only_fallback: false, notes: "Parakeet TDT v3 + default AI translation + local voices (es_ES/es_MX)" },
    LanguageCapability { code: "sv", name: "Swedish", native_name: "Svenska", stt_parakeet: true, translation_supported: true, tts_local_available: true, tts_local_macos: true, subtitles_only_fallback: false, notes: "Parakeet TDT v3 + default AI translation + local voice (sv_SE)" },
    LanguageCapability { code: "uk", name: "Ukrainian", native_name: "Українська", stt_parakeet: true, translation_supported: true, tts_local_available: true, tts_local_macos: true, subtitles_only_fallback: false, notes: "Parakeet TDT v3 + default AI translation + local voice (uk_UA)" },
];

pub fn find_language(code: &str) -> Option<&'static LanguageCapability> {
    let norm = code.trim().to_lowercase();
    SUPPORTED_LANGUAGES
        .iter()
        .find(|l| l.code == norm || l.name.to_lowercase() == norm)
}

pub fn is_parakeet_v3_supported(code: &str) -> bool {
    let norm = code.trim().to_lowercase();
    PARAKEET_V3_LANGUAGE_CODES.contains(&norm.as_str())
}

pub fn language_display_name(code: &str) -> String {
    find_language(code)
        .map(|l| l.name.to_string())
        .unwrap_or_else(|| code.to_string())
}

/// Computes the factual intersection of:
/// - Parakeet TDT 0.6B v3 supported speech recognition languages
/// - Languages usable with default AI translation
/// - Live local OS voice availability (`say -v '?'` on macOS -> sets `tts_local_available` / `subtitles_only_fallback`)
pub fn resolved_supported_languages() -> Vec<LanguageCapability> {
    let installed_all = NativeTtsProvider::installed_language_codes();
    let check_installed = !installed_all.is_empty();

    SUPPORTED_LANGUAGES
        .iter()
        .filter(|l| l.stt_parakeet && l.translation_supported && is_parakeet_v3_supported(l.code))
        .map(|entry| {
            let mut copy = entry.clone();
            if check_installed {
                let has_voice = installed_all.contains(copy.code);
                copy.tts_local_available = has_voice;
                copy.tts_local_macos = has_voice;
                copy.subtitles_only_fallback = !has_voice;
            }
            copy
        })
        .collect()
}

pub fn has_local_voice_for_language(code: &str) -> bool {
    let norm = code.trim().to_lowercase();
    let installed_all: HashSet<String> = NativeTtsProvider::installed_language_codes();
    if !installed_all.is_empty() {
        return installed_all.contains(&norm);
    }
    find_language(&norm)
        .map(|l| l.tts_local_available)
        .unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registry_equals_exact_25_parakeet_v3_languages_only() {
        assert_eq!(SUPPORTED_LANGUAGES.len(), 25);
        assert_eq!(PARAKEET_V3_LANGUAGE_CODES.len(), 25);

        for entry in SUPPORTED_LANGUAGES {
            assert!(entry.stt_parakeet);
            assert!(entry.translation_supported);
            assert!(
                PARAKEET_V3_LANGUAGE_CODES.contains(&entry.code),
                "Unexpected non-Parakeet-v3 language '{}'",
                entry.code
            );
        }

        for unsupported in ["ml", "hi", "ta", "ja", "ko", "zh", "ar"] {
            assert!(
                find_language(unsupported).is_none(),
                "Unsupported language '{}' must not appear in interpreter registry",
                unsupported
            );
            assert!(!is_parakeet_v3_supported(unsupported));
        }
    }

    #[test]
    fn resolved_languages_intersect_parakeet_and_flag_missing_tts_voices() {
        let langs = resolved_supported_languages();
        assert_eq!(langs.len(), 25);
        for lang in &langs {
            assert!(PARAKEET_V3_LANGUAGE_CODES.contains(&lang.code));
            assert_eq!(lang.subtitles_only_fallback, !lang.tts_local_available);
        }
        assert!(langs.iter().find(|l| l.code == "en").unwrap().tts_local_available);
        assert!(langs.iter().find(|l| l.code == "es").unwrap().tts_local_available);
    }
}
