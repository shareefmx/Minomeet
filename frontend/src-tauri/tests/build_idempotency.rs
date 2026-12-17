// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

#[allow(dead_code)]
#[path = "../build/ffmpeg.rs"]
mod build_ffmpeg;

#[allow(dead_code)]
#[path = "../build/onnxruntime.rs"]
mod build_onnxruntime;

use std::fs;
use std::path::Path;
use std::time::{Duration, SystemTime};
use tempfile::TempDir;

#[test]
fn onnxruntime_sha256_encoding_matches_known_vector() {
    assert_eq!(
        build_onnxruntime::sha256_hex(b"abc"),
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
}

#[cfg(unix)]
fn file_timestamps(path: &Path) -> (SystemTime, i64, i64) {
    use std::os::unix::fs::MetadataExt;
    let meta = fs::metadata(path).expect("metadata");
    (meta.modified().expect("mtime"), meta.ctime(), meta.ctime_nsec())
}

#[cfg(not(unix))]
fn file_timestamps(path: &Path) -> (SystemTime, i64, i64) {
    let meta = fs::metadata(path).expect("metadata");
    (meta.modified().expect("mtime"), 0, 0)
}

#[test]
fn test_ffmpeg_build_helper_is_idempotent_on_twice_run() {
    let temp = TempDir::new().unwrap();
    let binaries_dir = temp.path().join("binaries");
    fs::create_dir_all(&binaries_dir).unwrap();

    let sidecar_name = if cfg!(windows) {
        "ffmpeg-test.exe"
    } else {
        "ffmpeg-test"
    };
    let runtime_name = if cfg!(windows) { "ffmpeg.exe" } else { "ffmpeg" };
    let bin_path = binaries_dir.join(sidecar_name);

    #[cfg(windows)]
    let script_bytes = b"@echo off\r\nif \"%1\"==\"-version\" echo ffmpeg version 8.1.3-lgpl\r\n".to_vec();
    #[cfg(not(windows))]
    let script_bytes = b"#!/bin/sh\necho 'ffmpeg version 8.1.2'\n".to_vec();

    fs::write(&bin_path, &script_bytes).unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mut perms = fs::metadata(&bin_path).unwrap().permissions();
        perms.set_mode(0o755);
        fs::set_permissions(&bin_path, perms).unwrap();
    }

    let spec = build_ffmpeg::FfmpegTargetSpec {
        url: "http://127.0.0.1:0/unused".to_string(),
        archive_type: "gz".to_string(),
        archive_sha256: "0".repeat(64),
        binary_sha256: Some(build_ffmpeg::sha256_hex(&script_bytes)),
        sidecar_name: sidecar_name.to_string(),
        runtime_binary_name: runtime_name.to_string(),
        version: "8.1.2".to_string(),
        license: "LGPL-2.1".to_string(),
    };

    // Wait briefly so any filesystem mutation would produce a distinct ctime/mtime
    std::thread::sleep(Duration::from_millis(20));

    let first = build_ffmpeg::ensure_ffmpeg_binary_with_spec(&binaries_dir, &spec, !cfg!(windows)).unwrap();
    assert_eq!(first, bin_path);
    let ts_after_first = file_timestamps(&bin_path);

    std::thread::sleep(Duration::from_millis(20));

    let second = build_ffmpeg::ensure_ffmpeg_binary_with_spec(&binaries_dir, &spec, !cfg!(windows)).unwrap();
    assert_eq!(second, bin_path);
    let ts_after_second = file_timestamps(&bin_path);

    assert_eq!(
        ts_after_first.0, ts_after_second.0,
        "ffmpeg binary mtime must remain unchanged across build.rs runs"
    );
    assert_eq!(
        (ts_after_first.1, ts_after_first.2),
        (ts_after_second.1, ts_after_second.2),
        "ffmpeg binary ctime must remain unchanged (no chmod/rewrite/touch) across build.rs runs"
    );
}

#[test]
fn test_build_rs_rerun_directives_exclude_binaries_folder() {
    let manifest_dir = env!("CARGO_MANIFEST_DIR");
    let build_rs = fs::read_to_string(Path::new(manifest_dir).join("build.rs")).unwrap();
    let ffmpeg_rs = fs::read_to_string(Path::new(manifest_dir).join("build/ffmpeg.rs")).unwrap();
    let onnx_rs = fs::read_to_string(Path::new(manifest_dir).join("build/onnxruntime.rs")).unwrap();

    for content in [&build_rs, &ffmpeg_rs, &onnx_rs] {
        assert!(
            !content.contains("rerun-if-changed=binaries"),
            "build scripts must never emit cargo:rerun-if-changed for binaries/"
        );
    }
    assert!(build_rs.contains("cargo:rerun-if-changed=build.rs"));
    assert!(ffmpeg_rs.contains("cargo:rerun-if-changed=ffmpeg-sources.json"));
}

fn host_target_triple() -> &'static str {
    match (std::env::consts::OS, std::env::consts::ARCH) {
        ("macos", "aarch64") => "aarch64-apple-darwin",
        ("macos", "x86_64") => "x86_64-apple-darwin",
        ("windows", "x86_64") => "x86_64-pc-windows-msvc",
        ("linux", "x86_64") => "x86_64-unknown-linux-gnu",
        ("linux", "aarch64") => "aarch64-unknown-linux-gnu",
        (os, arch) => panic!("Unsupported host target {}/{}", os, arch),
    }
}

#[test]
fn test_repo_ffmpeg_sidecar_mtime_unchanged_across_two_runs() {
    let manifest_dir = Path::new(env!("CARGO_MANIFEST_DIR"));
    let binaries_dir = manifest_dir.join("binaries");
    let manifest = build_ffmpeg::load_manifest();
    let target = host_target_triple();

    // If the target's sidecar is present locally, running build logic twice must not touch its timestamps
    if let Some(spec) = manifest.targets.get(target) {
        let sidecar = binaries_dir.join(&spec.sidecar_name);
        if sidecar.exists() {
            let ts_before = file_timestamps(&sidecar);
            std::thread::sleep(Duration::from_millis(20));
            build_ffmpeg::ensure_ffmpeg_binary_in(&binaries_dir, target, target).unwrap();
            let ts_after_first = file_timestamps(&sidecar);
            std::thread::sleep(Duration::from_millis(20));
            build_ffmpeg::ensure_ffmpeg_binary_in(&binaries_dir, target, target).unwrap();
            let ts_after_second = file_timestamps(&sidecar);

            assert_eq!(ts_before, ts_after_first, "First build script run modified sidecar timestamps");
            assert_eq!(ts_after_first, ts_after_second, "Second build script run modified sidecar timestamps");
        }
    }
}
