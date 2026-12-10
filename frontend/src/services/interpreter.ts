// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import {
  AudioDeviceTestResult,
  coerceSelectableDirection,
  DEFAULT_INTERPRETER_CONFIG,
  DeviceClassification,
  FIXED_SPEECH_RECOGNITION_LABEL,
  InterpreterConfig,
  InterpreterDefaultAiStatus,
  InterpreterDiagnostics,
  InterpreterModelDownloadStatus,
  InterpreterTranscriptSegment,
  LanguageCapability,
  ModelCompatibilityResult,
  PARAKEET_V3_LANGUAGE_CODES,
  PARAKEET_V3_LANGUAGE_REGISTRY,
  PARAKEET_V3_MODEL_ID,
  SpeechModelCapability,
  TranslationDirection,
  ValidationCheckResult,
  VirtualMicInfo,
  VirtualMicTestResult,
} from '../types/interpreter';

const isTauri = (): boolean =>
  typeof window !== 'undefined' && ('__TAURI_INTERNALS__' in window || '__TAURI__' in window);

type TauriInvoke = <T = unknown>(command: string, args?: Record<string, unknown>) => Promise<T>;
type TauriWindow = Window & {
  __TAURI_INTERNALS__?: { invoke?: TauriInvoke };
  __TAURI__?: { core?: { invoke?: TauriInvoke } };
};

async function invokeCmd<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const tauriWindow = typeof window !== 'undefined' ? window as TauriWindow : undefined;
  const internalsInvoke = tauriWindow?.__TAURI_INTERNALS__?.invoke;
  if (typeof internalsInvoke === 'function') {
    return internalsInvoke<T>(cmd, args);
  }

  const globalInvoke = tauriWindow?.__TAURI__?.core?.invoke;
  if (typeof globalInvoke === 'function') {
    return globalInvoke<T>(cmd, args);
  }

  throw new Error(`Tauri runtime unavailable for ${cmd}`);
}

const STORAGE_KEY = 'minomeet_interpreter_settings_v2';

export function isControlledRoutingDeviceName(name?: string | null): boolean {
  const lower = (name || '').trim().toLowerCase();
  return /blackhole|multi-output|aggregate|vb-audio|vb-cable|cable input|loopback|soundflower|minomeet/.test(lower);
}

export function classifyOutputDeviceName(name?: string | null): DeviceClassification {
  const clean = (name || '').trim() || 'Default Output Device';
  const lower = clean.toLowerCase();
  const controlledRoutingReady = isControlledRoutingDeviceName(clean);
  if (/blackhole|vb-audio|vb-cable|cable input|loopback|soundflower|virtual/.test(lower)) {
    return {
      deviceName: clean,
      kind: 'virtual',
      isSpeaker: false,
      isHeadphone: false,
      controlledRoutingReady,
      reason: 'Virtual audio routing device selected.',
    };
  }
  if (/headphone|airpods|earpods|earbud|headset|beats|buds|bose|jabra|sennheiser|bluetooth|usb audio/.test(lower)) {
    return {
      deviceName: clean,
      kind: 'headphones',
      isSpeaker: false,
      isHeadphone: true,
      controlledRoutingReady,
      reason: 'Headphones or headset detected — minimal acoustic feedback risk.',
    };
  }
  if (/speaker|macbook|imac|studio display|built-in|internal|hdmi|displayport/.test(lower)) {
    return {
      deviceName: clean,
      kind: 'speakers',
      isSpeaker: true,
      isHeadphone: false,
      controlledRoutingReady,
      reason: 'Built-in speakers detected — microphone may re-capture translated audio and cause echo.',
    };
  }
  return {
    deviceName: clean,
    kind: 'unknown',
    isSpeaker: false,
    isHeadphone: false,
    controlledRoutingReady,
    reason: 'Output device type undetermined; headphones recommended.',
  };
}

