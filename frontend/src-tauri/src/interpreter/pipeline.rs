use chrono::Utc;
use log::{info, warn};
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use std::collections::{HashSet, VecDeque};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tokio::sync::mpsc;
use tokio_util::sync::CancellationToken;

use crate::interpreter::providers::{TranslationProvider, TranslationRequest};
use crate::interpreter::tts::SpeechSynthesizer;
use crate::interpreter::tts_queue::{BoundedTtsQueue, LocalPlaybackMixStream, QueuedTtsUtterance};
use crate::interpreter::types::{
    AudioSource, InterpreterConfig, InterpreterDiagnostics, InterpreterSessionState,
    InterpreterTranscriptSegment, SegmentDirection, TranslationDirection,
};
use crate::interpreter::virtual_mic::EchoGuard;
use crate::state::AppState;

/// Emitted by `audio/transcription/worker.rs` ONLY when `INTERPRETER_ACTIVE` is true.
#[derive(Debug, Clone)]
pub struct InterpreterSegmentHook {
    pub segment_id: String,
    pub sequence_number: u64,
    pub source: AudioSource,
    pub stream_id: String,
    pub text: String,
    pub detected_language: Option<String>,
    pub start_ms: u64,
    pub end_ms: u64,
    pub is_partial: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InterpreterTranscriptEvent {
    pub segment: InterpreterTranscriptSegment,
}

pub struct LivePipelineHandle {
    pub session_id: String,
    pub cancel: CancellationToken,
    pub paused: Arc<AtomicBool>,
    pub mute_incoming: Arc<AtomicBool>,
    pub mute_outgoing: Arc<AtomicBool>,
    pub config: Arc<Mutex<InterpreterConfig>>,
    pub diagnostics: Arc<Mutex<InterpreterDiagnostics>>,
    pub incoming_queue: Option<Arc<BoundedTtsQueue>>,
    pub outgoing_queue: Option<Arc<BoundedTtsQueue>>,
    pub local_mix_stream: Option<Arc<LocalPlaybackMixStream>>,
    pub virtual_mix_stream: Option<Arc<LocalPlaybackMixStream>>,
}

/// Deterministic DB upsert preserving monotonic segment revisions and original speech timestamps.
pub async fn upsert_segment_db(
    pool: &SqlitePool,
    seg: &InterpreterTranscriptSegment,
) -> Result<(), String> {
    sqlx::query(
        "INSERT INTO interpreter_segments \
         (id, session_id, meeting_id, stream_id, direction, sequence_number, revision, \
          configured_source_language, detected_language, target_language, original_text, \
          translated_text, start_time_ms, end_time_ms, translation_status, is_final, created_at) \
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) \
         ON CONFLICT(id) DO UPDATE SET \
           revision = excluded.revision, \
           detected_language = COALESCE(excluded.detected_language, interpreter_segments.detected_language), \
           translated_text = COALESCE(excluded.translated_text, interpreter_segments.translated_text), \
           translation_status = excluded.translation_status, \
           end_time_ms = excluded.end_time_ms \
         WHERE excluded.revision >= interpreter_segments.revision",
    )
    .bind(&seg.segment_id)
    .bind(&seg.session_id)
    .bind(&seg.meeting_id)
    .bind(&seg.stream_id)
    .bind(seg.direction.as_str())
    .bind(seg.sequence_number as i64)
    .bind(seg.revision as i64)
    .bind(&seg.configured_source_language)
    .bind(&seg.detected_language)
    .bind(&seg.target_language)
    .bind(&seg.original_text)
    .bind(&seg.translated_text)
    .bind(seg.start_time_ms as i64)
    .bind(seg.end_time_ms as i64)
    .bind(&seg.translation_status)
    .bind(if seg.is_final { 1i64 } else { 0i64 })
    .bind(Utc::now().to_rfc3339())
    .execute(pool)
    .await
    .map_err(|e| format!("Failed to persist interpreter segment: {}", e))?;

    Ok(())
}

pub fn spawn_interpreter_pipeline<R: Runtime>(
    app: AppHandle<R>,
    session_id: String,
    meeting_id: Option<String>,
    initial_config: InterpreterConfig,
    translation_provider: Arc<dyn TranslationProvider>,
    incoming_tts: Option<Arc<dyn SpeechSynthesizer>>,
    outgoing_tts: Option<Arc<dyn SpeechSynthesizer>>,
    resolved_virtual_mic: Option<String>,
    mut segment_rx: mpsc::UnboundedReceiver<InterpreterSegmentHook>,
) -> LivePipelineHandle {
    let cancel = CancellationToken::new();
    let paused = Arc::new(AtomicBool::new(false));
    let mute_incoming = Arc::new(AtomicBool::new(false));
    let mute_outgoing = Arc::new(AtomicBool::new(false));
    let config = Arc::new(Mutex::new(initial_config.clone()));
    let diagnostics = Arc::new(Mutex::new(InterpreterDiagnostics {
        state: InterpreterSessionState::Interpreting,
        session_id: Some(session_id.clone()),
        meeting_id: meeting_id.clone(),
        virtual_mic_detected: resolved_virtual_mic.clone(),
        ..Default::default()
    }));

    let want_incoming_voice = initial_config.enable_incoming_voice
        && matches!(
            initial_config.direction,
            TranslationDirection::Incoming | TranslationDirection::Both
        )
        && incoming_tts.is_some();

    let want_outgoing_voice = initial_config.enable_outgoing_voice
        && matches!(
            initial_config.direction,
            TranslationDirection::Outgoing | TranslationDirection::Both
        )
        && outgoing_tts.is_some()
        && resolved_virtual_mic.is_some();

    let local_mix_stream: Option<Arc<LocalPlaybackMixStream>> = if want_incoming_voice {
        match LocalPlaybackMixStream::open(
            initial_config.output_device_id.as_deref(),
            initial_config.incoming_original_volume,
            initial_config.incoming_translated_volume,
            initial_config.master_volume,
            initial_config.audio_ducking,
        ) {
            Ok(stream) => Some(Arc::new(stream)),
            Err(e) => {
                warn!("[INTERPRETER][M2] Failed to open headphone mix stream (degrading to subtitles): {}", e);
                if let Ok(mut d) = diagnostics.lock() {
                    d.state = InterpreterSessionState::Degraded;
                    d.degraded_reason = Some(e);
                }
                None
            }
        }
    } else {
        None
    };

    let virtual_mix_stream: Option<Arc<LocalPlaybackMixStream>> =
        if want_outgoing_voice {
            if let Some(ref vmic_name) = resolved_virtual_mic {
                match LocalPlaybackMixStream::open(
                    Some(vmic_name.as_str()),
                    initial_config.outgoing_original_volume,
                    initial_config.outgoing_translated_volume,
                    initial_config.master_volume,
                    initial_config.audio_ducking,
                ) {
                    Ok(stream) => Some(Arc::new(stream)),
                    Err(e) => {
                        warn!(
                            "[INTERPRETER][M3] Failed to open virtual mic mix stream '{}': {}",
                            vmic_name, e
                        );
                        if let Ok(mut d) = diagnostics.lock() {
                            d.state = InterpreterSessionState::Degraded;
                            d.degraded_reason = Some(e);
                        }
                        None
                    }
                }
            } else {
                None
            }
        } else {
            None
        };

    let incoming_queue: Option<Arc<BoundedTtsQueue>> = match (incoming_tts, local_mix_stream.clone()) {
        (Some(tts), Some(mix)) if want_incoming_voice => {
            let q = Arc::new(BoundedTtsQueue::new(initial_config.max_queue_size));
            let mix_for_cb = mix.clone();
            let app_for_aec = app.clone();
            q.clone().spawn_worker(
                tts,
                cancel.clone(),
                mute_incoming.clone(),
                paused.clone(),
                move |samples, sr| {
                    mix_for_cb.push_tts_samples(samples, sr);
                    let _ = &app_for_aec;
                },
            );
            Some(q)
        }
        _ => None,
    };

    let outgoing_queue: Option<Arc<BoundedTtsQueue>> = match (outgoing_tts, virtual_mix_stream.clone()) {
        (Some(tts), Some(vmix)) if want_outgoing_voice => {
            let q = Arc::new(BoundedTtsQueue::new(initial_config.max_queue_size));
            let vmix_for_cb = vmix.clone();
            q.clone().spawn_worker(
                tts,
                cancel.clone(),
                mute_outgoing.clone(),
                paused.clone(),
                move |samples, sr| {
                    vmix_for_cb.push_tts_samples(samples, sr);
                },
            );
            Some(q)
        }
        _ => None,
    };

    let echo_guard = Arc::new(EchoGuard::default());
    let cancel_w = cancel.clone();
    let paused_w = paused.clone();
    let mute_in_w = mute_incoming.clone();
    let mute_out_w = mute_outgoing.clone();
    let cfg_w = config.clone();
    let diag_w = diagnostics.clone();
    let sid = session_id.clone();
    let in_q_w = incoming_queue.clone();
    let out_q_w = outgoing_queue.clone();
    let echo_w = echo_guard.clone();

    tokio::spawn(async move {
        let mut seen_final_keys: HashSet<String> = HashSet::new();
        let mut incoming_ctx: VecDeque<String> = VecDeque::with_capacity(5);
        let mut outgoing_ctx: VecDeque<String> = VecDeque::with_capacity(5);
        let mut total_trans_ms: u64 = 0;
        let mut trans_count: u64 = 0;

        loop {
            tokio::select! {
                biased;
                _ = cancel_w.cancelled() => {
                    info!("[INTERPRETER] Pipeline cancelled for session {}", sid);
                    break;
                }
                maybe_item = segment_rx.recv() => {
                    let Some(item) = maybe_item else {
                        break;
                    };

                    // Strict provenance guard: only raw mic or remote system audio may enter translation
                    if !item.source.may_enter_stt() {
                        if let Ok(mut d) = diag_w.lock() {
                            d.non_stt_frames_rejected += 1;
                        }
                        continue;
                    }

                    match item.source {
                        AudioSource::PhysicalMicrophone => {
                            if let Ok(mut d) = diag_w.lock() { d.mic_frames_received += 1; }
                        }
                        AudioSource::RemoteSystemAudio => {
                            if let Ok(mut d) = diag_w.lock() { d.system_frames_received += 1; }
                        }
                        _ => {}
                    }

                    // M1 translates finalized segments only so unstable partials never cause duplicate calls
                    if item.is_partial || item.text.trim().is_empty() {
                        continue;
                    }

                    // Deduplicate exact repeated final events for the same segment_id
                    let dedup_key = format!("{}:{}", sid, item.segment_id);
                    if !seen_final_keys.insert(dedup_key) {
                        if let Ok(mut d) = diag_w.lock() {
                            d.duplicate_events_prevented += 1;
                        }
                        continue;
                    }

                    let cfg = cfg_w.lock().unwrap().clone();
                    let direction = if item.source == AudioSource::PhysicalMicrophone {
                        SegmentDirection::Outgoing
                    } else {
                        SegmentDirection::Incoming
                    };

                    // M3 Feedback/Echo guard: drop physical-mic captures matching recent incoming TTS leakage
                    if direction == SegmentDirection::Outgoing
                        && cfg.echo_cancellation
                        && echo_w.is_likely_echo(&item.text)
                    {
                        if let Ok(mut d) = diag_w.lock() {
                            d.echo_suppressed += 1;
                        }
                        continue;
                    }

                    // Respect configured direction filter (never drop original if needed; M1 records incoming or both)
                    let translate_enabled_for_dir = match (cfg.direction, direction) {
                        (TranslationDirection::Incoming, SegmentDirection::Outgoing) => false,
                        (TranslationDirection::Outgoing, SegmentDirection::Incoming) => false,
                        _ => true,
                    };

                    let (configured_src, target_lang, ctx_vec) = match direction {
                        SegmentDirection::Incoming => (
                            cfg.participant_language.clone(),
                            cfg.my_language.clone(),
                            incoming_ctx.iter().cloned().collect::<Vec<_>>(),
                        ),
                        SegmentDirection::Outgoing => (
                            cfg.my_language.clone(),
                            cfg.participant_language.clone(),
                            outgoing_ctx.iter().cloned().collect::<Vec<_>>(),
                        ),
                    };

                    let effective_src = item
                        .detected_language
                        .clone()
                        .filter(|l| !l.trim().is_empty())
                        .unwrap_or_else(|| configured_src.clone());

                    let mut seg = InterpreterTranscriptSegment {
                        segment_id: item.segment_id.clone(),
                        session_id: sid.clone(),
                        meeting_id: meeting_id.clone(),
                        stream_id: item.stream_id.clone(),
                        direction,
                        sequence_number: item.sequence_number,
                        revision: 1,
                        configured_source_language: configured_src.clone(),
                        detected_language: item.detected_language.clone(),
                        target_language: target_lang.clone(),
                        original_text: item.text.clone(),
                        translated_text: None,
                        start_time_ms: item.start_ms,
                        end_time_ms: item.end_ms,
                        translation_status: if paused_w.load(Ordering::SeqCst) {
                            "paused".to_string()
                        } else if !translate_enabled_for_dir {
                            "skipped_direction".to_string()
                        } else {
                            "pending".to_string()
                        },
                        is_final: true,
                        translation_latency_ms: None,
                    };

                    // Emit revision 1 immediately so segment appears in chronological speech order
                    let _ = app.emit(
                        "interpreter-transcript",
                        InterpreterTranscriptEvent { segment: seg.clone() },
                    );
                    if let Some(app_state) = app.try_state::<AppState>() {
                        let _ = upsert_segment_db(app_state.db_manager.pool(), &seg).await;
                    }

                    if paused_w.load(Ordering::SeqCst) || !translate_enabled_for_dir {
                        continue;
                    }

                    let req = TranslationRequest {
                        text: item.text.clone(),
                        source_language: effective_src,
                        target_language: target_lang.clone(),
                        context_window: ctx_vec,
                    };

                    match translation_provider.translate(&req, Some(&cancel_w)).await {
                        Ok(res) => {
                            seg.revision = 2;
                            seg.translated_text = Some(res.translated_text.clone());
                            seg.translation_status = if res.skipped_same_language {
                                "same_language".to_string()
                            } else {
                                "completed".to_string()
                            };
                            seg.translation_latency_ms = Some(res.latency_ms);

                            let ctx = match direction {
                                SegmentDirection::Incoming => &mut incoming_ctx,
                                SegmentDirection::Outgoing => &mut outgoing_ctx,
                            };
                            ctx.push_back(item.text.clone());
                            while ctx.len() > 5 {
                                ctx.pop_front();
                            }

                            // M2: Enqueue finalized incoming translation into sequential bounded TTS queue
                            if direction == SegmentDirection::Incoming
                                && !res.translated_text.trim().is_empty()
                                && !res.skipped_same_language
                                && !mute_in_w.load(Ordering::SeqCst)
                                && !paused_w.load(Ordering::SeqCst)
                            {
                                echo_w.record_incoming_phrase(&res.translated_text);
                                if let Some(ref q) = in_q_w {
                                    q.enqueue(QueuedTtsUtterance {
                                        segment_id: seg.segment_id.clone(),
                                        revision: seg.revision,
                                        text: res.translated_text.clone(),
                                        language: seg.target_language.clone(),
                                        voice: cfg.incoming_voice.clone(),
                                        speed: cfg.voice_speed,
                                        pitch: cfg.voice_pitch,
                                        enqueued_ms: seg.start_time_ms,
                                    });
                                }
                            }

                            // M3: Enqueue finalized outgoing translation into virtual microphone TTS queue
                            if direction == SegmentDirection::Outgoing
                                && !res.translated_text.trim().is_empty()
                                && !res.skipped_same_language
                                && !mute_out_w.load(Ordering::SeqCst)
                                && !paused_w.load(Ordering::SeqCst)
                            {
                                if let Some(ref q) = out_q_w {
                                    q.enqueue(QueuedTtsUtterance {
                                        segment_id: seg.segment_id.clone(),
                                        revision: seg.revision,
                                        text: res.translated_text.clone(),
                                        language: seg.target_language.clone(),
                                        voice: cfg.outgoing_voice.clone(),
                                        speed: cfg.voice_speed,
                                        pitch: cfg.voice_pitch,
                                        enqueued_ms: seg.start_time_ms,
                                    });
                                }
                            }

                            if !res.skipped_same_language {
                                total_trans_ms += res.latency_ms;
                                trans_count += 1;
                            }
                            if let Ok(mut d) = diag_w.lock() {
                                d.segments_processed += 1;
                                d.last_translation_latency_ms = res.latency_ms;
                                if trans_count > 0 {
                                    d.avg_translation_latency_ms = total_trans_ms / trans_count;
                                }
                                if let Some(ref q) = in_q_w {
                                    d.tts_queue_depth = q.len();
                                    d.tts_stale_dropped = q.dropped_stale.load(Ordering::Relaxed);
                                    d.tts_failures = q.tts_failures.load(Ordering::Relaxed);
                                    d.last_tts_latency_ms = q.last_tts_latency_ms.load(Ordering::Relaxed);
                                }
                                if let Some(ref q) = out_q_w {
                                    d.outgoing_tts_queue_depth = q.len();
                                    d.outgoing_tts_failures = q.tts_failures.load(Ordering::Relaxed);
                                }
                            }
                        }
                        Err(e) => {
                            warn!("[INTERPRETER] Translation failed (original preserved): {}", e);
                            seg.revision = 2;
                            seg.translation_status = "failed".to_string();
                            if let Ok(mut d) = diag_w.lock() {
                                d.translation_failures += 1;
                                d.state = InterpreterSessionState::Degraded;
                                d.degraded_reason = Some(e);
                            }
                        }
                    }

                    let _ = app.emit(
                        "interpreter-transcript",
                        InterpreterTranscriptEvent { segment: seg.clone() },
                    );
                    if let Some(app_state) = app.try_state::<AppState>() {
                        let _ = upsert_segment_db(app_state.db_manager.pool(), &seg).await;
                    }
                    if let Ok(d) = diag_w.lock() {
                        let _ = app.emit("interpreter-diagnostics", d.clone());
                    }
                }
            }
        }
    });

    LivePipelineHandle {
        session_id,
        cancel,
        paused,
        mute_incoming,
        mute_outgoing,
        config,
        diagnostics,
        incoming_queue,
        outgoing_queue,
        local_mix_stream,
        virtual_mix_stream,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::sqlite::SqlitePoolOptions;

    #[tokio::test]
    async fn db_upsert_enforces_monotonic_revisions_and_migration_runs_on_fresh_db() {
        let pool = SqlitePoolOptions::new()
            .connect("sqlite::memory:")
            .await
            .unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();

        sqlx::query(
            "INSERT INTO interpreter_sessions (id, meeting_id, my_language, participant_language, direction, processing_mode, status, started_at) VALUES (?, NULL, 'ml', 'en', 'subtitles_only', 'local', 'interpreting', '2026-11-26T00:00:00Z')",
        )
        .bind("sess-1")
        .execute(&pool)
        .await
        .unwrap();

        let rev2 = InterpreterTranscriptSegment {
            segment_id: "seg-1".to_string(),
            session_id: "sess-1".to_string(),
            meeting_id: None,
            stream_id: "sys".to_string(),
            direction: SegmentDirection::Incoming,
            sequence_number: 1,
            revision: 2,
            configured_source_language: "en".to_string(),
            detected_language: Some("en".to_string()),
            target_language: "ml".to_string(),
            original_text: "Hello".to_string(),
            translated_text: Some("ഹലോ".to_string()),
            start_time_ms: 1000,
            end_time_ms: 2000,
            translation_status: "completed".to_string(),
            is_final: true,
            translation_latency_ms: Some(120),
        };
        upsert_segment_db(&pool, &rev2).await.unwrap();

        // Stale revision 1 must not overwrite translated revision 2
        let mut stale_rev1 = rev2.clone();
        stale_rev1.revision = 1;
        stale_rev1.translated_text = None;
        stale_rev1.translation_status = "pending".to_string();
        upsert_segment_db(&pool, &stale_rev1).await.unwrap();

        let (stored_rev, stored_trans): (i64, Option<String>) = sqlx::query_as(
            "SELECT revision, translated_text FROM interpreter_segments WHERE id = 'seg-1'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(stored_rev, 2);
        assert_eq!(stored_trans.as_deref(), Some("ഹലോ"));
    }
}
