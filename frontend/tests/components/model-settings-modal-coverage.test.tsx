// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import type { ModelConfig } from '../../src/components/ModelSettingsModal';

const calls: Array<{ command: string; args?: Record<string, unknown> }> = [];
const failures = new Map<string, Error>();
const results = new Map<string, unknown>();
const toasts: Array<{ kind: string; message: string; options?: Record<string, unknown> }> = [];
let downloadActive = false;
let downloadProgress = 0;
const localValues = new Map<string, string>();
const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
const originalConsole = { log: console.log, error: console.error };

const invoke = async (command: string, args?: Record<string, unknown>): Promise<unknown> => {
  calls.push({ command, args });
  const failure = failures.get(command);
  if (failure) throw failure;
  if (results.has(command)) return results.get(command);
  if (command === 'api_get_auto_generate_setting') return true;
  if (command === 'api_get_api_key') return 'saved-provider-key';
  if (command === 'get_ollama_models') return [{ id: 'qwen3:latest', name: 'qwen3:latest', size: '2 GB', modified: 'today' }];
  if (command === 'get_openai_models') return [{ id: 'gpt-4o' }, { id: 'gpt-4o-mini' }];
  if (command === 'get_anthropic_models') return [{ id: 'claude-sonnet-4-5', display_name: 'Sonnet' }];
  if (command === 'get_groq_models') return [{ id: 'llama-3.3-70b-versatile', owned_by: 'meta' }];
  if (command === 'get_openrouter_models') return [{ id: 'openai/gpt-4o', name: 'GPT 4o' }];
  if (command === 'api_test_custom_openai_connection') return { status: 'connected', message: 'Connection verified' };
  if (command === 'builtin_ai_list_models') return [{ name: 'qwen3.5:4b', status: { type: 'available' } }];
  return undefined;
};

