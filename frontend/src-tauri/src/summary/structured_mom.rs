use crate::database::repositories::summary::SummaryProcessesRepository;
use crate::progress::{WeightedProgressTracker, MOM_PIPELINE_PHASES};
use crate::summary::ai_provider_store::{
    check_builtin_model_ready, get_active_api_key, get_default_llm_status, map_summary_error,
    provider_display_name,
};
use crate::summary::llm_client::{generate_summary_streaming, LLMProvider};
use crate::summary::processor::{chunk_text, rough_token_count};
use crate::summary::summary_engine::warm_builtin_sidecar;
use crate::state::AppState;
use dashmap::DashMap;
use log::{info, warn};
use regex::Regex;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, Runtime, State};
use tokio::sync::Semaphore;
use tokio::task::JoinSet;
use tokio_util::sync::CancellationToken;

static MOM_JOBS: OnceLock<Arc<Mutex<HashMap<String, CancellationToken>>>> = OnceLock::new();
static MOM_CACHE: OnceLock<DashMap<String, StructuredMomResponse>> = OnceLock::new();

fn get_mom_jobs() -> &'static Arc<Mutex<HashMap<String, CancellationToken>>> {
    MOM_JOBS.get_or_init(|| Arc::new(Mutex::new(HashMap::new())))
}

fn get_mom_cache() -> &'static DashMap<String, StructuredMomResponse> {
    MOM_CACHE.get_or_init(DashMap::new)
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
    pub job_id: String,
    pub meeting_id: String,
    pub stage: String,
    pub stage_label: String,
    pub phase: String,
    pub phase_percent: u8,
    pub overall_percent: u8,
    pub message: String,
    pub waiting: bool,
    pub done: usize,
    pub total: usize,
    pub elapsed_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct MomParticipant {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub role: Option<String>,
    #[serde(default)]
    pub evidence: String,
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
    #[serde(default)]
    pub participants: Vec<MomParticipant>,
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

/// Prompt-only transcript compaction: merges consecutive turns by the same speaker,
/// strips redundant per-line timestamps, and trims standalone speech fillers ("um", "uh").
/// Never modifies stored transcript rows in the database.
pub fn compact_transcript_for_mom(segments: &[TranscriptInputSegment]) -> String {
    let filler_re = Regex::new(r"(?i)\b(?:um+|uh+|ah+|er+|hmm+|you know)\b[,]?").unwrap();
    let ws_re = Regex::new(r"\s{2,}").unwrap();
    let mut blocks: Vec<(String, String)> = Vec::new();

    for s in segments {
        let raw = s.text.trim();
        if raw.is_empty() {
            continue;
        }
        let cleaned = filler_re.replace_all(raw, " ");
        let cleaned = ws_re.replace_all(&cleaned, " ").trim().to_string();
        let line_text = if cleaned.is_empty() { raw.to_string() } else { cleaned };

        let sp = s
            .speaker
            .as_deref()
            .map(str::trim)
            .filter(|x| !x.is_empty())
            .unwrap_or("Speaker")
            .to_string();

        if let Some((last_sp, last_body)) = blocks.last_mut() {
            if last_sp.eq_ignore_ascii_case(&sp) && last_body.len() < 900 {
                if !last_body.ends_with('.') && !last_body.ends_with('?') && !last_body.ends_with('!') {
                    last_body.push('.');
                }
                last_body.push(' ');
                last_body.push_str(&line_text);
                continue;
            }
        }
        blocks.push((sp, line_text));
    }

    blocks
        .into_iter()
        .map(|(sp, body)| format!("{}: {}", sp, body))
        .collect::<Vec<_>>()
        .join("\n")
}

fn is_generic_speaker_label(name: &str) -> bool {
    let clean = name.trim().to_lowercase();
    if clean.is_empty() || clean.len() < 2 {
        return true;
    }
    if matches!(
        clean.as_str(),
        "speaker"
            | "facilitator"
            | "host"
            | "moderator"
            | "interviewer"
            | "participant"
            | "participants"
            | "attendee"
            | "attendees"
            | "guest"
            | "you"
            | "me"
            | "mic"
            | "microphone"
            | "system"
            | "system audio"
            | "unknown"
            | "unassigned"
            | "team"
            | "everyone"
            | "assistant"
            | "narrator"
    ) {
        return true;
    }
    let sp_num_re = Regex::new(r"^(?:speaker|participant|person|guest|user)\s*\d+$").unwrap();
    sp_num_re.is_match(&clean)
}

fn non_name_capitalized_words() -> HashSet<&'static str> {
    [
        "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
        "january", "february", "march", "april", "may", "june", "july", "august",
        "september", "october", "november", "december", "today", "tomorrow", "yesterday",
        "team", "group", "project", "sprint", "quarter", "roadmap", "review", "design",
        "product", "engineering", "sales", "marketing", "operations", "finance", "legal",
        "budget", "staging", "production", "release", "update", "migration", "database",
        "cluster", "clusters", "backend", "frontend", "client", "server", "summary",
        "everyone", "everybody", "somebody", "someone", "anyone", "nothing", "everything",
        "thanks", "thank", "hello", "awesome", "agreed", "alright", "please", "sorry",
        "notes", "agenda", "action", "decision", "minutes", "transcript", "model",
        "here", "there", "where", "when", "what", "which", "this", "that", "these", "those",
    ]
    .into_iter()
    .collect()
}

