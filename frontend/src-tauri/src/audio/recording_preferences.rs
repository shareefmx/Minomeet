// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use log::{info, warn};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tauri::{AppHandle, Runtime};
use tauri_plugin_store::StoreExt;

use anyhow::Result;

#[cfg(target_os = "macos")]
use crate::audio::capture::AudioCaptureBackend;

#[derive(Debug, Serialize, Deserialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AudioCaptureMode {
    #[serde(alias = "mixed", alias = "MIXED", alias = "Mixed")]
    Mixed,
    #[serde(alias = "mic", alias = "microphone_only", alias = "MICROPHONE_ONLY", alias = "microphone", alias = "MicrophoneOnly", alias = "Mic")]
    Mic,
    #[serde(alias = "system", alias = "system_only", alias = "SYSTEM_ONLY", alias = "SystemOnly", alias = "System")]
    System,
}

impl Default for AudioCaptureMode {
    fn default() -> Self {
        Self::Mixed
    }
}

impl AudioCaptureMode {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Mixed => "mixed",
            Self::Mic => "mic",
            Self::System => "system",
        }
    }
}

impl std::fmt::Display for AudioCaptureMode {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.as_str())
    }
}

impl std::str::FromStr for AudioCaptureMode {
    type Err = String;
    fn from_str(s: &str) -> Result<Self, Self::Err> {
        match s.trim().to_ascii_lowercase().as_str() {
            "mixed" => Ok(Self::Mixed),
            "mic" | "microphone" | "microphone_only" => Ok(Self::Mic),
            "system" | "system_only" => Ok(Self::System),
            other => Err(format!(
                "Invalid audio capture mode '{}'. Expected 'mixed', 'mic', or 'system'",
                other
            )),
        }
    }
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct RecordingPreferences {
    pub save_folder: PathBuf,
    pub auto_save: bool,
    pub file_format: String,
    /// Microphone, then system audio: 0 is legacy, 1 is an exact ID.
    #[serde(default)]
    pub device_selection_version: [u8; 2],
    #[serde(skip)]
    unresolved_devices: [bool; 2],
    #[serde(skip)]
    migrated_from: [Option<String>; 2],
    #[serde(default)]
    pub preferred_mic_device: Option<String>,
    #[serde(default)]
    pub preferred_system_device: Option<String>,
    #[serde(default)]
    pub default_audio_source: Option<AudioCaptureMode>,
    #[serde(default)]
    pub noise_suppression: Option<bool>,
    #[serde(default)]
    pub echo_cancellation: Option<bool>,
    #[serde(default)]
    pub auto_gain_control: Option<bool>,
    #[cfg(target_os = "macos")]
    #[serde(default)]
    pub system_audio_backend: Option<String>,
}

impl Default for RecordingPreferences {
    fn default() -> Self {
        Self {
            save_folder: get_default_recordings_folder(),
            auto_save: true,
            file_format: "mp4".to_string(),
            device_selection_version: [1; 2],
            unresolved_devices: [false; 2],
            migrated_from: [None, None],
            preferred_mic_device: None,
            preferred_system_device: None,
            default_audio_source: Some(AudioCaptureMode::Mixed),
            noise_suppression: Some(true),
            echo_cancellation: Some(true),
            auto_gain_control: Some(true),
            #[cfg(target_os = "macos")]
            system_audio_backend: Some("coreaudio".to_string()),
        }
    }
}

// Legacy selections appended a role suffix; current IDs must remain literal.
fn normalize_device_preferences(
    prefs: &mut RecordingPreferences,
    devices: &[super::devices::AudioDevice],
) {
    use super::devices::DeviceType;
    for (index, (selection, role, suffix)) in [
        (
            &mut prefs.preferred_mic_device,
            DeviceType::Input,
            " (input)",
        ),
        (
            &mut prefs.preferred_system_device,
            DeviceType::Output,
            " (output)",
        ),
    ]
    .into_iter()
    .enumerate()
    {
        prefs.unresolved_devices[index] = false;
        if prefs.device_selection_version[index] != 0 {
            continue;
        }
        if let Some(id) = selection {
            let exists = |name: &str| {
                devices
                    .iter()
                    .any(|d| d.device_type == role && d.name == name)
            };
            if exists(id) {
                prefs.device_selection_version[index] = 1;
                continue;
            }
            if let Some(raw) = id.strip_suffix(suffix).filter(|raw| exists(raw)) {
                prefs.migrated_from[index] = Some(id.clone());
                *id = raw.to_string();
            } else {
                prefs.unresolved_devices[index] = true;
            }
        }
        if !prefs.unresolved_devices[index] {
            prefs.device_selection_version[index] = 1;
        }
    }
}

/// Start-time handling of a legacy selection that can't be resolved now. Linux rejects it
/// (legacy IDs never map to Pulse names). Elsewhere the mic keeps its ID so
/// `resolve_mic_or_default` falls back to the default mic with the switched toast, and system
/// audio records the default output. The saved preference is untouched, so it still migrates
/// once the device is back.
fn unresolved_start_device(index: usize, id: String, linux: bool) -> Result<Option<String>, String> {
    let role = if index == 0 { "microphone" } else { "system-audio" };
    if linux {
        return Err(format!(
            "Your saved {} selection needs updating. Choose a device in Recording Settings.",
            role
        ));
    }
    if index == 0 {
        return Ok(Some(id));
    }
    warn!("Saved system-audio device is unavailable; recording the default output instead");
    Ok(None)
}

impl RecordingPreferences {
    pub(super) fn start_device_selection(
        &self,
        mic: Option<String>,
        system: Option<String>,
        linux: bool,
    ) -> Result<(Option<String>, Option<String>), String> {
        let mut requested = [mic, system];
        let saved = [
            self.preferred_mic_device.as_deref(),
            self.preferred_system_device.as_deref(),
        ];
        for index in 0..2 {
            if self.unresolved_devices[index]
                && requested[index].is_some()
                && requested[index].as_deref() == saved[index]
            {
                let id = requested[index].take().unwrap();
                requested[index] = unresolved_start_device(index, id, linux)?;
            }
        }
        let [mic, system] = requested;
        Ok((mic, system))
    }
}

fn resolve_cached_legacy_id<'a>(
    id: &'a str,
    saved: Option<&str>,
    version: u8,
    role: super::devices::DeviceType,
    devices: &[super::devices::AudioDevice],
) -> Option<&'a str> {
    let exists = |name: &str| {
        devices
            .iter()
            .any(|device| device.device_type == role && device.name == name)
    };
    if exists(id) {
        return Some(id);
    }
    let suffix = match role {
        super::devices::DeviceType::Input => " (input)",
        super::devices::DeviceType::Output => " (output)",
    };
    id.strip_suffix(suffix)
        .filter(|stripped| version == 1 && saved == Some(*stripped) && exists(stripped))
}

