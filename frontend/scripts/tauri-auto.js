#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

/**
 * Auto-detect GPU and run Tauri with appropriate features
 */

const { execSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

// Get the command (dev or build) and optional explicit GPU feature override
const command = process.argv[2];
if (!command || !['dev', 'build'].includes(command)) {
  console.error('Usage: node tauri-auto.js [dev|build] [feature]');
  process.exit(1);
}

const explicitFeature = process.argv[3] && !process.argv[3].startsWith('-') ? process.argv[3] : '';
const extraArgs = process.argv.slice(explicitFeature ? 4 : 3);
const targetTriple = process.env.TAURI_BUILD_TARGET;

if (targetTriple && !extraArgs.includes('--target') && !extraArgs.some((arg) => arg.startsWith('--target='))) {
  extraArgs.push('--target', targetTriple);
}

// Detect GPU feature
let feature = '';

// Check for explicit script argument or environment variable override first
if (explicitFeature) {
  feature = explicitFeature;
  console.log(`🔧 Using explicit GPU feature: ${feature}`);
} else if (process.env.TAURI_GPU_FEATURE) {
  feature = process.env.TAURI_GPU_FEATURE;
  console.log(`🔧 Using forced GPU feature from environment: ${feature}`);
} else {
  try {
    const result = execSync('node scripts/auto-detect-gpu.js', {
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'inherit']
    });
    feature = result.trim();
  } catch (err) {
    // If detection fails, continue with no features
  }
}

console.log(''); // Empty line for spacing

// Platform-specific environment variables
const platform = os.platform();
const env = { ...process.env };

if (platform === 'linux' && feature === 'cuda') {
  console.log('🐧 Linux/CUDA detected: Setting CMAKE flags for NVIDIA GPU');
  env.CMAKE_CUDA_ARCHITECTURES = '75';
  env.CMAKE_CUDA_STANDARD = '17';
  env.CMAKE_POSITION_INDEPENDENT_CODE = 'ON';
}

// Build the tauri command
let tauriCmd = `tauri ${command}`;
const hasUserConfigOverride = extraArgs.some((arg) => arg === '-c' || arg === '--config');
if (command === 'build' && !process.env.TAURI_SIGNING_PRIVATE_KEY && !hasUserConfigOverride) {
  tauriCmd += ` --config '${JSON.stringify({ bundle: { createUpdaterArtifacts: false } })}'`;
  console.log('ℹ️ TAURI_SIGNING_PRIVATE_KEY not set: skipping updater artifact signing for local build');
}
if (extraArgs.length > 0) {
  tauriCmd += ` ${extraArgs.join(' ')}`;
}
if (feature && feature !== 'none') {
  tauriCmd += ` -- --features ${feature}`;
  console.log(`🚀 Running: tauri ${command} with features: ${feature}`);
} else {
  console.log(`🚀 Running: tauri ${command} (CPU-only mode)`);
}
console.log('');

// Ensure local sidecar binaries exist before launching Tauri dev/build
if (!process.env.CI) {
  try {
    const ensureScript = path.resolve(__dirname, '../../scripts/ensure-sidecars.mjs');
    if (fs.existsSync(ensureScript)) {
      const sidecarArgs = feature && feature !== 'none' ? [ensureScript, feature] : [ensureScript];
      require('child_process').execFileSync(process.execPath, sidecarArgs, {
        stdio: 'inherit',
        env
      });
    }
  } catch (err) {
    console.error('Failed to stage sidecar binaries:', err.message);
    process.exit(1);
  }
}

// Execute the command
try {
  execSync(tauriCmd, { stdio: 'inherit', env });
} catch (err) {
  process.exit(err.status || 1);
}
