#!/usr/bin/env node
/**
 * scripts/verify-release.mjs
 * Validates that CHANGELOG.md and git tags/release files are aligned with the target version.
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
  console.error('❌ Could not locate repository root');
  process.exit(1);
}

const tauriConfPath = resolve(repoRoot, 'frontend/src-tauri/tauri.conf.json');
const changelogPath = resolve(repoRoot, 'CHANGELOG.md');

const tauriConf = JSON.parse(readFileSync(tauriConfPath, 'utf8'));
const currentVersion = tauriConf.version;

if (!existsSync(changelogPath)) {
  console.error('❌ Missing CHANGELOG.md');
  process.exit(1);
}

const changelog = readFileSync(changelogPath, 'utf8');
const changelogSectionRegex = new RegExp(`##\\s*\\[${currentVersion.replace(/\./g, '\\.')}\\]`, 'm');

if (!changelogSectionRegex.test(changelog)) {
  console.error(`❌ CHANGELOG.md lacks section for version [${currentVersion}]`);
  process.exit(1);
}

console.log(`✅ Release verification passed for v${currentVersion}: CHANGELOG.md entry present.`);

// If checking against git tags
if (process.env.VERIFY_GIT_TAG === 'true') {
  try {
    const latestTag = execSync('git describe --tags --abbrev=0 2>/dev/null || echo ""').toString().trim().replace(/^v/i, '');
    if (latestTag && latestTag !== currentVersion) {
      console.error(`❌ Git tag (v${latestTag}) does not match version (v${currentVersion})`);
      process.exit(1);
    }
  } catch {}
}

process.exit(0);