pub(super) async fn resolve_start_devices(
    prefs: &RecordingPreferences,
    mic: Option<String>,
    system: Option<String>,
) -> Result<(Option<String>, Option<String>), String> {
    use super::devices::DeviceType;
    let linux = cfg!(target_os = "linux");
    let mut requested = [mic, system];
    for (index, role) in [DeviceType::Input, DeviceType::Output]
        .into_iter()
        .enumerate()
    {
        if requested[index].is_some() && requested[index] == prefs.migrated_from[index] {
            requested[index] = if index == 0 {
                prefs.preferred_mic_device.clone()
            } else {
                prefs.preferred_system_device.clone()
            };
        }
        let suffix = if index == 0 { " (input)" } else { " (output)" };
        let saved = if index == 0 {
            prefs.preferred_mic_device.as_deref()
        } else {
            prefs.preferred_system_device.as_deref()
        };
        // An unresolved saved choice is judged by start_device_selection, not re-resolved.
        if prefs.unresolved_devices[index] && requested[index].as_deref() == saved {
            continue;
        }
        // A cached legacy argument may outlive migration by another preferences reader.
        if let Some(id) = requested[index].clone().filter(|id| id.ends_with(suffix)) {
            let devices = super::devices::list_audio_devices().await;
            let resolved = devices.as_ref().ok().and_then(|devices| {
                resolve_cached_legacy_id(&id, saved, prefs.device_selection_version[index], role, devices)
                    .map(str::to_owned)
            });
            requested[index] = match (resolved, devices) {
                (Some(resolved), _) => Some(resolved),
                (None, Err(e)) if linux => return Err(e.to_string()),
                (None, _) => unresolved_start_device(index, id, linux)?,
            };
        }
    }
    let [mic, system] = requested;
    prefs.start_device_selection(mic, system, linux)
}

async fn normalize_legacy_preferences(prefs: &mut RecordingPreferences) {
    if prefs.device_selection_version.contains(&0) {
        match super::devices::list_audio_devices().await {
            Ok(devices) => normalize_device_preferences(prefs, &devices),
            Err(e) => {
                warn!("Cannot resolve legacy device preferences: {}", e);
                prefs.unresolved_devices = [
                    prefs.device_selection_version[0] == 0 && prefs.preferred_mic_device.is_some(),
                    prefs.device_selection_version[1] == 0
                        && prefs.preferred_system_device.is_some(),
                ];
            }
        }
    }
}

/// Get the default recordings folder based on platform
pub fn get_default_recordings_folder() -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        // Windows: %USERPROFILE%\Music\minomeet-recordings
        if let Some(music_dir) = dirs::audio_dir() {
            music_dir.join("minomeet-recordings")
        } else {
            // Fallback to Documents if Music folder is not available
            dirs::document_dir()
                .unwrap_or_else(|| PathBuf::from("."))
                .join("minomeet-recordings")
        }
    }

    #[cfg(target_os = "macos")]
    {
        // macOS: ~/Movies/minomeet-recordings
        if let Some(movies_dir) = dirs::video_dir() {
            movies_dir.join("minomeet-recordings")
        } else {
            // Fallback to Documents if Movies folder is not available
            dirs::document_dir()
                .unwrap_or_else(|| PathBuf::from("."))
                .join("minomeet-recordings")
        }
    }

    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        // Linux/Others: ~/Documents/minomeet-recordings
        dirs::document_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("minomeet-recordings")
    }
}

/// Ensure the recordings directory exists
pub fn ensure_recordings_directory(path: &PathBuf) -> Result<()> {
    if path.exists() && !path.is_dir() {
        return Err(anyhow::anyhow!(
            "Recordings path exists but is not a directory: {:?}",
            path
        ));
    }
    if !path.exists() {
        std::fs::create_dir_all(path)?;
        info!("Created recordings directory: {:?}", path);
    }
    Ok(())
}

/// Generate a unique filename for a recording
pub fn generate_recording_filename(format: &str) -> String {
    let now = chrono::Utc::now();
    let timestamp = now.format("%Y%m%d_%H%M%S");
    format!("recording_{}.{}", timestamp, format)
}

