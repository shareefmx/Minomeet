// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use std::sync::{Arc, Mutex};
use tokio::sync::Mutex as AsyncMutex;
use anyhow::Result;
use log::{info, warn, error};
use tauri::{AppHandle, Runtime, Emitter};
use tokio::sync::mpsc;
use serde::{Serialize, Deserialize};
use std::path::{Path, PathBuf};

use super::recording_state::AudioChunk;
use super::audio_processing::create_meeting_folder;
use super::incremental_saver::IncrementalAudioSaver;

/// Structured transcript segment for JSON export
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TranscriptSegment {
    pub id: String,
    pub text: String,
    pub audio_start_time: f64, // Seconds from recording start
    pub audio_end_time: f64,   // Seconds from recording start
    pub duration: f64,          // Segment duration in seconds
    pub display_time: String,   // Formatted time for display like "[02:15]"
    pub confidence: f32,
    pub sequence_id: u64,
}

/// Meeting metadata structure
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MeetingMetadata {
    pub version: String,
    pub meeting_id: Option<String>,
    pub meeting_name: Option<String>,
    pub created_at: String,
    pub completed_at: Option<String>,
    pub duration_seconds: Option<f64>,
    pub devices: DeviceInfo,
    pub audio_file: String,
    pub transcript_file: String,
    pub sample_rate: u32,
    pub status: String,  // "recording", "completed", "error"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeviceInfo {
    pub microphone: Option<String>,
    pub system_audio: Option<String>,
}

/// New recording saver using incremental saving strategy
pub struct RecordingSaver {
    incremental_saver: Option<Arc<AsyncMutex<IncrementalAudioSaver>>>,
    meeting_folder: Option<PathBuf>,
    meeting_name: Option<String>,
    metadata: Option<MeetingMetadata>,
    transcript_segments: Arc<Mutex<Vec<TranscriptSegment>>>,
    is_saving: Arc<Mutex<bool>>,
}

/// Cloneable handle used by the transcription worker while the recording
/// manager is temporarily removed from global state during shutdown.
#[derive(Clone)]
pub struct TranscriptPersistenceHandle {
    transcript_segments: Arc<Mutex<Vec<TranscriptSegment>>>,
    meeting_folder: Option<PathBuf>,
}

impl TranscriptPersistenceHandle {
    pub fn add_transcript_segment(&self, segment: TranscriptSegment) {
        let mut changed = false;
        if let Ok(mut segments) = self.transcript_segments.lock() {
            if let Some(existing) = segments.iter_mut().find(|s| {
                s.id == segment.id || (segment.sequence_id > 0 && s.sequence_id == segment.sequence_id)
            }) {
                if existing.id == segment.id
                    && existing.sequence_id == segment.sequence_id
                    && existing.text == segment.text
                {
                    return;
                }
                *existing = segment.clone();
                info!(
                    "Updated transcript segment {} (seq: {}) - total segments: {}",
                    segment.id,
                    segment.sequence_id,
                    segments.len()
                );
            } else {
                segments.push(segment.clone());
                info!(
                    "Added new transcript segment {} (seq: {}) - total segments: {}",
                    segment.id,
                    segment.sequence_id,
                    segments.len()
                );
            }
            if segment.sequence_id > 0 {
                segments.sort_by(|a, b| {
                    if a.sequence_id == 0 || b.sequence_id == 0 {
                        std::cmp::Ordering::Equal
                    } else {
                        a.audio_start_time
                            .total_cmp(&b.audio_start_time)
                            .then_with(|| a.sequence_id.cmp(&b.sequence_id))
                    }
                });
            }
            changed = true;
        } else {
            error!("Failed to lock transcript segments for adding segment {}", segment.id);
        }

        if changed {
            if let Some(folder) = &self.meeting_folder {
                if let Err(error) = write_transcript_segments_json(folder, &self.transcript_segments) {
                    warn!("Failed to write incremental transcript update: {}", error);
                }
            }
        }
    }
}

