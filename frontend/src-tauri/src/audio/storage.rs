// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use log::{debug, info};
use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use sqlx::sqlite::SqliteConnectOptions;
use sqlx::{Connection, Row, SqliteConnection};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime};
use tauri::{AppHandle, Manager, Runtime};
use tokio::sync::RwLock;

/// Expands a leading tilde `~` or `~/` to the user's home directory.
pub fn expand_tilde(path: &Path) -> PathBuf {
    let path_str = path.to_string_lossy();
    if path_str == "~" {
        return dirs::home_dir().unwrap_or_else(|| PathBuf::from("~"));
    }
    if path_str.starts_with("~/") || path_str.starts_with("~\\") {
        if let Some(home) = dirs::home_dir() {
            return home.join(&path_str[2..]);
        }
    }
    path.to_path_buf()
}

/// Format bytes into human-readable representation.
pub fn format_bytes(bytes: u64) -> String {
    const KB: u64 = 1024;
    const MB: u64 = KB * 1024;
    const GB: u64 = MB * 1024;

    if bytes >= GB {
        format!("{:.1} GB", bytes as f64 / GB as f64)
    } else if bytes >= MB {
        format!("{:.1} MB", bytes as f64 / MB as f64)
    } else if bytes >= KB {
        format!("{:.1} KB", bytes as f64 / KB as f64)
    } else {
        format!("{} B", bytes)
    }
}

pub const AUDIO_EXTENSIONS: &[&str] = &[
    "mp3", "wav", "m4a", "aac", "flac", "ogg", "opus", "mp4", "mov", "mkv", "webm", "caf",
];

pub const MODEL_EXTENSIONS: &[&str] = &[
    "bin", "onnx", "gguf", "pt", "safetensors", "json", "model",
];

pub const PARAKEET_REQUIRED_FILES: &[&str] = &[
    "encoder-model.int8.onnx",
    "decoder_joint-model.int8.onnx",
    "nemo128.onnx",
    "vocab.txt",
];

// Single path resolvers per category
pub async fn audio_dir<R: Runtime>(app: &AppHandle<R>) -> PathBuf {
    match super::recording_preferences::load_recording_preferences(app).await {
        Ok(p) => expand_tilde(&p.save_folder),
        Err(_) => expand_tilde(&super::recording_preferences::get_default_recordings_folder()),
    }
}

pub fn models_dir<R: Runtime>(app: &AppHandle<R>) -> PathBuf {
    app.path()
        .app_data_dir()
        .unwrap_or_else(|_| PathBuf::from("."))
        .join("models")
}

