// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use std::net::TcpListener;
use std::sync::Arc;
use std::time::Duration;

use sqlx::sqlite::SqlitePoolOptions;

use crate::audio::audio_processing::EchoCancellationProcessor;
use crate::interpreter::languages::{
    find_language, is_parakeet_v3_supported, resolved_supported_languages,
    PARAKEET_V3_LANGUAGE_CODES, SUPPORTED_LANGUAGES,
};
use crate::interpreter::mixer::{mix_streams, soft_limit_sample, MixConfig};
use crate::interpreter::model_manager::{
    check_disk_space_sufficient, validate_model_id_safe,
};
use crate::interpreter::pipeline::{compute_percentiles_ms, upsert_segment_db};
use crate::interpreter::providers::{LlmTranslationProvider, TextToSpeechProvider, TranslationRequest};
use crate::interpreter::tts::NativeTtsProvider;
use crate::interpreter::tts_queue::{BoundedTtsQueue, QueuedTtsUtterance};
use crate::interpreter::types::{
    AudioSource, FIXED_STT_MODEL_ID, FIXED_STT_PROVIDER, InterpreterConfig,
    InterpreterTranscriptSegment, SegmentDirection, TranslationDirection,
};
use crate::interpreter::virtual_mic::EchoGuard;

#[test]
fn language_registry_equals_exact_parakeet_v3_intersection_and_excludes_unsupported() {
    let resolved = resolved_supported_languages();
    assert_eq!(resolved.len(), PARAKEET_V3_LANGUAGE_CODES.len());
    assert_eq!(SUPPORTED_LANGUAGES.len(), 25);

    for lang in &resolved {
        assert!(is_parakeet_v3_supported(lang.code));
        assert!(lang.stt_parakeet);
        assert!(lang.translation_supported);
    }

    for unsupported in ["ml", "hi", "ta", "ja", "ko", "zh", "ar"] {
        assert!(find_language(unsupported).is_none());
        assert!(!is_parakeet_v3_supported(unsupported));
    }
}

#[tokio::test]
async fn cloud_default_ai_blocks_all_outbound_calls_until_explicit_session_confirmation() {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    listener.set_nonblocking(true).unwrap();
    let addr = listener.local_addr().unwrap();

    // Attempt constructing unconfirmed cloud provider pointing to local stub listener
    let unconfirmed = LlmTranslationProvider::new(
        "custom-openai".to_string(),
        "gpt-4o-mini".to_string(),
        "sk-stub".to_string(),
        Some(format!("http://{}/v1/chat/completions", addr)),
        None,
        false,
    );
    assert!(
        unconfirmed.is_err(),
        "Cloud provider MUST refuse construction before explicit session confirmation"
    );

    // Give tiny window and verify ZERO TCP connection attempts hit the stub
    tokio::time::sleep(Duration::from_millis(50)).await;
    assert!(
        listener.accept().is_err(),
        "Zero outbound HTTP requests may leave device before user confirms"
    );

    // Local Built-in AI constructs silently without confirmation
    let local_builtin = LlmTranslationProvider::new(
        "builtin-ai".to_string(),
        "qwen3.5:4b".to_string(),
        String::new(),
        None,
        None,
        false,
    );
    assert!(local_builtin.is_ok(), "Built-in local AI must work silently without confirmation");
}

