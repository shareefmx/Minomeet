// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

type ConsentContext = {
  isAnalyticsOptedIn: boolean;
  setIsAnalyticsOptedIn: (enabled: boolean) => void;
};
type StoreValue = boolean | string;

const invoked: Array<{ command: string; args?: Record<string, unknown> }> = [];
const invokeFailures = new Set<string>();
const stored = new Map<string, StoreValue>();
const analyticsCalls: Array<{ method: string; args: unknown[] }> = [];
let storeFailure: Error | null = null;
let userIdFailure: Error | null = null;
let analyticsFailure: Error | null = null;
const analyticsModalType = 'analytics-data-modal' as unknown as React.ElementType;

const invoke = async (command: string, args?: Record<string, unknown>): Promise<void> => {
  invoked.push({ command, args });
  if (invokeFailures.has(command)) throw new Error(`invoke failed: ${command}`);
};

const store = {
  async set(key: string, value: StoreValue): Promise<void> {
    if (storeFailure) throw storeFailure;
    stored.set(key, value);
  },
  async save(): Promise<void> {
    if (storeFailure) throw storeFailure;
  },
};

const analytics = {
  async getPersistentUserId(): Promise<string> {
    analyticsCalls.push({ method: 'getPersistentUserId', args: [] });
    if (userIdFailure) throw userIdFailure;
    return 'user-123';
  },
  async track(...args: unknown[]): Promise<void> {
    analyticsCalls.push({ method: 'track', args });
    if (analyticsFailure) throw analyticsFailure;
  },
  async init(): Promise<void> {
    analyticsCalls.push({ method: 'init', args: [] });
  },
  async identify(...args: unknown[]): Promise<void> {
    analyticsCalls.push({ method: 'identify', args });
  },
  async startSession(...args: unknown[]): Promise<string> {
    analyticsCalls.push({ method: 'startSession', args });
    return 'session-123';
  },
  async trackAppStarted(): Promise<void> {
    analyticsCalls.push({ method: 'trackAppStarted', args: [] });
  },
  async disable(): Promise<void> {
    analyticsCalls.push({ method: 'disable', args: [] });
  },
};

const AnalyticsContext = React.createContext<ConsentContext>({
  isAnalyticsOptedIn: false,
  setIsAnalyticsOptedIn: () => undefined,
});

mock.module('@tauri-apps/api/core', () => ({ invoke }));
mock.module('@tauri-apps/plugin-store', () => ({
  load: async () => {
    if (storeFailure) throw storeFailure;
    return store;
  },
}));
mock.module('@/lib/analytics', () => ({ Analytics: analytics, default: analytics }));
mock.module('../../src/components/AnalyticsProvider', () => ({
  AnalyticsContext,
  default: ({ children }: { children: React.ReactNode }) => children,
}));
mock.module('@/components/ui/switch', () => ({
  Switch: (props: { checked: boolean; disabled?: boolean; onCheckedChange: (checked: boolean) => void }) =>
    React.createElement('switch', props),
}));
mock.module('@/components/ui/button', () => ({
  Button: (props: React.ButtonHTMLAttributes<HTMLButtonElement>) => React.createElement('button', props),
}));
mock.module('../../src/components/AnalyticsDataModal', () => ({
  default: ({ isOpen, onClose, onConfirmDisable }: {
    isOpen: boolean;
    onClose: () => void;
    onConfirmDisable: () => void;
  }) => isOpen
    ? React.createElement('analytics-data-modal', { onClose, onConfirmDisable })
    : null,
}));

const { default: AnalyticsConsentSwitch } = await import('../../src/components/AnalyticsConsentSwitch');

const originalNavigator = globalThis.navigator;
const originalConsoleError = console.error;
let renderer: ReactTestRenderer | null = null;

function mount(initialOptIn: boolean) {
  function Harness() {
    const [optedIn, setOptedIn] = useState(initialOptIn);
    return React.createElement(
      AnalyticsContext.Provider,
      { value: { isAnalyticsOptedIn: optedIn, setIsAnalyticsOptedIn: setOptedIn } },
      React.createElement(AnalyticsConsentSwitch),
    );
  }
  renderer = create(React.createElement(Harness));
}

function toggle(enabled: boolean) {
  return renderer!.root.findByType('switch').props.onCheckedChange(enabled) as Promise<void>;
}

beforeEach(() => {
  invoked.length = 0;
  invokeFailures.clear();
  stored.clear();
  analyticsCalls.length = 0;
  storeFailure = null;
  userIdFailure = null;
  analyticsFailure = null;
  console.error = () => undefined;
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { platform: 'test-platform', clipboard: { writeText: async () => undefined } },
  });
});

afterEach(async () => {
  if (renderer) await act(async () => renderer!.unmount());
  renderer = null;
  console.error = originalConsoleError;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: originalNavigator });
});

