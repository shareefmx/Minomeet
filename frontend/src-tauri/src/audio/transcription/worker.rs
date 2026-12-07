// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

// audio/transcription/worker.rs
//
// Parallel transcription worker pool and chunk processing logic.

use super::engine::TranscriptionEngine;
use super::provider::TranscriptionError;
use crate::audio::segment_cutter::{SegmentWorkItem, SegmentWorkKind};
use log::{debug, error, info, warn};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Runtime};

// Sequence counter for transcript updates
static SEQUENCE_COUNTER: AtomicU64 = AtomicU64::new(0);

// Speech detection flag - reset per recording session
static SPEECH_DETECTED_EMITTED: AtomicBool = AtomicBool::new(false);

/// Reset the speech detected flag for a new recording session
pub fn reset_speech_detected_flag() {
    SPEECH_DETECTED_EMITTED.store(false, Ordering::SeqCst);
}

/// Returns true if the transcript text is non-trivial and should be emitted.
/// Filters empty/whitespace-only text; no confidence gating is applied.
fn should_emit_transcript(text: &str) -> bool {
    !text.trim().is_empty()
}

#[allow(dead_code)]
fn should_log_transcript_snippet(accepted_count: u64) -> bool {
    accepted_count <= 5 || accepted_count % 25 == 0
}

#[derive(Default)]
struct WorkerLogStats {
    queued: u64,
    completed: u64,
    emitted: u64,
    empty: u64,
    too_short: u64,
    failed: u64,
    model_not_loaded_failures: u64,
    engine_failures: u64,
    unsupported_language_failures: u64,
    speech_detected_emit_failures: u64,
    transcript_update_emit_failures: u64,
    max_queue_depth: u64,
    total_processing_duration: Duration,
    confidence_total: f64,
    confidence_count: u64,
}

enum WorkerFailureCategory {
    ModelNotLoaded,
    EngineFailed,
    UnsupportedLanguage,
    SpeechDetectedEmit,
    TranscriptUpdateEmit,
}

impl WorkerLogStats {
    fn record_failure(&mut self, category: WorkerFailureCategory) {
        self.failed += 1;
        match category {
            WorkerFailureCategory::ModelNotLoaded => self.model_not_loaded_failures += 1,
            WorkerFailureCategory::EngineFailed => self.engine_failures += 1,
            WorkerFailureCategory::UnsupportedLanguage => self.unsupported_language_failures += 1,
            WorkerFailureCategory::SpeechDetectedEmit => self.speech_detected_emit_failures += 1,
            WorkerFailureCategory::TranscriptUpdateEmit => {
                self.transcript_update_emit_failures += 1
            }
        }
    }

    fn snapshot_and_reset(&mut self) -> Self {
        std::mem::take(self)
    }
}

