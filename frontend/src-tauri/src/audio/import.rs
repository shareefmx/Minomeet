// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

// Audio file import module - allows importing external audio and video files as new meetings

use crate::api::TranscriptSegment;
use crate::audio::decoder::{decode_audio_file, decode_audio_file_cancellable};
use crate::audio::vad::get_speech_chunks_with_progress;
use crate::config::{DEFAULT_PARAKEET_MODEL, DEFAULT_WHISPER_MODEL};
use crate::database::repositories::meeting::MeetingsRepository;
use crate::parakeet_engine::ParakeetEngine;
use crate::state::AppState;
use crate::whisper_engine::WhisperEngine;
use anyhow::{anyhow, Result};
use log::{error, info, warn};
use once_cell::sync::Lazy;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tauri_plugin_dialog::DialogExt;
use uuid::Uuid;

use super::common::{create_transcript_segments, split_segment_at_silence, write_transcripts_json};
use super::constants::{AUDIO_EXTENSIONS, VIDEO_EXTENSIONS};

/// VAD redemption time in milliseconds - bridges natural pauses in speech
const VAD_REDEMPTION_TIME_MS: u32 = 2000;

/// Maximum file size: 20GB (prevents OOM and excessive processing time)
const MAX_FILE_SIZE_BYTES: u64 = 20 * 1024 * 1024 * 1024; // 20GB

/// Explicit lifecycle states for an import job
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ImportStage {
    Queued,
    Preparing,
    ExtractingAudio,
    Decoding,
    DetectingSpeech,
    Transcribing,
    Saving,
    Summarizing,
    Done,
    DoneWithWarnings,
    Failed,
    Cancelled,
}

impl ImportStage {
    pub fn as_str(&self) -> &'static str {
        match self {
            ImportStage::Queued => "queued",
            ImportStage::Preparing => "preparing",
            ImportStage::ExtractingAudio => "extracting_audio",
            ImportStage::Decoding => "decoding",
            ImportStage::DetectingSpeech => "detecting_speech",
            ImportStage::Transcribing => "transcribing",
            ImportStage::Saving => "saving",
            ImportStage::Summarizing => "summarizing",
            ImportStage::Done => "done",
            ImportStage::DoneWithWarnings => "done_with_warnings",
            ImportStage::Failed => "failed",
            ImportStage::Cancelled => "cancelled",
        }
    }
}

/// Stage definition with fixed weights summing to 100
#[derive(Debug, Clone)]
pub struct StageWeight {
    pub stage: ImportStage,
    pub label: &'static str,
    pub weight: u32,
}

/// Compute pipeline stage weights based on file type and auto-summarize setting.
/// All combinations sum to exactly 100.
pub fn get_pipeline_stages(is_video: bool, _auto_summarize: bool) -> Vec<StageWeight> {
    if is_video {
        vec![
            StageWeight { stage: ImportStage::Preparing, label: "Prepare", weight: 2 },
            StageWeight { stage: ImportStage::ExtractingAudio, label: "Extract audio", weight: 12 },
            StageWeight { stage: ImportStage::Decoding, label: "Decode", weight: 8 },
            StageWeight { stage: ImportStage::DetectingSpeech, label: "Detect speech", weight: 8 },
            StageWeight { stage: ImportStage::Transcribing, label: "Transcribe", weight: 65 },
            StageWeight { stage: ImportStage::Saving, label: "Save", weight: 5 },
        ]
    } else {
        vec![
            StageWeight { stage: ImportStage::Preparing, label: "Prepare", weight: 2 },
            StageWeight { stage: ImportStage::Decoding, label: "Decode", weight: 10 },
            StageWeight { stage: ImportStage::DetectingSpeech, label: "Detect speech", weight: 12 },
            StageWeight { stage: ImportStage::Transcribing, label: "Transcribe", weight: 71 },
            StageWeight { stage: ImportStage::Saving, label: "Save", weight: 5 },
        ]
    }
}

/// Comprehensive progress model emitted in every event and returned by status query
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportProgressPayload {
    pub job_id: String,
    pub stage: String,
    pub phase: String,
    pub stage_index: usize,
    pub stage_count: usize,
    pub stage_percent: u32,
    pub phase_percent: u32,
    pub overall_percent: u32,
    pub elapsed_ms: u64,
    pub eta_ms: Option<u64>,
    pub model_id: String,
    pub model_name: String,
    pub message: String,
    // Legacy support fields
    pub progress_percentage: u32,
    pub elapsed_seconds: f64,
}

/// Legacy progress struct kept for backwards-compatibility
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImportProgress {
    pub stage: String,
    pub progress_percentage: u32,
    pub message: String,
    pub elapsed_seconds: f64,
}

/// Information about a selected audio/video file
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AudioFileInfo {
    pub path: String,
    pub filename: String,
    pub duration_seconds: f64,
    pub size_bytes: u64,
    pub format: String,
}

/// RAII guard to ensure temporary files are deleted on drop
pub struct TempFileGuard(pub PathBuf);

impl Drop for TempFileGuard {
    fn drop(&mut self) {
        if self.0.exists() {
            let _ = std::fs::remove_file(&self.0);
        }
    }
}

/// Result of import
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
    pub job_id: String,
    pub meeting_id: String,
    pub title: String,
    pub segments_count: usize,
    pub duration_seconds: f64,
    pub summary_status: String,
    pub summary_reason: Option<String>,
    pub summary_error: Option<crate::summary::ai_provider_store::SummaryError>,
    pub warning: Option<String>,
}

/// Error during import
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportError {
    pub job_id: String,
    pub error: String,
}

/// Warning emitted during import (non-fatal)
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportWarning {
    pub job_id: String,
    pub warning: String,
    pub details: Option<String>,
}

/// Response when import is started
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImportStarted {
    pub message: String,
}

/// Per-job active handle tracking resources, cancellation, and progress
pub struct ActiveJobHandle {
    pub job_id: String,
    pub cancellation_token: Arc<AtomicBool>,
    pub child_pid: Arc<Mutex<Option<u32>>>,
    pub temp_files: Arc<Mutex<Vec<PathBuf>>>,
    pub meeting_folder: Arc<Mutex<Option<PathBuf>>>,
    pub meeting_id: Arc<Mutex<Option<String>>>,
    pub last_payload: Arc<Mutex<Option<ImportProgressPayload>>>,
}

static ACTIVE_IMPORT_JOBS: Lazy<Mutex<HashMap<String, Arc<ActiveJobHandle>>>> =
    Lazy::new(|| Mutex::new(HashMap::new()));

/// Tracker calculating monotonic progress across stages
#[derive(Clone)]
pub struct ProgressTracker {
    pub stages: Vec<StageWeight>,
    pub current_stage_idx: usize,
    pub last_overall_percent: u32,
    pub start_instant: std::time::Instant,
    pub job_id: String,
    pub model_id: String,
    pub model_name: String,
}

impl ProgressTracker {
    pub fn new(
        job_id: String,
        is_video: bool,
        auto_summarize: bool,
        model_id: String,
        model_name: String,
    ) -> Self {
        let stages = get_pipeline_stages(is_video, auto_summarize);
        Self {
            stages,
            current_stage_idx: 0,
            last_overall_percent: 0,
            start_instant: std::time::Instant::now(),
            job_id,
            model_id,
            model_name,
        }
    }

    pub fn set_stage(&mut self, stage: &ImportStage) {
        if let Some(pos) = self.stages.iter().position(|s| &s.stage == stage) {
            self.current_stage_idx = pos;
        }
    }

    pub fn make_payload(
        &mut self,
        stage: ImportStage,
        stage_percent: u32,
        message: &str,
        eta_ms: Option<u64>,
    ) -> ImportProgressPayload {
        self.set_stage(&stage);
        let stage_count = self.stages.len();
        let stage_idx_1based = self.current_stage_idx + 1;

        let base_weight: u32 = self.stages[..self.current_stage_idx]
            .iter()
            .map(|s| s.weight)
            .sum();
        let current_stage_weight = self
            .stages
            .get(self.current_stage_idx)
            .map(|s| s.weight)
            .unwrap_or(0);
        let added_weight = ((stage_percent.min(100) as f32 / 100.0) * current_stage_weight as f32)
            .round() as u32;

        let mut computed_overall = base_weight + added_weight;

        // Cap at 99 while still running or done with warnings; 100 only in Done state
        if stage == ImportStage::Done {
            computed_overall = 100;
        } else {
            // Preserves truthful weighted percent (e.g. 95% if summarize failed)
            computed_overall = computed_overall.min(99);
        }

        // Monotonic guarantee
        if computed_overall < self.last_overall_percent {
            computed_overall = self.last_overall_percent;
        } else {
            self.last_overall_percent = computed_overall;
        }

        let elapsed_ms = self.start_instant.elapsed().as_millis() as u64;
        let elapsed_seconds = self.start_instant.elapsed().as_secs_f64();

        ImportProgressPayload {
            job_id: self.job_id.clone(),
            stage: stage.as_str().to_string(),
            phase: stage.as_str().to_string(),
            stage_index: stage_idx_1based,
            stage_count,
            stage_percent: stage_percent.min(100),
            phase_percent: stage_percent.min(100),
            overall_percent: computed_overall,
            elapsed_ms,
            eta_ms,
            model_id: self.model_id.clone(),
            model_name: self.model_name.clone(),
            message: message.to_string(),
            progress_percentage: computed_overall,
            elapsed_seconds,
        }
    }
}

/// Helper to emit progress and update active job payload
fn emit_stage_progress<R: Runtime>(
    app: &AppHandle<R>,
    tracker: &mut ProgressTracker,
    job_handle: &Arc<ActiveJobHandle>,
    stage: ImportStage,
    stage_percent: u32,
    message: &str,
    eta_ms: Option<u64>,
) {
    let payload = tracker.make_payload(stage.clone(), stage_percent, message, eta_ms);

    if let Ok(mut lock) = job_handle.last_payload.lock() {
        *lock = Some(payload.clone());
    }

    let _ = app.emit("import-progress", &payload);

    // Also emit legacy payload for any old listeners
    let _ = app.emit(
        "import-progress-legacy",
        ImportProgress {
            stage: stage.as_str().to_string(),
            progress_percentage: payload.overall_percent,
            message: message.to_string(),
            elapsed_seconds: payload.elapsed_seconds,
        },
    );
}

/// Helper to emit progress through a single shared monotonic tracker
fn emit_shared_progress<R: Runtime>(
    app: &AppHandle<R>,
    tracker_shared: &Arc<Mutex<ProgressTracker>>,
    job_handle: &Arc<ActiveJobHandle>,
    stage: ImportStage,
    stage_percent: u32,
    message: &str,
    eta_ms: Option<u64>,
) {
    if let Ok(mut tracker) = tracker_shared.lock() {
        emit_stage_progress(app, &mut *tracker, job_handle, stage, stage_percent, message, eta_ms);
    }
}

/// Race an async future against the atomic cancellation token so in-flight engine
/// calls abort promptly (within <=100ms) instead of hanging until completion.
async fn await_cancellable<F, T>(fut: F, cancel_token: &Arc<AtomicBool>) -> Result<T>
where
    F: std::future::Future<Output = Result<T>>,
{
    tokio::pin!(fut);
    let mut ticker = tokio::time::interval(std::time::Duration::from_millis(80));
    loop {
        if cancel_token.load(Ordering::SeqCst) {
            return Err(anyhow!("Import cancelled"));
        }
        tokio::select! {
            res = &mut fut => return res,
            _ = ticker.tick() => {
                if cancel_token.load(Ordering::SeqCst) {
                    return Err(anyhow!("Import cancelled"));
                }
            }
        }
    }
}

/// Check if import is currently in progress
pub fn is_import_in_progress() -> bool {
    let jobs = ACTIVE_IMPORT_JOBS.lock().unwrap();
    !jobs.is_empty()
}

/// Cancel ongoing import
pub fn cancel_import() {
    let jobs = ACTIVE_IMPORT_JOBS.lock().unwrap();
    for job in jobs.values() {
        job.cancellation_token.store(true, Ordering::SeqCst);
        if let Ok(guard) = job.child_pid.lock() {
            if let Some(pid) = *guard {
                kill_pid(pid);
            }
        }
    }
}

/// Helper to kill child PID cross-platform
fn kill_pid(pid: u32) {
    #[cfg(unix)]
    {
        let _ = std::process::Command::new("kill")
            .args(["-9", &pid.to_string()])
            .output();
    }
    #[cfg(windows)]
    {
        let _ = std::process::Command::new("taskkill")
            .args(["/F", "/PID", &pid.to_string()])
            .output();
    }
}

/// Check if a file is a video or contains a video stream
pub fn has_video_stream(path: &Path) -> bool {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_lowercase())
        .unwrap_or_default();

    if VIDEO_EXTENSIONS.contains(&ext.as_str()) {
        return true;
    }

    if ext == "mp4" {
        if let Some(ffmpeg_path) = crate::audio::ffmpeg::find_ffmpeg_path() {
            if let Some(path_str) = path.to_str() {
                let mut cmd = std::process::Command::new(ffmpeg_path);
                cmd.args(["-i", path_str])
                    .stdin(std::process::Stdio::null())
                    .stdout(std::process::Stdio::piped())
                    .stderr(std::process::Stdio::piped());

                #[cfg(target_os = "windows")]
                {
                    use std::os::windows::process::CommandExt;
                    cmd.creation_flags(0x08000000);
                }

                if let Ok(output) = cmd.output() {
                    let stderr = String::from_utf8_lossy(&output.stderr);
                    if stderr.contains("Video:") {
                        return true;
                    }
                }
            }
        }
    }

    false
}

/// Verify FFmpeg is available before inspecting or converting media that requires it.
pub(crate) fn ensure_ffmpeg_for_media<F>(path: &Path, resolver: F) -> Result<()>
where
    F: FnOnce() -> Option<PathBuf>,
{
    let is_mp4 = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("mp4"))
        .unwrap_or(false);
    if (is_mp4 || has_video_stream(path) || super::decoder::needs_ffmpeg_conversion(path))
        && resolver().is_none()
    {
        return Err(anyhow!(
            "{}",
            crate::audio::ffmpeg::AUDIO_CONVERTER_NEEDED_MESSAGE
        ));
    }
    Ok(())
}

/// Check if an audio/video file contains an audio stream
pub fn has_audio_stream(path: &Path) -> bool {
    if let Some(ffmpeg_path) = crate::audio::ffmpeg::find_ffmpeg_path() {
        if let Some(path_str) = path.to_str() {
            let mut cmd = std::process::Command::new(ffmpeg_path);
            cmd.args(["-i", path_str])
                .stdin(std::process::Stdio::null())
                .stdout(std::process::Stdio::piped())
                .stderr(std::process::Stdio::piped());

            #[cfg(target_os = "windows")]
            {
                use std::os::windows::process::CommandExt;
                cmd.creation_flags(0x08000000);
            }

            if let Ok(output) = cmd.output() {
                let stderr = String::from_utf8_lossy(&output.stderr);
                return stderr.contains("Audio: ");
            }
        }
    }
    false
}

