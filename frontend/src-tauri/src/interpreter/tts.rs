// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::time::Instant;

use crate::interpreter::languages::find_language;
use crate::interpreter::providers::TextToSpeechProvider;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpeechRequest {
    pub text: String,
    pub language: String,
    pub voice: Option<String>,
    pub speed: f32,
    pub pitch: f32,
}

#[derive(Debug, Clone)]
pub struct AudioResult {
    pub samples: Vec<f32>,
    pub sample_rate: u32,
    pub latency_ms: u64,
    pub provider: String,
}

#[async_trait]
pub trait SpeechSynthesizer: TextToSpeechProvider {
    async fn synthesize(&self, request: &SpeechRequest) -> Result<AudioResult, String>;
}

/// Local-only platform OS voice provider (no cloud TTS in AI Interpreter):
/// - macOS: `/usr/bin/say` rendering LEI16@22050 WAV (played via Minomeet's `cpal` stream)
/// - Windows/Linux: local OS TTS fallback
pub struct NativeTtsProvider;

impl NativeTtsProvider {
    pub fn default_voice_for_language(lang: &str) -> Option<&'static str> {
        #[cfg(target_os = "macos")]
        {
            match lang.trim().to_lowercase().as_str() {
                "bg" => Some("Daria (Bulgarian (Bulgaria))"),
                "hr" => Some("Lana"),
                "cs" => Some("Zuzana"),
                "da" => Some("Sara"),
                "nl" => Some("Xander"),
                "en" => Some("Samantha"),
                "fi" => Some("Satu"),
                "fr" => Some("Thomas"),
                "de" => Some("Anna"),
                "el" => Some("Melina"),
                "hu" => Some("Tünde"),
                "it" => Some("Alice"),
                "lt" => Some("Ona"),
                "pl" => Some("Zosia"),
                "pt" => Some("Joana"),
                "ro" => Some("Ioana"),
                "ru" => Some("Milena"),
                "sk" => Some("Laura"),
                "sl" => Some("Tina"),
                "es" => Some("Mónica"),
                "sv" => Some("Alva"),
                "uk" => Some("Lesya"),
                _ => None,
            }
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = lang;
            None
        }
    }

    pub fn installed_language_codes() -> HashSet<String> {
        #[cfg(target_os = "macos")]
        {
            let Ok(output) = std::process::Command::new("/usr/bin/say").arg("-v").arg("?").output() else {
                return HashSet::new();
            };
            if !output.status.success() {
                return HashSet::new();
            }
            let stdout = String::from_utf8_lossy(&output.stdout);
            parse_macos_say_language_codes(&stdout)
        }
        #[cfg(not(target_os = "macos"))]
        {
            HashSet::new()
        }
    }

    pub fn list_voices(language_filter: Option<&str>) -> Vec<String> {
        #[cfg(target_os = "macos")]
        {
            let Ok(output) = std::process::Command::new("/usr/bin/say").arg("-v").arg("?").output() else {
                return Vec::new();
            };
            if !output.status.success() {
                return Vec::new();
            }
            let stdout = String::from_utf8_lossy(&output.stdout);
            parse_macos_say_voices(&stdout, language_filter)
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = language_filter;
            Vec::new()
        }
    }
}

pub fn parse_macos_say_language_codes(stdout: &str) -> HashSet<String> {
    let mut codes = HashSet::new();
    for line in stdout.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let before_comment = trimmed.split('#').next().unwrap_or("").trim_end();
        let mut parts = before_comment.rsplitn(2, char::is_whitespace);
        let locale_raw = parts.next().unwrap_or("").trim();
        let voice_name = parts.next().unwrap_or("").trim();
        if voice_name.is_empty() || locale_raw.is_empty() {
            continue;
        }
        let lang = locale_raw
            .to_lowercase()
            .split(&['_', '-'][..])
            .next()
            .unwrap_or("")
            .to_string();
        if !lang.is_empty() {
            codes.insert(lang);
        }
    }
    codes
}

pub fn parse_macos_say_voices(stdout: &str, language_filter: Option<&str>) -> Vec<String> {
    let filter_norm = language_filter
        .map(|s| s.trim().to_lowercase())
        .filter(|s| !s.is_empty());
    let mut voices = Vec::new();
    for line in stdout.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let before_comment = trimmed.split('#').next().unwrap_or("").trim_end();
        let mut parts = before_comment.rsplitn(2, char::is_whitespace);
        let locale_raw = parts.next().unwrap_or("").trim();
        let voice_name = parts.next().unwrap_or("").trim();
        if voice_name.is_empty() || locale_raw.is_empty() {
            continue;
        }
        if let Some(ref lang) = filter_norm {
            let locale_lang = locale_raw
                .to_lowercase()
                .split(&['_', '-'][..])
                .next()
                .unwrap_or("")
                .to_string();
            if locale_lang != *lang {
                continue;
            }
        }
        let name = voice_name.to_string();
        if !voices.contains(&name) {
            voices.push(name);
        }
    }
    voices.sort();
    voices
}