fn emit_worker_log_snapshot(stats: WorkerLogStats, final_summary: bool) {
    let confidence_average = if stats.confidence_count == 0 {
        0.0
    } else {
        stats.confidence_total / stats.confidence_count as f64
    };

    if final_summary {
        info!(
            "transcription worker final summary queued={} completed={} emitted={} empty={} too_short={} failed={} model_not_loaded_failures={} engine_failures={} unsupported_language_failures={} speech_detected_emit_failures={} transcript_update_emit_failures={} max_queue_depth={} processing_ms={} confidence_average={:.2} confidence_count={}",
            stats.queued,
            stats.completed,
            stats.emitted,
            stats.empty,
            stats.too_short,
            stats.failed,
            stats.model_not_loaded_failures,
            stats.engine_failures,
            stats.unsupported_language_failures,
            stats.speech_detected_emit_failures,
            stats.transcript_update_emit_failures,
            stats.max_queue_depth,
            stats.total_processing_duration.as_millis(),
            confidence_average,
            stats.confidence_count
        );
        if stats.failed > 0 {
            warn!(
                "transcription worker final failures={} model_not_loaded_failures={} engine_failures={} unsupported_language_failures={} speech_detected_emit_failures={} transcript_update_emit_failures={} queued={} completed={}",
                stats.failed,
                stats.model_not_loaded_failures,
                stats.engine_failures,
                stats.unsupported_language_failures,
                stats.speech_detected_emit_failures,
                stats.transcript_update_emit_failures,
                stats.queued,
                stats.completed
            );
        }
    } else if stats.failed > 0 {
        warn!(
            "transcription worker summary queued={} completed={} emitted={} empty={} too_short={} failed={} model_not_loaded_failures={} engine_failures={} unsupported_language_failures={} speech_detected_emit_failures={} transcript_update_emit_failures={} max_queue_depth={} processing_ms={} confidence_average={:.2} confidence_count={}",
            stats.queued,
            stats.completed,
            stats.emitted,
            stats.empty,
            stats.too_short,
            stats.failed,
            stats.model_not_loaded_failures,
            stats.engine_failures,
            stats.unsupported_language_failures,
            stats.speech_detected_emit_failures,
            stats.transcript_update_emit_failures,
            stats.max_queue_depth,
            stats.total_processing_duration.as_millis(),
            confidence_average,
            stats.confidence_count
        );
    } else {
        debug!(
            "transcription worker summary queued={} completed={} emitted={} empty={} too_short={} failed={} model_not_loaded_failures={} engine_failures={} unsupported_language_failures={} speech_detected_emit_failures={} transcript_update_emit_failures={} max_queue_depth={} processing_ms={} confidence_average={:.2} confidence_count={}",
            stats.queued,
            stats.completed,
            stats.emitted,
            stats.empty,
            stats.too_short,
            stats.failed,
            stats.model_not_loaded_failures,
            stats.engine_failures,
            stats.unsupported_language_failures,
            stats.speech_detected_emit_failures,
            stats.transcript_update_emit_failures,
            stats.max_queue_depth,
            stats.total_processing_duration.as_millis(),
            confidence_average,
            stats.confidence_count
        );
    }
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SegmentOpenEvent {
    pub segment_id: String,
    pub sequence_id: u64,
    pub start_ms: u64,
    pub speaker_tag: String,
    pub display_time: String,
}

#[derive(Debug, Clone)]
struct FinalizedSegmentCache {
    text: String,
    start_ms: u64,
    sequence_id: u64,
    #[allow(dead_code)]
    speaker_tag: String,
    #[allow(dead_code)]
    confidence: f32,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct TranscriptUpdate {
    pub text: String,
    pub timestamp: String, // Display timestamp "[MM:SS]" aligned with active recording timeline
    pub source: String,
    pub sequence_id: u64,
    pub chunk_start_time: f64, // Legacy field, kept for compatibility
    pub is_partial: bool,
    pub confidence: f32,
    // Recording-relative timestamps for playback sync
    pub audio_start_time: f64, // Seconds from recording start (e.g., 125.3)
    pub audio_end_time: f64,   // Seconds from recording start (e.g., 128.6)
    pub duration: f64,          // Segment duration in seconds (e.g., 3.3)
    #[serde(default)]
    pub segment_id: Option<String>,
    #[serde(default)]
    pub speaker_tag: Option<String>,
    #[serde(default)]
    pub start_ms: Option<u64>,
    #[serde(default)]
    pub end_ms: Option<u64>,
    #[serde(default)]
    pub close_reason: Option<String>,
    #[serde(default)]
    pub latency_ms: Option<u64>,
    #[serde(default)]
    pub replaced: Option<bool>,
}

struct QueuedSegmentWork {
    work_seq: u64,
    item: SegmentWorkItem,
}

/// Optimized parallel transcription task ensuring ZERO chunk loss
pub fn start_transcription_task<R: Runtime>(
    app: AppHandle<R>,
    transcription_receiver: tokio::sync::mpsc::UnboundedReceiver<SegmentWorkItem>,
) -> tokio::task::JoinHandle<()> {
    tokio::spawn(async move {
        info!("Starting transcription worker task");

        let transcription_engine = match super::engine::get_or_init_transcription_engine(&app).await {
            Ok(engine) => engine,
            Err(e) => {
                error!("Failed to initialize transcription engine");
                let _ = app.emit("transcription-error", serde_json::json!({
                    "error": e,
                    "userMessage": "Recording failed: Unable to initialize speech recognition. Please check your model settings.",
                    "actionable": true,
                    "phase": "active"
                }));
                return;
            }
        };

        const NUM_WORKERS: usize = 1;
        let (work_sender, work_receiver) =
            tokio::sync::mpsc::unbounded_channel::<QueuedSegmentWork>();
        let work_receiver = Arc::new(tokio::sync::Mutex::new(work_receiver));
        let chunks_queued = Arc::new(AtomicU64::new(0));
        let chunks_completed = Arc::new(AtomicU64::new(0));
        let latest_partial_seq = Arc::new(Mutex::new(HashMap::<String, u64>::new()));
        let finalized_segment_ids = Arc::new(Mutex::new(HashSet::<String>::new()));
        let finalized_cache = Arc::new(Mutex::new(HashMap::<String, FinalizedSegmentCache>::new()));
        let mut worker_handles = Vec::new();

        for worker_id in 0..NUM_WORKERS {
            let engine_clone = match &transcription_engine {
                TranscriptionEngine::Whisper(e) => TranscriptionEngine::Whisper(e.clone()),
                TranscriptionEngine::Parakeet(e) => TranscriptionEngine::Parakeet(e.clone()),
                TranscriptionEngine::Provider(p) => TranscriptionEngine::Provider(p.clone()),
            };
            let app_clone = app.clone();
            let work_receiver_clone = work_receiver.clone();
            let chunks_completed_clone = chunks_completed.clone();
            let chunks_queued_clone = chunks_queued.clone();
            let latest_partial_seq_clone = latest_partial_seq.clone();
            let finalized_ids_clone = finalized_segment_ids.clone();
            let finalized_cache_clone = finalized_cache.clone();

            worker_handles.push(tokio::spawn(async move {
                let mut stats = WorkerLogStats::default();
                let mut last_summary = Instant::now();

                while let Some(queued_work) = {
                    let mut receiver = work_receiver_clone.lock().await;
                    receiver.recv().await
                } {
                    let item = queued_work.item;
                    stats.queued += 1;
                    let queued = chunks_queued_clone.load(Ordering::SeqCst);
                    let completed_before = chunks_completed_clone.load(Ordering::SeqCst);
                    stats.max_queue_depth = stats
                        .max_queue_depth
                        .max(queued.saturating_sub(completed_before));

                    // Coalesce stale partials if a newer partial or Final already exists for this segment.
                    if item.kind == SegmentWorkKind::Partial {
                        let is_finalized = finalized_ids_clone
                            .lock()
                            .map(|s| s.contains(&item.segment_id))
                            .unwrap_or(false);
                        let is_superseded = latest_partial_seq_clone
                            .lock()
                            .map(|m| m.get(&item.segment_id).copied().unwrap_or(0) > queued_work.work_seq)
                            .unwrap_or(false);
                        if is_finalized || is_superseded {
                            chunks_completed_clone.fetch_add(1, Ordering::SeqCst);
                            continue;
                        }
                    }

                    let processing_started = Instant::now();

                    if !engine_clone.is_model_loaded().await {
                        stats.record_failure(WorkerFailureCategory::ModelNotLoaded);
                    } else {
                        let segment_duration_ms = item.end_ms.saturating_sub(item.start_ms);
                        let speaker_tag = item.source.internal_tag().to_string();
                        let close_reason_str = item.close_reason.map(|r| r.as_str().to_string());
                        let is_partial = item.kind == SegmentWorkKind::Partial;
                        let item_seq = item.sequence_id;
                        let item_seg_id = item.segment_id.clone();
                        let item_start_ms = item.start_ms;
                        let item_end_ms = item.end_ms;
                        let merge_target = item.merge_with_segment_id.clone();
                        let sample_rate = item.sample_rate;
                        let samples = item.samples;

                        match transcribe_samples_with_provider(
                            &engine_clone,
                            samples,
                            sample_rate,
                            &speaker_tag,
                            &app_clone,
                        )
                        .await
                        {
                            Ok((transcript, confidence_opt, _provider_partial, detected_lang)) => {
                                let latency_ms = processing_started.elapsed().as_millis() as u64;
                                if let Some(confidence) = confidence_opt {
                                    stats.confidence_total += confidence as f64;
                                    stats.confidence_count += 1;
                                }

                                let trimmed = transcript.trim().to_string();
                                info!(
                                    "STT kind={} segment={} source={} duration_ms={} latency_ms={} reason={:?}",
                                    if is_partial { "partial" } else { "final" },
                                    item_seg_id,
                                    speaker_tag,
                                    segment_duration_ms,
                                    latency_ms,
                                    close_reason_str
                                );

                                if should_emit_transcript(&trimmed) {
                                    if SPEECH_DETECTED_EMITTED
                                        .compare_exchange(
                                            false,
                                            true,
                                            Ordering::SeqCst,
                                            Ordering::SeqCst,
                                        )
                                        .is_ok()
                                        && app_clone
                                            .emit(
                                                "speech-detected",
                                                serde_json::json!({
                                                    "message": "Speech activity detected"
                                                }),
                                            )
                                            .is_err()
                                    {
                                        stats.record_failure(WorkerFailureCategory::SpeechDetectedEmit);
                                    }

                                    // If this short (<400ms) final segment merges with a previous final segment,
                                    // anchor it onto the previous segment ID and replace in place.
                                    let (
                                        effective_seg_id,
                                        effective_seq_id,
                                        effective_start_ms,
                                        effective_text,
                                        replaced,
                                    ) = if !is_partial {
                                        if let Some(ref prev_id) = merge_target {
                                            if let Ok(mut cache) = finalized_cache_clone.lock() {
                                                if let Some(prev) = cache.get_mut(prev_id) {
                                                    let merged_text = format!(
                                                        "{} {}",
                                                        prev.text.trim_end(),
                                                        trimmed.trim_start()
                                                    );
                                                    prev.text = merged_text.clone();
                                                    prev.speaker_tag = speaker_tag.clone();
                                                    prev.confidence = confidence_opt.unwrap_or(0.85);
                                                    (
                                                        prev_id.clone(),
                                                        prev.sequence_id,
                                                        prev.start_ms,
                                                        merged_text,
                                                        true,
                                                    )
                                                } else {
                                                    (
                                                        item_seg_id.clone(),
                                                        item_seq,
                                                        item_start_ms,
                                                        trimmed.clone(),
                                                        false,
                                                    )
                                                }
                                            } else {
                                                (
                                                    item_seg_id.clone(),
                                                    item_seq,
                                                    item_start_ms,
                                                    trimmed.clone(),
                                                    false,
                                                )
                                            }
                                        } else {
                                            (
                                                item_seg_id.clone(),
                                                item_seq,
                                                item_start_ms,
                                                trimmed.clone(),
                                                false,
                                            )
                                        }
                                    } else {
                                        (
                                            item_seg_id.clone(),
                                            item_seq,
                                            item_start_ms,
                                            trimmed.clone(),
                                            false,
                                        )
                                    };

                                    if !is_partial {
                                        SEQUENCE_COUNTER.fetch_max(effective_seq_id, Ordering::SeqCst);
                                        if let Ok(mut cache) = finalized_cache_clone.lock() {
                                            cache.insert(
                                                effective_seg_id.clone(),
                                                FinalizedSegmentCache {
                                                    text: effective_text.clone(),
                                                    start_ms: effective_start_ms,
                                                    sequence_id: effective_seq_id,
                                                    speaker_tag: speaker_tag.clone(),
                                                    confidence: confidence_opt.unwrap_or(0.85),
                                                },
                                            );
                                        }
                                    }

                                    let start_sec = effective_start_ms as f64 / 1000.0;
                                    let end_sec = item_end_ms as f64 / 1000.0;
                                    let update = TranscriptUpdate {
                                        text: effective_text,
                                        timestamp: format_recording_time(start_sec),
                                        source: speaker_tag.clone(),
                                        sequence_id: effective_seq_id,
                                        chunk_start_time: start_sec,
                                        is_partial,
                                        confidence: confidence_opt.unwrap_or(0.85),
                                        audio_start_time: start_sec,
                                        audio_end_time: end_sec,
                                        duration: (end_sec - start_sec).max(0.0),
                                        segment_id: Some(effective_seg_id),
                                        speaker_tag: Some(speaker_tag),
                                        start_ms: Some(effective_start_ms),
                                        end_ms: Some(item_end_ms),
                                        close_reason: close_reason_str,
                                        latency_ms: Some(latency_ms),
                                        replaced: if replaced { Some(true) } else { None },
                                    };

                                    let event_name = if is_partial {
                                        "segment-partial"
                                    } else {
                                        "segment-final"
                                    };
                                    let _ = app_clone.emit(event_name, &update);

                                    if app_clone.emit("transcript-update", &update).is_ok() {
                                        stats.emitted += 1;
                                    } else {
                                        stats.record_failure(WorkerFailureCategory::TranscriptUpdateEmit);
                                    }

                                    // Zero-overhead interpreter hook: runs ONLY when AI Interpreter session is active
                                    // Partials stream live original text into the active card; finals trigger incoming translation/TTS.
                                    if crate::interpreter::INTERPRETER_ACTIVE.load(Ordering::Relaxed) {
                                        let audio_source = crate::interpreter::types::AudioSource::from_worker_tag(&update.source);
                                        crate::interpreter::forward_transcript_hook(
                                            crate::interpreter::pipeline::InterpreterSegmentHook {
                                                segment_id: update.segment_id.clone().unwrap_or_default(),
                                                sequence_number: update.sequence_id,
                                                source: audio_source,
                                                stream_id: update.source.clone(),
                                                text: update.text.clone(),
                                                detected_language: detected_lang,
                                                start_ms: update.start_ms.unwrap_or(0),
                                                end_ms: update.end_ms.unwrap_or(0),
                                                is_partial,
                                                stt_latency_ms: latency_ms,
                                            },
                                        );
                                    }
                                } else {
                                    stats.empty += 1;
                                }
                            }
                            Err(TranscriptionError::AudioTooShort { .. }) => {
                                stats.too_short += 1;
                            }
                            Err(TranscriptionError::ModelNotLoaded) => {
                                stats.record_failure(WorkerFailureCategory::ModelNotLoaded);
                            }
                            Err(error @ TranscriptionError::EngineFailed(_)) => {
                                stats.record_failure(WorkerFailureCategory::EngineFailed);
                                warn!("Transcription engine failed: {}", error);
                                let _ =
                                    app_clone.emit("transcription-warning", error.to_string());
                            }
                            Err(error @ TranscriptionError::UnsupportedLanguage(_)) => {
                                stats.record_failure(WorkerFailureCategory::UnsupportedLanguage);
                                let _ =
                                    app_clone.emit("transcription-warning", error.to_string());
                            }
                        }
                    }

                    stats.total_processing_duration += processing_started.elapsed();
                    stats.completed += 1;
                    let completed = chunks_completed_clone.fetch_add(1, Ordering::SeqCst) + 1;
                    let progress_percentage = if queued > 0 {
                        (completed as f64 / queued as f64 * 100.0) as u32
                    } else {
                        100
                    };
                    let _ = app_clone.emit("transcription-progress", serde_json::json!({
                        "worker_id": worker_id,
                        "chunks_completed": completed,
                        "chunks_queued": queued,
                        "progress_percentage": progress_percentage,
                        "message": format!("Worker {} processing... ({}/{})", worker_id, completed, queued)
                    }));

                    if last_summary.elapsed() >= Duration::from_secs(60) {
                        emit_worker_log_snapshot(stats.snapshot_and_reset(), false);
                        last_summary = Instant::now();
                    }
                }

                emit_worker_log_snapshot(stats.snapshot_and_reset(), true);
            }));
        }

        let mut receiver = transcription_receiver;
        let mut work_seq_counter = 0u64;
        while let Some(item) = receiver.recv().await {
            if item.kind == SegmentWorkKind::Open {
                let open_event = SegmentOpenEvent {
                    segment_id: item.segment_id,
                    sequence_id: item.sequence_id,
                    start_ms: item.start_ms,
                    speaker_tag: item.source.internal_tag().to_string(),
                    display_time: format_recording_time(item.start_ms as f64 / 1000.0),
                };
                let _ = app.emit("segment-open", &open_event);
                continue;
            }

            work_seq_counter += 1;
            if item.kind == SegmentWorkKind::Final {
                if let Ok(mut set) = finalized_segment_ids.lock() {
                    set.insert(item.segment_id.clone());
                }
            } else if item.kind == SegmentWorkKind::Partial {
                if let Ok(mut map) = latest_partial_seq.lock() {
                    map.insert(item.segment_id.clone(), work_seq_counter);
                }
            }

            chunks_queued.fetch_add(1, Ordering::SeqCst);
            if work_sender
                .send(QueuedSegmentWork {
                    work_seq: work_seq_counter,
                    item,
                })
                .is_err()
            {
                error!("Failed to send transcription chunk to worker");
                break;
            }
        }
        drop(work_sender);

        let total_chunks_queued = chunks_queued.load(Ordering::SeqCst);
        let _ = app.emit("transcription-queue-complete", serde_json::json!({
            "total_chunks": total_chunks_queued,
            "message": format!("{} chunks queued for processing - waiting for completion", total_chunks_queued)
        }));

        for handle in worker_handles {
            if handle.await.is_err() {
                error!("Transcription worker panicked");
            }
        }

        const MAX_VERIFICATION_ATTEMPTS: u32 = 10;
        for _ in 0..MAX_VERIFICATION_ATTEMPTS {
            if chunks_queued.load(Ordering::SeqCst) == chunks_completed.load(Ordering::SeqCst) {
                break;
            }
            tokio::time::sleep(Duration::from_millis(100)).await;
        }

        let final_queued = chunks_queued.load(Ordering::SeqCst);
        let final_completed = chunks_completed.load(Ordering::SeqCst);
        if final_queued != final_completed {
            error!(
                "Transcription chunk loss detected queued={} completed={}",
                final_queued, final_completed
            );
            let _ = app.emit(
                "transcript-chunk-loss-detected",
                serde_json::json!({
                    "chunks_queued": final_queued,
                    "chunks_completed": final_completed,
                    "chunks_lost": final_queued - final_completed,
                    "message": "Some transcript chunks may have been lost during shutdown"
                }),
            );
        }

        info!(
            "Transcription worker task completed queued={} completed={}",
            final_queued, final_completed
        );
    })
}

/// Transcribe audio chunk using the appropriate provider (Whisper, Parakeet, or trait-based)
/// Returns: (text, confidence Option, is_partial, detected_language Option)
async fn transcribe_samples_with_provider<R: Runtime>(
    engine: &TranscriptionEngine,
    samples: Vec<f32>,
    sample_rate: u32,
    speaker_tag: &str,
    app: &AppHandle<R>,
) -> std::result::Result<(String, Option<f32>, bool, Option<String>), TranscriptionError> {
    let speech_samples = if sample_rate != 16000 {
        crate::audio::audio_processing::resample_audio(&samples, sample_rate, 16000)
    } else {
        samples
    };

    if speech_samples.is_empty() {
        return Err(TranscriptionError::AudioTooShort {
            samples: 0,
            minimum: 1600,
        });
    }

    let audio_source = crate::interpreter::types::AudioSource::from_worker_tag(speaker_tag);
    let interp_lang = crate::interpreter::stt_language_for_source(audio_source);

    match engine {
        TranscriptionEngine::Whisper(whisper_engine) => {
            let mut language = interp_lang.or_else(crate::get_language_preference_internal);
            // AI Interpreter must preserve original-language transcription, never Whisper translate-to-English
            if crate::interpreter::INTERPRETER_ACTIVE.load(Ordering::Relaxed)
                && language.as_deref() == Some("auto-translate")
            {
                language = Some("auto".to_string());
            }
            match whisper_engine
                .transcribe_audio_with_language(speech_samples, language)
                .await
            {
                Ok((text, confidence, is_partial, detected_lang)) => {
                    Ok((text.trim().to_string(), Some(confidence), is_partial, detected_lang))
                }
                Err(error) => {
                    let transcription_error = TranscriptionError::EngineFailed(error.to_string());
                    let _ = app.emit(
                        "transcription-error",
                        &serde_json::json!({
                            "error": transcription_error.to_string(),
                            "userMessage": format!("Transcription failed: {}", transcription_error),
                            "actionable": false,
                            "phase": "active"
                        }),
                    );
                    Err(transcription_error)
                }
            }
        }
        TranscriptionEngine::Parakeet(parakeet_engine) => {
            match parakeet_engine.transcribe_audio(speech_samples).await {
                Ok(text) => Ok((text.trim().to_string(), None, false, None)),
                Err(error) => {
                    let transcription_error = TranscriptionError::EngineFailed(error.to_string());
                    let _ = app.emit(
                        "transcription-error",
                        &serde_json::json!({
                            "error": transcription_error.to_string(),
                            "userMessage": format!("Transcription failed: {}", transcription_error),
                            "actionable": false,
                            "phase": "active"
                        }),
                    );
                    Err(transcription_error)
                }
            }
        }
        TranscriptionEngine::Provider(provider) => {
            let language = interp_lang.or_else(crate::get_language_preference_internal);
            match provider.transcribe(speech_samples, language).await {
                Ok(result) => Ok((
                    result.text.trim().to_string(),
                    result.confidence,
                    result.is_partial,
                    None,
                )),
                Err(error) => {
                    let _ = app.emit(
                        "transcription-error",
                        &serde_json::json!({
                            "error": error.to_string(),
                            "userMessage": format!("Transcription failed: {}", error),
                            "actionable": false,
                            "phase": "active"
                        }),
                    );
                    Err(error)
                }
            }
        }
    }
}

/// Format current timestamp (wall-clock time)
#[allow(dead_code)]
fn format_current_timestamp() -> String {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default();

    let hours = (now.as_secs() / 3600) % 24;
    let minutes = (now.as_secs() / 60) % 60;
    let seconds = now.as_secs() % 60;

    format!("{:02}:{:02}:{:02}", hours, minutes, seconds)
}

/// Format recording-relative time as [MM:SS]
fn format_recording_time(seconds: f64) -> String {
    let total_seconds = seconds.floor() as u64;
    let minutes = total_seconds / 60;
    let secs = total_seconds % 60;

    format!("[{:02}:{:02}]", minutes, secs)
    }

    #[cfg(test)]
    mod tests {
        use super::*;

        #[test]
        fn keeps_short_acknowledgements() {
            assert!(should_emit_transcript("Yes"));
            assert!(should_emit_transcript("ok"));
        }

        #[test]
        fn drops_empty_and_whitespace_only() {
            assert!(!should_emit_transcript(""));
            assert!(!should_emit_transcript("   "));
        }

        #[test]
        fn logging_worker_sampling_and_diagnostics_are_bounded() {
            for accepted_count in [1, 2, 3, 4, 5, 25, 50] {
                assert!(should_log_transcript_snippet(accepted_count));
            }
            for accepted_count in [6, 24, 26, 49] {
                assert!(!should_log_transcript_snippet(accepted_count));
            }

            let mut stats = WorkerLogStats::default();
            for category in [
                WorkerFailureCategory::ModelNotLoaded,
                WorkerFailureCategory::EngineFailed,
                WorkerFailureCategory::UnsupportedLanguage,
                WorkerFailureCategory::SpeechDetectedEmit,
                WorkerFailureCategory::TranscriptUpdateEmit,
            ] {
                stats.record_failure(category);
            }
            let snapshot = stats.snapshot_and_reset();
            assert_eq!(snapshot.failed, 5);
            assert_eq!(snapshot.model_not_loaded_failures, 1);
            assert_eq!(snapshot.engine_failures, 1);
            assert_eq!(snapshot.unsupported_language_failures, 1);
            assert_eq!(snapshot.speech_detected_emit_failures, 1);
            assert_eq!(snapshot.transcript_update_emit_failures, 1);
            assert_eq!(stats.failed, 0);
            assert_eq!(stats.model_not_loaded_failures, 0);
            assert_eq!(stats.engine_failures, 0);
            assert_eq!(stats.unsupported_language_failures, 0);
            assert_eq!(stats.speech_detected_emit_failures, 0);
            assert_eq!(stats.transcript_update_emit_failures, 0);
        }
    }