/// Extract media duration using FFmpeg
pub fn extract_duration_with_ffmpeg(path: &Path) -> Result<f64> {
    let ffmpeg_path = crate::audio::ffmpeg::find_ffmpeg_path()
        .ok_or_else(|| anyhow!("{}", crate::audio::ffmpeg::AUDIO_CONVERTER_NEEDED_MESSAGE))?;

    let path_str = path.to_str().ok_or_else(|| anyhow!("Invalid path"))?;
    let mut cmd = std::process::Command::new(ffmpeg_path);
    cmd.args(["-i", path_str])
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }

    let output = cmd
        .output()
        .map_err(|e| anyhow!("Failed to execute FFmpeg probe: {}", e))?;
    let stderr = String::from_utf8_lossy(&output.stderr);

    if let Some(pos) = stderr.find("Duration: ") {
        let after = &stderr[pos + 10..];
        if let Some(comma_pos) = after.find(',') {
            let dur_str = after[..comma_pos].trim();
            let parts: Vec<&str> = dur_str.split(':').collect();
            if parts.len() == 3 {
                let hours: f64 = parts[0].parse().unwrap_or(0.0);
                let mins: f64 = parts[1].parse().unwrap_or(0.0);
                let secs: f64 = parts[2].parse().unwrap_or(0.0);
                let total = hours * 3600.0 + mins * 60.0 + secs;
                if total > 0.0 {
                    return Ok(total);
                }
            }
        }
    }

    Err(anyhow!("Could not extract duration from FFmpeg output"))
}

/// Extract clean 16 kHz mono WAV audio from video file with cooperative cancellation
pub fn extract_audio_from_video(
    source_path: &Path,
    dest_audio_path: &Path,
) -> Result<()> {
    let dummy_cancel = Arc::new(AtomicBool::new(false));
    let dummy_pid = Arc::new(Mutex::new(None));
    extract_audio_from_video_cancellable(source_path, dest_audio_path, &dummy_cancel, &dummy_pid)
}

/// Extract clean 16 kHz mono WAV audio with explicit cancellation token and child PID tracking
pub fn extract_audio_from_video_cancellable(
    source_path: &Path,
    dest_audio_path: &Path,
    cancellation_token: &Arc<AtomicBool>,
    child_pid_slot: &Arc<Mutex<Option<u32>>>,
) -> Result<()> {
    let ffmpeg_path = crate::audio::ffmpeg::find_ffmpeg_path()
        .ok_or_else(|| anyhow!("{}", crate::audio::ffmpeg::AUDIO_CONVERTER_NEEDED_MESSAGE))?;

    if !has_audio_stream(source_path) {
        return Err(anyhow!("This video has no audio track"));
    }

    let source_str = source_path
        .to_str()
        .ok_or_else(|| anyhow!("Invalid source path"))?;
    let dest_str = dest_audio_path
        .to_str()
        .ok_or_else(|| anyhow!("Invalid destination path"))?;

    info!(
        "Converting video to 16kHz mono WAV: {} -> {}",
        source_path.display(),
        dest_audio_path.display()
    );

    let mut cmd = std::process::Command::new(ffmpeg_path);
    cmd.args([
        "-i", source_str,
        "-vn",
        "-ac", "1",
        "-ar", "16000",
        "-c:a", "pcm_s16le",
        "-y",
        dest_str,
    ])
    .stdin(std::process::Stdio::null())
    .stdout(std::process::Stdio::null())
    .stderr(std::process::Stdio::piped());

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }

    let mut child = cmd.spawn().map_err(|e| anyhow!("Failed to spawn FFmpeg: {}", e))?;
    let pid = child.id();
    if let Ok(mut lock) = child_pid_slot.lock() {
        *lock = Some(pid);
    }

    let status = loop {
        if cancellation_token.load(Ordering::SeqCst) {
            let _ = child.kill();
            let _ = child.wait();
            if let Ok(mut lock) = child_pid_slot.lock() {
                *lock = None;
            }
            return Err(anyhow!("Import cancelled during audio extraction"));
        }
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) => std::thread::sleep(std::time::Duration::from_millis(50)),
            Err(e) => {
                if let Ok(mut lock) = child_pid_slot.lock() {
                    *lock = None;
                }
                return Err(anyhow!("Error waiting for FFmpeg: {}", e));
            }
        }
    };

    if let Ok(mut lock) = child_pid_slot.lock() {
        *lock = None;
    }

    if !status.success() {
        return Err(anyhow!("FFmpeg audio extraction failed with status {}", status));
    }

    if !dest_audio_path.exists() || std::fs::metadata(dest_audio_path)?.len() == 0 {
        return Err(anyhow!(
            "Video conversion resulted in an empty audio file. Please check if the video file contains an audio track."
        ));
    }

    info!(
        "Extracted audio from video successfully ({} bytes)",
        std::fs::metadata(dest_audio_path)?.len()
    );
    Ok(())
}

/// Validate an audio or video file and return its metadata
pub fn validate_audio_file(path: &Path) -> Result<AudioFileInfo> {
    if !path.exists() {
        return Err(anyhow!("File does not exist: {}", path.display()));
    }

    let metadata = std::fs::metadata(path)
        .map_err(|e| anyhow!("Cannot read file: {}", e))?;
    let size_bytes = metadata.len();

    if size_bytes == 0 {
        return Err(anyhow!("File is empty (0 bytes)"));
    }

    let extension = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_lowercase())
        .unwrap_or_default();

    if !AUDIO_EXTENSIONS.contains(&extension.as_str()) {
        return Err(anyhow!(
            "Unsupported format: .{}. Supported formats: {}",
            extension,
            AUDIO_EXTENSIONS.join(", ")
        ));
    }

    if size_bytes > MAX_FILE_SIZE_BYTES {
        return Err(anyhow!(
            "File too large: {:.2}GB. Maximum supported size is {}GB",
            size_bytes as f64 / (1024.0 * 1024.0 * 1024.0),
            MAX_FILE_SIZE_BYTES / (1024 * 1024 * 1024)
        ));
    }

    ensure_ffmpeg_for_media(path, crate::audio::ffmpeg::find_ffmpeg_path)?;

    let is_video = has_video_stream(path);
    if is_video && !has_audio_stream(path) {
        return Err(anyhow!("This video has no audio track"));
    }

    let filename = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Imported Media")
        .to_string();

    let duration_seconds = if is_video {
        match extract_duration_with_ffmpeg(path) {
            Ok(dur) => dur,
            Err(_) => match extract_duration_from_metadata(path) {
                Ok(dur) => dur,
                Err(e) => {
                    warn!("Video metadata extraction failed ({}), falling back to full decode", e);
                    let decoded = decode_audio_file(path)?;
                    decoded.duration_seconds
                }
            },
        }
    } else {
        match extract_duration_from_metadata(path) {
            Ok(duration) => duration,
            Err(_) => match extract_duration_with_ffmpeg(path) {
                Ok(dur) => dur,
                Err(e) => {
                    warn!("Audio metadata extraction failed ({}), falling back to full decode", e);
                    let decoded = decode_audio_file(path)?;
                    decoded.duration_seconds
                }
            },
        }
    };

    Ok(AudioFileInfo {
        path: path.to_string_lossy().to_string(),
        filename,
        duration_seconds,
        size_bytes,
        format: extension.to_uppercase(),
    })
}

/// Extract duration from audio file metadata without full decode
fn extract_duration_from_metadata(path: &Path) -> Result<f64> {
    use symphonia::core::formats::FormatOptions;
    use symphonia::core::io::MediaSourceStream;
    use symphonia::core::meta::MetadataOptions;
    use symphonia::core::probe::Hint;

    let file = std::fs::File::open(path)
        .map_err(|e| anyhow!("Failed to open audio file: {}", e))?;

    let mss = MediaSourceStream::new(Box::new(file), Default::default());

    let mut hint = Hint::new();
    if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
        hint.with_extension(ext);
    }

    let probed = symphonia::default::get_probe()
        .format(
            &hint,
            mss,
            &FormatOptions::default(),
            &MetadataOptions::default(),
        )
        .map_err(|e| anyhow!("Failed to probe audio format: {}", e))?;

    let format = probed.format;

    use symphonia::core::codecs::CODEC_TYPE_NULL;
    let track = format
        .tracks()
        .iter()
        .find(|t| t.codec_params.codec != CODEC_TYPE_NULL)
        .ok_or_else(|| anyhow!("No audio track found in file"))?;

    let sample_rate = track
        .codec_params
        .sample_rate
        .ok_or_else(|| anyhow!("Unknown sample rate"))?;

    let n_frames = track
        .codec_params
        .n_frames
        .ok_or_else(|| anyhow!("Frame count not available in metadata"))?;

    let duration_seconds = n_frames as f64 / sample_rate as f64;
    Ok(duration_seconds)
}

/// Helper to get real model id and model display name
fn resolve_model_info(model: Option<&str>, provider: Option<&str>) -> (String, String) {
    let raw_model = model.unwrap_or(DEFAULT_PARAKEET_MODEL);
    let is_parakeet = provider == Some("parakeet")
        || raw_model.to_lowercase().contains("parakeet")
        || raw_model.starts_with("parakeet");

    if is_parakeet {
        (
            "parakeet-tdt-0.6b-v3-int8".to_string(),
            "Parakeet TDT 0.6B v3 (FastConformer)".to_string(),
        )
    } else {
        let name = match raw_model {
            "whisper-tiny" => "Whisper tiny",
            "whisper-base" => "Whisper base",
            "whisper-small" => "Whisper small",
            "whisper-medium" => "Whisper medium",
            "whisper-large-v3-turbo" => "Whisper large-v3-turbo",
            _ => raw_model,
        };
        (raw_model.to_string(), name.to_string())
    }
}

