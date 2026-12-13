#![allow(unexpected_cfgs)]
// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

pub(crate) mod build_config {
    include!(concat!(env!("OUT_DIR"), "/oauth_config.rs"));
}

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex as StdMutex;
// Removed unused import

// Performance optimization: Conditional logging macros for hot paths
#[cfg(debug_assertions)]
macro_rules! perf_debug {
    ($($arg:tt)*) => {
        log::debug!($($arg)*)
    };
}

#[cfg(not(debug_assertions))]
macro_rules! perf_debug {
    ($($arg:tt)*) => {};
}

#[cfg(debug_assertions)]
#[allow(unused_macros)]
macro_rules! perf_trace {
    ($($arg:tt)*) => {
        log::trace!($($arg)*)
    };
}

#[cfg(not(debug_assertions))]
#[allow(unused_macros)]
macro_rules! perf_trace {
    ($($arg:tt)*) => {};
}

// Make these macros available to other modules
#[allow(unused_imports)]
pub(crate) use perf_debug;
#[allow(unused_imports)]
pub(crate) use perf_trace;

// Re-export async logging macros for external use (removed due to macro conflicts)

// Declare audio module
pub mod analytics;
pub mod api;
pub mod audio;
pub mod calendar;
pub mod config;
pub mod console_utils;
pub mod database;
pub mod doodle;
pub mod notifications;
pub mod ollama;
pub mod onboarding;
pub mod openai;
pub mod anthropic;
pub mod groq;
pub mod interpreter;
pub mod openrouter;
pub mod parakeet_engine;
pub mod progress;
pub mod reset;
pub mod state;
pub mod summary;
pub mod tray;
pub mod utils;
pub mod whisper_engine;

use audio::{list_audio_devices, AudioDevice, trigger_audio_permission};
use log::{error as log_error, info as log_info};
use notifications::commands::NotificationManagerState;
use std::sync::Arc;
use tauri::{AppHandle, Manager, Runtime};
use tokio::sync::RwLock;

type SplitLogger = (log::LevelFilter, Box<dyn log::Log>);

enum StartupLogDestination {
    Persistent(PathBuf),
    Stream,
}

fn startup_log_directory(app_data_dir: &Path) -> PathBuf {
    #[cfg(debug_assertions)]
    {
        app_data_dir.join("logs-dev")
    }

    #[cfg(not(debug_assertions))]
    {
        app_data_dir.join("logs")
    }
}

fn acquire_startup_logger<T, E>(
    app_data_dir: Option<PathBuf>,
    mut acquire: impl FnMut(StartupLogDestination) -> Result<T, E>,
) -> Result<(T, bool), E> {
    if let Some(app_data_dir) = app_data_dir {
        if let Ok(logger) = acquire(StartupLogDestination::Persistent(
            startup_log_directory(&app_data_dir),
        )) {
            return Ok((logger, true));
        }
    }

    acquire(StartupLogDestination::Stream).map(|logger| (logger, false))
}

fn minomeet_log_builder(
    targets: Vec<tauri_plugin_log::Target>,
    verbose: bool,
) -> tauri_plugin_log::Builder {
    let builder = tauri_plugin_log::Builder::new()
        .targets(targets)
        .rotation_strategy({
            #[cfg(debug_assertions)]
            {
                tauri_plugin_log::RotationStrategy::KeepSome(10)
            }
            #[cfg(not(debug_assertions))]
            {
                tauri_plugin_log::RotationStrategy::KeepSome(5)
            }
        })
        .max_file_size(10_000_000)
        .timezone_strategy(tauri_plugin_log::TimezoneStrategy::UseLocal)
        .format(|out, message, record| {
            let line = utils::bounded_log_line(format_args!(
                "[{}][{}][{}][{}:{}] {}",
                chrono::Local::now().format("%Y-%m-%d %H:%M:%S%.3f"),
                record.level(),
                record.target(),
                record.file().unwrap_or("unknown"),
                record.line().unwrap_or(0),
                message
            ));
            out.finish(format_args!("{}", line))
        });

    if verbose {
        builder
            .level(log::LevelFilter::Info)
            .level_for("app_lib", log::LevelFilter::Debug)
    } else {
        builder
            .level(log::LevelFilter::Warn)
            .level_for("app_lib", log::LevelFilter::Info)
    }
}

fn split_startup_logger<R: Runtime>(
    app: &AppHandle<R>,
    app_data_dir: Option<PathBuf>,
    verbose: bool,
) -> Result<(SplitLogger, bool), tauri_plugin_log::Error> {
    acquire_startup_logger(app_data_dir, |destination| {
        let targets = match destination {
            StartupLogDestination::Persistent(path) => {
                #[cfg(debug_assertions)]
                {
                    vec![
                        tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::Stdout),
                        tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::Folder {
                            path,
                            file_name: None,
                        }),
                    ]
                }
                #[cfg(not(debug_assertions))]
                {
                    vec![tauri_plugin_log::Target::new(
                        tauri_plugin_log::TargetKind::Folder {
                            path,
                            file_name: None,
                        },
                    )]
                }
            }
            StartupLogDestination::Stream => {
                #[cfg(debug_assertions)]
                {
                    vec![tauri_plugin_log::Target::new(
                        tauri_plugin_log::TargetKind::Stdout,
                    )]
                }
                #[cfg(not(debug_assertions))]
                {
                    vec![tauri_plugin_log::Target::new(
                        tauri_plugin_log::TargetKind::Stderr,
                    )]
                }
            }
        };
        let (_, level, logger) = minomeet_log_builder(targets, verbose).split(app)?;
        Ok((level, logger))
    })
}
static RECORDING_FLAG: AtomicBool = AtomicBool::new(false);

#[cfg(target_os = "windows")]
static ONNX_RUNTIME_INIT_ERROR: std::sync::OnceLock<String> = std::sync::OnceLock::new();

pub(crate) fn ensure_onnx_runtime_available() -> anyhow::Result<()> {
    #[cfg(target_os = "windows")]
    if let Some(error) = ONNX_RUNTIME_INIT_ERROR.get() {
        anyhow::bail!("{error}");
    }

    Ok(())
}

#[cfg(target_os = "windows")]
fn catch_onnx_runtime_init<F, E>(init: F) -> Result<(), String>
where
    F: FnOnce() -> Result<(), E>,
    E: std::fmt::Display,
{
    match std::panic::catch_unwind(std::panic::AssertUnwindSafe(init)) {
        Ok(result) => result.map_err(|error| error.to_string()),
        Err(payload) => {
            let message = payload
                .downcast_ref::<&str>()
                .copied()
                .or_else(|| payload.downcast_ref::<String>().map(String::as_str))
                .unwrap_or("unknown panic");
            Err(format!("ONNX Runtime initialization panicked: {message}"))
        }
    }
}

#[cfg(target_os = "windows")]
fn record_onnx_runtime_failure(error: String) {
    log::error!("{error}");
    let _ = ONNX_RUNTIME_INIT_ERROR.set(error);
}

#[cfg(all(test, target_os = "windows"))]
mod onnx_runtime_tests {
    use super::catch_onnx_runtime_init;

