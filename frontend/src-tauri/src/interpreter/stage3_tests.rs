// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use std::path::PathBuf;
use std::sync::Arc;
use std::time::{Duration, Instant};

use sqlx::sqlite::SqlitePoolOptions;

use crate::audio::audio_processing::{resample_audio, EchoCancellationProcessor};
use crate::interpreter::languages::{find_language, resolved_supported_languages, SUPPORTED_LANGUAGES};
use crate::interpreter::mixer::{mix_streams, soft_limit_sample, MixConfig};
use crate::interpreter::pipeline::{compute_percentiles_ms, upsert_segment_db};
use crate::interpreter::providers::{
    LlmTranslationProvider, TranslationProvider, TranslationRequest,
};
use crate::interpreter::tts::{NativeTtsProvider, SpeechRequest, SpeechSynthesizer};
use crate::interpreter::tts_queue::{BoundedTtsQueue, QueuedTtsUtterance};
use crate::interpreter::types::{
    AudioSource, FIXED_STT_MODEL_ID, FIXED_STT_PROVIDER, InterpreterConfig,
    InterpreterSessionState, InterpreterTranscriptSegment, SegmentDirection, TranslationDirection,
};
use crate::interpreter::virtual_mic::{is_virtual_audio_device_name, EchoGuard};
use crate::parakeet_engine::model::ParakeetModel;

#[test]
fn stage3_scenarios_01_to_10_validation_isolation_and_mixer() {
    assert_eq!(FIXED_STT_PROVIDER, "parakeet");
    assert_eq!(FIXED_STT_MODEL_ID, "parakeet-tdt-0.6b-v3-int8");

    let def = InterpreterConfig::default();
    assert_eq!(def.my_language, "en");
    assert_eq!(def.participant_language, "es");
    assert!((def.incoming_original_volume - 0.20).abs() < 1e-6);
    assert!((def.incoming_translated_volume - 1.00).abs() < 1e-6);
    assert!((def.outgoing_original_volume - 0.20).abs() < 1e-6);
    assert!((def.outgoing_translated_volume - 1.00).abs() < 1e-6);
    assert!((def.master_volume - 1.0).abs() < 1e-6);
    assert!((def.voice_speed - 1.0).abs() < 1e-6);
    assert!((def.voice_pitch - 1.0).abs() < 1e-6);

    let mut same = def.clone();
    same.my_language = "en".into();
    same.participant_language = "en".into();
    assert!(same.validate_invariants().is_err());

    // Cloud requires explicit per-session confirmation (never sent automatically)
    assert!(LlmTranslationProvider::new(
        "gemini".into(),
        "gemini-2.5-flash".into(),
        "sk-test".into(),
        None,
        None,
        false,
    )
    .is_err());
    assert!(LlmTranslationProvider::new(
        "builtin-ai".into(),
        "qwen3.5:4b".into(),
        String::new(),
        None,
        None,
        false,
    )
    .is_ok());

    // Provenance guard blocks synthetic TTS & mix feedback from STT
    assert!(AudioSource::PhysicalMicrophone.may_enter_stt());
    assert!(AudioSource::RemoteSystemAudio.may_enter_stt());
    assert!(!AudioSource::IncomingTranslatedTts.may_enter_stt());
    assert!(!AudioSource::OutgoingTranslatedTts.may_enter_stt());
    assert!(!AudioSource::LocalPlaybackMix.may_enter_stt());
    assert!(!AudioSource::VirtualMicrophoneMix.may_enter_stt());

    // Language registry equals exact 25 Parakeet v3 languages ONLY
    assert_eq!(SUPPORTED_LANGUAGES.len(), 25);
    for unsupported in ["ml", "hi", "ta", "ja", "ko", "zh", "ar"] {
        assert!(find_language(unsupported).is_none());
    }
    assert!(find_language("en").is_some());
    assert!(find_language("es").is_some());
    assert!(find_language("de").is_some());
    assert_eq!(resolved_supported_languages().len(), 25);

    assert!(InterpreterSessionState::Idle.can_start());
    assert!(InterpreterSessionState::Completed.can_start());
    assert!(!InterpreterSessionState::Interpreting.can_start());
    assert!(!InterpreterSessionState::Stopping.can_start());

    let mut mix_cfg = MixConfig::default();
    mix_cfg.ducking_enabled = false;
    let mixed_idle = mix_streams(&[0.5, -0.5], &[0.0, 0.0], &mix_cfg);
    assert!((mixed_idle[0] - 0.10).abs() < 1e-5);

    mix_cfg.ducking_enabled = true;
    let mixed_duck = mix_streams(&[0.5], &[0.4], &mix_cfg);
    assert!((mixed_duck[0] - 0.45).abs() < 1e-4);

    assert!(soft_limit_sample(2.5).abs() <= 0.98);
    assert!(soft_limit_sample(-2.5).abs() <= 0.98);
}

