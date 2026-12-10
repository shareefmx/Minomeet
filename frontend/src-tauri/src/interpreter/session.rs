// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use chrono::Utc;
use cpal::traits::{DeviceTrait, HostTrait};
use once_cell::sync::Lazy;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tokio::sync::mpsc;
use uuid::Uuid;

use crate::audio::audio_processing::resample_audio;
use crate::audio::recording_state::RecordingState;
use crate::interpreter::languages::{find_language, has_local_voice_for_language, is_parakeet_v3_supported};
use crate::interpreter::model_manager::get_parakeet_v3_capability;
use crate::interpreter::pipeline::{
    spawn_interpreter_pipeline, InterpreterSegmentHook, LivePipelineHandle,
};
use crate::interpreter::providers::{LlmTranslationProvider, TextToSpeechProvider};
use crate::interpreter::tts::{NativeTtsProvider, SpeechSynthesizer};
use crate::interpreter::types::{
    is_cloud_llm_provider, AudioSource, DeviceClassification, FIXED_STT_MODEL_ID,
    FIXED_STT_PROVIDER, InterpreterConfig, InterpreterDefaultAiStatus, InterpreterDiagnostics,
    InterpreterSessionState, TranslationDirection, ValidationCheckResult,
};
use crate::interpreter::virtual_mic::{is_virtual_audio_device_name, resolve_virtual_mic_device};
use crate::state::AppState;
use crate::summary::ai_provider_store::{
    check_builtin_model_ready, get_active_api_key, get_default_llm_status,
};
use crate::summary::keychain;

/// Single atomic checked by `audio/transcription/worker.rs`.
/// Always `false` during normal `Start Recording`.
pub static INTERPRETER_ACTIVE: AtomicBool = AtomicBool::new(false);

static SESSION_STATE: Lazy<Mutex<InterpreterSessionState>> =
    Lazy::new(|| Mutex::new(InterpreterSessionState::Idle));

static ACTIVE_CONFIG: Lazy<Mutex<Option<InterpreterConfig>>> = Lazy::new(|| Mutex::new(None));

static INTERPRETER_SEGMENT_TX: Lazy<Mutex<Option<mpsc::UnboundedSender<InterpreterSegmentHook>>>> =
    Lazy::new(|| Mutex::new(None));

static ACTIVE_SESSION: Lazy<Mutex<Option<Arc<LivePipelineHandle>>>> = Lazy::new(|| Mutex::new(None));

static ACTIVE_STT_OVERRIDE: Lazy<Mutex<Option<(String, String)>>> = Lazy::new(|| Mutex::new(None));
static ACTIVE_MIC_OVERRIDE: Lazy<Mutex<Option<String>>> = Lazy::new(|| Mutex::new(None));
static ACTIVE_AEC_STATE: Lazy<Mutex<Option<Arc<RecordingState>>>> = Lazy::new(|| Mutex::new(None));
static PLAYBACK_AEC_REF_ACTIVE: AtomicBool = AtomicBool::new(false);
static PLAYBACK_AEC_FRAMES_FED: AtomicU64 = AtomicU64::new(0);

pub fn stt_engine_override() -> Option<(String, String)> {
    if !INTERPRETER_ACTIVE.load(Ordering::Relaxed) {
        return None;
    }
    ACTIVE_STT_OVERRIDE.lock().ok().and_then(|g| g.clone())
}

pub fn mic_device_override() -> Option<String> {
    if !INTERPRETER_ACTIVE.load(Ordering::Relaxed) {
        return None;
    }
    ACTIVE_MIC_OVERRIDE.lock().ok().and_then(|g| g.clone())
}

pub fn attach_aec_state(state: Arc<RecordingState>) {
    if let Ok(mut g) = ACTIVE_AEC_STATE.lock() {
        *g = Some(state);
    }
}

pub fn detach_aec_state() {
    PLAYBACK_AEC_REF_ACTIVE.store(false, Ordering::SeqCst);
    if let Ok(mut g) = ACTIVE_AEC_STATE.lock() {
        *g = None;
    }
}

pub fn set_playback_aec_reference_active(active: bool) {
    PLAYBACK_AEC_REF_ACTIVE.store(active, Ordering::SeqCst);
}

pub fn is_playback_aec_reference_active() -> bool {
    INTERPRETER_ACTIVE.load(Ordering::Relaxed) && PLAYBACK_AEC_REF_ACTIVE.load(Ordering::SeqCst)
}

pub fn playback_aec_reference_frames_fed() -> u64 {
    PLAYBACK_AEC_FRAMES_FED.load(Ordering::Relaxed)
}

pub fn feed_playback_aec_reference(samples: &[f32], src_sample_rate: u32) {
    if !is_playback_aec_reference_active() || samples.is_empty() {
        return;
    }
    let state_opt = ACTIVE_AEC_STATE.lock().ok().and_then(|g| g.as_ref().cloned());
    if let Some(state) = state_opt {
        let target = if src_sample_rate != 48000 {
            resample_audio(samples, src_sample_rate, 48000)
        } else {
            samples.to_vec()
        };
        if !target.is_empty() {
            PLAYBACK_AEC_FRAMES_FED.fetch_add(target.len() as u64, Ordering::Relaxed);
            state.feed_aec_reference(&target);
        }
    }
}

pub fn current_session_state() -> InterpreterSessionState {
    *SESSION_STATE.lock().unwrap()
}

pub fn is_controlled_audio_routing(device_name: &str) -> bool {
    let lower = device_name.trim().to_lowercase();
    if lower.is_empty() {
        return false;
    }
    lower.contains("multi-output")
        || lower.contains("multi output")
        || lower.contains("aggregate")
        || lower.contains("minomeet")
        || is_virtual_audio_device_name(&lower)
}

pub fn should_mute_tapped_system_output() -> bool {
    if !INTERPRETER_ACTIVE.load(Ordering::Relaxed) {
        return false;
    }
    let guard = ACTIVE_CONFIG.lock().unwrap();
    guard.as_ref().map_or(false, |cfg| {
        let routing = cfg.direction.routing();
        routing.duck_meeting_audio
            && cfg.enable_incoming_voice
            && is_controlled_audio_routing(
                cfg.output_device_id
                    .as_deref()
                    .filter(|s| !s.trim().is_empty())
                    .unwrap_or_else(|| ""),
            )
    })
}

