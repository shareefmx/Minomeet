// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use std::fs;
use std::path::{Path, PathBuf};

use app_lib::audio::recording_preferences::{AudioCaptureMode, RecordingPreferences};
use app_lib::database::manager::{list_pre_upgrade_backups, DatabaseManager, MIGRATOR};
use sqlx::{migrate::MigrateDatabase, Row, Sqlite, SqlitePool};
use tempfile::TempDir;

async fn setup_partial_migration_db(db_path: &Path, max_version: i64) -> SqlitePool {
    let db_str = db_path.to_string_lossy().to_string();
    Sqlite::create_database(&db_str)
        .await
        .expect("create synthetic legacy sqlite file");
    let pool = SqlitePool::connect(&db_str)
        .await
        .expect("connect to synthetic legacy sqlite file");

    sqlx::query(
        r#"
        CREATE TABLE IF NOT EXISTS _sqlx_migrations (
            version BIGINT PRIMARY KEY,
            description TEXT NOT NULL,
            installed_on TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
            success BOOLEAN NOT NULL,
            checksum BLOB NOT NULL,
            execution_time BIGINT NOT NULL
        )
        "#,
    )
    .execute(&pool)
    .await
    .expect("create _sqlx_migrations");

    for m in MIGRATOR
        .iter()
        .filter(|m| !m.migration_type.is_down_migration() && m.version <= max_version)
    {
        sqlx::raw_sql(m.sql.as_ref())
            .execute(&pool)
            .await
            .unwrap_or_else(|e| panic!("failed applying fixture migration {}: {}", m.version, e));

        sqlx::query(
            "INSERT INTO _sqlx_migrations (version, description, success, checksum, execution_time) VALUES (?, ?, 1, ?, 1)",
        )
        .bind(m.version)
        .bind(m.description.as_ref())
        .bind(m.checksum.as_ref())
        .execute(&pool)
        .await
        .expect("record applied migration version");
    }

    pool
}

#[tokio::test]
async fn fresh_installation_initializes_schema_cleanly_without_backup_noise() {
    let dir = TempDir::new().expect("tempdir");
    let db_path = dir.path().join("meeting_minutes.sqlite");
    let legacy_path = dir.path().join("meeting_minutes.db");

    let db = DatabaseManager::open_with_wal_recovery(
        &db_path.to_string_lossy(),
        &legacy_path.to_string_lossy(),
    )
    .await
    .expect("fresh install DB startup must succeed");

    let table_names: Vec<String> = sqlx::query_scalar(
        "SELECT name FROM sqlite_master WHERE type IN ('table', 'view') ORDER BY name",
    )
    .fetch_all(db.pool())
    .await
    .expect("query schema objects");

    for expected in [
        "meetings",
        "transcripts",
        "summary_processes",
        "transcript_chunks",
        "settings",
        "transcript_settings",
        "meeting_notes",
        "calendar_accounts",
        "calendar_events_cache",
        "interpreter_sessions",
        "interpreter_segments",
        "interpreter_settings",
        "transcript_segments",
    ] {
        assert!(
            table_names.contains(&expected.to_string()),
            "Fresh schema missing expected object '{}': {:?}",
            expected,
            table_names
        );
    }

    assert!(
        list_pre_upgrade_backups(&db_path).is_empty(),
        "Fresh install should not create unnecessary pre-upgrade backups"
    );

    db.cleanup().await.expect("clean shutdown");
}

