// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';

const clipboard: string[] = [];
const toastCalls: Array<{ kind: string; message: string }> = [];
const localValues = new Map<string, string>();
const fetchCalls: Array<{ url: string; init?: RequestInit }> = [];
let fetchResult: Response | Error = { ok: true, status: 200 } as Response;
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
const originalFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
const originalConsoleError = console.error;

mock.module('@/components/ui/dialog', () => ({
  Dialog: ({ open, children }: { open: boolean; children: React.ReactNode }) => open ? React.createElement('div', { role: 'dialog' }, children) : null,
  DialogContent: ({ children }: { children: React.ReactNode }) => React.createElement('section', null, children),
  DialogDescription: ({ children }: { children: React.ReactNode }) => React.createElement('p', null, children),
  DialogFooter: ({ children }: { children: React.ReactNode }) => React.createElement('footer', null, children),
  DialogHeader: ({ children }: { children: React.ReactNode }) => React.createElement('header', null, children),
  DialogTitle: ({ children }: { children: React.ReactNode }) => React.createElement('h2', null, children),
}));
mock.module('@/components/ui/button', () => ({ Button: (props: React.ButtonHTMLAttributes<HTMLButtonElement>) => React.createElement('button', props) }));
mock.module('@/components/ui/input', () => ({ Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => React.createElement('input', props) }));
mock.module('@/components/ui/label', () => ({ Label: ({ children }: { children: React.ReactNode }) => React.createElement('label', null, children) }));
mock.module('@/components/ui/checkbox', () => ({
  Checkbox: ({ checked, onCheckedChange, id }: { checked: boolean; onCheckedChange: () => void; id: string }) =>
    React.createElement('input', { type: 'checkbox', checked, onChange: onCheckedChange, id }),
}));
mock.module('sonner', () => ({
  toast: {
    error: (message: string) => toastCalls.push({ kind: 'error', message }),
    success: (message: string) => toastCalls.push({ kind: 'success', message }),
  },
}));

const { ActionItemSyncModal } = await import('../../src/components/MeetingDetails/ActionItemSyncModal');

function text(node: ReactTestInstance): string {
  return node.children.map(child => typeof child === 'string' ? child : text(child)).join('');
}

async function mount(open = true, summaryText = 'Action Items\n- [x] John: Review PR\n- [ ] Deploy build (Assignee: Alex)\n- Confirm release notes') {
  let renderer!: ReactTestRenderer;
  const openChanges: boolean[] = [];
  await act(async () => {
    renderer = create(<ActionItemSyncModal
      open={open}
      onOpenChange={value => openChanges.push(value)}
      meetingId="meeting-42"
      meetingTitle="Launch Review"
      summaryText={summaryText}
    />);
    await Promise.resolve();
  });
  await act(async () => { await Promise.resolve(); });
  return { renderer, openChanges };
}

function click(renderer: ReactTestRenderer, label: string) {
  const button = renderer.root.findAllByType('button').find(candidate => text(candidate).trim() === label);
  if (!button) throw new Error(`Missing button ${label}`);
  return button.props.onClick({ stopPropagation() {} });
}

beforeEach(() => {
  clipboard.length = 0;
  toastCalls.length = 0;
  localValues.clear();
  fetchCalls.length = 0;
  fetchResult = { ok: true, status: 200 } as Response;
  console.error = () => undefined;
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {} });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {} });
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { clipboard: { writeText: async (value: string) => { clipboard.push(value); } } },
  });
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => localValues.get(key) ?? null,
      setItem: (key: string, value: string) => localValues.set(key, value),
    },
  });
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    writable: true,
    value: async (url: string, init?: RequestInit) => {
      fetchCalls.push({ url, init });
      if (fetchResult instanceof Error) throw fetchResult;
      return fetchResult;
    },
  });
});

afterEach(() => {
  if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow); else Reflect.deleteProperty(globalThis, 'window');
  if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument); else Reflect.deleteProperty(globalThis, 'document');
  if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator); else Reflect.deleteProperty(globalThis, 'navigator');
  if (originalLocalStorage) Object.defineProperty(globalThis, 'localStorage', originalLocalStorage); else Reflect.deleteProperty(globalThis, 'localStorage');
  if (originalFetch) Object.defineProperty(globalThis, 'fetch', originalFetch); else Reflect.deleteProperty(globalThis, 'fetch');
  console.error = originalConsoleError;
});