/// Load recording preferences from store
pub async fn load_recording_preferences<R: Runtime>(
    app: &AppHandle<R>,
) -> Result<RecordingPreferences> {
    // Try to load from Tauri store
    let store = match app.store("recording_preferences.json") {
        Ok(store) => store,
        Err(e) => {
            return Err(anyhow::anyhow!(
                "Failed to access recording preferences: {}",
                e
            ));
        }
    };

    // Try to get the preferences from store
    let mut prefs = if let Some(value) = store.get("preferences") {
        match serde_json::from_value::<RecordingPreferences>(value.clone()) {
            Ok(mut p) => {
                info!("Loaded recording preferences from store");
                // Restore audio backend from stored preference into BACKEND_CONFIG
                #[cfg(target_os = "macos")]
                {
                    if let Some(backend_str) = &p.system_audio_backend {
                        if let Some(backend) = crate::audio::capture::AudioCaptureBackend::from_string(backend_str) {
                            info!("Restoring saved audio capture backend: {:?}", backend);
                            crate::audio::capture::set_current_backend(backend);
                        }
                    } else {
                        let backend = crate::audio::capture::get_current_backend();
                        p.system_audio_backend = Some(backend.to_string());
                    }
                }
                p
            }
            Err(e) => {
                warn!("Failed to deserialize preferences: {}, using defaults", e);
                RecordingPreferences::default()
            }
        }
    } else {
        info!("No stored preferences found, using defaults");
        RecordingPreferences::default()
    };

    if prefs.device_selection_version.contains(&0) {
        let previous = serde_json::to_value(&prefs)?;
        normalize_legacy_preferences(&mut prefs).await;
        let migrated = serde_json::to_value(&prefs)?;
        if previous != migrated {
            store.set("preferences", migrated);
            if let Err(e) = store.save() {
                // Keep the cached store equal to disk so the next load retries the migration.
                store.set("preferences", previous);
                warn!("Could not save migrated device preferences; using them for this session: {}", e);
            }
        }
    }

    info!("Loaded recording preferences: save_folder={:?}, auto_save={}, format={}, mic={:?}, system={:?}",
          prefs.save_folder, prefs.auto_save, prefs.file_format,
          prefs.preferred_mic_device, prefs.preferred_system_device);
    Ok(prefs)
}

/// Save recording preferences to store
pub async fn save_recording_preferences<R: Runtime>(
    app: &AppHandle<R>,
    preferences: &RecordingPreferences,
) -> Result<()> {
    info!("Saving recording preferences: save_folder={:?}, auto_save={}, format={}, mic={:?}, system={:?}",
          preferences.save_folder, preferences.auto_save, preferences.file_format,
          preferences.preferred_mic_device, preferences.preferred_system_device);

    // Get or create store
    let store = app
        .store("recording_preferences.json")
        .map_err(|e| anyhow::anyhow!("Failed to access store: {}", e))?;

    let mut normalized = preferences.clone();
    if let Some(value) = store.get("preferences") {
        if let Ok(saved) = serde_json::from_value::<RecordingPreferences>(value) {
            for (index, unchanged) in [
                saved.preferred_mic_device == normalized.preferred_mic_device,
                saved.preferred_system_device == normalized.preferred_system_device,
            ]
            .into_iter()
            .enumerate()
            {
                if unchanged && saved.device_selection_version[index] == 1 {
                    normalized.device_selection_version[index] = 1;
                }
            }
        }
    }
    normalize_legacy_preferences(&mut normalized).await;
    let preferences = &normalized;

    // Serialize preferences to JSON value
    let prefs_value = serde_json::to_value(preferences)
        .map_err(|e| anyhow::anyhow!("Failed to serialize preferences: {}", e))?;

    // Save to store
    let previous = store.get("preferences");
    store.set("preferences", prefs_value);

    // Persist to disk
    if let Err(e) = store.save() {
        if let Some(previous) = previous {
            store.set("preferences", previous);
        } else {
            store.delete("preferences");
        }
        return Err(anyhow::anyhow!("Failed to save store to disk: {}", e));
    }

    info!("Successfully persisted recording preferences to disk");

    // Save backend preference to global config
    #[cfg(target_os = "macos")]
    if let Some(backend_str) = &preferences.system_audio_backend {
        if let Some(backend) = AudioCaptureBackend::from_string(backend_str) {
            info!("Setting audio capture backend to: {:?}", backend);
            crate::audio::capture::set_current_backend(backend);
        }
    }

    // Ensure the directory exists
    ensure_recordings_directory(&preferences.save_folder)?;

    Ok(())
}

/// Tauri commands for recording preferences
#[tauri::command]
pub async fn get_recording_preferences<R: Runtime>(
    app: AppHandle<R>,
) -> Result<RecordingPreferences, String> {
    load_recording_preferences(&app)
        .await
        .map_err(|e| format!("Failed to load recording preferences: {}", e))
}

#[tauri::command]
pub async fn set_recording_preferences<R: Runtime>(
    app: AppHandle<R>,
    preferences: RecordingPreferences,
) -> Result<(), String> {
    save_recording_preferences(&app, &preferences)
        .await
        .map_err(|e| format!("Failed to save recording preferences: {}", e))
}

