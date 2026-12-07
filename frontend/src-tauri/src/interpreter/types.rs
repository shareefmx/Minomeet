// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use serde::{Deserialize, Serialize};

pub const FIXED_STT_PROVIDER: &str = "parakeet";
pub const FIXED_STT_MODEL_ID: &str = "parakeet-tdt-0.6b-v3-int8";
pub const FIXED_STT_DISPLAY_NAME: &str = "Parakeet TDT 0.6B v3 (local)";

/// Explicit provenance tag for every audio frame in the interpreter pipeline.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AudioSource {
    PhysicalMicrophone,
    RemoteSystemAudio,
    IncomingTranslatedTts,
    OutgoingTranslatedTts,
    LocalPlaybackMix,
    VirtualMicrophoneMix,
}

impl AudioSource {
    pub fn may_enter_stt(&self) -> bool {
        matches!(self, Self::PhysicalMicrophone | Self::RemoteSystemAudio)
    }

    pub fn from_worker_tag(tag: &str) -> Self {
        let lower = tag.trim().to_lowercase();
        if lower.contains("mic") || lower.contains("you") {
            Self::PhysicalMicrophone
        } else {
            Self::RemoteSystemAudio
        }
    }
}

#[derive(Debug, Clone)]
pub struct AudioFrame {
    pub session_id: String,
    pub stream_id: String,
    pub sequence_id: u64,
    pub source: AudioSource,
    pub timestamp_ms: u64,
    pub device_id: Option<String>,
    pub sample_rate: u32,
    pub channels: u16,
    pub samples: Vec<f32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum InterpreterSessionState {
    #[default]
    Idle,
    Configuring,
    Validating,
    Initializing,
    Interpreting,
    TranslationPaused,
    Degraded,
    Stopping,
    Saving,
    Completed,
    Failed,
}

impl InterpreterSessionState {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Idle => "idle",
            Self::Configuring => "configuring",
            Self::Validating => "validating",
            Self::Initializing => "initializing",
            Self::Interpreting => "interpreting",
            Self::TranslationPaused => "translation_paused",
            Self::Degraded => "degraded",
            Self::Stopping => "stopping",
            Self::Saving => "saving",
            Self::Completed => "completed",
            Self::Failed => "failed",
        }
    }

    pub fn can_start(&self) -> bool {
        matches!(self, Self::Idle | Self::Configuring | Self::Completed | Self::Failed)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum TranslationDirection {
    Both,
    #[default]
    #[serde(alias = "incoming_only")]
    Incoming,
    #[serde(alias = "outgoing_only")]
    Outgoing,
    SubtitlesOnly,
}

/// Single-source-of-truth per-mode routing table used by the AI Interpreter session and pipeline.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModeRouting {
    pub need_incoming_stt: bool,
    pub translate_incoming: bool,
    pub tts_incoming: bool,
    pub need_outgoing_stt: bool,
    pub translate_outgoing: bool,
    pub tts_outgoing: bool,
    pub need_virtual_mic: bool,
    pub duck_meeting_audio: bool,
}