/// Execute import pipeline with full state machine and real progress
async fn run_import_pipeline<R: Runtime>(
    app: AppHandle<R>,
    job_handle: Arc<ActiveJobHandle>,
    source_path: String,
    title: String,
    language: Option<String>,
    model: Option<String>,
    provider: Option<String>,
    auto_summarize: bool,
    _template_id: Option<String>,
    _summary_provider: Option<String>,
    _summary_model: Option<String>,
) -> Result<ImportResult> {
    let source = PathBuf::from(&source_path);
    if !source.exists() {
        return Err(anyhow!("Source file not found: {}", source.display()));
    }

    ensure_ffmpeg_for_media(&source, crate::audio::ffmpeg::find_ffmpeg_path)?;

    let is_video = has_video_stream(&source);
    if is_video && !has_audio_stream(&source) {
        return Err(anyhow!("This video has no audio track"));
    }

    let (model_id, model_name) = resolve_model_info(model.as_deref(), provider.as_deref());
    let use_parakeet = model_id.contains("parakeet") || provider.as_deref() == Some("parakeet");

    let tracker_shared = Arc::new(Mutex::new(ProgressTracker::new(
        job_handle.job_id.clone(),
        is_video,
        auto_summarize,
        model_id.clone(),
        model_name.clone(),
    )));

    // Stage 1: Preparing workspace
    emit_shared_progress(
        &app,
        &tracker_shared,
        &job_handle,
        ImportStage::Preparing,
        20,
        "Creating meeting workspace...",
        None,
    );

    if job_handle.cancellation_token.load(Ordering::SeqCst) {
        return Err(anyhow!("Import cancelled"));
    }

    let base_folder = crate::audio::storage::audio_dir(&app).await;
    let (meeting_folder, meeting_folder_rel) =
        crate::audio::meeting_folders::create_meeting_folder_for_title(&base_folder, &title, false)?;
    if let Ok(mut lock) = job_handle.meeting_folder.lock() {
        *lock = Some(meeting_folder.clone());
    }

    let dest_filename = if is_video {
        "audio.wav".to_string()
    } else {
        format!(
            "audio.{}",
            source
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or("mp3")
        )
    };
    let dest_path = meeting_folder.join(&dest_filename);

    // Video extraction or audio copy
    if is_video {
        emit_shared_progress(
            &app,
            &tracker_shared,
            &job_handle,
            ImportStage::ExtractingAudio,
            10,
            "Extracting audio track from video with FFmpeg...",
            None,
        );

        let temp_wav = std::env::temp_dir().join(format!("minomeet_extract_{}.wav", Uuid::new_v4()));
        if let Ok(mut lock) = job_handle.temp_files.lock() {
            lock.push(temp_wav.clone());
        }

        let src = source.clone();
        let tmp = temp_wav.clone();
        let cancel_tok = job_handle.cancellation_token.clone();
        let pid_slot = job_handle.child_pid.clone();

        tokio::task::spawn_blocking(move || {
            extract_audio_from_video_cancellable(&src, &tmp, &cancel_tok, &pid_slot)
        })
        .await
        .map_err(|e| anyhow!("Video conversion join error: {}", e))?
        .map_err(|e| anyhow!("Failed to extract audio from video: {}", e))?;

        if job_handle.cancellation_token.load(Ordering::SeqCst) {
            let _ = std::fs::remove_file(&temp_wav);
            return Err(anyhow!("Import cancelled"));
        }

        std::fs::copy(&temp_wav, &dest_path)
            .map_err(|e| anyhow!("Failed to save extracted audio into meeting directory: {}", e))?;
        let _ = std::fs::remove_file(&temp_wav);

        emit_shared_progress(
            &app,
            &tracker_shared,
            &job_handle,
            ImportStage::ExtractingAudio,
            100,
            "Audio track extracted successfully",
            None,
        );
    } else {
        emit_shared_progress(
            &app,
            &tracker_shared,
            &job_handle,
            ImportStage::Preparing,
            60,
            "Copying audio file into workspace...",
            None,
        );

        let src = source.clone();
        let dst = dest_path.clone();
        tokio::task::spawn_blocking(move || std::fs::copy(&src, &dst))
            .await
            .map_err(|e| anyhow!("Copy task join error: {}", e))?
            .map_err(|e| anyhow!("Failed to copy audio file: {}", e))?;

        emit_shared_progress(
            &app,
            &tracker_shared,
            &job_handle,
            ImportStage::Preparing,
            100,
            "Workspace initialized",
            None,
        );
    }

    if job_handle.cancellation_token.load(Ordering::SeqCst) {
        return Err(anyhow!("Import cancelled"));
    }

    // Stage: Decoding
    emit_shared_progress(
        &app,
        &tracker_shared,
        &job_handle,
        ImportStage::Decoding,
        5,
        "Decoding audio stream...",
        None,
    );

    let app_for_decode = app.clone();
    let job_for_decode = job_handle.clone();
    let tracker_decode_clone = Arc::clone(&tracker_shared);

    let decode_progress = Box::new(move |progress: u32, msg: &str| {
        emit_shared_progress(
            &app_for_decode,
            &tracker_decode_clone,
            &job_for_decode,
            ImportStage::Decoding,
            progress.min(80),
            msg,
            None,
        );
    });

    let path_for_decode = dest_path.clone();
    let cancel_for_decode = job_handle.cancellation_token.clone();
    let decoded = tokio::task::spawn_blocking(move || {
        decode_audio_file_cancellable(&path_for_decode, Some(decode_progress), Some(cancel_for_decode.as_ref()))
    })
    .await
    .map_err(|e| anyhow!("Decode task join error: {}", e))??;
    let duration_seconds = decoded.duration_seconds;

    if job_handle.cancellation_token.load(Ordering::SeqCst) {
        return Err(anyhow!("Import cancelled"));
    }

    // Resampling to 16kHz mono
    emit_shared_progress(
        &app,
        &tracker_shared,
        &job_handle,
        ImportStage::Decoding,
        85,
        "Resampling to 16 kHz mono format...",
        None,
    );

    let audio_samples = tokio::task::spawn_blocking(move || decoded.to_whisper_format())
        .await
        .map_err(|e| anyhow!("Resample task join error: {}", e))?;

    emit_shared_progress(
        &app,
        &tracker_shared,
        &job_handle,
        ImportStage::Decoding,
        100,
        "Audio decoded and resampled",
        None,
    );

    if job_handle.cancellation_token.load(Ordering::SeqCst) {
        return Err(anyhow!("Import cancelled"));
    }

    // Stage: Detecting speech (VAD)
    emit_shared_progress(
        &app,
        &tracker_shared,
        &job_handle,
        ImportStage::DetectingSpeech,
        10,
        "Running Voice Activity Detection...",
        None,
    );

    let app_for_vad = app.clone();
    let job_for_vad = job_handle.clone();
    let tracker_for_vad = Arc::clone(&tracker_shared);
    let cancel_for_vad = job_handle.cancellation_token.clone();

    let speech_segments = tokio::task::spawn_blocking(move || {
        get_speech_chunks_with_progress(
            &audio_samples,
            VAD_REDEMPTION_TIME_MS,
            move |vad_progress, segments_found| {
                emit_shared_progress(
                    &app_for_vad,
                    &tracker_for_vad,
                    &job_for_vad,
                    ImportStage::DetectingSpeech,
                    vad_progress,
                    &format!(
                        "Filtering speech... {}% ({} segments found)",
                        vad_progress, segments_found
                    ),
                    None,
                );
                !cancel_for_vad.load(Ordering::SeqCst)
            },
        )
    })
    .await
    .map_err(|e| anyhow!("VAD task panicked: {}", e))?
    .map_err(|e| anyhow!("VAD processing failed: {}", e))?;

    let total_vad_segments = speech_segments.len();
    info!("VAD detected {} speech segments", total_vad_segments);

    emit_shared_progress(
        &app,
        &tracker_shared,
        &job_handle,
        ImportStage::DetectingSpeech,
        100,
        &format!("Speech detected: {} segments found", total_vad_segments),
        None,
    );

    if job_handle.cancellation_token.load(Ordering::SeqCst) {
        return Err(anyhow!("Import cancelled"));
    }

    // Split large segments at silence boundaries for optimal transcription quality
    const MAX_SEGMENT_SAMPLES: usize = 25 * 16000;
    let mut processable_segments: Vec<crate::audio::vad::SpeechSegment> = Vec::new();
    for segment in &speech_segments {
        if segment.samples.len() > MAX_SEGMENT_SAMPLES {
            let sub_segments = split_segment_at_silence(segment, MAX_SEGMENT_SAMPLES);
            processable_segments.extend(sub_segments);
        } else {
            processable_segments.push(segment.clone());
        }
    }

    let processable_count = processable_segments.len();
    let total_speech_seconds: f64 = processable_segments
        .iter()
        .map(|s| (s.end_timestamp_ms - s.start_timestamp_ms) / 1000.0)
        .sum();

    // Stage: Transcription
    emit_shared_progress(
        &app,
        &tracker_shared,
        &job_handle,
        ImportStage::Transcribing,
        2,
        &format!("Initializing {} engine...", model_name),
        None,
    );

    let whisper_engine = if !use_parakeet && processable_count > 0 {
        Some(await_cancellable(get_or_init_whisper(&app, model.as_deref()), &job_handle.cancellation_token).await?)
    } else {
        None
    };
    let parakeet_engine = if use_parakeet && processable_count > 0 {
        Some(await_cancellable(get_or_init_parakeet(&app, model.as_deref()), &job_handle.cancellation_token).await?)
    } else {
        None
    };

    let mut all_transcripts: Vec<(String, f64, f64)> = Vec::new();
    let mut processed_speech_seconds: f64 = 0.0;
    let transcribe_start_instant = std::time::Instant::now();

    for (i, segment) in processable_segments.iter().enumerate() {
        if job_handle.cancellation_token.load(Ordering::SeqCst) {
            return Err(anyhow!("Import cancelled"));
        }

        let segment_duration_sec = (segment.end_timestamp_ms - segment.start_timestamp_ms) / 1000.0;
        let stage_pct = if total_speech_seconds > 0.0 {
            ((processed_speech_seconds / total_speech_seconds) * 100.0) as u32
        } else {
            ((i as f32 / processable_count.max(1) as f32) * 100.0) as u32
        };

        // Real ETA based on actual processing throughput
        let eta_ms = if processed_speech_seconds > 0.0 {
            let elapsed_ms = transcribe_start_instant.elapsed().as_millis() as f64;
            let ms_per_audio_sec = elapsed_ms / processed_speech_seconds;
            let remaining_secs = (total_speech_seconds - processed_speech_seconds).max(0.0);
            Some((remaining_secs * ms_per_audio_sec) as u64)
        } else {
            None
        };

        emit_shared_progress(
            &app,
            &tracker_shared,
            &job_handle,
            ImportStage::Transcribing,
            stage_pct.min(99),
            &format!(
                "Transcribing segment {} of {} ({:.1}s / {:.1}s)...",
                i + 1,
                processable_count,
                processed_speech_seconds,
                total_speech_seconds
            ),
            eta_ms,
        );

        if segment.samples.len() >= 1600 {
            let text = if use_parakeet {
                let engine = parakeet_engine.as_ref().unwrap();
                await_cancellable(
                    async {
                        engine
                            .transcribe_audio(segment.samples.clone())
                            .await
                            .map_err(|e| anyhow!("Parakeet error on segment {}: {}", i, e))
                    },
                    &job_handle.cancellation_token,
                )
                .await?
            } else {
                let engine = whisper_engine.as_ref().unwrap();
                let lang = language.clone();
                await_cancellable(
                    async move {
                        let (t, _, _) = engine
                            .transcribe_audio_with_confidence(segment.samples.clone(), lang)
                            .await
                            .map_err(|e| anyhow!("Whisper error on segment {}: {}", i, e))?;
                        Ok(t)
                    },
                    &job_handle.cancellation_token,
                )
                .await?
            };

            let trimmed = text.trim();
            if !trimmed.is_empty() {
                all_transcripts.push((trimmed.to_string(), segment.start_timestamp_ms, segment.end_timestamp_ms));
            }
        }

        processed_speech_seconds += segment_duration_sec;
    }

    emit_shared_progress(
        &app,
        &tracker_shared,
        &job_handle,
        ImportStage::Transcribing,
        100,
        &format!("Transcription finished: {} dialogue lines recognized", all_transcripts.len()),
        Some(0),
    );

    if job_handle.cancellation_token.load(Ordering::SeqCst) {
        return Err(anyhow!("Import cancelled"));
    }

    // Stage: Save (Atomic SQLite Transaction)
    emit_shared_progress(
        &app,
        &tracker_shared,
        &job_handle,
        ImportStage::Saving,
        20,
        "Saving meeting and transcript segments into SQLite...",
        None,
    );

    let has_speech = !all_transcripts.is_empty();
    let segments = create_transcript_segments(&all_transcripts);

    let app_state = app
        .try_state::<AppState>()
        .ok_or_else(|| anyhow!("App state not available"))?;

    if job_handle.cancellation_token.load(Ordering::SeqCst) {
        return Err(anyhow!("Import cancelled"));
    }

    let meeting_id = create_meeting_with_transcripts(
        app_state.db_manager.pool(),
        &title,
        &segments,
        meeting_folder_rel,
        has_speech,
    )
    .await?;

    if let Ok(mut lock) = job_handle.meeting_id.lock() {
        *lock = Some(meeting_id.clone());
    }

    // Write transcripts.json and metadata.json
    emit_shared_progress(
        &app,
        &tracker_shared,
        &job_handle,
        ImportStage::Saving,
        80,
        "Writing transcript files to disk...",
        None,
    );

    let _ = write_transcripts_json(&meeting_folder, &segments);
    let _ = write_import_metadata(
        &meeting_folder,
        &meeting_id,
        &title,
        duration_seconds,
        &dest_filename,
        "import",
        &model_id,
        &model_name,
    );

    if job_handle.cancellation_token.load(Ordering::SeqCst) {
        return Err(anyhow!("Import cancelled"));
    }

    // Emit explicit "import-saved" event
    let _ = app.emit(
        "import-saved",
        serde_json::json!({
            "jobId": job_handle.job_id,
            "meetingId": meeting_id,
            "segmentCount": segments.len(),
            "hasSpeech": has_speech,
        }),
    );

    // Stay below 100% until frontend naming/final state commits
    emit_shared_progress(
        &app,
        &tracker_shared,
        &job_handle,
        ImportStage::Saving,
        100,
        "Transcript saved — finalizing meeting...",
        None,
    );

    let summary_status = "skipped".to_string();
    let summary_reason = Some("Generate from Notes screen".to_string());
    let summary_error = None;
    let summary_warning = None;

    let result = ImportResult {
        job_id: job_handle.job_id.clone(),
        meeting_id,
        title,
        segments_count: segments.len(),
        duration_seconds,
        summary_status,
        summary_reason,
        summary_error,
        warning: summary_warning,
    };

    Ok(result)
}

