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
    let tone_guide = match tone_norm.as_str() {
        "concise" => "Concise executive style: crisp sentences, zero fluff, straight to outcomes and owners.",
        "action-oriented" => "Action-oriented style: lead with owners, concrete tasks, and due dates cleanly.",
        _ => "Warm, polite, professional style appropriate for internal teams and external stakeholders.",
    };

    let variation_hint = match variant_seed.abs() % 4 {
        0 => "Variant #1: balanced opening acknowledging collaboration before bulleting outcomes.",
        1 => "Variant #2: fresh opening sentence and different subject phrasing focused on decisions reached.",
        2 => "Variant #3: forward-looking framing opening directly with alignment and immediate next steps.",
        _ => "Variant #4: brief thank-you opening paired with owner-first outcome bullets.",
    };

    let system_prompt = format!(
        "You draft brief, polished post-meeting follow-up emails.\n\
        Strictly follow ALL rules:\n\
        1. Output ONLY valid JSON in exact format: {{\"subject\":\"...\",\"body\":\"...\"}}\n\
        2. Write in {language}.\n\
        3. Subject must be concise and strictly under 70 characters.\n\
        4. Body must be 80 to 150 words (hard limit 180 words).\n\
        5. Structure: Greeting, 1 sentence on meeting purpose, 2 to 4 short bullet points (`- ...`) covering key decisions & action items with owner and due date, 1 short closing sentence, and a clean sign-off.\n\
        6. NO section headings (never write 'Executive Summary:', 'Key Decisions:', 'Action Items:', or markdown `#`/`**`).\n\
        7. NEVER copy raw transcript dialogue, timestamps, or full MOM prose.\n\
        8. NEVER invent people, dates, or facts not present in the input.\n\
        9. {tone_guide}\n\
        10. {variation_hint}",
        language = if language.trim().is_empty() { "English" } else { language.trim() },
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
    let md_heading_re = Regex::new(r"(?m)^\s*#{1,6}\s+").unwrap();
    let named_heading_re = Regex::new(
        r"(?im)^\s*(Executive Summary|Key Decisions|Action Items|Next Steps|Summary of Discussions|Meeting Overview)\s*:\s*$"
    ).unwrap();
    let multi_blank_re = Regex::new(r"\n{3,}").unwrap();

    let mut body = raw_body.replace("**", "").replace("__", "");
    body = md_heading_re.replace_all(&body, "").to_string();
    body = named_heading_re.replace_all(&body, "").to_string();
    body = body.replace("\r\n", "\n");
    body = multi_blank_re.replace_all(body.trim(), "\n\n").to_string();

    // Hard enforce <= 180 words by trimming excess words cleanly
    let words: Vec<&str> = body.split_whitespace().collect();
    if words.len() > 180 {
        let mut kept_lines = Vec::new();
        let mut running = 0usize;
        for line in body.lines() {
            let line_words = line.split_whitespace().count();
            if running + line_words <= 172 {
                kept_lines.push(line.to_string());
                running += line_words;
            } else if running < 155 {
                let remaining = 172usize.saturating_sub(running);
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
        if !body.to_lowercase().contains("best") && !body.to_lowercase().contains("regards") {
            body.push_str("\n\nBest regards,\nTeam");
        }
    }

    body
}

pub fn parse_followup_email_json(raw: &str) -> Option<(String, String)> {
    let trimmed = raw.trim();
    let json_slice = if let (Some(start), Some(end)) = (trimmed.find('{'), trimmed.rfind('}')) {
        if start <= end {
            &trimmed[start..=end]
        } else {
            trimmed
        }
    } else {
        trimmed
    };

    let parsed: RawEmailJson = serde_json::from_str(json_slice).ok()?;
    let subject = truncate_subject_under_70(parsed.subject.as_deref()?);
    let body = clean_email_body(parsed.body.as_deref()?);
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
    } else {
        "Please let me know if anything needs clarification or adjustment before our next sync."
    };

    let body = format!(
        "{}\n\n{}\n\n{}\n\n{}\n\nBest regards,\nTeam",
        greeting,
        purpose,
        bullets.join("\n"),
        closing
    );

    (subject, clean_email_body(&body))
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
        Some(512),
        Some(0.45),
        Some(0.9),
        app_data_dir.as_ref(),
        None,
    )
    .await;

    let mut parsed_result: Option<(String, String)> = None;
    let mut last_err_str: Option<String> = None;

    match first_attempt {
        Ok(comp) => {
            parsed_result = parse_followup_email_json(&comp.content);
            if parsed_result.is_none() {
                // Retry once with strict JSON enforcement
                let retry_prompt = format!(
                    "{}\n\nIMPORTANT: Your previous response was not valid JSON. Reply ONLY with a single JSON object {{\"subject\":\"...\",\"body\":\"...\"}} with subject under 70 characters and body 80-150 words.",
                    user_prompt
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
                    Some(512),
                    Some(0.25),
                    Some(0.9),
                    app_data_dir.as_ref(),
                    None,
                )
                .await
                {
                    parsed_result = parse_followup_email_json(&comp2.content);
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
        assert!(sys.contains("80 to 150 words"));
        assert!(user.contains("Q4 Rollout Sync"));
        assert!(user.contains("D-01: Approve Q4 rollout budget"));
        assert!(user.contains("Publish migration guide"));
        assert!(!user.contains("TRANSCRIPT_CHATTER_SHOULD_NOT_BE_IN_PROMPT"));
        assert!(!user.contains("RAW_PROSE_DO_NOT_PASTE"));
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
}
