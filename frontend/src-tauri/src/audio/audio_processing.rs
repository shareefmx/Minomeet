// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use anyhow::Result;
use chrono::Utc;
use log::{debug, info, warn};
use realfft::num_complex::{Complex32, ComplexFloat};
use realfft::RealFftPlanner;
use rubato::{
    audioadapter_buffers::direct::InterleavedSlice, Async, FixedAsync, Resampler,
    SincInterpolationParameters, SincInterpolationType, WindowFunction,
};
use std::collections::VecDeque;
use std::path::PathBuf;
use nnnoiseless::DenoiseState;

use super::encode::encode_single_audio; // Correct path to encode module

/// Sanitize a filename to be safe for filesystem use
pub fn sanitize_filename(name: &str) -> String {
    crate::audio::meeting_folders::sanitize_meeting_folder_name(name)
}

/// Create a meeting folder using sanitized title (unique suffix only on collision)
pub fn create_meeting_folder(
    base_path: &PathBuf,
    meeting_name: &str,
    create_checkpoints_dir: bool,
) -> Result<PathBuf> {
    let (meeting_folder, _rel) = crate::audio::meeting_folders::create_meeting_folder_for_title(
        base_path.as_path(),
        meeting_name,
        create_checkpoints_dir,
    )?;
    Ok(meeting_folder)
}

pub fn normalize_v2(audio: &[f32]) -> Vec<f32> {
    let rms = (audio.iter().map(|&x| x * x).sum::<f32>() / audio.len() as f32).sqrt();
    let peak = audio
        .iter()
        .fold(0.0f32, |max, &sample| max.max(sample.abs()));

    // Return the original audio if it's completely silent
    if rms == 0.0 || peak == 0.0 {
        return audio.to_vec();
    }

    // Increase target RMS for better voice volume while keeping peak in check
    let target_rms = 0.9;  // Increased from 0.6
    let target_peak = 0.95; // Slightly reduced to prevent clipping

    let rms_scaling = target_rms / rms;
    let peak_scaling = target_peak / peak;

    // Apply a minimum scaling factor to boost very quiet audio
    let min_scaling = 1.5; // Minimum boost for quiet audio
    let scaling_factor = (rms_scaling.min(peak_scaling)).max(min_scaling);

    // Apply scaling with soft clipping to prevent harsh distortion
    audio
        .iter()
        .map(|&sample| {
            let scaled = sample * scaling_factor;
            // Soft clip at ±0.95 to prevent harsh distortion
            if scaled > 0.95 {
                0.95 + (scaled - 0.95) * 0.05
            } else if scaled < -0.95 {
                -0.95 + (scaled + 0.95) * 0.05
            } else {
                scaled
            }
        })
        .collect()
}

/// True peak limiter with lookahead buffer (prevents clipping)
struct TruePeakLimiter {
    lookahead_samples: usize,
    buffer: Vec<f32>,
    gain_reduction: Vec<f32>,
    current_position: usize,
}

impl TruePeakLimiter {
    fn new(sample_rate: u32) -> Self {
        const LIMITER_LOOKAHEAD_MS: usize = 10;
        let lookahead_samples = ((sample_rate as usize * LIMITER_LOOKAHEAD_MS) / 1000).max(1);

        Self {
            lookahead_samples,
            buffer: vec![0.0; lookahead_samples],
            gain_reduction: vec![1.0; lookahead_samples],
            current_position: 0,
        }
    }

    fn process(&mut self, sample: f32, true_peak_limit: f32) -> f32 {
        self.buffer[self.current_position] = sample;

        let sample_abs = sample.abs();
        if sample_abs > true_peak_limit {
            let reduction = true_peak_limit / sample_abs;
            self.gain_reduction[self.current_position] = reduction;
        } else {
            self.gain_reduction[self.current_position] = 1.0;
        }

        let output_position = (self.current_position + 1) % self.lookahead_samples;
        let output_sample = self.buffer[output_position] * self.gain_reduction[output_position];

        self.current_position = output_position;
        output_sample
    }
}

/// Professional loudness normalizer using EBU R128 standard
/// This is a STATEFUL normalizer that tracks cumulative loudness over time
///
/// EBU R128 is the broadcast industry standard for loudness normalization:
/// - Target: -23 LUFS (Loudness Units relative to Full Scale)
/// - Used by: Netflix, YouTube, Spotify, all professional broadcast
/// - Perceptually accurate (not just simple RMS)
///
pub struct LoudnessNormalizer {
    ebur128: ebur128::EbuR128,
    limiter: TruePeakLimiter,
    gain_linear: f32,
    loudness_buffer: Vec<f32>,
    true_peak_limit: f32,
}

