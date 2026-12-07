// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

export type InterpreterSessionState =
  | 'idle'
  | 'configuring'
  | 'validating'
  | 'initializing'
  | 'interpreting'
  | 'translation_paused'
  | 'degraded'
  | 'stopping'
  | 'saving'
  | 'completed'
  | 'failed';

export type TranslationDirection = 'both' | 'incoming' | 'outgoing' | 'subtitles_only';
export type SelectableInterpreterMode = 'incoming' | 'subtitles_only';
export type SegmentDirection = 'incoming' | 'outgoing';

export interface SelectableModeOption {
  value: SelectableInterpreterMode;
  label: string;
  shortDescription: string;
  optionDescription: string;
  playsAudioToMe: boolean;
}

export const SELECTABLE_INTERPRETER_MODES: readonly SelectableModeOption[] = [
  {
    value: 'incoming',
    label: 'Incoming Only',
    shortDescription: 'Speaks the participant’s translation to you + bilingual subtitles; your mic stays original.',
    optionDescription: 'Translates and speaks the participant into your headphones; mic stays original.',
    playsAudioToMe: true,
  },
  {
    value: 'subtitles_only',
    label: 'Subtitles Only',
    shortDescription: 'Translates participant speech to on-screen subtitles only; no spoken audio is played.',
    optionDescription: 'Text-only translation on screen. No TTS voice, no ducking, no audio output.',
    playsAudioToMe: false,
  },
] as const;

export function coerceSelectableDirection(dir?: string | null): SelectableInterpreterMode {
  return dir === 'subtitles_only' ? 'subtitles_only' : 'incoming';
}

export function shouldShowAudioLevelsCard(dir?: TranslationDirection | string | null): boolean {
  return dir === 'incoming' || dir === 'both';
}

export interface PopoverRect {
  top: number;
  left: number;
  bottom: number;
  width: number;
}

export interface PopoverPositionResult {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
  placement: 'bottom' | 'top';
}

/** Computes collision-aware fixed portal coordinates aligned with trigger width without overlapping nearby fields. */
export function computePopoverPosition(
  trigger: PopoverRect,
  viewport: { width: number; height: number },
  menuHeight = 168,
  gap = 6
): PopoverPositionResult {
  const safeWidth = Math.min(Math.max(trigger.width, 240), Math.max(240, viewport.width - 16));
  const clampedLeft = Math.max(8, Math.min(trigger.left, viewport.width - safeWidth - 8));
  const spaceBelow = viewport.height - trigger.bottom - 12;
  const spaceAbove = trigger.top - 12;
  const flipUp = spaceBelow < Math.min(menuHeight, 140) && spaceAbove > spaceBelow;
  if (flipUp) {
    const maxHeight = Math.min(256, Math.max(96, spaceAbove - gap));
    const usedH = Math.min(menuHeight, maxHeight);
    return {
      top: Math.max(8, trigger.top - gap - usedH),
      left: clampedLeft,
      width: safeWidth,
      maxHeight,
      placement: 'top',
    };
  }
  const maxHeight = Math.min(256, Math.max(96, spaceBelow - gap));
  return {
    top: trigger.bottom + gap,
    left: clampedLeft,
    width: safeWidth,
    maxHeight,
    placement: 'bottom',
  };
}

export const FIXED_SPEECH_RECOGNITION_LABEL = 'Parakeet TDT 0.6B v3 (local)';
export const PARAKEET_V3_MODEL_ID = 'parakeet-tdt-0.6b-v3-int8';

export const INTERPRETER_BETA_NOTICES = {
  whatItDoes:
    'Listens to the participant, translates into your language in headphones and subtitles, and keeps your microphone transcript in its original language. Original and translated text are saved with the meeting.',
  useHeadphones:
    'Use headphones or earbuds. If the translated voice plays through speakers, your microphone picks it up, and the interpreter will transcribe and translate it repeatedly.',
  betaDelay:
    'Beta: expect about 2 to 5 seconds of delay between speech and the translated voice. The interpreter waits for a sentence to finish before translating.',
  disclosure: 'Translations are AI-generated and may contain errors.',
  languagesFooter:
    'AI Interpreter is a Beta. It currently supports the languages listed here, which are the ones the built-in speech model understands. More languages (for example Indian languages and Japanese) may be added in future versions.',
} as const;

export const PARAKEET_V3_LANGUAGE_CODES: readonly string[] = [
  'bg', 'hr', 'cs', 'da', 'nl', 'en', 'et', 'fi', 'fr', 'de', 'el', 'hu', 'it',
  'lv', 'lt', 'mt', 'pl', 'pt', 'ro', 'ru', 'sk', 'sl', 'es', 'sv', 'uk',
];

