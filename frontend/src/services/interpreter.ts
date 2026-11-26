import {
  DEFAULT_INTERPRETER_CONFIG,
  FALLBACK_LANGUAGES,
  InterpreterConfig,
  InterpreterDiagnostics,
  InterpreterModelDownloadStatus,
  InterpreterTranscriptSegment,
  LanguageCapability,
  ModelCompatibilityResult,
  TranscriptionModelCapability,
  ValidationCheckResult,
  VirtualMicInfo,
  VirtualMicTestResult,
} from '../types/interpreter';

const isTauri = (): boolean =>
  typeof window !== 'undefined' && ('__TAURI_INTERNALS__' in window || '__TAURI__' in window);

async function invokeCmd<T>(cmd: string, args?: Record<string, any>): Promise<T> {
  const w = window as any;
  if (w?.__TAURI_INTERNALS__?.invoke) {
    return w.__TAURI_INTERNALS__.invoke(cmd, args);
  }
  if (w?.__TAURI__?.core?.invoke) {
    return w.__TAURI__.core.invoke(cmd, args);
  }
  throw new Error(`Tauri runtime unavailable for ${cmd}`);
}

const STORAGE_KEY = 'minomeet_interpreter_settings_v1';

const PARAKEET_V3_LANGS = [
  'bg', 'cs', 'da', 'de', 'el', 'en', 'es', 'et', 'fi', 'fr', 'hr', 'hu', 'it', 'lt', 'lv',
  'mt', 'nl', 'pl', 'pt', 'ro', 'ru', 'sk', 'sl', 'sv', 'uk',
];

const WHISPER_LANGS = FALLBACK_LANGUAGES.map((l) => l.code);

const FALLBACK_MODELS: TranscriptionModelCapability[] = [
  {
    id: 'small',
    name: 'Whisper Small (Multilingual)',
    engine: 'whisper',
    supportedLanguages: WHISPER_LANGS,
    multilingual: true,
    supportsLanguageDetection: true,
    supportsStreaming: false,
    installed: true,
    status: 'installed',
    compatibleWithCurrentPlatform: true,
    downloadSizeBytes: 466 * 1024 * 1024,
    accuracy: 'Good',
    speed: 'Medium',
    description: 'Balanced multilingual speech recognition model.',
  },
  {
    id: 'base',
    name: 'Whisper Base (Multilingual)',
    engine: 'whisper',
    supportedLanguages: WHISPER_LANGS,
    multilingual: true,
    supportsLanguageDetection: true,
    supportsStreaming: false,
    installed: true,
    status: 'installed',
    compatibleWithCurrentPlatform: true,
    downloadSizeBytes: 142 * 1024 * 1024,
    accuracy: 'Good',
    speed: 'Fast',
    description: 'Fast multilingual model.',
  },
  {
    id: 'large-v3-turbo',
    name: 'Whisper Large V3 Turbo (Multilingual)',
    engine: 'whisper',
    supportedLanguages: WHISPER_LANGS,
    multilingual: true,
    supportsLanguageDetection: true,
    supportsStreaming: false,
    installed: false,
    status: 'not_downloaded',
    compatibleWithCurrentPlatform: true,
    downloadSizeBytes: 1549 * 1024 * 1024,
    accuracy: 'High',
    speed: 'Medium',
    description: 'High accuracy multilingual model.',
  },
  {
    id: 'parakeet-tdt-0.6b-v3-int8',
    name: 'Parakeet TDT 0.6B v3 (25 European Languages)',
    engine: 'parakeet',
    supportedLanguages: PARAKEET_V3_LANGS,
    multilingual: true,
    supportsLanguageDetection: false,
    supportsStreaming: true,
    installed: true,
    status: 'installed',
    compatibleWithCurrentPlatform: true,
    downloadSizeBytes: 670 * 1024 * 1024,
    accuracy: 'High',
    speed: 'Ultra Fast',
    description: 'Streaming INT8 model for 25 European languages.',
  },
];

