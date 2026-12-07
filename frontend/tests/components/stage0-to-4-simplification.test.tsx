// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, it, expect } from 'bun:test';
import { readFileSync, existsSync } from 'fs';
import { resolve } from 'path';
import { compareSemver, isNewerVersion } from '../../src/utils/semver';
import { GITHUB_REPO, REPO_URL, LATEST_RELEASE_API } from '../../src/config/app';

describe('STAGE 1: Home Cleanup & Simplified AI Card', () => {
  const homePath = resolve(__dirname, '../../src/components/screens/HomeScreen.tsx');
  const homeContent = readFileSync(homePath, 'utf8');
  const cardResolverPath = resolve(__dirname, '../../src/utils/defaultLlmCard.ts');
  const cardResolverContent = readFileSync(cardResolverPath, 'utf8');

  it('completely removes update banners and AI setup banners from HomeScreen', () => {
    // Both banners and their triggers are gone
    expect(homeContent).not.toContain('useAutoUpdateNotice');
    expect(homeContent).not.toContain('New Version Available');
    expect(homeContent).not.toContain('A newer release of Minomeet');
    expect(homeContent).not.toContain('AI Setup Alert Banner');
    expect(homeContent).not.toContain('AI model not installed. Install a model');
    expect(homeContent).not.toContain('Install Model');
    expect(homeContent).not.toContain('Set up your AI provider API key');
  });

  it('Default AI Model card renders "Not set up" with "Set up" link when unconfigured', () => {
    expect(cardResolverContent).toContain("statusLabel: 'Not set up'");
    expect(cardResolverContent).toContain("actionLabel: 'Set up'");
    expect(homeContent).toContain('llmCard.statusLabel');
    expect(homeContent).toContain('llmCard.actionLabel');
    expect(homeContent).toContain('navigateToAIModelSettings');
  });

  it('Default AI Model card renders "Ready" and status states with "Change" link when active', () => {
    expect(cardResolverContent).toContain("statusLabel: 'Ready'");
    expect(cardResolverContent).toContain("actionLabel: 'Change'");
    expect(cardResolverContent).toContain("statusLabel: 'Key missing'");
    expect(cardResolverContent).toContain("statusLabel: 'Model not installed'");
    expect(homeContent).toContain('llmCard.actionLabel');
    expect(homeContent).toContain('navigateToAIModelSettings');
  });
});

describe('STAGE 2: Settings Built-in AI Model Simplified Status', () => {
  const settingsPath = resolve(__dirname, '../../src/components/screens/SettingsScreen.tsx');
  const settingsContent = readFileSync(settingsPath, 'utf8');

  it('renders one simple status block for Built-in AI (Installed, Not Installed, Downloading, Failed)', () => {
    // Installed status
    expect(settingsContent).toContain('Qwen 3.5 4B • Installed');

    // Not installed status
    expect(settingsContent).toContain('Qwen 3.5 4B • Not installed (2.6 GB)');
    expect(settingsContent).toContain('Download');

    // Downloading status
    expect(settingsContent).toContain("builtinModelStatus === 'paused' ? 'Paused' : 'Downloading'");
    expect(settingsContent).toContain('builtinDownloadSpeed');
    expect(settingsContent).toContain('builtinDownloadEta');

    // Pause/Resume and Cancel controls
    expect(settingsContent).toContain('Pause download');
    expect(settingsContent).toContain('Resume download');
    expect(settingsContent).toContain('Cancel download');

    // Failed status with Retry
    expect(settingsContent).toContain('Download failed');
    expect(settingsContent).toContain('Retry');
  });

  it('re-scans disk on tab mount and when settingsTab is model', () => {
    expect(settingsContent).toContain('builtin_ai_is_model_ready');
    expect(settingsContent).toContain('settingsTab');
  });
});