export interface LanguageCapability {
  code: string;
  name: string;
  nativeName: string;
  sttParakeet: boolean;
  translationSupported: boolean;
  ttsLocalAvailable: boolean;
  ttsLocalMacos: boolean;
  subtitlesOnlyFallback: boolean;
  notes: string;
}

export interface SpeechModelCapability {
  id: string;
  name: string;
  engine: string;
  supportedLanguages: string[];
  multilingual: boolean;
  supportsLanguageDetection: boolean;
  supportsStreaming: boolean;
  installed: boolean;
  status: string;
  compatibleWithCurrentPlatform: boolean;
  downloadSizeBytes?: number | null;
  accuracy: string;
  speed: string;
  description: string;
  sourceUrl?: string | null;
}

export interface ModelCompatibilityResult {
  compatible: boolean;
  reason?: string | null;
  selectedModel?: SpeechModelCapability | null;
}

export interface InterpreterModelDownloadStatus {
  engine: string;
  modelId: string;
  status:
    | 'idle'
    | 'downloading'
    | 'verifying'
    | 'completed'
    | 'cancelled'
    | 'failed'
    | 'insufficient_storage'
    | string;
  progressPercent: number;
  downloadedBytes: number;
  totalBytes: number;
  speedBytesPerSec: number;
  etaSeconds?: number | null;
  error?: string | null;
}

export interface InterpreterDefaultAiStatus {
  provider: string;
  providerName: string;
  model: string;
  modelDisplayName: string;
  isLocal: boolean;
  ready: boolean;
  reason?: string | null;
  builtinLocalInstalled: boolean;
  builtinLocalModel: string;
  builtinLocalReason?: string | null;
  localTtsSummary: string;
}

export interface DeviceClassification {
  deviceName: string;
  kind: 'speakers' | 'headphones' | 'virtual' | 'unknown' | string;
  isSpeaker: boolean;
  isHeadphone: boolean;
  controlledRoutingReady?: boolean;
  reason: string;
}

export interface AudioDeviceTestResult {
  ok: boolean;
  deviceName?: string | null;
  durationMs: number;
  peakRms: number;
  message: string;
}

export interface InterpreterConfig {
  enabled: boolean;
  meetingName: string;
  myLanguage: string;
  participantLanguage: string;
  autoDetectSourceLanguage: boolean;
  direction: TranslationDirection;
  incomingVoice?: string | null;
  outgoingVoice?: string | null;
  micDeviceId?: string | null;
  outputDeviceId?: string | null;
  virtualMicDeviceId?: string | null;
  incomingOriginalVolume: number;
  incomingTranslatedVolume: number;
  outgoingOriginalVolume: number;
  outgoingTranslatedVolume: number;
  masterVolume: number;
  voicePitch: number;
  voiceSpeed: number;
  audioDucking: boolean;
  echoCancellation: boolean;
  noiseSuppression: boolean;
  volumeNormalization: boolean;
  enableLiveTranscription: boolean;
  enableTranslatedTranscript: boolean;
  enableIncomingVoice: boolean;
  enableOutgoingVoice: boolean;
  saveOriginalAudio: boolean;
  saveTranslatedAudio: boolean;
  generateMeetingSummary: boolean;
  summaryLanguage?: string | null;
  allowCloudThisSession: boolean;
  useBuiltinLocalThisSession: boolean;
  allowSpeakerOutputWarning: boolean;
  maxQueueSize: number;
}

export interface InterpreterTranscriptSegment {
  segmentId: string;
  sessionId: string;
  meetingId?: string | null;
  streamId: string;
  direction: SegmentDirection;
  sequenceNumber: number;
  revision: number;
  configuredSourceLanguage: string;
  detectedLanguage?: string | null;
  targetLanguage: string;
  originalText: string;
  translatedText?: string | null;
  startTimeMs: number;
  endTimeMs: number;
  translationStatus: string;
  isFinal: boolean;
  translationLatencyMs?: number | null;
}

export interface ValidationCheckResult {
  valid: boolean;
  sttEngine: string;
  parakeetInstalled: boolean;
  canRunSubtitles: boolean;
  canRunIncomingVoice: boolean;
  canRunOutgoingVoice: boolean;
  needsCloudConfirmation: boolean;
  cloudProviderName?: string | null;
  builtinLocalInstalled: boolean;
  outputDeviceKind: string;
  controlledRoutingReady?: boolean;
  errors: string[];
  warnings: string[];
}

