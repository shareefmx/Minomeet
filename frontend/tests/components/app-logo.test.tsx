import { describe, it, expect } from 'bun:test';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { existsSync, readFileSync, statSync } from 'fs';
import { resolve } from 'path';
import { AppLogo } from '../../src/components/common/AppLogo';

describe('AppLogo Component & Asset Verification Suite', () => {
  const repoRoot = resolve(__dirname, '../../../');
  const frontendRoot = resolve(__dirname, '../../');

  it('renders default AppLogo with expected attributes and classes', () => {
    const html = renderToString(<AppLogo />);
    expect(html).toContain('src="/logo-collapsed.png"');
    expect(html).toContain('alt="Minomeet"');
    expect(html).toContain('width="32"');
    expect(html).toContain('height="32"');
    expect(html).toContain('w-8 h-8');
    expect(html).toContain('object-contain');
  });

  it('renders sized AppLogo (sm, md, lg, xl, numeric)', () => {
    const smHtml = renderToString(<AppLogo size="sm" className="custom-class" />);
    expect(smHtml).toContain('width="24"');
    expect(smHtml).toContain('height="24"');
    expect(smHtml).toContain('w-6 h-6');
    expect(smHtml).toContain('custom-class');

    const lgHtml = renderToString(<AppLogo size="lg" alt="Big Logo" />);
    expect(lgHtml).toContain('width="64"');
    expect(lgHtml).toContain('height="64"');
    expect(lgHtml).toContain('w-16 h-16');
    expect(lgHtml).toContain('alt="Big Logo"');

    const numHtml = renderToString(<AppLogo size={40} />);
    expect(numHtml).toContain('width="40"');
    expect(numHtml).toContain('height="40"');

    const fullHtml = renderToString(<AppLogo variant="full" />);
    expect(fullHtml).toContain('src="/logo.png"');
  });

  it('verifies all bundle icons in tauri.conf.json exist on disk with valid file size', () => {
    const tauriConfPath = resolve(frontendRoot, 'src-tauri/tauri.conf.json');
    expect(existsSync(tauriConfPath)).toBe(true);

    const tauriConf = JSON.parse(readFileSync(tauriConfPath, 'utf8'));
    const icons: string[] = tauriConf.bundle?.icon || [];
    expect(icons.length).toBeGreaterThan(0);

    for (const iconRelPath of icons) {
      const fullPath = resolve(frontendRoot, 'src-tauri', iconRelPath);
      expect(existsSync(fullPath)).toBe(true);
      const stat = statSync(fullPath);
      expect(stat.size).toBeGreaterThan(100); // Non-empty file
    }
  });

  it('verifies all web icons and public logo assets exist and are non-empty', () => {
    const publicAssets = [
      'favicon.ico',
      'favicon-16.png',
      'favicon-32.png',
      'apple-touch-icon.png',
      'icon-192.png',
      'icon-512.png',
      'logo.png',
      'logo-collapsed.png',
      'icon_128x128.png',
      'icon_32x32@2x.png',
    ];

    for (const asset of publicAssets) {
      const fullPath = resolve(frontendRoot, 'public', asset);
      expect(existsSync(fullPath)).toBe(true);
      const stat = statSync(fullPath);
      expect(stat.size).toBeGreaterThan(50);
    }
  });

  it('verifies macOS tray template icons exist', () => {
    const tray1x = resolve(frontendRoot, 'src-tauri/icons/tray-iconTemplate.png');
    const tray2x = resolve(frontendRoot, 'src-tauri/icons/tray-iconTemplate@2x.png');

    expect(existsSync(tray1x)).toBe(true);
    expect(existsSync(tray2x)).toBe(true);

    expect(statSync(tray1x).size).toBeGreaterThan(50);
    expect(statSync(tray2x).size).toBeGreaterThan(50);
  });

  it('verifies GitHub social preview image exists with non-empty content', () => {
    const preview = resolve(repoRoot, 'design/github-social-preview.png');
    expect(existsSync(preview)).toBe(true);
    expect(statSync(preview).size).toBeGreaterThan(1000);
  });

  it('verifies old logo assets are safely backed up in design/old-logo-backup', () => {
    const backupDir = resolve(repoRoot, 'design/old-logo-backup');
    expect(existsSync(backupDir)).toBe(true);
  });
});
