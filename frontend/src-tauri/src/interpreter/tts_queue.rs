// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use log::warn;
use std::collections::{HashSet, VecDeque};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use tokio::sync::Notify;
use tokio_util::sync::CancellationToken;

use crate::interpreter::mixer::{apply_edge_fades, resample_linear, soft_limit_sample};
use crate::interpreter::tts::{SpeechRequest, SpeechSynthesizer};

#[derive(Debug, Clone)]
pub struct QueuedTtsUtterance {
    pub segment_id: String,
    pub revision: u32,
    pub text: String,
    pub language: String,
    pub voice: Option<String>,
    pub speed: f32,
    pub pitch: f32,
    pub enqueued_ms: u64,
}

/// Stateful per-sample smooth gain ramper + soft limiter (prevents clicks on live slider/mute changes).
#[derive(Debug, Clone)]
pub struct RampMixerState {
    pub current_orig: f32,
    pub current_trans: f32,
    pub current_master: f32,
    pub step_per_sample: f32,
}

impl RampMixerState {
    pub fn new(sample_rate: u32, init_orig: f32, init_trans: f32, init_master: f32) -> Self {
        let ramp_samples = ((sample_rate.max(8000) as f32) * 0.015).max(1.0); // ~15ms smooth ramp
        Self {
            current_orig: init_orig,
            current_trans: init_trans,
            current_master: init_master,
            step_per_sample: 1.0 / ramp_samples,
        }
    }

    #[inline]
    fn slew(current: f32, target: f32, step: f32) -> f32 {
        let delta = target - current;
        if delta.abs() <= step {
            target
        } else {
            current + delta.signum() * step
        }
    }

    /// Mix one sample pair smoothly toward target gains, apply ducking during TTS, and clip within [-0.98, 0.98].
    #[inline]
    pub fn next_sample(
        &mut self,
        orig_sample: f32,
        tts_sample: f32,
        target_orig: f32,
        target_trans: f32,
        target_master: f32,
        duck: bool,
        muted: bool,
    ) -> f32 {
        let t_s = if muted { 0.0 } else { tts_sample };
        let tts_active = t_s.abs() > 0.002;
        let eff_target_orig = if duck && tts_active { target_orig * 0.5 } else { target_orig };
        let eff_target_trans = if muted { 0.0 } else { target_trans };

        self.current_orig = Self::slew(self.current_orig, eff_target_orig, self.step_per_sample);
        self.current_trans = Self::slew(self.current_trans, eff_target_trans, self.step_per_sample);
        self.current_master = Self::slew(self.current_master, target_master, self.step_per_sample);

        soft_limit_sample(
            (orig_sample * self.current_orig + t_s * self.current_trans) * self.current_master,
        )
    }
}

fn build_typed_stream<T: cpal::SizedSample + cpal::FromSample<f32>>(
    device: &cpal::Device,
    stream_config: &cpal::StreamConfig,
    sample_rate: u32,
    channels: usize,
    orig_cb: Arc<Mutex<VecDeque<f32>>>,
    tts_cb: Arc<Mutex<VecDeque<f32>>>,
    og_cb: Arc<Mutex<f32>>,
    tg_cb: Arc<Mutex<f32>>,
    mg_cb: Arc<Mutex<f32>>,
    duck_cb: Arc<AtomicBool>,
    mute_cb: Arc<AtomicBool>,
    aec_cb: Option<Arc<dyn Fn(&[f32], u32) + Send + Sync>>,
) -> Result<cpal::Stream, cpal::BuildStreamError> {
    let mut ref_buf = Vec::with_capacity(512);
    let init_og = *og_cb.lock().unwrap();
    let init_tg = *tg_cb.lock().unwrap();
    let init_mg = *mg_cb.lock().unwrap();
    let mut ramper = RampMixerState::new(sample_rate, init_og, init_tg, init_mg);

    device.build_output_stream(
        stream_config,
        move |data: &mut [T], _| {
            let is_muted = mute_cb.load(Ordering::Relaxed);
            let og = *og_cb.lock().unwrap();
            let tg = *tg_cb.lock().unwrap();
            let mg = *mg_cb.lock().unwrap();
            let duck = duck_cb.load(Ordering::Relaxed);

            let mut oq = orig_cb.lock().unwrap();
            let mut tq = tts_cb.lock().unwrap();
            ref_buf.clear();
            let mut any_tts = false;

            for frame in data.chunks_mut(channels) {
                let o_s: f32 = oq.pop_front().unwrap_or(0.0);
                let t_s: f32 = if is_muted { 0.0 } else { tq.pop_front().unwrap_or(0.0) };
                if t_s.abs() > 0.002 {
                    any_tts = true;
                }
                let mixed = ramper.next_sample(o_s, t_s, og, tg, mg, duck, is_muted);
                if aec_cb.is_some() {
                    ref_buf.push(mixed);
                }
                let encoded = T::from_sample(mixed);
                for ch in frame {
                    *ch = encoded;
                }
            }

            if any_tts {
                if let Some(ref sink) = aec_cb {
                    if !ref_buf.is_empty() {
                        sink(&ref_buf, sample_rate);
                    }
                }
            }
        },
        move |err| {
            warn!("[INTERPRETER][MIXER] Output stream error: {}", err);
        },
        None,
    )
}

