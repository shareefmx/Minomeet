// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use anyhow::Result;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU8, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;
use tokio::sync::mpsc;

use super::buffer_pool::AudioBufferPool;
use super::devices::AudioDevice;
use super::recording_preferences::AudioCaptureMode;

/// Device type for audio chunks
#[derive(Debug, Clone, PartialEq)]
pub enum DeviceType {
    Microphone,
    System,
}

/// Audio chunk with metadata for processing
#[derive(Debug, Clone)]
pub struct AudioChunk {
    pub data: Vec<f32>,
    pub sample_rate: u32,
    pub timestamp: f64,
    pub chunk_id: u64,
    pub device_type: DeviceType,
}

/// Processed audio chunk (post-VAD) for recording
#[derive(Debug, Clone)]
pub struct ProcessedAudioChunk {
    pub data: Vec<f32>,
    pub sample_rate: u32,
    pub timestamp: f64,
    pub device_type: DeviceType,
}

/// Comprehensive error types for audio system
#[derive(Debug, Clone)]
pub enum AudioError {
    DeviceDisconnected,
    StreamFailed,
    #[cfg(target_os = "linux")]
    LinuxCapture(String),
    ProcessingFailed,
    TranscriptionFailed,
    ChannelClosed,
    InitializationFailed,
    ConfigurationError,
    PermissionDenied,
    BufferOverflow,
    SampleRateUnsupported,
}

impl AudioError {
    /// Check if error is recoverable (can attempt reconnection)
    pub fn is_recoverable(&self) -> bool {
        match self {
            // Device disconnect is now recoverable - we can attempt reconnection
            AudioError::DeviceDisconnected => true,
            AudioError::StreamFailed => true,
            #[cfg(target_os = "linux")]
            AudioError::LinuxCapture(_) => true,
            AudioError::ProcessingFailed => true,
            AudioError::TranscriptionFailed => true,
            AudioError::ChannelClosed => false,
            AudioError::InitializationFailed => false,
            AudioError::ConfigurationError => false,
            AudioError::PermissionDenied => false,
            AudioError::BufferOverflow => true,
            AudioError::SampleRateUnsupported => false,
        }
    }

    /// Get user-friendly error message
    pub fn user_message(&self) -> &str {
        match self {
            AudioError::DeviceDisconnected => "Audio device was disconnected",
            AudioError::StreamFailed => "Audio stream encountered an error",
            #[cfg(target_os = "linux")]
            AudioError::LinuxCapture(message) => message,
            AudioError::ProcessingFailed => "Audio processing failed",
            AudioError::TranscriptionFailed => "Speech transcription failed",
            AudioError::ChannelClosed => "Audio channel was closed unexpectedly",
            AudioError::InitializationFailed => "Failed to initialize audio system",
            AudioError::ConfigurationError => "Audio configuration error",
            AudioError::PermissionDenied => "Microphone permission denied",
            AudioError::BufferOverflow => "Audio buffer overflow",
            AudioError::SampleRateUnsupported => "Audio sample rate not supported",
        }
    }
}

/// Recording statistics
#[derive(Debug, Default)]
pub struct RecordingStats {
    pub chunks_processed: u64,
    pub total_duration: f64,
    pub last_activity: Option<Instant>,
}

/// Unified state management for audio recording
pub struct RecordingState {
    #[cfg(target_os = "linux")]
    pub(crate) capture_cancel: Mutex<Arc<AtomicBool>>,
    // Core recording state
    is_recording: AtomicBool,
    is_paused: AtomicBool,

    // Audio devices
    microphone_device: Mutex<Option<Arc<AudioDevice>>>,
    system_device: Mutex<Option<Arc<AudioDevice>>>,
    capture_mode: AtomicU8, // 0 = Mixed, 1 = Mic, 2 = System

    // Acoustic filter toggles (Microphone processing)
    noise_suppression: AtomicBool,
    echo_cancellation: AtomicBool,
    auto_gain_control: AtomicBool,
    active_backend: std::sync::RwLock<String>,
    aec_reference_samples: Mutex<Vec<f32>>,

