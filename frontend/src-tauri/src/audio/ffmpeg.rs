// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use flate2::read::GzDecoder;
use futures_util::StreamExt;
use log::{info, warn};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs::{self, File, OpenOptions};
use std::io::{Cursor, Read, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock, RwLock};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};

pub const AUDIO_CONVERTER_NEEDED_MESSAGE: &str =
    "Audio converter needed. Download Audio tools in Settings to import video and this audio format.";

const MANIFEST_JSON: &str = include_str!("../../ffmpeg-sources.json");

static APP_DATA_DIR: OnceLock<PathBuf> = OnceLock::new();

pub fn init_app_data_dir(path: PathBuf) {
    let _ = APP_DATA_DIR.set(path);
}

pub fn get_app_data_dir() -> Option<PathBuf> {
    APP_DATA_DIR
        .get()
        .cloned()
        .or_else(|| dirs::data_dir().map(|d| d.join("ai.minomeet.desktop")))
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FfmpegManifest {
    pub targets: HashMap<String, FfmpegTargetSpec>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FfmpegTargetSpec {
    pub url: String,
    pub archive_type: String,
    pub archive_sha256: String,
    pub binary_sha256: Option<String>,
    pub sidecar_name: String,
    pub runtime_binary_name: String,
    pub version: String,
    pub license: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FfmpegSource {
    Sidecar,
    AppData,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FfmpegRuntimeStatus {
    pub ffmpeg_ok: bool,
    pub resolved_path: Option<String>,
    pub source: Option<FfmpegSource>,
    pub version: Option<String>,
    pub is_lgpl: Option<bool>,
    pub status: String, // "idle" | "downloading" | "paused" | "verifying" | "ready" | "error"
    pub progress: u8,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub error: Option<String>,
}

impl Default for FfmpegRuntimeStatus {
    fn default() -> Self {
        Self {
            ffmpeg_ok: false,
            resolved_path: None,
            source: None,
            version: None,
            is_lgpl: None,
            status: "idle".to_string(),
            progress: 0,
            downloaded_bytes: 0,
            total_bytes: 0,
            error: None,
        }
    }
}

pub struct FfmpegStatusState {
    pub status: Arc<RwLock<FfmpegRuntimeStatus>>,
    pub cancel_flag: Arc<AtomicBool>,
    pub pause_flag: Arc<AtomicBool>,
    pub is_downloading: Arc<AtomicBool>,
}

impl Default for FfmpegStatusState {
    fn default() -> Self {
        Self {
            status: Arc::new(RwLock::new(FfmpegRuntimeStatus::default())),
            cancel_flag: Arc::new(AtomicBool::new(false)),
            pause_flag: Arc::new(AtomicBool::new(false)),
            is_downloading: Arc::new(AtomicBool::new(false)),
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum FfmpegDownloadOutcome {
    Installed(PathBuf),
    Paused { downloaded_bytes: u64, total_bytes: u64 },
    Cancelled,
}

pub fn load_ffmpeg_manifest() -> Result<FfmpegManifest, String> {
    serde_json::from_str(MANIFEST_JSON)
        .map_err(|e| format!("Invalid ffmpeg-sources.json manifest: {}", e))
}

pub fn current_target_triple() -> &'static str {
    #[cfg(all(target_os = "macos", target_arch = "aarch64"))]
    {
        "aarch64-apple-darwin"
    }
    #[cfg(all(target_os = "macos", target_arch = "x86_64"))]
    {
        "x86_64-apple-darwin"
    }
    #[cfg(all(target_os = "windows", target_arch = "x86_64"))]
    {
        "x86_64-pc-windows-msvc"
    }
    #[cfg(all(target_os = "linux", target_arch = "x86_64"))]
    {
        "x86_64-unknown-linux-gnu"
    }
    #[cfg(all(target_os = "linux", target_arch = "aarch64"))]
    {
        "aarch64-unknown-linux-gnu"
    }
}

pub fn current_target_spec() -> Result<FfmpegTargetSpec, String> {
    let manifest = load_ffmpeg_manifest()?;
    let triple = current_target_triple();
    manifest
        .targets
        .get(triple)
        .cloned()
        .ok_or_else(|| format!("No LGPL FFmpeg configuration for target '{}'", triple))
}

pub fn runtime_binary_filename() -> &'static str {
    if cfg!(windows) {
        "ffmpeg.exe"
    } else {
        "ffmpeg"
    }
}

fn sidecar_binary_filename() -> String {
    format!("ffmpeg-{}", current_target_triple())
        + if cfg!(windows) { ".exe" } else { "" }
}

/// Pure single-source resolver checking:
/// 1. Bundled sidecar next to the executable (or macOS `.app/Contents/Resources`)
/// 2. User-downloaded copy under `<app_data_dir>/ffmpeg/ffmpeg[.exe]`
///
/// Never checks hardcoded system paths (`/opt/homebrew`, `PATH`, or `~/.local/bin`).
pub fn resolve_ffmpeg_path_in(
    exe_dir: Option<&Path>,
    app_data_dir: Option<&Path>,
) -> Option<(PathBuf, FfmpegSource)> {
    let bin_name = runtime_binary_filename();
    let triple_name = sidecar_binary_filename();

    if let Some(dir) = exe_dir {
        let mut sidecar_candidates = vec![dir.join(bin_name), dir.join(&triple_name)];

        #[cfg(target_os = "macos")]
        if let Some(contents_dir) = dir.parent() {
            let resources = contents_dir.join("Resources");
            sidecar_candidates.push(resources.join(bin_name));
            sidecar_candidates.push(resources.join("binaries").join(bin_name));
            sidecar_candidates.push(resources.join("binaries").join(&triple_name));
        }

        for candidate in sidecar_candidates {
            if candidate.is_file() {
                return Some((candidate, FfmpegSource::Sidecar));
            }
        }
    }

    if let Some(data_dir) = app_data_dir {
        let app_data_bin = data_dir.join("ffmpeg").join(bin_name);
        if app_data_bin.is_file() {
            return Some((app_data_bin, FfmpegSource::AppData));
        }
    }

    None
}

/// Resolves the active FFmpeg executable path via the single resolver.
/// In debug/test cargo runs where `target/debug` does not copy `externalBin`,
/// falls back to the manifest `binaries/ffmpeg-<triple>` sidecar after checking
/// the executable directory and `app_data_dir`.
pub fn resolve_ffmpeg_with_source() -> Option<(PathBuf, FfmpegSource)> {
    let current_exe = std::env::current_exe().ok();
    let exe_dir = current_exe.as_deref().and_then(|p| p.parent());
    let app_data = get_app_data_dir();

    if let Some(found) = resolve_ffmpeg_path_in(exe_dir, app_data.as_deref()) {
        return Some(found);
    }

    #[cfg(any(debug_assertions, test))]
    {
        let dev_sidecar = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("binaries")
            .join(sidecar_binary_filename());
        if dev_sidecar.is_file() {
            return Some((dev_sidecar, FfmpegSource::Sidecar));
        }
    }

    None
}

pub fn find_ffmpeg_path() -> Option<PathBuf> {
    resolve_ffmpeg_with_source().map(|(path, _)| path)
}

pub fn verify_ffmpeg_executable(path: &Path) -> Result<(String, bool), String> {
    if !path.is_file() {
        return Err(format!("FFmpeg binary not found at {}", path.display()));
    }

    let mut cmd = Command::new(path);
    cmd.arg("-version")
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let output = cmd
        .output()
        .map_err(|e| format!("Failed executing ffmpeg -version: {}", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!(
            "ffmpeg -version exited with {}: {}",
            output.status,
            stderr.trim()
        ));
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let version = stdout
        .lines()
        .next()
        .unwrap_or("ffmpeg")
        .trim()
        .to_string();
    let is_lgpl = !stdout.contains("--enable-gpl");

    Ok((version, is_lgpl))
}

pub fn evaluate_ffmpeg_runtime(
    resolved: Option<(PathBuf, FfmpegSource)>,
) -> FfmpegRuntimeStatus {
    match resolved {
        Some((path, source)) => match verify_ffmpeg_executable(&path) {
            Ok((version, is_lgpl)) => FfmpegRuntimeStatus {
                ffmpeg_ok: true,
                resolved_path: Some(path.to_string_lossy().into_owned()),
                source: Some(source),
                version: Some(version),
                is_lgpl: Some(is_lgpl),
                status: "ready".to_string(),
                progress: 100,
                downloaded_bytes: 0,
                total_bytes: 0,
                error: None,
            },
            Err(err) => {
                warn!("FFmpeg binary {} failed runtime check: {}", path.display(), err);
                FfmpegRuntimeStatus {
                    ffmpeg_ok: false,
                    resolved_path: Some(path.to_string_lossy().into_owned()),
                    source: Some(source),
                    version: None,
                    is_lgpl: None,
                    status: "idle".to_string(),
                    progress: 0,
                    downloaded_bytes: 0,
                    total_bytes: 0,
                    error: Some(err),
                }
            }
        },
        None => FfmpegRuntimeStatus::default(),
    }
}

pub fn run_startup_ffmpeg_check(state: &FfmpegStatusState) -> FfmpegRuntimeStatus {
    let status = evaluate_ffmpeg_runtime(resolve_ffmpeg_with_source());
    info!(
        "FFmpeg startup check: ffmpeg_ok={}, source={:?}, version={:?}",
        status.ffmpeg_ok, status.source, status.version
    );
    if let Ok(mut guard) = state.status.write() {
        *guard = status.clone();
    }
    status
}

fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    digest.iter().map(|b| format!("{:02x}", b)).collect()
}

fn ensure_executable_permissions(binary_path: &Path) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Ok(file) = File::open(binary_path) {
            if let Ok(meta) = file.metadata() {
                let mut perms = meta.permissions();
                perms.set_mode(0o755);
                let _ = fs::set_permissions(binary_path, perms);
            }
        }
    }
    #[cfg(not(unix))]
    {
        let _ = binary_path;
    }
}

fn extract_binary_from_archive(
    archive_bytes: &[u8],
    spec: &FfmpegTargetSpec,
) -> Result<Vec<u8>, String> {
    match spec.archive_type.as_str() {
        "gz" => {
            let mut decoder = GzDecoder::new(Cursor::new(archive_bytes));
            let mut out = Vec::new();
            decoder
                .read_to_end(&mut out)
                .map_err(|e| format!("Failed decompressing Audio tools archive: {}", e))?;
            Ok(out)
        }
        "zip" => {
            let mut archive = zip::ZipArchive::new(Cursor::new(archive_bytes))
                .map_err(|e| format!("Failed opening Audio tools zip archive: {}", e))?;
            for idx in 0..archive.len() {
                let mut file = archive
                    .by_index(idx)
                    .map_err(|e| format!("Failed reading zip entry: {}", e))?;
                if file.is_dir() {
                    continue;
                }
                let Some(entry_path) = file.enclosed_name() else {
                    continue;
                };
                let matches_name = entry_path
                    .file_name()
                    .and_then(|n| n.to_str())
                    == Some(spec.runtime_binary_name.as_str());
                if matches_name {
                    let mut out = Vec::new();
                    file.read_to_end(&mut out)
                        .map_err(|e| format!("Failed extracting Audio tools binary: {}", e))?;
                    return Ok(out);
                }
            }
            Err(format!(
                "Could not find '{}' inside downloaded zip archive",
                spec.runtime_binary_name
            ))
        }
        "tar.xz" => {
            let xz_decoder = xz2::read::XzDecoder::new(Cursor::new(archive_bytes));
            let mut archive = tar::Archive::new(xz_decoder);
            let entries = archive
                .entries()
                .map_err(|e| format!("Failed reading Audio tools tar.xz archive: {}", e))?;
            for entry in entries {
                let mut entry = entry.map_err(|e| format!("Invalid archive entry: {}", e))?;
                if !entry.header().entry_type().is_file() {
                    continue;
                }
                let entry_path = entry
                    .path()
                    .map_err(|e| format!("Invalid archive path: {}", e))?;
                let matches_name = entry_path.file_name().and_then(|n| n.to_str())
                    == Some(spec.runtime_binary_name.as_str());
                if matches_name {
                    let mut out = Vec::new();
                    entry
                        .read_to_end(&mut out)
                        .map_err(|e| format!("Failed reading Audio tools binary: {}", e))?;
                    return Ok(out);
                }
            }
            Err(format!(
                "Could not find '{}' inside downloaded tar.xz archive",
                spec.runtime_binary_name
            ))
        }
        other => Err(format!("Unsupported archive type '{}'", other)),
    }
}

pub async fn download_and_install_ffmpeg_from_spec<FProgress>(
    spec: &FfmpegTargetSpec,
    ffmpeg_dir: &Path,
    cancel_flag: &AtomicBool,
    pause_flag: &AtomicBool,
    mut on_progress: FProgress,
) -> Result<FfmpegDownloadOutcome, String>
where
    FProgress: FnMut(u64, u64),
{
    fs::create_dir_all(ffmpeg_dir)
        .map_err(|e| format!("Failed creating Audio tools directory: {}", e))?;

    let part_path = ffmpeg_dir.join(format!("{}.part", spec.runtime_binary_name));
    let dest_path = ffmpeg_dir.join(&spec.runtime_binary_name);

    let existing_len = fs::metadata(&part_path).map(|m| m.len()).unwrap_or(0);

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(300))
        .build()
        .map_err(|e| format!("Failed creating download client: {}", e))?;

    let mut request = client.get(&spec.url);
    if existing_len > 0 {
        request = request.header(reqwest::header::RANGE, format!("bytes={}-", existing_len));
    }

    let response = request
        .send()
        .await
        .map_err(|e| format!("Network error downloading Audio tools: {}", e))?;

    let status = response.status();
    if status == reqwest::StatusCode::RANGE_NOT_SATISFIABLE {
        let _ = fs::remove_file(&part_path);
        return Err("Partial download state expired; please retry download.".to_string());
    }
    if !status.is_success() {
        return Err(format!("Download failed with HTTP status {}", status));
    }

    let is_resumed = status == reqwest::StatusCode::PARTIAL_CONTENT && existing_len > 0;
    let mut downloaded = if is_resumed { existing_len } else { 0 };
    let total_bytes = if is_resumed {
        response
            .content_length()
            .map(|len| existing_len + len)
            .unwrap_or(existing_len)
    } else {
        response.content_length().unwrap_or(0)
    };

    let mut part_file = if is_resumed {
        OpenOptions::new()
            .create(true)
            .append(true)
            .open(&part_path)
            .map_err(|e| format!("Failed opening partial download file: {}", e))?
    } else {
        OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .open(&part_path)
            .map_err(|e| format!("Failed creating partial download file: {}", e))?
    };

    on_progress(downloaded, total_bytes);

    let mut stream = response.bytes_stream();
    while let Some(chunk_res) = stream.next().await {
        if cancel_flag.load(Ordering::SeqCst) {
            drop(part_file);
            let _ = fs::remove_file(&part_path);
            return Ok(FfmpegDownloadOutcome::Cancelled);
        }
        if pause_flag.load(Ordering::SeqCst) {
            let _ = part_file.flush();
            return Ok(FfmpegDownloadOutcome::Paused {
                downloaded_bytes: downloaded,
                total_bytes,
            });
        }

        let chunk = chunk_res.map_err(|e| format!("Download stream interrupted: {}", e))?;
        part_file
            .write_all(&chunk)
            .map_err(|e| format!("Failed writing Audio tools download: {}", e))?;
        downloaded += chunk.len() as u64;
        on_progress(downloaded, total_bytes);
    }

    part_file
        .flush()
        .map_err(|e| format!("Failed flushing downloaded Audio tools archive: {}", e))?;
    drop(part_file);

    if cancel_flag.load(Ordering::SeqCst) {
        let _ = fs::remove_file(&part_path);
        return Ok(FfmpegDownloadOutcome::Cancelled);
    }

    let archive_bytes = fs::read(&part_path)
        .map_err(|e| format!("Failed reading downloaded archive: {}", e))?;
    let actual_sha = sha256_hex(&archive_bytes);
    if actual_sha != spec.archive_sha256 {
        let _ = fs::remove_file(&part_path);
        return Err(format!(
            "Checksum verification failed for Audio tools archive (expected {}, got {})",
            spec.archive_sha256, actual_sha
        ));
    }

    let binary_bytes = extract_binary_from_archive(&archive_bytes, spec)?;
    if let Some(expected_bin_sha) = &spec.binary_sha256 {
        let actual_bin_sha = sha256_hex(&binary_bytes);
        if actual_bin_sha != *expected_bin_sha {
            let _ = fs::remove_file(&part_path);
            return Err(format!(
                "Checksum verification failed for Audio tools binary (expected {}, got {})",
                expected_bin_sha, actual_bin_sha
            ));
        }
    }

    let tmp_bin = ffmpeg_dir.join(format!("{}.tmp", spec.runtime_binary_name));
    fs::write(&tmp_bin, &binary_bytes)
        .map_err(|e| format!("Failed writing Audio tools binary: {}", e))?;
    ensure_executable_permissions(&tmp_bin);
    fs::rename(&tmp_bin, &dest_path)
        .map_err(|e| format!("Failed installing Audio tools binary: {}", e))?;
    let _ = fs::remove_file(&part_path);

    verify_ffmpeg_executable(&dest_path)?;

    Ok(FfmpegDownloadOutcome::Installed(dest_path))
}

fn emit_status(app: &AppHandle, state: &FfmpegStatusState, status: FfmpegRuntimeStatus) {
    if let Ok(mut guard) = state.status.write() {
        *guard = status.clone();
    }
    let _ = app.emit("ffmpeg-download-progress", &status);
}

#[tauri::command]
pub fn get_ffmpeg_status(state: State<'_, FfmpegStatusState>) -> FfmpegRuntimeStatus {
    state
        .status
        .read()
        .map(|s| s.clone())
        .unwrap_or_default()
}

#[tauri::command]
pub fn recheck_ffmpeg_status(
    app: AppHandle,
    state: State<'_, FfmpegStatusState>,
) -> FfmpegRuntimeStatus {
    if let Ok(app_dir) = app.path().app_data_dir() {
        init_app_data_dir(app_dir);
    }
    let updated = run_startup_ffmpeg_check(&state);
    let _ = app.emit("ffmpeg-download-progress", &updated);
    updated
}

#[tauri::command]
pub async fn download_ffmpeg_tool(
    app: AppHandle,
    state: State<'_, FfmpegStatusState>,
) -> Result<FfmpegRuntimeStatus, String> {
    if state
        .is_downloading
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return Err("Audio tools download is already in progress.".to_string());
    }

    state.cancel_flag.store(false, Ordering::SeqCst);
    state.pause_flag.store(false, Ordering::SeqCst);

    struct DownloadGuard(Arc<AtomicBool>);
    impl Drop for DownloadGuard {
        fn drop(&mut self) {
            self.0.store(false, Ordering::SeqCst);
        }
    }
    let _guard = DownloadGuard(state.is_downloading.clone());

    let app_data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Could not resolve app data directory: {}", e))?;
    init_app_data_dir(app_data_dir.clone());

    let spec = current_target_spec()?;
    let ffmpeg_dir = app_data_dir.join("ffmpeg");

    emit_status(
        &app,
        &state,
        FfmpegRuntimeStatus {
            ffmpeg_ok: false,
            resolved_path: None,
            source: None,
            version: None,
            is_lgpl: None,
            status: "downloading".to_string(),
            progress: 0,
            downloaded_bytes: 0,
            total_bytes: 0,
            error: None,
        },
    );

    let mut last_percent = 255u8;
    let outcome = download_and_install_ffmpeg_from_spec(
        &spec,
        &ffmpeg_dir,
        &state.cancel_flag,
        &state.pause_flag,
        |downloaded, total| {
            let pct = if total > 0 {
                ((downloaded as f64 / total as f64) * 100.0).min(99.0) as u8
            } else {
                0
            };
            if pct != last_percent || downloaded == total {
                last_percent = pct;
                emit_status(
                    &app,
                    &state,
                    FfmpegRuntimeStatus {
                        ffmpeg_ok: false,
                        resolved_path: None,
                        source: None,
                        version: None,
                        is_lgpl: None,
                        status: "downloading".to_string(),
                        progress: pct,
                        downloaded_bytes: downloaded,
                        total_bytes: total,
                        error: None,
                    },
                );
            }
        },
    )
    .await;

    match outcome {
        Ok(FfmpegDownloadOutcome::Installed(_)) => {
            let verified = run_startup_ffmpeg_check(&state);
            emit_status(&app, &state, verified.clone());
            Ok(verified)
        }
        Ok(FfmpegDownloadOutcome::Paused {
            downloaded_bytes,
            total_bytes,
        }) => {
            let pct = if total_bytes > 0 {
                ((downloaded_bytes as f64 / total_bytes as f64) * 100.0).min(99.0) as u8
            } else {
                0
            };
            let paused_status = FfmpegRuntimeStatus {
                ffmpeg_ok: false,
                resolved_path: None,
                source: None,
                version: None,
                is_lgpl: None,
                status: "paused".to_string(),
                progress: pct,
                downloaded_bytes,
                total_bytes,
                error: None,
            };
            emit_status(&app, &state, paused_status.clone());
            Ok(paused_status)
        }
        Ok(FfmpegDownloadOutcome::Cancelled) => {
            let idle = FfmpegRuntimeStatus::default();
            emit_status(&app, &state, idle.clone());
            Ok(idle)
        }
        Err(err) => {
            let err_status = FfmpegRuntimeStatus {
                ffmpeg_ok: false,
                resolved_path: None,
                source: None,
                version: None,
                is_lgpl: None,
                status: "error".to_string(),
                progress: 0,
                downloaded_bytes: 0,
                total_bytes: 0,
                error: Some(err.clone()),
            };
            emit_status(&app, &state, err_status);
            Err(err)
        }
    }
}

#[tauri::command]
pub fn pause_ffmpeg_download(state: State<'_, FfmpegStatusState>) {
    state.pause_flag.store(true, Ordering::SeqCst);
}

#[tauri::command]
pub fn cancel_ffmpeg_download(app: AppHandle, state: State<'_, FfmpegStatusState>) {
    state.cancel_flag.store(true, Ordering::SeqCst);
    state.pause_flag.store(false, Ordering::SeqCst);
    if !state.is_downloading.load(Ordering::SeqCst) {
        if let Ok(app_dir) = app.path().app_data_dir() {
            let part_path = app_dir
                .join("ffmpeg")
                .join(format!("{}.part", runtime_binary_filename()));
            let _ = fs::remove_file(part_path);
        }
        emit_status(&app, &state, FfmpegRuntimeStatus::default());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::write::GzEncoder;
    use flate2::Compression;
    use tempfile::TempDir;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    fn create_fake_executable(path: &Path) {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        #[cfg(windows)]
        {
            fs::write(path, b"@echo ffmpeg version 8.1.3-lgpl\r\n").unwrap();
        }
        #[cfg(not(windows))]
        {
            fs::write(path, "#!/bin/sh\necho 'ffmpeg version 8.1.2'\n").unwrap();
            ensure_executable_permissions(path);
        }
    }

    #[test]
    fn test_resolver_prefers_sidecar_over_app_data_and_handles_missing() {
        let temp = TempDir::new().unwrap();
        let exe_dir = temp.path().join("exe");
        let app_data = temp.path().join("app_data");
        fs::create_dir_all(&exe_dir).unwrap();
        fs::create_dir_all(&app_data).unwrap();

        // Missing in both locations
        assert_eq!(resolve_ffmpeg_path_in(Some(&exe_dir), Some(&app_data)), None);
        let missing_eval = evaluate_ffmpeg_runtime(None);
        assert!(!missing_eval.ffmpeg_ok);

        // App-data only
        let app_data_bin = app_data.join("ffmpeg").join(runtime_binary_filename());
        create_fake_executable(&app_data_bin);
        assert_eq!(
            resolve_ffmpeg_path_in(Some(&exe_dir), Some(&app_data)),
            Some((app_data_bin.clone(), FfmpegSource::AppData))
        );

        // Sidecar added -> wins over app-data
        let sidecar_bin = exe_dir.join(runtime_binary_filename());
        create_fake_executable(&sidecar_bin);
        assert_eq!(
            resolve_ffmpeg_path_in(Some(&exe_dir), Some(&app_data)),
            Some((sidecar_bin, FfmpegSource::Sidecar))
        );
    }

    #[test]
    fn test_manifest_lists_all_five_lgpl_targets() {
        let manifest = load_ffmpeg_manifest().unwrap();
        for triple in [
            "aarch64-apple-darwin",
            "x86_64-apple-darwin",
            "x86_64-pc-windows-msvc",
            "x86_64-unknown-linux-gnu",
            "aarch64-unknown-linux-gnu",
        ] {
            let spec = manifest
                .targets
                .get(triple)
                .unwrap_or_else(|| panic!("missing manifest target {}", triple));
            assert!(spec.license.starts_with("LGPL"));
            assert_eq!(spec.archive_sha256.len(), 64);
        }
    }

    #[test]
    fn test_runtime_verification_reports_license_and_execution_errors() {
        let temp = TempDir::new().unwrap();
        let gpl_bin = temp.path().join("ffmpeg-gpl");
        #[cfg(not(windows))]
        {
            fs::write(&gpl_bin, "#!/bin/sh\necho 'ffmpeg version 8.1.2 --enable-gpl'\n").unwrap();
            ensure_executable_permissions(&gpl_bin);
            let (version, is_lgpl) = verify_ffmpeg_executable(&gpl_bin).unwrap();
            assert_eq!(version, "ffmpeg version 8.1.2 --enable-gpl");
            assert!(!is_lgpl);

            let failed_bin = temp.path().join("ffmpeg-failed");
            fs::write(&failed_bin, "#!/bin/sh\necho 'invalid build' >&2\nexit 9\n").unwrap();
            ensure_executable_permissions(&failed_bin);
            let error = verify_ffmpeg_executable(&failed_bin).unwrap_err();
            assert!(error.contains("exited with"));
            assert!(error.contains("invalid build"));

            let missing = temp.path().join("missing-ffmpeg");
            assert!(verify_ffmpeg_executable(&missing).unwrap_err().contains("not found"));
            let invalid_status = evaluate_ffmpeg_runtime(Some((failed_bin, FfmpegSource::AppData)));
            assert!(!invalid_status.ffmpeg_ok);
            assert_eq!(invalid_status.status, "idle");
            assert!(invalid_status.error.is_some());
        }
    }

    #[test]
    fn test_zip_extraction_skips_traversal_entries_and_finds_runtime_binary() {
        let mut writer = zip::ZipWriter::new(Cursor::new(Vec::new()));
        let options = zip::write::SimpleFileOptions::default();
        writer.start_file("../ffmpeg", options).unwrap();
        writer.write_all(b"untrusted traversal entry").unwrap();
        writer.start_file("bin/ffmpeg", options).unwrap();
        writer.write_all(b"verified ffmpeg payload").unwrap();
        let archive = writer.finish().unwrap().into_inner();

        let spec = FfmpegTargetSpec {
            url: String::new(),
            archive_type: "zip".into(),
            archive_sha256: String::new(),
            binary_sha256: None,
            sidecar_name: String::new(),
            runtime_binary_name: "ffmpeg".into(),
            version: "test".into(),
            license: "LGPL-2.1".into(),
        };
        assert_eq!(extract_binary_from_archive(&archive, &spec).unwrap(), b"verified ffmpeg payload");

        let missing_spec = FfmpegTargetSpec {
            runtime_binary_name: "ffprobe".into(),
            ..spec
        };
        assert!(extract_binary_from_archive(&archive, &missing_spec)
            .unwrap_err()
            .contains("Could not find 'ffprobe'"));
    }

    #[test]
    fn test_gzip_and_tar_xz_extractors_select_the_named_runtime_binary() {
        let binary = b"verified ffmpeg payload";
        let mut encoder = GzEncoder::new(Vec::new(), Compression::default());
        encoder.write_all(binary).unwrap();
        let gzip = encoder.finish().unwrap();
        let gzip_spec = FfmpegTargetSpec {
            url: String::new(),
            archive_type: "gz".into(),
            archive_sha256: String::new(),
            binary_sha256: None,
            sidecar_name: String::new(),
            runtime_binary_name: "ffmpeg".into(),
            version: "test".into(),
            license: "LGPL-2.1".into(),
        };
        assert_eq!(extract_binary_from_archive(&gzip, &gzip_spec).unwrap(), binary);
        assert!(extract_binary_from_archive(b"invalid gzip", &gzip_spec)
            .unwrap_err()
            .contains("Failed decompressing"));

        let mut xz = xz2::write::XzEncoder::new(Vec::new(), 6);
        {
            let mut archive = tar::Builder::new(&mut xz);
            let mut header = tar::Header::new_gnu();
            header.set_size(binary.len() as u64);
            header.set_mode(0o755);
            header.set_cksum();
            archive
                .append_data(&mut header, "bundle/bin/ffmpeg", &binary[..])
                .unwrap();
            archive.finish().unwrap();
        }
        let tar_xz = xz.finish().unwrap();
        let tar_spec = FfmpegTargetSpec {
            archive_type: "tar.xz".into(),
            ..gzip_spec.clone()
        };
        assert_eq!(extract_binary_from_archive(&tar_xz, &tar_spec).unwrap(), binary);

        let unsupported = FfmpegTargetSpec {
            archive_type: "rar".into(),
            ..gzip_spec
        };
        assert!(extract_binary_from_archive(&[], &unsupported)
            .unwrap_err()
            .contains("Unsupported archive type 'rar'"));
    }

    #[tokio::test]
    async fn test_download_installs_only_the_archive_and_binary_that_match_their_checksums() {
        let temp = TempDir::new().unwrap();
        let binary = b"#!/bin/sh\necho 'ffmpeg version 8.1.2'\n";
        let mut encoder = GzEncoder::new(Vec::new(), Compression::default());
        encoder.write_all(binary).unwrap();
        let archive = encoder.finish().unwrap();
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let response_archive = archive.clone();
        let server = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut request = [0_u8; 1024];
            let _ = socket.read(&mut request).await.unwrap();
            let header = format!(
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                response_archive.len()
            );
            socket.write_all(header.as_bytes()).await.unwrap();
            socket.write_all(&response_archive).await.unwrap();
        });

        let spec = FfmpegTargetSpec {
            url: format!("http://{addr}/ffmpeg.gz"),
            archive_type: "gz".into(),
            archive_sha256: sha256_hex(&archive),
            binary_sha256: Some(sha256_hex(binary)),
            sidecar_name: runtime_binary_filename().into(),
            runtime_binary_name: runtime_binary_filename().into(),
            version: "8.1.2".into(),
            license: "LGPL-2.1".into(),
        };
        let cancel = AtomicBool::new(false);
        let pause = AtomicBool::new(false);
        let progress = Arc::new(std::sync::Mutex::new(Vec::new()));
        let progress_sink = Arc::clone(&progress);
        let outcome = download_and_install_ffmpeg_from_spec(
            &spec,
            temp.path(),
            &cancel,
            &pause,
            move |downloaded, total| progress_sink.lock().unwrap().push((downloaded, total)),
        )
        .await
        .unwrap();
        server.await.unwrap();

        let installed = temp.path().join(runtime_binary_filename());
        assert_eq!(outcome, FfmpegDownloadOutcome::Installed(installed.clone()));
        assert_eq!(fs::read(&installed).unwrap(), binary);
        assert!(verify_ffmpeg_executable(&installed).is_ok());
        assert!(!temp
            .path()
            .join(format!("{}.part", runtime_binary_filename()))
            .exists());
        let progress = progress.lock().unwrap();
        assert_eq!(progress.first(), Some(&(0, archive.len() as u64)));
        assert_eq!(progress.last(), Some(&(archive.len() as u64, archive.len() as u64)));
    }

    #[tokio::test]
    async fn test_download_rejects_bad_checksum() {
        let temp = TempDir::new().unwrap();
        let payload = b"corrupted payload";
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();

        tokio::spawn(async move {
            if let Ok((mut socket, _)) = listener.accept().await {
                let mut buf = [0u8; 1024];
                let _ = socket.read(&mut buf).await;
                let resp = format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    payload.len()
                );
                let _ = socket.write_all(resp.as_bytes()).await;
                let _ = socket.write_all(payload).await;
            }
        });

        let spec = FfmpegTargetSpec {
            url: format!("http://{}/ffmpeg.gz", addr),
            archive_type: "gz".to_string(),
            archive_sha256: "0".repeat(64),
            binary_sha256: None,
            sidecar_name: runtime_binary_filename().to_string(),
            runtime_binary_name: runtime_binary_filename().to_string(),
            version: "8.1.2".to_string(),
            license: "LGPL-2.1".to_string(),
        };

        let cancel = AtomicBool::new(false);
        let pause = AtomicBool::new(false);
        let err = download_and_install_ffmpeg_from_spec(
            &spec,
            temp.path(),
            &cancel,
            &pause,
            |_, _| {},
        )
        .await
        .unwrap_err();

        assert!(err.contains("Checksum verification failed"));
        assert!(!temp.path().join(runtime_binary_filename()).exists());
    }

    #[tokio::test]
    async fn test_download_resumes_from_part_file_with_range_header() {
        let temp = TempDir::new().unwrap();
        let script_bytes = b"#!/bin/sh\necho 'ffmpeg version 8.1.2'\n";

        let mut encoder = GzEncoder::new(Vec::new(), Compression::default());
        encoder.write_all(script_bytes).unwrap();
        let gz_bytes = encoder.finish().unwrap();
        let split = gz_bytes.len() / 2;

        // Pre-write first half as .part
        let part_path = temp
            .path()
            .join(format!("{}.part", runtime_binary_filename()));
        fs::write(&part_path, &gz_bytes[..split]).unwrap();

        let archive_sha = sha256_hex(&gz_bytes);
        let binary_sha = sha256_hex(script_bytes);

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let remaining = gz_bytes[split..].to_vec();
        let total = gz_bytes.len();

        tokio::spawn(async move {
            if let Ok((mut socket, _)) = listener.accept().await {
                let mut buf = [0u8; 2048];
                let n = socket.read(&mut buf).await.unwrap();
                let req = String::from_utf8_lossy(&buf[..n]);
                assert!(
                    req.contains(&format!("bytes={}-", split))
                        || req.to_ascii_lowercase().contains(&format!("range: bytes={}-", split)),
                    "Expected Range header, got:\n{}",
                    req
                );
                let header = format!(
                    "HTTP/1.1 206 Partial Content\r\nContent-Range: bytes {}-{}/{}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    split,
                    total - 1,
                    total,
                    remaining.len()
                );
                let _ = socket.write_all(header.as_bytes()).await;
                let _ = socket.write_all(&remaining).await;
            }
        });

        let spec = FfmpegTargetSpec {
            url: format!("http://{}/ffmpeg.gz", addr),
            archive_type: "gz".to_string(),
            archive_sha256: archive_sha,
            binary_sha256: Some(binary_sha),
            sidecar_name: runtime_binary_filename().to_string(),
            runtime_binary_name: runtime_binary_filename().to_string(),
            version: "8.1.2".to_string(),
            license: "LGPL-2.1".to_string(),
        };

        let cancel = AtomicBool::new(false);
        let pause = AtomicBool::new(false);
        let outcome = download_and_install_ffmpeg_from_spec(
            &spec,
            temp.path(),
            &cancel,
            &pause,
            |_, _| {},
        )
        .await
        .unwrap();

        let expected_dest = temp.path().join(runtime_binary_filename());
        assert_eq!(outcome, FfmpegDownloadOutcome::Installed(expected_dest.clone()));
        assert!(expected_dest.exists());
        assert!(!part_path.exists());
    }
}