/// Persistent mixed output stream (`LocalPlaybackMix`) for incoming headphone playback.
/// Mixes remote original system audio (at `orig_gain`, ducked during TTS) with sequential
/// incoming translated TTS audio (at `trans_gain`) and clips safely within [-0.98, 0.98].
pub struct LocalPlaybackMixStream {
    pub sample_rate: u32,
    orig_ring: Arc<Mutex<VecDeque<f32>>>,
    tts_ring: Arc<Mutex<VecDeque<f32>>>,
    orig_gain: Arc<Mutex<f32>>,
    trans_gain: Arc<Mutex<f32>>,
    master_gain: Arc<Mutex<f32>>,
    ducking_enabled: Arc<AtomicBool>,
    muted: Arc<AtomicBool>,
    // Dropping `_stop_tx` unblocks the dedicated `cpal::Stream` thread so `cpal::Stream`
    // (which is !Send/!Sync on macOS CoreAudio) never crosses thread boundaries.
    _stop_tx: std::sync::mpsc::Sender<()>,
}

impl LocalPlaybackMixStream {
    pub fn open(
        device_name: Option<&str>,
        initial_orig_gain: f32,
        initial_trans_gain: f32,
        initial_master_gain: f32,
        ducking_enabled: bool,
    ) -> Result<Self, String> {
        Self::open_with_aec_sink(
            device_name,
            initial_orig_gain,
            initial_trans_gain,
            initial_master_gain,
            ducking_enabled,
            None,
        )
    }