    #[test]
    fn catch_onnx_runtime_init_converts_errors_and_panics() {
        assert!(catch_onnx_runtime_init(|| Ok::<(), &str>(())).is_ok());
        assert_eq!(
            catch_onnx_runtime_init(|| Err::<(), _>("initializer error")),
            Err("initializer error".to_string())
        );

        let error = catch_onnx_runtime_init(|| -> Result<(), &str> {
            panic!("synthetic loader panic");
        })
        .unwrap_err();
        assert!(error.contains("synthetic loader panic"));
    }
}

// Global language preference storage (default to "auto-translate" for automatic translation to English)
static LANGUAGE_PREFERENCE: std::sync::LazyLock<StdMutex<String>> =
    std::sync::LazyLock::new(|| StdMutex::new("auto-translate".to_string()));

#[derive(Debug, Deserialize)]
struct RecordingArgs {
    save_path: String,
}

#[derive(Debug, Serialize, Clone)]
struct TranscriptionStatus {
    chunks_in_queue: usize,
    is_processing: bool,
    last_activity_ms: u64,
}

#[tauri::command]
async fn start_recording<R: Runtime>(
    app: AppHandle<R>,
    mic_device_name: Option<String>,
    system_device_name: Option<String>,
    meeting_name: Option<String>,
    capture_mode: Option<String>,
) -> Result<(), String> {
    log_info!(
        "Recording start requested; microphone_configured={}, system_audio_configured={}, meeting_name_configured={}, capture_mode={:?}",
        mic_device_name.is_some(),
        system_device_name.is_some(),
        meeting_name.is_some(),
        capture_mode
    );

    if is_recording().await {
        return Err("Recording already in progress".to_string());
    }

    // Call the actual audio recording system with meeting name
    match audio::recording_commands::start_recording_with_devices_and_meeting(
        app.clone(),
        mic_device_name,
        system_device_name,
        meeting_name.clone(),
        capture_mode,
    )
    .await
    {
        Ok(_) => {
            RECORDING_FLAG.store(true, Ordering::SeqCst);
            tray::update_tray_menu(&app);

            log_info!("Recording started successfully");

            // Show recording started notification through NotificationManager
            // This respects user's notification preferences
            let notification_manager_state = app.state::<NotificationManagerState<R>>();
            if let Err(e) = notifications::commands::show_recording_started_notification(
                &app,
                &notification_manager_state,
                meeting_name.clone(),
            )
            .await
            {
                log_error!(
                    "Failed to show recording started notification: {}",
                    e
                );
            } else {
                log_info!("Successfully showed recording started notification");
            }

            Ok(())
        }
        Err(e) => {
            log_error!("Failed to start audio recording: {}", e);
            Err(format!("Failed to start recording: {}", e))
        }
    }
}

#[tauri::command]
async fn stop_recording<R: Runtime>(app: AppHandle<R>, args: RecordingArgs) -> Result<audio::recording_commands::StopOutcome, String> {
    log_info!("Attempting to stop recording...");

    // Call the actual audio recording system to stop
    match audio::recording_commands::stop_recording(
        app.clone(),
        audio::recording_commands::RecordingArgs {
            save_path: args.save_path.clone(),
        },
    )
    .await
    {
        Ok(audio::recording_commands::StopOutcome::Stopped) => {
            RECORDING_FLAG.store(false, Ordering::SeqCst);
            tray::update_tray_menu(&app);

            // Validate path does not contain parent traversal before creating save folder
            let save_path = std::path::Path::new(&args.save_path);
            if save_path.components().any(|c| matches!(c, std::path::Component::ParentDir)) {
                return Err("Refusing to create directory with parent traversal path".to_string());
            }
            if let Some(parent) = save_path.parent() {
                if !parent.exists() {
                    log_info!("Creating directory: {:?}", parent);
                    if let Err(e) = std::fs::create_dir_all(parent) {
                        let err_msg = format!("Failed to create save directory: {}", e);
                        log_error!("{}", err_msg);
                        return Err(err_msg);
                    }
                }
            }

            // Show recording stopped notification through NotificationManager
            // This respects user's notification preferences
            let notification_manager_state = app.state::<NotificationManagerState<R>>();
            if let Err(e) = notifications::commands::show_recording_stopped_notification(
                &app,
                &notification_manager_state,
            )
            .await
            {
                log_error!(
                    "Failed to show recording stopped notification: {}",
                    e
                );
            } else {
                log_info!("Successfully showed recording stopped notification");
            }

            Ok(audio::recording_commands::StopOutcome::Stopped)
        }
        Ok(outcome) => Ok(outcome),
        Err(e) => {
            log_error!("Failed to stop audio recording: {}", e);
            // Still update the flag even if stopping failed
            RECORDING_FLAG.store(false, Ordering::SeqCst);
            tray::update_tray_menu(&app);
            Err(format!("Failed to stop recording: {}", e))
        }
    }
}

#[tauri::command]
async fn is_recording() -> bool {
    audio::recording_commands::is_recording().await
}

#[tauri::command]
fn get_transcription_status() -> TranscriptionStatus {
    TranscriptionStatus {
        chunks_in_queue: 0,
        is_processing: false,
        last_activity_ms: 0,
    }
}

const ALLOWED_MEDIA_EXTENSIONS: &[&str] = &[
    "wav", "mp3", "mp4", "m4a", "aac", "flac", "ogg", "opus", "webm", "mov", "mkv", "avi",
];
const MAX_AUDIO_READ_BYTES: u64 = 2 * 1024 * 1024 * 1024; // 2 GiB
const ALLOWED_TRANSCRIPT_EXTENSIONS: &[&str] = &["txt", "md", "json", "srt", "vtt"];

fn validate_media_read_path(raw_path: &str) -> Result<std::path::PathBuf, String> {
    let trimmed = raw_path.trim();
    if trimmed.is_empty() {
        return Err("Audio file path cannot be empty".to_string());
    }
    let path = std::path::Path::new(trimmed);
    if path.components().any(|c| matches!(c, std::path::Component::ParentDir)) {
        return Err("Parent directory traversal is not allowed in audio file path".to_string());
    }
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .ok_or_else(|| "Audio file must have a valid media extension".to_string())?;
    if !ALLOWED_MEDIA_EXTENSIONS.contains(&ext.as_str()) {
        return Err(format!("Unsupported media extension '.{}' for read_audio_file", ext));
    }
    let meta = std::fs::metadata(path)
        .map_err(|e| format!("Failed to inspect audio file metadata: {}", e))?;
    if !meta.is_file() {
        return Err("Target path is not a regular file".to_string());
    }
    if meta.len() > MAX_AUDIO_READ_BYTES {
        return Err("Audio file exceeds maximum readable size (2 GiB)".to_string());
    }
    path.canonicalize()
        .map_err(|e| format!("Failed to resolve audio file path: {}", e))
}