#[tauri::command]
pub async fn get_default_recordings_folder_path() -> Result<String, String> {
    let path = get_default_recordings_folder();
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn open_recordings_folder<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    let preferences = load_recording_preferences(&app)
        .await
        .map_err(|e| format!("Failed to load preferences: {}", e))?;

    // Ensure directory exists before trying to open it
    ensure_recordings_directory(&preferences.save_folder)
        .map_err(|e| format!("Failed to create directory: {}", e))?;

    let folder_path = preferences.save_folder.to_string_lossy().to_string();

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(&folder_path)
            .spawn()
            .map_err(|e| format!("Failed to open folder: {}", e))?;
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&folder_path)
            .spawn()
            .map_err(|e| format!("Failed to open folder: {}", e))?;
    }

    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        std::process::Command::new("xdg-open")
            .arg(&folder_path)
            .spawn()
            .map_err(|e| format!("Failed to open folder: {}", e))?;
    }

    info!("Opened recordings folder: {}", folder_path);
    Ok(())
}

#[tauri::command]
pub async fn select_recording_folder<R: Runtime>(
    _app: AppHandle<R>,
) -> Result<Option<String>, String> {
    // Use Tauri's dialog to select folder
    // For now, return None - this would need to be implemented with tauri-plugin-dialog
    // when it's available in the Cargo.toml
    warn!("Folder selection not yet implemented - using dialog plugin");
    Ok(None)
}

// Backend selection commands

/// Get available audio capture backends for the current platform
#[tauri::command]
pub async fn get_available_audio_backends() -> Result<Vec<String>, String> {
    #[cfg(target_os = "macos")]
    {
        let backends = crate::audio::capture::get_available_backends();
        Ok(backends.iter().map(|b| b.to_string()).collect())
    }

    #[cfg(not(target_os = "macos"))]
    {
        // Only ScreenCaptureKit available on non-macOS
        Ok(vec!["screencapturekit".to_string()])
    }
}

/// Get current audio capture backend
#[tauri::command]
pub async fn get_current_audio_backend() -> Result<String, String> {
    #[cfg(target_os = "macos")]
    {
        let backend = crate::audio::capture::get_current_backend();
        Ok(backend.to_string())
    }

    #[cfg(not(target_os = "macos"))]
    {
        Ok("screencapturekit".to_string())
    }
}

/// Set audio capture backend
#[tauri::command]
pub async fn set_audio_backend<R: Runtime>(app: AppHandle<R>, backend: String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        use crate::audio::capture::AudioCaptureBackend;
        use crate::audio::permissions::{
            check_screen_recording_permission, request_screen_recording_permission, get_macos_version,
        };

        let backend_enum = AudioCaptureBackend::from_string(&backend)
            .ok_or_else(|| format!("Invalid backend: {}", backend))?;

        if backend_enum == AudioCaptureBackend::ScreenCaptureKit {
            let (major, minor) = get_macos_version();
            if major < 12 || (major == 12 && minor < 3) {
                return Err("ScreenCaptureKit requires macOS 12.3 or higher".to_string());
            }
            if !check_screen_recording_permission() {
                let _ = request_screen_recording_permission();
                return Err("Screen Recording permission is required for ScreenCaptureKit. Please grant permission in System Settings → Privacy & Security → Screen & System Audio Recording.".to_string());
            }
        }

        info!("Setting audio backend to: {:?}", backend_enum);
        crate::audio::capture::set_current_backend(backend_enum);

        // Persist to store
        if let Ok(mut prefs) = load_recording_preferences(&app).await {
            prefs.system_audio_backend = Some(backend_enum.to_string());
            let _ = save_recording_preferences(&app, &prefs).await;
        }

        Ok(())
    }

    #[cfg(not(target_os = "macos"))]
    {
        if backend != "screencapturekit" {
            return Err(format!(
                "Backend {} not available on this platform",
                backend
            ));
        }
        Ok(())
    }
}

/// Detailed runtime backend status
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct AudioBackendStatus {
    pub id: String,
    pub name: String,
    pub description: String,
    pub available: bool,
    pub permission_granted: bool,
    pub status_message: String,
    pub is_active: bool,
}

#[tauri::command]
pub async fn get_audio_backend_status() -> Result<Vec<AudioBackendStatus>, String> {
    #[cfg(target_os = "macos")]
    {
        use crate::audio::capture::AudioCaptureBackend;
        use crate::audio::permissions::{check_screen_recording_permission, get_macos_version};

        let current = crate::audio::capture::get_current_backend();
        let (major, minor) = get_macos_version();
        let sck_available = major > 12 || (major == 12 && minor >= 3);
        let sck_perm = check_screen_recording_permission();
        let sck_status = if !sck_available {
            "Requires macOS 12.3+".to_string()
        } else if !sck_perm {
            "Permission not granted (Screen Recording)".to_string()
        } else {
            "Available".to_string()
        };

        let backends = vec![
            AudioBackendStatus {
                id: AudioCaptureBackend::ScreenCaptureKit.to_string(),
                name: AudioCaptureBackend::ScreenCaptureKit.name().to_string(),
                description: AudioCaptureBackend::ScreenCaptureKit.description().to_string(),
                available: sck_available,
                permission_granted: sck_perm,
                status_message: sck_status,
                is_active: current == AudioCaptureBackend::ScreenCaptureKit,
            },
            AudioBackendStatus {
                id: AudioCaptureBackend::CoreAudio.to_string(),
                name: AudioCaptureBackend::CoreAudio.name().to_string(),
                description: AudioCaptureBackend::CoreAudio.description().to_string(),
                available: true,
                permission_granted: true,
                status_message: "Available".to_string(),
                is_active: current == AudioCaptureBackend::CoreAudio,
            },
        ];
        Ok(backends)
    }

    #[cfg(not(target_os = "macos"))]
    {
        Ok(vec![AudioBackendStatus {
            id: "screencapturekit".to_string(),
            name: "ScreenCaptureKit".to_string(),
            description: "Default system audio capture".to_string(),
            available: true,
            permission_granted: true,
            status_message: "Available".to_string(),
            is_active: true,
        }])
    }
}