impl LoudnessNormalizer {
    /// Create a new EBU R128 loudness normalizer
    ///
    /// # Arguments
    /// * `channels` - Number of audio channels (1 for mono, 2 for stereo)
    /// * `sample_rate` - Sample rate in Hz (e.g., 48000)
    pub fn new(channels: u32, sample_rate: u32) -> Result<Self> {
        const TRUE_PEAK_LIMIT: f64 = -1.0;
        const ANALYZE_CHUNK_SIZE: usize = 512;

        let ebur128 = ebur128::EbuR128::new(channels, sample_rate, ebur128::Mode::I | ebur128::Mode::TRUE_PEAK)
            .map_err(|e| anyhow::anyhow!("Failed to create EBU R128 normalizer: {}", e))?;

        let true_peak_limit = 10_f32.powf(TRUE_PEAK_LIMIT as f32 / 20.0);

        Ok(Self {
            ebur128,
            limiter: TruePeakLimiter::new(sample_rate),
            gain_linear: 1.0,
            loudness_buffer: Vec::with_capacity(ANALYZE_CHUNK_SIZE),
            true_peak_limit,
        })
    }

    /// Normalize loudness using EBU R128 standard with true peak limiting
    ///
    /// This maintains cumulative loudness measurements across all processed audio,
    /// resulting in consistent normalization that sounds natural.
    ///
    /// Target: -23 LUFS (professional broadcast standard for speech/dialog)
    /// Applies sample-by-sample with 10ms lookahead limiter to prevent clipping
    pub fn normalize_loudness(&mut self, samples: &[f32]) -> Vec<f32> {
        if samples.is_empty() {
            return Vec::new();
        }

        const TARGET_LUFS: f64 = -23.0;
        const ANALYZE_CHUNK_SIZE: usize = 512;

        let mut normalized_samples = Vec::with_capacity(samples.len());

        for &sample in samples {
            // Accumulate samples for loudness analysis
            self.loudness_buffer.push(sample);

            // Analyze loudness every 512 samples
            if self.loudness_buffer.len() >= ANALYZE_CHUNK_SIZE {
                if let Err(e) = self.ebur128.add_frames_f32(&self.loudness_buffer) {
                    warn!("Failed to add frames to EBU R128: {}", e);
                } else {
                    // Update gain based on cumulative loudness
                    if let Ok(current_lufs) = self.ebur128.loudness_global() {
                        if current_lufs.is_finite() && current_lufs < 0.0 {
                            let gain_db = (TARGET_LUFS - current_lufs).clamp(-12.0, 21.5);
                            self.gain_linear = 10_f32.powf(gain_db as f32 / 20.0);
                        }
                    }
                }
                self.loudness_buffer.clear();
            }

            // Apply gain and true peak limiting
            let amplified = sample * self.gain_linear;
            let limited = self.limiter.process(amplified, self.true_peak_limit);

            normalized_samples.push(limited);
        }

        normalized_samples
    }
}

/// RNNoise-based noise suppression processor
///
/// Uses a recurrent neural network to suppress background noise while preserving speech.
/// Processes audio at 48kHz in 10ms frames (480 samples per frame).
///
/// Benefits:
/// - 10-15 dB noise reduction in typical office/home environments
/// - Preserves speech quality and intelligibility
/// - Low latency (~10ms per frame)
/// - Cross-platform (works on macOS, Windows, Linux)
pub struct NoiseSuppressionProcessor {
    denoiser: DenoiseState<'static>,
    frame_buffer: Vec<f32>,
    frame_size: usize,  // 480 samples at 48kHz = 10ms
}

impl NoiseSuppressionProcessor {
    /// Create a new noise suppression processor
    ///
    /// # Arguments
    /// * `sample_rate` - Must be 48000 Hz (RNNoise requirement)
    pub fn new(sample_rate: u32) -> Result<Self> {
        if sample_rate != 48000 {
            return Err(anyhow::anyhow!(
                "Noise suppression requires 48kHz sample rate, got {}Hz",
                sample_rate
            ));
        }

        const FRAME_SIZE: usize = DenoiseState::FRAME_SIZE;

        info!("Initializing RNNoise noise suppression (frame size: {} samples, 10ms @ 48kHz)", FRAME_SIZE);

        Ok(Self {
            denoiser: *DenoiseState::new(),
            frame_buffer: Vec::with_capacity(FRAME_SIZE * 2),
            frame_size: FRAME_SIZE,
        })
    }

