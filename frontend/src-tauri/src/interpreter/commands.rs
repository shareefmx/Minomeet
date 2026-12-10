// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use chrono::Utc;
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, Runtime, State};

use crate::interpreter::languages::{is_parakeet_v3_supported, resolved_supported_languages, LanguageCapability};
use crate::interpreter::providers::TextToSpeechProvider;
use crate::interpreter::model_manager::{
    cancel_parakeet_download, check_parakeet_language_support, download_parakeet_v3_model,
    get_parakeet_download_status, get_parakeet_v3_capability, InterpreterModelDownloadStatus,
    ModelCompatibilityResult, TranscriptionModelCapability,
};
use crate::interpreter::session::{
    classify_output_device, get_interpreter_default_ai_status, get_interpreter_diagnostics,
    set_interpreter_direction, set_interpreter_mute, set_interpreter_paused,
    start_interpreter_session, stop_interpreter_session, update_interpreter_gains,
    validate_interpreter_config,
};
use crate::interpreter::tts::{NativeTtsProvider, SpeechRequest, SpeechSynthesizer};
use crate::interpreter::tts_queue::LocalPlaybackMixStream;
use crate::interpreter::types::{
    AudioDeviceTestResult, DeviceClassification, InterpreterConfig, InterpreterDefaultAiStatus,
    InterpreterDiagnostics, InterpreterTranscriptSegment, SegmentDirection,
    TranslationDirection, ValidationCheckResult,
};
use crate::interpreter::virtual_mic::{
    detect_virtual_mics, run_virtual_mic_self_test, VirtualMicInfo, VirtualMicTestResult,
};
use crate::state::AppState;

#[tauri::command]
pub fn interpreter_get_supported_languages() -> Vec<LanguageCapability> {
    resolved_supported_languages()
}

#[tauri::command]
pub async fn interpreter_get_model_status() -> TranscriptionModelCapability {
    get_parakeet_v3_capability().await
}

#[tauri::command]
pub async fn interpreter_check_language_support(
    my_language: String,
    participant_language: String,
) -> ModelCompatibilityResult {
    check_parakeet_language_support(&my_language, &participant_language).await
}

#[tauri::command]
pub async fn interpreter_download_parakeet_model<R: Runtime>(
    app: AppHandle<R>,
) -> Result<(), String> {
    download_parakeet_v3_model(&app).await
}

#[tauri::command]
pub async fn interpreter_cancel_parakeet_download<R: Runtime>(
    app: AppHandle<R>,
) -> Result<(), String> {
    cancel_parakeet_download(&app).await
}

#[tauri::command]
pub fn interpreter_get_parakeet_download_status() -> InterpreterModelDownloadStatus {
    get_parakeet_download_status()
}

#[tauri::command]
pub async fn interpreter_get_default_ai_status<R: Runtime>(
    app: AppHandle<R>,
) -> InterpreterDefaultAiStatus {
    get_interpreter_default_ai_status(&app).await
}

#[tauri::command]
pub fn interpreter_classify_output_device(device_name: Option<String>) -> DeviceClassification {
    classify_output_device(device_name.as_deref())
}

#[tauri::command]
pub async fn interpreter_test_microphone(
    mic_device_id: Option<String>,
) -> Result<AudioDeviceTestResult, String> {
    tokio::task::spawn_blocking(move || run_mic_probe(mic_device_id.as_deref()))
        .await
        .map_err(|e| format!("Microphone test task failed: {}", e))
}