pub fn forward_incoming_original_audio(samples: &[f32], sample_rate: u32) {
    if !INTERPRETER_ACTIVE.load(Ordering::Relaxed) || samples.is_empty() {
        return;
    }
    if !should_mute_tapped_system_output() {
        return;
    }
    let handle_opt = ACTIVE_SESSION.lock().ok().and_then(|g| g.as_ref().cloned());
    if let Some(handle) = handle_opt {
        if let Ok(guard) = handle.local_mix_stream.lock() {
            if let Some(ref mix) = *guard {
                mix.push_original_samples(samples, sample_rate);
            }
        }
    }
}

pub fn forward_outgoing_original_audio(samples: &[f32], sample_rate: u32) {
    if !INTERPRETER_ACTIVE.load(Ordering::Relaxed) || samples.is_empty() {
        return;
    }
    let handle_opt = ACTIVE_SESSION.lock().ok().and_then(|g| g.as_ref().cloned());
    if let Some(handle) = handle_opt {
        if let Ok(guard) = handle.virtual_mix_stream.lock() {
            if let Some(ref vmix) = *guard {
                vmix.push_original_samples(samples, sample_rate);
            }
        }
    }
}

/// Returns configured STT language for `AudioSource` ONLY when Interpreter is active.
pub fn stt_language_for_source(source: AudioSource) -> Option<String> {
    if !INTERPRETER_ACTIVE.load(Ordering::Relaxed) {
        return None;
    }
    let guard = ACTIVE_CONFIG.lock().ok()?;
    let cfg = guard.as_ref()?;
    if cfg.auto_detect_source_language {
        return Some("auto".to_string());
    }
    match source {
        AudioSource::PhysicalMicrophone => Some(cfg.my_language.clone()),
        AudioSource::RemoteSystemAudio => Some(cfg.participant_language.clone()),
        _ => None,
    }
}

pub fn forward_transcript_hook(hook: InterpreterSegmentHook) {
    if !INTERPRETER_ACTIVE.load(Ordering::Relaxed) {
        return;
    }
    if !hook.source.may_enter_stt() {
        return;
    }
    if let Ok(guard) = INTERPRETER_SEGMENT_TX.lock() {
        if let Some(tx) = guard.as_ref() {
            let _ = tx.send(hook);
        }
    }
}

/// Classifies an audio output device name (or resolves OS default output device) into
/// `"headphones"`, `"speakers"`, `"virtual"`, or `"unknown"`.
pub fn classify_output_device(device_name: Option<&str>) -> DeviceClassification {
    let resolved_name = device_name
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
        .unwrap_or_else(|| {
            cpal::default_host()
                .default_output_device()
                .and_then(|d| d.name().ok())
                .unwrap_or_else(|| "Default Output Device".to_string())
        });

    let controlled = is_controlled_audio_routing(&resolved_name);
    let controlled_reason = if controlled {
        format!("Controlled audio routing detected ({}). Original level slider active.", resolved_name)
    } else {
        "Standard OS output detected. Original audio level needs Multi-Output / virtual routing setup."
            .to_string()
    };

    let lower = resolved_name.to_lowercase();
    if is_virtual_audio_device_name(&resolved_name) {
        return DeviceClassification {
            device_name: resolved_name,
            kind: "virtual".to_string(),
            is_speaker: false,
            is_headphone: false,
            reason: "Virtual audio routing device selected.".to_string(),
            controlled_routing_ready: true,
            controlled_routing_reason: controlled_reason,
        };
    }

    const HEADPHONE_KEYWORDS: &[&str] = &[
        "headphone",
        "headphones",
        "airpods",
        "earpods",
        "earbud",
        "earbuds",
        "headset",
        "beats",
        "buds",
        "bose",
        "jabra",
        "sennheiser",
        "wh-",
        "wf-",
        "bluetooth",
        "usb audio",
    ];
    if HEADPHONE_KEYWORDS.iter().any(|kw| lower.contains(kw)) {
        return DeviceClassification {
            device_name: resolved_name,
            kind: "headphones".to_string(),
            is_speaker: false,
            is_headphone: true,
            reason: "Headphones or headset detected — minimal risk of acoustic feedback.".to_string(),
            controlled_routing_ready: controlled,
            controlled_routing_reason: controlled_reason,
        };
    }

    const SPEAKER_KEYWORDS: &[&str] = &[
        "speaker",
        "speakers",
        "macbook",
        "imac",
        "studio display",
        "built-in",
        "internal",
        "hdmi",
        "displayport",
    ];
    if SPEAKER_KEYWORDS.iter().any(|kw| lower.contains(kw)) {
        return DeviceClassification {
            device_name: resolved_name,
            kind: "speakers".to_string(),
            is_speaker: true,
            is_headphone: false,
            reason: "Built-in speakers detected — microphone may re-capture translated audio and cause echo.".to_string(),
            controlled_routing_ready: controlled,
            controlled_routing_reason: controlled_reason,
        };
    }

    DeviceClassification {
        device_name: resolved_name,
        kind: "unknown".to_string(),
        is_speaker: false,
        is_headphone: false,
        reason: "Audio output device type undetermined; headphones recommended.".to_string(),
        controlled_routing_ready: controlled,
        controlled_routing_reason: controlled_reason,
    }
}

