#!/usr/bin/env node
// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

/**
 * Fetches and verifies pinned LGPL static FFmpeg sidecar binaries for Minomeet.
 *
 * Usage:
 *   node scripts/fetch-ffmpeg.mjs [--target <rust-triple>] [--force] [--all]
 */

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');
const tauriRoot = path.join(repoRoot, 'frontend', 'src-tauri');
const manifestPath = path.join(tauriRoot, 'ffmpeg-sources.json');
const binariesDir = path.join(tauriRoot, 'binaries');

function detectHostTriple() {
  const platform = process.platform;
  const arch = process.arch;
  if (platform === 'darwin' && arch === 'arm64') return 'aarch64-apple-darwin';
  if (platform === 'darwin' && arch === 'x64') return 'x86_64-apple-darwin';
  if (platform === 'win32' && arch === 'x64') return 'x86_64-pc-windows-msvc';
  if (platform === 'linux' && arch === 'x64') return 'x86_64-unknown-linux-gnu';
  if (platform === 'linux' && arch === 'arm64') return 'aarch64-unknown-linux-gnu';
  throw new Error(`Unsupported host platform/arch for FFmpeg fetch: ${platform}/${arch}`);
}

function sha256Buffer(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function sha256File(filePath) {
  return sha256Buffer(fs.readFileSync(filePath));
}

function findBinaryRecursive(dir, runtimeBinaryName) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = findBinaryRecursive(full, runtimeBinaryName);
      if (found) return found;
    } else if (entry.isFile() && entry.name === runtimeBinaryName) {
      return full;
    }
  }
  return null;
}

function parseArgs(argv) {
  let target = null;
  let force = false;
  let all = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--force') {
      force = true;
    } else if (arg === '--all') {
      all = true;
    } else if (arg === '--target') {
      target = argv[i + 1];
      if (!target) throw new Error('--target requires a value');
      i += 1;
    } else if (arg.startsWith('--target=')) {
      target = arg.slice('--target='.length);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return { target, force, all };
}

async function fetchTarget(targetTriple, spec, force) {
  const destPath = path.join(binariesDir, spec.sidecarName);
  const stampPath = `${destPath}.sha256`;

  if (!force && fs.existsSync(destPath)) {
    const existingBinHashOk = spec.binarySha256
      ? sha256File(destPath) === spec.binarySha256
      : fs.existsSync(stampPath) && fs.readFileSync(stampPath, 'utf8').trim() === spec.archiveSha256;

    if (existingBinHashOk) {
      if (process.platform !== 'win32') {
        fs.chmodSync(destPath, 0o755);
      }
      console.log(`[fetch-ffmpeg] Up to date: ${spec.sidecarName} (${spec.version}, ${spec.license})`);
      return;
    }
    console.log(`[fetch-ffmpeg] Existing ${spec.sidecarName} does not match pinned ${spec.license} ${spec.version}; refreshing.`);
  }

  console.log(`[fetch-ffmpeg] Downloading ${targetTriple} (${spec.version}, ${spec.license})...`);
  const response = await fetch(spec.url, { redirect: 'follow' });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} downloading ${spec.url}`);
  }

  const archiveBuf = Buffer.from(await response.arrayBuffer());
  const actualArchiveSha = sha256Buffer(archiveBuf);
  if (actualArchiveSha !== spec.archiveSha256) {
    throw new Error(
      `SHA256 mismatch for ${targetTriple} archive: expected ${spec.archiveSha256}, got ${actualArchiveSha}`
    );
  }

  fs.mkdirSync(binariesDir, { recursive: true });
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), `minomeet-ffmpeg-${targetTriple}-`));

  try {
    if (spec.archiveType === 'gz') {
      const binaryBuf = zlib.gunzipSync(archiveBuf);
      if (spec.binarySha256) {
        const binHash = sha256Buffer(binaryBuf);
        if (binHash !== spec.binarySha256) {
          throw new Error(
            `SHA256 mismatch for ${targetTriple} binary: expected ${spec.binarySha256}, got ${binHash}`
          );
        }
      }
      fs.writeFileSync(destPath, binaryBuf);
    } else if (spec.archiveType === 'zip') {
      const archiveFile = path.join(tempDir, 'ffmpeg.zip');
      const extractDir = path.join(tempDir, 'out');
      fs.writeFileSync(archiveFile, archiveBuf);
      fs.mkdirSync(extractDir, { recursive: true });
      if (process.platform === 'win32') {
        execFileSync(
          'powershell',
          ['-NoProfile', '-Command', `Expand-Archive -Path '${archiveFile}' -DestinationPath '${extractDir}' -Force`],
          { stdio: 'inherit' }
        );
      } else {
        execFileSync('unzip', ['-q', '-o', archiveFile, '-d', extractDir], { stdio: 'inherit' });
      }
      const extractedBin = findBinaryRecursive(extractDir, spec.runtimeBinaryName);
      if (!extractedBin) {
        throw new Error(`Could not find ${spec.runtimeBinaryName} inside ${targetTriple} zip archive`);
      }
      fs.copyFileSync(extractedBin, destPath);
    } else if (spec.archiveType === 'tar.xz') {
      const archiveFile = path.join(tempDir, 'ffmpeg.tar.xz');
      const extractDir = path.join(tempDir, 'out');
      fs.writeFileSync(archiveFile, archiveBuf);
      fs.mkdirSync(extractDir, { recursive: true });
      execFileSync('tar', ['-xJf', archiveFile, '-C', extractDir], { stdio: 'inherit' });
      const extractedBin = findBinaryRecursive(extractDir, spec.runtimeBinaryName);
      if (!extractedBin) {
        throw new Error(`Could not find ${spec.runtimeBinaryName} inside ${targetTriple} tar.xz archive`);
      }
      fs.copyFileSync(extractedBin, destPath);
    } else {
      throw new Error(`Unsupported archiveType "${spec.archiveType}" for ${targetTriple}`);
    }

    if (process.platform !== 'win32') {
      fs.chmodSync(destPath, 0o755);
    }
    fs.writeFileSync(stampPath, `${spec.archiveSha256}\n`, 'utf8');
    console.log(`[fetch-ffmpeg] Installed verified LGPL binary -> ${destPath}`);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function main() {
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const { target, force, all } = parseArgs(process.argv.slice(2));
  const targetTriples = all
    ? Object.keys(manifest.targets)
    : [target || detectHostTriple()];

  for (const triple of targetTriples) {
    const spec = manifest.targets[triple];
    if (!spec) {
      throw new Error(
        `No FFmpeg source configured for target "${triple}". Supported targets: ${Object.keys(manifest.targets).join(', ')}`
      );
    }
    await fetchTarget(triple, spec, force);
  }
}

main().catch((err) => {
  console.error(`[fetch-ffmpeg] ERROR: ${err.message}`);
  process.exit(1);
});