mock.module('@tauri-apps/api/core', () => ({ invoke }));
mock.module('../../src/components/Sidebar/SidebarProvider', () => ({ useSidebar: () => ({ serverAddress: 'http://127.0.0.1:8000' }) }));
mock.module('@/contexts/ConfigContext', () => ({ useConfig: () => null }));
mock.module('@/contexts/OllamaDownloadContext', () => ({
  useOllamaDownload: () => ({
    isDownloading: (name: string) => downloadActive && name === 'gemma3:1b',
    getProgress: (name: string) => downloadActive && name === 'gemma3:1b' ? downloadProgress : undefined,
    downloadingModels: downloadActive ? new Set(['gemma3:1b']) : new Set<string>(),
  }),
}));
mock.module('@/components/BuiltInModelManager', () => ({
  BuiltInModelManager: ({ selectedModel, onModelSelect }: { selectedModel: string; onModelSelect: (model: string) => void }) =>
    React.createElement('button', { title: 'select-built-in', onClick: () => onModelSelect('qwen3.5:4b') }, selectedModel),
}));
mock.module('@/components/ui/button', () => ({ Button: (props: React.ButtonHTMLAttributes<HTMLButtonElement>) => React.createElement('button', props) }));
mock.module('@/components/ui/input', () => ({ Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => React.createElement('input', props) }));
mock.module('@/components/ui/label', () => ({ Label: ({ children, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) => React.createElement('label', props, children) }));
mock.module('@/components/ui/select', () => ({
  Select: ({ value, onValueChange, children }: { value: string; onValueChange: (value: string) => void; children: React.ReactNode }) =>
    React.createElement('div', { role: 'provider-select', value, onValueChange }, children),
  SelectContent: ({ children }: { children: React.ReactNode }) => children,
  SelectItem: ({ value, children }: { value: string; children: React.ReactNode }) => React.createElement('button', { 'data-provider': value }, children),
  SelectTrigger: ({ children }: { children: React.ReactNode }) => children,
  SelectValue: () => null,
}));
mock.module('@/components/ui/alert', () => ({
  Alert: ({ children, ...props }: React.HTMLAttributes<HTMLDivElement>) => React.createElement('div', { role: 'alert', ...props }, children),
  AlertDescription: ({ children }: { children: React.ReactNode }) => React.createElement('p', null, children),
}));
mock.module('@/components/ui/scroll-area', () => ({ ScrollArea: ({ children }: { children: React.ReactNode }) => React.createElement('div', null, children) }));
mock.module('@/components/ui/switch', () => ({ Switch: (props: React.InputHTMLAttributes<HTMLInputElement>) => React.createElement('input', { ...props, type: 'checkbox' }) }));
mock.module('@/components/ui/popover', () => ({
  Popover: ({ children }: { children: React.ReactNode }) => React.createElement(React.Fragment, null, children),
  PopoverContent: ({ children }: { children: React.ReactNode }) => React.createElement('div', null, children),
  PopoverTrigger: ({ children }: { children: React.ReactNode }) => children,
}));
mock.module('@/components/ui/command', () => ({
  Command: ({ children }: { children: React.ReactNode }) => React.createElement('div', null, children),
  CommandEmpty: ({ children }: { children: React.ReactNode }) => React.createElement('div', null, children),
  CommandGroup: ({ children }: { children: React.ReactNode }) => React.createElement('div', null, children),
  CommandInput: (props: React.InputHTMLAttributes<HTMLInputElement>) => React.createElement('input', props),
  CommandItem: ({ value, onSelect, children }: { value: string; onSelect: (value: string) => void; children: React.ReactNode }) =>
    React.createElement('button', { 'data-model': value, onClick: () => onSelect(value) }, children),
  CommandList: ({ children }: { children: React.ReactNode }) => React.createElement('div', null, children),
}));
mock.module('@/lib/utils', () => ({
  cn: (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(' '),
  isOllamaNotInstalledError: (message: string) => message.toLowerCase().includes('ollama is not installed'),
}));
mock.module('sonner', () => ({
  toast: {
    error: (message: string, options?: Record<string, unknown>) => toasts.push({ kind: 'error', message, options }),
    success: (message: string) => toasts.push({ kind: 'success', message }),
    info: (message: string, options?: Record<string, unknown>) => toasts.push({ kind: 'info', message, options }),
  },
}));

const { ModelSettingsModal } = await import('../../src/components/ModelSettingsModal');

function text(node: ReactTestInstance): string {
  return node.children.map(child => typeof child === 'string' ? child : text(child)).join('');
}

async function mount(initial: ModelConfig, skipInitialFetch = true, layout: 'inline' | 'dialog' = 'inline') {
  const saved: ModelConfig[] = [];
  let renderer!: ReactTestRenderer;
  function Harness() {
    const [modelConfig, setModelConfig] = useState(initial);
    return <ModelSettingsModal
      modelConfig={modelConfig}
      setModelConfig={setModelConfig}
      onSave={config => saved.push(config)}
      skipInitialFetch={skipInitialFetch}
      layout={layout}
    />;
  }
  await act(async () => {
    renderer = create(<Harness />);
    await Promise.resolve();
  });
  await act(async () => { await Promise.resolve(); });
  return { renderer, saved };
}

function changeInput(renderer: ReactTestRenderer, id: string, value: string) {
  const input = renderer.root.findByProps({ id });
  act(() => input.props.onChange({ target: { value } }));
}

function changeInputBy(renderer: ReactTestRenderer, predicate: (input: ReactTestInstance) => boolean, value: string) {
  const input = renderer.root.findAllByType('input').find(predicate);
  if (!input) throw new Error('Missing input');
  act(() => input.props.onChange({ target: { value } }));
}

function click(renderer: ReactTestRenderer, label: string) {
  const target = renderer.root.findAllByType('button').find(button => text(button).trim() === label);
  if (!target) throw new Error(`Missing button: ${label}`);
  return target.props.onClick({ stopPropagation() {} });
}

beforeEach(() => {
  calls.length = 0;
  failures.clear();
  results.clear();
  toasts.length = 0;
  localValues.clear();
  downloadActive = false;
  downloadProgress = 0;
  console.log = () => undefined;
  console.error = () => undefined;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => localValues.get(key) ?? null,
      setItem: (key: string, value: string) => localValues.set(key, value),
    },
  });
});