fn write_transcript_segments_json(
    folder: &Path,
    transcript_segments: &Arc<Mutex<Vec<TranscriptSegment>>>,
) -> Result<()> {
    let segments = transcript_segments
        .lock()
        .map_err(|_| anyhow::anyhow!("Failed to lock transcript segments for writing"))?
        .clone();

    info!("Writing {} transcript segments to JSON", segments.len());
    let transcript_path = folder.join("transcripts.json");
    let temp_path = folder.join(".transcripts.json.tmp");
    let json = serde_json::json!({
        "version": "1.0",
        "segments": segments,
        "last_updated": chrono::Utc::now().to_rfc3339(),
        "total_segments": segments.len()
    });
    let json_string = serde_json::to_string_pretty(&json)
        .map_err(|error| anyhow::anyhow!("Transcript JSON serialization failed: {error}"))?;
    std::fs::write(&temp_path, &json_string)?;
    if !temp_path.exists() {
        return Err(anyhow::anyhow!("Transcript temp file verification failed"));
    }
    std::fs::rename(&temp_path, &transcript_path)?;
    info!("✅ Successfully wrote transcripts.json with {} segments", segments.len());
    Ok(())
}

impl RecordingSaver {
    pub fn new() -> Self {
        Self {
            incremental_saver: None,
            meeting_folder: None,
            meeting_name: None,
            metadata: None,
            transcript_segments: Arc::new(Mutex::new(Vec::new())),
            is_saving: Arc::new(Mutex::new(false)),
        }
    }

    /// Capture the session's shared transcript storage for work that may finish
    /// after the recording manager has been taken out of global state.
    pub fn transcript_persistence_handle(&self) -> TranscriptPersistenceHandle {
        TranscriptPersistenceHandle {
            transcript_segments: Arc::clone(&self.transcript_segments),
            meeting_folder: self.meeting_folder.clone(),
        }
    }

    /// Set the meeting name for this recording session
    pub fn set_meeting_name(&mut self, name: Option<String>) {
        self.meeting_name = name;
    }

    /// Set device information in metadata
    pub fn set_device_info(&mut self, mic_name: Option<String>, sys_name: Option<String>) {
        if let Some(ref mut metadata) = self.metadata {
            metadata.devices.microphone = mic_name;
            metadata.devices.system_audio = sys_name;

            // Write updated metadata to disk if folder exists
            if let Some(folder) = &self.meeting_folder {
                let metadata_clone = metadata.clone();
                if self.write_metadata(folder, &metadata_clone).is_err() {
                    warn!("Failed to update metadata with device info");
                }
            }
        }
    }

    /// Add or update a structured transcript segment (upserts based on id or non-zero sequence_id, ordered chronologically).
    /// Also saves incrementally to disk
    pub fn add_transcript_segment(&self, segment: TranscriptSegment) {
        self.transcript_persistence_handle().add_transcript_segment(segment);
    }

    /// Legacy method for backward compatibility - converts text to basic segment
    pub fn add_transcript_chunk(&self, text: String) {
        let segment = TranscriptSegment {
            id: format!("seg_{}", chrono::Utc::now().timestamp_millis()),
            text,
            audio_start_time: 0.0,
            audio_end_time: 0.0,
            duration: 0.0,
            display_time: "[00:00]".to_string(),
            confidence: 1.0,
            sequence_id: 0,
        };
        self.add_transcript_segment(segment);
    }

