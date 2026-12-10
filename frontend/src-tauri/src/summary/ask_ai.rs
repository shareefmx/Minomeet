// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use crate::database::repositories::{
    meeting::MeetingsRepository,
    setting::SettingsRepository,
    summary::SummaryProcessesRepository,
};
use crate::state::AppState;
use crate::summary::ai_provider_store::{get_active_api_key, get_default_llm_status, map_summary_error};
use crate::summary::llm_client::{generate_summary, LLMProvider};
use crate::summary::processor::clean_llm_markdown_detailed;
use log::{error as log_error, info as log_info};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::OnceLock;
use tauri::{command, AppHandle, Manager, Runtime};

#[derive(Debug, Deserialize)]
pub struct ChatTurn {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Serialize)]
pub struct AskMeetingsAIResponse {
    pub answer: String,
    pub provider: String,
    pub model: String,
}

static HTTP_CLIENT: OnceLock<Client> = OnceLock::new();

fn get_http_client() -> &'static Client {
    HTTP_CLIENT.get_or_init(|| {
        crate::utils::build_hardened_http_client(180, false).unwrap_or_default()
    })
}

#[command]
pub async fn api_ask_meetings_ai<R: Runtime>(
    app: AppHandle<R>,
    state: tauri::State<'_, AppState>,
    query: String,
    meeting_id: Option<String>,
    history: Option<Vec<ChatTurn>>,
) -> Result<AskMeetingsAIResponse, String> {
    log_info!(
        "api_ask_meetings_ai called: query='{}', meeting_id={:?}",
        query,
        meeting_id
    );

    let trimmed_query = query.trim();
    if trimmed_query.is_empty() {
        return Err("Query cannot be empty".to_string());
    }

    let pool = state.db_manager.pool();

    // 1. Resolve default AI strictly through unified ai_provider_store::get_default_llm_status
    let llm_status = get_default_llm_status(&app, pool)
        .await
        .map_err(|e| format!("Failed to resolve default AI configuration: {}", e))?;

    let provider = LLMProvider::from_str(llm_status.provider.trim()).map_err(|e| {
        log_error!("Invalid provider {}: {}", llm_status.provider, e);
        e
    })?;

    let mut api_key = get_active_api_key(pool, &llm_status.provider)
        .await
        .unwrap_or_default();

    let mut custom_openai_endpoint = llm_status.endpoint.clone();
    let mut custom_max_tokens = None;
    let mut custom_temperature = None;
    let mut custom_top_p = None;

    if provider == LLMProvider::CustomOpenAI {
        if let Ok(Some(custom_cfg)) = SettingsRepository::get_custom_openai_config(pool).await {
            custom_openai_endpoint = Some(custom_cfg.endpoint);
            custom_max_tokens = custom_cfg.max_tokens.map(|t| t as u32);
            custom_temperature = custom_cfg.temperature;
            custom_top_p = custom_cfg.top_p;
            if let Some(k) = custom_cfg.api_key {
                if !k.trim().is_empty() {
                    api_key = k;
                }
            }
        } else if custom_openai_endpoint.as_deref().unwrap_or("").trim().is_empty() {
            return Err("Custom OpenAI provider is selected, but no endpoint is configured. Please open Settings > AI Model to configure it.".to_string());
        }
    }

    // Verify API key for cloud providers
    if matches!(provider, LLMProvider::OpenAI | LLMProvider::Claude | LLMProvider::Groq | LLMProvider::OpenRouter | LLMProvider::Gemini) && api_key.trim().is_empty() {
        return Err(format!(
            "API key for {} is missing. Please go to Settings > AI Model, enter your API key, and click Save.",
            llm_status.provider_name
        ));
    }

    let app_data_dir: Option<PathBuf> = app.path().app_data_dir().ok();
    let mut effective_model = llm_status.model.clone();

    // Verify Built-in AI model availability and integrity
    if provider == LLMProvider::BuiltInAI {
        use crate::summary::summary_engine::models;
        let mut model_is_usable = false;

        if let Some(model_def) = models::get_model_by_name(&effective_model) {
            if let Some(ref dir) = app_data_dir {
                let model_path = dir.join("models").join("summary").join(&model_def.gguf_file);
                if model_path.exists() {
                    if let Ok(meta) = std::fs::metadata(&model_path) {
                        let file_size_mb = meta.len() / (1024 * 1024);
                        let min_expected = (model_def.size_mb as f64 * 0.85) as u64;
                        if file_size_mb >= min_expected {
                            model_is_usable = true;
                        }
                    }
                }
            }
        }

        // If configured model is missing or corrupted, seamlessly fallback to an available intact model
        if !model_is_usable {
            if let Some(ref dir) = app_data_dir {
                for candidate in models::get_available_models() {
                    let candidate_path = dir.join("models").join("summary").join(&candidate.gguf_file);
                    if candidate_path.exists() {
                        if let Ok(meta) = std::fs::metadata(&candidate_path) {
                            let file_size_mb = meta.len() / (1024 * 1024);
                            let min_expected = (candidate.size_mb as f64 * 0.85) as u64;
                            if file_size_mb >= min_expected {
                                log_info!(
                                    "Configured model '{}' is corrupted or not ready. Auto-switching to available model '{}'.",
                                    effective_model, candidate.name
                                );
                                effective_model = candidate.name.clone();
                                model_is_usable = true;
                                // Auto-heal config in database
                                let _ = SettingsRepository::save_model_config(
                                    pool,
                                    &llm_status.provider,
                                    &effective_model,
                                    "large-v3",
                                    llm_status.endpoint.as_deref(),
                                ).await;
                                break;
                            }
                        }
                    }
                }
            }
        }

        if !model_is_usable {
            return Err(
                "No Built-in AI model is downloaded yet. Please open Settings > Summary and download a model (such as Qwen 3.5 4B or Gemma 3 1B).".to_string()
            );
        }
    }

    // 2. Build Context based on selected scope
    let is_all_scope = meeting_id.as_deref().map_or(true, |id| id == "all" || id.trim().is_empty());

    let meeting_context = if is_all_scope {
        // Gather summaries and recent transcripts across all meetings
        let all_meetings = MeetingsRepository::get_meetings(pool)
            .await
            .map_err(|e| format!("Failed to retrieve meetings list: {}", e))?;

        if all_meetings.is_empty() {
            return Ok(AskMeetingsAIResponse {
                answer: "You don't have any meeting notes recorded in Minomeet yet!\n\nTo start using **Ask Your Meetings AI**:\n1. Click **Start Recording** on the Home screen to capture and transcribe a meeting.\n2. Or click **Import Audio** to transcribe an existing audio recording.\n\nOnce a meeting is saved, you can ask anything about meeting duration, key decisions, topics, and action items!".to_string(),
                provider: llm_status.provider,
                model: llm_status.model,
            });
        }

        let mut context_lines = Vec::new();
            context_lines.push(format!("Total meetings available: {}", all_meetings.len()));
            context_lines.push("Summary overview of available meetings:".to_string());

            for (idx, meeting) in all_meetings.iter().take(15).enumerate() {
                let mut meeting_block = format!(
                    "\n=== Meeting #{} ===\nTitle: {}\nMeeting ID: {}\nDate: {}\n",
                    idx + 1,
                    meeting.title,
                    meeting.id,
                    meeting.created_at.0.to_rfc3339()
                );

                // Try fetching summary (supports markdown or structured JSON)
                if let Ok(Some(proc)) = SummaryProcessesRepository::get_summary_data(pool, &meeting.id).await {
                    if let Some(res_str) = proc.result {
                        if let Ok(v) = serde_json::from_str::<serde_json::Value>(&res_str) {
                            let md = v.get("markdown")
                                .and_then(|m| m.as_str())
                                .map(|s| s.to_string())
                                .or_else(|| {
                                    let sum = v.get("summary").and_then(|x| x.as_str()).unwrap_or("");
                                    if sum.is_empty() { None } else { Some(sum.to_string()) }
                                });
                            if let Some(md) = md {
                                let truncated = if md.len() > 1500 {
                                    format!("{}...\n[Summary truncated]", &md[..1500])
                                } else {
                                    md
                                };
                                meeting_block.push_str(&format!("Summary:\n{}\n", truncated));
                            }
                        }
                    }
                }

                // If no summary, fetch a few transcript lines
                if let Ok((transcripts, count)) = MeetingsRepository::get_meeting_transcripts_paginated(pool, &meeting.id, 5, 0).await {
                    if !transcripts.is_empty() {
                        meeting_block.push_str(&format!("Key Transcript Samples (out of {} segments):\n", count));
                        for t in transcripts.iter().take(5) {
                            meeting_block.push_str(&format!("- [{}] {}\n", t.timestamp, t.transcript));
                        }
                    }
                }

                context_lines.push(meeting_block);
            }
            context_lines.join("\n")
    } else {
        // Targeted meeting
        let target_id = meeting_id.as_deref().unwrap();
        let meeting_details = MeetingsRepository::get_meeting(pool, target_id)
            .await
            .map_err(|e| format!("Failed to retrieve meeting details: {}", e))?
            .ok_or_else(|| format!("Meeting with ID '{}' not found", target_id))?;

        // Calculate duration accurately
        let mut min_audio_start: Option<f64> = None;
        let mut max_audio_end: Option<f64> = None;
        let mut sum_duration: f64 = 0.0;

        for t in &meeting_details.transcripts {
            if let Some(s) = t.audio_start_time {
                min_audio_start = Some(min_audio_start.map_or(s, |curr| curr.min(s)));
            }
            if let Some(e) = t.audio_end_time {
                max_audio_end = Some(max_audio_end.map_or(e, |curr| curr.max(e)));
            }
            if let Some(d) = t.duration {
                sum_duration += d;
            }
        }

        let calculated_seconds = match (min_audio_start, max_audio_end) {
            (Some(s), Some(e)) if e >= s => e - s,
            _ => sum_duration,
        };

        let duration_formatted = if calculated_seconds > 0.0 {
            let mins = (calculated_seconds / 60.0).floor() as u64;
            let secs = (calculated_seconds % 60.0).round() as u64;
            format!("{} minutes and {} seconds ({:02}:{:02})", mins, secs, mins, secs)
        } else {
            "Not available".to_string()
        };

        // Try getting existing summary
        let mut summary_text = String::new();
        if let Ok(Some(proc)) = SummaryProcessesRepository::get_summary_data(pool, target_id).await {
            if let Some(res_str) = proc.result {
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(&res_str) {
                    if let Some(md) = v.get("markdown").and_then(|m| m.as_str()) {
                        summary_text = md.to_string();
                    }
                }
            }
        }

        let mut transcript_lines = Vec::new();
        let mut char_count = 0;
        let char_limit = match provider {
            LLMProvider::BuiltInAI => 16000,
            LLMProvider::Ollama => 20000,
            _ => 40000,
        };
        for t in &meeting_details.transcripts {
            if char_count > char_limit {
                transcript_lines.push("... [Remaining transcript truncated to fit model context window] ...".to_string());
                break;
            }
            let line = format!("[{}] {}", t.timestamp, t.text);
            char_count += line.len();
            transcript_lines.push(line);
        }

        format!(
            "Meeting Title: {}\nMeeting ID: {}\nCreated At: {}\nTotal Duration: {}\n\nExisting Summary / Notes:\n{}\n\nMeeting Transcripts ({} segments):\n{}",
            meeting_details.title,
            meeting_details.id,
            meeting_details.created_at,
            duration_formatted,
            if summary_text.is_empty() { "No summary generated yet." } else { &summary_text },
            meeting_details.transcripts.len(),
            transcript_lines.join("\n")
        )
    };

    // 3. Assemble system prompt
    let system_prompt = "\
You are Minomeet AI, an intelligent, privacy-first meeting assistant embedded directly in the Minomeet desktop app.
Your task is to answer questions conversationally, accurately, and helpfully using the provided meeting context.

Guidelines:
- If the user asks about the meeting length, duration, or time taken (e.g. 'time taken by this meeting'), state the exact duration clearly (for example: 'Based on the meeting notes, the meeting duration was **5 minutes and 59 seconds** (05:59).').
- Cite specific meeting titles, participant statements, action items, or timestamps where appropriate.
- Format your response cleanly using GitHub-flavored Markdown (bolding, lists, code blocks).
- Be concise and direct. Do not add unnecessary fluff.
- If the answer cannot be found in the provided context, politely inform the user.";

    // 4. Assemble user prompt with history
    let mut full_user_prompt = String::new();
    full_user_prompt.push_str("<meeting_context>\n");
    full_user_prompt.push_str(&meeting_context);
    full_user_prompt.push_str("\n</meeting_context>\n\n");

    if let Some(turns) = history {
        if !turns.is_empty() {
            full_user_prompt.push_str("<conversation_history>\n");
            for turn in turns.iter().rev().take(6).rev() {
                let role_label = if turn.role.to_lowercase() == "user" { "User" } else { "AI Assistant" };
                full_user_prompt.push_str(&format!("{}: {}\n", role_label, turn.content));
            }
            full_user_prompt.push_str("</conversation_history>\n\n");
        }
    }

    full_user_prompt.push_str(&format!("User Question: {}", trimmed_query));

    // 5. Execute LLM call
    let client = get_http_client();
    let completion = generate_summary(
        client,
        &provider,
        &effective_model,
        &api_key,
        system_prompt,
        &full_user_prompt,
        llm_status.endpoint.as_deref(),
        custom_openai_endpoint.as_deref(),
        custom_max_tokens,
        custom_temperature,
        custom_top_p,
        app_data_dir.as_ref(),
        None,
    )
    .await
    .map_err(|e| {
        log_error!("Failed to generate AI response: {}", e);
        let mapped = map_summary_error(&e);
        if provider == LLMProvider::Ollama {
            let host = llm_status.endpoint.as_deref().unwrap_or("http://localhost:11434");
            format!("Failed to connect to Ollama at {}. Please make sure Ollama is running ('ollama serve') and model '{}' is installed. Error: {}", host, effective_model, mapped.message)
        } else {
            serde_json::to_string(&mapped).unwrap_or_else(|_| mapped.message)
        }
    })?;

    let cleaned_answer = clean_llm_markdown_detailed(&completion.content).markdown;

    Ok(AskMeetingsAIResponse {
        answer: cleaned_answer,
        provider: llm_status.provider,
        model: effective_model,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::manager::DatabaseManager;
    use tauri::Manager;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    async fn test_app() -> (tempfile::TempDir, tauri::App<tauri::test::MockRuntime>) {
        let dir = tempfile::tempdir().unwrap();
        let db = DatabaseManager::new(
            dir.path().join("app.sqlite").to_str().unwrap(),
            dir.path().join("legacy.db").to_str().unwrap(),
        )
        .await
        .unwrap();
        let app = tauri::test::mock_app();
        app.manage(AppState { db_manager: db });
        let pool = app.state::<AppState>().db_manager.pool().clone();
        sqlx::query(
            "INSERT INTO settings (id, provider, model, whisperModel, ollamaEndpoint) \
             VALUES ('1', 'ollama', 'llama3', 'base', 'http://127.0.0.1:11434') \
             ON CONFLICT(id) DO UPDATE SET provider = excluded.provider, model = excluded.model, \
             whisperModel = excluded.whisperModel, ollamaEndpoint = excluded.ollamaEndpoint",
        )
            .execute(&pool)
            .await
            .unwrap();
        (dir, app)
    }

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

    #[tokio::test]
    async fn ask_meetings_ai_rejects_blank_queries_and_handles_empty_or_missing_meetings() {
        let (_dir, app) = test_app().await;
        let state = app.state::<AppState>();

        assert_eq!(
            api_ask_meetings_ai(app.handle().clone(), state.clone(), " \n ".into(), None, None)
                .await
                .unwrap_err(),
            "Query cannot be empty"
        );

        let empty = api_ask_meetings_ai(
            app.handle().clone(),
            state.clone(),
            "What did we discuss?".into(),
            None,
            None,
        )
        .await
        .unwrap();
        assert!(empty.answer.contains("don't have any meeting notes"));
        assert_eq!(empty.provider, "ollama");
        assert_eq!(empty.model, "llama3");

        let missing = api_ask_meetings_ai(
            app.handle().clone(),
            state,
            "What did we decide?".into(),
            Some("missing-meeting".into()),
            None,
        )
        .await
        .unwrap_err();
        assert_eq!(missing, "Meeting with ID 'missing-meeting' not found");
    }

    #[tokio::test]
    async fn ask_meetings_ai_builds_archive_and_scoped_context_before_local_provider_errors() {
        let (_dir, app) = test_app().await;
        let state = app.state::<AppState>();
        let pool = state.db_manager.pool().clone();

        // A closed loopback port makes the provider error deterministic and ensures the
        // test never sends meeting content to an external service.
        sqlx::query("UPDATE settings SET ollamaEndpoint = 'http://127.0.0.1:1' WHERE id = '1'")
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query(
            "INSERT INTO meetings (id, title, created_at, updated_at, duration, folder_path) \
             VALUES ('ask-context-coverage', 'Release review', '2026-12-08T10:00:00Z', \
             '2026-12-08T10:00:00Z', 0, NULL)",
        )
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO transcripts (id, meeting_id, transcript, timestamp, audio_start_time, \
             audio_end_time, duration, speaker) VALUES ('ask-context-segment', \
             'ask-context-coverage', 'We approved the staged release and Morgan will prepare metrics.', \
             '00:00', 0, 65, 65, 'Morgan')",
        )
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO summary_processes (meeting_id, status, created_at, updated_at, result) \
             VALUES ('ask-context-coverage', 'completed', '2026-12-08T10:00:00Z', \
             '2026-12-08T10:00:00Z', '{\"markdown\":\"The rollout uses a staged release.\"}')",
        )
        .execute(&pool)
        .await
        .unwrap();

        let history = (0..8)
            .map(|i| ChatTurn {
                role: if i == 6 { "USER".into() } else { "assistant".into() },
                content: format!("Conversation turn {i}"),
            })
            .collect();
        let archive_error = api_ask_meetings_ai(
            app.handle().clone(),
            state.clone(),
            "Summarize the archive".into(),
            Some("all".into()),
            Some(history),
        )
        .await
        .unwrap_err();
        assert!(archive_error.contains("Failed to connect to Ollama at http://127.0.0.1:1"));

        let scoped_error = api_ask_meetings_ai(
            app.handle().clone(),
            state,
            "How long was the release review?".into(),
            Some("ask-context-coverage".into()),
            None,
        )
        .await
        .unwrap_err();
        assert!(scoped_error.contains("Failed to connect to Ollama at http://127.0.0.1:1"));
    }

    #[tokio::test]
    async fn ask_meetings_ai_uses_custom_openai_with_scoped_context_and_recent_history() {
        let _health_lock = crate::summary::ai_provider_store::AI_HEALTH_TEST_LOCK
            .lock()
            .await;
        crate::summary::ai_provider_store::clear_cached_health_state();
        let (_dir, app) = test_app().await;
        let state = app.state::<AppState>();
        let pool = state.db_manager.pool().clone();
        let (endpoint, server) = serve_chat_completion(
            "The release review lasted 65 seconds and the team approved the staged release.",
        )
        .await;
        sqlx::query("UPDATE settings SET provider = 'custom-openai', model = 'local-ask-model', ollamaEndpoint = ? WHERE id = '1'")
            .bind(&endpoint)
            .execute(&pool)
            .await
            .unwrap();
        sqlx::query(
            "INSERT INTO meetings (id, title, created_at, updated_at, duration, folder_path) \
             VALUES ('ask-custom-coverage', 'Release review', '2026-12-09T10:00:00Z', \
             '2026-12-09T10:00:00Z', 0, NULL)",
        )
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO transcripts (id, meeting_id, transcript, timestamp, audio_start_time, \
             audio_end_time, duration, speaker) VALUES ('ask-custom-segment', \
             'ask-custom-coverage', 'We approved the staged release and Morgan will prepare metrics.', \
             '00:00', 0, 65, 65, 'Morgan')",
        )
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query(
            "INSERT INTO summary_processes (meeting_id, status, created_at, updated_at, result) \
             VALUES ('ask-custom-coverage', 'completed', '2026-12-09T10:00:00Z', \
             '2026-12-09T10:00:00Z', '{\"markdown\":\"The rollout uses a staged release.\"}')",
        )
        .execute(&pool)
        .await
        .unwrap();
        let history = (0..8)
            .map(|index| ChatTurn {
                role: if index == 6 {
                    "USER".into()
                } else {
                    "assistant".into()
                },
                content: format!("Conversation turn {index}"),
            })
            .collect();

        let response = api_ask_meetings_ai(
            app.handle().clone(),
            state,
            "How long was this review?".into(),
            Some("ask-custom-coverage".into()),
            Some(history),
        )
        .await
        .unwrap();
        let request = server.await.unwrap().to_ascii_lowercase();
        assert!(request.starts_with("post /v1/chat/completions http/1.1"));
        assert!(request.contains("local-ask-model"));
        assert!(request.contains("total duration: 1 minutes and 5 seconds (01:05)"));
        assert!(request.contains("conversation turn 2"));
        assert!(request.contains("conversation turn 7"));
        assert!(!request.contains("conversation turn 1"));
        assert!(request.contains("user question: how long was this review?"));
        assert_eq!(response.provider, "custom-openai");
        assert_eq!(response.model, "local-ask-model");
        assert!(response.answer.contains("65 seconds"));
        crate::summary::ai_provider_store::clear_cached_health_state();
    }
}