fn validate_transcript_save_path(raw_path: &str) -> Result<std::path::PathBuf, String> {
    let trimmed = raw_path.trim();
    if trimmed.is_empty() {
        return Err("Transcript path cannot be empty".to_string());
    }
    let path = std::path::Path::new(trimmed);
    if path.components().any(|c| matches!(c, std::path::Component::ParentDir)) {
        return Err("Parent directory traversal is not allowed in transcript path".to_string());
    }
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .ok_or_else(|| "Transcript path must have an allowed text/document extension".to_string())?;
    if !ALLOWED_TRANSCRIPT_EXTENSIONS.contains(&ext.as_str()) {
        return Err(format!("Unsupported transcript extension '.{}'", ext));
    }
    Ok(path.to_path_buf())
}

#[tauri::command]
fn read_audio_file(file_path: String) -> Result<Vec<u8>, String> {
    let safe_path = validate_media_read_path(&file_path)?;
    std::fs::read(&safe_path).map_err(|e| format!("Failed to read audio file: {}", e))
}

#[tauri::command]
async fn save_transcript(file_path: String, content: String) -> Result<(), String> {
    log_info!("Saving transcript");
    let safe_path = validate_transcript_save_path(&file_path)?;

    // Ensure parent directory exists
    if let Some(parent) = safe_path.parent() {
        if !parent.as_os_str().is_empty() && !parent.exists() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create directory: {}", e))?;
        }
    }

    // Write content to file
    std::fs::write(&safe_path, content)
        .map_err(|e| format!("Failed to write transcript: {}", e))?;

    log_info!("Transcript saved successfully");
    Ok(())
}

const MAX_DOWNLOAD_EXPORT_BYTES: usize = 100 * 1024 * 1024; // 100 MiB

pub fn sanitize_download_filename(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed.contains('\0')
        || trimmed.contains('\r')
        || trimmed.contains('\n')
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed == "."
        || trimmed == ".."
    {
        return Err("Invalid download filename".to_string());
    }
    let name = std::path::Path::new(trimmed)
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|n| !n.is_empty() && *n != "." && *n != ".." && *n == trimmed)
        .ok_or_else(|| "Download filename must be a plain relative file name".to_string())?;
    Ok(name.to_string())
}

#[tauri::command]
async fn save_file_to_downloads(
    filename: String,
    content: Option<String>,
    bytes: Option<Vec<u8>>,
) -> Result<String, String> {
    let safe_name = sanitize_download_filename(&filename)?;
    log_info!("Saving export file to system Downloads: {}", safe_name);

    let payload_len = bytes
        .as_ref()
        .map(|b| b.len())
        .or_else(|| content.as_ref().map(|c| c.len()))
        .ok_or_else(|| "No content provided to save".to_string())?;
    if payload_len > MAX_DOWNLOAD_EXPORT_BYTES {
        return Err("Export payload exceeds maximum size (100 MiB)".to_string());
    }

    let download_dir = dirs::download_dir()
        .or_else(|| dirs::home_dir().map(|h| h.join("Downloads")))
        .ok_or_else(|| "Could not determine system Downloads folder".to_string())?;

    let target_path = write_export_file_to_dir(
        &download_dir,
        &safe_name,
        content.as_deref(),
        bytes.as_deref(),
    )?;
    log_info!("File saved to Downloads successfully: {:?}", target_path);
    Ok(target_path.to_string_lossy().to_string())
}

fn write_export_file_to_dir(
    download_dir: &Path,
    safe_name: &str,
    content: Option<&str>,
    bytes: Option<&[u8]>,
) -> Result<PathBuf, String> {
    std::fs::create_dir_all(&download_dir)
        .map_err(|e| format!("Failed to create Downloads directory: {}", e))?;

    let path_buf = std::path::Path::new(&safe_name);
    let stem = path_buf
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or(&safe_name);
    let extension = path_buf.extension().and_then(|e| e.to_str());

    // Never overwrite an existing file: append " (1)", " (2)"
    let mut target_path = download_dir.join(&safe_name);
    let mut counter = 1u32;
    while target_path.exists() {
        if counter > 1000 {
            return Err("Too many duplicate export files in Downloads directory".to_string());
        }
        let new_name = match extension {
            Some(ext) => format!("{} ({}).{}", stem, counter, ext),
            None => format!("{} ({})", stem, counter),
        };
        target_path = download_dir.join(new_name);
        counter += 1;
    }

    if let Some(b) = bytes {
        std::fs::write(&target_path, b)
            .map_err(|e| format!("Failed to write file to Downloads: {}", e))?;
    } else if let Some(c) = content {
        std::fs::write(&target_path, c.as_bytes())
            .map_err(|e| format!("Failed to write file to Downloads: {}", e))?;
    } else {
        return Err("No content provided to save".to_string());
    }

    // Verify written file exists and is valid
    let meta = std::fs::metadata(&target_path)
        .map_err(|e| format!("Failed to verify written file metadata: {}", e))?;
    if meta.len() == 0 {
        return Err("Written file is empty (0 bytes)".to_string());
    }

    if safe_name.to_lowercase().ends_with(".pdf") {
        if meta.len() < 1024 {
            return Err(format!(
                "Generated PDF file size is suspiciously small: {} bytes (expected > 1 KB)",
                meta.len()
            ));
        }
        use std::io::Read;
        let mut header = [0u8; 5];
        let mut f = std::fs::File::open(&target_path)
            .map_err(|e| format!("Failed to open PDF file for validation: {}", e))?;
        if f.read_exact(&mut header).is_err() || &header != b"%PDF-" {
            return Err("Generated file does not start with valid %PDF- magic bytes".to_string());
        }
    }

    Ok(target_path)
}

// Audio level monitoring commands
#[tauri::command]
async fn start_audio_level_monitoring<R: Runtime>(
    app: AppHandle<R>,
    device_names: Vec<String>,
) -> Result<(), String> {
    log_info!(
        "Starting audio level monitoring for devices: {:?}",
        device_names
    );

    audio::simple_level_monitor::start_monitoring(app, device_names)
        .await
        .map_err(|e| format!("Failed to start audio level monitoring: {}", e))
}

#[tauri::command]
async fn stop_audio_level_monitoring() -> Result<(), String> {
    log_info!("Stopping audio level monitoring");

    audio::simple_level_monitor::stop_monitoring()
        .await
        .map_err(|e| format!("Failed to stop audio level monitoring: {}", e))
}

#[tauri::command]
async fn is_audio_level_monitoring() -> bool {
    audio::simple_level_monitor::is_monitoring()
}

// Analytics commands are now handled by analytics::commands module

// Whisper commands are now handled by whisper_engine::commands module

#[tauri::command]
async fn get_audio_devices() -> Result<Vec<AudioDevice>, String> {
    list_audio_devices()
        .await
        .map_err(|e| format!("Failed to list audio devices: {}", e))
}

#[tauri::command]
async fn trigger_microphone_permission() -> Result<bool, String> {
    trigger_audio_permission()
        .map_err(|e| format!("Failed to trigger microphone permission: {}", e))
}

#[tauri::command]
async fn start_recording_with_devices<R: Runtime>(
    app: AppHandle<R>,
    mic_device_name: Option<String>,
    system_device_name: Option<String>,
    capture_mode: Option<String>,
) -> Result<(), String> {
    start_recording_with_devices_and_meeting(app, mic_device_name, system_device_name, None, capture_mode).await
}