    // Audio pipeline
    audio_sender: Mutex<Option<mpsc::UnboundedSender<AudioChunk>>>,

    // Memory optimization
    buffer_pool: AudioBufferPool,

    // Error handling
    error_count: AtomicU32,
    recoverable_error_count: AtomicU32,
    last_error: Mutex<Option<AudioError>>,
    error_callback: Mutex<Option<Box<dyn Fn(&AudioError) + Send + Sync>>>,

    // Statistics
    stats: Mutex<RecordingStats>,

    // Recording start time for accurate timestamps
    recording_start: Mutex<Option<Instant>>,
    // Pause time tracking
    pause_start: Mutex<Option<Instant>>,
    total_pause_duration: Mutex<std::time::Duration>,
}

impl RecordingState {
    pub fn new() -> Arc<Self> {
        Arc::new(Self {
            #[cfg(target_os = "linux")]
            capture_cancel: Mutex::new(Arc::new(AtomicBool::new(false))),
            is_recording: AtomicBool::new(false),
            is_paused: AtomicBool::new(false),
            microphone_device: Mutex::new(None),
            system_device: Mutex::new(None),
            capture_mode: AtomicU8::new(0),
            noise_suppression: AtomicBool::new(true),
            echo_cancellation: AtomicBool::new(true),
            auto_gain_control: AtomicBool::new(true),
            active_backend: std::sync::RwLock::new("coreaudio".to_string()),
            aec_reference_samples: Mutex::new(Vec::with_capacity(48000)),
            audio_sender: Mutex::new(None),
            buffer_pool: AudioBufferPool::new(16, 48000), // Pool of 16 buffers with 48kHz samples capacity
            error_count: AtomicU32::new(0),
            recoverable_error_count: AtomicU32::new(0),
            last_error: Mutex::new(None),
            error_callback: Mutex::new(None),
            stats: Mutex::new(RecordingStats::default()),
            recording_start: Mutex::new(None),
            pause_start: Mutex::new(None),
            total_pause_duration: Mutex::new(std::time::Duration::ZERO),
        })
    }

    // Recording control
    pub fn start_recording(&self) -> Result<()> {
        self.is_recording.store(true, Ordering::SeqCst);
        *self.recording_start.lock().unwrap() = Some(Instant::now());
        self.error_count.store(0, Ordering::SeqCst);
        self.recoverable_error_count.store(0, Ordering::SeqCst);
        *self.last_error.lock().unwrap() = None;
        Ok(())
    }

    pub fn stop_recording(&self) {
        self.is_recording.store(false, Ordering::SeqCst);
        self.is_paused.store(false, Ordering::SeqCst);
        // Clear pause tracking when stopping
        *self.pause_start.lock().unwrap() = None;
        // CRITICAL: Clear audio sender to close the pipeline channel
        // This ensures the pipeline loop exits properly after processing all chunks
        *self.audio_sender.lock().unwrap() = None;
        // CRITICAL: Clear device references to release microphone/speaker
        // Without this, Arc<AudioDevice> references persist and keep the mic active
        *self.microphone_device.lock().unwrap() = None;
        *self.system_device.lock().unwrap() = None;
        log::info!("Recording stopped, device references cleared");
    }

    pub fn pause_recording(&self) -> Result<()> {
        if !self.is_recording() {
            return Err(anyhow::anyhow!("Cannot pause when not recording"));
        }
        if self.is_paused() {
            return Err(anyhow::anyhow!("Recording is already paused"));
        }

        self.is_paused.store(true, Ordering::SeqCst);
        *self.pause_start.lock().unwrap() = Some(Instant::now());
        log::info!("Recording paused");
        Ok(())
    }

    pub fn resume_recording(&self) -> Result<()> {
        if !self.is_recording() {
            return Err(anyhow::anyhow!("Cannot resume when not recording"));
        }
        if !self.is_paused() {
            return Err(anyhow::anyhow!("Recording is not paused"));
        }

        // Calculate pause duration and add to total
        if let Some(pause_start) = self.pause_start.lock().unwrap().take() {
            let pause_duration = pause_start.elapsed();
            *self.total_pause_duration.lock().unwrap() += pause_duration;
            log::info!(
                "Recording resumed after pause of {:.2}s",
                pause_duration.as_secs_f64()
            );
        }

        self.is_paused.store(false, Ordering::SeqCst);
        Ok(())
    }