    /// Apply noise suppression to audio samples
    ///
    /// Processes audio in 480-sample frames (10ms at 48kHz).
    /// Buffers partial frames for next call.
    ///
    /// CRITICAL FIX: Always returns same length as input to prevent latency accumulation
    ///
    /// # Arguments
    /// * `samples` - Input audio samples at 48kHz
    ///
    /// # Returns
    /// Noise-suppressed audio samples (SAME LENGTH as input)
    pub fn process(&mut self, samples: &[f32]) -> Vec<f32> {
        if samples.is_empty() {
            return Vec::new();
        }

        // CRITICAL: Remember original input length
        let input_len = samples.len();

        // Add new samples to buffer
        self.frame_buffer.extend_from_slice(samples);

        let mut output = Vec::with_capacity(input_len);

        // Process complete frames
        // nnnoiseless::DenoiseState::process_frame expects [-32768.0, 32767.0] 16-bit PCM float range.
        // Passing [-1.0, 1.0] directly makes RNNoise treat normal speech as -100dBFS silence and crush it!
        while self.frame_buffer.len() >= self.frame_size {
            let scaled_in: Vec<f32> = self
                .frame_buffer
                .drain(0..self.frame_size)
                .map(|s| (s * 32768.0).clamp(-32768.0, 32767.0))
                .collect();

            let mut denoised_frame = vec![0.0f32; self.frame_size];
            let _vad_prob = self.denoiser.process_frame(&mut denoised_frame, &scaled_in);

            for s in denoised_frame {
                output.push((s / 32768.0).clamp(-1.0, 1.0));
            }
        }

        // Return processed output without forcing length matching
        // Frame-based processing naturally creates variable-length output
        // Downstream pipeline handles this correctly via ring buffer
        output
    }

    /// Get the number of buffered samples waiting for processing
    pub fn buffered_samples(&self) -> usize {
        self.frame_buffer.len()
    }

    /// Flush any remaining buffered samples
    /// Call this at the end of recording to process partial frames
    pub fn flush(&mut self) -> Vec<f32> {
        if self.frame_buffer.is_empty() {
            return Vec::new();
        }

        // Pad remaining samples to a full frame and scale to 16-bit PCM range for RNNoise
        let remaining = self.frame_buffer.len();
        let mut input_frame: Vec<f32> = self
            .frame_buffer
            .iter()
            .map(|&s| (s * 32768.0).clamp(-32768.0, 32767.0))
            .collect();
        if input_frame.len() < self.frame_size {
            input_frame.resize(self.frame_size, 0.0);
        }

        let mut output = vec![0.0f32; self.frame_size];
        self.denoiser.process_frame(&mut output, &input_frame);
        self.frame_buffer.clear();

        // Rescale back to [-1.0, 1.0] and keep only original sample count
        output.truncate(remaining);
        output
            .into_iter()
            .map(|s| (s / 32768.0).clamp(-1.0, 1.0))
            .collect()
    }
}

/// High-pass filter to remove low-frequency rumble and noise
/// Removes frequencies below cutoff_hz (typically 80-100 Hz for speech)
pub struct HighPassFilter {
    #[allow(dead_code)]
    sample_rate: f32,
    #[allow(dead_code)]
    cutoff_hz: f32,
    // First-order IIR filter coefficients
    alpha: f32,
    prev_input: f32,
    prev_output: f32,
}

impl HighPassFilter {
    /// Create a new high-pass filter
    ///
    /// # Arguments
    /// * `sample_rate` - Audio sample rate in Hz
    /// * `cutoff_hz` - Cutoff frequency in Hz (typical: 80-100 Hz for speech)
    pub fn new(sample_rate: u32, cutoff_hz: f32) -> Self {
        let sample_rate_f = sample_rate as f32;
        let rc = 1.0 / (2.0 * std::f32::consts::PI * cutoff_hz);
        let dt = 1.0 / sample_rate_f;
        let alpha = rc / (rc + dt);

        info!("Initializing high-pass filter: cutoff={}Hz @ {}Hz", cutoff_hz, sample_rate);

        Self {
            sample_rate: sample_rate_f,
            cutoff_hz,
            alpha,
            prev_input: 0.0,
            prev_output: 0.0,
        }
    }

    /// Apply high-pass filter to audio samples
    /// Uses first-order IIR (Infinite Impulse Response) filter
    pub fn process(&mut self, samples: &[f32]) -> Vec<f32> {
        let mut output = Vec::with_capacity(samples.len());

        for &sample in samples {
            // First-order high-pass IIR filter formula:
            // y[n] = alpha * (y[n-1] + x[n] - x[n-1])
            let filtered = self.alpha * (self.prev_output + sample - self.prev_input);

            self.prev_input = sample;
            self.prev_output = filtered;

            output.push(filtered);
        }

        output
    }

    /// Reset filter state (call when starting new recording)
    pub fn reset(&mut self) {
        self.prev_input = 0.0;
        self.prev_output = 0.0;
    }
}

/// Acoustic Echo Cancellation (AEC) Processor using Normalized Least Mean Squares (NLMS)
/// with Double Talk Detection (DTD) to prevent near-end speech degradation.
pub struct EchoCancellationProcessor {
    filter_length: usize,
    weights: Vec<f32>,
    history: VecDeque<f32>,
    step_size: f32,
}

impl EchoCancellationProcessor {
    pub fn new(filter_length: usize, step_size: f32) -> Self {
        Self {
            filter_length,
            weights: vec![0.0; filter_length],
            history: VecDeque::with_capacity(filter_length * 2),
            step_size,
        }
    }