pub async fn get_interpreter_default_ai_status<R: Runtime>(
    app: &AppHandle<R>,
) -> InterpreterDefaultAiStatus {
    let builtin_default = "qwen3.5:4b".to_string();
    let builtin_4b_ready = check_builtin_model_ready(app, "qwen3.5:4b").await;
    let builtin_2b_ready = check_builtin_model_ready(app, "qwen3.5:2b").await;
    let builtin_installed = builtin_4b_ready || builtin_2b_ready;
    let builtin_model = if builtin_4b_ready {
        "qwen3.5:4b".to_string()
    } else if builtin_2b_ready {
        "qwen3.5:2b".to_string()
    } else {
        builtin_default
    };
    let builtin_reason = if builtin_installed {
        None
    } else {
        Some("Built-in Local AI model (Qwen 3.5) is not downloaded yet.".to_string())
    };

    let status_res = if let Some(app_state) = app.try_state::<AppState>() {
        get_default_llm_status(app, app_state.db_manager.pool()).await
    } else {
        Err("Database not ready".to_string())
    };

    match status_res {
        Ok(st) => {
            let is_local = !is_cloud_llm_provider(&st.provider);
            InterpreterDefaultAiStatus {
                provider: st.provider,
                provider_name: st.provider_name,
                model: st.model,
                model_display_name: st.model_display_name,
                is_local,
                ready: st.ready,
                reason: st.reason,
                builtin_local_installed: builtin_installed,
                builtin_local_model: builtin_model,
                builtin_local_reason: builtin_reason,
                local_tts_summary: if cfg!(target_os = "macos") {
                    "System voices (macOS say, local)".to_string()
                } else {
                    "System voices (local)".to_string()
                },
            }
        }
        Err(_) => InterpreterDefaultAiStatus {
            provider: "builtin-ai".to_string(),
            provider_name: "Built-in Neural AI (Local)".to_string(),
            model: builtin_model.clone(),
            model_display_name: "Qwen 3.5 (Local)".to_string(),
            is_local: true,
            ready: builtin_installed,
            reason: builtin_reason.clone(),
            builtin_local_installed: builtin_installed,
            builtin_local_model: builtin_model,
            builtin_local_reason: builtin_reason,
            local_tts_summary: if cfg!(target_os = "macos") {
                "System voices (macOS say, local)".to_string()
            } else {
                "System voices (local)".to_string()
            },
        },
    }
}

pub async fn validate_interpreter_config<R: Runtime>(
    app: &AppHandle<R>,
    config: &InterpreterConfig,
) -> ValidationCheckResult {
    let mut errors = Vec::new();
    let mut warnings = Vec::new();

    if let Err(e) = config.validate_invariants() {
        errors.push(e);
    }

    let my_lang = find_language(&config.my_language);
    let part_lang = find_language(&config.participant_language);
    if my_lang.is_none() || !is_parakeet_v3_supported(&config.my_language) {
        errors.push(format!(
            "Unsupported 'My Language': '{}'. AI Interpreter supports only Parakeet TDT 0.6B v3 languages.",
            config.my_language
        ));
    }
    if part_lang.is_none() || !is_parakeet_v3_supported(&config.participant_language) {
        errors.push(format!(
            "Unsupported 'Participant Language': '{}'. AI Interpreter supports only Parakeet TDT 0.6B v3 languages.",
            config.participant_language
        ));
    }

    let parakeet_cap = get_parakeet_v3_capability().await;
    if !parakeet_cap.installed {
        errors.push(
            "Speech model Parakeet TDT 0.6B v3 (INT8) is not downloaded yet. Download it before starting AI Interpreter."
                .to_string(),
        );
    }

    let default_ai = get_interpreter_default_ai_status(app).await;
    let mut needs_cloud_confirmation = false;
    let mut cloud_provider_name = None;

    if default_ai.is_local {
        if default_ai.provider == "builtin-ai" && !default_ai.builtin_local_installed {
            errors.push(
                "Built-in Local AI model is not installed yet. Download it in Settings > Summary to enable local translation."
                    .to_string(),
            );
        }
    } else {
        cloud_provider_name = Some(default_ai.provider_name.clone());
        if config.use_builtin_local_this_session {
            if !default_ai.builtin_local_installed {
                errors.push(
                    "Built-in Local AI model is not installed yet. Download it first or allow cloud for this session."
                        .to_string(),
                );
            }
        } else if !config.allow_cloud_this_session {
            needs_cloud_confirmation = true;
            errors.push(format!(
                "Your default AI is {}, a cloud service. Choose 'Use Built-in Local AI instead' or 'Allow cloud for this session'.",
                default_ai.provider_name
            ));
        } else {
            let has_key = if let Some(app_state) = app.try_state::<AppState>() {
                get_active_api_key(app_state.db_manager.pool(), &default_ai.provider)
                    .await
                    .is_some()
                    || keychain::get_key(&default_ai.provider)
                        .map(|k| !k.trim().is_empty())
                        .unwrap_or(false)
            } else {
                false
            };
            if !has_key && default_ai.provider != "custom-openai" {
                errors.push(format!(
                    "No API key saved for '{}'. Configure it in Settings > AI Model.",
                    default_ai.provider_name
                ));
            }
        }
    }

    let output_class = classify_output_device(config.output_device_id.as_deref());
    let routing = config.direction.routing();

    let mut can_run_incoming_voice = routing.tts_incoming && config.enable_incoming_voice;
    if can_run_incoming_voice {
        if !has_local_voice_for_language(&config.my_language) {
            warnings.push(format!(
                "No local OS system voice is installed for '{}'. Spoken output is disabled (Subtitles only).",
                my_lang.map(|l| l.name).unwrap_or(&config.my_language)
            ));
            can_run_incoming_voice = false;
        } else if output_class.is_speaker && !config.allow_speaker_output_warning {
            warnings.push(
                "Built-in speakers selected: translated voice may be picked up by your microphone causing echo. Use headphones or click 'Continue anyway'."
                    .to_string(),
            );
        }
    }

    // Virtual mic is ONLY required & validated when routing requires virtual mic (Both / Outgoing)
    let mut can_run_outgoing_voice =
        routing.need_virtual_mic && routing.tts_outgoing && config.enable_outgoing_voice;
    if can_run_outgoing_voice {
        if !has_local_voice_for_language(&config.participant_language) {
            warnings.push(format!(
                "No local OS system voice is installed for '{}'. Outgoing speech will be saved as subtitles only.",
                part_lang.map(|l| l.name).unwrap_or(&config.participant_language)
            ));
            can_run_outgoing_voice = false;
        } else if resolve_virtual_mic_device(config.virtual_mic_device_id.as_deref()).is_none() {
            warnings.push(
                "No virtual microphone device detected (e.g. BlackHole 2ch). Outgoing voice translation disabled; subtitles preserved."
                    .to_string(),
            );
            can_run_outgoing_voice = false;
        }
    }

    ValidationCheckResult {
        valid: errors.is_empty(),
        stt_engine: FIXED_STT_PROVIDER.to_string(),
        parakeet_installed: parakeet_cap.installed,
        can_run_subtitles: errors.is_empty(),
        can_run_incoming_voice,
        can_run_outgoing_voice,
        needs_cloud_confirmation,
        cloud_provider_name,
        builtin_local_installed: default_ai.builtin_local_installed,
        output_device_kind: output_class.kind,
        controlled_routing_ready: output_class.controlled_routing_ready,
        errors,
        warnings,
    }
}