fn run_mic_probe(device_name: Option<&str>) -> AudioDeviceTestResult {
    let host = cpal::default_host();
    let req = device_name.map(str::trim).filter(|s| !s.is_empty());
    let device_opt = if let Some(name) = req {
        host.input_devices()
            .ok()
            .and_then(|mut devs| devs.find(|d| d.name().map(|n| n == name).unwrap_or(false)))
    } else {
        host.default_input_device()
    };

    let Some(device) = device_opt else {
        return AudioDeviceTestResult {
            ok: false,
            device_name: req.map(ToString::to_string),
            duration_ms: 0,
            peak_rms: 0.0,
            message: "Selected microphone device not found.".to_string(),
        };
    };
    let resolved_name = device.name().unwrap_or_else(|_| "Microphone".to_string());
    let Ok(cfg) = device.default_input_config() else {
        return AudioDeviceTestResult {
            ok: false,
            device_name: Some(resolved_name),
            duration_ms: 0,
            peak_rms: 0.0,
            message: "Failed to query microphone input format.".to_string(),
        };
    };

    let peak = Arc::new(Mutex::new(0.0f32));
    let peak_cb = peak.clone();
    let count = Arc::new(Mutex::new(0usize));
    let count_cb = count.clone();

    let stream = match device.build_input_stream(
        &cfg.into(),
        move |data: &[f32], _| {
            if data.is_empty() {
                return;
            }
            let rms = (data.iter().map(|s| s * s).sum::<f32>() / data.len() as f32).sqrt();
            if let Ok(mut p) = peak_cb.lock() {
                if rms > *p {
                    *p = rms;
                }
            }
            if let Ok(mut c) = count_cb.lock() {
                *c += data.len();
            }
        },
        |_err| {},
        None,
    ) {
        Ok(s) => s,
        Err(e) => {
            return AudioDeviceTestResult {
                ok: false,
                device_name: Some(resolved_name),
                duration_ms: 0,
                peak_rms: 0.0,
                message: format!("Unable to open microphone stream: {}", e),
            };
        }
    };

    if let Err(e) = stream.play() {
        return AudioDeviceTestResult {
            ok: false,
            device_name: Some(resolved_name),
            duration_ms: 0,
            peak_rms: 0.0,
            message: format!("Unable to start microphone stream: {}", e),
        };
    }

    let start = Instant::now();
    std::thread::sleep(Duration::from_millis(400));
    drop(stream);

    let measured_peak = *peak.lock().unwrap();
    let samples = *count.lock().unwrap();
    AudioDeviceTestResult {
        ok: samples > 0,
        device_name: Some(resolved_name.clone()),
        duration_ms: start.elapsed().as_millis() as u64,
        peak_rms: measured_peak,
        message: if samples > 0 {
            format!(
                "Microphone '{}' active ({} samples captured, peak RMS {:.4}).",
                resolved_name, samples, measured_peak
            )
        } else {
            format!("Microphone '{}' opened but produced 0 samples.", resolved_name)
        },
    }
}

#[tauri::command]
pub async fn interpreter_test_output_device(
    output_device_id: Option<String>,
) -> Result<AudioDeviceTestResult, String> {
    let target = output_device_id.clone();
    tokio::task::spawn_blocking(move || {
        let rate = 22050u32;
        let total = (rate as usize * 350) / 1000;
        let mut chime = Vec::with_capacity(total);
        for i in 0..total {
            let t = i as f32 / rate as f32;
            let env = ((i as f32 / 300.0).min(1.0)) * (((total - 1 - i) as f32 / 300.0).min(1.0));
            chime.push(0.20 * env * (2.0 * std::f32::consts::PI * 587.33 * t).sin());
        }
        match LocalPlaybackMixStream::open(target.as_deref(), 0.0, 1.0, 1.0, false) {
            Ok(stream) => {
                stream.push_tts_samples(&chime, rate);
                std::thread::sleep(Duration::from_millis(420));
                drop(stream);
                AudioDeviceTestResult {
                    ok: true,
                    device_name: target,
                    duration_ms: 350,
                    peak_rms: 0.14,
                    message: "Played 350ms verification chime to output device.".to_string(),
                }
            }
            Err(e) => AudioDeviceTestResult {
                ok: false,
                device_name: target,
                duration_ms: 0,
                peak_rms: 0.0,
                message: format!("Output device test failed: {}", e),
            },
        }
    })
    .await
    .map_err(|e| format!("Output device test failed: {}", e))
}

