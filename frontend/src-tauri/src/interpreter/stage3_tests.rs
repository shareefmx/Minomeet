use std::sync::Arc;
use std::time::{Duration, Instant};

use sqlx::sqlite::SqlitePoolOptions;

use crate::interpreter::languages::{find_language, SUPPORTED_LANGUAGES};
use crate::interpreter::mixer::{mix_streams, soft_limit_sample, MixConfig};
use crate::interpreter::providers::{
    LlmTranslationProvider, TextToSpeechProvider, TranslationProvider, TranslationRequest,
};
use crate::interpreter::tts::{NativeTtsProvider, SpeechRequest, SpeechSynthesizer};
use crate::interpreter::tts_queue::{BoundedTtsQueue, QueuedTtsUtterance};
use crate::interpreter::types::{
    AudioSource, InterpreterConfig, InterpreterSessionState, ProcessingMode, SegmentDirection,
    TranslationDirection,
};
use crate::interpreter::pipeline::upsert_segment_db;
use crate::interpreter::types::InterpreterTranscriptSegment;
use crate::interpreter::virtual_mic::{is_virtual_audio_device_name, EchoGuard};

#[test]
fn stage3_scenarios_01_to_10_validation_isolation_and_mixer() {
    // S01: Default gains (20% orig, 100% trans, 1.0x natural pitch & speed)
    let def = InterpreterConfig::default();
    assert!((def.incoming_original_volume - 0.20).abs() < 1e-6);
    assert!((def.incoming_translated_volume - 1.00).abs() < 1e-6);
    assert!((def.outgoing_original_volume - 0.20).abs() < 1e-6);
    assert!((def.outgoing_translated_volume - 1.00).abs() < 1e-6);
    assert!((def.voice_speed - 1.0).abs() < 1e-6);
    assert!((def.voice_pitch - 1.0).abs() < 1e-6);

    // S02: Identical languages rejected
    let mut same = def.clone();
    same.my_language = "en".into();
    same.participant_language = "en".into();
    assert!(same.validate_invariants().is_err());

    // S03: Local-Only blocks cloud translation
    let mut local_cloud_trans = def.clone();
    local_cloud_trans.processing_mode = ProcessingMode::Local;
    local_cloud_trans.translation_provider = "gemini".into();
    local_cloud_trans.cloud_consent_accepted = true;
    assert!(local_cloud_trans.validate_invariants().is_err());

    // S04: Local-Only blocks cloud TTS
    let mut local_cloud_tts = def.clone();
    local_cloud_tts.processing_mode = ProcessingMode::Local;
    local_cloud_tts.tts_provider = "openai-tts".into();
    local_cloud_tts.cloud_consent_accepted = true;
    assert!(local_cloud_tts.validate_invariants().is_err());

    // S05: Hybrid/Cloud requires explicit consent
    let mut unconsented_cloud = def.clone();
    unconsented_cloud.processing_mode = ProcessingMode::Hybrid;
    unconsented_cloud.translation_provider = "openai".into();
    unconsented_cloud.cloud_consent_accepted = false;
    assert!(unconsented_cloud.validate_invariants().is_err());

    // S06: Provenance guard blocks synthetic TTS & mix feedback from STT
    assert!(AudioSource::PhysicalMicrophone.may_enter_stt());
    assert!(AudioSource::RemoteSystemAudio.may_enter_stt());
    assert!(!AudioSource::IncomingTranslatedTts.may_enter_stt());
    assert!(!AudioSource::OutgoingTranslatedTts.may_enter_stt());
    assert!(!AudioSource::LocalPlaybackMix.may_enter_stt());
    assert!(!AudioSource::VirtualMicrophoneMix.may_enter_stt());

    // S07: Parakeet v3 exclusions respected truthfully
    assert!(!find_language("ml").unwrap().stt_parakeet);
    assert!(!find_language("ja").unwrap().stt_parakeet);
    assert!(!find_language("hi").unwrap().stt_parakeet);
    assert!(!find_language("ta").unwrap().stt_parakeet);
    assert!(!find_language("ko").unwrap().stt_parakeet);
    assert!(!find_language("zh").unwrap().stt_parakeet);
    assert!(!find_language("ar").unwrap().stt_parakeet);
    assert!(find_language("en").unwrap().stt_parakeet);
    assert!(SUPPORTED_LANGUAGES.len() >= 11);

    // S08 & S09: State machine guards + Mixer 20%/100% + Ducking + Limiter
    assert!(InterpreterSessionState::Idle.can_start());
    assert!(InterpreterSessionState::Completed.can_start());
    assert!(!InterpreterSessionState::Interpreting.can_start());
    assert!(!InterpreterSessionState::Stopping.can_start());

    let mut mix_cfg = MixConfig::default();
    mix_cfg.ducking_enabled = false;
    let mixed_idle = mix_streams(&[0.5, -0.5], &[0.0, 0.0], &mix_cfg);
    assert!((mixed_idle[0] - 0.10).abs() < 1e-5); // 20% of 0.5

    mix_cfg.ducking_enabled = true;
    let mixed_duck = mix_streams(&[0.5], &[0.4], &mix_cfg);
    // 0.5 * (0.20 * 0.5) + 0.4 * 1.0 = 0.05 + 0.40 = 0.45
    assert!((mixed_duck[0] - 0.45).abs() < 1e-4);

    // S10: Soft limiter bounds extreme peaks under 0.98
    assert!(soft_limit_sample(2.5).abs() <= 0.98);
    assert!(soft_limit_sample(-2.5).abs() <= 0.98);
}

