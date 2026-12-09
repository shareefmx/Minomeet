// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use anyhow::Result;
use chrono::{DateTime, Utc};
use log::{error, info, warn};
use serde::{Deserialize, Serialize};
use sqlx::{Connection, SqlitePool};
use std::collections::HashSet;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::time::SystemTime;
use tauri::{AppHandle, Runtime, State};
use uuid::Uuid;

use crate::audio::storage::{audio_dir, format_bytes, invalidate_storage_cache, AUDIO_EXTENSIONS};
use crate::database::models::MeetingModel;
use crate::database::repositories::meeting::MeetingsRepository;
use crate::state::AppState;

const MAX_FOLDER_LEN: usize = 80;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrphanFolderInfo {
    pub name: String,
    pub relative_path: String,
    pub bytes: u64,
    pub bytes_formatted: String,
    pub modified_at: String,
    pub has_audio: bool,
    pub has_transcript: bool,
    pub suggested_title: String,
    pub segment_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrphanTrashResult {
    pub trashed: Vec<String>,
    pub failed: Vec<(String, String)>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BulkDeleteResult {
    pub deleted_ids: Vec<String>,
    pub failed: Vec<(String, String)>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderMigrationEntry {
    pub meeting_id: String,
    pub title: String,
    pub old_folder: Option<String>,
    pub new_folder: String,
    pub status: String,
}

/// Sanitize a meeting title into a safe single folder name:
/// - removes `/ \ : * ? " < > |` and control characters
/// - collapses whitespace, trims leading/trailing spaces & dots
/// - enforces max 80 chars on valid UTF-8 boundary
pub fn sanitize_meeting_folder_name(title: &str) -> String {
    let stripped: String = title
        .chars()
        .filter(|&c| {
            !matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|')
                && !c.is_control()
        })
        .collect();

    let collapsed: String = stripped.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut trimmed = collapsed.trim().trim_matches('.').trim().to_string();

    if trimmed.chars().count() > MAX_FOLDER_LEN {
        trimmed = trimmed.chars().take(MAX_FOLDER_LEN).collect::<String>();
        trimmed = trimmed.trim().trim_matches('.').trim().to_string();
    }

    if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
        "Untitled Meeting".to_string()
    } else {
        trimmed
    }
}

/// Truncate a base folder name so that adding `suffix` keeps total char count <= MAX_FOLDER_LEN.
fn truncate_with_suffix(base: &str, suffix: &str) -> String {
    let suffix_len = suffix.chars().count();
    let max_base = MAX_FOLDER_LEN.saturating_sub(suffix_len);
    let prefix: String = base.chars().take(max_base).collect();
    let clean_prefix = prefix.trim().trim_matches('.');
    if clean_prefix.is_empty() {
        format!("Meeting{}", suffix)
    } else {
        format!("{}{}", clean_prefix, suffix)
    }
}

/// Returns a unique folder name inside `root` matching `base_name` (or appending `-2`, `-3`, ... on collision).
/// If `current_folder_name` equals `base_name`, keeps it without suffix.
pub fn resolve_unique_folder_name(
    root: &Path,
    base_name: &str,
    current_folder_name: Option<&str>,
) -> String {
    let clean_base = sanitize_meeting_folder_name(base_name);
    if current_folder_name == Some(clean_base.as_str()) {
        return clean_base;
    }

    let candidate = root.join(&clean_base);
    if !candidate.exists() && fs::symlink_metadata(&candidate).is_err() {
        return clean_base;
    }

    for n in 2..=999 {
        let suffix = format!("-{}", n);
        let with_suffix = truncate_with_suffix(&clean_base, &suffix);
        if current_folder_name == Some(with_suffix.as_str()) {
            return with_suffix;
        }
        let path = root.join(&with_suffix);
        if !path.exists() && fs::symlink_metadata(&path).is_err() {
            return with_suffix;
        }
    }

    let short_id = &Uuid::new_v4().to_string()[..6];
    truncate_with_suffix(&clean_base, &format!("-{}", short_id))
}

/// Normalize a stored `folder_path` (relative name or legacy absolute path inside `root`)
/// into a single-component relative folder name inside `root`.
/// Rejects path traversal, multi-segment escapes, or paths outside `root`.
pub fn normalize_relative_folder_path(root: &Path, stored_path: &str) -> Result<String, String> {
    let trimmed = stored_path.trim();
    if trimmed.is_empty() {
        return Err("Folder path is empty".to_string());
    }

    let p = Path::new(trimmed);
    let rel_candidate = if p.is_absolute() {
        if let Ok(stripped) = p.strip_prefix(root) {
            stripped.to_path_buf()
        } else if let (Ok(canon_root), Ok(canon_p)) = (root.canonicalize(), p.canonicalize()) {
            canon_p
                .strip_prefix(&canon_root)
                .map(|s| s.to_path_buf())
                .map_err(|_| "Folder path is outside the recordings directory".to_string())?
        } else {
            return Err("Folder path is outside the recordings directory".to_string());
        }
    } else {
        p.to_path_buf()
    };

    let mut components = rel_candidate.components();
    let first = components
        .next()
        .ok_or_else(|| "Folder path cannot be the recordings root itself".to_string())?;
    if components.next().is_some() {
        return Err("Folder path must reference a direct subfolder inside recordings root".to_string());
    }

    match first {
        Component::Normal(os_str) => {
            let name = os_str
                .to_str()
                .ok_or_else(|| "Invalid UTF-8 folder name".to_string())?
                .to_string();
            if name.is_empty()
                || name == "."
                || name == ".."
                || name.contains('/')
                || name.contains('\\')
                || name.chars().any(|c| c.is_control())
            {
                return Err("Invalid folder name".to_string());
            }
            Ok(name)
        }
        _ => Err("Invalid or unsafe relative folder component".to_string()),
    }
}

/// Resolves a stored folder name/path strictly inside `root`, verifying there is no symlink escape.
pub fn resolve_contained_folder_abs(root: &Path, stored_path: &str) -> Result<(PathBuf, String), String> {
    let rel = normalize_relative_folder_path(root, stored_path)?;
    let abs = root.join(&rel);

    // Block symlinks directly on target or parent escape
    if let Ok(meta) = fs::symlink_metadata(&abs) {
        if meta.file_type().is_symlink() {
            return Err("Refusing to operate on symlinked meeting folder".to_string());
        }
        if root.exists() {
            let canon_root = root
                .canonicalize()
                .map_err(|e| format!("Failed to canonicalize recordings root: {}", e))?;
            let canon_abs = abs
                .canonicalize()
                .map_err(|e| format!("Failed to canonicalize meeting folder: {}", e))?;
            if canon_abs == canon_root || !canon_abs.starts_with(&canon_root) {
                return Err("Security check failed: folder resolves outside recordings root".to_string());
            }
        }
    } else if root.exists() {
        // Target doesn't exist yet; validate root & non-symlink parent
        let canon_root = root
            .canonicalize()
            .map_err(|e| format!("Failed to canonicalize recordings root: {}", e))?;
        if let Some(parent) = abs.parent() {
            let canon_parent = parent
                .canonicalize()
                .map_err(|e| format!("Failed to canonicalize parent dir: {}", e))?;
            if canon_parent != canon_root {
                return Err("Security check failed: parent resolves outside recordings root".to_string());
            }
        }
    }

    Ok((abs, rel))
}

/// Builds and creates the meeting folder from a title inside `root`, returning `(abs_path, relative_name)`.
pub fn create_meeting_folder_for_title(
    root: &Path,
    title: &str,
    create_checkpoints: bool,
) -> Result<(PathBuf, String)> {
    fs::create_dir_all(root)?;
    let rel = resolve_unique_folder_name(root, title, None);
    let abs = root.join(&rel);

    fs::create_dir_all(&abs)?;
    if create_checkpoints {
        fs::create_dir_all(abs.join(".checkpoints"))?;
    }

    info!("Created meeting folder '{}' (checkpoints={})", rel, create_checkpoints);
    Ok((abs, rel))
}

/// Moves a folder inside `root` to the macOS Trash (or deletes it if Trash fails), and verifies it is gone.
/// Strictly refuses any target outside `root` or symlinked folders.
pub fn move_to_trash_or_delete(root: &Path, target: &Path) -> Result<(), String> {
    let meta = match fs::symlink_metadata(target) {
        Ok(m) => m,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(format!("Failed to inspect folder: {}", e)),
    };

    if meta.file_type().is_symlink() {
        return Err("Refusing to delete symlinked folder".to_string());
    }

    let canon_root = root
        .canonicalize()
        .map_err(|e| format!("Failed to resolve recordings root: {}", e))?;
    let canon_target = target
        .canonicalize()
        .map_err(|e| format!("Failed to resolve target folder: {}", e))?;

    if canon_target == canon_root || !canon_target.starts_with(&canon_root) {
        return Err("Security violation: target folder is outside recordings root".to_string());
    }

    let mut trashed_ok = false;
    #[cfg(target_os = "macos")]
    {
        // Use macOS NSFileManager via JXA with env-var passing (injection-safe for any title characters)
        let status = std::process::Command::new("/usr/bin/osascript")
            .args([
                "-l",
                "JavaScript",
                "-e",
                "ObjC.import('Foundation'); ObjC.import('stdlib'); var p = ObjC.unwrap($.getenv('MINOMEET_TRASH_PATH')); var url = $.NSURL.fileURLWithPath(p); var ok = $.NSFileManager.defaultManager.trashItemAtURLResultingItemURLError(url, null, null); if (!ok) { $.exit(1); }",
            ])
            .env("MINOMEET_TRASH_PATH", &canon_target)
            .output();

        if let Ok(out) = status {
            if out.status.success() && !target.exists() && fs::symlink_metadata(target).is_err() {
                trashed_ok = true;
            }
        }
    }

    if !trashed_ok {
        fs::remove_dir_all(&canon_target)
            .map_err(|e| format!("Failed to remove folder: {}", e))?;
    }

    // Verify gone
    if target.exists() || fs::symlink_metadata(target).is_ok() {
        return Err("Folder still exists on disk after delete attempt".to_string());
    }

    Ok(())
}

/// Syncs `title` and `meeting_name` fields inside `<folder>/metadata.json` if it exists.
fn sync_metadata_json_title(folder: &Path, title: &str) {
    let meta_file = folder.join("metadata.json");
    if !meta_file.exists() {
        return;
    }
    if let Ok(content) = fs::read_to_string(&meta_file) {
        if let Ok(mut json) = serde_json::from_str::<serde_json::Value>(&content) {
            if let Some(obj) = json.as_object_mut() {
                obj.insert("title".to_string(), serde_json::Value::String(title.to_string()));
                obj.insert("meeting_name".to_string(), serde_json::Value::String(title.to_string()));
                let _ = fs::write(&meta_file, serde_json::to_string_pretty(&json).unwrap_or_default());
            }
        }
    }
}

/// Atomically renames a meeting's title AND its recording folder (with collision handling & rollback on DB failure).
pub async fn rename_meeting_and_folder(
    pool: &SqlitePool,
    root: &Path,
    meeting_id: &str,
    new_title: &str,
) -> Result<(bool, Option<String>), String> {
    let existing_meta = MeetingsRepository::get_meeting_metadata(pool, meeting_id)
        .await
        .map_err(|e| format!("Database error loading meeting metadata: {}", e))?;

    let Some(meta) = existing_meta else {
        return Ok((false, None));
    };

    let mut renamed_paths: Option<(PathBuf, PathBuf, String)> = None;
    let mut updated_rel_folder: Option<String> = meta.folder_path.clone();

    if let Some(ref stored) = meta.folder_path {
        if !stored.trim().is_empty() {
            match resolve_contained_folder_abs(root, stored) {
                Ok((old_abs, old_rel)) => {
                    let target_rel = resolve_unique_folder_name(root, new_title, Some(&old_rel));
                    if old_abs.exists() && target_rel != old_rel {
                        let new_abs = root.join(&target_rel);
                        fs::rename(&old_abs, &new_abs)
                            .map_err(|e| format!("Failed to rename meeting folder: {}", e))?;
                        renamed_paths = Some((old_abs, new_abs, target_rel.clone()));
                        updated_rel_folder = Some(target_rel);
                    } else {
                        updated_rel_folder = Some(old_rel);
                    }
                }
                Err(e) => {
                    warn!("Skipping folder rename for meeting '{}': {}", meeting_id, e);
                }
            }
        }
    }

    // Update DB in a single transaction; rollback folder rename on failure
    let now = Utc::now();
    let tx_result: Result<(), sqlx::Error> = async {
        let mut conn = pool.acquire().await?;
        let mut tx = conn.begin().await?;
        sqlx::query(
            "UPDATE meetings SET title = ?, folder_path = ?, updated_at = ? WHERE id = ?",
        )
        .bind(new_title)
        .bind(&updated_rel_folder)
        .bind(now)
        .bind(meeting_id)
        .execute(&mut *tx)
        .await?;

        sqlx::query("UPDATE transcript_chunks SET meeting_name = ? WHERE meeting_id = ?")
            .bind(new_title)
            .bind(meeting_id)
            .execute(&mut *tx)
            .await?;

        tx.commit().await?;
        Ok(())
    }
    .await;

    if let Err(db_err) = tx_result {
        if let Some((old_abs, new_abs, _)) = renamed_paths {
            let _ = fs::rename(&new_abs, &old_abs);
        }
        return Err(format!("Database rename failed (folder restored): {}", db_err));
    }

    if let Some((_, ref new_abs, _)) = renamed_paths {
        sync_metadata_json_title(new_abs, new_title);
    } else if let Some(ref rel) = updated_rel_folder {
        if let Ok((abs, _)) = resolve_contained_folder_abs(root, rel) {
            sync_metadata_json_title(&abs, new_title);
        }
    }

    Ok((true, updated_rel_folder))
}

/// Deletes a meeting's DB rows AND moves its recording folder to macOS Trash (or deletes if Trash fails).
/// Verifies the folder is gone and reports errors explicitly.
pub async fn delete_meeting_and_folder(
    pool: &SqlitePool,
    root: &Path,
    meeting_id: &str,
) -> Result<bool, String> {
    if meeting_id.trim().is_empty() {
        return Err("meeting_id cannot be empty".to_string());
    }

    let meta = MeetingsRepository::get_meeting_metadata(pool, meeting_id)
        .await
        .map_err(|e| format!("Failed to read meeting metadata before delete: {}", e))?;

    let Some(meeting_meta) = meta else {
        return Ok(false);
    };

    // Resolve folder before deleting DB row
    let resolved_folder = match meeting_meta.folder_path.as_deref() {
        Some(fp) if !fp.trim().is_empty() => Some(resolve_contained_folder_abs(root, fp)?),
        _ => None,
    };

    // Delete DB rows atomically first so app never holds a dead pointer
    let deleted = MeetingsRepository::delete_meeting(pool, meeting_id)
        .await
        .map_err(|e| format!("Failed to delete meeting from database: {}", e))?;

    if !deleted {
        return Ok(false);
    }

    if let Some((abs_path, rel_name)) = resolved_folder {
        if abs_path.exists() || fs::symlink_metadata(&abs_path).is_ok() {
            move_to_trash_or_delete(root, &abs_path).map_err(|e| {
                format!(
                    "Meeting removed from database, but failed to delete folder '{}': {}",
                    rel_name, e
                )
            })?;
            info!("Deleted meeting '{}' and trashed folder '{}'", meeting_id, rel_name);
        } else {
            info!("Deleted meeting '{}' (folder '{}' already absent)", meeting_id, rel_name);
        }
    } else {
        info!("Deleted meeting '{}' (no recording folder stored)", meeting_id);
    }

    Ok(true)
}

/// Computes directory size recursively without following symlinks.
fn folder_size_bytes(dir: &Path) -> (u64, bool, bool, usize) {
    let mut total = 0u64;
    let mut has_audio = false;
    let mut has_transcript = false;
    let mut segment_count = 0usize;

    let mut stack = vec![dir.to_path_buf()];
    while let Some(cur) = stack.pop() {
        let Ok(entries) = fs::read_dir(&cur) else {
            continue;
        };
        for entry in entries.flatten() {
            let Ok(ft) = entry.file_type() else {
                continue;
            };
            if ft.is_symlink() {
                continue;
            }
            let p = entry.path();
            if ft.is_dir() {
                stack.push(p);
            } else if ft.is_file() {
                if let Ok(m) = entry.metadata() {
                    total = total.saturating_add(m.len());
                }
                let fname = entry.file_name().to_string_lossy().to_lowercase();
                if fname == "transcripts.json" {
                    has_transcript = true;
                    if let Ok(raw) = fs::read_to_string(&p) {
                        if let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) {
                            if let Some(arr) = val.get("segments").and_then(|v| v.as_array()) {
                                segment_count = arr.len();
                            } else if let Some(arr) = val.as_array() {
                                segment_count = arr.len();
                            }
                        }
                    }
                }
                if let Some(ext) = p.extension().and_then(|e| e.to_str()) {
                    if AUDIO_EXTENSIONS.contains(&ext.to_lowercase().as_str()) {
                        has_audio = true;
                    }
                }
            }
        }
    }
    (total, has_audio, has_transcript, segment_count)
}

/// Scans `root` for folders that do not correspond to any meeting row in SQLite.
pub async fn scan_orphan_folders_impl(
    pool: &SqlitePool,
    root: &Path,
) -> Result<Vec<OrphanFolderInfo>, String> {
    if !root.exists() || !root.is_dir() {
        return Ok(Vec::new());
    }

    let meetings = MeetingsRepository::get_meetings(pool)
        .await
        .map_err(|e| format!("Failed to read meetings from database: {}", e))?;

    let mut matched_names: HashSet<String> = HashSet::new();
    for m in &meetings {
        if let Some(ref fp) = m.folder_path {
            if let Ok(rel) = normalize_relative_folder_path(root, fp) {
                matched_names.insert(rel);
            }
        }
    }

    let mut orphans = Vec::new();
    let entries = fs::read_dir(root).map_err(|e| format!("Failed to scan recordings directory: {}", e))?;
    for entry in entries.flatten() {
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        if !ft.is_dir() || ft.is_symlink() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') {
            continue;
        }
        if matched_names.contains(&name) {
            continue;
        }

        let path = entry.path();
        let (bytes, has_audio, has_transcript, segment_count) = folder_size_bytes(&path);
        let modified_at = entry
            .metadata()
            .and_then(|m| m.modified())
            .unwrap_or(SystemTime::UNIX_EPOCH);
        let dt: DateTime<Utc> = modified_at.into();

        // Derive clean title suggestion (strip trailing timestamp suffix if present)
        let mut suggested = name.clone();
        if let Some(idx) = suggested.rfind("_202") {
            let trimmed = suggested[..idx].trim();
            if !trimmed.is_empty() {
                suggested = trimmed.to_string();
            }
        }
        suggested = sanitize_meeting_folder_name(&suggested);

        orphans.push(OrphanFolderInfo {
            name: name.clone(),
            relative_path: name,
            bytes,
            bytes_formatted: format_bytes(bytes),
            modified_at: dt.format("%Y-%m-%d %H:%M").to_string(),
            has_audio,
            has_transcript,
            suggested_title: suggested,
            segment_count,
        });
    }

    orphans.sort_by(|a, b| b.modified_at.cmp(&a.modified_at).then_with(|| a.name.cmp(&b.name)));
    Ok(orphans)
}

