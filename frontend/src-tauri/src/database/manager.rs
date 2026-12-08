// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use sqlx::{migrate::MigrateDatabase, Result, Row, Sqlite, SqlitePool, Transaction};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::Manager;

pub static MIGRATOR: sqlx::migrate::Migrator = sqlx::migrate!("./migrations");
const MAX_PRE_UPGRADE_BACKUPS: usize = 3;

#[derive(Clone)]
pub struct DatabaseManager {
    pool: SqlitePool,
}

fn is_duplicate_column_error(err: &sqlx::Error) -> bool {
    let msg = err.to_string().to_ascii_lowercase();
    msg.contains("duplicate column name")
}

async fn execute_idempotent_alter(pool: &SqlitePool, sql: &'static str) -> Result<()> {
    match sqlx::query(sql).execute(pool).await {
        Ok(_) => Ok(()),
        Err(err) if is_duplicate_column_error(&err) => Ok(()),
        Err(err) => Err(err),
    }
}

fn backup_prefix_for(db_path: &Path) -> Option<String> {
    db_path
        .file_name()
        .map(|n| format!("{}.pre-upgrade-", n.to_string_lossy()))
}

/// Lists `.pre-upgrade-*.bak` snapshots for `db_path`, sorted newest-first by filename.
pub fn list_pre_upgrade_backups(db_path: &Path) -> Vec<PathBuf> {
    let Some(parent) = db_path.parent() else {
        return Vec::new();
    };
    let Some(prefix) = backup_prefix_for(db_path) else {
        return Vec::new();
    };

    let mut backups: Vec<PathBuf> = match fs::read_dir(parent) {
        Ok(entries) => entries
            .filter_map(|e| e.ok().map(|entry| entry.path()))
            .filter(|p| {
                p.is_file()
                    && p.file_name()
                        .map(|n| {
                            let s = n.to_string_lossy();
                            s.starts_with(&prefix) && s.ends_with(".bak")
                        })
                        .unwrap_or(false)
            })
            .collect(),
        Err(_) => Vec::new(),
    };

    backups.sort();
    backups.reverse();
    backups
}

fn prune_old_pre_upgrade_backups(db_path: &Path, keep: usize) {
    let backups = list_pre_upgrade_backups(db_path);
    for old_backup in backups.into_iter().skip(keep) {
        if let Err(err) = fs::remove_file(&old_backup) {
            log::warn!(
                "Failed to prune old pre-upgrade backup {:?}: {}",
                old_backup,
                err
            );
        }
    }
}

async fn has_pending_migrations(pool: &SqlitePool) -> Result<bool> {
    let table_exists: Option<String> = sqlx::query_scalar(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = '_sqlx_migrations' LIMIT 1",
    )
    .fetch_optional(pool)
    .await?;

    if table_exists.is_none() {
        // Legacy pre-sqlx database: all migrations are pending.
        return Ok(true);
    }

    let applied_rows =
        sqlx::query("SELECT version FROM _sqlx_migrations WHERE success = 1")
            .fetch_all(pool)
            .await?;

    let applied: HashSet<i64> = applied_rows
        .into_iter()
        .filter_map(|row| row.try_get::<i64, _>(0).ok())
        .collect();

    Ok(MIGRATOR
        .iter()
        .any(|m| !m.migration_type.is_down_migration() && !applied.contains(&m.version)))
}

async fn create_pre_migration_backup(pool: &SqlitePool, db_path: &Path) -> Result<PathBuf> {
    // Flush committed WAL frames cleanly before copying the SQLite file.
    if let Err(err) = sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)")
        .execute(pool)
        .await
    {
        log::warn!(
            "Pre-migration WAL checkpoint returned non-fatal warning: {}",
            err
        );
    }

    let ts_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);

    let file_name = db_path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "meeting_minutes.sqlite".to_string());
    let backup_name = format!(
        "{}.pre-upgrade-{}-v{}.bak",
        file_name,
        ts_ms,
        env!("CARGO_PKG_VERSION")
    );
    let tmp_name = format!("{}.tmp", backup_name);
    let parent = db_path.parent().unwrap_or_else(|| Path::new("."));
    let backup_path = parent.join(&backup_name);
    let tmp_path = parent.join(&tmp_name);

    fs::copy(db_path, &tmp_path).map_err(sqlx::Error::Io)?;
    let copied_len = fs::metadata(&tmp_path).map_err(sqlx::Error::Io)?.len();
    if copied_len == 0 {
        let _ = fs::remove_file(&tmp_path);
        return Err(sqlx::Error::Io(std::io::Error::new(
            std::io::ErrorKind::InvalidData,
            "Pre-migration SQLite backup produced a 0-byte snapshot",
        )));
    }
    fs::rename(&tmp_path, &backup_path).map_err(sqlx::Error::Io)?;
    prune_old_pre_upgrade_backups(db_path, MAX_PRE_UPGRADE_BACKUPS);

    log::info!(
        "Created pre-migration SQLite backup ({} bytes) at {:?}",
        copied_len,
        backup_path
    );
    Ok(backup_path)
}