/// Get backend information (name and description)
#[derive(Serialize)]
pub struct BackendInfo {
    pub id: String,
    pub name: String,
    pub description: String,
}

#[tauri::command]
pub async fn get_audio_backend_info() -> Result<Vec<BackendInfo>, String> {
    #[cfg(target_os = "macos")]
    {
        use crate::audio::capture::AudioCaptureBackend;

        let backends = vec![
            BackendInfo {
                id: AudioCaptureBackend::ScreenCaptureKit.to_string(),
                name: AudioCaptureBackend::ScreenCaptureKit.name().to_string(),
                description: AudioCaptureBackend::ScreenCaptureKit
                    .description()
                    .to_string(),
            },
            BackendInfo {
                id: AudioCaptureBackend::CoreAudio.to_string(),
                name: AudioCaptureBackend::CoreAudio.name().to_string(),
                description: AudioCaptureBackend::CoreAudio.description().to_string(),
            },
        ];
        Ok(backends)
    }

    #[cfg(not(target_os = "macos"))]
    {
        Ok(vec![BackendInfo {
            id: "screencapturekit".to_string(),
            name: "ScreenCaptureKit".to_string(),
            description: "Default system audio capture".to_string(),
        }])
    }
}

#[cfg(test)]
mod device_preference_tests {
    use super::*;
    use crate::audio::devices::{AudioDevice, DeviceType};

    fn app_with_preferences_store(dir: &tempfile::TempDir) -> tauri::App<tauri::test::MockRuntime> {
        let mut context = tauri::test::mock_context(tauri::test::noop_assets());
        context.config_mut().app.app_directories_override = Some(
            tauri::utils::config::AppDirectoriesOverride::Root(dir.path().join("app-data")),
        );
        tauri::test::mock_builder()
            .plugin(tauri_plugin_store::Builder::default().build())
            .build(context)
            .unwrap()
    }

    fn mic(id: &str) -> AudioDevice {
        AudioDevice::new(id.into(), DeviceType::Input)
    }

    #[tokio::test]
    async fn preference_commands_restore_defaults_recover_bad_values_and_persist_valid_settings() {
        use tauri_plugin_store::StoreExt;

        let dir = tempfile::tempdir().unwrap();
        let app = app_with_preferences_store(&dir);
        let initial = get_recording_preferences(app.handle().clone()).await.unwrap();
        assert_eq!(initial.file_format, "mp4");

        let store = app.store("recording_preferences.json").unwrap();
        store.set("preferences", serde_json::Value::String("invalid preferences".into()));
        store.save().unwrap();
        let recovered = load_recording_preferences(app.handle()).await.unwrap();
        assert_eq!(recovered.file_format, "mp4");
        assert!(recovered.auto_save);

        let mut prefs = RecordingPreferences::default();
        prefs.save_folder = dir.path().join("recordings");
        prefs.auto_save = false;
        prefs.file_format = "flac".into();
        prefs.default_audio_source = Some(AudioCaptureMode::System);
        prefs.preferred_mic_device = Some("USB Mic".into());
        prefs.noise_suppression = Some(false);
        set_recording_preferences(app.handle().clone(), prefs.clone())
            .await
            .unwrap();

        let restored = get_recording_preferences(app.handle().clone()).await.unwrap();
        assert_eq!(restored.save_folder, prefs.save_folder);
        assert!(!restored.auto_save);
        assert_eq!(restored.file_format, "flac");
        assert_eq!(restored.default_audio_source, Some(AudioCaptureMode::System));
        assert_eq!(restored.preferred_mic_device.as_deref(), Some("USB Mic"));
        assert_eq!(restored.noise_suppression, Some(false));
        assert!(prefs.save_folder.is_dir());

        let default_path = get_default_recordings_folder_path().await.unwrap();
        assert!(!default_path.is_empty());
        assert_eq!(select_recording_folder(app.handle().clone()).await.unwrap(), None);
    }

    #[tokio::test]
    async fn saving_preferences_reports_recordings_path_creation_failures() {
        let dir = tempfile::tempdir().unwrap();
        let app = app_with_preferences_store(&dir);
        let occupied_path = dir.path().join("not-a-directory");
        std::fs::write(&occupied_path, b"file").unwrap();

        let mut prefs = RecordingPreferences::default();
        prefs.save_folder = occupied_path;
        let error = save_recording_preferences(app.handle(), &prefs)
            .await
            .unwrap_err();
        assert!(error.to_string().contains("not a directory"));
    }

    #[tokio::test]
    async fn just_migrated_explicit_argument_uses_selected_device_and_default_stays_default() {
        let mut prefs = RecordingPreferences::default();
        prefs.device_selection_version = [0; 2];
        prefs.preferred_mic_device = Some("USB Mic (input)".into());
        normalize_device_preferences(&mut prefs, &[mic("USB Mic")]);
        let (selected, _) = resolve_start_devices(&prefs, Some("USB Mic (input)".into()), None)
            .await
            .unwrap();
        assert_eq!(selected.as_deref(), Some("USB Mic"));
        assert_eq!(
            resolve_start_devices(&prefs, None, None).await.unwrap(),
            (None, None)
        );
    }