afterEach(() => {
  if (originalLocalStorage) Object.defineProperty(globalThis, 'localStorage', originalLocalStorage);
  else Reflect.deleteProperty(globalThis, 'localStorage');
  console.log = originalConsole.log;
  console.error = originalConsole.error;
});

describe('ModelSettingsModal provider configuration', () => {
  it('loads the saved model config and API key, fetches provider models, restores selections, and saves', async () => {
    results.set('api_get_model_config', { provider: 'openai', model: 'unknown-model', whisperModel: 'base' });
    localValues.set('providerModelMap', JSON.stringify({ openai: 'gpt-4o-mini' }));
    const state = await mount({ provider: 'ollama', model: '', whisperModel: 'base' }, false);
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(calls.map(call => call.command)).toContain('api_get_model_config');
    expect(calls.map(call => call.command)).toContain('api_get_api_key');
    expect(calls.map(call => call.command)).toContain('get_openai_models');
    expect(state.renderer.root.findByProps({ role: 'provider-select' }).props.value).toBe('openai');

    const modelOption = state.renderer.root.findByProps({ 'data-model': 'gpt-4o-mini' });
    act(() => modelOption.props.onClick());
    await act(async () => click(state.renderer, 'Save'));
    expect(state.saved[0]).toMatchObject({ provider: 'openai', model: 'gpt-4o-mini', apiKey: 'saved-provider-key' });
    expect(JSON.parse(localValues.get('providerModelMap') || '{}')).toMatchObject({ openai: 'gpt-4o-mini' });
    act(() => state.renderer.unmount());
  });

  it('validates custom endpoints and saves advanced model parameters after a successful connection test', async () => {
    const state = await mount({ provider: 'custom-openai', model: '', whisperModel: 'base' });
    expect(state.renderer.root.findAllByType('button').find(button => text(button) === 'Save')?.props.disabled).toBe(true);
    changeInput(state.renderer, 'custom-endpoint', 'https://ai.example.test/v1');
    changeInput(state.renderer, 'custom-model', '  custom-chat  ');
    changeInput(state.renderer, 'custom-api-key', ' private-key ');
    const advanced = state.renderer.root.findAllByType('div').find(node => typeof node.props.onClick === 'function' && text(node) === 'Advanced Options')!;
    act(() => advanced.props.onClick());
    changeInput(state.renderer, 'custom-max-tokens', '2048');
    changeInput(state.renderer, 'custom-temperature', '0.3');
    changeInput(state.renderer, 'custom-top-p', '0.8');

    await act(async () => click(state.renderer, 'Test Connection'));
    expect(calls.find(call => call.command === 'api_test_custom_openai_connection')?.args).toEqual({
      endpoint: 'https://ai.example.test/v1', apiKey: 'private-key', model: 'custom-chat',
    });
    expect(toasts).toContainEqual({ kind: 'success', message: 'Connection verified' });
    await act(async () => click(state.renderer, 'Save'));
    expect(calls.find(call => call.command === 'api_save_custom_openai_config')?.args).toMatchObject({
      endpoint: 'https://ai.example.test/v1', apiKey: 'private-key', model: 'custom-chat',
      maxTokens: 2048, temperature: 0.3, topP: 0.8,
    });
    expect(state.saved[0]).toMatchObject({
      provider: 'custom-openai', model: 'custom-chat', customOpenAIEndpoint: 'https://ai.example.test/v1',
      customOpenAIApiKey: 'private-key', maxTokens: 2048, temperature: 0.3, topP: 0.8,
    });
    act(() => state.renderer.unmount());
  });

  it('handles custom connection and persistence failures and restores server settings on provider changes', async () => {
    const state = await mount({ provider: 'custom-openai', model: '', whisperModel: 'base' });
    changeInput(state.renderer, 'custom-endpoint', 'http://localhost:8000/v1');
    changeInput(state.renderer, 'custom-model', 'local-model');
    failures.set('api_test_custom_openai_connection', new Error('endpoint refused connection'));
    await act(async () => click(state.renderer, 'Test Connection'));
    expect(toasts).toContainEqual({ kind: 'error', message: 'endpoint refused connection' });

    failures.set('api_save_custom_openai_config', new Error('secure store unavailable'));
    await act(async () => click(state.renderer, 'Save'));
    expect(toasts).toContainEqual({ kind: 'error', message: 'Failed to save custom OpenAI configuration', options: undefined });
    expect(state.saved).toHaveLength(0);

    failures.clear();
    act(() => state.renderer.root.findByProps({ role: 'provider-select' }).props.onValueChange('openrouter'));
    await act(async () => { await Promise.resolve(); });
    expect(calls.map(call => call.command)).toContain('get_openrouter_models');
    const routerOption = state.renderer.root.findByProps({ 'data-model': 'openai/gpt-4o' });
    act(() => routerOption.props.onClick());
    await act(async () => click(state.renderer, 'Save'));
    expect(state.saved.at(-1)).toMatchObject({ provider: 'openrouter', model: 'openai/gpt-4o' });
    act(() => state.renderer.unmount());
  });

  it('fetches and filters Ollama models, validates endpoint changes, and handles unavailable installations', async () => {
    const state = await mount({ provider: 'ollama', model: 'qwen3:latest', whisperModel: 'base' }, true, 'dialog');
    expect(calls.map(call => call.command)).toContain('get_ollama_models');
    expect(text(state.renderer.root)).toContain('qwen3:latest');
    const search = state.renderer.root.findAllByType('input').filter(input => input.props.placeholder === 'Search models...').at(-1)!;
    act(() => search.props.onChange({ target: { value: 'missing' } }));
    expect(text(state.renderer.root)).toContain('No models found matching "missing"');
    act(() => search.props.onChange({ target: { value: '' } }));

    const endpointSection = state.renderer.root.findAllByType('div').find(node => typeof node.props.onClick === 'function' && text(node) === 'Custom Endpoint (optional)')!;
    act(() => endpointSection.props.onClick());
    changeInputBy(state.renderer, input => input.props.type === 'url', 'ftp://bad-endpoint');
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 510)); });
    expect(text(state.renderer.root)).toContain('Endpoint changed.');
    const before = calls.filter(call => call.command === 'get_ollama_models').length;
    await act(async () => click(state.renderer, 'Fetch Models'));
    expect(calls.filter(call => call.command === 'get_ollama_models')).toHaveLength(before);
    expect(toasts.some(item => item.kind === 'error' && item.message.includes('Invalid Ollama endpoint'))).toBe(true);

    changeInputBy(state.renderer, input => input.props.type === 'url', 'https://ollama.example.test');
    await act(async () => click(state.renderer, 'Fetch Models'));
    expect(state.renderer.root.findAllByType('input').some(input => input.props.type === 'url' && input.props.value === 'https://ollama.example.test')).toBe(true);
    act(() => state.renderer.unmount());

    failures.set('get_ollama_models', new Error('Ollama is not installed'));
    const missing = await mount({ provider: 'ollama', model: 'qwen3:latest', whisperModel: 'base' });
    expect(text(missing.renderer.root)).toContain('Ollama is not installed or not running');
    await act(async () => click(missing.renderer, 'Download Ollama'));
    expect(calls.map(call => call.command)).toContain('open_external_url');
    act(() => missing.renderer.unmount());
  });

  it('loads built-in models on demand, selects an available model, and surfaces loader failure', async () => {
    results.set('builtin_ai_list_models', [{ name: 'qwen3.5:4b', status: { type: 'available' } }]);
    const state = await mount({ provider: 'openai', model: 'gpt-4o', whisperModel: 'base' });
    await act(async () => state.renderer.root.findByProps({ role: 'provider-select' }).props.onValueChange('builtin-ai'));
    await act(async () => { await Promise.resolve(); });
    expect(calls.map(call => call.command)).toContain('builtin_ai_list_models');
    act(() => state.renderer.root.findByProps({ title: 'select-built-in' }).props.onClick());
    await act(async () => click(state.renderer, 'Save'));
    expect(state.saved.at(-1)).toMatchObject({ provider: 'builtin-ai', model: 'qwen3.5:4b' });
    act(() => state.renderer.unmount());

    failures.set('builtin_ai_list_models', new Error('local model service unavailable'));
    const unavailable = await mount({ provider: 'openai', model: 'gpt-4o', whisperModel: 'base' });
    await act(async () => unavailable.renderer.root.findByProps({ role: 'provider-select' }).props.onValueChange('builtin-ai'));
    await act(async () => { await Promise.resolve(); });
    expect(toasts).toContainEqual({ kind: 'error', message: 'Failed to load Built-in AI models', options: undefined });
    act(() => unavailable.renderer.unmount());
  });

  it('falls back to configured model choices when cloud model discovery fails', async () => {
    failures.set('get_openai_models', new Error('provider model catalog unavailable'));
    const state = await mount({ provider: 'openai', model: 'gpt-4o', apiKey: 'test-provider-key', whisperModel: 'base' });
    await act(async () => { await Promise.resolve(); });
    expect(calls.map(call => call.command)).toContain('get_openai_models');
    expect(text(state.renderer.root)).toContain('gpt-4o');
    act(() => state.renderer.unmount());
  });

  it('shows, unlocks, edits, and re-locks a saved provider API key', async () => {
    const state = await mount({ provider: 'openai', model: 'gpt-4o', apiKey: 'saved-key', whisperModel: 'base' });
    const keyInput = () => state.renderer.root.findAllByType('input').find(input => input.props.placeholder === 'Enter your API key')!;
    expect(keyInput().props.type).toBe('password');
    expect(keyInput().props.disabled).toBe(true);

    const overlay = state.renderer.root.findAllByType('div').find(node => node.props.className?.includes('cursor-not-allowed'))!;
    act(() => overlay.props.onClick());
    const unlock = state.renderer.root.findByProps({ title: 'Unlock to edit' });
    expect(unlock.props.className).toContain('animate-vibrate');

    act(() => unlock.props.onClick());
    expect(keyInput().props.disabled).toBe(false);
    changeInputBy(state.renderer, input => input.props.placeholder === 'Enter your API key', 'replacement-key');
    const visibility = state.renderer.root.findAllByType('button').find(button => button.props.size === 'icon' && !button.props.title)!;
    act(() => visibility.props.onClick());
    expect(keyInput().props.type).toBe('text');
    act(() => visibility.props.onClick());
    expect(keyInput().props.type).toBe('password');

    await act(async () => click(state.renderer, 'Save'));
    expect(state.saved[0]?.apiKey).toBe('replacement-key');
    expect(state.renderer.root.findByProps({ title: 'Lock to prevent editing' })).toBeTruthy();
    act(() => state.renderer.unmount());
  });

  it('loads cloud provider models with keys and keeps fallback choices when a catalog fails', async () => {
    const state = await mount({ provider: 'claude', model: '', apiKey: 'claude-test-key', whisperModel: 'base' });
    await act(async () => { await Promise.resolve(); });
    expect(calls.find(call => call.command === 'get_anthropic_models')?.args).toEqual({ apiKey: 'claude-test-key' });
    expect(state.renderer.root.findByProps({ 'data-model': 'claude-sonnet-4-5' })).toBeTruthy();

    act(() => state.renderer.root.findByProps({ role: 'provider-select' }).props.onValueChange('groq'));
    await act(async () => { await Promise.resolve(); });
    expect(calls.find(call => call.command === 'get_groq_models')?.args).toEqual({ apiKey: 'claude-test-key' });
    expect(state.renderer.root.findByProps({ 'data-model': 'llama-3.3-70b-versatile' })).toBeTruthy();
    act(() => state.renderer.root.findByProps({ role: 'provider-select' }).props.onValueChange('openai'));
    await act(async () => { await Promise.resolve(); });
    expect(state.renderer.root.findByProps({ 'data-model': 'gpt-4o' })).toBeTruthy();
    act(() => state.renderer.unmount());

    failures.set('get_anthropic_models', new Error('Anthropic catalog unavailable'));
    const fallback = await mount({ provider: 'claude', model: 'claude-sonnet-4-5-20250929', apiKey: 'claude-test-key', whisperModel: 'base' });
    await act(async () => { await Promise.resolve(); });
    expect(text(fallback.renderer.root)).toContain('claude-sonnet-4-5-20250929');
    act(() => fallback.renderer.unmount());
  });

  it('downloads a recommended Ollama model, reports duplicate downloads, and renders in-progress model state', async () => {
    results.set('get_ollama_models', []);
    const state = await mount({ provider: 'ollama', model: '', whisperModel: 'base' });
    await act(async () => click(state.renderer, 'Download gemma3:1b (Recommended, ~800MB)'));
    expect(calls.find(call => call.command === 'pull_ollama_model')?.args).toEqual({ modelName: 'gemma3:1b', endpoint: null });
    expect(calls.filter(call => call.command === 'get_ollama_models')).toHaveLength(2);
    expect(state.saved).toHaveLength(0);
    act(() => state.renderer.unmount());

    downloadActive = true;
    downloadProgress = 42.4;
    results.set('get_ollama_models', [{ id: 'gemma', name: 'gemma3:1b', size: '800 MB', modified: 'today' }]);
    const downloading = await mount({ provider: 'ollama', model: 'qwen3:latest', whisperModel: 'base' });
    expect(text(downloading.renderer.root)).toContain('Downloading...');
    expect(text(downloading.renderer.root)).toContain('42%');
    const modelRow = downloading.renderer.root.findAllByType('div').find(node =>
      node.props.className?.includes('bg-card') && text(node).includes('gemma3:1b')
    )!;
    act(() => modelRow.props.onClick());
    expect(text(downloading.renderer.root)).toContain('qwen3:latest');
    act(() => downloading.renderer.unmount());
  });

  it('shows Ollama installation guidance when the recommended model cannot be downloaded', async () => {
    results.set('get_ollama_models', []);
    failures.set('pull_ollama_model', new Error('Ollama is not installed'));
    const state = await mount({ provider: 'ollama', model: '', whisperModel: 'base' });
    await act(async () => click(state.renderer, 'Download gemma3:1b (Recommended, ~800MB)'));
    expect(toasts.some(item => item.kind === 'error' && item.message === 'Ollama is not installed')).toBe(true);
    expect(text(state.renderer.root)).toContain('Ollama is not installed or not running');
    await act(async () => click(state.renderer, 'Download Ollama'));
    expect(calls.some(call => call.command === 'open_external_url')).toBe(true);
    act(() => state.renderer.unmount());
  });

  it('loads persisted custom OpenAI configuration and preserves the current screen on fetch errors', async () => {
    results.set('api_get_model_config', { provider: 'custom-openai', model: '', whisperModel: 'base' });
    results.set('api_get_custom_openai_config', {
      endpoint: 'http://127.0.0.1:8000/v1', model: 'local-chat', apiKey: 'local-secret',
      maxTokens: 1024, temperature: 0.2, topP: 0.7,
    });
    const state = await mount({ provider: 'ollama', model: '', whisperModel: 'base' }, false);
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(state.renderer.root.findByProps({ id: 'custom-endpoint' }).props.value).toBe('http://127.0.0.1:8000/v1');
    expect(state.renderer.root.findByProps({ id: 'custom-model' }).props.value).toBe('local-chat');
    await act(async () => click(state.renderer, 'Save'));
    expect(state.saved[0]).toMatchObject({ customOpenAIModel: 'local-chat', maxTokens: 1024, temperature: 0.2, topP: 0.7 });
    act(() => state.renderer.unmount());

    failures.set('api_get_model_config', new Error('Model config store unavailable'));
    failures.set('api_get_auto_generate_setting', new Error('Settings store unavailable'));
    const fallback = await mount({ provider: 'openai', model: 'gpt-4o', whisperModel: 'base' }, false);
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    expect(text(fallback.renderer.root)).toContain('Model Settings');
    act(() => fallback.renderer.unmount());
  });
});
