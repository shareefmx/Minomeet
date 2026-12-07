// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, it, expect } from 'bun:test';
import fs from 'fs';
import path from 'path';

describe('Version Consistency Across Minomeet Desktop', () => {
  const rootDir = path.resolve(__dirname, '../../..');
  const packageJsonPath = path.join(rootDir, 'frontend/package.json');
  const tauriConfPath = path.join(rootDir, 'frontend/src-tauri/tauri.conf.json');
  const cargoTomlPath = path.join(rootDir, 'frontend/src-tauri/Cargo.toml');

  it('all three version files must exist', () => {
    expect(fs.existsSync(packageJsonPath)).toBe(true);
    expect(fs.existsSync(tauriConfPath)).toBe(true);
    expect(fs.existsSync(cargoTomlPath)).toBe(true);
  });

  it('package.json, tauri.conf.json, and Cargo.toml must have identical version strings', () => {
    const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
    const tauri = JSON.parse(fs.readFileSync(tauriConfPath, 'utf8'));
    const cargoContent = fs.readFileSync(cargoTomlPath, 'utf8');

    const pkgVersion = pkg.version;
    const tauriVersion = tauri.version;

    // Extract version from Cargo.toml under [package]
    const match = cargoContent.match(/^version\s*=\s*"([^"]+)"/m);
    expect(match).not.toBeNull();
    const cargoVersion = match ? match[1] : null;

    expect(pkgVersion).toBeDefined();
    expect(tauriVersion).toBeDefined();
    expect(cargoVersion).toBeDefined();

    expect(pkgVersion).toBe(tauriVersion);
    expect(cargoVersion).toBe(tauriVersion);
  });

  it('version must follow standard semantic versioning (X.Y.Z)', () => {
    const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
    expect(pkg.version).toMatch(/^\d+\.\d+\.\d+(-[a-zA-Z0-9.]+)?$/);
  });

  it('contains zero hard-coded app version literals inside frontend/src (outside changelog.json)', () => {
    const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
    const currentVersion = String(pkg.version).trim();
    const srcDir = path.join(rootDir, 'frontend/src');
    const violations: string[] = [];

    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) {
          const content = fs.readFileSync(full, 'utf8');
          if (content.includes(currentVersion)) {
            violations.push(path.relative(rootDir, full));
          }
        }
      }
    };

    walk(srcDir);
    expect(violations).toEqual([]);
  });
});
