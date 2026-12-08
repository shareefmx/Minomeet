// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

use flate2::read::GzDecoder;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::env;
use std::fs::{self};
use std::io::{Cursor, Read};
use std::path::{Path, PathBuf};
use std::process::Command;

const MANIFEST_JSON: &str = include_str!("../ffmpeg-sources.json");

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FfmpegManifest {
    pub targets: HashMap<String, FfmpegTargetSpec>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FfmpegTargetSpec {
    pub url: String,
    pub archive_type: String,
    pub archive_sha256: String,
    pub binary_sha256: Option<String>,
    pub sidecar_name: String,
    pub runtime_binary_name: String,
    pub version: String,
    pub license: String,
}

/// Ensures an LGPL static FFmpeg binary matching `TARGET` exists in `binaries/`
/// for Tauri `externalBin` bundling without modifying valid existing files.
pub fn ensure_ffmpeg_binary() {
    println!("cargo:rerun-if-changed=ffmpeg-sources.json");
    println!("cargo:rerun-if-env-changed=SKIP_FFMPEG_DOWNLOAD");
    println!("cargo:rerun-if-env-changed=TARGET");

    if env::var("SKIP_FFMPEG_DOWNLOAD").is_ok() {
        return;
    }

    let manifest_dir = env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR not set");
    let target_triple = env::var("TARGET").expect("TARGET not set");
    let host_triple = env::var("HOST").unwrap_or_else(|_| target_triple.clone());

    let binaries_dir = PathBuf::from(&manifest_dir).join("binaries");
    ensure_ffmpeg_binary_in(&binaries_dir, &target_triple, &host_triple)
        .unwrap_or_else(|err| panic!("Failed to provision LGPL FFmpeg for {}: {}", target_triple, err));
}

pub fn load_manifest() -> FfmpegManifest {
    serde_json::from_str(MANIFEST_JSON).expect("Failed to parse ffmpeg-sources.json")
}

pub fn ensure_ffmpeg_binary_in(
    binaries_dir: &Path,
    target_triple: &str,
    host_triple: &str,
) -> Result<PathBuf, String> {
    let manifest = load_manifest();
    let spec = manifest.targets.get(target_triple).ok_or_else(|| {
        format!(
            "No pinned LGPL FFmpeg build configured in ffmpeg-sources.json for target '{}'",
            target_triple
        )
    })?;

    ensure_ffmpeg_binary_with_spec(binaries_dir, spec, host_triple == target_triple)
}

pub fn ensure_ffmpeg_binary_with_spec(
    binaries_dir: &Path,
    spec: &FfmpegTargetSpec,
    verify_version: bool,
) -> Result<PathBuf, String> {
    if spec.version.trim().is_empty() || spec.license.trim().is_empty() {
        return Err("FFmpeg manifest entry must include its version and license".to_string());
    }

    let binary_path = binaries_dir.join(&spec.sidecar_name);
    let stamp_path = binaries_dir.join(format!("{}.sha256", spec.sidecar_name));

    if binary_matches_pinned_spec(&binary_path, &stamp_path, spec) {
        let already_exec = is_executable(&binary_path);
        let version_ok = !verify_version || verify_ffmpeg_binary(&binary_path);
        if already_exec && version_ok {
            // Completely idempotent fast path: do NOT write, copy, chmod, or touch.
            return Ok(binary_path);
        }
        if !already_exec && version_ok {
            ensure_executable_permissions_if_needed(&binary_path);
            if !verify_version || verify_ffmpeg_binary(&binary_path) {
                return Ok(binary_path);
            }
        }
    }

    fs::create_dir_all(binaries_dir).map_err(|err| {
        format!(
            "Failed to create binaries directory {}: {}",
            binaries_dir.display(),
            err
        )
    })?;

    download_and_verify_ffmpeg(&binary_path, &stamp_path, spec)?;

    ensure_executable_permissions_if_needed(&binary_path);
    if verify_version && !verify_ffmpeg_binary(&binary_path) {
        return Err(format!(
            "Downloaded FFmpeg sidecar {} failed `-version` verification",
            binary_path.display()
        ));
    }

    Ok(binary_path)
}

pub fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let digest = hasher.finalize();
    digest.iter().map(|b| format!("{:02x}", b)).collect()
}

fn binary_matches_pinned_spec(
    binary_path: &Path,
    stamp_path: &Path,
    spec: &FfmpegTargetSpec,
) -> bool {
    if !binary_path.is_file() {
        return false;
    }
    if let Some(expected_bin_hash) = &spec.binary_sha256 {
        if let Ok(bytes) = fs::read(binary_path) {
            return sha256_hex(&bytes) == *expected_bin_hash;
        }
        return false;
    }
    if let Ok(stamp) = fs::read_to_string(stamp_path) {
        return stamp.trim() == spec.archive_sha256;
    }
    false
}