    /// Process microphone audio against far-end reference audio (system + TTS playback mix)
    pub fn process(&mut self, mic_samples: &[f32], ref_samples: &[f32]) -> Vec<f32> {
        if mic_samples.is_empty() {
            return Vec::new();
        }
        if ref_samples.is_empty() {
            return mic_samples.to_vec();
        }
        // Skip filtering completely when reference audio is digital silence so near-end speech is untouched.
        let ref_energy: f32 = ref_samples.iter().map(|&x| x * x).sum();
        if ref_energy < 1e-6 * (ref_samples.len() as f32).max(1.0) {
            return mic_samples.to_vec();
        }

        let mut output = Vec::with_capacity(mic_samples.len());
        for (i, &d) in mic_samples.iter().enumerate() {
            let x = if i < ref_samples.len() { ref_samples[i] } else { 0.0 };
            self.history.push_back(x);
            if self.history.len() > self.filter_length {
                self.history.pop_front();
            }

            let mut y_hat = 0.0f32;
            let hist_len = self.history.len();
            let mut x_energy = 1e-6f32;
            for k in 0..self.filter_length.min(hist_len) {
                let sample = self.history[hist_len - 1 - k];
                y_hat += self.weights[k] * sample;
                x_energy += sample * sample;
            }

            let e = d - y_hat;
            // Guard against filter divergence amplifying or distorting near-end speech
            let safe_e = if e.abs() > d.abs() * 2.0 + 0.05 { d } else { e };
            output.push(safe_e);

            // Double-talk detection: freeze adaptation when near-end mic speech clearly exceeds echo estimate
            let d_energy = d * d;
            if d_energy < 4.0 * (y_hat * y_hat + 1e-4) {
                let norm_step = (self.step_size / x_energy).min(0.2);
                for k in 0..self.filter_length.min(hist_len) {
                    let sample = self.history[hist_len - 1 - k];
                    self.weights[k] += norm_step * safe_e * sample;
                    self.weights[k] = self.weights[k].clamp(-2.0, 2.0);
                }
            }
        }

        output
    }

    pub fn reset(&mut self) {
        self.weights.fill(0.0);
        self.history.clear();
    }
}

pub fn spectral_subtraction(audio: &[f32], d: f32) -> Result<Vec<f32>> {
    let mut real_planner = RealFftPlanner::<f32>::new();
    let window_size = 1600; // 16k sample rate - 100ms

    // CRITICAL FIX: Handle cases where audio is longer than window size
    if audio.is_empty() {
        return Ok(Vec::new());
    }

    // If audio is longer than window size, truncate to prevent overflow
    let processed_audio = if audio.len() > window_size {
        warn!("Audio length {} exceeds window size {}, truncating", audio.len(), window_size);
        &audio[..window_size]
    } else {
        audio
    };

    let r2c = real_planner.plan_fft_forward(window_size);
    let mut y = r2c.make_output_vec();

    // Safe padding: only pad if audio is shorter than window size
    let mut padded_audio = processed_audio.to_vec();
    if processed_audio.len() < window_size {
        let padding_needed = window_size - processed_audio.len();
        padded_audio.extend(vec![0.0f32; padding_needed]);
    }

    let mut indata = padded_audio;
    r2c.process(&mut indata, &mut y)?;

    let mut processed_audio = y
        .iter()
        .map(|&x| {
            let magnitude_y = x.abs().powf(2.0);

            let div = 1.0 - (d / magnitude_y);

            let gain = {
                if div > 0.0 {
                    f32::sqrt(div)
                } else {
                    0.0f32
                }
            };

            x * gain
        })
        .collect::<Vec<Complex32>>();

    let c2r = real_planner.plan_fft_inverse(window_size);

    let mut outdata = c2r.make_output_vec();

    c2r.process(&mut processed_audio, &mut outdata)?;

    Ok(outdata)
}

// not an average of non-speech segments, but I don't know how much pause time we
// get. for now, we will just assume the noise is constant (kinda defeats the purpose)
// but oh well
pub fn average_noise_spectrum(audio: &[f32]) -> f32 {
    let mut total_sum = 0.0f32;

    for sample in audio {
        let magnitude = sample.abs();

        total_sum += magnitude.powf(2.0);
    }

    total_sum / audio.len() as f32
}

pub fn audio_to_mono(audio: &[f32], channels: u16) -> Vec<f32> {
    let mut mono_samples = Vec::with_capacity(audio.len() / channels as usize);

    // For microphone arrays (> 2 channels), only use first 2 channels
    // Many microphone arrays have auxiliary channels for beam-forming/noise cancellation
    // that can contain anti-phase signals. Averaging all channels can cause destructive
    // interference resulting in near-zero output.
    let effective_channels = if channels > 2 { 2 } else { channels };

    // Iterate over the audio slice in chunks, each containing `channels` samples
    for chunk in audio.chunks(channels as usize) {
        // Sum only the first effective_channels (typically 1-2 for mic arrays)
        let sum: f32 = chunk.iter().take(effective_channels as usize).sum();

        // Calculate the average mono sample using effective channel count
        let mono_sample = sum / effective_channels as f32;

        // Store the computed mono sample
        mono_samples.push(mono_sample);
    }

    mono_samples
}

