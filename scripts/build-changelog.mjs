#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

/**
 * scripts/build-changelog.mjs
 * Parses CHANGELOG.md (Keep a Changelog format) and generates frontend/src/data/changelog.json
 * Enables 100% offline access to release notes in the About modal.
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Locate CHANGELOG.md
const possibleChangelogPaths = [
  resolve(__dirname, '../CHANGELOG.md'),
  resolve(__dirname, '../../CHANGELOG.md'),
  resolve(process.cwd(), 'CHANGELOG.md'),
  resolve(process.cwd(), '../CHANGELOG.md')
];

let changelogPath = possibleChangelogPaths.find(p => existsSync(p));
if (!changelogPath) {
  console.error('❌ Could not find CHANGELOG.md');
  process.exit(1);
}

// Locate target json output
const possibleOutputDirs = [
  resolve(__dirname, '../frontend/src/data'),
  resolve(__dirname, '../src/data'),
  resolve(process.cwd(), 'src/data'),
  resolve(process.cwd(), 'frontend/src/data')
];

let outputDir = possibleOutputDirs.find(p => existsSync(dirname(p)));
if (!outputDir) {
  outputDir = resolve(__dirname, '../frontend/src/data');
}

if (!existsSync(outputDir)) {
  mkdirSync(outputDir, { recursive: true });
}

const outputPath = resolve(outputDir, 'changelog.json');

console.log(`📖 Reading ${changelogPath}...`);
const raw = readFileSync(changelogPath, 'utf8');

const entries = [];
const versionHeadingRegex = /^##\s*\[([^\]]+)\]\s*-\s*([0-9]{4}-[0-9]{2}-[0-9]{2})/gm;

const matches = [];
let m;
while ((m = versionHeadingRegex.exec(raw)) !== null) {
  matches.push({
    version: m[1],
    date: m[2],
    index: m.index,
    length: m[0].length
  });
}

for (let i = 0; i < matches.length; i++) {
  const current = matches[i];
  const next = matches[i + 1];
  const start = current.index + current.length;
  const end = next ? next.index : raw.length;
  const body = raw.slice(start, end).trim();

  const sections = {};
  let currentSection = 'General';

  const lines = body.split('\n');
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('### ')) {
      currentSection = trimmed.replace(/^###\s+/, '').trim();
      if (!sections[currentSection]) {
        sections[currentSection] = [];
      }
    } else if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      const item = trimmed.replace(/^[-*]\s+/, '').trim();
      if (item) {
        if (!sections[currentSection]) {
          sections[currentSection] = [];
        }
        sections[currentSection].push(item);
      }
    }
  }

  entries.push({
    version: current.version,
    date: current.date,
    sections,
    rawText: body
  });
}

writeFileSync(outputPath, JSON.stringify(entries, null, 2), 'utf8');
console.log(`✅ Successfully generated changelog with ${entries.length} versions at:`);
console.log(`   ${outputPath}`);