    /// Start accumulation with optional incremental saving
    ///
    /// # Arguments
    /// * `auto_save` - If true, creates checkpoints and enables saving. If false, audio chunks are discarded.
    pub fn start_accumulation(
        &mut self,
        auto_save: bool,
        mut receiver: mpsc::UnboundedReceiver<AudioChunk>,
    ) {
        if auto_save {
            info!("Initializing incremental audio saver for recording (auto-save ENABLED)");
        } else {
            info!("Starting recording without audio saving (auto-save DISABLED - transcripts only)");
        }

        // Initialize meeting folder and incremental saver ONLY if auto_save is enabled
        if auto_save {
            if let Some(name) = self.meeting_name.clone() {
                match self.initialize_meeting_folder(&name, true) {
                    Ok(()) => info!("Successfully initialized meeting folder with checkpoints"),
                    Err(_) => {
                        error!("Failed to initialize recording storage");
                        // Continue anyway - will use fallback flat structure
                    }
                }
            }
        } else {
            // When auto_save is false, still create meeting folder for transcripts/metadata
            // but skip .checkpoints directory
            if let Some(name) = self.meeting_name.clone() {
                match self.initialize_meeting_folder(&name, false) {
                    Ok(()) => info!("Successfully initialized meeting folder (transcripts only)"),
                    Err(_) => {
                        error!("Failed to initialize recording storage");
                    }
                }
            }
        }

        // Start accumulation task
        let is_saving_clone = self.is_saving.clone();
        let incremental_saver_arc = self.incremental_saver.clone();
        let save_audio = auto_save;

        tokio::spawn(async move {
            info!("Recording saver accumulation task started (save_audio: {})", save_audio);

            while let Some(chunk) = receiver.recv().await {
                // Check if we should continue
                let should_continue = if let Ok(is_saving) = is_saving_clone.lock() {
                    *is_saving
                } else {
                    false
                };

                if !should_continue {
                    break;
                }

                // Only process audio chunks if auto_save is enabled
                if save_audio {
                    // Add chunk to incremental saver
                    if let Some(saver_arc) = &incremental_saver_arc {
                        let mut saver_guard = saver_arc.lock().await;
                        if saver_guard.add_chunk(chunk).is_err() {
                            error!("Failed to add chunk to incremental saver");
                        }
                    } else {
                        error!("Incremental saver not available while accumulating");
                    }
                } else {
                    // auto_save is false: discard audio chunk (no-op)
                    // Transcription already happened in the pipeline before this point
                }
            }

            info!("Recording saver accumulation task ended");
        });

        // Set saving flag
        if let Ok(mut is_saving) = self.is_saving.lock() {
            *is_saving = true;
        }
    }

    /// Stop accumulation immediately
    pub fn stop_accumulation(&self) {
        if let Ok(mut is_saving) = self.is_saving.lock() {
            *is_saving = false;
        }
    }

    /// Initialize meeting folder structure and metadata
    ///
    /// # Arguments
    /// * `meeting_name` - Name of the meeting
    /// * `create_checkpoints` - Whether to create .checkpoints/ directory and IncrementalAudioSaver
    fn initialize_meeting_folder(&mut self, meeting_name: &str, create_checkpoints: bool) -> Result<()> {
        // Load preferences to get base recordings folder
        let base_folder = super::recording_preferences::get_default_recordings_folder();

        // Create meeting folder structure (with or without .checkpoints/ subdirectory)
        let meeting_folder = create_meeting_folder(&base_folder, meeting_name, create_checkpoints)?;

        // Only initialize incremental saver if checkpoints are needed (auto_save is true)
        if create_checkpoints {
            let incremental_saver = IncrementalAudioSaver::new(meeting_folder.clone(), 48000)?;
            self.incremental_saver = Some(Arc::new(AsyncMutex::new(incremental_saver)));
            info!("Incremental audio saver initialized");
        } else {
            info!("⚠️  Skipped incremental audio saver (auto-save disabled)");
        }

        // Create initial metadata
        let metadata = MeetingMetadata {
            version: "1.0".to_string(),
            meeting_id: None,  // Will be set by backend
            meeting_name: Some(meeting_name.to_string()),
            created_at: chrono::Utc::now().to_rfc3339(),
            completed_at: None,
            duration_seconds: None,
            devices: DeviceInfo {
                microphone: None,  // Could be enhanced to store actual device names
                system_audio: None,
            },
            audio_file: if create_checkpoints { "audio.mp4".to_string() } else { "".to_string() },
            transcript_file: "transcripts.json".to_string(),
            sample_rate: 48000,
            status: "recording".to_string(),
        };

        // Write initial metadata.json
        self.write_metadata(&meeting_folder, &metadata)?;

        self.meeting_folder = Some(meeting_folder);
        self.metadata = Some(metadata);

        Ok(())
    }

