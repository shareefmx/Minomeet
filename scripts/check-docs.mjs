#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

/**
 * Documentation, link, script-parity, and version consistency verifier.
 * Runs cleanly offline without external network dependencies.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const REQUIRED_DOCS = [
  'README.md',
  'CHANGELOG.md',
  'BUILD.md',
  'CONTRIBUTING.md',
  'CODE_OF_CONDUCT.md',
  'SECURITY.md',
  'SUPPORT.md',
  'THIRD_PARTY_NOTICES.md',
  'docs/CONTRIBUTORS.md',
  'docs/GOVERNANCE.md',
  'docs/MAINTAINERS.md',
  'docs/ROADMAP.md',
  'docs/SECURITY_ACKNOWLEDGMENTS.md',
  'docs/PRIVACY_POLICY.md',
  'docs/ARCHITECTURE.md',
  'docs/THREAT_MODEL.md',
  'docs/VULNERABILITY_RESPONSE.md',
  'docs/SECURITY_ARCHITECTURE.md',
  'docs/PRIVACY_ARCHITECTURE.md',
  'docs/CONTINUITY.md',
  'docs/QUICK_START.md',
  'docs/UPGRADE.md',
  'docs/VERSION_SUPPORT.md',
  'docs/ACCESSIBILITY.md',
  'docs/LOCALIZATION.md',
  'docs/ACHIEVEMENTS.md',
  'docs/DOCUMENTATION_MAINTENANCE.md',
  'docs/CODING_STANDARDS.md',
  'docs/BUILD_SYSTEM.md',
  'docs/REPRODUCIBLE_BUILDS.md',
  'docs/DEVELOPMENT_SETUP.md',
  'docs/INSTALLATION.md',
  'docs/DEPENDENCY_SECURITY.md',
  'docs/LICENSING.md',
  'docs/TESTING_POLICY.md',
  'docs/TEST_COVERAGE.md',
  'docs/REGRESSION_TESTS.md',
  'docs/CREDENTIAL_STORAGE.md',
  'docs/NETWORK_SECURITY.md',
  'docs/TLS_SECURITY.md',
  'docs/RELEASE_VERIFICATION.md',
  'docs/INPUT_VALIDATION.md',
  'docs/HARDENING.md',
  'docs/SECURITY_ASSURANCE_CASE.md',
  'docs/GOOD_FIRST_ISSUES.md',
  'docs/AUTH_AND_2FA_POLICY.md',
  'docs/CODE_REVIEW.md',
  'docs/WEBSITE_SECURITY.md',
  'docs/SECURITY_REVIEW.md',
  'docs/OPENSSF_COMPLIANCE_REPORT.md',
  'docs/OPENSSF_SILVER_BASICS_REPORT.md',
  'docs/OPENSSF_SILVER_REPORTING_REPORT.md',
  'docs/OPENSSF_SILVER_QUALITY_REPORT.md',
  'docs/OPENSSF_SILVER_SECURITY_REPORT.md',
  'docs/OPENSSF_GOLD_BASICS_REPORT.md',
  'docs/OPENSSF_GOLD_COMPLIANCE_REPORT.md',
];

const errors = [];

function checkRequiredFiles() {
  for (const rel of REQUIRED_DOCS) {
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) {
      errors.push(`Missing required documentation file: ${rel}`);
    }
  }
}

function collectMarkdownFiles() {
  const files = [];
  for (const entry of fs.readdirSync(ROOT, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.md')) {
      files.push(path.join(ROOT, entry.name));
    }
  }
  const docsRoot = path.join(ROOT, 'docs');
  if (fs.existsSync(docsRoot)) {
    const stack = [docsRoot];
    while (stack.length > 0) {
      const dir = stack.pop();
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          stack.push(full);
        } else if (entry.isFile() && entry.name.endsWith('.md')) {
          files.push(full);
        }
      }
    }
  }
  return files.sort();
}

function stripFencedCodeAndInlineCode(markdown) {
  return markdown
    .replace(/```[\s\S]*?```/g, '')
    .replace(/~~~[\s\S]*?~~~/g, '')
    .replace(/`[^`\n]*`/g, '');
}

function isExternalOrIgnoredTarget(target) {
  const lower = target.toLowerCase();
  return (
    !target ||
    target.startsWith('#') ||
    lower.startsWith('http://') ||
    lower.startsWith('https://') ||
    lower.startsWith('mailto:') ||
    lower.startsWith('tel:') ||
    lower.startsWith('data:')
  );
}

function checkMarkdownLinks(mdFiles) {
  const mdLinkRe = /!?\[[^\]]*\]\(([^)]+)\)/g;
  const htmlAttrRe = /\b(?:href|src)\s*=\s*["']([^"']+)["']/g;

  for (const absFile of mdFiles) {
    const relFile = path.relative(ROOT, absFile);
    const raw = fs.readFileSync(absFile, 'utf8');
    const cleaned = stripFencedCodeAndInlineCode(raw);

    const targets = [];
    for (const match of cleaned.matchAll(mdLinkRe)) {
      let target = match[1].trim();
      const titleSplit = target.match(/^(\S+)\s+["'].*["']$/);
      if (titleSplit) target = titleSplit[1];
      if (target.startsWith('<') && target.endsWith('>')) {
        target = target.slice(1, -1);
      }
      targets.push(target);
    }
    for (const match of cleaned.matchAll(htmlAttrRe)) {
      targets.push(match[1].trim());
    }

    for (const rawTarget of targets) {
      if (isExternalOrIgnoredTarget(rawTarget)) continue;
      const withoutHashOrQuery = rawTarget.split('#')[0].split('?')[0];
      if (!withoutHashOrQuery) continue;

      const resolved = withoutHashOrQuery.startsWith('/')
        ? path.join(ROOT, withoutHashOrQuery)
        : path.resolve(path.dirname(absFile), withoutHashOrQuery);

      if (!fs.existsSync(resolved)) {
        errors.push(`Broken link in ${relFile}: "${rawTarget}" (resolved to ${path.relative(ROOT, resolved)})`);
      }
    }
  }
}

function checkVersionConsistency() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'frontend/package.json'), 'utf8'));
  const tauriConf = JSON.parse(fs.readFileSync(path.join(ROOT, 'frontend/src-tauri/tauri.conf.json'), 'utf8'));
  const cargoToml = fs.readFileSync(path.join(ROOT, 'frontend/src-tauri/Cargo.toml'), 'utf8');
  const cargoVersionMatch = cargoToml.match(/^version\s*=\s*"([^"]+)"/m);
  const cargoVersion = cargoVersionMatch ? cargoVersionMatch[1] : null;
  const changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');

  if (pkg.version !== tauriConf.version) {
    errors.push(`Version mismatch: frontend/package.json (${pkg.version}) != tauri.conf.json (${tauriConf.version})`);
  }
  if (pkg.version !== cargoVersion) {
    errors.push(`Version mismatch: frontend/package.json (${pkg.version}) != Cargo.toml (${cargoVersion})`);
  }
  if (!changelog.includes(`## [${pkg.version}]`)) {
    errors.push(`CHANGELOG.md is missing entry "## [${pkg.version}]"`);
  }

  // Verify frontend package scripts cited in CONTRIBUTING.md and BUILD.md
  const expectedScripts = ['test', 'test:coverage', 'typecheck', 'lint', 'build'];
  for (const scriptName of expectedScripts) {
    if (!pkg.scripts || !pkg.scripts[scriptName]) {
      errors.push(`frontend/package.json is missing documented script "${scriptName}"`);
    }
  }
}

function checkPersonalPathLeaks(mdFiles) {
  const leakPatterns = [
    /\/Users\/[A-Za-z0-9._-]+/,
    /[A-Za-z]:\\Users\\[A-Za-z0-9._-]+/,
  ];
  for (const absFile of mdFiles) {
    const relFile = path.relative(ROOT, absFile);
    const content = fs.readFileSync(absFile, 'utf8');
    for (const pattern of leakPatterns) {
      const m = content.match(pattern);
      if (m) {
        errors.push(`Local machine path leak in ${relFile}: "${m[0]}"`);
      }
    }
  }
}

checkRequiredFiles();
const mdFiles = collectMarkdownFiles();
checkMarkdownLinks(mdFiles);
checkVersionConsistency();
checkPersonalPathLeaks(mdFiles);

if (errors.length > 0) {
  console.error(`Documentation verification failed (${errors.length} issue(s)):\n`);
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log(`Documentation verification passed (${mdFiles.length} markdown files checked, ${REQUIRED_DOCS.length} required docs verified).`);
