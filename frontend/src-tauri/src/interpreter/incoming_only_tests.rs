use std::sync::Arc;
use std::time::Duration;

use sqlx::sqlite::SqlitePoolOptions;

use crate::audio::audio_processing::EchoCancellationProcessor;
use crate::interpreter::languages::find_language;
use crate::interpreter::mixer::{mix_streams, soft_limit_sample, MixConfig};
use crate::interpreter::model_manager::{
    build_static_catalog, check_disk_space_sufficient, evaluate_compatibility_from_catalog,
    model_supports_language_pair, validate_model_id_safe,
};
use crate::interpreter::pipeline::upsert_segment_db;
use crate::interpreter::providers::{
    LlmTranslationProvider, TextToSpeechProvider, TranslationRequest,
};
use crate::interpreter::tts::NativeTtsProvider;
use crate::interpreter::tts_queue::{BoundedTtsQueue, QueuedTtsUtterance};
use crate::interpreter::types::{
    AudioSource, InterpreterConfig, InterpreterSessionState, InterpreterTranscriptSegment,
    ProcessingMode, SegmentDirection,
};
use crate::whisper_engine::whisper_engine::validate_ggml_header_file;

#[test]
fn incoming_only_routing_defaults_and_provenance_isolation() {
    let cfg = InterpreterConfig::default();
    assert!(!cfg.enable_outgoing_voice, "Outgoing voice must be disabled by default");
    assert!((cfg.incoming_original_volume - 0.20).abs() < 1e-6);
    assert!((cfg.incoming_translated_volume - 1.00).abs() < 1e-6);
    assert!((cfg.voice_speed - 1.0).abs() < 1e-6);
    assert!((cfg.voice_pitch - 1.0).abs() < 1e-6);

    assert!(AudioSource::PhysicalMicrophone.may_enter_stt());
    assert!(AudioSource::RemoteSystemAudio.may_enter_stt());
    assert!(!AudioSource::IncomingTranslatedTts.may_enter_stt());
    assert!(!AudioSource::LocalPlaybackMix.may_enter_stt());
}

#[test]
fn aec_reduces_playback_mix_echo_while_preserving_simultaneous_mic_speech() {
    // T08 / T10 / T14: Combined playback mix (remote 20% + TTS 100%) enters microphone acoustically,
    // plus genuine user voice (double-talk). NLMS AEC must attenuate the echo cleanly.
    let mut aec = EchoCancellationProcessor::new(128, 0.08);
    let n = 2000;
    let mut playback_mix = Vec::with_capacity(n);
    let mut pure_user = Vec::with_capacity(n);
    let mut mic_captured = Vec::with_capacity(n);

    for i in 0..n {
        let pb = ((i as f32 * 0.13).sin()) * 0.45;
        let user = if i > 1200 { ((i as f32 * 0.37).sin()) * 0.4 } else { 0.0 };
        let acoustic_echo = if i >= 4 {
            ((i - 4) as f32 * 0.13).sin() * 0.45 * 0.35
        } else {
            0.0
        };
        playback_mix.push(pb);
        pure_user.push(user);
        mic_captured.push(acoustic_echo + user);
    }

    let cleaned = aec.process(&mic_captured, &playback_mix);
    assert_eq!(cleaned.len(), n);

    let echo_only_raw_energy: f32 = mic_captured[400..1100].iter().map(|s| s * s).sum();
    let echo_only_clean_energy: f32 = cleaned[400..1100].iter().map(|s| s * s).sum();
    assert!(
        echo_only_clean_energy < echo_only_raw_energy,
        "AEC must suppress speaker/TTS leakage (raw={}, cleaned={})",
        echo_only_raw_energy,
        echo_only_clean_energy
    );

    let double_talk_energy: f32 = cleaned[1300..1900].iter().map(|s| s * s).sum();
    assert!(double_talk_energy > 5.0, "Simultaneous genuine user speech must be preserved");
}