/// Moves user-selected orphan folders to Trash after verifying they have no matching meeting row.
pub async fn trash_orphan_folders_impl(
    pool: &SqlitePool,
    root: &Path,
    folder_names: &[String],
) -> Result<OrphanTrashResult, String> {
    let meetings = MeetingsRepository::get_meetings(pool)
        .await
        .map_err(|e| format!("Failed to verify active meetings: {}", e))?;
    let mut active_names: HashSet<String> = HashSet::new();
    for m in &meetings {
        if let Some(ref fp) = m.folder_path {
            if let Ok(rel) = normalize_relative_folder_path(root, fp) {
                active_names.insert(rel);
            }
        }
    }

    let mut trashed = Vec::new();
    let mut failed = Vec::new();

    for name in folder_names {
        let Ok((abs, rel)) = resolve_contained_folder_abs(root, name) else {
            failed.push((name.clone(), "Invalid folder path".to_string()));
            continue;
        };
        if active_names.contains(&rel) {
            failed.push((rel, "Folder belongs to an active meeting".to_string()));
            continue;
        }
        match move_to_trash_or_delete(root, &abs) {
            Ok(()) => trashed.push(rel),
            Err(e) => failed.push((rel, e)),
        }
    }

    Ok(OrphanTrashResult { trashed, failed })
}