impl DatabaseManager {
    pub async fn new(tauri_db_path: &str, backend_db_path: &str) -> Result<Self> {
        let db_path = Path::new(tauri_db_path);
        if let Some(parent_dir) = db_path.parent() {
            if !parent_dir.exists() {
                fs::create_dir_all(parent_dir).map_err(sqlx::Error::Io)?;
            }
        }

        let mut existed_before_open = db_path.exists()
            && fs::metadata(db_path).map(|m| m.len() > 0).unwrap_or(false);

        if !db_path.exists() {
            if Path::new(backend_db_path).exists() {
                log::info!(
                    "Copying legacy database from {} to {}",
                    backend_db_path,
                    tauri_db_path
                );
                fs::copy(backend_db_path, tauri_db_path).map_err(sqlx::Error::Io)?;
                existed_before_open = fs::metadata(db_path).map(|m| m.len() > 0).unwrap_or(false);
            } else {
                log::info!("Creating database at {}", tauri_db_path);
                Sqlite::create_database(tauri_db_path).await?;
            }
        }

        let pool = SqlitePool::connect(tauri_db_path).await?;

        if existed_before_open && has_pending_migrations(&pool).await? {
            create_pre_migration_backup(&pool, db_path).await?;
        }

        MIGRATOR.run(&pool).await?;

        // Defensive idempotent column additions (ignoring only "duplicate column name")
        for alter_sql in [
            "ALTER TABLE meetings ADD COLUMN duration REAL",
            "ALTER TABLE transcripts ADD COLUMN original_text TEXT",
            "ALTER TABLE transcripts ADD COLUMN enhanced INTEGER DEFAULT 0",
            "ALTER TABLE transcripts ADD COLUMN enhanced_at TEXT",
            "ALTER TABLE transcript_settings ADD COLUMN live_pause_ms INTEGER NOT NULL DEFAULT 2000",
            "ALTER TABLE transcript_settings ADD COLUMN live_max_segment_ms INTEGER NOT NULL DEFAULT 15000",
            "ALTER TABLE transcript_settings ADD COLUMN live_speaker_change_cut INTEGER NOT NULL DEFAULT 1",
        ] {
            execute_idempotent_alter(&pool, alter_sql).await?;
        }

        sqlx::query("CREATE VIEW IF NOT EXISTS transcript_segments AS SELECT id, meeting_id, transcript AS text, timestamp, audio_start_time, audio_end_time, duration, speaker, original_text, enhanced, enhanced_at FROM transcripts")
            .execute(&pool)
            .await?;

        let check_status: Option<String> = sqlx::query_scalar("PRAGMA quick_check(1)")
            .fetch_optional(&pool)
            .await?;
        if let Some(status) = check_status {
            if !status.eq_ignore_ascii_case("ok") {
                return Err(sqlx::Error::Protocol(format!(
                    "SQLite quick_check failed after migration: {}",
                    status
                )));
            }
        }

        Ok(DatabaseManager { pool })
    }

    /// Opens the database with orphaned/corrupted WAL recovery, creating a pre-migration backup
    /// whenever pending SQL migrations exist on an already-populated database.
    pub async fn open_with_wal_recovery(
        tauri_db_path: &str,
        backend_db_path: &str,
    ) -> Result<Self> {
        let wal_path = PathBuf::from(format!("{}-wal", tauri_db_path));
        let shm_path = PathBuf::from(format!("{}-shm", tauri_db_path));

        log::info!("Tauri DB path: {}", tauri_db_path);
        log::info!("Legacy backend DB path: {}", backend_db_path);

        match Self::new(tauri_db_path, backend_db_path).await {
            Ok(db_manager) => {
                log::info!("Database opened successfully");
                Ok(db_manager)
            }
            Err(e) => {
                let error_msg = e.to_string().to_ascii_lowercase();
                if (error_msg.contains("malformed")
                    || error_msg.contains("corrupt")
                    || error_msg.contains("disk i/o"))
                    && (wal_path.exists() || shm_path.exists())
                {
                    log::warn!(
                        "Database open failed with orphaned WAL/SHM state ({}). Attempting WAL cleanup recovery...",
                        e
                    );

                    if wal_path.exists() {
                        if let Err(rm_err) = fs::remove_file(&wal_path) {
                            log::warn!("Failed to remove WAL file: {}", rm_err);
                        }
                    }
                    if shm_path.exists() {
                        if let Err(rm_err) = fs::remove_file(&shm_path) {
                            log::warn!("Failed to remove SHM file: {}", rm_err);
                        }
                    }

                    Self::new(tauri_db_path, backend_db_path).await
                } else {
                    log::error!("Database connection failed: {}", e);
                    Err(e)
                }
            }
        }
    }

