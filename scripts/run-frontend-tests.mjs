#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { toRepositoryCoveragePath } from './coverage-paths.mjs';

const args = process.argv.slice(2);
const wantCoverage = args.includes('--coverage');
const junitIdx = args.indexOf('--junit');
const junitOut = junitIdx >= 0 ? args[junitIdx + 1] : null;
const passthrough = args.filter((a, idx) => a !== '--coverage' && idx !== junitIdx && idx !== junitIdx + 1);

const cwd = process.cwd();
const testsRoot = path.join(cwd, 'tests');

function collectTests(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectTests(full));
    } else if (/\.test\.(ts|tsx|js|mjs|jsx)$/.test(entry.name)) {
      out.push(path.relative(cwd, full));
    }
  }
  return out.sort();
}

function mergeLcov(lcovFiles, outPath) {
  /** @type {Map<string, { fnLines: Map<string, number>, fnHits: Map<string, number>, da: Map<number, number> }>} */
  const records = new Map();

  for (const file of lcovFiles) {
    if (!fs.existsSync(file)) continue;
    const text = fs.readFileSync(file, 'utf8');
    let current = null;
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line) continue;
      if (line.startsWith('SF:')) {
        // Bun runs from frontend/, but Codecov parses uploads from the repo root.
        // Store paths exactly as they appear in Git so frontend lines map correctly.
        const sf = toRepositoryCoveragePath(line.slice(3), cwd, path.resolve(cwd, '..'));
        if (!records.has(sf)) {
          records.set(sf, { fnLines: new Map(), fnHits: new Map(), da: new Map() });
        }
        current = records.get(sf);
      } else if (!current) {
        continue;
      } else if (line.startsWith('FN:')) {
        const comma = line.indexOf(',', 3);
        if (comma > 3) {
          const lineNo = Number(line.slice(3, comma));
          const name = line.slice(comma + 1);
          if (!current.fnLines.has(name)) current.fnLines.set(name, lineNo);
        }
      } else if (line.startsWith('FNDA:')) {
        const comma = line.indexOf(',', 5);
        if (comma > 5) {
          const hits = Number(line.slice(5, comma)) || 0;
          const name = line.slice(comma + 1);
          current.fnHits.set(name, (current.fnHits.get(name) || 0) + hits);
        }
      } else if (line.startsWith('DA:')) {
        const parts = line.slice(3).split(',');
        const lineNo = Number(parts[0]);
        const hits = Number(parts[1]) || 0;
        current.da.set(lineNo, (current.da.get(lineNo) || 0) + hits);
      } else if (line === 'end_of_record') {
        current = null;
      }
    }
  }

  const lines = ['TN:'];
  for (const [sf, rec] of [...records.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    lines.push(`SF:${sf}`);
    for (const [name, lineNo] of rec.fnLines.entries()) {
      lines.push(`FN:${lineNo},${name}`);
    }
    let fnh = 0;
    for (const [name] of rec.fnLines.entries()) {
      const hits = rec.fnHits.get(name) || 0;
      if (hits > 0) fnh += 1;
      lines.push(`FNDA:${hits},${name}`);
    }
    lines.push(`FNF:${rec.fnLines.size}`);
    lines.push(`FNH:${fnh}`);
    let lh = 0;
    for (const [lineNo, hits] of [...rec.da.entries()].sort((a, b) => a[0] - b[0])) {
      if (hits > 0) lh += 1;
      lines.push(`DA:${lineNo},${hits}`);
    }
    lines.push(`LF:${rec.da.size}`);
    lines.push(`LH:${lh}`);
    lines.push('end_of_record');
  }
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `${lines.join('\n')}\n`, 'utf8');
}

