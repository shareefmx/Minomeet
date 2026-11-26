use async_trait::async_trait;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};

use crate::interpreter::languages::find_language;
use crate::interpreter::providers::TextToSpeechProvider;
use crate::interpreter::types::ProcessingMode;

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

/// Platform-native offline TTS provider:
/// - macOS: `/usr/bin/say` rendering LEI16@22050 WAV (played via Minomeet's `cpal` stream so PID exclusion applies!)
/// - Windows: PowerShell `System.Speech` to WAV
/// - Linux: `espeak-ng` stdout WAV
pub struct NativeTtsProvider;

impl NativeTtsProvider {
    pub fn default_voice_for_language(lang: &str) -> Option<&'static str> {
        #[cfg(target_os = "macos")]
        {
            match lang.trim().to_lowercase().as_str() {
                "en" => Some("Samantha"),
                "hi" => Some("Lekha"),
                "ta" => Some("Vani"),
                "ar" => Some("Majed"),
                "ja" => Some("Eddy (Japanese (Japan))"),
                "ko" => Some("Eddy (Korean (South Korea))"),
                "zh" => Some("Eddy (Chinese (China mainland))"),
                "fr" => Some("Eddy (French (France))"),
                "de" => Some("Eddy (German (Germany))"),
                "es" => Some("Eddy (Spanish (Spain))"),
                _ => None,
            }
        }
        #[cfg(not(target_os = "macos"))]
        {
            let _ = lang;
            None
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

#[async_trait]
impl SpeechSynthesizer for NativeTtsProvider {
    async fn synthesize(&self, request: &SpeechRequest) -> Result<AudioResult, String> {
        if request.text.trim().is_empty() {
            return Ok(AudioResult {
                samples: Vec::new(),
                sample_rate: 22050,
                latency_ms: 0,
                provider: "native".to_string(),
            });
        }
        if !self.supports_language(&request.language) {
            return Err(format!(
                "No local OS voice is installed for '{}'. Staying in subtitle mode (Local-Only never switches to cloud silently).",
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
        let mut cmd = std::process::Command::new("/usr/bin/say");
        if let Some(voice) = request
            .voice
            .as_deref()
            .filter(|v| !v.trim().is_empty())
            .or_else(|| NativeTtsProvider::default_voice_for_language(&request.language))
        {
            cmd.arg("-v").arg(voice);
        }
        cmd.arg("-r")
            .arg(rate_wpm.to_string())
            .arg("--data-format=LEI16@22050")
            .arg("-o")
            .arg(&out_path)
            .arg(&request.text);

        let output = cmd
            .output()
            .map_err(|e| format!("Failed to invoke macOS say: {}", e))?;
        if !output.status.success() {
            // Retry once without explicit voice in case system voice name differs by macOS minor version
            let fallback_out = std::process::Command::new("/usr/bin/say")
                .arg("-r")
                .arg(rate_wpm.to_string())
                .arg("--data-format=LEI16@22050")
                .arg("-o")
                .arg(&out_path)
                .arg(&request.text)
                .output()
                .map_err(|e| format!("Failed fallback macOS say: {}", e))?;
            if !fallback_out.status.success() {
                let err = String::from_utf8_lossy(&output.stderr);
                return Err(format!("macOS say failed: {}", err.trim()));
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
        Err("Native TTS synthesis is not verified on this OS in M2".to_string())
    }
}

pub struct CloudTtsProvider {
    pub api_key: String,
    pub endpoint: String,
    pub model: String,
    pub processing_mode: ProcessingMode,
    client: Client,
}

impl CloudTtsProvider {
    pub fn new(
        api_key: String,
        endpoint: Option<String>,
        model: Option<String>,
        processing_mode: ProcessingMode,
    ) -> Result<Self, String> {
        if processing_mode == ProcessingMode::Local {
            return Err("Local-Only mode forbids Cloud TTS initialization.".to_string());
        }
        if api_key.trim().is_empty() {
            return Err("OpenAI API key is required for Cloud TTS.".to_string());
        }
        let client = Client::builder()
            .timeout(Duration::from_secs(20))
            .build()
            .map_err(|e| format!("Failed to create Cloud TTS HTTP client: {}", e))?;
        Ok(Self {
            api_key,
            endpoint: endpoint.unwrap_or_else(|| "https://api.openai.com/v1/audio/speech".to_string()),
            model: model.unwrap_or_else(|| "tts-1".to_string()),
            processing_mode,
            client,
        })
    }
}

#[async_trait]
impl TextToSpeechProvider for CloudTtsProvider {
    fn supports_language(&self, language: &str) -> bool {
        find_language(language).map(|l| l.tts_cloud).unwrap_or(true)
    }

    fn provider_name(&self) -> &str {
        "openai-tts"
    }

    fn is_local(&self) -> bool {
        false
    }
}

#[async_trait]
impl SpeechSynthesizer for CloudTtsProvider {
    async fn synthesize(&self, request: &SpeechRequest) -> Result<AudioResult, String> {
        if self.processing_mode == ProcessingMode::Local {
            return Err("Blocked Cloud TTS call in Local-Only mode.".to_string());
        }
        if request.text.trim().is_empty() {
            return Ok(AudioResult {
                samples: Vec::new(),
                sample_rate: 24000,
                latency_ms: 0,
                provider: "openai-tts".to_string(),
            });
        }
        let started = Instant::now();
        let voice = request
            .voice
            .as_deref()
            .filter(|v| !v.trim().is_empty())
            .unwrap_or("alloy");
        let body = serde_json::json!({
            "model": self.model,
            "input": request.text,
            "voice": voice,
            "response_format": "wav",
            "speed": request.speed.clamp(0.5, 2.0)
        });
        let resp = self
            .client
            .post(&self.endpoint)
            .bearer_auth(&self.api_key)
            .json(&body)
            .send()
            .await
            .map_err(|e| format!("Cloud TTS request failed: {}", e))?;
        if !resp.status().is_success() {
            return Err(format!("Cloud TTS returned HTTP {}", resp.status()));
        }
        let bytes = resp
            .bytes()
            .await
            .map_err(|e| format!("Failed to read Cloud TTS bytes: {}", e))?;
        let (samples, sample_rate) = decode_pcm16_wav(&bytes)?;
        Ok(AudioResult {
            samples,
            sample_rate,
            latency_ms: started.elapsed().as_millis() as u64,
            provider: "openai-tts".to_string(),
        })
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

    #[test]
    fn cloud_tts_blocked_in_local_mode() {
        assert!(CloudTtsProvider::new("sk-test".into(), None, None, ProcessingMode::Local).is_err());
    }

    #[cfg(target_os = "macos")]
    #[tokio::test]
    async fn macos_say_synthesizes_valid_pcm_samples_for_english() {
        let tts = NativeTtsProvider;
        let res = tts
            .synthesize(&SpeechRequest {
                text: "Hello test".to_string(),
                language: "en".to_string(),
                voice: None,
                speed: 1.0,
                pitch: 1.0,
            })
            .await
            .unwrap();
        assert_eq!(res.sample_rate, 22050);
        assert!(res.samples.len() > 2000);
    }

    #[test]
    fn parse_macos_say_voices_filters_by_iso_language() {
        let sample = "\
Samantha            en_US    # Hello!\n\
Lekha               hi_IN    # Namaste!\n\
Eddy (Japanese (Japan)) ja_JP # Konnichiwa\n\
Vani                ta_IN    # Vanakkam!\n";
        assert_eq!(parse_macos_say_voices(sample, Some("hi")), vec!["Lekha"]);
        assert_eq!(
            parse_macos_say_voices(sample, Some("ja")),
            vec!["Eddy (Japanese (Japan))"]
        );
        assert_eq!(parse_macos_say_voices(sample, None).len(), 4);
    }
}
