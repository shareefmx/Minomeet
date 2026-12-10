// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, expect, test } from 'bun:test';
import {
  AI_PROVIDERS_CONFIG,
  getActiveAIModel,
  getAvailableModelsForProvider,
  getEffectiveModelForAgent,
  getProviderDisplayName,
  isNonChatOrTranscriptionModel,
  resolveModel,
  toFrontendProviderId,
} from '../../src/utils/aiModelConfig';

const settings = (value: Record<string, unknown> = {}) => value as any;

describe('AI model configuration behavior', () => {
  test('filters transcription, embedding, moderation, image, and legacy completion models', () => {
    for (const id of [
      'Whisper Large', 'audio-transcriber', 'TTS-v2', 'speech-model', 'Parakeet',
      'text-embedding-3-small', 'bge-large', 'e5-base', 'instructor-xl',
      'moderation-latest', 'guard-model', 'dall-e-3', 'imagen-2', 'midjourney-v6',
      'stable-diffusion-xl', 'flux-pro', 'babbage-002', 'davinci-003', 'curie', 'ada',
    ]) {
      expect(isNonChatOrTranscriptionModel(id)).toBe(true);
    }
    expect(isNonChatOrTranscriptionModel('gpt-4o')).toBe(false);
  });

  test('resolves provider aliases and fetched model catalogs without duplicates or non-chat entries', () => {
    expect(getAvailableModelsForProvider(null, 'builtin-ai').length).toBeGreaterThan(0);
    expect(getAvailableModelsForProvider(null, 'unknown-provider')).toEqual([]);
    expect(getAvailableModelsForProvider(settings(), 'openai')).toEqual([]);

    const openAiModels = getAvailableModelsForProvider(settings({
      aiProviders: { openai: { apiKey: 'test credential', fetchedModels: ['GPT-4o', 'custom-chat', 'gpt-4o', 'whisper-large'] } },
    }), 'openai');
    expect(openAiModels.map(({ id }) => id)).toEqual(['gpt-4o', 'custom-chat']);
    expect(openAiModels[1]).toMatchObject({ name: 'custom-chat', tag: 'Live Available' });

    const customModels = getAvailableModelsForProvider(settings({
      aiProviders: { custom: { fetchedModels: ['server-chat', 'text-embedding-small'] } },
    }), 'custom');
    expect(customModels).toEqual([{ id: 'server-chat', name: 'server-chat', tag: 'Server Model' }]);
    expect(getAvailableModelsForProvider(settings({
      aiProviders: { groq: { apiKey: 'test credential', fetchedModels: ['whisper-tiny', 'text-embedding-3-small'] } },
    }), 'groq').length).toBeGreaterThan(0);
  });

  test('maps known provider names and uses a safe display fallback for unknown values', () => {
    expect(toFrontendProviderId()).toBe('builtin-ai');
    expect(toFrontendProviderId('gemini')).toBe('google');
    expect(toFrontendProviderId('Claude')).toBe('anthropic');
    expect(toFrontendProviderId('custom-openai')).toBe('custom');
    expect(toFrontendProviderId('openrouter')).toBe('openrouter');
    expect(toFrontendProviderId('mystery')).toBe('builtin-ai');
    expect(getProviderDisplayName('ollama')).toBe('Ollama (Local)');
    expect(getProviderDisplayName('mystery')).toBe(AI_PROVIDERS_CONFIG[0].name);
  });

  test('selects a configured provider when the built-in engine is unavailable and reports local states', () => {
    const fallback = resolveModel(settings({
      activeAIProvider: 'builtin-ai',
      selectedModel: 'llama-3.3-70b-versatile',
      aiProviders: {
        'builtin-ai': { status: 'error' },
        groq: { status: 'not_configured', apiKey: 'test credential' },
      },
    }), 'mom_synthesis');
    expect(fallback).toMatchObject({ providerId: 'groq', modelId: 'llama-3.3-70b-versatile', status: 'connected', isUsable: true });

    const loading = getActiveAIModel(settings({
      activeAIProvider: 'builtin-ai', aiProviders: { 'builtin-ai': { status: 'loading' } },
    }));
    expect(loading).toMatchObject({ providerId: 'builtin-ai', status: 'loading', isUsable: false });
    expect(loading.error).toContain('initializing');

    const localFailure = getEffectiveModelForAgent(settings({
      activeAIProvider: 'builtin', aiProviders: { 'builtin-ai': { status: 'error' } }, selectedModel: 'whisper-tiny',
    }), 'ask_ai');
    expect(localFailure).toMatchObject({ agentId: 'ask_ai', providerId: 'builtin-ai', status: 'error', isUsable: false });
    expect(localFailure.modelId).toBe('qwen3.5:4b');

    const localNotInstalled = resolveModel(settings({
      activeAIProvider: 'builtin-ai', aiProviders: { 'builtin-ai': { status: 'not_configured' } },
    }), 'ask_ai');
    expect(localNotInstalled).toMatchObject({ status: 'not_configured', isUsable: false });
    expect(localNotInstalled.error).toContain('not installed');
  });

  test('reports Ollama, custom endpoint, and cloud connection states accurately', () => {
    const ollamaMissing = resolveModel(settings({
      activeAIProvider: 'ollama', selectedModel: 'qwen3.5:4b', aiProviders: { ollama: { status: 'testing' } },
    }), 'ask_ai');
    expect(ollamaMissing).toMatchObject({ status: 'not_configured', isUsable: false });

    const ollamaStale = resolveModel(settings({
      activeAIProvider: 'ollama', selectedModel: 'mistral:7b',
      aiProviders: { ollama: { status: 'connected', fetchedModels: ['qwen3.5:4b'] } },
    }), 'ask_ai');
    expect(ollamaStale).toMatchObject({ status: 'invalid', isUsable: false });

    const customMissing = resolveModel(settings({
      activeAIProvider: 'custom', aiProviders: { custom: { baseUrl: '   ' } },
    }), 'mom_synthesis');
    expect(customMissing).toMatchObject({ status: 'not_configured', isUsable: false });
    expect(customMissing.error).toContain('Endpoint URL required');

    const customInvalid = resolveModel(settings({
      activeAIProvider: 'custom', aiProviders: { custom: { baseUrl: 'https://ai.example.test/v1', status: 'invalid' } },
    }), 'mom_synthesis');
    expect(customInvalid).toMatchObject({ status: 'invalid', isUsable: false });

    for (const state of ['invalid', 'error'] as const) {
      const result = resolveModel(settings({
        activeAIProvider: 'openai', aiProviders: { openai: { status: state } },
      }), 'mom_synthesis');
      expect(result).toMatchObject({ status: state, isUsable: false });
      expect(result.error).toBeTruthy();
    }
  });
});