impl TranslationDirection {
    pub const fn routing(self) -> ModeRouting {
        match self {
            Self::Both => ModeRouting {
                need_incoming_stt: true,
                translate_incoming: true,
                tts_incoming: true,
                need_outgoing_stt: true,
                translate_outgoing: true,
                tts_outgoing: true,
                need_virtual_mic: true,
                duck_meeting_audio: true,
            },
            Self::Incoming => ModeRouting {
                need_incoming_stt: true,
                translate_incoming: true,
                tts_incoming: true,
                need_outgoing_stt: true,
                translate_outgoing: false,
                tts_outgoing: false,
                need_virtual_mic: false,
                duck_meeting_audio: true,
            },
            Self::Outgoing => ModeRouting {
                need_incoming_stt: true,
                translate_incoming: false,
                tts_incoming: false,
                need_outgoing_stt: true,
                translate_outgoing: true,
                tts_outgoing: true,
                need_virtual_mic: true,
                duck_meeting_audio: false,
            },
            Self::SubtitlesOnly => ModeRouting {
                need_incoming_stt: true,
                translate_incoming: true,
                tts_incoming: false,
                need_outgoing_stt: true,
                translate_outgoing: false,
                tts_outgoing: false,
                need_virtual_mic: false,
                duck_meeting_audio: false,
            },
        }
    }

    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Both => "both",
            Self::Incoming => "incoming",
            Self::Outgoing => "outgoing",
            Self::SubtitlesOnly => "subtitles_only",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SegmentDirection {
    Incoming,
    Outgoing,
}

impl SegmentDirection {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Incoming => "incoming",
            Self::Outgoing => "outgoing",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InterpreterConfig {
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub meeting_name: String,
    pub my_language: String,
    pub participant_language: String,
    #[serde(default)]
    pub auto_detect_source_language: bool,
    pub direction: TranslationDirection,
    #[serde(default)]
    pub incoming_voice: Option<String>,
    #[serde(default)]
    pub outgoing_voice: Option<String>,
    #[serde(default)]
    pub mic_device_id: Option<String>,
    #[serde(default)]
    pub output_device_id: Option<String>,
    #[serde(default)]
    pub virtual_mic_device_id: Option<String>,
    pub incoming_original_volume: f32,
    pub incoming_translated_volume: f32,
    pub outgoing_original_volume: f32,
    pub outgoing_translated_volume: f32,
    #[serde(default = "default_one")]
    pub master_volume: f32,
    pub voice_pitch: f32,
    pub voice_speed: f32,
    pub audio_ducking: bool,
    pub echo_cancellation: bool,
    pub noise_suppression: bool,
    pub volume_normalization: bool,
    pub enable_live_transcription: bool,
    pub enable_translated_transcript: bool,
    pub enable_incoming_voice: bool,
    pub enable_outgoing_voice: bool,
    pub save_original_audio: bool,
    pub save_translated_audio: bool,
    pub generate_meeting_summary: bool,
    #[serde(default)]
    pub summary_language: Option<String>,
    /// Strictly per-session, NEVER persisted in SQLite (`#[serde(default)]` ignored on save).
    #[serde(default)]
    pub allow_cloud_this_session: bool,
    /// Strictly per-session choice when default AI is cloud and user picks Built-in Local AI.
    #[serde(default)]
    pub use_builtin_local_this_session: bool,
    /// Explicitly bypass built-in speaker warning after clicking "Continue anyway".
    #[serde(default)]
    pub allow_speaker_output_warning: bool,
    #[serde(default = "default_max_queue")]
    pub max_queue_size: usize,
}

fn default_true() -> bool {
    true
}
fn default_one() -> f32 {
    1.0
}
fn default_max_queue() -> usize {
    32
}

impl Default for InterpreterConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            meeting_name: String::new(),
            my_language: "en".to_string(),
            participant_language: "es".to_string(),
            auto_detect_source_language: false,
            direction: TranslationDirection::Incoming,
            incoming_voice: None,
            outgoing_voice: None,
            mic_device_id: None,
            output_device_id: None,
            virtual_mic_device_id: None,
            incoming_original_volume: 0.20,
            incoming_translated_volume: 1.00,
            outgoing_original_volume: 0.20,
            outgoing_translated_volume: 1.00,
            master_volume: 1.0,
            voice_pitch: 1.0,
            voice_speed: 1.0,
            audio_ducking: true,
            echo_cancellation: true,
            noise_suppression: true,
            volume_normalization: true,
            enable_live_transcription: true,
            enable_translated_transcript: true,
            enable_incoming_voice: true,
            enable_outgoing_voice: false,
            save_original_audio: true,
            save_translated_audio: true,
            generate_meeting_summary: true,
            summary_language: None,
            allow_cloud_this_session: false,
            use_builtin_local_this_session: false,
            allow_speaker_output_warning: false,
            max_queue_size: 32,
        }
    }
}

pub fn is_cloud_llm_provider(provider: &str) -> bool {
    matches!(
        provider.trim().to_lowercase().as_str(),
        "gemini" | "google" | "openai" | "anthropic" | "claude" | "groq" | "openrouter" | "custom" | "custom-openai"
    )
}

impl InterpreterConfig {
    /// Produces a persisted-safe copy that NEVER remembers session-only cloud consent.
    pub fn sanitized_for_persistence(&self) -> Self {
        let mut copy = self.clone();
        copy.allow_cloud_this_session = false;
        copy.use_builtin_local_this_session = false;
        copy.allow_speaker_output_warning = false;
        copy
    }

