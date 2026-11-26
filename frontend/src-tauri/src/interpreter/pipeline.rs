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
use crate::interpreter::types::{
    AudioSource, InterpreterConfig, InterpreterDiagnostics, InterpreterSessionState,
    InterpreterTranscriptSegment, SegmentDirection, TranslationDirection,
};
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
    pub config: Arc<Mutex<InterpreterConfig>>,
    pub diagnostics: Arc<Mutex<InterpreterDiagnostics>>,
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
    mut segment_rx: mpsc::UnboundedReceiver<InterpreterSegmentHook>,
) -> LivePipelineHandle {
    let cancel = CancellationToken::new();
    let paused = Arc::new(AtomicBool::new(false));
    let config = Arc::new(Mutex::new(initial_config));
    let diagnostics = Arc::new(Mutex::new(InterpreterDiagnostics {
        state: InterpreterSessionState::Interpreting,
        session_id: Some(session_id.clone()),
        meeting_id: meeting_id.clone(),
        ..Default::default()
    }));

    let cancel_w = cancel.clone();
    let paused_w = paused.clone();
    let cfg_w = config.clone();
    let diag_w = diagnostics.clone();
    let sid = session_id.clone();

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
                            seg.translated_text = Some(res.translated_text);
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
        config,
        diagnostics,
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
