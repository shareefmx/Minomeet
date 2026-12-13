// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, it, expect } from 'bun:test';
import { readFileSync, existsSync } from 'fs';
import { resolve } from 'path';

describe('Settings Tab Bar, Storage Scanner, and Mail Client Verification Suite', () => {
  const desktopRoot = resolve(__dirname, '../../');

  it('STAGE 1: SettingsScreen has restored older header menu UI with responsive scroll, keyboard nav, and auto-scroll', () => {
    const settingsPath = resolve(desktopRoot, 'src/components/screens/SettingsScreen.tsx');
    expect(existsSync(settingsPath)).toBe(true);
    const content = readFileSync(settingsPath, 'utf8');

    // Older header menu UI restored directly in SettingsScreen
    expect(content).toContain('role="tablist"');
    expect(content).toContain('role="tab"');
    expect(content).toContain('aria-label="Settings Tabs"');
    expect(content).toContain('aria-selected={isActive}');
    expect(content).toContain('tabIndex={isActive ? 0 : -1}');

    // Visual styling contract: blue active underline, text-xs bold
    expect(content).toContain('border-[#2563eb] text-[#2563eb]');
    expect(content).toContain('text-xs font-bold border-b-2');

    // Responsive horizontal scrolling and padding
    expect(content).toContain('overflow-x-auto no-scrollbar scroll-smooth');
    expect(content).toContain('px-3 sm:px-6 pt-3 sm:pt-5');
    expect(content).toContain('shrink-0');

    // Adaptive typography on narrow screens
    expect(content).toContain('hidden md:inline');
    expect(content).toContain('md:hidden');

    // Active tab auto-scroll into view contract
    expect(content).toContain('scrollIntoView');
    expect(content).toContain('activeTabButtonRef');

    // Keyboard navigation (ArrowLeft, ArrowRight, Home, End)
    expect(content).toContain('handleTabKeyDown');
    expect(content).toContain('ArrowRight');
    expect(content).toContain('ArrowLeft');
    expect(content).toContain('Home');
    expect(content).toContain('End');
  });

  it('STAGE 2: Storage scanner scans subfolders recursively and removes hardcoded user paths', () => {
    const storageRsPath = resolve(desktopRoot, 'src-tauri/src/audio/storage.rs');
    expect(existsSync(storageRsPath)).toBe(true);
    const storageRs = readFileSync(storageRsPath, 'utf8');

    // Rust recursive scanner contract
    expect(storageRs).toContain('pub fn storage_scan');
    expect(storageRs).toContain('pub fn expand_tilde');
    expect(storageRs).toContain('max_depth');
    expect(storageRs).toContain('symlink_meta.file_type().is_symlink()');
    expect(storageRs).toContain('AUDIO_EXTENSIONS');
    expect(storageRs).toContain('api_get_storage_stats');
    expect(storageRs).toContain('api_scan_storage');

    // Frontend API maps storage stats
    const apiPath = resolve(desktopRoot, 'src/services/api.ts');
    const apiContent = readFileSync(apiPath, 'utf8');
    expect(apiContent).toContain('api_get_storage_stats');
    expect(apiContent).toContain('audioFoldersCount');
    expect(apiContent).toContain('audioLastModified');

    // SettingsScreen displays files in folders and eliminates hardcoded username
    const settingsPath = resolve(desktopRoot, 'src/components/screens/SettingsScreen.tsx');
    const settingsContent = readFileSync(settingsPath, 'utf8');
    expect(settingsContent).not.toMatch(/\/Users\/(?!\.\.\.\/)[^/]+\//);
    expect(settingsContent).toContain('foldersCount');
    expect(settingsContent).toContain('audioFoldersCount');
  });

  it('STAGE 3: FollowUpEmailModal opens mail client via native Tauri command with CRLF and webmail fallbacks', () => {
    const modalPath = resolve(desktopRoot, 'src/components/modals/FollowUpEmailModal.tsx');
    expect(existsSync(modalPath)).toBe(true);
    const modalContent = readFileSync(modalPath, 'utf8');

    // Build mailto function
    expect(modalContent).toContain('export function buildMailto');
    expect(modalContent).toContain('export function buildWebmailUrls');
    expect(modalContent).toContain('\\r\\n');
    expect(modalContent).toContain('open_mailto');
    expect(modalContent).toContain('exportService.copyToClipboard');
    expect(modalContent).toContain('gmail');
    expect(modalContent).toContain('outlook');

    // Rust open_mailto command exists
    const storageRsPath = resolve(desktopRoot, 'src-tauri/src/audio/storage.rs');
    const storageRs = readFileSync(storageRsPath, 'utf8');
    expect(storageRs).toContain('pub async fn open_mailto');
    expect(storageRs).toContain('starts_with("mailto:")');
  });
});