#[tokio::test]
async fn upgrade_from_oldest_schema_creates_backup_and_preserves_meetings_summaries_and_files() {
    let dir = TempDir::new().expect("tempdir");
    let db_path = dir.path().join("meeting_minutes.sqlite");
    let legacy_path = dir.path().join("meeting_minutes.db");

    // Synthetic user assets (recordings + downloaded STT/AI weights) on disk
    let rec_file = dir.path().join("recordings/q4-sync/audio.mp4");
    let model_file = dir.path().join("models/ggml-base.bin");
    fs::create_dir_all(rec_file.parent().unwrap()).unwrap();
    fs::create_dir_all(model_file.parent().unwrap()).unwrap();
    fs::write(&rec_file, b"SYNTHETIC_AUDIO_BYTES").unwrap();
    fs::write(&model_file, b"SYNTHETIC_MODEL_WEIGHTS").unwrap();

    // Populate an initial pre-upgrade database (legacy pre-_sqlx_migrations style)
    {
        Sqlite::create_database(&db_path.to_string_lossy())
            .await
            .unwrap();
        let pool = SqlitePool::connect(&db_path.to_string_lossy())
            .await
            .unwrap();
        let initial_sql = include_str!("../migrations/20250916100000_initial_schema.sql");
        sqlx::raw_sql(initial_sql).execute(&pool).await.unwrap();

        sqlx::query("INSERT INTO meetings (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)")
            .bind("mtg-001")
            .bind("Architecture Review")
            .bind("2025-10-01T10:00:00Z")
            .bind("2025-10-01T10:45:00Z")
            .execute(&pool)
            .await
            .unwrap();

        sqlx::query(
            "INSERT INTO transcripts (id, meeting_id, transcript, timestamp, summary, action_items, key_points) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind("tr-001")
        .bind("mtg-001")
        .bind("Agreed to ship signed updates cleanly.")
        .bind("00:01:12")
        .bind("{\"executive\":\"Ship signed updates\"}")
        .bind("[{\"task\":\"Document upgrades\"}]")
        .bind("[\"Preservation\"]")
        .execute(&pool)
        .await
        .unwrap();

        sqlx::query(
            "INSERT INTO summary_processes (meeting_id, status, created_at, updated_at, result) VALUES (?, ?, ?, ?, ?)",
        )
        .bind("mtg-001")
        .bind("completed")
        .bind("2025-10-01T10:45:00Z")
        .bind("2025-10-01T10:46:00Z")
        .bind("{\"summary\":\"Ship signed updates\"}")
        .execute(&pool)
        .await
        .unwrap();

        sqlx::query(
            "INSERT INTO settings (id, provider, model, whisperModel) VALUES ('1', 'ollama', 'qwen3.5:4b', 'base')",
        )
        .execute(&pool)
        .await
        .unwrap();

        pool.close().await;
    }

    // Upgrade by opening with DatabaseManager
    let upgraded = DatabaseManager::open_with_wal_recovery(
        &db_path.to_string_lossy(),
        &legacy_path.to_string_lossy(),
    )
    .await
    .expect("upgrade from initial schema should succeed");

    // 1. Pre-migration backup created before altering existing database
    let backups = list_pre_upgrade_backups(&db_path);
    assert_eq!(backups.len(), 1, "Expected 1 pre-upgrade SQLite backup");
    assert!(fs::metadata(&backups[0]).unwrap().len() > 0);

    // 2. Existing meetings, transcripts, summaries, action items, and settings preserved
    let title: String = sqlx::query_scalar("SELECT title FROM meetings WHERE id = 'mtg-001'")
        .fetch_one(upgraded.pool())
        .await
        .unwrap();
    assert_eq!(title, "Architecture Review");

    let row = sqlx::query(
        "SELECT transcript, summary, action_items, key_points FROM transcripts WHERE id = 'tr-001'",
    )
    .fetch_one(upgraded.pool())
    .await
    .unwrap();
    assert_eq!(
        row.get::<String, _>("transcript"),
        "Agreed to ship signed updates cleanly."
    );
    assert!(row
        .get::<String, _>("action_items")
        .contains("Document upgrades"));

    let (provider, model): (String, String) =
        sqlx::query_as("SELECT provider, model FROM settings WHERE id = '1'")
            .fetch_one(upgraded.pool())
            .await
            .unwrap();
    assert_eq!(provider, "ollama");
    assert_eq!(model, "qwen3.5:4b");

    // 3. Downloaded recordings and model files untouched
    assert_eq!(fs::read(&rec_file).unwrap(), b"SYNTHETIC_AUDIO_BYTES");
    assert_eq!(fs::read(&model_file).unwrap(), b"SYNTHETIC_MODEL_WEIGHTS");

    upgraded.cleanup().await.unwrap();

    // 4. Subsequent restart is repeatable & does not create duplicate backups
    let restarted = DatabaseManager::open_with_wal_recovery(
        &db_path.to_string_lossy(),
        &legacy_path.to_string_lossy(),
    )
    .await
    .expect("repeat startup after upgrade must remain idempotent");
    assert_eq!(list_pre_upgrade_backups(&db_path).len(), 1);
    restarted.cleanup().await.unwrap();
}

#[tokio::test]
async fn upgrade_from_intermediate_version_migrates_forward_cleanly() {
    let dir = TempDir::new().expect("tempdir");
    let db_path = dir.path().join("meeting_minutes.sqlite");
    let legacy_path = dir.path().join("meeting_minutes.db");

    // Apply migrations through 2025-12-29 (before calendar, duration, enhanced, live_segmentation, interpreter)
    {
        let pool = setup_partial_migration_db(&db_path, 20251229000000).await;

        sqlx::query("INSERT INTO meetings (id, title, created_at, updated_at, folder_path) VALUES (?, ?, ?, ?, ?)")
            .bind("mtg-mid-1")
            .bind("Product Sync")
            .bind("2026-01-10T09:00:00Z")
            .bind("2026-01-10T09:30:00Z")
            .bind("product-sync")
            .execute(&pool)
            .await
            .unwrap();

        sqlx::query(
            "INSERT INTO meeting_notes (meeting_id, notes_markdown, created_at, updated_at) VALUES (?, ?, ?, ?)",
        )
        .bind("mtg-mid-1")
        .bind("# Decisions\n- Keep local storage")
        .bind("2026-01-10T09:30:00Z")
        .bind("2026-01-10T09:30:00Z")
        .execute(&pool)
        .await
        .unwrap();

        sqlx::query(
            "INSERT INTO settings (id, provider, model, whisperModel, geminiApiKey, customOpenAIConfig) VALUES ('1', 'custom-openai', 'llama-3.3', 'large-v3-turbo', 'legacy-gemini-ref', '{\"endpoint\":\"http://localhost:8080/v1\"}')",
        )
        .execute(&pool)
        .await
        .unwrap();

        pool.close().await;
    }

    let upgraded = DatabaseManager::open_with_wal_recovery(
        &db_path.to_string_lossy(),
        &legacy_path.to_string_lossy(),
    )
    .await
    .expect("intermediate version upgrade must succeed");

    assert_eq!(list_pre_upgrade_backups(&db_path).len(), 1);

    let (folder, notes): (Option<String>, String) = sqlx::query_as(
        "SELECT m.folder_path, n.notes_markdown FROM meetings m JOIN meeting_notes n ON m.id = n.meeting_id WHERE m.id = 'mtg-mid-1'",
    )
    .fetch_one(upgraded.pool())
    .await
    .unwrap();
    assert_eq!(folder.as_deref(), Some("product-sync"));
    assert!(notes.contains("Keep local storage"));

    // Verify customOpenAIConfig and calendar/interpreter tables coexist after upgrade
    let endpoint_cfg: String =
        sqlx::query_scalar("SELECT customOpenAIConfig FROM settings WHERE id = '1'")
            .fetch_one(upgraded.pool())
            .await
            .unwrap();
    assert!(endpoint_cfg.contains("localhost:8080"));

    let cal_exists: Option<String> = sqlx::query_scalar(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='calendar_accounts'",
    )
    .fetch_optional(upgraded.pool())
    .await
    .unwrap();
    assert_eq!(cal_exists.as_deref(), Some("calendar_accounts"));

    upgraded.cleanup().await.unwrap();
}

#[tokio::test]
async fn interrupted_wal_recovery_and_corrupted_db_fail_safely() {
    let dir = TempDir::new().expect("tempdir");
    let db_path = dir.path().join("meeting_minutes.sqlite");
    let legacy_path = dir.path().join("meeting_minutes.db");

    // 1. Cleanly initialize and seed a valid DB
    {
        let db = DatabaseManager::open_with_wal_recovery(
            &db_path.to_string_lossy(),
            &legacy_path.to_string_lossy(),
        )
        .await
        .unwrap();
        sqlx::query("INSERT INTO meetings (id, title, created_at, updated_at) VALUES ('mtg-wal', 'Resilient Call', '2026-12-01', '2026-12-01')")
            .execute(db.pool())
            .await
            .unwrap();
        db.cleanup().await.unwrap();
    }

    // 2. Simulate interrupted upgrade / orphaned corrupted WAL & SHM files
    let wal_path = PathBuf::from(format!("{}-wal", db_path.display()));
    let shm_path = PathBuf::from(format!("{}-shm", db_path.display()));
    fs::write(&wal_path, b"CORRUPTED_ORPHANED_WAL_FRAME_HEADER").unwrap();
    fs::write(&shm_path, b"CORRUPTED_SHM").unwrap();

    let recovered = DatabaseManager::open_with_wal_recovery(
        &db_path.to_string_lossy(),
        &legacy_path.to_string_lossy(),
    )
    .await
    .expect("WAL recovery should recover cleanly from orphaned WAL/SHM");

    let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM meetings WHERE id = 'mtg-wal'")
        .fetch_one(recovered.pool())
        .await
        .unwrap();
    assert_eq!(count, 1);
    recovered.cleanup().await.unwrap();

    // 3. Corrupted standalone DB header must fail safely and leave existing .bak snapshots untouched
    let sentinel_bak = dir
        .path()
        .join("meeting_minutes.sqlite.pre-upgrade-999999-v0.1.30.bak");
    fs::write(&sentinel_bak, b"SAFE_BACKUP_SNAPSHOT").unwrap();
    fs::write(&db_path, b"NOT_A_VALID_SQLITE_FILE_HEADER").unwrap();

    let corrupt_res = DatabaseManager::open_with_wal_recovery(
        &db_path.to_string_lossy(),
        &legacy_path.to_string_lossy(),
    )
    .await;
    assert!(
        corrupt_res.is_err(),
        "Corrupted main SQLite file without WAL must return explicit error"
    );
    assert_eq!(
        fs::read(&sentinel_bak).unwrap(),
        b"SAFE_BACKUP_SNAPSHOT",
        "Existing backup snapshot must remain preserved after upgrade failure"
    );
}

#[test]
fn legacy_recording_preferences_json_migrates_without_losing_folder_or_defaults() {
    let legacy_json = r#"{
        "save_folder": "/tmp/custom-minomeet-recordings",
        "auto_save": true,
        "file_format": "mp4",
        "preferred_mic_device": "Built-in Mic (input)",
        "default_audio_source": "microphone_only"
    }"#;

    let parsed: RecordingPreferences =
        serde_json::from_str(legacy_json).expect("legacy preferences JSON must deserialize");
    assert_eq!(
        parsed.save_folder,
        PathBuf::from("/tmp/custom-minomeet-recordings")
    );
    assert_eq!(parsed.device_selection_version, [0, 0]);
    assert_eq!(
        parsed.preferred_mic_device.as_deref(),
        Some("Built-in Mic (input)")
    );
    assert_eq!(parsed.default_audio_source, Some(AudioCaptureMode::Mic));
    assert_eq!(parsed.noise_suppression, None);
}
