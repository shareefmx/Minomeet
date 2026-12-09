// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

type DraftResult = {
  subject: string;
  body: string;
  modelUsed?: string;
  needsSummary?: boolean;
  usedFallback?: boolean;
  warning?: string;
  aiError?: unknown;
};
type MeetingContextValue = {
  modals: { email: boolean };
  closeModal: (name: string) => void;
  activeMeeting: null | { id: string; summary?: { templateId?: string; template?: string; language?: string } };
  showToast: (...args: string[]) => void;
  settings: Record<string, string>;
  navigateToAIModelSettings: () => void;
  generateMom: (...args: unknown[]) => Promise<void>;
};

const apiCalls: unknown[][] = [];
const copyCalls: string[] = [];
const toasts: string[][] = [];
const notifyCalls: Array<{ feature: string; code: string; message: string; onRetry?: () => void }> = [];
const closeCalls: string[] = [];
const navigateCalls: string[] = [];
const summaryCalls: unknown[][] = [];
const invokeCalls: Array<{ command: string; args?: Record<string, unknown> }> = [];
const localValues = new Map<string, string>();
let draftHandler: (...args: unknown[]) => Promise<DraftResult> = async (_id, tone) => ({
  subject: `${String(tone)} subject`,
  body: 'A concise next steps email body.',
  modelUsed: 'gpt-test',
});
let clipboardFailure: Error | null = null;
let invokeFailure: Error | null = null;
let modelUsable = true;
let popupAllowed = true;
let mailtoClickCount = 0;
let contextValue: MeetingContextValue;
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
const originalConsole = { error: console.error, warn: console.warn };

const api = {
  async generateFollowUpEmail(...args: unknown[]): Promise<DraftResult> {
    apiCalls.push(args);
    return draftHandler(...args);
  },
};
const exportService = {
  async copyToClipboard(value: string): Promise<void> {
    copyCalls.push(value);
    if (clipboardFailure) throw clipboardFailure;
  },
};
const invoke = async (command: string, args?: Record<string, unknown>) => {
  invokeCalls.push({ command, args });
  if (invokeFailure) throw invokeFailure;
};
const originalCore = { ...(await import('@tauri-apps/api/core')) };

mock.module('../../src/context/MeetingContext', () => ({ useMeeting: () => contextValue }));
mock.module('../../src/services/api', () => ({ api }));
mock.module('../../src/services/export', () => ({ exportService }));
mock.module('../../src/utils/aiModelConfig', () => ({
  getEffectiveModelForAgent: () => modelUsable
    ? { isUsable: true, status: 'connected', providerName: 'OpenAI', modelId: 'gpt-test' }
    : { isUsable: false, status: 'loading', providerName: 'OpenAI', modelId: '', error: 'Model is still loading' },
}));
mock.module('../../src/utils/aiErrorNotifier', () => ({
  notifyAiError: (data: { feature: string; code: string; message: string; onRetry?: () => void }) => notifyCalls.push(data),
  parseAiError: (error: unknown) => ({ code: 'provider_error', message: error instanceof Error ? error.message : String(error) }),
}));
mock.module('@tauri-apps/api/core', () => ({ ...originalCore, invoke }));

const { FollowUpEmailModal } = await import('../../src/components/modals/FollowUpEmailModal');

function text(node: ReactTestInstance): string {
  return node.children.map(child => typeof child === 'string' ? child : text(child)).join('');
}

function button(renderer: ReactTestRenderer, predicate: (node: ReactTestInstance) => boolean) {
  const match = renderer.root.findAllByType('button').find(predicate);
  if (!match) throw new Error('Expected button was not rendered');
  return match;
}

async function mount() {
  let renderer!: ReactTestRenderer;
  await act(async () => {
    renderer = create(<FollowUpEmailModal />);
    await Promise.resolve();
  });
  await act(async () => { await Promise.resolve(); });
  return renderer;
}

async function waitForCooldown() {
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 1550)); });
}

function installBrowser(tauri = false) {
  const windowValue: Record<string, unknown> = {
    open: () => popupAllowed ? {} : null,
    location: { href: '' },
  };
  if (tauri) windowValue.__TAURI_INTERNALS__ = {};
  Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: windowValue });
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => localValues.get(key) ?? null,
      setItem: (key: string, value: string) => localValues.set(key, value),
    },
  });
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      createElement: () => ({ href: '', click: () => { mailtoClickCount += 1; } }),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    },
  });
}