    #[tokio::test]
    async fn cached_arguments_resolve_after_migration_roundtrip_and_default_stays_default() {
        let mut prefs = RecordingPreferences::default();
        prefs.device_selection_version = [0; 2];
        prefs.preferred_mic_device = Some("USB Mic (input)".into());
        prefs.preferred_system_device = Some("USB Speaker (output)".into());
        let devices = [
            mic("USB Mic"),
            AudioDevice::new("USB Speaker".into(), DeviceType::Output),
        ];
        normalize_device_preferences(&mut prefs, &devices);
        let reloaded: RecordingPreferences =
            serde_json::from_value(serde_json::to_value(prefs).unwrap()).unwrap();
        assert_eq!(reloaded.migrated_from, [None, None]);
        assert_eq!(reloaded.device_selection_version, [1; 2]);
        for (index, (id, saved, role, expected)) in [
            (
                "USB Mic (input)",
                reloaded.preferred_mic_device.as_deref(),
                DeviceType::Input,
                "USB Mic",
            ),
            (
                "USB Speaker (output)",
                reloaded.preferred_system_device.as_deref(),
                DeviceType::Output,
                "USB Speaker",
            ),
        ]
        .into_iter()
        .enumerate()
        {
            assert_eq!(
                resolve_cached_legacy_id(
                    id,
                    saved,
                    reloaded.device_selection_version[index],
                    role,
                    &devices,
                ),
                Some(expected),
            );
        }
        assert_eq!(
            resolve_start_devices(&reloaded, None, None).await.unwrap(),
            (None, None),
        );
    }

    #[test]
    fn cached_argument_prefers_exact_literal_id_for_the_same_role() {
        for (role, id) in [
            (DeviceType::Input, "USB (input)"),
            (DeviceType::Output, "USB (output)"),
        ] {
            let devices = [
                AudioDevice::new("USB".into(), role.clone()),
                AudioDevice::new(id.into(), role.clone()),
            ];
            for version in [0, 1] {
                assert_eq!(
                    resolve_cached_legacy_id(id, Some("USB"), version, role.clone(), &devices),
                    Some(id),
                );
            }
        }
    }

    #[test]
    fn cached_argument_rejects_unproven_or_unresolved_aliases() {
        for (role, other_role, id) in [
            (DeviceType::Input, DeviceType::Output, "USB (input)"),
            (DeviceType::Output, DeviceType::Input, "USB (output)"),
        ] {
            let canonical = [AudioDevice::new("USB".into(), role.clone())];
            let wrong_role = [
                AudioDevice::new("USB".into(), other_role.clone()),
                AudioDevice::new(id.into(), other_role),
            ];
            for (saved, version, devices) in [
                (Some("USB"), 1, wrong_role.as_slice()),
                (Some("USB"), 1, &[][..]),
                (Some("unrelated"), 1, canonical.as_slice()),
                (None, 1, canonical.as_slice()),
                (Some("USB"), 0, canonical.as_slice()),
                (Some(id), 0, canonical.as_slice()),
            ] {
                assert_eq!(
                    resolve_cached_legacy_id(id, saved, version, role.clone(), devices),
                    None,
                );
            }
        }
    }

    #[test]
    fn cached_argument_strips_exactly_one_role_suffix() {
        for (role, id, saved) in [
            (DeviceType::Input, "USB (input) (input)", "USB (input)"),
            (DeviceType::Output, "USB (output) (output)", "USB (output)"),
        ] {
            let devices = [
                AudioDevice::new("USB".into(), role.clone()),
                AudioDevice::new(saved.into(), role.clone()),
            ];
            assert_eq!(
                resolve_cached_legacy_id(id, Some(saved), 1, role.clone(), &devices),
                Some(saved),
            );
            assert_eq!(
                resolve_cached_legacy_id(id, Some("USB"), 1, role, &devices),
                None,
            );
        }
    }

    #[test]
    fn resolved_role_is_not_reinterpreted_when_other_role_is_still_legacy() {
        let mut prefs = RecordingPreferences::default();
        prefs.device_selection_version = [0; 2];
        prefs.preferred_mic_device = Some("USB (input) (input)".into());
        prefs.preferred_system_device = Some("missing (output)".into());
        normalize_device_preferences(&mut prefs, &[mic("USB (input)")]);
        assert_eq!(prefs.device_selection_version, [1, 0]);
        let mut reloaded: RecordingPreferences =
            serde_json::from_value(serde_json::to_value(prefs).unwrap()).unwrap();
        normalize_device_preferences(&mut reloaded, &[mic("USB")]);
        assert_eq!(
            reloaded.preferred_mic_device.as_deref(),
            Some("USB (input)")
        );
    }

    #[test]
    fn absent_version_is_legacy_and_partial_resolution_survives_roundtrip() {
        let mut value = serde_json::to_value(RecordingPreferences::default()).unwrap();
        value
            .as_object_mut()
            .unwrap()
            .remove("device_selection_version");
        value["preferred_mic_device"] = serde_json::json!("USB Mic (input)");
        value["preferred_system_device"] = serde_json::json!("missing (output)");
        let mut prefs: RecordingPreferences = serde_json::from_value(value).unwrap();
        assert_eq!(prefs.device_selection_version[0], 0);
        normalize_device_preferences(&mut prefs, &[mic("USB Mic")]);
        assert_eq!(prefs.preferred_mic_device.as_deref(), Some("USB Mic"));
        assert_eq!(prefs.device_selection_version, [1, 0]);
        let started =
            prefs.start_device_selection(Some("USB Mic".into()), Some("missing (output)".into()), cfg!(target_os = "linux"));
        if cfg!(target_os = "linux") {
            assert!(started.is_err());
        } else {
            assert_eq!(started.unwrap(), (Some("USB Mic".into()), None));
        }
        prefs.auto_save = false;
        let mut reloaded: RecordingPreferences =
            serde_json::from_value(serde_json::to_value(prefs).unwrap()).unwrap();
        normalize_device_preferences(&mut reloaded, &[mic("USB Mic")]);
        assert_eq!(
            reloaded.preferred_system_device.as_deref(),
            Some("missing (output)")
        );
        let started =
            reloaded.start_device_selection(None, Some("missing (output)".into()), cfg!(target_os = "linux"));
        if cfg!(target_os = "linux") {
            assert!(started.is_err());
        } else {
            assert_eq!(started.unwrap(), (None, None));
        }
    }