/// Imports an orphan recording folder into SQLite as a valid meeting record (preserving transcripts if present).
pub async fn import_orphan_folder_impl(
    pool: &SqlitePool,
    root: &Path,
    folder_name: &str,
) -> Result<serde_json::Value, String> {
    let (abs, rel) = resolve_contained_folder_abs(root, folder_name)?;
    if !abs.exists() || !abs.is_dir() {
        return Err(format!("Folder '{}' does not exist", rel));
    }

    // Ensure not already linked
    let meetings = MeetingsRepository::get_meetings(pool)
        .await
        .map_err(|e| format!("Database error: {}", e))?;
    for m in &meetings {
        if let Some(ref fp) = m.folder_path {
            if normalize_relative_folder_path(root, fp).ok().as_deref() == Some(rel.as_str()) {
                return Err(format!("Folder '{}' is already linked to meeting '{}'", rel, m.title));
            }
        }
    }

    // Read metadata.json and transcripts.json if available
    let mut title = sanitize_meeting_folder_name(&rel);
    if let Some(idx) = title.rfind("_202") {
        let candidate = title[..idx].trim();
        if !candidate.is_empty() {
            title = sanitize_meeting_folder_name(candidate);
        }
    }
    let mut duration_secs = 0.0f64;

    let meta_path = abs.join("metadata.json");
    if meta_path.exists() {
        if let Ok(raw) = fs::read_to_string(&meta_path) {
            if let Ok(json) = serde_json::from_str::<serde_json::Value>(&raw) {
                if let Some(mname) = json.get("meeting_name").or_else(|| json.get("title")).and_then(|v| v.as_str()) {
                    if !mname.trim().is_empty() {
                        title = mname.trim().to_string();
                    }
                }
                if let Some(d) = json.get("duration_seconds").and_then(|v| v.as_f64()) {
                    if d > 0.0 {
                        duration_secs = d;
                    }
                }
            }
        }
    }

    let mut segments: Vec<(String, String, String, f64, f64, f64)> = Vec::new();
    let tx_path = abs.join("transcripts.json");
    if tx_path.exists() {
        if let Ok(raw) = fs::read_to_string(&tx_path) {
            if let Ok(json) = serde_json::from_str::<serde_json::Value>(&raw) {
                let arr_opt = json
                    .get("segments")
                    .and_then(|v| v.as_array())
                    .or_else(|| json.as_array());
                if let Some(arr) = arr_opt {
                    for (idx, item) in arr.iter().enumerate() {
                        let text = item
                            .get("text")
                            .or_else(|| item.get("transcript"))
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .trim()
                            .to_string();
                        if text.is_empty() {
                            continue;
                        }
                        let id = item
                            .get("id")
                            .and_then(|v| v.as_str())
                            .filter(|s| !s.is_empty())
                            .map(|s| s.to_string())
                            .unwrap_or_else(|| format!("transcript-{}-{}", Uuid::new_v4(), idx));
                        let ts = item
                            .get("timestamp")
                            .or_else(|| item.get("display_time"))
                            .and_then(|v| v.as_str())
                            .unwrap_or("00:00")
                            .to_string();
                        let start = item.get("audio_start_time").and_then(|v| v.as_f64()).unwrap_or(idx as f64 * 2.0);
                        let end = item.get("audio_end_time").and_then(|v| v.as_f64()).unwrap_or(start + 2.0);
                        let dur = item.get("duration").and_then(|v| v.as_f64()).unwrap_or((end - start).max(0.0));
                        if end > duration_secs {
                            duration_secs = end;
                        }
                        segments.push((id, text, ts, start, end, dur));
                    }
                }
            }
        }
    }

    let (_, has_audio, _, _) = folder_size_bytes(&abs);
    if !has_audio && segments.is_empty() {
        return Err("Folder contains neither audio nor transcript segments".to_string());
    }

    // Rename folder to match sanitized title if needed
    let target_rel = resolve_unique_folder_name(root, &title, Some(&rel));
    let final_abs = if target_rel != rel {
        let dest = root.join(&target_rel);
        fs::rename(&abs, &dest).map_err(|e| format!("Failed to rename imported folder: {}", e))?;
        dest
    } else {
        abs
    };

    let meeting_id = format!("meeting-{}", Uuid::new_v4());
    let now = Utc::now();

    let mut conn = pool.acquire().await.map_err(|e| format!("DB acquire error: {}", e))?;
    let mut tx = conn.begin().await.map_err(|e| format!("DB tx error: {}", e))?;

    sqlx::query(
        "INSERT INTO meetings (id, title, created_at, updated_at, folder_path, duration)
         VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(&meeting_id)
    .bind(&title)
    .bind(now)
    .bind(now)
    .bind(&target_rel)
    .bind(duration_secs)
    .execute(&mut *tx)
    .await
    .map_err(|e| format!("Failed to insert meeting: {}", e))?;

    if segments.is_empty() {
        sqlx::query(
            "INSERT INTO transcripts (id, meeting_id, transcript, timestamp, audio_start_time, audio_end_time, duration, speaker)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(format!("transcript-{}", Uuid::new_v4()))
        .bind(&meeting_id)
        .bind("[Imported audio folder without transcript segments]")
        .bind("00:00")
        .bind(0.0)
        .bind(0.0)
        .bind(0.0)
        .bind("")
        .execute(&mut *tx)
        .await
        .map_err(|e| format!("Failed to insert placeholder transcript: {}", e))?;
    } else {
        for (seg_id, text, ts, start, end, dur) in &segments {
            sqlx::query(
                "INSERT INTO transcripts (id, meeting_id, transcript, timestamp, audio_start_time, audio_end_time, duration, speaker)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            )
            .bind(seg_id)
            .bind(&meeting_id)
            .bind(text)
            .bind(ts)
            .bind(start)
            .bind(end)
            .bind(dur)
            .bind("")
            .execute(&mut *tx)
            .await
            .map_err(|e| format!("Failed to insert transcript segment: {}", e))?;
        }
    }

    sqlx::query(
        "INSERT INTO summary_processes (meeting_id, status, created_at, updated_at)
         VALUES (?, 'idle', ?, ?)",
    )
    .bind(&meeting_id)
    .bind(now)
    .bind(now)
    .execute(&mut *tx)
    .await
    .map_err(|e| format!("Failed to initialize summary_processes: {}", e))?;

    tx.commit().await.map_err(|e| format!("Commit error: {}", e))?;
    sync_metadata_json_title(&final_abs, &title);

    Ok(serde_json::json!({
        "meetingId": meeting_id,
        "title": title,
        "folderPath": target_rel,
        "segmentsCount": segments.len(),
        "durationSeconds": duration_secs
    }))
}

/// One-time migration: saves a backup mapping JSON of old-to-new folder names,
/// renames existing meeting folders to match sanitized titles (with collision suffixing),
/// and updates `meetings.folder_path` to the relative folder name.
pub async fn migrate_existing_folders_once(
    pool: &SqlitePool,
    root: &Path,
    backup_dir: &Path,
) -> Result<Vec<FolderMigrationEntry>, String> {
    let marker_file = backup_dir.join("folder_migration_v1.done");
    if marker_file.exists() {
        return Ok(Vec::new());
    }

    fs::create_dir_all(backup_dir).map_err(|e| format!("Failed to create backup dir: {}", e))?;
    if !root.exists() {
        let _ = fs::write(&marker_file, Utc::now().to_rfc3339());
        return Ok(Vec::new());
    }

    let meetings: Vec<MeetingModel> = sqlx::query_as("SELECT * FROM meetings ORDER BY created_at ASC")
        .fetch_all(pool)
        .await
        .map_err(|e| format!("Failed to query meetings for migration: {}", e))?;

    let mut plan: Vec<FolderMigrationEntry> = Vec::new();
    for m in &meetings {
        let Some(ref stored) = m.folder_path else {
            continue;
        };
        if stored.trim().is_empty() {
            continue;
        }
        if let Ok((old_abs, old_rel)) = resolve_contained_folder_abs(root, stored) {
            let new_rel = resolve_unique_folder_name(root, &m.title, Some(&old_rel));
            plan.push(FolderMigrationEntry {
                meeting_id: m.id.clone(),
                title: m.title.clone(),
                old_folder: Some(old_rel),
                new_folder: new_rel,
                status: if old_abs.exists() { "planned".to_string() } else { "missing_on_disk".to_string() },
            });
        }
    }

    // Always write backup mapping file BEFORE performing any renames
    let backup_file = backup_dir.join(format!(
        "folder_migration_backup_{}.json",
        Utc::now().format("%Y%m%d_%H%M%S")
    ));
    let backup_json = serde_json::to_string_pretty(&plan).unwrap_or_else(|_| "[]".to_string());
    fs::write(&backup_file, &backup_json)
        .map_err(|e| format!("Failed to write folder migration backup file: {}", e))?;

    // Execute planned renames safely
    let mut results = Vec::new();
    for mut entry in plan {
        let Some(ref old_rel) = entry.old_folder else {
            continue;
        };
        let old_abs = root.join(old_rel);
        let final_rel = resolve_unique_folder_name(root, &entry.title, Some(old_rel));
        let final_abs = root.join(&final_rel);

        if old_abs.exists() && final_rel != *old_rel {
            if let Err(e) = fs::rename(&old_abs, &final_abs) {
                warn!("Folder migration rename skipped for {}: {}", entry.meeting_id, e);
                entry.status = format!("rename_failed: {}", e);
                results.push(entry);
                continue;
            }
            sync_metadata_json_title(&final_abs, &entry.title);
        }

        if let Err(e) = sqlx::query("UPDATE meetings SET folder_path = ? WHERE id = ?")
            .bind(&final_rel)
            .bind(&entry.meeting_id)
            .execute(pool)
            .await
        {
            error!("Failed updating migrated folder_path in DB: {}", e);
            if old_abs.exists() && !final_abs.exists() {
                // ignore
            } else if final_rel != *old_rel && final_abs.exists() {
                let _ = fs::rename(&final_abs, &old_abs);
            }
            entry.status = format!("db_failed: {}", e);
        } else {
            entry.new_folder = final_rel;
            entry.status = "migrated".to_string();
        }
        results.push(entry);
    }

    let _ = fs::write(&marker_file, serde_json::to_string_pretty(&results).unwrap_or_default());
    info!("Completed one-time folder migration for {} meeting(s)", results.len());
    Ok(results)
}

// ============================================================================
// Tauri Commands
// ============================================================================

#[tauri::command]
pub async fn api_scan_orphan_folders<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
) -> Result<Vec<OrphanFolderInfo>, String> {
    let root = audio_dir(&app).await;
    scan_orphan_folders_impl(state.db_manager.pool(), &root).await
}

#[tauri::command]
pub async fn api_trash_orphan_folders<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    folder_names: Vec<String>,
) -> Result<OrphanTrashResult, String> {
    let root = audio_dir(&app).await;
    let res = trash_orphan_folders_impl(state.db_manager.pool(), &root, &folder_names).await?;
    invalidate_storage_cache().await;
    Ok(res)
}

#[tauri::command]
pub async fn api_import_orphan_folder<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    folder_name: String,
) -> Result<serde_json::Value, String> {
    let root = audio_dir(&app).await;
    let res = import_orphan_folder_impl(state.db_manager.pool(), &root, &folder_name).await?;
    invalidate_storage_cache().await;
    Ok(res)
}