fn name_variants_match(shorter_lower: &str, longer_lower: &str) -> bool {
    if shorter_lower == longer_lower {
        return true;
    }
    let s_tokens: Vec<&str> = shorter_lower.split_whitespace().collect();
    let l_tokens: Vec<&str> = longer_lower.split_whitespace().collect();
    if s_tokens.len() == 1 && l_tokens.len() >= 2 && l_tokens[0] == s_tokens[0] {
        // e.g., "sarah" matches "sarah chen"
        return true;
    }
    if s_tokens.len() == 1 && l_tokens.len() == 1 {
        let s0 = s_tokens[0];
        let l0 = l_tokens[0];
        // e.g., "dan" <-> "daniel", "alex" <-> "alexander" (min 3-char first-name stem)
        if s0.len() >= 3 && l0.len() > s0.len() && l0.starts_with(s0) {
            return true;
        }
    }
    false
}

/// Merge short/full participant name variants (e.g., "Dan" + "Daniel" -> "Daniel").
pub fn merge_participant_variants(items: Vec<MomParticipant>) -> Vec<MomParticipant> {
    let mut merged: Vec<MomParticipant> = Vec::new();
    for item in items {
        let trimmed = item.name.trim().to_string();
        if is_generic_speaker_label(&trimmed) {
            continue;
        }
        let item_lower = trimmed.to_lowercase();
        let mut matched_idx: Option<usize> = None;
        for (idx, existing) in merged.iter().enumerate() {
            let ex_lower = existing.name.to_lowercase();
            if name_variants_match(&item_lower, &ex_lower) || name_variants_match(&ex_lower, &item_lower) {
                matched_idx = Some(idx);
                break;
            }
        }
        if let Some(idx) = matched_idx {
            // Prefer the longer / more informative canonical name
            if trimmed.len() > merged[idx].name.len() {
                merged[idx].name = trimmed;
            }
            if merged[idx].role.is_none() && item.role.is_some() {
                merged[idx].role = item.role;
            }
            if merged[idx].evidence.is_empty() && !item.evidence.is_empty() {
                merged[idx].evidence = item.evidence;
            }
        } else {
            merged.push(MomParticipant {
                name: trimmed,
                role: item.role.filter(|r| !r.trim().is_empty()),
                evidence: item.evidence.trim().to_string(),
            });
        }
    }
    merged
}

/// Cheap deterministic regex + capitalization pre-pass extracting grounded participant candidates.
pub fn extract_participant_candidates(segments: &[TranscriptInputSegment]) -> Vec<MomParticipant> {
    let stop_caps = non_name_capitalized_words();
    let mut candidates: Vec<MomParticipant> = Vec::new();

    let patterns: Vec<Regex> = vec![
        Regex::new(r"(?i)\b(?:i'm|i am|my name is|this is|call me)\s+([A-Z][a-z]{1,20}(?:\s+[A-Z][a-z]{1,20})?)").unwrap(),
        Regex::new(r"\b(?:Hi|Hello|Hey|Thanks|Thank you|Morning|Afternoon|Welcome),?\s+([A-Z][a-z]{1,20})(?:[,\.\?!]|\b)").unwrap(),
        Regex::new(r"\b([A-Z][a-z]{1,20}(?:\s+[A-Z][a-z]{1,20})?)\s+(?:will|can|should|needs to|agreed to|owns|is handling|to review|to prepare|to send|please)\b").unwrap(),
        Regex::new(r"(?i)\b(?:thanks|ask|tell|with|from|assign(?:ed)?\s+to|follow up with)\s+([A-Z][a-z]{1,20}(?:\s+[A-Z][a-z]{1,20})?)\b").unwrap(),
    ];

    for seg in segments {
        if let Some(sp) = seg.speaker.as_deref().map(str::trim) {
            if !sp.is_empty() && !is_generic_speaker_label(sp) {
                candidates.push(MomParticipant {
                    name: sp.to_string(),
                    role: None,
                    evidence: format!("Speaker label: {}", sp),
                });
            }
        }
        let text = seg.text.trim();
        for re in &patterns {
            for cap in re.captures_iter(text) {
                if let Some(m) = cap.get(1) {
                    let raw_name = m.as_str().trim();
                    let first_tok = raw_name.split_whitespace().next().unwrap_or("").to_lowercase();
                    if raw_name.len() < 2
                        || stop_caps.contains(first_tok.as_str())
                        || is_generic_speaker_label(raw_name)
                    {
                        continue;
                    }
                    // Ensure at least the matched token in source text actually starts uppercase
                    if !raw_name.chars().next().is_some_and(|c| c.is_uppercase()) {
                        continue;
                    }
                    let snippet: String = text.chars().take(100).collect();
                    candidates.push(MomParticipant {
                        name: raw_name.to_string(),
                        role: None,
                        evidence: snippet,
                    });
                }
            }
        }
    }

    merge_participant_variants(candidates)
}

