// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT
#![no_main]

use libfuzzer_sys::fuzz_target;
use std::io::Write;

fuzz_target!(|data: &[u8]| {
    if data.len() < 4 || data.len() > 65_536 {
        return;
    }

    let channels = ((data[0] % 8) as u16).max(1);
    let from_rate = match data[1] % 5 {
        0 => 8_000,
        1 => 16_000,
        2 => 24_000,
        3 => 44_100,
        _ => 48_000,
    };
    let to_rate = match data[2] % 3 {
        0 => 16_000,
        1 => 44_100,
        _ => 48_000,
    };

    let samples: Vec<f32> = data[3..]
        .chunks_exact(4)
        .take(4096)
        .map(|chunk| {
            let v = f32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]);
            if v.is_finite() {
                v.clamp(-10.0, 10.0)
            } else {
                0.0
            }
        })
        .collect();

    if !samples.is_empty() {
        let mono = app_lib::audio::audio_processing::audio_to_mono(&samples, channels);
        let _ = app_lib::audio::audio_processing::normalize_v2(&mono);
        let _ = app_lib::audio::audio_processing::average_noise_spectrum(&mono);
        if mono.len() >= 16 {
            let _ = app_lib::audio::audio_processing::resample_audio(&mono, from_rate, to_rate);
        }
    }

    // Exercise corrupted container/header parsing through Symphonia on .wav / .mp3 / .ogg
    let ext = match data[0] % 3 {
        0 => ".wav",
        1 => ".mp3",
        _ => ".ogg",
    };
    if let Ok(mut tmp) = tempfile::Builder::new().suffix(ext).tempfile() {
        if tmp.write_all(data).is_ok() {
            let _ = app_lib::audio::decoder::decode_audio_file(tmp.path());
        }
    }
});
