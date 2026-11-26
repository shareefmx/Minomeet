use chrono::Utc;
use once_cell::sync::Lazy;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, Runtime};
use tokio::sync::mpsc;
use uuid::Uuid;

use crate::interpreter::languages::find_language;
use crate::interpreter::pipeline::{
    spawn_interpreter_pipeline, InterpreterSegmentHook, LivePipelineHandle,
};
use crate::interpreter::providers::{LlmTranslationProvider, TextToSpeechProvider};
use crate::interpreter::tts::{CloudTtsProvider, NativeTtsProvider, SpeechSynthesizer};
use crate::interpreter::types::{
    is_cloud_translation_provider, is_cloud_tts_provider, AudioSource, InterpreterConfig,
    InterpreterDiagnostics, InterpreterSessionState, ProcessingMode, TranslationDirection,
    ValidationCheckResult,
};
use crate::interpreter::virtual_mic::{detect_virtual_mics, resolve_virtual_mic_device};
use crate::state::AppState;
use crate::summary::ai_provider_store::get_active_api_key;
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

pub fn current_session_state() -> InterpreterSessionState {
    *SESSION_STATE.lock().unwrap()
}

pub fn should_mute_tapped_system_output() -> bool {
    if !INTERPRETER_ACTIVE.load(Ordering::Relaxed) {
        return false;
    }
    let guard = ACTIVE_CONFIG.lock().unwrap();
    guard.as_ref().map_or(false, |cfg| {
        cfg.enable_incoming_voice
            && matches!(
                cfg.direction,
                TranslationDirection::Incoming | TranslationDirection::Both
            )
    })
}

pub fn forward_incoming_original_audio(samples: &[f32], sample_rate: u32) {
    if !INTERPRETER_ACTIVE.load(Ordering::Relaxed) || samples.is_empty() {
        return;
    }
    let handle_opt = ACTIVE_SESSION.lock().ok().and_then(|g| g.as_ref().cloned());
    if let Some(handle) = handle_opt {
        if let Some(ref mix) = handle.local_mix_stream {
            mix.push_original_samples(samples, sample_rate);
        }
    }
}

pub fn forward_outgoing_original_audio(samples: &[f32], sample_rate: u32) {
    if !INTERPRETER_ACTIVE.load(Ordering::Relaxed) || samples.is_empty() {
        return;
    }
    let handle_opt = ACTIVE_SESSION.lock().ok().and_then(|g| g.as_ref().cloned());
    if let Some(handle) = handle_opt {
        if let Some(ref vmix) = handle.virtual_mix_stream {
            vmix.push_original_samples(samples, sample_rate);
        }
    }
}

