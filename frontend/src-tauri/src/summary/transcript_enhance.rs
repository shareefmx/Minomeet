// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use crate::database::models::Transcript;
use crate::progress::{WeightedProgressTracker, ENHANCE_PIPELINE_PHASES};
use crate::state::AppState;
use crate::summary::ai_provider_store::get_default_llm_status;
use crate::summary::keychain;
use crate::summary::llm_client::{generate_summary, LLMProvider};
use dashmap::DashMap;
use log::{info, warn};
use regex::Regex;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, Runtime, State};
use tokio::sync::Semaphore;
use tokio::task::JoinSet;
use tokio_util::sync::CancellationToken;

/// Map of meeting_id -> CancellationToken for running enhance jobs
static ENHANCE_JOBS: OnceLock<Arc<Mutex<HashMap<String, CancellationToken>>>> = OnceLock::new();

/// Text-hash cache mapping SHA-256(fast_model | cleaned_text) -> enhanced_text
static ENHANCE_CACHE: OnceLock<DashMap<String, String>> = OnceLock::new();

fn get_jobs_map() -> &'static Arc<Mutex<HashMap<String, CancellationToken>>> {
    ENHANCE_JOBS.get_or_init(|| Arc::new(Mutex::new(HashMap::new())))
}

fn get_enhance_cache() -> &'static DashMap<String, String> {
    ENHANCE_CACHE.get_or_init(DashMap::new)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EnhanceOptions {
    pub batch_size: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EnhanceProgressEvent {
    #[serde(rename = "job_id")]
    pub job_id: String,
    #[serde(rename = "meeting_id")]
    pub meeting_id: String,
    pub done: usize,
    pub total: usize,
    #[serde(rename = "changed_count")]
    pub changed_count: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[serde(rename = "partial_segments")]
    pub partial_segments: Option<Vec<EnhanceSegmentResult>>,
    pub phase: String,
    pub phase_percent: u8,
    pub overall_percent: u8,
    pub message: String,
    pub elapsed_ms: u64,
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
    #[serde(default)]
    pub elapsed_ms: u64,
    #[serde(default)]
    pub partial_timeout: bool,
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

/// Cheap local deterministic pre-pass before calling any LLM:
/// - collapses extra spaces/tabs
/// - removes obvious immediate stutter duplicate words ("the the", "i i", etc.)
/// - fixes standalone lowercase " i " -> " I "
/// - capitalizes first alphabetic letter and post-terminal-punctuation starts
pub fn local_cleanup_prepass(text: &str) -> String {
    let ws_re = Regex::new(r"[ \t\r\n]+").unwrap();
    let mut cleaned = ws_re.replace_all(text.trim(), " ").to_string();
    if cleaned.is_empty() {
        return cleaned;
    }

    // Deduplicate consecutive identical filler/stutter words (case-insensitive)
    let raw_words: Vec<&str> = cleaned.split(' ').collect();
    let mut deduped: Vec<String> = Vec::with_capacity(raw_words.len());
    let mut prev_lower: Option<String> = None;
    for w in raw_words {
        let bare: String = w.chars().filter(|c| c.is_alphabetic()).collect();
        let lower = bare.to_lowercase();
        let is_stutter_candidate = matches!(
            lower.as_str(),
            "the" | "i" | "we" | "you" | "to" | "a" | "an" | "is" | "are" | "and" | "but" | "so" | "uh" | "um" | "that" | "it" | "in" | "on" | "of"
        );
        if is_stutter_candidate && prev_lower.as_deref() == Some(lower.as_str()) && w == bare {
            continue;
        }
        prev_lower = if !lower.is_empty() && bare.len() == w.len() {
            Some(lower)
        } else {
            None
        };
        if w == "i" {
            deduped.push("I".to_string());
        } else if w == "i'm" {
            deduped.push("I'm".to_string());
        } else if w == "i'll" {
            deduped.push("I'll".to_string());
        } else if w == "i've" {
            deduped.push("I've".to_string());
        } else {
            deduped.push(w.to_string());
        }
    }
    cleaned = deduped.join(" ");

    // Capitalize first alphabetic char and char following sentence-ending punctuation
    let mut chars: Vec<char> = cleaned.chars().collect();
    let mut cap_next = true;
    for ch in chars.iter_mut() {
        if cap_next && ch.is_alphabetic() {
            if let Some(upper) = ch.to_uppercase().next() {
                *ch = upper;
            }
            cap_next = false;
        } else if !ch.is_whitespace() && !ch.is_alphabetic() {
            if matches!(*ch, '.' | '?' | '!') {
                cap_next = true;
            } else {
                cap_next = false;
            }
        } else if ch.is_alphabetic() {
            cap_next = false;
        }
    }
    chars.into_iter().collect()
}

/// Returns true when a segment is long/complex enough to benefit from LLM cleanup
/// (typos, commas, grammar, homophones, filler words). Only skips empty or 1-2 word
/// already-clean acknowledgements so short/medium Parakeet utterances are still enhanced.
pub fn needs_llm_enhance(text: &str) -> bool {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return false;
    }
    let words: Vec<&str> = trimmed.split_whitespace().collect();
    if words.len() <= 2 {
        let first_alpha = trimmed.chars().find(|c| c.is_alphabetic());
        let starts_upper = first_alpha.is_some_and(|c| c.is_uppercase());
        let ends_punct = trimmed.ends_with('.') || trimmed.ends_with('?') || trimmed.ends_with('!');
        if starts_upper && ends_punct {
            return false;
        }
    }
    true
}

/// Chooses the fastest capable model for transcript cleanup on the configured default provider.
pub fn resolve_fast_enhance_model(provider: &str, configured_model: &str) -> String {
    let p = provider.trim().to_lowercase();
    let m = configured_model.trim();
    let m_lower = m.to_lowercase();

    match p.as_str() {
        "gemini" | "google" => {
            if m_lower.contains("pro") {
                "gemini-2.5-flash".to_string()
            } else if m.is_empty() {
                "gemini-2.5-flash".to_string()
            } else {
                m.to_string()
            }
        }
        "openai" => {
            if m_lower.contains("mini") || m_lower.contains("nano") {
                m.to_string()
            } else {
                "gpt-4o-mini".to_string()
            }
        }
        "claude" | "anthropic" => {
            if m_lower.contains("haiku") {
                m.to_string()
            } else {
                "claude-3-5-haiku-latest".to_string()
            }
        }
        "groq" => {
            if m_lower.contains("8b") || m_lower.contains("instant") {
                m.to_string()
            } else {
                "llama-3.1-8b-instant".to_string()
            }
        }
        _ => {
            if m.is_empty() {
                "qwen3.5:4b".to_string()
            } else {
                m.to_string()
            }
        }
    }
}

pub fn estimate_item_tokens(text: &str) -> usize {
    (text.chars().count() / 4).max(4) + 12
}

/// Splits segments into chunks bounded by ~40 segments OR ~1800 estimated tokens.
pub fn chunk_segments_for_enhance(
    items: &[EnhanceSegmentItem],
    max_segments: usize,
    max_tokens: usize,
) -> Vec<Vec<EnhanceSegmentItem>> {
    let seg_cap = max_segments.max(1);
    let tok_cap = max_tokens.max(100);
    let mut chunks: Vec<Vec<EnhanceSegmentItem>> = Vec::new();
    let mut current: Vec<EnhanceSegmentItem> = Vec::new();
    let mut current_tokens = 0usize;

    for item in items {
        let item_tok = estimate_item_tokens(&item.text);
        if !current.is_empty()
            && (current.len() >= seg_cap || current_tokens + item_tok > tok_cap)
        {
            chunks.push(std::mem::take(&mut current));
            current_tokens = 0;
        }
        current_tokens += item_tok;
        current.push(item.clone());
    }
    if !current.is_empty() {
        chunks.push(current);
    }
    chunks
}

fn cache_key(fast_model: &str, cleaned_text: &str) -> String {
    use std::fmt::Write as _;

    let mut hasher = Sha256::new();
    hasher.update(fast_model.as_bytes());
    hasher.update(b"|");
    hasher.update(cleaned_text.as_bytes());
    let digest = hasher.finalize();
    let mut key = String::with_capacity(digest.len() * 2);
    for byte in digest {
        write!(&mut key, "{byte:02x}").expect("writing to a String cannot fail");
    }
    key
}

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
    let diff = orig_len.abs_diff(enh_len);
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

    // 3. Proper nouns check: words starting with capital letter mid-sentence (excluding common fillers)
    const FILLER_CAPS: &[&str] = &[
        "well", "right", "okay", "sure", "yeah", "wait", "actually", "basically",
        "honestly", "literally", "look", "speaker", "host", "facilitator",
    ];
    let words: Vec<&str> = orig_trimmed.split_whitespace().collect();
    for (i, word) in words.iter().enumerate() {
        let clean_word: String = word.chars().filter(|c| c.is_alphabetic()).collect();
        if clean_word.len() > 2 && clean_word.chars().next().is_some_and(|c| c.is_uppercase()) {
            let lower = clean_word.to_lowercase();
            if FILLER_CAPS.contains(&lower.as_str()) {
                continue;
            }
            let is_sentence_start = i == 0
                || words[i - 1].ends_with('.')
                || words[i - 1].ends_with('?')
                || words[i - 1].ends_with('!');
            if !is_sentence_start {
                let enh_alpha_lower: String = enh_trimmed
                    .chars()
                    .filter(|c| c.is_alphabetic() || c.is_whitespace())
                    .collect::<String>()
                    .to_lowercase();
                if !enh_trimmed.to_lowercase().contains(&lower) && !enh_alpha_lower.contains(&lower) {
                    return Err(format!("Missing proper noun '{}' in enhanced output", clean_word));
                }
            }
        }
    }

    // 4. Character script preservation check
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

    if cleaned.starts_with("```") {
        if let Some(idx) = cleaned.find('\n') {
            cleaned = &cleaned[idx + 1..];
        }
        if let Some(idx) = cleaned.rfind("```") {
            cleaned = &cleaned[..idx];
        }
        cleaned = cleaned.trim();
    }

    let start = cleaned.find('[').ok_or("No JSON array start '[' found")?;
    let end = cleaned.rfind(']').ok_or("No JSON array end ']' found")?;
    let json_slice = &cleaned[start..=end];

    let items: Vec<EnhanceSegmentItem> = serde_json::from_str(json_slice)
        .map_err(|e| format!("Failed to parse JSON items: {}", e))?;

    let mut map = HashMap::new();
    for it in items {
        map.insert(it.id, it.text);
    }

    for id in expected_ids {
        if !map.contains_key(id) {
            return Err(format!("Missing ID '{}' in LLM response", id));
        }
    }

    Ok(map)
}