function mergeJunit(xmlFiles, outPath) {
  const suites = [];
  const totals = { tests: 0, failures: 0, errors: 0, skipped: 0, time: 0 };

  const readAttributes = (tag) => {
    const attributes = {};
    const matcher = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    for (const match of tag.matchAll(matcher)) {
      attributes[match[1]] = match[2] ?? match[3] ?? '';
    }
    return attributes;
  };

  const extractTopLevelSuites = (xml, file) => {
    const rootStart = xml.indexOf('<testsuites');
    const rootOpenEnd = rootStart >= 0 ? xml.indexOf('>', rootStart) : -1;
    const rootCloseStart = xml.lastIndexOf('</testsuites>');
    if (rootStart < 0 || rootOpenEnd < 0 || rootCloseStart < rootOpenEnd) {
      throw new Error(`Invalid Bun JUnit report in ${file}: missing testsuites root`);
    }

    const content = xml.slice(rootOpenEnd + 1, rootCloseStart);
    const tags = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[[\s\S]*?\]\]>|<[^>]+>/g;
    const extracted = [];
    let suiteDepth = 0;
    let suiteStart = -1;

    for (const match of content.matchAll(tags)) {
      const tag = match[0];
      if (tag.startsWith('<!--') || tag.startsWith('<?') || tag.startsWith('<![CDATA[')) continue;

      if (/^<testsuite\b/.test(tag)) {
        if (suiteDepth === 0) suiteStart = match.index;
        if (/\/\s*>$/.test(tag)) {
          if (suiteDepth === 0) extracted.push(tag);
        } else {
          suiteDepth += 1;
        }
      } else if (/^<\/testsuite\s*>$/.test(tag)) {
        suiteDepth -= 1;
        if (suiteDepth < 0) {
          throw new Error(`Invalid Bun JUnit report in ${file}: unmatched testsuite close`);
        }
        if (suiteDepth === 0) {
          extracted.push(content.slice(suiteStart, match.index + tag.length));
          suiteStart = -1;
        }
      }
    }

    if (suiteDepth !== 0 || extracted.length === 0) {
      throw new Error(`Invalid Bun JUnit report in ${file}: incomplete or empty testsuites`);
    }
    return extracted;
  };

  for (const file of xmlFiles) {
    if (!fs.existsSync(file)) continue;
    const xml = fs.readFileSync(file, 'utf8');
    for (const suite of extractTopLevelSuites(xml, file)) {
      const openingTag = suite.match(/^<testsuite\b[^>]*>/)?.[0];
      if (!openingTag) continue;
      const attributes = readAttributes(openingTag);
      for (const key of ['tests', 'failures', 'errors', 'skipped']) {
        totals[key] += Number(attributes[key]) || 0;
      }
      totals.time += Number(attributes.time) || 0;
      suites.push(suite);
    }
  }

  if (suites.length === 0) {
    throw new Error('No valid Bun JUnit test suites were produced');
  }

  const time = totals.time.toFixed(6).replace(/0+$/, '').replace(/\.$/, '') || '0';
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<testsuites name="Minomeet frontend tests" tests="${totals.tests}" failures="${totals.failures}" errors="${totals.errors}" skipped="${totals.skipped}" time="${time}">\n${suites.join('\n')}\n</testsuites>\n`;
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, body, 'utf8');
}

if (passthrough.length > 0) {
  const cmdArgs = ['test', ...(wantCoverage ? ['--coverage'] : []), ...passthrough];
  const res = spawnSync('bun', cmdArgs, { stdio: 'inherit', cwd });
  process.exit(res.status ?? 1);
}

const allTests = collectTests(testsRoot);
const sharedTests = [];
const isolatedTests = [];

for (const rel of allTests) {
  const content = fs.readFileSync(path.join(cwd, rel), 'utf8');
  // Bun shares mock.module() across files in the same worker; isolate files using mock.module.
  if (content.includes('mock.module(')) {
    isolatedTests.push(rel);
  } else {
    sharedTests.push(rel);
  }
}

const covRoot = path.join(cwd, 'coverage');
const batchTmp = path.join(covRoot, '.batches');
fs.rmSync(batchTmp, { recursive: true, force: true });
fs.mkdirSync(batchTmp, { recursive: true });

const batches = [];
if (sharedTests.length > 0) batches.push({ name: 'shared', files: sharedTests });
isolatedTests.forEach((f, idx) => batches.push({ name: `isolated-${idx}`, files: [f] }));

const lcovFiles = [];
const junitFiles = [];
let overallStatus = 0;

for (const batch of batches) {
  const cmdArgs = ['test'];
  if (wantCoverage) {
    const dir = path.join(batchTmp, batch.name);
    fs.mkdirSync(dir, { recursive: true });
    cmdArgs.push('--coverage', '--coverage-reporter=lcov', `--coverage-dir=${dir}`);
    lcovFiles.push(path.join(dir, 'lcov.info'));
  }
  if (junitOut) {
    const jFile = path.join(batchTmp, `${batch.name}-junit.xml`);
    cmdArgs.push('--reporter=junit', `--reporter-outfile=${jFile}`);
    junitFiles.push(jFile);
  }
  cmdArgs.push(...batch.files);
  console.log(`\n==> Running Bun test batch [${batch.name}] (${batch.files.length} file(s))`);
  const res = spawnSync('bun', cmdArgs, { stdio: 'inherit', cwd });
  if ((res.status ?? 1) !== 0) {
    overallStatus = res.status ?? 1;
  }
}

if (wantCoverage) {
  mergeLcov(lcovFiles, path.join(covRoot, 'lcov.info'));
}
if (junitOut) {
  mergeJunit(junitFiles, path.resolve(cwd, junitOut));
}
fs.rmSync(batchTmp, { recursive: true, force: true });

if (overallStatus !== 0) {
  process.exit(overallStatus);
}
console.log(`\nAll ${allTests.length} test files passed (${sharedTests.length} shared + ${isolatedTests.length} mock-isolated).`);