    #[test]
    fn wrong_role_or_empty_inventory_cannot_resolve_legacy_choice() {
        let mut prefs = RecordingPreferences::default();
        prefs.device_selection_version = [0; 2];
        prefs.preferred_mic_device = Some("USB (input)".into());
        normalize_device_preferences(
            &mut prefs,
            &[AudioDevice::new("USB".into(), DeviceType::Output)],
        );
        assert_eq!(prefs.device_selection_version[0], 0);
        normalize_device_preferences(&mut prefs, &[]);
        assert_eq!(
            prefs
                .start_device_selection(Some("USB (input)".into()), None, cfg!(target_os = "linux"))
                .is_err(),
            cfg!(target_os = "linux")
        );
    }

    #[test]
    fn legacy_selection_keeps_the_selected_mic_instead_of_default() {
        let mut prefs = RecordingPreferences::default();
        prefs.device_selection_version = [0; 2];
        prefs.preferred_mic_device = Some("USB Mic (input)".into());
        normalize_device_preferences(&mut prefs, &[mic("Laptop Mic"), mic("USB Mic")]);
        assert_eq!(prefs.preferred_mic_device.as_deref(), Some("USB Mic"));
        assert_eq!(prefs.device_selection_version, [1; 2]);
    }

    #[test]
    fn exact_ids_win_and_current_ids_are_never_suffix_parsed() {
        for version in [0, 1] {
            let mut prefs = RecordingPreferences::default();
            prefs.device_selection_version = [version; 2];
            prefs.preferred_mic_device = Some("USB (input)".into());
            normalize_device_preferences(&mut prefs, &[mic("USB"), mic("USB (input)")]);
            assert_eq!(prefs.preferred_mic_device.as_deref(), Some("USB (input)"));
        }
        let mut prefs = RecordingPreferences::default();
        prefs.preferred_mic_device = Some("USB (input)".into());
        normalize_device_preferences(&mut prefs, &[mic("USB")]);
        assert_eq!(prefs.preferred_mic_device.as_deref(), Some("USB (input)"));
    }

    #[test]
    fn unresolved_legacy_choice_survives_and_blocks_only_that_choice() {
        let mut prefs = RecordingPreferences::default();
        prefs.device_selection_version = [0; 2];
        prefs.preferred_mic_device = Some("Old ALSA (input)".into());
        let devices = vec![mic("pulse-source")];
        normalize_device_preferences(&mut prefs, &devices);
        assert_eq!(prefs.device_selection_version[0], 0);
        assert_eq!(
            prefs.preferred_mic_device.as_deref(),
            Some("Old ALSA (input)")
        );
        assert_eq!(
            prefs
                .start_device_selection(Some("Old ALSA (input)".into()), None, cfg!(target_os = "linux"))
                .is_err(),
            cfg!(target_os = "linux")
        );
        assert!(prefs.start_device_selection(None, None, cfg!(target_os = "linux")).is_ok());
        assert!(prefs
            .start_device_selection(Some("pulse-source".into()), None, cfg!(target_os = "linux"))
            .is_ok());
        prefs.preferred_mic_device = None;
        normalize_device_preferences(&mut prefs, &devices);
        assert_eq!(prefs.device_selection_version, [1; 2]);
    }

    #[tokio::test]
    async fn unresolved_legacy_selection_falls_back_off_linux_and_keeps_saved_value() {
        let mut prefs = RecordingPreferences::default();
        prefs.device_selection_version = [0; 2];
        prefs.preferred_mic_device = Some("AirPods (input)".into());
        prefs.preferred_system_device = Some("BlackHole (output)".into());
        normalize_device_preferences(&mut prefs, &[]);
        let started = resolve_start_devices(&prefs, Some("AirPods (input)".into()), None).await;
        if cfg!(target_os = "linux") {
            assert!(started.is_err());
        } else {
            assert_eq!(started.unwrap(), (Some("AirPods (input)".into()), None));
        }
        let started = resolve_start_devices(&prefs, None, Some("BlackHole (output)".into())).await;
        if cfg!(target_os = "linux") {
            assert!(started.is_err());
        } else {
            assert_eq!(started.unwrap(), (None, None));
        }
        assert_eq!(prefs.preferred_mic_device.as_deref(), Some("AirPods (input)"));
        assert_eq!(prefs.device_selection_version, [0; 2]);
        assert_eq!(prefs.preferred_system_device.as_deref(), Some("BlackHole (output)"));
        normalize_device_preferences(&mut prefs, &[mic("AirPods")]);
        assert_eq!(prefs.preferred_mic_device.as_deref(), Some("AirPods"));
        assert_eq!(prefs.device_selection_version[0], 1);
    }