    pub fn is_recording(&self) -> bool {
        self.is_recording.load(Ordering::SeqCst)
    }

    pub fn is_paused(&self) -> bool {
        self.is_paused.load(Ordering::SeqCst)
    }

    pub fn is_active(&self) -> bool {
        self.is_recording() && !self.is_paused()
    }

    // Device management
    pub fn set_microphone_device(&self, device: Arc<AudioDevice>) {
        *self.microphone_device.lock().unwrap() = Some(device);
    }

    pub fn set_system_device(&self, device: Arc<AudioDevice>) {
        *self.system_device.lock().unwrap() = Some(device);
    }

    pub fn get_microphone_device(&self) -> Option<Arc<AudioDevice>> {
        self.microphone_device.lock().unwrap().clone()
    }

    pub fn get_system_device(&self) -> Option<Arc<AudioDevice>> {
        self.system_device.lock().unwrap().clone()
    }

    pub fn clear_microphone_device(&self) {
        *self.microphone_device.lock().unwrap() = None;
    }

    pub fn clear_system_device(&self) {
        *self.system_device.lock().unwrap() = None;
    }

    pub fn get_capture_mode(&self) -> AudioCaptureMode {
        match self.capture_mode.load(Ordering::Acquire) {
            1 => AudioCaptureMode::Mic,
            2 => AudioCaptureMode::System,
            _ => AudioCaptureMode::Mixed,
        }
    }

    pub fn set_capture_mode(&self, mode: AudioCaptureMode) {
        let val = match mode {
            AudioCaptureMode::Mixed => 0,
            AudioCaptureMode::Mic => 1,
            AudioCaptureMode::System => 2,
        };
        self.capture_mode.store(val, Ordering::Release);
    }

    pub fn get_noise_suppression(&self) -> bool {
        self.noise_suppression.load(Ordering::Acquire)
    }

    pub fn set_noise_suppression(&self, enabled: bool) {
        self.noise_suppression.store(enabled, Ordering::Release);
    }

    pub fn get_echo_cancellation(&self) -> bool {
        self.echo_cancellation.load(Ordering::Acquire)
    }

    pub fn set_echo_cancellation(&self, enabled: bool) {
        self.echo_cancellation.store(enabled, Ordering::Release);
    }

    pub fn get_auto_gain_control(&self) -> bool {
        self.auto_gain_control.load(Ordering::Acquire)
    }

    pub fn set_auto_gain_control(&self, enabled: bool) {
        self.auto_gain_control.store(enabled, Ordering::Release);
    }

    pub fn get_active_backend(&self) -> String {
        self.active_backend.read().unwrap().clone()
    }

    pub fn set_active_backend(&self, backend: String) {
        *self.active_backend.write().unwrap() = backend;
    }

    pub fn feed_aec_reference(&self, samples: &[f32]) {
        if let Ok(mut buf) = self.aec_reference_samples.lock() {
            buf.extend_from_slice(samples);
            if buf.len() > 48000 {
                let excess = buf.len() - 48000;
                buf.drain(0..excess);
            }
        }
    }

    pub fn drain_aec_reference(&self, count: usize) -> Vec<f32> {
        if let Ok(mut buf) = self.aec_reference_samples.lock() {
            if buf.len() >= count {
                buf.drain(0..count).collect()
            } else {
                let mut res = buf.drain(..).collect::<Vec<f32>>();
                res.resize(count, 0.0);
                res
            }
        } else {
            vec![0.0; count]
        }
    }

    // Audio pipeline management
    pub fn set_audio_sender(&self, sender: mpsc::UnboundedSender<AudioChunk>) {
        *self.audio_sender.lock().unwrap() = Some(sender);
    }