#[tauri::command]
async fn start_recording_with_devices_and_meeting<R: Runtime>(
    app: AppHandle<R>,
    mic_device_name: Option<String>,
    system_device_name: Option<String>,
    meeting_name: Option<String>,
    capture_mode: Option<String>,
) -> Result<(), String> {
    log_info!(
        "Recording start requested; microphone_configured={}, system_audio_configured={}, meeting_name_configured={}, capture_mode={:?}",
        mic_device_name.is_some(),
        system_device_name.is_some(),
        meeting_name.is_some(),
        capture_mode
    );
    let meeting_name_for_notification = meeting_name.clone();
    let recording_result = if mic_device_name.is_none() && system_device_name.is_none() {
        audio::recording_commands::start_recording_with_meeting_name(app.clone(), meeting_name, capture_mode)
            .await
    } else {
        audio::recording_commands::start_recording_with_devices_and_meeting(
            app.clone(),
            mic_device_name,
            system_device_name,
            meeting_name,
            capture_mode,
        )
        .await
    };

    match recording_result {
        Ok(_) => {
            log_info!("Recording started successfully via tauri command");

            // Show recording started notification through NotificationManager
            // This respects user's notification preferences
            let notification_manager_state = app.state::<NotificationManagerState<R>>();
            if let Err(e) = notifications::commands::show_recording_started_notification(
                &app,
                &notification_manager_state,
                meeting_name_for_notification.clone(),
            )
            .await
            {
                log_error!(
                    "Failed to show recording started notification: {}",
                    e
                );
            }

            Ok(())
        }
        Err(e) => {
            log_error!("Failed to start recording via tauri command: {}", e);
            Err(e)
        }
    }
}

#[tauri::command]
async fn set_language_preference(language: String) -> Result<(), String> {
    let mut lang_pref = LANGUAGE_PREFERENCE
        .lock()
        .map_err(|e| format!("Failed to set language preference: {}", e))?;
    log_info!("Setting language preference to: {}", language);
    *lang_pref = language;
    Ok(())
}

// Internal helper function to get language preference (for use within Rust code)
pub fn get_language_preference_internal() -> Option<String> {
    LANGUAGE_PREFERENCE.lock().ok().map(|lang| lang.clone())
}

