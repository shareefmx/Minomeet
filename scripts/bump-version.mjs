#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

/**
 * scripts/bump-version.mjs
 * Atomically bumps version across all 3 source of truth files:
 * 1. frontend/src-tauri/tauri.conf.json (.version)
 * 2. frontend/package.json (.version)
 * 3. frontend/src-tauri/Cargo.toml ([package].version)
 */

import { readFileSync, writeFileSync, existsSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const targetVersion = (process.argv[2] || '').trim().replace(/^v/i, '');

if (!targetVersion) {
  console.error('❌ Usage: node scripts/bump-version.mjs <new-version>');
  console.error('   Example: node scripts/bump-version.mjs 0.1.18');
  process.exit(1);
}

const semverRegex = /^\d+\.\d+\.\d+(-[a-zA-Z0-9.]+)?$/;
if (!semverRegex.test(targetVersion)) {
  console.error(`❌ Invalid semver format: "${targetVersion}". Expected format like "0.1.18" or "0.1.18-beta.1"`);
  process.exit(1);
}

// Find repository root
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

console.log(`🚀 Bumping version to v${targetVersion}...`);

// 1. Update tauri.conf.json
if (!existsSync(tauriConfPath)) {
  console.error(`❌ Missing ${tauriConfPath}`);
  process.exit(1);
}
const tauriConf = JSON.parse(readFileSync(tauriConfPath, 'utf8'));
const oldTauriVersion = tauriConf.version;
tauriConf.version = targetVersion;
writeFileSync(tauriConfPath, JSON.stringify(tauriConf, null, 4) + '\n', 'utf8');
console.log(`  ✓ Updated tauri.conf.json (${oldTauriVersion} -> ${targetVersion})`);

// 2. Update frontend/package.json
if (!existsSync(packageJsonPath)) {
  console.error(`❌ Missing ${packageJsonPath}`);
  process.exit(1);
}
const packageJson = JSON.parse(readFileSync(packageJsonPath, 'utf8'));
const oldPkgVersion = packageJson.version;
packageJson.version = targetVersion;
writeFileSync(packageJsonPath, JSON.stringify(packageJson, null, 4) + '\n', 'utf8');
console.log(`  ✓ Updated package.json (${oldPkgVersion} -> ${targetVersion})`);

// 3. Update Cargo.toml
if (!existsSync(cargoTomlPath)) {
  console.error(`❌ Missing ${cargoTomlPath}`);
  process.exit(1);
}
const cargoContent = readFileSync(cargoTomlPath, 'utf8');
const packageSectionRegex = /\[package\][^\[]*?version\s*=\s*"([^"]+)"/s;
const match = cargoContent.match(packageSectionRegex);

if (!match) {
  console.error('❌ Could not find [package] version in Cargo.toml');
  process.exit(1);
}

const oldCargoVersion = match[1];
const updatedCargoContent = cargoContent.replace(
  /(\[package\][^\[]*?version\s*=\s*)"([^"]+)"/s,
  `$1"${targetVersion}"`
);
writeFileSync(cargoTomlPath, updatedCargoContent, 'utf8');
console.log(`  ✓ Updated Cargo.toml (${oldCargoVersion} -> ${targetVersion})`);

console.log(`✨ Successfully synchronized all version files to ${targetVersion}!`);