export const interpreterService = {
  async getSupportedLanguages(): Promise<LanguageCapability[]> {
    if (!isTauri()) return FALLBACK_LANGUAGES;
    try {
      return await invokeCmd<LanguageCapability[]>('interpreter_get_supported_languages');
    } catch {
      return FALLBACK_LANGUAGES;
    }
  },

  async listModels(engine?: string): Promise<TranscriptionModelCapability[]> {
    if (!isTauri()) {
      return engine ? FALLBACK_MODELS.filter((m) => m.engine === engine) : FALLBACK_MODELS;
    }
    return await invokeCmd<TranscriptionModelCapability[]>('interpreter_list_models', {
      engine: engine ?? null,
    });
  },

  async getModelCapabilities(): Promise<TranscriptionModelCapability[]> {
    if (!isTauri()) return FALLBACK_MODELS;
    return await invokeCmd<TranscriptionModelCapability[]>('interpreter_get_model_capabilities');
  },

  async checkModelLanguageSupport(
    engine: string,
    modelId: string,
    myLanguage: string,
    participantLanguage: string
  ): Promise<ModelCompatibilityResult> {
    if (!isTauri()) {
      const selected =
        FALLBACK_MODELS.find((m) => m.engine === engine && m.id === modelId) || null;
      const supportsPair = (m: TranscriptionModelCapability) =>
        m.supportedLanguages.includes(myLanguage) &&
        m.supportedLanguages.includes(participantLanguage);
      const compatible = selected ? supportsPair(selected) : false;
      const compatAll = FALLBACK_MODELS.filter(supportsPair);
      return {
        compatible,
        reason: compatible
          ? null
          : `${selected?.name || modelId} does not support ${myLanguage}/${participantLanguage}.`,
        selectedModel: selected,
        compatibleInstalled: compatAll.filter((m) => m.installed),
        compatibleDownloadable: compatAll.filter((m) => !m.installed),
      };
    }
    return await invokeCmd<ModelCompatibilityResult>('interpreter_check_model_language_support', {
      engine,
      modelId,
      myLanguage,
      participantLanguage,
    });
  },

  async downloadModel(engine: string, modelId: string): Promise<void> {
    if (!isTauri()) return;
    await invokeCmd('interpreter_download_model', { engine, modelId });
  },

  async cancelModelDownload(engine: string, modelId: string): Promise<void> {
    if (!isTauri()) return;
    await invokeCmd('interpreter_cancel_model_download', { engine, modelId });
  },

  async getModelDownloadStatus(
    engine: string,
    modelId: string
  ): Promise<InterpreterModelDownloadStatus> {
    if (!isTauri()) {
      return {
        engine,
        modelId,
        status: 'idle',
        progressPercent: 0,
        downloadedBytes: 0,
        totalBytes: 0,
        speedBytesPerSec: 0,
      };
    }
    return await invokeCmd<InterpreterModelDownloadStatus>('interpreter_get_model_download_status', {
      engine,
      modelId,
    });
  },

  async verifyModelIntegrity(engine: string, modelId: string): Promise<boolean> {
    if (!isTauri()) return true;
    return await invokeCmd<boolean>('interpreter_verify_model_integrity', { engine, modelId });
  },

  async listInputDevices(): Promise<string[]> {
    if (!isTauri()) return ['Default Physical Microphone'];
    try {
      const devs = await invokeCmd<Array<{ name: string; device_type?: string; deviceType?: string }>>(
        'get_audio_devices'
      );
      return devs
        .filter((d) => {
          const kind = (d.device_type || d.deviceType || '').toLowerCase();
          return kind === 'input' || kind.includes('mic');
        })
        .map((d) => d.name);
    } catch {
      return [];
    }
  },

  async validateConfig(config: InterpreterConfig): Promise<ValidationCheckResult> {
    if (!isTauri()) {
      const errors: string[] = [];
      if (config.myLanguage === config.participantLanguage) {
        errors.push('My Language and Participant Language must be different.');
      }
      if (
        config.processingMode === 'local' &&
        ['gemini', 'google', 'openai', 'anthropic', 'claude', 'groq', 'openrouter', 'custom', 'custom-openai'].includes(
          config.translationProvider.toLowerCase()
        )
      ) {
        errors.push('Local-Only mode forbids cloud translation providers.');
      }
      const compat = await this.checkModelLanguageSupport(
        config.transcriptionEngine || 'whisper',
        config.transcriptionModelId || 'small',
        config.myLanguage,
        config.participantLanguage
      );
      if (!compat.compatible && compat.reason) {
        errors.push(compat.reason);
      }
      const myLang = FALLBACK_LANGUAGES.find((l) => l.code === config.myLanguage);
      const wantsIncomingVoice =
        config.enableIncomingVoice && config.direction !== 'subtitles_only';
      const ttsCloud = config.ttsProvider.toLowerCase().includes('openai');
      const warnings: string[] = [];
      let canRunIncomingVoice = false;
      if (wantsIncomingVoice) {
        if (ttsCloud && config.processingMode === 'local') {
          errors.push('Local-Only mode forbids cloud TTS providers.');
        } else if (!ttsCloud && myLang && !myLang.ttsLocalMacos) {
          warnings.push(`No local voice installed for ${myLang.name}; falling back to subtitles.`);
        } else {
          canRunIncomingVoice = errors.length === 0;
        }
      }
      return {
        valid: errors.length === 0,
        sttEngine: config.transcriptionEngine || 'whisper',
        canRunSubtitles: errors.length === 0,
        canRunIncomingVoice,
        canRunOutgoingVoice: false,
        errors,
        warnings,
      };
    }
    return await invokeCmd<ValidationCheckResult>('interpreter_validate_config', { config });
  },

  async getSettings(): Promise<InterpreterConfig> {
    if (!isTauri()) {
      try {
        const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
        return raw ? { ...DEFAULT_INTERPRETER_CONFIG, ...JSON.parse(raw) } : { ...DEFAULT_INTERPRETER_CONFIG };
      } catch {
        return { ...DEFAULT_INTERPRETER_CONFIG };
      }
    }
    return await invokeCmd<InterpreterConfig>('interpreter_get_settings');
  },

  async saveSettings(config: InterpreterConfig): Promise<void> {
    if (!isTauri()) {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
      }
      return;
    }
    await invokeCmd('interpreter_save_settings', { config });
  },

  async resetSettings(): Promise<InterpreterConfig> {
    if (!isTauri()) {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(STORAGE_KEY);
      }
      return { ...DEFAULT_INTERPRETER_CONFIG };
    }
    return await invokeCmd<InterpreterConfig>('interpreter_reset_settings');
  },

  async listTtsVoices(language?: string): Promise<string[]> {
    if (!isTauri()) return [];
    try {
      return await invokeCmd<string[]>('interpreter_list_tts_voices', {
        language: language ?? null,
      });
    } catch {
      return [];
    }
  },

  async startSession(meetingId: string | null, config: InterpreterConfig): Promise<string> {
    return await invokeCmd<string>('interpreter_start_session', { meetingId, config });
  },

  async stopSession(): Promise<void> {
    if (!isTauri()) return;
    await invokeCmd('interpreter_stop_session');
  },

  async pauseTranslation(): Promise<void> {
    if (!isTauri()) return;
    await invokeCmd('interpreter_pause_translation');
  },

  async resumeTranslation(): Promise<void> {
    if (!isTauri()) return;
    await invokeCmd('interpreter_resume_translation');
  },

  async attachMeeting(sessionId: string, meetingId: string): Promise<void> {
    if (!isTauri()) return;
    await invokeCmd('interpreter_attach_meeting', { sessionId, meetingId });
  },

  async getSessionSegments(meetingId: string): Promise<InterpreterTranscriptSegment[]> {
    if (!isTauri()) return [];
    return await invokeCmd<InterpreterTranscriptSegment[]>('interpreter_get_session_segments', { meetingId });
  },

  async getDiagnostics(): Promise<InterpreterDiagnostics> {
    if (!isTauri()) {
      return {
        state: 'idle',
        micFramesReceived: 0,
        systemFramesReceived: 0,
        nonSttFramesRejected: 0,
        duplicateEventsPrevented: 0,
        segmentsProcessed: 0,
        translationFailures: 0,
        lastTranslationLatencyMs: 0,
        avgTranslationLatencyMs: 0,
        lastTtsLatencyMs: 0,
        ttsQueueDepth: 0,
        ttsStaleDropped: 0,
        ttsFailures: 0,
        echoSuppressed: 0,
        outgoingTtsQueueDepth: 0,
        outgoingTtsFailures: 0,
        echoCancellationActive: true,
        aecReferenceFramesFed: 0,
        headphoneRecommendedWarning: false,
      };
    }
    return await invokeCmd<InterpreterDiagnostics>('interpreter_get_diagnostics');
  },

  async listOutputDevices(): Promise<string[]> {
    if (!isTauri()) return ['Default Headphones / Speakers'];
    try {
      return await invokeCmd<string[]>('interpreter_list_output_devices');
    } catch {
      return [];
    }
  },

  async detectVirtualMics(): Promise<VirtualMicInfo> {
    if (!isTauri()) {
      return {
        detectedDevices: [],
        recommendedDevice: null,
        installGuidance:
          'Install BlackHole 2ch externally (brew install blackhole-2ch) and select it as Microphone in Meet/Zoom/Teams.',
        platform: 'macos',
      };
    }
    try {
      return await invokeCmd<VirtualMicInfo>('interpreter_detect_virtual_mics');
    } catch {
      return {
        detectedDevices: [],
        recommendedDevice: null,
        installGuidance: 'Virtual microphone scan unavailable.',
        platform: 'unknown',
      };
    }
  },

  async runVirtualMicTest(
    virtualMicDeviceId?: string | null,
    language?: string | null,
    voice?: string | null
  ): Promise<VirtualMicTestResult> {
    if (!isTauri()) {
      return {
        ok: false,
        deviceName: null,
        peakRms: 0,
        sampleCount: 0,
        durationMs: 0,
        message: 'Tauri runtime unavailable for audio hardware loopback test.',
      };
    }
    return await invokeCmd<VirtualMicTestResult>('interpreter_run_virtual_mic_test', {
      virtualMicDeviceId: virtualMicDeviceId ?? null,
      language: language ?? null,
      voice: voice ?? null,
    });
  },

  async setMute(incoming?: boolean, outgoing?: boolean): Promise<void> {
    if (!isTauri()) return;
    await invokeCmd('interpreter_set_mute', {
      incoming: incoming ?? null,
      outgoing: outgoing ?? null,
    });
  },

  async updateGains(
    incomingOriginal: number,
    incomingTranslated: number,
    master = 1.0,
    ducking = true,
    outgoingOriginal?: number,
    outgoingTranslated?: number
  ): Promise<void> {
    if (!isTauri()) return;
    await invokeCmd('interpreter_update_gains', {
      incomingOriginal,
      incomingTranslated,
      master,
      ducking,
      outgoingOriginal: outgoingOriginal ?? null,
      outgoingTranslated: outgoingTranslated ?? null,
    });
  },
};
