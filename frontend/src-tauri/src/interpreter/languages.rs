use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LanguageCapability {
    pub code: &'static str,
    pub name: &'static str,
    pub native_name: &'static str,
    pub stt_whisper: bool,
    pub stt_parakeet: bool,
    pub translation_local: bool,
    pub translation_cloud: bool,
    pub tts_local_macos: bool,
    pub tts_cloud: bool,
    pub notes: &'static str,
}

/// Factual language capability registry based on verified local models & OS voices:
/// - Whisper (`ggml-*.bin`, MIT): 99 languages
/// - Parakeet TDT 0.6B v3 (`CC-BY-4.0`): 25 European languages ONLY (NO ml, hi, ta, ja, ko, zh, ar)
/// - macOS `say -v '?'` verified on host: en, hi (Lekha), ta (Vani), ar (Majed), ja, ko, zh, fr, de, es present; ml absent
pub static SUPPORTED_LANGUAGES: &[LanguageCapability] = &[
    LanguageCapability {
        code: "en", name: "English", native_name: "English",
        stt_whisper: true, stt_parakeet: true, translation_local: true, translation_cloud: true,
        tts_local_macos: true, tts_cloud: true,
        notes: "Full STT (Whisper & Parakeet), translation, and macOS native TTS (22 voices)",
    },
    LanguageCapability {
        code: "ml", name: "Malayalam", native_name: "മലയാളം",
        stt_whisper: true, stt_parakeet: false, translation_local: true, translation_cloud: true,
        tts_local_macos: false, tts_cloud: true,
        notes: "Whisper STT required (not supported by Parakeet); 0 macOS native voices (subtitles in Local mode or Cloud TTS)",
    },
    LanguageCapability {
        code: "hi", name: "Hindi", native_name: "हिन्दी",
        stt_whisper: true, stt_parakeet: false, translation_local: true, translation_cloud: true,
        tts_local_macos: true, tts_cloud: true,
        notes: "Whisper STT required; macOS native voice Lekha (hi_IN) available",
    },
    LanguageCapability {
        code: "ta", name: "Tamil", native_name: "தமிழ்",
        stt_whisper: true, stt_parakeet: false, translation_local: true, translation_cloud: true,
        tts_local_macos: true, tts_cloud: true,
        notes: "Whisper STT required; macOS native voice Vani (ta_IN) available",
    },
    LanguageCapability {
        code: "ja", name: "Japanese", native_name: "日本語",
        stt_whisper: true, stt_parakeet: false, translation_local: true, translation_cloud: true,
        tts_local_macos: true, tts_cloud: true,
        notes: "Whisper STT required (not supported by Parakeet); macOS native voices (8) available",
    },
    LanguageCapability {
        code: "ko", name: "Korean", native_name: "한국어",
        stt_whisper: true, stt_parakeet: false, translation_local: true, translation_cloud: true,
        tts_local_macos: true, tts_cloud: true,
        notes: "Whisper STT required; macOS native voices (8) available",
    },
    LanguageCapability {
        code: "zh", name: "Mandarin Chinese", native_name: "中文",
        stt_whisper: true, stt_parakeet: false, translation_local: true, translation_cloud: true,
        tts_local_macos: true, tts_cloud: true,
        notes: "Whisper STT required; macOS native voices (16) available",
    },
    LanguageCapability {
        code: "ar", name: "Arabic", native_name: "العربية",
        stt_whisper: true, stt_parakeet: false, translation_local: true, translation_cloud: true,
        tts_local_macos: true, tts_cloud: true,
        notes: "Whisper STT required; macOS native voice Majed (ar_001) available",
    },
    LanguageCapability {
        code: "fr", name: "French", native_name: "Français",
        stt_whisper: true, stt_parakeet: true, translation_local: true, translation_cloud: true,
        tts_local_macos: true, tts_cloud: true,
        notes: "Full Whisper & Parakeet STT, translation, and macOS native TTS (17 voices)",
    },
    LanguageCapability {
        code: "de", name: "German", native_name: "Deutsch",
        stt_whisper: true, stt_parakeet: true, translation_local: true, translation_cloud: true,
        tts_local_macos: true, tts_cloud: true,
        notes: "Full Whisper & Parakeet STT, translation, and macOS native TTS (8 voices)",
    },
    LanguageCapability {
        code: "es", name: "Spanish", native_name: "Español",
        stt_whisper: true, stt_parakeet: true, translation_local: true, translation_cloud: true,
        tts_local_macos: true, tts_cloud: true,
        notes: "Full Whisper & Parakeet STT, translation, and macOS native TTS (16 voices)",
    },
];

pub fn find_language(code: &str) -> Option<&'static LanguageCapability> {
    let norm = code.trim().to_lowercase();
    SUPPORTED_LANGUAGES
        .iter()
        .find(|l| l.code == norm || l.name.to_lowercase() == norm)
}

pub fn language_display_name(code: &str) -> String {
    find_language(code)
        .map(|l| l.name.to_string())
        .unwrap_or_else(|| code.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parakeet_v3_does_not_claim_malayalam_or_japanese() {
        let ml = find_language("ml").unwrap();
        let ja = find_language("ja").unwrap();
        let en = find_language("en").unwrap();
        assert!(!ml.stt_parakeet);
        assert!(!ja.stt_parakeet);
        assert!(en.stt_parakeet);
        assert!(!ml.tts_local_macos);
        assert!(ja.tts_local_macos);
    }

    #[test]
    fn all_eleven_core_languages_registered() {
        for code in ["en", "ml", "hi", "ta", "ja", "ko", "zh", "ar", "fr", "de", "es"] {
            assert!(find_language(code).is_some(), "missing {}", code);
        }
    }
}
