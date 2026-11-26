import {
  DEFAULT_INTERPRETER_CONFIG,
  FALLBACK_LANGUAGES,
  InterpreterConfig,
  InterpreterDiagnostics,
  InterpreterTranscriptSegment,
  LanguageCapability,
  ValidationCheckResult,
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

export const interpreterService = {
  async getSupportedLanguages(): Promise<LanguageCapability[]> {
    if (!isTauri()) return FALLBACK_LANGUAGES;
    try {
      return await invokeCmd<LanguageCapability[]>('interpreter_get_supported_languages');
    } catch {
      return FALLBACK_LANGUAGES;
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
      const targetLang = FALLBACK_LANGUAGES.find((l) => l.code === config.myLanguage);
      const wantsIncomingVoice =
        config.enableIncomingVoice &&
        (config.direction === 'incoming' || config.direction === 'both');
      const ttsCloud = config.ttsProvider.toLowerCase().includes('openai');
      const warnings: string[] = [];
      let canRunIncomingVoice = false;
      if (wantsIncomingVoice) {
        if (ttsCloud && config.processingMode === 'local') {
          errors.push('Local-Only mode forbids cloud TTS providers.');
        } else if (!ttsCloud && targetLang && !targetLang.ttsLocalMacos) {
          warnings.push(`No local voice installed for ${targetLang.name}; falling back to subtitles.`);
        } else {
          canRunIncomingVoice = errors.length === 0;
        }
      }
      return {
        valid: errors.length === 0,
        sttEngine: 'whisper',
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
    ducking = true
  ): Promise<void> {
    if (!isTauri()) return;
    await invokeCmd('interpreter_update_gains', {
      incomingOriginal,
      incomingTranslated,
      master,
      ducking,
    });
  },
};