    /// Write metadata.json to disk (atomic write with temp file)
    fn write_metadata(&self, folder: &Path, metadata: &MeetingMetadata) -> Result<()> {
        let metadata_path = folder.join("metadata.json");
        let temp_path = folder.join(".metadata.json.tmp");

        let json_string = serde_json::to_string_pretty(metadata)?;
        std::fs::write(&temp_path, json_string)?;
        std::fs::rename(&temp_path, &metadata_path)?;  // Atomic

        Ok(())
    }

    /// Write transcripts.json to disk (atomic write with temp file and validation)
    fn write_transcripts_json(&self, folder: &Path) -> Result<()> {
        write_transcript_segments_json(folder, &self.transcript_segments)
    }

    // in frontend/src-tauri/src/audio/recording_saver.rs
    pub fn get_stats(&self) -> (usize, u32) {
        if let Some(ref saver) = self.incremental_saver {
            if let Ok(guard) = saver.try_lock() {
                (guard.get_checkpoint_count() as usize, 48000)
            } else {
                (0, 48000)
            }
        } else {
            (0, 48000)
        }
    }

    /// Stop and save using incremental saving approach
    ///
    /// # Arguments
    /// * `app` - Tauri app handle for emitting events
    /// * `recording_duration` - Actual recording duration in seconds (from RecordingState)
    pub async fn stop_and_save<R: Runtime>(
        &mut self,
        app: &AppHandle<R>,
        recording_duration: Option<f64>
    ) -> Result<Option<String>, String> {
        info!("Stopping recording saver");

        // Stop accumulation
        if let Ok(mut is_saving) = self.is_saving.lock() {
            *is_saving = false;
        }

        // Give time for final chunks
        tokio::time::sleep(tokio::time::Duration::from_millis(200)).await;

        // Check if incremental saver exists (indicates auto_save was enabled)
        let should_save_audio = self.incremental_saver.is_some();

        if !should_save_audio {
            info!("⚠️  No audio saver initialized (auto-save was disabled) - skipping audio finalization");
            info!("✅ Transcripts and metadata already saved incrementally");
            let folder_rel = self.meeting_folder.as_ref().and_then(|f| {
                f.file_name().map(|n| n.to_string_lossy().to_string())
            });
            let save_event = serde_json::json!({
                "audio_file": "",
                "transcript_file": self.meeting_folder.as_ref()
                    .map(|f| f.join("transcripts.json").to_string_lossy().to_string()),
                "meeting_name": self.meeting_name,
                "meeting_folder": folder_rel
            });
            let _ = app.emit("recording-saved", &save_event);
            return Ok(folder_rel);
        }

        // Finalize incremental saver (merge checkpoints into final audio.mp4)
        let final_audio_path = if let Some(saver_arc) = &self.incremental_saver {
            let mut saver = saver_arc.lock().await;
            match saver.finalize().await {
                Ok(path) => {
                    info!("Successfully finalized audio");
                    path
                }
                Err(e) => {
                    error!("Failed to finalize incremental saver");
                    return Err(format!("Failed to finalize audio: {}", e));
                }
            }
        } else {
            error!("No incremental saver initialized - cannot save recording");
            return Err("No incremental saver initialized".to_string());
        };

        // Save final transcripts.json with validation
        if let Some(folder) = &self.meeting_folder {
            if let Err(e) = self.write_transcripts_json(folder) {
                error!("Failed to write final transcripts");
                return Err(format!("Failed to save transcripts: {}", e));
            }

            // Verify transcripts were written correctly
            let transcript_path = folder.join("transcripts.json");
            if !transcript_path.exists() {
                error!("Transcript file was not created");
                return Err("Transcript file verification failed".to_string());
            }
            info!("Transcripts saved and verified");
        }

        // Update metadata to completed status with actual recording duration
        if let (Some(folder), Some(mut metadata)) = (&self.meeting_folder, self.metadata.clone()) {
            metadata.status = "completed".to_string();
            metadata.completed_at = Some(chrono::Utc::now().to_rfc3339());

            // Use actual recording duration from RecordingState (more accurate than transcript segments)
            // Falls back to last transcript segment if duration not provided
            metadata.duration_seconds = recording_duration.or_else(|| {
                if let Ok(segments) = self.transcript_segments.lock() {
                    segments.last().map(|seg| seg.audio_end_time)
                } else {
                    None
                }
            });

            if let Err(e) = self.write_metadata(folder, &metadata) {
                error!("Failed to update metadata to completed");
                return Err(format!("Failed to update metadata: {}", e));
            }

            info!("✅ Metadata updated with duration: {:?}s", metadata.duration_seconds);
        }

        // Emit save event with relative meeting folder name and audio/transcript metadata
        let folder_rel = self.meeting_folder.as_ref().and_then(|f| {
            f.file_name().map(|n| n.to_string_lossy().to_string())
        });
        let save_event = serde_json::json!({
            "audio_file": final_audio_path.to_string_lossy(),
            "transcript_file": self.meeting_folder.as_ref()
                .map(|f| f.join("transcripts.json").to_string_lossy().to_string()),
            "meeting_name": self.meeting_name,
            "meeting_folder": folder_rel
        });

        if let Err(e) = app.emit("recording-saved", &save_event) {
            warn!("Failed to emit recording-saved event: {}", e);
        }

        // Clean up transcript segments
        if let Ok(mut segments) = self.transcript_segments.lock() {
            segments.clear();
        }

        Ok(Some(final_audio_path.to_string_lossy().to_string()))
    }