    pub fn send_audio_chunk(&self, chunk: AudioChunk) -> Result<()> {
        // Don't send audio chunks when paused
        if self.is_paused() {
            return Ok(()); // Silently discard chunks while paused
        }

        if let Some(sender) = self.audio_sender.lock().unwrap().as_ref() {
            sender
                .send(chunk)
                .map_err(|_| anyhow::anyhow!("Failed to send audio chunk"))?;

            // Update statistics
            let mut stats = self.stats.lock().unwrap();
            stats.chunks_processed += 1;
            stats.last_activity = Some(Instant::now());
            Ok(())
        } else {
            // Return an error when no sender is available (pipeline not ready)
            Err(anyhow::anyhow!(
                "Audio pipeline not ready - no sender available"
            ))
        }
    }

    // Error handling
    pub fn set_error_callback<F>(&self, callback: F)
    where
        F: Fn(&AudioError) + Send + Sync + 'static,
    {
        *self.error_callback.lock().unwrap() = Some(Box::new(callback));
    }

    pub fn report_error(&self, error: AudioError) {
        #[cfg(target_os = "linux")]
        let supervisor_managed = matches!(&error, AudioError::LinuxCapture(_));
        #[cfg(not(target_os = "linux"))]
        let supervisor_managed = false;

        let count = if supervisor_managed {
            // Native recovery and total-loss shutdown belong to the Linux supervisor.
            log::warn!("Supervisor-managed audio error: {:?}", error);
            0
        } else {
            let count = self.error_count.fetch_add(1, Ordering::SeqCst) + 1;

            // Track recoverable vs non-recoverable errors separately
            if error.is_recoverable() {
                let recoverable_count =
                    self.recoverable_error_count.fetch_add(1, Ordering::SeqCst) + 1;
                log::warn!(
                    "Recoverable audio error ({}): {:?}",
                    recoverable_count,
                    error
                );

                // Allow more recoverable errors before stopping
                if recoverable_count >= 10 {
                    log::error!(
                        "Too many recoverable errors ({}), stopping recording",
                        recoverable_count
                    );
                    self.stop_recording();
                }
            } else {
                log::error!("Non-recoverable audio error: {:?}", error);
                // Stop immediately for non-recoverable errors
                self.stop_recording();
            }
            count
        };

        *self.last_error.lock().unwrap() = Some(error.clone());

        // Call error callback if set
        if let Some(callback) = self.error_callback.lock().unwrap().as_ref() {
            callback(&error);
        }

        // Fallback: stop recording after too many total errors
        if count >= 15 {
            log::error!(
                "Too many total audio errors ({}), stopping recording",
                count
            );
            self.stop_recording();
        }
    }

    pub fn get_error_count(&self) -> u32 {
        self.error_count.load(Ordering::SeqCst)
    }

    pub fn get_recoverable_error_count(&self) -> u32 {
        self.recoverable_error_count.load(Ordering::SeqCst)
    }

    pub fn get_last_error(&self) -> Option<AudioError> {
        self.last_error.lock().unwrap().clone()
    }

    pub fn has_fatal_error(&self) -> bool {
        if let Some(error) = &*self.last_error.lock().unwrap() {
            !error.is_recoverable() && self.error_count.load(Ordering::SeqCst) > 0
        } else {
            false
        }
    }

    // Statistics
    pub fn get_stats(&self) -> RecordingStats {
        self.stats.lock().unwrap().clone()
    }

    pub fn get_recording_duration(&self) -> Option<f64> {
        self.recording_start
            .lock()
            .unwrap()
            .map(|start| start.elapsed().as_secs_f64())
    }

    pub fn get_active_recording_duration(&self) -> Option<f64> {
        self.recording_start.lock().unwrap().map(|start| {
            let total_duration = start.elapsed().as_secs_f64();
            let pause_duration = self.get_total_pause_duration();
            let current_pause = if self.is_paused() {
                self.pause_start
                    .lock()
                    .unwrap()
                    .map(|p| p.elapsed().as_secs_f64())
                    .unwrap_or(0.0)
            } else {
                0.0
            };
            total_duration - pause_duration - current_pause
        })
    }

    pub fn get_total_pause_duration(&self) -> f64 {
        self.total_pause_duration.lock().unwrap().as_secs_f64()
    }