beforeEach(() => {
  apiCalls.length = 0;
  copyCalls.length = 0;
  toasts.length = 0;
  notifyCalls.length = 0;
  closeCalls.length = 0;
  navigateCalls.length = 0;
  summaryCalls.length = 0;
  invokeCalls.length = 0;
  localValues.clear();
  draftHandler = async (_id, tone) => ({ subject: `${String(tone)} subject`, body: 'A concise next steps email body.', modelUsed: 'gpt-test' });
  clipboardFailure = null;
  invokeFailure = null;
  modelUsable = true;
  popupAllowed = true;
  mailtoClickCount = 0;
  contextValue = {
    modals: { email: true },
    closeModal: name => closeCalls.push(name),
    activeMeeting: { id: 'meeting-1', summary: { templateId: 'template-weekly', template: 'Weekly Sync', language: 'fr' } },
    showToast: (...args) => toasts.push(args),
    settings: { defaultTemplateId: 'template-default', defaultLanguage: 'en' },
    navigateToAIModelSettings: () => navigateCalls.push('settings'),
    generateMom: async (...args) => { summaryCalls.push(args); },
  };
  console.error = () => undefined;
  console.warn = () => undefined;
  installBrowser();
});

afterEach(() => {
  if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
  else Reflect.deleteProperty(globalThis, 'window');
  if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
  else Reflect.deleteProperty(globalThis, 'document');
  if (originalLocalStorage) Object.defineProperty(globalThis, 'localStorage', originalLocalStorage);
  else Reflect.deleteProperty(globalThis, 'localStorage');
  console.error = originalConsole.error;
  console.warn = originalConsole.warn;
});