    /// Get the meeting folder path (for passing to backend)
    pub fn get_meeting_folder(&self) -> Option<&PathBuf> {
        self.meeting_folder.as_ref()
    }

    /// Get accumulated transcript segments (for reload sync)
    pub fn get_transcript_segments(&self) -> Vec<TranscriptSegment> {
        if let Ok(segments) = self.transcript_segments.lock() {
            segments.clone()
        } else {
            Vec::new()
        }
    }

    /// Get meeting name (for reload sync)
    pub fn get_meeting_name(&self) -> Option<String> {
        self.meeting_name.clone()
    }
}

impl Default for RecordingSaver {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn metadata() -> MeetingMetadata {
        MeetingMetadata {
            version: "1.0".into(),
            meeting_id: Some("meeting-1".into()),
            meeting_name: Some("Coverage meeting".into()),
            created_at: "2026-12-09T00:00:00Z".into(),
            completed_at: None,
            duration_seconds: None,
            devices: DeviceInfo {
                microphone: None,
                system_audio: None,
            },
            audio_file: String::new(),
            transcript_file: "transcripts.json".into(),
            sample_rate: 48_000,
            status: "recording".into(),
        }
    }

    fn segment(id: &str, text: &str, sequence_id: u64) -> TranscriptSegment {
        TranscriptSegment {
            id: id.into(),
            text: text.into(),
            audio_start_time: 1.0,
            audio_end_time: 2.5,
            duration: 1.5,
            display_time: "[00:01]".into(),
            confidence: 0.95,
            sequence_id,
        }
    }