    pub fn get_current_pause_duration(&self) -> Option<f64> {
        if self.is_paused() {
            self.pause_start
                .lock()
                .unwrap()
                .map(|start| start.elapsed().as_secs_f64())
        } else {
            None
        }
    }

    // Memory management
    pub fn get_buffer_pool(&self) -> AudioBufferPool {
        self.buffer_pool.clone()
    }

    // Cleanup
    pub fn cleanup(&self) {
        self.stop_recording();
        *self.microphone_device.lock().unwrap() = None;
        *self.system_device.lock().unwrap() = None;
        *self.audio_sender.lock().unwrap() = None;
        *self.last_error.lock().unwrap() = None;
        *self.error_callback.lock().unwrap() = None;
        *self.stats.lock().unwrap() = RecordingStats::default();
        *self.recording_start.lock().unwrap() = None;
        *self.pause_start.lock().unwrap() = None;
        *self.total_pause_duration.lock().unwrap() = std::time::Duration::ZERO;
        self.error_count.store(0, Ordering::SeqCst);
        self.recoverable_error_count.store(0, Ordering::SeqCst);

        // Clear buffer pool to free memory
        self.buffer_pool.clear();
    }
}

impl Default for RecordingState {
    fn default() -> Self {
        Self {
            #[cfg(target_os = "linux")]
            capture_cancel: Mutex::new(Arc::new(AtomicBool::new(false))),
            is_recording: AtomicBool::new(false),
            is_paused: AtomicBool::new(false),
            microphone_device: Mutex::new(None),
            system_device: Mutex::new(None),
            capture_mode: AtomicU8::new(0),
            noise_suppression: AtomicBool::new(true),
            echo_cancellation: AtomicBool::new(true),
            auto_gain_control: AtomicBool::new(true),
            active_backend: std::sync::RwLock::new("coreaudio".to_string()),
            aec_reference_samples: Mutex::new(Vec::with_capacity(48000)),
            audio_sender: Mutex::new(None),
            buffer_pool: AudioBufferPool::new(16, 48000), // Pool of 16 buffers with 48kHz samples capacity
            error_count: AtomicU32::new(0),
            recoverable_error_count: AtomicU32::new(0),
            last_error: Mutex::new(None),
            error_callback: Mutex::new(None),
            stats: Mutex::new(RecordingStats::default()),
            recording_start: Mutex::new(None),
            pause_start: Mutex::new(None),
            total_pause_duration: Mutex::new(std::time::Duration::ZERO),
        }
    }
}

#[cfg(test)]
mod state_contract_tests {
    use super::*;
    use std::sync::atomic::AtomicUsize;

    fn audio_chunk(chunk_id: u64) -> AudioChunk {
        AudioChunk {
            data: vec![0.25, -0.25],
            sample_rate: 48_000,
            timestamp: 1.0,
            chunk_id,
            device_type: DeviceType::Microphone,
        }
    }

    #[test]
    fn default_state_exposes_safe_recording_and_capture_defaults() {
        let state = RecordingState::default();

        assert!(!state.is_recording());
        assert!(!state.is_paused());
        assert!(!state.is_active());
        assert_eq!(state.get_capture_mode(), AudioCaptureMode::Mixed);
        assert!(state.get_noise_suppression());
        assert!(state.get_echo_cancellation());
        assert!(state.get_auto_gain_control());
        assert_eq!(state.get_active_backend(), "coreaudio");
        assert_eq!(state.get_error_count(), 0);
        assert_eq!(state.get_recoverable_error_count(), 0);
        assert!(state.get_last_error().is_none());
        assert!(!state.has_fatal_error());
        assert!(state.get_recording_duration().is_none());
        assert!(state.get_active_recording_duration().is_none());
        assert_eq!(state.get_total_pause_duration(), 0.0);
        assert!(state.get_current_pause_duration().is_none());
        assert_eq!(state.get_stats().chunks_processed, 0);
    }