export interface InterpreterDiagnostics {
  state: InterpreterSessionState;
  sessionId?: string | null;
  meetingId?: string | null;
  micFramesReceived: number;
  systemFramesReceived: number;
  nonSttFramesRejected: number;
  duplicateEventsPrevented: number;
  segmentsProcessed: number;
  translationFailures: number;
  lastSttLatencyMs: number;
  lastTranslationLatencyMs: number;
  avgTranslationLatencyMs: number;
  lastTtsLatencyMs: number;
  lastE2eLatencyMs: number;
  p50E2eLatencyMs: number;
  p95E2eLatencyMs: number;
  p99E2eLatencyMs: number;
  targetDelayExceeded: boolean;
  ttsQueueDepth: number;
  ttsStaleDropped: number;
  ttsFailures: number;
  echoSuppressed: number;
  outgoingTtsQueueDepth: number;
  outgoingTtsFailures: number;
  virtualMicDetected?: string | null;
  echoCancellationActive: boolean;
  aecReferenceFramesFed: number;
  activeSttEngine?: string | null;
  activeSttModel?: string | null;
  headphoneRecommendedWarning: boolean;
  degradedReason?: string | null;
}

export interface VirtualMicInfo {
  detectedDevices: string[];
  recommendedDevice?: string | null;
  installGuidance: string;
  platform: string;
}

export interface VirtualMicTestResult {
  ok: boolean;
  deviceName?: string | null;
  peakRms: number;
  sampleCount: number;
  durationMs: number;
  message: string;
}

export const DEFAULT_INTERPRETER_CONFIG: InterpreterConfig = {
  enabled: true,
  meetingName: '',
  myLanguage: 'en',
  participantLanguage: 'es',
  autoDetectSourceLanguage: false,
  direction: 'incoming',
  incomingVoice: null,
  outgoingVoice: null,
  micDeviceId: null,
  outputDeviceId: null,
  virtualMicDeviceId: null,
  incomingOriginalVolume: 0.20,
  incomingTranslatedVolume: 1.00,
  outgoingOriginalVolume: 0.20,
  outgoingTranslatedVolume: 1.00,
  masterVolume: 1.0,
  voicePitch: 1.0,
  voiceSpeed: 1.0,
  audioDucking: true,
  echoCancellation: true,
  noiseSuppression: true,
  volumeNormalization: true,
  enableLiveTranscription: true,
  enableTranslatedTranscript: true,
  enableIncomingVoice: true,
  enableOutgoingVoice: false,
  saveOriginalAudio: true,
  saveTranslatedAudio: true,
  generateMeetingSummary: true,
  summaryLanguage: null,
  allowCloudThisSession: false,
  useBuiltinLocalThisSession: false,
  allowSpeakerOutputWarning: false,
  maxQueueSize: 32,
};

/**
 * Single authoritative frontend fallback mirror matching backend Parakeet TDT 0.6B v3 (25 EU languages).
 * Spoken output availability (`ttsLocalAvailable`) is queried live from OS voices at runtime in Tauri.
 */
