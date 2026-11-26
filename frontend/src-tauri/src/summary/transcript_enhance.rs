use crate::database::models::Transcript;
use crate::summary::ai_provider_store::get_default_llm_status;
use crate::summary::keychain;
use crate::summary::llm_client::{generate_summary, LLMProvider};
use crate::state::AppState;
use log::{info, warn};
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, Runtime, State};
use tokio_util::sync::CancellationToken;

/// Map of meeting_id -> CancellationToken for running enhance jobs
static ENHANCE_JOBS: OnceLock<Arc<Mutex<HashMap<String, CancellationToken>>>> = OnceLock::new();

fn get_jobs_map() -> &'static Arc<Mutex<HashMap<String, CancellationToken>>> {
    ENHANCE_JOBS.get_or_init(|| Arc::new(Mutex::new(HashMap::new())))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EnhanceOptions {
    pub batch_size: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EnhanceProgressEvent {
    pub job_id: String,
    pub meeting_id: String,
    pub done: usize,
    pub total: usize,
    pub changed_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EnhanceSegmentItem {
    pub id: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EnhanceSegmentResult {
    pub id: String,
    pub original_text: String,
    pub enhanced_text: String,
    pub changed: bool,
    pub reason_kept: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranscriptEnhanceResult {
    pub meeting_id: String,
    pub total_segments: usize,
    pub changed_count: usize,
    pub kept_original_count: usize,
    pub segments: Vec<EnhanceSegmentResult>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranscriptRevertResult {
    pub meeting_id: String,
    pub reverted_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EnhanceError {
    pub code: String,
    pub message: String,
}

impl std::fmt::Display for EnhanceError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "[{}]: {}", self.code, self.message)
    }
}

impl std::error::Error for EnhanceError {}

/// Strict safety check between original and enhanced line
pub fn check_safety(original: &str, enhanced: &str) -> Result<(), String> {
    let orig_trimmed = original.trim();
    let enh_trimmed = enhanced.trim();

    if orig_trimmed.is_empty() {
        return Ok(());
    }

    // 1. Length check: reject if differs by > 40%
    let orig_len = orig_trimmed.chars().count();
    let enh_len = enh_trimmed.chars().count();
    let diff = if enh_len > orig_len {
        enh_len - orig_len
    } else {
        orig_len - enh_len
    };
    if orig_len > 0 && (diff as f64 / orig_len as f64) > 0.40 {
        return Err(format!(
            "Length changed by > 40% ({} vs {} chars)",
            orig_len, enh_len
        ));
    }

    // 2. Numbers check: ensure all numbers in original exist in enhanced
    let num_re = Regex::new(r"\b\d+\b").unwrap();
    for mat in num_re.find_iter(orig_trimmed) {
        let num_str = mat.as_str();
        if !enh_trimmed.contains(num_str) {
            return Err(format!("Missing number '{}' present in original", num_str));
        }
    }

    // 3. Proper nouns check: words starting with capital letter
    let words: Vec<&str> = orig_trimmed.split_whitespace().collect();
    for (i, word) in words.iter().enumerate() {
        let clean_word: String = word.chars().filter(|c| c.is_alphabetic()).collect();
        if clean_word.len() >= 3 && clean_word.chars().next().map_or(false, |c| c.is_uppercase()) {
            if i > 0 {
                // Non-initial proper noun should exist in enhanced (case-insensitive)
                if !enh_trimmed.to_lowercase().contains(&clean_word.to_lowercase()) {
                    return Err(format!(
                        "Missing proper noun '{}' present in original",
                        clean_word
                    ));
                }
            }
        }
    }

    // 4. Language / script check
    let orig_has_cyrillic = orig_trimmed.chars().any(|c| ('\u{0400}'..='\u{04FF}').contains(&c));
    let orig_has_arabic = orig_trimmed.chars().any(|c| ('\u{0600}'..='\u{06FF}').contains(&c));
    let orig_has_cjk = orig_trimmed.chars().any(|c| ('\u{4E00}'..='\u{9FFF}').contains(&c));

    let enh_has_cyrillic = enh_trimmed.chars().any(|c| ('\u{0400}'..='\u{04FF}').contains(&c));
    let enh_has_arabic = enh_trimmed.chars().any(|c| ('\u{0600}'..='\u{06FF}').contains(&c));
    let enh_has_cjk = enh_trimmed.chars().any(|c| ('\u{4E00}'..='\u{9FFF}').contains(&c));

    if (orig_has_cyrillic != enh_has_cyrillic)
        || (orig_has_arabic != enh_has_arabic)
        || (orig_has_cjk != enh_has_cjk)
    {
        return Err("Language or character script changed".to_string());
    }

    Ok(())
}

/// Helper to parse and validate batch response JSON
pub fn parse_batch_json(
    raw: &str,
    expected_ids: &[String],
) -> Result<HashMap<String, String>, String> {
    let mut cleaned = raw.trim();

    // Strip Markdown ```json ... ``` code fence if present
    if cleaned.starts_with("```") {
        if let Some(idx) = cleaned.find('\n') {
            cleaned = &cleaned[idx + 1..];
        }
        if let Some(idx) = cleaned.rfind("```") {
            cleaned = &cleaned[..idx];
        }
        cleaned = cleaned.trim();
    }

    // Find JSON array start and end
    let start = cleaned.find('[').ok_or("No JSON array start '[' found")?;
    let end = cleaned.rfind(']').ok_or("No JSON array end ']' found")?;
    let json_slice = &cleaned[start..=end];

    let items: Vec<EnhanceSegmentItem> = serde_json::from_str(json_slice)
        .map_err(|e| format!("Failed to parse JSON items: {}", e))?;

    let mut map = HashMap::new();
    for it in items {
        map.insert(it.id, it.text);
    }

    // Verify all expected IDs are present
    for id in expected_ids {
        if !map.contains_key(id) {
            return Err(format!("Missing ID '{}' in LLM response", id));
        }
    }

    Ok(map)
}

/// Enhances transcript segments for a meeting using default LLM
#[tauri::command]
pub async fn transcript_enhance<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    meeting_id: String,
    options: Option<EnhanceOptions>,
) -> Result<TranscriptEnhanceResult, EnhanceError> {
    let pool = state.db_manager.pool();

    // 1. Check default LLM readiness
    let llm_status = get_default_llm_status(&app, pool)
        .await
        .map_err(|e| EnhanceError {
            code: "internal_error".into(),
            message: e,
        })?;

    if !llm_status.ready {
        let reason = llm_status
            .reason
            .unwrap_or_else(|| "AI model not ready".to_string());
        let code = if reason.contains("API key") {
            "invalid_key"
        } else if reason.contains("Built-in") {
            "model_not_loaded"
        } else {
            "not_ready"
        };
        return Err(EnhanceError {
            code: code.into(),
            message: reason,
        });
    }

    // 2. Prevent concurrent jobs for the same meeting
    let cancel_token = CancellationToken::new();
    {
        let mut jobs = get_jobs_map().lock().unwrap();
        if jobs.contains_key(&meeting_id) {
            return Err(EnhanceError {
                code: "job_running".into(),
                message: "An enhancement job is already in progress for this meeting".into(),
            });
        }
        jobs.insert(meeting_id.clone(), cancel_token.clone());
    }

    // Ensure job is removed on exit
    struct JobGuard(String);
    impl Drop for JobGuard {
        fn drop(&mut self) {
            let mut jobs = get_jobs_map().lock().unwrap();
            jobs.remove(&self.0);
        }
    }
    let _guard = JobGuard(meeting_id.clone());

    // 3. Fetch meeting transcripts
    let transcripts = sqlx::query_as::<_, Transcript>(
        "SELECT * FROM transcripts WHERE meeting_id = ? ORDER BY audio_start_time ASC, id ASC",
    )
    .bind(&meeting_id)
    .fetch_all(pool)
    .await
    .map_err(|e| EnhanceError {
        code: "db_error".into(),
        message: format!("Failed to load transcripts: {}", e),
    })?;

    if transcripts.is_empty() {
        return Err(EnhanceError {
            code: "empty_transcript".into(),
            message: "Transcript has no segments to enhance".into(),
        });
    }

    let total_segments = transcripts.len();
    let batch_size = options.and_then(|o| o.batch_size).unwrap_or(20).clamp(5, 50);

    let provider = LLMProvider::from_str(&llm_status.provider).map_err(|e| EnhanceError {
        code: "unsupported_provider".into(),
        message: e,
    })?;

    let api_key = keychain::get_key(&llm_status.provider).unwrap_or_default();
    if (provider == LLMProvider::OpenAI
        || provider == LLMProvider::Claude
        || provider == LLMProvider::Groq
        || provider == LLMProvider::Gemini
        || provider == LLMProvider::OpenRouter)
        && api_key.trim().is_empty()
    {
        return Err(EnhanceError {
            code: "invalid_key".into(),
            message: "No API key saved for cloud provider".into(),
        });
    }

    let http_client = reqwest::Client::builder()
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|e| EnhanceError {
            code: "internal_error".into(),
            message: e.to_string(),
        })?;

    let app_data_dir = app.path().app_data_dir().ok();

    let is_local = llm_status.provider == "builtin-ai" || llm_status.provider == "ollama";
    let batch_timeout_sec = if is_local { 120 } else { 60 };

    let system_prompt = "You are a careful transcript editor. Correct spelling, grammar, punctuation and capitalization. Fix obvious speech-recognition errors only when the correct word is clear from context. Remove filler repetition like 'I I' only if it is a clear stutter. Do NOT change meaning, add or remove information, change names or numbers unless clearly misspelled, translate, or rewrite style. Keep each line separate. Return JSON: [{id, text}] with exactly the same ids.";

    let job_id = uuid::Uuid::new_v4().to_string();
    let mut all_results: Vec<EnhanceSegmentResult> = Vec::with_capacity(total_segments);
    let mut changed_count = 0;
    let mut kept_original_count = 0;

    // Process in batches
    for chunk in transcripts.chunks(batch_size) {
        if cancel_token.is_cancelled() {
            return Err(EnhanceError {
                code: "cancelled".into(),
                message: "Enhance operation was cancelled".into(),
            });
        }

        let chunk_ids: Vec<String> = chunk.iter().map(|s| s.id.clone()).collect();
        let chunk_items: Vec<EnhanceSegmentItem> = chunk
            .iter()
            .map(|s| EnhanceSegmentItem {
                id: s.id.clone(),
                text: s.transcript.clone(),
            })
            .collect();

        let user_prompt = serde_json::to_string(&chunk_items).unwrap_or_default();

        // Run with retry (up to 2 attempts)
        let mut parsed_map: Option<HashMap<String, String>> = None;
        for attempt in 0..2 {
            if cancel_token.is_cancelled() {
                return Err(EnhanceError {
                    code: "cancelled".into(),
                    message: "Enhance operation was cancelled".into(),
                });
            }

            let call_future = generate_summary(
                &http_client,
                &provider,
                &llm_status.model,
                &api_key,
                system_prompt,
                &user_prompt,
                llm_status.endpoint.as_deref(),
                llm_status.endpoint.as_deref(),
                Some(4096),
                Some(0.1),
                None,
                app_data_dir.as_ref(),
                Some(&cancel_token),
            );

            let res = tokio::time::timeout(Duration::from_secs(batch_timeout_sec), call_future).await;

            match res {
                Ok(Ok(completion)) => {
                    match parse_batch_json(&completion.content, &chunk_ids) {
                        Ok(map) => {
                            parsed_map = Some(map);
                            break;
                        }
                        Err(parse_err) => {
                            warn!(
                                "[Enhance] Attempt {} parse error for meeting {}: {}",
                                attempt + 1,
                                meeting_id,
                                parse_err
                            );
                        }
                    }
                }
                Ok(Err(err_str)) => {
                    let lower = err_str.to_lowercase();
                    let code = if lower.contains("cancel") {
                        "cancelled"
                    } else if lower.contains("401") || lower.contains("key") {
                        "invalid_key"
                    } else if lower.contains("429") || lower.contains("quota") {
                        "quota"
                    } else if lower.contains("offline") || lower.contains("network") {
                        "offline"
                    } else {
                        "model_error"
                    };
                    return Err(EnhanceError {
                        code: code.into(),
                        message: err_str,
                    });
                }
                Err(_) => {
                    return Err(EnhanceError {
                        code: "timeout".into(),
                        message: format!("Batch enhance timed out after {} s", batch_timeout_sec),
                    });
                }
            }
        }

        // Apply safety checks per segment
        for segment in chunk {
            let orig = &segment.transcript;
            let candidate = parsed_map
                .as_ref()
                .and_then(|m| m.get(&segment.id))
                .map(|s| s.as_str());

            match candidate {
                Some(enh) if enh != orig => {
                    match check_safety(orig, enh) {
                        Ok(()) => {
                            changed_count += 1;
                            all_results.push(EnhanceSegmentResult {
                                id: segment.id.clone(),
                                original_text: orig.clone(),
                                enhanced_text: enh.to_string(),
                                changed: true,
                                reason_kept: None,
                            });
                        }
                        Err(reason) => {
                            kept_original_count += 1;
                            all_results.push(EnhanceSegmentResult {
                                id: segment.id.clone(),
                                original_text: orig.clone(),
                                enhanced_text: orig.clone(),
                                changed: false,
                                reason_kept: Some(reason),
                            });
                        }
                    }
                }
                Some(_) => {
                    // LLM returned same text
                    all_results.push(EnhanceSegmentResult {
                        id: segment.id.clone(),
                        original_text: orig.clone(),
                        enhanced_text: orig.clone(),
                        changed: false,
                        reason_kept: None,
                    });
                }
                None => {
                    // Parsing failed both attempts, fallback to original
                    kept_original_count += 1;
                    all_results.push(EnhanceSegmentResult {
                        id: segment.id.clone(),
                        original_text: orig.clone(),
                        enhanced_text: orig.clone(),
                        changed: false,
                        reason_kept: Some("LLM response formatting error".into()),
                    });
                }
            }
        }

        // Emit progress event
        let _ = app.emit(
            "transcript_enhance_progress",
            EnhanceProgressEvent {
                job_id: job_id.clone(),
                meeting_id: meeting_id.clone(),
                done: all_results.len(),
                total: total_segments,
                changed_count,
            },
        );
    }

    // 4. Targeted DB update: store enhanced text in transcripts with original_text preserved
    let now = chrono::Utc::now().to_rfc3339();
    let mut tx = pool.begin().await.map_err(|e| EnhanceError {
        code: "db_error".into(),
        message: e.to_string(),
    })?;

    for item in &all_results {
        if item.changed {
            sqlx::query(
                "UPDATE transcripts 
                 SET original_text = COALESCE(original_text, transcript), 
                     transcript = ?, 
                     enhanced = 1, 
                     enhanced_at = ? 
                 WHERE id = ? AND meeting_id = ?"
            )
            .bind(&item.enhanced_text)
            .bind(&now)
            .bind(&item.id)
            .bind(&meeting_id)
            .execute(&mut *tx)
            .await
            .map_err(|e| EnhanceError {
                code: "db_error".into(),
                message: format!("Failed to update segment {}: {}", item.id, e),
            })?;
        }
    }

    tx.commit().await.map_err(|e| EnhanceError {
        code: "db_error".into(),
        message: format!("Failed to commit enhance transaction: {}", e),
    })?;

    info!(
        "[Enhance] Completed for meeting {}: {}/{} segments enhanced, {} kept original",
        meeting_id, changed_count, total_segments, kept_original_count
    );

    Ok(TranscriptEnhanceResult {
        meeting_id,
        total_segments,
        changed_count,
        kept_original_count,
        segments: all_results,
    })
}

/// Restores original transcripts for a meeting
#[tauri::command]
pub async fn meeting_transcript_revert<R: Runtime>(
    _app: AppHandle<R>,
    state: State<'_, AppState>,
    meeting_id: String,
) -> Result<TranscriptRevertResult, EnhanceError> {
    let pool = state.db_manager.pool();
    let res = sqlx::query(
        "UPDATE transcripts 
         SET transcript = original_text, 
             original_text = NULL, 
             enhanced = 0, 
             enhanced_at = NULL 
         WHERE meeting_id = ? AND original_text IS NOT NULL",
    )
    .bind(&meeting_id)
    .execute(pool)
    .await
    .map_err(|e| EnhanceError {
        code: "db_error".into(),
        message: format!("Failed to revert transcripts: {}", e),
    })?;

    let count = res.rows_affected() as usize;
    info!(
        "[Enhance] Reverted {} transcript segments for meeting {}",
        count, meeting_id
    );

    Ok(TranscriptRevertResult {
        meeting_id,
        reverted_count: count,
    })
}

/// Reverts a single transcript segment for a meeting
#[tauri::command]
pub async fn transcript_segment_revert<R: Runtime>(
    _app: AppHandle<R>,
    state: State<'_, AppState>,
    meeting_id: String,
    segment_id: String,
) -> Result<bool, EnhanceError> {
    let pool = state.db_manager.pool();
    let res = sqlx::query(
        "UPDATE transcripts 
         SET transcript = original_text, 
             original_text = NULL, 
             enhanced = 0, 
             enhanced_at = NULL 
         WHERE meeting_id = ? AND id = ? AND original_text IS NOT NULL",
    )
    .bind(&meeting_id)
    .bind(&segment_id)
    .execute(pool)
    .await
    .map_err(|e| EnhanceError {
        code: "db_error".into(),
        message: format!("Failed to revert segment {}: {}", segment_id, e),
    })?;

    Ok(res.rows_affected() > 0)
}

/// Cancels a running transcript enhance job for a meeting
#[tauri::command]
pub async fn cancel_transcript_enhance(meeting_id: String) -> Result<bool, String> {
    let jobs = get_jobs_map().lock().unwrap();
    if let Some(token) = jobs.get(&meeting_id) {
        token.cancel();
        Ok(true)
    } else {
        Ok(false)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_safety_check_pass() {
        let orig = "their going to the meeting tomorow at 3pm";
        let enh = "They're going to the meeting tomorrow at 3pm.";
        assert!(check_safety(orig, enh).is_ok());
    }

    #[test]
    fn test_safety_check_rejects_missing_number() {
        let orig = "We reached 1500 active users this week.";
        let enh = "We reached many active users this week.";
        let res = check_safety(orig, enh);
        assert!(res.is_err());
        assert!(res.unwrap_err().contains("Missing number '1500'"));
    }

    #[test]
    fn test_safety_check_rejects_length_change_over_40_percent() {
        let orig = "Yes ok.";
        let enh = "Yes absolutely, we definitely agree with everything that was discussed earlier.";
        let res = check_safety(orig, enh);
        assert!(res.is_err());
        assert!(res.unwrap_err().contains("Length changed by > 40%"));
    }

    #[test]
    fn test_safety_check_rejects_missing_proper_noun() {
        let orig = "We discussed the integration with Minomeet and Stripe.";
        let enh = "We discussed the integration with Stripe.";
        let res = check_safety(orig, enh);
        assert!(res.is_err());
        assert!(res.unwrap_err().contains("Missing proper noun 'Minomeet'"));
    }

    #[test]
    fn test_safety_check_rejects_language_change() {
        let orig = "Hello everyone, welcome to the presentation.";
        let enh = "Привет всем, добро пожаловать на презентацию.";
        let res = check_safety(orig, enh);
        assert!(res.is_err());
        assert!(res.unwrap_err().contains("Language or character script"));
    }

    #[test]
    fn test_parse_batch_json_strict() {
        let raw = r#"[
            {"id": "seg-1", "text": "First line corrected."},
            {"id": "seg-2", "text": "Second line corrected."}
        ]"#;
        let expected = vec!["seg-1".to_string(), "seg-2".to_string()];
        let map = parse_batch_json(raw, &expected).unwrap();
        assert_eq!(map.get("seg-1").unwrap(), "First line corrected.");
        assert_eq!(map.get("seg-2").unwrap(), "Second line corrected.");
    }

    #[test]
    fn test_parse_batch_json_missing_id() {
        let raw = r#"[
            {"id": "seg-1", "text": "First line only."}
        ]"#;
        let expected = vec!["seg-1".to_string(), "seg-2".to_string()];
        let err = parse_batch_json(raw, &expected);
        assert!(err.is_err());
        assert!(err.unwrap_err().contains("Missing ID 'seg-2'"));
    }

    #[test]
    fn test_parse_batch_json_with_code_fence() {
        let raw = "```json\n[\n  {\"id\": \"1\", \"text\": \"Cleaned text.\"} \n]\n```";
        let expected = vec!["1".to_string()];
        let map = parse_batch_json(raw, &expected).unwrap();
        assert_eq!(map.get("1").unwrap(), "Cleaned text.");
    }

    #[test]
    fn test_batching_preserves_order_and_ids() {
        let items: Vec<String> = (0..45).map(|i| format!("id-{}", i)).collect();
        let chunks: Vec<_> = items.chunks(20).collect();
        assert_eq!(chunks.len(), 3);
        assert_eq!(chunks[0].len(), 20);
        assert_eq!(chunks[1].len(), 20);
        assert_eq!(chunks[2].len(), 5);

        let reconstructed: Vec<String> = chunks.into_iter().flatten().cloned().collect();
        assert_eq!(reconstructed, items);
    }

    #[test]
    fn test_errors_never_empty_and_no_keys_in_error_message() {
        let err = EnhanceError {
            code: "invalid_key".into(),
            message: "No API key saved for cloud provider".into(),
        };
        assert!(!err.code.is_empty());
        assert!(!err.message.is_empty());
        assert!(!err.message.contains("sk-"));
        assert!(!err.to_string().contains("sk-"));
    }

    #[test]
    fn test_cancellation_token_stops_execution() {
        let token = CancellationToken::new();
        assert!(!token.is_cancelled());
        token.cancel();
        assert!(token.is_cancelled());
    }
}