    #[test]
    fn transcript_persistence_handle_survives_manager_teardown() {
        let dir = tempfile::tempdir().unwrap();
        let mut saver = RecordingSaver::new();
        saver.meeting_folder = Some(dir.path().to_path_buf());
        let persistence = saver.transcript_persistence_handle();
        drop(saver);

        persistence.add_transcript_segment(segment("seg-final", "A complete sentence.", 4));
        persistence.add_transcript_segment(segment("seg-final", "A corrected sentence.", 4));

        let segments = persistence.transcript_segments.lock().unwrap();
        assert_eq!(segments.len(), 1);
        assert_eq!(segments[0].text, "A corrected sentence.");
        drop(segments);

        let json: serde_json::Value =
            serde_json::from_slice(&std::fs::read(dir.path().join("transcripts.json")).unwrap())
                .unwrap();
        assert_eq!(json["total_segments"], 1);
        assert_eq!(json["segments"][0]["text"], "A corrected sentence.");
        assert!(!dir.path().join(".transcripts.json.tmp").exists());
    }

    #[tokio::test]
    async fn transcript_segments_upsert_by_sequence_and_persist_atomic_json() {
        let dir = tempfile::tempdir().unwrap();
        let mut saver = RecordingSaver::new();
        saver.meeting_folder = Some(dir.path().to_path_buf());
        saver.set_meeting_name(Some("Coverage meeting".into()));
        saver.metadata = Some(metadata());

        saver.set_device_info(Some("USB mic".into()), Some("Loopback".into()));
        let written_metadata: MeetingMetadata =
            serde_json::from_slice(&std::fs::read(dir.path().join("metadata.json")).unwrap())
                .unwrap();
        assert_eq!(written_metadata.devices.microphone.as_deref(), Some("USB mic"));
        assert_eq!(written_metadata.devices.system_audio.as_deref(), Some("Loopback"));

        saver.add_transcript_segment(segment("segment-1", "draft", 7));
        saver.add_transcript_segment(segment("segment-2", "final", 7));
        saver.add_transcript_chunk("legacy text".into());
        let segments = saver.get_transcript_segments();
        assert_eq!(segments.len(), 2);
        assert_eq!(segments[0].id, "segment-2");
        assert_eq!(segments[0].text, "final");
        assert_eq!(segments[1].text, "legacy text");
        assert_eq!(saver.get_meeting_name().as_deref(), Some("Coverage meeting"));
        assert_eq!(saver.get_meeting_folder().map(PathBuf::as_path), Some(dir.path()));

        let json: serde_json::Value =
            serde_json::from_slice(&std::fs::read(dir.path().join("transcripts.json")).unwrap())
                .unwrap();
        assert_eq!(json["total_segments"], 2);
        assert_eq!(json["segments"][0]["text"], "final");
        assert!(!dir.path().join(".transcripts.json.tmp").exists());

        saver.set_meeting_name(None);
        let (sender, receiver) = mpsc::unbounded_channel();
        drop(sender);
        saver.start_accumulation(false, receiver);
        assert!(*saver.is_saving.lock().unwrap());
        saver.stop_accumulation();
        assert!(!*saver.is_saving.lock().unwrap());
    }

    #[tokio::test]
    async fn transcript_only_save_returns_meeting_folder_and_emits_completion() {
        let dir = tempfile::tempdir().unwrap();
        let mut saver = RecordingSaver::new();
        saver.meeting_folder = Some(dir.path().join("meeting-folder"));
        saver.meeting_name = Some("Coverage meeting".into());
        saver.metadata = Some(metadata());
        std::fs::create_dir_all(saver.meeting_folder.as_ref().unwrap()).unwrap();
        saver.add_transcript_segment(segment("segment-1", "saved", 1));
        assert_eq!(saver.get_stats(), (0, 48_000));

        let app = tauri::test::mock_app();
        let folder = saver.stop_and_save(app.handle(), Some(2.5)).await.unwrap();
        assert_eq!(folder.as_deref(), Some("meeting-folder"));
        assert_eq!(saver.get_transcript_segments().len(), 1);
        assert!(saver.get_meeting_folder().unwrap().ends_with("meeting-folder"));
    }
}