fn name_appears_in_transcript(name: &str, full_text_lower: &str, speaker_labels_lower: &[String]) -> bool {
    let trimmed = name.trim().to_lowercase();
    if trimmed.is_empty() || is_generic_speaker_label(&trimmed) {
        return false;
    }
    if speaker_labels_lower.iter().any(|sp| sp == &trimmed) {
        return true;
    }
    for tok in trimmed.split_whitespace() {
        if tok.len() >= 2 {
            let escaped = regex::escape(tok);
            if let Ok(re) = Regex::new(&format!(r"\b{}\b", escaped)) {
                if re.is_match(full_text_lower) {
                    return true;
                }
            }
        }
    }
    false
}

/// Post-verify LLM participants against transcript text & regex candidates:
/// drops invented names & generic labels, merges variants ("Dan" + "Daniel"), and leaves empty
/// if no one is named in the transcript.
pub fn verify_mom_participants(
    llm_participants: Vec<MomParticipant>,
    llm_attendees: Vec<String>,
    segments: &[TranscriptInputSegment],
    full_text: &str,
) -> Vec<MomParticipant> {
    let text_lower = full_text.to_lowercase();
    let speaker_labels_lower: Vec<String> = segments
        .iter()
        .filter_map(|s| s.speaker.as_deref().map(|x| x.trim().to_lowercase()))
        .filter(|s| !s.is_empty() && !is_generic_speaker_label(s))
        .collect();

    let mut verified: Vec<MomParticipant> = Vec::new();
    for p in llm_participants {
        if name_appears_in_transcript(&p.name, &text_lower, &speaker_labels_lower) {
            verified.push(p);
        }
    }
    for att in llm_attendees {
        if name_appears_in_transcript(&att, &text_lower, &speaker_labels_lower) {
            verified.push(MomParticipant {
                name: att.trim().to_string(),
                role: None,
                evidence: String::new(),
            });
        }
    }

    // Merge regex candidates that are explicitly grounded so obvious named attendees aren't dropped
    let regex_candidates = extract_participant_candidates(segments);
    for cand in regex_candidates {
        verified.push(cand);
    }

    merge_participant_variants(verified)
}

fn find_grounded_snippet(name: &str, segments: &[TranscriptInputSegment]) -> String {
    let first = name.split_whitespace().next().unwrap_or(name).to_lowercase();
    for seg in segments {
        if seg.text.to_lowercase().contains(&first) {
            return seg.text.trim().chars().take(100).collect();
        }
    }
    String::new()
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
    build_structured_mom_prompts_with_candidates(
        title,
        template_name,
        template_id,
        sections,
        table_columns,
        prompt_instructions,
        language,
        custom_prompt,
        transcript_or_notes,
        &[],
    )
}