    #[test]
    fn recording_pause_resume_and_stop_enforce_valid_transitions() {
        let state = RecordingState::new();

        assert!(state.pause_recording().is_err());
        assert!(state.resume_recording().is_err());
        state.start_recording().unwrap();
        assert!(state.is_recording());
        assert!(state.is_active());
        assert!(state.get_recording_duration().is_some());
        assert!(state.get_active_recording_duration().is_some());
        assert!(state.pause_recording().is_ok());
        assert!(state.is_paused());
        assert!(!state.is_active());
        assert!(state.get_current_pause_duration().is_some());
        assert!(state.pause_recording().is_err());

        state.resume_recording().unwrap();
        assert!(!state.is_paused());
        assert!(state.is_active());
        assert!(state.get_current_pause_duration().is_none());
        assert!(state.get_total_pause_duration() >= 0.0);
        assert!(state.resume_recording().is_err());

        state.pause_recording().unwrap();
        state.stop_recording();
        assert!(!state.is_recording());
        assert!(!state.is_paused());
        assert!(!state.is_active());
        assert!(state.get_current_pause_duration().is_none());
    }

    #[test]
    fn capture_and_filter_settings_round_trip_all_supported_values() {
        let state = RecordingState::new();
        for mode in [
            AudioCaptureMode::Mixed,
            AudioCaptureMode::Mic,
            AudioCaptureMode::System,
        ] {
            state.set_capture_mode(mode);
            assert_eq!(state.get_capture_mode(), mode);
        }

        state.set_noise_suppression(false);
        state.set_echo_cancellation(false);
        state.set_auto_gain_control(false);
        state.set_active_backend("portable-test-backend".to_owned());

        assert!(!state.get_noise_suppression());
        assert!(!state.get_echo_cancellation());
        assert!(!state.get_auto_gain_control());
        assert_eq!(state.get_active_backend(), "portable-test-backend");
    }

    #[test]
    fn chunk_sending_updates_statistics_and_respects_pause_and_closed_channels() {
        let state = RecordingState::new();
        assert!(state.send_audio_chunk(audio_chunk(1)).is_err());

        let (sender, mut receiver) = mpsc::unbounded_channel();
        state.set_audio_sender(sender);
        state.start_recording().unwrap();
        state.send_audio_chunk(audio_chunk(2)).unwrap();
        let received = receiver.try_recv().unwrap();
        assert_eq!(received.chunk_id, 2);
        assert_eq!(received.data, vec![0.25, -0.25]);
        let stats = state.get_stats();
        assert_eq!(stats.chunks_processed, 1);
        assert!(stats.last_activity.is_some());

        state.pause_recording().unwrap();
        state.send_audio_chunk(audio_chunk(3)).unwrap();
        assert!(matches!(
            receiver.try_recv(),
            Err(mpsc::error::TryRecvError::Empty)
        ));
        state.resume_recording().unwrap();
        drop(receiver);
        assert!(state.send_audio_chunk(audio_chunk(4)).is_err());

        state.stop_recording();
        assert!(state.send_audio_chunk(audio_chunk(5)).is_err());
    }

    #[test]
    fn error_callback_counts_errors_and_fatal_errors_stop_recording() {
        let state = RecordingState::new();
        let callback_count = Arc::new(AtomicUsize::new(0));
        let callback_count_ref = callback_count.clone();
        state.set_error_callback(move |_| {
            callback_count_ref.fetch_add(1, Ordering::SeqCst);
        });
        state.start_recording().unwrap();

        state.report_error(AudioError::ProcessingFailed);
        assert!(state.is_active());
        assert_eq!(state.get_error_count(), 1);
        assert_eq!(state.get_recoverable_error_count(), 1);
        assert!(!state.has_fatal_error());

        state.report_error(AudioError::PermissionDenied);
        assert!(!state.is_recording());
        assert!(state.has_fatal_error());
        assert_eq!(state.get_error_count(), 2);
        assert_eq!(state.get_recoverable_error_count(), 1);
        assert_eq!(callback_count.load(Ordering::SeqCst), 2);
        assert!(matches!(
            state.get_last_error(),
            Some(AudioError::PermissionDenied)
        ));
    }