fn download_and_verify_ffmpeg(
    dest_path: &Path,
    stamp_path: &Path,
    spec: &FfmpegTargetSpec,
) -> Result<(), String> {
    let client = reqwest::blocking::Client::builder()
        .timeout(std::time::Duration::from_secs(300))
        .build()
        .map_err(|e| format!("Failed to build HTTP client: {}", e))?;

    let response = client
        .get(&spec.url)
        .send()
        .map_err(|e| format!("Network request to {} failed: {}", spec.url, e))?;

    if !response.status().is_success() {
        return Err(format!(
            "HTTP {} while downloading {}",
            response.status(),
            spec.url
        ));
    }

    let archive_bytes = response
        .bytes()
        .map_err(|e| format!("Failed reading response bytes: {}", e))?;

    let actual_archive_sha = sha256_hex(&archive_bytes);
    if actual_archive_sha != spec.archive_sha256 {
        return Err(format!(
            "SHA256 checksum mismatch for {} (expected {}, got {})",
            spec.url, spec.archive_sha256, actual_archive_sha
        ));
    }

    let binary_bytes = extract_binary_from_archive(&archive_bytes, spec)?;
    if let Some(expected_bin_hash) = &spec.binary_sha256 {
        let actual_bin_sha = sha256_hex(&binary_bytes);
        if actual_bin_sha != *expected_bin_hash {
            return Err(format!(
                "Extracted binary SHA256 mismatch (expected {}, got {})",
                expected_bin_hash, actual_bin_sha
            ));
        }
    }

    // Only write and rename if the destination does not exist or content actually differs
    let needs_write = match fs::read(dest_path) {
        Ok(existing) => existing != binary_bytes,
        Err(_) => true,
    };

    if needs_write {
        let file_name = dest_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("ffmpeg");
        let tmp_path = dest_path.with_file_name(format!(".{}.tmp", file_name));
        fs::write(&tmp_path, &binary_bytes).map_err(|e| {
            format!(
                "Failed writing temporary binary {}: {}",
                tmp_path.display(),
                e
            )
        })?;
        fs::rename(&tmp_path, dest_path)
            .map_err(|e| format!("Failed installing binary {}: {}", dest_path.display(), e))?;
    }

    let expected_stamp = format!("{}\n", spec.archive_sha256);
    if fs::read_to_string(stamp_path).ok().as_deref() != Some(expected_stamp.as_str()) {
        let _ = fs::write(stamp_path, expected_stamp);
    }

    Ok(())
}

fn extract_binary_from_archive(
    archive_bytes: &[u8],
    spec: &FfmpegTargetSpec,
) -> Result<Vec<u8>, String> {
    match spec.archive_type.as_str() {
        "gz" => {
            let mut decoder = GzDecoder::new(Cursor::new(archive_bytes));
            let mut out = Vec::new();
            decoder
                .read_to_end(&mut out)
                .map_err(|e| format!("Failed decompressing .gz archive: {}", e))?;
            Ok(out)
        }
        "zip" => {
            let mut archive = zip::ZipArchive::new(Cursor::new(archive_bytes))
                .map_err(|e| format!("Failed opening .zip archive: {}", e))?;
            for idx in 0..archive.len() {
                let mut file = archive
                    .by_index(idx)
                    .map_err(|e| format!("Failed reading zip entry {}: {}", idx, e))?;
                if file.is_dir() {
                    continue;
                }
                let Some(entry_path) = file.enclosed_name() else {
                    continue;
                };
                let matches_name = entry_path
                    .file_name()
                    .and_then(|n| n.to_str())
                    == Some(spec.runtime_binary_name.as_str());
                if matches_name {
                    let mut out = Vec::new();
                    file.read_to_end(&mut out)
                        .map_err(|e| format!("Failed reading {} from zip: {}", spec.runtime_binary_name, e))?;
                    return Ok(out);
                }
            }
            Err(format!(
                "Binary '{}' not found inside zip archive",
                spec.runtime_binary_name
            ))
        }
        "tar.xz" => {
            let xz_decoder = xz2::read::XzDecoder::new(Cursor::new(archive_bytes));
            let mut archive = tar::Archive::new(xz_decoder);
            let entries = archive
                .entries()
                .map_err(|e| format!("Failed reading tar.xz entries: {}", e))?;
            for entry in entries {
                let mut entry = entry.map_err(|e| format!("Invalid tar entry: {}", e))?;
                if !entry.header().entry_type().is_file() {
                    continue;
                }
                let entry_path = entry
                    .path()
                    .map_err(|e| format!("Invalid path in tar archive: {}", e))?;
                let matches_name = entry_path.file_name().and_then(|n| n.to_str())
                    == Some(spec.runtime_binary_name.as_str());
                if matches_name {
                    let mut out = Vec::new();
                    entry
                        .read_to_end(&mut out)
                        .map_err(|e| format!("Failed reading binary from tar.xz: {}", e))?;
                    return Ok(out);
                }
            }
            Err(format!(
                "Binary '{}' not found inside tar.xz archive",
                spec.runtime_binary_name
            ))
        }
        other => Err(format!("Unsupported FFmpeg archive type '{}'", other)),
    }
}

fn is_executable(binary_path: &Path) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::metadata(binary_path)
            .map(|meta| (meta.permissions().mode() & 0o111) != 0)
            .unwrap_or(false)
    }
    #[cfg(not(unix))]
    {
        binary_path.is_file()
    }
}

fn ensure_executable_permissions_if_needed(binary_path: &Path) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Ok(meta) = fs::metadata(binary_path) {
            let mode = meta.permissions().mode();
            if (mode & 0o111) == 0 {
                let mut perms = meta.permissions();
                perms.set_mode(mode | 0o755);
                let _ = fs::set_permissions(binary_path, perms);
            }
        }
    }
    #[cfg(not(unix))]
    {
        let _ = binary_path;
    }
}

fn verify_ffmpeg_binary(binary_path: &Path) -> bool {
    match Command::new(binary_path).arg("-version").output() {
        Ok(output) if output.status.success() => {
            let stdout = String::from_utf8_lossy(&output.stdout);
            !stdout.contains("--enable-gpl") && !stdout.is_empty()
        }
        _ => false,
    }
}
