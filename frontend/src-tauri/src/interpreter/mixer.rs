// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

/// Real-time floating-point audio DSP mixer for AI Interpreter (Beta).
/// Applies gain ONLY to playback/virtual-mic mixes — original recording remains untouched.

#[derive(Debug, Clone)]
pub struct MixConfig {
    pub original_gain: f32,
    pub translated_gain: f32,
    pub master_gain: f32,
    pub ducking_enabled: bool,
    pub normalization_enabled: bool,
}

impl Default for MixConfig {
    fn default() -> Self {
        Self {
            original_gain: 0.20,
            translated_gain: 1.00,
            master_gain: 1.00,
            ducking_enabled: true,
            normalization_enabled: true,
        }
    }
}

/// Smooth hyperbolic-tangent soft limiter above 0.85 so output stays within [-0.98, 0.98].
#[inline]
pub fn soft_limit_sample(x: f32) -> f32 {
    if !x.is_finite() {
        return 0.0;
    }
    let threshold = 0.85_f32;
    let abs = x.abs();
    if abs <= threshold {
        x
    } else {
        let excess = (abs - threshold) / (1.0 - threshold);
        let compressed = threshold + (1.0 - threshold) * excess.tanh();
        x.signum() * compressed.min(0.98)
    }
}

/// Apply smooth linear fade-in and fade-out at utterance boundaries to avoid clicks.
pub fn apply_edge_fades(samples: &mut [f32], sample_rate: u32, fade_ms: u32) {
    if samples.is_empty() || fade_ms == 0 || sample_rate == 0 {
        return;
    }
    let fade_samples = ((sample_rate as u64 * fade_ms as u64) / 1000) as usize;
    let fade_len = fade_samples.min(samples.len() / 2);
    if fade_len == 0 {
        return;
    }
    for i in 0..fade_len {
        let factor = (i + 1) as f32 / fade_len as f32;
        samples[i] *= factor;
        let tail_idx = samples.len() - 1 - i;
        samples[tail_idx] *= factor;
    }
}

/// Linear sample rate converter for mono f32 audio.
pub fn resample_linear(input: &[f32], from_rate: u32, to_rate: u32) -> Vec<f32> {
    if input.is_empty() || from_rate == 0 || to_rate == 0 || from_rate == to_rate {
        return input.to_vec();
    }
    let ratio = from_rate as f64 / to_rate as f64;
    let out_len = ((input.len() as f64) / ratio).ceil() as usize;
    let mut out = Vec::with_capacity(out_len);
    for i in 0..out_len {
        let pos = i as f64 * ratio;
        let idx = pos.floor() as usize;
        let frac = (pos - idx as f64) as f32;
        let s0 = input.get(idx).copied().unwrap_or(0.0);
        let s1 = input.get(idx + 1).copied().unwrap_or(s0);
        out.push(s0 + (s1 - s0) * frac);
    }
    out
}

/// Mix original and translated f32 slices using independent gains, optional ducking, and soft limiting.
pub fn mix_streams(original: &[f32], translated: &[f32], cfg: &MixConfig) -> Vec<f32> {
    let len = original.len().max(translated.len());
    if len == 0 {
        return Vec::new();
    }

    let translated_active = translated.iter().any(|&s| s.abs() > 0.005);
    let effective_orig_gain = if cfg.ducking_enabled && translated_active {
        // Duck original smoothly while keeping it below configured ceiling (e.g., 20% -> 10% during active TTS)
        cfg.original_gain * 0.5
    } else {
        cfg.original_gain
    };

    let mut out = Vec::with_capacity(len);
    for i in 0..len {
        let orig = original.get(i).copied().unwrap_or(0.0) * effective_orig_gain;
        let trans = translated.get(i).copied().unwrap_or(0.0) * cfg.translated_gain;
        out.push(soft_limit_sample((orig + trans) * cfg.master_gain));
    }

    if cfg.normalization_enabled {
        let peak = out.iter().fold(0.0_f32, |acc, &s| acc.max(s.abs()));
        if peak > 0.95 {
            let scale = 0.95 / peak;
            for s in &mut out {
                *s *= scale;
            }
        }
    }

    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_mix_applies_exact_20_percent_original_when_tts_inactive() {
        let cfg = MixConfig::default();
        let orig = vec![0.5; 64];
        let trans = vec![0.0; 64];
        let mixed = mix_streams(&orig, &trans, &cfg);
        assert!((mixed[0] - 0.10).abs() < 1e-5);
    }

    #[test]
    fn ducking_lowers_original_and_preserves_100_percent_translated() {
        let cfg = MixConfig::default();
        let orig = vec![0.5; 64];
        let trans = vec![0.4; 64];
        let mixed = mix_streams(&orig, &trans, &cfg);
        // 0.5 * (0.20 * 0.5) + 0.4 * 1.00 = 0.45
        assert!((mixed[0] - 0.45).abs() < 1e-4);
    }

    #[test]
    fn zero_original_gain_outputs_only_translated() {
        let cfg = MixConfig {
            original_gain: 0.0,
            translated_gain: 1.0,
            ..Default::default()
        };
        let orig = vec![0.9; 32];
        let trans = vec![0.35; 32];
        let mixed = mix_streams(&orig, &trans, &cfg);
        assert!((mixed[0] - 0.35).abs() < 1e-5);
    }

    #[test]
    fn soft_limiter_protects_against_clipping() {
        let cfg = MixConfig {
            original_gain: 1.5,
            translated_gain: 1.8,
            master_gain: 1.5,
            ducking_enabled: false,
            normalization_enabled: true,
        };
        let mixed = mix_streams(&vec![1.0; 64], &vec![1.0; 64], &cfg);
        assert!(mixed.iter().all(|&s| (-0.98..=0.98).contains(&s)));
    }
}