    // NOTE: So for the first time users they needs to start the application
    // after they can just delete the existing .sqlite file and then copy the existing .db file to
    // the current app dir, So the system detects legacy db and copy it and starts with that data
    // (Newly created .sqlite with the copied content from .db)
    pub async fn new_from_app_handle(app_handle: &tauri::AppHandle) -> Result<Self> {
        let app_data_dir = app_handle
            .path()
            .app_data_dir()
            .map_err(|e| sqlx::Error::Io(std::io::Error::new(std::io::ErrorKind::NotFound, format!("failed to get app data dir: {}", e))))?;
        if !app_data_dir.exists() {
            fs::create_dir_all(&app_data_dir).map_err(sqlx::Error::Io)?;
        }

        let tauri_db_path = app_data_dir
            .join("meeting_minutes.sqlite")
            .to_string_lossy()
            .to_string();
        let backend_db_path = app_data_dir
            .join("meeting_minutes.db")
            .to_string_lossy()
            .to_string();

        Self::open_with_wal_recovery(&tauri_db_path, &backend_db_path).await
    }

    /// Check if this is the first launch (sqlite database doesn't exist yet)
    pub async fn is_first_launch(app_handle: &tauri::AppHandle) -> Result<bool> {
        let app_data_dir = app_handle
            .path()
            .app_data_dir()
            .map_err(|e| sqlx::Error::Io(std::io::Error::new(std::io::ErrorKind::NotFound, format!("failed to get app data dir: {}", e))))?;

        let tauri_db_path = app_data_dir.join("meeting_minutes.sqlite");

        Ok(!tauri_db_path.exists())
    }

    /// Import a legacy database from the specified path and initialize
    pub async fn import_legacy_database(
        app_handle: &tauri::AppHandle,
        legacy_db_path: &str,
    ) -> Result<Self> {
        let app_data_dir = app_handle
            .path()
            .app_data_dir()
            .map_err(|e| sqlx::Error::Io(std::io::Error::new(std::io::ErrorKind::NotFound, format!("failed to get app data dir: {}", e))))?;

        if !app_data_dir.exists() {
            fs::create_dir_all(&app_data_dir).map_err(|e| sqlx::Error::Io(e))?;
        }

        // Copy legacy database to app data directory as meeting_minutes.db
        let target_legacy_path = app_data_dir.join("meeting_minutes.db");
        log::info!(
            "Copying legacy database from {} to {}",
            legacy_db_path,
            target_legacy_path.display()
        );

        fs::copy(legacy_db_path, &target_legacy_path).map_err(|e| sqlx::Error::Io(e))?;

        // Now use the standard initialization which will detect and migrate the legacy db
        Self::new_from_app_handle(app_handle).await
    }

    pub fn pool(&self) -> &SqlitePool {
        &self.pool
    }

    pub async fn with_transaction<T, F, Fut>(&self, f: F) -> Result<T>
    where
        F: FnOnce(&mut Transaction<'_, Sqlite>) -> Fut,
        Fut: std::future::Future<Output = Result<T>>,
    {
        let mut tx = self.pool.begin().await?;
        let result = f(&mut tx).await;

        match result {
            Ok(val) => {
                tx.commit().await?;
                Ok(val)
            }
            Err(err) => {
                tx.rollback().await?;
                Err(err)
            }
        }
    }

    /// Cleanup database connection and checkpoint WAL
    /// This should be called on application shutdown to ensure:
    /// - All WAL changes are written to the main database file
    /// - The .wal and .shm files are deleted
    /// - Connection pool is gracefully closed
    pub async fn cleanup(&self) -> Result<()> {
        log::info!("Starting database cleanup...");

        // Force checkpoint of WAL to main database file and remove WAL file
        // TRUNCATE mode: checkpoints all pages AND deletes the WAL file
        match sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)")
            .execute(&self.pool)
            .await
        {
            Ok(_) => log::info!("WAL checkpoint completed successfully"),
            Err(e) => log::warn!("WAL checkpoint failed (non-fatal): {}", e),
        }

        // Close the connection pool gracefully
        self.pool.close().await;
        log::info!("Database connection pool closed");

        Ok(())
    }
}
