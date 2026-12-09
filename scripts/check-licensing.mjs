#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT
/**
 * Automated per-file copyright and SPDX license identifier validator.
 * Checks project source files for inline SPDX headers, validates LICENSES/ files,
 * verifies third-party notice preservation (vendor/cpal, social-icons.svg, FFmpeg),
 * and ensures immutable SQLite migrations are covered in REUSE.toml.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const COMMENTABLE_EXTS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.rs',
  '.swift',
  '.css',
  '.sh',
  '.ps1',
  '.yml',
  '.yaml',
  '.toml',
  '.cmake',
]);

const INLINE_HEADER_SKIP_PREFIXES = [
  'vendor/',
  'frontend/src-tauri/migrations/',
  'frontend/src-tauri/binaries/',
];

// pnpm rewrites its YAML lockfile and removes inline comments; REUSE.toml carries its attribution.
const INLINE_HEADER_SKIP_EXACT = new Set([
  'vendor/cpal/Cargo.toml.orig',
  'frontend/pnpm-lock.yaml',
]);

function collectRepoFiles() {
  const tracked = execFileSync('git', ['-C', ROOT, 'ls-files'], { encoding: 'utf8' })
    .split(/\r?\n/)
    .filter(Boolean);
  const untracked = execFileSync(
    'git',
    ['-C', ROOT, 'ls-files', '--others', '--exclude-standard'],
    { encoding: 'utf8' }
  )
    .split(/\r?\n/)
    .filter(Boolean);
  return Array.from(new Set([...tracked, ...untracked])).sort();
}

function main() {
  const errors = [];
  const files = collectRepoFiles();

  // 1. Verify required licensing structure files exist
  for (const required of [
    'LICENSE',
    'REUSE.toml',
    'THIRD_PARTY_NOTICES.md',
    'docs/LICENSING.md',
    'LICENSES/MIT.txt',
    'LICENSES/Apache-2.0.txt',
    'LICENSES/LGPL-2.1-or-later.txt',
    'LICENSES/CC-BY-4.0.txt',
  ]) {
    const abs = path.join(ROOT, required);
    if (!fs.existsSync(abs) || fs.statSync(abs).size === 0) {
      errors.push(`Missing or empty licensing file: ${required}`);
    }
  }

  // Available license IDs in LICENSES/*.txt
  const licensesDir = path.join(ROOT, 'LICENSES');
  const availableLicenses = new Set(
    fs.existsSync(licensesDir)
      ? fs
          .readdirSync(licensesDir)
          .filter((n) => n.endsWith('.txt'))
          .map((n) => n.replace(/\.txt$/, ''))
      : []
  );

  // 2. Verify inline SPDX headers on every project-owned commentable source/config file
  let checkedInline = 0;
  for (const rel of files) {
    if (
      INLINE_HEADER_SKIP_EXACT.has(rel) ||
      INLINE_HEADER_SKIP_PREFIXES.some((prefix) => rel.startsWith(prefix))
    ) {
      continue;
    }
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) continue;
    const ext = path.extname(rel).toLowerCase();
    if (!COMMENTABLE_EXTS.has(ext)) continue;

    checkedInline += 1;
    const content = fs.readFileSync(abs, 'utf8');
    const head = content.split(/\r?\n/).slice(0, 15).join('\n');

    // REUSE-IgnoreStart
    const copyMatch = head.match(/SPDX-FileCopyrightText:\s*(.+)/);
    const licMatch = head.match(/SPDX-License-Identifier:\s*([A-Za-z0-9.\-+() ]+)/);

    if (!copyMatch || !copyMatch[1].trim()) {
      errors.push(`${rel}: missing SPDX-FileCopyrightText header in first 15 lines`);
    }
    if (!licMatch || !licMatch[1].trim()) {
      errors.push(`${rel}: missing SPDX-License-Identifier header in first 15 lines`);
    } else {
      const tokens = licMatch[1]
        .trim()
        .replace(/[()]/g, ' ')
        .split(/\s+/)
        .filter((t) => t && !['AND', 'OR', 'WITH'].includes(t));
      for (const tok of tokens) {
        if (!availableLicenses.has(tok)) {
          errors.push(`${rel}: license '${tok}' is missing matching LICENSES/${tok}.txt`);
        }
      }
    }
  }

  // 3. Verify third-party attributions are preserved cleanly and NOT relicensed under MIT
  const svgPath = path.join(ROOT, 'frontend/public/social-icons.svg');
  if (fs.existsSync(svgPath)) {
    const svgText = fs.readFileSync(svgPath, 'utf8');
    if (
      !svgText.includes('SPDX-FileCopyrightText: 2024 Fonticons, Inc.') ||
      !svgText.includes('SPDX-License-Identifier: CC-BY-4.0')
    ) {
      errors.push('frontend/public/social-icons.svg must preserve Fonticons CC-BY-4.0 SPDX attribution');
    }
  }

  const reusePath = path.join(ROOT, 'REUSE.toml');
  if (fs.existsSync(reusePath)) {
    const reuseText = fs.readFileSync(reusePath, 'utf8');
    for (const marker of [
      'vendor/cpal/**',
      'SPDX-License-Identifier = "Apache-2.0"',
      'frontend/src-tauri/binaries/ffmpeg*',
      'SPDX-License-Identifier = "LGPL-2.1-or-later"',
      'frontend/pnpm-lock.yaml',
      'frontend/src-tauri/migrations/*.sql',
      'frontend/public/social-icons.svg',
    ]) {
      if (!reuseText.includes(marker)) {
        errors.push(`REUSE.toml is missing required annotation entry: ${marker}`);
      }
    }
  }
  // REUSE-IgnoreEnd

  const vendorCargo = path.join(ROOT, 'vendor/cpal/Cargo.toml');
  if (fs.existsSync(vendorCargo)) {
    const vcText = fs.readFileSync(vendorCargo, 'utf8');
    if (!vcText.includes('license = "Apache-2.0"')) {
      errors.push('vendor/cpal/Cargo.toml third-party Apache-2.0 license declaration changed');
    }
  }

  if (errors.length > 0) {
    console.error(`Licensing validation failed (${errors.length} issue(s)):`);
    for (const err of errors.slice(0, 50)) {
      console.error(` - ${err}`);
    }
    if (errors.length > 50) {
      console.error(` ... and ${errors.length - 50} more errors.`);
    }
    process.exit(1);
  }

  console.log(
    `Licensing validation passed (${checkedInline} source files verified for inline SPDX copyright & license, ${files.length} workspace files accounted via inline headers + REUSE.toml).`
  );
}

main();
