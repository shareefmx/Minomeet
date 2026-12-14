// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

//! Deterministic live audio segmentation engine (`SegmentCutter`).
//!
//! Operates on 30 ms (480-sample @ 16 kHz mono `f32`) VAD-annotated frames for
//! microphone ("You") and system audio ("Remote") streams independently before
//! mixing, finalizing segments on pause, speaker change, max segment safety cap,
//! or recording stop while preserving pre/post roll and emitting ~1 s partials.

use serde::{Deserialize, Serialize};
use std::collections::{HashMap, VecDeque};

pub const VAD_SAMPLE_RATE_HZ: u32 = 16_000;
pub const VAD_FRAME_MS: u32 = 30;
pub const VAD_FRAME_SAMPLES: usize = 480; // 16000 * 30 / 1000

pub const MIN_SPEECH_OPEN_MS: u32 = 250;
pub const PRE_ROLL_MS: u32 = 200;
pub const PRE_ROLL_SAMPLES: usize = 3_200; // 200ms @ 16kHz
pub const POST_ROLL_MS: u32 = 300;
pub const POST_ROLL_FRAMES: usize = 10; // 300ms / 30ms

pub const MAX_LEN_SEARCH_WINDOW_MS: u32 = 3_000;
pub const MAX_LEN_QUIET_WINDOW_MS: u32 = 200;
pub const MAX_LEN_OVERLAP_CARRY_MS: u32 = 300;
pub const MAX_LEN_OVERLAP_CARRY_SAMPLES: usize = 4_800; // 300ms @ 16kHz

pub const MIN_TAIL_MERGE_MS: u32 = 400;
pub const SPEAKER_CHANGE_MIN_OTHER_SPEECH_MS: u32 = 300;
pub const SPEAKER_CHANGE_MIN_PREV_QUIET_MS: u32 = 300;
pub const DEFAULT_PARTIAL_INTERVAL_MS: u32 = 800;
pub const MIN_PARTIAL_INTERVAL_MS: u32 = 700;
pub const MAX_PARTIAL_INTERVAL_MS: u32 = 1_000;
pub const PARTIAL_MAX_WINDOW_MS: u32 = 15_000;
const CANDIDATE_SILENCE_DISCARD_MS: u32 = 90;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum SpeakerSource {
    You,
    Remote,
    Combined,
}