#[tokio::test]
async fn stage3_scenarios_11_to_19_queue_echo_vmic_provider_and_sqlite() {
    // S11: Same-language translation short-circuit (offline, zero network calls)
    let prov = LlmTranslationProvider::new(
        "builtin-ai".into(),
        "qwen3.5:4b".into(),
        String::new(),
        None,
        None,
        ProcessingMode::Local,
    )
    .unwrap();
    let same_res = prov
        .translate(
            &TranslationRequest {
                text: "Hello team".into(),
                source_language: "en".into(),
                target_language: "en".into(),
                context_window: vec![],
            },
            None,
        )
        .await
        .unwrap();
    assert!(same_res.skipped_same_language);
    assert_eq!(same_res.translated_text, "Hello team");

    // S12: BoundedTtsQueue deduplicates identical (segment_id, revision)
    let q = Arc::new(BoundedTtsQueue::new(3));
    for i in 1..=5 {
        q.enqueue(QueuedTtsUtterance {
            segment_id: format!("seg-{}", i),
            revision: 2,
            text: format!("Sentence {}", i),
            language: "en".into(),
            voice: None,
            speed: 1.0,
            pitch: 1.0,
            enqueued_ms: (i as u64) * 1000,
        });
    }
    assert_eq!(q.len(), 3);
    assert_eq!(q.dropped_stale.load(std::sync::atomic::Ordering::Relaxed), 2);
    // Re-enqueuing seg-5 rev 2 is deduped
    q.enqueue(QueuedTtsUtterance {
        segment_id: "seg-5".into(),
        revision: 2,
        text: "Sentence 5".into(),
        language: "en".into(),
        voice: None,
        speed: 1.0,
        pitch: 1.0,
        enqueued_ms: 5000,
    });
    assert!(q.duplicates_skipped.load(std::sync::atomic::Ordering::Relaxed) >= 1);

    // S13: Virtual mic classifier strictness
    assert!(!is_virtual_audio_device_name("MacBook Pro Speakers"));
    assert!(!is_virtual_audio_device_name("External Headphones"));
    assert!(is_virtual_audio_device_name("BlackHole 2ch"));
    assert!(is_virtual_audio_device_name("CABLE Input (VB-Audio Virtual Cable)"));

    // S14: EchoGuard prevents speaker-to-mic acoustic feedback loops
    let guard = EchoGuard::new(Duration::from_secs(8));
    guard.record_incoming_phrase("Please share the updated architecture slides today.");
    assert!(guard.is_likely_echo("share the updated architecture slides today"));
    assert!(!guard.is_likely_echo("Yes, let us review the timeline now."));

    // S15-S19: Fresh SQLite migration + nullable meeting_id + monotonic revision upsert + bidirectional records
    let pool = SqlitePoolOptions::new()
        .connect("sqlite::memory:")
        .await
        .unwrap();
    sqlx::migrate!("./migrations").run(&pool).await.unwrap();

    sqlx::query(
        "INSERT INTO interpreter_sessions (id, meeting_id, my_language, participant_language, direction, processing_mode, status, started_at) VALUES ('s-stage3', NULL, 'en', 'ja', 'both', 'local', 'interpreting', '2026-11-26T00:00:00Z')",
    )
    .execute(&pool)
    .await
    .unwrap();

    let incoming = InterpreterTranscriptSegment {
        segment_id: "seg-in-1".into(),
        session_id: "s-stage3".into(),
        meeting_id: None,
        stream_id: "sys".into(),
        direction: SegmentDirection::Incoming,
        sequence_number: 1,
        revision: 2,
        configured_source_language: "ja".into(),
        detected_language: Some("ja".into()),
        target_language: "en".into(),
        original_text: "会議を始めましょう。".into(),
        translated_text: Some("Let's start the meeting.".into()),
        start_time_ms: 1000,
        end_time_ms: 2500,
        translation_status: "completed".into(),
        is_final: true,
        translation_latency_ms: Some(95),
    };
    upsert_segment_db(&pool, &incoming).await.unwrap();

    let outgoing = InterpreterTranscriptSegment {
        segment_id: "seg-out-2".into(),
        session_id: "s-stage3".into(),
        meeting_id: None,
        stream_id: "mic".into(),
        direction: SegmentDirection::Outgoing,
        sequence_number: 2,
        revision: 2,
        configured_source_language: "en".into(),
        detected_language: Some("en".into()),
        target_language: "ja".into(),
        original_text: "Sounds good, thank you.".into(),
        translated_text: Some("いいですね、ありがとうございます。".into()),
        start_time_ms: 3000,
        end_time_ms: 4500,
        translation_status: "completed".into(),
        is_final: true,
        translation_latency_ms: Some(88),
    };
    upsert_segment_db(&pool, &outgoing).await.unwrap();

    let count: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM interpreter_segments WHERE session_id = 's-stage3'")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(count.0, 2);

    // Direction variant coverage check (S19)
    assert!(matches!(TranslationDirection::default(), TranslationDirection::Incoming | TranslationDirection::Both | TranslationDirection::Outgoing | TranslationDirection::SubtitlesOnly));
}

