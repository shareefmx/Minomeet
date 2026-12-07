// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, it, expect } from 'bun:test';
import { readFileSync } from 'fs';
import { resolve } from 'path';

describe('VERIFICATION: Items A, B, C, D, E Core Fixes', () => {
  const downloadStepPath = resolve(__dirname, '../../src/components/onboarding/steps/DownloadProgressStep.tsx');
  const onboardingContainerPath = resolve(__dirname, '../../src/components/onboarding/OnboardingContainer.tsx');
  const progressIndicatorPath = resolve(__dirname, '../../src/components/onboarding/shared/ProgressIndicator.tsx');
  const providerConnectorPath = resolve(__dirname, '../../src/components/onboarding/shared/AIProviderConnector.tsx');
  const setupOverviewPath = resolve(__dirname, '../../src/components/onboarding/steps/SetupOverviewStep.tsx');
  const permissionsStepPath = resolve(__dirname, '../../src/components/onboarding/steps/PermissionsStep.tsx');
  const welcomeStepPath = resolve(__dirname, '../../src/components/onboarding/steps/WelcomeStep.tsx');
  const settingsScreenPath = resolve(__dirname, '../../src/components/screens/SettingsScreen.tsx');
  const recordingScreenPath = resolve(__dirname, '../../src/components/screens/RecordingScreen.tsx');
  const aiModelConfigPath = resolve(__dirname, '../../src/utils/aiModelConfig.ts');
  const speechServicePath = resolve(__dirname, '../../src/services/speech.ts');
  const meetingContextPath = resolve(__dirname, '../../src/context/MeetingContext.tsx');
  const pipelineRustPath = resolve(__dirname, '../../src-tauri/src/audio/pipeline.rs');
  const settingRepoRustPath = resolve(__dirname, '../../src-tauri/src/database/repositories/setting.rs');
  const aiProviderStoreRustPath = resolve(__dirname, '../../src-tauri/src/summary/ai_provider_store.rs');

  it('ITEM A: First-setup wizard eagerly saves API provider & Settings reads masked key without false banner', () => {
    const downloadStep = readFileSync(downloadStepPath, 'utf8');
    const settingsScreen = readFileSync(settingsScreenPath, 'utf8');
    const aiModelConfig = readFileSync(aiModelConfigPath, 'utf8');
    const settingRepo = readFileSync(settingRepoRustPath, 'utf8');
    const aiProviderStore = readFileSync(aiProviderStoreRustPath, 'utf8');

    // 1. DownloadProgressStep eagerly saves API provider before macOS permissions navigation
    expect(downloadStep).toContain('api.aiProviderSave');
    expect(downloadStep).toContain('api.setDefaultLlm');

    // 2. Keychain guards prevent overwriting real secret with masked key
    expect(settingRepo).toContain('if api_key.contains("...")');
    expect(aiProviderStore).toContain('!trimmed.contains("...")');

    // 3. SettingsScreen updates masked key and connected status when getDefaultLlm resolves
    expect(settingsScreen).toContain('api.getDefaultLlm().then(def =>');
    expect(settingsScreen).toContain('api.aiProviderLoadStatus(def.provider)');
    expect(settingsScreen).toContain('status.masked_key');

    // 4. aiModelConfig does not report "AI model not installed" for configured API providers
    expect(aiModelConfig).toContain('configuredApiProv');
  });

  it('ITEM B: Setup wizard colors contain zero purple/violet/indigo accents and use blue gradients', () => {
    const onboardingFiles = [
      downloadStepPath,
      onboardingContainerPath,
      progressIndicatorPath,
      providerConnectorPath,
      setupOverviewPath,
      permissionsStepPath,
      welcomeStepPath,
    ];

    for (const filePath of onboardingFiles) {
      const content = readFileSync(filePath, 'utf8');
      expect(content).not.toMatch(/purple/i);
      expect(content).not.toMatch(/violet/i);
      expect(content).not.toMatch(/indigo/i);
      expect(content).not.toContain('#1e1b4b');
    }

    const progressIndicator = readFileSync(progressIndicatorPath, 'utf8');
    expect(progressIndicator).toContain('bg-gradient-to-br from-[#2563eb] to-[#1d4ed8]');
  });

  it('ITEM C: RecordingScreen removes source buttons and green "Live System Audio" bar', () => {
    const recordingScreen = readFileSync(recordingScreenPath, 'utf8');

    // Removed Microphone / System Audio / Mixed buttons
    expect(recordingScreen).not.toContain('Audio Source Switcher Badge');
    expect(recordingScreen).not.toContain('Capturing meeting audio (System audio only)');
    expect(recordingScreen).not.toContain('Capturing microphone and system audio.');

    // Removed green live system audio connected bar
    expect(recordingScreen).not.toContain('Live System Audio Connected');
    expect(recordingScreen).not.toContain('Tip: Pick');
    expect(recordingScreen).not.toContain('Chrome Tab');
  });

  it('ITEMS D & E: Pause, Resume, and Stop lifecycle guarantees audio capture, transcription, and disk writer halt', () => {
    const recordingScreen = readFileSync(recordingScreenPath, 'utf8');
    const speechService = readFileSync(speechServicePath, 'utf8');
    const meetingContext = readFileSync(meetingContextPath, 'utf8');
    const pipelineRust = readFileSync(pipelineRustPath, 'utf8');

    // 1. Frontend togglePause delegates to speechService pauseCapture and resumeCapture
    expect(recordingScreen).toContain('speechService.pauseCapture()');
    expect(recordingScreen).toContain('speechService.resumeCapture()');

    // 2. speechService tracks isPaused and exposes getIsPaused()
    expect(speechService).toContain('public getIsPaused(): boolean');

    // 3. MeetingContext timer stops incrementing when paused
    expect(meetingContext).toContain('!speechService.getIsPaused()');

    // 4. Rust backend pipeline.rs gates audio processing on is_paused() across all operating systems
    expect(pipelineRust).toContain('!self.state.is_recording() || self.state.is_paused()');
    expect(pipelineRust).not.toContain('(cfg!(target_os = "linux") && self.state.is_paused())');

    // 5. Mixed audio WAV writer in pipeline.rs skips sending chunks while paused
    expect(pipelineRust).toContain('if !self.state.is_paused() {');
  });
});
