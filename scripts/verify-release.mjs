#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

/**
 * scripts/verify-release.mjs
 * Validates that release tag versions match or exceed the version in package.json,
 * Cargo.toml, and tauri.conf.json, preventing mismatched or regressive tags from being published.
 */

import { readFileSync, existsSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { execSync } from 'child_process';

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
const changelogPath = resolve(repoRoot, 'CHANGELOG.md');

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

// 1. Verify internal file consistency
if (tauriVersion !== pkgVersion || tauriVersion !== cargoVersion) {
  console.error(`❌ Version mismatch across repo files! tauri.conf.json=${tauriVersion}, package.json=${pkgVersion}, Cargo.toml=${cargoVersion}`);
  process.exit(1);
}

const fileVersion = tauriVersion;

function compareSemver(v1, v2) {
  const clean1 = String(v1).replace(/^v/i, '').trim();
  const clean2 = String(v2).replace(/^v/i, '').trim();

  const [core1, pre1] = clean1.split('-');
  const [core2, pre2] = clean2.split('-');

  const parts1 = core1.split('.').map(p => parseInt(p, 10) || 0);
  const parts2 = core2.split('.').map(p => parseInt(p, 10) || 0);

  const len = Math.max(parts1.length, parts2.length, 3);
  for (let i = 0; i < len; i++) {
    const p1 = parts1[i] ?? 0;
    const p2 = parts2[i] ?? 0;
    if (p1 > p2) return 1;
    if (p1 < p2) return -1;
  }

  if (pre1 && !pre2) return -1;
  if (!pre1 && pre2) return 1;
  if (pre1 && pre2) return pre1.localeCompare(pre2);
  return 0;
}

// 2. Determine target tag / latest version tag to verify
// Support --pre-release (used by release.yml before the git tag is pushed)
const isPreRelease = process.argv.includes('--pre-release');
const explicitArgTag = process.argv.slice(2).find(arg => !arg.startsWith('-'));
let targetTag = explicitArgTag || process.env.RELEASE_TAG || process.env.GITHUB_REF_NAME || process.env.TAG;

if (isPreRelease) {
  console.log(`✅ Pre-release parity check passed for v${fileVersion} (tag v${fileVersion} not created yet).`);
} else {
  if (!targetTag) {
    try {
      const latestVersionTag = execSync("git tag -l 'v*' --sort=-v:refname")
        .toString()
        .split(/\r?\n/)
        .map(s => s.trim())
        .find(Boolean);
      if (latestVersionTag) targetTag = latestVersionTag;
    } catch {}
  }

  if (!targetTag) {
    console.error('❌ No git version tag (v*) found to verify against repository version!');
    process.exit(1);
  }

  const cleanTag = targetTag.replace(/^v/i, '');
  const cmp = compareSemver(cleanTag, fileVersion);

  if (cmp !== 0) {
    console.error(`❌ Tag version mismatch: latest/target tag (v${cleanTag}) differs from repository version (v${fileVersion})!`);
    process.exit(1);
  }

  console.log(`✅ Release tag v${cleanTag} matches repository version v${fileVersion}.`);
}

// 3. Verify CHANGELOG.md exists and contains section for fileVersion
if (!existsSync(changelogPath)) {
  console.error(`❌ CHANGELOG.md is missing at ${changelogPath}`);
  process.exit(1);
}

const changelog = readFileSync(changelogPath, 'utf8');
const changelogSectionRegex = new RegExp(`##\\s*\\[${fileVersion.replace(/\./g, '\\.')}\\]`, 'm');
if (!changelogSectionRegex.test(changelog)) {
  console.error(`❌ CHANGELOG.md lacks a section header for [${fileVersion}].`);
  process.exit(1);
}

console.log(`✅ CHANGELOG.md entry present for v${fileVersion}.`);
console.log(`✅ All release verifications passed for v${fileVersion}.`);
process.exit(0);
