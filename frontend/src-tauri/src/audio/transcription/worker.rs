// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

// audio/transcription/worker.rs
//
// Parallel transcription worker pool and chunk processing logic.

use super::engine::TranscriptionEngine;
use super::provider::TranscriptionError;
use crate::audio::segment_cutter::{SpeakerSource, SegmentWorkItem, SegmentWorkKind};
use log::{debug, error, info, warn};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Runtime};
use tokio::sync::Notify;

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
    dropped_partials: u64,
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
            "transcription worker final summary queued={} completed={} emitted={} dropped_partials={} empty={} too_short={} failed={} model_not_loaded_failures={} engine_failures={} unsupported_language_failures={} speech_detected_emit_failures={} transcript_update_emit_failures={} max_queue_depth={} processing_ms={} confidence_average={:.2} confidence_count={}",
            stats.queued,
            stats.completed,
            stats.emitted,
            stats.dropped_partials,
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
            "transcription worker summary queued={} completed={} emitted={} dropped_partials={} empty={} too_short={} failed={} model_not_loaded_failures={} engine_failures={} unsupported_language_failures={} speech_detected_emit_failures={} transcript_update_emit_failures={} max_queue_depth={} processing_ms={} confidence_average={:.2} confidence_count={}",
            stats.queued,
            stats.completed,
            stats.emitted,
            stats.dropped_partials,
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
            "transcription worker summary queued={} completed={} emitted={} dropped_partials={} empty={} too_short={} failed={} model_not_loaded_failures={} engine_failures={} unsupported_language_failures={} speech_detected_emit_failures={} transcript_update_emit_failures={} max_queue_depth={} processing_ms={} confidence_average={:.2} confidence_count={}",
            stats.queued,
            stats.completed,
            stats.emitted,
            stats.dropped_partials,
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
    #[serde(default)]
    pub revision: u64,
    pub start_ms: u64,
    #[serde(default)]
    pub source: String,
    pub speaker_tag: String,
    pub display_time: String,
}

#[derive(Debug, Clone)]
struct FinalizedSegmentCache {
    raw_text: String,
    text: String,
    start_ms: u64,
    sequence_id: u64,
    revision: u64,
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
    #[serde(default)]
    pub revision: u64,
    pub chunk_start_time: f64, // Legacy field, kept for compatibility
    pub is_partial: bool,
    pub confidence: f32,
    // Recording-relative timestamps for playback sync
    pub audio_start_time: f64, // Seconds from recording start (e.g., 125.3)
    pub audio_end_time: f64,   // Seconds from recording start (e.g., 128.6)
    pub duration: f64,         // Segment duration in seconds (e.g., 3.3)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub segment_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub speaker_tag: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start_ms: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub end_ms: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub close_reason: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub latency_ms: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub replaced: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub merged_from_segment_id: Option<String>,
}

struct QueuedSegmentWork {
    work_seq: u64,
    item: SegmentWorkItem,
}

/// Normalize whitespace and stabilize shared prefix words against the previous partial
/// so only the trailing words evolve and the rendered draft line does not flicker.
pub(crate) fn stabilize_partial_text(previous: Option<&str>, candidate: &str) -> String {
    let cand_tokens: Vec<&str> = candidate.split_whitespace().collect();
    if cand_tokens.is_empty() {
        return String::new();
    }
    let Some(prev_str) = previous else {
        return cand_tokens.join(" ");
    };
    let prev_tokens: Vec<&str> = prev_str.split_whitespace().collect();
    if prev_tokens.is_empty() {
        return cand_tokens.join(" ");
    }

    let norm_tok = |tok: &str| -> String {
        tok.trim_matches(|c: char| !c.is_alphanumeric() && c != '\'')
            .to_lowercase()
    };

    // Case 1: Longest common prefix from token 0 -> preserve exact previous tokens.
    let mut prefix_len = 0usize;
    while prefix_len < prev_tokens.len() && prefix_len < cand_tokens.len() {
        if norm_tok(prev_tokens[prefix_len]) == norm_tok(cand_tokens[prefix_len]) {
            prefix_len += 1;
        } else {
            break;
        }
    }
    if prefix_len > 0 {
        let mut out: Vec<&str> = Vec::with_capacity(prefix_len + (cand_tokens.len() - prefix_len));
        out.extend_from_slice(&prev_tokens[..prefix_len]);
        out.extend_from_slice(&cand_tokens[prefix_len..]);
        return out.join(" ");
    }

    // Case 2: Trailing window shift (>= 2 matching boundary words) -> keep leading stable prefix + new tail.
    let max_overlap = prev_tokens.len().min(cand_tokens.len());
    for overlap in (2..=max_overlap).rev() {
        let prev_start = prev_tokens.len() - overlap;
        let matches = (0..overlap)
            .all(|k| norm_tok(prev_tokens[prev_start + k]) == norm_tok(cand_tokens[k]));
        if matches {
            let mut out: Vec<&str> = Vec::with_capacity(prev_tokens.len() + cand_tokens.len());
            out.extend_from_slice(&prev_tokens);
            out.extend_from_slice(&cand_tokens[overlap..]);
            return out.join(" ");
        }
    }

    cand_tokens.join(" ")
}

/// Remove duplicated leading words caused by 300ms MaxLength overlap carry-over.
pub(crate) fn dedupe_leading_overlap(previous_final: &str, current_final: &str) -> String {
    let prev_tokens: Vec<&str> = previous_final.split_whitespace().collect();
    let curr_tokens: Vec<&str> = current_final.split_whitespace().collect();
    if prev_tokens.is_empty() || curr_tokens.is_empty() {
        return curr_tokens.join(" ");
    }

    let norm_tok = |tok: &str| -> String {
        tok.trim_matches(|c: char| !c.is_alphanumeric() && c != '\'')
            .to_lowercase()
    };

    let max_k = 8.min(prev_tokens.len()).min(curr_tokens.len());
    for k in (1..=max_k).rev() {
        let prev_slice = &prev_tokens[prev_tokens.len() - k..];
        let curr_slice = &curr_tokens[..k];
        let all_match = prev_slice
            .iter()
            .zip(curr_slice.iter())
            .all(|(p, c)| {
                let pn = norm_tok(p);
                !pn.is_empty() && pn == norm_tok(c)
            });
        if all_match {
            if k == 1 && norm_tok(curr_slice[0]).chars().count() < 3 {
                continue;
            }
            if k < curr_tokens.len() {
                return curr_tokens[k..].join(" ");
            } else {
                // Entire continuation was strictly redundant overlap.
                return String::new();
            }
        }
    }

    curr_tokens.join(" ")
}

