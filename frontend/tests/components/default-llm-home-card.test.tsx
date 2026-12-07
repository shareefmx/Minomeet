// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, it, expect } from 'bun:test';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { resolveDefaultLlmCardState } from '../../src/utils/defaultLlmCard';

describe('Home DEFAULT AI MODEL Card State & Refresh', () => {
  it('shows skeleton while loading instead of flashing "Not set up"', () => {
    const state = resolveDefaultLlmCardState(null, true);
    expect(state.loading).toBe(true);
    expect(state.statusLabel).not.toBe('Not set up');
  });

  it('shows Google Gemini and gemini-2.5-flash with Ready green status and cloud kind', () => {
    const state = resolveDefaultLlmCardState(
      {
        provider: 'gemini',
        providerName: 'Google Gemini',
        frontendProvider: 'google',
        model: 'gemini-2.5-flash',
        modelDisplayName: 'Gemini 2.5 Flash',
        kind: 'cloud',
        keyPresent: true,
        ready: true,
        lastCheckOk: true
      },
      false
    );
    expect(state.configured).toBe(true);
    expect(state.providerName).toBe('Google Gemini');
    expect(state.model).toBe('gemini-2.5-flash');
    expect(state.kind).toBe('cloud');
    expect(state.statusTone).toBe('ready');
    expect(state.statusLabel).toBe('Ready');
    expect(state.actionLabel).toBe('Change');
  });

  it('shows Key missing (amber) when cloud provider key is missing', () => {
    const state = resolveDefaultLlmCardState(
      {
        provider: 'gemini',
        providerName: 'Google Gemini',
        model: 'gemini-2.5-flash',
        kind: 'cloud',
        keyPresent: false,
        ready: false,
        reason: 'No API key saved'
      },
      false
    );
    expect(state.configured).toBe(true);
    expect(state.statusTone).toBe('warning');
    expect(state.statusLabel).toBe('Key missing');
    expect(state.actionLabel).toBe('Change');
  });

  it('shows Model not installed (amber) when builtin model is absent', () => {
    const state = resolveDefaultLlmCardState(
      {
        provider: 'builtin-ai',
        providerName: 'Built-in (Local)',
        model: 'qwen3.5:4b',
        kind: 'local',
        keyPresent: false,
        ready: false,
        reason: 'Built-in model not installed'
      },
      false
    );
    expect(state.kind).toBe('local');
    expect(state.statusTone).toBe('warning');
    expect(state.statusLabel).toBe('Model not installed');
  });

  it('shows Not working (red) when health check failed', () => {
    const state = resolveDefaultLlmCardState(
      {
        provider: 'openai',
        providerName: 'OpenAI',
        model: 'gpt-4o',
        kind: 'cloud',
        keyPresent: true,
        ready: false,
        lastCheckOk: false,
        reason: 'Invalid API key (401)'
      },
      false
    );
    expect(state.statusTone).toBe('error');
    expect(state.statusLabel).toContain('Not working:');
    expect(state.actionLabel).toBe('Change');
  });

  it('shows Not set up with Set up link only when nothing is configured', () => {
    const state = resolveDefaultLlmCardState(null, false);
    expect(state.configured).toBe(false);
    expect(state.statusTone).toBe('unconfigured');
    expect(state.statusLabel).toBe('Not set up');
    expect(state.actionLabel).toBe('Set up');
  });

  it('HomeScreen listens to mount, focus, and ai-settings-changed with zero purple classes', () => {
    const homeCode = readFileSync(
      resolve(__dirname, '../../src/components/screens/HomeScreen.tsx'),
      'utf8'
    );
    expect(homeCode).toContain("window.addEventListener('focus'");
    expect(homeCode).toContain("window.addEventListener('ai-settings-changed'");
    expect(homeCode).toContain("listen('ai-settings-changed'");
    expect(homeCode).toContain('Cloud');
    expect(homeCode).not.toMatch(/purple|violet/i);
  });
});