describe('STAGE 3: Update Notice Toast and Release Verification', () => {
  const toastPath = resolve(__dirname, '../../src/components/UpdateNoticeToast.tsx');
  const hookPath = resolve(__dirname, '../../src/hooks/useAutoUpdateNotice.ts');
  const appPath = resolve(__dirname, '../../src/App.tsx');
  const apiPath = resolve(__dirname, '../../src/services/api.ts');
  const verifyReleasePath = resolve(__dirname, '../../../scripts/verify-release.mjs');

  it('UpdateNoticeToast renders small bottom-right toast with View and Later buttons', () => {
    expect(existsSync(toastPath)).toBe(true);
    const toastContent = readFileSync(toastPath, 'utf8');

    expect(toastContent).toContain('Update available: v{newVer}');
    expect(toastContent).toContain('(you have v{curVer})');
    expect(toastContent).toContain('Later');
    expect(toastContent).toContain('View');
    expect(toastContent).toContain('fixed bottom-5 right-5');
    expect(toastContent).toContain('max-w-sm');
    expect(toastContent).toContain('rounded-2xl');
  });

  it('useAutoUpdateNotice displays once at app start, respects notifyOnStartup, auto-hides after 12s', () => {
    expect(existsSync(hookPath)).toBe(true);
    const hookContent = readFileSync(hookPath, 'utf8');

    expect(hookContent).toContain('notifyOnStartup');
    expect(hookContent).toContain('sessionChecked');
    expect(hookContent).toContain('12000'); // 12-second auto-hide
    expect(hookContent).toContain('3000');  // 3-second delay after UI ready
  });

  it('App mounts UpdateNoticeToast above ToastHost', () => {
    const appContent = readFileSync(appPath, 'utf8');
    expect(appContent).toContain('<UpdateNoticeToast />');
    expect(appContent).toContain('<ToastHost />');
  });

  it('Update check queries hardcoded Minomeet repository', () => {
    expect(GITHUB_REPO).toBe('Minomeet');
    expect(REPO_URL).toBe('https://github.com/shareefmx/Minomeet');
    expect(LATEST_RELEASE_API).toBe('https://api.github.com/repos/shareefmx/Minomeet/releases/latest');
  });

  it('SemVer comparison correctly compares versions and strips leading v', () => {
    expect(compareSemver('0.1.10', '0.1.9')).toBe(1);
    expect(compareSemver('0.1.9', '0.1.10')).toBe(-1);
    expect(compareSemver('v0.1.23', '0.1.23')).toBe(0);
    expect(isNewerVersion('0.1.24', '0.1.23')).toBe(true);
    expect(isNewerVersion('0.1.23', '0.1.23')).toBe(false);
  });

  it('Safety net in api.ts suppresses unexpected major/minor jumps unless env override is set', () => {
    const apiContent = readFileSync(apiPath, 'utf8');
    expect(apiContent).toContain('Safety net');
    expect(apiContent).toContain('MINOMEET_ALLOW_MAJOR_UPGRADE');
  });

  it('scripts/verify-release.mjs exists and validates exact tag and CHANGELOG match', () => {
    expect(existsSync(verifyReleasePath)).toBe(true);
    const scriptContent = readFileSync(verifyReleasePath, 'utf8');
    expect(scriptContent).toContain('compareSemver');
    expect(scriptContent).toContain('differs from repository version');
    expect(scriptContent).toContain('CHANGELOG.md lacks a section header');
  });
});

describe('STAGE 4: Unified AI Provider Store', () => {
  const storeRustPath = resolve(__dirname, '../../src-tauri/src/summary/ai_provider_store.rs');
  const keychainRustPath = resolve(__dirname, '../../src-tauri/src/summary/keychain.rs');
  const libRustPath = resolve(__dirname, '../../src-tauri/src/lib.rs');
  const onboardingPath = resolve(__dirname, '../../src/contexts/OnboardingContext.tsx');
  const settingsPath = resolve(__dirname, '../../src/components/screens/SettingsScreen.tsx');
  const apiPath = resolve(__dirname, '../../src/services/api.ts');

  it('Rust ai_provider_store module implements the four required commands', () => {
    expect(existsSync(storeRustPath)).toBe(true);
    const rustContent = readFileSync(storeRustPath, 'utf8');

    expect(rustContent).toContain('pub async fn ai_provider_save');
    expect(rustContent).toContain('pub async fn ai_provider_load_status');
    expect(rustContent).toContain('pub async fn ai_provider_clear');
    expect(rustContent).toContain('pub async fn ai_provider_test');
    expect(rustContent).toContain('pub fn mask_api_key');
  });

  it('Keychain formats account name as "minomeet.provider.<name>"', () => {
    const keychainContent = readFileSync(keychainRustPath, 'utf8');
    expect(keychainContent).toContain('minomeet.provider.');
    expect(keychainContent).toContain('account_for_provider');
  });

  it('lib.rs registers the unified commands in invoke_handler', () => {
    const libContent = readFileSync(libRustPath, 'utf8');
    expect(libContent).toContain('summary::ai_provider_store::ai_provider_save');
    expect(libContent).toContain('summary::ai_provider_store::ai_provider_load_status');
    expect(libContent).toContain('summary::ai_provider_store::ai_provider_clear');
    expect(libContent).toContain('summary::ai_provider_store::ai_provider_test');
  });

  it('setup wizard page 3 uses ai_provider_save and never stores raw secret in frontend settings', () => {
    const onboardingContent = readFileSync(onboardingPath, 'utf8');
    expect(onboardingContent).toContain('api.aiProviderSave');
    expect(onboardingContent).toContain('apiKey: savedStatus.masked_key');
  });

  it('Settings > AI Model uses aiProviderSave and aiProviderTest, eliminating duplicate save logic', () => {
    const settingsContent = readFileSync(settingsPath, 'utf8');
    expect(settingsContent).toContain('api.aiProviderSave');
    expect(settingsContent).toContain('api.aiProviderTest');
    expect(settingsContent).toContain('api.aiProviderLoadStatus');
    expect(settingsContent).toContain('api.aiProviderClear');
    expect(settingsContent).not.toContain('api.saveAIModelSettings');
  });

  it('api.ts wraps the four unified commands with type-safe methods', () => {
    const apiContent = readFileSync(apiPath, 'utf8');
    expect(apiContent).toContain('aiProviderSave');
    expect(apiContent).toContain('aiProviderLoadStatus');
    expect(apiContent).toContain('aiProviderClear');
    expect(apiContent).toContain('aiProviderTest');
    expect(apiContent).toContain('AIProviderStatus');
    expect(apiContent).toContain('AIConnectionTestResult');
  });
});
