// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { afterEach, describe, expect, it } from 'bun:test';
import { interpreterService, classifyOutputDeviceName, isControlledRoutingDeviceName, sanitizePersistedConfig } from '../../src/services/interpreter';
import { DEFAULT_INTERPRETER_CONFIG, PARAKEET_V3_LANGUAGE_REGISTRY } from '../../src/types/interpreter';

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
const storage = new Map<string, string>();

function setWindow(value: Record<string, unknown>) {
  Object.defineProperty(globalThis, 'window', { configurable: true, value });
}

function setBrowserStorage() {
  storage.clear();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  });
}

afterEach(() => {
  if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
  else Reflect.deleteProperty(globalThis, 'window');
  if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
  else Reflect.deleteProperty(globalThis, 'localStorage');
  storage.clear();
});

describe('interpreter service in browser mode', () => {
  it('provides safe model, language, device, and audio-test fallbacks', async () => {
    setWindow({});
    expect(await interpreterService.getSupportedLanguages()).toEqual(PARAKEET_V3_LANGUAGE_REGISTRY);
    const model = await interpreterService.getFixedModelStatus();
    expect(model.engine).toBe('parakeet');
    expect(model.installed).toBe(true);
    expect(await interpreterService.checkLanguageSupport('en', 'es')).toMatchObject({ compatible: true });
    expect(await interpreterService.checkLanguageSupport('en', 'ja')).toMatchObject({
      compatible: false,
      reason: 'Language pair is not in Parakeet TDT 0.6B v3.',
    });
    await interpreterService.downloadParakeetModel();
    await interpreterService.cancelParakeetDownload();
    expect(await interpreterService.getParakeetDownloadStatus()).toMatchObject({ status: 'idle', progressPercent: 0 });
    expect(await interpreterService.getDefaultAiStatus()).toMatchObject({ provider: 'builtin-ai', ready: true });
    await interpreterService.downloadBuiltinAiModel();
    await interpreterService.downloadBuiltinAiModel('custom-model');
    await interpreterService.openVoiceInstallSettings();
    expect(await interpreterService.classifyOutputDevice('BlackHole 2ch')).toMatchObject({ kind: 'virtual', controlledRoutingReady: true });
    expect(await interpreterService.listInputDevices()).toEqual(['Default Physical Microphone']);
    expect(await interpreterService.listTtsVoices()).toEqual([]);
    expect(await interpreterService.listOutputDevices()).toEqual(['MacBook Air Speakers', 'External Headphones']);
    expect(await interpreterService.testMicrophone()).toMatchObject({ ok: true, deviceName: 'Default Microphone' });
    expect(await interpreterService.testMicrophone('USB mic')).toMatchObject({ deviceName: 'USB mic' });
    expect(await interpreterService.testOutputDevice()).toMatchObject({ ok: true, deviceName: 'Default Output Device' });
    expect(await interpreterService.testTranslatedAudio({ language: 'es' })).toMatchObject({ ok: true, durationMs: 900 });
    expect(await interpreterService.detectVirtualMics()).toMatchObject({ platform: 'macos', detectedDevices: [] });
    expect(await interpreterService.runVirtualMicTest()).toMatchObject({ ok: false, message: 'Tauri runtime unavailable for audio hardware loopback test.' });
  });

  it('validates language pairs, cloud consent, output warnings, and voice availability', async () => {
    setWindow({});
    const config = {
      ...DEFAULT_INTERPRETER_CONFIG,
      direction: 'both' as const,
      outputDeviceId: 'MacBook Speakers',
      enableIncomingVoice: true,
      enableOutgoingVoice: true,
    };
    const valid = await interpreterService.validateConfig(config);
    expect(valid.valid).toBe(true);
    expect(valid.canRunIncomingVoice).toBe(true);
    expect(valid.canRunOutgoingVoice).toBe(true);
    expect(valid.warnings).toContain('Built-in speakers selected; use headphones to avoid echo.');

    const sameLanguage = await interpreterService.validateConfig({
      ...config,
      myLanguage: 'en',
      participantLanguage: 'en',
    });
    expect(sameLanguage.errors).toContain('My Language and Participant Language must be different.');

    const cloudStatus = {
      provider: 'openai', providerName: 'OpenAI', model: 'gpt-4o', modelDisplayName: 'GPT-4o',
      isLocal: false, ready: true, builtinLocalInstalled: false, builtinLocalModel: 'qwen3.5:4b',
      localTtsSummary: 'System voices',
    };
    const cloudNeedsConsent = await interpreterService.validateConfig(config, cloudStatus);
    expect(cloudNeedsConsent.needsCloudConfirmation).toBe(true);
    expect(cloudNeedsConsent.cloudProviderName).toBe('OpenAI');
    const localChoiceMissing = await interpreterService.validateConfig({ ...config, useBuiltinLocalThisSession: true }, cloudStatus);
    expect(localChoiceMissing.errors).toContain('Built-in Local AI model is not installed yet.');
    const consented = await interpreterService.validateConfig({ ...config, allowCloudThisSession: true }, cloudStatus);
    expect(consented.needsCloudConfirmation).toBe(false);

    const builtinMissing = await interpreterService.validateConfig(config, {
      ...cloudStatus, provider: 'builtin-ai', isLocal: true, builtinLocalInstalled: false,
    });
    expect(builtinMissing.errors).toContain('Built-in Local AI model is not installed yet.');
  });

  it('sanitizes persisted choices and handles missing or malformed browser storage', async () => {
    setWindow({});
    expect(await interpreterService.getSettings()).toEqual(DEFAULT_INTERPRETER_CONFIG);
    setBrowserStorage();
    const config = {
      ...DEFAULT_INTERPRETER_CONFIG,
      direction: 'outgoing' as const,
      enableOutgoingVoice: true,
      allowCloudThisSession: true,
      useBuiltinLocalThisSession: true,
      allowSpeakerOutputWarning: true,
    };
    await interpreterService.saveSettings(config);
    const raw = JSON.parse(storage.get('minomeet_interpreter_settings_v2')!);
    expect(raw.direction).toBe('incoming');
    expect(raw.allowCloudThisSession).toBe(false);
    expect(raw.useBuiltinLocalThisSession).toBe(false);
    expect(raw.allowSpeakerOutputWarning).toBe(false);
    expect(await interpreterService.getSettings()).toMatchObject({ direction: 'incoming', enableOutgoingVoice: false });
    expect(await interpreterService.resetSettings()).toEqual(DEFAULT_INTERPRETER_CONFIG);
    expect(storage.has('minomeet_interpreter_settings_v2')).toBe(false);
    storage.set('minomeet_interpreter_settings_v2', '{invalid');
    expect(await interpreterService.getSettings()).toEqual(DEFAULT_INTERPRETER_CONFIG);
    expect(isControlledRoutingDeviceName(' Multi-Output ')).toBe(true);
    expect(isControlledRoutingDeviceName('ordinary headphones')).toBe(false);
    expect(classifyOutputDeviceName('AirPods Pro').kind).toBe('headphones');
    expect(classifyOutputDeviceName('DisplayPort output').kind).toBe('speakers');
    expect(classifyOutputDeviceName('')).toMatchObject({ deviceName: 'Default Output Device', kind: 'unknown' });
    expect(sanitizePersistedConfig({ ...config, direction: 'subtitles_only' })).toMatchObject({
      direction: 'subtitles_only', enableIncomingVoice: false, enableOutgoingVoice: false,
    });
  });
});