#[async_trait]
impl TextToSpeechProvider for NativeTtsProvider {
    fn supports_language(&self, language: &str) -> bool {
        let installed = Self::installed_language_codes();
        if !installed.is_empty() {
            return installed.contains(&language.trim().to_lowercase());
        }
        find_language(language)
            .map(|l| l.tts_local_macos)
            .unwrap_or(false)
    }

    fn provider_name(&self) -> &str {
        "native"
    }

    fn is_local(&self) -> bool {
        true
    }
}

const NOVELTY_MACOS_VOICES: &[&str] = &[
    "albert", "bad news", "bahh", "bells", "boing", "bubbles", "cellos", "deranged",
    "good news", "hysterical", "jester", "organ", "trinoids", "whisper", "zarvox",
    "wobble", "junior", "kathy", "ralph", "fred", "superstar", "flo", "grandma",
    "grandpa", "reed", "rocko", "sandy", "shelley",
];

fn is_novelty_voice(name: &str) -> bool {
    let base = name
        .split('(')
        .next()
        .unwrap_or(name)
        .trim()
        .to_lowercase();
    NOVELTY_MACOS_VOICES.iter().any(|n| *n == base)
}

fn pick_voice_for_language(language: &str, requested_voice: Option<&str>) -> Option<String> {
    if let Some(req) = requested_voice.map(str::trim).filter(|s| !s.is_empty()) {
        return Some(req.to_string());
    }
    let installed = NativeTtsProvider::list_voices(Some(language));
    if let Some(preferred) = NativeTtsProvider::default_voice_for_language(language) {
        if installed.is_empty() {
            return Some(preferred.to_string());
        }
        let pref_base = preferred.split('(').next().unwrap_or(preferred).trim().to_lowercase();
        if let Some(exact) = installed.iter().find(|v| {
            v.eq_ignore_ascii_case(preferred)
                || v.split('(').next().unwrap_or(v).trim().to_lowercase() == pref_base
        }) {
            return Some(exact.clone());
        }
    }
    installed
        .iter()
        .find(|v| !is_novelty_voice(v))
        .or_else(|| installed.first())
        .cloned()
        .or_else(|| NativeTtsProvider::default_voice_for_language(language).map(ToString::to_string))
}

#[async_trait]
impl SpeechSynthesizer for NativeTtsProvider {
    async fn synthesize(&self, request: &SpeechRequest) -> Result<AudioResult, String> {
        if request.text.trim().is_empty() {
            return Ok(AudioResult {
                samples: Vec::new(),
                sample_rate: 48000,
                latency_ms: 0,
                provider: "native".to_string(),
            });
        }
        if !self.supports_language(&request.language) {
            return Err(format!(
                "No local OS voice is installed for '{}'. Subtitles only until a system voice is installed.",
                request.language
            ));
        }

        let started = Instant::now();
        let req = request.clone();
        tokio::task::spawn_blocking(move || synthesize_native_blocking(&req, started))
            .await
            .map_err(|e| format!("TTS synthesis task failed: {}", e))?
    }
}

fn synthesize_native_blocking(request: &SpeechRequest, started: Instant) -> Result<AudioResult, String> {
    #[cfg(target_os = "macos")]
    {
        let tmp = tempfile::Builder::new()
            .suffix(".wav")
            .tempfile()
            .map_err(|e| format!("Failed to create temp WAV for TTS: {}", e))?;
        let out_path = tmp.path().to_path_buf();

        let rate_wpm = ((180.0 * request.speed.clamp(0.5, 2.0)) as u32).clamp(90, 360);
        let chosen_voice = pick_voice_for_language(&request.language, request.voice.as_deref());

        // Preserve natural original pitch whenever pitch is at default (~1.0); only apply
        // macOS baseline pitch tag when explicitly shifted away from 1.0x.
        let spoken_input = if (request.pitch - 1.0).abs() >= 0.03 {
            let pbas = (48.0 * request.pitch.clamp(0.5, 2.0)).clamp(24.0, 96.0);
            format!("[[pbas {:.0}]] {}", pbas, request.text)
        } else {
            request.text.clone()
        };

        let mut cmd = std::process::Command::new("/usr/bin/say");
        if let Some(ref voice) = chosen_voice {
            cmd.arg("-v").arg(voice);
        }
        cmd.arg("-r")
            .arg(rate_wpm.to_string())
            .arg("--data-format=LEI16@48000")
            .arg("-o")
            .arg(&out_path)
            .arg(&spoken_input);

        let output = cmd
            .output()
            .map_err(|e| format!("Failed to invoke macOS say: {}", e))?;
        if !output.status.success() {
            // Retry with another installed voice for the requested language before falling back to system default
            let mut retry_ok = false;
            if let Some(alt_voice) = NativeTtsProvider::list_voices(Some(&request.language))
                .into_iter()
                .find(|v| !is_novelty_voice(v) && chosen_voice.as_deref() != Some(v.as_str()))
            {
                if let Ok(alt_out) = std::process::Command::new("/usr/bin/say")
                    .arg("-v")
                    .arg(alt_voice)
                    .arg("-r")
                    .arg(rate_wpm.to_string())
                    .arg("--data-format=LEI16@48000")
                    .arg("-o")
                    .arg(&out_path)
                    .arg(&spoken_input)
                    .output()
                {
                    retry_ok = alt_out.status.success();
                }
            }
            if !retry_ok {
                let fallback_out = std::process::Command::new("/usr/bin/say")
                    .arg("-r")
                    .arg(rate_wpm.to_string())
                    .arg("--data-format=LEI16@48000")
                    .arg("-o")
                    .arg(&out_path)
                    .arg(&spoken_input)
                    .output()
                    .map_err(|e| format!("Failed fallback macOS say: {}", e))?;
                if !fallback_out.status.success() {
                    let err = String::from_utf8_lossy(&output.stderr);
                    return Err(format!("macOS say failed: {}", err.trim()));
                }
            }
        }

        let bytes = std::fs::read(&out_path)
            .map_err(|e| format!("Failed to read synthesized WAV: {}", e))?;
        let (samples, sample_rate) = decode_pcm16_wav(&bytes)?;
        return Ok(AudioResult {
            samples,
            sample_rate,
            latency_ms: started.elapsed().as_millis() as u64,
            provider: "native-macos-say".to_string(),
        });
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = (request, started);
        Err("Native local TTS synthesis is not implemented on this OS".to_string())
    }
}