export function sanitizePersistedConfig(config: InterpreterConfig): InterpreterConfig {
  const dir = coerceSelectableDirection(config.direction);
  return {
    ...config,
    direction: dir,
    enableIncomingVoice: dir === 'incoming',
    enableOutgoingVoice: false,
    allowCloudThisSession: false,
    useBuiltinLocalThisSession: false,
    allowSpeakerOutputWarning: false,
  };
}

export const interpreterService = {
  async getSupportedLanguages(): Promise<LanguageCapability[]> {
    if (!isTauri()) return PARAKEET_V3_LANGUAGE_REGISTRY;
    try {
      return await invokeCmd<LanguageCapability[]>('interpreter_get_supported_languages');
    } catch {
      return PARAKEET_V3_LANGUAGE_REGISTRY;
    }
  },

  async getFixedModelStatus(): Promise<SpeechModelCapability> {
    if (!isTauri()) {
      return {
        id: PARAKEET_V3_MODEL_ID,
        name: FIXED_SPEECH_RECOGNITION_LABEL,
        engine: 'parakeet',
        supportedLanguages: [...PARAKEET_V3_LANGUAGE_CODES],
        multilingual: true,
        supportsLanguageDetection: true,
        supportsStreaming: true,
        installed: true,
        status: 'installed',
        compatibleWithCurrentPlatform: true,
        downloadSizeBytes: 670 * 1024 * 1024,
        accuracy: 'High',
        speed: 'Ultra Fast (INT8)',
        description: 'Fixed built-in speech recognition model for 25 European languages.',
      };
    }
    return await invokeCmd<SpeechModelCapability>('interpreter_get_model_status');
  },

  async checkLanguageSupport(
    myLanguage: string,
    participantLanguage: string
  ): Promise<ModelCompatibilityResult> {
    if (!isTauri()) {
      const ok =
        PARAKEET_V3_LANGUAGE_CODES.includes(myLanguage) &&
        PARAKEET_V3_LANGUAGE_CODES.includes(participantLanguage);
      return {
        compatible: ok,
        reason: ok ? null : 'Language pair is not in Parakeet TDT 0.6B v3.',
        selectedModel: await this.getFixedModelStatus(),
      };
    }
    return await invokeCmd<ModelCompatibilityResult>('interpreter_check_language_support', {
      myLanguage,
      participantLanguage,
    });
  },

  async downloadParakeetModel(): Promise<void> {
    if (!isTauri()) return;
    await invokeCmd('interpreter_download_parakeet_model');
  },

  async cancelParakeetDownload(): Promise<void> {
    if (!isTauri()) return;
    await invokeCmd('interpreter_cancel_parakeet_download');
  },

  async getParakeetDownloadStatus(): Promise<InterpreterModelDownloadStatus> {
    if (!isTauri()) {
      return {
        engine: 'parakeet',
        modelId: PARAKEET_V3_MODEL_ID,
        status: 'idle',
        progressPercent: 0,
        downloadedBytes: 0,
        totalBytes: 670 * 1024 * 1024,
        speedBytesPerSec: 0,
      };
    }
    return await invokeCmd<InterpreterModelDownloadStatus>('interpreter_get_parakeet_download_status');
  },

  async getDefaultAiStatus(): Promise<InterpreterDefaultAiStatus> {
    if (!isTauri()) {
      return {
        provider: 'builtin-ai',
        providerName: 'Built-in Neural AI (Local)',
        model: 'qwen3.5:4b',
        modelDisplayName: 'Qwen 3.5 4B (Local)',
        isLocal: true,
        ready: true,
        builtinLocalInstalled: true,
        builtinLocalModel: 'qwen3.5:4b',
        localTtsSummary: 'System voices (macOS say, local)',
      };
    }
    return await invokeCmd<InterpreterDefaultAiStatus>('interpreter_get_default_ai_status');
  },

  async downloadBuiltinAiModel(model = 'qwen3.5:4b'): Promise<void> {
    if (!isTauri()) return;
    await invokeCmd('builtin_ai_download_model', { model });
  },

  async classifyOutputDevice(deviceName?: string | null): Promise<DeviceClassification> {
    if (!isTauri()) {
      return classifyOutputDeviceName(deviceName);
    }
    try {
      return await invokeCmd<DeviceClassification>('interpreter_classify_output_device', {
        deviceName: deviceName ?? null,
      });
    } catch {
      return classifyOutputDeviceName(deviceName);
    }
  },

  async openVoiceInstallSettings(): Promise<void> {
    if (!isTauri()) return;
    await invokeCmd('interpreter_open_voice_install_settings');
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

  async validateConfig(
    config: InterpreterConfig,
    stubDefaultAi?: InterpreterDefaultAiStatus
  ): Promise<ValidationCheckResult> {
    if (!isTauri()) {
      const errors: string[] = [];
      const warnings: string[] = [];
      if (config.myLanguage === config.participantLanguage) {
        errors.push('My Language and Participant Language must be different.');
      }
      if (!PARAKEET_V3_LANGUAGE_CODES.includes(config.myLanguage)) {
        errors.push(`Unsupported language: ${config.myLanguage}`);
      }
      if (!PARAKEET_V3_LANGUAGE_CODES.includes(config.participantLanguage)) {
        errors.push(`Unsupported language: ${config.participantLanguage}`);
      }

      const ai = stubDefaultAi ?? (await this.getDefaultAiStatus());
      let needsCloudConfirmation = false;
      let cloudProviderName: string | null = null;

      if (!ai.isLocal) {
        cloudProviderName = ai.providerName;
        if (config.useBuiltinLocalThisSession) {
          if (!ai.builtinLocalInstalled) {
            errors.push('Built-in Local AI model is not installed yet.');
          }
        } else if (!config.allowCloudThisSession) {
          needsCloudConfirmation = true;
          errors.push(
            `Your default AI is ${ai.providerName}, a cloud service. Confirm before starting.`
          );
        }
      } else if (ai.provider === 'builtin-ai' && !ai.builtinLocalInstalled) {
        errors.push('Built-in Local AI model is not installed yet.');
      }

      const myLang = PARAKEET_V3_LANGUAGE_REGISTRY.find((l) => l.code === config.myLanguage);
      const partLang = PARAKEET_V3_LANGUAGE_REGISTRY.find(
        (l) => l.code === config.participantLanguage
      );
      const outputClass = classifyOutputDeviceName(config.outputDeviceId);

      let canRunIncomingVoice =
        config.enableIncomingVoice &&
        (config.direction === 'incoming' || config.direction === 'both');
      if (canRunIncomingVoice && myLang && !myLang.ttsLocalAvailable) {
        canRunIncomingVoice = false;
        warnings.push(`No local OS voice installed for ${myLang.name}; subtitles only.`);
      }
      if (canRunIncomingVoice && outputClass.isSpeaker && !config.allowSpeakerOutputWarning) {
        warnings.push('Built-in speakers selected; use headphones to avoid echo.');
      }

      let canRunOutgoingVoice =
        config.enableOutgoingVoice &&
        (config.direction === 'outgoing' || config.direction === 'both');
      if (canRunOutgoingVoice && partLang && !partLang.ttsLocalAvailable) {
        canRunOutgoingVoice = false;
        warnings.push(`No local OS voice installed for ${partLang.name}; subtitles only.`);
      }

      return {
        valid: errors.length === 0,
        sttEngine: 'parakeet',
        parakeetInstalled: true,
        canRunSubtitles: errors.length === 0,
        canRunIncomingVoice,
        canRunOutgoingVoice,
        needsCloudConfirmation,
        cloudProviderName,
        builtinLocalInstalled: ai.builtinLocalInstalled,
        outputDeviceKind: outputClass.kind,
        controlledRoutingReady: Boolean(outputClass.controlledRoutingReady),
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
        if (!raw) return { ...DEFAULT_INTERPRETER_CONFIG };
        const parsed = JSON.parse(raw);
        return sanitizePersistedConfig({ ...DEFAULT_INTERPRETER_CONFIG, ...parsed });
      } catch {
        return { ...DEFAULT_INTERPRETER_CONFIG };
      }
    }
    const raw = await invokeCmd<InterpreterConfig>('interpreter_get_settings');
    return sanitizePersistedConfig({ ...DEFAULT_INTERPRETER_CONFIG, ...raw });
  },

  async saveSettings(config: InterpreterConfig): Promise<void> {
    const safeCfg = sanitizePersistedConfig(config);
    if (!isTauri()) {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(safeCfg));
      }
      return;
    }
    await invokeCmd('interpreter_save_settings', { config: safeCfg });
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

  async setDirection(direction: TranslationDirection): Promise<void> {
    if (!isTauri()) return;
    await invokeCmd('interpreter_set_direction', { direction });
  },

  async attachMeeting(sessionId: string, meetingId: string): Promise<void> {
    if (!isTauri()) return;
    await invokeCmd('interpreter_attach_meeting', { sessionId, meetingId });
  },

  async getSessionSegments(meetingId: string): Promise<InterpreterTranscriptSegment[]> {
    if (!isTauri()) return [];
    return await invokeCmd<InterpreterTranscriptSegment[]>('interpreter_get_session_segments', {
      meetingId,
    });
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
        lastSttLatencyMs: 0,
        lastTranslationLatencyMs: 0,
        avgTranslationLatencyMs: 0,
        lastTtsLatencyMs: 0,
        lastE2eLatencyMs: 0,
        p50E2eLatencyMs: 0,
        p95E2eLatencyMs: 0,
        p99E2eLatencyMs: 0,
        targetDelayExceeded: false,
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
    if (!isTauri()) return ['MacBook Air Speakers', 'External Headphones'];
    try {
      return await invokeCmd<string[]>('interpreter_list_output_devices');
    } catch {
      return [];
    }
  },

  async testMicrophone(micDeviceId?: string | null): Promise<AudioDeviceTestResult> {
    if (!isTauri()) {
      return {
        ok: true,
        deviceName: micDeviceId || 'Default Microphone',
        durationMs: 400,
        peakRms: 0.05,
        message: 'Stub microphone test active.',
      };
    }
    return await invokeCmd<AudioDeviceTestResult>('interpreter_test_microphone', {
      micDeviceId: micDeviceId ?? null,
    });
  },

  async testOutputDevice(outputDeviceId?: string | null): Promise<AudioDeviceTestResult> {
    if (!isTauri()) {
      return {
        ok: true,
        deviceName: outputDeviceId || 'Default Output Device',
        durationMs: 350,
        peakRms: 0.14,
        message: 'Stub speaker/headphone chime test played.',
      };
    }
    return await invokeCmd<AudioDeviceTestResult>('interpreter_test_output_device', {
      outputDeviceId: outputDeviceId ?? null,
    });
  },

  async testTranslatedAudio(params: {
    language: string;
    voice?: string | null;
    outputDeviceId?: string | null;
    speed?: number;
    pitch?: number;
  }): Promise<AudioDeviceTestResult> {
    if (!isTauri()) {
      return {
        ok: true,
        deviceName: params.outputDeviceId || 'Default Output Device',
        durationMs: 900,
        peakRms: 0.18,
        message: 'Stub translated audio preview completed.',
      };
    }
    return await invokeCmd<AudioDeviceTestResult>('interpreter_test_translated_audio', {
      language: params.language,
      voice: params.voice ?? null,
      outputDeviceId: params.outputDeviceId ?? null,
      speed: params.speed ?? 1.0,
      pitch: params.pitch ?? 1.0,
    });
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