export const PARAKEET_V3_LANGUAGE_REGISTRY: LanguageCapability[] = [
  { code: 'bg', name: 'Bulgarian', nativeName: 'Български', sttParakeet: true, translationSupported: true, ttsLocalAvailable: true, ttsLocalMacos: true, subtitlesOnlyFallback: false, notes: 'Parakeet TDT v3' },
  { code: 'hr', name: 'Croatian', nativeName: 'Hrvatski', sttParakeet: true, translationSupported: true, ttsLocalAvailable: true, ttsLocalMacos: true, subtitlesOnlyFallback: false, notes: 'Parakeet TDT v3' },
  { code: 'cs', name: 'Czech', nativeName: 'Čeština', sttParakeet: true, translationSupported: true, ttsLocalAvailable: true, ttsLocalMacos: true, subtitlesOnlyFallback: false, notes: 'Parakeet TDT v3' },
  { code: 'da', name: 'Danish', nativeName: 'Dansk', sttParakeet: true, translationSupported: true, ttsLocalAvailable: true, ttsLocalMacos: true, subtitlesOnlyFallback: false, notes: 'Parakeet TDT v3' },
  { code: 'nl', name: 'Dutch', nativeName: 'Nederlands', sttParakeet: true, translationSupported: true, ttsLocalAvailable: true, ttsLocalMacos: true, subtitlesOnlyFallback: false, notes: 'Parakeet TDT v3' },
  { code: 'en', name: 'English', nativeName: 'English', sttParakeet: true, translationSupported: true, ttsLocalAvailable: true, ttsLocalMacos: true, subtitlesOnlyFallback: false, notes: 'Parakeet TDT v3' },
  { code: 'et', name: 'Estonian', nativeName: 'Eesti', sttParakeet: true, translationSupported: true, ttsLocalAvailable: false, ttsLocalMacos: false, subtitlesOnlyFallback: true, notes: 'Subtitles only without system voice' },
  { code: 'fi', name: 'Finnish', nativeName: 'Suomi', sttParakeet: true, translationSupported: true, ttsLocalAvailable: true, ttsLocalMacos: true, subtitlesOnlyFallback: false, notes: 'Parakeet TDT v3' },
  { code: 'fr', name: 'French', nativeName: 'Français', sttParakeet: true, translationSupported: true, ttsLocalAvailable: true, ttsLocalMacos: true, subtitlesOnlyFallback: false, notes: 'Parakeet TDT v3' },
  { code: 'de', name: 'German', nativeName: 'Deutsch', sttParakeet: true, translationSupported: true, ttsLocalAvailable: true, ttsLocalMacos: true, subtitlesOnlyFallback: false, notes: 'Parakeet TDT v3' },
  { code: 'el', name: 'Greek', nativeName: 'Ελληνικά', sttParakeet: true, translationSupported: true, ttsLocalAvailable: true, ttsLocalMacos: true, subtitlesOnlyFallback: false, notes: 'Parakeet TDT v3' },
  { code: 'hu', name: 'Hungarian', nativeName: 'Magyar', sttParakeet: true, translationSupported: true, ttsLocalAvailable: true, ttsLocalMacos: true, subtitlesOnlyFallback: false, notes: 'Parakeet TDT v3' },
  { code: 'it', name: 'Italian', nativeName: 'Italiano', sttParakeet: true, translationSupported: true, ttsLocalAvailable: true, ttsLocalMacos: true, subtitlesOnlyFallback: false, notes: 'Parakeet TDT v3' },
  { code: 'lv', name: 'Latvian', nativeName: 'Latviešu', sttParakeet: true, translationSupported: true, ttsLocalAvailable: false, ttsLocalMacos: false, subtitlesOnlyFallback: true, notes: 'Subtitles only without system voice' },
  { code: 'lt', name: 'Lithuanian', nativeName: 'Lietuvių', sttParakeet: true, translationSupported: true, ttsLocalAvailable: true, ttsLocalMacos: true, subtitlesOnlyFallback: false, notes: 'Parakeet TDT v3' },
  { code: 'mt', name: 'Maltese', nativeName: 'Malti', sttParakeet: true, translationSupported: true, ttsLocalAvailable: false, ttsLocalMacos: false, subtitlesOnlyFallback: true, notes: 'Subtitles only without system voice' },
  { code: 'pl', name: 'Polish', nativeName: 'Polski', sttParakeet: true, translationSupported: true, ttsLocalAvailable: true, ttsLocalMacos: true, subtitlesOnlyFallback: false, notes: 'Parakeet TDT v3' },
  { code: 'pt', name: 'Portuguese', nativeName: 'Português', sttParakeet: true, translationSupported: true, ttsLocalAvailable: true, ttsLocalMacos: true, subtitlesOnlyFallback: false, notes: 'Parakeet TDT v3' },
  { code: 'ro', name: 'Romanian', nativeName: 'Română', sttParakeet: true, translationSupported: true, ttsLocalAvailable: true, ttsLocalMacos: true, subtitlesOnlyFallback: false, notes: 'Parakeet TDT v3' },
  { code: 'ru', name: 'Russian', nativeName: 'Русский', sttParakeet: true, translationSupported: true, ttsLocalAvailable: true, ttsLocalMacos: true, subtitlesOnlyFallback: false, notes: 'Parakeet TDT v3' },
  { code: 'sk', name: 'Slovak', nativeName: 'Slovenčina', sttParakeet: true, translationSupported: true, ttsLocalAvailable: true, ttsLocalMacos: true, subtitlesOnlyFallback: false, notes: 'Parakeet TDT v3' },
  { code: 'sl', name: 'Slovenian', nativeName: 'Slovenščina', sttParakeet: true, translationSupported: true, ttsLocalAvailable: true, ttsLocalMacos: true, subtitlesOnlyFallback: false, notes: 'Parakeet TDT v3' },
  { code: 'es', name: 'Spanish', nativeName: 'Español', sttParakeet: true, translationSupported: true, ttsLocalAvailable: true, ttsLocalMacos: true, subtitlesOnlyFallback: false, notes: 'Parakeet TDT v3' },
  { code: 'sv', name: 'Swedish', nativeName: 'Svenska', sttParakeet: true, translationSupported: true, ttsLocalAvailable: true, ttsLocalMacos: true, subtitlesOnlyFallback: false, notes: 'Parakeet TDT v3' },
  { code: 'uk', name: 'Ukrainian', nativeName: 'Українська', sttParakeet: true, translationSupported: true, ttsLocalAvailable: true, ttsLocalMacos: true, subtitlesOnlyFallback: false, notes: 'Parakeet TDT v3' },
];