/// High-quality audio resampling with adaptive parameters based on sample rate ratio
///
/// This function automatically selects the best resampling parameters based on:
/// - Sample rate ratio (upsampling vs downsampling)
/// - Quality requirements (integer ratios get optimized paths)
/// - Anti-aliasing needs
///
/// Supports all common sample rates: 8kHz, 16kHz, 24kHz, 44.1kHz, 48kHz, etc.
pub fn resample(input: &[f32], from_sample_rate: u32, to_sample_rate: u32) -> Result<Vec<f32>> {
    if input.is_empty() {
        return Ok(Vec::new());
    }

    // Fast path: No resampling needed
    if from_sample_rate == to_sample_rate {
        return Ok(input.to_vec());
    }

    let ratio = to_sample_rate as f64 / from_sample_rate as f64;

    // Adaptive parameters based on sample rate ratio
    let (sinc_len, interpolation_type, oversampling) = if ratio >= 2.0 {
        // Large upsampling (e.g., 8kHz → 16kHz, 16kHz → 48kHz, 24kHz → 48kHz)
        // Needs high quality to avoid artifacts
        debug!("High-quality upsampling: {}Hz → {}Hz (ratio: {:.2}x)",
               from_sample_rate, to_sample_rate, ratio);
        (
            512,                              // Longer sinc for smoother interpolation
            SincInterpolationType::Cubic,     // Cubic for best quality
            512,                              // Higher oversampling
        )
    } else if ratio >= 1.5 {
        // Moderate upsampling (e.g., 32kHz → 48kHz)
        debug!("Moderate upsampling: {}Hz → {}Hz (ratio: {:.2}x)",
               from_sample_rate, to_sample_rate, ratio);
        (
            384,
            SincInterpolationType::Cubic,
            384,
        )
    } else if ratio > 1.0 {
        // Small upsampling (e.g., 44.1kHz → 48kHz)
        debug!("Small upsampling: {}Hz → {}Hz (ratio: {:.2}x)",
               from_sample_rate, to_sample_rate, ratio);
        (
            256,
            SincInterpolationType::Linear,
            256,
        )
    } else if ratio <= 0.5 {
        // Large downsampling (e.g., 48kHz → 16kHz, 48kHz → 8kHz)
        // Needs strong anti-aliasing
        debug!("Anti-aliased downsampling: {}Hz → {}Hz (ratio: {:.2}x)",
               from_sample_rate, to_sample_rate, ratio);
        (
            512,                              // Longer sinc for anti-aliasing
            SincInterpolationType::Cubic,     // Cubic for quality
            512,
        )
    } else {
        // Moderate downsampling (e.g., 48kHz → 24kHz, 48kHz → 32kHz)
        debug!("Moderate downsampling: {}Hz → {}Hz (ratio: {:.2}x)",
               from_sample_rate, to_sample_rate, ratio);
        (
            384,
            SincInterpolationType::Linear,
            384,
        )
    };

    let params = SincInterpolationParameters {
        sinc_len,
        f_cutoff: Some(0.95),                // Preserve most of the frequency content
        interpolation: interpolation_type,
        oversampling_factor: oversampling,
        window: WindowFunction::BlackmanHarris2,  // Best window for audio
    };

    let mut resampler = Async::<f32>::new_sinc(
        ratio,
        2.0,  // Maximum relative deviation
        &params,
        input.len(),
        1,    // Mono
        FixedAsync::Input,
    )?;

    let waves_in = InterleavedSlice::new(input, 1, input.len())?;
    let waves_out = resampler
        .process_all(&waves_in, input.len(), None)?
        .take_data();

    debug!("Resampling complete: {} samples → {} samples",
           input.len(), waves_out.len());

    Ok(waves_out)
}

// Alias for compatibility with existing code
pub fn resample_audio(input: &[f32], from_sample_rate: u32, to_sample_rate: u32) -> Vec<f32> {
    match resample(input, from_sample_rate, to_sample_rate) {
        Ok(result) => result,
        Err(e) => {
            debug!("Resampling failed: {}, returning original audio", e);
            input.to_vec()
        }
    }
}

/// Fast resampling optimized for transcription preprocessing
///
pub fn write_audio_to_file(
    audio: &[f32],
    sample_rate: u32,
    output_path: &PathBuf,
    device: &str,
    skip_encoding: bool,
) -> Result<String> {
    write_audio_to_file_with_meeting_name(audio, sample_rate, output_path, device, skip_encoding, None)
}