#[test]
fn model_registry_language_matrix_and_download_security_checks() {
    let mut catalog = build_static_catalog();
    for m in catalog.iter_mut() {
        if m.id == "small" || m.id == "parakeet-tdt-0.6b-v3-int8" {
            m.installed = true;
            m.status = "installed".to_string();
        }
    }

    // T15 / T16: Parakeet v3 incompatible with Hindi & Malayalam; Whisper Small/Large V3 Turbo recommended
    let hi = evaluate_compatibility_from_catalog(
        &catalog,
        "parakeet",
        "parakeet-tdt-0.6b-v3-int8",
        "en",
        "hi",
    );
    assert!(!hi.compatible);
    assert!(hi.compatible_installed.iter().any(|m| m.id == "small"));
    assert!(hi.compatible_downloadable.iter().any(|m| m.id == "large-v3-turbo"));

    // Parakeet v3 compatible with English + French
    let parakeet_en_fr = catalog
        .iter()
        .find(|m| m.id == "parakeet-tdt-0.6b-v3-int8")
        .unwrap();
    assert!(model_supports_language_pair(parakeet_en_fr, "en", "fr").0);

    // T23 & security: path traversal & insufficient disk space rejected cleanly
    assert!(validate_model_id_safe("../../secret").is_err());
    let tmp = tempfile::tempdir().unwrap();
    assert!(check_disk_space_sufficient(tmp.path(), 2_000_000_000, Some(100_000_000)).is_err());
}

#[tokio::test]
async fn incoming_only_db_sessions_endurance_20_cycles_and_integrity() {
    // T35 / T36: 20 sequential session creations/completions & corrupted model detection
    let pool = SqlitePoolOptions::new()
        .connect("sqlite::memory:")
        .await
        .unwrap();
    sqlx::migrate!("./migrations").run(&pool).await.unwrap();

    for i in 0..20 {
        assert!(InterpreterSessionState::Idle.can_start());
        let sid = format!("endurance-{}", i);
        sqlx::query(
            "INSERT INTO interpreter_sessions (id, meeting_id, my_language, participant_language, direction, processing_mode, status, started_at) VALUES (?, NULL, 'en', 'ml', 'incoming', 'local', 'completed', '2026-11-26T00:00:00Z')",
        )
        .bind(&sid)
        .execute(&pool)
        .await
        .unwrap();

        let seg = InterpreterTranscriptSegment {
            segment_id: format!("seg-{}", i),
            session_id: sid,
            meeting_id: None,
            stream_id: "sys".into(),
            direction: SegmentDirection::Incoming,
            sequence_number: 1,
            revision: 3,
            configured_source_language: "ml".into(),
            detected_language: Some("ml".into()),
            target_language: "en".into(),
            original_text: "നന്ദി".into(),
            translated_text: Some("Thank you".into()),
            start_time_ms: 1000,
            end_time_ms: 2000,
            translation_status: "completed".into(),
            is_final: true,
            translation_latency_ms: Some(50),
        };
        upsert_segment_db(&pool, &seg).await.unwrap();
    }

    let (cnt,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM interpreter_sessions")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(cnt, 20);

    // T22: Corrupted GGML binary header rejected cleanly
    let tmp = tempfile::tempdir().unwrap();
    let corrupted = tmp.path().join("ggml-corrupt.bin");
    std::fs::write(&corrupted, b"CORRUPT!").unwrap();
    assert!(validate_ggml_header_file(&corrupted).await.is_err());

    // T37: Local-Only blocks cloud provider without leakage
    assert!(LlmTranslationProvider::new(
        "gemini".into(),
        "gemini-2.5-flash".into(),
        "sk-fake".into(),
        None,
        None,
        ProcessingMode::Local,
    )
    .is_err());

    // T32 / T33: Bounded queue deduplication & 20%/100% mixer
    let q = Arc::new(BoundedTtsQueue::new(4));
    q.enqueue(QueuedTtsUtterance {
        segment_id: "s1".into(),
        revision: 3,
        text: "Hello".into(),
        language: "en".into(),
        voice: None,
        speed: 1.0,
        pitch: 1.0,
        enqueued_ms: 1000,
    });
    q.enqueue(QueuedTtsUtterance {
        segment_id: "s1".into(),
        revision: 3,
        text: "Hello".into(),
        language: "en".into(),
        voice: None,
        speed: 1.0,
        pitch: 1.0,
        enqueued_ms: 1000,
    });
    assert_eq!(q.len(), 1);
    let mix = mix_streams(&[0.5], &[0.4], &MixConfig::default());
    assert!(soft_limit_sample(mix[0]).abs() <= 0.98);
    assert!(NativeTtsProvider.supports_language("en"));
    assert!(!find_language("ml").unwrap().tts_local_macos);
    let _ = Duration::from_secs(1);
    let _ = TranslationRequest {
        text: String::new(),
        source_language: "en".into(),
        target_language: "en".into(),
        context_window: vec![],
    };
}
