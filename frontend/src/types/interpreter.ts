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
export type ProcessingMode = 'local' | 'cloud' | 'hybrid';
export type SegmentDirection = 'incoming' | 'outgoing';

export interface LanguageCapability {
  code: string;
  name: string;
  nativeName: string;
  sttWhisper: boolean;
  sttParakeet: boolean;
  translationLocal: boolean;
  translationCloud: boolean;
  ttsLocalMacos: boolean;
  ttsCloud: boolean;
  notes: string;
}

export interface TranscriptionModelCapability {
  id: string;
  name: string;
  engine: 'whisper' | 'parakeet' | string;
  supportedLanguages: string[];
  multilingual: boolean;
  supportsLanguageDetection: boolean;
  supportsStreaming: boolean;
  installed: boolean;
  status:
    | 'ready'
    | 'installed'
    | 'not_downloaded'
    | 'downloading'
    | 'verifying'
    | 'incompatible'
    | 'download_failed'
    | 'insufficient_storage'
    | string;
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
  selectedModel?: TranscriptionModelCapability | null;
  compatibleInstalled: TranscriptionModelCapability[];
  compatibleDownloadable: TranscriptionModelCapability[];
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

export interface InterpreterConfig {
  enabled: boolean;
  meetingName: string;
  myLanguage: string;
  participantLanguage: string;
  autoDetectSourceLanguage: boolean;
  transcriptionEngine: string;
  transcriptionModelId: string;
  direction: TranslationDirection;
  processingMode: ProcessingMode;
  translationProvider: string;
  translationModel?: string | null;
  ttsProvider: string;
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
  cloudConsentAccepted: boolean;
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
  canRunSubtitles: boolean;
  canRunIncomingVoice: boolean;
  canRunOutgoingVoice: boolean;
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
  lastTranslationLatencyMs: number;
  avgTranslationLatencyMs: number;
  lastTtsLatencyMs: number;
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
  participantLanguage: 'ja',
  autoDetectSourceLanguage: false,
  transcriptionEngine: 'whisper',
  transcriptionModelId: 'small',
  direction: 'incoming',
  processingMode: 'local',
  translationProvider: 'builtin-ai',
  translationModel: null,
  ttsProvider: 'native',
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
  cloudConsentAccepted: false,
  maxQueueSize: 32,
};

export const FALLBACK_LANGUAGES: LanguageCapability[] = [
  { code: 'en', name: 'English', nativeName: 'English', sttWhisper: true, sttParakeet: true, translationLocal: true, translationCloud: true, ttsLocalMacos: true, ttsCloud: true, notes: 'Full support' },
  { code: 'ml', name: 'Malayalam', nativeName: 'മലയാളം', sttWhisper: true, sttParakeet: false, translationLocal: true, translationCloud: true, ttsLocalMacos: false, ttsCloud: true, notes: 'Whisper STT required' },
  { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', sttWhisper: true, sttParakeet: false, translationLocal: true, translationCloud: true, ttsLocalMacos: true, ttsCloud: true, notes: 'Whisper STT required' },
  { code: 'ta', name: 'Tamil', nativeName: 'தமிழ்', sttWhisper: true, sttParakeet: false, translationLocal: true, translationCloud: true, ttsLocalMacos: true, ttsCloud: true, notes: 'Whisper STT required' },
  { code: 'ja', name: 'Japanese', nativeName: '日本語', sttWhisper: true, sttParakeet: false, translationLocal: true, translationCloud: true, ttsLocalMacos: true, ttsCloud: true, notes: 'Whisper STT required' },
  { code: 'ko', name: 'Korean', nativeName: '한국어', sttWhisper: true, sttParakeet: false, translationLocal: true, translationCloud: true, ttsLocalMacos: true, ttsCloud: true, notes: 'Whisper STT required' },
  { code: 'zh', name: 'Mandarin Chinese', nativeName: '中文', sttWhisper: true, sttParakeet: false, translationLocal: true, translationCloud: true, ttsLocalMacos: true, ttsCloud: true, notes: 'Whisper STT required' },
  { code: 'ar', name: 'Arabic', nativeName: 'العربية', sttWhisper: true, sttParakeet: false, translationLocal: true, translationCloud: true, ttsLocalMacos: true, ttsCloud: true, notes: 'Whisper STT required' },
  { code: 'fr', name: 'French', nativeName: 'Français', sttWhisper: true, sttParakeet: true, translationLocal: true, translationCloud: true, ttsLocalMacos: true, ttsCloud: true, notes: 'Full support' },
  { code: 'de', name: 'German', nativeName: 'Deutsch', sttWhisper: true, sttParakeet: true, translationLocal: true, translationCloud: true, ttsLocalMacos: true, ttsCloud: true, notes: 'Full support' },
  { code: 'es', name: 'Spanish', nativeName: 'Español', sttWhisper: true, sttParakeet: true, translationLocal: true, translationCloud: true, ttsLocalMacos: true, ttsCloud: true, notes: 'Full support' },
];