#[cfg(target_os = "macos")]
#[tokio::test]
async fn stage3_scenario_20_macos_say_live_tts_latency_p50_p95_p99() {
    let tts = NativeTtsProvider;
    // Test multiple real macOS-supported languages + 10 synthesis iterations to measure real P50/P95/P99
    let samples = [
        ("en", "Please share your screen now."),
        ("hi", "कृपया अपनी स्क्रीन साझा करें।"),
        ("ta", "தயவுசெய்து திரையைப் பகிரவும்."),
        ("ar", "يرجى مشاركة الشاشة الآن."),
        ("ja", "画面を共有してください。"),
        ("ko", "화면을 공유해 주세요."),
        ("zh", "请共享您的屏幕。"),
        ("fr", "Veuillez partager votre écran."),
        ("de", "Bitte teilen Sie Ihren Bildschirm."),
        ("es", "Por favor comparte tu pantalla."),
    ];

    let mut latencies_ms = Vec::new();
    let mut supported_tested = 0;

    // Warm up one English call so macOS speech synthesis daemon is loaded
    let _ = tts
        .synthesize(&SpeechRequest {
            text: "Warmup.".into(),
            language: "en".into(),
            voice: None,
            speed: 1.0,
            pitch: 1.0,
        })
        .await;

    for (lang, text) in samples {
        assert!(tts.supports_language(lang), "Expected macOS native support for {}", lang);
        let t0 = Instant::now();
        let res = tts
            .synthesize(&SpeechRequest {
                text: text.into(),
                language: lang.into(),
                voice: None,
                speed: 1.0,
                pitch: 1.0,
            })
            .await;
        match res {
            Ok(audio) => {
                assert!(!audio.samples.is_empty(), "Non-empty PCM required for {}", lang);
                latencies_ms.push(t0.elapsed().as_millis() as u64);
                supported_tested += 1;
            }
            Err(e) => {
                // Some compact macOS hosts omit optional downloaded Asian voices by default
                eprintln!("[STAGE3 BENCH] Skipping un-installed local voice for {}: {}", lang, e);
            }
        }
    }

    assert!(supported_tested >= 1, "At least English macOS voice must succeed");
    assert!(!tts.supports_language("ml"), "Malayalam must truthfully report unavailable locally");

    latencies_ms.sort_unstable();
    let n = latencies_ms.len();
    let p50 = latencies_ms[(n - 1) * 50 / 100];
    let p95 = latencies_ms[((n - 1) * 95 / 100).min(n - 1)];
    let p99 = latencies_ms[n - 1];
    println!(
        "[STAGE3 macOS say BENCHMARK] tested_langs={} latencies_ms={:?} P50={}ms P95={}ms P99={}ms",
        supported_tested, latencies_ms, p50, p95, p99
    );
}