/// Apply light rule-based final formatting: spacing normalization, standalone "i" -> "I",
/// sentence capitalization, and trailing period without rewriting any model words.
pub(crate) fn format_final_transcript(raw: &str) -> String {
    let words: Vec<&str> = raw.split_whitespace().collect();
    if words.is_empty() {
        return String::new();
    }

    // Step 1: Collapse internal spacing and detach space-before-punctuation errors.
    let mut normalized = String::with_capacity(raw.len() + 2);
    for word in words {
        let is_punct_only = matches!(word, "." | "," | "!" | "?" | ";" | ":" | "...");
        if is_punct_only {
            normalized.push_str(word);
        } else {
            if !normalized.is_empty() {
                normalized.push(' ');
            }
            normalized.push_str(word);
        }
    }
    for (bad, good) in [(" ,", ","), (" .", "."), (" !", "!"), (" ?", "?"), (" ;", ";"), (" :", ":")] {
        normalized = normalized.replace(bad, good);
    }

    // Step 2: Fix standalone lowercase "i" and common contractions ("i'm", "i've", "i'll", "i'd").
    let mut fixed_i_words: Vec<String> = Vec::new();
    for tok in normalized.split(' ') {
        let mut chars = tok.chars();
        let replaced = match chars.next() {
            Some('i') => {
                let rest: String = chars.collect();
                if rest.is_empty()
                    || matches!(rest.as_str(), "." | "," | "!" | "?" | ";" | ":")
                    || rest.starts_with('\'')
                    || rest.starts_with('’')
                {
                    format!("I{}", rest)
                } else {
                    tok.to_string()
                }
            }
            _ => tok.to_string(),
        };
        fixed_i_words.push(replaced);
    }
    let joined = fixed_i_words.join(" ");

    // Step 3: Sentence capitalization (start of string and after . / ! / ? + whitespace).
    let mut out = String::with_capacity(joined.len() + 1);
    let mut cap_next = true;
    for ch in joined.chars() {
        if cap_next && ch.is_alphabetic() {
            for upper in ch.to_uppercase() {
                out.push(upper);
            }
            cap_next = false;
        } else {
            out.push(ch);
            if matches!(ch, '.' | '!' | '?') {
                cap_next = true;
            } else if !ch.is_whitespace() && !matches!(ch, '"' | '\'' | '(' | '[') {
                cap_next = false;
            }
        }
    }

    // Step 4: Append trailing period if missing terminal punctuation.
    let trimmed_end = out.trim_end();
    if let Some(last) = trimmed_end.chars().last() {
        if !matches!(last, '.' | '!' | '?' | '…') {
            return format!("{}.", trimmed_end);
        }
    }
    trimmed_end.to_string()
}

