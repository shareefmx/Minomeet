use serde::{Deserialize, Serialize};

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
    #[default]
    Both,
    Incoming,
    Outgoing,
    SubtitlesOnly,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum ProcessingMode {
    #[default]
    Local,
    Cloud,
    Hybrid,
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
    #[serde(default = "default_transcription_engine")]
    pub transcription_engine: String,
    #[serde(default = "default_transcription_model_id")]
    pub transcription_model_id: String,
    pub direction: TranslationDirection,
    pub processing_mode: ProcessingMode,
    pub translation_provider: String,
    #[serde(default)]
    pub translation_model: Option<String>,
    pub tts_provider: String,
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
    #[serde(default)]
    pub cloud_consent_accepted: bool,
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
fn default_transcription_engine() -> String {
    "whisper".to_string()
}
fn default_transcription_model_id() -> String {
    "small".to_string()
}

impl Default for InterpreterConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            meeting_name: String::new(),
            my_language: "en".to_string(),
            participant_language: "ja".to_string(),
            auto_detect_source_language: false,
            transcription_engine: "whisper".to_string(),
            transcription_model_id: "small".to_string(),
            direction: TranslationDirection::SubtitlesOnly,
            processing_mode: ProcessingMode::Local,
            translation_provider: "builtin-ai".to_string(),
            translation_model: None,
            tts_provider: "native".to_string(),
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
            enable_incoming_voice: false,
            enable_outgoing_voice: false,
            save_original_audio: true,
            save_translated_audio: true,
            generate_meeting_summary: true,
            summary_language: None,
            cloud_consent_accepted: false,
            max_queue_size: 32,
        }
    }
}

pub fn is_cloud_translation_provider(provider: &str) -> bool {
    matches!(
        provider.trim().to_lowercase().as_str(),
        "gemini" | "google" | "openai" | "anthropic" | "claude" | "groq" | "openrouter" | "custom" | "custom-openai"
    )
}

pub fn is_cloud_tts_provider(provider: &str) -> bool {
    matches!(
        provider.trim().to_lowercase().as_str(),
        "openai-tts" | "cloud" | "elevenlabs"
    )
}

impl InterpreterConfig {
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
        if self.processing_mode == ProcessingMode::Local {
            if is_cloud_translation_provider(&self.translation_provider) {
                return Err(format!(
                    "Local-Only mode forbids cloud translation provider '{}'. Select 'builtin-ai' or 'ollama', or switch Processing Mode.",
                    self.translation_provider
                ));
            }
            if is_cloud_tts_provider(&self.tts_provider) {
                return Err(format!(
                    "Local-Only mode forbids cloud TTS provider '{}'.",
                    self.tts_provider
                ));
            }
        }
        let uses_cloud = is_cloud_translation_provider(&self.translation_provider)
            || is_cloud_tts_provider(&self.tts_provider);
        if uses_cloud && !self.cloud_consent_accepted {
            return Err(
                "Explicit cloud processing consent is required before sending speech to an external provider."
                    .to_string(),
            );
        }
        Ok(())
    }

    pub fn redacted_snapshot_json(&self) -> String {
        serde_json::to_string(self).unwrap_or_else(|_| "{}".to_string())
    }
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
    pub can_run_subtitles: bool,
    pub can_run_incoming_voice: bool,
    pub can_run_outgoing_voice: bool,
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
    pub last_translation_latency_ms: u64,
    pub avg_translation_latency_ms: u64,
    pub last_tts_latency_ms: u64,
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
        assert!((cfg.incoming_original_volume - 0.20).abs() < 1e-6);
        assert!((cfg.incoming_translated_volume - 1.00).abs() < 1e-6);
        assert!((cfg.outgoing_original_volume - 0.20).abs() < 1e-6);
        assert!((cfg.outgoing_translated_volume - 1.00).abs() < 1e-6);
        assert!((cfg.voice_pitch - 1.0).abs() < 1e-6);
        assert!((cfg.voice_speed - 1.0).abs() < 1e-6);
    }

    #[test]
    fn local_only_blocks_cloud_provider_and_requires_consent_when_cloud() {
        let mut cfg = InterpreterConfig::default();
        cfg.processing_mode = ProcessingMode::Local;
        cfg.translation_provider = "gemini".to_string();
        assert!(cfg.validate_invariants().is_err());

        cfg.processing_mode = ProcessingMode::Cloud;
        cfg.cloud_consent_accepted = false;
        assert!(cfg.validate_invariants().is_err());

        cfg.cloud_consent_accepted = true;
        assert!(cfg.validate_invariants().is_ok());
    }

    #[test]
    fn identical_languages_rejected() {
        let mut cfg = InterpreterConfig::default();
        cfg.my_language = "en".to_string();
        cfg.participant_language = "en".to_string();
        assert!(cfg.validate_invariants().is_err());
    }
}