#[tokio::test]
async fn stage3_scenarios_11_to_19_queue_echo_vmic_provider_and_sqlite() {
    let prov = LlmTranslationProvider::new(
        "builtin-ai".into(),
        "qwen3.5:4b".into(),
        String::new(),
        None,
        None,
        false,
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

    assert!(!is_virtual_audio_device_name("MacBook Pro Speakers"));
    assert!(!is_virtual_audio_device_name("External Headphones"));
    assert!(is_virtual_audio_device_name("BlackHole 2ch"));

    let guard = EchoGuard::new(Duration::from_secs(8));
    guard.record_incoming_phrase("Please share the updated architecture slides today.");
    assert!(guard.is_likely_echo("share the updated architecture slides today"));
    assert!(!guard.is_likely_echo("Yes, let us review the timeline now."));

    let pool = SqlitePoolOptions::new()
        .connect("sqlite::memory:")
        .await
        .unwrap();
    sqlx::migrate!("./migrations").run(&pool).await.unwrap();

    sqlx::query(
        "INSERT INTO interpreter_sessions (id, meeting_id, my_language, participant_language, direction, processing_mode, status, started_at) VALUES ('s-stage3', NULL, 'en', 'es', 'both', 'local', 'interpreting', '2026-11-27T00:00:00Z')",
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
        configured_source_language: "es".into(),
        detected_language: Some("es".into()),
        target_language: "en".into(),
        original_text: "Comencemos la reunión ahora.".into(),
        translated_text: Some("Let's start the meeting now.".into()),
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
        target_language: "es".into(),
        original_text: "Sounds good, thank you.".into(),
        translated_text: Some("Suena bien, gracias.".into()),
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

    assert!(matches!(
        TranslationDirection::default(),
        TranslationDirection::Incoming | TranslationDirection::Both | TranslationDirection::Outgoing | TranslationDirection::SubtitlesOnly
    ));
}

#[cfg(target_os = "macos")]
fn host_app_data_dir() -> PathBuf {
    dirs::data_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join("ai.minomeet.desktop")
}

#[cfg(target_os = "macos")]
#[tokio::test]
async fn stage3_scenario_20_real_audio_e2e_en_es_de_latency_benchmark() {
    let app_data = host_app_data_dir();
    let parakeet_dir = app_data.join("models/parakeet/parakeet-tdt-0.6b-v3-int8");
    if !parakeet_dir.exists() {
        println!("[BENCHMARK SKIPPED] Parakeet model directory missing at {}", parakeet_dir.display());
        return;
    }

    let helper_bin = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("binaries/llama-helper-aarch64-apple-darwin");
    if helper_bin.exists() && std::env::var("MINOMEET_LLAMA_HELPER").is_err() {
        std::env::set_var("MINOMEET_LLAMA_HELPER", &helper_bin);
    }

    let q4_path = app_data.join("models/summary/Qwen3.5-4B-Q4_K_M.gguf");
    let q2_path = app_data.join("models/summary/Qwen3.5-2B-Q4_K_M.gguf");
    let summary_model = if q4_path.metadata().map(|m| m.len() > 1_000_000_000).unwrap_or(false) {
        "qwen3.5:4b"
    } else if q2_path.metadata().map(|m| m.len() > 800_000_000).unwrap_or(false) {
        "qwen3.5:2b"
    } else {
        println!("[BENCHMARK SKIPPED] Complete Qwen 3.5 GGUF model missing in {}", app_data.display());
        return;
    };

    let mut stt_model = ParakeetModel::new(&parakeet_dir, true)
        .expect("Failed to load local Parakeet TDT 0.6B v3 INT8");
    let translator = LlmTranslationProvider::new(
        "builtin-ai".into(),
        summary_model.into(),
        String::new(),
        None,
        Some(app_data.clone()),
        false,
    )
    .unwrap();
    let tts = NativeTtsProvider;

    let cases = [
        ("en", "es", "Good morning, please share the project timeline today."),
        ("en", "es", "Thank you very much for sending the updated architecture slides."),
        ("en", "es", "Let us review the deployment budget tomorrow morning."),
        ("de", "en", "Guten Morgen, bitte teilen Sie den Zeitplan heute."),
        ("de", "en", "Vielen Dank für die Zusendung des aktualisierten Dokuments."),
        ("de", "en", "Können wir das nächste Treffen für Freitag planen."),
    ];

    let mut stt_ms_all = Vec::new();
    let mut trans_ms_all = Vec::new();
    let mut tts_ms_all = Vec::new();
    let mut total_ms_all = Vec::new();

    for (idx, (src, dst, sentence)) in cases.iter().enumerate() {
        // Generate real speech input clip using macOS /usr/bin/say
        let speech_clip = tts
            .synthesize(&SpeechRequest {
                text: (*sentence).to_string(),
                language: (*src).to_string(),
                voice: None,
                speed: 1.0,
                pitch: 1.0,
            })
            .await
            .unwrap();
        let samples_16k = resample_audio(&speech_clip.samples, speech_clip.sample_rate, 16000);

        // Stage 1: Real Parakeet TDT 0.6B v3 STT latency
        let t_stt = Instant::now();
        let recognized = stt_model.transcribe_samples(samples_16k).unwrap();
        let stt_ms = t_stt.elapsed().as_millis() as u64;
        assert!(!recognized.text.trim().is_empty(), "Parakeet recognized empty text for clip {}", idx);

        // Stage 2: Real Local Built-in AI Translation latency
        let tr_res = translator
            .translate(
                &TranslationRequest {
                    text: recognized.text.clone(),
                    source_language: (*src).to_string(),
                    target_language: (*dst).to_string(),
                    context_window: vec![],
                },
                None,
            )
            .await
            .expect("Local Built-in AI translation failed");
        let trans_ms = tr_res.latency_ms;
        assert!(!tr_res.translated_text.trim().is_empty());

        // Stage 3: Real macOS Native TTS latency
        let tts_res = tts
            .synthesize(&SpeechRequest {
                text: tr_res.translated_text.clone(),
                language: (*dst).to_string(),
                voice: None,
                speed: 1.0,
                pitch: 1.0,
            })
            .await
            .unwrap();
        let tts_ms = tts_res.latency_ms;
        let total_ms = stt_ms + trans_ms + tts_ms;

        println!(
            "[E2E CLIP {} {}->{}] stt_text=\"{}\" | translated=\"{}\" | stt={}ms trans={}ms tts={}ms total={}ms",
            idx + 1,
            src,
            dst,
            recognized.text.trim(),
            tr_res.translated_text.trim(),
            stt_ms,
            trans_ms,
            tts_ms,
            total_ms
        );

        stt_ms_all.push(stt_ms);
        trans_ms_all.push(trans_ms);
        tts_ms_all.push(tts_ms);
        total_ms_all.push(total_ms);
    }

    let (stt_p50, stt_p95, stt_p99) = compute_percentiles_ms(&stt_ms_all);
    let (tr_p50, tr_p95, tr_p99) = compute_percentiles_ms(&trans_ms_all);
    let (tts_p50, tts_p95, tts_p99) = compute_percentiles_ms(&tts_ms_all);
    let (tot_p50, tot_p95, tot_p99) = compute_percentiles_ms(&total_ms_all);

    println!(
        "[REAL BENCHMARK SUMMARY model={}] clips={} STT(P50={}ms,P95={}ms,P99={}ms) TRANS(P50={}ms,P95={}ms,P99={}ms) TTS(P50={}ms,P95={}ms,P99={}ms) TOTAL(P50={}ms,P95={}ms,P99={}ms)",
        summary_model,
        cases.len(),
        stt_p50, stt_p95, stt_p99,
        tr_p50, tr_p95, tr_p99,
        tts_p50, tts_p95, tts_p99,
        tot_p50, tot_p95, tot_p99,
    );

    let _ = crate::summary::summary_engine::force_shutdown_sidecar().await;
}

#[cfg(target_os = "macos")]
#[tokio::test]
async fn stage3_scenario_21_speaker_feedback_with_and_without_headphones() {
    let parakeet_dir = host_app_data_dir().join("models/parakeet/parakeet-tdt-0.6b-v3-int8");
    if !parakeet_dir.exists() {
        println!("[SPEAKER FEEDBACK SKIPPED] Parakeet model missing");
        return;
    }

    let mut stt_model = ParakeetModel::new(&parakeet_dir, true).unwrap();
    let tts = NativeTtsProvider;
    let guard = EchoGuard::new(Duration::from_secs(8));

    let translated_phrase = "Please review the quarterly timeline before noon today.";
    guard.record_incoming_phrase(translated_phrase);

    // Generate genuine TTS playback waveform from macOS say
    let tts_audio = tts
        .synthesize(&SpeechRequest {
            text: translated_phrase.to_string(),
            language: "en".into(),
            voice: None,
            speed: 1.0,
            pitch: 1.0,
        })
        .await
        .unwrap();
    let pb_16k = resample_audio(&tts_audio.samples, tts_audio.sample_rate, 16000);

    // 1. Speakers WITHOUT headphones & WITHOUT echo protection: delayed 0.55x acoustic room echo enters mic
    let delay_samples = 64usize; // ~4ms direct room path
    let mut mic_speaker_raw = vec![0.0f32; pb_16k.len() + delay_samples];
    for (i, &s) in pb_16k.iter().enumerate() {
        mic_speaker_raw[i + delay_samples] += s * 0.55;
    }
    let raw_rec = stt_model.transcribe_samples(mic_speaker_raw.clone()).unwrap();
    let raw_echo_detected_by_guard = guard.is_likely_echo(&raw_rec.text);
    println!(
        "[SPEAKER FEEDBACK NO-HEADPHONES] raw_stt=\"{}\" guard_caught={}",
        raw_rec.text.trim(),
        raw_echo_detected_by_guard
    );
    assert!(
        !raw_rec.text.trim().is_empty(),
        "Speakers without headphones cause physical mic re-capture of TTS into Parakeet STT"
    );

    // 2. With NLMS AEC playback reference + EchoGuard second defense line on the same speaker pickup
    let mut aec = EchoCancellationProcessor::new(128, 0.12);
    let mut pb_padded = pb_16k.clone();
    pb_padded.resize(mic_speaker_raw.len(), 0.0);
    let aec_cleaned = aec.process(&mic_speaker_raw, &pb_padded);
    let raw_rms: f32 = (mic_speaker_raw.iter().map(|s| s * s).sum::<f32>() / mic_speaker_raw.len() as f32).sqrt();
    let clean_rms: f32 = (aec_cleaned.iter().map(|s| s * s).sum::<f32>() / aec_cleaned.len() as f32).sqrt();
    let aec_rec = stt_model.transcribe_samples(aec_cleaned).unwrap();
    let post_aec_guard_caught = aec_rec.text.trim().is_empty() || guard.is_likely_echo(&aec_rec.text);
    println!(
        "[SPEAKER FEEDBACK + AEC/GUARD] raw_rms={:.4} clean_rms={:.4} post_aec_stt=\"{}\" suppressed={}",
        raw_rms,
        clean_rms,
        aec_rec.text.trim(),
        post_aec_guard_caught
    );

    // 3. With Headphones: zero speaker bleed reaches physical mic; only distinct user speech enters mic
    let user_audio = tts
        .synthesize(&SpeechRequest {
            text: "Yes, I will open the dashboard now.".to_string(),
            language: "en".into(),
            voice: None,
            speed: 1.0,
            pitch: 1.0,
        })
        .await
        .unwrap();
    let user_16k = resample_audio(&user_audio.samples, user_audio.sample_rate, 16000);
    let hp_rec = stt_model.transcribe_samples(user_16k).unwrap();
    let hp_is_echo = guard.is_likely_echo(&hp_rec.text);
    println!(
        "[HEADPHONES ISOLATED] user_stt=\"{}\" misclassified_as_echo={}",
        hp_rec.text.trim(),
        hp_is_echo
    );
    assert!(!hp_rec.text.trim().is_empty());
    assert!(!hp_is_echo);
}