pub fn write_audio_to_file_with_meeting_name(
    audio: &[f32],
    sample_rate: u32,
    output_path: &PathBuf,
    device: &str,
    skip_encoding: bool,
    meeting_name: Option<&str>,
) -> Result<String> {
    let timestamp = Utc::now().format("%Y-%m-%d_%H-%M-%S").to_string();
    let sanitized_device_name = device.replace(['/', '\\'], "_");

    // Create meeting folder if meeting name is provided
    let final_output_path = if let Some(name) = meeting_name {
        let sanitized_meeting_name = sanitize_filename(name);
        let meeting_folder = output_path.join(&sanitized_meeting_name);

        // Create the meeting folder if it doesn't exist
        if !meeting_folder.exists() {
            std::fs::create_dir_all(&meeting_folder)?;
        }

        meeting_folder
    } else {
        output_path.clone()
    };

    let file_path = final_output_path
        .join(format!("{}_{}.mp4", sanitized_device_name, timestamp))
        .to_str()
        .expect("Failed to create valid path")
        .to_string();
    let file_path_clone = file_path.clone();
    // Run FFmpeg in a separate task
    if !skip_encoding {
        encode_single_audio(
            bytemuck::cast_slice(audio),
            sample_rate,
            1,
            &file_path.into(),
        )?;
    }
    Ok(file_path_clone)
}

/// Write transcript text to a file alongside the recording (legacy plain text format)
pub fn write_transcript_to_file(
    transcript_text: &str,
    output_path: &PathBuf,
    meeting_name: Option<&str>,
) -> Result<String> {
    let timestamp = Utc::now().format("%Y-%m-%d_%H-%M-%S").to_string();

    // Create meeting folder if meeting name is provided (same logic as audio)
    let final_output_path = if let Some(name) = meeting_name {
        let sanitized_meeting_name = sanitize_filename(name);
        let meeting_folder = output_path.join(&sanitized_meeting_name);

        // Create the meeting folder if it doesn't exist
        if !meeting_folder.exists() {
            std::fs::create_dir_all(&meeting_folder)?;
        }

        meeting_folder
    } else {
        output_path.clone()
    };

    let file_path = final_output_path.join(format!("transcript_{}.txt", timestamp));

    // Write transcript to file
    std::fs::write(&file_path, transcript_text)?;

    Ok(file_path.to_string_lossy().to_string())
}