pub fn run() {
    let mut builder = tauri::Builder::default();

    #[cfg(any(target_os = "macos", windows, target_os = "linux"))]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            log_info!(
                "Second app instance requested; argument_count={}, cwd_present={}",
                args.len(),
                !cwd.is_empty()
            );

            tray::focus_main_window(app);
        }));
    }

    let app = match builder
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_log::Builder::new().skip_logger().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(whisper_engine::parallel_commands::ParallelProcessorState::new())
        .manage(Arc::new(RwLock::new(
            None::<notifications::manager::NotificationManager<tauri::Wry>>,
        )) as NotificationManagerState<tauri::Wry>)
        .manage(audio::init_system_audio_state())
        .manage(summary::summary_engine::ModelManagerState(Arc::new(tokio::sync::Mutex::new(None))))
        .manage(calendar::CalendarState::new())
        .manage(audio::ffmpeg::FfmpegStatusState::default())
        .setup(|_app| {
            let verbose = cfg!(debug_assertions)
                || std::env::var("MINOMEET_DEBUG_LOG")
                    .map(|value| value == "1" || value.eq_ignore_ascii_case("true"))
                    .unwrap_or(false);
            let app_data_dir = _app.path().app_data_dir().ok();
            if let Some(ref dir) = app_data_dir {
                audio::ffmpeg::init_app_data_dir(dir.clone());
            }
            {
                use tauri::Emitter;
                let handle = _app.handle().clone();
                tauri::async_runtime::spawn_blocking(move || {
                    let state = handle.state::<audio::ffmpeg::FfmpegStatusState>();
                    let checked = audio::ffmpeg::run_startup_ffmpeg_check(&state);
                    let _ = handle.emit("ffmpeg-download-progress", &checked);
                });
            }
            match split_startup_logger(_app.handle(), app_data_dir, verbose) {
                Ok(((level, logger), persistent)) => {
                    if tauri_plugin_log::attach_logger(level, logger).is_err() || !persistent {
                        eprintln!("Minomeet logging is unavailable or degraded.");
                    }
                }
                Err(_) => eprintln!("Minomeet logging is unavailable or degraded."),
            }

            log::info!("[STARTUP] Application process started");
            log::info!("[STARTUP] Loading configuration");
            log::info!("[STARTUP] Initializing Tauri");

            #[cfg(target_os = "windows")]
            match _app.path().resolve(
                "onnxruntime.dll",
                tauri::path::BaseDirectory::Resource,
            ) {
                Ok(runtime_path) => {
                    match catch_onnx_runtime_init(|| {
                        ort::init_from(runtime_path.to_string_lossy().into_owned())
                            .with_telemetry(false)
                            .commit()
                            .map(|_| ())
                    }) {
                        Ok(()) => log::info!(
                            "Initialized bundled ONNX Runtime from {}",
                            runtime_path.display()
                        ),
                        Err(error) => record_onnx_runtime_failure(format!(
                            "Failed to initialize bundled ONNX Runtime from {}: {}",
                            runtime_path.display(),
                            error
                        )),
                    }
                }
                Err(error) => record_onnx_runtime_failure(format!(
                    "Failed to resolve bundled ONNX Runtime resource: {}",
                    error
                )),
            };
            log::info!("Application setup complete");

            // Initialize system tray
            if let Err(e) = tray::create_tray(_app.handle()) {
                log::error!("Failed to create system tray: {}", e);
            }

            // Initialize notification system with proper defaults
            log::info!("Initializing notification system...");
            let app_for_notif = _app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let notif_state = app_for_notif.state::<NotificationManagerState<tauri::Wry>>();
                match notifications::commands::initialize_notification_manager(app_for_notif.clone()).await {
                    Ok(manager) => {
                        // Set default consent and permissions on first launch
                        if let Err(e) = manager.set_consent(true).await {
                            log::error!("Failed to set initial consent: {}", e);
                        }
                        if let Err(e) = manager.request_permission().await {
                            log::error!("Failed to request initial permission: {}", e);
                        }

                        // Store the initialized manager
                        let mut state_lock = notif_state.write().await;
                        *state_lock = Some(manager);
                        log::info!("Notification system initialized with default permissions");
                    }
                    Err(e) => {
                        log::error!("Failed to initialize notification manager: {}", e);
                    }
                }
            });

            // Set models directory to use app_data_dir (unified storage location)
            whisper_engine::commands::set_models_directory(&_app.handle());

            // Initialize Whisper engine on startup
            tauri::async_runtime::spawn(async {
                if let Err(e) = whisper_engine::commands::whisper_init().await {
                    log::error!("Failed to initialize Whisper engine on startup: {}", e);
                }
            });

            // Set Parakeet models directory
            parakeet_engine::commands::set_models_directory(&_app.handle());

            // Initialize Parakeet engine on startup
            tauri::async_runtime::spawn(async {
                if let Err(e) = parakeet_engine::commands::parakeet_init().await {
                    log::error!("Failed to initialize Parakeet engine on startup: {}", e);
                }
            });

            // Initialize ModelManager for summary engine (async, non-blocking)
            let app_handle_for_model_manager = _app.handle().clone();
            tauri::async_runtime::spawn(async move {
                match summary::summary_engine::commands::init_model_manager_at_startup(&app_handle_for_model_manager).await {
                    Ok(_) => log::info!("ModelManager initialized successfully at startup"),
                    Err(e) => {
                        log::warn!("Failed to initialize ModelManager at startup: {}", e);
                        log::warn!("ModelManager will be lazy-initialized on first use");
                    }
                }
            });

            // Trigger system audio permission request on startup (similar to microphone permission)
            // #[cfg(target_os = "macos")]
            // {
            //     tauri::async_runtime::spawn(async {
            //         if let Err(e) = audio::permissions::trigger_system_audio_permission() {
            //             log::warn!("Failed to trigger system audio permission: {}", e);
            //         }
            //     });
            // }

            // Initialize database (handles first launch detection and conditional setup)
            log::info!("[STARTUP] Initializing backend services");
            if let Err(e) = tauri::async_runtime::block_on(async {
                database::setup::initialize_database_on_startup(&_app.handle()).await
            }) {
                log::error!("[STARTUP] Failed to initialize database: {}", e);
            }

            // One-time folder name migration (saves backup mapping JSON first)
            let app_handle_for_folder_mig = _app.handle().clone();
            tauri::async_runtime::spawn(async move {
                if let Some(state) = app_handle_for_folder_mig.try_state::<state::AppState>() {
                    if let Ok(app_dir) = app_handle_for_folder_mig.path().app_data_dir() {
                        let root = audio::storage::audio_dir(&app_handle_for_folder_mig).await;
                        if let Err(e) = audio::meeting_folders::migrate_existing_folders_once(
                            state.db_manager.pool(),
                            &root,
                            &app_dir,
                        )
                        .await
                        {
                            log::warn!("[STARTUP] Folder migration skipped/warning: {}", e);
                        }
                    }
                }
            });

            // Initialize bundled templates directory for dynamic template discovery
            log::info!("Initializing bundled templates directory...");
            if let Ok(resource_path) = _app.handle().path().resource_dir() {
                let templates_dir = resource_path.join("templates");
                log::info!("Setting bundled templates directory to: {:?}", templates_dir);
                summary::templates::set_bundled_templates_dir(templates_dir);
            } else {
                log::warn!("Failed to resolve resource directory for templates");
            }

            // macOS Window Activation & Focus
            #[cfg(target_os = "macos")]
            {
                let _ = _app.set_activation_policy(tauri::ActivationPolicy::Regular);
            }

            log::info!("[STARTUP] Creating main window");
            if let Some(main_win) = _app.get_webview_window("main") {
                log::info!("[STARTUP] Main window created");
                let _ = main_win.show();
                let _ = main_win.unminimize();
                let _ = main_win.set_focus();
            }

            // Check Metal availability
            log::info!("[STARTUP] Checking Metal availability");
            let profile = audio::hardware_detector::HardwareProfile::detect();
            let is_metal = matches!(profile.gpu_type, audio::hardware_detector::GpuType::Metal);
            log::info!("[STARTUP] Hardware detection: Metal={}, gpu_type={:?}", is_metal, profile.gpu_type);

            // One-time AI provider consistency repair + non-blocking startup AI health check
            let app_handle_for_ai_health = _app.handle().clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_millis(800)).await;
                if let Some(state) = app_handle_for_ai_health.try_state::<state::AppState>() {
                    let pool = state.db_manager.pool();
                    if let Some(repair_msg) = summary::ai_provider_store::repair_provider_mismatch_if_needed(pool).await {
                        let _ = tauri::Emitter::emit(&app_handle_for_ai_health, "ai-provider-repaired", repair_msg);
                    }
                    let _ = summary::ai_provider_store::run_ai_health_check_inner(&app_handle_for_ai_health, pool).await;
                }
            });

            log::info!("[STARTUP] Application ready");

            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    api.prevent_close();
                    if let Err(e) = window.hide() {
                        log::error!("Failed to hide main window on close request: {}", e);
                    } else {
                        log::info!("Main window hidden to tray on close request");
                    }
                }
            } else if let tauri::WindowEvent::Focused(true) = event {
                let app_handle = window.app_handle().clone();
                tauri::async_runtime::spawn(async move {
                    if let Some(cal_state) = app_handle.try_state::<calendar::CalendarState>() {
                        calendar::commands::proactive_refresh_accounts(&app_handle, &cal_state).await;
                    }
                });
            }
        })
        .invoke_handler(tauri::generate_handler![
            start_recording,
            stop_recording,
            is_recording,
            get_transcription_status,
            read_audio_file,
            save_transcript,
            save_file_to_downloads,
            doodle::doodle_sync,
            analytics::commands::init_analytics,
            analytics::commands::disable_analytics,
            analytics::commands::track_event,
            analytics::commands::identify_user,
            analytics::commands::track_meeting_started,
            analytics::commands::track_recording_started,
            analytics::commands::track_recording_stopped,
            analytics::commands::track_meeting_deleted,
            analytics::commands::track_settings_changed,
            analytics::commands::track_feature_used,
            analytics::commands::is_analytics_enabled,
            analytics::commands::start_analytics_session,
            analytics::commands::end_analytics_session,
            analytics::commands::track_daily_active_user,
            analytics::commands::track_user_first_launch,
            analytics::commands::is_analytics_session_active,
            analytics::commands::track_summary_generation_started,
            analytics::commands::track_summary_generation_completed,
            analytics::commands::track_summary_regenerated,
            analytics::commands::track_model_changed,
            analytics::commands::track_custom_prompt_used,
            analytics::commands::track_meeting_ended,
            analytics::commands::track_analytics_enabled,
            analytics::commands::track_analytics_disabled,
            analytics::commands::track_analytics_transparency_viewed,
            whisper_engine::commands::whisper_init,
            whisper_engine::commands::whisper_get_available_models,
            whisper_engine::commands::whisper_load_model,
            whisper_engine::commands::whisper_get_current_model,
            whisper_engine::commands::whisper_is_model_loaded,
            whisper_engine::commands::whisper_has_available_models,
            whisper_engine::commands::whisper_validate_model_ready,
            whisper_engine::commands::whisper_transcribe_audio,
            whisper_engine::commands::whisper_get_models_directory,
            whisper_engine::commands::whisper_download_model,
            whisper_engine::commands::whisper_cancel_download,
            whisper_engine::commands::whisper_delete_corrupted_model,
            // Parakeet engine commands
            parakeet_engine::commands::parakeet_init,
            parakeet_engine::commands::parakeet_get_available_models,
            parakeet_engine::commands::parakeet_load_model,
            parakeet_engine::commands::parakeet_get_current_model,
            parakeet_engine::commands::parakeet_is_model_loaded,
            parakeet_engine::commands::parakeet_has_available_models,
            parakeet_engine::commands::parakeet_validate_model_ready,
            parakeet_engine::commands::parakeet_transcribe_audio,
            parakeet_engine::commands::parakeet_get_models_directory,
            parakeet_engine::commands::parakeet_download_model,
            parakeet_engine::commands::parakeet_retry_download,
            parakeet_engine::commands::parakeet_cancel_download,
            parakeet_engine::commands::parakeet_delete_corrupted_model,
            parakeet_engine::commands::open_parakeet_models_folder,
            // Parallel processing commands
            whisper_engine::parallel_commands::initialize_parallel_processor,
            whisper_engine::parallel_commands::start_parallel_processing,
            whisper_engine::parallel_commands::pause_parallel_processing,
            whisper_engine::parallel_commands::resume_parallel_processing,
            whisper_engine::parallel_commands::stop_parallel_processing,
            whisper_engine::parallel_commands::get_parallel_processing_status,
            whisper_engine::parallel_commands::get_system_resources,
            whisper_engine::parallel_commands::check_resource_constraints,
            whisper_engine::parallel_commands::calculate_optimal_workers,
            whisper_engine::parallel_commands::prepare_audio_chunks,
            whisper_engine::parallel_commands::test_parallel_processing_setup,
            get_audio_devices,
            trigger_microphone_permission,
            start_recording_with_devices,
            start_recording_with_devices_and_meeting,
            start_audio_level_monitoring,
            stop_audio_level_monitoring,
            is_audio_level_monitoring,
            // Recording pause/resume commands
            audio::recording_commands::pause_recording,
            audio::recording_commands::resume_recording,
            audio::recording_commands::is_recording_paused,
            audio::recording_commands::get_recording_state,
            audio::recording_commands::get_meeting_folder_path,
            audio::recording_commands::switch_audio_source,
            audio::recording_commands::get_active_audio_source,
            // Reload sync commands (retrieve transcript history and meeting name)
            audio::recording_commands::get_transcript_history,
            audio::recording_commands::get_recording_meeting_name,
            // Playback device detection (Bluetooth warning)
            audio::recording_commands::get_active_audio_output,
            // Audio recovery commands (for transcript recovery feature)
            audio::incremental_saver::recover_audio_from_checkpoints,
            audio::incremental_saver::cleanup_checkpoints,
            audio::incremental_saver::has_audio_checkpoints,
            console_utils::show_console,
            console_utils::hide_console,
            console_utils::toggle_console,
            ollama::get_ollama_models,
            ollama::pull_ollama_model,
            ollama::delete_ollama_model,
            ollama::get_ollama_model_context,
            openai::openai::get_openai_models,
            anthropic::anthropic::get_anthropic_models,
            groq::groq::get_groq_models,
            api::api_get_meetings,
            api::api_search_transcripts,
            api::api_get_profile,
            api::api_save_profile,
            api::api_update_profile,
            api::api_get_model_config,
            api::api_save_model_config,
            api::api_get_api_key,
            // api::api_get_auto_generate_setting,
            // api::api_save_auto_generate_setting,
            api::api_get_transcript_config,
            api::api_save_transcript_config,
            api::api_get_transcript_api_key,
            api::api_get_live_timing_settings,
            api::api_save_live_timing_settings,
            api::api_delete_meeting,
            api::api_get_meeting,
            api::api_get_meeting_metadata,
            api::api_get_meeting_transcripts,
            api::api_save_meeting_title,
            api::api_save_transcript,
            api::open_meeting_folder,
            api::test_backend_connection,
            api::debug_backend_connection,
            api::open_external_url,
            // Custom OpenAI commands
            api::api_save_custom_openai_config,
            api::api_get_custom_openai_config,
            api::api_test_custom_openai_connection,
            api::api_test_ai_connection,
            // Unified AI Provider Store
            summary::ai_provider_store::ai_provider_save,
            summary::ai_provider_store::ai_provider_load_status,
            summary::ai_provider_store::ai_provider_clear,
            summary::ai_provider_store::ai_provider_test,
            summary::ai_provider_store::api_get_default_llm,
            summary::ai_provider_store::api_set_default_llm,
            summary::ai_provider_store::api_run_ai_health_check,
            summary::ai_provider_store::api_query_default_llm,
            // Summary commands
            summary::commands::api_process_transcript,
            summary::commands::api_get_summary,
            summary::commands::api_save_meeting_summary,
            summary::commands::api_get_meeting_summary_language,
            summary::commands::api_save_meeting_summary_language,
            summary::commands::api_get_meeting_detected_summary_language,
            summary::commands::api_save_meeting_detected_summary_language,
            summary::commands::api_detect_transcript_summary_language,
            summary::commands::api_cancel_summary,
            summary::structured_mom::api_generate_structured_mom,
            summary::structured_mom::api_cancel_structured_mom,
            summary::commands::api_suggest_meeting_title,
            summary::followup_email::api_generate_followup_email,
            summary::ask_ai::api_ask_meetings_ai,
            // Transcript enhance commands
            summary::transcript_enhance::transcript_enhance,
            summary::transcript_enhance::meeting_transcript_revert,
            summary::transcript_enhance::transcript_segment_revert,
            summary::transcript_enhance::cancel_transcript_enhance,
            // Template commands
            summary::template_commands::api_list_templates,
            summary::template_commands::api_get_template_details,
            summary::template_commands::api_validate_template,
            // Built-in AI commands
            summary::summary_engine::commands::builtin_ai_list_models,
            summary::summary_engine::commands::builtin_ai_get_model_info,
            summary::summary_engine::commands::builtin_ai_download_model,
            summary::summary_engine::commands::builtin_ai_cancel_download,
            summary::summary_engine::commands::builtin_ai_delete_model,
            summary::summary_engine::commands::builtin_ai_is_model_ready,
            summary::summary_engine::commands::builtin_ai_get_available_summary_model,
            summary::summary_engine::commands::builtin_ai_get_recommended_model,
            openrouter::get_openrouter_models,
            audio::recording_preferences::get_recording_preferences,
            audio::recording_preferences::set_recording_preferences,
            audio::recording_preferences::get_default_recordings_folder_path,
            audio::recording_preferences::open_recordings_folder,
            audio::recording_preferences::select_recording_folder,
            audio::storage::api_scan_storage,
            audio::storage::api_get_storage_stats,
            audio::storage::api_invalidate_storage_cache,
            audio::meeting_folders::api_scan_orphan_folders,
            audio::meeting_folders::api_trash_orphan_folders,
            audio::meeting_folders::api_import_orphan_folder,
            audio::meeting_folders::api_bulk_delete_meetings,
            audio::storage::open_mailto,
            audio::storage::open_url,
            audio::recording_preferences::get_available_audio_backends,
            audio::recording_preferences::get_current_audio_backend,
            audio::recording_preferences::set_audio_backend,
            audio::recording_preferences::get_audio_backend_info,
            audio::recording_preferences::get_audio_backend_status,
            audio::recording_commands::set_recording_filters,
            audio::recording_commands::get_recording_engine_status,
            // Language preference commands
            set_language_preference,
            // Notification system commands
            notifications::commands::get_notification_settings,
            notifications::commands::set_notification_settings,
            notifications::commands::request_notification_permission,
            notifications::commands::show_notification,
            notifications::commands::show_test_notification,
            notifications::commands::is_dnd_active,
            notifications::commands::get_system_dnd_status,
            notifications::commands::set_manual_dnd,
            notifications::commands::set_notification_consent,
            notifications::commands::clear_notifications,
            notifications::commands::is_notification_system_ready,
            notifications::commands::initialize_notification_manager_manual,
            notifications::commands::test_notification_with_auto_consent,
            notifications::commands::get_notification_stats,
            // System audio capture commands
            audio::system_audio_commands::start_system_audio_capture_command,
            audio::system_audio_commands::list_system_audio_devices_command,
            audio::system_audio_commands::check_system_audio_permissions_command,
            audio::system_audio_commands::start_system_audio_monitoring,
            audio::system_audio_commands::stop_system_audio_monitoring,
            audio::system_audio_commands::get_system_audio_monitoring_status,
            // Screen Recording permission commands
            audio::permissions::check_screen_recording_permission_command,
            audio::permissions::request_screen_recording_permission_command,
            audio::permissions::trigger_system_audio_permission_command,
            // Database import commands
            database::commands::check_first_launch,
            database::commands::select_legacy_database_path,
            database::commands::detect_legacy_database,
            database::commands::check_default_legacy_database,
            database::commands::check_homebrew_database,
            database::commands::import_and_initialize_database,
            database::commands::initialize_fresh_database,
            // Database and Models path commands
            database::commands::get_database_directory,
            database::commands::open_database_folder,
            whisper_engine::commands::open_models_folder,
            // Onboarding commands
            onboarding::get_onboarding_status,
            onboarding::save_onboarding_status_cmd,
            onboarding::reset_onboarding_status_cmd,
            onboarding::complete_onboarding,
            onboarding::get_available_disk_space,
            // Application reset commands
            reset::reset_application_data,
            reset::relaunch_application,
            // System settings commands
            #[cfg(target_os = "macos")]
            utils::open_system_settings,
            // Retranscription commands
            audio::retranscription::start_retranscription_command,
            audio::retranscription::cancel_retranscription_command,
            audio::retranscription::is_retranscription_in_progress_command,
            // Import audio commands
            audio::import::select_and_validate_audio_command,
            audio::import::validate_audio_file_command,
            audio::import::start_import_audio_command,
            audio::import::cancel_import_command,
            audio::import::is_import_in_progress_command,
            audio::import::import_start,
            audio::import::import_cancel,
            audio::import::import_status,
            // FFmpeg runtime check & Audio tools installer commands
            audio::ffmpeg::get_ffmpeg_status,
            audio::ffmpeg::recheck_ffmpeg_status,
            audio::ffmpeg::download_ffmpeg_tool,
            audio::ffmpeg::pause_ffmpeg_download,
            audio::ffmpeg::cancel_ffmpeg_download,
            // Calendar & Meetings commands
            calendar::commands::calendar_get_providers_config,
            calendar::commands::calendar_start_sign_in,
            calendar::commands::calendar_cancel_sign_in,
            calendar::commands::calendar_list_accounts,
            calendar::commands::calendar_retry_keychain_access,
            calendar::commands::calendar_sign_out,
            calendar::commands::calendar_reauthenticate,
            calendar::commands::calendar_fetch_events,
            calendar::commands::calendar_clear_cached_events,
            calendar::commands::calendar_sign_out_all,
            calendar::commands::calendar_get_use_keychain,
            calendar::commands::calendar_set_use_keychain,
            calendar::commands::calendar_proactive_refresh,
            // AI Interpreter (Beta) commands (M1)
            interpreter::commands::interpreter_get_supported_languages,
            interpreter::commands::interpreter_get_model_status,
            interpreter::commands::interpreter_check_language_support,
            interpreter::commands::interpreter_download_parakeet_model,
            interpreter::commands::interpreter_cancel_parakeet_download,
            interpreter::commands::interpreter_get_parakeet_download_status,
            interpreter::commands::interpreter_get_default_ai_status,
            interpreter::commands::interpreter_classify_output_device,
            interpreter::commands::interpreter_test_microphone,
            interpreter::commands::interpreter_test_output_device,
            interpreter::commands::interpreter_test_translated_audio,
            interpreter::commands::interpreter_open_voice_install_settings,
            interpreter::commands::interpreter_validate_config,
            interpreter::commands::interpreter_get_settings,
            interpreter::commands::interpreter_save_settings,
            interpreter::commands::interpreter_reset_settings,
            interpreter::commands::interpreter_start_session,
            interpreter::commands::interpreter_stop_session,
            interpreter::commands::interpreter_pause_translation,
            interpreter::commands::interpreter_resume_translation,
            interpreter::commands::interpreter_set_direction,
            interpreter::commands::interpreter_list_output_devices,
            interpreter::commands::interpreter_list_tts_voices,
            interpreter::commands::interpreter_detect_virtual_mics,
            interpreter::commands::interpreter_run_virtual_mic_test,
            interpreter::commands::interpreter_set_mute,
            interpreter::commands::interpreter_update_gains,
            interpreter::commands::interpreter_attach_meeting,
            interpreter::commands::interpreter_get_session_segments,
            interpreter::commands::interpreter_get_diagnostics,
        ])
        .build(tauri::generate_context!())
    {
        Ok(app) => app,
        Err(e) => {
            eprintln!("[STARTUP ERROR] Error while building Tauri application: {}", e);
            log::error!("[STARTUP ERROR] Error while building Tauri application: {}", e);
            return;
        }
    };

        app.run(|_app_handle, event| {
            match event {
                #[cfg(target_os = "macos")]
                tauri::RunEvent::Reopen { .. } => {
                    tray::focus_main_window(_app_handle);
                }
                tauri::RunEvent::Exit => {
                    log::info!("Application exiting, cleaning up resources...");
                    tauri::async_runtime::block_on(async {
                        // Clean up database connection and checkpoint WAL
                        if let Some(app_state) = _app_handle.try_state::<state::AppState>() {
                            log::info!("Starting database cleanup...");
                            if let Err(e) = app_state.db_manager.cleanup().await {
                                log::error!("Failed to cleanup database: {}", e);
                            } else {
                                log::info!("Database cleanup completed successfully");
                            }
                        } else {
                            log::warn!("AppState not available for database cleanup (likely first launch)");
                        }

                        // Clean up sidecar
                        log::info!("Cleaning up sidecar...");
                        if let Err(e) = summary::summary_engine::force_shutdown_sidecar().await {
                            log::error!("Failed to force shutdown sidecar: {}", e);
                        }
                    });
                    log::info!("Application cleanup complete");
                }
                _ => {}
            }
        });
}