#[tauri::command]
pub async fn interpreter_test_translated_audio(
    language: String,
    voice: Option<String>,
    output_device_id: Option<String>,
    speed: Option<f32>,
    pitch: Option<f32>,
) -> Result<AudioDeviceTestResult, String> {
    let tts = NativeTtsProvider;
    if !tts.supports_language(&language) {
        return Ok(AudioDeviceTestResult {
            ok: false,
            device_name: output_device_id,
            duration_ms: 0,
            peak_rms: 0.0,
            message: format!("No local voice installed for '{}'.", language),
        });
    }
    let phrase = match language.trim().to_lowercase().as_str() {
        "es" => "Hola, esta es una prueba de voz traducida en vivo.",
        "de" => "Hallo, dies ist ein Test der übersetzten Stimme.",
        "fr" => "Bonjour, ceci est un test vocal de l'interprète.",
        "it" => "Ciao, questo è un test vocale dell'interprete.",
        _ => "Hello, this is a live voice preview test.",
    };
    let synth = tts
        .synthesize(&SpeechRequest {
            text: phrase.to_string(),
            language: language.clone(),
            voice,
            speed: speed.unwrap_or(1.0),
            pitch: pitch.unwrap_or(1.0),
        })
        .await?;

    let sample_rate = synth.sample_rate;
    let samples = synth.samples;
    let len = samples.len();
    let rms = if len > 0 {
        (samples.iter().map(|s| s * s).sum::<f32>() / len as f32).sqrt()
    } else {
        0.0
    };
    let target = output_device_id.clone();
    tokio::task::spawn_blocking(move || {
        match LocalPlaybackMixStream::open(target.as_deref(), 0.0, 1.0, 1.0, false) {
            Ok(stream) => {
                stream.push_tts_samples(&samples, sample_rate);
                let dur = ((len as u64 * 1000) / sample_rate.max(1) as u64).clamp(400, 2600);
                std::thread::sleep(Duration::from_millis(dur));
                drop(stream);
                AudioDeviceTestResult {
                    ok: true,
                    device_name: target,
                    duration_ms: dur,
                    peak_rms: rms,
                    message: format!("Played translated voice sample ({}ms).", dur),
                }
            }
            Err(e) => AudioDeviceTestResult {
                ok: false,
                device_name: target,
                duration_ms: 0,
                peak_rms: 0.0,
                message: format!("Playback failed: {}", e),
            },
        }
    })
    .await
    .map_err(|e| format!("Audio preview failed: {}", e))
}

#[tauri::command]
pub fn interpreter_open_voice_install_settings() -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg("x-apple.systempreferences:com.apple.Accessibility-Settings.extension")
            .spawn()
            .map_err(|e| format!("Failed to open macOS System Settings: {}", e))?;
        return Ok(());
    }
    #[cfg(not(target_os = "macos"))]
    {
        Err("Open your OS Speech/Voice Settings to install additional local voices.".to_string())
    }
}

#[tauri::command]
pub async fn interpreter_validate_config<R: Runtime>(
    app: AppHandle<R>,
    config: InterpreterConfig,
) -> Result<ValidationCheckResult, String> {
    Ok(validate_interpreter_config(&app, &config).await)
}

#[tauri::command]
pub async fn interpreter_get_settings(
    state: State<'_, AppState>,
) -> Result<InterpreterConfig, String> {
    let pool = state.db_manager.pool();
    let row: Option<(String,)> = sqlx::query_as(
        "SELECT config_json FROM interpreter_settings WHERE id = 'default' LIMIT 1",
    )
    .fetch_optional(pool)
    .await
    .map_err(|e| format!("Failed to load interpreter settings: {}", e))?;

    if let Some((json,)) = row {
        if let Ok(mut cfg) = serde_json::from_str::<InterpreterConfig>(&json) {
            if !is_parakeet_v3_supported(&cfg.my_language) {
                cfg.my_language = "en".to_string();
            }
            if !is_parakeet_v3_supported(&cfg.participant_language)
                || cfg.participant_language == cfg.my_language
            {
                cfg.participant_language = if cfg.my_language == "es" { "en" } else { "es" }.to_string();
            }
            return Ok(cfg.sanitized_for_persistence());
        }
    }
    Ok(InterpreterConfig::default())
}