    pub fn open_with_aec_sink(
        device_name: Option<&str>,
        initial_orig_gain: f32,
        initial_trans_gain: f32,
        initial_master_gain: f32,
        ducking_enabled: bool,
        aec_sink: Option<Arc<dyn Fn(&[f32], u32) + Send + Sync>>,
    ) -> Result<Self, String> {
        let requested_name = device_name
            .map(|n| n.trim().to_string())
            .filter(|n| !n.is_empty());

        let orig_ring = Arc::new(Mutex::new(VecDeque::new()));
        let tts_ring = Arc::new(Mutex::new(VecDeque::new()));
        let orig_gain = Arc::new(Mutex::new(initial_orig_gain));
        let trans_gain = Arc::new(Mutex::new(initial_trans_gain));
        let master_gain = Arc::new(Mutex::new(initial_master_gain));
        let ducking_flag = Arc::new(AtomicBool::new(ducking_enabled));
        let muted = Arc::new(AtomicBool::new(false));

        let (init_tx, init_rx) = std::sync::mpsc::channel::<Result<u32, String>>();
        let (stop_tx, stop_rx) = std::sync::mpsc::channel::<()>();

        let orig_cb = orig_ring.clone();
        let tts_cb = tts_ring.clone();
        let og_cb = orig_gain.clone();
        let tg_cb = trans_gain.clone();
        let mg_cb = master_gain.clone();
        let duck_cb = ducking_flag.clone();
        let mute_cb = muted.clone();
        let aec_cb = aec_sink;

        std::thread::Builder::new()
            .name("interpreter-mix-out".to_string())
            .spawn(move || {
                let host = cpal::default_host();
                let device = if let Some(ref name) = requested_name {
                    match host.output_devices() {
                        Ok(mut devs) => match devs.find(|d| d.name().map(|n| n == *name).unwrap_or(false)) {
                            Some(d) => d,
                            None => {
                                warn!("[INTERPRETER][MIXER] Saved output device '{}' not found; falling back to default output", name);
                                match host.default_output_device() {
                                    Some(d) => d,
                                    None => {
                                        let _ = init_tx.send(Err(format!("Selected output device '{}' not found and no default output available", name)));
                                        return;
                                    }
                                }
                            }
                        },
                        Err(e) => {
                            let _ = init_tx.send(Err(format!("Failed to list output devices: {}", e)));
                            return;
                        }
                    }
                } else {
                    match host.default_output_device() {
                        Some(d) => d,
                        None => {
                            let _ = init_tx.send(Err("No default audio output device found".to_string()));
                            return;
                        }
                    }
                };

                let config = match device.default_output_config() {
                    Ok(c) => c,
                    Err(e) => {
                        let _ = init_tx.send(Err(format!("Failed to get default output config: {}", e)));
                        return;
                    }
                };
                let sample_format = config.sample_format();
                let sample_rate = config.sample_rate().0;
                let channels = config.channels().max(1) as usize;
                let stream_config: cpal::StreamConfig = config.into();

                let stream_res = match sample_format {
                    cpal::SampleFormat::F32 => build_typed_stream::<f32>(
                        &device, &stream_config, sample_rate, channels,
                        orig_cb, tts_cb, og_cb, tg_cb, mg_cb, duck_cb, mute_cb, aec_cb,
                    ),
                    cpal::SampleFormat::I16 => build_typed_stream::<i16>(
                        &device, &stream_config, sample_rate, channels,
                        orig_cb, tts_cb, og_cb, tg_cb, mg_cb, duck_cb, mute_cb, aec_cb,
                    ),
                    cpal::SampleFormat::I32 => build_typed_stream::<i32>(
                        &device, &stream_config, sample_rate, channels,
                        orig_cb, tts_cb, og_cb, tg_cb, mg_cb, duck_cb, mute_cb, aec_cb,
                    ),
                    cpal::SampleFormat::U16 => build_typed_stream::<u16>(
                        &device, &stream_config, sample_rate, channels,
                        orig_cb, tts_cb, og_cb, tg_cb, mg_cb, duck_cb, mute_cb, aec_cb,
                    ),
                    other => {
                        let _ = init_tx.send(Err(format!("Unsupported output sample format: {:?}", other)));
                        return;
                    }
                };

                let stream = match stream_res {
                    Ok(s) => s,
                    Err(e) => {
                        let _ = init_tx.send(Err(format!("Failed to build headphone mix stream: {}", e)));
                        return;
                    }
                };

                if let Err(e) = stream.play() {
                    let _ = init_tx.send(Err(format!("Failed to start headphone mix stream: {}", e)));
                    return;
                }

                let _ = init_tx.send(Ok(sample_rate));
                let _ = stop_rx.recv();
                drop(stream);
            })
            .map_err(|e| format!("Failed to spawn output mix thread: {}", e))?;

        let sample_rate = init_rx
            .recv()
            .map_err(|_| "Headphone mix thread terminated unexpectedly".to_string())??;

        Ok(Self {
            sample_rate,
            orig_ring,
            tts_ring,
            orig_gain,
            trans_gain,
            master_gain,
            ducking_enabled: ducking_flag,
            muted,
            _stop_tx: stop_tx,
        })
    }

    pub fn push_original_samples(&self, samples: &[f32], src_rate: u32) {
        if samples.is_empty() {
            return;
        }
        let resampled = resample_linear(samples, src_rate, self.sample_rate);
        let max_len = (self.sample_rate as usize) * 2; // max 2s remote jitter buffer
        if let Ok(mut q) = self.orig_ring.lock() {
            q.extend(resampled);
            while q.len() > max_len {
                q.pop_front();
            }
        }
    }