#[cfg(test)]
mod tests {
    use super::{
        acquire_startup_logger, minomeet_log_builder, read_audio_file, save_file_to_downloads, save_transcript,
        split_startup_logger,
        startup_log_directory, validate_media_read_path, validate_transcript_save_path,
        StartupLogDestination,
    };
    use std::cell::RefCell;

    #[test]
    fn logging_startup_falls_back_when_log_path_is_a_file() {
        let temp_dir = tempfile::tempdir().unwrap();
        let app_data_dir = temp_dir.path().join("app-data");
        std::fs::write(&app_data_dir, "").unwrap();
        let attempts = RefCell::new(Vec::new());

        let logger = acquire_startup_logger(Some(app_data_dir), |destination| match destination {
            StartupLogDestination::Persistent(path) => {
                attempts.borrow_mut().push("persistent");
                std::fs::create_dir_all(path).map(|_| "persistent")
            }
            StartupLogDestination::Stream => {
                attempts.borrow_mut().push("stream");
                Ok("stream")
            }
        })
        .unwrap();

        assert_eq!(logger, ("stream", false));
        assert_eq!(*attempts.borrow(), ["persistent", "stream"]);
    }

    #[test]
    fn logging_startup_uses_persistent_sink_when_writable() {
        let temp_dir = tempfile::tempdir().unwrap();
        let app_data_dir = temp_dir.path().join("app-data");
        let expected_log_dir = startup_log_directory(&app_data_dir);

        let logger = acquire_startup_logger(Some(app_data_dir), |destination| match destination {
            StartupLogDestination::Persistent(path) => {
                std::fs::create_dir_all(&path)?;
                Ok::<_, std::io::Error>(path)
            }
            StartupLogDestination::Stream => unreachable!("stream fallback was not needed"),
        })
        .unwrap();

        assert!(logger.1);
        assert_eq!(logger.0, expected_log_dir);
        assert!(logger.0.is_dir());
    }

