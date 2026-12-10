// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { afterEach, describe, expect, it, mock } from 'bun:test';

const originalCore = { ...(await import('@tauri-apps/api/core')) };
const calls: Array<{ command: string; args?: Record<string, unknown> }> = [];
const replies = new Map<string, unknown>();
const invoke = mock(async <T>(command: string, args?: Record<string, unknown>): Promise<T> => {
  calls.push({ command, args });
  return replies.get(command) as T;
});

mock.module('@tauri-apps/api/core', () => ({ ...originalCore, invoke }));
const { configService } = await import('../../src/services/configService');

afterEach(() => {
  calls.length = 0;
  replies.clear();
  invoke.mockClear();
});

describe('ConfigService Tauri command contracts', () => {
  it('loads transcript, summary, recording, and custom model configurations', async () => {
    const transcript = { provider: 'openai' as const, model: 'gpt-4o', apiKey: null };
    const model = { provider: 'builtin-ai' as const, model: 'qwen3.5:4b', whisperModel: 'tiny' };
    const recording = {
      device_selection_version: [1, 2] as [number, number],
      preferred_mic_device: 'Built-in Microphone',
      preferred_system_device: null,
    };
    const custom = {
      endpoint: 'https://api.example.test/v1',
      apiKey: null,
      model: 'meeting-model',
      maxTokens: 2048,
      temperature: 0.2,
      topP: 0.9,
    };
    replies.set('api_get_transcript_config', transcript);
    replies.set('api_get_model_config', model);
    replies.set('get_recording_preferences', recording);
    replies.set('api_get_custom_openai_config', custom);

    await expect(configService.getTranscriptConfig()).resolves.toEqual(transcript);
    await expect(configService.getModelConfig()).resolves.toEqual(model);
    await expect(configService.getRecordingPreferences()).resolves.toEqual(recording);
    await expect(configService.getCustomOpenAIConfig()).resolves.toEqual(custom);

    expect(calls).toEqual([
      { command: 'api_get_transcript_config', args: undefined },
      { command: 'api_get_model_config', args: undefined },
      { command: 'get_recording_preferences', args: undefined },
      { command: 'api_get_custom_openai_config', args: undefined },
    ]);
  });

  it('sends every custom OpenAI field when saving and testing a connection', async () => {
    const config = {
      endpoint: 'https://api.example.test/v1',
      apiKey: null,
      model: 'meeting-model',
      maxTokens: 2048,
      temperature: 0.2,
      topP: 0.9,
    };
    const saved = { status: 'ok', message: 'Configuration saved' };
    const tested = { status: 'ok', message: 'Connection successful', http_status: 200 };
    replies.set('api_save_custom_openai_config', saved);
    replies.set('api_test_custom_openai_connection', tested);

    await expect(configService.saveCustomOpenAIConfig(config)).resolves.toEqual(saved);
    await expect(
      configService.testCustomOpenAIConnection(config.endpoint, config.apiKey, config.model)
    ).resolves.toEqual(tested);

    expect(calls).toEqual([
      {
        command: 'api_save_custom_openai_config',
        args: config,
      },
      {
        command: 'api_test_custom_openai_connection',
        args: {
          endpoint: config.endpoint,
          apiKey: config.apiKey,
          model: config.model,
        },
      },
    ]);
  });
});