pub fn build_structured_mom_prompts_with_candidates(
    title: &str,
    template_name: &str,
    template_id: &str,
    sections: &[TemplateSectionSpec],
    table_columns: &[String],
    prompt_instructions: Option<&str>,
    language: &str,
    custom_prompt: Option<&str>,
    transcript_or_notes: &str,
    participant_candidates: &[MomParticipant],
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

    let candidate_hint = if participant_candidates.is_empty() {
        "None detected automatically — only include someone if clearly named in the text."
            .to_string()
    } else {
        participant_candidates
            .iter()
            .map(|c| format!("{} ({})", c.name, c.evidence))
            .collect::<Vec<_>>()
            .join("; ")
    };

    let system_prompt = format!(
        "You are an expert executive Minutes of Meeting (MOM) writer.\n\
        Active Template: \"{template_name}\" (id: `{template_id}`).\n\
        Template Instructions: {tmpl_note}\n\
        Target Language: {lang} (keep person names, product names, numbers, and codes accurate).\n\n\
        QUALITY RULES (MANDATORY):\n\
        1. Write cleanly in past tense (\"The team decided...\", \"Sarah committed to...\"). Never copy spoken fillers or timestamps.\n\
        2. `participants`: array of `{{\"name\":\"...\",\"role\":null or \"...\",\"evidence\":\"short quote mentioning them\"}}`. Include ONLY people clearly named in the transcript (introductions, greetings like \"thanks, Eric\", task assignments like \"Sarah will...\"). Merge variants (\"Dan\" + \"Daniel\" -> \"Daniel\"). EXCLUDE speaker label words (\"Speaker\", \"Facilitator\", \"Host\", \"Participant\"). NEVER invent names; return `[]` if none are named.\n\
        3. `summary` (Executive Summary): 3 to 5 concise past-tense sentences summarizing meeting purpose, decisions, and outcomes.\n\
        4. `keyDecisions`: prefix each decision with `D-01: ...`, `D-02: ...`. Only include genuine decisions backed by the transcript.\n\
        5. `actionItems`: array of `{{\"owner\":\"...\",\"task\":\"...\",\"due\":\"...\",\"notes\":\"...\"}}`. Use a verified participant name if assigned, otherwise `\"Unassigned\"`; `\"TBD\"` if no deadline stated.\n\
        6. Populate `sectionsData` object keyed by EVERY template section id listed below (for `text`: concise paragraph; for `bullets`: array of concise strings; for `table`: array of row objects matching [{cols_desc}]).\n\
        7. Output ONLY a single valid JSON object with these exact keys:\n\
           {{\"title\":\"...\",\"participants\":[{{\"name\":\"...\",\"role\":null,\"evidence\":\"...\"}}],\"attendees\":[\"...\"],\"summary\":\"...\",\"keyDecisions\":[\"D-01: ...\"],\"actionItems\":[{{\"owner\":\"...\",\"task\":\"...\",\"due\":\"...\",\"notes\":\"...\"}}],\"discussionHighlights\":[\"...\"],\"nextSteps\":[\"...\"],\"sectionsData\":{{...}}}}\n\n\
        TEMPLATE SECTIONS:\n{sections}",
        template_name = template_name,
        template_id = template_id,
        tmpl_note = tmpl_note,
        lang = lang,
        cols_desc = cols_desc,
        sections = section_spec_lines.join("\n"),
    );

    let extra = custom_prompt
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|c| format!("\nAdditional Guidance: {}", c))
        .unwrap_or_default();

    let user_prompt = format!(
        "Meeting Title: {title}\nDetected Name Hints: {candidate_hint}{extra}\n\nSOURCE CONTENT:\n{content}\n\nRespond ONLY with the valid MOM JSON object.",
        title = title,
        candidate_hint = candidate_hint,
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
    let participants = extract_participant_candidates(segments);
    let speakers: Vec<String> = participants.iter().map(|p| p.name.clone()).collect();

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
        participants,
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
    tracker: &mut WeightedProgressTracker,
    meeting_id: &str,
    phase: &str,
    stage_label: &str,
    done: usize,
    total: usize,
    waiting: bool,
) {
    let phase_pct = if total == 0 {
        0
    } else {
        ((done * 100) / total).min(100) as u8
    };
    let unified = tracker.advance(phase, phase_pct, stage_label, waiting);
    let _ = app.emit(
        "mom_generation_progress",
        MomProgressEvent {
            job_id: unified.job_id,
            meeting_id: meeting_id.to_string(),
            stage: phase.to_string(),
            stage_label: stage_label.to_string(),
            phase: unified.phase,
            phase_percent: unified.phase_percent,
            overall_percent: unified.overall_percent,
            message: unified.message,
            waiting,
            done,
            total,
            elapsed_ms: unified.elapsed_ms,
        },
    );
}

fn resolve_fast_mom_model(provider: &LLMProvider, model: &str) -> String {
    let lower = model.trim().to_lowercase();
    match provider {
        LLMProvider::BuiltInAI => {
            if lower == "qwen3.5:4b" {
                "qwen3.5:2b".to_string()
            } else {
                model.to_string()
            }
        }
        LLMProvider::OpenAI => "gpt-4o-mini".to_string(),
        LLMProvider::Claude => "claude-3-5-haiku-latest".to_string(),
        LLMProvider::Gemini => "gemini-2.5-flash".to_string(),
        _ => model.to_string(),
    }
}

