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
});