describe('ActionItemSyncModal extraction, editing, and webhook safety', () => {
  it('extracts checked tasks and assignees, allows add/toggle/delete, and copies Markdown and JSON', async () => {
    const state = await mount();
    expect(text(state.renderer.root)).toContain('Review PR');
    expect(text(state.renderer.root)).toContain('Deploy build');
    expect(text(state.renderer.root)).toContain('Unassigned');

    const checks = state.renderer.root.findAllByType('input').filter(input => input.props.type === 'checkbox');
    expect(checks.map(input => input.props.checked)).toEqual([true, false, false]);
    act(() => checks[1].props.onChange());
    expect(state.renderer.root.findAllByType('input').filter(input => input.props.type === 'checkbox')[1].props.checked).toBe(true);

    const fields = state.renderer.root.findAllByType('input').filter(input => input.props.type !== 'checkbox');
    act(() => fields[0].props.onChange({ target: { value: '  Send release notes  ' } }));
    act(() => fields[1].props.onChange({ target: { value: '  Morgan  ' } }));
    const form = state.renderer.root.findByType('form');
    act(() => form.props.onSubmit({ preventDefault() {} }));
    expect(text(state.renderer.root)).toContain('Send release notes');
    expect(text(state.renderer.root)).toContain('Morgan');

    await act(async () => click(state.renderer, 'Copy Markdown'));
    await act(async () => click(state.renderer, 'Copy JSON'));
    expect(clipboard[0]).toContain('### Action Items for Launch Review');
    expect(clipboard[0]).toContain('**Review PR** (Assignee: John, Priority: MEDIUM)');
    expect(JSON.parse(clipboard[1])).toMatchObject({ meeting_id: 'meeting-42', meeting_title: 'Launch Review', action_items: expect.any(Array) });
    expect(toastCalls.map(call => call.message)).toContain('Action items copied as Markdown task list!');
    expect(toastCalls.map(call => call.message)).toContain('Action items copied as structured JSON!');

    act(() => state.renderer.root.findAllByProps({ title: 'Delete item' })[0].props.onClick());
    expect(text(state.renderer.root)).not.toContain('Review PR');
    expect(JSON.parse(localValues.get('minomeet_actions_meeting-42') || '[]')).toHaveLength(3);
    await act(async () => click(state.renderer, 'Close'));
    expect(state.openChanges).toEqual([false]);
    act(() => state.renderer.unmount());
  });

  it('uses cached tasks, handles malformed storage, and creates a placeholder when nothing can be extracted', async () => {
    localValues.set('minomeet_action_items_webhook_url', 'https://hooks.example.test/action');
    localValues.set('minomeet_actions_meeting-42', JSON.stringify([
      { id: 'cached', text: 'Cached task', assignee: 'Pat', priority: 'low', completed: false },
    ]));
    const cached = await mount();
    expect(text(cached.renderer.root)).toContain('Cached task');
    expect(text(cached.renderer.root)).not.toContain('Review PR');
    const endpoint = cached.renderer.root.findAllByType('input').find(input => input.props.placeholder?.startsWith('https://hooks'))!;
    expect(endpoint.props.value).toBe('https://hooks.example.test/action');
    act(() => cached.renderer.unmount());

    localValues.set('minomeet_actions_meeting-42', '{broken-json');
    const malformed = await mount(true, 'No tasks in this summary.');
    expect(text(malformed.renderer.root)).toContain('Follow up on key decisions discussed in Launch Review');
    act(() => malformed.renderer.unmount());
  });

  it('rejects unsafe webhook endpoints and dispatches valid HTTP or HTTPS payloads', async () => {
    const state = await mount();
    const endpoint = state.renderer.root.findAllByType('input').find(input => input.props.placeholder?.startsWith('https://hooks'))!;
    const setEndpoint = async (value: string) => {
      act(() => endpoint.props.onChange({ target: { value } }));
      await act(async () => click(state.renderer, 'Dispatch'));
    };

    await setEndpoint('');
    expect(toastCalls.at(-1)?.message).toBe('Please enter a valid webhook endpoint URL');
    await setEndpoint('not a URL');
    expect(toastCalls.at(-1)?.message).toContain('Invalid URL format');
    await setEndpoint('file:///etc/passwd');
    expect(toastCalls.at(-1)?.message).toContain('must use HTTP or HTTPS');
    await setEndpoint('https://169.254.169.254/latest/meta-data');
    expect(toastCalls.at(-1)?.message).toContain('Cloud metadata or unspecified hosts');
    await setEndpoint('http://metadata.google.internal/');
    expect(toastCalls.at(-1)?.message).toContain('Cloud metadata or unspecified hosts');
    await setEndpoint('http://hooks.example.test/action');
    expect(toastCalls.at(-1)?.message).toContain('HTTP is only permitted for localhost');
    expect(fetchCalls).toHaveLength(0);

    await setEndpoint('http://localhost:3000/action');
    expect(fetchCalls).toHaveLength(1);
    expect(fetchCalls[0].url).toBe('http://localhost:3000/action');
    expect(fetchCalls[0].init?.method).toBe('POST');
    expect(JSON.parse(String(fetchCalls[0].init?.body))).toMatchObject({
      source: 'Minomeet AI Desktop', event: 'meeting.action_items_exported',
      meeting_id: 'meeting-42', meeting_title: 'Launch Review', total_items: 3, completed_items: 1,
    });
    expect(localValues.get('minomeet_action_items_webhook_url')).toBe('http://localhost:3000/action');
    expect(toastCalls.at(-1)?.message).toBe('Action items dispatched to webhook successfully!');

    act(() => state.renderer.unmount());
  });

  it('reports webhook HTTP and network failures without losing the task list', async () => {
    const state = await mount();
    const endpoint = state.renderer.root.findAllByType('input').find(input => input.props.placeholder?.startsWith('https://hooks'))!;
    act(() => endpoint.props.onChange({ target: { value: 'https://hooks.example.test/action' } }));
    fetchResult = { ok: false, status: 503, statusText: 'Service unavailable' } as Response;
    await act(async () => click(state.renderer, 'Dispatch'));
    expect(toastCalls.at(-1)?.message).toContain('Webhook dispatch failed: HTTP 503');
    expect(text(state.renderer.root)).toContain('Review PR');

    fetchResult = new Error('network offline');
    await act(async () => click(state.renderer, 'Dispatch'));
    expect(toastCalls.at(-1)?.message).toBe('Webhook dispatch failed: network offline');
    act(() => state.renderer.unmount());
  });
});