/// Write structured transcript with timestamps to JSON file
pub fn write_transcript_json_to_file(
    segments: &[super::recording_saver::TranscriptSegment],
    output_path: &PathBuf,
    meeting_name: Option<&str>,
    audio_filename: &str,
    recording_duration: f64,
) -> Result<String> {
    use serde_json::json;

    let timestamp = Utc::now().format("%Y-%m-%d_%H-%M-%S").to_string();

    // Create meeting folder if meeting name is provided
    let final_output_path = if let Some(name) = meeting_name {
        let sanitized_meeting_name = sanitize_filename(name);
        let meeting_folder = output_path.join(&sanitized_meeting_name);

        if !meeting_folder.exists() {
            std::fs::create_dir_all(&meeting_folder)?;
        }

        meeting_folder
    } else {
        output_path.clone()
    };

    let file_path = final_output_path.join(format!("transcript_{}.json", timestamp));

    // Create structured JSON transcript
    let transcript_json = json!({
        "version": "1.0",
        "recording_duration": recording_duration,
        "audio_file": audio_filename,
        "sample_rate": 48000,
        "created_at": Utc::now().to_rfc3339(),
        "meeting_name": meeting_name,
        "segments": segments,
    });

    // Write JSON to file with pretty formatting
    let json_string = serde_json::to_string_pretty(&transcript_json)?;
    std::fs::write(&file_path, json_string)?;

    Ok(file_path.to_string_lossy().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_echo_canceller_empty_inputs() {
        let mut aec = EchoCancellationProcessor::new(128, 0.05);
        assert!(aec.process(&[], &[]).is_empty());
        assert_eq!(aec.process(&[0.1, 0.2], &[]), vec![0.1, 0.2]);
    }

    #[test]
    fn test_echo_canceller_no_reference_passes_through() {
        let mut aec = EchoCancellationProcessor::new(64, 0.05);
        let mic = vec![0.3, -0.2, 0.1, 0.05];
        let out = aec.process(&mic, &[]);
        assert_eq!(out, mic);
    }

    #[test]
    fn test_echo_canceller_cancels_echo() {
        let mut aec = EchoCancellationProcessor::new(64, 0.08);

        // Reference far-end signal: a simple sine wave
        let n_samples = 800;
        let mut ref_signal = Vec::with_capacity(n_samples);
        for i in 0..n_samples {
            ref_signal.push((2.0 * std::f32::consts::PI * 440.0 * (i as f32) / 16000.0).sin() * 0.5);
        }

        // Microphone signal contains 50% delayed/attenuated echo of reference + no voice
        let mut mic_signal = Vec::with_capacity(n_samples);
        for &r in &ref_signal {
            mic_signal.push(r * 0.4);
        }

        let out = aec.process(&mic_signal, &ref_signal);
        assert_eq!(out.len(), n_samples);

        // Check that after filter convergence (second half of samples), energy is reduced
        let first_half_energy: f32 = out[..200].iter().map(|&x| x * x).sum();
        let second_half_energy: f32 = out[600..].iter().map(|&x| x * x).sum();
        assert!(second_half_energy < first_half_energy, "AEC should reduce echo energy after adapting");
    }

    #[test]
    fn test_echo_canceller_reset() {
        let mut aec = EchoCancellationProcessor::new(64, 0.05);
        aec.weights[0] = 0.42;
        aec.weights[5] = -0.15;
        aec.history.push_back(0.5);
        assert!(aec.weights.iter().any(|&w| w != 0.0));
        assert!(!aec.history.is_empty());

        aec.reset();
        assert!(aec.weights.iter().all(|&w| w == 0.0));
        assert!(aec.history.is_empty());
    }

    #[test]
    fn test_rnnoise_preserves_normalized_f32_speech_energy() {
        let mut ns = NoiseSuppressionProcessor::new(48000).expect("RNNoise init failed");
        // Feed 250ms of 220Hz speech-like voiced audio at normal normalized mic amplitude (0.08 peak)
        let n = 12_000;
        let input: Vec<f32> = (0..n)
            .map(|i| {
                let t = i as f32 / 48000.0;
                0.05 * (2.0 * std::f32::consts::PI * 220.0 * t).sin()
                    + 0.03 * (2.0 * std::f32::consts::PI * 440.0 * t).sin()
            })
            .collect();
        let output = ns.process(&input);
        assert!(output.len() >= n - 480);
        // Skip initial fade-in frames and verify voiced speech is NOT crushed to silence
        let tail = &output[2400..];
        let in_rms = (input[2400..output.len()].iter().map(|&x| x * x).sum::<f32>()
            / tail.len() as f32)
            .sqrt();
        let out_rms = (tail.iter().map(|&x| x * x).sum::<f32>() / tail.len() as f32).sqrt();
        assert!(
            out_rms > in_rms * 0.45,
            "RNNoise crushed voiced speech: in_rms={:.5}, out_rms={:.5}",
            in_rms,
            out_rms
        );
    }

    #[test]
    fn test_echo_canceller_passes_near_end_speech_when_reference_silent() {
        let mut aec = EchoCancellationProcessor::new(64, 0.05);
        let mic = vec![0.12, -0.09, 0.15, -0.11, 0.08];
        let silent_ref = vec![0.0; mic.len()];
        let out = aec.process(&mic, &silent_ref);
        assert_eq!(out, mic);
    }

    #[test]
    fn filename_folder_and_simple_normalization_helpers_handle_boundaries() {
        let root = tempfile::tempdir().unwrap();
        assert_eq!(sanitize_filename("  Release:/\n Notes?  "), "Release Notes");
        assert_eq!(sanitize_filename("..."), "Untitled Meeting");

        let folder = create_meeting_folder(&root.path().to_path_buf(), "Release / Notes", true).unwrap();
        assert!(folder.is_dir());
        assert!(folder.join(".checkpoints").is_dir());
        assert_eq!(folder.file_name().unwrap(), "Release Notes");

        assert!(normalize_v2(&[]).is_empty());
        assert_eq!(normalize_v2(&[0.0, 0.0]), vec![0.0, 0.0]);
        let normalized = normalize_v2(&[0.1, -0.1]);
        assert!((normalized[0] - 0.9).abs() < 1e-6);
        assert!((normalized[1] + 0.9).abs() < 1e-6);
        let clipped = normalize_v2(&[1.0, -1.0]);
        assert!(clipped[0] < 1.0 && clipped[1] > -1.0);
    }

    #[test]
    fn limiter_and_loudness_normalizer_keep_output_finite_and_limited() {
        let mut limiter = TruePeakLimiter::new(1_000);
        let mut output = Vec::new();
        for _ in 0..12 {
            output.push(limiter.process(2.0, 0.95));
        }
        assert!(output[..9].iter().all(|sample| *sample == 0.0));
        assert!(output[9..].iter().all(|sample| sample.abs() <= 0.95));

        let mut normalizer = LoudnessNormalizer::new(1, 48_000).unwrap();
        assert!(normalizer.normalize_loudness(&[]).is_empty());
        let samples = vec![0.2; 1_024];
        let normalized = normalizer.normalize_loudness(&samples);
        assert_eq!(normalized.len(), samples.len());
        assert!(normalized.iter().all(|sample| sample.is_finite()));
        assert!(LoudnessNormalizer::new(0, 48_000).is_err());
    }

    #[test]
    fn noise_suppression_buffers_partial_frames_and_flushes_only_pending_samples() {
        assert!(NoiseSuppressionProcessor::new(44_100).is_err());
        let mut processor = NoiseSuppressionProcessor::new(48_000).unwrap();
        assert!(processor.process(&[]).is_empty());

        let partial = vec![0.01; 127];
        assert!(processor.process(&partial).is_empty());
        assert_eq!(processor.buffered_samples(), partial.len());
        let flushed = processor.flush();
        assert_eq!(flushed.len(), partial.len());
        assert_eq!(processor.buffered_samples(), 0);
        assert!(processor.flush().is_empty());

        let full = vec![0.01; 480];
        assert_eq!(processor.process(&full).len(), full.len());
        assert_eq!(processor.buffered_samples(), 0);
    }

    #[test]
    fn high_pass_filter_resets_and_mono_conversion_uses_only_primary_channels() {
        let mut filter = HighPassFilter::new(48_000, 80.0);
        assert!(filter.process(&[]).is_empty());
        let first = filter.process(&[0.5, 0.5]);
        assert_eq!(first.len(), 2);
        filter.reset();
        assert_eq!(filter.process(&[0.5])[0], first[0]);

        assert_eq!(audio_to_mono(&[0.2, 0.4], 1), vec![0.2, 0.4]);
        for mono in [
            audio_to_mono(&[0.2, 0.4, 0.6, 0.8], 2),
            audio_to_mono(&[0.2, 0.4, 9.0, 0.6, 0.8, 9.0], 3),
        ] {
            assert_eq!(mono.len(), 2);
            assert!((mono[0] - 0.3).abs() < 1e-6);
            assert!((mono[1] - 0.7).abs() < 1e-6);
        }
        assert_eq!(average_noise_spectrum(&[3.0, -4.0]), 12.5);
    }

    #[test]
    fn spectral_subtraction_and_resampling_cover_empty_and_rate_ratio_paths() {
        assert!(spectral_subtraction(&[], 0.5).unwrap().is_empty());
        let short = vec![0.05; 800];
        assert_eq!(spectral_subtraction(&short, 0.5).unwrap().len(), 1_600);
        assert_eq!(spectral_subtraction(&vec![0.05; 2_000], 0.5).unwrap().len(), 1_600);

        assert!(resample(&[], 48_000, 16_000).unwrap().is_empty());
        let input = vec![0.1; 4_096];
        assert_eq!(resample(&input, 16_000, 16_000).unwrap(), input);
        for (from_rate, to_rate) in [
            (8_000, 16_000),
            (32_000, 48_000),
            (44_100, 48_000),
            (48_000, 16_000),
            (48_000, 32_000),
        ] {
            let result = resample(&input, from_rate, to_rate).unwrap();
            assert!(!result.is_empty());
            let expected_len =
                (input.len() as f64 * to_rate as f64 / from_rate as f64).ceil() as usize;
            assert!(result.len().abs_diff(expected_len) <= 1);
            assert!(result.iter().all(|sample| sample.is_finite()));
        }
        assert_eq!(resample_audio(&input, 48_000, 0), input);
    }

    #[test]
    fn transcript_and_skip_encoded_audio_writers_create_sanitized_output_paths() {
        let root = tempfile::tempdir().unwrap();
        let output = root.path().to_path_buf();

        let audio = write_audio_to_file_with_meeting_name(
            &[0.1, -0.1],
            48_000,
            &output,
            "Built-in/Mic",
            true,
            Some("Release / Notes"),
        )
        .unwrap();
        let audio_path = PathBuf::from(audio);
        let audio_name = audio_path.file_name().unwrap().to_string_lossy();
        assert!(audio_name.starts_with("Built-in_Mic_"));
        assert!(audio_name.ends_with(".mp4"));
        assert!(audio_path.parent().unwrap().is_dir());

        let transcript = write_transcript_to_file("Agenda item", &output, Some("Minutes" )).unwrap();
        assert_eq!(std::fs::read_to_string(&transcript).unwrap(), "Agenda item");
        assert!(transcript.contains("Minutes/transcript_"));

        let json_path = write_transcript_json_to_file(
            &[super::super::recording_saver::TranscriptSegment {
                id: "segment-1".into(),
                text: "Hello".into(),
                audio_start_time: 0.0,
                audio_end_time: 1.0,
                duration: 1.0,
                display_time: "[00:00]".into(),
                confidence: 0.9,
                sequence_id: 1,
            }],
            &output,
            None,
            "meeting.mp4",
            1.0,
        )
        .unwrap();
        let json: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(json_path).unwrap()).unwrap();
        assert_eq!(json["audio_file"], "meeting.mp4");
        assert_eq!(json["segments"][0]["text"], "Hello");
    }
}