    #[test]
    fn restart_clears_prior_error_state_and_cleanup_resets_statistics() {
        let state = RecordingState::new();
        let (sender, _receiver) = mpsc::unbounded_channel();
        state.set_audio_sender(sender);
        state.start_recording().unwrap();
        state.send_audio_chunk(audio_chunk(1)).unwrap();
        state.report_error(AudioError::ProcessingFailed);
        assert_eq!(state.get_error_count(), 1);
        state.start_recording().unwrap();
        assert_eq!(state.get_error_count(), 0);
        assert_eq!(state.get_recoverable_error_count(), 0);
        assert!(state.get_last_error().is_none());

        state.cleanup();
        assert!(!state.is_recording());
        assert_eq!(state.get_error_count(), 0);
        assert_eq!(state.get_recoverable_error_count(), 0);
        assert!(state.get_last_error().is_none());
        assert_eq!(state.get_stats().chunks_processed, 0);
        assert!(state.get_recording_duration().is_none());
        assert!(state.get_current_pause_duration().is_none());
        assert!(state.send_audio_chunk(audio_chunk(2)).is_err());
    }

    #[test]
    fn aec_reference_buffer_keeps_latest_samples_and_zero_pads_short_drains() {
        let state = RecordingState::new();
        state.feed_aec_reference(&[1.0, 2.0, 3.0]);
        assert_eq!(state.drain_aec_reference(2), vec![1.0, 2.0]);
        assert_eq!(state.drain_aec_reference(3), vec![3.0, 0.0, 0.0]);

        let samples: Vec<f32> = (0..48_001).map(|sample| sample as f32).collect();
        state.feed_aec_reference(&samples);
        let retained = state.drain_aec_reference(48_000);
        assert_eq!(retained.len(), 48_000);
        assert_eq!(retained.first(), Some(&1.0));
        assert_eq!(retained.last(), Some(&48_000.0));
    }

    #[test]
    fn audio_error_messages_and_recoverability_match_each_error_class() {
        let cases = [
            (
                AudioError::DeviceDisconnected,
                true,
                "Audio device was disconnected",
            ),
            (
                AudioError::StreamFailed,
                true,
                "Audio stream encountered an error",
            ),
            (
                AudioError::ProcessingFailed,
                true,
                "Audio processing failed",
            ),
            (
                AudioError::TranscriptionFailed,
                true,
                "Speech transcription failed",
            ),
            (
                AudioError::ChannelClosed,
                false,
                "Audio channel was closed unexpectedly",
            ),
            (
                AudioError::InitializationFailed,
                false,
                "Failed to initialize audio system",
            ),
            (
                AudioError::ConfigurationError,
                false,
                "Audio configuration error",
            ),
            (
                AudioError::PermissionDenied,
                false,
                "Microphone permission denied",
            ),
            (AudioError::BufferOverflow, true, "Audio buffer overflow"),
            (
                AudioError::SampleRateUnsupported,
                false,
                "Audio sample rate not supported",
            ),
        ];
        for (error, recoverable, message) in cases {
            assert_eq!(error.is_recoverable(), recoverable);
            assert_eq!(error.user_message(), message);
        }
        #[cfg(target_os = "linux")]
        {
            let error = AudioError::LinuxCapture("Native capture failed".to_owned());
            assert!(error.is_recoverable());
            assert_eq!(error.user_message(), "Native capture failed");
        }
    }
}

// Thread-safe cloning for RecordingStats
impl Clone for RecordingStats {
    fn clone(&self) -> Self {
        Self {
            chunks_processed: self.chunks_processed,
            total_duration: self.total_duration,
            last_activity: self.last_activity,
        }
    }
}

#[cfg(all(test, target_os = "linux"))]
mod linux_capture_error_tests {
    use super::*;

    fn audio_chunk() -> AudioChunk {
        AudioChunk {
            data: vec![0.25, -0.25],
            sample_rate: 48_000,
            timestamp: 1.0,
            chunk_id: 1,
            device_type: DeviceType::Microphone,
        }
    }