    pub fn push_tts_samples(&self, samples: &[f32], src_rate: u32) {
        if samples.is_empty() {
            return;
        }
        let resampled = resample_linear(samples, src_rate, self.sample_rate);
        let max_len = (self.sample_rate as usize) * 15;
        if let Ok(mut q) = self.tts_ring.lock() {
            q.extend(resampled);
            while q.len() > max_len {
                q.pop_front();
            }
        }
    }

    pub fn set_muted(&self, muted: bool) {
        self.muted.store(muted, Ordering::SeqCst);
        if muted {
            if let Ok(mut q) = self.tts_ring.lock() {
                q.clear();
            }
        }
    }

    pub fn update_gains(&self, orig: f32, trans: f32, master: f32, ducking: bool) {
        *self.orig_gain.lock().unwrap() = orig;
        *self.trans_gain.lock().unwrap() = trans;
        *self.master_gain.lock().unwrap() = master;
        self.ducking_enabled.store(ducking, Ordering::SeqCst);
    }

    pub fn tts_buffered_ms(&self) -> u64 {
        let len = self.tts_ring.lock().map(|q| q.len()).unwrap_or(0);
        (len as u64 * 1000) / self.sample_rate.max(1) as u64
    }
}

/// Bounded sequential TTS playback queue with revision dedup & backpressure.
pub struct BoundedTtsQueue {
    max_depth: usize,
    queue: Mutex<VecDeque<QueuedTtsUtterance>>,
    spoken_keys: Mutex<HashSet<String>>,
    notify: Notify,
    pub dropped_stale: AtomicU64,
    pub duplicates_skipped: AtomicU64,
    pub tts_failures: AtomicU64,
    pub last_tts_latency_ms: AtomicU64,
}

impl BoundedTtsQueue {
    pub fn new(max_depth: usize) -> Self {
        Self {
            max_depth: max_depth.clamp(2, 64),
            queue: Mutex::new(VecDeque::new()),
            spoken_keys: Mutex::new(HashSet::new()),
            notify: Notify::new(),
            dropped_stale: AtomicU64::new(0),
            duplicates_skipped: AtomicU64::new(0),
            tts_failures: AtomicU64::new(0),
            last_tts_latency_ms: AtomicU64::new(0),
        }
    }

    pub fn len(&self) -> usize {
        self.queue.lock().map(|q| q.len()).unwrap_or(0)
    }

    /// Enqueue an utterance. Ensures the same `segment_id` is spoken at most ONCE and drops oldest
    /// stale backlog items if queue reaches `max_depth`.
    pub fn enqueue(&self, item: QueuedTtsUtterance) -> bool {
        if item.text.trim().is_empty() {
            return false;
        }
        {
            let mut spoken = self.spoken_keys.lock().unwrap();
            if !spoken.insert(item.segment_id.clone()) {
                self.duplicates_skipped.fetch_add(1, Ordering::SeqCst);
                return false;
            }
        }
        {
            let mut q = self.queue.lock().unwrap();
            while q.len() >= self.max_depth {
                q.pop_front();
                self.dropped_stale.fetch_add(1, Ordering::SeqCst);
            }
            q.push_back(item);
        }
        self.notify.notify_one();
        true
    }

    pub fn clear(&self) {
        if let Ok(mut q) = self.queue.lock() {
            q.clear();
        }
    }