describe('interpreter service in Tauri mode', () => {
  it('invokes native commands with normalized arguments and sanitizes stored settings', async () => {
    const calls: Array<{ command: string; args?: Record<string, unknown> }> = [];
    const nativeResult: Record<string, unknown> = {
      interpreter_get_supported_languages: PARAKEET_V3_LANGUAGE_REGISTRY,
      interpreter_get_model_status: { id: 'fixed-model', engine: 'parakeet' },
      interpreter_check_language_support: { compatible: true },
      interpreter_classify_output_device: { deviceName: 'Headphones', kind: 'headphones', isSpeaker: false, isHeadphone: true, reason: 'test' },
      interpreter_get_parakeet_download_status: { status: 'downloading', progressPercent: 50 },
      interpreter_get_default_ai_status: { provider: 'openai', ready: true },
      get_audio_devices: [
        { name: 'Built-in mic', device_type: 'input' },
        { name: 'USB microphone', deviceType: 'Microphone' },
        { name: 'Output only', device_type: 'output' },
      ],
      interpreter_validate_config: { valid: true },
      interpreter_get_settings: { ...DEFAULT_INTERPRETER_CONFIG, allowCloudThisSession: true },
      interpreter_reset_settings: DEFAULT_INTERPRETER_CONFIG,
      interpreter_list_tts_voices: ['Voice A'],
      interpreter_start_session: 'session-1',
      interpreter_get_session_segments: [{ segmentId: 'seg-1' }],
      interpreter_get_diagnostics: { state: 'interpreting' },
      interpreter_list_output_devices: ['Headphones'],
      interpreter_test_microphone: { ok: true, deviceName: 'Built-in mic' },
      interpreter_test_output_device: { ok: true },
      interpreter_test_translated_audio: { ok: true, durationMs: 500 },
      interpreter_detect_virtual_mics: { detectedDevices: [], recommendedDevice: null, installGuidance: '', platform: 'linux' },
      interpreter_run_virtual_mic_test: { ok: true },
    };
    setWindow({ __TAURI_INTERNALS__: { invoke: async (command: string, args?: Record<string, unknown>) => {
      calls.push({ command, args });
      return nativeResult[command] ?? null;
    } } });
    const config = { ...DEFAULT_INTERPRETER_CONFIG };
    expect(await interpreterService.getSupportedLanguages()).toBe(PARAKEET_V3_LANGUAGE_REGISTRY);
    expect(await interpreterService.getFixedModelStatus()).toMatchObject({ id: 'fixed-model' });
    expect(await interpreterService.checkLanguageSupport('en', 'fr')).toEqual({ compatible: true });
    await interpreterService.downloadParakeetModel();
    await interpreterService.cancelParakeetDownload();
    expect(await interpreterService.getParakeetDownloadStatus()).toMatchObject({ status: 'downloading' });
    expect(await interpreterService.getDefaultAiStatus()).toMatchObject({ provider: 'openai' });
    await interpreterService.downloadBuiltinAiModel('model-x');
    expect(await interpreterService.classifyOutputDevice('Headphones')).toMatchObject({ kind: 'headphones' });
    expect(await interpreterService.listInputDevices()).toEqual(['Built-in mic', 'USB microphone']);
    await interpreterService.openVoiceInstallSettings();
    expect(await interpreterService.validateConfig(config)).toMatchObject({ valid: true });
    expect(await interpreterService.getSettings()).toMatchObject({ allowCloudThisSession: false });
    await interpreterService.saveSettings({ ...config, allowCloudThisSession: true });
    expect(await interpreterService.resetSettings()).toEqual(DEFAULT_INTERPRETER_CONFIG);
    expect(await interpreterService.listTtsVoices()).toEqual(['Voice A']);
    expect(await interpreterService.startSession(null, config)).toBe('session-1');
    await interpreterService.stopSession();
    await interpreterService.pauseTranslation();
    await interpreterService.resumeTranslation();
    await interpreterService.setDirection('both');
    await interpreterService.attachMeeting('session-1', 'meeting-1');
    expect(await interpreterService.getSessionSegments('meeting-1')).toHaveLength(1);
    expect(await interpreterService.getDiagnostics()).toMatchObject({ state: 'interpreting' });
    expect(await interpreterService.listOutputDevices()).toEqual(['Headphones']);
    expect(await interpreterService.testMicrophone()).toMatchObject({ ok: true, deviceName: 'Built-in mic' });
    expect(await interpreterService.testOutputDevice()).toMatchObject({ ok: true });
    expect(await interpreterService.testTranslatedAudio({ language: 'es' })).toMatchObject({ ok: true, durationMs: 500 });
    expect(await interpreterService.detectVirtualMics()).toMatchObject({ platform: 'linux' });
    expect(await interpreterService.runVirtualMicTest()).toMatchObject({ ok: true });
    await interpreterService.setMute(false);
    await interpreterService.updateGains(0.2, 0.8);

    const findCall = (command: string) => calls.find(call => call.command === command);
    expect(findCall('interpreter_check_language_support')?.args).toEqual({ myLanguage: 'en', participantLanguage: 'fr' });
    expect(findCall('builtin_ai_download_model')?.args).toEqual({ model: 'model-x' });
    expect(findCall('interpreter_set_mute')?.args).toEqual({ incoming: false, outgoing: null });
    expect(findCall('interpreter_update_gains')?.args).toEqual({
      incomingOriginal: 0.2, incomingTranslated: 0.8, master: 1, ducking: true,
      outgoingOriginal: null, outgoingTranslated: null,
    });
  });

  it('uses native failure fallbacks where available and propagates required command failures', async () => {
    setWindow({ __TAURI__: { core: { invoke: async (command: string) => {
      throw new Error(`${command} unavailable`);
    } } } });
    expect(await interpreterService.getSupportedLanguages()).toEqual(PARAKEET_V3_LANGUAGE_REGISTRY);
    expect(await interpreterService.classifyOutputDevice('USB headset')).toMatchObject({ kind: 'headphones' });
    expect(await interpreterService.listInputDevices()).toEqual([]);
    expect(await interpreterService.listTtsVoices('es')).toEqual([]);
    expect(await interpreterService.listOutputDevices()).toEqual([]);
    expect(await interpreterService.detectVirtualMics()).toMatchObject({ platform: 'unknown', installGuidance: 'Virtual microphone scan unavailable.' });
    await expect(interpreterService.getFixedModelStatus()).rejects.toThrow('interpreter_get_model_status unavailable');
    await expect(interpreterService.testMicrophone()).rejects.toThrow('interpreter_test_microphone unavailable');
    await expect(interpreterService.checkLanguageSupport('en', 'es')).rejects.toThrow('interpreter_check_language_support unavailable');
  });
});