describe('FollowUpEmailModal draft and mail delivery states', () => {
  it('renders no modal when closed and reports an unavailable AI model when opened', async () => {
    contextValue.modals.email = false;
    const hidden = await mount();
    expect(hidden.toJSON()).toBeNull();
    expect(apiCalls).toHaveLength(0);
    act(() => hidden.unmount());

    contextValue.modals.email = true;
    modelUsable = false;
    const renderer = await mount();
    expect(text(renderer.root)).toContain('AI not ready: Model is still loading');
    expect(notifyCalls[0]).toMatchObject({ feature: 'Follow-Up Email', code: 'model_not_loaded' });
    act(() => button(renderer, node => text(node).includes('Install Model')).props.onClick());
    expect(navigateCalls).toEqual(['settings']);
    act(() => renderer.unmount());
  });

  it('loads and edits a draft, changes tone, regenerates alternatives, and copies the current text', async () => {
    const renderer = await mount();
    expect(apiCalls[0]).toEqual(['meeting-1', 'professional', undefined, 0, false]);
    expect((renderer.root.findByType('input')).props.value).toBe('professional subject');
    expect(renderer.root.findByType('textarea').props.value).toBe('A concise next steps email body.');
    expect(text(renderer.root)).toContain('gpt-test');

    act(() => button(renderer, node => text(node) === 'concise').props.onClick());
    await act(async () => { await Promise.resolve(); });
    expect(apiCalls.at(-1)).toEqual(['meeting-1', 'concise', undefined, 0, false]);
    expect((renderer.root.findByType('input')).props.value).toBe('concise subject');

    act(() => button(renderer, node => node.props.title === 'Regenerate alternative draft').props.onClick());
    await act(async () => { await Promise.resolve(); });
    expect(apiCalls.at(-1)).toEqual(['meeting-1', 'concise', undefined, 1, false]);
    expect(text(renderer.root)).toContain('Alternative Version #2');

    act(() => renderer.root.findByType('input').props.onChange({ target: { value: 'Edited subject' } }));
    act(() => renderer.root.findByType('textarea').props.onChange({ target: { value: 'Edited body' } }));
    await act(async () => button(renderer, node => node.props.title === 'Copy email').props.onClick());
    expect(copyCalls).toContain('Subject: Edited subject\n\nEdited body');
    expect(toasts).toContainEqual(['Email draft copied to clipboard', '', 'success']);
    expect(renderer.root.findByProps({ title: 'Copied to clipboard' })).toBeDefined();
    act(() => renderer.unmount());
  });

  it('offers summary generation or a short excerpt when a meeting has no summary', async () => {
    draftHandler = async () => ({ subject: '', body: '', needsSummary: true });
    const renderer = await mount();
    expect(text(renderer.root)).toContain('Generate summary first for the best follow-up email');
    await act(async () => button(renderer, node => text(node).includes('Generate summary first')).props.onClick());
    expect(closeCalls).toContain('email');
    expect(summaryCalls).toEqual([['meeting-1', 'template-weekly', { language: 'fr' }]]);
    act(() => renderer.unmount());

    closeCalls.length = 0;
    draftHandler = async (_id, _tone, _undefined, _seed, allowExcerpt) => allowExcerpt
      ? { subject: 'Excerpt subject', body: 'Excerpt body' }
      : { subject: '', body: '', needsSummary: true };
    const excerpt = await mount();
    await act(async () => button(excerpt, node => text(node).includes('Draft from short transcript excerpt')).props.onClick());
    await act(async () => { await Promise.resolve(); });
    expect(apiCalls.at(-1)).toEqual(['meeting-1', 'professional', undefined, 0, true]);
    expect(excerpt.root.findByType('input').props.value).toBe('Excerpt subject');
    act(() => excerpt.unmount());
  });

  it('surfaces provider fallback and thrown errors with retry and copy actions', async () => {
    draftHandler = async () => ({
      subject: 'Fallback subject', body: 'Fallback body', usedFallback: true,
      warning: 'Provider unavailable', modelUsed: 'local fallback',
    });
    const renderer = await mount();
    expect(notifyCalls[0]).toMatchObject({ feature: 'Follow-Up Email', code: 'provider_error', message: 'Provider unavailable' });
    expect(text(renderer.root)).toContain('Provider unavailable (Loaded concise fallback draft)');
    const retry = notifyCalls[0].onRetry;
    expect(retry).toBeDefined();
    await act(async () => { await retry!(); });
    expect(apiCalls).toHaveLength(2);
    await act(async () => button(renderer, node => text(node).includes('Copy Email')).props.onClick());
    expect(copyCalls.at(-1)).toContain('Fallback subject');
    act(() => renderer.unmount());

    draftHandler = async () => { throw new Error('provider timed out'); };
    const failed = await mount();
    expect(text(failed.root)).toContain('provider timed out');
    expect(notifyCalls.at(-1)).toMatchObject({ code: 'provider_error', message: 'provider timed out' });
    act(() => failed.unmount());
  });

  it('opens mailto and webmail destinations, handles blocked popups, and saves default service settings', async () => {
    const renderer = await mount();
    await act(async () => button(renderer, node => node.props.title === 'Open in mail app').props.onClick());
    expect(mailtoClickCount).toBe(1);
    expect(copyCalls.at(-1)).toContain('Subject: professional subject');
    expect(text(renderer.root)).toContain('Opened in mail app. Text also copied.');
    await waitForCooldown();

    act(() => button(renderer, node => node.props['aria-label'] === 'More mail services').props.onClick());
    const menu = renderer.root.findByProps({ role: 'menu' });
    expect(text(menu)).toContain('Gmail');
    const check = renderer.root.findAllByType('input').find(input => input.props.type === 'checkbox')!;
    act(() => check.props.onChange({ target: { checked: true } }));
    expect(localValues.get('minomeet_mail_target_as_default')).toBe('true');
    act(() => menu.props.onKeyDown({ key: 'ArrowDown', preventDefault() {} }));
    act(() => menu.props.onKeyDown({ key: 'ArrowUp', preventDefault() {} }));
    act(() => menu.props.onKeyDown({ key: 'Escape', preventDefault() {} }));
    expect(renderer.root.findAllByProps({ role: 'menu' })).toHaveLength(0);

    popupAllowed = false;
    await waitForCooldown();
    act(() => button(renderer, node => node.props['aria-label'] === 'More mail services').props.onClick());
    await act(async () => button(renderer, node => node.props.role === 'menuitem' && text(node).includes('Gmail')).props.onClick());
    expect(text(renderer.root)).toContain('Could not open Gmail. Popups may be blocked by your browser.');
    expect(text(renderer.root)).toContain('Copy Email');
    act(() => renderer.unmount());
  });

  it('uses the native Tauri launcher and reports launch failures while preserving clipboard contents', async () => {
    installBrowser(true);
    const renderer = await mount();
    await act(async () => button(renderer, node => node.props.title === 'Open in mail app').props.onClick());
    expect(invokeCalls).toHaveLength(1);
    expect(invokeCalls[0].command).toBe('open_mailto');
    await waitForCooldown();

    invokeFailure = new Error('native launcher unavailable');
    act(() => button(renderer, node => node.props['aria-label'] === 'More mail services').props.onClick());
    await act(async () => button(renderer, node => node.props.role === 'menuitem' && text(node).includes('Gmail')).props.onClick());
    expect(invokeCalls.at(-1)?.command).toBe('open_url');
    expect(text(renderer.root)).toContain('Could not open Gmail.');
    act(() => renderer.unmount());

    clipboardFailure = new Error('clipboard permission denied');
    invokeFailure = null;
    const clipboard = await mount();
    await act(async () => button(clipboard, node => node.props.title === 'Open in mail app').props.onClick());
    expect(invokeCalls.at(-1)?.command).toBe('open_mailto');
    act(() => clipboard.unmount());
  });
});