/// Optimized bounded transcription task ensuring zero Final chunk loss.
pub fn start_transcription_task<R: Runtime>(
    app: AppHandle<R>,
    transcription_receiver: tokio::sync::mpsc::Receiver<SegmentWorkItem>,
    transcript_persistence: crate::audio::recording_saver::TranscriptPersistenceHandle,
) -> tokio::task::JoinHandle<()> {
    tokio::spawn(async move {
        info!("Starting transcription worker task");

        let transcription_engine = match super::engine::get_or_init_transcription_engine(&app).await
        {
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

        run_transcription_worker_with_persistence(
            app,
            transcription_receiver,
            transcription_engine,
            Some(transcript_persistence),
        )
        .await;
    })
}

#[cfg(test)]
async fn run_transcription_worker<R: Runtime>(
    app: AppHandle<R>,
    transcription_receiver: tokio::sync::mpsc::Receiver<SegmentWorkItem>,
    transcription_engine: TranscriptionEngine,
) {
    run_transcription_worker_with_persistence(
        app,
        transcription_receiver,
        transcription_engine,
        None,
    )
    .await;
}

async fn run_transcription_worker_with_persistence<R: Runtime>(
    app: AppHandle<R>,
    transcription_receiver: tokio::sync::mpsc::Receiver<SegmentWorkItem>,
    transcription_engine: TranscriptionEngine,
    transcript_persistence: Option<crate::audio::recording_saver::TranscriptPersistenceHandle>,
) {
    const BOUNDED_FINAL_QUEUE_CAPACITY: usize = 64;

    let (final_tx, mut final_rx) =
        tokio::sync::mpsc::channel::<QueuedSegmentWork>(BOUNDED_FINAL_QUEUE_CAPACITY);
    let pending_partials = Arc::new(Mutex::new(HashMap::<String, QueuedSegmentWork>::new()));
    let final_pending_count = Arc::new(AtomicU64::new(0));
    let partial_in_flight = Arc::new(AtomicBool::new(false));
    let intake_done = Arc::new(AtomicBool::new(false));
    let work_notify = Arc::new(Notify::new());

    let chunks_queued = Arc::new(AtomicU64::new(0));
    let chunks_completed = Arc::new(AtomicU64::new(0));
    let dropped_partials_count = Arc::new(AtomicU64::new(0));
    let finalized_segment_ids = Arc::new(Mutex::new(HashSet::<String>::new()));
    let finalized_cache = Arc::new(Mutex::new(HashMap::<String, FinalizedSegmentCache>::new()));

    let worker_handle = {
        let engine_clone = match &transcription_engine {
            TranscriptionEngine::Whisper(e) => TranscriptionEngine::Whisper(e.clone()),
            TranscriptionEngine::Parakeet(e) => TranscriptionEngine::Parakeet(e.clone()),
            TranscriptionEngine::Provider(p) => TranscriptionEngine::Provider(p.clone()),
        };
        let app_clone = app.clone();
        let pending_partials_clone = pending_partials.clone();
        let final_pending_clone = final_pending_count.clone();
        let partial_in_flight_clone = partial_in_flight.clone();
        let intake_done_clone = intake_done.clone();
        let work_notify_clone = work_notify.clone();
        let chunks_completed_clone = chunks_completed.clone();
        let chunks_queued_clone = chunks_queued.clone();
        let dropped_partials_clone = dropped_partials_count.clone();
        let finalized_ids_clone = finalized_segment_ids.clone();
        let finalized_cache_clone = finalized_cache.clone();
        let transcript_persistence_clone = transcript_persistence.clone();

        tokio::spawn(async move {
            let mut stats = WorkerLogStats::default();
            let mut last_summary = Instant::now();
            let mut partial_text_cache = HashMap::<String, String>::new();
            let mut prev_final_raw_by_source = HashMap::<SpeakerSource, String>::new();
            let mut last_rev_by_seg = HashMap::<String, u64>::new();

            loop {
                let notified = work_notify_clone.notified();
                tokio::pin!(notified);

                let next_work: Option<QueuedSegmentWork> = if let Ok(queued_work) = final_rx.try_recv() {
                    final_pending_clone.fetch_sub(1, Ordering::SeqCst);
                    Some(queued_work)
                } else if final_pending_clone.load(Ordering::Acquire) == 0 {
                    pending_partials_clone
                        .lock()
                        .ok()
                        .and_then(|mut map| {
                            let finalized_set = finalized_ids_clone.lock().ok();
                            let stale_keys: Vec<String> = map
                                .keys()
                                .filter(|seg_id| {
                                    finalized_set
                                        .as_ref()
                                        .map(|s| s.contains(*seg_id))
                                        .unwrap_or(false)
                                })
                                .cloned()
                                .collect();
                            for stale in stale_keys {
                                if map.remove(&stale).is_some() {
                                    dropped_partials_clone.fetch_add(1, Ordering::Relaxed);
                                    chunks_completed_clone.fetch_add(1, Ordering::SeqCst);
                                }
                            }
                            let newest_key = map
                                .iter()
                                .max_by_key(|(_, work)| work.work_seq)
                                .map(|(k, _)| k.clone());
                            newest_key.and_then(|k| map.remove(&k))
                        })
                } else {
                    None
                };

                let Some(queued_work) = next_work else {
                    if intake_done_clone.load(Ordering::Acquire) {
                        if !final_rx.is_empty() {
                            continue;
                        }
                        let partials_empty = pending_partials_clone
                            .lock()
                            .map(|m| m.is_empty())
                            .unwrap_or(true);
                        if partials_empty {
                            break;
                        }
                    }
                    notified.await;
                    continue;
                };

                let item = queued_work.item;
                let _ = queued_work.work_seq;
                stats.queued += 1;
                let queued = chunks_queued_clone.load(Ordering::SeqCst);
                let completed_before = chunks_completed_clone.load(Ordering::SeqCst);
                stats.max_queue_depth = stats
                    .max_queue_depth
                    .max(queued.saturating_sub(completed_before));

                let is_partial = item.kind == SegmentWorkKind::Partial;
                if is_partial {
                    let is_finalized = finalized_ids_clone
                        .lock()
                        .map(|s| s.contains(&item.segment_id))
                        .unwrap_or(false);
                    if is_finalized {
                        stats.empty += 1;
                        dropped_partials_clone.fetch_add(1, Ordering::Relaxed);
                        chunks_completed_clone.fetch_add(1, Ordering::SeqCst);
                        continue;
                    }
                    partial_in_flight_clone.store(true, Ordering::Release);
                }

                let processing_started = Instant::now();

                if !engine_clone.is_model_loaded().await {
                    stats.record_failure(WorkerFailureCategory::ModelNotLoaded);
                } else {
                    let segment_duration_ms = item.end_ms.saturating_sub(item.start_ms);
                    let speaker_tag = item.source.internal_tag().to_string();
                    let close_reason_str = item.close_reason.map(|r| r.as_str().to_string());
                    let item_seq = item.sequence_id;
                    let item_revision = item.revision;
                    let item_seg_id = item.segment_id.clone();
                    let item_source = item.source;
                    let item_start_ms = item.start_ms;
                    let item_end_ms = item.end_ms;
                    let overlap_carried = item.overlap_carried;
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
                                "STT kind={} segment={} rev={} source={} duration_ms={} latency_ms={} reason={:?}",
                                if is_partial { "partial" } else { "final" },
                                item_seg_id,
                                item_revision,
                                speaker_tag,
                                segment_duration_ms,
                                latency_ms,
                                close_reason_str
                            );

                            let processed_text = if is_partial {
                                let stabilized = stabilize_partial_text(
                                    partial_text_cache.get(&item_seg_id).map(String::as_str),
                                    &trimmed,
                                );
                                if should_emit_transcript(&stabilized) {
                                    partial_text_cache.insert(item_seg_id.clone(), stabilized.clone());
                                }
                                stabilized
                            } else {
                                partial_text_cache.remove(&item_seg_id);
                                if overlap_carried {
                                    if let Some(prev_raw) = prev_final_raw_by_source.get(&item_source) {
                                        dedupe_leading_overlap(prev_raw, &trimmed)
                                    } else {
                                        trimmed.clone()
                                    }
                                } else {
                                    trimmed.clone()
                                }
                            };

                            if should_emit_transcript(&processed_text) {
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

                                let (
                                    effective_seg_id,
                                    effective_seq_id,
                                    effective_rev,
                                    effective_start_ms,
                                    effective_text,
                                    replaced,
                                    merged_from,
                                ) = if !is_partial {
                                    if let Some(ref prev_id) = merge_target {
                                        if let Ok(mut cache) = finalized_cache_clone.lock() {
                                            if let Some(prev) = cache.get_mut(prev_id) {
                                                let merged_raw = format!(
                                                    "{} {}",
                                                    prev.raw_text.trim_end(),
                                                    processed_text.trim_start()
                                                );
                                                let formatted = format_final_transcript(&merged_raw);
                                                let prev_rev = prev.revision.max(
                                                    last_rev_by_seg.get(prev_id).copied().unwrap_or(0),
                                                );
                                                let next_rev = prev_rev.saturating_add(1);
                                                prev.raw_text = merged_raw.clone();
                                                prev.text = formatted.clone();
                                                prev.revision = next_rev;
                                                prev.speaker_tag = speaker_tag.clone();
                                                prev.confidence = confidence_opt.unwrap_or(0.85);
                                                prev_final_raw_by_source.insert(item_source, merged_raw);
                                                (
                                                    prev_id.clone(),
                                                    prev.sequence_id,
                                                    next_rev,
                                                    prev.start_ms,
                                                    formatted,
                                                    true,
                                                    Some(item_seg_id.clone()),
                                                )
                                            } else {
                                                let formatted = format_final_transcript(&processed_text);
                                                let prev_rev = last_rev_by_seg
                                                    .get(&item_seg_id)
                                                    .copied()
                                                    .unwrap_or(0);
                                                let next_rev = item_revision.max(prev_rev.saturating_add(1)).max(1);
                                                prev_final_raw_by_source
                                                    .insert(item_source, processed_text.clone());
                                                (
                                                    item_seg_id.clone(),
                                                    item_seq,
                                                    next_rev,
                                                    item_start_ms,
                                                    formatted,
                                                    false,
                                                    None,
                                                )
                                            }
                                        } else {
                                            let formatted = format_final_transcript(&processed_text);
                                            let prev_rev = last_rev_by_seg
                                                .get(&item_seg_id)
                                                .copied()
                                                .unwrap_or(0);
                                            let next_rev = item_revision.max(prev_rev.saturating_add(1)).max(1);
                                            prev_final_raw_by_source
                                                .insert(item_source, processed_text.clone());
                                            (
                                                item_seg_id.clone(),
                                                item_seq,
                                                next_rev,
                                                item_start_ms,
                                                formatted,
                                                false,
                                                None,
                                            )
                                        }
                                    } else {
                                        let formatted = format_final_transcript(&processed_text);
                                        let prev_rev = last_rev_by_seg
                                            .get(&item_seg_id)
                                            .copied()
                                            .unwrap_or(0);
                                        let next_rev = item_revision.max(prev_rev.saturating_add(1)).max(1);
                                        prev_final_raw_by_source
                                            .insert(item_source, processed_text.clone());
                                        (
                                            item_seg_id.clone(),
                                            item_seq,
                                            next_rev,
                                            item_start_ms,
                                            formatted,
                                            false,
                                            None,
                                        )
                                    }
                                } else {
                                    let prev_rev = last_rev_by_seg
                                        .get(&item_seg_id)
                                        .copied()
                                        .unwrap_or(0);
                                    let next_rev = item_revision.max(prev_rev.saturating_add(1)).max(1);
                                    (
                                        item_seg_id.clone(),
                                        item_seq,
                                        next_rev,
                                        item_start_ms,
                                        processed_text.clone(),
                                        false,
                                        None,
                                    )
                                };

                                last_rev_by_seg.insert(effective_seg_id.clone(), effective_rev);

                                if !is_partial {
                                    SEQUENCE_COUNTER.fetch_max(effective_seq_id, Ordering::SeqCst);
                                    if let Ok(mut cache) = finalized_cache_clone.lock() {
                                        cache
                                            .entry(effective_seg_id.clone())
                                            .and_modify(|e| {
                                                e.text = effective_text.clone();
                                                e.revision = effective_rev;
                                                e.speaker_tag = speaker_tag.clone();
                                                e.confidence = confidence_opt.unwrap_or(0.85);
                                            })
                                            .or_insert_with(|| FinalizedSegmentCache {
                                                raw_text: processed_text.clone(),
                                                text: effective_text.clone(),
                                                start_ms: effective_start_ms,
                                                sequence_id: effective_seq_id,
                                                revision: effective_rev,
                                                speaker_tag: speaker_tag.clone(),
                                                confidence: confidence_opt.unwrap_or(0.85),
                                            });
                                    }
                                }

                                let start_sec = effective_start_ms as f64 / 1000.0;
                                let end_sec = item_end_ms as f64 / 1000.0;
                                let update = TranscriptUpdate {
                                    text: effective_text,
                                    timestamp: format_recording_time(start_sec),
                                    source: speaker_tag.clone(),
                                    sequence_id: effective_seq_id,
                                    revision: effective_rev,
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
                                    merged_from_segment_id: merged_from,
                                };

                                let event_name = if is_partial {
                                    "segment-partial"
                                } else {
                                    "segment-final"
                                };
                                if !is_partial {
                                    let saved_segment = crate::audio::recording_saver::TranscriptSegment {
                                        id: update
                                            .segment_id
                                            .clone()
                                            .unwrap_or_else(|| format!("seg_{}", update.sequence_id)),
                                        text: update.text.clone(),
                                        audio_start_time: update.audio_start_time,
                                        audio_end_time: update.audio_end_time,
                                        duration: update.duration,
                                        display_time: update.timestamp.clone(),
                                        confidence: update.confidence,
                                        sequence_id: update.sequence_id,
                                    };
                                    if let Some(persistence) = &transcript_persistence_clone {
                                        persistence.add_transcript_segment(saved_segment);
                                    }
                                }
                                let _ = app_clone.emit(event_name, &update);

                                if app_clone.emit("transcript-update", &update).is_ok() {
                                    stats.emitted += 1;
                                } else {
                                    stats.record_failure(WorkerFailureCategory::TranscriptUpdateEmit);
                                }

                                // Zero-overhead interpreter hook: runs ONLY when AI Interpreter session is active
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

                if is_partial {
                    partial_in_flight_clone.store(false, Ordering::Release);
                }

                stats.total_processing_duration += processing_started.elapsed();
                stats.completed += 1;
                stats.dropped_partials = dropped_partials_clone.swap(0, Ordering::Relaxed);
                let completed = chunks_completed_clone.fetch_add(1, Ordering::SeqCst) + 1;
                let progress_percentage = if queued > 0 {
                    (completed as f64 / queued as f64 * 100.0) as u32
                } else {
                    100
                };
                let _ = app_clone.emit("transcription-progress", serde_json::json!({
                    "worker_id": 0usize,
                    "chunks_completed": completed,
                    "chunks_queued": queued,
                    "progress_percentage": progress_percentage,
                    "message": format!("Worker 0 processing... ({}/{})", completed, queued)
                }));

                if last_summary.elapsed() >= Duration::from_secs(60) {
                    emit_worker_log_snapshot(stats.snapshot_and_reset(), false);
                    last_summary = Instant::now();
                }
            }

            stats.dropped_partials += dropped_partials_clone.swap(0, Ordering::Relaxed);
            emit_worker_log_snapshot(stats.snapshot_and_reset(), true);
        })
    };

    let mut receiver = transcription_receiver;
    let mut work_seq_counter = 0u64;
    while let Some(item) = receiver.recv().await {
        if item.kind == SegmentWorkKind::Open {
            let tag = item.source.internal_tag().to_string();
            let open_event = SegmentOpenEvent {
                segment_id: item.segment_id,
                sequence_id: item.sequence_id,
                revision: item.revision,
                start_ms: item.start_ms,
                source: tag.clone(),
                speaker_tag: tag,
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
            if let Ok(mut map) = pending_partials.lock() {
                if map.remove(&item.segment_id).is_some() {
                    let dropped = dropped_partials_count.fetch_add(1, Ordering::Relaxed) + 1;
                    chunks_completed.fetch_add(1, Ordering::SeqCst);
                    debug!(
                        "Dropped superseded partial segment={} reason=final_arrived dropped_partials={}",
                        item.segment_id, dropped
                    );
                }
            }
            chunks_queued.fetch_add(1, Ordering::SeqCst);
            final_pending_count.fetch_add(1, Ordering::SeqCst);
            if final_tx
                .send(QueuedSegmentWork {
                    work_seq: work_seq_counter,
                    item,
                })
                .await
                .is_err()
            {
                final_pending_count.fetch_sub(1, Ordering::SeqCst);
                error!("Failed to send Final transcription chunk to bounded worker queue");
                break;
            }
            work_notify.notify_one();
        } else if item.kind == SegmentWorkKind::Partial {
            let already_finalized = finalized_segment_ids
                .lock()
                .map(|s| s.contains(&item.segment_id))
                .unwrap_or(false);
            let worker_busy = partial_in_flight.load(Ordering::Acquire)
                || final_pending_count.load(Ordering::Acquire) > 0;
            if already_finalized || worker_busy {
                let dropped = dropped_partials_count.fetch_add(1, Ordering::Relaxed) + 1;
                debug!(
                    "Dropped partial segment={} reason={} dropped_partials={}",
                    item.segment_id,
                    if already_finalized { "already_finalized" } else { "stt_backpressure" },
                    dropped
                );
                continue;
            }
            let mut scheduled_new = false;
            if let Ok(mut map) = pending_partials.lock() {
                let prev_present = map
                    .insert(
                        item.segment_id.clone(),
                        QueuedSegmentWork {
                            work_seq: work_seq_counter,
                            item,
                        },
                    )
                    .is_some();
                if prev_present {
                    let dropped = dropped_partials_count.fetch_add(1, Ordering::Relaxed) + 1;
                    debug!(
                        "Replaced queued partial with newer revision dropped_partials={}",
                        dropped
                    );
                } else {
                    chunks_queued.fetch_add(1, Ordering::SeqCst);
                    scheduled_new = true;
                }
            }
            if scheduled_new {
                work_notify.notify_one();
            }
        }
    }

    intake_done.store(true, Ordering::Release);
    drop(final_tx);
    work_notify.notify_one();

    let total_chunks_queued = chunks_queued.load(Ordering::SeqCst);
    let _ = app.emit("transcription-queue-complete", serde_json::json!({
        "total_chunks": total_chunks_queued,
        "dropped_partials": dropped_partials_count.load(Ordering::Relaxed),
        "message": format!("{} chunks queued for processing - waiting for completion", total_chunks_queued)
    }));

    if worker_handle.await.is_err() {
        error!("Transcription worker panicked");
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
        "Transcription worker task completed queued={} completed={} dropped_partials={}",
        final_queued,
        final_completed,
        dropped_partials_count.load(Ordering::Relaxed)
    );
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

    if speech_samples.len() < 1600 {
        return Err(TranscriptionError::AudioTooShort {
            samples: speech_samples.len(),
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
                Ok((text, confidence, is_partial, detected_lang)) => Ok((
                    text.trim().to_string(),
                    Some(confidence),
                    is_partial,
                    detected_lang,
                )),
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
    use crate::audio::segment_cutter::{CloseReason, SpeakerSource};
    use crate::audio::transcription::provider::{
        TranscriptResult, TranscriptionError, TranscriptionProvider,
    };
    use async_trait::async_trait;
    use std::collections::VecDeque;
    use tauri::Listener;

    static WORKER_TEST_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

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

    struct ScriptedProvider {
        loaded: bool,
        answers: Mutex<VecDeque<Result<TranscriptResult, TranscriptionError>>>,
        input_lengths: Mutex<Vec<usize>>,
    }

    #[async_trait]
    impl TranscriptionProvider for ScriptedProvider {
        async fn transcribe(
            &self,
            audio: Vec<f32>,
            _language: Option<String>,
        ) -> Result<TranscriptResult, TranscriptionError> {
            self.input_lengths.lock().unwrap().push(audio.len());
            self.answers.lock().unwrap().pop_front().unwrap()
        }

        async fn is_model_loaded(&self) -> bool {
            self.loaded
        }

        async fn get_current_model(&self) -> Option<String> {
            Some("scripted-provider".to_string())
        }

        fn provider_name(&self) -> &'static str {
            "scripted-provider"
        }
    }

    fn answer(text: &str, confidence: Option<f32>, is_partial: bool) -> TranscriptResult {
        TranscriptResult {
            text: text.to_string(),
            confidence,
            is_partial,
        }
    }

    fn work_item(
        kind: SegmentWorkKind,
        segment_id: &str,
        sequence_id: u64,
        start_ms: u64,
        end_ms: u64,
        sample_rate: u32,
        samples: usize,
        merge_with_segment_id: Option<&str>,
    ) -> SegmentWorkItem {
        SegmentWorkItem {
            kind,
            segment_id: segment_id.to_string(),
            sequence_id,
            revision: if kind == SegmentWorkKind::Open { 0 } else { 1 },
            start_ms,
            end_ms,
            source: SpeakerSource::You,
            samples: vec![0.125; samples],
            sample_rate,
            close_reason: (kind == SegmentWorkKind::Final).then_some(CloseReason::Silence),
            merge_with_segment_id: merge_with_segment_id.map(str::to_string),
            core_speech_ms: end_ms.saturating_sub(start_ms) as u32,
            overlap_carried: false,
        }
    }

    #[tokio::test]
    async fn queue_worker_emits_open_updates_merges_tails_and_reports_failures() {
        let _guard = WORKER_TEST_LOCK.lock().await;
        let previous_speech = SPEECH_DETECTED_EMITTED.swap(false, Ordering::SeqCst);
        let previous_interpreter =
            crate::interpreter::INTERPRETER_ACTIVE.swap(false, Ordering::SeqCst);
        struct RestoreGlobals(bool, bool);
        impl Drop for RestoreGlobals {
            fn drop(&mut self) {
                SPEECH_DETECTED_EMITTED.store(self.0, Ordering::SeqCst);
                crate::interpreter::INTERPRETER_ACTIVE.store(self.1, Ordering::SeqCst);
            }
        }
        let _restore = RestoreGlobals(previous_speech, previous_interpreter);

        let app = tauri::test::mock_app();
        let events = Arc::new(Mutex::new(Vec::<(String, serde_json::Value)>::new()));
        for name in [
            "segment-open",
            "segment-final",
            "segment-partial",
            "transcript-update",
            "speech-detected",
            "transcription-warning",
            "transcription-progress",
            "transcription-queue-complete",
            "transcript-chunk-loss-detected",
        ] {
            let sink = Arc::clone(&events);
            let event_name = name.to_string();
            app.handle().listen(name, move |event| {
                let payload = serde_json::from_str(event.payload())
                    .unwrap_or_else(|_| serde_json::Value::String(event.payload().into()));
                sink.lock().unwrap().push((event_name.clone(), payload));
            });
        }

        let provider = Arc::new(ScriptedProvider {
            loaded: true,
            answers: Mutex::new(VecDeque::from([
                Ok(answer("  Launch reviewed  ", Some(0.93), false)),
                Ok(answer(" Friday.", Some(0.81), false)),
                Err(TranscriptionError::EngineFailed("offline provider".into())),
                Err(TranscriptionError::UnsupportedLanguage("xx".into())),
            ])),
            input_lengths: Mutex::new(Vec::new()),
        });
        let (sender, receiver) = tokio::sync::mpsc::channel(32);
        sender
            .send(work_item(
                SegmentWorkKind::Open,
                "segment-open",
                1,
                1_000,
                1_000,
                16_000,
                0,
                None,
            ))
            .await
            .unwrap();
        sender
            .send(work_item(
                SegmentWorkKind::Final,
                "segment-1",
                2,
                1_000,
                1_500,
                48_000,
                6_000,
                None,
            ))
            .await
            .unwrap();
        sender
            .send(work_item(
                SegmentWorkKind::Final,
                "segment-tail",
                3,
                1_500,
                1_800,
                16_000,
                1_600,
                Some("segment-1"),
            ))
            .await
            .unwrap();
        sender
            .send(work_item(
                SegmentWorkKind::Final,
                "segment-short",
                5,
                2_500,
                2_550,
                16_000,
                800,
                None,
            ))
            .await
            .unwrap();
        sender
            .send(work_item(
                SegmentWorkKind::Final,
                "segment-error",
                6,
                3_000,
                3_500,
                16_000,
                1_600,
                None,
            ))
            .await
            .unwrap();
        sender
            .send(work_item(
                SegmentWorkKind::Final,
                "segment-language",
                7,
                3_500,
                4_000,
                16_000,
                1_600,
                None,
            ))
            .await
            .unwrap();
        drop(sender);

        let recording_saver = crate::audio::recording_saver::RecordingSaver::new();
        let transcript_persistence = recording_saver.transcript_persistence_handle();
        run_transcription_worker_with_persistence(
            app.handle().clone(),
            receiver,
            TranscriptionEngine::Provider(provider.clone()),
            Some(transcript_persistence),
        )
        .await;

        let events = events.lock().unwrap();
        let values = |name: &str| {
            events
                .iter()
                .filter(|(event, _)| event == name)
                .map(|(_, value)| value.clone())
                .collect::<Vec<_>>()
        };
        assert_eq!(values("segment-open").len(), 1);
        let updates = values("transcript-update");
        assert_eq!(updates.len(), 2);
        assert_eq!(updates[0]["text"], "Launch reviewed.");
        assert_eq!(updates[0]["timestamp"], "[00:01]");
        assert_eq!(updates[0]["confidence"], 0.93);
        assert_eq!(updates[0]["revision"], 1);
        assert_eq!(
            updates[1]["text"], "Launch reviewed Friday.",
            "updates: {updates:#?}"
        );
        assert_eq!(updates[1]["segment_id"], "segment-1");
        assert_eq!(updates[1]["sequence_id"], 2);
        assert_eq!(updates[1]["revision"], 2);
        assert_eq!(updates[1]["replaced"], true);
        assert_eq!(updates[1]["merged_from_segment_id"], "segment-tail");
        let saved_segments = recording_saver.get_transcript_segments();
        assert_eq!(saved_segments.len(), 1);
        assert_eq!(saved_segments[0].id, "segment-1");
        assert_eq!(saved_segments[0].text, "Launch reviewed Friday.");
        assert_eq!(values("segment-final").len(), 2);
        assert!(values("segment-partial").is_empty());
        assert_eq!(values("speech-detected").len(), 1);
        assert_eq!(values("transcription-warning").len(), 2);
        assert_eq!(values("transcription-progress").len(), 5);
        assert!(values("transcript-chunk-loss-detected").is_empty());
        assert_eq!(values("transcription-queue-complete")[0]["total_chunks"], 5);
        assert_eq!(
            *provider.input_lengths.lock().unwrap(),
            [2_000, 1_600, 1_600, 1_600],
            "resampling must preserve the complete source duration instead of dropping the filter delay"
        );
        assert!(provider.answers.lock().unwrap().is_empty());
    }

    #[tokio::test]
    async fn queue_worker_emits_partial_text_as_a_timestamped_live_preview() {
        let _guard = WORKER_TEST_LOCK.lock().await;
        let previous_speech = SPEECH_DETECTED_EMITTED.swap(false, Ordering::SeqCst);
        let previous_interpreter =
            crate::interpreter::INTERPRETER_ACTIVE.swap(false, Ordering::SeqCst);
        struct RestoreGlobals(bool, bool);
        impl Drop for RestoreGlobals {
            fn drop(&mut self) {
                SPEECH_DETECTED_EMITTED.store(self.0, Ordering::SeqCst);
                crate::interpreter::INTERPRETER_ACTIVE.store(self.1, Ordering::SeqCst);
            }
        }
        let _restore = RestoreGlobals(previous_speech, previous_interpreter);

        let app = tauri::test::mock_app();
        let events = Arc::new(Mutex::new(Vec::<(String, serde_json::Value)>::new()));
        for name in ["segment-partial", "segment-final", "transcript-update"] {
            let sink = Arc::clone(&events);
            let event_name = name.to_string();
            app.handle().listen(name, move |event| {
                let payload = serde_json::from_str(event.payload())
                    .unwrap_or_else(|_| serde_json::Value::String(event.payload().into()));
                sink.lock().unwrap().push((event_name.clone(), payload));
            });
        }

        let provider = Arc::new(ScriptedProvider {
            loaded: true,
            answers: Mutex::new(VecDeque::from([Ok(answer(
                "We should review the draft",
                Some(0.88),
                true,
            ))])),
            input_lengths: Mutex::new(Vec::new()),
        });
        let (sender, receiver) = tokio::sync::mpsc::channel(16);
        sender
            .send(work_item(
                SegmentWorkKind::Partial,
                "segment-live",
                12,
                65_000,
                66_000,
                16_000,
                16_000,
                None,
            ))
            .await
            .unwrap();
        drop(sender);

        run_transcription_worker(
            app.handle().clone(),
            receiver,
            TranscriptionEngine::Provider(provider),
        )
        .await;

        let events = events.lock().unwrap();
        let values = |name: &str| {
            events
                .iter()
                .filter(|(event, _)| event == name)
                .map(|(_, value)| value.clone())
                .collect::<Vec<_>>()
        };
        let partials = values("segment-partial");
        assert_eq!(partials.len(), 1);
        assert_eq!(partials[0]["text"], "We should review the draft");
        assert_eq!(partials[0]["timestamp"], "[01:05]");
        assert_eq!(partials[0]["sequence_id"], 12);
        assert!(partials[0]["is_partial"].as_bool().unwrap_or(false));
        assert_eq!(values("segment-final").len(), 0);

        let updates = values("transcript-update");
        assert_eq!(updates.len(), 1);
        assert_eq!(updates[0]["segment_id"], "segment-live");
        assert_eq!(updates[0]["text"], partials[0]["text"]);
        assert!(updates[0]["is_partial"].as_bool().unwrap_or(false));
    }

    #[tokio::test]
    async fn queue_worker_completes_unloaded_model_items_without_calling_provider() {
        let app = tauri::test::mock_app();
        let provider = Arc::new(ScriptedProvider {
            loaded: false,
            answers: Mutex::new(VecDeque::new()),
            input_lengths: Mutex::new(Vec::new()),
        });
        let (sender, receiver) = tokio::sync::mpsc::channel(16);
        sender
            .send(work_item(
                SegmentWorkKind::Final,
                "not-loaded",
                1,
                0,
                500,
                16_000,
                1_600,
                None,
            ))
            .await
            .unwrap();
        drop(sender);

        run_transcription_worker(
            app.handle().clone(),
            receiver,
            TranscriptionEngine::Provider(provider.clone()),
        )
        .await;
        assert!(provider.input_lengths.lock().unwrap().is_empty());
    }

    #[tokio::test]
    async fn direct_engine_errors_are_reported_as_transcription_errors() {
        let app = tauri::test::mock_app();
        let errors = Arc::new(Mutex::new(Vec::<serde_json::Value>::new()));
        let sink = Arc::clone(&errors);
        app.handle().listen("transcription-error", move |event| {
            if let Ok(payload) = serde_json::from_str(event.payload()) {
                sink.lock().unwrap().push(payload);
            }
        });

        let dir = tempfile::tempdir().unwrap();
        let whisper = TranscriptionEngine::Whisper(Arc::new(
            crate::whisper_engine::WhisperEngine::new_with_models_dir(Some(dir.path().into()))
                .unwrap(),
        ));
        let whisper_error = transcribe_samples_with_provider(
            &whisper,
            vec![0.25; 1_600],
            16_000,
            "You",
            &app.handle().clone(),
        )
        .await
        .unwrap_err();
        assert!(matches!(whisper_error, TranscriptionError::EngineFailed(_)));

        let parakeet = TranscriptionEngine::Parakeet(Arc::new(
            crate::parakeet_engine::ParakeetEngine::new_with_models_dir(Some(dir.path().into()))
                .unwrap(),
        ));
        let parakeet_error = transcribe_samples_with_provider(
            &parakeet,
            vec![0.25; 1_600],
            16_000,
            "Remote",
            &app.handle().clone(),
        )
        .await
        .unwrap_err();
        assert!(matches!(
            parakeet_error,
            TranscriptionError::EngineFailed(_)
        ));

        let errors = errors.lock().unwrap();
        assert_eq!(errors.len(), 2);
        assert!(errors[0]["error"]
            .as_str()
            .unwrap()
            .contains("No model loaded"));
        assert!(errors[1]["error"]
            .as_str()
            .unwrap()
            .contains("No Parakeet model loaded"));
        assert_eq!(errors[0]["actionable"], false);
        assert_eq!(errors[1]["phase"], "active");
    }

    #[test]
    fn stabilizes_partials_dedupes_overlap_and_formats_finals() {
        assert_eq!(
            stabilize_partial_text(Some("We should verify"), "we should verify the live buffer"),
            "We should verify the live buffer"
        );
        assert_eq!(
            stabilize_partial_text(
                Some("We should verify the live buffer"),
                "the live buffer right now"
            ),
            "We should verify the live buffer right now"
        );

        assert_eq!(
            dedupe_leading_overlap(
                "reviewing the quietest cut point",
                "quietest cut point in the pipeline"
            ),
            "in the pipeline"
        );
        assert_eq!(
            dedupe_leading_overlap("end of sentence.", "Brand new topic"),
            "Brand new topic"
        );

        assert_eq!(
            format_final_transcript("  i think  we should ship , today i'm ready  "),
            "I think we should ship, today I'm ready."
        );
        assert_eq!(
            format_final_transcript("did i mention it? yes i did"),
            "Did I mention it? Yes I did."
        );
    }

    #[tokio::test]
    async fn worker_drops_partials_under_backpressure_never_drops_finals() {
        let _guard = WORKER_TEST_LOCK.lock().await;
        let app = tauri::test::mock_app();
        let events = Arc::new(Mutex::new(Vec::<(String, serde_json::Value)>::new()));
        for name in ["segment-partial", "segment-final", "transcription-queue-complete"] {
            let sink = Arc::clone(&events);
            let event_name = name.to_string();
            app.handle().listen(name, move |event| {
                let payload = serde_json::from_str(event.payload())
                    .unwrap_or_else(|_| serde_json::Value::String(event.payload().into()));
                sink.lock().unwrap().push((event_name.clone(), payload));
            });
        }

        struct SlowProvider;
        #[async_trait]
        impl TranscriptionProvider for SlowProvider {
            async fn transcribe(
                &self,
                audio: Vec<f32>,
                _language: Option<String>,
            ) -> Result<TranscriptResult, TranscriptionError> {
                tokio::time::sleep(Duration::from_millis(60)).await;
                Ok(TranscriptResult {
                    text: format!("decoded {}", audio.len()),
                    confidence: Some(0.9),
                    is_partial: false,
                })
            }
            async fn is_model_loaded(&self) -> bool {
                true
            }
            async fn get_current_model(&self) -> Option<String> {
                Some("slow-mock".into())
            }
            fn provider_name(&self) -> &'static str {
                "slow-mock"
            }
        }

        let (sender, receiver) = tokio::sync::mpsc::channel(32);
        let worker_fut = tokio::spawn(run_transcription_worker(
            app.handle().clone(),
            receiver,
            TranscriptionEngine::Provider(Arc::new(SlowProvider)),
        ));

        let mut p1 = work_item(SegmentWorkKind::Partial, "seg-bp", 1, 0, 1_000, 16_000, 16_000, None);
        p1.revision = 1;
        sender.send(p1).await.unwrap();
        tokio::time::sleep(Duration::from_millis(15)).await;

        // While p1 is still sleeping in STT, push rapid stale partials and two real Finals
        for rev in 2..=5u64 {
            let mut stale = work_item(
                SegmentWorkKind::Partial,
                "seg-bp",
                1,
                0,
                rev * 1_000,
                16_000,
                16_000,
                None,
            );
            stale.revision = rev;
            sender.send(stale).await.unwrap();
        }
        let mut f1 = work_item(SegmentWorkKind::Final, "seg-bp", 1, 0, 5_000, 16_000, 20_000, None);
        f1.revision = 6;
        let mut f2 = work_item(SegmentWorkKind::Final, "seg-bp-2", 2, 5_500, 7_000, 16_000, 24_000, None);
        f2.revision = 1;
        sender.send(f1).await.unwrap();
        sender.send(f2).await.unwrap();
        drop(sender);

        worker_fut.await.unwrap();

        let events = events.lock().unwrap();
        let finals: Vec<_> = events
            .iter()
            .filter(|(n, _)| n == "segment-final")
            .map(|(_, v)| v.clone())
            .collect();
        let complete = events
            .iter()
            .find(|(n, _)| n == "transcription-queue-complete")
            .map(|(_, v)| v.clone())
            .unwrap();
        assert_eq!(finals.len(), 2, "Finals must NEVER be dropped under partial backpressure");
        assert!(
            complete["dropped_partials"].as_u64().unwrap_or(0) >= 3,
            "Stale partials under backpressure must be dropped and counted: {complete:#?}"
        );
    }

    #[cfg(target_os = "macos")]
    #[tokio::test]
    async fn macos_say_live_parakeet_replay_metrics_and_wer() {
        use crate::audio::decoder::decode_audio_file;
        use crate::audio::recording_saver::{RecordingSaver, TranscriptSegment};
        use crate::audio::segment_cutter::{SegmentCutter, SegmentCutterConfig};
        use crate::audio::vad::SileroFrameDetector;
        use crate::parakeet_engine::ParakeetEngine;
        use std::process::Command;

        let app_support_models = std::env::var_os("HOME").map(|h| {
            std::path::PathBuf::from(h).join("Library/Application Support/ai.minomeet.desktop/models")
        });
        let Some(models_root) = app_support_models.filter(|p| {
            p.join("parakeet/parakeet-tdt-0.6b-v3-int8").is_dir()
        }) else {
            eprintln!("Skipping real Parakeet replay test: local parakeet-tdt-0.6b-v3-int8 model unavailable");
            return;
        };

        let temp_dir = tempfile::tempdir().unwrap();
        let synth_wav = |voice: &str, text: &str, name: &str| -> Option<Vec<f32>> {
            let aiff = temp_dir.path().join(format!("{name}.aiff"));
            let wav = temp_dir.path().join(format!("{name}.wav"));
            let status = Command::new("say")
                .args(["-v", voice, "-o", aiff.to_str().unwrap(), text])
                .status()
                .ok()?;
            if !status.success() {
                return None;
            }
            let conv = Command::new("afconvert")
                .args([
                    "-f", "WAVE", "-d", "LEI16@16000", "-c", "1",
                    aiff.to_str().unwrap(),
                    wav.to_str().unwrap(),
                ])
                .status()
                .ok()?;
            if !conv.success() {
                return None;
            }
            Some(decode_audio_file(&wav).ok()?.to_whisper_format())
        };

        // ~40s monologue (split into continuous part + 1s mid-sentence pause check) + 3s pause + second speaker
        let part1a = "Welcome everyone to our quarterly engineering roadmap review. First, let us verify that continuous speech streaming keeps partials responsive and accurate across long technical discussions without missing important details.";
        let part1b = "Even with brief hesitation, the live pipeline must retain every word cleanly until the full sentence closes at two seconds of silence.";
        let part2 = "Agreed. From the security and supply chain perspective, all latency budgets and transcript validation checks passed without duplicate lines.";

        let Some(s1a) = synth_wav("Samantha", part1a, "p1a") else { return; };
        let Some(s1b) = synth_wav("Samantha", part1b, "p1b") else { return; };
        let Some(s2) = synth_wav("Daniel", part2, "p2") else { return; };

        let sil_1s = vec![0.0f32; 16_000];
        let sil_3s = vec![0.0f32; 48_000];
        let mut mic_track = Vec::new();
        mic_track.extend_from_slice(&s1a);
        mic_track.extend_from_slice(&sil_1s); // 1.0s mid-turn pause (must NOT split at 2s default!)
        mic_track.extend_from_slice(&s1b);
        mic_track.extend_from_slice(&sil_1a(&mic_track, &s1b));

        fn sil_1a(_mic: &[f32], _b: &[f32]) -> Vec<f32> {
            Vec::new()
        }
        let sys_start = mic_track.len() + sil_3s.len();
        let total_len = sys_start + s2.len() + 16_000;
        mic_track.resize(total_len, 0.0);
        let mut sys_track = vec![0.0f32; total_len];
        sys_track[sys_start..sys_start + s2.len()].copy_from_slice(&s2);

        let engine = Arc::new(ParakeetEngine::new_with_models_dir(Some(models_root)).unwrap());
        engine.discover_models().await.unwrap();
        engine.load_model("parakeet-tdt-0.6b-v3-int8").await.unwrap();

        let Ok(mut mic_vad) = SileroFrameDetector::new(16_000) else { return; };
        let Ok(mut sys_vad) = SileroFrameDetector::new(16_000) else { return; };
        let mic_frames = mic_vad.process_audio_frames(&mic_track).unwrap();
        let sys_frames = sys_vad.process_audio_frames(&sys_track).unwrap();

        let _guard = WORKER_TEST_LOCK.lock().await;
        let app = tauri::test::mock_app();
        let events = Arc::new(Mutex::new(Vec::<(String, serde_json::Value)>::new()));
        let saver = RecordingSaver::new();
        for name in ["segment-open", "segment-partial", "segment-final"] {
            let sink = Arc::clone(&events);
            let ev_name = name.to_string();
            app.handle().listen(name, move |ev| {
                let val: serde_json::Value = serde_json::from_str(ev.payload()).unwrap();
                sink.lock().unwrap().push((ev_name.clone(), val));
            });
        }

        let (tx, rx) = tokio::sync::mpsc::channel(128);
        let worker_handle = tokio::spawn(run_transcription_worker(
            app.handle().clone(),
            rx,
            TranscriptionEngine::Parakeet(engine.clone()),
        ));

        let mut cutter = SegmentCutter::new(SegmentCutterConfig::default());
        let mut produced_finals = 0usize;
        for frame_pair in mic_frames.chunks(1).zip(sys_frames.chunks(1)) {
            let items = cutter.push_frames(frame_pair.0, frame_pair.1);
            for item in items {
                if item.kind == SegmentWorkKind::Final {
                    produced_finals += 1;
                }
                let _ = tx.send(item).await;
            }
        }
        for item in cutter.flush() {
            if item.kind == SegmentWorkKind::Final {
                produced_finals += 1;
            }
            let _ = tx.send(item).await;
        }
        drop(tx);
        worker_handle.await.unwrap();

        let captured = events.lock().unwrap().clone();
        let finals: Vec<_> = captured
            .iter()
            .filter(|(n, _)| n == "segment-final")
            .map(|(_, v)| v.clone())
            .collect();
        let partials: Vec<_> = captured
            .iter()
            .filter(|(n, _)| n == "segment-partial")
            .map(|(_, v)| v.clone())
            .collect();

        // Persist finals identically to RecordingSaver and compare order/content
        for f in &finals {
            let seg = TranscriptSegment {
                id: f["segment_id"].as_str().unwrap().to_string(),
                text: f["text"].as_str().unwrap().to_string(),
                audio_start_time: f["audio_start_time"].as_f64().unwrap(),
                audio_end_time: f["audio_end_time"].as_f64().unwrap(),
                duration: f["duration"].as_f64().unwrap(),
                display_time: f["timestamp"].as_str().unwrap().to_string(),
                confidence: f["confidence"].as_f64().unwrap() as f32,
                sequence_id: f["sequence_id"].as_u64().unwrap(),
            };
            saver.add_transcript_segment(seg);
        }

        let live_combined = finals
            .iter()
            .map(|f| f["text"].as_str().unwrap_or(""))
            .collect::<Vec<_>>()
            .join(" ")
            .to_lowercase();

        // Single-pass reference decode of the full utterance parts
        let ref_1a = engine.transcribe_audio(s1a).await.unwrap();
        let ref_1b = engine.transcribe_audio(s1b).await.unwrap();
        let ref_2 = engine.transcribe_audio(s2).await.unwrap();
        let full_ref = format!("{ref_1a} {ref_1b} {ref_2}").to_lowercase();

        let word_err = |hyp: &str, reference: &str| -> f64 {
            let normalize = |s: &str| -> Vec<String> {
                s.split_whitespace()
                    .map(|w| w.trim_matches(|c: char| !c.is_alphanumeric()).to_string())
                    .filter(|w| !w.is_empty())
                    .collect()
            };
            let h = normalize(hyp);
            let r = normalize(reference);
            if r.is_empty() { return 0.0; }
            let mut dp = vec![vec![0usize; h.len() + 1]; r.len() + 1];
            for (i, row) in dp.iter_mut().enumerate() {
                row[0] = i;
            }
            for (j, cell) in dp[0].iter_mut().enumerate() {
                *cell = j;
            }
            for i in 1..=r.len() {
                for j in 1..=h.len() {
                    let cost = usize::from(r[i - 1] != h[j - 1]);
                    dp[i][j] = (dp[i - 1][j] + 1)
                        .min(dp[i][j - 1] + 1)
                        .min(dp[i - 1][j - 1] + cost);
                }
            }
            dp[r.len()][h.len()] as f64 / r.len() as f64
        };

        let wer_vs_single = word_err(&live_combined, &full_ref);
        let reference_script = format!("{part1a} {part1b} {part2}").to_lowercase();
        let wer_live_vs_script = word_err(&live_combined, &reference_script);
        let wer_single_vs_script = word_err(&full_ref, &reference_script);

        println!(
            "REPLAY_METRICS segments={} produced_finals={} partials={} wer_vs_single={:.3} wer_live_vs_script={:.3} wer_single_vs_script={:.3}",
            finals.len(), produced_finals, partials.len(), wer_vs_single, wer_live_vs_script, wer_single_vs_script
        );
        for f in &finals {
            println!(
                "SEGMENT_TABLE id={} start_ms={} end_ms={} reason={} latency_ms={} rev={}",
                f["segment_id"], f["start_ms"], f["end_ms"], f["close_reason"], f["latency_ms"], f["revision"]
            );
            let dur = f["end_ms"].as_u64().unwrap() - f["start_ms"].as_u64().unwrap();
            assert!(dur <= 15_250, "Segment duration {dur}ms exceeded 15.25s cap");
        }

        assert_eq!(finals.len(), produced_finals);
        for kw in ["quarterly", "roadmap", "streaming", "hesitation", "silence", "security", "latency", "duplicate"] {
            assert!(
                live_combined.contains(kw),
                "Keyword '{kw}' missing from live finals"
            );
        }
        assert!(
            (wer_live_vs_script - wer_single_vs_script).abs() <= 0.12,
            "Live WER ({wer_live_vs_script:.3}) diverged too far from full-file WER ({wer_single_vs_script:.3})"
        );

        // Also run a real-time paced segment + partial streaming trace (speech -> first partial -> final)
        // on Samantha + Daniel turn switch and measure wall latency + RSS memory + CPU time.
        let paced_app = tauri::test::mock_app();
        let paced_events = Arc::new(Mutex::new(Vec::<(String, u128, serde_json::Value)>::new()));
        let t0 = Instant::now();
        for name in ["segment-open", "segment-partial", "segment-final"] {
            let sink = Arc::clone(&paced_events);
            let ev_name = name.to_string();
            paced_app.handle().listen(name, move |ev| {
                let elapsed = t0.elapsed().as_millis();
                let val: serde_json::Value = serde_json::from_str(ev.payload()).unwrap();
                sink.lock().unwrap().push((ev_name.clone(), elapsed, val));
            });
        }
        let (ptx, prx) = tokio::sync::mpsc::channel(128);
        let pworker = tokio::spawn(run_transcription_worker(
            paced_app.handle().clone(),
            prx,
            TranscriptionEngine::Parakeet(engine.clone()),
        ));
        let mut pcutter = SegmentCutter::new(SegmentCutterConfig::default());
        // Stream ~12s slice (400 frames x 30ms = 12.0s at real-time pace on s1a + 2.1s pause)
        let slice_end = (16_000 * 12).min(mic_frames.len() * 480);
        let slice_frames = (slice_end / 480).min(mic_frames.len());
        let sil_frame = vec![(vec![0.0f32; 480], false); 1];
        for idx in 0..slice_frames {
            for item in pcutter.push_frames(&mic_frames[idx..idx + 1], &sil_frame) {
                let _ = ptx.send(item).await;
            }
            tokio::time::sleep(Duration::from_millis(30)).await;
        }
        for _ in 0..70 {
            for item in pcutter.push_frames(&sil_frame, &sil_frame) {
                let _ = ptx.send(item).await;
            }
            tokio::time::sleep(Duration::from_millis(30)).await;
        }
        for item in pcutter.flush() {
            let _ = ptx.send(item).await;
        }
        drop(ptx);
        pworker.await.unwrap();

        let ps_out = Command::new("ps")
            .args(["-o", "%cpu=,rss=", "-p", &std::process::id().to_string()])
            .output()
            .ok()
            .and_then(|o| String::from_utf8(o.stdout).ok())
            .unwrap_or_default();
        let ps_parts: Vec<&str> = ps_out.split_whitespace().collect();
        let cpu_pct = ps_parts.first().copied().unwrap_or("0");
        let rss_kb: f64 = ps_parts.get(1).and_then(|s| s.parse().ok()).unwrap_or(0.0);

        let pevents = paced_events.lock().unwrap();
        let popens: Vec<_> = pevents.iter().filter(|(n, _, _)| n == "segment-open").collect();
        let ppartials: Vec<_> = pevents.iter().filter(|(n, _, _)| n == "segment-partial").collect();
        let pfinals: Vec<_> = pevents.iter().filter(|(n, _, _)| n == "segment-final").collect();
        let first_partial_ms = ppartials.first().zip(popens.first()).map(|(p, o)| p.1.saturating_sub(o.1));
        println!(
            "PACED_STREAM opens={} partials={} finals={} first_partial_after_open_ms={:?} ps_cpu_pct={}% rss_mb={:.1}",
            popens.len(),
            ppartials.len(),
            pfinals.len(),
            first_partial_ms,
            cpu_pct,
            rss_kb / 1024.0
        );
        for (_, ts, v) in pevents.iter() {
            println!(
                "PACED_EVENT seg={} rev={} is_partial={} wall_ms={} text_len={} reason={}",
                v["segment_id"],
                v["revision"],
                v["is_partial"],
                ts,
                v["text"].as_str().map(str::len).unwrap_or(0),
                v["close_reason"]
            );
        }
        assert!(!ppartials.is_empty(), "Paced live stream must emit progressive partials");
        assert!(!pfinals.is_empty(), "Paced live stream must emit final");
    }
}
