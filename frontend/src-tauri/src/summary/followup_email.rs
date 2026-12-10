// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use crate::database::repositories::meeting::MeetingsRepository;
use crate::database::repositories::summary::SummaryProcessesRepository;
use crate::state::AppState;
use crate::summary::ai_provider_store::{
    get_active_api_key, get_default_llm_status, map_summary_error, provider_display_name,
};
use crate::summary::llm_client::{generate_summary, LLMProvider};
use regex::Regex;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Manager, Runtime};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EmailAiError {
    pub code: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FollowUpEmailResponse {
    pub subject: String,
    pub body: String,
    pub model_used: String,
    pub used_fallback: bool,
    pub needs_summary: bool,
    pub word_count: usize,
    pub ai_error: Option<EmailAiError>,
    pub warning: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct StructuredEmailInput {
    pub title: String,
    pub date: String,
    pub participants: Vec<String>,
    pub decisions: Vec<String>,
    pub action_items: Vec<StructuredActionItem>,
    pub open_questions: Vec<String>,
    pub next_steps: Vec<String>,
    pub has_summary: bool,
    pub transcript_excerpt: Option<String>,
}

#[derive(Debug, Clone)]
pub struct StructuredActionItem {
    pub owner: String,
    pub task: String,
    pub due: String,
}

#[derive(Debug, Deserialize)]
struct RawEmailJson {
    subject: Option<String>,
    body: Option<String>,
}

pub fn cap_transcript_excerpt(lines: &[(Option<String>, String)], max_chars: usize) -> String {
    let cap = max_chars.min(1500);
    let mut out = String::new();
    for (speaker, text) in lines {
        let clean_text = text.split_whitespace().collect::<Vec<_>>().join(" ");
        if clean_text.is_empty() {
            continue;
        }
        let line = match speaker.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            Some(sp) => format!("{}: {}\n", sp, clean_text),
            None => format!("{}\n", clean_text),
        };
        if out.chars().count() + line.chars().count() > cap {
            let remaining = cap.saturating_sub(out.chars().count());
            if remaining > 20 {
                let truncated: String = line.chars().take(remaining.saturating_sub(1)).collect();
                out.push_str(truncated.trim_end());
                out.push('…');
            }
            break;
        }
        out.push_str(&line);
    }
    out.trim().to_string()
}

pub fn extract_structured_email_input(
    title: &str,
    created_at: &str,
    summary_raw: Option<&str>,
    transcript_lines: &[(Option<String>, String)],
    allow_transcript_excerpt: bool,
) -> StructuredEmailInput {
    let mut input = StructuredEmailInput {
        title: if title.trim().is_empty() {
            "Meeting Sync".to_string()
        } else {
            title.trim().to_string()
        },
        date: created_at.chars().take(10).collect(),
        ..Default::default()
    };

    if let Some(raw) = summary_raw.map(str::trim).filter(|s| !s.is_empty()) {
        if let Ok(val) = serde_json::from_str::<Value>(raw) {
            // Check explicit structured summary fields ONLY — never feed `val.summary` prose
            // in case legacy summaries contained raw transcript snippets.
            if let Some(d) = val.get("date").and_then(|v| v.as_str()).filter(|s| !s.trim().is_empty()) {
                input.date = d.trim().to_string();
            }
            if let Some(arr) = val.get("attendees").and_then(|v| v.as_array()) {
                for item in arr {
                    if let Some(s) = item.as_str().map(str::trim).filter(|s| !s.is_empty()) {
                        input.participants.push(s.to_string());
                    }
                }
            }
            for key in ["keyDecisions", "key_decisions"] {
                if let Some(arr) = val.get(key).and_then(|v| v.as_array()) {
                    for item in arr {
                        if let Some(s) = item.as_str().map(str::trim).filter(|s| !s.is_empty()) {
                            input.decisions.push(s.to_string());
                        }
                    }
                }
            }
            for key in ["actionItems", "action_items"] {
                if let Some(arr) = val.get(key).and_then(|v| v.as_array()) {
                    for item in arr {
                        let task = item
                            .get("task")
                            .or_else(|| item.get("text"))
                            .and_then(|v| v.as_str())
                            .map(str::trim)
                            .unwrap_or("");
                        if !task.is_empty() {
                            let owner = item
                                .get("owner")
                                .and_then(|v| v.as_str())
                                .map(str::trim)
                                .filter(|s| !s.is_empty())
                                .unwrap_or("Unassigned");
                            let due = item
                                .get("due")
                                .and_then(|v| v.as_str())
                                .map(str::trim)
                                .filter(|s| !s.is_empty())
                                .unwrap_or("TBD");
                            input.action_items.push(StructuredActionItem {
                                owner: owner.to_string(),
                                task: task.to_string(),
                                due: due.to_string(),
                            });
                        }
                    }
                }
            }
            for key in ["openQuestions", "open_questions"] {
                if let Some(arr) = val.get(key).and_then(|v| v.as_array()) {
                    for item in arr {
                        if let Some(s) = item.as_str().map(str::trim).filter(|s| !s.is_empty()) {
                            input.open_questions.push(s.to_string());
                        }
                    }
                }
            }
            for key in ["discussionHighlights", "discussion_highlights"] {
                if let Some(arr) = val.get(key).and_then(|v| v.as_array()) {
                    for item in arr {
                        if let Some(s) = item.as_str().map(str::trim).filter(|s| !s.is_empty()) {
                            let lower = s.to_lowercase();
                            if s.contains('?') || lower.contains("open question") || lower.contains("blocker") || lower.contains("pending") {
                                input.open_questions.push(s.to_string());
                            }
                        }
                    }
                }
            }
            for key in ["nextSteps", "next_steps"] {
                if let Some(arr) = val.get(key).and_then(|v| v.as_array()) {
                    for item in arr {
                        if let Some(s) = item.as_str().map(str::trim).filter(|s| !s.is_empty()) {
                            input.next_steps.push(s.to_string());
                        }
                    }
                }
            }

            // Also inspect section_blocks / data.sectionsData if standard keys were empty
            if let Some(sec_map) = val.get("sectionsData").and_then(|v| v.as_object()) {
                for (sec_key, sec_val) in sec_map {
                    let lower_k = sec_key.to_lowercase();
                    if let Some(arr) = sec_val.as_array() {
                        for block in arr {
                            let content = block
                                .get("content")
                                .and_then(|c| c.as_str())
                                .map(str::trim)
                                .unwrap_or("");
                            if content.is_empty() {
                                continue;
                            }
                            if lower_k.contains("decision") && !input.decisions.contains(&content.to_string()) {
                                input.decisions.push(content.to_string());
                            } else if lower_k.contains("next") && !input.next_steps.contains(&content.to_string()) {
                                input.next_steps.push(content.to_string());
                            } else if (lower_k.contains("question") || lower_k.contains("blocker")) && !input.open_questions.contains(&content.to_string()) {
                                input.open_questions.push(content.to_string());
                            }
                        }
                    }
                }
            }

            let has_structured = !input.decisions.is_empty()
                || !input.action_items.is_empty()
                || !input.next_steps.is_empty()
                || !input.open_questions.is_empty()
                || val.get("summary").and_then(|v| v.as_str()).is_some_and(|s| !s.trim().is_empty());

            if has_structured {
                input.has_summary = true;
            }
        }
    }

    if !input.has_summary && allow_transcript_excerpt && !transcript_lines.is_empty() {
        let excerpt = cap_transcript_excerpt(transcript_lines, 1500);
        if !excerpt.is_empty() {
            input.transcript_excerpt = Some(excerpt);
        }
    }

    input
}

pub fn build_followup_email_prompt(
    input: &StructuredEmailInput,
    tone: &str,
    language: &str,
    variant_seed: i64,
) -> (String, String) {
    let tone_norm = tone.trim().to_lowercase();
    let (tone_guide, style_structure, word_range) = match tone_norm.as_str() {
        "concise" => (
            "Concise executive style: crisp sentences, zero pleasantries or fluff, straight to key outcomes and owners.",
            "Greeting (`Hi team,`) -> blank line -> 1 crisp outcome sentence -> blank line -> 2 to 3 tight `- ` bullets covering top decisions/owners only -> blank line -> brief sign-off (`Best,\\nTeam`).",
            "55 to 95 words",
        ),
        "action-oriented" => (
            "Action-oriented style: execution-first coordination emphasizing concrete tasks, owners, and due dates.",
            "Greeting (`Hi team,`) -> blank line -> 1 direct sentence introducing action items & timelines -> blank line -> `- [Owner] Task — Due: Date` checklist bullets -> blank line -> brief blocker check-in closing -> blank line -> direct sign-off (`Thanks,\\nTeam`).",
            "75 to 135 words",
        ),
        _ => (
            "Warm, polite, professional style appropriate for internal teams and external stakeholders.",
            "Greeting (using participant names if known, else `Hi team,`) -> blank line -> 1 polite thank-you & purpose sentence -> blank line -> 2 to 4 `- ` bullets covering key decisions & action items (Owner, Due) -> blank line -> polite closing sentence -> blank line -> formal sign-off (`Best regards,\\nTeam`).",
            "90 to 150 words",
        ),
    };

    let variation_hint = match variant_seed.abs() % 4 {
        0 => "Variant #1: balanced opening acknowledging alignment before listing outcomes.",
        1 => "Variant #2: fresh opening sentence and subject phrasing highlighting decisions reached.",
        2 => "Variant #3: forward-looking opening focused immediately on coordination and next steps.",
        _ => "Variant #4: brief appreciation opening paired with owner-first outcome bullets.",
    };

    let system_prompt = format!(
        "You draft cleanly formatted post-meeting follow-up emails matched to the requested email style.\n\
        Strictly follow ALL rules:\n\
        1. Output ONLY valid JSON in exact format: {{\"subject\":\"...\",\"body\":\"...\"}}\n\
        2. Write in {language}.\n\
        3. Subject must match the {style_name} style, be concise, and stay strictly under 70 characters.\n\
        4. Body length must be {word_range} (hard limit 180 words).\n\
        5. Exact email layout & formatting for `{style_name}` style: {style_structure}\n\
        6. Separate Greeting, Opening, Bullet list, Closing line, and Sign-off with real blank lines (`\\n\\n`) inside the JSON `body` string so it reads like a real formatted email, never a wall of text.\n\
        7. NO section headings (never write 'Executive Summary:', 'Key Decisions:', 'Action Items:', or markdown `#`/`**`).\n\
        8. NEVER copy raw transcript dialogue, timestamps, or full MOM prose.\n\
        9. NEVER invent people, dates, or facts not present in the input.\n\
        10. Style tone: {tone_guide}\n\
        11. {variation_hint}",
        language = if language.trim().is_empty() { "English" } else { language.trim() },
        style_name = if tone_norm.is_empty() { "professional" } else { &tone_norm },
        word_range = word_range,
        style_structure = style_structure,
        tone_guide = tone_guide,
        variation_hint = variation_hint,
    );

    let mut fields = Vec::new();
    fields.push(format!("Meeting Title: {}", input.title));
    if !input.date.is_empty() {
        fields.push(format!("Meeting Date: {}", input.date));
    }
    if !input.participants.is_empty() {
        fields.push(format!("Participants: {}", input.participants.join(", ")));
    }
    if !input.decisions.is_empty() {
        let dec = input.decisions.iter().take(5).cloned().collect::<Vec<_>>().join(" | ");
        fields.push(format!("Key Decisions: {}", dec));
    }
    if !input.action_items.is_empty() {
        let acts = input
            .action_items
            .iter()
            .take(5)
            .map(|a| format!("{} (Owner: {}, Due: {})", a.task, a.owner, a.due))
            .collect::<Vec<_>>()
            .join(" | ");
        fields.push(format!("Action Items: {}", acts));
    }
    if !input.open_questions.is_empty() {
        let qs = input.open_questions.iter().take(3).cloned().collect::<Vec<_>>().join(" | ");
        fields.push(format!("Open Questions / Blockers: {}", qs));
    }
    if !input.next_steps.is_empty() {
        let ns = input.next_steps.iter().take(4).cloned().collect::<Vec<_>>().join(" | ");
        fields.push(format!("Next Steps: {}", ns));
    }
    if let Some(excerpt) = &input.transcript_excerpt {
        fields.push(format!("Short Transcript Excerpt (max 1500 chars):\n{}", excerpt));
    }

    let user_prompt = format!(
        "Draft the follow-up email JSON using ONLY the structured facts below:\n\n{}\n\nReturn JSON only.",
        fields.join("\n")
    );

    (system_prompt, user_prompt)
}

pub fn count_words(text: &str) -> usize {
    text.split_whitespace().count()
}

pub fn truncate_subject_under_70(subject: &str) -> String {
    let clean = subject
        .replace(['\r', '\n'], " ")
        .trim()
        .trim_matches('"')
        .to_string();
    if clean.chars().count() < 70 {
        return clean;
    }
    let mut clipped: String = clean.chars().take(66).collect();
    if let Some(last_space) = clipped.rfind(' ') {
        if last_space > 35 {
            clipped.truncate(last_space);
        }
    }
    format!("{}...", clipped.trim_end())
}

pub fn clean_email_body(raw_body: &str) -> String {
    clean_email_body_for_tone(raw_body, "professional")
}

/// Normalizes markdown/whitespace, enforces blank-line separation around greeting/bullets/sign-off,
/// and applies style-appropriate closing structure without raw markdown noise.
pub fn clean_email_body_for_tone(raw_body: &str, tone: &str) -> String {
    let md_heading_re = Regex::new(r"(?m)^\s*#{1,6}\s+").unwrap();
    let named_heading_re = Regex::new(
        r"(?im)^\s*(Executive Summary|Key Decisions|Action Items|Next Steps|Summary of Discussions|Meeting Overview)\s*:\s*$"
    ).unwrap();
    let bullet_norm_re = Regex::new(r"(?m)^[ \t]*(?:•|\*)[ \t]+").unwrap();
    let multi_blank_re = Regex::new(r"\n{3,}").unwrap();

    let mut body = raw_body
        .replace("\\r\\n", "\n")
        .replace("\\n", "\n")
        .replace("\r\n", "\n")
        .replace("**", "")
        .replace("__", "");
    body = md_heading_re.replace_all(&body, "").to_string();
    body = named_heading_re.replace_all(&body, "").to_string();
    body = bullet_norm_re.replace_all(&body, "- ").to_string();

    // Ensure proper blank lines between greeting -> paragraph, paragraphs -> bullets, bullets -> closing
    let raw_lines: Vec<String> = body.lines().map(|l| l.trim_end().to_string()).collect();
    let mut formatted_lines: Vec<String> = Vec::with_capacity(raw_lines.len() + 4);
    for (idx, line) in raw_lines.iter().enumerate() {
        let t = line.trim();
        let is_bullet = t.starts_with("- ");
        let prev_nonempty = formatted_lines.iter().rev().find(|l| !l.trim().is_empty()).cloned();
        let prev_is_blank = formatted_lines.last().is_some_and(|l| l.trim().is_empty());
        let prev_was_bullet = prev_nonempty.as_deref().is_some_and(|p| p.trim().starts_with("- "));

        if !t.is_empty() && idx > 0 && !prev_is_blank {
            let prev_str = formatted_lines.last().map(|s| s.trim()).unwrap_or("");
            let prev_is_greeting = (prev_str.starts_with("Hi ")
                || prev_str.starts_with("Hello ")
                || prev_str.starts_with("Dear "))
                && (prev_str.ends_with(',') || prev_str.ends_with(':'));
            if prev_is_greeting || (is_bullet && !prev_was_bullet) || (!is_bullet && prev_was_bullet) {
                formatted_lines.push(String::new());
            }
        }
        formatted_lines.push(line.clone());
    }
    body = multi_blank_re
        .replace_all(formatted_lines.join("\n").trim(), "\n\n")
        .to_string();

    let default_signoff = match tone.trim().to_lowercase().as_str() {
        "concise" => "Best,\nTeam",
        "action-oriented" => "Thanks,\nTeam",
        _ => "Best regards,\nTeam",
    };

    // Hard enforce <= 180 words by trimming excess lines cleanly while preserving sign-off
    let words: Vec<&str> = body.split_whitespace().collect();
    if words.len() > 180 {
        let mut kept_lines = Vec::new();
        let mut running = 0usize;
        for line in body.lines() {
            let line_words = line.split_whitespace().count();
            if running + line_words <= 170 {
                kept_lines.push(line.to_string());
                running += line_words;
            } else if running < 155 {
                let remaining = 170usize.saturating_sub(running);
                let partial: Vec<&str> = line.split_whitespace().take(remaining).collect();
                if !partial.is_empty() {
                    kept_lines.push(format!("{}...", partial.join(" ")));
                }
                break;
            } else {
                break;
            }
        }
        body = kept_lines.join("\n").trim().to_string();
    }

    let lower = body.to_lowercase();
    let has_signoff = lower.contains("best regards")
        || lower.contains("regards,")
        || lower.contains("best,")
        || lower.contains("thanks,")
        || lower.contains("sincerely,");
    if !has_signoff && !body.is_empty() {
        body.push_str("\n\n");
        body.push_str(default_signoff);
    }

    body
}

pub fn parse_followup_email_json(raw: &str) -> Option<(String, String)> {
    parse_followup_email_json_for_tone(raw, "professional")
}

pub fn parse_followup_email_json_for_tone(raw: &str, tone: &str) -> Option<(String, String)> {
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
    let json_slice = if let (Some(start), Some(end)) = (cleaned.find('{'), cleaned.rfind('}')) {
        if start <= end {
            &cleaned[start..=end]
        } else {
            cleaned
        }
    } else {
        cleaned
    };

    let parsed: RawEmailJson = serde_json::from_str(json_slice).ok()?;
    let subject = truncate_subject_under_70(parsed.subject.as_deref()?);
    let body = clean_email_body_for_tone(parsed.body.as_deref()?, tone);
    if subject.is_empty() || body.is_empty() {
        return None;
    }
    Some((subject, body))
}

pub fn build_structured_fallback_email(
    input: &StructuredEmailInput,
    tone: &str,
    variant_seed: i64,
) -> (String, String) {
    let tone_norm = tone.trim().to_lowercase();
    let greeting = if tone_norm == "concise" || tone_norm == "action-oriented" {
        "Hi team,".to_string()
    } else if !input.participants.is_empty() {
        let shown: Vec<String> = input.participants.iter().take(3).cloned().collect();
        format!("Hi {},", shown.join(", "))
    } else {
        "Hi team,".to_string()
    };

    let subject_raw = match (tone_norm.as_str(), variant_seed.abs() % 2) {
        ("concise", 0) => format!("Recap: {}", input.title),
        ("concise", _) => format!("Outcomes from {}", input.title),
        ("action-oriented", 0) => format!("Action items: {}", input.title),
        ("action-oriented", _) => format!("Next steps: {}", input.title),
        (_, 0) => format!("Follow-up: {}", input.title),
        _ => format!("Summary & next steps: {}", input.title),
    };
    let subject = truncate_subject_under_70(&subject_raw);

    let purpose = match tone_norm.as_str() {
        "concise" => format!(
            "Thanks for joining \"{}\" on {}. Here is a quick summary of what we aligned on and next deliverables:",
            input.title,
            if input.date.is_empty() { "today's session" } else { &input.date }
        ),
        "action-oriented" => format!(
            "Following our \"{}\" discussion{}, please review the agreed decisions and assigned action items below:",
            input.title,
            if input.date.is_empty() { "".to_string() } else { format!(" on {}", input.date) }
        ),
        _ => format!(
            "Thank you for taking time to meet for \"{}\" {}. To keep everyone aligned, here are the key outcomes and next steps from our discussion:",
            input.title,
            if input.date.is_empty() { "recently".to_string() } else { format!("on {}", input.date) }
        ),
    };

    let mut bullets: Vec<String> = Vec::new();
    for d in input.decisions.iter().take(2) {
        bullets.push(format!("- Decision: {}", d.trim()));
    }
    for a in input.action_items.iter().take(3) {
        bullets.push(format!("- {}: {} (Due: {})", a.owner, a.task, a.due));
    }
    for n in input.next_steps.iter().take(2) {
        if bullets.len() < 4 {
            bullets.push(format!("- Next step: {}", n.trim()));
        }
    }
    if bullets.is_empty() {
        bullets.push("- Alignment reached on key priorities discussed during the meeting.".to_string());
        bullets.push("- Owners will confirm timelines for upcoming deliverables before the next check-in.".to_string());
    }

    let closing = if tone_norm == "action-oriented" {
        "Please flag any blockers or timeline adjustments as soon as possible so we stay on track."
    } else if tone_norm == "concise" {
        "Let me know if any priorities need adjustment."
    } else {
        "Please let me know if anything needs clarification or adjustment before our next sync."
    };

    let signoff = match tone_norm.as_str() {
        "concise" => "Best,\nTeam",
        "action-oriented" => "Thanks,\nTeam",
        _ => "Best regards,\nTeam",
    };

    let body = format!(
        "{}\n\n{}\n\n{}\n\n{}\n\n{}",
        greeting,
        purpose,
        bullets.join("\n"),
        closing,
        signoff
    );

    (subject, clean_email_body_for_tone(&body, &tone_norm))
}

#[tauri::command]
pub async fn api_generate_followup_email<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    meeting_id: String,
    tone: Option<String>,
    language: Option<String>,
    variant_seed: Option<i64>,
    allow_transcript_excerpt: Option<bool>,
) -> Result<FollowUpEmailResponse, String> {
    let pool = state.db_manager.pool();
    let tone_val = tone.unwrap_or_else(|| "professional".to_string());
    let seed = variant_seed.unwrap_or(0);
    let allow_excerpt = allow_transcript_excerpt.unwrap_or(false);

    // 1. Fetch meeting metadata, summary, and (only if needed) raw transcript
    let details = MeetingsRepository::get_meeting(pool, &meeting_id)
        .await
        .map_err(|e| format!("Failed to load meeting: {}", e))?
        .ok_or_else(|| format!("Meeting '{}' not found", meeting_id))?;

    let summary_proc = SummaryProcessesRepository::get_summary_data(pool, &meeting_id)
        .await
        .ok()
        .flatten();

    let summary_from_details = details
        .summary
        .as_ref()
        .and_then(|v| serde_json::to_string(v).ok());
    let summary_raw_owned = summary_proc
        .as_ref()
        .and_then(|sp| sp.result.clone())
        .or(summary_from_details);

    let transcript_pairs: Vec<(Option<String>, String)> = details
        .transcripts
        .iter()
        .map(|t| (t.speaker.clone(), t.text.clone()))
        .collect();

    let input = extract_structured_email_input(
        &details.title,
        &details.created_at,
        summary_raw_owned.as_deref(),
        &transcript_pairs,
        allow_excerpt,
    );

    let llm_status = get_default_llm_status(&app, pool)
        .await
        .map_err(|e| format!("Failed to resolve AI configuration: {}", e))?;
    let provider_label = provider_display_name(&llm_status.provider);
    let model_used = format!("{} • {}", provider_label, llm_status.model);

    if !input.has_summary && input.transcript_excerpt.is_none() {
        return Ok(FollowUpEmailResponse {
            subject: String::new(),
            body: String::new(),
            model_used,
            used_fallback: false,
            needs_summary: true,
            word_count: 0,
            ai_error: None,
            warning: Some("Generate summary first for an accurate follow-up email.".to_string()),
        });
    }

    if !llm_status.ready {
        let (subj, body) = build_structured_fallback_email(&input, &tone_val, seed);
        let msg = llm_status
            .reason
            .unwrap_or_else(|| "AI provider is not ready. Open Settings → AI Model.".to_string());
        return Ok(FollowUpEmailResponse {
            subject: subj,
            word_count: count_words(&body),
            body,
            model_used,
            used_fallback: true,
            needs_summary: false,
            ai_error: Some(EmailAiError {
                code: "not_configured".to_string(),
                message: msg.clone(),
            }),
            warning: Some(msg),
        });
    }

    let api_key = get_active_api_key(pool, &llm_status.provider)
        .await
        .unwrap_or_default();
    let provider = match LLMProvider::from_str(&llm_status.provider) {
        Ok(p) => p,
        Err(err) => {
            let (subj, body) = build_structured_fallback_email(&input, &tone_val, seed);
            return Ok(FollowUpEmailResponse {
                subject: subj,
                word_count: count_words(&body),
                body,
                model_used,
                used_fallback: true,
                needs_summary: false,
                ai_error: Some(EmailAiError {
                    code: "not_configured".to_string(),
                    message: err.clone(),
                }),
                warning: Some(err),
            });
        }
    };

    let lang = language.unwrap_or_else(|| "English".to_string());
    let (system_prompt, user_prompt) = build_followup_email_prompt(&input, &tone_val, &lang, seed);
    let client = Client::new();
    let app_data_dir = app.path().app_data_dir().ok();

    let ollama_endpoint = if provider == LLMProvider::Ollama {
        llm_status.endpoint.as_deref()
    } else {
        None
    };
    let custom_endpoint = if provider == LLMProvider::CustomOpenAI {
        llm_status.endpoint.as_deref()
    } else {
        None
    };

    let first_attempt = generate_summary(
        &client,
        &provider,
        &llm_status.model,
        &api_key,
        &system_prompt,
        &user_prompt,
        ollama_endpoint,
        custom_endpoint,
        Some(900),
        Some(0.4),
        Some(0.9),
        app_data_dir.as_ref(),
        None,
    )
    .await;

    let mut parsed_result: Option<(String, String)> = None;
    let mut last_err_str: Option<String> = None;

    match first_attempt {
        Ok(comp) => {
            parsed_result = parse_followup_email_json_for_tone(&comp.content, &tone_val);
            if parsed_result.is_none() {
                // Retry once with strict JSON enforcement
                let retry_prompt = format!(
                    "{}\n\nIMPORTANT: Your previous response was not valid JSON. Reply ONLY with a single JSON object {{\"subject\":\"...\",\"body\":\"...\"}} with subject under 70 characters and clean paragraph breaks (\\n\\n) for the `{}` style.",
                    user_prompt, tone_val
                );
                if let Ok(comp2) = generate_summary(
                    &client,
                    &provider,
                    &llm_status.model,
                    &api_key,
                    &system_prompt,
                    &retry_prompt,
                    ollama_endpoint,
                    custom_endpoint,
                    Some(900),
                    Some(0.25),
                    Some(0.9),
                    app_data_dir.as_ref(),
                    None,
                )
                .await
                {
                    parsed_result = parse_followup_email_json_for_tone(&comp2.content, &tone_val);
                }
                if parsed_result.is_none() {
                    last_err_str = Some("AI returned malformed email JSON after retry.".to_string());
                }
            }
        }
        Err(e) => {
            last_err_str = Some(e);
        }
    }

    if let Some((subject, body)) = parsed_result {
        let wc = count_words(&body);
        return Ok(FollowUpEmailResponse {
            subject,
            body,
            model_used,
            used_fallback: false,
            needs_summary: false,
            word_count: wc,
            ai_error: None,
            warning: None,
        });
    }

    // Structured non-transcript fallback when AI fails
    let (subject, body) = build_structured_fallback_email(&input, &tone_val, seed);
    let raw_err = last_err_str.unwrap_or_else(|| "Follow-up email AI generation failed.".to_string());
    let mapped = map_summary_error(&raw_err);
    Ok(FollowUpEmailResponse {
        subject,
        word_count: count_words(&body),
        body,
        model_used,
        used_fallback: true,
        needs_summary: false,
        ai_error: Some(EmailAiError {
            code: mapped.code,
            message: mapped.message.clone(),
        }),
        warning: Some(mapped.message),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri::Manager;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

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

    async fn serve_email_completion(content: &str) -> (String, tokio::task::JoinHandle<String>) {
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

    #[test]
    fn prompt_uses_structured_fields_and_excludes_transcript_when_summary_exists() {
        let summary_json = serde_json::json!({
            "date": "2026-11-26",
            "attendees": ["Alice", "Bob"],
            "summary": "RAW_PROSE_DO_NOT_PASTE",
            "keyDecisions": ["D-01: Approve Q4 rollout budget"],
            "actionItems": [
                {"owner": "Alice", "task": "Publish migration guide", "due": "2026-12-01"}
            ],
            "nextSteps": ["Schedule follow-up review"]
        })
        .to_string();

        let transcript = vec![
            (Some("Alice".to_string()), "TRANSCRIPT_CHATTER_SHOULD_NOT_BE_IN_PROMPT".to_string()),
            (Some("Bob".to_string()), "Let us grab coffee before standup tomorrow morning".to_string()),
        ];

        let input = extract_structured_email_input(
            "Q4 Rollout Sync",
            "2026-11-26T09:00:00Z",
            Some(&summary_json),
            &transcript,
            true,
        );

        assert!(input.has_summary);
        assert!(input.transcript_excerpt.is_none());

        let (sys, user) = build_followup_email_prompt(&input, "professional", "English", 0);
        assert!(sys.contains("90 to 150 words"));
        assert!(user.contains("Q4 Rollout Sync"));
        assert!(user.contains("D-01: Approve Q4 rollout budget"));
        assert!(user.contains("Publish migration guide"));
        assert!(!user.contains("TRANSCRIPT_CHATTER_SHOULD_NOT_BE_IN_PROMPT"));
        assert!(!user.contains("RAW_PROSE_DO_NOT_PASTE"));
    }

    #[test]
    fn style_prompts_and_formatting_enforce_proper_email_layout_and_strip_think() {
        let input = StructuredEmailInput {
            title: "Sprint Sync".to_string(),
            date: "2026-11-28".to_string(),
            participants: vec!["Maya".to_string()],
            decisions: vec!["Ship v0.1.24 on Monday".to_string()],
            action_items: vec![StructuredActionItem {
                owner: "Maya".to_string(),
                task: "Finalize release notes".to_string(),
                due: "Sunday".to_string(),
            }],
            open_questions: vec![],
            next_steps: vec![],
            has_summary: true,
            transcript_excerpt: None,
        };

        let (sys_con, _) = build_followup_email_prompt(&input, "concise", "English", 0);
        let (sys_act, _) = build_followup_email_prompt(&input, "action-oriented", "English", 0);
        assert!(sys_con.contains("55 to 95 words"));
        assert!(sys_act.contains("[Owner] Task"));

        let raw_with_think = "<think>drafting {\"subject\":\"ignored\"} cleanly</think>\n```json\n{\"subject\":\"Action items: Sprint Sync\",\"body\":\"Hi Maya,\\nThanks for meeting.\\n• Maya: Finalize notes\\nPlease flag blockers.\"}\n```";
        let (subj, body) = parse_followup_email_json_for_tone(raw_with_think, "action-oriented").unwrap();
        assert_eq!(subj, "Action items: Sprint Sync");
        assert!(body.contains("Hi Maya,\n\nThanks for meeting.\n\n- Maya: Finalize notes\n\nPlease flag blockers."));
        assert!(body.contains("Thanks,\nTeam"));
    }

    #[test]
    fn transcript_excerpt_is_capped_at_1500_chars_when_no_summary() {
        let long_line = "Detailed discussion word ".repeat(120); // > 2500 chars
        let transcript = vec![(Some("Speaker 1".to_string()), long_line)];
        let input = extract_structured_email_input(
            "No Summary Yet",
            "2026-11-26T09:00:00Z",
            None,
            &transcript,
            true,
        );
        assert!(!input.has_summary);
        let excerpt = input.transcript_excerpt.expect("expected capped excerpt");
        assert!(excerpt.chars().count() <= 1500);
    }

    #[test]
    fn parse_and_clean_enforces_subject_under_70_and_word_cap() {
        let long_subject = "Quarterly Cross-Functional Architecture Alignment and Production Migration Checklist";
        let words_210 = "word ".repeat(210);
        let raw = format!(
            "```json\n{{\"subject\":\"{}\",\"body\":\"# Heading\\n**Executive Summary:**\\nHi team,\\n\\n{}\"}}\n```",
            long_subject, words_210
        );
        let (subj, body) = parse_followup_email_json(&raw).expect("should parse wrapped JSON");
        assert!(subj.chars().count() < 70);
        assert!(!body.contains("# Heading"));
        assert!(!body.contains("**"));
        assert!(count_words(&body) <= 185); // includes added signoff after cap
    }

    #[test]
    fn structured_fallback_is_concise_and_supports_distinct_tones_and_variants() {
        let input = StructuredEmailInput {
            title: "Launch Readiness".to_string(),
            date: "2026-11-26".to_string(),
            participants: vec!["Sara".to_string(), "Devon".to_string()],
            decisions: vec!["Lock release candidate Friday".to_string()],
            action_items: vec![StructuredActionItem {
                owner: "Devon".to_string(),
                task: "Verify staging smoke suite".to_string(),
                due: "Thursday".to_string(),
            }],
            open_questions: vec![],
            next_steps: vec!["Run final go/no-go check".to_string()],
            has_summary: true,
            transcript_excerpt: None,
        };

        let (sub_pro, body_pro) = build_structured_fallback_email(&input, "professional", 0);
        let (sub_act, body_act) = build_structured_fallback_email(&input, "action-oriented", 1);

        assert!(sub_pro.chars().count() < 70);
        assert!(sub_act.chars().count() < 70);
        assert_ne!(sub_pro, sub_act);
        assert_ne!(body_pro, body_act);
        assert!(count_words(&body_pro) <= 150);
        assert!(count_words(&body_act) <= 150);
    }

    #[test]
    fn structured_input_reads_legacy_aliases_and_section_data_without_raw_prose() {
        let raw = serde_json::json!({
            "date": "  2026-12-08  ",
            "attendees": ["  Alex  ", "", 12],
            "key_decisions": ["  Approve release  ", null],
            "action_items": [
                {"text": "Publish notes", "owner": " ", "due": ""},
                {"task": "", "owner": "Ignored"}
            ],
            "discussion_highlights": ["A blocker remains", "Informational highlight"],
            "next_steps": ["Schedule review"],
            "sectionsData": {
                "Decision Log": [{"content": "Approve release"}, {"content": "Confirm owner"}],
                "Open Questions": [{"content": "Can the migration ship Friday?"}],
                "Next Steps": [{"content": "Schedule review"}, {"content": "Notify support"}]
            },
            "summary": "PRIVATE_RAW_SUMMARY_PROSE"
        }).to_string();
        let transcript = vec![(None, "TRANSCRIPT MUST NOT BE INCLUDED".into())];
        let input = extract_structured_email_input(
            "  Release Sync  ",
            "2026-12-08T09:00:00Z",
            Some(&raw),
            &transcript,
            true,
        );

        assert!(input.has_summary);
        assert_eq!(input.title, "Release Sync");
        assert_eq!(input.date, "2026-12-08");
        assert_eq!(input.participants, vec!["Alex"]);
        assert_eq!(input.decisions, vec!["Approve release", "Confirm owner"]);
        assert_eq!(input.action_items.len(), 1);
        assert_eq!(input.action_items[0].owner, "Unassigned");
        assert_eq!(input.action_items[0].due, "TBD");
        assert_eq!(input.open_questions.len(), 2);
        assert_eq!(input.next_steps, vec!["Schedule review", "Notify support"]);
        assert!(input.transcript_excerpt.is_none());

        let (_, prompt) = build_followup_email_prompt(&input, "", "  ", -4);
        assert!(prompt.contains("Confirm owner"));
        assert!(!prompt.contains("PRIVATE_RAW_SUMMARY_PROSE"));
        assert!(!prompt.contains("TRANSCRIPT MUST NOT BE INCLUDED"));
    }

    #[test]
    fn transcript_excerpt_skips_blank_rows_and_respects_short_character_caps() {
        let rows = vec![
            (Some("  ".into()), " \n\t ".into()),
            (Some(" Alex ".into()), "  We   approved   the plan. ".into()),
            (None, "A second line".into()),
        ];
        assert_eq!(cap_transcript_excerpt(&rows, 100), "Alex: We approved the plan.\nA second line");
        assert!(cap_transcript_excerpt(&rows, 12).chars().count() <= 12);
        assert!(cap_transcript_excerpt(&rows, 0).is_empty());

        let no_summary = extract_structured_email_input(" ", "unknown", Some("not JSON"), &rows, true);
        assert_eq!(no_summary.title, "Meeting Sync");
        assert_eq!(no_summary.date, "unknown");
        assert!(no_summary.transcript_excerpt.is_some());
        let disabled = extract_structured_email_input("Sync", "", None, &rows, false);
        assert!(disabled.transcript_excerpt.is_none());
    }

    #[test]
    fn subject_and_body_cleanup_handle_unicode_wrapping_signoffs_and_long_messages() {
        assert_eq!(truncate_subject_under_70(" \"Release\r\nPlan\" "), "Release  Plan");
        let unicode = format!("{} release readiness", "é".repeat(80));
        assert!(truncate_subject_under_70(&unicode).chars().count() < 70);

        let cleaned = clean_email_body_for_tone(
            "# Meeting Overview:\\nHello team,\\nThe decision is final.\\n* Owner: Alex\\n* Due: Friday\\n\\n\\nSincerely,\\nTeam",
            "concise",
        );
        assert!(!cleaned.contains('#'));
        assert!(!cleaned.contains("* Owner"));
        assert!(cleaned.contains("- Owner: Alex\n- Due: Friday"));
        assert!(cleaned.contains("Sincerely,\nTeam"));

        for (tone, expected) in [("concise", "Best,\nTeam"), ("action-oriented", "Thanks,\nTeam"), ("warm", "Best regards,\nTeam")] {
            let body = clean_email_body_for_tone("Hi team,\\nA short update.", tone);
            assert!(body.ends_with(expected));
        }

        let huge = format!("Hi team,\\n{}", "important detail ".repeat(230));
        let limited = clean_email_body(&huge);
        assert!(count_words(&limited) <= 180);
        assert!(limited.contains("Best regards,\nTeam"));
    }

    #[test]
    fn parser_rejects_missing_fields_and_fallback_handles_empty_structured_data() {
        assert!(parse_followup_email_json("plain text only").is_none());
        assert!(parse_followup_email_json(r#"{"subject":"Missing body"}"#).is_none());
        assert!(parse_followup_email_json(r#"{"body":"Missing subject"}"#).is_none());
        assert!(parse_followup_email_json(r#"{"subject":"","body":"   "}"#).is_none());
        let wrapped = parse_followup_email_json_for_tone(
            "```json\n{\"subject\":\"Status\",\"body\":\"Already complete.\\n\\nThanks,\\nAri\"}\n```",
            "action-oriented",
        )
        .unwrap();
        assert_eq!(wrapped.0, "Status");
        assert!(wrapped.1.ends_with("Thanks,\nAri"));

        let empty = StructuredEmailInput {
            title: "Empty Sync".into(),
            ..Default::default()
        };
        let (subject, body) = build_structured_fallback_email(&empty, "concise", 1);
        assert!(subject.starts_with("Outcomes from"));
        assert!(body.contains("Alignment reached on key priorities"));
        assert!(body.contains("Owners will confirm timelines"));
        assert!(body.starts_with("Hi team,"));

        let many_people = StructuredEmailInput {
            title: "Team Sync".into(),
            participants: vec!["A".into(), "B".into(), "C".into(), "D".into()],
            ..Default::default()
        };
        let (_, professional) = build_structured_fallback_email(&many_people, "professional", 0);
        assert!(professional.starts_with("Hi A, B, C,"));
        assert!(!professional.starts_with("Hi A, B, C, D"));
    }

    #[tokio::test]
    async fn followup_email_command_handles_missing_summary_fallback_and_custom_provider() {
        let _health_lock = crate::summary::ai_provider_store::AI_HEALTH_TEST_LOCK
            .lock()
            .await;
        crate::summary::ai_provider_store::clear_cached_health_state();
        let (_dir, app) = test_app().await;
        let pool = app.state::<AppState>().db_manager.pool().clone();

        let missing = api_generate_followup_email(
            app.handle().clone(),
            app.state::<AppState>(),
            "missing-email-meeting".into(),
            None,
            None,
            None,
            None,
        )
        .await
        .unwrap_err();
        assert!(missing.contains("Meeting 'missing-email-meeting' not found"));

        sqlx::query("INSERT INTO meetings (id, title, created_at, updated_at, duration, folder_path) VALUES ('email-meeting', 'Release Sync', '2026-12-09T10:00:00Z', '2026-12-09T10:00:00Z', 60.0, NULL)")
            .execute(&pool).await.unwrap();
        sqlx::query("INSERT INTO transcripts (id, meeting_id, transcript, timestamp, audio_start_time, audio_end_time, duration, speaker) VALUES ('email-segment', 'email-meeting', 'We approved release 1.4 for Friday.', '2026-12-09T10:00:00Z', 0.0, 10.0, 10.0, 'Alex')")
            .execute(&pool).await.unwrap();

        let needs_summary = api_generate_followup_email(
            app.handle().clone(),
            app.state::<AppState>(),
            "email-meeting".into(),
            None,
            None,
            None,
            Some(false),
        )
        .await
        .unwrap();
        assert!(needs_summary.needs_summary);
        assert!(needs_summary.subject.is_empty());
        assert_eq!(needs_summary.word_count, 0);

        let offline_fallback = api_generate_followup_email(
            app.handle().clone(),
            app.state::<AppState>(),
            "email-meeting".into(),
            Some("concise".into()),
            None,
            Some(3),
            Some(true),
        )
        .await
        .unwrap();
        assert!(!offline_fallback.needs_summary);
        assert!(offline_fallback.used_fallback);
        assert_eq!(
            offline_fallback.ai_error.as_ref().unwrap().code,
            "not_configured"
        );

        let email_content = serde_json::json!({
            "subject": "Release 1.4 follow-up",
            "body": "Hi Alex,\n\nThanks for agreeing to ship release 1.4 on Friday. I will send the rollout checklist before launch.\n\nBest,\nTeam"
        })
        .to_string();
        let (endpoint, server) = serve_email_completion(&email_content).await;
        let summary = serde_json::json!({
            "attendees": ["Alex"],
            "keyDecisions": ["Ship release 1.4 on Friday"],
            "actionItems": [{"owner": "Alex", "task": "Review rollout checklist", "due": "Thursday"}],
            "nextSteps": ["Send the rollout checklist"]
        });
        sqlx::query("INSERT INTO summary_processes (meeting_id, status, created_at, updated_at, result) VALUES ('email-meeting', 'completed', '2026-12-09T10:00:00Z', '2026-12-09T10:00:00Z', ?) ON CONFLICT(meeting_id) DO UPDATE SET status = excluded.status, result = excluded.result")
            .bind(summary.to_string())
            .execute(&pool).await.unwrap();
        sqlx::query("INSERT INTO settings (id, provider, model, whisperModel, ollamaEndpoint) VALUES ('1', 'custom-openai', 'local-email-model', 'large-v3', ?) ON CONFLICT(id) DO UPDATE SET provider = excluded.provider, model = excluded.model, ollamaEndpoint = excluded.ollamaEndpoint")
            .bind(&endpoint)
            .execute(&pool).await.unwrap();

        let generated = api_generate_followup_email(
            app.handle().clone(),
            app.state::<AppState>(),
            "email-meeting".into(),
            Some("professional".into()),
            Some("English".into()),
            Some(0),
            None,
        )
        .await
        .unwrap();
        let request = server.await.unwrap().to_ascii_lowercase();
        assert!(request.starts_with("post /v1/chat/completions http/1.1"));
        assert!(request.contains("local-email-model"));
        assert!(request.contains("ship release 1.4 on friday"));
        assert!(!request.contains("we approved release 1.4"));
        assert!(!generated.used_fallback);
        assert!(!generated.needs_summary);
        assert_eq!(generated.subject, "Release 1.4 follow-up");
        assert!(generated.body.contains("rollout checklist"));
        assert!(generated.word_count > 0);
        assert!(generated.ai_error.is_none());
        crate::summary::ai_provider_store::clear_cached_health_state();
    }
}