pub async fn start_interpreter_session<R: Runtime>(
    app: &AppHandle<R>,
    meeting_id: Option<String>,
    config: InterpreterConfig,
) -> Result<String, String> {
    if crate::audio::recording_commands::is_recording_active() {
        return Err("Another recording is already running. Stop it before starting AI Interpreter.".to_string());
    }

    {
        let mut st = SESSION_STATE.lock().unwrap();
        if !st.can_start() || INTERPRETER_ACTIVE.load(Ordering::SeqCst) {
            return Err("An AI Interpreter session is already active or stopping.".to_string());
        }
        *st = InterpreterSessionState::Validating;
    }

    let validation = validate_interpreter_config(app, &config).await;
    if !validation.valid {
        *SESSION_STATE.lock().unwrap() = InterpreterSessionState::Failed;
        let _ = app.emit("interpreter-state-changed", InterpreterSessionState::Failed);
        return Err(validation.errors.join(" "));
    }

    *SESSION_STATE.lock().unwrap() = InterpreterSessionState::Initializing;
    let _ = app.emit("interpreter-state-changed", InterpreterSessionState::Initializing);

    // Fix STT strictly to Parakeet TDT 0.6B v3 INT8 for AI Interpreter without altering global DB settings
    *ACTIVE_STT_OVERRIDE.lock().unwrap() =
        Some((FIXED_STT_PROVIDER.to_string(), FIXED_STT_MODEL_ID.to_string()));
    *ACTIVE_MIC_OVERRIDE.lock().unwrap() = config
        .mic_device_id
        .clone()
        .filter(|s| !s.trim().is_empty());
    PLAYBACK_AEC_FRAMES_FED.store(0, Ordering::SeqCst);

    let app_data_dir = app.path().app_data_dir().ok();
    let pool_opt = app.try_state::<AppState>().map(|s| s.db_manager.pool().clone());
    let default_ai = get_interpreter_default_ai_status(app).await;

    let (resolved_provider, resolved_model, allow_cloud, resolved_endpoint, api_key) =
        if default_ai.is_local {
            (
                default_ai.provider.clone(),
                default_ai.model.clone(),
                false,
                None,
                String::new(),
            )
        } else if config.use_builtin_local_this_session {
            (
                "builtin-ai".to_string(),
                default_ai.builtin_local_model.clone(),
                false,
                None,
                String::new(),
            )
        } else {
            let key = if let Some(ref pool) = pool_opt {
                get_active_api_key(pool, &default_ai.provider)
                    .await
                    .or_else(|| keychain::get_key(&default_ai.provider))
                    .unwrap_or_default()
            } else {
                keychain::get_key(&default_ai.provider).unwrap_or_default()
            };
            (
                default_ai.provider.clone(),
                default_ai.model.clone(),
                config.allow_cloud_this_session,
                None,
                key,
            )
        };

    let translation_provider = match LlmTranslationProvider::new(
        resolved_provider.clone(),
        resolved_model,
        api_key,
        resolved_endpoint,
        app_data_dir,
        allow_cloud,
    ) {
        Ok(p) => Arc::new(p),
        Err(e) => {
            *SESSION_STATE.lock().unwrap() = InterpreterSessionState::Failed;
            let _ = app.emit("interpreter-state-changed", InterpreterSessionState::Failed);
            return Err(e);
        }
    };

    let session_id = Uuid::new_v4().to_string();

    if let Some(ref pool) = pool_opt {
        if let Err(e) = sqlx::query(
            "INSERT INTO interpreter_sessions \
             (id, meeting_id, my_language, participant_language, direction, processing_mode, \
              translation_provider, tts_provider, status, settings_snapshot, started_at) \
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&session_id)
        .bind(&meeting_id)
        .bind(&config.my_language)
        .bind(&config.participant_language)
        .bind(format!("{:?}", config.direction).to_lowercase())
        .bind(if allow_cloud { "cloud-session" } else { "local" })
        .bind(&resolved_provider)
        .bind("native")
        .bind(InterpreterSessionState::Interpreting.as_str())
        .bind(config.redacted_snapshot_json())
        .bind(Utc::now().to_rfc3339())
        .execute(pool)
        .await
        {
            *SESSION_STATE.lock().unwrap() = InterpreterSessionState::Failed;
            return Err(format!("Failed to persist interpreter session: {}", e));
        }
    }

    let (tx, rx) = mpsc::unbounded_channel();
    *INTERPRETER_SEGMENT_TX.lock().unwrap() = Some(tx);
    *ACTIVE_CONFIG.lock().unwrap() = Some(config.clone());

    let routing = config.direction.routing();
    let incoming_tts = if routing.tts_incoming && validation.can_run_incoming_voice {
        build_local_tts_synthesizer(true, &config.my_language)
    } else {
        None
    };
    let outgoing_tts = if routing.tts_outgoing && routing.need_virtual_mic && validation.can_run_outgoing_voice {
        build_local_tts_synthesizer(true, &config.participant_language)
    } else {
        None
    };
    let resolved_virtual_mic = if routing.need_virtual_mic && validation.can_run_outgoing_voice {
        resolve_virtual_mic_device(config.virtual_mic_device_id.as_deref())
    } else {
        None
    };
    let headphone_warn = classify_output_device(config.output_device_id.as_deref()).is_speaker;

    let handle = Arc::new(spawn_interpreter_pipeline(
        app.clone(),
        session_id.clone(),
        meeting_id,
        config,
        translation_provider,
        incoming_tts,
        outgoing_tts,
        resolved_virtual_mic,
        headphone_warn,
        rx,
    ));

    *ACTIVE_SESSION.lock().unwrap() = Some(handle);
    INTERPRETER_ACTIVE.store(true, Ordering::SeqCst);
    *SESSION_STATE.lock().unwrap() = InterpreterSessionState::Interpreting;
    let _ = app.emit("interpreter-state-changed", InterpreterSessionState::Interpreting);

    Ok(session_id)
}

pub async fn stop_interpreter_session<R: Runtime>(app: &AppHandle<R>) -> Result<(), String> {
    {
        let mut st = SESSION_STATE.lock().unwrap();
        if matches!(*st, InterpreterSessionState::Idle | InterpreterSessionState::Completed)
            && !INTERPRETER_ACTIVE.load(Ordering::SeqCst)
        {
            return Ok(());
        }
        *st = InterpreterSessionState::Stopping;
    }
    let _ = app.emit("interpreter-state-changed", InterpreterSessionState::Stopping);

    INTERPRETER_ACTIVE.store(false, Ordering::SeqCst);
    *INTERPRETER_SEGMENT_TX.lock().unwrap() = None;
    *ACTIVE_CONFIG.lock().unwrap() = None;
    *ACTIVE_STT_OVERRIDE.lock().unwrap() = None;
    *ACTIVE_MIC_OVERRIDE.lock().unwrap() = None;
    detach_aec_state();

    let handle_opt = ACTIVE_SESSION.lock().unwrap().take();
    if let Some(handle) = handle_opt {
        handle.cancel.cancel();
        if let Some(app_state) = app.try_state::<AppState>() {
            let _ = sqlx::query(
                "UPDATE interpreter_sessions SET status = ?, ended_at = ? WHERE id = ?",
            )
            .bind(InterpreterSessionState::Completed.as_str())
            .bind(Utc::now().to_rfc3339())
            .bind(&handle.session_id)
            .execute(app_state.db_manager.pool())
            .await;
        }
    }

    *SESSION_STATE.lock().unwrap() = InterpreterSessionState::Completed;
    let _ = app.emit("interpreter-state-changed", InterpreterSessionState::Completed);
    Ok(())
}

pub fn set_interpreter_paused(paused: bool) -> Result<(), String> {
    let active = ACTIVE_SESSION.lock().unwrap();
    let Some(handle) = active.as_ref() else {
        return Err("No active interpreter session".to_string());
    };
    handle.paused.store(paused, Ordering::SeqCst);
    if paused {
        if let Some(ref q) = *handle.incoming_queue.lock().unwrap() {
            q.clear();
        }
        if let Some(ref q) = *handle.outgoing_queue.lock().unwrap() {
            q.clear();
        }
    }
    let next = if paused {
        InterpreterSessionState::TranslationPaused
    } else {
        InterpreterSessionState::Interpreting
    };
    *SESSION_STATE.lock().unwrap() = next;
    if let Ok(mut d) = handle.diagnostics.lock() {
        d.state = next;
    }
    Ok(())
}

pub fn set_interpreter_mute(incoming: Option<bool>, outgoing: Option<bool>) -> Result<(), String> {
    let active = ACTIVE_SESSION.lock().unwrap();
    let Some(handle) = active.as_ref() else {
        return Err("No active interpreter session".to_string());
    };
    if let Some(m) = incoming {
        handle.mute_incoming.store(m, Ordering::SeqCst);
        if m {
            if let Some(ref q) = *handle.incoming_queue.lock().unwrap() {
                q.clear();
            }
        }
        if let Some(ref mix) = *handle.local_mix_stream.lock().unwrap() {
            mix.set_muted(m);
        }
    }
    if let Some(m) = outgoing {
        handle.mute_outgoing.store(m, Ordering::SeqCst);
        if m {
            if let Some(ref q) = *handle.outgoing_queue.lock().unwrap() {
                q.clear();
            }
        }
        if let Some(ref vmix) = *handle.virtual_mix_stream.lock().unwrap() {
            vmix.set_muted(m);
        }
    }
    Ok(())
}

pub fn update_interpreter_gains(
    incoming_original: f32,
    incoming_translated: f32,
    master: f32,
    ducking: bool,
    outgoing_original: Option<f32>,
    outgoing_translated: Option<f32>,
) -> Result<(), String> {
    let active = ACTIVE_SESSION.lock().unwrap();
    let Some(handle) = active.as_ref() else {
        return Err("No active interpreter session".to_string());
    };
    let clamped_master = master.clamp(0.0, 2.0);
    if let Ok(mut cfg) = handle.config.lock() {
        cfg.incoming_original_volume = incoming_original.clamp(0.0, 2.0);
        cfg.incoming_translated_volume = incoming_translated.clamp(0.0, 2.0);
        if let Some(oo) = outgoing_original {
            cfg.outgoing_original_volume = oo.clamp(0.0, 2.0);
        }
        if let Some(ot) = outgoing_translated {
            cfg.outgoing_translated_volume = ot.clamp(0.0, 2.0);
        }
        cfg.master_volume = clamped_master;
        cfg.audio_ducking = ducking;
    }
    if let Some(ref mix) = *handle.local_mix_stream.lock().unwrap() {
        mix.update_gains(
            incoming_original.clamp(0.0, 2.0),
            incoming_translated.clamp(0.0, 2.0),
            clamped_master,
            ducking,
        );
    }
    if let Some(ref vmix) = *handle.virtual_mix_stream.lock().unwrap() {
        let (oo, ot) = handle
            .config
            .lock()
            .map(|c| (c.outgoing_original_volume, c.outgoing_translated_volume))
            .unwrap_or((0.20, 1.00));
        vmix.update_gains(oo, ot, clamped_master, ducking);
    }
    Ok(())
}

/// Switches the active session's mode mid-session; applies from the next segment and logs cleanly.
pub fn set_interpreter_direction(direction: TranslationDirection) -> Result<(), String> {
    let handle_opt = ACTIVE_SESSION.lock().unwrap().as_ref().cloned();
    let Some(handle) = handle_opt else {
        return Err("No active interpreter session".to_string());
    };
    let routing = direction.routing();
    let cfg_snapshot = {
        let mut cfg = handle.config.lock().unwrap();
        cfg.direction = direction;
        cfg.enable_incoming_voice = routing.tts_incoming;
        cfg.enable_outgoing_voice = routing.tts_outgoing;
        cfg.clone()
    };
    if let Ok(mut active_cfg) = ACTIVE_CONFIG.lock() {
        if let Some(ref mut c) = *active_cfg {
            c.direction = direction;
            c.enable_incoming_voice = routing.tts_incoming;
            c.enable_outgoing_voice = routing.tts_outgoing;
        }
    }
    log::info!(
        "[INTERPRETER] Mid-session mode switched for session {} -> {}",
        handle.session_id,
        direction.as_str()
    );
    if !routing.tts_incoming {
        if let Some(ref q) = *handle.incoming_queue.lock().unwrap() {
            q.clear();
        }
        if let Some(ref mix) = *handle.local_mix_stream.lock().unwrap() {
            mix.set_muted(true);
        }
    } else {
        if let Some(ref mix) = *handle.local_mix_stream.lock().unwrap() {
            mix.set_muted(handle.mute_incoming.load(Ordering::SeqCst));
        } else {
            // Lazy-init local incoming audio engine & queue when switching from SubtitlesOnly -> Incoming
            let tts_opt = build_local_tts_synthesizer(true, &cfg_snapshot.my_language);
            handle.ensure_incoming_audio(&cfg_snapshot, tts_opt);
        }
    }
    if !routing.tts_outgoing {
        if let Some(ref q) = *handle.outgoing_queue.lock().unwrap() {
            q.clear();
        }
        if let Some(ref vmix) = *handle.virtual_mix_stream.lock().unwrap() {
            vmix.set_muted(true);
        }
    }
    Ok(())
}

fn build_local_tts_synthesizer(
    enabled: bool,
    language: &str,
) -> Option<Arc<dyn SpeechSynthesizer>> {
    if !enabled {
        return None;
    }
    let native = NativeTtsProvider;
    if native.supports_language(language) {
        Some(Arc::new(native) as Arc<dyn SpeechSynthesizer>)
    } else {
        None
    }
}

pub fn get_interpreter_diagnostics() -> InterpreterDiagnostics {
    if let Some(handle) = ACTIVE_SESSION.lock().unwrap().as_ref() {
        if let Ok(d) = handle.diagnostics.lock() {
            return d.clone();
        }
    }
    InterpreterDiagnostics {
        state: current_session_state(),
        ..Default::default()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::interpreter::types::AudioSource;

    static SESSION_HELPER_TEST_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

    #[test]
    fn state_machine_allows_valid_start_states_only() {
        assert!(InterpreterSessionState::Idle.can_start());
        assert!(InterpreterSessionState::Completed.can_start());
        assert!(InterpreterSessionState::Failed.can_start());
        assert!(!InterpreterSessionState::Interpreting.can_start());
        assert!(!InterpreterSessionState::Stopping.can_start());
    }

    #[test]
    fn device_classifier_identifies_speakers_headphones_and_virtual_devices() {
        assert_eq!(classify_output_device(Some("MacBook Air Speakers")).kind, "speakers");
        assert_eq!(classify_output_device(Some("External Headphones")).kind, "headphones");
        assert_eq!(classify_output_device(Some("AirPods Pro")).kind, "headphones");
        assert_eq!(classify_output_device(Some("BlackHole 2ch")).kind, "virtual");
        assert_eq!(classify_output_device(Some("Unrecognized USB Output")).kind, "unknown");
        assert!(!classify_output_device(Some("  ")).device_name.is_empty());
    }

    #[test]
    fn session_overrides_language_and_audio_routing_follow_the_active_config() {
        let _guard = SESSION_HELPER_TEST_LOCK.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        INTERPRETER_ACTIVE.store(false, Ordering::SeqCst);
        *ACTIVE_CONFIG.lock().unwrap() = Some(InterpreterConfig::default());
        *ACTIVE_STT_OVERRIDE.lock().unwrap() = Some(("whisper".into(), "small".into()));
        *ACTIVE_MIC_OVERRIDE.lock().unwrap() = Some("USB Microphone".into());
        assert_eq!(stt_engine_override(), None);
        assert_eq!(mic_device_override(), None);
        assert_eq!(stt_language_for_source(AudioSource::PhysicalMicrophone), None);
        assert!(!should_mute_tapped_system_output());

        INTERPRETER_ACTIVE.store(true, Ordering::SeqCst);
        assert_eq!(stt_engine_override(), Some(("whisper".into(), "small".into())));
        assert_eq!(mic_device_override().as_deref(), Some("USB Microphone"));
        assert_eq!(stt_language_for_source(AudioSource::PhysicalMicrophone).as_deref(), Some("en"));
        assert_eq!(stt_language_for_source(AudioSource::RemoteSystemAudio).as_deref(), Some("es"));
        assert_eq!(stt_language_for_source(AudioSource::IncomingTranslatedTts), None);

        let mut config = InterpreterConfig::default();
        config.output_device_id = Some("BlackHole 2ch".into());
        *ACTIVE_CONFIG.lock().unwrap() = Some(config.clone());
        assert!(should_mute_tapped_system_output());
        assert!(is_controlled_audio_routing(" Multi Output Device "));
        assert!(is_controlled_audio_routing("Minomeet Virtual Output"));
        assert!(!is_controlled_audio_routing(" "));

        config.auto_detect_source_language = true;
        config.direction = TranslationDirection::Outgoing;
        *ACTIVE_CONFIG.lock().unwrap() = Some(config);
        assert_eq!(stt_language_for_source(AudioSource::PhysicalMicrophone).as_deref(), Some("auto"));
        assert!(!should_mute_tapped_system_output());

        *ACTIVE_CONFIG.lock().unwrap() = None;
        *ACTIVE_STT_OVERRIDE.lock().unwrap() = None;
        *ACTIVE_MIC_OVERRIDE.lock().unwrap() = None;
        INTERPRETER_ACTIVE.store(false, Ordering::SeqCst);
    }

    #[test]
    fn aec_reference_feed_resamples_counts_frames_and_resets_on_detach() {
        let _guard = SESSION_HELPER_TEST_LOCK.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        INTERPRETER_ACTIVE.store(false, Ordering::SeqCst);
        detach_aec_state();
        PLAYBACK_AEC_FRAMES_FED.store(0, Ordering::SeqCst);
        let state = RecordingState::new();
        attach_aec_state(Arc::clone(&state));
        set_playback_aec_reference_active(true);
        assert!(!is_playback_aec_reference_active());
        feed_playback_aec_reference(&[0.25, -0.25], 48_000);
        assert_eq!(playback_aec_reference_frames_fed(), 0);

        INTERPRETER_ACTIVE.store(true, Ordering::SeqCst);
        assert!(is_playback_aec_reference_active());
        feed_playback_aec_reference(&[], 48_000);
        assert_eq!(playback_aec_reference_frames_fed(), 0);
        feed_playback_aec_reference(&[0.25, -0.25], 48_000);
        assert_eq!(state.drain_aec_reference(2), vec![0.25, -0.25]);
        assert_eq!(playback_aec_reference_frames_fed(), 2);
        let resample_input = vec![0.5; 1_000];
        feed_playback_aec_reference(&resample_input, 24_000);
        let resampled_count = playback_aec_reference_frames_fed();
        assert!(resampled_count > 5);
        assert_eq!(state.drain_aec_reference(resampled_count as usize - 2).len(), resampled_count as usize - 2);

        detach_aec_state();
        assert!(!is_playback_aec_reference_active());
        feed_playback_aec_reference(&[1.0], 48_000);
        assert_eq!(playback_aec_reference_frames_fed(), resampled_count);
        INTERPRETER_ACTIVE.store(false, Ordering::SeqCst);
    }

    #[test]
    fn transcript_hooks_only_forward_live_microphone_and_remote_audio() {
        let _guard = SESSION_HELPER_TEST_LOCK.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        INTERPRETER_ACTIVE.store(false, Ordering::SeqCst);
        let (tx, mut rx) = mpsc::unbounded_channel();
        *INTERPRETER_SEGMENT_TX.lock().unwrap() = Some(tx);
        let hook = |source| InterpreterSegmentHook {
            segment_id: "segment-1".into(),
            sequence_number: 1,
            source,
            stream_id: "stream-1".into(),
            text: "hello".into(),
            detected_language: Some("en".into()),
            start_ms: 10,
            end_ms: 20,
            is_partial: false,
            stt_latency_ms: 4,
        };
        forward_transcript_hook(hook(AudioSource::PhysicalMicrophone));
        assert!(rx.try_recv().is_err());
        INTERPRETER_ACTIVE.store(true, Ordering::SeqCst);
        forward_transcript_hook(hook(AudioSource::IncomingTranslatedTts));
        assert!(rx.try_recv().is_err());
        forward_transcript_hook(hook(AudioSource::RemoteSystemAudio));
        assert_eq!(rx.try_recv().unwrap().source, AudioSource::RemoteSystemAudio);
        *INTERPRETER_SEGMENT_TX.lock().unwrap() = None;
        INTERPRETER_ACTIVE.store(false, Ordering::SeqCst);
    }

    #[test]
    fn audio_forwarders_ignore_inactive_empty_and_sessionless_audio() {
        let _guard = SESSION_HELPER_TEST_LOCK.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        *ACTIVE_SESSION.lock().unwrap() = None;
        INTERPRETER_ACTIVE.store(false, Ordering::SeqCst);

        forward_incoming_original_audio(&[0.25], 48_000);
        forward_outgoing_original_audio(&[0.25], 48_000);
        INTERPRETER_ACTIVE.store(true, Ordering::SeqCst);
        forward_incoming_original_audio(&[], 48_000);
        forward_outgoing_original_audio(&[], 48_000);
        forward_incoming_original_audio(&[0.25], 48_000);
        forward_outgoing_original_audio(&[0.25], 48_000);

        assert!(INTERPRETER_ACTIVE.load(Ordering::SeqCst));
        INTERPRETER_ACTIVE.store(false, Ordering::SeqCst);
    }

    #[tokio::test]
    async fn idle_session_commands_return_safe_errors_and_diagnostics() {
        let _guard = SESSION_HELPER_TEST_LOCK.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        *ACTIVE_SESSION.lock().unwrap() = None;
        *SESSION_STATE.lock().unwrap() = InterpreterSessionState::Idle;
        INTERPRETER_ACTIVE.store(false, Ordering::SeqCst);

        assert_eq!(set_interpreter_paused(true).unwrap_err(), "No active interpreter session");
        assert_eq!(set_interpreter_mute(Some(true), Some(false)).unwrap_err(), "No active interpreter session");
        assert_eq!(
            update_interpreter_gains(1.0, 1.0, 1.0, false, None, None).unwrap_err(),
            "No active interpreter session"
        );
        assert_eq!(get_interpreter_diagnostics().state, InterpreterSessionState::Idle);

        let app = tauri::test::mock_builder()
            .build(tauri::test::mock_context(tauri::test::noop_assets()))
            .unwrap();
        stop_interpreter_session(app.handle()).await.unwrap();
        assert_eq!(current_session_state(), InterpreterSessionState::Idle);
    }

    #[test]
    fn active_session_controls_update_state_mutes_gains_and_routing() {
        let _guard = SESSION_HELPER_TEST_LOCK.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let config = InterpreterConfig::default();
        let handle = Arc::new(LivePipelineHandle {
            session_id: "session-controls".into(),
            cancel: tokio_util::sync::CancellationToken::new(),
            paused: Arc::new(AtomicBool::new(false)),
            mute_incoming: Arc::new(AtomicBool::new(false)),
            mute_outgoing: Arc::new(AtomicBool::new(false)),
            config: Arc::new(Mutex::new(config)),
            diagnostics: Arc::new(Mutex::new(InterpreterDiagnostics::default())),
            incoming_queue: Arc::new(Mutex::new(None)),
            outgoing_queue: Arc::new(Mutex::new(None)),
            local_mix_stream: Arc::new(Mutex::new(None)),
            virtual_mix_stream: Arc::new(Mutex::new(None)),
        });
        *ACTIVE_SESSION.lock().unwrap() = Some(Arc::clone(&handle));
        *SESSION_STATE.lock().unwrap() = InterpreterSessionState::Interpreting;
        *ACTIVE_CONFIG.lock().unwrap() = Some(InterpreterConfig::default());
        INTERPRETER_ACTIVE.store(true, Ordering::SeqCst);

        set_interpreter_paused(true).unwrap();
        assert!(handle.paused.load(Ordering::SeqCst));
        assert_eq!(current_session_state(), InterpreterSessionState::TranslationPaused);
        assert_eq!(get_interpreter_diagnostics().state, InterpreterSessionState::TranslationPaused);
        set_interpreter_paused(false).unwrap();
        assert!(!handle.paused.load(Ordering::SeqCst));
        assert_eq!(current_session_state(), InterpreterSessionState::Interpreting);

        set_interpreter_mute(Some(true), None).unwrap();
        assert!(handle.mute_incoming.load(Ordering::SeqCst));
        assert!(!handle.mute_outgoing.load(Ordering::SeqCst));
        set_interpreter_mute(None, Some(true)).unwrap();
        assert!(handle.mute_outgoing.load(Ordering::SeqCst));
        set_interpreter_mute(Some(false), Some(false)).unwrap();
        assert!(!handle.mute_incoming.load(Ordering::SeqCst));
        assert!(!handle.mute_outgoing.load(Ordering::SeqCst));

        update_interpreter_gains(-1.0, 3.0, 4.0, true, Some(-0.5), Some(2.5)).unwrap();
        {
            let cfg = handle.config.lock().unwrap();
            assert_eq!(cfg.incoming_original_volume, 0.0);
            assert_eq!(cfg.incoming_translated_volume, 2.0);
            assert_eq!(cfg.master_volume, 2.0);
            assert_eq!(cfg.outgoing_original_volume, 0.0);
            assert_eq!(cfg.outgoing_translated_volume, 2.0);
            assert!(cfg.audio_ducking);
        }

        set_interpreter_direction(TranslationDirection::SubtitlesOnly).unwrap();
        {
            let cfg = handle.config.lock().unwrap();
            assert_eq!(cfg.direction, TranslationDirection::SubtitlesOnly);
            assert!(!cfg.enable_incoming_voice);
            assert!(!cfg.enable_outgoing_voice);
        }
        let active = ACTIVE_CONFIG.lock().unwrap().clone().unwrap();
        assert_eq!(active.direction, TranslationDirection::SubtitlesOnly);
        assert!(!active.enable_incoming_voice);
        assert!(!active.enable_outgoing_voice);

        *ACTIVE_SESSION.lock().unwrap() = None;
        *ACTIVE_CONFIG.lock().unwrap() = None;
        *SESSION_STATE.lock().unwrap() = InterpreterSessionState::Idle;
        INTERPRETER_ACTIVE.store(false, Ordering::SeqCst);
    }

    #[tokio::test]
    async fn default_ai_status_falls_back_when_database_state_is_not_ready() {
        let app = tauri::test::mock_builder()
            .build(tauri::test::mock_context(tauri::test::noop_assets()))
            .unwrap();

        let status = get_interpreter_default_ai_status(app.handle()).await;
        assert_eq!(status.provider, "builtin-ai");
        assert!(matches!(status.model.as_str(), "qwen3.5:4b" | "qwen3.5:2b"));
        assert!(status.is_local);
        assert_eq!(status.ready, status.builtin_local_installed);
        assert_eq!(status.model, status.builtin_local_model);
        if !status.builtin_local_installed {
            assert_eq!(status.reason.as_deref(), Some("Built-in Local AI model (Qwen 3.5) is not downloaded yet."));
        }
    }

    #[tokio::test]
    async fn invalid_languages_are_reported_before_starting_an_interpreter_session() {
        let _guard = SESSION_HELPER_TEST_LOCK.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        *ACTIVE_SESSION.lock().unwrap() = None;
        *SESSION_STATE.lock().unwrap() = InterpreterSessionState::Idle;
        INTERPRETER_ACTIVE.store(false, Ordering::SeqCst);
        let app = tauri::test::mock_builder()
            .build(tauri::test::mock_context(tauri::test::noop_assets()))
            .unwrap();
        let mut config = InterpreterConfig::default();
        config.my_language = "Klingon".into();
        config.participant_language = "Klingon".into();

        let validation = validate_interpreter_config(app.handle(), &config).await;
        assert!(!validation.valid);
        assert_eq!(validation.stt_engine, FIXED_STT_PROVIDER);
        assert!(validation.errors.iter().any(|error| error.contains("Unsupported 'My Language'")));
        assert!(validation.errors.iter().any(|error| error.contains("Unsupported 'Participant Language'")));

        let error = start_interpreter_session(app.handle(), None, config).await.unwrap_err();
        assert!(error.contains("Unsupported 'My Language'"));
        assert_eq!(current_session_state(), InterpreterSessionState::Failed);
        assert!(!INTERPRETER_ACTIVE.load(Ordering::SeqCst));

        *SESSION_STATE.lock().unwrap() = InterpreterSessionState::Idle;
    }

    #[tokio::test]
    async fn cloud_interpreter_validation_requires_consent_and_accepts_explicit_session_consent() {
        let _guard = SESSION_HELPER_TEST_LOCK
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let dir = tempfile::tempdir().unwrap();
        let db = crate::database::manager::DatabaseManager::new(
            dir.path().join("app.sqlite").to_str().unwrap(),
            dir.path().join("legacy.db").to_str().unwrap(),
        )
        .await
        .unwrap();
        let pool = db.pool().clone();
        sqlx::query("INSERT INTO settings (id, provider, model, whisperModel, ollamaEndpoint) VALUES ('1', 'custom-openai', 'local-test-model', 'whisper-base', 'http://localhost:8000/v1') ON CONFLICT(id) DO UPDATE SET provider = excluded.provider, model = excluded.model, ollamaEndpoint = excluded.ollamaEndpoint")
            .execute(&pool)
            .await
            .unwrap();
        let app = tauri::test::mock_app();
        app.manage(AppState { db_manager: db });

        let mut config = InterpreterConfig::default();
        config.my_language = "en".into();
        config.participant_language = "es".into();
        config.output_device_id = Some("Built-in Speakers".into());
        config.enable_incoming_voice = true;
        config.enable_outgoing_voice = true;

        let cloud_requires_consent = validate_interpreter_config(app.handle(), &config).await;
        assert!(cloud_requires_consent.needs_cloud_confirmation);
        assert_eq!(
            cloud_requires_consent.cloud_provider_name.as_deref(),
            Some("Custom OpenAI-Compatible Server")
        );
        assert!(cloud_requires_consent
            .errors
            .iter()
            .any(|error| error.contains("cloud service")));
        assert_eq!(cloud_requires_consent.output_device_kind, "speakers");

        config.allow_cloud_this_session = true;
        let allowed_for_session = validate_interpreter_config(app.handle(), &config).await;
        assert!(!allowed_for_session.needs_cloud_confirmation);
        assert_eq!(
            allowed_for_session.cloud_provider_name.as_deref(),
            Some("Custom OpenAI-Compatible Server")
        );
        assert!(!allowed_for_session
            .errors
            .iter()
            .any(|error| error.contains("API key")));

        config.allow_cloud_this_session = false;
        config.use_builtin_local_this_session = true;
        let missing_builtin = validate_interpreter_config(app.handle(), &config).await;
        assert!(!missing_builtin.needs_cloud_confirmation);
        assert!(missing_builtin
            .errors
            .iter()
            .any(|error| error.contains("Built-in Local AI model is not installed")));
    }
}
