#!/usr/bin/env node
/**
 * scripts/verify-version.mjs
 * Validates that all single-source-of-truth version files match exactly.
 */

import { readFileSync, existsSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const possibleRoots = [
  resolve(__dirname, '..'),
  resolve(process.cwd()),
  resolve(process.cwd(), '..')
];

let repoRoot = possibleRoots.find(r => existsSync(resolve(r, 'frontend/package.json')));
if (!repoRoot) {
  console.error('❌ Could not locate repository root with frontend/package.json');
  process.exit(1);
}

const tauriConfPath = resolve(repoRoot, 'frontend/src-tauri/tauri.conf.json');
const packageJsonPath = resolve(repoRoot, 'frontend/package.json');
const cargoTomlPath = resolve(repoRoot, 'frontend/src-tauri/Cargo.toml');

if (!existsSync(tauriConfPath) || !existsSync(packageJsonPath) || !existsSync(cargoTomlPath)) {
  console.error('❌ One or more required version files are missing!');
  process.exit(1);
}

const tauriConf = JSON.parse(readFileSync(tauriConfPath, 'utf8'));
const packageJson = JSON.parse(readFileSync(packageJsonPath, 'utf8'));
const cargoContent = readFileSync(cargoTomlPath, 'utf8');

const tauriVersion = tauriConf.version;
const pkgVersion = packageJson.version;

const match = cargoContent.match(/\[package\][^\[]*?version\s*=\s*"([^"]+)"/s);
const cargoVersion = match ? match[1] : null;

const semverRegex = /^\d+\.\d+\.\d+(-[a-zA-Z0-9.]+)?$/;

if (!tauriVersion || !semverRegex.test(tauriVersion)) {
  console.error(`❌ Invalid semver in tauri.conf.json: "${tauriVersion}"`);
  process.exit(1);
}

if (tauriVersion !== pkgVersion) {
  console.error(`❌ Version mismatch: tauri.conf.json (${tauriVersion}) != package.json (${pkgVersion})`);
  process.exit(1);
}

if (tauriVersion !== cargoVersion) {
  console.error(`❌ Version mismatch: tauri.conf.json (${tauriVersion}) != Cargo.toml (${cargoVersion})`);
  process.exit(1);
}

console.log(`✅ Version consistency verified across all files: v${tauriVersion}`);
process.exit(0);
