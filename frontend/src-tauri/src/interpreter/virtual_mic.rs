// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use cpal::traits::{DeviceTrait, HostTrait};
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use crate::interpreter::providers::TextToSpeechProvider;
use crate::interpreter::tts::{NativeTtsProvider, SpeechRequest, SpeechSynthesizer};
use crate::interpreter::tts_queue::LocalPlaybackMixStream;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VirtualMicInfo {
    pub detected_devices: Vec<String>,
    pub recommended_device: Option<String>,
    pub install_guidance: String,
    pub platform: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VirtualMicTestResult {
    pub ok: bool,
    pub device_name: Option<String>,
    pub peak_rms: f32,
    pub sample_count: usize,
    pub duration_ms: u64,
    pub message: String,
}

const VIRTUAL_MIC_KEYWORDS: &[&str] = &[
    "blackhole",
    "vb-audio",
    "vb-cable",
    "cable input",
    "loopback",
    "soundflower",
    "pipewire",
    "virtual",
    "minomeet virtual",
];

pub fn is_virtual_audio_device_name(name: &str) -> bool {
    let lower = name.trim().to_lowercase();
    if lower.is_empty() {
        return false;
    }
    VIRTUAL_MIC_KEYWORDS.iter().any(|kw| lower.contains(kw))
}

pub fn platform_virtual_mic_guidance() -> (&'static str, String) {
    if cfg!(target_os = "macos") {
        (
            "macos",
            "Install BlackHole 2ch externally (brew install blackhole-2ch or existential.audio/blackhole), restart audio/app, select BlackHole 2ch here, and pick BlackHole 2ch as your Microphone in Google Meet, Zoom, or Teams."
                .to_string(),
        )
    } else if cfg!(target_os = "windows") {
        (
            "windows",
            "Install VB-CABLE (vb-audio.com/Cable), select 'CABLE Input (VB-Audio Virtual Cable)' here, and choose 'CABLE Output' as your Microphone in Google Meet, Zoom, or Teams."
                .to_string(),
        )
    } else {
        (
            "linux",
            "Create a PipeWire/PulseAudio virtual sink & remap source (pactl load-module module-null-sink sink_name=MinomeetVirtualMic), select it here, and pick its monitor source in Meet/Zoom/Teams."
                .to_string(),
        )
    }
}

pub fn detect_virtual_mics() -> VirtualMicInfo {
    let (platform, install_guidance) = platform_virtual_mic_guidance();
    let host = cpal::default_host();
    let mut detected = Vec::new();
    if let Ok(devices) = host.output_devices() {
        for dev in devices {
            if let Ok(name) = dev.name() {
                if is_virtual_audio_device_name(&name) && !detected.contains(&name) {
                    detected.push(name);
                }
            }
        }
    }
    // Prefer 2ch BlackHole / CABLE Input first when multiple virtual devices exist
    detected.sort_by_key(|name| {
        let l = name.to_lowercase();
        if l.contains("blackhole 2ch") || l.contains("cable input") {
            0
        } else if l.contains("blackhole") {
            1
        } else {
            2
        }
    });
    let recommended_device = detected.first().cloned();
    VirtualMicInfo {
        detected_devices: detected,
        recommended_device,
        install_guidance,
        platform: platform.to_string(),
    }
}

pub fn resolve_virtual_mic_device(requested: Option<&str>) -> Option<String> {
    let info = detect_virtual_mics();
    if let Some(req) = requested.map(str::trim).filter(|s| !s.is_empty()) {
        if let Some(exact) = info.detected_devices.iter().find(|d| d.as_str() == req) {
            return Some(exact.clone());
        }
        return None;
    }
    info.recommended_device
}

pub async fn run_virtual_mic_self_test(
    requested_device: Option<String>,
    language: Option<String>,
    voice: Option<String>,
) -> VirtualMicTestResult {
    let resolved = resolve_virtual_mic_device(requested_device.as_deref());
    let Some(device_name) = resolved else {
        let info = detect_virtual_mics();
        return VirtualMicTestResult {
            ok: false,
            device_name: None,
            peak_rms: 0.0,
            sample_count: 0,
            duration_ms: 0,
            message: format!("No virtual microphone available. {}", info.install_guidance),
        };
    };

    let lang = language
        .filter(|l| !l.trim().is_empty())
        .unwrap_or_else(|| "en".to_string());
    let tts = NativeTtsProvider;
    let synth_samples: Vec<f32> = if tts.supports_language(&lang) {
        match tts
            .synthesize(&SpeechRequest {
                text: "Minomeet virtual microphone self test.".to_string(),
                language: lang.clone(),
                voice,
                speed: 1.0,
                pitch: 1.0,
            })
            .await
        {
            Ok(out) if !out.samples.is_empty() => out.samples,
            _ => generate_test_tone_samples(22050, 350),
        }
    } else {
        generate_test_tone_samples(22050, 350)
    };

    let sample_rate = 22050u32;
    let sample_count = synth_samples.len();
    let peak_rms = if sample_count == 0 {
        0.0
    } else {
        let sum_sq: f32 = synth_samples.iter().map(|s| s * s).sum();
        (sum_sq / sample_count as f32).sqrt()
    };
    let duration_ms = ((sample_count as u64) * 1000) / sample_rate as u64;

    match LocalPlaybackMixStream::open(Some(&device_name), 0.0, 1.0, 1.0, false) {
        Ok(stream) => {
            stream.push_tts_samples(&synth_samples, sample_rate);
            tokio::time::sleep(Duration::from_millis(duration_ms.clamp(250, 1000))).await;
            drop(stream);
            VirtualMicTestResult {
                ok: peak_rms > 0.001,
                device_name: Some(device_name.clone()),
                peak_rms,
                sample_count,
                duration_ms,
                message: format!(
                    "Routed {}ms test signal (RMS {:.3}) to '{}'.",
                    duration_ms, peak_rms, device_name
                ),
            }
        }
        Err(e) => VirtualMicTestResult {
            ok: false,
            device_name: Some(device_name),
            peak_rms: 0.0,
            sample_count: 0,
            duration_ms: 0,
            message: format!("Failed to open virtual microphone output stream: {}", e),
        },
    }
}

fn generate_test_tone_samples(sample_rate: u32, duration_ms: u32) -> Vec<f32> {
    let total = ((sample_rate as u64 * duration_ms as u64) / 1000) as usize;
    let mut out = Vec::with_capacity(total);
    for i in 0..total {
        let t = i as f32 / sample_rate as f32;
        let env = ((i as f32 / 200.0).min(1.0)) * (((total - 1 - i) as f32 / 200.0).min(1.0));
        out.push(0.25 * env * (2.0 * std::f32::consts::PI * 523.25 * t).sin());
    }
    out
}

/// Inspired by Cicada's `EchoMatch`: remembers recently spoken incoming TTS strings
/// so speaker leakage captured by the physical mic does not loop back out as outgoing speech.
pub struct EchoGuard {
    recent_incoming: Mutex<VecDeque<(Vec<String>, Instant)>>,
    ttl: Duration,
}

impl Default for EchoGuard {
    fn default() -> Self {
        Self::new(Duration::from_secs(8))
    }
}

impl EchoGuard {
    pub fn new(ttl: Duration) -> Self {
        Self {
            recent_incoming: Mutex::new(VecDeque::with_capacity(16)),
            ttl,
        }
    }

    pub fn record_incoming_phrase(&self, text: &str) {
        let tokens = normalize_tokens(text);
        if tokens.is_empty() {
            return;
        }
        let now = Instant::now();
        if let Ok(mut q) = self.recent_incoming.lock() {
            prune_expired(&mut q, now, self.ttl);
            q.push_back((tokens, now));
            while q.len() > 16 {
                q.pop_front();
            }
        }
    }

    pub fn is_likely_echo(&self, mic_text: &str) -> bool {
        let mic_tokens = normalize_tokens(mic_text);
        if mic_tokens.is_empty() {
            return false;
        }
        let now = Instant::now();
        let Ok(mut q) = self.recent_incoming.lock() else {
            return false;
        };
        prune_expired(&mut q, now, self.ttl);

        for (spoken_tokens, _) in q.iter() {
            if token_overlap_ratio(&mic_tokens, spoken_tokens) >= 0.72 {
                return true;
            }
        }
        false
    }
}

fn prune_expired(q: &mut VecDeque<(Vec<String>, Instant)>, now: Instant, ttl: Duration) {
    while let Some((_, ts)) = q.front() {
        if now.duration_since(*ts) > ttl {
            q.pop_front();
        } else {
            break;
        }
    }
}

fn normalize_tokens(text: &str) -> Vec<String> {
    text.to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
        .collect()
}

fn token_overlap_ratio(mic: &[String], spoken: &[String]) -> f32 {
    if mic.is_empty() || spoken.is_empty() {
        return 0.0;
    }
    let matched = mic.iter().filter(|tok| spoken.contains(tok)).count();
    (matched as f32) / (mic.len().min(spoken.len()) as f32)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn virtual_device_classifier_excludes_regular_speakers_and_detects_virtual_drivers() {
        assert!(!is_virtual_audio_device_name("MacBook Pro Speakers"));
        assert!(!is_virtual_audio_device_name("AirPods Pro"));
        assert!(!is_virtual_audio_device_name("External Headphones"));
        assert!(is_virtual_audio_device_name("BlackHole 2ch"));
        assert!(is_virtual_audio_device_name("CABLE Input (VB-Audio Virtual Cable)"));
        assert!(is_virtual_audio_device_name("Minomeet Virtual Mic"));
    }

    #[test]
    fn echo_guard_blocks_recent_incoming_leakage_and_allows_distinct_user_speech() {
        let guard = EchoGuard::new(Duration::from_secs(8));
        guard.record_incoming_phrase("We will review the quarterly budget tomorrow morning.");
        assert!(guard.is_likely_echo("review the quarterly budget tomorrow morning"));
        assert!(!guard.is_likely_echo("Sure, I already sent the engineering slides."));
    }

    #[test]
    fn test_tone_generator_produces_nonzero_bounded_pcm() {
        let samples = generate_test_tone_samples(22050, 200);
        assert_eq!(samples.len(), 4410);
        let peak = samples.iter().fold(0.0f32, |m, s| m.max(s.abs()));
        assert!(peak > 0.1 && peak <= 0.3);
    }
}