#[tauri::command]
pub async fn api_bulk_delete_meetings<R: Runtime>(
    app: AppHandle<R>,
    state: State<'_, AppState>,
    meeting_ids: Vec<String>,
) -> Result<BulkDeleteResult, String> {
    let root = audio_dir(&app).await;
    let pool = state.db_manager.pool();
    let mut deleted_ids = Vec::new();
    let mut failed = Vec::new();

    for id in meeting_ids {
        match delete_meeting_and_folder(pool, &root, &id).await {
            Ok(true) => deleted_ids.push(id),
            Ok(false) => failed.push((id, "Meeting not found".to_string())),
            Err(e) => failed.push((id, e)),
        }
    }

    invalidate_storage_cache().await;
    Ok(BulkDeleteResult { deleted_ids, failed })
}

#[cfg(test)]
mod tests {
    use super::*;
    use sqlx::sqlite::SqliteConnectOptions;
    use tempfile::tempdir;

    async fn setup_test_pool(dir: &Path) -> SqlitePool {
        let db_path = dir.join("test.sqlite");
        let opts = SqliteConnectOptions::new()
            .filename(&db_path)
            .create_if_missing(true);
        let pool = SqlitePool::connect_with(opts).await.unwrap();
        sqlx::query(
            "CREATE TABLE meetings (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                folder_path TEXT,
                duration REAL
            );",
        )
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query(
            "CREATE TABLE transcripts (
                id TEXT PRIMARY KEY,
                meeting_id TEXT NOT NULL,
                transcript TEXT NOT NULL,
                timestamp TEXT NOT NULL,
                audio_start_time REAL,
                audio_end_time REAL,
                duration REAL,
                speaker TEXT
            );",
        )
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query(
            "CREATE TABLE summary_processes (
                meeting_id TEXT PRIMARY KEY,
                status TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                error TEXT,
                result TEXT
            );",
        )
        .execute(&pool)
        .await
        .unwrap();
        sqlx::query(
            "CREATE TABLE transcript_chunks (
                meeting_id TEXT PRIMARY KEY,
                meeting_name TEXT
            );",
        )
        .execute(&pool)
        .await
        .unwrap();
        pool
    }

    #[test]
    fn test_sanitize_meeting_folder_name_rules() {
        assert_eq!(
            sanitize_meeting_folder_name("Q4 / Product: Sync * <Draft>? | \"v1\"\\"),
            "Q4 Product Sync Draft v1"
        );
        assert_eq!(sanitize_meeting_folder_name("   ...  "), "Untitled Meeting");
        let long = "a".repeat(120);
        let san = sanitize_meeting_folder_name(&long);
        assert_eq!(san.chars().count(), 80);
    }

    #[test]
    fn test_collision_handling() {
        let tmp = tempdir().unwrap();
        let root = tmp.path();
        fs::create_dir_all(root.join("Weekly Sync")).unwrap();
        fs::create_dir_all(root.join("Weekly Sync-2")).unwrap();

        let next = resolve_unique_folder_name(root, "Weekly Sync", None);
        assert_eq!(next, "Weekly Sync-3");

        // Same current folder should not get re-suffixed
        let same = resolve_unique_folder_name(root, "Weekly Sync", Some("Weekly Sync"));
        assert_eq!(same, "Weekly Sync");
    }

    #[test]
    fn test_path_traversal_and_symlink_blocked() {
        let tmp = tempdir().unwrap();
        let root = tmp.path().join("recordings");
        let outside = tmp.path().join("outside");
        fs::create_dir_all(&root).unwrap();
        fs::create_dir_all(&outside).unwrap();

        assert!(resolve_contained_folder_abs(&root, "../outside").is_err());
        assert!(resolve_contained_folder_abs(&root, "/etc/passwd").is_err());
        assert!(resolve_contained_folder_abs(&root, "sub/nested").is_err());

        #[cfg(unix)]
        {
            let link = root.join("escape-link");
            std::os::unix::fs::symlink(&outside, &link).unwrap();
            assert!(resolve_contained_folder_abs(&root, "escape-link").is_err());
            assert!(move_to_trash_or_delete(&root, &link).is_err());
            assert!(outside.exists());
        }
    }

    #[tokio::test]
    async fn test_delete_rename_bulk_orphan_and_migration() {
        let tmp = tempdir().unwrap();
        let root = tmp.path().join("recordings");
        let backup = tmp.path().join("backup");
        fs::create_dir_all(&root).unwrap();
        let pool = setup_test_pool(tmp.path()).await;

        // 1. Create meeting folder from title
        let (abs1, rel1) = create_meeting_folder_for_title(&root, "Design: Review", false).unwrap();
        assert_eq!(rel1, "Design Review");
        fs::write(abs1.join("audio.wav"), b"RIFF").unwrap();
        let now = Utc::now().to_rfc3339();
        sqlx::query("INSERT INTO meetings (id, title, created_at, updated_at, folder_path, duration) VALUES ('m1', 'Design: Review', ?, ?, ?, 10.0)")
            .bind(&now).bind(&now).bind(&rel1).execute(&pool).await.unwrap();
        sqlx::query("INSERT INTO transcripts (id, meeting_id, transcript, timestamp) VALUES ('t1', 'm1', 'hello', '00:00')")
            .execute(&pool).await.unwrap();
        sqlx::query("INSERT INTO summary_processes (meeting_id, status, created_at, updated_at) VALUES ('m1', 'idle', ?, ?)")
            .bind(&now).bind(&now).execute(&pool).await.unwrap();

        // 2. Rename updates both DB and folder
        let (ok, new_rel) = rename_meeting_and_folder(&pool, &root, "m1", "Final Design Review").await.unwrap();
        assert!(ok);
        assert_eq!(new_rel.as_deref(), Some("Final Design Review"));
        assert!(!abs1.exists());
        assert!(root.join("Final Design Review").exists());

        // 3. Orphan folder scan detects unlinked folder with audio/transcript
        let orphan_dir = root.join("Orphan Session_2026-11-25_10-00");
        fs::create_dir_all(&orphan_dir).unwrap();
        fs::write(orphan_dir.join("audio.mp3"), vec![1u8; 512]).unwrap();
        let orphans = scan_orphan_folders_impl(&pool, &root).await.unwrap();
        assert_eq!(orphans.len(), 1);
        assert_eq!(orphans[0].name, "Orphan Session_2026-11-25_10-00");
        assert!(orphans[0].has_audio);

        // 4. Delete meeting removes DB rows and folder (and handles missing folder cleanly)
        assert!(delete_meeting_and_folder(&pool, &root, "m1").await.unwrap());
        assert!(!root.join("Final Design Review").exists());
        let rem: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM meetings WHERE id = 'm1'")
            .fetch_one(&pool).await.unwrap();
        assert_eq!(rem, 0);

        // Meeting with missing folder deletes cleanly without error
        sqlx::query("INSERT INTO meetings (id, title, created_at, updated_at, folder_path) VALUES ('m2', 'Ghost', ?, ?, 'Missing Folder')")
            .bind(&now).bind(&now).execute(&pool).await.unwrap();
        assert!(delete_meeting_and_folder(&pool, &root, "m2").await.unwrap());

        // 5. Migration backs up old-to-new names and renames legacy folder
        let legacy_dir = root.join("old_raw_name_2026-11-20");
        fs::create_dir_all(&legacy_dir).unwrap();
        fs::write(legacy_dir.join("audio.wav"), b"123").unwrap();
        sqlx::query("INSERT INTO meetings (id, title, created_at, updated_at, folder_path) VALUES ('m3', 'Q1 Strategy Sync', ?, ?, ?)")
            .bind(&now).bind(&now).bind(legacy_dir.to_string_lossy().to_string()).execute(&pool).await.unwrap();
        let migrated = migrate_existing_folders_once(&pool, &root, &backup).await.unwrap();
        assert_eq!(migrated.len(), 1);
        assert_eq!(migrated[0].new_folder, "Q1 Strategy Sync");
        assert!(root.join("Q1 Strategy Sync").exists());
        assert!(!legacy_dir.exists());
    }

    #[test]
    fn test_folder_size_counts_nested_audio_and_transcript_segments_but_skips_symlinks() {
        let tmp = tempdir().unwrap();
        let folder = tmp.path().join("Meeting");
        let nested = folder.join("nested");
        fs::create_dir_all(&nested).unwrap();
        let audio = nested.join("capture.FLAC");
        fs::write(&audio, b"audio-bytes").unwrap();
        let transcript = nested.join("transcripts.json");
        fs::write(&transcript, br#"{"segments":[{"text":"one"},{"text":"two"}]}"#).unwrap();

        #[cfg(unix)]
        {
            let outside_audio = tmp.path().join("outside.mp3");
            fs::write(&outside_audio, b"must not count").unwrap();
            std::os::unix::fs::symlink(outside_audio, nested.join("linked.mp3")).unwrap();
        }

        let (bytes, has_audio, has_transcript, segment_count) = folder_size_bytes(&folder);
        assert_eq!(bytes, fs::metadata(audio).unwrap().len() + fs::metadata(transcript).unwrap().len());
        assert!(has_audio);
        assert!(has_transcript);
        assert_eq!(segment_count, 2);
    }

    #[tokio::test]
    async fn test_orphan_scan_skips_hidden_and_linked_folders_and_counts_transcripts() {
        let tmp = tempdir().unwrap();
        let root = tmp.path().join("recordings");
        fs::create_dir_all(&root).unwrap();
        let pool = setup_test_pool(tmp.path()).await;
        let now = Utc::now().to_rfc3339();
        sqlx::query("INSERT INTO meetings (id, title, created_at, updated_at, folder_path) VALUES ('active', 'Active', ?, ?, 'Active')")
            .bind(&now).bind(&now).execute(&pool).await.unwrap();

        let active = root.join("Active");
        let hidden = root.join(".internal");
        let orphan = root.join("Client Review_2026-12-08_09-30");
        fs::create_dir_all(&active).unwrap();
        fs::create_dir_all(&hidden).unwrap();
        fs::create_dir_all(orphan.join("nested")).unwrap();
        fs::write(hidden.join("audio.wav"), b"hidden").unwrap();
        fs::write(orphan.join("nested").join("transcripts.json"), br#"[{"text":"Follow up"}]"#).unwrap();

        let scanned = scan_orphan_folders_impl(&pool, &root).await.unwrap();
        assert_eq!(scanned.len(), 1);
        assert_eq!(scanned[0].name, "Client Review_2026-12-08_09-30");
        assert_eq!(scanned[0].suggested_title, "Client Review");
        assert!(scanned[0].has_transcript);
        assert!(!scanned[0].has_audio);
        assert_eq!(scanned[0].segment_count, 1);
        assert!(scanned[0].bytes_formatted.ends_with("B"));
    }

    #[tokio::test]
    async fn test_trash_orphans_rejects_active_and_unsafe_paths_and_removes_unlinked_folder() {
        let tmp = tempdir().unwrap();
        let root = tmp.path().join("recordings");
        fs::create_dir_all(&root).unwrap();
        let pool = setup_test_pool(tmp.path()).await;
        let now = Utc::now().to_rfc3339();
        sqlx::query("INSERT INTO meetings (id, title, created_at, updated_at, folder_path) VALUES ('active', 'Active', ?, ?, 'Active')")
            .bind(&now).bind(&now).execute(&pool).await.unwrap();
        fs::create_dir_all(root.join("Active")).unwrap();
        fs::create_dir_all(root.join("Unlinked")).unwrap();
        fs::write(root.join("Unlinked").join("notes.txt"), b"orphan").unwrap();

        let result = trash_orphan_folders_impl(
            &pool,
            &root,
            &["Active".into(), "../escape".into(), "Unlinked".into()],
        )
        .await
        .unwrap();
        assert_eq!(result.trashed, vec!["Unlinked"]);
        assert_eq!(result.failed.len(), 2);
        assert!(result.failed.iter().any(|(name, reason)| name == "Active" && reason.contains("active meeting")));
        assert!(result.failed.iter().any(|(name, reason)| name == "../escape" && reason == "Invalid folder path"));
        assert!(!root.join("Unlinked").exists());
        assert!(root.join("Active").exists());
    }

    #[tokio::test]
    async fn test_import_orphan_folder_preserves_metadata_and_transcript_fields() {
        let tmp = tempdir().unwrap();
        let root = tmp.path().join("recordings");
        fs::create_dir_all(&root).unwrap();
        let pool = setup_test_pool(tmp.path()).await;
        let folder = root.join("Quarterly Review_2026-12-08");
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join("metadata.json"), br#"{"meeting_name":"  Quarterly Review  ","duration_seconds":30.0}"#).unwrap();
        fs::write(
            folder.join("transcripts.json"),
            br#"{"segments":[{"id":"segment-1","text":"  Confirm launch date.  ","timestamp":"00:04","audio_start_time":3.5,"audio_end_time":6.5,"duration":3.0},{"transcript":"Owner will update the plan.","display_time":"00:09","audio_end_time":12.0},{"text":"   "}]}"#,
        )
        .unwrap();

        let imported = import_orphan_folder_impl(&pool, &root, "Quarterly Review_2026-12-08")
            .await
            .unwrap();
        let meeting_id = imported["meetingId"].as_str().unwrap();
        assert_eq!(imported["title"], "Quarterly Review");
        assert_eq!(imported["folderPath"], "Quarterly Review");
        assert_eq!(imported["segmentsCount"], 2);
        assert_eq!(imported["durationSeconds"], 30.0);
        assert!(!folder.exists());

        let meeting = sqlx::query("SELECT title, folder_path, duration FROM meetings WHERE id = ?")
            .bind(meeting_id)
            .fetch_one(&pool)
            .await
            .unwrap();
        use sqlx::Row;
        assert_eq!(meeting.get::<String, _>("title"), "Quarterly Review");
        assert_eq!(meeting.get::<String, _>("folder_path"), "Quarterly Review");
        assert_eq!(meeting.get::<f64, _>("duration"), 30.0);

        let transcripts = sqlx::query("SELECT id, transcript, timestamp, audio_start_time, audio_end_time, duration FROM transcripts WHERE meeting_id = ? ORDER BY rowid")
            .bind(meeting_id).fetch_all(&pool).await.unwrap();
        assert_eq!(transcripts.len(), 2);
        assert_eq!(transcripts[0].get::<String, _>("id"), "segment-1");
        assert_eq!(transcripts[0].get::<String, _>("transcript"), "Confirm launch date.");
        assert_eq!(transcripts[0].get::<String, _>("timestamp"), "00:04");
        assert_eq!(transcripts[1].get::<String, _>("transcript"), "Owner will update the plan.");
        assert_eq!(transcripts[1].get::<String, _>("timestamp"), "00:09");
        assert_eq!(transcripts[1].get::<f64, _>("audio_start_time"), 2.0);
        assert_eq!(transcripts[1].get::<f64, _>("audio_end_time"), 12.0);
        assert_eq!(transcripts[1].get::<f64, _>("duration"), 10.0);

        let metadata: serde_json::Value = serde_json::from_slice(&fs::read(root.join("Quarterly Review").join("metadata.json")).unwrap()).unwrap();
        assert_eq!(metadata["title"], "Quarterly Review");
        assert_eq!(metadata["meeting_name"], "Quarterly Review");
        let initialized: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM summary_processes WHERE meeting_id = ?")
            .bind(meeting_id).fetch_one(&pool).await.unwrap();
        assert_eq!(initialized, 1);

        let duplicate = import_orphan_folder_impl(&pool, &root, "Quarterly Review").await.unwrap_err();
        assert!(duplicate.contains("already linked"));
    }

    #[tokio::test]
    async fn test_import_orphan_folder_requires_content_and_creates_placeholder_for_audio_only() {
        let tmp = tempdir().unwrap();
        let root = tmp.path().join("recordings");
        fs::create_dir_all(&root).unwrap();
        let pool = setup_test_pool(tmp.path()).await;
        let empty = root.join("Empty");
        fs::create_dir_all(&empty).unwrap();
        assert!(import_orphan_folder_impl(&pool, &root, "Empty").await.unwrap_err().contains("neither audio nor transcript"));
        assert!(import_orphan_folder_impl(&pool, &root, "Missing").await.unwrap_err().contains("does not exist"));
        assert!(import_orphan_folder_impl(&pool, &root, "../outside").await.is_err());

        let audio_only = root.join("Audio Only_2026-12-08");
        fs::create_dir_all(&audio_only).unwrap();
        fs::write(audio_only.join("audio.wav"), b"audio").unwrap();
        fs::write(audio_only.join("metadata.json"), b"malformed json").unwrap();
        fs::write(audio_only.join("transcripts.json"), b"[]").unwrap();

        let imported = import_orphan_folder_impl(&pool, &root, "Audio Only_2026-12-08")
            .await
            .unwrap();
        assert_eq!(imported["title"], "Audio Only");
        assert_eq!(imported["segmentsCount"], 0);
        assert_eq!(imported["durationSeconds"], 0.0);
        let transcript: String = sqlx::query_scalar("SELECT transcript FROM transcripts WHERE meeting_id = ?")
            .bind(imported["meetingId"].as_str().unwrap())
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(transcript, "[Imported audio folder without transcript segments]");
        assert!(root.join("Audio Only").join("metadata.json").exists());
    }
}
