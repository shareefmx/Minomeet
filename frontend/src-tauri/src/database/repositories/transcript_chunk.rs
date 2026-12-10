// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

// src/database/repo/transcript_chunks.rs

use chrono::Utc;
use log::info as log_info;
use sqlx::SqlitePool;
pub struct TranscriptChunksRepository;

impl TranscriptChunksRepository {
    /// Saves the full transcript text and processing parameters.
    pub async fn save_transcript_data(
        pool: &SqlitePool,
        meeting_id: &str,
        text: &str,
        model: &str,
        model_name: &str,
        chunk_size: i32,
        overlap: i32,
    ) -> Result<(), sqlx::Error> {
        log_info!(
            "Saving transcript data to transcript_chunks for meeting_id: {}",
            meeting_id
        );
        let now = Utc::now();
        sqlx::query(
            r#"
            INSERT INTO transcript_chunks (meeting_id, transcript_text, model, model_name, chunk_size, overlap, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(meeting_id) DO UPDATE SET
                transcript_text = excluded.transcript_text,
                model = excluded.model,
                model_name = excluded.model_name,
                chunk_size = excluded.chunk_size,
                overlap = excluded.overlap,
                created_at = excluded.created_at
            "#
        )
        .bind(meeting_id)
        .bind(text)
        .bind(model)
        .bind(model_name)
        .bind(chunk_size)
        .bind(overlap)
        .bind(now)
        .execute(pool)
        .await?;

        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::TranscriptChunksRepository;
    use sqlx::sqlite::SqlitePoolOptions;

    async fn pool_with_table() -> sqlx::SqlitePool {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        sqlx::query(
            "CREATE TABLE transcript_chunks (
                meeting_id TEXT PRIMARY KEY,
                transcript_text TEXT NOT NULL,
                model TEXT NOT NULL,
                model_name TEXT NOT NULL,
                chunk_size INTEGER NOT NULL,
                overlap INTEGER NOT NULL,
                created_at TEXT NOT NULL
            )",
        )
        .execute(&pool)
        .await
        .unwrap();
        pool
    }

    #[tokio::test]
    async fn saves_transcript_parameters_and_replaces_existing_rows() {
        let pool = pool_with_table().await;
        TranscriptChunksRepository::save_transcript_data(
            &pool, "meeting-1", "first transcript", "local", "whisper-small", 800, 100,
        )
        .await
        .unwrap();
        TranscriptChunksRepository::save_transcript_data(
            &pool, "meeting-1", "updated transcript", "remote", "gpt-4o", 1200, 200,
        )
        .await
        .unwrap();

        let row = sqlx::query(
            "SELECT transcript_text, model, model_name, chunk_size, overlap FROM transcript_chunks WHERE meeting_id = ?",
        )
        .bind("meeting-1")
        .fetch_one(&pool)
        .await
        .unwrap();
        use sqlx::Row;
        assert_eq!(row.get::<String, _>("transcript_text"), "updated transcript");
        assert_eq!(row.get::<String, _>("model"), "remote");
        assert_eq!(row.get::<String, _>("model_name"), "gpt-4o");
        assert_eq!(row.get::<i32, _>("chunk_size"), 1200);
        assert_eq!(row.get::<i32, _>("overlap"), 200);
        assert_eq!(sqlx::query_scalar::<_, i64>("SELECT COUNT(*) FROM transcript_chunks")
            .fetch_one(&pool).await.unwrap(), 1);
    }

    #[tokio::test]
    async fn returns_database_errors_instead_of_claiming_a_save_succeeded() {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        assert!(TranscriptChunksRepository::save_transcript_data(
            &pool, "meeting-1", "transcript", "local", "model", 800, 100,
        )
        .await
        .is_err());
    }
}
