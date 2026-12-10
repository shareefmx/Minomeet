// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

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
    AudioSource, FIXED_STT_MODEL_ID, FIXED_STT_PROVIDER, InterpreterConfig,
    InterpreterDiagnostics, InterpreterSessionState, InterpreterTranscriptSegment,
    SegmentDirection,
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
    pub stt_latency_ms: u64,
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
    pub incoming_queue: Arc<Mutex<Option<Arc<BoundedTtsQueue>>>>,
    pub outgoing_queue: Arc<Mutex<Option<Arc<BoundedTtsQueue>>>>,
    pub local_mix_stream: Arc<Mutex<Option<Arc<LocalPlaybackMixStream>>>>,
    pub virtual_mix_stream: Arc<Mutex<Option<Arc<LocalPlaybackMixStream>>>>,
}

impl LivePipelineHandle {
    /// Lazily initializes local playback + TTS worker when switching into a voice mode mid-session.
    pub fn ensure_incoming_audio(
        &self,
        cfg: &InterpreterConfig,
        tts: Option<Arc<dyn SpeechSynthesizer>>,
    ) {
        let Some(tts_engine) = tts else {
            return;
        };
        let mut mix_guard = self.local_mix_stream.lock().unwrap();
        if mix_guard.is_none() {
            let (stream_opt, aec_active, err_opt) = open_incoming_mix_stream(cfg);
            if aec_active {
                crate::interpreter::session::set_playback_aec_reference_active(true);
            }
            if let Some(err) = err_opt {
                if let Ok(mut d) = self.diagnostics.lock() {
                    d.state = InterpreterSessionState::Degraded;
                    d.degraded_reason = Some(err);
                }
            }
            *mix_guard = stream_opt;
        }
        let mix_opt = mix_guard.clone();
        drop(mix_guard);

        if let Some(mix) = mix_opt {
            let mut q_guard = self.incoming_queue.lock().unwrap();
            if q_guard.is_none() {
                let q = Arc::new(BoundedTtsQueue::new(cfg.max_queue_size));
                let mix_for_cb = mix.clone();
                q.clone().spawn_worker(
                    tts_engine,
                    self.cancel.clone(),
                    self.mute_incoming.clone(),
                    self.paused.clone(),
                    move |samples, sr| {
                        mix_for_cb.push_tts_samples(samples, sr);
                    },
                );
                *q_guard = Some(q);
            }
        }
    }
}