    pub fn validate_invariants(&self) -> Result<(), String> {
        if self.my_language.trim().is_empty() || self.participant_language.trim().is_empty() {
            return Err("Both 'My Language' and 'Participant Language' are required.".to_string());
        }
        if self.my_language.eq_ignore_ascii_case(&self.participant_language) {
            return Err("My Language and Participant Language must be different.".to_string());
        }
        for (label, v) in [
            ("incoming original volume", self.incoming_original_volume),
            ("incoming translated volume", self.incoming_translated_volume),
            ("outgoing original volume", self.outgoing_original_volume),
            ("outgoing translated volume", self.outgoing_translated_volume),
            ("master volume", self.master_volume),
        ] {
            if !v.is_finite() || !(0.0..=2.0).contains(&v) {
                return Err(format!("{} must be between 0% and 200%.", label));
            }
        }
        if !self.voice_pitch.is_finite()
            || !(0.5..=2.0).contains(&self.voice_pitch)
            || !self.voice_speed.is_finite()
            || !(0.5..=2.0).contains(&self.voice_speed)
        {
            return Err("Voice pitch and speed must be between 0.5x and 2.0x.".to_string());
        }
        Ok(())
    }

    pub fn redacted_snapshot_json(&self) -> String {
        serde_json::to_string(&self.sanitized_for_persistence()).unwrap_or_else(|_| "{}".to_string())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InterpreterDefaultAiStatus {
    pub provider: String,
    pub provider_name: String,
    pub model: String,
    pub model_display_name: String,
    pub is_local: bool,
    pub ready: bool,
    pub reason: Option<String>,
    pub builtin_local_installed: bool,
    pub builtin_local_model: String,
    pub builtin_local_reason: Option<String>,
    pub local_tts_summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceClassification {
    pub device_name: String,
    pub kind: String, // "speakers" | "headphones" | "virtual" | "unknown"
    pub is_speaker: bool,
    pub is_headphone: bool,
    pub reason: String,
    #[serde(default)]
    pub controlled_routing_ready: bool,
    #[serde(default)]
    pub controlled_routing_reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioDeviceTestResult {
    pub ok: bool,
    pub device_name: Option<String>,
    pub duration_ms: u64,
    pub peak_rms: f32,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InterpreterTranscriptSegment {
    pub segment_id: String,
    pub session_id: String,
    pub meeting_id: Option<String>,
    pub stream_id: String,
    pub direction: SegmentDirection,
    pub sequence_number: u64,
    pub revision: u32,
    pub configured_source_language: String,
    pub detected_language: Option<String>,
    pub target_language: String,
    pub original_text: String,
    pub translated_text: Option<String>,
    pub start_time_ms: u64,
    pub end_time_ms: u64,
    pub translation_status: String,
    pub is_final: bool,
    pub translation_latency_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ValidationCheckResult {
    pub valid: bool,
    pub stt_engine: String,
    pub parakeet_installed: bool,
    pub can_run_subtitles: bool,
    pub can_run_incoming_voice: bool,
    pub can_run_outgoing_voice: bool,
    pub needs_cloud_confirmation: bool,
    pub cloud_provider_name: Option<String>,
    pub builtin_local_installed: bool,
    pub output_device_kind: String, // "speakers" | "headphones" | "virtual" | "unknown"
    #[serde(default)]
    pub controlled_routing_ready: bool,
    pub errors: Vec<String>,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct InterpreterDiagnostics {
    pub state: InterpreterSessionState,
    pub session_id: Option<String>,
    pub meeting_id: Option<String>,
    pub mic_frames_received: u64,
    pub system_frames_received: u64,
    pub non_stt_frames_rejected: u64,
    pub duplicate_events_prevented: u64,
    pub segments_processed: u64,
    pub translation_failures: u64,
    pub last_stt_latency_ms: u64,
    pub last_translation_latency_ms: u64,
    pub avg_translation_latency_ms: u64,
    pub last_tts_latency_ms: u64,
    pub last_e2e_latency_ms: u64,
    pub p50_e2e_latency_ms: u64,
    pub p95_e2e_latency_ms: u64,
    pub p99_e2e_latency_ms: u64,
    pub target_delay_exceeded: bool,
    pub tts_queue_depth: usize,
    pub tts_stale_dropped: u64,
    pub tts_failures: u64,
    pub echo_suppressed: u64,
    pub outgoing_tts_queue_depth: usize,
    pub outgoing_tts_failures: u64,
    pub virtual_mic_detected: Option<String>,
    pub echo_cancellation_active: bool,
    pub aec_reference_frames_fed: u64,
    pub active_stt_engine: Option<String>,
    pub active_stt_model: Option<String>,
    pub headphone_recommended_warning: bool,
    pub degraded_reason: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn audio_source_provenance_rejects_synthetic_and_mix_from_stt() {
        assert!(AudioSource::PhysicalMicrophone.may_enter_stt());
        assert!(AudioSource::RemoteSystemAudio.may_enter_stt());
        assert!(!AudioSource::IncomingTranslatedTts.may_enter_stt());
        assert!(!AudioSource::OutgoingTranslatedTts.may_enter_stt());
        assert!(!AudioSource::LocalPlaybackMix.may_enter_stt());
        assert!(!AudioSource::VirtualMicrophoneMix.may_enter_stt());
    }

    #[test]
    fn default_config_preserves_20_percent_orig_and_100_percent_trans() {
        let cfg = InterpreterConfig::default();
        assert_eq!(cfg.my_language, "en");
        assert_eq!(cfg.participant_language, "es");
        assert!((cfg.incoming_original_volume - 0.20).abs() < 1e-6);
        assert!((cfg.incoming_translated_volume - 1.00).abs() < 1e-6);
        assert!((cfg.outgoing_original_volume - 0.20).abs() < 1e-6);
        assert!((cfg.outgoing_translated_volume - 1.00).abs() < 1e-6);
        assert!((cfg.voice_pitch - 1.0).abs() < 1e-6);
        assert!((cfg.voice_speed - 1.0).abs() < 1e-6);
    }

    #[test]
    fn persistence_sanitization_never_remembers_cloud_session_consent() {
        let mut cfg = InterpreterConfig::default();
        cfg.allow_cloud_this_session = true;
        cfg.use_builtin_local_this_session = true;
        let persisted = cfg.sanitized_for_persistence();
        assert!(!persisted.allow_cloud_this_session);
        assert!(!persisted.use_builtin_local_this_session);
    }

    #[test]
    fn mode_routing_table_covers_all_four_modes_accurately() {
        assert_eq!(InterpreterConfig::default().direction, TranslationDirection::Incoming);

        let both = TranslationDirection::Both.routing();
        assert!(both.need_incoming_stt && both.translate_incoming && both.tts_incoming);
        assert!(both.need_outgoing_stt && both.translate_outgoing && both.tts_outgoing);
        assert!(both.need_virtual_mic && both.duck_meeting_audio);

        let inc = TranslationDirection::Incoming.routing();
        assert!(inc.need_incoming_stt && inc.translate_incoming && inc.tts_incoming);
        assert!(inc.need_outgoing_stt && !inc.translate_outgoing && !inc.tts_outgoing);
        assert!(!inc.need_virtual_mic && inc.duck_meeting_audio);

        let out = TranslationDirection::Outgoing.routing();
        assert!(out.need_incoming_stt && !out.translate_incoming && !out.tts_incoming);
        assert!(out.need_outgoing_stt && out.translate_outgoing && out.tts_outgoing);
        assert!(out.need_virtual_mic && !out.duck_meeting_audio);

        let sub = TranslationDirection::SubtitlesOnly.routing();
        assert!(sub.need_incoming_stt && sub.translate_incoming && !sub.tts_incoming);
        assert!(sub.need_outgoing_stt && !sub.translate_outgoing && !sub.tts_outgoing);
        assert!(!sub.need_virtual_mic && !sub.duck_meeting_audio);

        let parsed_inc: TranslationDirection = serde_json::from_str("\"incoming_only\"").unwrap();
        assert_eq!(parsed_inc, TranslationDirection::Incoming);
        let parsed_out: TranslationDirection = serde_json::from_str("\"outgoing_only\"").unwrap();
        assert_eq!(parsed_out, TranslationDirection::Outgoing);
    }
}
