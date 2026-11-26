use crate::api::{TranscriptSearchResult, TranscriptSegment};
use chrono::Utc;
use sqlx::{Connection, Error as SqlxError, SqlitePool};
use log::{error, info};
use uuid::Uuid;

pub struct TranscriptsRepository;

impl TranscriptsRepository {
    /// Saves a new meeting and its associated transcript segments.
    /// This function uses a transaction to ensure that either both the meeting
    /// and all its transcripts are saved, or none of them are.
    pub async fn save_transcript(
        pool: &SqlitePool,
        meeting_title: &str,
        transcripts: &[TranscriptSegment],
        folder_path: Option<String>,
        custom_id: Option<&str>,
        custom_duration: Option<f64>,
    ) -> Result<String, SqlxError> {
        let meeting_id = match custom_id {
            Some(id) if !id.trim().is_empty() => id.trim().to_string(),
            _ => format!("meeting-{}", Uuid::new_v4()),
        };

        let mut conn = pool.acquire().await?;
        let mut transaction = conn.begin().await?;

        let now = Utc::now();

        // Calculate duration from segments or use provided duration
        let computed_duration = transcripts
            .iter()
            .map(|s| {
                let end = s.audio_end_time.unwrap_or(0.0);
                let start = s.audio_start_time.unwrap_or(0.0);
                let dur = s.duration.unwrap_or(0.0);
                if end > 0.0 {
                    end
                } else if start > 0.0 || dur > 0.0 {
                    start + dur
                } else {
                    0.0
                }
            })
            .fold(0.0f64, f64::max);

        let final_duration = custom_duration.unwrap_or(computed_duration);

        // 1. Create or upsert the meeting with duration column
        let result = sqlx::query(
            "INSERT INTO meetings (id, title, created_at, updated_at, folder_path, duration)
             VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
                 title = excluded.title,
                 updated_at = excluded.updated_at,
                 folder_path = COALESCE(excluded.folder_path, meetings.folder_path),
                 duration = COALESCE(excluded.duration, meetings.duration)",
        )
        .bind(&meeting_id)
        .bind(meeting_title)
        .bind(now)
        .bind(now)
        .bind(&folder_path)
        .bind(final_duration)
        .execute(&mut *transaction)
        .await;

        if result.is_err() {
            let fallback_result = sqlx::query(
                "INSERT INTO meetings (id, title, created_at, updated_at, folder_path)
                 VALUES (?, ?, ?, ?, ?)
                 ON CONFLICT(id) DO UPDATE SET
                     title = excluded.title,
                     updated_at = excluded.updated_at,
                     folder_path = COALESCE(excluded.folder_path, meetings.folder_path)",
            )
            .bind(&meeting_id)
            .bind(meeting_title)
            .bind(now)
            .bind(now)
            .bind(&folder_path)
            .execute(&mut *transaction)
            .await;

            if let Err(e) = fallback_result {
                error!("Failed to create meeting with id: {}", meeting_id);
                transaction.rollback().await?;
                return Err(e);
            }
        }

        info!("Successfully created/updated meeting with id: {}", meeting_id);

        // Clear any old transcripts for this meeting ID if re-saving
        let _ = sqlx::query("DELETE FROM transcripts WHERE meeting_id = ?")
            .bind(&meeting_id)
            .execute(&mut *transaction)
            .await;

        // 2. Save each transcript segment with audio timing fields
        for (idx, segment) in transcripts.iter().enumerate() {
            let transcript_id = if !segment.id.trim().is_empty() {
                segment.id.clone()
            } else {
                format!("transcript-{}-{}", Uuid::new_v4(), idx)
            };
            let seg_start = segment.audio_start_time.unwrap_or(idx as f64 * 2.0);
            let seg_end = segment.audio_end_time.unwrap_or((idx + 1) as f64 * 2.0);
            let seg_dur = segment.duration.unwrap_or(2.0);

            let result = sqlx::query(
                "INSERT INTO transcripts (id, meeting_id, transcript, timestamp, audio_start_time, audio_end_time, duration, speaker)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
            )
            .bind(&transcript_id)
            .bind(&meeting_id)
            .bind(&segment.text)
            .bind(&segment.timestamp)
            .bind(seg_start)
            .bind(seg_end)
            .bind(seg_dur)
            .bind(&segment.speaker)
            .execute(&mut *transaction)
            .await;

            if let Err(e) = result {
                error!("Failed to save transcript segment for meeting {}", meeting_id);
                transaction.rollback().await?;
                return Err(e);
            }
        }

        info!(
            "Successfully saved {} transcript segments for meeting {}",
            transcripts.len(),
            meeting_id
        );

        // Initialize summary_processes so update_meeting_summary always succeeds
        let initial_status = if transcripts.is_empty() { "not_generated" } else { "idle" };
        let _ = sqlx::query(
            "INSERT INTO summary_processes (meeting_id, status, created_at, updated_at)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(meeting_id) DO NOTHING"
        )
        .bind(&meeting_id)
        .bind(initial_status)
        .bind(now)
        .bind(now)
        .execute(&mut *transaction)
        .await;

        // Commit the transaction
        transaction.commit().await?;

        Ok(meeting_id)
    }

    /// Searches for a query string within the transcripts.
    /// It returns a list of matching transcripts with context.
    pub async fn search_transcripts(
        pool: &SqlitePool,
        query: &str,
    ) -> Result<Vec<TranscriptSearchResult>, SqlxError> {
        if query.trim().is_empty() {
            return Ok(Vec::new());
        }

        let search_query = format!("%{}%", query.to_lowercase());

        let rows = sqlx::query_as::<_, (String, String, String, String)>(
            "SELECT m.id, m.title, t.transcript, t.timestamp
             FROM meetings m
             JOIN transcripts t ON m.id = t.meeting_id
             WHERE LOWER(t.transcript) LIKE ?",
        )
        .bind(&search_query)
        .fetch_all(pool)
        .await?;

        let results = rows
            .into_iter()
            .map(|(id, title, transcript, timestamp)| {
                let match_context = Self::get_match_context(&transcript, query);
                TranscriptSearchResult {
                    id,
                    title,
                    match_context,
                    timestamp,
                }
            })
            .collect();

        Ok(results)
    }

    /// Helper function to extract a snippet of text around the first match of a query.
    fn get_match_context(transcript: &str, query: &str) -> String {
        let transcript_lower = transcript.to_lowercase();
        let query_lower = query.to_lowercase();

        match transcript_lower.find(&query_lower) {
            Some(match_index) => {
                let start_index = match_index.saturating_sub(100);
                let end_index = (match_index + query.len() + 100).min(transcript.len());

                let mut context = String::new();
                if start_index > 0 {
                    context.push_str("...");
                }
                context.push_str(&transcript[start_index..end_index]);
                if end_index < transcript.len() {
                    context.push_str("...");
                }
                context
            }
            None => transcript.chars().take(200).collect(), // Fallback to the start of the transcript
        }
    }
}