    #[test]
    fn native_errors_preserve_recording_audio_and_diagnostics() {
        let state = RecordingState::new();
        let (sender, mut receiver) = mpsc::unbounded_channel();
        state.set_audio_sender(sender);
        state.start_recording().unwrap();
        let callbacks = Arc::new(AtomicU32::new(0));
        let callback_count = callbacks.clone();
        state.set_error_callback(move |error| {
            assert!(matches!(error, AudioError::LinuxCapture(_)));
            callback_count.fetch_add(1, Ordering::SeqCst);
        });

        for index in 0..20 {
            let message = format!("Native capture failed {index}");
            state.report_error(AudioError::LinuxCapture(message.clone()));

            assert!(state.is_active());
            assert_eq!(state.get_error_count(), 0);
            assert_eq!(state.get_recoverable_error_count(), 0);
            assert!(!state.has_fatal_error());
            assert!(matches!(
                state.get_last_error(),
                Some(AudioError::LinuxCapture(actual)) if actual == message
            ));
            assert_eq!(callbacks.load(Ordering::SeqCst), index + 1);
            state.send_audio_chunk(audio_chunk()).unwrap();
            assert_eq!(receiver.try_recv().unwrap().data, vec![0.25, -0.25]);
        }
    }

    #[test]
    fn native_errors_do_not_consume_or_reset_ordinary_error_budget() {
        let state = RecordingState::new();
        let (sender, mut receiver) = mpsc::unbounded_channel();
        state.set_audio_sender(sender);
        state.start_recording().unwrap();
        let callbacks = Arc::new(AtomicU32::new(0));
        let callback_count = callbacks.clone();
        state.set_error_callback(move |_| {
            callback_count.fetch_add(1, Ordering::SeqCst);
        });

        for count in 1..=9 {
            state.report_error(AudioError::ProcessingFailed);
            state.report_error(AudioError::LinuxCapture("Native capture failed".to_owned()));

            assert!(state.is_active());
            assert_eq!(state.get_error_count(), count);
            assert_eq!(state.get_recoverable_error_count(), count);
            assert_eq!(callbacks.load(Ordering::SeqCst), count * 2);
            assert!(matches!(
                state.get_last_error(),
                Some(AudioError::LinuxCapture(_))
            ));
            state.send_audio_chunk(audio_chunk()).unwrap();
            assert_eq!(receiver.try_recv().unwrap().data, vec![0.25, -0.25]);
        }

        state.report_error(AudioError::ProcessingFailed);

        assert!(!state.is_recording());
        assert_eq!(state.get_error_count(), 10);
        assert_eq!(state.get_recoverable_error_count(), 10);
        assert_eq!(callbacks.load(Ordering::SeqCst), 19);
        assert!(matches!(
            state.get_last_error(),
            Some(AudioError::ProcessingFailed)
        ));
        assert!(state.send_audio_chunk(audio_chunk()).is_err());
        assert!(matches!(
            receiver.try_recv(),
            Err(mpsc::error::TryRecvError::Disconnected)
        ));
    }

    #[test]
    fn test_filter_states_and_aec_reference_buffer() {
        let state = RecordingState::new();

        // Check filter defaults
        assert!(state.get_noise_suppression());
        assert!(state.get_echo_cancellation());
        assert!(state.get_auto_gain_control());

        // Test mutating filter states
        state.set_noise_suppression(false);
        assert!(!state.get_noise_suppression());

        state.set_echo_cancellation(false);
        assert!(!state.get_echo_cancellation());

        state.set_auto_gain_control(false);
        assert!(!state.get_auto_gain_control());

        state.set_noise_suppression(true);
        assert!(state.get_noise_suppression());

        // Test active backend
        assert_eq!(state.get_active_backend(), "coreaudio");
        state.set_active_backend("screencapturekit".to_string());
        assert_eq!(state.get_active_backend(), "screencapturekit");

        // Test AEC reference feeding and draining
        let ref_samples = vec![0.1f32, 0.2, 0.3, 0.4, 0.5];
        state.feed_aec_reference(&ref_samples);

        let drained = state.drain_aec_reference(3);
        assert_eq!(drained, vec![0.1f32, 0.2, 0.3]);

        let remaining = state.drain_aec_reference(5);
        assert_eq!(remaining, vec![0.4f32, 0.5, 0.0, 0.0, 0.0]);

        let empty = state.drain_aec_reference(5);
        assert_eq!(empty, vec![0.0f32; 5]);
    }
}
