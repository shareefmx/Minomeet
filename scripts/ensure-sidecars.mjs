#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT
/**
 * Ensures required external sidecars (FFmpeg + llama-helper) are staged inside
 * frontend/src-tauri/binaries/ before local Tauri dev/build runs, without
 * storing compiled executables in git.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const BIN_DIR = path.join(ROOT, 'frontend/src-tauri/binaries');

function detectHostTriple() {
  if (process.env.TAURI_BUILD_TARGET) {
    return process.env.TAURI_BUILD_TARGET;
  }
  const arch = process.arch === 'arm64' ? 'aarch64' : process.arch === 'x64' ? 'x86_64' : process.arch;
  if (process.platform === 'darwin') return `${arch}-apple-darwin`;
  if (process.platform === 'win32') return `${arch}-pc-windows-msvc`;
  return `${arch}-unknown-linux-gnu`;
}

function main() {
  if (process.env.SKIP_SIDECAR_STAGE === '1') {
    return;
  }
  const target = detectHostTriple();
  const isWindows = target.includes('windows');
  const ext = isWindows ? '.exe' : '';
  fs.mkdirSync(BIN_DIR, { recursive: true });

  const ffmpegBin = path.join(BIN_DIR, `ffmpeg-${target}${ext}`);
  if (!fs.existsSync(ffmpegBin) && process.env.SKIP_FFMPEG_DOWNLOAD !== '1') {
    console.log(`Staging pinned LGPL FFmpeg sidecar for ${target}...`);
    execFileSync(process.execPath, [path.join(ROOT, 'scripts/fetch-ffmpeg.mjs'), '--target', target], {
      cwd: ROOT,
      stdio: 'inherit',
    });
  }

  const llamaDest = path.join(BIN_DIR, `llama-helper-${target}${ext}`);
  if (!fs.existsSync(llamaDest)) {
    console.log(`Building llama-helper sidecar from source for ${target}...`);
    const featureArg = process.argv[2];
    const cargoArgs = ['build', '--release', '--target', target, '-p', 'llama-helper'];
    if (featureArg && ['metal', 'cuda', 'vulkan'].includes(featureArg)) {
      cargoArgs.push('--features', featureArg);
    }
    execFileSync('cargo', cargoArgs, { cwd: ROOT, stdio: 'inherit' });

    const builtBin = path.join(ROOT, 'target', target, 'release', `llama-helper${ext}`);
    const fallbackBin = path.join(ROOT, 'target', 'release', `llama-helper${ext}`);
    const srcBin = fs.existsSync(builtBin) ? builtBin : fallbackBin;
    if (!fs.existsSync(srcBin)) {
      throw new Error(`Expected built llama-helper binary at ${srcBin}`);
    }
    fs.copyFileSync(srcBin, llamaDest);
    if (!isWindows) {
      fs.chmodSync(llamaDest, 0o755);
    }
  }
}

main();
