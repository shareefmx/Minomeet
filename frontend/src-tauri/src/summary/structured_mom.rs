// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use crate::summary::ai_provider_store::{
    get_active_api_key, get_default_llm_status, map_summary_error, provider_display_name,
};
use crate::summary::llm_client::{generate_summary, LLMProvider};
use crate::summary::processor::{chunk_text, rough_token_count};
use crate::state::AppState;
use log::{info, warn};
use regex::Regex;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, Runtime, State};
use tokio::sync::Semaphore;
use tokio::task::JoinSet;
use tokio_util::sync::CancellationToken;

static MOM_JOBS: OnceLock<Arc<Mutex<HashMap<String, CancellationToken>>>> = OnceLock::new();

fn get_mom_jobs() -> &'static Arc<Mutex<HashMap<String, CancellationToken>>> {
    MOM_JOBS.get_or_init(|| Arc::new(Mutex::new(HashMap::new())))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptInputSegment {
    pub time: Option<String>,
    pub speaker: Option<String>,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TemplateSectionSpec {
    pub id: String,
    pub title: String,
    #[serde(rename = "type")]
    pub section_type: String,
    pub instruction: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MomProgressEvent {
    pub meeting_id: String,
    pub stage: String,
    pub stage_label: String,
    pub done: usize,
    pub total: usize,
    pub elapsed_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MomActionItem {
    pub id: String,
    pub owner: String,
    pub task: String,
    pub due: String,
    pub notes: String,
    pub completed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MomAiError {
    pub code: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StructuredMomResponse {
    pub title: String,
    pub date: String,
    pub attendees: Vec<String>,
    pub summary: String,
    pub key_decisions: Vec<String>,
    pub action_items: Vec<MomActionItem>,
    pub discussion_highlights: Vec<String>,
    pub next_steps: Vec<String>,
    pub sections_data: HashMap<String, Value>,
    pub template: String,
    pub template_id: String,
    pub language: String,
    pub model_used: String,
    pub generation_time_ms: u64,
    pub dropped_ungrounded_count: usize,
    pub used_fallback: bool,
    pub ai_error: Option<MomAiError>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ChunkMapExtraction {
    #[serde(default)]
    participants: Vec<String>,
    #[serde(default)]
    topics: Vec<String>,
    #[serde(default)]
    decisions: Vec<String>,
    #[serde(default)]
    actions: Vec<RawActionCandidate>,
    #[serde(default)]
    highlights: Vec<String>,
    #[serde(default)]
    next_steps: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawActionCandidate {
    #[serde(default)]
    owner: String,
    #[serde(default)]
    task: String,
    #[serde(default)]
    due: String,
    #[serde(default)]
    notes: String,
}

pub fn format_transcript_for_mom(segments: &[TranscriptInputSegment]) -> String {
    segments
        .iter()
        .filter(|s| !s.text.trim().is_empty())
        .map(|s| {
            let t = s.time.as_deref().unwrap_or("00:00");
            let sp = s
                .speaker
                .as_deref()
                .map(str::trim)
                .filter(|x| !x.is_empty())
                .unwrap_or("Speaker");
            format!("[{}] {}: {}", t, sp, s.text.trim())
        })
        .collect::<Vec<_>>()
        .join("\n")
}

pub fn build_structured_mom_prompts(
    title: &str,
    template_name: &str,
    template_id: &str,
    sections: &[TemplateSectionSpec],
    table_columns: &[String],
    prompt_instructions: Option<&str>,
    language: &str,
    custom_prompt: Option<&str>,
    transcript_or_notes: &str,
) -> (String, String) {
    let lang = if language.trim().is_empty() {
        "English"
    } else {
        language.trim()
    };

    let cols_desc = if table_columns.is_empty() {
        "Owner, Task, Due Date, Notes".to_string()
    } else {
        table_columns.join(", ")
    };

    let section_spec_lines = if sections.is_empty() {
        vec![
            "- `exec-summary` (Executive Summary, text): 3-5 crisp past-tense sentences synthesizing purpose, main outcomes, and conclusions.".to_string(),
            "- `key-decisions` (Key Decisions, bullets): Numbered decisions as `D-01: ...`, `D-02: ...`.".to_string(),
            format!("- `action-items` (Action Items & Ownership, table with columns [{}]): owner (`Unassigned` if unknown), task, due (`TBD` if unknown), notes.", cols_desc),
            "- `discussion-highlights` (Discussion Highlights, bullets): 3-6 concise synthesized discussion insights.".to_string(),
            "- `next-steps` (Next Steps, bullets): Immediate concrete follow-up actions.".to_string(),
        ]
    } else {
        sections
            .iter()
            .map(|s| {
                let instr = s
                    .instruction
                    .as_deref()
                    .filter(|i| !i.trim().is_empty())
                    .unwrap_or("Synthesize only facts grounded in the transcript.");
                format!(
                    "- `{}` (Title: \"{}\", Type: {}): {}",
                    s.id, s.title, s.section_type, instr
                )
            })
            .collect()
    };

    let tmpl_note = prompt_instructions
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Produce crisp, executive-ready Minutes of Meeting.");

    let system_prompt = format!(
        "You are an expert executive Minutes of Meeting (MOM) writer.\n\
        Active Template: \"{template_name}\" (id: `{template_id}`).\n\
        Template Instructions: {tmpl_note}\n\
        Target Language: {lang} (keep person names, product names, numbers, and codes accurate).\n\n\
        QUALITY RULES (MANDATORY):\n\
        1. Write cleanly in past tense (\"The team decided...\", \"Sarah committed to...\"). Never copy raw spoken filler, stutters, or timestamps.\n\
        2. `summary` (Executive Summary): write 3 to 5 informative, complete sentences summarizing meeting purpose, key outcomes, risks, and direction.\n\
        3. `keyDecisions`: prefix each decision with sequential code `D-01: ...`, `D-02: ...`. Only include genuine decisions/agreements backed by the transcript.\n\
        4. `actionItems`: array of `{{\"owner\":\"...\",\"task\":\"...\",\"due\":\"...\",\"notes\":\"...\"}}`. Use `\"Unassigned\"` if no owner is named; use `\"TBD\"` if no deadline is stated. NEVER invent names, dates, or tasks.\n\
        5. Populate `sectionsData` object keyed by EVERY template section id listed below (for `text`: cohesive 3-5 sentence string; for `bullets`: array of concise strings; for `table`: array of row objects matching [{cols_desc}]).\n\
        6. Output ONLY a single valid JSON object with these exact top-level keys:\n\
           {{\"title\":\"...\",\"attendees\":[\"...\"],\"summary\":\"...\",\"keyDecisions\":[\"D-01: ...\"],\"actionItems\":[{{\"owner\":\"...\",\"task\":\"...\",\"due\":\"...\",\"notes\":\"...\"}}],\"discussionHighlights\":[\"...\"],\"nextSteps\":[\"...\"],\"sectionsData\":{{...}}}}\n\n\
        TEMPLATE SECTIONS:\n{}",
        section_spec_lines.join("\n"),
        template_name = template_name,
        template_id = template_id,
        tmpl_note = tmpl_note,
        lang = lang,
        cols_desc = cols_desc,
    );

    let extra = custom_prompt
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|c| format!("\n\nAdditional Guidance: {}", c))
        .unwrap_or_default();

    let user_prompt = format!(
        "Meeting Title: {title}\n{extra}\n\nSOURCE CONTENT:\n{content}\n\nRespond ONLY with the valid MOM JSON object.",
        title = title,
        extra = extra,
        content = transcript_or_notes,
    );

    (system_prompt, user_prompt)
}

fn extract_json_object_slice(raw: &str) -> Option<&str> {
    let mut trimmed = raw.trim();
    if trimmed.starts_with("```") {
        if let Some(nl) = trimmed.find('\n') {
            trimmed = &trimmed[nl + 1..];
        }
        if let Some(end_fence) = trimmed.rfind("```") {
            trimmed = &trimmed[..end_fence];
        }
        trimmed = trimmed.trim();
    }
    let start = trimmed.find('{')?;
    let end = trimmed.rfind('}')?;
    if start <= end {
        Some(&trimmed[start..=end])
    } else {
        None
    }
}

pub fn parse_structured_mom_json(
    raw: &str,
    fallback_title: &str,
) -> Result<Value, String> {
    let slice = extract_json_object_slice(raw)
        .ok_or_else(|| "No JSON object found in MOM response".to_string())?;
    let mut val: Value = serde_json::from_str(slice)
        .map_err(|e| format!("Invalid MOM JSON: {}", e))?;

    let obj = val
        .as_object_mut()
        .ok_or_else(|| "MOM JSON root is not an object".to_string())?;

    let summary_text = obj
        .get("summary")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .unwrap_or("");
    let has_any_sections = obj
        .get("sectionsData")
        .and_then(|v| v.as_object())
        .is_some_and(|m| !m.is_empty());

    if summary_text.is_empty() && !has_any_sections {
        return Err("MOM JSON contained empty summary and no sectionsData".to_string());
    }

    if obj
        .get("title")
        .and_then(|v| v.as_str())
        .is_none_or(|s| s.trim().is_empty())
    {
        obj.insert("title".to_string(), Value::String(fallback_title.to_string()));
    }

    Ok(val)
}

fn stopwords() -> HashSet<&'static str> {
    [
        "the", "and", "for", "with", "that", "this", "from", "will", "have", "were",
        "they", "their", "them", "about", "into", "before", "after", "next", "team",
        "meeting", "agreed", "decided", "reviewed", "confirmed", "ensure", "follow",
        "tbd", "unassigned", "pending", "completed", "progress", "action", "decision",
        "items", "step", "steps", "would", "could", "should", "need", "needs", "all",
    ]
    .into_iter()
    .collect()
}

pub fn extract_grounding_keywords(text: &str) -> HashSet<String> {
    let word_re = Regex::new(r"[a-zA-Z0-9]+").unwrap();
    let stops = stopwords();
    word_re
        .find_iter(&text.to_lowercase())
        .map(|m| m.as_str().to_string())
        .filter(|w| (w.len() >= 4 || w.chars().all(|c| c.is_ascii_digit())) && !stops.contains(w.as_str()))
        .collect()
}

fn is_item_grounded(item_text: &str, transcript_keywords: &HashSet<String>) -> bool {
    if transcript_keywords.is_empty() {
        return true;
    }
    let clean = Regex::new(r"^D-\d+:\s*").unwrap().replace(item_text, "");
    let item_kws = extract_grounding_keywords(&clean);
    if item_kws.is_empty() {
        // Generic short phrasing — keep unless suspiciously detailed
        return true;
    }
    let overlap = item_kws.intersection(transcript_keywords).count();
    overlap >= 1
}

/// Final cheap grounding self-check: drops decisions and action items that share zero
/// non-stopword keywords with the source transcript.
pub fn self_check_mom_grounding(
    transcript_text: &str,
    decisions: Vec<String>,
    action_items: Vec<MomActionItem>,
) -> (Vec<String>, Vec<MomActionItem>, usize) {
    let transcript_kws = extract_grounding_keywords(transcript_text);
    let mut dropped = 0usize;

    let mut kept_decisions = Vec::new();
    for d in decisions {
        if is_item_grounded(&d, &transcript_kws) {
            kept_decisions.push(d);
        } else {
            dropped += 1;
        }
    }
    // Re-number remaining decisions sequentially D-01, D-02, ...
    let code_re = Regex::new(r"^(?:D-\d+\s*[:\-]\s*)").unwrap();
    let numbered_decisions: Vec<String> = kept_decisions
        .into_iter()
        .enumerate()
        .map(|(i, d)| {
            let body = code_re.replace(d.trim(), "").trim().to_string();
            format!("D-{:02}: {}", i + 1, body)
        })
        .collect();

    let mut kept_actions = Vec::new();
    for mut a in action_items {
        let probe = format!("{} {} {}", a.task, a.owner, a.notes);
        if is_item_grounded(&probe, &transcript_kws) {
            if a.owner.trim().is_empty() {
                a.owner = "Unassigned".to_string();
            }
            if a.due.trim().is_empty() {
                a.due = "TBD".to_string();
            }
            kept_actions.push(a);
        } else {
            dropped += 1;
        }
    }

    (numbered_decisions, kept_actions, dropped)
}

fn build_grounded_fallback_mom(
    title: &str,
    segments: &[TranscriptInputSegment],
    template_name: &str,
    template_id: &str,
    language: &str,
    model_used: &str,
    elapsed_ms: u64,
    ai_err: Option<MomAiError>,
) -> StructuredMomResponse {
    let speakers: Vec<String> = {
        let mut seen = HashSet::new();
        let mut list = Vec::new();
        for s in segments {
            if let Some(sp) = s.speaker.as_deref().map(str::trim).filter(|x| !x.is_empty()) {
                let lower = sp.to_lowercase();
                if lower != "speaker" && lower != "unknown" && seen.insert(lower) {
                    list.push(sp.to_string());
                }
            }
        }
        if list.is_empty() {
            vec!["Participant".to_string()]
        } else {
            list
        }
    };

    let topic_snippets: Vec<String> = segments
        .iter()
        .map(|s| s.text.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|s| s.split_whitespace().count() >= 5)
        .take(4)
        .collect();

    let summary_prose = if topic_snippets.is_empty() {
        format!(
            "Participants convened for \"{}\". Recording contained minimal spoken content; review the transcript for details.",
            title
        )
    } else {
        format!(
            "Participants met for \"{}\" covering {} spoken segments. Key points raised included: {}. Full AI synthesis was unavailable, so a grounded structural summary was prepared from captured topics.",
            title,
            segments.len(),
            topic_snippets
                .iter()
                .map(|s| s.chars().take(90).collect::<String>())
                .collect::<Vec<_>>()
                .join("; ")
        )
    };

    let highlights: Vec<String> = if topic_snippets.is_empty() {
        vec!["Session recorded; regenerate MOM once AI provider is available.".to_string()]
    } else {
        topic_snippets
            .iter()
            .take(3)
            .map(|s| {
                let clipped: String = s.chars().take(140).collect();
                if s.chars().count() > 140 {
                    format!("{}...", clipped.trim_end())
                } else {
                    clipped
                }
            })
            .collect()
    };

    let mut sections_data = HashMap::new();
    sections_data.insert("exec-summary".to_string(), Value::String(summary_prose.clone()));
    sections_data.insert("key-decisions".to_string(), Value::Array(vec![]));
    sections_data.insert("action-items".to_string(), Value::Array(vec![]));
    sections_data.insert(
        "discussion-highlights".to_string(),
        Value::Array(highlights.iter().cloned().map(Value::String).collect()),
    );
    sections_data.insert(
        "next-steps".to_string(),
        Value::Array(vec![Value::String(
            "Retry AI summary generation once provider connectivity is restored.".to_string(),
        )]),
    );

    StructuredMomResponse {
        title: title.to_string(),
        date: chrono::Utc::now().format("%Y-%m-%d").to_string(),
        attendees: speakers,
        summary: summary_prose,
        key_decisions: vec![],
        action_items: vec![],
        discussion_highlights: highlights,
        next_steps: vec!["Retry AI summary generation once provider connectivity is restored.".to_string()],
        sections_data,
        template: template_name.to_string(),
        template_id: template_id.to_string(),
        language: language.to_string(),
        model_used: model_used.to_string(),
        generation_time_ms: elapsed_ms,
        dropped_ungrounded_count: 0,
        used_fallback: true,
        ai_error: ai_err,
    }
}

fn emit_mom_progress<R: Runtime>(
    app: &AppHandle<R>,
    meeting_id: &str,
    stage: &str,
    stage_label: &str,
    done: usize,
    total: usize,
    started: Instant,
) {
    let _ = app.emit(
        "mom_generation_progress",
        MomProgressEvent {
            meeting_id: meeting_id.to_string(),
            stage: stage.to_string(),
            stage_label: stage_label.to_string(),
            done,
            total,
            elapsed_ms: started.elapsed().as_millis() as u64,
        },
    );
}

#[tauri::command]
pub async fn api_cancel_structured_mom(meeting_id: String) -> Result<bool, String> {
    let jobs = get_mom_jobs().lock().unwrap();
    if let Some(tok) = jobs.get(&meeting_id) {
        tok.cancel();
        Ok(true)
    } else {
        Ok(false)
    }
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn api_generate_structured_mom<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    meeting_id: Option<String>,
    transcript: Vec<TranscriptInputSegment>,
    title: Option<String>,
    template_id: Option<String>,
    template_name: Option<String>,
    template_sections: Option<Vec<TemplateSectionSpec>>,
    table_columns: Option<Vec<String>>,
    prompt_instructions: Option<String>,
    language: Option<String>,
    custom_prompt: Option<String>,
) -> Result<StructuredMomResponse, String> {
    let started = Instant::now();
    let mid = meeting_id.unwrap_or_else(|| format!("m-{}", uuid::Uuid::new_v4()));
    let title_val = title
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Meeting Minutes")
        .to_string();
    let tmpl_name = template_name
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("Standard Meeting Notes & MOM")
        .to_string();
    let tmpl_id = template_id
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("std-mom")
        .to_string();
    let lang = language
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("English")
        .to_string();
    let sections = template_sections.unwrap_or_default();
    let cols = table_columns.unwrap_or_default();

    let cancel_token = CancellationToken::new();
    {
        let mut jobs = get_mom_jobs().lock().unwrap();
        if let Some(old) = jobs.insert(mid.clone(), cancel_token.clone()) {
            old.cancel();
        }
    }
    struct MomJobGuard(String);
    impl Drop for MomJobGuard {
        fn drop(&mut self) {
            let mut jobs = get_mom_jobs().lock().unwrap();
            jobs.remove(&self.0);
        }
    }
    let _guard = MomJobGuard(mid.clone());

    let pool = state.db_manager.pool();
    let llm_status = get_default_llm_status(&app, pool)
        .await
        .map_err(|e| format!("Failed to resolve default AI configuration: {}", e))?;

    let provider_label = provider_display_name(&llm_status.provider);
    let model_used = format!("{} • {}", provider_label, llm_status.model);

    emit_mom_progress(&app, &mid, "reading", "Reading transcript", 0, 1, started);

    let full_text = format_transcript_for_mom(&transcript);
    if full_text.trim().is_empty() {
        return Err("No transcript speech content available to summarize.".to_string());
    }

    if !llm_status.ready {
        let msg = llm_status
            .reason
            .unwrap_or_else(|| "AI model not ready. Open Settings → AI Model.".to_string());
        return Ok(build_grounded_fallback_mom(
            &title_val,
            &transcript,
            &tmpl_name,
            &tmpl_id,
            &lang,
            &model_used,
            started.elapsed().as_millis() as u64,
            Some(MomAiError {
                code: "not_configured".to_string(),
                message: msg,
            }),
        ));
    }

    let provider = LLMProvider::from_str(&llm_status.provider)?;
    let api_key = get_active_api_key(pool, &llm_status.provider)
        .await
        .unwrap_or_default();
    let is_local = provider == LLMProvider::BuiltInAI || provider == LLMProvider::Ollama;
    let total_timeout = Duration::from_secs(if is_local { 600 } else { 180 });
    let ollama_ep = if provider == LLMProvider::Ollama {
        llm_status.endpoint.as_deref()
    } else {
        None
    };
    let custom_ep = if provider == LLMProvider::CustomOpenAI {
        llm_status.endpoint.as_deref()
    } else {
        None
    };

    let client = Client::builder()
        .timeout(total_timeout)
        .build()
        .map_err(|e| e.to_string())?;
    let app_data_dir = app.path().app_data_dir().ok();

    let total_tokens = rough_token_count(&full_text);
    let reduce_input: String;

    // Map-reduce path for long transcripts (> 3500 tokens)
    if total_tokens > 3500 {
        let chunks = chunk_text(&full_text, 2500, 150);
        let num_chunks = chunks.len();
        emit_mom_progress(
            &app,
            &mid,
            "extracting",
            &format!("Extracting decisions (0/{})", num_chunks),
            0,
            num_chunks,
            started,
        );

        let sem = Arc::new(Semaphore::new(if is_local { 1 } else { 3 }));
        let mut join_set: JoinSet<(usize, Result<ChunkMapExtraction, String>)> = JoinSet::new();

        let shared_client = Arc::new(client.clone());
        let shared_provider = Arc::new(provider.clone());
        let shared_model = Arc::new(llm_status.model.clone());
        let shared_key = Arc::new(api_key.clone());
        let shared_ollama = Arc::new(ollama_ep.map(str::to_string));
        let shared_custom = Arc::new(custom_ep.map(str::to_string));
        let shared_dir = Arc::new(app_data_dir.clone());

        for (idx, chunk_str) in chunks.into_iter().enumerate() {
            let sem_c = Arc::clone(&sem);
            let tok_c = cancel_token.clone();
            let cli_c = Arc::clone(&shared_client);
            let prov_c = Arc::clone(&shared_provider);
            let mod_c = Arc::clone(&shared_model);
            let key_c = Arc::clone(&shared_key);
            let oll_c = Arc::clone(&shared_ollama);
            let cus_c = Arc::clone(&shared_custom);
            let dir_c = Arc::clone(&shared_dir);

            join_set.spawn(async move {
                let _permit = match sem_c.acquire_owned().await {
                    Ok(p) => p,
                    Err(_) => return (idx, Err("Cancelled".to_string())),
                };
                if tok_c.is_cancelled() {
                    return (idx, Err("Summary generation was cancelled".to_string()));
                }
                let map_sys = "Extract structured facts from this transcript chunk. Output ONLY valid JSON: {\"participants\":[\"...\"],\"topics\":[\"...\"],\"decisions\":[\"...\"],\"actions\":[{\"owner\":\"Unassigned\",\"task\":\"...\",\"due\":\"TBD\",\"notes\":\"...\"}],\"highlights\":[\"...\"],\"nextSteps\":[\"...\"]}. Only include facts explicitly stated.";
                let map_user = format!("Transcript chunk {}:\n{}", idx + 1, chunk_str);

                let res = generate_summary(
                    &cli_c,
                    &prov_c,
                    &mod_c,
                    &key_c,
                    map_sys,
                    &map_user,
                    oll_c.as_deref(),
                    cus_c.as_deref(),
                    Some(1536),
                    Some(0.2),
                    Some(0.9),
                    dir_c.as_ref().as_ref(),
                    Some(&tok_c),
                )
                .await;

                match res {
                    Ok(comp) => {
                        if let Some(slice) = extract_json_object_slice(&comp.content) {
                            if let Ok(parsed) = serde_json::from_str::<ChunkMapExtraction>(slice) {
                                return (idx, Ok(parsed));
                            }
                        }
                        // Fallback to preserving raw cleaned text if chunk JSON failed
                        (
                            idx,
                            Ok(ChunkMapExtraction {
                                highlights: vec![comp.content.chars().take(600).collect()],
                                ..Default::default()
                            }),
                        )
                    }
                    Err(e) => (idx, Err(e)),
                }
            });
        }

        let mut extracted_chunks: Vec<(usize, ChunkMapExtraction)> = Vec::new();
        let mut completed = 0usize;
        let mut first_err: Option<String> = None;

        while let Some(res) = join_set.join_next().await {
            if cancel_token.is_cancelled() {
                return Err("Summary generation was cancelled".to_string());
            }
            if let Ok((idx, chunk_res)) = res {
                completed += 1;
                emit_mom_progress(
                    &app,
                    &mid,
                    "extracting",
                    &format!("Extracting decisions ({}/{})", completed, num_chunks),
                    completed,
                    num_chunks,
                    started,
                );
                match chunk_res {
                    Ok(data) => extracted_chunks.push((idx, data)),
                    Err(e) if first_err.is_none() => first_err = Some(e),
                    _ => {}
                }
            }
        }

        if extracted_chunks.is_empty() {
            let err_msg = first_err.unwrap_or_else(|| "Map extraction failed across all chunks".to_string());
            let mapped = map_summary_error(&err_msg);
            return Ok(build_grounded_fallback_mom(
                &title_val,
                &transcript,
                &tmpl_name,
                &tmpl_id,
                &lang,
                &model_used,
                started.elapsed().as_millis() as u64,
                Some(MomAiError {
                    code: mapped.code,
                    message: mapped.message,
                }),
            ));
        }

        extracted_chunks.sort_by_key(|(idx, _)| *idx);
        let merged = merge_chunk_extractions(&extracted_chunks);
        reduce_input = serde_json::to_string_pretty(&merged).unwrap_or_else(|_| full_text.clone());
    } else {
        emit_mom_progress(&app, &mid, "extracting", "Extracting decisions", 1, 1, started);
        reduce_input = full_text.clone();
    }

    if cancel_token.is_cancelled() {
        return Err("Summary generation was cancelled".to_string());
    }

    emit_mom_progress(&app, &mid, "writing", "Writing sections", 0, 1, started);

    let (sys_prompt, user_prompt) = build_structured_mom_prompts(
        &title_val,
        &tmpl_name,
        &tmpl_id,
        &sections,
        &cols,
        prompt_instructions.as_deref(),
        &lang,
        custom_prompt.as_deref(),
        &reduce_input,
    );

    let remaining = total_timeout.saturating_sub(started.elapsed()).max(Duration::from_secs(30));
    let reduce_future = generate_summary(
        &client,
        &provider,
        &llm_status.model,
        &api_key,
        &sys_prompt,
        &user_prompt,
        ollama_ep,
        custom_ep,
        Some(3584),
        Some(0.25),
        Some(0.9),
        app_data_dir.as_ref(),
        Some(&cancel_token),
    );

    let mut parsed_json: Option<Value> = None;
    let mut err_msg_opt: Option<String> = None;

    match tokio::time::timeout(remaining, reduce_future).await {
        Ok(Ok(comp)) => match parse_structured_mom_json(&comp.content, &title_val) {
            Ok(v) => parsed_json = Some(v),
            Err(parse_err) => {
                warn!("[MOM] Repairing malformed MOM JSON for {}: {}", mid, parse_err);
                let repair_prompt = format!(
                    "{}\n\nREPAIR REQUIRED ({}). Reply ONLY with a single valid JSON object containing title, attendees, summary, keyDecisions, actionItems, discussionHighlights, nextSteps, sectionsData.",
                    user_prompt, parse_err
                );
                if let Ok(comp2) = generate_summary(
                    &client,
                    &provider,
                    &llm_status.model,
                    &api_key,
                    &sys_prompt,
                    &repair_prompt,
                    ollama_ep,
                    custom_ep,
                    Some(3584),
                    Some(0.1),
                    Some(0.9),
                    app_data_dir.as_ref(),
                    Some(&cancel_token),
                )
                .await
                {
                    match parse_structured_mom_json(&comp2.content, &title_val) {
                        Ok(v2) => parsed_json = Some(v2),
                        Err(e2) => err_msg_opt = Some(e2),
                    }
                } else {
                    err_msg_opt = Some("Repair request failed".to_string());
                }
            }
        },
        Ok(Err(e)) => {
            if cancel_token.is_cancelled() {
                return Err("Summary generation was cancelled".to_string());
            }
            err_msg_opt = Some(e);
        }
        Err(_) => {
            err_msg_opt = Some(format!("Summary timed out after {} seconds", total_timeout.as_secs()));
        }
    }

    let Some(root_val) = parsed_json else {
        let raw_err = err_msg_opt.unwrap_or_else(|| "MOM generation failed".to_string());
        let mapped = map_summary_error(&raw_err);
        return Ok(build_grounded_fallback_mom(
            &title_val,
            &transcript,
            &tmpl_name,
            &tmpl_id,
            &lang,
            &model_used,
            started.elapsed().as_millis() as u64,
            Some(MomAiError {
                code: mapped.code,
                message: mapped.message,
            }),
        ));
    };

    emit_mom_progress(&app, &mid, "checking", "Checking", 1, 1, started);

    let obj = root_val.as_object().unwrap();
    let final_title = obj
        .get("title")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&title_val)
        .to_string();

    let attendees: Vec<String> = obj
        .get("attendees")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.as_str().map(str::trim))
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .collect()
        })
        .filter(|v: &Vec<String>| !v.is_empty())
        .unwrap_or_else(|| vec!["Participant".to_string()]);

    let summary_prose = obj
        .get("summary")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();

    let raw_decisions: Vec<String> = obj
        .get("keyDecisions")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.as_str().map(str::trim))
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default();

    let raw_actions: Vec<MomActionItem> = obj
        .get("actionItems")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .enumerate()
                .filter_map(|(idx, item)| {
                    let task = item
                        .get("task")
                        .or_else(|| item.get("Task"))
                        .and_then(|v| v.as_str())
                        .map(str::trim)
                        .unwrap_or("");
                    if task.is_empty() {
                        return None;
                    }
                    let owner = item
                        .get("owner")
                        .or_else(|| item.get("Owner"))
                        .and_then(|v| v.as_str())
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .unwrap_or("Unassigned");
                    let due = item
                        .get("due")
                        .or_else(|| item.get("Due Date"))
                        .and_then(|v| v.as_str())
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .unwrap_or("TBD");
                    let notes = item
                        .get("notes")
                        .or_else(|| item.get("Status"))
                        .or_else(|| item.get("Notes"))
                        .and_then(|v| v.as_str())
                        .map(str::trim)
                        .unwrap_or("—");
                    Some(MomActionItem {
                        id: format!("act-{}-{}", chrono::Utc::now().timestamp_millis(), idx + 1),
                        owner: owner.to_string(),
                        task: task.to_string(),
                        due: due.to_string(),
                        notes: notes.to_string(),
                        completed: false,
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    let discussion_highlights: Vec<String> = obj
        .get("discussionHighlights")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.as_str().map(str::trim))
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default();

    let next_steps: Vec<String> = obj
        .get("nextSteps")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.as_str().map(str::trim))
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default();

    let (checked_decisions, checked_actions, dropped_count) =
        self_check_mom_grounding(&full_text, raw_decisions, raw_actions);

    let mut sections_data: HashMap<String, Value> = obj
        .get("sectionsData")
        .and_then(|v| v.as_object())
        .map(|m| m.iter().map(|(k, v)| (k.clone(), v.clone())).collect())
        .unwrap_or_default();

    // Sync checked decisions/actions back into corresponding section keys if present
    if let Some(val) = sections_data.get_mut("key-decisions") {
        *val = Value::Array(checked_decisions.iter().cloned().map(Value::String).collect());
    }
    if let Some(val) = sections_data.get_mut("action-items") {
        *val = serde_json::to_value(&checked_actions).unwrap_or(Value::Array(vec![]));
    }

    let elapsed_ms = started.elapsed().as_millis() as u64;
    info!(
        "[MOM] Structured MOM completed for {} in {}ms (model={}, dropped_ungrounded={})",
        mid, elapsed_ms, model_used, dropped_count
    );

    Ok(StructuredMomResponse {
        title: final_title,
        date: chrono::Utc::now().format("%Y-%m-%d").to_string(),
        attendees,
        summary: summary_prose,
        key_decisions: checked_decisions,
        action_items: checked_actions,
        discussion_highlights,
        next_steps,
        sections_data,
        template: tmpl_name,
        template_id: tmpl_id,
        language: lang,
        model_used,
        generation_time_ms: elapsed_ms,
        dropped_ungrounded_count: dropped_count,
        used_fallback: false,
        ai_error: None,
    })
}

fn merge_chunk_extractions(chunks: &[(usize, ChunkMapExtraction)]) -> ChunkMapExtraction {
    let mut merged = ChunkMapExtraction::default();
    let mut seen_parts = HashSet::new();
    let mut seen_decs = HashSet::new();
    let mut seen_tasks = HashSet::new();
    let mut seen_high = HashSet::new();
    let mut seen_next = HashSet::new();

    for (_, c) in chunks {
        for p in &c.participants {
            let norm = p.trim().to_lowercase();
            if !norm.is_empty() && seen_parts.insert(norm) {
                merged.participants.push(p.trim().to_string());
            }
        }
        for t in &c.topics {
            if !t.trim().is_empty() {
                merged.topics.push(t.trim().to_string());
            }
        }
        for d in &c.decisions {
            let norm = d.trim().to_lowercase();
            if !norm.is_empty() && seen_decs.insert(norm) {
                merged.decisions.push(d.trim().to_string());
            }
        }
        for a in &c.actions {
            let norm = a.task.trim().to_lowercase();
            if !norm.is_empty() && seen_tasks.insert(norm) {
                merged.actions.push(a.clone());
            }
        }
        for h in &c.highlights {
            let norm = h.trim().to_lowercase();
            if !norm.is_empty() && seen_high.insert(norm) {
                merged.highlights.push(h.trim().to_string());
            }
        }
        for n in &c.next_steps {
            let norm = n.trim().to_lowercase();
            if !norm.is_empty() && seen_next.insert(norm) {
                merged.next_steps.push(n.trim().to_string());
            }
        }
    }
    merged
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    async fn serve_chat_completion(content: &str) -> (String, tokio::task::JoinHandle<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let content = content.to_string();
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
                if let Some(header_end) =
                    request.windows(4).position(|window| window == b"\r\n\r\n")
                {
                    let headers = String::from_utf8_lossy(&request[..header_end]);
                    let content_length = headers
                        .lines()
                        .find_map(|line| {
                            let (name, value) = line.split_once(':')?;
                            name.eq_ignore_ascii_case("content-length")
                                .then(|| value.trim().parse::<usize>().ok())
                                .flatten()
                        })
                        .unwrap_or(0);
                    if request.len() >= header_end + 4 + content_length {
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

    async fn serve_map_reduce_completions(
        map_content: &'static str,
        reduce_content: &'static str,
        request_count: usize,
    ) -> (String, tokio::task::JoinHandle<Vec<String>>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let server = tokio::spawn(async move {
            let mut requests = Vec::with_capacity(request_count);
            for _ in 0..request_count {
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
                let response_content = if captured.contains("Extract structured facts from this transcript chunk") {
                    map_content
                } else {
                    reduce_content
                };
                let body = serde_json::json!({
                    "choices": [{"message": {"content": response_content}}]
                })
                .to_string();
                let response = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                    body.len()
                );
                stream.write_all(response.as_bytes()).await.unwrap();
                requests.push(captured);
            }
            requests
        });
        (format!("http://{address}/v1"), server)
    }

    async fn test_app() -> (tempfile::TempDir, tauri::App<tauri::test::MockRuntime>) {
        let dir = tempfile::tempdir().unwrap();
        let db = crate::database::manager::DatabaseManager::new(
            dir.path().join("app.sqlite").to_str().unwrap(),
            dir.path().join("legacy.db").to_str().unwrap(),
        )
        .await
        .unwrap();
        let app = tauri::test::mock_builder()
            .plugin(tauri_plugin_store::Builder::default().build())
            .build(tauri::test::mock_context(tauri::test::noop_assets()))
            .unwrap();
        app.manage(AppState { db_manager: db });
        (dir, app)
    }

    #[test]
    fn prompts_support_all_five_templates_with_section_ids_columns_and_instructions() {
        let templates = vec![
            ("std-mom", "Standard Meeting Notes & MOM", "exec-summary", vec!["Owner", "Task", "Due Date", "Status"]),
            ("exec-board", "Executive & Board Briefing", "board-directive", vec!["Executive Sponsor", "Directive", "Horizon", "Risk"]),
            ("eng-standup", "Engineering & Daily Standup", "sprint-blockers", vec!["Developer", "Ticket", "ETA", "Blocker Status"]),
            ("client-sales", "Client & Sales Engagement", "deal-scope", vec!["Account Lead", "Commitment", "Target Date", "Deal Notes"]),
            ("product-design", "Product & Design Review", "ux-feedback", vec!["Designer / PM", "Component", "Release", "Revision"]),
        ];

        for (id, name, sec_id, cols) in templates {
            let sections = vec![
                TemplateSectionSpec {
                    id: sec_id.to_string(),
                    title: format!("Section {}", sec_id),
                    section_type: "bullets".to_string(),
                    instruction: Some(format!("Follow custom rule for {}", id)),
                },
            ];
            let col_strings: Vec<String> = cols.iter().map(|c| c.to_string()).collect();
            let (sys, user) = build_structured_mom_prompts(
                "Q4 Review",
                name,
                id,
                &sections,
                &col_strings,
                Some("Be crisp and factual."),
                "English",
                None,
                "[00:01] Alex: Ship v2.",
            );
            assert!(sys.contains(sec_id));
            assert!(sys.contains(name));
            assert!(sys.contains(&cols[0]));
            assert!(sys.contains(&format!("Follow custom rule for {}", id)));
            assert!(user.contains("Q4 Review"));
        }
    }

    #[test]
    fn long_transcript_chunks_for_map_reduce_and_merges_without_duplicates() {
        let long_text = "[00:05] Alice: We agreed to migrate database clusters by December 12 and archive legacy buckets. ".repeat(250);
        assert!(rough_token_count(&long_text) > 3500);
        let chunks = chunk_text(&long_text, 2500, 150);
        assert!(chunks.len() >= 2);

        let merged = merge_chunk_extractions(&[
            (
                0,
                ChunkMapExtraction {
                    participants: vec!["Alice".to_string()],
                    decisions: vec!["Migrate DB clusters".to_string()],
                    actions: vec![RawActionCandidate {
                        owner: "Alice".to_string(),
                        task: "Run migration dry run".to_string(),
                        due: "Dec 10".to_string(),
                        notes: "".to_string(),
                    }],
                    ..Default::default()
                },
            ),
            (
                1,
                ChunkMapExtraction {
                    participants: vec!["alice".to_string(), "Bob".to_string()],
                    decisions: vec!["migrate db clusters".to_string()],
                    actions: vec![RawActionCandidate {
                        owner: "Alice".to_string(),
                        task: "run migration dry run".to_string(),
                        due: "Dec 10".to_string(),
                        notes: "".to_string(),
                    }],
                    ..Default::default()
                },
            ),
        ]);
        assert_eq!(merged.participants.len(), 2);
        assert_eq!(merged.decisions.len(), 1);
        assert_eq!(merged.actions.len(), 1);
    }

    #[test]
    fn self_check_drops_hallucinated_decisions_and_actions_without_transcript_overlap() {
        let transcript = "[00:01] Sarah: We approved the PostgreSQL indexing upgrade for Friday.\n[00:15]Devon: I will benchmark query latency before release.";
        let decisions = vec![
            "D-01: Approved PostgreSQL indexing upgrade for Friday".to_string(),
            "D-09: Purchased helicopter fleet for Antarctica expedition".to_string(),
        ];
        let actions = vec![
            MomActionItem {
                id: "1".into(),
                owner: "Devon".into(),
                task: "Benchmark query latency before release".into(),
                due: "".into(),
                notes: "".into(),
                completed: false,
            },
            MomActionItem {
                id: "2".into(),
                owner: "Zed".into(),
                task: "Renovate Tokyo flagship boutique".into(),
                due: "Q3".into(),
                notes: "".into(),
                completed: false,
            },
        ];

        let (kept_d, kept_a, dropped) = self_check_mom_grounding(transcript, decisions, actions);
        assert_eq!(dropped, 2);
        assert_eq!(kept_d.len(), 1);
        assert!(kept_d[0].contains("PostgreSQL indexing"));
        assert_eq!(kept_a.len(), 1);
        assert_eq!(kept_a[0].due, "TBD");
        assert!(kept_a[0].task.contains("Benchmark query latency"));
    }

    #[test]
    fn parse_structured_mom_json_accepts_fenced_json_and_rejects_empty() {
        let fenced = "```json\n{\"summary\":\"The team reviewed staging latency. Outcomes were documented. Deployment stays scheduled for Friday.\",\"keyDecisions\":[\"D-01: Hold staging freeze\"],\"sectionsData\":{\"exec-summary\":\"ok\"}}\n```";
        let val = parse_structured_mom_json(fenced, "Staging Review").unwrap();
        assert_eq!(val.get("title").unwrap().as_str().unwrap(), "Staging Review");

        let empty = "{\"summary\":\"\",\"sectionsData\":{}}";
        assert!(parse_structured_mom_json(empty, "Staging Review").is_err());
    }

    #[test]
    fn transcript_formatter_skips_empty_lines_and_fills_missing_time_and_speaker() {
        let segments = vec![
            TranscriptInputSegment {
                time: Some(" 00:12 ".into()),
                speaker: Some("  Morgan  ".into()),
                text: "  We agreed to move the release.  ".into(),
            },
            TranscriptInputSegment {
                time: None,
                speaker: Some("   ".into()),
                text: "Check the deployment dashboard tomorrow.".into(),
            },
            TranscriptInputSegment {
                time: None,
                speaker: None,
                text: "  \n ".into(),
            },
        ];

        assert_eq!(
            format_transcript_for_mom(&segments),
            "[ 00:12 ] Morgan: We agreed to move the release.\n[00:00] Speaker: Check the deployment dashboard tomorrow."
        );
    }

    #[test]
    fn default_prompts_include_standard_sections_language_and_trimmed_custom_guidance() {
        let (system, user) = build_structured_mom_prompts(
            "Sprint Review",
            "Custom",
            "custom-1",
            &[],
            &[],
            Some("  \n "),
            "  ",
            Some("  Keep names exact.  "),
            "Alex moved the review to Friday.",
        );

        assert!(system.contains("Target Language: English"));
        assert!(system.contains("Produce crisp, executive-ready Minutes of Meeting."));
        assert!(system.contains("`exec-summary`"));
        assert!(system.contains("`key-decisions`"));
        assert!(system.contains("Owner, Task, Due Date, Notes"));
        assert!(user.contains("Additional Guidance: Keep names exact."));
        assert!(user.contains("Alex moved the review to Friday."));

        let section = TemplateSectionSpec {
            id: "risks".into(),
            title: "Risks".into(),
            section_type: "bullets".into(),
            instruction: Some("   ".into()),
        };
        let (section_prompt, _) = build_structured_mom_prompts(
            "Review",
            "Custom",
            "custom-1",
            &[section],
            &["Risk".into()],
            None,
            " Arabic ",
            Some("  "),
            "Notes",
        );
        assert!(section_prompt.contains("Target Language: Arabic"));
        assert!(section_prompt.contains("Synthesize only facts grounded in the transcript."));
        assert!(section_prompt.contains("[Risk]"));
    }

    #[test]
    fn parser_reports_invalid_shapes_and_uses_a_fallback_title() {
        assert!(parse_structured_mom_json("no object here", "Fallback")
            .unwrap_err()
            .contains("No JSON object"));
        assert!(parse_structured_mom_json("{broken}", "Fallback")
            .unwrap_err()
            .contains("Invalid MOM JSON"));
        assert!(parse_structured_mom_json("[1, 2]", "Fallback")
            .unwrap_err()
            .contains("No JSON object"));

        let value = parse_structured_mom_json(
            "prefix {\"title\":\"  \",\"summary\":\"  \",\"sectionsData\":{\"risks\":[\"Review access\"]}} suffix",
            "Fallback title",
        )
        .unwrap();
        assert_eq!(value["title"], "Fallback title");
    }

    #[test]
    fn grounded_fallback_handles_duplicate_speakers_long_topics_and_empty_transcripts() {
        let long_topic = format!(
            "{} additional context about the quarterly migration.",
            "Database migration ".repeat(12)
        );
        let segments = vec![
            TranscriptInputSegment {
                time: None,
                speaker: Some("Alex".into()),
                text: long_topic.clone(),
            },
            TranscriptInputSegment {
                time: None,
                speaker: Some(" alex ".into()),
                text: "The team will verify migration backups tomorrow.".into(),
            },
            TranscriptInputSegment {
                time: None,
                speaker: Some("Unknown".into()),
                text: "Morgan will publish the performance report after testing.".into(),
            },
            TranscriptInputSegment {
                time: None,
                speaker: Some("Speaker".into()),
                text: "Operations will confirm the rollout schedule before deployment.".into(),
            },
            TranscriptInputSegment {
                time: None,
                speaker: None,
                text: "The release owner will notify support teams.".into(),
            },
            TranscriptInputSegment {
                time: None,
                speaker: None,
                text: "This fifth topic is intentionally outside the highlight cap.".into(),
            },
        ];
        let response = build_grounded_fallback_mom(
            "Migration Review",
            &segments,
            "Standard",
            "std-mom",
            "English",
            "offline",
            120,
            None,
        );
        assert_eq!(response.attendees, vec!["Alex"]);
        assert!(response.summary.contains("6 spoken segments"));
        assert_eq!(response.discussion_highlights.len(), 3);
        assert!(response.discussion_highlights[0].len() <= 143);
        assert!(response.used_fallback);
        assert_eq!(response.generation_time_ms, 120);

        let minimal = build_grounded_fallback_mom(
            "Empty Review",
            &[TranscriptInputSegment {
                time: None,
                speaker: Some("Unknown".into()),
                text: "um".into(),
            }],
            "Standard",
            "std-mom",
            "English",
            "offline",
            0,
            Some(MomAiError {
                code: "offline".into(),
                message: "No provider".into(),
            }),
        );
        assert_eq!(minimal.attendees, vec!["Participant"]);
        assert!(minimal.summary.contains("minimal spoken content"));
        assert_eq!(minimal.ai_error.unwrap().code, "offline");
        assert_eq!(minimal.discussion_highlights.len(), 1);
    }

    #[test]
    fn chunk_merge_deduplicates_all_normalized_fields_and_keeps_topics_in_order() {
        let first = ChunkMapExtraction {
            participants: vec![" Alex ".into(), " ".into()],
            topics: vec![" Release planning ".into(), "Risk review".into()],
            decisions: vec!["Approve staging".into()],
            actions: vec![RawActionCandidate {
                task: "Publish dashboard".into(),
                owner: "Jo".into(),
                ..Default::default()
            }],
            highlights: vec!["Monitor latency".into()],
            next_steps: vec!["Notify support".into()],
        };
        let second = ChunkMapExtraction {
            participants: vec!["alex".into(), "Mina".into()],
            topics: vec!["Release planning".into()],
            decisions: vec![" approve staging ".into(), "Confirm rollback".into()],
            actions: vec![RawActionCandidate {
                task: " publish dashboard ".into(),
                owner: "Other".into(),
                ..Default::default()
            }],
            highlights: vec![" monitor latency ".into(), "Check error rate".into()],
            next_steps: vec!["notify support".into(), "Schedule review".into()],
        };

        let merged = merge_chunk_extractions(&[(0, first), (1, second)]);
        assert_eq!(merged.participants, vec!["Alex", "Mina"]);
        assert_eq!(
            merged.topics,
            vec!["Release planning", "Risk review", "Release planning"]
        );
        assert_eq!(
            merged.decisions,
            vec!["Approve staging", "Confirm rollback"]
        );
        assert_eq!(merged.actions.len(), 1);
        assert_eq!(
            merged.highlights,
            vec!["Monitor latency", "Check error rate"]
        );
        assert_eq!(merged.next_steps, vec!["Notify support", "Schedule review"]);
    }

    #[test]
    fn grounding_keeps_generic_items_for_empty_sources_and_normalizes_defaults() {
        assert!(extract_grounding_keywords("the and will have").is_empty());
        assert!(extract_grounding_keywords("2026 42").contains("2026"));

        let (decisions, actions, dropped) = self_check_mom_grounding(
            "the and will have",
            vec!["D-09: Follow up".into(), "Uncoded short item".into()],
            vec![MomActionItem {
                id: "action-1".into(),
                owner: "  ".into(),
                task: "Follow up".into(),
                due: "  ".into(),
                notes: String::new(),
                completed: false,
            }
            ],
        );
        assert_eq!(dropped, 0);
        assert_eq!(decisions, vec!["D-01: Follow up", "D-02: Uncoded short item"]);
        assert_eq!(actions[0].owner, "Unassigned");
        assert_eq!(actions[0].due, "TBD");
    }

    #[test]
    fn parser_handles_fences_without_labels_and_non_string_titles() {
        let parsed = parse_structured_mom_json(
            "```\n{\"title\": 7, \"summary\": \"Visible summary for the team\"}\n```",
            "Fallback title",
        )
        .unwrap();
        assert_eq!(parsed["title"], "Fallback title");
        assert!(parse_structured_mom_json("```json {\"summary\":\"missing brace\"}", "Fallback")
            .unwrap_err()
            .contains("No JSON object"));
    }

    #[tokio::test]
    async fn cancel_command_reports_missing_jobs_and_cancels_registered_jobs() {
        let meeting_id = "mom-cancel-coverage";
        get_mom_jobs().lock().unwrap().remove(meeting_id);
        assert!(!api_cancel_structured_mom(meeting_id.into()).await.unwrap());

        let token = CancellationToken::new();
        get_mom_jobs()
            .lock()
            .unwrap()
            .insert(meeting_id.into(), token.clone());
        assert!(api_cancel_structured_mom(meeting_id.into()).await.unwrap());
        assert!(token.is_cancelled());
        get_mom_jobs().lock().unwrap().remove(meeting_id);
    }

    #[tokio::test]
    async fn generate_command_rejects_empty_transcripts_and_uses_unconfigured_fallback() {
        let (_dir, app) = test_app().await;
        let state = app.state::<AppState>();

        let error = api_generate_structured_mom(
            app.handle().clone(),
            state.clone(),
            Some("mom-empty-transcript-coverage".into()),
            vec![TranscriptInputSegment {
                time: None,
                speaker: None,
                text: "   ".into(),
            }],
            Some("Custom title".into()),
            None,
            None,
            None,
            None,
            None,
            None,
            None,
        )
        .await
        .unwrap_err();
        assert_eq!(error, "No transcript speech content available to summarize.");
        assert!(!get_mom_jobs()
            .lock()
            .unwrap()
            .contains_key("mom-empty-transcript-coverage"));

        let result = api_generate_structured_mom(
            app.handle().clone(),
            state,
            Some("mom-unconfigured-coverage".into()),
            vec![TranscriptInputSegment {
                time: Some("00:05".into()),
                speaker: Some(" Alex ".into()),
                text: "The team approved the staged release and assigned Morgan to prepare rollout metrics.".into(),
            }],
            Some("  Release review  ".into()),
            None,
            None,
            None,
            None,
            None,
            None,
            None,
        )
        .await
        .unwrap();

        assert!(result.used_fallback);
        assert_eq!(result.title, "Release review");
        assert_eq!(result.attendees, vec!["Alex"]);
        assert!(result.summary.contains("approved the staged release"));
        assert_eq!(result.ai_error.unwrap().code, "not_configured");
        assert!(!get_mom_jobs()
            .lock()
            .unwrap()
            .contains_key("mom-unconfigured-coverage"));
    }

    #[tokio::test]
    async fn generate_command_uses_custom_openai_response_and_keeps_grounded_fields() {
        let (_dir, app) = test_app().await;
        let pool = app.state::<AppState>().db_manager.pool().clone();
        let model_content = serde_json::json!({
            "title": "Migration Review",
            "attendees": ["Alex", "Morgan"],
            "summary": "The team approved a database migration and reviewed query latency.",
            "keyDecisions": ["D-01: Approved the database migration"],
            "actionItems": [{
                "owner": "Morgan",
                "task": "Run backup validation",
                "due": "Tomorrow",
                "notes": "Before deployment"
            }],
            "discussionHighlights": ["Reviewed query latency"],
            "nextSteps": ["Notify support"],
            "sectionsData": {
                "key-decisions": ["raw decision"],
                "action-items": []
            }
        })
        .to_string();
        let (endpoint, server) = serve_chat_completion(&model_content).await;
        sqlx::query(
            "INSERT INTO settings (id, provider, model, whisperModel, ollamaEndpoint) \
             VALUES ('1', 'custom-openai', 'local-coverage-model', 'large-v3', ?) \
             ON CONFLICT(id) DO UPDATE SET provider = excluded.provider, model = excluded.model, ollamaEndpoint = excluded.ollamaEndpoint",
        )
        .bind(&endpoint)
        .execute(&pool)
        .await
        .unwrap();

        let result = api_generate_structured_mom(
            app.handle().clone(),
            app.state::<AppState>(),
            Some("mom-custom-openai-coverage".into()),
            vec![
                TranscriptInputSegment {
                    time: Some("00:01".into()),
                    speaker: Some("Alex".into()),
                    text: "We approved the database migration after reviewing query latency.".into(),
                },
                TranscriptInputSegment {
                    time: Some("00:12".into()),
                    speaker: Some("Morgan".into()),
                    text: "I will run backup validation tomorrow before deployment and notify support.".into(),
                },
            ],
            Some("Weekly Review".into()),
            None,
            None,
            None,
            None,
            None,
            Some("English".into()),
            None,
        )
        .await
        .unwrap();

        let request = server.await.unwrap().to_ascii_lowercase();
        assert!(request.starts_with("post /v1/chat/completions http/1.1"));
        assert!(request.contains("local-coverage-model"));
        assert_eq!(result.title, "Migration Review");
        assert_eq!(result.attendees, vec!["Alex", "Morgan"]);
        assert!(!result.used_fallback);
        assert_eq!(
            result.key_decisions,
            vec!["D-01: Approved the database migration"]
        );
        assert_eq!(result.action_items.len(), 1);
        assert_eq!(result.action_items[0].owner, "Morgan");
        assert_eq!(result.action_items[0].due, "Tomorrow");
        assert_eq!(result.discussion_highlights, vec!["Reviewed query latency"]);
        assert_eq!(result.next_steps, vec!["Notify support"]);
        assert_eq!(
            result.sections_data["key-decisions"][0],
            result.key_decisions[0]
        );
        assert_eq!(
            result.sections_data["action-items"][0]["task"],
            "Run backup validation"
        );
        assert!(result.ai_error.is_none());
        assert!(!get_mom_jobs()
            .lock()
            .unwrap()
            .contains_key("mom-custom-openai-coverage"));
    }

    #[tokio::test]
    async fn generate_command_map_reduces_long_transcripts_before_writing_grounded_mom() {
        let _health_guard = crate::summary::ai_provider_store::AI_HEALTH_TEST_LOCK.lock().await;
        crate::summary::ai_provider_store::clear_cached_health_state();
        let (_dir, app) = test_app().await;
        let pool = app.state::<AppState>().db_manager.pool().clone();
        let transcript_text = "We agreed to migrate database clusters by December 12 and archive legacy buckets.";
        let transcript: Vec<_> = (0..250)
            .map(|_| TranscriptInputSegment {
                time: Some("00:05".into()),
                speaker: Some("Alice".into()),
                text: transcript_text.into(),
            })
            .collect();
        let full_text = format_transcript_for_mom(&transcript);
        let expected_map_requests = chunk_text(&full_text, 2500, 150).len();
        assert!(rough_token_count(&full_text) > 3500);
        let map_content = r#"{"participants":["Alice"],"topics":["Database migration"],"decisions":["Approve database migration by December 12"],"actions":[],"highlights":["Archive legacy buckets"],"nextSteps":["Complete migration"]}"#;
        let reduce_content = r#"{"title":"Database Migration Review","attendees":["Alice"],"summary":"The team agreed to migrate database clusters by December 12 and archive legacy buckets.","keyDecisions":["D-01: Approve the database migration by December 12"],"actionItems":[],"discussionHighlights":["The legacy buckets will be archived."],"nextSteps":["Complete the migration."],"sectionsData":{"exec-summary":"The team agreed to migrate database clusters by December 12.","key-decisions":["D-01: Approve the database migration by December 12"]}}"#;
        let (endpoint, server) = serve_map_reduce_completions(
            map_content,
            reduce_content,
            expected_map_requests + 1,
        )
        .await;
        sqlx::query(
            "INSERT INTO settings (id, provider, model, whisperModel, ollamaEndpoint) \
             VALUES ('1', 'custom-openai', 'coverage-map-reduce-model', 'large-v3', ?) \
             ON CONFLICT(id) DO UPDATE SET provider = excluded.provider, model = excluded.model, ollamaEndpoint = excluded.ollamaEndpoint",
        )
        .bind(&endpoint)
        .execute(&pool)
        .await
        .unwrap();

        let result = api_generate_structured_mom(
            app.handle().clone(),
            app.state::<AppState>(),
            Some("mom-map-reduce-coverage".into()),
            transcript,
            Some("Quarterly Migration".into()),
            None,
            None,
            None,
            None,
            None,
            Some("English".into()),
            None,
        )
        .await
        .unwrap();
        let requests = server.await.unwrap();
        let map_requests = requests
            .iter()
            .filter(|request| request.contains("Extract structured facts from this transcript chunk"))
            .count();
        assert_eq!(map_requests, expected_map_requests);
        assert_eq!(requests.len(), expected_map_requests + 1);
        assert_eq!(result.title, "Database Migration Review");
        assert!(!result.used_fallback);
        assert!(result.key_decisions.iter().any(|d| d.contains("December 12")));
        assert!(!result.attendees.is_empty());
        crate::summary::ai_provider_store::clear_cached_health_state();
    }
}