#[tauri::command]
pub async fn interpreter_save_settings(
    state: State<'_, AppState>,
    config: InterpreterConfig,
) -> Result<(), String> {
    config.validate_invariants()?;
    let safe_cfg = config.sanitized_for_persistence();
    let json = serde_json::to_string(&safe_cfg)
        .map_err(|e| format!("Failed to serialize interpreter settings: {}", e))?;
    sqlx::query(
        "INSERT OR REPLACE INTO interpreter_settings (id, config_json, updated_at) VALUES ('default', ?, ?)",
    )
    .bind(json)
    .bind(Utc::now().to_rfc3339())
    .execute(state.db_manager.pool())
    .await
    .map_err(|e| format!("Failed to save interpreter settings: {}", e))?;
    Ok(())
}

#[tauri::command]
pub async fn interpreter_reset_settings(
    state: State<'_, AppState>,
) -> Result<InterpreterConfig, String> {
    let default_cfg = InterpreterConfig::default();
    let json = serde_json::to_string(&default_cfg)
        .map_err(|e| format!("Failed to serialize defaults: {}", e))?;
    sqlx::query(
        "INSERT OR REPLACE INTO interpreter_settings (id, config_json, updated_at) VALUES ('default', ?, ?)",
    )
    .bind(json)
    .bind(Utc::now().to_rfc3339())
    .execute(state.db_manager.pool())
    .await
    .map_err(|e| format!("Failed to reset interpreter settings: {}", e))?;
    Ok(default_cfg)
}

#[tauri::command]
pub async fn interpreter_start_session<R: Runtime>(
    app: AppHandle<R>,
    meeting_id: Option<String>,
    config: InterpreterConfig,
) -> Result<String, String> {
    if let Some(app_state) = app.try_state::<AppState>() {
        if let Ok(json) = serde_json::to_string(&config.sanitized_for_persistence()) {
            let _ = sqlx::query(
                "INSERT OR REPLACE INTO interpreter_settings (id, config_json, updated_at) VALUES ('default', ?, ?)",
            )
            .bind(json)
            .bind(Utc::now().to_rfc3339())
            .execute(app_state.db_manager.pool())
            .await;
        }
    }
    start_interpreter_session(&app, meeting_id, config).await
}

#[tauri::command]
pub async fn interpreter_stop_session<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    stop_interpreter_session(&app).await
}

#[tauri::command]
pub fn interpreter_pause_translation() -> Result<(), String> {
    set_interpreter_paused(true)
}

#[tauri::command]
pub fn interpreter_resume_translation() -> Result<(), String> {
    set_interpreter_paused(false)
}

#[tauri::command]
pub fn interpreter_set_direction(direction: TranslationDirection) -> Result<(), String> {
    set_interpreter_direction(direction)
}

#[tauri::command]
pub fn interpreter_list_output_devices() -> Vec<String> {
    let host = cpal::default_host();
    let Ok(devices) = host.output_devices() else {
        return Vec::new();
    };
    devices.filter_map(|d| d.name().ok()).collect()
}

#[tauri::command]
pub fn interpreter_list_tts_voices(language: Option<String>) -> Vec<String> {
    NativeTtsProvider::list_voices(language.as_deref())
}

#[tauri::command]
pub fn interpreter_detect_virtual_mics() -> VirtualMicInfo {
    detect_virtual_mics()
}

#[tauri::command]
pub async fn interpreter_run_virtual_mic_test(
    virtual_mic_device_id: Option<String>,
    language: Option<String>,
    voice: Option<String>,
) -> Result<VirtualMicTestResult, String> {
    Ok(run_virtual_mic_self_test(virtual_mic_device_id, language, voice).await)
}

#[tauri::command]
pub fn interpreter_set_mute(incoming: Option<bool>, outgoing: Option<bool>) -> Result<(), String> {
    set_interpreter_mute(incoming, outgoing)
}

