// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

#[path = "build/ffmpeg.rs"]
mod ffmpeg;
#[path = "build/onnxruntime.rs"]
mod onnxruntime;

fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    load_oauth_env();

    // Keep successful platform configuration quiet; warn only when an optimized build was not selected.
    warn_if_cpu_only_build();

    #[cfg(target_os = "macos")]
    {
        println!("cargo:rustc-link-lib=framework=AVFoundation");
        println!("cargo:rustc-link-lib=framework=Cocoa");
        println!("cargo:rustc-link-lib=framework=Foundation");

        // Let the enhanced_macos crate handle its own Swift compilation
        // The swift-rs crate build will be handled in the enhanced_macos crate's build.rs
    }

    // Download and bundle FFmpeg binary at build-time to eliminate runtime download delays
    ffmpeg::ensure_ffmpeg_binary();
    onnxruntime::ensure_onnxruntime_runtime();

    tauri_build::build()
}

/// Warns when a Windows or Linux build was configured without a GPU or BLAS feature.
fn warn_if_cpu_only_build() {
    let target_os = std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();

    match target_os.as_str() {
        "macos" => {}
        "windows" => {
            if !cfg!(feature = "cuda") && !cfg!(feature = "vulkan") && !cfg!(feature = "openblas") {
                println!(
                    "cargo:warning=⚠️  Windows: Using CPU-only mode (no GPU or BLAS acceleration)"
                );
                println!("cargo:warning=💡 For NVIDIA GPU: cargo build --release --features cuda");
                println!(
                    "cargo:warning=💡 For AMD/Intel GPU: cargo build --release --features vulkan"
                );
                println!(
                    "cargo:warning=💡 For CPU optimization: cargo build --release --features openblas"
                );
            }
        }
        "linux" => {
            if !cfg!(feature = "cuda")
                && !cfg!(feature = "vulkan")
                && !cfg!(feature = "hipblas")
                && !cfg!(feature = "openblas")
            {
                println!(
                    "cargo:warning=⚠️  Linux: Using CPU-only mode (no GPU or BLAS acceleration)"
                );
                println!("cargo:warning=💡 For NVIDIA GPU: cargo build --release --features cuda");
                println!("cargo:warning=💡 For AMD GPU: cargo build --release --features hipblas");
                println!(
                    "cargo:warning=💡 For other GPUs: cargo build --release --features vulkan"
                );
                println!(
                    "cargo:warning=💡 For CPU optimization: cargo build --release --features openblas"
                );
            }
        }
        _ => {}
    }
}

fn load_oauth_env() {
    const OAUTH_KEYS: [&str; 4] = [
        "MINOMEET_GOOGLE_CLIENT_ID",
        "MINOMEET_GOOGLE_CLIENT_SECRET",
        "MINOMEET_MICROSOFT_CLIENT_ID",
        "MINOMEET_MICROSOFT_TENANT_ID",
    ];

    for key in OAUTH_KEYS {
        println!("cargo:rerun-if-env-changed={}", key);
    }

    let Ok(manifest_dir) = std::env::var("CARGO_MANIFEST_DIR") else {
        return;
    };
    let manifest_path = std::path::Path::new(&manifest_dir);
    let candidates = [
        (".env", manifest_path.join(".env")),
        ("../.env", manifest_path.join("../.env")),
        ("../../.env", manifest_path.join("../../.env")),
    ];

    let mut emitted_keys = std::collections::HashSet::new();
    for (rel_path, env_path) in candidates {
        if !env_path.exists() {
            continue;
        }
        println!("cargo:rerun-if-changed={}", rel_path);
        let Ok(contents) = std::fs::read_to_string(&env_path) else {
            continue;
        };

        for raw_line in contents.lines() {
            let line = raw_line.trim();
            if line.is_empty() || line.starts_with('#') {
                continue;
            }
            let line = line.strip_prefix("export ").map(str::trim).unwrap_or(line);
            let Some((k, v)) = line.split_once('=') else {
                continue;
            };
            let key = k.trim();
            if !OAUTH_KEYS.contains(&key) || emitted_keys.contains(key) {
                continue;
            }
            let val = v.trim().trim_matches('"').trim_matches('\'');
            if val.is_empty() {
                continue;
            }
            let already_set = std::env::var(key)
                .ok()
                .filter(|existing| !existing.trim().is_empty())
                .is_some();
            if !already_set {
                // Never log values; rustc embeds them for option_env!()
                println!("cargo:rustc-env={}={}", key, val);
                emitted_keys.insert(key.to_string());
            }
        }
    }
}
