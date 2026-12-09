// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { afterAll, afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import type { UpdateInfo } from '../../src/services/updateService';

const modulePaths = [
  '@tauri-apps/api/core', 'next/image', '../../src/components/common/AppLogo',
  '../../src/components/AnalyticsConsentSwitch', '../../src/components/UpdateDialog',
  '../../src/services/updateService', '../../src/hooks/useAppVersion', '../../src/components/ui/button', 'sonner',
];
const originals = await Promise.all(modulePaths.map(async path => [path, { ...await import(path) }] as const));
afterAll(() => { for (const [path, exports] of originals) mock.module(path, () => exports); });

let resolveCheck: ((info: UpdateInfo) => void) | undefined;
let checkBehavior: 'deferred' | 'latest' | 'failure' = 'latest';
const checkForUpdates = mock((_force: boolean) => {
  void _force;
  if (checkBehavior === 'failure') return Promise.reject(new Error('offline'));
  if (checkBehavior === 'deferred') return new Promise<UpdateInfo>(resolve => {
    resolveCheck = resolve;
  });
  return Promise.resolve({ available: false, currentVersion: '0.1.30' });
});
const invoke = mock(async () => undefined);
const toasts: Array<[string, string]> = [];
mock.module('@tauri-apps/api/core', () => ({ invoke }));
mock.module('next/image', () => ({ default: (props: React.ImgHTMLAttributes<HTMLImageElement>) => <span role="img" aria-label={props.alt ?? ''} /> }));
mock.module('../../src/components/common/AppLogo', () => ({ AppLogo: (props: React.ImgHTMLAttributes<HTMLImageElement>) => <span role="img" aria-label={props.alt ?? ''} /> }));
mock.module('../../src/components/AnalyticsConsentSwitch', () => ({ default: () => <span>Analytics controls</span> }));
mock.module('../../src/components/UpdateDialog', () => ({
  UpdateDialog: ({ open, updateInfo, onOpenChange }: { open: boolean; updateInfo: UpdateInfo | null; onOpenChange: (open: boolean) => void }) => open
    ? <section><output>{updateInfo?.version}</output><button title="close-update" onClick={() => onOpenChange(false)}>Close update</button></section>
    : null,
}));
mock.module('../../src/services/updateService', () => ({ updateService: { checkForUpdates } }));
mock.module('../../src/hooks/useAppVersion', () => ({ useAppVersion: () => ({ displayVersion: '0.1.30-test' }) }));
mock.module('../../src/components/ui/button', () => ({ Button: (props: React.ButtonHTMLAttributes<HTMLButtonElement>) => <button {...props} /> }));
mock.module('sonner', () => ({ toast: {
  success: (message: string) => toasts.push(['success', message]),
  error: (message: string) => toasts.push(['error', message]),
} }));
const { About } = await import('../../src/components/About');

let renderer: ReactTestRenderer | undefined;
function text(node: ReactTestInstance): string {
  return node.children.map(child => typeof child === 'string' ? child : text(child)).join('');
}
function button(label: string) {
  return renderer!.root.findAllByType('button').find(node => text(node) === label)!;
}

beforeEach(() => {
  checkBehavior = 'latest';
  resolveCheck = undefined;
  checkForUpdates.mockClear();
  invoke.mockClear();
  toasts.length = 0;
});
afterEach(async () => {
  if (renderer) await act(async () => renderer!.unmount());
  renderer = undefined;
});

describe('About panel update and repository actions', () => {
  it('renders product information and opens the repository link', async () => {
    await act(async () => { renderer = create(<About />); });
    expect(renderer!.root.findAllByType('h1').map(text)).toContain('Minomeet AI');
    expect(JSON.stringify(renderer!.toJSON())).toContain('0.1.30-test');
    expect(JSON.stringify(renderer!.toJSON())).toContain('100% Privacy-First');
    expect(JSON.stringify(renderer!.toJSON())).toContain('Whisper Acceleration');
    await act(async () => button('Visit Minomeet GitHub Repository').props.onClick());
    expect(invoke).toHaveBeenCalledWith('open_external_url', { url: 'https://github.com/shareefmx/Minomeet' });
  });

  it('shows and disables the update action while checking, then reports the latest version', async () => {
    await act(async () => { renderer = create(<About />); });
    checkBehavior = 'deferred';
    let request!: Promise<void>;
    act(() => { request = button('Check for Updates').props.onClick(); });
    expect(button('Checking...').props.disabled).toBe(true);
    expect(checkForUpdates).toHaveBeenCalledWith(true);
    await act(async () => {
      resolveCheck!({ available: false, currentVersion: '0.1.30' });
      await request;
    });
    expect(button('Check for Updates').props.disabled).toBe(false);
    expect(toasts).toContainEqual(['success', 'You are running the latest version of Minomeet AI']);
  });

  it('opens the update dialog with version details when a newer release exists', async () => {
    await act(async () => { renderer = create(<About />); });
    checkBehavior = 'deferred';
    let request!: Promise<void>;
    act(() => { request = button('Check for Updates').props.onClick(); });
    await act(async () => {
      resolveCheck!({ available: true, currentVersion: '0.1.30', version: '0.2.0' });
      await request;
    });
    expect(renderer!.root.findAllByType('div').map(text).some(value => value.includes('Update available: v0.2.0'))).toBe(true);
    expect(renderer!.root.findByType('section').findByType('output').children).toEqual(['0.2.0']);
    act(() => renderer!.root.findByProps({ title: 'close-update' }).props.onClick());
    expect(renderer!.root.findAllByType('section')).toHaveLength(0);
  });

  it('reports update and external-link failures and always clears the checking state', async () => {
    await act(async () => { renderer = create(<About />); });
    const originalConsoleError = console.error;
    console.error = () => undefined;
    checkBehavior = 'failure';
    await act(async () => button('Check for Updates').props.onClick());
    expect(toasts).toContainEqual(['error', 'Failed to check for updates: offline']);
    expect(button('Check for Updates').props.disabled).toBe(false);

    invoke.mockImplementation(async () => { throw new Error('shell missing'); });
    await act(async () => button('Visit Minomeet GitHub Repository').props.onClick());
    console.error = originalConsoleError;
  });
});
