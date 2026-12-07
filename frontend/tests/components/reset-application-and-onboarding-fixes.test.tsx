// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, it, expect } from 'bun:test';
import { readFileSync } from 'fs';
import { resolve } from 'path';

describe('Settings General Clean Reset & Onboarding Setup Fixes', () => {
  const settingsPath = resolve(__dirname, '../../src/components/screens/SettingsScreen.tsx');
  const apiPath = resolve(__dirname, '../../src/services/api.ts');
  const pagePath = resolve(__dirname, '../../src/app/page.tsx');
  const onboardingCtxPath = resolve(__dirname, '../../src/contexts/OnboardingContext.tsx');
  const onboardingFlowPath = resolve(__dirname, '../../src/components/onboarding/OnboardingFlow.tsx');
  const downloadStepPath = resolve(__dirname, '../../src/components/onboarding/steps/DownloadProgressStep.tsx');
  const connectorPath = resolve(__dirname, '../../src/components/onboarding/shared/AIProviderConnector.tsx');
  const floatingPillPath = resolve(__dirname, '../../src/components/onboarding/shared/SummaryModelFloatingPill.tsx');
  const resetRustPath = resolve(__dirname, '../../src-tauri/src/reset.rs');
  const libRustPath = resolve(__dirname, '../../src-tauri/src/lib.rs');

  it('Settings General ends with Reset Application, Cache & Installed Models card and confirmation modal', () => {
    const settingsContent = readFileSync(settingsPath, 'utf8');

    expect(settingsContent).toContain('data-testid="reset-application-card"');
    expect(settingsContent).toContain('Reset Application, Cache &amp; Installed Models');
    expect(settingsContent).toContain('data-testid="open-reset-application-btn"');
    expect(settingsContent).toContain('data-testid="reset-application-modal"');
    expect(settingsContent).toContain('data-testid="reset-delete-recordings-checkbox"');
    expect(settingsContent).toContain('data-testid="confirm-reset-application-btn"');
    expect(settingsContent).toContain('api.resetApplication(resetDeleteRecordings)');
    expect(settingsContent).toContain('api.relaunchApplication()');
    expect(settingsContent).not.toMatch(/purple|violet|indigo/i);

    const versionIdx = settingsContent.indexOf('Minomeet AI Version &amp; GitHub Updates');
    const resetIdx = settingsContent.indexOf('data-testid="reset-application-card"');
    expect(versionIdx).toBeGreaterThan(-1);
    expect(resetIdx).toBeGreaterThan(versionIdx);
  });

  it('Tauri reset command cancels downloads, stops sidecar, closes SQLite pool, clears caches/models/keychain, and relaunches', () => {
    const resetRust = readFileSync(resetRustPath, 'utf8');
    const libRust = readFileSync(libRustPath, 'utf8');
    const apiContent = readFileSync(apiPath, 'utf8');

    expect(resetRust).toContain('pub async fn reset_application_data');
    expect(resetRust).toContain('pub fn relaunch_application');
    expect(resetRust).toContain('is_recording().await');
    expect(resetRust).toContain('force_shutdown_sidecar().await');
    expect(resetRust).toContain('state.db_manager.pool().close().await');
    expect(resetRust).toContain('clear_all_browsing_data()');
    expect(resetRust).toContain('delete_all_tokens()');
    expect(resetRust).toContain('crate::summary::keychain::delete_key');
    expect(resetRust).toContain('app.restart()');

    expect(libRust).toContain('reset::reset_application_data');
    expect(libRust).toContain('reset::relaunch_application');

    expect(apiContent).toContain("invoke<{\n        removedEntries: number;");
    expect(apiContent).toContain("'reset_application_data'");
    expect(apiContent).toContain("'relaunch_application'");
    expect(apiContent).toContain('localStorage.clear()');
    expect(apiContent).toContain('sessionStorage.clear()');
  });

  it('Root Page verifies Tauri onboarding status rather than trusting stale localStorage and listens for reset', () => {
    const pageContent = readFileSync(pagePath, 'utf8');

    expect(pageContent).toContain('if (isTauri())');
    expect(pageContent).toContain("invoke<{ completed: boolean } | null>('get_onboarding_status')");
    expect(pageContent).toContain("window.addEventListener('minomeet-app-reset', handleAppReset)");
  });

  it('Onboarding fixes persist selected_mode, dynamic totalSteps (3 vs 4), cancelled state, and API test gating', () => {
    const ctx = readFileSync(onboardingCtxPath, 'utf8');
    const flow = readFileSync(onboardingFlowPath, 'utf8');
    const download = readFileSync(downloadStepPath, 'utf8');
    const connector = readFileSync(connectorPath, 'utf8');
    const pill = readFileSync(floatingPillPath, 'utf8');

    // Mode persistence & platform step count
    expect(ctx).toContain("selected_mode?: 'local' | 'api'");
    expect(ctx).toContain('selected_mode: setupMode');
    expect(ctx).toContain('const totalSteps = isMac ? 4 : 3');
    expect(ctx).toContain('parakeetCancelled');
    expect(ctx).toContain('summaryCancelled');

    // Non-macOS Step 4 guard
    expect(flow).toContain('isMac ? <PermissionsStep');

    // Floating pill only shows in local mode
    expect(pill).toContain("setupMode === 'local'");

    // DownloadProgressStep waits for resolved summary model, cancels local summary download on API mode switch, and preserves cancel state
    expect(download).toContain("if (setupMode === 'api')");
    expect(download).toContain("invoke<string>('builtin_ai_get_recommended_model')");
    expect(download).toContain('setParakeetCancelled(true)');
    expect(download).toContain('setSummaryCancelled(true)');
    expect(download).toContain('onTestStart=');

    // AIProviderConnector sets testing status and resets connected state when key/model/endpoint changes
    expect(connector).toContain('onTestStart?.()');
    expect(connector).toContain("if (testStatus === 'connected' || testStatus === 'error')");
    expect(connector).toContain('setFetchError');
    expect(connector).not.toContain('macOS Keychain');
    expect(connector).not.toContain('never leaves your Mac');
  });
});