#[tauri::command]
pub fn interpreter_update_gains(
    incoming_original: f32,
    incoming_translated: f32,
    master: f32,
    ducking: bool,
    outgoing_original: Option<f32>,
    outgoing_translated: Option<f32>,
) -> Result<(), String> {
    update_interpreter_gains(
        incoming_original,
        incoming_translated,
        master,
        ducking,
        outgoing_original,
        outgoing_translated,
    )
}

#[tauri::command]
pub fn interpreter_get_diagnostics() -> InterpreterDiagnostics {
    get_interpreter_diagnostics()
}

#[tauri::command]
pub async fn interpreter_attach_meeting(
    state: State<'_, AppState>,
    session_id: String,
    meeting_id: String,
) -> Result<(), String> {
    let pool = state.db_manager.pool();
    let mut tx = pool
        .begin()
        .await
        .map_err(|e| format!("Failed to start transaction: {}", e))?;

    sqlx::query("UPDATE interpreter_sessions SET meeting_id = ? WHERE id = ?")
        .bind(&meeting_id)
        .bind(&session_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| format!("Failed to attach interpreter session: {}", e))?;

    sqlx::query("UPDATE interpreter_segments SET meeting_id = ? WHERE session_id = ?")
        .bind(&meeting_id)
        .bind(&session_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| format!("Failed to attach interpreter segments: {}", e))?;

    tx.commit()
        .await
        .map_err(|e| format!("Failed to commit attachment transaction: {}", e))?;

    Ok(())
}

#[tauri::command]
pub async fn interpreter_get_session_segments(
    state: State<'_, AppState>,
    meeting_id: String,
) -> Result<Vec<InterpreterTranscriptSegment>, String> {
    let rows: Vec<(
        String,
        String,
        Option<String>,
        String,
        String,
        i64,
        i64,
        String,
        Option<String>,
        String,
        String,
        Option<String>,
        i64,
        i64,
        String,
        i64,
    )> = sqlx::query_as(
        "SELECT id, session_id, meeting_id, stream_id, direction, sequence_number, revision, \
                configured_source_language, detected_language, target_language, original_text, \
                translated_text, start_time_ms, end_time_ms, translation_status, is_final \
         FROM interpreter_segments WHERE meeting_id = ? ORDER BY start_time_ms ASC, sequence_number ASC",
    )
    .bind(meeting_id)
    .fetch_all(state.db_manager.pool())
    .await
    .map_err(|e| format!("Failed to fetch interpreter segments: {}", e))?;

    Ok(rows
        .into_iter()
        .map(|r| InterpreterTranscriptSegment {
            segment_id: r.0,
            session_id: r.1,
            meeting_id: r.2,
            stream_id: r.3,
            direction: if r.4 == "outgoing" {
                SegmentDirection::Outgoing
            } else {
                SegmentDirection::Incoming
            },
            sequence_number: r.5.max(0) as u64,
            revision: r.6.max(1) as u32,
            configured_source_language: r.7,
            detected_language: r.8,
            target_language: r.9,
            original_text: r.10,
            translated_text: r.11,
            start_time_ms: r.12.max(0) as u64,
            end_time_ms: r.13.max(0) as u64,
            translation_status: r.14,
            is_final: r.15 != 0,
            translation_latency_ms: None,
        })
        .collect())
}