impl SpeakerSource {
    pub fn internal_tag(self) -> &'static str {
        match self {
            SpeakerSource::You => "You",
            SpeakerSource::Remote => "Remote",
            SpeakerSource::Combined => "Audio",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum CloseReason {
    Silence,
    SpeakerChange,
    MaxLength,
    Flush,
}

impl CloseReason {
    pub fn as_str(self) -> &'static str {
        match self {
            CloseReason::Silence => "silence",
            CloseReason::SpeakerChange => "speaker_change",
            CloseReason::MaxLength => "max_length",
            CloseReason::Flush => "flush",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum SegmentWorkKind {
    Open,
    Partial,
    Final,
}

#[derive(Debug, Clone)]
pub struct SegmentWorkItem {
    pub kind: SegmentWorkKind,
    pub segment_id: String,
    pub sequence_id: u64,
    /// Strictly monotonically increasing per-segment revision (0 on Open, 1.. on Partial/Final).
    pub revision: u64,
    pub start_ms: u64,
    pub end_ms: u64,
    pub source: SpeakerSource,
    pub samples: Vec<f32>,
    pub sample_rate: u32,
    pub close_reason: Option<CloseReason>,
    /// If set, this finalized short (< 400 ms) tail should be appended into `merge_with_segment_id`.
    pub merge_with_segment_id: Option<String>,
    pub core_speech_ms: u32,
    /// True when this segment starts with carry-over overlap from a MaxLength split.
    pub overlap_carried: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SegmentCutterConfig {
    pub pause_ms: u32,
    pub max_seg_ms: u32,
    pub speaker_change_cut: bool,
    pub partial_interval_ms: u32,
}

impl Default for SegmentCutterConfig {
    fn default() -> Self {
        Self {
            pause_ms: 2_000,
            max_seg_ms: 15_000,
            speaker_change_cut: true,
            partial_interval_ms: DEFAULT_PARTIAL_INTERVAL_MS,
        }
    }
}

impl SegmentCutterConfig {
    pub fn sanitized(mut self) -> Self {
        self.pause_ms = self.pause_ms.clamp(1_000, 3_000);
        self.max_seg_ms = self.max_seg_ms.clamp(8_000, 30_000);
        if self.partial_interval_ms == 0 {
            self.partial_interval_ms = DEFAULT_PARTIAL_INTERVAL_MS;
        } else {
            self.partial_interval_ms = self
                .partial_interval_ms
                .clamp(MIN_PARTIAL_INTERVAL_MS, MAX_PARTIAL_INTERVAL_MS);
        }
        self
    }
}

/// Extension hook for speaker-change detection (e.g. future multi-speaker acoustic diarization).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SpeakerTurnEvent {
    None,
    Switch {
        from: SpeakerSource,
        to: SpeakerSource,
    },
    Overlap {
        additional: SpeakerSource,
    },
}

pub trait SpeakerChangeDetector: Send {
    fn evaluate(
        &mut self,
        open_primary: Option<SpeakerSource>,
        mic_speech: bool,
        sys_speech: bool,
        frame_ms: u32,
    ) -> SpeakerTurnEvent;

    fn reset(&mut self);
}

#[derive(Debug, Default)]
pub struct DualStreamSpeakerChangeDetector {
    mic_speech_ms: u32,
    mic_quiet_ms: u32,
    sys_speech_ms: u32,
    sys_quiet_ms: u32,
}

impl DualStreamSpeakerChangeDetector {
    pub fn new() -> Self {
        Self::default()
    }
}

impl SpeakerChangeDetector for DualStreamSpeakerChangeDetector {
    fn evaluate(
        &mut self,
        open_primary: Option<SpeakerSource>,
        mic_speech: bool,
        sys_speech: bool,
        frame_ms: u32,
    ) -> SpeakerTurnEvent {
        if mic_speech {
            self.mic_speech_ms = self.mic_speech_ms.saturating_add(frame_ms);
            self.mic_quiet_ms = 0;
        } else {
            self.mic_quiet_ms = self.mic_quiet_ms.saturating_add(frame_ms);
            self.mic_speech_ms = 0;
        }

        if sys_speech {
            self.sys_speech_ms = self.sys_speech_ms.saturating_add(frame_ms);
            self.sys_quiet_ms = 0;
        } else {
            self.sys_quiet_ms = self.sys_quiet_ms.saturating_add(frame_ms);
            self.sys_speech_ms = 0;
        }

        match open_primary {
            Some(SpeakerSource::You) if self.sys_speech_ms >= SPEAKER_CHANGE_MIN_OTHER_SPEECH_MS => {
                if self.mic_quiet_ms >= SPEAKER_CHANGE_MIN_PREV_QUIET_MS {
                    SpeakerTurnEvent::Switch {
                        from: SpeakerSource::You,
                        to: SpeakerSource::Remote,
                    }
                } else {
                    SpeakerTurnEvent::Overlap {
                        additional: SpeakerSource::Remote,
                    }
                }
            }
            Some(SpeakerSource::Remote) if self.mic_speech_ms >= SPEAKER_CHANGE_MIN_OTHER_SPEECH_MS => {
                if self.sys_quiet_ms >= SPEAKER_CHANGE_MIN_PREV_QUIET_MS {
                    SpeakerTurnEvent::Switch {
                        from: SpeakerSource::Remote,
                        to: SpeakerSource::You,
                    }
                } else {
                    SpeakerTurnEvent::Overlap {
                        additional: SpeakerSource::You,
                    }
                }
            }
            _ => SpeakerTurnEvent::None,
        }
    }

    fn reset(&mut self) {
        *self = Self::default();
    }
}

#[derive(Debug, Clone)]
struct BufferedFrame {
    samples: Vec<f32>,
    is_speech: bool,
    start_ms: u64,
}

#[derive(Debug, Clone)]
struct CandidateSpeech {
    frames: Vec<BufferedFrame>,
    pre_roll_samples: Vec<f32>,
    pre_roll_ms: u64,
    speech_ms: u32,
    silence_ms: u32,
}

#[derive(Debug, Clone)]
struct OpenSegment {
    segment_id: String,
    sequence_id: u64,
    revision: u64,
    start_ms: u64,
    prefix_samples: Vec<f32>,
    overlap_carried: bool,
    frames: Vec<BufferedFrame>,
    silence_ms: u32,
    speech_frames_count: u32,
    last_partial_at_ms: u64,
}

impl OpenSegment {
    fn accumulated_ms(&self) -> u32 {
        (self.frames.len() as u32) * VAD_FRAME_MS
    }

    fn last_speech_index(&self) -> Option<usize> {
        self.frames.iter().rposition(|f| f.is_speech)
    }

    fn build_samples(&self, end_frame_exclusive: usize) -> (Vec<f32>, u64) {
        let clamped_end = end_frame_exclusive.min(self.frames.len());
        let total_samples =
            self.prefix_samples.len() + clamped_end * VAD_FRAME_SAMPLES;
        let mut out = Vec::with_capacity(total_samples);
        out.extend_from_slice(&self.prefix_samples);
        for frame in &self.frames[..clamped_end] {
            out.extend_from_slice(&frame.samples);
        }
        let end_ms = if clamped_end == 0 {
            self.start_ms
        } else {
            self.frames[clamped_end - 1].start_ms + VAD_FRAME_MS as u64
        };
        (out, end_ms)
    }

    /// Build a bounded trailing audio window (10–15 s) for cheap incremental partial decoding.
    fn build_partial_samples(&self, max_window_ms: u32) -> (Vec<f32>, u64) {
        let total_frames = self.frames.len();
        let max_frames = ((max_window_ms / VAD_FRAME_MS) as usize).max(1);
        if total_frames <= max_frames {
            return self.build_samples(total_frames);
        }
        let start_frame = total_frames - max_frames;
        let mut out = Vec::with_capacity(max_frames * VAD_FRAME_SAMPLES);
        for frame in &self.frames[start_frame..] {
            out.extend_from_slice(&frame.samples);
        }
        let end_ms = self.frames[total_frames - 1].start_ms + VAD_FRAME_MS as u64;
        (out, end_ms)
    }

    /// Find the split index inside the last 3000ms having the quietest 200ms RMS window.
    fn find_quietest_split_frame(&self) -> usize {
        let total = self.frames.len();
        if total <= 2 {
            return total.max(1);
        }
        let search_frames = (MAX_LEN_SEARCH_WINDOW_MS / VAD_FRAME_MS) as usize;
        let search_start = total.saturating_sub(search_frames).max(1);
        let quiet_window_frames =
            ((MAX_LEN_QUIET_WINDOW_MS + VAD_FRAME_MS - 1) / VAD_FRAME_MS) as usize; // 7 frames = 210ms

        if total - search_start <= quiet_window_frames {
            return total;
        }

        let mut best_center = total;
        let mut best_energy = f64::INFINITY;

        for win_start in search_start..=(total - quiet_window_frames) {
            let win_end = win_start + quiet_window_frames;
            let mut sum_sq = 0.0_f64;
            let mut sample_count = 0usize;
            for f in &self.frames[win_start..win_end] {
                for &s in &f.samples {
                    let v = s as f64;
                    sum_sq += v * v;
                }
                sample_count += f.samples.len();
            }
            let rms = if sample_count == 0 {
                0.0
            } else {
                (sum_sq / sample_count as f64).sqrt()
            };
            if rms <= best_energy {
                best_energy = rms;
                best_center = win_start + quiet_window_frames / 2;
            }
        }

        best_center.clamp(1, total)
    }
}

#[derive(Debug)]
struct SourceState {
    #[allow(dead_code)]
    source: SpeakerSource,
    pre_roll: VecDeque<f32>,
    candidate: Option<CandidateSpeech>,
    open: Option<OpenSegment>,
}

impl SourceState {
    fn new(source: SpeakerSource) -> Self {
        Self {
            source,
            pre_roll: VecDeque::with_capacity(PRE_ROLL_SAMPLES + VAD_FRAME_SAMPLES),
            candidate: None,
            open: None,
        }
    }

    fn push_pre_roll(&mut self, samples: &[f32]) {
        for &s in samples {
            if self.pre_roll.len() >= PRE_ROLL_SAMPLES {
                self.pre_roll.pop_front();
            }
            self.pre_roll.push_back(s);
        }
    }

    fn take_pre_roll(&mut self) -> Vec<f32> {
        let vec: Vec<f32> = self.pre_roll.iter().copied().collect();
        self.pre_roll.clear();
        vec
    }
}

#[derive(Debug, Clone)]
struct LastFinalizedInfo {
    segment_id: String,
    source: SpeakerSource,
}

pub struct SegmentCutter {
    config: SegmentCutterConfig,
    speaker_detector: Box<dyn SpeakerChangeDetector>,
    sources: HashMap<SpeakerSource, SourceState>,
    primary_source: Option<SpeakerSource>,
    active_timeline_ms: u64,
    paused: bool,
    next_segment_seq: u64,
    last_finalized: Option<LastFinalizedInfo>,
}

impl SegmentCutter {
    pub fn new(config: SegmentCutterConfig) -> Self {
        Self::with_detector(config, Box::new(DualStreamSpeakerChangeDetector::new()))
    }

    pub fn with_detector(
        config: SegmentCutterConfig,
        speaker_detector: Box<dyn SpeakerChangeDetector>,
    ) -> Self {
        let mut sources = HashMap::new();
        sources.insert(SpeakerSource::You, SourceState::new(SpeakerSource::You));
        sources.insert(
            SpeakerSource::Remote,
            SourceState::new(SpeakerSource::Remote),
        );
        sources.insert(
            SpeakerSource::Combined,
            SourceState::new(SpeakerSource::Combined),
        );

        Self {
            config: config.sanitized(),
            speaker_detector,
            sources,
            primary_source: None,
            active_timeline_ms: 0,
            paused: false,
            next_segment_seq: 1,
            last_finalized: None,
        }
    }

    pub fn config(&self) -> SegmentCutterConfig {
        self.config
    }

    pub fn active_timeline_ms(&self) -> u64 {
        self.active_timeline_ms
    }

    pub fn is_paused(&self) -> bool {
        self.paused
    }

    /// Update pause state. Entering pause flushes open segments cleanly and freezes timeline.
    pub fn set_paused(&mut self, paused: bool) -> Vec<SegmentWorkItem> {
        if self.paused == paused {
            return Vec::new();
        }
        self.paused = paused;
        if paused {
            self.speaker_detector.reset();
            self.flush()
        } else {
            Vec::new()
        }
    }

    fn alloc_segment_ids(&mut self) -> (String, u64) {
        let seq = self.next_segment_seq;
        self.next_segment_seq += 1;
        (format!("seg_{}", seq), seq)
    }

    fn current_open_primary(&self) -> Option<SpeakerSource> {
        if let Some(primary) = self.primary_source {
            if self.sources.get(&primary).and_then(|s| s.open.as_ref()).is_some() {
                return Some(primary);
            }
        }
        let you_open = self
            .sources
            .get(&SpeakerSource::You)
            .and_then(|s| s.open.as_ref());
        let remote_open = self
            .sources
            .get(&SpeakerSource::Remote)
            .and_then(|s| s.open.as_ref());
        match (you_open, remote_open) {
            (Some(y), Some(r)) => {
                if y.start_ms <= r.start_ms {
                    Some(SpeakerSource::You)
                } else {
                    Some(SpeakerSource::Remote)
                }
            }
            (Some(_), None) => Some(SpeakerSource::You),
            (None, Some(_)) => Some(SpeakerSource::Remote),
            (None, None) => None,
        }
    }

    /// Push one paired 30ms (480-sample @ 16kHz) frame from mic and system audio.
    pub fn push_frame(
        &mut self,
        mic_frame: &[f32],
        mic_is_speech: bool,
        sys_frame: &[f32],
        sys_is_speech: bool,
    ) -> Vec<SegmentWorkItem> {
        if self.paused {
            return Vec::new();
        }

        let frame_start_ms = self.active_timeline_ms;
        self.active_timeline_ms = self.active_timeline_ms.saturating_add(VAD_FRAME_MS as u64);

        let mut emitted: Vec<SegmentWorkItem> = Vec::new();

        if !self.config.speaker_change_cut {
            let mixed = mix_16k_frame(mic_frame, sys_frame);
            let combined_speech = mic_is_speech || sys_is_speech;
            self.process_source_frame(
                SpeakerSource::Combined,
                &mixed,
                combined_speech,
                frame_start_ms,
                &mut emitted,
            );
        } else {
            let open_primary = self.current_open_primary();
            let turn_event = self.speaker_detector.evaluate(
                open_primary,
                mic_is_speech,
                sys_is_speech,
                VAD_FRAME_MS,
            );

            self.process_source_frame(
                SpeakerSource::You,
                mic_frame,
                mic_is_speech,
                frame_start_ms,
                &mut emitted,
            );
            self.process_source_frame(
                SpeakerSource::Remote,
                sys_frame,
                sys_is_speech,
                frame_start_ms,
                &mut emitted,
            );

            if let SpeakerTurnEvent::Switch { from, to } = turn_event {
                if let Some(final_item) =
                    self.finalize_source_open(from, CloseReason::SpeakerChange, true)
                {
                    emitted.push(final_item);
                }
                self.primary_source = Some(to);
            } else {
                let _ = turn_event; // Overlap keeps both streams open independently
            }
        }

        // Order items deterministically by (start_ms, kind priority, sequence_id)
        sort_and_coalesce_emitted(&mut emitted);
        emitted
    }

    /// Push multiple consecutive 30ms frames cleanly.
    pub fn push_frames(
        &mut self,
        mic_frames: &[(Vec<f32>, bool)],
        sys_frames: &[(Vec<f32>, bool)],
    ) -> Vec<SegmentWorkItem> {
        let count = mic_frames.len().max(sys_frames.len());
        let silence = vec![0.0f32; VAD_FRAME_SAMPLES];
        let mut all = Vec::new();
        for i in 0..count {
            let (m_buf, m_sp) = mic_frames
                .get(i)
                .map(|(b, s)| (b.as_slice(), *s))
                .unwrap_or((silence.as_slice(), false));
            let (s_buf, s_sp) = sys_frames
                .get(i)
                .map(|(b, s)| (b.as_slice(), *s))
                .unwrap_or((silence.as_slice(), false));
            all.extend(self.push_frame(m_buf, m_sp, s_buf, s_sp));
        }
        all
    }

    /// Flush all remaining open speech segments on recording Stop (or Pause).
    pub fn flush(&mut self) -> Vec<SegmentWorkItem> {
        let mut flushed = Vec::new();
        for source in [
            SpeakerSource::You,
            SpeakerSource::Remote,
            SpeakerSource::Combined,
        ] {
            // If there was a candidate that hadn't hit 250ms yet, discard transient noise (< 250ms).
            if let Some(st) = self.sources.get_mut(&source) {
                st.candidate = None;
            }
            if let Some(item) = self.finalize_source_open(source, CloseReason::Flush, true) {
                flushed.push(item);
            }
        }
        sort_and_coalesce_emitted(&mut flushed);
        flushed
    }

    fn process_source_frame(
        &mut self,
        source: SpeakerSource,
        frame_samples: &[f32],
        is_speech: bool,
        frame_start_ms: u64,
        out: &mut Vec<SegmentWorkItem>,
    ) {
        let samples_owned = normalize_frame_len(frame_samples);
        let pause_ms = self.config.pause_ms;
        let max_seg_ms = self.config.max_seg_ms;
        let partial_interval_ms = self.config.partial_interval_ms as u64;

        let has_open = self
            .sources
            .get(&source)
            .and_then(|s| s.open.as_ref())
            .is_some();

        if has_open {
            enum OpenAction {
                None,
                Partial(SegmentWorkItem),
                ClosePause,
                SplitMaxLen,
            }

            let action = {
                let state = self.sources.get_mut(&source).unwrap();
                let open = state.open.as_mut().unwrap();
                open.frames.push(BufferedFrame {
                    samples: samples_owned,
                    is_speech,
                    start_ms: frame_start_ms,
                });
                if is_speech {
                    open.silence_ms = 0;
                    open.speech_frames_count += 1;
                } else {
                    open.silence_ms = open.silence_ms.saturating_add(VAD_FRAME_MS);
                }

                let now_ms = frame_start_ms + VAD_FRAME_MS as u64;
                if open.silence_ms >= pause_ms {
                    OpenAction::ClosePause
                } else if open.accumulated_ms() >= max_seg_ms {
                    OpenAction::SplitMaxLen
                } else if now_ms.saturating_sub(open.last_partial_at_ms) >= partial_interval_ms {
                    open.last_partial_at_ms = now_ms;
                    open.revision = open.revision.saturating_add(1);
                    let (samples, end_ms) = open.build_partial_samples(PARTIAL_MAX_WINDOW_MS);
                    OpenAction::Partial(SegmentWorkItem {
                        kind: SegmentWorkKind::Partial,
                        segment_id: open.segment_id.clone(),
                        sequence_id: open.sequence_id,
                        revision: open.revision,
                        start_ms: open.start_ms,
                        end_ms,
                        source,
                        samples,
                        sample_rate: VAD_SAMPLE_RATE_HZ,
                        close_reason: None,
                        merge_with_segment_id: None,
                        core_speech_ms: open.speech_frames_count * VAD_FRAME_MS,
                        overlap_carried: open.overlap_carried,
                    })
                } else {
                    OpenAction::None
                }
            };

            match action {
                OpenAction::None => {}
                OpenAction::Partial(item) => out.push(item),
                OpenAction::ClosePause => {
                    if let Some(final_item) =
                        self.finalize_source_open(source, CloseReason::Silence, true)
                    {
                        out.push(final_item);
                    }
                }
                OpenAction::SplitMaxLen => {
                    self.split_source_at_quiet_window(source, out);
                }
            }
            return;
        }

        // Not open: handle Candidate accumulation or idle pre_roll
        let should_promote = {
            let state = self.sources.get_mut(&source).unwrap();
            if let Some(ref mut cand) = state.candidate {
                cand.frames.push(BufferedFrame {
                    samples: samples_owned.clone(),
                    is_speech,
                    start_ms: frame_start_ms,
                });
                if is_speech {
                    cand.speech_ms = cand.speech_ms.saturating_add(VAD_FRAME_MS);
                    cand.silence_ms = 0;
                } else {
                    cand.silence_ms = cand.silence_ms.saturating_add(VAD_FRAME_MS);
                }

                if cand.speech_ms >= MIN_SPEECH_OPEN_MS {
                    true
                } else if cand.silence_ms >= CANDIDATE_SILENCE_DISCARD_MS {
                    // Brief transient noise (< 250ms) discarded back into pre-roll
                    let discarded = state.candidate.take().unwrap();
                    for f in discarded.frames {
                        state.push_pre_roll(&f.samples);
                    }
                    false
                } else {
                    false
                }
            } else if is_speech {
                let pre_roll_samples = state.take_pre_roll();
                let pre_roll_ms =
                    ((pre_roll_samples.len() as u64) * 1000) / VAD_SAMPLE_RATE_HZ as u64;
                state.candidate = Some(CandidateSpeech {
                    frames: vec![BufferedFrame {
                        samples: samples_owned,
                        is_speech: true,
                        start_ms: frame_start_ms,
                    }],
                    pre_roll_samples,
                    pre_roll_ms,
                    speech_ms: VAD_FRAME_MS,
                    silence_ms: 0,
                });
                false
            } else {
                state.push_pre_roll(&samples_owned);
                false
            }
        };

        if should_promote {
            let (segment_id, sequence_id) = self.alloc_segment_ids();
            let state = self.sources.get_mut(&source).unwrap();
            let cand = state.candidate.take().unwrap();
            let first_frame_ms = cand
                .frames
                .first()
                .map(|f| f.start_ms)
                .unwrap_or(frame_start_ms);
            let start_ms = first_frame_ms.saturating_sub(cand.pre_roll_ms);
            let speech_frames_count = cand.frames.iter().filter(|f| f.is_speech).count() as u32;
            let open = OpenSegment {
                segment_id: segment_id.clone(),
                sequence_id,
                revision: 0,
                start_ms,
                prefix_samples: cand.pre_roll_samples,
                overlap_carried: false,
                frames: cand.frames,
                silence_ms: cand.silence_ms,
                speech_frames_count,
                last_partial_at_ms: frame_start_ms + VAD_FRAME_MS as u64,
            };
            state.open = Some(open);
            if self.primary_source.is_none() {
                self.primary_source = Some(source);
            }

            out.push(SegmentWorkItem {
                kind: SegmentWorkKind::Open,
                segment_id,
                sequence_id,
                revision: 0,
                start_ms,
                end_ms: frame_start_ms + VAD_FRAME_MS as u64,
                source,
                samples: Vec::new(),
                sample_rate: VAD_SAMPLE_RATE_HZ,
                close_reason: None,
                merge_with_segment_id: None,
                core_speech_ms: speech_frames_count * VAD_FRAME_MS,
                overlap_carried: false,
            });
        }
    }

    fn split_source_at_quiet_window(
        &mut self,
        source: SpeakerSource,
        out: &mut Vec<SegmentWorkItem>,
    ) {
        let (split_idx, prefix, frames, old_segment_id, old_seq, old_revision, old_overlap, old_start_ms) = {
            let state = self.sources.get_mut(&source).unwrap();
            let open = match state.open.take() {
                Some(o) => o,
                None => return,
            };
            let split_idx = open.find_quietest_split_frame();
            (
                split_idx,
                open.prefix_samples,
                open.frames,
                open.segment_id,
                open.sequence_id,
                open.revision,
                open.overlap_carried,
                open.start_ms,
            )
        };

        let left_frames: Vec<BufferedFrame> = frames[..split_idx].to_vec();
        let right_frames: Vec<BufferedFrame> = frames[split_idx..].to_vec();

        let left_speech_frames = left_frames.iter().filter(|f| f.is_speech).count() as u32;
        let left_end_ms = left_frames
            .last()
            .map(|f| f.start_ms + VAD_FRAME_MS as u64)
            .unwrap_or(old_start_ms);

        let mut left_samples =
            Vec::with_capacity(prefix.len() + left_frames.len() * VAD_FRAME_SAMPLES);
        left_samples.extend_from_slice(&prefix);
        for f in &left_frames {
            left_samples.extend_from_slice(&f.samples);
        }

        // Carry 300ms overlap context into the next segment.
        let carry_start = left_samples
            .len()
            .saturating_sub(MAX_LEN_OVERLAP_CARRY_SAMPLES);
        let carry_over = left_samples[carry_start..].to_vec();

        out.push(SegmentWorkItem {
            kind: SegmentWorkKind::Final,
            segment_id: old_segment_id.clone(),
            sequence_id: old_seq,
            revision: old_revision.saturating_add(1),
            start_ms: old_start_ms,
            end_ms: left_end_ms,
            source,
            samples: left_samples,
            sample_rate: VAD_SAMPLE_RATE_HZ,
            close_reason: Some(CloseReason::MaxLength),
            merge_with_segment_id: None,
            core_speech_ms: left_speech_frames * VAD_FRAME_MS,
            overlap_carried: old_overlap,
        });
        self.last_finalized = Some(LastFinalizedInfo {
            segment_id: old_segment_id,
            source,
        });

        // Open continuation segment cleanly with carry-over + post-cut frames.
        let (new_segment_id, new_seq) = self.alloc_segment_ids();
        let new_start_ms = right_frames
            .first()
            .map(|f| f.start_ms)
            .unwrap_or(left_end_ms);
        let right_speech_frames = right_frames.iter().filter(|f| f.is_speech).count() as u32;
        let mut right_silence_ms = 0u32;
        for f in right_frames.iter().rev() {
            if f.is_speech {
                break;
            }
            right_silence_ms = right_silence_ms.saturating_add(VAD_FRAME_MS);
        }
        let now_ms = right_frames
            .last()
            .map(|f| f.start_ms + VAD_FRAME_MS as u64)
            .unwrap_or(new_start_ms);

        self.sources.get_mut(&source).unwrap().open = Some(OpenSegment {
            segment_id: new_segment_id.clone(),
            sequence_id: new_seq,
            revision: 0,
            start_ms: new_start_ms,
            prefix_samples: carry_over,
            overlap_carried: true,
            frames: right_frames,
            silence_ms: right_silence_ms,
            speech_frames_count: right_speech_frames,
            last_partial_at_ms: now_ms,
        });

        out.push(SegmentWorkItem {
            kind: SegmentWorkKind::Open,
            segment_id: new_segment_id,
            sequence_id: new_seq,
            revision: 0,
            start_ms: new_start_ms,
            end_ms: now_ms,
            source,
            samples: Vec::new(),
            sample_rate: VAD_SAMPLE_RATE_HZ,
            close_reason: None,
            merge_with_segment_id: None,
            core_speech_ms: right_speech_frames * VAD_FRAME_MS,
            overlap_carried: true,
        });
    }

    fn finalize_source_open(
        &mut self,
        source: SpeakerSource,
        reason: CloseReason,
        apply_post_roll_trim: bool,
    ) -> Option<SegmentWorkItem> {
        let open = {
            let st = self.sources.get_mut(&source)?;
            st.open.take()?
        };
        if self.primary_source == Some(source) {
            self.primary_source = None;
        }

        if open.frames.is_empty() {
            return None;
        }

        // Trim silence beyond POST_ROLL_MS (300ms) after last speech frame so STT never chews 2s of dead air.
        let end_frame_exclusive = if apply_post_roll_trim {
            match open.last_speech_index() {
                Some(last_sp) => (last_sp + 1 + POST_ROLL_FRAMES).min(open.frames.len()),
                None => open.frames.len(),
            }
        } else {
            open.frames.len()
        };

        let (samples, end_ms) = open.build_samples(end_frame_exclusive);
        let core_speech_ms = open.speech_frames_count * VAD_FRAME_MS;
        let speech_span_ms = match (
            open.frames.iter().position(|f| f.is_speech),
            open.last_speech_index(),
        ) {
            (Some(first_sp), Some(last_sp)) => {
                ((last_sp - first_sp + 1) as u32) * VAD_FRAME_MS
            }
            _ => core_speech_ms,
        };

        // Preserve leftover trailing silence in pre_roll for any subsequent speech burst.
        if let Some(st) = self.sources.get_mut(&source) {
            for f in &open.frames[end_frame_exclusive..] {
                st.push_pre_roll(&f.samples);
            }
        }

        let merge_with_segment_id = if speech_span_ms < MIN_TAIL_MERGE_MS
            && reason != CloseReason::SpeakerChange
        {
            self.last_finalized
                .as_ref()
                .filter(|prev| prev.source == source)
                .map(|prev| prev.segment_id.clone())
        } else {
            None
        };

        if merge_with_segment_id.is_none() {
            self.last_finalized = Some(LastFinalizedInfo {
                segment_id: open.segment_id.clone(),
                source,
            });
        }

        let mut final_item = Some(SegmentWorkItem {
            kind: SegmentWorkKind::Final,
            segment_id: open.segment_id,
            sequence_id: open.sequence_id,
            revision: open.revision.saturating_add(1),
            start_ms: open.start_ms,
            end_ms,
            source,
            samples,
            sample_rate: VAD_SAMPLE_RATE_HZ,
            close_reason: Some(reason),
            merge_with_segment_id,
            core_speech_ms: speech_span_ms,
            overlap_carried: open.overlap_carried,
        });
        final_item.take()
    }
}

fn normalize_frame_len(samples: &[f32]) -> Vec<f32> {
    if samples.len() == VAD_FRAME_SAMPLES {
        samples.to_vec()
    } else if samples.len() > VAD_FRAME_SAMPLES {
        samples[..VAD_FRAME_SAMPLES].to_vec()
    } else {
        let mut out = Vec::with_capacity(VAD_FRAME_SAMPLES);
        out.extend_from_slice(samples);
        out.resize(VAD_FRAME_SAMPLES, 0.0);
        out
    }
}

fn mix_16k_frame(mic: &[f32], sys: &[f32]) -> Vec<f32> {
    let mut out = Vec::with_capacity(VAD_FRAME_SAMPLES);
    for i in 0..VAD_FRAME_SAMPLES {
        let m = mic.get(i).copied().unwrap_or(0.0);
        let s = sys.get(i).copied().unwrap_or(0.0);
        out.push((m + s).clamp(-1.0, 1.0));
    }
    out
}

/// Sort emitted items deterministically by start timestamp and fold same-batch <400ms tails.
fn sort_and_coalesce_emitted(items: &mut Vec<SegmentWorkItem>) {
    items.sort_by_key(|item| {
        let kind_rank = match item.kind {
            SegmentWorkKind::Final => 0u8,
            SegmentWorkKind::Open => 1u8,
            SegmentWorkKind::Partial => 2u8,
        };
        (item.start_ms, kind_rank, item.sequence_id)
    });

    // If a short (<400ms) tail and its target previous Final segment both appear in the same batch,
    // physically concatenate them right here.
    let mut i = 0;
    while i < items.len() {
        if items[i].kind == SegmentWorkKind::Final {
            if let Some(target_id) = items[i].merge_with_segment_id.clone() {
                if let Some(target_idx) = items[..i]
                    .iter()
                    .rposition(|prev| prev.kind == SegmentWorkKind::Final && prev.segment_id == target_id)
                {
                    let tail = items.remove(i);
                    items[target_idx].samples.extend_from_slice(&tail.samples);
                    items[target_idx].end_ms = items[target_idx].end_ms.max(tail.end_ms);
                    items[target_idx].core_speech_ms = items[target_idx]
                        .core_speech_ms
                        .saturating_add(tail.core_speech_ms);
                    continue;
                }
            }
        }
        i += 1;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn speech_frame(amp: f32) -> (Vec<f32>, bool) {
        (vec![amp; VAD_FRAME_SAMPLES], true)
    }

    fn silence_frame() -> (Vec<f32>, bool) {
        (vec![0.0; VAD_FRAME_SAMPLES], false)
    }

    fn push_mic(
        cutter: &mut SegmentCutter,
        count: usize,
        amp: f32,
        is_speech: bool,
    ) -> Vec<SegmentWorkItem> {
        let mut out = Vec::new();
        for _ in 0..count {
            let frame = if is_speech {
                speech_frame(amp)
            } else {
                silence_frame()
            };
            let sil = silence_frame();
            out.extend(cutter.push_frame(&frame.0, frame.1, &sil.0, false));
        }
        out
    }

    #[test]
    fn ignores_transient_noise_under_250ms() {
        let mut cutter = SegmentCutter::new(SegmentCutterConfig::default());
        let mut out = Vec::new();
        // 7 frames = 210ms (< 250ms) then 300ms silence
        out.extend(push_mic(&mut cutter, 7, 0.3, true));
        out.extend(push_mic(&mut cutter, 10, 0.0, false));
        out.extend(cutter.flush());
        assert!(out.is_empty(), "Transient < 250ms noise must not open or emit any segment");
    }

    #[test]
    fn closes_on_configured_pause_durations_1000_1500_2000_3000() {
        for pause_ms in [1000u32, 1500, 2000, 3000] {
            let mut cutter = SegmentCutter::new(SegmentCutterConfig {
                pause_ms,
                max_seg_ms: 15_000,
                speaker_change_cut: true,
                partial_interval_ms: 1_000,
            });

            // 10 frames pre-roll silence (300ms), then 20 frames speech (600ms)
            let _ = push_mic(&mut cutter, 10, 0.0, false);
            let open_items = push_mic(&mut cutter, 20, 0.2, true);
            assert!(open_items.iter().any(|i| i.kind == SegmentWorkKind::Open));

            let pause_frames = ((pause_ms + VAD_FRAME_MS - 1) / VAD_FRAME_MS) as usize;
            // Before pause_ms - 1 frame: should still be open
            let before = push_mic(&mut cutter, pause_frames - 1, 0.0, false);
            assert!(
                !before.iter().any(|i| i.kind == SegmentWorkKind::Final),
                "Should stay open before {}ms pause completes",
                pause_ms
            );

            // Final silence frame reaches pause_ms and closes segment
            let at_pause = push_mic(&mut cutter, 1, 0.0, false);
            let finals: Vec<_> = at_pause
                .into_iter()
                .filter(|i| i.kind == SegmentWorkKind::Final)
                .collect();
            assert_eq!(finals.len(), 1, "Expected 1 finalized segment at {}ms pause", pause_ms);
            assert_eq!(finals[0].close_reason, Some(CloseReason::Silence));
            // Verify pre-roll (200ms) + 600ms speech + post-roll (300ms) = ~1100ms (no 2s dead-air tail!)
            assert!(
                finals[0].samples.len() >= VAD_FRAME_SAMPLES * 20
                    && finals[0].samples.len() <= PRE_ROLL_SAMPLES + VAD_FRAME_SAMPLES * 32,
                "Expected pre/post roll trimming, got {} samples for pause {}ms",
                finals[0].samples.len(),
                pause_ms
            );
        }
    }

    #[test]
    fn continuous_40s_speech_cuts_at_quiet_window_with_overlap() {
        let mut cutter = SegmentCutter::new(SegmentCutterConfig {
            pause_ms: 2_000,
            max_seg_ms: 15_000,
            speaker_change_cut: true,
            partial_interval_ms: 1_000,
        });

        let mut finals = Vec::new();
        let mut partials = 0usize;

        // Push 40 seconds = 1334 frames of 30ms continuous speech, dipping RMS at t=13.5s, 27.5s
        for idx in 0..1334 {
            let amp = if (445..455).contains(&idx) || (910..920).contains(&idx) {
                0.005 // Quiet dip inside the 3s search window
            } else {
                0.25
            };
            let sil = silence_frame();
            let frame = speech_frame(amp);
            for item in cutter.push_frame(&frame.0, true, &sil.0, false) {
                match item.kind {
                    SegmentWorkKind::Final => finals.push(item),
                    SegmentWorkKind::Partial => partials += 1,
                    SegmentWorkKind::Open => {}
                }
            }
        }
        for item in cutter.flush() {
            if item.kind == SegmentWorkKind::Final {
                finals.push(item);
            }
        }

        assert!(partials >= 25, "Expected ~1s partials across 40s speech, got {}", partials);
        assert!(finals.len() >= 3, "40s speech at max 15s should produce >= 3 segments, got {}", finals.len());

        // First two cuts must be MaxLength and <= 15.2s total duration
        assert_eq!(finals[0].close_reason, Some(CloseReason::MaxLength));
        assert!(
            finals[0].end_ms - finals[0].start_ms <= 15_250,
            "Segment 0 duration {}ms exceeded cap",
            finals[0].end_ms - finals[0].start_ms
        );
        // Cut should align near the RMS dip around 13.5s (frames 445..455 => ~13350..13650ms)
        assert!(
            finals[0].end_ms >= 13_000 && finals[0].end_ms <= 14_200,
            "Expected quiet-window cut near 13.5s, got {}ms",
            finals[0].end_ms
        );
        // Contiguous timeline without gaps or backward jumps
        assert_eq!(finals[1].start_ms, finals[0].end_ms);
        // Verify 300ms overlap carry-over prepended to continuation segment
        assert!(
            finals[1].samples.len()
                >= ((finals[1].end_ms - finals[1].start_ms) as usize * 16) + MAX_LEN_OVERLAP_CARRY_SAMPLES - VAD_FRAME_SAMPLES
        );
    }

    #[test]
    fn speaker_change_cuts_on_300ms_quiet_and_300ms_other_speech() {
        let mut cutter = SegmentCutter::new(SegmentCutterConfig::default());
        let mut emitted = Vec::new();

        // Mic speaks 1000ms (34 frames)
        emitted.extend(push_mic(&mut cutter, 34, 0.25, true));
        // Mic quiet for 300ms (10 frames) while system starts speaking 300ms (10 frames)
        for _ in 0..10 {
            let m = silence_frame();
            let s = speech_frame(0.22);
            emitted.extend(cutter.push_frame(&m.0, false, &s.0, true));
        }

        let mic_final = emitted
            .iter()
            .find(|i| i.kind == SegmentWorkKind::Final && i.source == SpeakerSource::You)
            .expect("Mic segment should finalize on speaker change");
        assert_eq!(mic_final.close_reason, Some(CloseReason::SpeakerChange));

        let remote_open = emitted
            .iter()
            .find(|i| i.kind == SegmentWorkKind::Open && i.source == SpeakerSource::Remote)
            .expect("System segment should open on speaker switch");
        assert!(remote_open.start_ms >= 800);
    }

    #[test]
    fn monotonic_revisions_and_partial_window_bounded() {
        let mut cutter = SegmentCutter::new(SegmentCutterConfig {
            pause_ms: 2_000,
            max_seg_ms: 25_000,
            speaker_change_cut: true,
            partial_interval_ms: 800,
        });

        let _ = push_mic(&mut cutter, 10, 0.0, false); // 300ms silence pre-roll
        let items = push_mic(&mut cutter, 700, 0.25, true); // 21s continuous speech (< 25s cap)

        let opens: Vec<_> = items.iter().filter(|i| i.kind == SegmentWorkKind::Open).collect();
        let partials: Vec<_> = items.iter().filter(|i| i.kind == SegmentWorkKind::Partial).collect();
        assert_eq!(opens.len(), 1);
        assert_eq!(opens[0].revision, 0);
        assert!(!partials.is_empty());

        let mut prev_rev = opens[0].revision;
        for p in &partials {
            assert!(p.revision > prev_rev, "partial revisions must strictly increase");
            prev_rev = p.revision;
            let partial_ms = p.samples.len() as u32 / (VAD_SAMPLE_RATE_HZ / 1000);
            assert!(
                partial_ms <= PARTIAL_MAX_WINDOW_MS + PRE_ROLL_MS,
                "partial decode window must remain bounded (got {}ms)",
                partial_ms
            );
        }

        let flushed = cutter.flush();
        let final_item = flushed
            .iter()
            .find(|i| i.kind == SegmentWorkKind::Final)
            .expect("flush should finalize segment");
        assert!(final_item.revision > prev_rev, "final revision must exceed all partials");
        assert!(
            final_item.samples.len() >= 19 * VAD_SAMPLE_RATE_HZ as usize,
            "final must still decode full segment audio"
        );
    }

    #[test]
    fn simultaneous_overlap_keeps_parallel_segments_ordered() {
        let mut cutter = SegmentCutter::new(SegmentCutterConfig::default());
        let mut all = Vec::new();

        // Mic speaks 600ms (20 frames)
        all.extend(push_mic(&mut cutter, 20, 0.25, true));
        // Both speak together for 600ms (20 frames) -> neither is quiet >= 300ms
        for _ in 0..20 {
            let m = speech_frame(0.25);
            let s = speech_frame(0.25);
            all.extend(cutter.push_frame(&m.0, true, &s.0, true));
        }
        // System keeps talking alone for 2100ms while mic stops
        for _ in 0..70 {
            let m = silence_frame();
            let s = speech_frame(0.25);
            all.extend(cutter.push_frame(&m.0, false, &s.0, true));
        }
        all.extend(cutter.flush());

        let finals: Vec<_> = all
            .into_iter()
            .filter(|i| i.kind == SegmentWorkKind::Final)
            .collect();
        let has_you = finals.iter().any(|f| f.source == SpeakerSource::You);
        let has_remote = finals.iter().any(|f| f.source == SpeakerSource::Remote);
        assert!(has_you && has_remote, "Both speakers must keep their speech without dropping");
        assert!(finals[0].start_ms <= finals[1].start_ms, "Ordered by start_ms");
    }

    #[test]
    fn min_tail_under_400ms_merges_with_same_speaker_but_not_across_speaker_change() {
        let mut cutter = SegmentCutter::new(SegmentCutterConfig {
            pause_ms: 1_000,
            max_seg_ms: 15_000,
            speaker_change_cut: true,
            partial_interval_ms: 1_000,
        });

        // Burst 1: 900ms speech + 1000ms silence
        let _ = push_mic(&mut cutter, 30, 0.2, true);
        let first_fin: Vec<_> = push_mic(&mut cutter, 35, 0.0, false)
            .into_iter()
            .filter(|i| i.kind == SegmentWorkKind::Final)
            .collect();
        assert_eq!(first_fin.len(), 1);
        let first_id = first_fin[0].segment_id.clone();

        // Burst 2: short "yeah" = 11 frames (330ms, >= 250ms open threshold, < 400ms merge threshold)
        let _ = push_mic(&mut cutter, 11, 0.2, true);
        let tail_fin: Vec<_> = push_mic(&mut cutter, 35, 0.0, false)
            .into_iter()
            .filter(|i| i.kind == SegmentWorkKind::Final)
            .collect();
        assert_eq!(tail_fin.len(), 1);
        assert_eq!(tail_fin[0].merge_with_segment_id.as_deref(), Some(first_id.as_str()));

        // Remote short burst (< 400ms) after You must NOT merge across speaker change
        let _ = cutter.push_frames(
            &vec![silence_frame(); 11],
            &vec![speech_frame(0.2); 11],
        );
        let remote_fin: Vec<_> = cutter
            .flush()
            .into_iter()
            .filter(|i| i.kind == SegmentWorkKind::Final)
            .collect();
        assert_eq!(remote_fin.len(), 1);
        assert_eq!(remote_fin[0].source, SpeakerSource::Remote);
        assert_eq!(remote_fin[0].merge_with_segment_id, None);
    }

    #[test]
    fn pause_excludes_paused_duration_from_timestamps() {
        let mut cutter = SegmentCutter::new(SegmentCutterConfig::default());
        let _ = push_mic(&mut cutter, 20, 0.2, true);
        let _ = cutter.set_paused(true);
        let t_at_pause = cutter.active_timeline_ms();
        // Frames arriving while paused are ignored & timeline stays frozen
        let paused_out = push_mic(&mut cutter, 100, 0.2, true);
        assert!(paused_out.is_empty());
        assert_eq!(cutter.active_timeline_ms(), t_at_pause);

        let _ = cutter.set_paused(false);
        let after_resume = push_mic(&mut cutter, 10, 0.2, true);
        let open = after_resume
            .iter()
            .find(|i| i.kind == SegmentWorkKind::Open)
            .expect("Should open cleanly after resume");
        assert_eq!(open.start_ms, t_at_pause);
    }

    #[cfg(target_os = "macos")]
    fn synth_say_16k_mono(voice: &str, text: &str, tag: &str) -> Result<Vec<f32>, String> {
        use std::process::Command;
        let tmp = std::env::temp_dir();
        let aiff = tmp.join(format!("minomeet_say_{}_{}.aiff", tag, std::process::id()));
        let wav = tmp.join(format!("minomeet_say_{}_{}.wav", tag, std::process::id()));

        let status = Command::new("/usr/bin/say")
            .args(["-v", voice, "-o", aiff.to_string_lossy().as_ref(), text])
            .status()
            .or_else(|_| Command::new("/usr/bin/say").args(["-o", aiff.to_string_lossy().as_ref(), text]).status())
            .map_err(|e| format!("say spawn failed: {}", e))?;
        if !status.success() {
            return Err("macOS say command failed".to_string());
        }

        let conv = Command::new("/usr/bin/afconvert")
            .args([
                "-f", "WAVE",
                "-d", "LEI16@16000",
                "-c", "1",
                aiff.to_string_lossy().as_ref(),
                wav.to_string_lossy().as_ref(),
            ])
            .status()
            .map_err(|e| format!("afconvert failed: {}", e))?;
        let _ = std::fs::remove_file(&aiff);
        if !conv.success() {
            let _ = std::fs::remove_file(&wav);
            return Err("afconvert failed".to_string());
        }

        let bytes = std::fs::read(&wav).map_err(|e| format!("wav read failed: {}", e))?;
        let _ = std::fs::remove_file(&wav);

        // Locate PCM `data` chunk in WAV container
        let mut pos = 12usize;
        let mut pcm_bytes: &[u8] = &[];
        while pos + 8 <= bytes.len() {
            let chunk_id = &bytes[pos..pos + 4];
            let chunk_size = u32::from_le_bytes([bytes[pos + 4], bytes[pos + 5], bytes[pos + 6], bytes[pos + 7]]) as usize;
            let data_start = pos + 8;
            let data_end = (data_start + chunk_size).min(bytes.len());
            if chunk_id == b"data" {
                pcm_bytes = &bytes[data_start..data_end];
                break;
            }
            pos = data_start + chunk_size + (chunk_size % 2);
        }
        let samples: Vec<f32> = pcm_bytes
            .chunks_exact(2)
            .map(|c| i16::from_le_bytes([c[0], c[1]]) as f32 / 32768.0)
            .collect();
        Ok(samples)
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn macos_say_two_voice_replay_fixture() {
        // Synthesize realistic multi-turn meeting audio with macOS `say`:
        // Phase 1: Speaker 1 (Mic / You) continuous ~20s speech -> verifies MaxLength cut <= 15s
        // Phase 2: 3s silence -> verifies Pause cut at 2000ms
        // Phase 3: Speaker 2 (System / Remote) response -> verifies SpeakerChange cut
        let long_script = "Welcome everyone to our weekly engineering sync. First, we are reviewing the live transcription segmentation architecture to ensure long continuous monologues are cleanly divided at natural micro pauses rather than buffered into sixty second blocks. Next, let us confirm that both microphone and system audio run independent voice activity detection before mixing, so speaker switches are captured promptly.";
        let reply_script = "Thanks for walking through the pipeline design. Everything looks clean on our side and we are ready for validation.";

        let Ok(mic_part1) = synth_say_16k_mono("Samantha", long_script, "mic1") else {
            eprintln!("Skipping macOS say replay fixture: say unavailable in environment");
            return;
        };
        let Ok(sys_reply) = synth_say_16k_mono("Daniel", reply_script, "sys1") else {
            return;
        };

        let silence_3s = vec![0.0f32; 16_000 * 3];
        let total_samples = mic_part1.len() + silence_3s.len() + sys_reply.len() + 16_000;
        let mut mic_stream = Vec::with_capacity(total_samples);
        mic_stream.extend_from_slice(&mic_part1);
        mic_stream.resize(total_samples, 0.0);

        let sys_start = mic_part1.len() + silence_3s.len();
        let mut sys_stream = vec![0.0f32; total_samples];
        sys_stream[sys_start..sys_start + sys_reply.len()].copy_from_slice(&sys_reply);

        let mic_frames: Vec<(Vec<f32>, bool)>;
        let sys_frames: Vec<(Vec<f32>, bool)>;

        // Prefer real Silero neural VAD when ORT runtime is present, otherwise RMS energy VAD fallback
        if let (Ok(mut mic_vad), Ok(mut sys_vad)) = (
            crate::audio::vad::SileroFrameDetector::new(16_000),
            crate::audio::vad::SileroFrameDetector::new(16_000),
        ) {
            mic_frames = mic_vad.process_audio_frames(&mic_stream).expect("mic vad");
            sys_frames = sys_vad.process_audio_frames(&sys_stream).expect("sys vad");
        } else {
            let energy_frames = |buf: &[f32]| -> Vec<(Vec<f32>, bool)> {
                buf.chunks(VAD_FRAME_SAMPLES)
                    .filter(|c| c.len() == VAD_FRAME_SAMPLES)
                    .map(|c| {
                        let rms = (c.iter().map(|&x| x * x).sum::<f32>() / c.len() as f32).sqrt();
                        (c.to_vec(), rms > 0.01)
                    })
                    .collect()
            };
            mic_frames = energy_frames(&mic_stream);
            sys_frames = energy_frames(&sys_stream);
        }

        let mut cutter = SegmentCutter::new(SegmentCutterConfig::default());
        let mut finals: Vec<SegmentWorkItem> = cutter
            .push_frames(&mic_frames, &sys_frames)
            .into_iter()
            .filter(|i| i.kind == SegmentWorkKind::Final)
            .collect();
        finals.extend(
            cutter
                .flush()
                .into_iter()
                .filter(|i| i.kind == SegmentWorkKind::Final),
        );

        assert!(finals.len() >= 3, "Expected >=3 segments across 20s speech + pause + speaker switch, got {}", finals.len());
        for seg in &finals {
            let dur_ms = seg.end_ms - seg.start_ms;
            assert!(dur_ms <= 15_250, "No live segment may exceed 15s cap (got {}ms)", dur_ms);
        }
        assert!(finals.iter().any(|s| s.source == SpeakerSource::You));
        assert!(finals.iter().any(|s| s.source == SpeakerSource::Remote));

        let switch_expected_ms = (sys_start as f64 / 16.0) as i64;
        let first_remote = finals.iter().find(|s| s.source == SpeakerSource::Remote).unwrap();
        assert!(
            (first_remote.start_ms as i64 - switch_expected_ms).abs() <= 400,
            "Remote start_ms={} should align closely with actual turn switch {}ms",
            first_remote.start_ms,
            switch_expected_ms
        );
    }
}