/// Tolerant batch JSON parser for live Enhance LLM replies:
/// Accepts arrays `[...]` or wrapper objects (`{"segments":[...]}`, `{"items":[...]}`),
/// ignores extra wrapper prose/fences, and treats omitted expected IDs as unchanged
/// instead of discarding the entire batch when the LLM only outputs modified lines.
pub fn parse_batch_json_tolerant(
    raw: &str,
    chunk: &[EnhanceSegmentItem],
) -> Result<HashMap<String, String>, String> {
    // Strip <think>...</think> reasoning blocks emitted by local reasoning models (e.g. Qwen 3.5)
    let think_re = Regex::new(r"(?is)<think>.*?</think>").unwrap();
    let stripped = think_re.replace_all(raw, "");
    let mut cleaned = stripped.trim();
    if cleaned.starts_with("```") {
        if let Some(idx) = cleaned.find('\n') {
            cleaned = &cleaned[idx + 1..];
        }
        if let Some(idx) = cleaned.rfind("```") {
            cleaned = &cleaned[..idx];
        }
        cleaned = cleaned.trim();
    }

    let extract_items_from_array = |arr: &[serde_json::Value]| -> Vec<EnhanceSegmentItem> {
        let mut parsed = Vec::new();
        for entry in arr {
            let Some(obj) = entry.as_object() else { continue };
            let id_val = obj
                .get("id")
                .or_else(|| obj.get("segment_id"))
                .or_else(|| obj.get("segmentId"));
            let id_str = match id_val {
                Some(serde_json::Value::String(s)) => s.clone(),
                Some(serde_json::Value::Number(n)) => n.to_string(),
                _ => continue,
            };
            let text_str = obj
                .get("text")
                .or_else(|| obj.get("enhanced_text"))
                .or_else(|| obj.get("enhancedText"))
                .or_else(|| obj.get("enhanced"))
                .or_else(|| obj.get("cleaned"))
                .and_then(|v| v.as_str())
                .map(ToString::to_string);
            if let Some(text) = text_str {
                parsed.push(EnhanceSegmentItem { id: id_str, text });
            }
        }
        parsed
    };

    let items: Vec<EnhanceSegmentItem> = if let (Some(start), Some(end)) = (cleaned.find('['), cleaned.rfind(']')) {
        if start < end {
            let arr_val: Vec<serde_json::Value> = serde_json::from_str(&cleaned[start..=end])
                .map_err(|e| format!("Failed to parse JSON items: {}", e))?;
            extract_items_from_array(&arr_val)
        } else {
            return Err("Malformed JSON array bounds".to_string());
        }
    } else if let (Some(start), Some(end)) = (cleaned.find('{'), cleaned.rfind('}')) {
        let val: serde_json::Value = serde_json::from_str(&cleaned[start..=end])
            .map_err(|e| format!("Failed to parse JSON object: {}", e))?;
        if let Some(arr) = val
            .get("segments")
            .or_else(|| val.get("items"))
            .or_else(|| val.get("results"))
            .and_then(|v| v.as_array())
        {
            extract_items_from_array(arr)
        } else if let Some(obj) = val.as_object() {
            obj.iter()
                .filter_map(|(k, v)| {
                    v.as_str().map(|txt| EnhanceSegmentItem {
                        id: k.clone(),
                        text: txt.to_string(),
                    })
                })
                .collect()
        } else {
            return Err("No JSON array found in LLM response".to_string());
        }
    } else {
        return Err("No JSON array '[' found".to_string());
    };

    let expected_set: std::collections::HashSet<&str> = chunk.iter().map(|s| s.id.as_str()).collect();
    let mut map = HashMap::new();
    let mut matched_expected = 0usize;
    for it in items {
        if expected_set.contains(it.id.as_str()) {
            matched_expected += 1;
            map.insert(it.id, it.text);
        }
    }

    if matched_expected == 0 && !chunk.is_empty() {
        return Err("LLM response contained zero matching segment IDs".to_string());
    }

    // Preserve original/prepass text for any unchanged IDs omitted by the model
    for item in chunk {
        map.entry(item.id.clone()).or_insert_with(|| item.text.clone());
    }

    Ok(map)
}

#[derive(Debug, Clone)]
pub struct ChunkOutcome {
    pub chunk_index: usize,
    pub map: Option<HashMap<String, String>>,
    pub error: Option<EnhanceError>,
}