pub fn database_path<R: Runtime>(app: &AppHandle<R>) -> PathBuf {
    app.path()
        .app_data_dir()
        .unwrap_or_else(|_| PathBuf::from("."))
        .join("meeting_minutes.sqlite")
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageScanResult {
    pub file_count: usize,
    pub folder_count: usize,
    pub total_bytes: u64,
    pub total_formatted: String,
    pub sample_names: Vec<String>,
    pub last_modified: Option<String>,
    pub last_modified_timestamp: Option<u64>,
    pub scanned_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct InstalledModelInfo {
    pub id: String,
    pub name: String,
    pub family: String, // "parakeet" | "whisper" | "summary"
    pub files: usize,
    pub bytes: u64,
    pub bytes_formatted: String,
    pub verified: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PartialModelInfo {
    pub name: String,
    pub bytes: u64,
    pub bytes_formatted: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct OtherFileInfo {
    pub name: String,
    pub bytes: u64,
    pub bytes_formatted: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelsScanResult {
    pub path: String,
    pub exists: bool,
    pub installed_count: usize,
    pub installed: Vec<InstalledModelInfo>,
    pub partial: Vec<PartialModelInfo>,
    pub other_files: Vec<OtherFileInfo>,
    pub total_bytes: u64,
    pub total_formatted: String,
    pub last_modified: Option<String>,
    pub issues: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseScanResult {
    pub path: String,
    pub exists: bool,
    pub kind: String, // "sqlite"
    pub file_count: usize,
    pub total_bytes: u64,
    pub total_formatted: String,
    pub last_modified: Option<String>,
    pub healthy: bool,
    pub integrity: String, // "ok" or error string
    pub meeting_count: Option<usize>,
    pub schema_version: Option<String>,
    pub last_backup: Option<String>,
    pub issues: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageStatsResponse {
    pub audio_files_count: usize,
    pub audio_folders_count: usize,
    pub audio_storage_bytes: u64,
    pub audio_storage_formatted: String,
    pub audio_last_modified: Option<String>,
    pub audio_sample_names: Vec<String>,
    pub real_uploads_path: String,

    pub models_count: usize,
    pub models_storage_bytes: u64,
    pub models_storage_formatted: String,
    pub real_models_path: String,
    pub models_details: Option<ModelsScanResult>,

    pub db_size_bytes: u64,
    pub db_size_formatted: String,
    pub real_data_path: String,
    pub database_details: Option<DatabaseScanResult>,
}

/// 30-second TTL cache for storage statistics
static STORAGE_CACHE: Lazy<RwLock<Option<(Instant, StorageStatsResponse)>>> =
    Lazy::new(|| RwLock::new(None));

pub async fn invalidate_storage_cache() {
    let mut cache = STORAGE_CACHE.write().await;
    *cache = None;
}

/// Recursively scans a directory up to max_depth (default 5).
/// Never follows symlinks.
pub fn storage_scan(
    dir: &Path,
    filter_exts: Option<&[&str]>,
    max_depth: usize,
) -> StorageScanResult {
    let mut file_count = 0usize;
    let mut folder_count = 0usize;
    let mut total_bytes = 0u64;
    let mut sample_names = Vec::new();
    let mut max_modified: Option<SystemTime> = None;

    let expanded = expand_tilde(dir);
    if expanded.exists() && expanded.is_dir() {
        scan_recursive(
            &expanded,
            filter_exts,
            0,
            max_depth,
            &mut file_count,
            &mut folder_count,
            &mut total_bytes,
            &mut sample_names,
            &mut max_modified,
        );
    }

    let (last_modified_str, last_modified_ts) = match max_modified {
        Some(time) => {
            let ts = time
                .duration_since(SystemTime::UNIX_EPOCH)
                .map(|d| d.as_secs())
                .unwrap_or(0);
            let formatted = chrono::DateTime::<chrono::Utc>::from(time)
                .format("%Y-%m-%d %H:%M UTC")
                .to_string();
            (Some(formatted), Some(ts))
        }
        None => (None, None),
    };

    StorageScanResult {
        file_count,
        folder_count,
        total_bytes,
        total_formatted: format_bytes(total_bytes),
        sample_names,
        last_modified: last_modified_str,
        last_modified_timestamp: last_modified_ts,
        scanned_path: expanded.to_string_lossy().to_string(),
    }
}

fn scan_recursive(
    current: &Path,
    filter_exts: Option<&[&str]>,
    current_depth: usize,
    max_depth: usize,
    file_count: &mut usize,
    folder_count: &mut usize,
    total_bytes: &mut u64,
    sample_names: &mut Vec<String>,
    max_modified: &mut Option<SystemTime>,
) {
    if current_depth > max_depth {
        return;
    }

    let read_res = match fs::read_dir(current) {
        Ok(entries) => entries,
        Err(e) => {
            debug!("Unable to read dir {:?}: {}", current, e);
            return;
        }
    };

    for entry in read_res.flatten() {
        let path = entry.path();
        let symlink_meta = match fs::symlink_metadata(&path) {
            Ok(m) => m,
            Err(_) => continue,
        };

        // Strict security: NEVER follow symlinks
        if symlink_meta.file_type().is_symlink() {
            continue;
        }

        if symlink_meta.is_dir() {
            *folder_count += 1;
            scan_recursive(
                &path,
                filter_exts,
                current_depth + 1,
                max_depth,
                file_count,
                folder_count,
                total_bytes,
                sample_names,
                max_modified,
            );
        } else if symlink_meta.is_file() {
            let extension_match = match filter_exts {
                Some(exts) => {
                    let ext = path
                        .extension()
                        .and_then(|e| e.to_str())
                        .map(|s| s.to_lowercase())
                        .unwrap_or_default();
                    exts.iter().any(|allowed| allowed.eq_ignore_ascii_case(&ext))
                }
                None => true,
            };

            if extension_match {
                *file_count += 1;
                let size = symlink_meta.len();
                *total_bytes += size;

                if let Ok(mod_time) = symlink_meta.modified() {
                    match max_modified {
                        Some(ref mut prev) => {
                            if mod_time > *prev {
                                *prev = mod_time;
                            }
                        }
                        None => *max_modified = Some(mod_time),
                    }
                }

                if sample_names.len() < 3 {
                    if let Some(file_name) = path.file_name().and_then(|n| n.to_str()) {
                        sample_names.push(file_name.to_string());
                    }
                }
            }
        }
    }
}

/// Helper to check if a directory contains Parakeet artifacts
fn inspect_parakeet_folder(dir: &Path) -> Option<(bool, u64, usize, Vec<String>)> {
    let mut found_count = 0usize;
    let mut total_bytes = 0u64;
    let mut missing_or_empty = Vec::new();

    for &req in PARAKEET_REQUIRED_FILES {
        let file_path = dir.join(req);
        if let Ok(meta) = fs::metadata(&file_path) {
            if meta.is_file() {
                found_count += 1;
                total_bytes += meta.len();
                if meta.len() == 0 {
                    missing_or_empty.push(format!("{} (empty)", req));
                }
            } else {
                missing_or_empty.push(req.to_string());
            }
        } else {
            missing_or_empty.push(req.to_string());
        }
    }

    if found_count > 0 {
        let is_complete = missing_or_empty.is_empty();
        Some((is_complete, total_bytes, found_count, missing_or_empty))
    } else {
        None
    }
}

/// Recursively scans models directory up to depth 5.
/// Discovers and validates Parakeet, Whisper, Summary models, partial downloads, and other files.
pub fn storage_scan_models(models_dir: &Path) -> ModelsScanResult {
    let expanded = expand_tilde(models_dir);
    if !expanded.exists() {
        return ModelsScanResult {
            path: expanded.to_string_lossy().to_string(),
            exists: false,
            installed_count: 0,
            installed: Vec::new(),
            partial: Vec::new(),
            other_files: Vec::new(),
            total_bytes: 0,
            total_formatted: "0 B".to_string(),
            last_modified: None,
            issues: vec!["Path not found".to_string()],
        };
    }

    let mut installed = Vec::new();
    let mut partial = Vec::new();
    let mut other_files = Vec::new();
    let mut issues = Vec::new();
    let mut total_bytes = 0u64;
    let mut max_modified: Option<SystemTime> = None;

    scan_models_recursive(
        &expanded,
        0,
        5,
        &mut installed,
        &mut partial,
        &mut other_files,
        &mut issues,
        &mut total_bytes,
        &mut max_modified,
    );

    // Sort installed models by name for deterministic UI
    installed.sort_by(|a, b| a.name.cmp(&b.name));
    partial.sort_by(|a, b| a.name.cmp(&b.name));

    let last_modified_str = max_modified.map(|time| {
        chrono::DateTime::<chrono::Utc>::from(time)
            .format("%Y-%m-%d %H:%M UTC")
            .to_string()
    });

    ModelsScanResult {
        path: expanded.to_string_lossy().to_string(),
        exists: true,
        installed_count: installed.len(),
        installed,
        partial,
        other_files,
        total_bytes,
        total_formatted: format_bytes(total_bytes),
        last_modified: last_modified_str,
        issues,
    }
}

fn scan_models_recursive(
    current: &Path,
    current_depth: usize,
    max_depth: usize,
    installed: &mut Vec<InstalledModelInfo>,
    partial: &mut Vec<PartialModelInfo>,
    other_files: &mut Vec<OtherFileInfo>,
    issues: &mut Vec<String>,
    total_bytes: &mut u64,
    max_modified: &mut Option<SystemTime>,
) {
    if current_depth > max_depth {
        return;
    }

    let read_res = match fs::read_dir(current) {
        Ok(entries) => entries,
        Err(e) => {
            debug!("Unable to read dir {:?}: {}", current, e);
            if current_depth == 0 {
                issues.push(format!("Cannot read directory: {}", e));
            }
            return;
        }
    };

    for entry in read_res.flatten() {
        let path = entry.path();
        let symlink_meta = match fs::symlink_metadata(&path) {
            Ok(m) => m,
            Err(_) => continue,
        };

        // Strict security: NEVER follow symlinks
        if symlink_meta.file_type().is_symlink() {
            continue;
        }

        if let Ok(mod_time) = symlink_meta.modified() {
            match max_modified {
                Some(ref mut prev) => {
                    if mod_time > *prev {
                        *prev = mod_time;
                    }
                }
                None => *max_modified = Some(mod_time),
            }
        }

        if symlink_meta.is_dir() {
            let dir_name = path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or_default();

            // Check if this directory is a Parakeet model folder
            if let Some((is_complete, bytes, _, missing)) = inspect_parakeet_folder(&path) {
                *total_bytes += bytes;
                if is_complete {
                    let friendly_name = if dir_name.contains("v3") {
                        "Parakeet TDT 0.6B v3".to_string()
                    } else if dir_name.contains("v2") {
                        "Parakeet TDT 0.6B v2".to_string()
                    } else {
                        format!("Parakeet ({})", dir_name)
                    };

                    installed.push(InstalledModelInfo {
                        id: dir_name.to_string(),
                        name: friendly_name,
                        family: "parakeet".to_string(),
                        files: 4,
                        bytes,
                        bytes_formatted: format_bytes(bytes),
                        verified: true,
                    });
                } else {
                    issues.push(format!(
                        "Model file damaged: {} (missing/empty: {})",
                        dir_name,
                        missing.join(", ")
                    ));
                    partial.push(PartialModelInfo {
                        name: format!("{} (damaged/incomplete)", dir_name),
                        bytes,
                        bytes_formatted: format_bytes(bytes),
                    });
                }
                // Do not recurse into processed model folder
                continue;
            }

            // Normal subdirectory, recurse
            scan_models_recursive(
                &path,
                current_depth + 1,
                max_depth,
                installed,
                partial,
                other_files,
                issues,
                total_bytes,
                max_modified,
            );
        } else if symlink_meta.is_file() {
            let size = symlink_meta.len();
            *total_bytes += size;

            let file_name = path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or_default();

            // 1. Incomplete / partial download extensions
            if file_name.ends_with(".part")
                || file_name.ends_with(".tmp")
                || file_name.ends_with(".download")
            {
                partial.push(PartialModelInfo {
                    name: file_name.to_string(),
                    bytes: size,
                    bytes_formatted: format_bytes(size),
                });
                continue;
            }

            // 2. Whisper model files (ggml-*.bin)
            if file_name.starts_with("ggml-") && file_name.ends_with(".bin") {
                if size == 0 {
                    partial.push(PartialModelInfo {
                        name: file_name.to_string(),
                        bytes: 0,
                        bytes_formatted: "0 B".to_string(),
                    });
                } else {
                    let stem = file_name.trim_end_matches(".bin");
                    let friendly_name = if stem == "ggml-base" {
                        "Whisper Base".to_string()
                    } else if stem == "ggml-tiny" {
                        "Whisper Tiny".to_string()
                    } else if stem == "ggml-small" {
                        "Whisper Small".to_string()
                    } else if stem == "ggml-medium" {
                        "Whisper Medium".to_string()
                    } else if stem.contains("large-v3-turbo") {
                        "Whisper Large v3 Turbo".to_string()
                    } else if stem.contains("large-v3") {
                        "Whisper Large v3".to_string()
                    } else {
                        format!("Whisper ({})", file_name)
                    };

                    installed.push(InstalledModelInfo {
                        id: stem.to_string(),
                        name: friendly_name,
                        family: "whisper".to_string(),
                        files: 1,
                        bytes: size,
                        bytes_formatted: format_bytes(size),
                        verified: true,
                    });
                }
                continue;
            }

            // 3. Summary GGUF model files (*.gguf)
            if file_name.ends_with(".gguf") {
                if size == 0 {
                    partial.push(PartialModelInfo {
                        name: file_name.to_string(),
                        bytes: 0,
                        bytes_formatted: "0 B".to_string(),
                    });
                } else {
                    let stem = file_name.trim_end_matches(".gguf");
                    let friendly_name = if stem.contains("Qwen3.5-4B") {
                        "Qwen 3.5 4B (Summary)".to_string()
                    } else if stem.contains("Qwen3.5-2B") {
                        "Qwen 3.5 2B (Summary)".to_string()
                    } else if stem.contains("gemma-3-1b") {
                        "Gemma 3 1B (Summary)".to_string()
                    } else {
                        format!("Local LLM ({})", file_name)
                    };

                    installed.push(InstalledModelInfo {
                        id: stem.to_string(),
                        name: friendly_name,
                        family: "summary".to_string(),
                        files: 1,
                        bytes: size,
                        bytes_formatted: format_bytes(size),
                        verified: true,
                    });
                }
                continue;
            }

            // 4. Standalone zero-byte file
            if size == 0 {
                partial.push(PartialModelInfo {
                    name: file_name.to_string(),
                    bytes: 0,
                    bytes_formatted: "0 B".to_string(),
                });
                continue;
            }

            // 5. Other files (.DS_Store, unrecognized artifacts)
            other_files.push(OtherFileInfo {
                name: file_name.to_string(),
                bytes: size,
                bytes_formatted: format_bytes(size),
            });
        }
    }
}

/// Scans and verifies the SQLite database.
/// Measures combined size of main .sqlite + -wal + -shm.
/// Runs PRAGMA quick_check read-only, checks row counts and migrations.
pub async fn storage_scan_database(db_path: &Path) -> DatabaseScanResult {
    let expanded = expand_tilde(db_path);
    let path_str = expanded.to_string_lossy().to_string();

    let wal_path = PathBuf::from(format!("{}-wal", expanded.display()));
    let shm_path = PathBuf::from(format!("{}-shm", expanded.display()));

    let mut total_bytes = 0u64;
    let mut file_count = 0usize;
    let mut max_modified: Option<SystemTime> = None;

    if expanded.exists() {
        if let Ok(meta) = fs::metadata(&expanded) {
            total_bytes += meta.len();
            file_count += 1;
            if let Ok(mod_time) = meta.modified() {
                max_modified = Some(mod_time);
            }
        }
    }

    if wal_path.exists() {
        if let Ok(meta) = fs::metadata(&wal_path) {
            total_bytes += meta.len();
            file_count += 1;
            if let Ok(mod_time) = meta.modified() {
                match max_modified {
                    Some(prev) if mod_time > prev => max_modified = Some(mod_time),
                    None => max_modified = Some(mod_time),
                    _ => {}
                }
            }
        }
    }

    if shm_path.exists() {
        if let Ok(meta) = fs::metadata(&shm_path) {
            total_bytes += meta.len();
            file_count += 1;
            if let Ok(mod_time) = meta.modified() {
                match max_modified {
                    Some(prev) if mod_time > prev => max_modified = Some(mod_time),
                    None => max_modified = Some(mod_time),
                    _ => {}
                }
            }
        }
    }

    let last_modified_str = max_modified.map(|time| {
        chrono::DateTime::<chrono::Utc>::from(time)
            .format("%Y-%m-%d %H:%M UTC")
            .to_string()
    });

    if !expanded.exists() {
        return DatabaseScanResult {
            path: path_str,
            exists: false,
            kind: "sqlite".to_string(),
            file_count: 0,
            total_bytes: 0,
            total_formatted: "0 B".to_string(),
            last_modified: None,
            healthy: false,
            integrity: "Database missing".to_string(),
            meeting_count: None,
            schema_version: None,
            last_backup: None,
            issues: vec!["Database missing".to_string()],
        };
    }

    // Check if empty file (0 bytes)
    if fs::metadata(&expanded).map(|m| m.len()).unwrap_or(0) == 0 {
        return DatabaseScanResult {
            path: path_str,
            exists: true,
            kind: "sqlite".to_string(),
            file_count,
            total_bytes,
            total_formatted: format_bytes(total_bytes),
            last_modified: last_modified_str,
            healthy: false,
            integrity: "Database file is empty".to_string(),
            meeting_count: None,
            schema_version: None,
            last_backup: None,
            issues: vec!["Database file is empty (0 bytes)".to_string()],
        };
    }

    // Check last backup in parent folder
    let mut last_backup: Option<String> = None;
    if let Some(parent) = expanded.parent() {
        if let Ok(entries) = fs::read_dir(parent) {
            let mut backup_mod: Option<SystemTime> = None;
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().to_string();
                if (name.contains("backup") || name.ends_with(".bak")) && !name.starts_with('.') {
                    if let Ok(meta) = entry.metadata() {
                        if let Ok(mod_time) = meta.modified() {
                            match backup_mod {
                                Some(prev) if mod_time > prev => backup_mod = Some(mod_time),
                                None => backup_mod = Some(mod_time),
                                _ => {}
                            }
                        }
                    }
                }
            }
            if let Some(bt) = backup_mod {
                last_backup = Some(
                    chrono::DateTime::<chrono::Utc>::from(bt)
                        .format("%Y-%m-%d %H:%M UTC")
                        .to_string(),
                );
            }
        }
    }

    // Read-only SQLite verification with 2s busy timeout
    let inspect_result = tokio::time::timeout(Duration::from_secs(2), async {
        let opts = SqliteConnectOptions::new()
            .filename(&expanded)
            .read_only(true)
            .busy_timeout(Duration::from_secs(2));

        let mut conn = SqliteConnection::connect_with(&opts).await?;

        // 1. PRAGMA quick_check
        let check_row = sqlx::query("PRAGMA quick_check;").fetch_one(&mut conn).await?;
        let check_val: String = check_row.try_get(0).unwrap_or_else(|_| "unknown".to_string());

        // 2. Count meetings
        let meeting_count: Option<usize> = match sqlx::query("SELECT count(*) FROM meetings;").fetch_one(&mut conn).await {
            Ok(row) => row.try_get::<i64, _>(0).ok().map(|c| c as usize),
            Err(_) => None,
        };

        // 3. Schema version from _sqlx_migrations
        let schema_version: Option<String> = match sqlx::query("SELECT version FROM _sqlx_migrations WHERE success = 1 ORDER BY version DESC LIMIT 1;").fetch_one(&mut conn).await {
            Ok(row) => row.try_get::<i64, _>(0).ok().map(|v| v.to_string()),
            Err(_) => None,
        };

        // 4. Check for failed migrations
        let failed_migrations_count: usize = match sqlx::query("SELECT count(*) FROM _sqlx_migrations WHERE success = 0;").fetch_one(&mut conn).await {
            Ok(row) => row.try_get::<i64, _>(0).ok().unwrap_or(0) as usize,
            Err(_) => 0,
        };

        Ok::<_, sqlx::Error>((check_val, meeting_count, schema_version, failed_migrations_count))
    }).await;

    let mut issues = Vec::new();

    match inspect_result {
        Ok(Ok((check_val, meeting_count, schema_version, failed_migrations))) => {
            let healthy = check_val == "ok";
            let integrity = if healthy {
                "ok".to_string()
            } else {
                let err_msg = format!("Quick check failed: {}", check_val);
                issues.push(err_msg.clone());
                err_msg
            };

            if failed_migrations > 0 {
                issues.push(format!("Schema has {} failed migration(s)", failed_migrations));
            }

            DatabaseScanResult {
                path: path_str,
                exists: true,
                kind: "sqlite".to_string(),
                file_count,
                total_bytes,
                total_formatted: format_bytes(total_bytes),
                last_modified: last_modified_str,
                healthy,
                integrity,
                meeting_count,
                schema_version,
                last_backup,
                issues,
            }
        }
        Ok(Err(sqlx_err)) => {
            let err_str = sqlx_err.to_string();
            let is_busy = err_str.contains("busy") || err_str.contains("locked");
            let is_perm = err_str.contains("permission") || err_str.contains("Permission");

            let integrity = if is_busy {
                issues.push("Database is busy".to_string());
                "Database is busy, try again".to_string()
            } else if is_perm {
                issues.push("Cannot read: permission denied".to_string());
                "Cannot read: permission denied".to_string()
            } else {
                let msg = format!("Integrity check failed: {}", err_str);
                issues.push(msg.clone());
                msg
            };

            DatabaseScanResult {
                path: path_str,
                exists: true,
                kind: "sqlite".to_string(),
                file_count,
                total_bytes,
                total_formatted: format_bytes(total_bytes),
                last_modified: last_modified_str,
                healthy: false,
                integrity,
                meeting_count: None,
                schema_version: None,
                last_backup,
                issues,
            }
        }
        Err(_timeout_err) => {
            issues.push("Database is busy (operation timed out)".to_string());
            DatabaseScanResult {
                path: path_str,
                exists: true,
                kind: "sqlite".to_string(),
                file_count,
                total_bytes,
                total_formatted: format_bytes(total_bytes),
                last_modified: last_modified_str,
                healthy: false,
                integrity: "Database is busy, try again".to_string(),
                meeting_count: None,
                schema_version: None,
                last_backup,
                issues,
            }
        }
    }
}

/// Scans a specific storage directory with an optional category filter ("audio", "models", or all).
#[tauri::command]
pub async fn api_scan_storage(
    path: String,
    category: Option<String>,
) -> Result<StorageScanResult, String> {
    let p = PathBuf::from(&path);
    let filter = match category.as_deref() {
        Some("audio") => Some(AUDIO_EXTENSIONS),
        Some("models") => Some(MODEL_EXTENSIONS),
        _ => None,
    };

    tokio::task::spawn_blocking(move || storage_scan(&p, filter, 5))
        .await
        .map_err(|e| format!("Storage scan task failed: {}", e))
}

/// Explicit command to invalidate cached storage stats.
#[tauri::command]
pub async fn api_invalidate_storage_cache() -> Result<(), String> {
    invalidate_storage_cache().await;
    Ok(())
}

/// Collects complete disk storage stats across recordings, models, and sqlite database.
/// Cached with a 30-second TTL unless force=true is passed.
#[tauri::command]
pub async fn api_get_storage_stats<R: Runtime>(
    app: AppHandle<R>,
    force: Option<bool>,
) -> Result<StorageStatsResponse, String> {
    let force_refresh = force.unwrap_or(false);

    // 1. Check TTL cache if not forcing refresh
    if !force_refresh {
        let cache = STORAGE_CACHE.read().await;
        if let Some((instant, ref stats)) = *cache {
            if instant.elapsed() < Duration::from_secs(30) {
                return Ok(stats.clone());
            }
        }
    }

    // 2. Resolve paths via single source of truth functions
    let recordings_path = audio_dir(&app).await;
    let models_path = models_dir(&app);
    let db_path = database_path(&app);

    // 3. Perform file system inspection
    let audio_scan = {
        let rec_path = recordings_path.clone();
        tokio::task::spawn_blocking(move || storage_scan(&rec_path, Some(AUDIO_EXTENSIONS), 5))
            .await
            .map_err(|e| format!("Failed to scan audio: {}", e))?
    };

    let models_details = {
        let m_path = models_path.clone();
        tokio::task::spawn_blocking(move || storage_scan_models(&m_path))
            .await
            .map_err(|e| format!("Failed to scan models: {}", e))?
    };

    let database_details = storage_scan_database(&db_path).await;

    let response = StorageStatsResponse {
        audio_files_count: audio_scan.file_count,
        audio_folders_count: audio_scan.folder_count,
        audio_storage_bytes: audio_scan.total_bytes,
        audio_storage_formatted: audio_scan.total_formatted,
        audio_last_modified: audio_scan.last_modified,
        audio_sample_names: audio_scan.sample_names,
        real_uploads_path: audio_scan.scanned_path,

        models_count: models_details.installed_count,
        models_storage_bytes: models_details.total_bytes,
        models_storage_formatted: models_details.total_formatted.clone(),
        real_models_path: models_details.path.clone(),
        models_details: Some(models_details),

        db_size_bytes: database_details.total_bytes,
        db_size_formatted: database_details.total_formatted.clone(),
        real_data_path: database_details.path.clone(),
        database_details: Some(database_details),
    };

    // Update cache
    let mut cache = STORAGE_CACHE.write().await;
    *cache = Some((Instant::now(), response.clone()));

    Ok(response)
}

pub fn validate_mailto_url(url: &str) -> Result<String, String> {
    let trimmed = url.trim();
    if trimmed.is_empty() || trimmed.chars().any(|c| c.is_control()) {
        return Err("Invalid mailto URI: control characters are not permitted".to_string());
    }
    if !trimmed.starts_with("mailto:") {
        return Err("Invalid mailto URI: scheme must be mailto:".to_string());
    }
    let parsed = url::Url::parse(trimmed).map_err(|_| "Invalid mailto URI format".to_string())?;
    if parsed.scheme() != "mailto" {
        return Err("Invalid mailto URI: scheme must be mailto:".to_string());
    }
    Ok(parsed.to_string())
}

/// Safely opens a mail client via standard mailto URI.
/// Validates scheme and control characters to prevent URI/header injection.
#[tauri::command]
pub async fn open_mailto(url: String) -> Result<(), String> {
    let validated = validate_mailto_url(&url)?;
    let trimmed = validated.as_str();

    info!("Opening mailto via native desktop handler");

    #[cfg(target_os = "macos")]
    {
        let status = std::process::Command::new("open")
            .arg(trimmed)
            .status()
            .map_err(|e| format!("Failed to launch mail app: {}", e))?;
        if !status.success() {
            return Err(format!("System open command exited with status: {}", status));
        }
    }

    #[cfg(target_os = "windows")]
    {
        open::that(trimmed).map_err(|e| format!("Failed to open mail client: {}", e))?;
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let status = std::process::Command::new("xdg-open")
            .arg(trimmed)
            .status()
            .map_err(|e| format!("Failed to launch mail app: {}", e))?;
        if !status.success() {
            return Err(format!("xdg-open command exited with status: {}", status));
        }
    }

    Ok(())
}

/// Validates scheme (strictly HTTPS) and hostname against an allowlist of supported webmail domains.
pub fn validate_webmail_url(url: &str) -> Result<(), String> {
    let trimmed = url.trim();
    let parsed = url::Url::parse(trimmed).map_err(|e| format!("Invalid URL: {}", e))?;

    if parsed.scheme() != "https" {
        return Err("Invalid URL: only HTTPS scheme is permitted".to_string());
    }

    let host = parsed.host_str().ok_or_else(|| "Invalid URL: missing host".to_string())?;
    const ALLOWED_HOSTS: &[&str] = &[
        "mail.google.com",
        "outlook.office.com",
        "outlook.live.com",
    ];

    if !ALLOWED_HOSTS.contains(&host) {
        return Err(format!("Invalid URL: host '{}' is not in the allowed webmail list", host));
    }

    Ok(())
}

/// Safely opens an external webmail compose URL in the default system browser.
/// Validates scheme (strictly HTTPS) and hostname against an allowlist of supported webmail domains.
#[tauri::command]
pub async fn open_url(url: String) -> Result<(), String> {
    validate_webmail_url(&url)?;
    let trimmed = url.trim();

    info!("Opening webmail compose URL in default browser");

    #[cfg(target_os = "macos")]
    {
        let status = std::process::Command::new("open")
            .arg(trimmed)
            .status()
            .map_err(|e| format!("Failed to open system browser: {}", e))?;
        if !status.success() {
            return Err(format!("System open command exited with status: {}", status));
        }
    }

    #[cfg(target_os = "windows")]
    {
        open::that(trimmed).map_err(|e| format!("Failed to open system browser: {}", e))?;
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let status = std::process::Command::new("xdg-open")
            .arg(trimmed)
            .status()
            .map_err(|e| format!("Failed to open system browser: {}", e))?;
        if !status.success() {
            return Err(format!("xdg-open command exited with status: {}", status));
        }
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri_plugin_store::StoreExt;
    use tempfile::tempdir;

    static STORAGE_STATS_TEST_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

    #[test]
    fn test_format_bytes() {
        assert_eq!(format_bytes(0), "0 B");
        assert_eq!(format_bytes(512), "512 B");
        assert_eq!(format_bytes(1024), "1.0 KB");
        assert_eq!(format_bytes(1024 * 1024), "1.0 MB");
        assert_eq!(format_bytes(1024 * 1024 * 1024), "1.0 GB");
    }

    #[test]
    fn test_expand_tilde() {
        let tilde_path = Path::new("~/Recordings/meeting.wav");
        let expanded = expand_tilde(tilde_path);
        assert!(!expanded.to_string_lossy().starts_with('~'));
        assert!(expanded.to_string_lossy().contains("Recordings/meeting.wav"));

        let normal = Path::new("/var/log/minomeet.log");
        assert_eq!(expand_tilde(normal), normal.to_path_buf());
    }

    #[test]
    fn test_storage_scan_recursion_and_extensions() {
        let temp = tempdir().expect("create temp dir");
        let base = temp.path();

        let sub1 = base.join("sub1");
        fs::create_dir_all(&sub1).unwrap();
        fs::write(sub1.join("audio.mp3"), vec![0u8; 10]).unwrap();
        fs::write(sub1.join("notes.txt"), vec![0u8; 20]).unwrap();

        let deep = base.join("sub2").join("deep");
        fs::create_dir_all(&deep).unwrap();
        fs::write(deep.join("voice.wav"), vec![0u8; 30]).unwrap();
        fs::write(deep.join("unrelated.dat"), vec![0u8; 50]).unwrap();

        fs::write(base.join("root.m4a"), vec![0u8; 15]).unwrap();

        let scan = storage_scan(base, Some(AUDIO_EXTENSIONS), 5);
        assert_eq!(scan.file_count, 3);
        assert_eq!(scan.folder_count, 3);
        assert_eq!(scan.total_bytes, 55);
        assert_eq!(scan.sample_names.len(), 3);
    }

    #[test]
    fn test_storage_scan_depth_cap() {
        let temp = tempdir().expect("create temp dir");
        let mut curr = temp.path().to_path_buf();
        for i in 0..7 {
            curr = curr.join(format!("level_{}", i));
            fs::create_dir_all(&curr).unwrap();
        }
        fs::write(curr.join("deep.mp3"), b"test").unwrap();

        let scan_shallow = storage_scan(temp.path(), Some(AUDIO_EXTENSIONS), 3);
        assert_eq!(scan_shallow.file_count, 0);

        let scan_deep = storage_scan(temp.path(), Some(AUDIO_EXTENSIONS), 8);
        assert_eq!(scan_deep.file_count, 1);
    }

    #[cfg(unix)]
    #[test]
    fn storage_scan_ignores_symlinked_files_and_directories() {
        use std::os::unix::fs::symlink;

        let temp = tempdir().unwrap();
        let root = temp.path().join("scan");
        let outside = temp.path().join("outside");
        fs::create_dir_all(&root).unwrap();
        fs::create_dir_all(&outside).unwrap();
        fs::write(root.join("local.wav"), b"audio").unwrap();
        fs::write(outside.join("external.wav"), b"external audio").unwrap();
        symlink(outside.join("external.wav"), root.join("linked.wav")).unwrap();
        symlink(&outside, root.join("linked-folder")).unwrap();

        let scan = storage_scan(&root, Some(AUDIO_EXTENSIONS), 5);
        assert_eq!(scan.file_count, 1);
        assert_eq!(scan.total_bytes, 5);
        assert_eq!(scan.sample_names, ["local.wav"]);
        assert!(scan.last_modified.is_some());
        assert!(scan.last_modified_timestamp.is_some());
    }

    #[test]
    fn test_storage_scan_models_manifests_and_partials() {
        let temp = tempdir().expect("create temp dir");
        let root = temp.path();

        // 1. Complete Parakeet model in subfolder
        let parakeet_dir = root.join("parakeet").join("parakeet-tdt-0.6b-v3-int8");
        fs::create_dir_all(&parakeet_dir).unwrap();
        fs::write(parakeet_dir.join("encoder-model.int8.onnx"), vec![1u8; 100]).unwrap();
        fs::write(parakeet_dir.join("decoder_joint-model.int8.onnx"), vec![1u8; 50]).unwrap();
        fs::write(parakeet_dir.join("nemo128.onnx"), vec![1u8; 20]).unwrap();
        fs::write(parakeet_dir.join("vocab.txt"), vec![1u8; 10]).unwrap();

        // 2. Whisper model file
        fs::write(root.join("ggml-base.bin"), vec![2u8; 200]).unwrap();

        // 3. Summary model file
        let summary_dir = root.join("summary");
        fs::create_dir_all(&summary_dir).unwrap();
        fs::write(summary_dir.join("Qwen3.5-4B-Q4_K_M.gguf"), vec![3u8; 300]).unwrap();

        // 4. Incomplete download (.part)
        fs::write(root.join("ggml-large.bin.part"), vec![4u8; 40]).unwrap();

        // 5. Zero-byte file
        fs::write(root.join("empty_model.bin"), b"").unwrap();

        // 6. Other file (.DS_Store)
        fs::write(root.join(".DS_Store"), vec![0u8; 15]).unwrap();

        // 7. Nested empty directory
        fs::create_dir_all(root.join("empty_dir").join("nested")).unwrap();

        // Run scan
        let res = storage_scan_models(root);
        assert_eq!(res.exists, true);
        assert_eq!(res.installed_count, 3); // Parakeet + Whisper + Qwen
        assert_eq!(res.installed.len(), 3);
        assert_eq!(res.partial.len(), 2); // .part + empty_model.bin
        assert_eq!(res.other_files.len(), 1); // .DS_Store
        assert_eq!(res.total_bytes, 100 + 50 + 20 + 10 + 200 + 300 + 40 + 0 + 15);
        assert!(res.issues.is_empty());

        let parakeet = res.installed.iter().find(|m| m.family == "parakeet").unwrap();
        assert_eq!(parakeet.files, 4);
        assert_eq!(parakeet.verified, true);

        let whisper = res.installed.iter().find(|m| m.family == "whisper").unwrap();
        assert_eq!(whisper.files, 1);
        assert_eq!(whisper.verified, true);

        let summary = res.installed.iter().find(|m| m.family == "summary").unwrap();
        assert_eq!(summary.files, 1);
        assert_eq!(summary.verified, true);
    }

    #[test]
    fn test_storage_scan_models_damaged_parakeet() {
        let temp = tempdir().expect("create temp dir");
        let root = temp.path();

        // Parakeet missing vocab.txt
        let parakeet_dir = root.join("parakeet-tdt-0.6b-v3-int8");
        fs::create_dir_all(&parakeet_dir).unwrap();
        fs::write(parakeet_dir.join("encoder-model.int8.onnx"), vec![1u8; 100]).unwrap();
        fs::write(parakeet_dir.join("decoder_joint-model.int8.onnx"), vec![1u8; 50]).unwrap();
        fs::write(parakeet_dir.join("nemo128.onnx"), vec![1u8; 20]).unwrap();
        // Missing vocab.txt!

        let res = storage_scan_models(root);
        assert_eq!(res.installed_count, 0); // Not installed!
        assert_eq!(res.partial.len(), 1); // Reported in partial/damaged
        assert!(!res.issues.is_empty());
        assert!(res.issues[0].contains("Model file damaged"));
    }

    #[test]
    fn storage_scan_models_classifies_catalog_names_partials_and_unknown_files() {
        let temp = tempdir().unwrap();
        let root = temp.path();
        for name in [
            "ggml-tiny.bin",
            "ggml-small.bin",
            "ggml-medium.bin",
            "ggml-large-v3-turbo.bin",
            "ggml-large-v3.bin",
            "ggml-custom.bin",
        ] {
            fs::write(root.join(name), b"model").unwrap();
        }
        fs::write(root.join("Qwen3.5-2B-Q4.gguf"), b"summary").unwrap();
        fs::write(root.join("gemma-3-1b.gguf"), b"summary").unwrap();
        fs::write(root.join("other-model.gguf"), b"summary").unwrap();
        fs::write(root.join("empty.gguf"), []).unwrap();
        fs::write(root.join("partial.bin.part"), b"part").unwrap();
        fs::write(root.join("partial.tmp"), b"temp").unwrap();
        fs::write(root.join("partial.download"), b"download").unwrap();
        fs::write(root.join("empty.bin"), []).unwrap();
        fs::write(root.join("readme.txt"), b"notes").unwrap();

        let result = storage_scan_models(root);
        let model_names: Vec<_> = result.installed.iter().map(|model| model.name.as_str()).collect();
        assert!(model_names.contains(&"Whisper Tiny"));
        assert!(model_names.contains(&"Whisper Small"));
        assert!(model_names.contains(&"Whisper Medium"));
        assert!(model_names.contains(&"Whisper Large v3 Turbo"));
        assert!(model_names.contains(&"Whisper Large v3"));
        assert!(model_names.contains(&"Whisper (ggml-custom.bin)"));
        assert!(model_names.contains(&"Qwen 3.5 2B (Summary)"));
        assert!(model_names.contains(&"Gemma 3 1B (Summary)"));
        assert!(model_names.contains(&"Local LLM (other-model.gguf)"));
        assert_eq!(result.installed_count, result.installed.len());
        assert_eq!(result.partial.len(), 5);
        assert_eq!(result.other_files.len(), 1);
        assert_eq!(result.other_files[0].name, "readme.txt");
        assert!(result.total_bytes > 0);
        assert!(result.last_modified.is_some());
    }

    #[test]
    fn storage_scan_models_handles_missing_root_and_empty_required_parakeet_files() {
        let temp = tempdir().unwrap();
        let missing = storage_scan_models(&temp.path().join("missing"));
        assert!(!missing.exists);
        assert_eq!(missing.issues, ["Path not found"]);
        assert!(missing.installed.is_empty());

        let damaged = temp.path().join("parakeet-tdt-0.6b-v2-int8");
        fs::create_dir_all(&damaged).unwrap();
        fs::write(damaged.join("encoder-model.int8.onnx"), []).unwrap();
        fs::write(damaged.join("decoder_joint-model.int8.onnx"), b"decoder").unwrap();
        fs::write(damaged.join("nemo128.onnx"), b"nemo").unwrap();
        fs::write(damaged.join("vocab.txt"), b"vocab").unwrap();

        let result = storage_scan_models(temp.path());
        assert_eq!(result.installed_count, 0);
        assert_eq!(result.partial.len(), 1);
        assert!(result.issues[0].contains("encoder-model.int8.onnx (empty)"));
        assert!(result.partial[0].name.contains("damaged/incomplete"));
        assert!(result.total_bytes > 0);
    }

    #[tokio::test]
    async fn storage_scan_command_filters_audio_and_model_extensions() {
        let temp = tempdir().unwrap();
        fs::write(temp.path().join("meeting.wav"), b"wav").unwrap();
        fs::write(temp.path().join("recording.MP3"), b"mp3").unwrap();
        fs::write(temp.path().join("model.gguf"), b"gguf").unwrap();
        fs::write(temp.path().join("notes.txt"), b"text").unwrap();

        let audio = api_scan_storage(
            temp.path().to_string_lossy().into_owned(),
            Some("audio".to_string()),
        )
        .await
        .unwrap();
        assert_eq!(audio.file_count, 2);
        assert_eq!(audio.total_bytes, 6);

        let models = api_scan_storage(
            temp.path().to_string_lossy().into_owned(),
            Some("models".to_string()),
        )
        .await
        .unwrap();
        assert_eq!(models.file_count, 1);
        assert_eq!(models.sample_names, ["model.gguf"]);

        let all = api_scan_storage(temp.path().to_string_lossy().into_owned(), None)
            .await
            .unwrap();
        assert_eq!(all.file_count, 4);
        assert_eq!(all.total_bytes, 14);
    }

    #[tokio::test]
    async fn storage_stats_cache_returns_snapshot_until_invalidated() {
        let _guard = STORAGE_STATS_TEST_LOCK.lock().await;
        invalidate_storage_cache().await;

        let dir = tempdir().unwrap();
        let app_data = dir.path().join("app-data");
        let recordings = dir.path().join("recordings");
        let models = app_data.join("models");
        fs::create_dir_all(&recordings).unwrap();
        fs::create_dir_all(&models).unwrap();
        fs::write(recordings.join("first.wav"), b"first").unwrap();
        fs::write(models.join("ggml-tiny.bin"), b"tiny model").unwrap();

        let mut context = tauri::test::mock_context(tauri::test::noop_assets());
        context.config_mut().app.app_directories_override = Some(
            tauri::utils::config::AppDirectoriesOverride::Root(app_data.clone()),
        );
        let app = tauri::test::mock_builder()
            .plugin(tauri_plugin_store::Builder::default().build())
            .build(context)
            .unwrap();
        let mut preferences = crate::audio::recording_preferences::RecordingPreferences::default();
        preferences.save_folder = recordings.clone();
        let store = app.store("recording_preferences.json").unwrap();
        store.set("preferences", serde_json::to_value(preferences).unwrap());
        store.save().unwrap();

        let first = api_get_storage_stats(app.handle().clone(), Some(true))
            .await
            .unwrap();
        assert_eq!(first.audio_files_count, 1);
        assert_eq!(first.audio_storage_bytes, 5);
        assert_eq!(first.models_count, 1);
        assert!(first.real_uploads_path.contains("recordings"));
        assert_eq!(first.real_models_path, models.to_string_lossy());
        assert_eq!(first.database_details.as_ref().unwrap().integrity, "Database missing");

        fs::write(recordings.join("second.mp3"), b"second").unwrap();
        let cached = api_get_storage_stats(app.handle().clone(), Some(false))
            .await
            .unwrap();
        assert_eq!(cached.audio_files_count, 1);
        assert_eq!(cached.audio_storage_bytes, 5);

        api_invalidate_storage_cache().await.unwrap();
        let refreshed = api_get_storage_stats(app.handle().clone(), None)
            .await
            .unwrap();
        assert_eq!(refreshed.audio_files_count, 2);
        assert_eq!(refreshed.audio_storage_bytes, 11);
        assert_eq!(refreshed.models_count, 1);
        invalidate_storage_cache().await;
    }

    #[tokio::test]
    async fn test_storage_scan_database_healthy_with_wal_and_shm() {
        let temp = tempdir().expect("create temp dir");
        let db_path = temp.path().join("meeting_minutes.sqlite");

        // Create a real SQLite database
        {
            let opts = SqliteConnectOptions::new()
                .filename(&db_path)
                .create_if_missing(true);
            let mut conn = SqliteConnection::connect_with(&opts).await.unwrap();

            sqlx::query("CREATE TABLE meetings (id TEXT PRIMARY KEY, title TEXT);")
                .execute(&mut conn)
                .await
                .unwrap();
            sqlx::query("INSERT INTO meetings (id, title) VALUES ('1', 'Standup'), ('2', 'Sync');")
                .execute(&mut conn)
                .await
                .unwrap();
            sqlx::query("CREATE TABLE _sqlx_migrations (version BIGINT PRIMARY KEY, description TEXT, success BOOLEAN, installed_on TIMESTAMP);")
                .execute(&mut conn)
                .await
                .unwrap();
            sqlx::query("INSERT INTO _sqlx_migrations VALUES (20261124160000, 'add duration', 1, CURRENT_TIMESTAMP);")
                .execute(&mut conn)
                .await
                .unwrap();
        }

        // Add dummy wal and shm files
        let wal_path = temp.path().join("meeting_minutes.sqlite-wal");
        let shm_path = temp.path().join("meeting_minutes.sqlite-shm");
        fs::write(&wal_path, vec![0u8; 1024]).unwrap();
        fs::write(&shm_path, vec![0u8; 512]).unwrap();

        // Add a backup file
        let backup_path = temp.path().join("meeting_minutes.backup_20261125.sqlite");
        fs::write(&backup_path, vec![0u8; 2048]).unwrap();

        let res = storage_scan_database(&db_path).await;
        assert_eq!(res.exists, true);
        assert_eq!(res.healthy, true);
        assert_eq!(res.integrity, "ok");
        assert_eq!(res.file_count, 3); // sqlite + wal + shm
        assert!(res.total_bytes > 1536); // Includes db + wal + shm
        assert_eq!(res.meeting_count, Some(2));
        assert_eq!(res.schema_version, Some("20261124160000".to_string()));
        assert!(res.last_backup.is_some());
        assert!(res.issues.is_empty());
    }

    #[tokio::test]
    async fn test_storage_scan_database_missing_and_corrupt() {
        let temp = tempdir().expect("create temp dir");
        let missing_path = temp.path().join("nonexistent.sqlite");

        // 1. Missing database
        let res_missing = storage_scan_database(&missing_path).await;
        assert_eq!(res_missing.exists, false);
        assert_eq!(res_missing.healthy, false);
        assert_eq!(res_missing.integrity, "Database missing");

        // 2. Corrupt database
        let corrupt_path = temp.path().join("corrupt.sqlite");
        fs::write(&corrupt_path, b"This is not a SQLite database file!").unwrap();

        let res_corrupt = storage_scan_database(&corrupt_path).await;
        assert_eq!(res_corrupt.exists, true);
        assert_eq!(res_corrupt.healthy, false);
        assert!(res_corrupt.integrity.contains("failed") || res_corrupt.integrity.contains("error") || !res_corrupt.issues.is_empty());
    }

    #[test]
    fn test_open_mailto_validation() {
        assert!(validate_mailto_url("mailto:team@minomeet.in?subject=Summary").is_ok());
        assert!(validate_mailto_url("http://example.com").is_err());
        assert!(validate_mailto_url("javascript:alert(1)").is_err());
        assert!(validate_mailto_url("mailto:a@b.com\r\nBcc:evil@example.com").is_err());
        assert!(validate_mailto_url("mailto:a@b.com\0").is_err());
    }

    #[test]
    fn test_open_url_validation() {
        // Valid webmail endpoints
        let valid_gmail = "https://mail.google.com/mail/?view=cm&fs=1&tf=1&su=Test&body=Hello";
        let valid_outlook_work = "https://outlook.office.com/mail/deeplink/compose?subject=Test&body=Hello";
        let valid_outlook_personal = "https://outlook.live.com/mail/0/deeplink/compose?subject=Test&body=Hello";

        assert!(validate_webmail_url(valid_gmail).is_ok());
        assert!(validate_webmail_url(valid_outlook_work).is_ok());
        assert!(validate_webmail_url(valid_outlook_personal).is_ok());

        // Reject non-HTTPS schemes
        assert!(validate_webmail_url("http://mail.google.com/mail/?view=cm").is_err());
        assert!(validate_webmail_url("javascript:alert(1)").is_err());
        assert!(validate_webmail_url("file:///etc/passwd").is_err());
        assert!(validate_webmail_url("data:text/html,<h1>hack</h1>").is_err());

        // Reject unauthorized domains
        assert!(validate_webmail_url("https://evil.com/phishing").is_err());
        assert!(validate_webmail_url("https://google.com").is_err());
        assert!(validate_webmail_url("https://attacker-outlook.live.com").is_err());
        assert!(validate_webmail_url("https://mail.google.com.attacker.com").is_err());
    }
}