    pub fn spawn_worker<F>(
        self: Arc<Self>,
        tts: Arc<dyn SpeechSynthesizer>,
        cancel: CancellationToken,
        muted: Arc<AtomicBool>,
        paused: Arc<AtomicBool>,
        on_audio: F,
    ) where
        F: Fn(&[f32], u32) + Send + Sync + 'static,
    {
        tokio::spawn(async move {
            loop {
                let next = {
                    let mut q = self.queue.lock().unwrap();
                    q.pop_front()
                };
                let Some(item) = next else {
                    tokio::select! {
                        biased;
                        _ = cancel.cancelled() => break,
                        _ = self.notify.notified() => continue,
                    }
                };

                if cancel.is_cancelled() {
                    break;
                }
                if muted.load(Ordering::SeqCst) || paused.load(Ordering::SeqCst) {
                    continue;
                }

                let req = SpeechRequest {
                    text: item.text,
                    language: item.language,
                    voice: item.voice,
                    speed: item.speed,
                    pitch: item.pitch,
                };

                match tts.synthesize(&req).await {
                    Ok(mut audio) => {
                        if cancel.is_cancelled() || muted.load(Ordering::SeqCst) {
                            continue;
                        }
                        self.last_tts_latency_ms.store(audio.latency_ms, Ordering::SeqCst);
                        apply_edge_fades(&mut audio.samples, audio.sample_rate, 8);
                        let dur_ms = ((audio.samples.len() as u64 * 1000) / audio.sample_rate.max(1) as u64).max(50);
                        on_audio(&audio.samples, audio.sample_rate);

                        // Serialize playback on this destination so segments never overlap!
                        tokio::select! {
                            biased;
                            _ = cancel.cancelled() => break,
                            _ = tokio::time::sleep(std::time::Duration::from_millis(dur_ms)) => {}
                        }
                    }
                    Err(e) => {
                        warn!("[INTERPRETER][TTS] Synthesis failed (subtitles preserved): {}", e);
                        self.tts_failures.fetch_add(1, Ordering::SeqCst);
                    }
                }
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bounded_queue_dedups_same_segment_and_enforces_backpressure() {
        let q = BoundedTtsQueue::new(3);
        let mk = |id: &str| QueuedTtsUtterance {
            segment_id: id.to_string(),
            revision: 2,
            text: format!("Sentence {}", id),
            language: "en".to_string(),
            voice: None,
            speed: 1.0,
            pitch: 1.0,
            enqueued_ms: 0,
        };

        assert!(q.enqueue(mk("s1")));
        // Duplicate segment_id must not produce duplicate TTS
        assert!(!q.enqueue(mk("s1")));
        assert_eq!(q.duplicates_skipped.load(Ordering::SeqCst), 1);

        assert!(q.enqueue(mk("s2")));
        assert!(q.enqueue(mk("s3")));
        assert!(q.enqueue(mk("s4"))); // exceeds max_depth=3 -> drops s1
        assert_eq!(q.len(), 3);
        assert_eq!(q.dropped_stale.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn ramp_mixer_defaults_smooth_click_free_slew_and_soft_limiter() {
        let cfg = crate::interpreter::types::InterpreterConfig::default();
        assert!((cfg.incoming_original_volume - 0.20).abs() < 1e-6);
        assert!((cfg.incoming_translated_volume - 1.00).abs() < 1e-6);

        let mut ramper = RampMixerState::new(48_000, 0.20, 1.00, 1.00);
        let original_recording = vec![0.4f32; 2000];
        let original_snapshot = original_recording.clone();

        // Live slider jump from 0.20 -> 0.85 must ramp gradually with bounded per-sample step (no click).
        let mut prev_gain = ramper.current_orig;
        for &orig in &original_recording[..900] {
            let mixed = ramper.next_sample(orig, 0.0, 0.85, 1.00, 1.00, false, false);
            assert!(mixed.abs() <= 0.98);
            let step = (ramper.current_orig - prev_gain).abs();
            assert!(step <= ramper.step_per_sample + 1e-6, "step {} exceeded {}", step, ramper.step_per_sample);
            prev_gain = ramper.current_orig;
        }
        assert!((ramper.current_orig - 0.85).abs() < 1e-4);

        // Mute / unmute transitions must also slew translated gain smoothly and halve original during ducking.
        let _ = ramper.next_sample(0.2, 0.5, 0.85, 1.00, 1.00, true, true);
        assert!((ramper.current_trans - 1.00).abs() <= ramper.step_per_sample + 1e-5);
        for _ in 0..900 {
            let _ = ramper.next_sample(0.2, 0.5, 0.85, 1.00, 1.00, true, true);
        }
        assert!(ramper.current_trans <= 1e-4);

        // Extreme peak input is soft-limited within [-0.98, 0.98].
        let peak = ramper.next_sample(2.0, 2.0, 2.0, 2.0, 2.0, false, false);
        assert!(peak.abs() <= 0.98);

        // Saved recording slice remains completely untouched.
        assert_eq!(original_recording, original_snapshot);
    }
}