/// Create a new meeting with transcripts in SQLite inside a single atomic transaction
async fn create_meeting_with_transcripts(
    pool: &sqlx::SqlitePool,
    title: &str,
    segments: &[TranscriptSegment],
    folder_path: String,
    has_speech: bool,
) -> Result<String> {
    let meeting_id = format!("meeting-{}", Uuid::new_v4());
    let now = chrono::Utc::now();

    let mut conn = pool.acquire().await.map_err(|e| anyhow!("DB acquire error: {}", e))?;
    let mut tx = sqlx::Connection::begin(&mut *conn)
        .await
        .map_err(|e| anyhow!("Failed to start transaction: {}", e))?;

    // Compute duration from last segment
    let meeting_duration_secs = if let Some(last) = segments.last() {
        let end = last.audio_end_time.unwrap_or(0.0);
        let start = last.audio_start_time.unwrap_or(0.0);
        let dur = last.duration.unwrap_or(0.0);
        if end > 0.0 {
            end
        } else if start > 0.0 || dur > 0.0 {
            start + dur
        } else {
            0.0
        }
    } else {
        0.0
    };

    // Insert meeting with duration column (with fallback for legacy schema)
    let insert_res = sqlx::query(
        "INSERT INTO meetings (id, title, created_at, updated_at, folder_path, duration)
         VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(&meeting_id)
    .bind(title)
    .bind(now)
    .bind(now)
    .bind(&folder_path)
    .bind(meeting_duration_secs)
    .execute(&mut *tx)
    .await;

    if insert_res.is_err() {
        sqlx::query(
            "INSERT INTO meetings (id, title, created_at, updated_at, folder_path)
             VALUES (?, ?, ?, ?, ?)",
        )
        .bind(&meeting_id)
        .bind(title)
        .bind(now)
        .bind(now)
        .bind(&folder_path)
        .execute(&mut *tx)
        .await
        .map_err(|e| anyhow!("Failed to create meeting row: {}", e))?;
    }

    // Insert transcripts
    if !has_speech {
        let note_id = format!("transcript-{}", Uuid::new_v4());
        sqlx::query(
            "INSERT INTO transcripts (id, meeting_id, transcript, timestamp, audio_start_time, audio_end_time, duration, speaker)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&note_id)
        .bind(&meeting_id)
        .bind("[No speech detected in audio recording]")
        .bind(now.to_rfc3339())
        .bind(0.0)
        .bind(0.0)
        .bind(0.0)
        .bind("")
        .execute(&mut *tx)
        .await
        .map_err(|e| anyhow!("Failed to insert placeholder transcript: {}", e))?;
    } else {
        for segment in segments {
            sqlx::query(
                "INSERT INTO transcripts (id, meeting_id, transcript, timestamp, audio_start_time, audio_end_time, duration, speaker)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            )
            .bind(&segment.id)
            .bind(&meeting_id)
            .bind(&segment.text)
            .bind(&segment.timestamp)
            .bind(segment.audio_start_time)
            .bind(segment.audio_end_time)
            .bind(segment.duration)
            .bind("")
            .execute(&mut *tx)
            .await
            .map_err(|e| anyhow!("Failed to insert transcript segment: {}", e))?;
        }
    }

    // Insert initial row in summary_processes so update_meeting_summary always succeeds
    let initial_status = if has_speech { "idle" } else { "not_generated" };
    let initial_error = if has_speech { None } else { Some("No speech detected in recording") };
    sqlx::query(
        "INSERT INTO summary_processes (meeting_id, status, created_at, updated_at, error)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(meeting_id) DO UPDATE SET
             status = excluded.status,
             updated_at = excluded.updated_at,
             error = excluded.error",
    )
    .bind(&meeting_id)
    .bind(initial_status)
    .bind(now)
    .bind(now)
    .bind(initial_error)
    .execute(&mut *tx)
    .await
    .map_err(|e| anyhow!("Failed to initialize summary_processes row: {}", e))?;

    tx.commit()
        .await
        .map_err(|e| anyhow!("Failed to commit meeting transaction: {}", e))?;

    let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM transcripts WHERE meeting_id = ?")
        .bind(&meeting_id)
        .fetch_one(pool)
        .await
        .map_err(|e| anyhow!("Failed to verify transcripts count: {}", e))?;

    info!(
        "Verified meeting '{}' with {} transcripts committed to SQLite",
        meeting_id, count
    );

    Ok(meeting_id)
}

/// Write metadata.json to a meeting folder
fn write_import_metadata(
    folder: &Path,
    meeting_id: &str,
    title: &str,
    duration_seconds: f64,
    audio_filename: &str,
    source: &str,
    model_id: &str,
    model_name: &str,
) -> Result<()> {
    let metadata_path = folder.join("metadata.json");
    let temp_path = folder.join(".metadata.json.tmp");
    let now = chrono::Utc::now().to_rfc3339();

    let json = serde_json::json!({
        "version": "1.0",
        "meeting_id": meeting_id,
        "meeting_name": title,
        "created_at": now,
        "completed_at": now,
        "duration_seconds": duration_seconds,
        "audio_file": audio_filename,
        "transcript_file": "transcripts.json",
        "status": "completed",
        "source": source,
        "model_id": model_id,
        "model_name": model_name
    });

    let json_string = serde_json::to_string_pretty(&json)?;
    std::fs::write(&temp_path, &json_string)?;
    std::fs::rename(&temp_path, &metadata_path)?;
    Ok(())
}

/// Get or initialize the Whisper engine
async fn get_or_init_whisper<R: Runtime>(
    app: &AppHandle<R>,
    requested_model: Option<&str>,
) -> Result<Arc<WhisperEngine>> {
    use crate::whisper_engine::commands::{whisper_init, WHISPER_ENGINE};

    let engine = {
        let guard = WHISPER_ENGINE.lock().unwrap_or_else(|e| e.into_inner());
        guard.as_ref().cloned()
    };

    let engine = match engine {
        Some(e) => e,
        None => {
            info!("Whisper engine not yet initialized, running whisper_init()");
            whisper_init().await.map_err(|e| anyhow!("Failed to initialize Whisper engine: {}", e))?;
            let guard = WHISPER_ENGINE.lock().unwrap_or_else(|e| e.into_inner());
            guard.as_ref().cloned().ok_or_else(|| anyhow!("Whisper engine not available after init"))?
        }
    };

    let target_model = match requested_model {
        Some(model) => model.to_string(),
        None => get_configured_model(app, "whisper").await?,
    };

    let current_model = engine.get_current_model().await;
    let needs_load = match &current_model {
        Some(loaded) => loaded != &target_model,
        None => true,
    };

    if needs_load {
        info!("Loading Whisper model '{}' (current: {:?})", target_model, current_model);
        if let Err(e) = engine.discover_models().await {
            warn!("Model discovery error (continuing): {}", e);
        }
        engine
            .load_model(&target_model)
            .await
            .map_err(|e| anyhow!("Failed to load model '{}': {}", target_model, e))?;
    }

    Ok(engine)
}

/// Get or initialize the Parakeet engine
async fn get_or_init_parakeet<R: Runtime>(
    app: &AppHandle<R>,
    requested_model: Option<&str>,
) -> Result<Arc<ParakeetEngine>> {
    use crate::parakeet_engine::commands::{parakeet_init, PARAKEET_ENGINE};

    let engine = {
        let guard = PARAKEET_ENGINE.lock().unwrap_or_else(|e| e.into_inner());
        guard.as_ref().cloned()
    };

    let engine = match engine {
        Some(e) => e,
        None => {
            info!("Parakeet engine not yet initialized, running parakeet_init()");
            parakeet_init().await.map_err(|e| anyhow!("Failed to initialize Parakeet engine: {}", e))?;
            let guard = PARAKEET_ENGINE.lock().unwrap_or_else(|e| e.into_inner());
            guard.as_ref().cloned().ok_or_else(|| anyhow!("Parakeet engine not available after init"))?
        }
    };

    let target_model = match requested_model {
        Some(model) => model.to_string(),
        None => get_configured_model(app, "parakeet").await?,
    };

    let current_model = engine.get_current_model().await;
    let needs_load = match &current_model {
        Some(loaded) => loaded != &target_model,
        None => true,
    };

    if needs_load {
        info!("Loading Parakeet model '{}' (current: {:?})", target_model, current_model);
        if let Err(e) = engine.discover_models().await {
            warn!("Model discovery error (continuing): {}", e);
        }
        engine
            .load_model(&target_model)
            .await
            .map_err(|e| anyhow!("Failed to load model '{}': {}", target_model, e))?;
    }

    Ok(engine)
}

/// Get configured model from database
async fn get_configured_model<R: Runtime>(app: &AppHandle<R>, provider_type: &str) -> Result<String> {
    let app_state = app
        .try_state::<AppState>()
        .ok_or_else(|| anyhow!("App state not available"))?;

    let result: Option<(String, String)> = sqlx::query_as(
        "SELECT provider, model FROM transcript_settings WHERE id = '1'",
    )
    .fetch_optional(app_state.db_manager.pool())
    .await
    .map_err(|e| anyhow!("Failed to query config: {}", e))?;

    match result {
        Some((provider, model)) => {
            if (provider_type == "whisper" && (provider == "localWhisper" || provider == "whisper"))
                || (provider_type == "parakeet" && provider == "parakeet")
            {
                Ok(model)
            } else {
                Ok(if provider_type == "parakeet" {
                    DEFAULT_PARAKEET_MODEL.to_string()
                } else {
                    DEFAULT_WHISPER_MODEL.to_string()
                })
            }
        }
        None => Ok(if provider_type == "parakeet" {
            DEFAULT_PARAKEET_MODEL.to_string()
        } else {
            DEFAULT_WHISPER_MODEL.to_string()
        }),
    }
}

// ============================================================================
// Tauri Commands
// ============================================================================

/// Primary async command to start an import job. Returns jobId immediately.
#[tauri::command]
pub async fn import_start<R: Runtime>(
    app: AppHandle<R>,
    source_path: String,
    title: String,
    language: Option<String>,
    model: Option<String>,
    provider: Option<String>,
    auto_summarize: Option<bool>,
    template_id: Option<String>,
    summary_provider: Option<String>,
    summary_model: Option<String>,
) -> Result<String, String> {
    let job_id = format!("job-{}", Uuid::new_v4());

    let handle = Arc::new(ActiveJobHandle {
        job_id: job_id.clone(),
        cancellation_token: Arc::new(AtomicBool::new(false)),
        child_pid: Arc::new(Mutex::new(None)),
        temp_files: Arc::new(Mutex::new(Vec::new())),
        meeting_folder: Arc::new(Mutex::new(None)),
        meeting_id: Arc::new(Mutex::new(None)),
        last_payload: Arc::new(Mutex::new(None)),
    });

    {
        let mut jobs = ACTIVE_IMPORT_JOBS.lock().unwrap();
        jobs.insert(job_id.clone(), handle.clone());
    }

    let app_clone = app.clone();
    let job_id_clone = job_id.clone();
    let handle_clone = handle.clone();
    let use_parakeet = provider.as_deref() == Some("parakeet")
        || model.as_deref().map(|m| m.to_lowercase().contains("parakeet")).unwrap_or(false);

    tauri::async_runtime::spawn(async move {
        let result = run_import_pipeline(
            app_clone.clone(),
            handle_clone.clone(),
            source_path,
            title,
            language,
            model,
            provider,
            auto_summarize.unwrap_or(true),
            template_id,
            summary_provider,
            summary_model,
        )
        .await;

        super::common::unload_engine_after_batch(use_parakeet).await;

        // Cleanup from active jobs
        {
            let mut jobs = ACTIVE_IMPORT_JOBS.lock().unwrap();
            jobs.remove(&job_id_clone);
        }

        match result {
            Ok(res) => {
                let _ = app_clone.emit(
                    "import-complete",
                    serde_json::json!({
                        "jobId": res.job_id,
                        "meetingId": res.meeting_id,
                        "title": res.title,
                        "segmentsCount": res.segments_count,
                        "durationSeconds": res.duration_seconds,
                        "summaryStatus": res.summary_status,
                        "summaryReason": res.summary_reason,
                        "summaryError": res.summary_error,
                        "warning": res.warning,
                        // legacy compatibility
                        "meeting_id": res.meeting_id,
                        "segments_count": res.segments_count,
                        "duration_seconds": res.duration_seconds,
                    }),
                );
            }
            Err(e) => {
                let err_msg = e.to_string();
                if handle_clone.cancellation_token.load(Ordering::SeqCst) || err_msg.contains("cancelled") {
                    info!("Import job {} was cancelled: {}", job_id_clone, err_msg);

                    // Clean up partial folder and DB
                    let meeting_id_opt = handle_clone.meeting_id.lock().ok().and_then(|mut lock| lock.take());
                    let meeting_folder_opt = handle_clone.meeting_folder.lock().ok().and_then(|mut lock| lock.take());

                    if let Some(ref mid) = meeting_id_opt {
                        if let Some(state) = app_clone.try_state::<AppState>() {
                            let _ = MeetingsRepository::delete_meeting(state.db_manager.pool(), mid).await;
                        }
                    }
                    if let Some(ref folder) = meeting_folder_opt {
                        let _ = std::fs::remove_dir_all(folder);
                    }

                    let _ = app_clone.emit(
                        "import-cancelled",
                        serde_json::json!({
                            "jobId": job_id_clone,
                            "message": "Import cancelled by user"
                        }),
                    );
                } else {
                    error!("Import job {} failed: {}", job_id_clone, err_msg);
                    let _ = app_clone.emit(
                        "import-error",
                        serde_json::json!({
                            "jobId": job_id_clone,
                            "error": err_msg
                        }),
                    );
                }
            }
        }
    });

    Ok(job_id)
}

/// Cancel import job by id or all active jobs
#[tauri::command]
pub async fn import_cancel(job_id: Option<String>) -> Result<(), String> {
    let mut target_jobs: Vec<Arc<ActiveJobHandle>> = Vec::new();
    {
        let jobs = ACTIVE_IMPORT_JOBS.lock().unwrap();
        if let Some(ref id) = job_id {
            if let Some(j) = jobs.get(id) {
                target_jobs.push(j.clone());
            }
        } else {
            for j in jobs.values() {
                target_jobs.push(j.clone());
            }
        }
    }

    if target_jobs.is_empty() {
        return Ok(());
    }

    for job in target_jobs {
        job.cancellation_token.store(true, Ordering::SeqCst);
        if let Ok(guard) = job.child_pid.lock() {
            if let Some(pid) = *guard {
                kill_pid(pid);
            }
        }
        if let Ok(files) = job.temp_files.lock() {
            for f in files.iter() {
                if f.exists() {
                    let _ = std::fs::remove_file(f);
                }
            }
        }
    }

    Ok(())
}

/// Query current progress status of an import job
#[tauri::command]
pub async fn import_status(job_id: String) -> Result<Option<ImportProgressPayload>, String> {
    let jobs = ACTIVE_IMPORT_JOBS.lock().unwrap();
    if let Some(job) = jobs.get(&job_id) {
        if let Ok(guard) = job.last_payload.lock() {
            return Ok(guard.clone());
        }
    }
    Ok(None)
}

/// Select an audio file and validate it
#[tauri::command]
pub async fn select_and_validate_audio_command<R: Runtime>(
    app: AppHandle<R>,
) -> Result<Option<AudioFileInfo>, String> {
    info!("Opening file dialog for audio import");

    let app_clone = app.clone();
    let file_path = tokio::task::spawn_blocking(move || {
        app_clone
            .dialog()
            .file()
            .add_filter("Audio & Video Files", &AUDIO_EXTENSIONS.iter().map(|s| *s).collect::<Vec<_>>())
            .add_filter("Audio Files", &["mp4", "m4a", "wav", "mp3", "flac", "ogg", "aac", "opus", "aiff", "wma"])
            .add_filter("Video Files", &["mp4", "mov", "mkv", "webm", "avi", "wmv", "m4v", "flv", "3gp", "ts", "mts", "m2ts", "ogv"])
            .blocking_pick_file()
    })
    .await
    .map_err(|e| format!("File dialog task failed: {}", e))?;

    match file_path {
        Some(path) => {
            let path_str = path.to_string();
            info!("User selected: {}", path_str);

            match validate_audio_file(Path::new(&path_str)) {
                Ok(info) => Ok(Some(info)),
                Err(e) => {
                    error!("Validation failed: {}", e);
                    Err(e.to_string())
                }
            }
        }
        None => {
            info!("User cancelled file selection");
            Ok(None)
        }
    }
}

/// Validate an audio file from a given path (for drag-drop)
#[tauri::command]
pub async fn validate_audio_file_command(path: String) -> Result<AudioFileInfo, String> {
    info!("Validating audio file: {}", path);
    validate_audio_file(Path::new(&path)).map_err(|e| e.to_string())
}

/// Legacy command alias for start_import_audio_command
#[tauri::command]
pub async fn start_import_audio_command<R: Runtime>(
    app: AppHandle<R>,
    source_path: String,
    title: String,
    language: Option<String>,
    model: Option<String>,
    provider: Option<String>,
) -> Result<ImportStarted, String> {
    import_start(
        app,
        source_path,
        title,
        language,
        model,
        provider,
        Some(true),
        None,
        None,
        None,
    )
    .await
    .map(|id| ImportStarted {
        message: format!("Import started: {}", id),
    })
}

/// Legacy command alias for cancel_import_command
#[tauri::command]
pub async fn cancel_import_command() -> Result<(), String> {
    import_cancel(None).await
}

/// Legacy command alias for is_import_in_progress_command
#[tauri::command]
pub async fn is_import_in_progress_command() -> bool {
    is_import_in_progress()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use tauri::{Listener, Manager};
    use tauri_plugin_store::StoreExt;
    use tempfile::tempdir;

    static IMPORT_JOB_TEST_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

    fn test_active_job(job_id: &str, last_payload: Option<ImportProgressPayload>, file: Option<PathBuf>) -> Arc<ActiveJobHandle> {
        Arc::new(ActiveJobHandle {
            job_id: job_id.to_string(),
            cancellation_token: Arc::new(AtomicBool::new(false)),
            child_pid: Arc::new(Mutex::new(None)),
            temp_files: Arc::new(Mutex::new(file.into_iter().collect())),
            meeting_folder: Arc::new(Mutex::new(None)),
            meeting_id: Arc::new(Mutex::new(None)),
            last_payload: Arc::new(Mutex::new(last_payload)),
        })
    }

    fn write_test_wav(path: &Path, sample_rate: u32, frames: u32) {
        let data_size = frames * 2;
        let mut file = std::fs::File::create(path).unwrap();
        file.write_all(b"RIFF").unwrap();
        file.write_all(&(36 + data_size).to_le_bytes()).unwrap();
        file.write_all(b"WAVEfmt ").unwrap();
        file.write_all(&16_u32.to_le_bytes()).unwrap();
        file.write_all(&1_u16.to_le_bytes()).unwrap();
        file.write_all(&1_u16.to_le_bytes()).unwrap();
        file.write_all(&sample_rate.to_le_bytes()).unwrap();
        file.write_all(&(sample_rate * 2).to_le_bytes()).unwrap();
        file.write_all(&2_u16.to_le_bytes()).unwrap();
        file.write_all(&16_u16.to_le_bytes()).unwrap();
        file.write_all(b"data").unwrap();
        file.write_all(&data_size.to_le_bytes()).unwrap();
        file.write_all(&vec![0_u8; data_size as usize]).unwrap();
    }

    #[test]
    fn test_pipeline_weights_sum_to_100() {
        for is_video in [false, true] {
            for auto_summary in [false, true] {
                let stages = get_pipeline_stages(is_video, auto_summary);
                let total_weight: u32 = stages.iter().map(|s| s.weight).sum();
                assert_eq!(
                    total_weight, 100,
                    "Stage weights must sum to exactly 100 for is_video={}, auto_summary={}",
                    is_video, auto_summary
                );
            }
        }
    }

    #[test]
    fn test_progress_monotonicity() {
        let mut tracker = ProgressTracker::new(
            "test-job".to_string(),
            false,
            true,
            "parakeet-tdt-0.6b-v3-int8".to_string(),
            "Parakeet TDT 0.6B v3".to_string(),
        );

        let p1 = tracker.make_payload(ImportStage::Preparing, 50, "Preparing...", None);
        let p2 = tracker.make_payload(ImportStage::Decoding, 20, "Decoding...", None);
        let p3 = tracker.make_payload(ImportStage::DetectingSpeech, 50, "VAD...", None);
        let p4 = tracker.make_payload(ImportStage::Transcribing, 80, "Transcribing...", None);
        let p5 = tracker.make_payload(ImportStage::Done, 100, "Done!", None);

        assert!(p1.overall_percent <= p2.overall_percent);
        assert!(p2.overall_percent <= p3.overall_percent);
        assert!(p3.overall_percent <= p4.overall_percent);
        assert!(p4.overall_percent <= p5.overall_percent);
        assert_eq!(p5.overall_percent, 100);
        assert!(p4.overall_percent < 100, "In-progress overall percent must never reach 100 early");
    }

    #[test]
    fn test_audio_extensions() {
        assert!(AUDIO_EXTENSIONS.contains(&"mp4"));
        assert!(AUDIO_EXTENSIONS.contains(&"wav"));
        assert!(AUDIO_EXTENSIONS.contains(&"mp3"));
        assert!(!AUDIO_EXTENSIONS.contains(&"txt"));
    }

    #[test]
    fn test_import_validation_rejects_missing_empty_unsupported_and_oversized_files() {
        let dir = tempfile::tempdir().unwrap();
        let missing = dir.path().join("missing.wav");
        assert!(validate_audio_file(&missing)
            .unwrap_err()
            .to_string()
            .contains("File does not exist"));

        let empty = dir.path().join("empty.wav");
        std::fs::write(&empty, []).unwrap();
        assert!(validate_audio_file(&empty)
            .unwrap_err()
            .to_string()
            .contains("File is empty"));

        let unsupported = dir.path().join("notes.txt");
        std::fs::write(&unsupported, b"not audio").unwrap();
        assert!(validate_audio_file(&unsupported)
            .unwrap_err()
            .to_string()
            .contains("Unsupported format: .txt"));

        let oversized = dir.path().join("oversized.mp3");
        let file = std::fs::File::create(&oversized).unwrap();
        file.set_len(MAX_FILE_SIZE_BYTES + 1).unwrap();
        assert!(validate_audio_file(&oversized)
            .unwrap_err()
            .to_string()
            .contains("File too large"));
    }

    #[test]
    fn test_media_classification_and_ffmpeg_requirement_follow_file_type() {
        assert!(has_video_stream(Path::new("meeting.MOV")));
        assert!(has_video_stream(Path::new("clip.webm")));
        assert!(!has_video_stream(Path::new("voice.wav")));

        let wav = Path::new("voice.wav");
        let resolver_called = std::cell::Cell::new(false);
        ensure_ffmpeg_for_media(wav, || {
            resolver_called.set(true);
            Some(PathBuf::from("ffmpeg"))
        })
        .unwrap();
        assert!(
            !resolver_called.get(),
            "simple WAV validation must not require FFmpeg"
        );

        let mp4 = Path::new("meeting.mp4");
        assert!(ensure_ffmpeg_for_media(mp4, || None)
            .unwrap_err()
            .to_string()
            .contains("Audio converter needed"));
        ensure_ffmpeg_for_media(mp4, || Some(PathBuf::from("ffmpeg"))).unwrap();
    }

    #[test]
    fn test_resolve_model_info_canonicalizes_parakeet_and_labels_whisper_models() {
        assert_eq!(
            resolve_model_info(None, None),
            (
                "parakeet-tdt-0.6b-v3-int8".to_string(),
                "Parakeet TDT 0.6B v3 (FastConformer)".to_string()
            )
        );
        assert_eq!(
            resolve_model_info(Some("whisper-small"), None),
            ("whisper-small".to_string(), "Whisper small".to_string())
        );
        assert_eq!(
            resolve_model_info(Some("WhIsPeR-custom"), Some("parakeet")),
            (
                "parakeet-tdt-0.6b-v3-int8".to_string(),
                "Parakeet TDT 0.6B v3 (FastConformer)".to_string()
            )
        );
        assert_eq!(
            resolve_model_info(Some("custom-model"), None),
            ("custom-model".to_string(), "custom-model".to_string())
        );
    }

    #[tokio::test]
    async fn configured_import_model_resolves_matching_provider_and_safe_defaults() {
        let dir = tempdir().unwrap();
        let db = crate::database::manager::DatabaseManager::new(
            dir.path().join("app.sqlite").to_str().unwrap(),
            dir.path().join("legacy.db").to_str().unwrap(),
        )
        .await
        .unwrap();
        let app = tauri::test::mock_app();
        app.manage(AppState { db_manager: db });

        assert_eq!(
            get_configured_model(app.handle(), "parakeet").await.unwrap(),
            DEFAULT_PARAKEET_MODEL
        );
        assert_eq!(
            get_configured_model(app.handle(), "whisper").await.unwrap(),
            DEFAULT_WHISPER_MODEL
        );

        let app_state = app.state::<AppState>();
        let pool = app_state.db_manager.pool();
        crate::database::repositories::setting::SettingsRepository::save_transcript_config(
            pool, "parakeet", "parakeet-custom",
        )
        .await
        .unwrap();
        assert_eq!(
            get_configured_model(app.handle(), "parakeet").await.unwrap(),
            "parakeet-custom"
        );

        crate::database::repositories::setting::SettingsRepository::save_transcript_config(
            pool, "localWhisper", "whisper-small",
        )
        .await
        .unwrap();
        assert_eq!(
            get_configured_model(app.handle(), "whisper").await.unwrap(),
            "whisper-small"
        );
        assert_eq!(
            get_configured_model(app.handle(), "parakeet").await.unwrap(),
            DEFAULT_PARAKEET_MODEL
        );
    }

    #[tokio::test]
    async fn test_await_cancellable_returns_results_errors_and_observes_late_cancellation() {
        let token = Arc::new(AtomicBool::new(false));
        assert_eq!(
            await_cancellable(async { Ok::<_, anyhow::Error>(42) }, &token)
                .await
                .unwrap(),
            42
        );
        assert!(
            await_cancellable(async { Err::<(), _>(anyhow!("decoder failed")) }, &token)
                .await
                .unwrap_err()
                .to_string()
                .contains("decoder failed")
        );

        let pre_cancelled = Arc::new(AtomicBool::new(true));
        assert!(
            await_cancellable(std::future::pending::<Result<()>>(), &pre_cancelled)
                .await
                .unwrap_err()
                .to_string()
                .contains("Import cancelled")
        );

        let delayed_cancel = Arc::new(AtomicBool::new(false));
        let cancel_signal = Arc::clone(&delayed_cancel);
        tokio::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
            cancel_signal.store(true, Ordering::SeqCst);
        });
        assert!(
            await_cancellable(std::future::pending::<Result<()>>(), &delayed_cancel)
                .await
                .unwrap_err()
                .to_string()
                .contains("Import cancelled")
        );
    }

    #[tokio::test]
    async fn import_pipeline_stops_for_missing_source_and_pre_cancelled_jobs() {
        let app = tauri::test::mock_app();
        let missing = test_active_job("missing-source", None, None);
        let error = run_import_pipeline(
            app.handle().clone(),
            missing,
            "/definitely/missing/minomeet-import.wav".into(),
            "Missing source".into(),
            None,
            None,
            None,
            false,
            None,
            None,
            None,
        )
        .await
        .unwrap_err();
        assert!(error.to_string().contains("Source file not found"));

        let dir = tempdir().unwrap();
        let wav = dir.path().join("cancel-before-workspace.wav");
        write_test_wav(&wav, 16_000, 160);
        let cancelled = test_active_job("pre-cancelled", None, None);
        cancelled.cancellation_token.store(true, Ordering::SeqCst);
        let error = run_import_pipeline(
            app.handle().clone(),
            cancelled.clone(),
            wav.to_string_lossy().into_owned(),
            "Cancelled source".into(),
            None,
            None,
            None,
            false,
            None,
            None,
            None,
        )
        .await
        .unwrap_err();
        assert!(error.to_string().contains("Import cancelled"));
        assert!(cancelled.meeting_folder.lock().unwrap().is_none());
        assert_eq!(
            cancelled
                .last_payload
                .lock()
                .unwrap()
                .as_ref()
                .unwrap()
                .stage,
            "preparing"
        );
    }

    #[tokio::test]
    async fn silent_audio_import_copies_media_persists_meeting_and_emits_progress() {
        let dir = tempdir().unwrap();
        let mut context = tauri::test::mock_context(tauri::test::noop_assets());
        context.config_mut().app.app_directories_override = Some(
            tauri::utils::config::AppDirectoriesOverride::Root(dir.path().join("app-data")),
        );
        let app = tauri::test::mock_builder()
            .plugin(tauri_plugin_store::Builder::default().build())
            .build(context)
            .unwrap();

        let db = crate::database::manager::DatabaseManager::new(
            dir.path().join("app.sqlite").to_str().unwrap(),
            dir.path().join("legacy.db").to_str().unwrap(),
        )
        .await
        .unwrap();
        app.manage(crate::state::AppState { db_manager: db });

        let recordings = dir.path().join("recordings");
        let mut preferences = crate::audio::recording_preferences::RecordingPreferences::default();
        preferences.save_folder = recordings.clone();
        let store = app.store("recording_preferences.json").unwrap();
        store.set("preferences", serde_json::to_value(preferences).unwrap());
        store.save().unwrap();

        let source = dir.path().join("silent-source.wav");
        write_test_wav(&source, 16_000, 32_000);
        let progress = Arc::new(Mutex::new(Vec::<u32>::new()));
        let progress_sink = Arc::clone(&progress);
        app.handle().listen("import-progress", move |event| {
            if let Ok(payload) = serde_json::from_str::<ImportProgressPayload>(event.payload()) {
                progress_sink.lock().unwrap().push(payload.overall_percent);
            }
        });
        let saved = Arc::new(Mutex::new(Vec::<serde_json::Value>::new()));
        let saved_sink = Arc::clone(&saved);
        app.handle().listen("import-saved", move |event| {
            if let Ok(payload) = serde_json::from_str(event.payload()) {
                saved_sink.lock().unwrap().push(payload);
            }
        });

        let job = test_active_job("silent-import", None, None);
        let result = run_import_pipeline(
            app.handle().clone(),
            job.clone(),
            source.to_string_lossy().into_owned(),
            "Silent product review".into(),
            None,
            None,
            None,
            false,
            None,
            None,
            None,
        )
        .await
        .unwrap();

        assert_eq!(result.title, "Silent product review");
        assert_eq!(result.segments_count, 0);
        assert_eq!(result.summary_status, "skipped");
        assert_eq!(result.warning, None);
        assert_eq!(result.duration_seconds, 2.0);
        let meeting_folder = job.meeting_folder.lock().unwrap().clone().unwrap();
        assert!(meeting_folder.starts_with(&recordings));
        assert_eq!(
            std::fs::read(meeting_folder.join("audio.wav")).unwrap(),
            std::fs::read(&source).unwrap()
        );
        assert!(meeting_folder.join("transcripts.json").exists());
        assert!(meeting_folder.join("metadata.json").exists());
        let meeting_id = job.meeting_id.lock().unwrap().clone().unwrap();
        assert_eq!(meeting_id, result.meeting_id);

        let app_state = app.state::<crate::state::AppState>();
        let pool = app_state.db_manager.pool();
        let title: String = sqlx::query_scalar("SELECT title FROM meetings WHERE id = ?")
            .bind(&meeting_id)
            .fetch_one(pool)
            .await
            .unwrap();
        assert_eq!(title, "Silent product review");
        let transcript_count: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM transcripts WHERE meeting_id = ?")
                .bind(&meeting_id)
                .fetch_one(pool)
                .await
                .unwrap();
        assert_eq!(
            transcript_count, 1,
            "silent import keeps its placeholder transcript row"
        );

        let progress = progress.lock().unwrap();
        assert!(!progress.is_empty());
        assert!(progress.windows(2).all(|pair| pair[0] <= pair[1]));
        assert!(progress.iter().all(|percent| *percent < 100));
        let saved = saved.lock().unwrap();
        assert_eq!(saved.len(), 1);
        assert_eq!(saved[0]["meetingId"], meeting_id);
        assert_eq!(saved[0]["segmentCount"], 0);
        assert_eq!(saved[0]["hasSpeech"], false);
    }

    #[tokio::test]
    async fn silent_video_import_extracts_audio_and_persists_the_meeting() {
        let dir = tempdir().unwrap();
        let mut context = tauri::test::mock_context(tauri::test::noop_assets());
        context.config_mut().app.app_directories_override = Some(
            tauri::utils::config::AppDirectoriesOverride::Root(dir.path().join("app-data")),
        );
        let app = tauri::test::mock_builder()
            .plugin(tauri_plugin_store::Builder::default().build())
            .build(context)
            .unwrap();

        let db = crate::database::manager::DatabaseManager::new(
            dir.path().join("app.sqlite").to_str().unwrap(),
            dir.path().join("legacy.db").to_str().unwrap(),
        )
        .await
        .unwrap();
        app.manage(crate::state::AppState { db_manager: db });

        let recordings = dir.path().join("recordings");
        let mut preferences = crate::audio::recording_preferences::RecordingPreferences::default();
        preferences.save_folder = recordings.clone();
        let store = app.store("recording_preferences.json").unwrap();
        store.set("preferences", serde_json::to_value(preferences).unwrap());
        store.save().unwrap();

        let source = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../tests/fixtures/import/video_silent_2s.mp4");
        let stages = Arc::new(Mutex::new(Vec::<String>::new()));
        let stage_sink = Arc::clone(&stages);
        app.handle().listen("import-progress", move |event| {
            if let Ok(payload) = serde_json::from_str::<ImportProgressPayload>(event.payload()) {
                stage_sink.lock().unwrap().push(payload.stage);
            }
        });

        let job = test_active_job("silent-video-import", None, None);
        let result = run_import_pipeline(
            app.handle().clone(),
            job.clone(),
            source.to_string_lossy().into_owned(),
            "Silent video review".into(),
            None,
            None,
            None,
            false,
            None,
            None,
            None,
        )
        .await
        .unwrap();

        assert_eq!(result.title, "Silent video review");
        assert_eq!(result.segments_count, 0);
        assert_eq!(result.summary_status, "skipped");
        assert!((1.9..=2.1).contains(&result.duration_seconds));
        assert!(stages
            .lock()
            .unwrap()
            .iter()
            .any(|stage| stage == "extracting_audio"));

        let meeting_folder = job.meeting_folder.lock().unwrap().clone().unwrap();
        let extracted_audio = std::fs::read(meeting_folder.join("audio.wav")).unwrap();
        assert!(extracted_audio.starts_with(b"RIFF"));
        assert!(extracted_audio.len() > 1_000);
        assert!(meeting_folder.join("transcripts.json").exists());
        assert!(meeting_folder.join("metadata.json").exists());
    }

    #[test]
    fn test_create_transcript_segments_empty() {
        let transcripts: Vec<(String, f64, f64)> = vec![];
        let segments = create_transcript_segments(&transcripts);
        assert!(segments.is_empty());
    }

    #[test]
    fn test_create_transcript_segments_single() {
        let transcripts = vec![("Hello world".to_string(), 0.0, 1500.0)];
        let segments = create_transcript_segments(&transcripts);

        assert_eq!(segments.len(), 1);
        assert_eq!(segments[0].text, "Hello world");
        assert_eq!(segments[0].audio_start_time, Some(0.0));
        assert_eq!(segments[0].audio_end_time, Some(1.5));
    }

    #[test]
    fn test_split_segment_at_silence_short_segment() {
        let segment = crate::audio::vad::SpeechSegment {
            samples: vec![0.1; 16000],
            start_timestamp_ms: 0.0,
            end_timestamp_ms: 1000.0,
            confidence: 0.9,
        };
        let result = split_segment_at_silence(&segment, 25 * 16000);
        assert_eq!(result.len(), 1);
        assert_eq!(result[0].samples.len(), 16000);
    }

    #[test]
    fn test_split_segment_at_silence_splits_long_segment() {
        let mut samples = vec![0.01f32; 60 * 16000];
        for i in (25 * 16000)..(25 * 16000 + 3200) {
            samples[i] = 0.0;
        }
        let segment = crate::audio::vad::SpeechSegment {
            samples,
            start_timestamp_ms: 0.0,
            end_timestamp_ms: 60_000.0,
            confidence: 0.9,
        };

        let result = split_segment_at_silence(&segment, 25 * 16000);
        assert!(result.len() >= 2);
    }

    #[test]
    fn test_write_transcripts_json() {
        let dir = tempfile::tempdir().unwrap();
        let segments = vec![
            TranscriptSegment {
                id: "t-1".to_string(),
                text: "Hello world".to_string(),
                timestamp: "2024-01-01T00:00:00Z".to_string(),
                audio_start_time: Some(0.0),
                audio_end_time: Some(1.5),
                duration: Some(1.5),
                speaker: None,
            },
        ];

        let result = write_transcripts_json(dir.path(), &segments);
        assert!(result.is_ok());
        assert!(dir.path().join("transcripts.json").exists());
    }

    #[test]
    fn test_write_import_metadata() {
        let dir = tempfile::tempdir().unwrap();
        let result = write_import_metadata(
            dir.path(),
            "meeting-123",
            "Test Meeting",
            1800.0,
            "audio.mp4",
            "import",
            "parakeet-tdt-0.6b-v3-int8",
            "Parakeet TDT 0.6B v3",
        );
        assert!(result.is_ok());
        assert!(dir.path().join("metadata.json").exists());
    }

    #[test]
    fn test_fixtures_validation() {
        let fixtures_dir = Path::new("../../tests/fixtures");
        if !fixtures_dir.exists() {
            return;
        }

        for filename in &["test_5s.wav", "test_5s.mp3", "test_5s.m4a", "test_5s.mp4", "test_5s.mov"] {
            let path = fixtures_dir.join(filename);
            let res = validate_audio_file(&path);
            assert!(res.is_ok(), "Validation failed for {}: {:?}", filename, res.err());
            let info = res.unwrap();
            assert!(info.duration_seconds > 0.0);
            assert!(info.size_bytes > 0);
        }

        let no_audio_path = fixtures_dir.join("test_no_audio.mp4");
        let res_no_audio = validate_audio_file(&no_audio_path);
        assert!(res_no_audio.is_err());
        assert!(res_no_audio.unwrap_err().to_string().contains("This video has no audio track"));

        let corrupt_path = fixtures_dir.join("test_corrupt.mp3");
        let res_corrupt = validate_audio_file(&corrupt_path);
        assert!(res_corrupt.is_err());
    }

    #[test]
    fn test_extract_audio_from_video_fixtures() {
        let fixtures_dir = Path::new("../../tests/fixtures");
        if !fixtures_dir.exists() {
            return;
        }

        let valid_video = fixtures_dir.join("test_5s.mp4");
        let temp_dir = std::env::temp_dir();
        let temp_wav = temp_dir.join("test_extract_output.wav");
        let _guard = TempFileGuard(temp_wav.clone());

        let res = extract_audio_from_video(&valid_video, &temp_wav);
        assert!(res.is_ok(), "Failed to extract audio from test_5s.mp4: {:?}", res.err());
        assert!(temp_wav.exists());
        assert!(std::fs::metadata(&temp_wav).unwrap().len() > 1000);
    }

    #[test]
    fn test_import_fixtures_all_formats_validation() {
        let fixtures_dir = Path::new("../../tests/fixtures/import");
        if !fixtures_dir.exists() {
            return;
        }

        // Test all valid formats
        let valid_files = [
            "speech_10s.wav",
            "speech_10s.mp3",
            "speech_10s.m4a",
            "speech_10s.flac",
            "speech_10s.ogg",
            "speech_10s.mp4",
            "speech_10s.mov",
            "speech_10s.mkv",
            "silent_10s.wav",
            "speech_5min.mp3",
        ];

        for filename in &valid_files {
            let path = fixtures_dir.join(filename);
            let res = validate_audio_file(&path);
            assert!(
                res.is_ok(),
                "Validation unexpectedly failed for {}: {:?}",
                filename,
                res.err()
            );
            let info = res.unwrap();
            assert!(info.duration_seconds > 0.0, "Zero duration for {}", filename);
            assert!(info.size_bytes > 0, "Zero size for {}", filename);
        }

        // Test video without audio
        let no_audio = fixtures_dir.join("video_no_audio.mp4");
        let res_no_audio = validate_audio_file(&no_audio);
        assert!(res_no_audio.is_err(), "Video without audio must fail");
        assert!(
            res_no_audio.unwrap_err().to_string().contains("This video has no audio track")
        );

        // Test corrupt truncated file
        let corrupt = fixtures_dir.join("corrupt_truncated.mp3");
        let res_corrupt = validate_audio_file(&corrupt);
        assert!(res_corrupt.is_err(), "Corrupt file must fail");

        // Test unsupported file renamed as mp3
        let unsupported = fixtures_dir.join("unsupported_fake.mp3");
        let res_unsupported = validate_audio_file(&unsupported);
        assert!(res_unsupported.is_err(), "Unsupported file must fail");
    }

    #[test]
    fn test_extract_audio_from_import_videos() {
        let fixtures_dir = Path::new("../../tests/fixtures/import");
        if !fixtures_dir.exists() {
            return;
        }

        for vid in &["speech_10s.mp4", "speech_10s.mov", "speech_10s.mkv"] {
            let video_path = fixtures_dir.join(vid);
            let temp_wav = std::env::temp_dir().join(format!("test_extract_{}.wav", Uuid::new_v4()));
            let _guard = TempFileGuard(temp_wav.clone());

            let res = extract_audio_from_video(&video_path, &temp_wav);
            assert!(res.is_ok(), "Extraction failed for {}: {:?}", vid, res.err());
            assert!(temp_wav.exists());
            assert!(std::fs::metadata(&temp_wav).unwrap().len() > 1000);
        }
    }

    #[test]
    fn test_cancellation_token_stops_extraction() {
        let fixtures_dir = Path::new("../../tests/fixtures/import");
        if !fixtures_dir.exists() {
            return;
        }

        let video_path = fixtures_dir.join("speech_10s.mp4");
        let temp_wav = std::env::temp_dir().join(format!("test_extract_cancel_{}.wav", Uuid::new_v4()));
        let _guard = TempFileGuard(temp_wav.clone());

        let cancel_flag = Arc::new(AtomicBool::new(true)); // Pre-cancelled
        let pid_slot = Arc::new(Mutex::new(None));

        let res = extract_audio_from_video_cancellable(&video_path, &temp_wav, &cancel_flag, &pid_slot);
        assert!(res.is_err(), "Pre-cancelled extraction must return error");
        assert!(res.unwrap_err().to_string().contains("cancelled"));
    }

    #[tokio::test]
    async fn test_create_meeting_with_transcripts_atomic_transaction() {
        let pool = sqlx::SqlitePool::connect("sqlite::memory:").await.unwrap();

        // Run migrations on in-memory db
        sqlx::query(
            "CREATE TABLE meetings (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                folder_path TEXT
            );"
        ).execute(&pool).await.unwrap();

        sqlx::query(
            "CREATE TABLE transcripts (
                id TEXT PRIMARY KEY,
                meeting_id TEXT NOT NULL,
                transcript TEXT NOT NULL,
                timestamp TEXT NOT NULL,
                summary TEXT,
                action_items TEXT,
                key_points TEXT,
                audio_start_time REAL,
                audio_end_time REAL,
                duration REAL,
                speaker TEXT
            );"
        ).execute(&pool).await.unwrap();

        sqlx::query(
            "CREATE TABLE summary_processes (
                meeting_id TEXT PRIMARY KEY,
                status TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                error TEXT,
                result TEXT,
                start_time TEXT,
                end_time TEXT,
                chunk_count INTEGER DEFAULT 0,
                processing_time REAL DEFAULT 0.0,
                metadata TEXT,
                result_backup TEXT,
                result_backup_timestamp TEXT
            );"
        ).execute(&pool).await.unwrap();

        let segments = vec![
            TranscriptSegment {
                id: "t-1".to_string(),
                text: "Sarah will deploy version 1.2 on Friday.".to_string(),
                timestamp: "2026-11-24T12:00:00Z".to_string(),
                audio_start_time: Some(0.5),
                audio_end_time: Some(4.0),
                duration: Some(3.5),
                speaker: None,
            },
            TranscriptSegment {
                id: "t-2".to_string(),
                text: "We decided to move the launch to next Monday.".to_string(),
                timestamp: "2026-11-24T12:00:04Z".to_string(),
                audio_start_time: Some(4.2),
                audio_end_time: Some(8.0),
                duration: Some(3.8),
                speaker: None,
            },
        ];

        let meeting_id = create_meeting_with_transcripts(
            &pool,
            "Demo Sprint Planning",
            &segments,
            "/tmp/demo_folder".to_string(),
            true,
        ).await.expect("Failed to create meeting with transcripts");

        assert!(!meeting_id.is_empty());

        // Verify count in transcripts table
        let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM transcripts WHERE meeting_id = ?")
            .bind(&meeting_id)
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(count, 2);

        // Verify meeting row exists
        let title: String = sqlx::query_scalar("SELECT title FROM meetings WHERE id = ?")
            .bind(&meeting_id)
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(title, "Demo Sprint Planning");

        // Verify summary_processes row initialized to idle
        let status: String = sqlx::query_scalar("SELECT status FROM summary_processes WHERE meeting_id = ?")
            .bind(&meeting_id)
            .fetch_one(&pool)
            .await
            .unwrap();
        assert_eq!(status, "idle");
    }

    #[tokio::test]
    async fn test_create_meeting_without_speech_persists_placeholder_and_status() {
        let dir = tempdir().unwrap();
        let db = crate::database::manager::DatabaseManager::new(
            dir.path().join("app.sqlite").to_str().unwrap(),
            dir.path().join("legacy.db").to_str().unwrap(),
        )
        .await
        .unwrap();
        let pool = db.pool();

        let meeting_id = create_meeting_with_transcripts(
            pool,
            "Silent recording",
            &[],
            "silent-recording".into(),
            false,
        )
        .await
        .unwrap();

        let row: (String, Option<f64>, Option<String>) = sqlx::query_as(
            "SELECT m.title, m.duration, m.folder_path FROM meetings m WHERE m.id = ?",
        )
        .bind(&meeting_id)
        .fetch_one(pool)
        .await
        .unwrap();
        assert_eq!(row.0, "Silent recording");
        assert_eq!(row.1, Some(0.0));
        assert_eq!(row.2.as_deref(), Some("silent-recording"));

        let transcript: (String, f64, f64, f64) = sqlx::query_as(
            "SELECT transcript, audio_start_time, audio_end_time, duration FROM transcripts WHERE meeting_id = ?",
        )
        .bind(&meeting_id)
        .fetch_one(pool)
        .await
        .unwrap();
        assert_eq!(transcript.0, "[No speech detected in audio recording]");
        assert_eq!((transcript.1, transcript.2, transcript.3), (0.0, 0.0, 0.0));

        let summary: (String, Option<String>) = sqlx::query_as(
            "SELECT status, error FROM summary_processes WHERE meeting_id = ?",
        )
        .bind(&meeting_id)
        .fetch_one(pool)
        .await
        .unwrap();
        assert_eq!(summary.0, "not_generated");
        assert_eq!(summary.1.as_deref(), Some("No speech detected in recording"));
    }

    #[test]
    fn test_decode_all_supported_audio_fixtures() {
        let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        let fixtures_dir = manifest_dir.join("../../tests/fixtures/import");

        let audio_files = ["speech_10s.wav", "speech_10s.mp3", "speech_10s.m4a", "speech_10s.flac", "speech_10s.ogg"];
        for file in audio_files {
            let path = fixtures_dir.join(file);
            if path.exists() {
                let decoded = decode_audio_file(&path);
                assert!(decoded.is_ok(), "Failed to decode {}: {:?}", file, decoded.err());
                let data = decoded.unwrap();
                assert!(!data.samples.is_empty(), "Empty samples for {}", file);
                assert!(data.duration_seconds > 8.0, "Duration too short for {}: {}", file, data.duration_seconds);
                assert_eq!(data.sample_rate, 16000, "Expected 16kHz for {}", file);
                assert_eq!(data.channels, 1, "Expected mono for {}", file);
            }
        }
    }

    #[test]
    fn test_decode_video_extracted_audio() {
        let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        let fixtures_dir = manifest_dir.join("../../tests/fixtures/import");

        let video_files = ["speech_10s.mp4", "speech_10s.mov", "speech_10s.mkv"];
        for file in video_files {
            let path = fixtures_dir.join(file);
            if path.exists() {
                let temp_dir = std::env::temp_dir();
                let dest_audio = temp_dir.join(format!("test_extract_decode_{}.wav", file));
                let _guard = TempFileGuard(dest_audio.clone());

                let cancel_tok = Arc::new(AtomicBool::new(false));
                let child_pid_slot = Arc::new(Mutex::new(None));
                let extracted = extract_audio_from_video_cancellable(
                    &path,
                    &dest_audio,
                    &cancel_tok,
                    &child_pid_slot,
                );
                assert!(extracted.is_ok(), "Failed to extract audio from {}: {:?}", file, extracted.err());
                assert!(dest_audio.exists());

                let decoded = decode_audio_file(&dest_audio);
                assert!(decoded.is_ok(), "Failed to decode extracted audio for {}: {:?}", file, decoded.err());
                let data = decoded.unwrap();
                assert!(!data.samples.is_empty(), "Empty samples for extracted {}", file);
                assert!(data.duration_seconds > 8.0, "Duration too short for extracted {}: {}", file, data.duration_seconds);
            }
        }
    }

    #[test]
    fn test_negative_fixtures_graceful_failures() {
        let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        let fixtures_dir = manifest_dir.join("../../tests/fixtures/import");

        // 1. video_no_audio.mp4: extraction must fail because audio stream is absent
        let no_audio_path = fixtures_dir.join("video_no_audio.mp4");
        if no_audio_path.exists() {
            let temp_dir = std::env::temp_dir();
            let dest_audio = temp_dir.join("test_no_audio_out.wav");
            let _guard = TempFileGuard(dest_audio.clone());

            let cancel_tok = Arc::new(AtomicBool::new(false));
            let child_pid_slot = Arc::new(Mutex::new(None));
            let extracted = extract_audio_from_video_cancellable(
                &no_audio_path,
                &dest_audio,
                &cancel_tok,
                &child_pid_slot,
            );
            assert!(extracted.is_err(), "Video with no audio must fail extraction gracefully");
        }

        // 2. unsupported_fake.mp3: decoder must fail gracefully without panicking
        let fake_path = fixtures_dir.join("unsupported_fake.mp3");
        if fake_path.exists() {
            let res = decode_audio_file(&fake_path);
            assert!(res.is_err(), "Unsupported fake file must return error without panic");
        }
    }

    #[tokio::test]
    async fn test_meeting_summary_upsert_and_retrieval_roundtrip() {
        let pool = sqlx::SqlitePool::connect("sqlite::memory:").await.unwrap();

        sqlx::query(
            "CREATE TABLE meetings (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                folder_path TEXT
            );"
        ).execute(&pool).await.unwrap();

        sqlx::query(
            "CREATE TABLE transcripts (
                id TEXT PRIMARY KEY,
                meeting_id TEXT NOT NULL,
                transcript TEXT NOT NULL,
                timestamp TEXT NOT NULL,
                summary TEXT,
                action_items TEXT,
                key_points TEXT,
                audio_start_time REAL,
                audio_end_time REAL,
                duration REAL,
                speaker TEXT
            );"
        ).execute(&pool).await.unwrap();

        sqlx::query(
            "CREATE TABLE summary_processes (
                meeting_id TEXT PRIMARY KEY,
                status TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                error TEXT,
                result TEXT,
                start_time TEXT,
                end_time TEXT,
                chunk_count INTEGER DEFAULT 0,
                processing_time REAL DEFAULT 0.0,
                metadata TEXT,
                result_backup TEXT,
                result_backup_timestamp TEXT
            );"
        ).execute(&pool).await.unwrap();

        let segments = vec![
            TranscriptSegment {
                id: "t-1".to_string(),
                text: "Quarterly review results are complete.".to_string(),
                timestamp: "2026-11-24T12:00:00Z".to_string(),
                audio_start_time: Some(0.0),
                audio_end_time: Some(5.0),
                duration: Some(5.0),
                speaker: None,
            },
        ];

        let meeting_id = create_meeting_with_transcripts(
            &pool,
            "Quarterly Review",
            &segments,
            "/tmp/review".to_string(),
            true,
        ).await.expect("Failed to create meeting");

        // Simulate summary completion via repository
        use crate::database::repositories::summary::SummaryProcessesRepository;

        let summary_json = serde_json::json!({
            "executiveSummary": "All quarterly targets were exceeded.",
            "actionItems": [
                { "item": "Send slide deck to stakeholders", "owner": "Alice" }
            ],
            "keyDecisions": [
                "Approved Q1 budget allocation."
            ]
        });

        let updated = SummaryProcessesRepository::update_meeting_summary(&pool, &meeting_id, &summary_json).await;
        assert!(updated.is_ok(), "Failed to update summary: {:?}", updated.err());

        // Verify retrieval without requiring transcript_chunks
        let summary_data = SummaryProcessesRepository::get_summary_data_for_meeting(&pool, &meeting_id).await;
        assert!(summary_data.is_ok(), "Failed to retrieve summary: {:?}", summary_data.err());

        let row = summary_data.unwrap().expect("Summary row must exist");
        assert_eq!(row.status, "completed");
        assert!(row.result.is_some());
        let parsed_result: serde_json::Value = serde_json::from_str(&row.result.unwrap()).unwrap();
        assert_eq!(parsed_result["executiveSummary"], "All quarterly targets were exceeded.");
    }

    #[tokio::test]
    async fn test_summary_save_preserves_exact_transcript_segment_count() {
        let pool = sqlx::SqlitePool::connect("sqlite::memory:").await.unwrap();

        sqlx::query(
            "CREATE TABLE meetings (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                folder_path TEXT,
                duration REAL
            );"
        ).execute(&pool).await.unwrap();

        sqlx::query(
            "CREATE TABLE transcripts (
                id TEXT PRIMARY KEY,
                meeting_id TEXT NOT NULL,
                transcript TEXT NOT NULL,
                timestamp TEXT NOT NULL,
                summary TEXT,
                action_items TEXT,
                key_points TEXT,
                audio_start_time REAL,
                audio_end_time REAL,
                duration REAL,
                speaker TEXT
            );"
        ).execute(&pool).await.unwrap();

        sqlx::query(
            "CREATE TABLE summary_processes (
                meeting_id TEXT PRIMARY KEY,
                status TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                error TEXT,
                result TEXT,
                start_time TEXT,
                end_time TEXT,
                chunk_count INTEGER DEFAULT 0,
                processing_time REAL DEFAULT 0.0,
                metadata TEXT,
                result_backup TEXT,
                result_backup_timestamp TEXT
            );"
        ).execute(&pool).await.unwrap();

        // Create 20 distinct transcript segments
        let test_segment_counts = [1, 5, 20, 50];
        for count in test_segment_counts {
            let meeting_id = format!("meeting-guard-{}", count);
            sqlx::query("INSERT INTO meetings (id, title, created_at, updated_at, duration) VALUES (?, ?, '2026-11-24T12:00:00Z', '2026-11-24T12:00:00Z', 120.0)")
                .bind(&meeting_id)
                .bind(format!("Guard Test {}", count))
                .execute(&pool).await.unwrap();

            for i in 0..count {
                sqlx::query("INSERT INTO transcripts (id, meeting_id, transcript, timestamp, audio_start_time, audio_end_time, duration, speaker) VALUES (?, ?, ?, '2026-11-24T12:00:00Z', ?, ?, 2.0, '')")
                    .bind(format!("t-{}-{}", count, i))
                    .bind(&meeting_id)
                    .bind(format!("Discussion line {}", i))
                    .bind(i as f64 * 2.0)
                    .bind((i as f64 * 2.0) + 2.0)
                    .execute(&pool).await.unwrap();
            }

            // Verify count before
            let count_before: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM transcripts WHERE meeting_id = ?")
                .bind(&meeting_id)
                .fetch_one(&pool).await.unwrap();
            assert_eq!(count_before.0, count as i64);

            // Execute summary save
            use crate::database::repositories::summary::SummaryProcessesRepository;
            let summary_json = serde_json::json!({
                "summary": format!("Summary for {} lines", count),
                "actionItems": ["Take action"],
                "decisions": ["Decide"]
            });

            let res = SummaryProcessesRepository::update_meeting_summary(&pool, &meeting_id, &summary_json).await;
            assert!(res.is_ok());

            // Verify count after is strictly identical
            let count_after: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM transcripts WHERE meeting_id = ?")
                .bind(&meeting_id)
                .fetch_one(&pool).await.unwrap();
            assert_eq!(count_after.0, count_before.0, "Segment count must be strictly identical before and after summary update!");

            // Re-generate / update again
            let regenerated_json = serde_json::json!({
                "summary": format!("Regenerated summary for {} lines", count),
                "actionItems": ["Follow up item"],
                "decisions": ["New decision"]
            });
            let regen_res = SummaryProcessesRepository::update_meeting_summary(&pool, &meeting_id, &regenerated_json).await;
            assert!(regen_res.is_ok());

            let count_final: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM transcripts WHERE meeting_id = ?")
                .bind(&meeting_id)
                .fetch_one(&pool).await.unwrap();
            assert_eq!(count_final.0, count as i64, "Segment count must remain intact after multiple summary regenerations!");
        }
    }

    #[tokio::test]
    async fn test_lazy_duration_computation_from_last_segment() {
        let pool = sqlx::SqlitePool::connect("sqlite::memory:").await.unwrap();

        sqlx::query(
            "CREATE TABLE meetings (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                folder_path TEXT,
                duration REAL
            );"
        ).execute(&pool).await.unwrap();

        sqlx::query(
            "CREATE TABLE transcripts (
                id TEXT PRIMARY KEY,
                meeting_id TEXT NOT NULL,
                transcript TEXT NOT NULL,
                timestamp TEXT NOT NULL,
                summary TEXT,
                action_items TEXT,
                key_points TEXT,
                audio_start_time REAL,
                audio_end_time REAL,
                duration REAL,
                speaker TEXT
            );"
        ).execute(&pool).await.unwrap();

        sqlx::query(
            "CREATE TABLE summary_processes (
                meeting_id TEXT PRIMARY KEY,
                status TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                error TEXT,
                result TEXT,
                start_time TEXT,
                end_time TEXT,
                chunk_count INTEGER DEFAULT 0,
                processing_time REAL DEFAULT 0.0,
                metadata TEXT,
                result_backup TEXT,
                result_backup_timestamp TEXT
            );"
        ).execute(&pool).await.unwrap();

        let meeting_id = "meeting-zero-dur";
        // Create meeting with duration = 0.0 (legacy or missing duration)
        sqlx::query("INSERT INTO meetings (id, title, created_at, updated_at, duration) VALUES (?, 'Legacy Meeting', '2026-11-24T12:00:00Z', '2026-11-24T12:00:00Z', 0.0)")
            .bind(meeting_id)
            .execute(&pool).await.unwrap();

        // Insert transcript ending at 386.5s (06:26)
        sqlx::query("INSERT INTO transcripts (id, meeting_id, transcript, timestamp, audio_start_time, audio_end_time, duration, speaker) VALUES ('t-1', ?, 'First line', '2026-11-24T12:00:00Z', 0.0, 5.0, 5.0, '')")
            .bind(meeting_id)
            .execute(&pool).await.unwrap();
        sqlx::query("INSERT INTO transcripts (id, meeting_id, transcript, timestamp, audio_start_time, audio_end_time, duration, speaker) VALUES ('t-2', ?, 'Last line', '2026-11-24T12:00:00Z', 380.0, 386.5, 6.5, '')")
            .bind(meeting_id)
            .execute(&pool).await.unwrap();

        use crate::database::repositories::meeting::MeetingsRepository;
        let details = MeetingsRepository::get_meeting(&pool, meeting_id).await.unwrap().expect("Meeting must exist");

        // Assert duration is computed to 386.5s and formatted to 06:27 (or 06:26)
        assert!(details.duration.is_some());
        let dur = details.duration.unwrap();
        assert!((dur - 386.5).abs() < 0.1);
        assert_eq!(details.formatted_duration, Some("06:27".to_string()));

        // Assert DB was lazily updated with the computed duration
        let saved_dur: (f64,) = sqlx::query_as("SELECT duration FROM meetings WHERE id = ?")
            .bind(meeting_id)
            .fetch_one(&pool).await.unwrap();
        assert!((saved_dur.0 - 386.5).abs() < 0.1);
    }

    #[tokio::test]
    async fn test_auto_summary_stub_llm_targeted_update() {
        let pool = sqlx::SqlitePool::connect("sqlite::memory:").await.unwrap();

        sqlx::query(
            "CREATE TABLE meetings (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                folder_path TEXT,
                duration REAL,
                summary TEXT
            );"
        ).execute(&pool).await.unwrap();

        sqlx::query(
            "CREATE TABLE transcripts (
                id TEXT PRIMARY KEY,
                meeting_id TEXT NOT NULL,
                transcript TEXT NOT NULL,
                timestamp TEXT NOT NULL,
                summary TEXT,
                action_items TEXT,
                key_points TEXT,
                audio_start_time REAL,
                audio_end_time REAL,
                duration REAL,
                speaker TEXT
            );"
        ).execute(&pool).await.unwrap();

        sqlx::query(
            "CREATE TABLE summary_processes (
                meeting_id TEXT PRIMARY KEY,
                status TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                error TEXT,
                result TEXT,
                start_time TEXT,
                end_time TEXT,
                chunk_count INTEGER DEFAULT 0,
                processing_time REAL DEFAULT 0.0,
                metadata TEXT,
                result_backup TEXT,
                result_backup_timestamp TEXT
            );"
        ).execute(&pool).await.unwrap();

        let meeting_id = "meeting-stub-llm";
        let now = chrono::Utc::now();

        // 1. Insert meeting
        sqlx::query("INSERT INTO meetings (id, title, created_at, updated_at, duration) VALUES (?, 'Stub LLM Meeting', ?, ?, 120.0)")
            .bind(meeting_id)
            .bind(now)
            .bind(now)
            .execute(&pool).await.unwrap();

        // 2. Insert 10 transcripts
        for i in 0..10 {
            sqlx::query("INSERT INTO transcripts (id, meeting_id, transcript, timestamp, audio_start_time, audio_end_time, duration, speaker) VALUES (?, ?, ?, ?, ?, ?, 2.0, '')")
                .bind(format!("t-stub-{}", i))
                .bind(meeting_id)
                .bind(format!("Discussion point {}", i))
                .bind(now)
                .bind(i as f64 * 2.0)
                .bind((i as f64 * 2.0) + 2.0)
                .execute(&pool).await.unwrap();
        }

        let segment_count_before: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM transcripts WHERE meeting_id = ?")
            .bind(meeting_id)
            .fetch_one(&pool).await.unwrap();
        assert_eq!(segment_count_before.0, 10);

        // 3. Stub LLM output simulation
        let stub_mom_json = serde_json::json!({
            "title": "Stub LLM Meeting Summary",
            "summary": "This is a verified test summary generated from the stub LLM pipeline.",
            "actionItems": ["Action item 1", "Action item 2"],
            "decisions": ["Decision 1"]
        });

        use crate::database::repositories::summary::SummaryProcessesRepository;
        // Targeted update to meetings.summary and summary_processes
        let res = SummaryProcessesRepository::update_meeting_summary(&pool, meeting_id, &stub_mom_json).await;
        assert!(res.is_ok(), "Targeted summary update must succeed");

        // 4. Verify transcript segments are completely untouched
        let segment_count_after: (i64,) = sqlx::query_as("SELECT COUNT(*) FROM transcripts WHERE meeting_id = ?")
            .bind(meeting_id)
            .fetch_one(&pool).await.unwrap();
        assert_eq!(segment_count_after.0, 10, "Transcripts must never be modified by auto-summary!");

        let first_text: (String,) = sqlx::query_as("SELECT transcript FROM transcripts WHERE id = 't-stub-0'")
            .fetch_one(&pool).await.unwrap();
        assert_eq!(first_text.0, "Discussion point 0");

        // 5. Verify meeting summary is populated in summary_processes
        let saved_summary: (Option<String>,) = sqlx::query_as("SELECT result FROM summary_processes WHERE meeting_id = ?")
            .bind(meeting_id)
            .fetch_one(&pool).await.unwrap();
        assert!(saved_summary.0.is_some());
        assert!(saved_summary.0.unwrap().contains("verified test summary generated from the stub LLM pipeline"));
    }

    #[tokio::test]
    async fn test_await_cancellable_aborts_long_stt_call_promptly() {
        let cancel_tok = Arc::new(AtomicBool::new(false));
        let tok_trigger = Arc::clone(&cancel_tok);
        tokio::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(60)).await;
            tok_trigger.store(true, Ordering::SeqCst);
        });
        let started = std::time::Instant::now();
        let res: Result<()> = await_cancellable(
            async {
                tokio::time::sleep(std::time::Duration::from_secs(10)).await;
                Ok(())
            },
            &cancel_tok,
        )
        .await;
        assert!(res.is_err());
        assert!(started.elapsed().as_millis() < 500, "Cancel must interrupt pending inference quickly");
    }

    #[test]
    fn test_decode_audio_file_cancellable_aborts_immediately() {
        let cancel_tok = Arc::new(AtomicBool::new(true));
        let res = decode_audio_file_cancellable(
            std::path::Path::new("nonexistent.wav"),
            None,
            Some(cancel_tok.as_ref()),
        );
        assert!(res.is_err());
        assert!(res.unwrap_err().to_string().contains("cancelled"));
    }

    #[test]
    fn test_ensure_ffmpeg_for_media_reports_missing_and_allows_wav() {
        let missing_resolver = || None;
        let present_resolver = || Some(PathBuf::from("/mock/ffmpeg"));

        // WAV does not require ffmpeg
        assert!(ensure_ffmpeg_for_media(Path::new("meeting.wav"), missing_resolver).is_ok());

        // Video and ffmpeg-only formats return clear Audio converter needed message when missing
        for file in ["meeting.mp4", "recording.mkv", "clip.mov"] {
            let err = ensure_ffmpeg_for_media(Path::new(file), missing_resolver)
                .unwrap_err()
                .to_string();
            assert!(
                err.contains("Audio converter needed"),
                "Expected 'Audio converter needed' for {}, got: {}",
                file,
                err
            );
            assert!(ensure_ffmpeg_for_media(Path::new(file), present_resolver).is_ok());
        }
    }

    #[test]
    fn test_progress_tracker_clamps_percent_and_keeps_progress_monotonic() {
        let mut tracker = ProgressTracker::new(
            "job-123".into(),
            false,
            false,
            "whisper-base".into(),
            "Whisper Base".into(),
        );
        let prepare = tracker.make_payload(ImportStage::Preparing, 150, "Starting", Some(900));
        assert_eq!(prepare.stage_percent, 100);
        assert_eq!(prepare.phase_percent, 100);
        assert_eq!(prepare.overall_percent, 2);
        assert_eq!(prepare.stage_index, 1);
        assert_eq!(prepare.stage_count, 5);
        assert_eq!(prepare.eta_ms, Some(900));
        assert_eq!(prepare.job_id, "job-123");
        assert_eq!(prepare.model_id, "whisper-base");

        let advanced = tracker.make_payload(ImportStage::Transcribing, 100, "Transcribing", None);
        assert_eq!(advanced.overall_percent, 95);
        let backwards = tracker.make_payload(ImportStage::Decoding, 0, "Retrying decode", None);
        assert_eq!(backwards.overall_percent, advanced.overall_percent);
        let warning = tracker.make_payload(ImportStage::Saving, 100, "Saved with warnings", None);
        assert_eq!(warning.overall_percent, 99);
        let done = tracker.make_payload(ImportStage::Done, 0, "Finished", None);
        assert_eq!(done.overall_percent, 100);
        assert_eq!(done.progress_percentage, 100);
    }

    #[test]
    fn test_import_stage_names_and_serialization_are_stable() {
        let cases = [
            (ImportStage::Queued, "queued"),
            (ImportStage::Preparing, "preparing"),
            (ImportStage::ExtractingAudio, "extracting_audio"),
            (ImportStage::Decoding, "decoding"),
            (ImportStage::DetectingSpeech, "detecting_speech"),
            (ImportStage::Transcribing, "transcribing"),
            (ImportStage::Saving, "saving"),
            (ImportStage::Summarizing, "summarizing"),
            (ImportStage::Done, "done"),
            (ImportStage::DoneWithWarnings, "done_with_warnings"),
            (ImportStage::Failed, "failed"),
            (ImportStage::Cancelled, "cancelled"),
        ];
        for (stage, expected) in cases {
            assert_eq!(stage.as_str(), expected);
            assert_eq!(serde_json::to_string(&stage).unwrap(), format!("\"{expected}\""));
        }
    }

    #[test]
    fn test_validate_audio_file_reads_duration_and_reports_normalized_metadata() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("standup.WAV");
        write_test_wav(&path, 16_000, 8_000);

        let duration = extract_duration_from_metadata(&path).unwrap();
        assert!((duration - 0.5).abs() < 0.0001);
        let info = validate_audio_file(&path).unwrap();
        assert_eq!(info.filename, "standup");
        assert_eq!(info.format, "WAV");
        assert_eq!(info.size_bytes, std::fs::metadata(&path).unwrap().len());
        assert!((info.duration_seconds - 0.5).abs() < 0.0001);
    }

    #[test]
    fn test_import_metadata_is_written_atomically_with_source_and_model_details() {
        let dir = tempdir().unwrap();
        write_import_metadata(
            dir.path(),
            "meeting-1",
            "Weekly Review",
            42.5,
            "recording.wav",
            "drag_drop",
            "whisper-base",
            "Whisper Base",
        )
        .unwrap();
        assert!(!dir.path().join(".metadata.json.tmp").exists());
        let metadata: serde_json::Value = serde_json::from_slice(&std::fs::read(dir.path().join("metadata.json")).unwrap()).unwrap();
        assert_eq!(metadata["meeting_id"], "meeting-1");
        assert_eq!(metadata["meeting_name"], "Weekly Review");
        assert_eq!(metadata["duration_seconds"], 42.5);
        assert_eq!(metadata["audio_file"], "recording.wav");
        assert_eq!(metadata["transcript_file"], "transcripts.json");
        assert_eq!(metadata["source"], "drag_drop");
        assert_eq!(metadata["model_id"], "whisper-base");
        assert_eq!(metadata["model_name"], "Whisper Base");
    }

    #[tokio::test]
    async fn test_import_job_status_targeted_and_global_cancellation_clean_temp_files() {
        let _guard = IMPORT_JOB_TEST_LOCK.lock().await;
        let dir = tempdir().unwrap();
        let first_file = dir.path().join("first.part");
        let second_file = dir.path().join("second.part");
        std::fs::write(&first_file, b"partial").unwrap();
        std::fs::write(&second_file, b"partial").unwrap();

        let mut tracker = ProgressTracker::new("job-active".into(), false, true, "model".into(), "Model".into());
        let payload = tracker.make_payload(ImportStage::Transcribing, 25, "Working", Some(1000));
        let first = test_active_job("job-active", Some(payload), Some(first_file.clone()));
        let second = test_active_job("job-other", None, Some(second_file.clone()));
        {
            let mut jobs = ACTIVE_IMPORT_JOBS.lock().unwrap();
            jobs.insert(first.job_id.clone(), first.clone());
            jobs.insert(second.job_id.clone(), second.clone());
        }

        assert!(is_import_in_progress());
        let status = import_status("job-active".into()).await.unwrap().unwrap();
        assert_eq!(status.stage, "transcribing");
        assert_eq!(status.overall_percent, 42);
        assert!(import_status("unknown-job".into()).await.unwrap().is_none());
        import_cancel(Some("missing-job".into())).await.unwrap();
        assert!(!first.cancellation_token.load(Ordering::SeqCst));

        import_cancel(Some("job-active".into())).await.unwrap();
        assert!(first.cancellation_token.load(Ordering::SeqCst));
        assert!(!second.cancellation_token.load(Ordering::SeqCst));
        assert!(!first_file.exists());
        assert!(second_file.exists());

        cancel_import();
        assert!(second.cancellation_token.load(Ordering::SeqCst));
        assert!(second_file.exists(), "the legacy synchronous cancellation only stops the child process");
        import_cancel(None).await.unwrap();
        assert!(!second_file.exists());

        let mut jobs = ACTIVE_IMPORT_JOBS.lock().unwrap();
        jobs.remove("job-active");
        jobs.remove("job-other");
    }

    #[tokio::test]
    async fn import_start_reports_pipeline_errors_and_removes_finished_jobs() {
        let _guard = IMPORT_JOB_TEST_LOCK.lock().await;
        let app = tauri::test::mock_app();
        let reported_error = Arc::new(Mutex::new(None::<serde_json::Value>));
        let captured_error = Arc::clone(&reported_error);
        let listener_id = app.handle().listen("import-error", move |event| {
            if let Ok(payload) = serde_json::from_str::<serde_json::Value>(event.payload()) {
                *captured_error.lock().unwrap() = Some(payload);
            }
        });

        let job_id = import_start(
            app.handle().clone(),
            "/definitely/missing/minomeet-import-start.wav".into(),
            "Missing source".into(),
            None,
            None,
            None,
            None,
            None,
            None,
            None,
        )
        .await
        .unwrap();

        for _ in 0..200 {
            if reported_error.lock().unwrap().is_some() {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }

        let payload = reported_error.lock().unwrap().clone().expect("import error event");
        assert_eq!(payload["jobId"], job_id);
        assert!(payload["error"]
            .as_str()
            .unwrap()
            .contains("Source file not found"));
        assert!(import_status(job_id.clone()).await.unwrap().is_none());
        assert!(!is_import_in_progress());
        app.handle().unlisten(listener_id);
    }

    #[tokio::test]
    async fn silent_wav_import_runs_pipeline_and_persists_completion_without_loading_stt() {
        let _guard = IMPORT_JOB_TEST_LOCK.lock().await;
        let dir = tempdir().unwrap();
        let source = dir.path().join("silent-two-seconds.wav");
        write_test_wav(&source, 16_000, 32_000);

        let mut context = tauri::test::mock_context(tauri::test::noop_assets());
        context.config_mut().app.app_directories_override = Some(
            tauri::utils::config::AppDirectoriesOverride::Root(dir.path().join("app-data")),
        );
        let app = tauri::test::mock_builder()
            .plugin(tauri_plugin_store::Builder::default().build())
            .build(context)
            .unwrap();
        let db = crate::database::manager::DatabaseManager::new(
            dir.path().join("app.sqlite").to_str().unwrap(),
            dir.path().join("legacy.db").to_str().unwrap(),
        )
        .await
        .unwrap();
        app.manage(crate::state::AppState { db_manager: db });

        let mut preferences = crate::audio::recording_preferences::RecordingPreferences::default();
        preferences.save_folder = dir.path().join("recordings");
        let store = app.store("recording_preferences.json").unwrap();
        store.set("preferences", serde_json::to_value(preferences).unwrap());
        store.save().unwrap();

        let completed = Arc::new(Mutex::new(None::<serde_json::Value>));
        let completed_sink = Arc::clone(&completed);
        let complete_listener = app.handle().listen("import-complete", move |event| {
            if let Ok(payload) = serde_json::from_str(event.payload()) {
                *completed_sink.lock().unwrap() = Some(payload);
            }
        });
        let failed = Arc::new(Mutex::new(None::<serde_json::Value>));
        let failed_sink = Arc::clone(&failed);
        let error_listener = app.handle().listen("import-error", move |event| {
            if let Ok(payload) = serde_json::from_str(event.payload()) {
                *failed_sink.lock().unwrap() = Some(payload);
            }
        });

        let job_id = import_start(
            app.handle().clone(),
            source.to_string_lossy().into_owned(),
            "Silent import coverage".into(),
            None,
            Some("parakeet-tdt-0.6b-v3-int8".into()),
            Some("parakeet".into()),
            Some(false),
            None,
            None,
            None,
        )
        .await
        .unwrap();

        for _ in 0..500 {
            if completed.lock().unwrap().is_some() || failed.lock().unwrap().is_some() {
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }

        let result = completed.lock().unwrap().clone().unwrap_or_else(|| {
            panic!("silent audio import did not complete: {:?}", failed.lock().unwrap())
        });
        assert_eq!(result["jobId"], job_id);
        assert_eq!(result["segmentsCount"], 0);
        assert_eq!(result["summaryStatus"], "skipped");
        let meeting_id = result["meetingId"].as_str().unwrap();
        let pool = app.state::<crate::state::AppState>().db_manager.pool().clone();
        let meeting: (String, Option<f64>, Option<String>) = sqlx::query_as(
            "SELECT title, duration, folder_path FROM meetings WHERE id = ?",
        )
        .bind(meeting_id)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(meeting.0, "Silent import coverage");
        assert_eq!(meeting.1, Some(0.0));
        let folder = dir.path().join("recordings").join(meeting.2.unwrap());
        assert!(folder.join("audio.wav").is_file());
        let metadata: serde_json::Value =
            serde_json::from_slice(&std::fs::read(folder.join("metadata.json")).unwrap()).unwrap();
        assert_eq!(metadata["duration_seconds"], 2.0);
        assert_eq!(metadata["source"], "import");

        let transcript: (String, f64, f64, f64) = sqlx::query_as(
            "SELECT transcript, audio_start_time, audio_end_time, duration FROM transcripts WHERE meeting_id = ?",
        )
        .bind(meeting_id)
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(transcript.0, "[No speech detected in audio recording]");
        assert_eq!((transcript.1, transcript.2, transcript.3), (0.0, 0.0, 0.0));
        assert!(import_status(job_id).await.unwrap().is_none());
        app.handle().unlisten(complete_listener);
        app.handle().unlisten(error_listener);
    }

    #[test]
    fn test_temp_file_guard_removes_partial_file_when_dropped() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("temporary.wav");
        std::fs::write(&path, b"partial media").unwrap();
        {
            let _guard = TempFileGuard(path.clone());
            assert!(path.exists());
        }
        assert!(!path.exists());
    }
}