pub fn decode_pcm16_wav(bytes: &[u8]) -> Result<(Vec<f32>, u32), String> {
    if bytes.len() < 44 || &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WAVE" {
        return Err("Invalid WAV header from TTS output".to_string());
    }
    let mut pos = 12;
    let mut sample_rate = 22050u32;
    let mut channels = 1u16;
    let mut bits_per_sample = 16u16;
    let mut audio_format = 1u16;

    while pos + 8 <= bytes.len() {
        let chunk_id = &bytes[pos..pos + 4];
        let chunk_size = u32::from_le_bytes(bytes[pos + 4..pos + 8].try_into().unwrap()) as usize;
        let data_start = pos + 8;
        let data_end = data_start.saturating_add(chunk_size).min(bytes.len());

        if chunk_id == b"fmt " && chunk_size >= 16 && data_start + 16 <= bytes.len() {
            audio_format = u16::from_le_bytes(bytes[data_start..data_start + 2].try_into().unwrap());
            channels = u16::from_le_bytes(bytes[data_start + 2..data_start + 4].try_into().unwrap()).max(1);
            sample_rate = u32::from_le_bytes(bytes[data_start + 4..data_start + 8].try_into().unwrap()).max(8000);
            bits_per_sample = u16::from_le_bytes(bytes[data_start + 14..data_start + 16].try_into().unwrap());
        } else if chunk_id == b"data" {
            let payload = &bytes[data_start..data_end];
            let mut mono = Vec::new();
            if audio_format == 1 && bits_per_sample == 16 {
                let frame_bytes = 2 * channels as usize;
                for frame in payload.chunks_exact(frame_bytes) {
                    mono.push(i16::from_le_bytes([frame[0], frame[1]]) as f32 / 32768.0);
                }
            } else if audio_format == 3 && bits_per_sample == 32 {
                let frame_bytes = 4 * channels as usize;
                for frame in payload.chunks_exact(frame_bytes) {
                    mono.push(f32::from_le_bytes([frame[0], frame[1], frame[2], frame[3]]));
                }
            } else {
                return Err(format!("Unsupported WAV format={} bits={}", audio_format, bits_per_sample));
            }
            return Ok((mono, sample_rate));
        }
        pos = data_start + chunk_size + (chunk_size % 2);
    }
    Err("WAV missing data chunk".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(target_os = "macos")]
    #[tokio::test]
    async fn macos_say_synthesizes_valid_pcm_samples_for_english_and_spanish() {
        let tts = NativeTtsProvider;
        for (lang, phrase) in [("en", "Hello test"), ("es", "Hola prueba")] {
            let res = tts
                .synthesize(&SpeechRequest {
                    text: phrase.to_string(),
                    language: lang.to_string(),
                    voice: None,
                    speed: 1.0,
                    pitch: 1.0,
                })
                .await
                .unwrap();
            assert_eq!(res.sample_rate, 48000);
            assert!(res.samples.len() > 2000);
        }
    }

    #[test]
    fn voice_picker_skips_novelty_voices_when_selecting_default() {
        assert!(is_novelty_voice("Albert"));
        assert!(is_novelty_voice("Bad News"));
        assert!(!is_novelty_voice("Samantha"));
        assert!(!is_novelty_voice("Anna (German (Germany))"));
    }

    #[test]
    fn parse_macos_say_voices_filters_by_iso_language() {
        let sample = "\
Samantha            en_US    # Hello!\n\
Anna                de_DE    # Hallo!\n\
Mónica              es_ES    # Hola!\n\
Zosia               pl_PL    # Witaj!\n";
        assert_eq!(parse_macos_say_voices(sample, Some("de")), vec!["Anna"]);
        assert_eq!(parse_macos_say_voices(sample, Some("es")), vec!["Mónica"]);
        assert_eq!(parse_macos_say_voices(sample, None).len(), 4);
    }
}
