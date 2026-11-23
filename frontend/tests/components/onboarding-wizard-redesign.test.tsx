import { describe, it, expect } from 'bun:test';
import { readFileSync, existsSync } from 'fs';
import { resolve } from 'path';

describe('ONBOARDING WIZARD REDESIGN & TOUR REMOVAL TEST SUITE', () => {
  const welcomeStepPath = resolve(__dirname, '../../src/components/onboarding/steps/WelcomeStep.tsx');
  const setupOverviewStepPath = resolve(__dirname, '../../src/components/onboarding/steps/SetupOverviewStep.tsx');
  const downloadProgressStepPath = resolve(__dirname, '../../src/components/onboarding/steps/DownloadProgressStep.tsx');
  const permissionsStepPath = resolve(__dirname, '../../src/components/onboarding/steps/PermissionsStep.tsx');
  const containerPath = resolve(__dirname, '../../src/components/onboarding/OnboardingContainer.tsx');
  const tourModalPath = resolve(__dirname, '../../src/components/modals/OnboardingTourModal.tsx');
  const appPath = resolve(__dirname, '../../src/App.tsx');
  const providerConnectorPath = resolve(__dirname, '../../src/components/onboarding/shared/AIProviderConnector.tsx');

  it('STAGE 1: OnboardingContainer eliminates fake header/footer and provides sticky bottom bar', () => {
    const containerContent = readFileSync(containerPath, 'utf8');
    // Ensure fake red/yellow/green drawn dots and fake logo badge are removed
    expect(containerContent).not.toContain('#ff5f56');
    expect(containerContent).not.toContain('#ffbd2e');
    expect(containerContent).not.toContain('#27c93f');
    expect(containerContent).not.toContain('Autonomous On-Device Meeting Intelligence');

    // Contains max-w-[640px], slim stepper progress indicator, and sticky bottom bar
    expect(containerContent).toContain('max-w-[640px]');
    expect(containerContent).toContain('ProgressIndicator');
    expect(containerContent).toContain('sticky');
    expect(containerContent).toContain('Back');
  });

  it('STAGE 2 (Page 1): Welcome step renders value props, Get Started, and setup duration', () => {
    const welcomeContent = readFileSync(welcomeStepPath, 'utf8');
    expect(welcomeContent).toContain('Meetings, minuted automatically');
    expect(welcomeContent).toContain('On-device Speech-to-Text');
    expect(welcomeContent).toContain('Intelligent Summaries');
    expect(welcomeContent).toContain('Safe Calendar Integration');
    expect(welcomeContent).toContain('Get Started');
    expect(welcomeContent).toContain('About 3 minutes');
  });

  it('STAGE 2 (Page 2): SetupOverviewStep supports Local vs API selection with disk space checks', () => {
    const setupContent = readFileSync(setupOverviewStepPath, 'utf8');
    expect(setupContent).toContain('Choose how to generate summaries');
    expect(setupContent).toContain('Run 100% locally');
    expect(setupContent).toContain('Use your own API key');
    expect(setupContent).toContain('~3.2 GB');
    expect(setupContent).toContain('~640 MB');
    expect(setupContent).toContain('Insufficient disk space');
    expect(setupContent).toContain("e.key === 'ArrowUp'");
    expect(setupContent).toContain("e.key === 'ArrowDown'");
  });

  it('STAGE 2 & 3 (Page 3): DownloadProgressStep adapts layout for Local vs API and fixes download bugs', () => {
    const downloadContent = readFileSync(downloadProgressStepPath, 'utf8');
    // Dual cards in Local mode vs single card + AIProviderConnector in API mode
    expect(downloadContent).toContain('Transcription Engine');
    expect(downloadContent).toContain('Summary Engine');
    expect(downloadContent).toContain('AIProviderConnector');
    expect(downloadContent).toContain('Total Setup Progress');

    // Real status states including verifying
    expect(downloadContent).toContain('Verifying model...');
    expect(downloadContent).toContain('Ready');
    expect(downloadContent).toContain('handleCancelParakeet');
    expect(downloadContent).toContain('handleRetryParakeet');

    // Bug fixes: Continue button spinner only spins when completing, not when disabled
    expect(downloadContent).not.toContain('(isCompleting || !parakeetDownloaded) ?');
    expect(downloadContent).toContain('canContinue');
  });

  it('STAGE 2 (Page 4): PermissionsStep has Microphone and System Audio rows with deep links and focus refresh', () => {
    const permissionsContent = readFileSync(permissionsStepPath, 'utf8');
    expect(permissionsContent).toContain('Microphone');
    expect(permissionsContent).toContain('System Audio');
    expect(permissionsContent).toContain('Privacy_Microphone');
    expect(permissionsContent).toContain('Privacy_ScreenCapture');
    expect(permissionsContent).toContain("window.addEventListener('focus'");
    expect(permissionsContent).toContain('Finish Setup');
    expect(permissionsContent).toContain("I'll do this later");
  });

  it('STAGE 3: AIProviderConnector supports API key testing, fetch models, and honest privacy note', () => {
    const connectorContent = readFileSync(providerConnectorPath, 'utf8');
    expect(connectorContent).toContain('Connect Your AI Provider');
    expect(connectorContent).toContain('Test Connection');
    expect(connectorContent).toContain('testAIConnection');
    expect(connectorContent).toContain('fetchAIProviderModels');
    expect(connectorContent).toContain('Speech-to-text audio processing is 100% on-device');
  });

  it('STAGE 5: Old Product Tour is completely removed from the codebase', () => {
    // 1. File OnboardingTourModal.tsx must not exist
    expect(existsSync(tourModalPath)).toBe(false);

    // 2. App.tsx must have no tour imports or elements
    const appContent = readFileSync(appPath, 'utf8');
    expect(appContent).not.toContain('OnboardingTourModal');
    expect(appContent).not.toContain('<OnboardingTourModal');
  });
});
