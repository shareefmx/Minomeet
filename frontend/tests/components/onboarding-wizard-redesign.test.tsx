import { describe, it, expect } from 'bun:test';
import { readFileSync, existsSync } from 'fs';
import { resolve } from 'path';

describe('REBUILT FIRST-LAUNCH SETUP WIZARD (OLD DESIGN & NEW CONTENT)', () => {
  const welcomeStepPath = resolve(__dirname, '../../src/components/onboarding/steps/WelcomeStep.tsx');
  const setupOverviewStepPath = resolve(__dirname, '../../src/components/onboarding/steps/SetupOverviewStep.tsx');
  const downloadProgressStepPath = resolve(__dirname, '../../src/components/onboarding/steps/DownloadProgressStep.tsx');
  const permissionsStepPath = resolve(__dirname, '../../src/components/onboarding/steps/PermissionsStep.tsx');
  const containerPath = resolve(__dirname, '../../src/components/onboarding/OnboardingContainer.tsx');
  const progressIndicatorPath = resolve(__dirname, '../../src/components/onboarding/shared/ProgressIndicator.tsx');
  const floatingPillPath = resolve(__dirname, '../../src/components/onboarding/shared/SummaryModelFloatingPill.tsx');
  const providerConnectorPath = resolve(__dirname, '../../src/components/onboarding/shared/AIProviderConnector.tsx');
  const tourModalPath = resolve(__dirname, '../../src/components/modals/OnboardingTourModal.tsx');
  const appPath = resolve(__dirname, '../../src/App.tsx');

  it('STAGE 1 & OLD DESIGN: Page 1 updated text and 4 feature points, no fake header/footer', () => {
    const welcomeContent = readFileSync(welcomeStepPath, 'utf8');
    const containerContent = readFileSync(containerPath, 'utf8');

    // Updated Page 1 text
    expect(welcomeContent).toContain('Welcome to Minomeet');
    expect(welcomeContent).toContain('Meetings in. Minutes out. Follow-ups automated.');
    expect(welcomeContent).toContain('AI-powered MOM reports, made simple and private.');
    expect(welcomeContent).toContain('Record, Transcribe & Summarize');
    expect(welcomeContent).toContain('One-Click Automated Follow-Up Emails');
    expect(welcomeContent).toContain('Intelligent MOM Summaries & Insights');
    expect(welcomeContent).toContain('Privacy First — Your Data Never Leaves Your Device');
    expect(welcomeContent).toContain('Get Started');
    expect(welcomeContent).toContain('Take less than 2 minutes');

    // No in-page fake macOS traffic lights (red/yellow/green drawn dots) or duplicate logo
    expect(containerContent).not.toContain('#ff5f56');
    expect(containerContent).not.toContain('#ffbd2e');
    expect(containerContent).not.toContain('#27c93f');
    expect(containerContent).not.toContain('Autonomous On-Device Meeting Intelligence');
    expect(containerContent).not.toContain('Initial Setup • First Launch');

    // Container visual styling: bg-[#f9fafb], centered max-w-[640px], sticky bottom footer
    expect(containerContent).toContain('bg-[#f9fafb]');
    expect(containerContent).toContain('max-w-[640px]');
    expect(containerContent).toContain('sticky bottom-0');
  });

  it('STEPPER: 4 circles joined by lines with distinct completed, active, and upcoming styling', () => {
    const stepperContent = readFileSync(progressIndicatorPath, 'utf8');

    // Green completed circle with white check
    expect(stepperContent).toContain('bg-emerald-600');
    expect(stepperContent).toContain('Check className="w-4 h-4 text-white');

    // Dark indigo active circle with white icon and soft ring
    expect(stepperContent).toContain('bg-[#1e1b4b]');
    expect(stepperContent).toContain('ring-4 ring-indigo-500/20');

    // Upcoming light gray circle with gray icon
    expect(stepperContent).toContain('bg-gray-200');

    // Connector lines: green when completed, gray otherwise
    expect(stepperContent).toContain("isCompleted ? 'bg-emerald-600' : 'bg-gray-200'");
  });

  it('NAVIGATION: Back button is placed under the primary button on pages 2 to 4', () => {
    const containerContent = readFileSync(containerPath, 'utf8');
    const welcomeContent = readFileSync(welcomeStepPath, 'utf8');
    const setupContent = readFileSync(setupOverviewStepPath, 'utf8');
    const downloadContent = readFileSync(downloadProgressStepPath, 'utf8');
    const permissionsContent = readFileSync(permissionsStepPath, 'utf8');

    // Page 1 disables Back button
    expect(welcomeContent).toContain('showBackButton={false}');

    // Pages 2, 3, and 4 enable Back button
    expect(setupContent).toContain('showBackButton={true}');
    expect(downloadContent).toContain('showBackButton={true}');
    expect(permissionsContent).toContain('showBackButton={true}');

    // Container renders Back button underneath primary button
    expect(containerContent).toContain('shouldShowBackButton');
    expect(containerContent).toContain('ChevronLeft className="w-4 h-4"');
    expect(containerContent).toContain('<span>Back</span>');
  });

  it('PAGE 2: Two option rows with keyboard selection, Recommended pill, and disk space check', () => {
    const setupContent = readFileSync(setupOverviewStepPath, 'utf8');

    // Title and subtitle
    expect(setupContent).toContain('Choose how to generate summaries');
    expect(setupContent).toContain('Speech-to-text always runs on your device. Pick where summaries are written.');

    // Option A: 100% Local
    expect(setupContent).toContain('Run 100% locally');
    expect(setupContent).toContain('Recommended');
    expect(setupContent).toContain('Downloads an on-device Qwen 3.5 4B model. Nothing leaves your computer. Works offline.');
    expect(setupContent).toContain('2614.0 MiB');

    // Option B: API Key
    expect(setupContent).toContain('Add your own API key');
    expect(setupContent).toContain('Skip the large download. Use OpenAI, Anthropic, Gemini, Groq or OpenRouter with your key.');

    // Keyboard support and radio behavior
    expect(setupContent).toContain('role="radio"');
    expect(setupContent).toContain('aria-checked=');
    expect(setupContent).toContain("e.key === 'ArrowUp'");
    expect(setupContent).toContain("e.key === 'ArrowDown'");

    // Download size summary line and amber warning for low disk space
    expect(setupContent).toContain('Will download:');
    expect(setupContent).toContain('Low disk space warning:');
    expect(setupContent).toContain('Settings > AI Model');
  });

  it('PAGE 3: Layout differs between LOCAL and API, uses consistent units, and gates Continue', () => {
    const downloadContent = readFileSync(downloadProgressStepPath, 'utf8');

    // Mode-dependent titles
    expect(downloadContent).toContain("isLocal ? 'Getting things ready' : 'Connect and download'");

    // Cards
    expect(downloadContent).toContain('Transcription Engine');
    expect(downloadContent).toContain('Summary Engine');
    expect(downloadContent).toContain('AIProviderConnector');

    // Single unit convention (no "~670 MB" next to "639.6 MB")
    expect(downloadContent).not.toContain('~670 MB');
    expect(downloadContent).toContain('state.totalMb.toFixed(1)');

    // Ready cards show primary blue circle with white checkmark
    expect(downloadContent).toContain('isReady && (');
    expect(downloadContent).toContain('bg-[#2563eb]');
    expect(downloadContent).toContain('<Check className="w-3.5 h-3.5 text-white stroke-[2.5]" />');

    // Failed cards show retry button; cancel button supported
    expect(downloadContent).toContain('Retry');
    expect(downloadContent).toContain('handleCancelParakeet');
    expect(downloadContent).toContain('handleCancelSummary');

    // Old info banner in LOCAL mode
    expect(downloadContent).toContain('You can continue while this finishes');
    expect(downloadContent).toContain('Download will continue in the background.');

    // Continue button gating: transcription ready + API test status connected
    expect(downloadContent).toContain('canContinue');
    expect(downloadContent).toContain("isCompleting ? 'Finalizing...' : 'Continue'");
  });

  it('PAGE 3 API CONNECTOR: Shared component with provider select, custom endpoint, latency, and model fetch', () => {
    const connectorContent = readFileSync(providerConnectorPath, 'utf8');

    expect(connectorContent).toContain('OpenAI');
    expect(connectorContent).toContain('Anthropic Claude');
    expect(connectorContent).toContain('Google Gemini');
    expect(connectorContent).toContain('Groq');
    expect(connectorContent).toContain('OpenRouter');
    expect(connectorContent).toContain('Custom (OpenAI-compatible)');
    expect(connectorContent).not.toContain('Ollama');

    // Test Connection and Fetch Models
    expect(connectorContent).toContain('Test Connection');
    expect(connectorContent).toContain('Fetch Models');
    expect(connectorContent).toContain('Connected');
    expect(connectorContent).toContain('latencyMs');

    // Model select disabled until models fetched
    expect(connectorContent).toContain('Fetch models to select');
  });

  it('PAGE 4: Grouped card with inner divider, Microphone & System Audio rows, and focus refresh', () => {
    const permissionsContent = readFileSync(permissionsStepPath, 'utf8');

    expect(permissionsContent).toContain('Allow Minomeet to hear your meetings');
    expect(permissionsContent).toContain('Needed to capture your voice');
    expect(permissionsContent).toContain('Needed to capture the other people on your calls');
    expect(permissionsContent).toContain('divide-y divide-gray-100');
    expect(permissionsContent).toContain('Open System Settings');
    expect(permissionsContent).toContain('Privacy_Microphone');
    expect(permissionsContent).toContain('Privacy_ScreenCapture');
    expect(permissionsContent).toContain("window.addEventListener('focus', handleFocus)");
    expect(permissionsContent).toContain('Finish Setup');
    expect(permissionsContent).toContain("I'll do this later");
  });

  it('FLOATING PILL: Shows summary progress in top-right only when downloading and NOT on Step 3', () => {
    const pillContent = readFileSync(floatingPillPath, 'utf8');

    expect(pillContent).toContain('Summary Model (');
    expect(pillContent).toContain('fixed top-4 right-4 z-50');
    // Ensure deduplication: hidden on Step 3
    expect(pillContent).toContain('currentStep === 3');
    expect(pillContent).toContain('return null');
  });

  it('TOUR REMOVAL: Old tour modal remains completely removed', () => {
    expect(existsSync(tourModalPath)).toBe(false);
    const appContent = readFileSync(appPath, 'utf8');
    expect(appContent).not.toContain('OnboardingTourModal');
  });

  it('MODEL AVAILABILITY & SETTINGS DOWNLOAD: Verifies missing model banner and Settings download card', () => {
    const settingsPath = resolve(__dirname, '../../src/components/screens/SettingsScreen.tsx');
    const homePath = resolve(__dirname, '../../src/components/screens/HomeScreen.tsx');
    const notesPath = resolve(__dirname, '../../src/components/screens/NotesScreen.tsx');
    const askModalPath = resolve(__dirname, '../../src/components/modals/AskMeetingsModal.tsx');
    const followUpPath = resolve(__dirname, '../../src/components/modals/FollowUpEmailModal.tsx');
    const onboardingCtxPath = resolve(__dirname, '../../src/contexts/OnboardingContext.tsx');

    const settingsContent = readFileSync(settingsPath, 'utf8');
    const homeContent = readFileSync(homePath, 'utf8');
    const notesContent = readFileSync(notesPath, 'utf8');
    const askModalContent = readFileSync(askModalPath, 'utf8');
    const followUpContent = readFileSync(followUpPath, 'utf8');
    const onboardingCtxContent = readFileSync(onboardingCtxPath, 'utf8');

    // Settings missing model box
    expect(settingsContent).toContain('No Built-in AI Model Installed');
    expect(settingsContent).toContain('Download a built-in AI model to generate meeting summaries, MOM reports, and AI insights locally.');
    expect(settingsContent).toContain('Download Model');
    expect(settingsContent).toContain('Size: ~2.6 GB (Qwen 3.5 4B)');

    // Missing model warning banner and Install Model button across screens
    const expectedWarning = 'AI model not installed. Install a model from Settings → AI Models to enable this feature.';
    expect(homeContent).toContain(expectedWarning);
    expect(homeContent).toContain('Install Model');

    expect(notesContent).toContain(expectedWarning);
    expect(notesContent).toContain('Install Model');

    expect(askModalContent).toContain(expectedWarning);
    expect(askModalContent).toContain('Install Model');

    expect(followUpContent).toContain(expectedWarning);
    expect(followUpContent).toContain('Install Model');

    // API key synchronization in OnboardingContext
    expect(onboardingCtxContent).toContain('api.updateSettings');
    expect(onboardingCtxContent).toContain('activeAIProvider: apiProvider');
  });
});