#[cfg(test)]
mod command_tests {
    use super::*;
    use crate::database::manager::DatabaseManager;
    use tauri::Manager;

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
        (dir, app)
    }

    #[tokio::test]
    async fn language_device_and_ai_status_commands_return_safe_capabilities() {
        let languages = interpreter_get_supported_languages();
        assert_eq!(languages.len(), 25);
        assert!(languages.iter().any(|language| language.code == "en"));

        let download = interpreter_get_parakeet_download_status();
        assert!(!download.model_id.is_empty());

        let speaker = interpreter_classify_output_device(Some("MacBook Pro Speakers".into()));
        assert_eq!(speaker.kind, "speakers");
        let unknown = interpreter_classify_output_device(Some("Unrecognized USB Output".into()));
        assert_eq!(unknown.kind, "unknown");
        assert!(!unknown.device_name.is_empty());

        let (_dir, app) = test_app().await;
        let ai_status = interpreter_get_default_ai_status(app.handle().clone()).await;
        assert!(!ai_status.provider.is_empty());
        assert!(!ai_status.model_display_name.is_empty());
        assert!(!ai_status.local_tts_summary.is_empty());
    }

    #[tokio::test]
    async fn settings_commands_default_repair_validate_sanitize_and_reset() {
        let (_dir, app) = test_app().await;
        let defaults = interpreter_get_settings(app.state()).await.unwrap();
        assert_eq!(defaults.my_language, "en");
        assert_eq!(defaults.participant_language, "es");

        sqlx::query("INSERT INTO interpreter_settings (id, config_json, updated_at) VALUES ('default', '{bad json', 'now')")
            .execute(app.state::<AppState>().db_manager.pool())
            .await
            .unwrap();
        let malformed = interpreter_get_settings(app.state()).await.unwrap();
        assert_eq!(malformed.my_language, "en");
        assert_eq!(malformed.participant_language, "es");

        let unsupported = InterpreterConfig {
            my_language: "hi".into(),
            participant_language: "hi".into(),
            ..InterpreterConfig::default()
        };
        let serialized = serde_json::to_string(&unsupported).unwrap();
        sqlx::query("UPDATE interpreter_settings SET config_json = ? WHERE id = 'default'")
            .bind(serialized)
            .execute(app.state::<AppState>().db_manager.pool())
            .await
            .unwrap();
        let repaired = interpreter_get_settings(app.state()).await.unwrap();
        assert_eq!(repaired.my_language, "en");
        assert_eq!(repaired.participant_language, "es");

        let persisted = InterpreterConfig {
            allow_cloud_this_session: true,
            use_builtin_local_this_session: true,
            allow_speaker_output_warning: true,
            ..InterpreterConfig::default()
        };
        interpreter_save_settings(app.state(), persisted.clone())
            .await
            .unwrap();
        let loaded = interpreter_get_settings(app.state()).await.unwrap();
        assert!(!loaded.allow_cloud_this_session);
        assert!(!loaded.use_builtin_local_this_session);
        assert!(!loaded.allow_speaker_output_warning);

        let invalid = InterpreterConfig {
            participant_language: persisted.my_language.clone(),
            ..persisted
        };
        assert!(interpreter_save_settings(app.state(), invalid)
            .await
            .unwrap_err()
            .contains("must be different"));

        let reset = interpreter_reset_settings(app.state()).await.unwrap();
        assert_eq!(reset.my_language, "en");
        assert_eq!(reset.participant_language, "es");
        let loaded_reset = interpreter_get_settings(app.state()).await.unwrap();
        assert_eq!(loaded_reset.my_language, "en");
        assert_eq!(loaded_reset.participant_language, "es");
    }

    #[tokio::test]
    async fn attachment_moves_session_segments_and_transcript_conversion_is_safe() {
        let (_dir, app) = test_app().await;
        let pool = app.state::<AppState>().db_manager.pool().clone();
        sqlx::query(
            "INSERT INTO interpreter_sessions (id, meeting_id, my_language, participant_language, direction, processing_mode, status, started_at) VALUES ('session-1', NULL, 'en', 'es', 'incoming', 'subtitles', 'completed', 'now')",
        )
        .execute(&pool)
        .await
        .unwrap();

        for (id, direction, sequence, revision, start, end, is_final) in [
            (
                "segment-1",
                "outgoing",
                -2_i64,
                0_i64,
                -1_i64,
                -3_i64,
                0_i64,
            ),
            ("segment-2", "legacy", 2_i64, 3_i64, 20_i64, 45_i64, 1_i64),
        ] {
            sqlx::query(
                "INSERT INTO interpreter_segments (id, session_id, meeting_id, stream_id, direction, sequence_number, revision, configured_source_language, detected_language, target_language, original_text, translated_text, start_time_ms, end_time_ms, translation_status, is_final, created_at) VALUES (?, 'session-1', NULL, 'remote', ?, ?, ?, 'en', NULL, 'es', ?, NULL, ?, ?, 'pending', ?, 'now')",
            )
            .bind(id)
            .bind(direction)
            .bind(sequence)
            .bind(revision)
            .bind(format!("text for {id}"))
            .bind(start)
            .bind(end)
            .bind(is_final)
            .execute(&pool)
            .await
            .unwrap();
        }

        interpreter_attach_meeting(app.state(), "session-1".into(), "meeting-1".into())
            .await
            .unwrap();
        let session_meeting: Option<String> = sqlx::query_scalar(
            "SELECT meeting_id FROM interpreter_sessions WHERE id = 'session-1'",
        )
        .fetch_one(&pool)
        .await
        .unwrap();
        assert_eq!(session_meeting.as_deref(), Some("meeting-1"));

        let segments = interpreter_get_session_segments(app.state(), "meeting-1".into())
            .await
            .unwrap();
        assert_eq!(segments.len(), 2);
        assert!(matches!(segments[0].direction, SegmentDirection::Outgoing));
        assert_eq!(segments[0].sequence_number, 0);
        assert_eq!(segments[0].revision, 1);
        assert_eq!(segments[0].start_time_ms, 0);
        assert_eq!(segments[0].end_time_ms, 0);
        assert!(!segments[0].is_final);
        assert!(matches!(segments[1].direction, SegmentDirection::Incoming));
        assert_eq!(segments[1].sequence_number, 2);
        assert_eq!(segments[1].revision, 3);
        assert_eq!(segments[1].start_time_ms, 20);
        assert!(segments[1].is_final);
        assert!(
            interpreter_get_session_segments(app.state(), "missing-meeting".into())
                .await
                .unwrap()
                .is_empty()
        );
    }

    #[tokio::test]
    async fn unsupported_voice_preview_returns_without_opening_audio_devices() {
        let result = interpreter_test_translated_audio(
            "xx".into(),
            None,
            Some("virtual-output".into()),
            None,
            None,
        )
        .await
        .unwrap();
        assert!(!result.ok);
        assert_eq!(result.device_name.as_deref(), Some("virtual-output"));
        assert_eq!(result.duration_ms, 0);
        assert_eq!(result.message, "No local voice installed for 'xx'.");
    }

    #[tokio::test]
    async fn language_and_device_commands_report_supported_and_missing_resources() {
        let languages = interpreter_get_supported_languages();
        assert_eq!(languages.len(), 25);
        assert!(languages.iter().any(|language| language.code == "en"));

        let model = interpreter_get_model_status().await;
        assert_eq!(model.id, crate::interpreter::types::FIXED_STT_MODEL_ID);
        assert_eq!(
            interpreter_get_parakeet_download_status().model_id,
            crate::interpreter::types::FIXED_STT_MODEL_ID
        );

        let supported = interpreter_check_language_support("en".into(), "es".into()).await;
        assert!(supported.compatible);
        let unsupported = interpreter_check_language_support("en".into(), "ja".into()).await;
        assert!(!unsupported.compatible);
        assert!(unsupported.reason.unwrap().contains("25 Parakeet"));

        let virtual_device = interpreter_classify_output_device(Some("BlackHole 2ch".into()));
        assert_eq!(virtual_device.kind, "virtual");
        let unknown = interpreter_classify_output_device(Some("Minomeet QA missing output".into()));
        assert_eq!(unknown.kind, "unknown");

        let microphone = interpreter_test_microphone(Some(
            "Minomeet QA device that cannot exist".into(),
        ))
        .await
        .unwrap();
        assert!(!microphone.ok);
        assert_eq!(
            microphone.device_name.as_deref(),
            Some("Minomeet QA device that cannot exist")
        );
        assert_eq!(microphone.message, "Selected microphone device not found.");
    }
}