    #[test]
    fn unresolved_legacy_start_policy_per_platform() {
        let mut prefs = RecordingPreferences::default();
        prefs.device_selection_version = [0; 2];
        prefs.preferred_mic_device = Some("AirPods (input)".into());
        prefs.preferred_system_device = Some("BlackHole (output)".into());
        normalize_device_preferences(&mut prefs, &[]);
        let saved = || (Some("AirPods (input)".to_string()), Some("BlackHole (output)".to_string()));

        let (mic, system) = saved();
        assert!(prefs.start_device_selection(mic, system, true).unwrap_err().contains("microphone"));
        assert!(prefs.start_device_selection(None, saved().1, true).unwrap_err().contains("system-audio"));

        let (mic, system) = saved();
        assert_eq!(
            prefs.start_device_selection(mic, system, false).unwrap(),
            (Some("AirPods (input)".into()), None)
        );
        for linux in [true, false] {
            assert_eq!(
                prefs.start_device_selection(Some("New Mic".into()), Some("New Speaker".into()), linux).unwrap(),
                (Some("New Mic".into()), Some("New Speaker".into()))
            );
            assert_eq!(prefs.start_device_selection(None, None, linux).unwrap(), (None, None));
        }

        assert_eq!(prefs.device_selection_version, [0; 2]);
        normalize_device_preferences(&mut prefs, &[AudioDevice::new("BlackHole".into(), DeviceType::Output)]);
        assert_eq!(prefs.preferred_system_device.as_deref(), Some("BlackHole"));
        assert_eq!(prefs.device_selection_version[1], 1);
    }

    #[test]
    fn test_audio_capture_mode_parsing_and_serde() {
        use std::str::FromStr;

        // FromStr validation
        assert_eq!(AudioCaptureMode::from_str("mixed").unwrap(), AudioCaptureMode::Mixed);
        assert_eq!(AudioCaptureMode::from_str("MIXED").unwrap(), AudioCaptureMode::Mixed);
        assert_eq!(AudioCaptureMode::from_str("mic").unwrap(), AudioCaptureMode::Mic);
        assert_eq!(AudioCaptureMode::from_str("microphone").unwrap(), AudioCaptureMode::Mic);
        assert_eq!(AudioCaptureMode::from_str("microphone_only").unwrap(), AudioCaptureMode::Mic);
        assert_eq!(AudioCaptureMode::from_str("system").unwrap(), AudioCaptureMode::System);
        assert_eq!(AudioCaptureMode::from_str("system_only").unwrap(), AudioCaptureMode::System);
        assert_eq!(AudioCaptureMode::from_str("SYSTEM").unwrap(), AudioCaptureMode::System);

        // Rejection of invalid values
        assert!(AudioCaptureMode::from_str("invalid_mode").is_err());
        assert!(AudioCaptureMode::from_str("").is_err());
        assert!(AudioCaptureMode::from_str("radio").is_err());

        // Serde JSON round-trip
        let serialized = serde_json::to_string(&AudioCaptureMode::Mic).unwrap();
        assert_eq!(serialized, "\"mic\"");
        let deserialized: AudioCaptureMode = serde_json::from_str("\"mic\"").unwrap();
        assert_eq!(deserialized, AudioCaptureMode::Mic);

        let deserialized_alias: AudioCaptureMode = serde_json::from_str("\"microphone_only\"").unwrap();
        assert_eq!(deserialized_alias, AudioCaptureMode::Mic);

        let deserialized_sys: AudioCaptureMode = serde_json::from_str("\"system_only\"").unwrap();
        assert_eq!(deserialized_sys, AudioCaptureMode::System);

        // RecordingPreferences struct field serialization
        let mut prefs = RecordingPreferences::default();
        assert_eq!(prefs.default_audio_source, Some(AudioCaptureMode::Mixed));
        assert_eq!(prefs.noise_suppression, Some(true));
        assert_eq!(prefs.echo_cancellation, Some(true));
        assert_eq!(prefs.auto_gain_control, Some(true));
        #[cfg(target_os = "macos")]
        assert_eq!(prefs.system_audio_backend, Some("coreaudio".to_string()));

        prefs.default_audio_source = Some(AudioCaptureMode::Mic);
        prefs.noise_suppression = Some(false);
        #[cfg(target_os = "macos")]
        {
            prefs.system_audio_backend = Some("screencapturekit".to_string());
        }
        let prefs_json = serde_json::to_string(&prefs).unwrap();
        assert!(prefs_json.contains("\"default_audio_source\":\"mic\""));
        assert!(prefs_json.contains("\"noise_suppression\":false"));
        #[cfg(target_os = "macos")]
        assert!(prefs_json.contains("\"system_audio_backend\":\"screencapturekit\""));

        let restored_prefs: RecordingPreferences = serde_json::from_str(&prefs_json).unwrap();
        assert_eq!(restored_prefs.default_audio_source, Some(AudioCaptureMode::Mic));
        assert_eq!(restored_prefs.noise_suppression, Some(false));
        #[cfg(target_os = "macos")]
        assert_eq!(restored_prefs.system_audio_backend, Some("screencapturekit".to_string()));
    }

    #[test]
    fn test_audio_backend_status_serialization() {
        let status = AudioBackendStatus {
            id: "screencapturekit".to_string(),
            name: "ScreenCaptureKit".to_string(),
            description: "High-level capture API".to_string(),
            available: true,
            permission_granted: true,
            status_message: "Available".to_string(),
            is_active: false,
        };

        let json = serde_json::to_string(&status).unwrap();
        assert!(json.contains("\"id\":\"screencapturekit\""));
        assert!(json.contains("\"available\":true"));

        let parsed: AudioBackendStatus = serde_json::from_str(&json).unwrap();
        assert_eq!(parsed.id, "screencapturekit");
        assert_eq!(parsed.available, true);
        assert_eq!(parsed.permission_granted, true);
    }
}