    #[test]
    fn logging_startup_handles_missing_data_dir() {
        let logger = acquire_startup_logger(None, |destination| match destination {
            StartupLogDestination::Persistent(_) => unreachable!("no persistent path was provided"),
            StartupLogDestination::Stream => Ok::<_, std::io::Error>("stream"),
        })
        .unwrap();

        assert_eq!(logger, ("stream", false));
    }

    #[test]
    fn logging_builder_supports_both_verbosity_modes_and_split_startup() {
        let _verbose_builder = minomeet_log_builder(Vec::new(), true);
        let _quiet_builder = minomeet_log_builder(Vec::new(), false);

        let dir = tempfile::tempdir().unwrap();
        let app = tauri::test::mock_app();
        let (logger, persistent) = split_startup_logger(
            app.handle(),
            Some(dir.path().join("app-data")),
            true,
        )
        .unwrap();
        assert!(persistent);
        assert_eq!(logger.0, log::LevelFilter::Debug);

        let quiet_app = tauri::test::mock_app();
        let (quiet_logger, persistent) = split_startup_logger(
            quiet_app.handle(),
            None,
            false,
        )
        .unwrap();
        assert!(!persistent);
        assert_eq!(quiet_logger.0, log::LevelFilter::Info);
    }

    #[test]
    fn validate_media_and_transcript_paths_enforce_constraints() {
        let dir = tempfile::tempdir().unwrap();
        let valid_audio = dir.path().join("meeting.mp4");
        let blocked_env = dir.path().join(".env");
        std::fs::write(&valid_audio, b"mp4bytes").unwrap();
        std::fs::write(&blocked_env, b"SECRET=123").unwrap();

        assert!(validate_media_read_path(valid_audio.to_str().unwrap()).is_ok());
        assert!(validate_media_read_path(blocked_env.to_str().unwrap()).is_err());
        assert!(validate_media_read_path("../secret.mp4").is_err());
        assert!(validate_media_read_path("").is_err());

        let valid_tx = dir.path().join("transcript.md");
        assert!(validate_transcript_save_path(valid_tx.to_str().unwrap()).is_ok());
        assert!(validate_transcript_save_path("/tmp/../evil.md").is_err());
        assert!(validate_transcript_save_path(dir.path().join("script.sh").to_str().unwrap()).is_err());
    }