#[test]
fn defaults_fixed_parakeet_persistence_sanitization_and_aec_behavior() {
    assert_eq!(FIXED_STT_PROVIDER, "parakeet");
    assert_eq!(FIXED_STT_MODEL_ID, "parakeet-tdt-0.6b-v3-int8");

    let mut cfg = InterpreterConfig::default();
    assert_eq!(cfg.my_language, "en");
    assert_eq!(cfg.participant_language, "es");
    assert!((cfg.incoming_original_volume - 0.20).abs() < 1e-6);
    assert!((cfg.incoming_translated_volume - 1.00).abs() < 1e-6);
    assert!((cfg.outgoing_original_volume - 0.20).abs() < 1e-6);
    assert!((cfg.outgoing_translated_volume - 1.00).abs() < 1e-6);
    assert!((cfg.master_volume - 1.0).abs() < 1e-6);
    assert!((cfg.voice_speed - 1.0).abs() < 1e-6);
    assert!((cfg.voice_pitch - 1.0).abs() < 1e-6);

    cfg.allow_cloud_this_session = true;
    cfg.use_builtin_local_this_session = true;
    let persisted = cfg.sanitized_for_persistence();
    assert!(!persisted.allow_cloud_this_session, "Cloud consent must never be remembered");
    assert!(!persisted.use_builtin_local_this_session);

    assert!(AudioSource::PhysicalMicrophone.may_enter_stt());
    assert!(AudioSource::RemoteSystemAudio.may_enter_stt());
    assert!(!AudioSource::IncomingTranslatedTts.may_enter_stt());
    assert!(!AudioSource::OutgoingTranslatedTts.may_enter_stt());
    assert!(!AudioSource::LocalPlaybackMix.may_enter_stt());
    assert!(!AudioSource::VirtualMicrophoneMix.may_enter_stt());

    let mut aec = EchoCancellationProcessor::new(128, 0.08);
    let n = 2000;
    let mut playback_mix = Vec::with_capacity(n);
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
        mic_captured.push(acoustic_echo + user);
    }
    let cleaned = aec.process(&mic_captured, &playback_mix);
    let echo_raw: f32 = mic_captured[400..1100].iter().map(|s| s * s).sum();
    let echo_clean: f32 = cleaned[400..1100].iter().map(|s| s * s).sum();
    assert!(echo_clean < echo_raw);

    let guard = EchoGuard::new(Duration::from_secs(8));
    guard.record_incoming_phrase("El informe está listo para revisar.");
    assert!(guard.is_likely_echo("informe está listo para revisar"));
    assert!(!guard.is_likely_echo("Perfecto, envíame el enlace ahora."));

    assert!(validate_model_id_safe(FIXED_STT_MODEL_ID).is_ok());
    assert!(validate_model_id_safe("small").is_err());
    let tmp = tempfile::tempdir().unwrap();
    assert!(check_disk_space_sufficient(tmp.path(), 700_000_000, Some(100_000_000)).is_err());
}

#[tokio::test]
async fn db_bidirectional_sessions_and_percentiles() {
    let pool = SqlitePoolOptions::new()
        .connect("sqlite::memory:")
        .await
        .unwrap();
    sqlx::migrate!("./migrations").run(&pool).await.unwrap();

    for i in 0..5 {
        let sid = format!("bidir-{}", i);
        sqlx::query(
            "INSERT INTO interpreter_sessions (id, meeting_id, my_language, participant_language, direction, processing_mode, status, started_at) VALUES (?, NULL, 'en', 'es', 'both', 'local', 'completed', '2026-11-27T00:00:00Z')",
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
            configured_source_language: "es".into(),
            detected_language: Some("es".into()),
            target_language: "en".into(),
            original_text: "Buenos días.".into(),
            translated_text: Some("Good morning.".into()),
            start_time_ms: 1000,
            end_time_ms: 2000,
            translation_status: "completed".into(),
            is_final: true,
            translation_latency_ms: Some(120),
        };
        upsert_segment_db(&pool, &seg).await.unwrap();
    }

    let (p50, p95, p99) = compute_percentiles_ms(&[1200, 2100, 3400, 4800, 6100]);
    assert_eq!(p50, 3400);
    assert!(p95 >= 4800 && p99 >= p95);

    let q = Arc::new(BoundedTtsQueue::new(4));
    q.enqueue(QueuedTtsUtterance {
        segment_id: "s1".into(),
        revision: 3,
        text: "Hola".into(),
        language: "es".into(),
        voice: None,
        speed: 1.0,
        pitch: 1.0,
        enqueued_ms: 1000,
    });
    assert_eq!(q.len(), 1);
    let mix = mix_streams(&[0.5], &[0.4], &MixConfig::default());
    assert!(soft_limit_sample(mix[0]).abs() <= 0.98);
    assert!(NativeTtsProvider.supports_language("en"));
    assert!(NativeTtsProvider.supports_language("es"));
    let _ = TranslationDirection::Both;
    let _ = TranslationRequest {
        text: String::new(),
        source_language: "en".into(),
        target_language: "en".into(),
        context_window: vec![],
    };
}