/// Executes chunks concurrently using a Tokio semaphore up to `concurrency` workers,
/// honoring per-chunk timeout, hard overall job timeout, and cancellation.
pub async fn run_chunks_with_concurrency<F, Fut>(
    chunks: Vec<(usize, Vec<EnhanceSegmentItem>)>,
    concurrency: usize,
    per_chunk_timeout: Duration,
    hard_job_timeout: Duration,
    cancel_token: CancellationToken,
    worker_fn: F,
    mut on_chunk_complete: impl FnMut(ChunkOutcome),
) -> (bool, Option<EnhanceError>)
where
    F: Fn(Vec<EnhanceSegmentItem>, CancellationToken) -> Fut + Send + Sync + 'static,
    Fut: std::future::Future<Output = Result<HashMap<String, String>, EnhanceError>> + Send + 'static,
{
    let sem = Arc::new(Semaphore::new(concurrency.max(1)));
    let worker = Arc::new(worker_fn);
    let mut join_set: JoinSet<ChunkOutcome> = JoinSet::new();

    for (idx, chunk) in chunks {
        let sem_clone = Arc::clone(&sem);
        let worker_clone = Arc::clone(&worker);
        let token_clone = cancel_token.clone();
        join_set.spawn(async move {
            let permit = match sem_clone.acquire_owned().await {
                Ok(p) => p,
                Err(_) => {
                    return ChunkOutcome {
                        chunk_index: idx,
                        map: None,
                        error: Some(EnhanceError {
                            code: "cancelled".into(),
                            message: "Enhance semaphore closed".into(),
                        }),
                    };
                }
            };
            if token_clone.is_cancelled() {
                drop(permit);
                return ChunkOutcome {
                    chunk_index: idx,
                    map: None,
                    error: Some(EnhanceError {
                        code: "cancelled".into(),
                        message: "Enhance operation was cancelled".into(),
                    }),
                };
            }

            let fut = worker_clone(chunk, token_clone.clone());
            let res = tokio::time::timeout(per_chunk_timeout, fut).await;
            drop(permit);

            match res {
                Ok(Ok(map)) => ChunkOutcome {
                    chunk_index: idx,
                    map: Some(map),
                    error: None,
                },
                Ok(Err(err)) => ChunkOutcome {
                    chunk_index: idx,
                    map: None,
                    error: Some(err),
                },
                Err(_) => ChunkOutcome {
                    chunk_index: idx,
                    map: None,
                    error: Some(EnhanceError {
                        code: "timeout".into(),
                        message: format!("Chunk timed out after {}s", per_chunk_timeout.as_secs()),
                    }),
                },
            }
        });
    }

    let deadline = tokio::time::sleep(hard_job_timeout);
    tokio::pin!(deadline);

    let mut partial_timeout = false;
    let mut first_fatal_error: Option<EnhanceError> = None;

    loop {
        if join_set.is_empty() {
            break;
        }
        tokio::select! {
            _ = &mut deadline => {
                partial_timeout = true;
                cancel_token.cancel();
                join_set.abort_all();
                break;
            }
            maybe_res = join_set.join_next() => {
                match maybe_res {
                    Some(Ok(outcome)) => {
                        if let Some(ref err) = outcome.error {
                            if err.code == "invalid_key" || err.code == "quota" || err.code == "offline" {
                                if first_fatal_error.is_none() {
                                    first_fatal_error = Some(err.clone());
                                }
                                cancel_token.cancel();
                            } else if first_fatal_error.is_none() && outcome.map.is_none() {
                                first_fatal_error = Some(err.clone());
                            }
                        }
                        on_chunk_complete(outcome);
                    }
                    Some(Err(_join_err)) => {}
                    None => break,
                }
            }
        }
    }

    (partial_timeout, first_fatal_error)
}

fn classify_llm_error(err_str: &str) -> EnhanceError {
    let lower = err_str.to_lowercase();
    let code = if lower.contains("cancel") {
        "cancelled"
    } else if lower.contains("401") || lower.contains("403") || lower.contains("api key") || lower.contains("unauthorized") {
        "invalid_key"
    } else if lower.contains("429") || lower.contains("quota") || lower.contains("rate limit") {
        "quota"
    } else if lower.contains("offline") || lower.contains("network") || lower.contains("connection refused") {
        "offline"
    } else if lower.contains("timed out") || lower.contains("timeout") {
        "timeout"
    } else {
        "model_error"
    };
    EnhanceError {
        code: code.into(),
        message: err_str.to_string(),
    }
}