describe('analytics consent controls', () => {
  it('loads the opted-in user ID, copies it, and opens the privacy policy', async () => {
    await act(async () => mount(true));
    expect(renderer!.root.findByType('code').children).toContain('user-123');

    const copied: string[] = [];
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { platform: 'test-platform', clipboard: { writeText: async (value: string) => { copied.push(value); } } },
    });
    const copyButton = renderer!.root.findAllByType('button').find(button => button.props.title === 'Copy User ID');
    expect(copyButton).toBeDefined();
    await act(async () => copyButton!.props.onClick());
    expect(copied).toEqual(['user-123']);
    expect(analyticsCalls).toContainEqual({ method: 'track', args: ['user_id_copied', { user_id: 'user-123' }] });
    expect(renderer!.root.findAllByType('span').some(span => span.children.includes('Copied!'))).toBe(true);

    const privacyButton = renderer!.root.findAllByType('button').find(button => button.children.includes('View Privacy Policy'));
    await act(async () => privacyButton!.props.onClick());
    expect(invoked).toContainEqual({
      command: 'open_external_url',
      args: { url: 'https://github.com/shareefmx/Minomeet/blob/main/docs/PRIVACY_POLICY.md' },
    });
  });

  it('confirms or cancels the two-step opt-out without disabling on the first click', async () => {
    await act(async () => mount(true));
    await act(async () => toggle(false));
    expect(renderer!.root.findByType('switch').props.checked).toBe(true);
    expect(renderer!.root.findByType(analyticsModalType)).toBeDefined();
    expect(invoked).toContainEqual({ command: 'track_analytics_transparency_viewed', args: undefined });

    await act(async () => renderer!.root.findByType(analyticsModalType).props.onClose());
    expect(renderer!.root.findAllByType(analyticsModalType)).toHaveLength(0);
    expect(analyticsCalls.some(call => call.method === 'disable')).toBe(false);

    await act(async () => toggle(false));
    await act(async () => renderer!.root.findByType(analyticsModalType).props.onConfirmDisable());
    expect(renderer!.root.findByType('switch').props.checked).toBe(false);
    expect(stored.get('analyticsOptedIn')).toBe(false);
    expect(stored.get('analyticsDefaultOffMigrationV1')).toBe(true);
    expect(invoked).toContainEqual({ command: 'track_analytics_disabled', args: undefined });
    expect(analyticsCalls.some(call => call.method === 'disable')).toBe(true);
  });

  it('enables analytics, initializes the user session, and recovers from failed enables', async () => {
    await act(async () => mount(false));
    await act(async () => toggle(true));
    expect(renderer!.root.findByType('switch').props.checked).toBe(true);
    expect(renderer!.root.findByType('code').children).toContain('user-123');
    expect(stored.get('analyticsOptedIn')).toBe(true);
    expect(stored.get('analyticsDefaultOffMigrationV1')).toBe(true);
    expect(analyticsCalls.map(call => call.method)).toEqual(expect.arrayContaining([
      'getPersistentUserId', 'init', 'identify', 'startSession', 'trackAppStarted',
    ]));
    expect(invoked).toContainEqual({ command: 'track_analytics_enabled', args: undefined });

    storeFailure = new Error('store unavailable');
    await act(async () => toggle(false));
    await act(async () => renderer!.root.findByType(analyticsModalType).props.onConfirmDisable());
    expect(renderer!.root.findByType('switch').props.checked).toBe(true);
  });

  it('keeps UI resilient when user ID loading, clipboard, and analytics tracking fail', async () => {
    userIdFailure = new Error('storage denied');
    await act(async () => mount(true));
    expect(renderer!.root.findAllByType('code')).toHaveLength(0);

    await act(async () => toggle(false));
    await act(async () => renderer!.root.findByType(analyticsModalType).props.onClose());

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { platform: 'test-platform', clipboard: { writeText: async () => { throw new Error('clipboard denied'); } } },
    });
    userIdFailure = null;
    await act(async () => renderer!.update(React.createElement(AnalyticsContext.Provider, {
      value: { isAnalyticsOptedIn: true, setIsAnalyticsOptedIn: () => undefined },
    }, React.createElement(AnalyticsConsentSwitch))));
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { platform: 'test-platform', clipboard: { writeText: async () => undefined } },
    });
    await act(async () => {
      const copyButton = renderer!.root.findAllByType('button').find(button => button.props.title === 'Copy User ID');
      await copyButton!.props.onClick();
    });
    expect(renderer!.root.findByType('code').children).toContain('user-123');
    analyticsFailure = new Error('analytics disabled');
    await act(async () => {
      const copyButton = renderer!.root.findAllByType('button').find(button => button.props.title === 'Copy User ID');
      await copyButton!.props.onClick();
    });
    expect(renderer!.root.findByType('code').children).toContain('user-123');
  });
});