fn compute_mom_cache_key(
    compact_text: &str,
    tmpl_id: &str,
    sections: &[TemplateSectionSpec],
    cols: &[String],
    lang: &str,
    provider: &str,
    model: &str,
    custom_prompt: Option<&str>,
) -> String {
    let mut h = Sha256::new();
    h.update(compact_text.as_bytes());
    h.update(b"|");
    h.update(tmpl_id.as_bytes());
    h.update(b"|");
    for s in sections {
        h.update(s.id.as_bytes());
        h.update(s.section_type.as_bytes());
    }
    h.update(b"|");
    for c in cols {
        h.update(c.as_bytes());
    }
    h.update(b"|");
    h.update(lang.as_bytes());
    h.update(b"|");
    h.update(provider.as_bytes());
    h.update(b"|");
    h.update(model.as_bytes());
    h.update(b"|");
    h.update(custom_prompt.unwrap_or("").as_bytes());
    h.finalize()
        .iter()
        .map(|b| format!("{:02x}", b))
        .collect()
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

fn validate_and_normalize_sections(
    sections: &[TemplateSectionSpec],
    table_columns: &[String],
    sections_data: &mut HashMap<String, Value>,
    summary_prose: &str,
    decisions: &[String],
    actions: &[MomActionItem],
    highlights: &[String],
    next_steps: &[String],
) {
    let default_cols: Vec<String> = if table_columns.is_empty() {
        vec![
            "Owner".to_string(),
            "Task".to_string(),
            "Due Date".to_string(),
            "Notes".to_string(),
        ]
    } else {
        table_columns.to_vec()
    };

    for sec in sections {
        let entry = sections_data.entry(sec.id.clone()).or_insert_with(|| {
            match sec.section_type.as_str() {
                "table" => Value::Array(vec![]),
                "bullets" => Value::Array(vec![]),
                _ => Value::String(String::new()),
            }
        });

        match sec.section_type.as_str() {
            "text" => {
                if entry.as_str().map(str::trim).unwrap_or("").is_empty() && !summary_prose.is_empty() {
                    *entry = Value::String(summary_prose.to_string());
                }
            }
            "bullets" => {
                let is_empty = entry.as_array().map(|a| a.is_empty()).unwrap_or(true);
                if is_empty {
                    let fallback = if sec.id.contains("decision") {
                        decisions
                    } else if sec.id.contains("next") {
                        next_steps
                    } else {
                        highlights
                    };
                    *entry = Value::Array(fallback.iter().cloned().map(Value::String).collect());
                }
            }
            "table" => {
                if !entry.is_array() || entry.as_array().map(|a| a.is_empty()).unwrap_or(true) {
                    if !actions.is_empty() {
                        let rows: Vec<Value> = actions
                            .iter()
                            .map(|a| {
                                let mut obj = serde_json::Map::new();
                                for (idx, col) in default_cols.iter().enumerate() {
                                    let val = match idx {
                                        0 => a.owner.clone(),
                                        1 => a.task.clone(),
                                        2 => a.due.clone(),
                                        _ => a.notes.clone(),
                                    };
                                    obj.insert(col.clone(), Value::String(val));
                                }
                                Value::Object(obj)
                            })
                            .collect();
                        *entry = Value::Array(rows);
                    }
                }
            }
            _ => {}
        }
    }
}

fn reconcile_action_owners(actions: &mut [MomActionItem], participants: &[MomParticipant]) {
    if participants.is_empty() {
        return;
    }
    for action in actions.iter_mut() {
        let owner_lower = action.owner.trim().to_lowercase();
        if owner_lower.is_empty() || owner_lower == "unassigned" {
            continue;
        }
        for p in participants {
            let p_lower = p.name.to_lowercase();
            if name_variants_match(&owner_lower, &p_lower) {
                action.owner = p.name.clone();
                break;
            }
        }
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
    force_regenerate: Option<bool>,
    prefer_fast_model: Option<bool>,
    save_to_db: Option<bool>,
) -> Result<StructuredMomResponse, String> {
    let started = Instant::now();
    let mid = meeting_id.unwrap_or_else(|| format!("m-{}", uuid::Uuid::new_v4()));
    let mom_job_id = format!("mom-{}-{}", mid, started.elapsed().as_nanos());
    let mut tracker = WeightedProgressTracker::new(&mom_job_id, &MOM_PIPELINE_PHASES);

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

    let provider = LLMProvider::from_str(&llm_status.provider)?;
    let mut selected_model = llm_status.model.clone();
    if prefer_fast_model.unwrap_or(false) {
        let fast_cand = resolve_fast_mom_model(&provider, &selected_model);
        if provider != LLMProvider::BuiltInAI
            || check_builtin_model_ready(&app, &fast_cand).await
        {
            selected_model = fast_cand;
        }
    }

    let provider_label = provider_display_name(&llm_status.provider);
    let model_used = format!("{} • {}", provider_label, selected_model);

    emit_mom_progress(
        &app,
        &mut tracker,
        &mid,
        "reading",
        "Reading and compacting transcript",
        1,
        1,
        false,
    );

    let full_text = format_transcript_for_mom(&transcript);
    let compact_text = compact_transcript_for_mom(&transcript);
    if compact_text.trim().is_empty() {
        return Err("No transcript speech content available to summarize.".to_string());
    }

    let cache_key = compute_mom_cache_key(
        &compact_text,
        &tmpl_id,
        &sections,
        &cols,
        &lang,
        &llm_status.provider,
        &selected_model,
        custom_prompt.as_deref(),
    );
    if !force_regenerate.unwrap_or(false) {
        if let Some(cached) = get_mom_cache().get(&cache_key) {
            let mut hit = cached.value().clone();
            hit.title = title_val.clone();
            hit.generation_time_ms = started.elapsed().as_millis() as u64;
            emit_mom_progress(&app, &mut tracker, &mid, "saving", "Applying cached summary", 1, 1, false);
            if save_to_db.unwrap_or(false) {
                let val = serde_json::to_value(&hit).map_err(|e| e.to_string())?;
                SummaryProcessesRepository::update_meeting_summary(pool, &mid, &val)
                    .await
                    .map_err(|e| format!("Failed to save cached summary: {}", e))?;
            }
            let done_p = tracker.finish("Done");
            let _ = app.emit(
                "mom_generation_progress",
                MomProgressEvent {
                    job_id: done_p.job_id,
                    meeting_id: mid.clone(),
                    stage: "done".to_string(),
                    stage_label: "Complete".to_string(),
                    phase: done_p.phase,
                    phase_percent: done_p.phase_percent,
                    overall_percent: done_p.overall_percent,
                    message: done_p.message,
                    waiting: false,
                    done: 1,
                    total: 1,
                    elapsed_ms: done_p.elapsed_ms,
                },
            );
            return Ok(hit);
        }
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

    let api_key = get_active_api_key(pool, &llm_status.provider)
        .await
        .unwrap_or_default();
    let is_local = provider == LLMProvider::BuiltInAI || provider == LLMProvider::Ollama;
    let total_timeout = Duration::from_secs(if is_local { 360 } else { 180 });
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

    if provider == LLMProvider::BuiltInAI {
        if let Some(ref dir) = app_data_dir {
            let _ = warm_builtin_sidecar(dir, &selected_model).await;
        }
    }

    let candidate_participants = extract_participant_candidates(&transcript);
    let total_tokens = rough_token_count(&compact_text);
    // Single-pass threshold tuned to 32k context models & cloud endpoints:
    // fits 6-min through ~60-min compacted meetings in ONE call (eliminating multi-call latency).
    let single_pass_limit = if is_local { 8500 } else { 12000 };
    let reduce_input: String;

    if total_tokens > single_pass_limit {
        let chunks = chunk_text(&compact_text, 5000, 150);
        let num_chunks = chunks.len();
        emit_mom_progress(
            &app,
            &mut tracker,
            &mid,
            "extracting",
            &format!("Extracting decisions (0/{})", num_chunks),
            0,
            num_chunks,
            true,
        );

        let concurrency = if provider == LLMProvider::BuiltInAI {
            1
        } else if is_local {
            2
        } else {
            4
        };
        let sem = Arc::new(Semaphore::new(concurrency));
        let mut join_set: JoinSet<(usize, Result<ChunkMapExtraction, String>)> = JoinSet::new();

        let shared_client = Arc::new(client.clone());
        let shared_provider = Arc::new(provider.clone());
        let shared_model = Arc::new(selected_model.clone());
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
                let map_sys = "Extract structured facts from this transcript chunk. Output ONLY valid JSON: {\"participants\":[\"...\"],\"topics\":[\"...\"],\"decisions\":[\"...\"],\"actions\":[{\"owner\":\"Unassigned\",\"task\":\"...\",\"due\":\"TBD\",\"notes\":\"...\"}],\"highlights\":[\"...\"],\"nextSteps\":[\"...\"]}. Only include names & facts explicitly stated.";
                let map_user = format!("Transcript chunk {}:\n{}", idx + 1, chunk_str);

                let res = generate_summary_streaming(
                    &cli_c,
                    &prov_c,
                    &mod_c,
                    &key_c,
                    map_sys,
                    &map_user,
                    oll_c.as_deref(),
                    cus_c.as_deref(),
                    Some(600),
                    Some(0.2),
                    Some(0.9),
                    dir_c.as_ref().as_ref(),
                    Some(&tok_c),
                    |_| {},
                )
                .await;

                match res {
                    Ok(comp) => {
                        if let Some(slice) = extract_json_object_slice(&comp.content) {
                            if let Ok(parsed) = serde_json::from_str::<ChunkMapExtraction>(slice) {
                                return (idx, Ok(parsed));
                            }
                        }
                        (
                            idx,
                            Ok(ChunkMapExtraction {
                                highlights: vec![comp.content.chars().take(450).collect()],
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
                    &mut tracker,
                    &mid,
                    "extracting",
                    &format!("Extracting decisions ({}/{})", completed, num_chunks),
                    completed,
                    num_chunks,
                    completed < num_chunks,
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
        // Compact JSON (zero pretty whitespace bloat) cuts reduce prompt tokens significantly
        reduce_input = serde_json::to_string(&merged).unwrap_or_else(|_| compact_text.clone());
    } else {
        emit_mom_progress(
            &app,
            &mut tracker,
            &mid,
            "extracting",
            "Extracting participants and decisions",
            1,
            1,
            false,
        );
        reduce_input = compact_text.clone();
    }

    if cancel_token.is_cancelled() {
        return Err("Summary generation was cancelled".to_string());
    }

    emit_mom_progress(
        &app,
        &mut tracker,
        &mid,
        "writing",
        "Writing MOM sections",
        10,
        100,
        true,
    );

    let (sys_prompt, user_prompt) = build_structured_mom_prompts_with_candidates(
        &title_val,
        &tmpl_name,
        &tmpl_id,
        &sections,
        &cols,
        prompt_instructions.as_deref(),
        &lang,
        custom_prompt.as_deref(),
        &reduce_input,
        &candidate_participants,
    );

    let remaining = total_timeout.saturating_sub(started.elapsed()).max(Duration::from_secs(30));
    let app_clone = app.clone();
    let mid_clone = mid.clone();
    let last_stream_emit = Arc::new(Mutex::new(Instant::now()));
    let stream_tracker = Arc::new(Mutex::new(tracker.clone()));

    let reduce_future = generate_summary_streaming(
        &client,
        &provider,
        &selected_model,
        &api_key,
        &sys_prompt,
        &user_prompt,
        ollama_ep,
        custom_ep,
        Some(1400),
        Some(0.2),
        Some(0.9),
        app_data_dir.as_ref(),
        Some(&cancel_token),
        move |chars_received| {
            let Ok(mut last) = last_stream_emit.lock() else { return; };
            if last.elapsed() >= Duration::from_millis(450) {
                *last = Instant::now();
                if let Ok(mut tr) = stream_tracker.lock() {
                    let est_pct = ((chars_received / 30).clamp(15, 92)) as u8;
                    let unified = tr.advance("writing", est_pct, "Streaming MOM response...", true);
                    let _ = app_clone.emit(
                        "mom_generation_progress",
                        MomProgressEvent {
                            job_id: unified.job_id,
                            meeting_id: mid_clone.clone(),
                            stage: "writing".to_string(),
                            stage_label: "Writing sections".to_string(),
                            phase: unified.phase,
                            phase_percent: unified.phase_percent,
                            overall_percent: unified.overall_percent,
                            message: unified.message,
                            waiting: true,
                            done: est_pct as usize,
                            total: 100,
                            elapsed_ms: unified.elapsed_ms,
                        },
                    );
                }
            }
        },
    );

    let mut parsed_json: Option<Value> = None;
    let mut err_msg_opt: Option<String> = None;

    match tokio::time::timeout(remaining, reduce_future).await {
        Ok(Ok(comp)) => match parse_structured_mom_json(&comp.content, &title_val) {
            Ok(v) => parsed_json = Some(v),
            Err(parse_err) => {
                warn!("[MOM] Repairing malformed MOM JSON for {}: {}", mid, parse_err);
                let repair_prompt = format!(
                    "{}\n\nREPAIR REQUIRED ({}). Reply ONLY with a single valid JSON object.",
                    user_prompt, parse_err
                );
                if let Ok(comp2) = generate_summary_streaming(
                    &client,
                    &provider,
                    &selected_model,
                    &api_key,
                    &sys_prompt,
                    &repair_prompt,
                    ollama_ep,
                    custom_ep,
                    Some(1400),
                    Some(0.1),
                    Some(0.9),
                    app_data_dir.as_ref(),
                    Some(&cancel_token),
                    |_| {},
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

    emit_mom_progress(
        &app,
        &mut tracker,
        &mid,
        "validating",
        "Verifying participants and schema",
        1,
        1,
        false,
    );

    let obj = root_val.as_object().unwrap();
    let final_title = obj
        .get("title")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&title_val)
        .to_string();

    let raw_llm_participants: Vec<MomParticipant> = obj
        .get("participants")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|p| {
                    let name = p.get("name").and_then(|n| n.as_str())?.trim();
                    if name.is_empty() {
                        return None;
                    }
                    let role = p
                        .get("role")
                        .and_then(|r| r.as_str())
                        .map(str::trim)
                        .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("null"))
                        .map(str::to_string);
                    let evidence = p
                        .get("evidence")
                        .and_then(|e| e.as_str())
                        .map(str::trim)
                        .unwrap_or("")
                        .to_string();
                    Some(MomParticipant {
                        name: name.to_string(),
                        role,
                        evidence: if evidence.is_empty() {
                            find_grounded_snippet(name, &transcript)
                        } else {
                            evidence
                        },
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    let raw_llm_attendees: Vec<String> = obj
        .get("attendees")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.as_str().map(str::trim))
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default();

    let verified_participants = verify_mom_participants(
        raw_llm_participants,
        raw_llm_attendees,
        &transcript,
        &full_text,
    );
    let attendees: Vec<String> = verified_participants
        .iter()
        .map(|p| p.name.clone())
        .collect();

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

    let (checked_decisions, mut checked_actions, dropped_count) =
        self_check_mom_grounding(&full_text, raw_decisions, raw_actions);
    reconcile_action_owners(&mut checked_actions, &verified_participants);

    let mut sections_data: HashMap<String, Value> = obj
        .get("sectionsData")
        .and_then(|v| v.as_object())
        .map(|m| m.iter().map(|(k, v)| (k.clone(), v.clone())).collect())
        .unwrap_or_default();

    validate_and_normalize_sections(
        &sections,
        &cols,
        &mut sections_data,
        &summary_prose,
        &checked_decisions,
        &checked_actions,
        &discussion_highlights,
        &next_steps,
    );

    // Sync checked decisions/actions back into corresponding section keys if present
    if let Some(val) = sections_data.get_mut("key-decisions") {
        *val = Value::Array(checked_decisions.iter().cloned().map(Value::String).collect());
    }
    if let Some(val) = sections_data.get_mut("action-items") {
        *val = serde_json::to_value(&checked_actions).unwrap_or(Value::Array(vec![]));
    }

    emit_mom_progress(&app, &mut tracker, &mid, "saving", "Saving MOM", 50, 100, false);

    let elapsed_ms = started.elapsed().as_millis() as u64;
    let resp = StructuredMomResponse {
        title: final_title,
        date: chrono::Utc::now().format("%Y-%m-%d").to_string(),
        attendees,
        participants: verified_participants,
        summary: summary_prose,
        key_decisions: checked_decisions,
        action_items: checked_actions,
        discussion_highlights,
        next_steps,
        sections_data,
        template: tmpl_name,
        template_id: tmpl_id,
        language: lang,
        model_used: model_used.clone(),
        generation_time_ms: elapsed_ms,
        dropped_ungrounded_count: dropped_count,
        used_fallback: false,
        ai_error: None,
    };

    if save_to_db.unwrap_or(false) {
        let val = serde_json::to_value(&resp).map_err(|e| e.to_string())?;
        SummaryProcessesRepository::update_meeting_summary(pool, &mid, &val)
            .await
            .map_err(|e| format!("Failed to save summary to database: {}", e))?;
    }

    get_mom_cache().insert(cache_key, resp.clone());

    let done_p = tracker.finish("Complete");
    let _ = app.emit(
        "mom_generation_progress",
        MomProgressEvent {
            job_id: done_p.job_id,
            meeting_id: mid.clone(),
            stage: "done".to_string(),
            stage_label: "Complete".to_string(),
            phase: done_p.phase,
            phase_percent: done_p.phase_percent,
            overall_percent: done_p.overall_percent,
            message: done_p.message,
            waiting: false,
            done: 1,
            total: 1,
            elapsed_ms: done_p.elapsed_ms,
        },
    );

    info!(
        "[MOM] Structured MOM completed for {} in {}ms (model={}, dropped_ungrounded={})",
        mid, elapsed_ms, model_used, dropped_count
    );

    Ok(resp)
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
    fn participant_extraction_and_verification_finds_names_merges_variants_and_rejects_labels() {
        let segs = vec![
            TranscriptInputSegment {
                time: Some("00:01".into()),
                speaker: Some("Speaker 1".into()),
                text: "Thanks, Eric. Hi I'm Sarah Chen and Dan will prepare the deployment notes.".into(),
            },
            TranscriptInputSegment {
                time: Some("00:15".into()),
                speaker: Some("Facilitator".into()),
                text: "Daniel will also review Q4 budget with Marcus.".into(),
            },
        ];
        let full = format_transcript_for_mom(&segs);
        let llm_parts = vec![
            MomParticipant { name: "Eric".into(), role: None, evidence: "Thanks, Eric".into() },
            MomParticipant { name: "Speaker".into(), role: None, evidence: "".into() },
            MomParticipant { name: "HallucinatedBob".into(), role: None, evidence: "invented".into() },
        ];
        let verified = verify_mom_participants(llm_parts, vec!["Facilitator".into()], &segs, &full);
        let names: Vec<&str> = verified.iter().map(|p| p.name.as_str()).collect();
        assert!(names.contains(&"Eric"));
        assert!(names.contains(&"Sarah Chen"));
        assert!(names.contains(&"Daniel"), "Dan + Daniel should merge into Daniel: {:?}", names);
        assert!(!names.contains(&"Dan"));
        assert!(names.contains(&"Marcus"));
        assert!(!names.contains(&"Speaker"));
        assert!(!names.contains(&"Speaker 1"));
        assert!(!names.contains(&"Facilitator"));
        assert!(!names.contains(&"HallucinatedBob"));
    }

    #[test]
    fn participant_verification_returns_empty_when_nobody_named() {
        let segs = vec![TranscriptInputSegment {
            time: Some("00:02".into()),
            speaker: Some("Speaker 1".into()),
            text: "We reviewed deployment readiness and latency metrics for this sprint.".into(),
        }];
        let full = format_transcript_for_mom(&segs);
        let verified = verify_mom_participants(vec![], vec!["Speaker 1".into()], &segs, &full);
        assert!(verified.is_empty());
    }

    #[test]
    fn compact_transcript_strips_fillers_and_merges_adjacent_speaker_turns() {
        let segs = vec![
            TranscriptInputSegment {
                time: Some("00:01".into()),
                speaker: Some("Speaker 1".into()),
                text: "Um, hi team".into(),
            },
            TranscriptInputSegment {
                time: Some("00:04".into()),
                speaker: Some("Speaker 1".into()),
                text: "uh let us ship today".into(),
            },
        ];
        let compact = compact_transcript_for_mom(&segs);
        assert!(!compact.contains("[00:01]"));
        assert_eq!(compact.lines().count(), 1);
        assert!(compact.contains("hi team"));
        assert!(compact.contains("let us ship today"));
    }

    #[test]
    fn cache_key_changes_when_template_id_changes() {
        let k1 = compute_mom_cache_key("abc", "std-mom", &[], &[], "English", "openai", "gpt-4o-mini", None);
        let k2 = compute_mom_cache_key("abc", "exec-board", &[], &[], "English", "openai", "gpt-4o-mini", None);
        assert_ne!(k1, k2, "Template switch must never collide in MOM cache");
    }
}