    #[test]
    fn reads_audio_files_only_after_validating_extension_and_file_type() {
        let dir = tempfile::tempdir().unwrap();
        let audio = dir.path().join("meeting.WAV");
        std::fs::write(&audio, b"audio payload").unwrap();

        assert_eq!(
            read_audio_file(audio.to_string_lossy().into_owned()).unwrap(),
            b"audio payload"
        );
        assert!(read_audio_file(
            dir.path()
                .join("missing.wav")
                .to_string_lossy()
                .into_owned()
        )
        .is_err());
        assert!(
            read_audio_file(dir.path().join("notes.txt").to_string_lossy().into_owned()).is_err()
        );
    }

    #[tokio::test]
    async fn saves_transcripts_and_creates_parent_directories() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("nested/meeting.srt");
        save_transcript(
            path.to_string_lossy().into_owned(),
            "1\n00:00 --> 00:01\nHello".into(),
        )
        .await
        .unwrap();
        assert_eq!(
            std::fs::read_to_string(path).unwrap(),
            "1\n00:00 --> 00:01\nHello"
        );
        assert!(save_transcript(
            dir.path()
                .join("meeting.exe")
                .to_string_lossy()
                .into_owned(),
            "no".into(),
        )
        .await
        .is_err());
    }

    #[test]
    fn writes_export_files_without_overwriting_and_validates_pdf_headers() {
        let dir = tempfile::tempdir().unwrap();
        let safe_name = super::sanitize_download_filename("meeting-notes.txt").unwrap();
        let first =
            super::write_export_file_to_dir(dir.path(), &safe_name, Some("first export"), None)
                .unwrap();
        let second =
            super::write_export_file_to_dir(dir.path(), &safe_name, Some("second export"), None)
                .unwrap();
        assert_eq!(std::fs::read_to_string(first).unwrap(), "first export");
        assert_eq!(second.file_name().unwrap(), "meeting-notes (1).txt");
        assert_eq!(std::fs::read_to_string(second).unwrap(), "second export");

        let mut valid_pdf = b"%PDF-".to_vec();
        valid_pdf.resize(1_100, b' ');
        let pdf =
            super::write_export_file_to_dir(dir.path(), "summary.pdf", None, Some(&valid_pdf))
                .unwrap();
        assert!(std::fs::read(pdf).unwrap().starts_with(b"%PDF-"));
        assert!(
            super::write_export_file_to_dir(dir.path(), "empty.txt", Some(""), None,)
                .unwrap_err()
                .contains("empty")
        );
        let mut invalid_pdf = vec![b'x'; 1_100];
        invalid_pdf[..5].copy_from_slice(b"NO-PD");
        assert!(super::write_export_file_to_dir(
            dir.path(),
            "invalid.pdf",
            None,
            Some(&invalid_pdf),
        )
        .unwrap_err()
        .contains("magic bytes"));
    }

    #[tokio::test]
    async fn download_export_rejects_missing_content_and_unsafe_names_before_io() {
        assert!(
            save_file_to_downloads("../escape.txt".into(), Some("x".into()), None)
                .await
                .unwrap_err()
                .contains("Invalid download filename")
        );
        assert!(save_file_to_downloads("empty.txt".into(), None, None)
            .await
            .unwrap_err()
            .contains("No content provided"));
    }
}