/// Returns the configured STT language code for a given `AudioSource` ONLY when Interpreter is active.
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
    if my_lang.is_none() {
        errors.push(format!("Unsupported 'My Language': {}", config.my_language));
    }
    if part_lang.is_none() {
        errors.push(format!(
            "Unsupported 'Participant Language': {}",
            config.participant_language
        ));
    }

    // Determine active STT engine & verify language compatibility honestly
    let stt_provider = match crate::api::api::api_get_transcript_config(
        app.clone(),
        app.clone().state(),
        None,
    )
    .await
    {
        Ok(Some(c)) => c.provider,
        _ => "parakeet".to_string(),
    };

    if stt_provider == "parakeet" {
        if let Some(l) = my_lang {
            if !l.stt_parakeet {
                errors.push(format!(
                    "Parakeet v3 does not support {} ({}). Switch to a Whisper model in Settings > Transcription.",
                    l.name, l.code
                ));
            }
        }
        if let Some(l) = part_lang {
            if !l.stt_parakeet {
                errors.push(format!(
                    "Parakeet v3 does not support {} ({}). Switch to a Whisper model in Settings > Transcription.",
                    l.name, l.code
                ));
            }
        }
    }

    if let Err(e) = crate::audio::transcription::validate_transcription_model_ready(app).await {
        errors.push(format!("Speech recognition model not ready: {}", e));
    }

    // Check translation credentials if cloud provider chosen
    if is_cloud_translation_provider(&config.translation_provider) {
        if let Some(app_state) = app.try_state::<AppState>() {
            let has_key = get_active_api_key(app_state.db_manager.pool(), &config.translation_provider)
                .await
                .is_some()
                || keychain::get_key(&config.translation_provider)
                    .map(|k| !k.trim().is_empty())
                    .unwrap_or(false);
            if !has_key {
                errors.push(format!(
                    "No API key configured for '{}'. Configure it in Settings > AI Model.",
                    config.translation_provider
                ));
            }
        }
    } else if config.processing_mode == ProcessingMode::Local
        && config.translation_provider == "builtin-ai"
    {
        let model = config
            .translation_model
            .clone()
            .unwrap_or_else(|| "qwen3.5:4b".to_string());
        if !crate::summary::ai_provider_store::check_builtin_model_ready(app, &model).await {
            warnings.push(format!(
                "Built-in local model '{}' is not ready yet; download it or select Ollama before starting local translation.",
                model
            ));
        }
    }

    // M2: Validate incoming voice TTS coverage truthfully
    let mut can_run_incoming_voice = config.enable_incoming_voice
        && matches!(
            config.direction,
            TranslationDirection::Incoming | TranslationDirection::Both
        );
    if can_run_incoming_voice {
        if config.tts_provider == "none" {
            can_run_incoming_voice = false;
        } else if is_cloud_tts_provider(&config.tts_provider) {
            if config.processing_mode == ProcessingMode::Local {
                can_run_incoming_voice = false;
            } else if keychain::get_key("openai").map(|k| k.trim().is_empty()).unwrap_or(true) {
                warnings.push(
                    "Cloud TTS selected, but no OpenAI API key is configured. Incoming voice will stay in subtitles mode."
                        .to_string(),
                );
                can_run_incoming_voice = false;
            }
        } else if let Some(l) = my_lang {
            if !l.tts_local_macos {
                warnings.push(format!(
                    "No local OS voice installed for {} on macOS. Incoming translation will show subtitles unless Cloud TTS is enabled.",
                    l.name
                ));
                can_run_incoming_voice = false;
            }
        }
    }

    // M3: Validate outgoing voice (virtual mic presence + target language voice availability)
    let mut can_run_outgoing_voice = config.enable_outgoing_voice
        && matches!(
            config.direction,
            TranslationDirection::Outgoing | TranslationDirection::Both
        );
    if can_run_outgoing_voice {
        let resolved_vmic = resolve_virtual_mic_device(config.virtual_mic_device_id.as_deref());
        if resolved_vmic.is_none() {
            let info = detect_virtual_mics();
            warnings.push(format!(
                "No virtual microphone detected for outgoing voice. {}",
                info.install_guidance
            ));
            can_run_outgoing_voice = false;
        } else if config.tts_provider == "none" {
            can_run_outgoing_voice = false;
        } else if is_cloud_tts_provider(&config.tts_provider) {
            if config.processing_mode == ProcessingMode::Local {
                can_run_outgoing_voice = false;
            } else if keychain::get_key("openai").map(|k| k.trim().is_empty()).unwrap_or(true) {
                can_run_outgoing_voice = false;
            }
        } else if let Some(l) = part_lang {
            if !l.tts_local_macos {
                warnings.push(format!(
                    "No local OS voice installed for {} on macOS. Outgoing voice is disabled unless Cloud TTS is enabled.",
                    l.name
                ));
                can_run_outgoing_voice = false;
            }
        }
    }

    ValidationCheckResult {
        valid: errors.is_empty(),
        stt_engine: stt_provider,
        can_run_subtitles: errors.is_empty(),
        can_run_incoming_voice,
        can_run_outgoing_voice,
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

    let app_data_dir = app.path().app_data_dir().ok();
    let pool_opt = app.try_state::<AppState>().map(|s| s.db_manager.pool().clone());

    let api_key = if is_cloud_translation_provider(&config.translation_provider) {
        if let Some(ref pool) = pool_opt {
            get_active_api_key(pool, &config.translation_provider)
                .await
                .or_else(|| keychain::get_key(&config.translation_provider))
                .unwrap_or_default()
        } else {
            keychain::get_key(&config.translation_provider).unwrap_or_default()
        }
    } else {
        String::new()
    };

    let model = config
        .translation_model
        .clone()
        .filter(|m| !m.trim().is_empty())
        .unwrap_or_else(|| match config.translation_provider.as_str() {
            "builtin-ai" | "ollama" => "qwen3.5:4b".to_string(),
            "gemini" | "google" => "gemini-2.5-flash".to_string(),
            "openai" => "gpt-4o-mini".to_string(),
            _ => "qwen3.5:4b".to_string(),
        });

    let translation_provider = match LlmTranslationProvider::new(
        config.translation_provider.clone(),
        model,
        api_key,
        None,
        app_data_dir,
        config.processing_mode,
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
        .bind(format!("{:?}", config.processing_mode).to_lowercase())
        .bind(&config.translation_provider)
        .bind(&config.tts_provider)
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

    let incoming_tts = build_tts_synthesizer(
        validation.can_run_incoming_voice,
        &config.tts_provider,
        config.processing_mode,
        &config.my_language,
    );
    let outgoing_tts = build_tts_synthesizer(
        validation.can_run_outgoing_voice,
        &config.tts_provider,
        config.processing_mode,
        &config.participant_language,
    );
    let resolved_virtual_mic = if validation.can_run_outgoing_voice {
        resolve_virtual_mic_device(config.virtual_mic_device_id.as_deref())
    } else {
        None
    };

    let handle = Arc::new(spawn_interpreter_pipeline(
        app.clone(),
        session_id.clone(),
        meeting_id,
        config,
        translation_provider,
        incoming_tts,
        outgoing_tts,
        resolved_virtual_mic,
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
            return Ok(()); // Idempotent stop
        }
        *st = InterpreterSessionState::Stopping;
    }
    let _ = app.emit("interpreter-state-changed", InterpreterSessionState::Stopping);

    INTERPRETER_ACTIVE.store(false, Ordering::SeqCst);
    *INTERPRETER_SEGMENT_TX.lock().unwrap() = None;
    *ACTIVE_CONFIG.lock().unwrap() = None;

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
        if let Some(ref q) = handle.incoming_queue {
            q.clear();
        }
        if let Some(ref q) = handle.outgoing_queue {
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
            if let Some(ref q) = handle.incoming_queue {
                q.clear();
            }
        }
        if let Some(ref mix) = handle.local_mix_stream {
            mix.set_muted(m);
        }
    }
    if let Some(m) = outgoing {
        handle.mute_outgoing.store(m, Ordering::SeqCst);
        if m {
            if let Some(ref q) = handle.outgoing_queue {
                q.clear();
            }
        }
        if let Some(ref vmix) = handle.virtual_mix_stream {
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
    if let Some(ref mix) = handle.local_mix_stream {
        mix.update_gains(
            incoming_original.clamp(0.0, 2.0),
            incoming_translated.clamp(0.0, 2.0),
            clamped_master,
            ducking,
        );
    }
    if let Some(ref vmix) = handle.virtual_mix_stream {
        let (oo, ot) = handle
            .config
            .lock()
            .map(|c| (c.outgoing_original_volume, c.outgoing_translated_volume))
            .unwrap_or((0.20, 1.00));
        vmix.update_gains(oo, ot, clamped_master, ducking);
    }
    Ok(())
}

fn build_tts_synthesizer(
    enabled: bool,
    provider: &str,
    processing_mode: ProcessingMode,
    language: &str,
) -> Option<Arc<dyn SpeechSynthesizer>> {
    if !enabled {
        return None;
    }
    if is_cloud_tts_provider(provider) {
        let tts_key = keychain::get_key("openai").unwrap_or_default();
        CloudTtsProvider::new(tts_key, None, None, processing_mode)
            .ok()
            .map(|p| Arc::new(p) as Arc<dyn SpeechSynthesizer>)
    } else {
        let native = NativeTtsProvider;
        if native.supports_language(language) {
            Some(Arc::new(native) as Arc<dyn SpeechSynthesizer>)
        } else {
            None
        }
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

    #[test]
    fn state_machine_allows_valid_start_states_only() {
        assert!(InterpreterSessionState::Idle.can_start());
        assert!(InterpreterSessionState::Completed.can_start());
        assert!(InterpreterSessionState::Failed.can_start());
        assert!(!InterpreterSessionState::Interpreting.can_start());
        assert!(!InterpreterSessionState::Stopping.can_start());
    }
}
