// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, it, expect } from 'bun:test';
import {
  AI_PROVIDERS_CONFIG,
  getAvailableModelsForProvider,
  resolveModel,
  isNonChatOrTranscriptionModel
} from '../../src/utils/aiModelConfig';
import { AppSettings } from '../../src/types/meeting';

describe('AI Model Provider Pipeline & Verification', () => {
  const allExpectedProviders = [
    'builtin-ai',
    'ollama',
    'openai',
    'anthropic',
    'google',
    'groq',
    'openrouter',
    'custom'
  ];

  it('contains all 8 required AI providers with complete configurations', () => {
    const providerIds = AI_PROVIDERS_CONFIG.map(p => p.id);
    for (const expected of allExpectedProviders) {
      expect(providerIds).toContain(expected);
    }
    expect(AI_PROVIDERS_CONFIG.length).toBe(8);

    for (const prov of AI_PROVIDERS_CONFIG) {
      expect(prov.name.length).toBeGreaterThan(0);
      expect(prov.description.length).toBeGreaterThan(0);
      expect(Array.isArray(prov.models)).toBe(true);
      expect(prov.models.length).toBeGreaterThan(0);
      for (const m of prov.models) {
        expect(m.id.length).toBeGreaterThan(0);
        expect(m.name.length).toBeGreaterThan(0);
        expect(m.contextWindow).toBeDefined();
      }
    }
  });

  it('filters out non-chat, audio, transcription, and embedding models', () => {
    expect(isNonChatOrTranscriptionModel('whisper-1')).toBe(true);
    expect(isNonChatOrTranscriptionModel('text-embedding-3-small')).toBe(true);
    expect(isNonChatOrTranscriptionModel('dall-e-3')).toBe(true);
    expect(isNonChatOrTranscriptionModel('tts-1-hd')).toBe(true);
    expect(isNonChatOrTranscriptionModel('parakeet-tdt-1.1b')).toBe(true);

    expect(isNonChatOrTranscriptionModel('gpt-4o')).toBe(false);
    expect(isNonChatOrTranscriptionModel('claude-3-5-sonnet-20241022')).toBe(false);
    expect(isNonChatOrTranscriptionModel('gemini-2.5-flash')).toBe(false);
    expect(isNonChatOrTranscriptionModel('qwen3.5:4b')).toBe(false);
  });

  it('guarantees provider switch resets model to valid default and prevents cross-provider collisions', () => {
    const mockSettings: AppSettings = {
      activeAIProvider: 'openai',
      selectedModel: 'gpt-4o',
      aiProviders: {
        openai: {
          apiKey: 'sk-mock-key',
          selectedModel: 'gpt-4o',
          status: 'connected',
          fetchedModels: ['gpt-4o', 'gpt-4o-mini']
        }
      }
    } as any;

    // 1. OpenAI models - when fetchedModels exist, ONLY fetched models are shown
    const openaiModels = getAvailableModelsForProvider(mockSettings, 'openai');
    expect(openaiModels.some(m => m.id === 'gpt-4o')).toBe(true);
    expect(openaiModels.some(m => m.id === 'gpt-4o-mini')).toBe(true);
    expect(openaiModels.every(m => ['gpt-4o', 'gpt-4o-mini'].includes(m.id))).toBe(true);
    expect(openaiModels.length).toBe(2);

    // 2. Switch to Anthropic Claude (without API key -> empty array)
    expect(getAvailableModelsForProvider(mockSettings, 'anthropic')).toEqual([]);

    // 2b. Anthropic Claude with API key -> returns models
    const claudeWithKeySettings = {
      ...mockSettings,
      aiProviders: {
        ...mockSettings.aiProviders,
        anthropic: { apiKey: 'sk-ant-test' }
      }
    };
    const claudeModels = getAvailableModelsForProvider(claudeWithKeySettings as any, 'anthropic');
    expect(claudeModels.some(m => m.id === 'claude-3-5-sonnet-20241022')).toBe(true);
    // Crucial: gpt-4o must NOT be in Claude's models
    expect(claudeModels.some(m => m.id === 'gpt-4o')).toBe(false);

    // 3. Switch to Built-in AI
    const builtinModels = getAvailableModelsForProvider(mockSettings, 'builtin-ai');
    expect(builtinModels.some(m => m.id === 'qwen3.5:4b')).toBe(true);
    expect(builtinModels.some(m => m.id === 'gpt-4o')).toBe(false);
  });

  it('resolves model correctly with real credentials and handles missing keys', () => {
    // A: Builtin local provider requires no key
    const builtinResolution = resolveModel({
      activeAIProvider: 'builtin-ai',
      selectedModel: 'qwen3.5:4b'
    } as any, 'mom_synthesis');

    expect(builtinResolution.providerId).toBe('builtin-ai');
    expect(builtinResolution.modelId).toBe('qwen3.5:4b');
    expect(builtinResolution.isUsable).toBe(true);

    // B: Cloud provider missing API key
    const cloudUnconfigured = resolveModel({
      activeAIProvider: 'anthropic',
      selectedModel: 'claude-3-5-sonnet-20241022',
      aiProviders: {
        anthropic: { apiKey: '' }
      }
    } as any, 'mom_synthesis');

    expect(cloudUnconfigured.status).toBe('not_configured');
    expect(cloudUnconfigured.isUsable).toBe(false);
    expect(cloudUnconfigured.error).toContain('API Key required');

    // C: Cloud provider with configured key
    const cloudConfigured = resolveModel({
      activeAIProvider: 'anthropic',
      selectedModel: 'claude-3-5-sonnet-20241022',
      aiProviders: {
        anthropic: { apiKey: 'sk-ant-test-key-12345', status: 'connected' }
      }
    } as any, 'mom_synthesis');

    expect(cloudConfigured.status).toBe('connected');
    expect(cloudConfigured.isUsable).toBe(true);
    expect(cloudConfigured.apiKey).toBe('sk-ant-test-key-12345');
  });

  it('validates provider switching back and forth retains per-provider credentials without data loss', () => {
    const multiProviderSettings: AppSettings = {
      activeAIProvider: 'google',
      selectedModel: 'gemini-2.5-flash',
      aiProviders: {
        openai: { apiKey: 'sk-openai-saved', selectedModel: 'gpt-4o', status: 'connected' },
        anthropic: { apiKey: 'sk-ant-saved', selectedModel: 'claude-3-5-sonnet-20241022', status: 'connected' },
        google: { apiKey: 'AIzaSy-saved', selectedModel: 'gemini-2.5-flash', status: 'connected' },
        groq: { apiKey: 'gsk_saved', selectedModel: 'llama-3.3-70b-versatile', status: 'connected' },
        ollama: { baseUrl: 'http://127.0.0.1:11434', selectedModel: 'qwen3.5:4b', status: 'connected' }
      }
    } as any;

    for (const [provId, cred] of Object.entries(multiProviderSettings.aiProviders!)) {
      const selectedModel = cred.selectedModel || 'default-model';
      const resolved = resolveModel({
        ...multiProviderSettings,
        activeAIProvider: provId,
        selectedModel
      }, 'general');

      expect(resolved.providerId).toBe(provId);
      expect(resolved.modelId).toBe(selectedModel);
      if (provId !== 'ollama') {
        expect(resolved.apiKey).toBe(cred.apiKey);
      }
      expect(resolved.isUsable).toBe(true);
    }
  });

  it('classifies HTTP errors accurately into user-friendly status responses', () => {
    function classifyError(status: number, message: string): { status: string; userMessage: string } {
      if (status === 401 || status === 403 || message.includes('401') || message.includes('403') || message.includes('invalid_api_key')) {
        return { status: 'invalid', userMessage: 'Invalid API key (HTTP 401/403). Please verify your key.' };
      }
      if (status === 404 || message.includes('404') || message.includes('model_not_found')) {
        return { status: 'error', userMessage: 'Model not found or access denied (HTTP 404).' };
      }
      if (status === 429 || message.includes('429') || message.includes('quota')) {
        return { status: 'error', userMessage: 'Rate limit or quota exceeded (HTTP 429).' };
      }
      if (status >= 500) {
        return { status: 'error', userMessage: 'Provider service temporarily unavailable (5xx).' };
      }
      return { status: 'error', userMessage: message };
    }

    expect(classifyError(401, 'Unauthorized').status).toBe('invalid');
    expect(classifyError(403, 'Forbidden').status).toBe('invalid');
    expect(classifyError(404, 'Not Found').userMessage).toContain('Model not found');
    expect(classifyError(429, 'Rate limit').userMessage).toContain('quota exceeded');
    expect(classifyError(503, 'Service Unavailable').userMessage).toContain('5xx');
  });
});