/// Enhances transcript segments for a meeting in parallel using default LLM
#[tauri::command]
pub async fn transcript_enhance<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    meeting_id: String,
    options: Option<EnhanceOptions>,
) -> Result<TranscriptEnhanceResult, EnhanceError> {
    let start_instant = Instant::now();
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

    let is_local = llm_status.provider == "builtin-ai" || llm_status.provider == "ollama";
    // Local sidecar / Ollama serves smaller chunks faster and without stdin/stdout interleaving
    let concurrency = if is_local { 1 } else { 4 };
    let max_chunk_segments = options
        .and_then(|o| o.batch_size)
        .unwrap_or(if is_local { 8 } else { 40 })
        .clamp(4, 50);
    let max_chunk_tokens = if is_local { 450 } else { 1800 };
    let per_chunk_timeout = Duration::from_secs(if is_local { 45 } else { 20 });
    let hard_job_timeout = Duration::from_secs(if is_local { 180 } else { 90 });
    let fast_model = resolve_fast_enhance_model(&llm_status.provider, &llm_status.model);

    let http_client = reqwest::Client::builder()
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(|e| EnhanceError {
            code: "internal_error".into(),
            message: e.to_string(),
        })?;

    let app_data_dir = app.path().app_data_dir().ok();
    let endpoint = llm_status.endpoint.clone();
    let job_id = uuid::Uuid::new_v4().to_string();
    let mut progress_tracker = WeightedProgressTracker::new(&job_id, &ENHANCE_PIPELINE_PHASES);
    let init_prog = progress_tracker.advance("reading", 100, "Inspecting transcript segments", false);
    let _ = app.emit(
        "transcript_enhance_progress",
        EnhanceProgressEvent {
            job_id: job_id.clone(),
            meeting_id: meeting_id.clone(),
            done: 0,
            total: total_segments,
            changed_count: 0,
            partial_segments: None,
            phase: init_prog.phase,
            phase_percent: init_prog.phase_percent,
            overall_percent: init_prog.overall_percent,
            message: init_prog.message,
            elapsed_ms: init_prog.elapsed_ms,
        },
    );

    // 4. Local pre-pass + text-hash cache lookup
    let cache = get_enhance_cache();
    let mut final_map: HashMap<String, EnhanceSegmentResult> = HashMap::with_capacity(total_segments);
    let mut llm_queue: Vec<EnhanceSegmentItem> = Vec::new();
    let mut done_count = 0usize;
    let mut changed_count = 0usize;
    let mut kept_original_count = 0usize;
    let mut local_updated_segments: Vec<EnhanceSegmentResult> = Vec::new();

    for seg in &transcripts {
        let orig = seg.transcript.clone();
        let pre = local_cleanup_prepass(&orig);
        let key = cache_key(&fast_model, &pre);

        if let Some(cached) = cache.get(&key) {
            let enh = cached.value().clone();
            let res = if enh != orig {
                match check_safety(&orig, &enh) {
                    Ok(()) => {
                        changed_count += 1;
                        EnhanceSegmentResult {
                            id: seg.id.clone(),
                            original_text: orig.clone(),
                            enhanced_text: enh,
                            changed: true,
                            reason_kept: None,
                        }
                    }
                    Err(reason) => {
                        kept_original_count += 1;
                        EnhanceSegmentResult {
                            id: seg.id.clone(),
                            original_text: orig.clone(),
                            enhanced_text: orig.clone(),
                            changed: false,
                            reason_kept: Some(reason),
                        }
                    }
                }
            } else {
                EnhanceSegmentResult {
                    id: seg.id.clone(),
                    original_text: orig.clone(),
                    enhanced_text: orig.clone(),
                    changed: false,
                    reason_kept: None,
                }
            };
            done_count += 1;
            if res.changed {
                local_updated_segments.push(res.clone());
            }
            final_map.insert(seg.id.clone(), res);
            continue;
        }

        if !needs_llm_enhance(&pre) {
            let res = if pre != orig {
                match check_safety(&orig, &pre) {
                    Ok(()) => {
                        changed_count += 1;
                        EnhanceSegmentResult {
                            id: seg.id.clone(),
                            original_text: orig.clone(),
                            enhanced_text: pre,
                            changed: true,
                            reason_kept: None,
                        }
                    }
                    Err(reason) => {
                        kept_original_count += 1;
                        EnhanceSegmentResult {
                            id: seg.id.clone(),
                            original_text: orig.clone(),
                            enhanced_text: orig.clone(),
                            changed: false,
                            reason_kept: Some(reason),
                        }
                    }
                }
            } else {
                EnhanceSegmentResult {
                    id: seg.id.clone(),
                    original_text: orig.clone(),
                    enhanced_text: orig.clone(),
                    changed: false,
                    reason_kept: None,
                }
            };
            done_count += 1;
            if res.changed {
                local_updated_segments.push(res.clone());
            }
            final_map.insert(seg.id.clone(), res);
        } else {
            llm_queue.push(EnhanceSegmentItem {
                id: seg.id.clone(),
                text: pre,
            });
        }
    }

    if done_count > 0 {
        let phase_pct = ((done_count * 100) / total_segments.max(1)).min(100) as u8;
        let prog = progress_tracker.advance(
            "enhancing",
            phase_pct,
            format!("Enhancing {}/{}", done_count, total_segments),
            false,
        );
        let _ = app.emit(
            "transcript_enhance_progress",
            EnhanceProgressEvent {
                job_id: job_id.clone(),
                meeting_id: meeting_id.clone(),
                done: done_count,
                total: total_segments,
                changed_count,
                partial_segments: if local_updated_segments.is_empty() {
                    None
                } else {
                    Some(local_updated_segments)
                },
                phase: prog.phase,
                phase_percent: prog.phase_percent,
                overall_percent: prog.overall_percent,
                message: prog.message,
                elapsed_ms: prog.elapsed_ms,
            },
        );
    }

    // Use short numeric aliases ("1", "2", ...) for the LLM prompt so long scoped IDs
    // never consume extra tokens or get altered by small local models.
    let mut alias_to_real_id: HashMap<String, String> = HashMap::with_capacity(llm_queue.len());
    let aliased_queue: Vec<EnhanceSegmentItem> = llm_queue
        .iter()
        .enumerate()
        .map(|(i, item)| {
            let alias = (i + 1).to_string();
            alias_to_real_id.insert(alias.clone(), item.id.clone());
            EnhanceSegmentItem {
                id: alias,
                text: item.text.clone(),
            }
        })
        .collect();

    // 5. Parallel chunk execution for segments needing LLM cleanup
    let raw_chunks = chunk_segments_for_enhance(&aliased_queue, max_chunk_segments, max_chunk_tokens);
    let indexed_chunks: Vec<(usize, Vec<EnhanceSegmentItem>)> =
        raw_chunks.iter().cloned().enumerate().collect();

    let system_prompt = "Transcript cleanup assistant. Clean raw speech-to-text segments in their original language (never translate). Fix punctuation, capitalization, spelling, homophones, and speech recognition typos ONLY. Preserve original meaning, numbers, names, and short segment IDs. No commentary or thinking blocks. Output strict JSON array ONLY: [{\"id\":\"1\",\"text\":\"...\"}].";

    let mut orig_by_id: HashMap<String, (String, String)> = HashMap::new();
    for seg in &transcripts {
        orig_by_id.insert(
            seg.id.clone(),
            (seg.transcript.clone(), local_cleanup_prepass(&seg.transcript)),
        );
    }

    let mut succeeded_chunks = 0usize;
    let total_chunks = indexed_chunks.len();

    let (partial_timeout, first_fatal_err) = if total_chunks > 0 {
        let shared_client = Arc::new(http_client);
        let shared_provider = Arc::new(provider);
        let shared_model = Arc::new(fast_model.clone());
        let shared_key = Arc::new(api_key);
        let shared_endpoint = Arc::new(endpoint);
        let shared_app_dir = Arc::new(app_data_dir);
        let shared_mid = Arc::new(meeting_id.clone());

        run_chunks_with_concurrency(
            indexed_chunks,
            concurrency,
            per_chunk_timeout,
            hard_job_timeout,
            cancel_token.clone(),
            move |chunk, token| {
                let client = Arc::clone(&shared_client);
                let provider = Arc::clone(&shared_provider);
                let model = Arc::clone(&shared_model);
                let key = Arc::clone(&shared_key);
                let ep = Arc::clone(&shared_endpoint);
                let dir = Arc::clone(&shared_app_dir);
                let mid = Arc::clone(&shared_mid);
                async move {
                    let est_tokens: usize = chunk.iter().map(|s| estimate_item_tokens(&s.text)).sum();
                    let max_out_tokens = (est_tokens * 2).clamp(256, 1400) as u32;
                    let user_prompt = serde_json::to_string(&chunk).unwrap_or_default();

                    for attempt in 0..2 {
                        if token.is_cancelled() {
                            return Err(EnhanceError {
                                code: "cancelled".into(),
                                message: "Enhance operation was cancelled".into(),
                            });
                        }
                        let ollama_ep = if *provider == LLMProvider::Ollama {
                            ep.as_deref()
                        } else {
                            None
                        };
                        let custom_ep = if *provider == LLMProvider::CustomOpenAI {
                            ep.as_deref()
                        } else {
                            None
                        };

                        let res = generate_summary(
                            &client,
                            &provider,
                            &model,
                            &key,
                            system_prompt,
                            &user_prompt,
                            ollama_ep,
                            custom_ep,
                            Some(max_out_tokens),
                            Some(0.05),
                            None,
                            dir.as_ref().as_ref(),
                            Some(&token),
                        )
                        .await;

                        match res {
                            Ok(comp) => match parse_batch_json_tolerant(&comp.content, &chunk) {
                                Ok(map) => return Ok(map),
                                Err(parse_err) => {
                                    warn!(
                                        "[Enhance] Chunk attempt {} JSON parse issue for {}: {}",
                                        attempt + 1,
                                        mid,
                                        parse_err
                                    );
                                }
                            },
                            Err(err_str) => return Err(classify_llm_error(&err_str)),
                        }
                    }

                    Err(EnhanceError {
                        code: "parse_error".into(),
                        message: "LLM returned invalid JSON twice for chunk".into(),
                    })
                }
            },
            |outcome| {
                if let Some(map) = outcome.map {
                    succeeded_chunks += 1;
                    let mut stream_updates: Vec<EnhanceSegmentResult> = Vec::new();
                    if let Some(chunk) = raw_chunks.get(outcome.chunk_index) {
                        for item in chunk {
                            let real_id = alias_to_real_id
                                .get(&item.id)
                                .cloned()
                                .unwrap_or_else(|| item.id.clone());
                            if final_map.contains_key(&real_id) {
                                continue;
                            }
                            let Some((orig, pre)) = orig_by_id.get(&real_id) else {
                                continue;
                            };
                            let seg_res = match map.get(&item.id) {
                                Some(enh) if enh != orig => match check_safety(orig, enh) {
                                    Ok(()) => {
                                        cache.insert(cache_key(&fast_model, pre), enh.clone());
                                        changed_count += 1;
                                        EnhanceSegmentResult {
                                            id: real_id.clone(),
                                            original_text: orig.clone(),
                                            enhanced_text: enh.clone(),
                                            changed: true,
                                            reason_kept: None,
                                        }
                                    }
                                    Err(reason) => {
                                        kept_original_count += 1;
                                        EnhanceSegmentResult {
                                            id: real_id.clone(),
                                            original_text: orig.clone(),
                                            enhanced_text: orig.clone(),
                                            changed: false,
                                            reason_kept: Some(reason),
                                        }
                                    }
                                },
                                Some(_) => EnhanceSegmentResult {
                                    id: real_id.clone(),
                                    original_text: orig.clone(),
                                    enhanced_text: orig.clone(),
                                    changed: false,
                                    reason_kept: None,
                                },
                                None => {
                                    kept_original_count += 1;
                                    EnhanceSegmentResult {
                                        id: real_id.clone(),
                                        original_text: orig.clone(),
                                        enhanced_text: orig.clone(),
                                        changed: false,
                                        reason_kept: Some("Segment omitted in response".into()),
                                    }
                                }
                            };
                            done_count += 1;
                            if seg_res.changed {
                                stream_updates.push(seg_res.clone());
                            }
                            final_map.insert(real_id, seg_res);
                        }
                    }

                    let phase_pct = ((done_count * 100) / total_segments.max(1)).min(100) as u8;
                    let prog = progress_tracker.advance(
                        "enhancing",
                        phase_pct,
                        format!("Enhancing {}/{}", done_count.min(total_segments), total_segments),
                        false,
                    );
                    let _ = app.emit(
                        "transcript_enhance_progress",
                        EnhanceProgressEvent {
                            job_id: job_id.clone(),
                            meeting_id: meeting_id.clone(),
                            done: done_count.min(total_segments),
                            total: total_segments,
                            changed_count,
                            partial_segments: if stream_updates.is_empty() {
                                None
                            } else {
                                Some(stream_updates)
                            },
                            phase: prog.phase,
                            phase_percent: prog.phase_percent,
                            overall_percent: prog.overall_percent,
                            message: prog.message,
                            elapsed_ms: prog.elapsed_ms,
                        },
                    );
                }
            },
        )
        .await
    } else {
        (false, None)
    };

    // If zero LLM chunks succeeded when LLM chunks were needed AND a fatal auth/offline/quota error hit -> return error
    if total_chunks > 0 && succeeded_chunks == 0 && !partial_timeout {
        if let Some(fatal) = first_fatal_err {
            return Err(fatal);
        }
    }

    // Fill any uncompleted segments (e.g. timed-out chunks) with their safe local-prepass or original
    let mut all_results: Vec<EnhanceSegmentResult> = Vec::with_capacity(total_segments);
    for seg in &transcripts {
        if let Some(res) = final_map.remove(&seg.id) {
            all_results.push(res);
        } else {
            let orig = seg.transcript.clone();
            let pre = local_cleanup_prepass(&orig);
            let fallback_res = if partial_timeout && pre != orig && check_safety(&orig, &pre).is_ok() {
                changed_count += 1;
                EnhanceSegmentResult {
                    id: seg.id.clone(),
                    original_text: orig,
                    enhanced_text: pre,
                    changed: true,
                    reason_kept: None,
                }
            } else {
                kept_original_count += 1;
                EnhanceSegmentResult {
                    id: seg.id.clone(),
                    original_text: orig.clone(),
                    enhanced_text: orig,
                    changed: false,
                    reason_kept: Some(if partial_timeout {
                        "Kept original (partial timeout)".into()
                    } else {
                        "Kept original".into()
                    }),
                }
            };
            all_results.push(fallback_res);
        }
    }

    let save_prog = progress_tracker.advance("saving", 50, "Saving enhanced transcript", false);
    let _ = app.emit(
        "transcript_enhance_progress",
        EnhanceProgressEvent {
            job_id: job_id.clone(),
            meeting_id: meeting_id.clone(),
            done: total_segments,
            total: total_segments,
            changed_count,
            partial_segments: None,
            phase: save_prog.phase,
            phase_percent: save_prog.phase_percent,
            overall_percent: save_prog.overall_percent,
            message: save_prog.message,
            elapsed_ms: save_prog.elapsed_ms,
        },
    );

    // 6. Targeted DB update preserving original_text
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
                 WHERE id = ? AND meeting_id = ?",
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

    let done_prog = progress_tracker.finish(format!("Enhanced {} lines", changed_count));
    let _ = app.emit(
        "transcript_enhance_progress",
        EnhanceProgressEvent {
            job_id: job_id.clone(),
            meeting_id: meeting_id.clone(),
            done: total_segments,
            total: total_segments,
            changed_count,
            partial_segments: None,
            phase: done_prog.phase,
            phase_percent: done_prog.phase_percent,
            overall_percent: done_prog.overall_percent,
            message: done_prog.message,
            elapsed_ms: done_prog.elapsed_ms,
        },
    );

    let elapsed_ms = start_instant.elapsed().as_millis() as u64;
    info!(
        "[Enhance] Completed for meeting {} in {}ms (model={}, partial_timeout={}): {}/{} enhanced",
        meeting_id, elapsed_ms, fast_model, partial_timeout, changed_count, total_segments
    );

    Ok(TranscriptEnhanceResult {
        meeting_id,
        total_segments,
        changed_count,
        kept_original_count,
        segments: all_results,
        elapsed_ms,
        partial_timeout,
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
    use crate::database::manager::DatabaseManager;
    use crate::summary::ai_provider_store::{clear_cached_health_state, AI_HEALTH_TEST_LOCK};
    use tauri::Manager;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    #[test]
    fn transcript_enhancement_cache_key_keeps_the_stable_sha256_encoding() {
        assert_eq!(
            cache_key("model", "transcript"),
            "dce90a86dd2c105a4c84289e25891badaea8df5696a56d56c181ec64f3faf712"
        );
    }

    async fn test_app() -> (tempfile::TempDir, tauri::App<tauri::test::MockRuntime>) {
        let dir = tempfile::tempdir().unwrap();
        let db = DatabaseManager::new(
            dir.path().join("app.sqlite").to_str().unwrap(),
            dir.path().join("legacy.db").to_str().unwrap(),
        )
        .await
        .unwrap();
        let app = tauri::test::mock_app();
        app.manage(crate::state::AppState { db_manager: db });
        let pool = app.state::<crate::state::AppState>().db_manager.pool().clone();
        sqlx::query("INSERT OR REPLACE INTO settings (id, provider, model, whisperModel, ollamaEndpoint) VALUES ('1', 'ollama', 'llama3', 'base', 'http://127.0.0.1:11434')")
            .execute(&pool)
            .await
            .unwrap();
        (dir, app)
    }

    async fn insert_meeting(app: &tauri::App<tauri::test::MockRuntime>, meeting_id: &str) {
        let pool = app.state::<crate::state::AppState>().db_manager.pool().clone();
        sqlx::query("INSERT INTO meetings (id, title, created_at, updated_at) VALUES (?, 'Coverage test', '2026-12-09T00:00:00Z', '2026-12-09T00:00:00Z')")
            .bind(meeting_id)
            .execute(&pool)
            .await
            .unwrap();
    }

    async fn insert_segment(
        app: &tauri::App<tauri::test::MockRuntime>,
        meeting_id: &str,
        segment_id: &str,
        text: &str,
    ) {
        let pool = app.state::<crate::state::AppState>().db_manager.pool().clone();
        sqlx::query("INSERT INTO transcripts (id, meeting_id, transcript, timestamp) VALUES (?, ?, ?, '00:00')")
            .bind(segment_id)
            .bind(meeting_id)
            .bind(text)
            .execute(&pool)
            .await
            .unwrap();
    }

    #[tokio::test]
    async fn transcript_enhance_sends_dirty_segments_to_custom_provider_and_persists_safe_result() {
        let _health_guard = AI_HEALTH_TEST_LOCK.lock().await;
        clear_cached_health_state();
        let (_dir, app) = test_app().await;
        let pool = app.state::<AppState>().db_manager.pool().clone();
        let response = r#"[{"id":"1","text":"We agreed to review the migration plan carefully."}]"#;
        let (endpoint, server) = serve_custom_openai_completion(response).await;
        sqlx::query(
            "UPDATE settings SET provider = 'custom-openai', model = 'coverage-custom-model', ollamaEndpoint = ? WHERE id = '1'",
        )
        .bind(&endpoint)
        .execute(&pool)
        .await
        .unwrap();
        insert_meeting(&app, "enhance-custom-provider").await;
        insert_segment(
            &app,
            "enhance-custom-provider",
            "enhance-segment-1",
            "we agreed to review the migration plan carefully",
        )
        .await;

        let result = transcript_enhance(
            app.handle().clone(),
            app.state::<AppState>(),
            "enhance-custom-provider".into(),
            Some(EnhanceOptions { batch_size: Some(4) }),
        )
        .await
        .unwrap();
        let request = server.await.unwrap().to_ascii_lowercase();
        assert!(request.starts_with("post /v1/chat/completions http/1.1"));
        assert!(request.contains("coverage-custom-model"));
        assert_eq!(result.total_segments, 1);
        assert_eq!(result.changed_count, 1);
        assert_eq!(
            result.segments[0].enhanced_text,
            "We agreed to review the migration plan carefully."
        );

        let row = sqlx::query_as::<_, Transcript>("SELECT * FROM transcripts WHERE id = ?")
            .bind("enhance-segment-1")
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(
            row.original_text.as_deref(),
            Some("we agreed to review the migration plan carefully")
        );
        assert_eq!(row.transcript, "We agreed to review the migration plan carefully.");
        assert_eq!(row.enhanced, Some(1));
        assert!(get_jobs_map()
            .lock()
            .unwrap()
            .get("enhance-custom-provider")
            .is_none());
        clear_cached_health_state();
    }

    async fn serve_custom_openai_completion(
        content: &'static str,
    ) -> (String, tokio::task::JoinHandle<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            let (mut stream, _) = listener.accept().await.unwrap();
            let mut request = Vec::new();
            let mut buffer = [0_u8; 4096];
            loop {
                let read = stream.read(&mut buffer).await.unwrap();
                if read == 0 {
                    break;
                }
                request.extend_from_slice(&buffer[..read]);
                if let Some(header_end) = request.windows(4).position(|w| w == b"\r\n\r\n") {
                    let headers = String::from_utf8_lossy(&request[..header_end]);
                    let body_len = headers
                        .lines()
                        .find_map(|line| {
                            let (name, value) = line.split_once(':')?;
                            name.eq_ignore_ascii_case("content-length")
                                .then(|| value.trim().parse::<usize>().ok())
                                .flatten()
                        })
                        .unwrap_or(0);
                    if request.len() >= header_end + 4 + body_len {
                        break;
                    }
                }
            }
            let captured = String::from_utf8_lossy(&request).into_owned();
            let body = serde_json::json!({
                "choices": [{"message": {"content": content}}]
            })
            .to_string();
            let response = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            stream.write_all(response.as_bytes()).await.unwrap();
            captured
        });
        (format!("http://{address}/v1"), server)
    }

    #[test]
    fn test_local_cleanup_prepass_normalizes_spaces_stutters_and_caps() {
        let raw = "  the  the deployment went went live at   3pm today  i will monitor it. next step is docs ";
        let cleaned = local_cleanup_prepass(raw);
        assert_eq!(
            cleaned,
            "The deployment went went live at 3pm today I will monitor it. Next step is docs"
        );
    }

    #[test]
    fn test_needs_llm_enhance_skips_already_clean_sentences() {
        assert!(!needs_llm_enhance("Okay."));
        assert!(!needs_llm_enhance("Thank you."));
        assert!(needs_llm_enhance("We agreed to launch on Friday."));
        assert!(needs_llm_enhance("we agreed to launch on friday"));
        assert!(needs_llm_enhance("Okay uh let us review this."));
    }

    #[test]
    fn test_resolve_fast_enhance_model_prefers_fast_variants() {
        assert_eq!(
            resolve_fast_enhance_model("gemini", "gemini-2.5-pro"),
            "gemini-2.5-flash"
        );
        assert_eq!(
            resolve_fast_enhance_model("gemini", "gemini-2.5-flash"),
            "gemini-2.5-flash"
        );
        assert_eq!(
            resolve_fast_enhance_model("openai", "gpt-4o"),
            "gpt-4o-mini"
        );
        assert_eq!(
            resolve_fast_enhance_model("claude", "claude-3-7-sonnet"),
            "claude-3-5-haiku-latest"
        );
    }

    #[test]
    fn test_chunk_segments_bounds_40_segments_or_1800_tokens() {
        let items: Vec<EnhanceSegmentItem> = (0..105)
            .map(|i| EnhanceSegmentItem {
                id: format!("id-{}", i),
                text: "short spoken segment line without punctuation".to_string(),
            })
            .collect();
        let chunks = chunk_segments_for_enhance(&items, 40, 1800);
        assert!(chunks.len() >= 3);
        for c in &chunks {
            assert!(c.len() <= 40);
        }
        let flat_len: usize = chunks.iter().map(|c| c.len()).sum();
        assert_eq!(flat_len, 105);
    }

    #[tokio::test]
    async fn test_parallel_enhance_stub_benchmark_10_50_200_segments() {
        async fn run_stub_for(n: usize) -> u128 {
            let items: Vec<EnhanceSegmentItem> = (0..n)
                .map(|i| EnhanceSegmentItem {
                    id: format!("s-{}", i),
                    text: "raw transcript line needing punctuation cleanup".to_string(),
                })
                .collect();
            let raw_chunks = chunk_segments_for_enhance(&items, 40, 1800);
            let indexed: Vec<(usize, Vec<EnhanceSegmentItem>)> =
                raw_chunks.into_iter().enumerate().collect();
            let t0 = Instant::now();
            let mut completed = 0usize;
            let (partial_timeout, fatal) = run_chunks_with_concurrency(
                indexed,
                4,
                Duration::from_secs(20),
                Duration::from_secs(60),
                CancellationToken::new(),
                |chunk, _tok| async move {
                    // Simulated 350ms network/LLM latency per chunk
                    tokio::time::sleep(Duration::from_millis(350)).await;
                    let mut m = HashMap::new();
                    for item in chunk {
                        m.insert(item.id, format!("{}.", item.text));
                    }
                    Ok(m)
                },
                |outcome| {
                    if outcome.map.is_some() {
                        completed += 1;
                    }
                },
            )
            .await;
            assert!(!partial_timeout);
            assert!(fatal.is_none());
            assert!(completed >= 1);
            t0.elapsed().as_millis()
        }

        let ms_10 = run_stub_for(10).await;   // 1 chunk -> ~350ms
        let ms_50 = run_stub_for(50).await;   // 2 chunks parallel -> ~350ms (not 700ms!)
        let ms_200 = run_stub_for(200).await; // 5 chunks @ conc 4 -> 2 waves ~700ms (not 1750ms!)

        println!(
            "[Benchmark Stub 350ms/chunk] 10 segs={}ms, 50 segs={}ms, 200 segs={}ms",
            ms_10, ms_50, ms_200
        );
        assert!(ms_50 < 650, "50 segments should execute 2 chunks in parallel (<650ms, got {}ms)", ms_50);
        assert!(ms_200 < 1200, "200 segments should finish in 2 parallel waves (<1200ms, got {}ms)", ms_200);
    }

    #[tokio::test]
    async fn test_hard_timeout_keeps_partial_completed_chunks() {
        let items: Vec<EnhanceSegmentItem> = (0..80)
            .map(|i| EnhanceSegmentItem {
                id: format!("p-{}", i),
                text: "segment text needing enhancement".to_string(),
            })
            .collect();
        let raw_chunks = chunk_segments_for_enhance(&items, 40, 1800);
        assert_eq!(raw_chunks.len(), 2);
        let indexed: Vec<(usize, Vec<EnhanceSegmentItem>)> =
            raw_chunks.into_iter().enumerate().collect();
        let mut completed = 0usize;
        let (partial_timeout, _) = run_chunks_with_concurrency(
            indexed,
            2,
            Duration::from_secs(5),
            Duration::from_millis(250),
            CancellationToken::new(),
            |chunk, _tok| async move {
                if chunk[0].id == "p-0" {
                    tokio::time::sleep(Duration::from_millis(40)).await;
                } else {
                    tokio::time::sleep(Duration::from_secs(2)).await;
                }
                let mut m = HashMap::new();
                for item in chunk {
                    m.insert(item.id, "Enhanced line.".to_string());
                }
                Ok(m)
            },
            |outcome| {
                if outcome.map.is_some() {
                    completed += 1;
                }
            },
        )
        .await;

        assert!(partial_timeout);
        assert_eq!(completed, 1);
    }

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
    fn test_parse_batch_json_tolerant_preserves_omitted_ids_and_wrapped_objects() {
        let chunk = vec![
            EnhanceSegmentItem {
                id: "seg-1".to_string(),
                text: "First line.".to_string(),
            },
            EnhanceSegmentItem {
                id: "seg-2".to_string(),
                text: "Second line untouched.".to_string(),
            },
        ];
        // LLM omits unchanged seg-2
        let sparse = r#"[{"id": "seg-1", "text": "First line fixed."}]"#;
        let map = parse_batch_json_tolerant(sparse, &chunk).unwrap();
        assert_eq!(map.get("seg-1").unwrap(), "First line fixed.");
        assert_eq!(map.get("seg-2").unwrap(), "Second line untouched.");

        // LLM wraps array inside object
        let wrapped = r#"{"segments": [{"id": "seg-1", "text": "First line fixed."}]}"#;
        let map2 = parse_batch_json_tolerant(wrapped, &chunk).unwrap();
        assert_eq!(map2.get("seg-1").unwrap(), "First line fixed.");
        assert_eq!(map2.get("seg-2").unwrap(), "Second line untouched.");
    }

    #[test]
    fn test_safety_check_allows_filler_cap_cleanup() {
        let orig = "so yeah Well we launched Minomeet on Friday";
        let enh = "So we launched Minomeet on Friday.";
        assert!(check_safety(orig, enh).is_ok());
    }

    #[test]
    fn test_parse_batch_json_with_code_fence() {
        let raw = "```json\n[\n  {\"id\": \"1\", \"text\": \"Cleaned text.\"} \n]\n```";
        let expected = vec!["1".to_string()];
        let map = parse_batch_json(raw, &expected).unwrap();
        assert_eq!(map.get("1").unwrap(), "Cleaned text.");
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

    #[test]
    fn test_needs_llm_enhance_allows_short_parakeet_sentences_and_skips_clean_acks() {
        assert!(needs_llm_enhance("We meet on Wednesdays."));
        assert!(needs_llm_enhance("Um lets push the deploy to tomorrow morning."));
        assert!(!needs_llm_enhance("Okay."));
        assert!(!needs_llm_enhance("Got it."));
    }

    #[test]
    fn test_parse_batch_json_tolerant_strips_think_and_accepts_alt_keys() {
        let chunk = vec![
            EnhanceSegmentItem {
                id: "1".to_string(),
                text: "We meet on Wednesdays.".to_string(),
            },
            EnhanceSegmentItem {
                id: "seg-2".to_string(),
                text: "Send the build now".to_string(),
            },
        ];
        let raw = "<think>Looking at [1] and {brackets} carefully...</think>\n```json\n[{\"segment_id\": 1, \"enhanced_text\": \"We meet on Wednesday.\"}, {\"segmentId\": \"seg-2\", \"enhanced\": \"Send the build now.\"}]\n```";
        let map = parse_batch_json_tolerant(raw, &chunk).unwrap();
        assert_eq!(map.get("1").unwrap(), "We meet on Wednesday.");
        assert_eq!(map.get("seg-2").unwrap(), "Send the build now.");
    }

    #[test]
    fn test_safety_check_allows_apostrophe_and_punctuation_fixes() {
        let orig = "Wednesdays build is ready for the client.";
        let enh = "Wednesday's build is ready for the client.";
        assert!(check_safety(orig, enh).is_ok());
    }

    #[test]
    fn test_local_prepass_handles_empty_input_stutters_and_sentence_boundaries() {
        assert_eq!(local_cleanup_prepass(" \t\n "), "");
        assert_eq!(
            local_cleanup_prepass("  i i think we we should wait... next step is ready! i will send it? yes.  "),
            "I think we should wait... Next step is ready! I will send it? Yes."
        );
        assert_eq!(
            local_cleanup_prepass("i'm ready, i'll send notes and i've checked the build"),
            "I'm ready, I'll send notes and I've checked the build"
        );
    }

    #[test]
    fn test_error_classifier_maps_auth_quota_connectivity_timeout_and_unknown_errors() {
        let cases = [
            ("request cancelled by user", "cancelled"),
            ("HTTP 401 Unauthorized", "invalid_key"),
            ("HTTP 403 forbidden", "invalid_key"),
            ("missing API key", "invalid_key"),
            ("429 too many requests", "quota"),
            ("provider quota exhausted", "quota"),
            ("rate limit reached", "quota"),
            ("service offline", "offline"),
            ("network is unreachable", "offline"),
            ("connection refused", "offline"),
            ("request timed out", "timeout"),
            ("timeout while waiting", "timeout"),
            ("unexpected response", "model_error"),
        ];
        for (message, expected_code) in cases {
            let error = classify_llm_error(message);
            assert_eq!(error.code, expected_code, "message: {message}");
            assert_eq!(error.message, message);
        }
    }

    #[test]
    fn test_cache_key_is_stable_model_scoped_and_does_not_expose_transcript_text() {
        let first = cache_key("fast-model", "Confidential meeting notes");
        assert_eq!(first, cache_key("fast-model", "Confidential meeting notes"));
        assert_ne!(first, cache_key("other-model", "Confidential meeting notes"));
        assert_ne!(first, cache_key("fast-model", "Different meeting notes"));
        assert!(!first.contains("Confidential"));
        assert_eq!(first.len(), 64);
    }

    #[test]
    fn test_tolerant_parser_reports_malformed_unmatched_and_empty_chunks() {
        let chunk = vec![EnhanceSegmentItem { id: "seg-1".into(), text: "Original line".into() }];
        assert!(parse_batch_json_tolerant("plain response", &chunk).unwrap_err().contains("No JSON array"));
        assert!(parse_batch_json_tolerant("[{broken}]", &chunk).unwrap_err().contains("Failed to parse JSON items"));
        assert!(parse_batch_json_tolerant("{broken}", &chunk).unwrap_err().contains("Failed to parse JSON object"));
        assert!(parse_batch_json_tolerant("[{\"id\":\"other\",\"text\":\"Ignored\"}]", &chunk)
            .unwrap_err().contains("zero matching segment IDs"));
        assert!(parse_batch_json_tolerant("[]", &[]).unwrap().is_empty());

        let keyed = parse_batch_json_tolerant(
            "prefix {\"seg-1\":\"Edited line\"} suffix",
            &chunk,
        )
        .unwrap();
        assert_eq!(keyed.get("seg-1").unwrap(), "Edited line");
    }

    #[tokio::test]
    async fn test_chunk_runner_reports_worker_errors_timeouts_and_pre_cancelled_jobs() {
        let item = EnhanceSegmentItem { id: "one".into(), text: "spoken words".into() };
        let (partial, timeout_error) = run_chunks_with_concurrency(
            vec![(0, vec![item.clone()])],
            1,
            Duration::from_millis(5),
            Duration::from_secs(1),
            CancellationToken::new(),
            |_, _| async move {
                tokio::time::sleep(Duration::from_millis(30)).await;
                Ok(HashMap::new())
            },
            |_| {},
        )
        .await;
        assert!(!partial);
        assert_eq!(timeout_error.unwrap().code, "timeout");

        let fatal_token = CancellationToken::new();
        let (_, fatal_error) = run_chunks_with_concurrency(
            vec![(0, vec![item.clone()])],
            1,
            Duration::from_secs(1),
            Duration::from_secs(1),
            fatal_token.clone(),
            |_, _| async move {
                Err(EnhanceError { code: "invalid_key".into(), message: "bad credential".into() })
            },
            |_| {},
        )
        .await;
        assert_eq!(fatal_error.unwrap().code, "invalid_key");
        assert!(fatal_token.is_cancelled());

        let cancelled_token = CancellationToken::new();
        cancelled_token.cancel();
        let called = Arc::new(std::sync::atomic::AtomicBool::new(false));
        let called_by_worker = Arc::clone(&called);
        let (_, cancelled_error) = run_chunks_with_concurrency(
            vec![(0, vec![item])],
            1,
            Duration::from_secs(1),
            Duration::from_secs(1),
            cancelled_token,
            move |_, _| {
                let called = Arc::clone(&called_by_worker);
                async move {
                    called.store(true, std::sync::atomic::Ordering::SeqCst);
                    Ok(HashMap::new())
                }
            },
            |_| {},
        )
        .await;
        assert_eq!(cancelled_error.unwrap().code, "cancelled");
        assert!(!called.load(std::sync::atomic::Ordering::SeqCst));
    }

    #[tokio::test]
    async fn commands_enhance_cached_and_local_text_then_revert_changes_safely() {
        let _health_guard = AI_HEALTH_TEST_LOCK.lock().await;
        clear_cached_health_state();
        get_enhance_cache().clear();
        let (_dir, app) = test_app().await;
        let meeting_id = "coverage-enhance-cache";
        insert_meeting(&app, meeting_id).await;
        insert_segment(&app, meeting_id, "local", "okay.  ").await;
        insert_segment(&app, meeting_id, "cached", "we agreed to ship next week").await;
        insert_segment(&app, meeting_id, "unsafe", "We have 500 users.").await;
        insert_segment(&app, meeting_id, "unchanged", "Thanks.").await;

        let fast_model = resolve_fast_enhance_model("ollama", "llama3");
        get_enhance_cache().insert(
            cache_key(&fast_model, &local_cleanup_prepass("we agreed to ship next week")),
            "We agreed to ship next week.".to_string(),
        );
        get_enhance_cache().insert(
            cache_key(&fast_model, &local_cleanup_prepass("We have 500 users.")),
            "We have many users.".to_string(),
        );

        let result = transcript_enhance(
            app.handle().clone(),
            app.state::<crate::state::AppState>(),
            meeting_id.to_string(),
            None,
        )
        .await
        .unwrap();
        assert_eq!(result.total_segments, 4);
        assert_eq!(result.changed_count, 2);
        assert_eq!(result.kept_original_count, 1);
        assert!(!result.partial_timeout);
        let results: HashMap<_, _> = result.segments.iter().map(|segment| (segment.id.as_str(), segment)).collect();
        assert_eq!(results["local"].enhanced_text, "Okay.");
        assert_eq!(results["cached"].enhanced_text, "We agreed to ship next week.");
        assert!(results["unsafe"].reason_kept.as_deref().unwrap().contains("Missing number '500'"));
        assert_eq!(results["unchanged"].enhanced_text, "Thanks.");

        let app_state = app.state::<crate::state::AppState>();
        let pool = app_state.db_manager.pool();
        let local_row: (String, Option<String>, i64) = sqlx::query_as(
            "SELECT transcript, original_text, enhanced FROM transcripts WHERE id = 'local'",
        )
        .fetch_one(pool)
        .await
        .unwrap();
        assert_eq!(local_row, ("Okay.".into(), Some("okay.  ".into()), 1));

        assert!(transcript_segment_revert(
            app.handle().clone(),
            app.state::<crate::state::AppState>(),
            meeting_id.to_string(),
            "local".to_string(),
        )
        .await
        .unwrap());
        assert!(!transcript_segment_revert(
            app.handle().clone(),
            app.state::<crate::state::AppState>(),
            meeting_id.to_string(),
            "local".to_string(),
        )
        .await
        .unwrap());
        let reverted = meeting_transcript_revert(
            app.handle().clone(),
            app.state::<crate::state::AppState>(),
            meeting_id.to_string(),
        )
        .await
        .unwrap();
        assert_eq!(reverted.reverted_count, 1);
        assert_eq!(reverted.meeting_id, meeting_id);
        clear_cached_health_state();
    }

    #[tokio::test]
    async fn enhance_commands_report_missing_setup_and_transcript_storage_errors() {
        let _health_guard = AI_HEALTH_TEST_LOCK.lock().await;
        clear_cached_health_state();
        let (_dir, app) = test_app().await;
        let pool = app.state::<crate::state::AppState>().db_manager.pool().clone();

        sqlx::query("UPDATE settings SET provider = 'custom-openai', model = 'custom-model', ollamaEndpoint = NULL WHERE id = '1'")
            .execute(&pool)
            .await
            .unwrap();
        let not_ready = transcript_enhance(
            app.handle().clone(),
            app.state::<crate::state::AppState>(),
            "not-ready".to_string(),
            None,
        )
        .await
        .unwrap_err();
        assert_eq!(not_ready.code, "not_ready");
        assert_eq!(not_ready.message, "Endpoint URL not set");

        sqlx::query("UPDATE settings SET provider = 'ollama', model = 'llama3', ollamaEndpoint = 'http://127.0.0.1:11434' WHERE id = '1'")
            .execute(&pool)
            .await
            .unwrap();
        let empty_meeting = "coverage-empty-transcript";
        insert_meeting(&app, empty_meeting).await;
        let empty = transcript_enhance(
            app.handle().clone(),
            app.state::<crate::state::AppState>(),
            empty_meeting.to_string(),
            None,
        )
        .await
        .unwrap_err();
        assert_eq!(empty.code, "empty_transcript");

        let duplicate_meeting = "coverage-duplicate-job";
        let running_token = CancellationToken::new();
        get_jobs_map().lock().unwrap().insert(duplicate_meeting.to_string(), running_token);
        let duplicate = transcript_enhance(
            app.handle().clone(),
            app.state::<crate::state::AppState>(),
            duplicate_meeting.to_string(),
            None,
        )
        .await
        .unwrap_err();
        assert_eq!(duplicate.code, "job_running");
        get_jobs_map().lock().unwrap().remove(duplicate_meeting);

        let meeting_id = "coverage-missing-transcripts-table";
        insert_meeting(&app, meeting_id).await;
        sqlx::query("DROP TABLE transcripts").execute(&pool).await.unwrap();
        let db_error = transcript_enhance(
            app.handle().clone(),
            app.state::<crate::state::AppState>(),
            meeting_id.to_string(),
            None,
        )
        .await
        .unwrap_err();
        assert_eq!(db_error.code, "db_error");
        assert!(db_error.message.contains("Failed to load transcripts"));
        clear_cached_health_state();
    }

    #[tokio::test]
    async fn cancellation_reports_idle_and_active_jobs() {
        let meeting_id = "coverage-active-job";
        assert!(!cancel_transcript_enhance(meeting_id.to_string()).await.unwrap());
        let token = CancellationToken::new();
        get_jobs_map().lock().unwrap().insert(meeting_id.to_string(), token.clone());
        assert!(cancel_transcript_enhance(meeting_id.to_string()).await.unwrap());
        assert!(token.is_cancelled());
        get_jobs_map().lock().unwrap().remove(meeting_id);
    }
}