fn open_incoming_mix_stream(
    cfg: &InterpreterConfig,
) -> (Option<Arc<LocalPlaybackMixStream>>, bool, Option<String>) {
    let routing = cfg.direction.routing();
    let controlled = crate::interpreter::session::is_controlled_audio_routing(
        cfg.output_device_id.as_deref().unwrap_or(""),
    );
    let ducking = routing.duck_meeting_audio && controlled && cfg.audio_ducking;
    let orig_vol = if routing.duck_meeting_audio && controlled {
        cfg.incoming_original_volume
    } else {
        0.0
    };
    let aec_sink: Option<Arc<dyn Fn(&[f32], u32) + Send + Sync>> = if cfg.echo_cancellation {
        Some(Arc::new(|samples: &[f32], sample_rate: u32| {
            crate::interpreter::session::feed_playback_aec_reference(samples, sample_rate);
        }))
    } else {
        None
    };

    match LocalPlaybackMixStream::open_with_aec_sink(
        cfg.output_device_id.as_deref(),
        orig_vol,
        cfg.incoming_translated_volume,
        cfg.master_volume,
        ducking,
        aec_sink,
    ) {
        Ok(stream) => (Some(Arc::new(stream)), cfg.echo_cancellation, None),
        Err(e) => {
            warn!("[INTERPRETER] Failed to open playback mix stream (degrading to subtitles): {}", e);
            (None, false, Some(e))
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SegmentRoutingDecision {
    pub should_translate: bool,
    pub should_speak: bool,
    pub configured_source_language: String,
    pub target_language: String,
    pub untranslated_status: &'static str,
}

/// Pure per-segment routing decision derived solely from `ModeRouting`.
pub fn decide_segment_routing(
    direction: SegmentDirection,
    cfg: &InterpreterConfig,
) -> SegmentRoutingDecision {
    let routing = cfg.direction.routing();
    let (should_translate, should_speak, configured_source_language, target_lang) = match direction {
        SegmentDirection::Incoming => (
            routing.translate_incoming,
            routing.tts_incoming && cfg.enable_incoming_voice,
            cfg.participant_language.clone(),
            cfg.my_language.clone(),
        ),
        SegmentDirection::Outgoing => (
            routing.translate_outgoing,
            routing.tts_outgoing && cfg.enable_outgoing_voice,
            cfg.my_language.clone(),
            cfg.participant_language.clone(),
        ),
    };
    SegmentRoutingDecision {
        should_translate,
        should_speak,
        configured_source_language,
        target_language: if should_translate {
            target_lang
        } else {
            String::new()
        },
        untranslated_status: "not_applicable",
    }
}

/// Computes `(p50, p95, p99)` in ms from a slice of positive durations.
pub fn compute_percentiles_ms(samples: &[u64]) -> (u64, u64, u64) {
    if samples.is_empty() {
        return (0, 0, 0);
    }
    let mut sorted = samples.to_vec();
    sorted.sort_unstable();
    let pick = |pct: f64| -> u64 {
        let idx = ((sorted.len() as f64 - 1.0) * pct).round() as usize;
        sorted[idx.min(sorted.len() - 1)]
    };
    (pick(0.50), pick(0.95), pick(0.99))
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
    headphone_recommended_warning: bool,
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
        echo_cancellation_active: initial_config.echo_cancellation,
        active_stt_engine: Some(FIXED_STT_PROVIDER.to_string()),
        active_stt_model: Some(FIXED_STT_MODEL_ID.to_string()),
        virtual_mic_detected: resolved_virtual_mic.clone(),
        headphone_recommended_warning,
        ..Default::default()
    }));

    let initial_routing = initial_config.direction.routing();
    let want_incoming_voice = initial_routing.tts_incoming
        && initial_config.enable_incoming_voice
        && incoming_tts.is_some();

    let (local_stream_opt, aec_active, stream_err) = if want_incoming_voice {
        open_incoming_mix_stream(&initial_config)
    } else {
        (None, false, None)
    };
    if aec_active {
        crate::interpreter::session::set_playback_aec_reference_active(true);
    }
    if let Some(e) = stream_err {
        if let Ok(mut d) = diagnostics.lock() {
            d.state = InterpreterSessionState::Degraded;
            d.degraded_reason = Some(e);
        }
    }

    let want_outgoing_voice = initial_routing.need_virtual_mic
        && initial_routing.tts_outgoing
        && initial_config.enable_outgoing_voice
        && outgoing_tts.is_some()
        && resolved_virtual_mic.is_some();

    let virtual_stream_opt: Option<Arc<LocalPlaybackMixStream>> = if want_outgoing_voice {
        if let Some(ref vmic_name) = resolved_virtual_mic {
            match LocalPlaybackMixStream::open(
                Some(vmic_name),
                initial_config.outgoing_original_volume,
                initial_config.outgoing_translated_volume,
                initial_config.master_volume,
                initial_config.audio_ducking,
            ) {
                Ok(stream) => Some(Arc::new(stream)),
                Err(e) => {
                    warn!("[INTERPRETER] Failed to open virtual mic stream '{}': {}", vmic_name, e);
                    None
                }
            }
        } else {
            None
        }
    } else {
        None
    };

    let incoming_queue_opt: Option<Arc<BoundedTtsQueue>> =
        match (incoming_tts, local_stream_opt.clone()) {
            (Some(tts), Some(mix)) if want_incoming_voice => {
                let q = Arc::new(BoundedTtsQueue::new(initial_config.max_queue_size));
                let mix_for_cb = mix.clone();
                q.clone().spawn_worker(
                    tts,
                    cancel.clone(),
                    mute_incoming.clone(),
                    paused.clone(),
                    move |samples, sr| {
                        mix_for_cb.push_tts_samples(samples, sr);
                    },
                );
                Some(q)
            }
            _ => None,
        };

    let outgoing_queue_opt: Option<Arc<BoundedTtsQueue>> =
        match (outgoing_tts, virtual_stream_opt.clone()) {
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

    let incoming_queue = Arc::new(Mutex::new(incoming_queue_opt));
    let outgoing_queue = Arc::new(Mutex::new(outgoing_queue_opt));
    let local_mix_stream = Arc::new(Mutex::new(local_stream_opt));
    let virtual_mix_stream = Arc::new(Mutex::new(virtual_stream_opt));

    let cancel_w = cancel.clone();
    let paused_w = paused.clone();
    let mute_in_w = mute_incoming.clone();
    let mute_out_w = mute_outgoing.clone();
    let cfg_w = config.clone();
    let diag_w = diagnostics.clone();
    let sid = session_id.clone();
    let in_q_w = incoming_queue.clone();
    let out_q_w = outgoing_queue.clone();

    tokio::spawn(async move {
        let mut seen_final_keys: HashSet<String> = HashSet::new();
        let mut incoming_ctx: VecDeque<String> = VecDeque::with_capacity(5);
        let mut outgoing_ctx: VecDeque<String> = VecDeque::with_capacity(5);
        let echo_guard = Arc::new(EchoGuard::default());
        let mut total_trans_ms: u64 = 0;
        let mut trans_count: u64 = 0;
        let mut e2e_samples: Vec<u64> = Vec::with_capacity(64);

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

                    let cfg = cfg_w.lock().unwrap().clone();
                    let direction = if item.source == AudioSource::PhysicalMicrophone {
                        SegmentDirection::Outgoing
                    } else {
                        SegmentDirection::Incoming
                    };

                    if item.is_partial {
                        if item.text.trim().is_empty() {
                            continue;
                        }
                        let plan = decide_segment_routing(direction, &cfg);
                        let partial_seg = InterpreterTranscriptSegment {
                            segment_id: scope_segment_id(&sid, &item.segment_id),
                            session_id: sid.clone(),
                            meeting_id: meeting_id.clone(),
                            stream_id: item.stream_id.clone(),
                            direction,
                            sequence_number: item.sequence_number,
                            revision: 1,
                            configured_source_language: plan.configured_source_language,
                            detected_language: item.detected_language.clone(),
                            target_language: plan.target_language,
                            original_text: item.text.clone(),
                            translated_text: None,
                            start_time_ms: item.start_ms,
                            end_time_ms: item.end_ms,
                            translation_status: if plan.should_translate {
                                "partial".to_string()
                            } else {
                                plan.untranslated_status.to_string()
                            },
                            is_final: false,
                            translation_latency_ms: None,
                        };
                        let _ = app.emit(
                            "interpreter-transcript",
                            InterpreterTranscriptEvent { segment: partial_seg },
                        );
                        continue;
                    }

                    if item.text.trim().is_empty() {
                        continue;
                    }

                    let scoped_id = scope_segment_id(&sid, &item.segment_id);
                    if !seen_final_keys.insert(scoped_id.clone()) {
                        if let Ok(mut d) = diag_w.lock() {
                            d.duplicate_events_prevented += 1;
                        }
                        continue;
                    }

                    // Second line of defense: EchoGuard prevents speaker TTS leakage from re-entering outgoing translation
                    if direction == SegmentDirection::Outgoing && echo_guard.is_likely_echo(&item.text) {
                        if let Ok(mut d) = diag_w.lock() {
                            d.echo_suppressed += 1;
                            let _ = app.emit("interpreter-diagnostics", d.clone());
                        }
                        continue;
                    }

                    let mut scoped_item = item.clone();
                    scoped_item.segment_id = scoped_id;

                    let in_q_now = in_q_w.lock().unwrap().clone();
                    let out_q_now = out_q_w.lock().unwrap().clone();
                    let mut emitted_segments: Vec<InterpreterTranscriptSegment> = Vec::with_capacity(2);
                    let result = process_final_segment(
                        &sid,
                        &meeting_id,
                        &scoped_item,
                        &cfg,
                        paused_w.load(Ordering::SeqCst),
                        mute_in_w.load(Ordering::SeqCst),
                        mute_out_w.load(Ordering::SeqCst),
                        &cancel_w,
                        translation_provider.as_ref(),
                        &echo_guard,
                        &mut incoming_ctx,
                        &mut outgoing_ctx,
                        |seg| {
                            let _ = app.emit(
                                "interpreter-transcript",
                                InterpreterTranscriptEvent { segment: seg.clone() },
                            );
                            emitted_segments.push(seg);
                        },
                        |utt| {
                            if let Some(ref q) = in_q_now {
                                q.enqueue(utt);
                            }
                        },
                        |utt| {
                            if let Some(ref q) = out_q_now {
                                q.enqueue(utt);
                            }
                        },
                    )
                    .await;

                    if let Some(app_state) = app.try_state::<AppState>() {
                        for seg in &emitted_segments {
                            if let Err(e) = upsert_segment_db(app_state.db_manager.pool(), seg).await {
                                warn!("[INTERPRETER] Failed to persist interpreter segment {}: {}", seg.segment_id, e);
                            }
                        }
                    }

                    if let Some(stats) = result {
                        if !stats.skipped_same_language && stats.translation_latency_ms.is_some() {
                            total_trans_ms += stats.translation_latency_ms.unwrap_or(0);
                            trans_count += 1;
                        }
                        let tts_ms = in_q_now
                            .as_ref()
                            .map(|q| q.last_tts_latency_ms.load(Ordering::Relaxed))
                            .unwrap_or(0);
                        let trans_ms = stats.translation_latency_ms.unwrap_or(0);
                        let total_e2e_ms = item.stt_latency_ms + trans_ms + tts_ms;
                        if !stats.skipped_same_language && stats.translation_latency_ms.is_some() && total_e2e_ms > 0 {
                            e2e_samples.push(total_e2e_ms);
                        }
                        let (p50, p95, p99) = compute_percentiles_ms(&e2e_samples);

                        if let Ok(mut d) = diag_w.lock() {
                            d.segments_processed += 1;
                            d.last_stt_latency_ms = item.stt_latency_ms;
                            if let Some(ms) = stats.translation_latency_ms {
                                d.last_translation_latency_ms = ms;
                            }
                            d.last_tts_latency_ms = tts_ms;
                            d.last_e2e_latency_ms = total_e2e_ms;
                            d.p50_e2e_latency_ms = p50;
                            d.p95_e2e_latency_ms = p95;
                            d.p99_e2e_latency_ms = p99;
                            d.target_delay_exceeded = p50 > 5000;
                            if trans_count > 0 {
                                d.avg_translation_latency_ms = total_trans_ms / trans_count;
                            }
                            d.aec_reference_frames_fed =
                                crate::interpreter::session::playback_aec_reference_frames_fed();
                            if let Some(ref q) = in_q_now {
                                d.tts_queue_depth = q.len();
                                d.tts_stale_dropped = q.dropped_stale.load(Ordering::Relaxed);
                                d.tts_failures = q.tts_failures.load(Ordering::Relaxed);
                            }
                            if let Some(ref oq) = out_q_now {
                                d.outgoing_tts_queue_depth = oq.len();
                                d.outgoing_tts_failures = oq.tts_failures.load(Ordering::Relaxed);
                            }
                            if let Some(err) = stats.translation_error {
                                d.translation_failures += 1;
                                d.state = InterpreterSessionState::Degraded;
                                d.degraded_reason = Some(err);
                            }
                            let _ = app.emit("interpreter-diagnostics", d.clone());
                        }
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

pub struct SegmentStepStats {
    pub translation_latency_ms: Option<u64>,
    pub skipped_same_language: bool,
    pub translation_error: Option<String>,
}

/// Scopes a worker-local `segment_id` (`"seg_1"`) with `session_id` so rows across sessions never collide on `interpreter_segments.id`.
pub fn scope_segment_id(session_id: &str, raw_segment_id: &str) -> String {
    let prefix = format!("{}:", session_id);
    if raw_segment_id.starts_with(&prefix) {
        raw_segment_id.to_string()
    } else {
        format!("{}{}", prefix, raw_segment_id)
    }
}

/// Core per-segment routing & translation execution, decoupled from Tauri runtime for deterministic unit testing.
pub async fn process_final_segment<FSeg, FInTts, FOutTts>(
    session_id: &str,
    meeting_id: &Option<String>,
    item: &InterpreterSegmentHook,
    cfg: &InterpreterConfig,
    paused: bool,
    mute_incoming: bool,
    mute_outgoing: bool,
    cancel: &CancellationToken,
    translation_provider: &dyn TranslationProvider,
    echo_guard: &EchoGuard,
    incoming_ctx: &mut VecDeque<String>,
    outgoing_ctx: &mut VecDeque<String>,
    mut on_segment: FSeg,
    mut on_incoming_tts: FInTts,
    mut on_outgoing_tts: FOutTts,
) -> Option<SegmentStepStats>
where
    FSeg: FnMut(InterpreterTranscriptSegment),
    FInTts: FnMut(QueuedTtsUtterance),
    FOutTts: FnMut(QueuedTtsUtterance),
{
    let direction = if item.source == AudioSource::PhysicalMicrophone {
        SegmentDirection::Outgoing
    } else {
        SegmentDirection::Incoming
    };
    let plan = decide_segment_routing(direction, cfg);

    if !plan.should_translate {
        let untranslated_seg = InterpreterTranscriptSegment {
            segment_id: item.segment_id.clone(),
            session_id: session_id.to_string(),
            meeting_id: meeting_id.clone(),
            stream_id: item.stream_id.clone(),
            direction,
            sequence_number: item.sequence_number,
            revision: 2,
            configured_source_language: plan.configured_source_language,
            detected_language: item.detected_language.clone(),
            target_language: String::new(),
            original_text: item.text.clone(),
            translated_text: None,
            start_time_ms: item.start_ms,
            end_time_ms: item.end_ms,
            translation_status: plan.untranslated_status.to_string(),
            is_final: true,
            translation_latency_ms: None,
        };
        on_segment(untranslated_seg);
        return Some(SegmentStepStats {
            translation_latency_ms: None,
            skipped_same_language: false,
            translation_error: None,
        });
    }

    let ctx_vec = match direction {
        SegmentDirection::Incoming => incoming_ctx.iter().cloned().collect::<Vec<_>>(),
        SegmentDirection::Outgoing => outgoing_ctx.iter().cloned().collect::<Vec<_>>(),
    };
    let effective_src = item
        .detected_language
        .clone()
        .filter(|l| !l.trim().is_empty())
        .unwrap_or_else(|| plan.configured_source_language.clone());

    let mut seg = InterpreterTranscriptSegment {
        segment_id: item.segment_id.clone(),
        session_id: session_id.to_string(),
        meeting_id: meeting_id.clone(),
        stream_id: item.stream_id.clone(),
        direction,
        sequence_number: item.sequence_number,
        revision: 2,
        configured_source_language: plan.configured_source_language,
        detected_language: item.detected_language.clone(),
        target_language: plan.target_language.clone(),
        original_text: item.text.clone(),
        translated_text: None,
        start_time_ms: item.start_ms,
        end_time_ms: item.end_ms,
        translation_status: if paused {
            "paused".to_string()
        } else {
            "pending".to_string()
        },
        is_final: true,
        translation_latency_ms: None,
    };
    on_segment(seg.clone());

    if paused {
        return None;
    }

    let req = TranslationRequest {
        text: item.text.clone(),
        source_language: effective_src,
        target_language: plan.target_language,
        context_window: ctx_vec,
    };

    match translation_provider.translate(&req, Some(cancel)).await {
        Ok(res) => {
            seg.revision = 3;
            seg.translated_text = Some(res.translated_text.clone());
            seg.translation_status = if res.skipped_same_language {
                "same_language".to_string()
            } else {
                "completed".to_string()
            };
            seg.translation_latency_ms = Some(res.latency_ms);

            let ctx = match direction {
                SegmentDirection::Incoming => incoming_ctx,
                SegmentDirection::Outgoing => outgoing_ctx,
            };
            ctx.push_back(item.text.clone());
            while ctx.len() > 5 {
                ctx.pop_front();
            }

            if plan.should_speak
                && !res.translated_text.trim().is_empty()
                && !res.skipped_same_language
                && !paused
            {
                if direction == SegmentDirection::Incoming && !mute_incoming {
                    echo_guard.record_incoming_phrase(&res.translated_text);
                    on_incoming_tts(QueuedTtsUtterance {
                        segment_id: seg.segment_id.clone(),
                        revision: seg.revision,
                        text: res.translated_text.clone(),
                        language: seg.target_language.clone(),
                        voice: cfg.incoming_voice.clone(),
                        speed: cfg.voice_speed,
                        pitch: cfg.voice_pitch,
                        enqueued_ms: seg.start_time_ms,
                    });
                } else if direction == SegmentDirection::Outgoing && !mute_outgoing {
                    on_outgoing_tts(QueuedTtsUtterance {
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

            on_segment(seg);
            Some(SegmentStepStats {
                translation_latency_ms: if res.skipped_same_language {
                    None
                } else {
                    Some(res.latency_ms)
                },
                skipped_same_language: res.skipped_same_language,
                translation_error: None,
            })
        }
        Err(e) => {
            warn!("[INTERPRETER] Translation failed (original preserved): {}", e);
            seg.revision = 3;
            seg.translation_status = "failed".to_string();
            on_segment(seg);
            Some(SegmentStepStats {
                translation_latency_ms: None,
                skipped_same_language: false,
                translation_error: Some(e),
            })
        }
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
            "INSERT INTO interpreter_sessions (id, meeting_id, my_language, participant_language, direction, processing_mode, status, started_at) VALUES (?, NULL, 'es', 'en', 'both', 'local', 'interpreting', '2026-11-26T00:00:00Z')",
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
            target_language: "es".to_string(),
            original_text: "Hello".to_string(),
            translated_text: Some("Hola".to_string()),
            start_time_ms: 1000,
            end_time_ms: 2000,
            translation_status: "completed".to_string(),
            is_final: true,
            translation_latency_ms: Some(120),
        };
        upsert_segment_db(&pool, &rev2).await.unwrap();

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
        assert_eq!(stored_trans.as_deref(), Some("Hola"));
    }

    #[test]
    fn percentiles_compute_accurate_p50_p95_p99() {
        let (p50, p95, p99) = compute_percentiles_ms(&[1200, 1800, 2400, 3100, 4200, 5800]);
        assert!(p50 >= 1800 && p50 <= 3100);
        assert!(p95 >= p50);
        assert!(p99 >= p95);
    }

    struct CountingTranslator {
        incoming_calls: std::sync::atomic::AtomicUsize,
        outgoing_calls: std::sync::atomic::AtomicUsize,
    }

    impl CountingTranslator {
        fn new() -> Self {
            Self {
                incoming_calls: std::sync::atomic::AtomicUsize::new(0),
                outgoing_calls: std::sync::atomic::AtomicUsize::new(0),
            }
        }
    }

    #[async_trait::async_trait]
    impl TranslationProvider for CountingTranslator {
        async fn translate(
            &self,
            request: &TranslationRequest,
            _cancel: Option<&CancellationToken>,
        ) -> Result<crate::interpreter::providers::TranslationResult, String> {
            if request.source_language == "es" {
                self.incoming_calls.fetch_add(1, Ordering::SeqCst);
            } else {
                self.outgoing_calls.fetch_add(1, Ordering::SeqCst);
            }
            Ok(crate::interpreter::providers::TranslationResult {
                translated_text: format!("[{}->{}] {}", request.source_language, request.target_language, request.text),
                provider: "mock".to_string(),
                model: "mock".to_string(),
                latency_ms: 12,
                skipped_same_language: false,
            })
        }

        fn supports_language_pair(&self, _source: &str, _target: &str) -> bool {
            true
        }

        fn provider_name(&self) -> &str {
            "mock"
        }

        fn is_local(&self) -> bool {
            true
        }
    }

    fn mk_hook(id: &str, seq: u64, source: AudioSource, text: &str) -> InterpreterSegmentHook {
        InterpreterSegmentHook {
            segment_id: id.to_string(),
            sequence_number: seq,
            source,
            stream_id: if source == AudioSource::PhysicalMicrophone { "mic".into() } else { "sys".into() },
            text: text.to_string(),
            detected_language: None,
            start_ms: seq * 1000,
            end_ms: seq * 1000 + 800,
            is_partial: false,
            stt_latency_ms: 25,
        }
    }

    #[tokio::test]
    async fn all_four_modes_enforce_routing_table_with_mock_counters() {
        use crate::interpreter::types::TranslationDirection;

        for dir in [
            TranslationDirection::Incoming,
            TranslationDirection::Outgoing,
            TranslationDirection::Both,
            TranslationDirection::SubtitlesOnly,
        ] {
            let routing = dir.routing();
            let mut cfg = InterpreterConfig::default();
            cfg.my_language = "en".into();
            cfg.participant_language = "es".into();
            cfg.direction = dir;
            cfg.enable_incoming_voice = routing.tts_incoming;
            cfg.enable_outgoing_voice = routing.tts_outgoing;

            let translator = CountingTranslator::new();
            let echo_guard = EchoGuard::default();
            let cancel = CancellationToken::new();
            let mut in_ctx = VecDeque::new();
            let mut out_ctx = VecDeque::new();
            let mut emitted: Vec<InterpreterTranscriptSegment> = Vec::new();
            let mut in_tts: Vec<QueuedTtsUtterance> = Vec::new();
            let mut out_tts: Vec<QueuedTtsUtterance> = Vec::new();

            let remote = mk_hook("rem-1", 1, AudioSource::RemoteSystemAudio, "Hola equipo");
            let mic = mk_hook("mic-1", 2, AudioSource::PhysicalMicrophone, "Hi everyone");

            process_final_segment(
                "sess-m", &None, &remote, &cfg, false, false, false, &cancel,
                &translator, &echo_guard, &mut in_ctx, &mut out_ctx,
                |s| emitted.push(s), |u| in_tts.push(u), |u| out_tts.push(u),
            ).await;
            process_final_segment(
                "sess-m", &None, &mic, &cfg, false, false, false, &cancel,
                &translator, &echo_guard, &mut in_ctx, &mut out_ctx,
                |s| emitted.push(s), |u| in_tts.push(u), |u| out_tts.push(u),
            ).await;

            assert_eq!(translator.incoming_calls.load(Ordering::SeqCst), usize::from(routing.translate_incoming), "{:?}", dir);
            assert_eq!(translator.outgoing_calls.load(Ordering::SeqCst), usize::from(routing.translate_outgoing), "{:?}", dir);
            assert_eq!(in_tts.len(), usize::from(routing.tts_incoming), "{:?}", dir);
            assert_eq!(out_tts.len(), usize::from(routing.tts_outgoing), "{:?}", dir);

            if dir == TranslationDirection::Incoming {
                let last_mic = emitted.iter().rfind(|s| s.segment_id == "mic-1").unwrap();
                assert_eq!(last_mic.configured_source_language, "en");
                assert_eq!(last_mic.target_language, "");
                assert_eq!(last_mic.translated_text, None);
                assert_eq!(last_mic.translation_status, "not_applicable");
            }
            if dir == TranslationDirection::SubtitlesOnly {
                assert!(!routing.tts_incoming && !routing.tts_outgoing && !routing.need_virtual_mic && !routing.duck_meeting_audio);
                let last_rem = emitted.iter().rfind(|s| s.segment_id == "rem-1").unwrap();
                assert_eq!(last_rem.translation_status, "completed");
                let last_mic = emitted.iter().rfind(|s| s.segment_id == "mic-1").unwrap();
                assert_eq!(last_mic.translation_status, "not_applicable");
                assert_eq!(last_mic.translated_text, None);
            }
        }
    }

    #[tokio::test]
    async fn mid_session_mode_switch_applies_to_next_segment() {
        use crate::interpreter::types::TranslationDirection;

        let mut cfg = InterpreterConfig::default();
        cfg.my_language = "en".into();
        cfg.participant_language = "es".into();
        cfg.direction = TranslationDirection::SubtitlesOnly;
        cfg.enable_incoming_voice = false;

        let translator = CountingTranslator::new();
        let echo_guard = EchoGuard::default();
        let cancel = CancellationToken::new();
        let mut in_ctx = VecDeque::new();
        let mut out_ctx = VecDeque::new();
        let mut in_tts: Vec<QueuedTtsUtterance> = Vec::new();
        let mut out_tts: Vec<QueuedTtsUtterance> = Vec::new();

        process_final_segment(
            "sess-sw", &None, &mk_hook("rem-1", 1, AudioSource::RemoteSystemAudio, "Uno"),
            &cfg, false, false, false, &cancel, &translator, &echo_guard,
            &mut in_ctx, &mut out_ctx, |_| {}, |u| in_tts.push(u), |u| out_tts.push(u),
        ).await;
        assert_eq!(in_tts.len(), 0);

        // Switch mid-session from SubtitlesOnly -> Incoming
        cfg.direction = TranslationDirection::Incoming;
        cfg.enable_incoming_voice = true;
        process_final_segment(
            "sess-sw", &None, &mk_hook("rem-2", 2, AudioSource::RemoteSystemAudio, "Dos"),
            &cfg, false, false, false, &cancel, &translator, &echo_guard,
            &mut in_ctx, &mut out_ctx, |_| {}, |u| in_tts.push(u), |u| out_tts.push(u),
        ).await;
        process_final_segment(
            "sess-sw", &None, &mk_hook("mic-2", 3, AudioSource::PhysicalMicrophone, "Thanks"),
            &cfg, false, false, false, &cancel, &translator, &echo_guard,
            &mut in_ctx, &mut out_ctx, |_| {}, |u| in_tts.push(u), |u| out_tts.push(u),
        ).await;

        assert_eq!(in_tts.len(), 1);
        assert_eq!(out_tts.len(), 0);
        assert_eq!(translator.outgoing_calls.load(Ordering::SeqCst), 0);
    }

    #[tokio::test]
    async fn live_pipeline_filters_partial_duplicate_and_echo_segments_then_persists_final_results()
    {
        use crate::interpreter::types::TranslationDirection;
        use tauri::Listener;

        let dir = tempfile::tempdir().unwrap();
        let db = crate::database::manager::DatabaseManager::new(
            dir.path().join("app.sqlite").to_str().unwrap(),
            dir.path().join("legacy.db").to_str().unwrap(),
        )
        .await
        .unwrap();
        let pool = db.pool().clone();
        sqlx::query(
            "INSERT INTO interpreter_sessions (id, meeting_id, my_language, participant_language, direction, processing_mode, status, started_at) VALUES ('pipeline-session', NULL, 'en', 'es', 'both', 'local', 'interpreting', '2026-12-09T00:00:00Z')",
        )
        .execute(&pool)
        .await
        .unwrap();

        let app = tauri::test::mock_app();
        app.manage(AppState { db_manager: db });
        let emitted = Arc::new(Mutex::new(Vec::<InterpreterTranscriptEvent>::new()));
        let emitted_sink = Arc::clone(&emitted);
        app.listen("interpreter-transcript", move |event| {
            if let Ok(payload) = serde_json::from_str::<InterpreterTranscriptEvent>(event.payload())
            {
                emitted_sink.lock().unwrap().push(payload);
            }
        });

        let mut config = InterpreterConfig::default();
        config.my_language = "en".into();
        config.participant_language = "es".into();
        config.direction = TranslationDirection::Both;
        config.enable_incoming_voice = true;
        config.enable_outgoing_voice = true;

        let translator = Arc::new(CountingTranslator::new());
        let translator_for_assertions = Arc::clone(&translator);
        let (segment_tx, segment_rx) = mpsc::unbounded_channel();
        let handle = spawn_interpreter_pipeline(
            app.handle().clone(),
            "pipeline-session".into(),
            None,
            config,
            translator,
            None,
            None,
            None,
            false,
            segment_rx,
        );

        let mut rejected_source = mk_hook(
            "tts-loopback",
            1,
            AudioSource::IncomingTranslatedTts,
            "ignore translated playback",
        );
        rejected_source.is_partial = true;
        segment_tx.send(rejected_source).unwrap();

        let mut blank_partial = mk_hook("blank-partial", 2, AudioSource::RemoteSystemAudio, "   ");
        blank_partial.is_partial = true;
        segment_tx.send(blank_partial).unwrap();

        let mut partial = mk_hook(
            "segment-1",
            3,
            AudioSource::RemoteSystemAudio,
            "Hola equipo",
        );
        partial.is_partial = true;
        segment_tx.send(partial).unwrap();
        segment_tx
            .send(mk_hook(
                "blank-final",
                4,
                AudioSource::RemoteSystemAudio,
                "  ",
            ))
            .unwrap();

        let mut incoming = mk_hook(
            "segment-1",
            3,
            AudioSource::RemoteSystemAudio,
            "Hola equipo",
        );
        incoming.detected_language = Some("es".into());
        segment_tx.send(incoming.clone()).unwrap();
        segment_tx.send(incoming).unwrap();

        let echoed_text = "[es->en] Hola equipo";
        segment_tx
            .send(mk_hook(
                "echoed-microphone",
                5,
                AudioSource::PhysicalMicrophone,
                echoed_text,
            ))
            .unwrap();
        segment_tx
            .send(mk_hook(
                "outgoing-1",
                6,
                AudioSource::PhysicalMicrophone,
                "Thanks for joining",
            ))
            .unwrap();
        drop(segment_tx);

        tokio::time::timeout(std::time::Duration::from_secs(2), async {
            loop {
                let diagnostics = handle.diagnostics.lock().unwrap().clone();
                if diagnostics.non_stt_frames_rejected == 1
                    && diagnostics.duplicate_events_prevented == 1
                    && diagnostics.echo_suppressed == 1
                    && diagnostics.segments_processed == 2
                {
                    break diagnostics;
                }
                tokio::time::sleep(std::time::Duration::from_millis(5)).await;
            }
        })
        .await
        .expect("pipeline should process the queued segments");

        assert_eq!(
            translator_for_assertions
                .incoming_calls
                .load(Ordering::SeqCst),
            1
        );
        assert_eq!(
            translator_for_assertions
                .outgoing_calls
                .load(Ordering::SeqCst),
            1
        );

        let emitted = emitted.lock().unwrap();
        let partial = emitted
            .iter()
            .find(|event| {
                event.segment.segment_id == "pipeline-session:segment-1" && !event.segment.is_final
            })
            .unwrap();
        assert_eq!(partial.segment.revision, 1);
        assert_eq!(partial.segment.translation_status, "partial");

        let incoming_final = emitted
            .iter()
            .filter(|event| {
                event.segment.segment_id == "pipeline-session:segment-1" && event.segment.is_final
            })
            .last()
            .unwrap();
        assert_eq!(incoming_final.segment.revision, 3);
        assert_eq!(incoming_final.segment.translation_status, "completed");
        assert_eq!(
            incoming_final.segment.translated_text.as_deref(),
            Some("[es->en] Hola equipo")
        );

        assert!(emitted
            .iter()
            .all(|event| event.segment.segment_id != "pipeline-session:echoed-microphone"));
        assert!(emitted
            .iter()
            .any(|event| event.segment.segment_id == "pipeline-session:outgoing-1"));
        drop(emitted);

        let persisted: Vec<(String, String, String)> = sqlx::query_as(
            "SELECT id, original_text, translation_status FROM interpreter_segments ORDER BY id",
        )
        .fetch_all(&pool)
        .await
        .unwrap();
        assert_eq!(persisted.len(), 2);
        assert_eq!(persisted[0].0, "pipeline-session:outgoing-1");
        assert_eq!(persisted[1].0, "pipeline-session:segment-1");
        assert!(persisted.iter().all(|row| row.2 == "completed"));
    }

    #[tokio::test]
    async fn macos_say_and_mic_clip_persist_and_reload_incoming_mode() {
        use crate::interpreter::types::TranslationDirection;

        // Exercise macOS `say` output into a temp AIFF/WAVE file when available on host.
        if cfg!(target_os = "macos") && std::path::Path::new("/usr/bin/say").exists() {
            let tmp = tempfile::tempdir().unwrap();
            let clip_path = tmp.path().join("participant.wav");
            let status = std::process::Command::new("/usr/bin/say")
                .args(["-o", clip_path.to_str().unwrap(), "--data-format=LEI16@16000", "Buenos dias equipo"])
                .status();
            if let Ok(st) = status {
                if st.success() {
                    let meta = std::fs::metadata(&clip_path).unwrap();
                    assert!(meta.len() > 128, "generated say WAV clip should be non-empty");
                }
            }
        }

        let pool = SqlitePoolOptions::new().connect("sqlite::memory:").await.unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();
        sqlx::query(
            "INSERT INTO interpreter_sessions (id, meeting_id, my_language, participant_language, direction, processing_mode, status, started_at) VALUES ('sess-int', NULL, 'en', 'es', 'incoming', 'local', 'interpreting', '2026-11-27T00:00:00Z')"
        ).execute(&pool).await.unwrap();

        let mut cfg = InterpreterConfig::default();
        cfg.direction = TranslationDirection::Incoming;
        cfg.my_language = "en".into();
        cfg.participant_language = "es".into();
        cfg.enable_incoming_voice = true;

        let translator = CountingTranslator::new();
        let echo_guard = EchoGuard::default();
        let cancel = CancellationToken::new();
        let mut in_ctx = VecDeque::new();
        let mut out_ctx = VecDeque::new();
        let mut emitted = Vec::new();
        let mut in_tts = Vec::new();
        let mut out_tts = Vec::new();

        process_final_segment(
            "sess-int", &None, &mk_hook("rem-a", 1, AudioSource::RemoteSystemAudio, "Buenos dias equipo"),
            &cfg, false, false, false, &cancel, &translator, &echo_guard,
            &mut in_ctx, &mut out_ctx, |s| emitted.push(s), |u| in_tts.push(u), |u| out_tts.push(u),
        ).await;
        process_final_segment(
            "sess-int", &None, &mk_hook("mic-a", 2, AudioSource::PhysicalMicrophone, "Sounds good let us begin"),
            &cfg, false, false, false, &cancel, &translator, &echo_guard,
            &mut in_ctx, &mut out_ctx, |s| emitted.push(s), |u| in_tts.push(u), |u| out_tts.push(u),
        ).await;

        for seg in &emitted {
            upsert_segment_db(&pool, seg).await.unwrap();
        }

        let rows: Vec<(String, String, Option<String>, String)> = sqlx::query_as(
            "SELECT id, configured_source_language, translated_text, translation_status FROM interpreter_segments WHERE session_id = 'sess-int' ORDER BY sequence_number ASC"
        ).fetch_all(&pool).await.unwrap();

        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].0, "rem-a");
        assert!(rows[0].2.as_deref().unwrap_or("").contains("Buenos dias equipo"));
        assert_eq!(rows[0].3, "completed");

        assert_eq!(rows[1].0, "mic-a");
        assert_eq!(rows[1].1, "en");
        assert_eq!(rows[1].2, None);
        assert_eq!(rows[1].3, "not_applicable");
        assert_eq!(in_tts.len(), 1);
        assert_eq!(out_tts.len(), 0);
    }

    #[tokio::test]
    async fn multi_session_segments_with_same_worker_ids_do_not_collide_in_db() {
        let pool = SqlitePoolOptions::new().connect("sqlite::memory:").await.unwrap();
        sqlx::migrate!("./migrations").run(&pool).await.unwrap();

        for (sid, mid) in [("sess-A", "mtg-A"), ("sess-B", "mtg-B")] {
            sqlx::query(
                "INSERT INTO interpreter_sessions (id, meeting_id, my_language, participant_language, direction, processing_mode, status, started_at) VALUES (?, ?, 'en', 'es', 'incoming', 'local', 'completed', '2026-11-27T00:00:00Z')"
            )
            .bind(sid)
            .bind(mid)
            .execute(&pool)
            .await
            .unwrap();

            let seg = InterpreterTranscriptSegment {
                segment_id: scope_segment_id(sid, "seg_1"),
                session_id: sid.to_string(),
                meeting_id: Some(mid.to_string()),
                stream_id: "Remote".to_string(),
                direction: SegmentDirection::Incoming,
                sequence_number: 1,
                revision: 3,
                configured_source_language: "es".to_string(),
                detected_language: Some("es".to_string()),
                target_language: "en".to_string(),
                original_text: format!("Hola desde {}", sid),
                translated_text: Some(format!("Hello from {}", sid)),
                start_time_ms: 1000,
                end_time_ms: 2000,
                translation_status: "completed".to_string(),
                is_final: true,
                translation_latency_ms: Some(15),
            };
            upsert_segment_db(&pool, &seg).await.unwrap();
        }

        let (count_a,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM interpreter_segments WHERE meeting_id = 'mtg-A'")
            .fetch_one(&pool)
            .await
            .unwrap();
        let (count_b,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM interpreter_segments WHERE meeting_id = 'mtg-B'")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(count_a, 1);
        assert_eq!(count_b, 1);
    }
}
