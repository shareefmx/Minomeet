// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React, { createContext, useContext } from 'react';
import { afterAll, afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

const originalTabs = await import('../../src/components/ui/tabs');
type TabsContextValue = { value: string; onValueChange: (value: string) => void };
const TabsContext = createContext<TabsContextValue>({ value: '', onValueChange: () => undefined });
mock.module('@/components/ui/tabs', () => ({
  Tabs: ({ value, onValueChange, children, ...props }: React.HTMLAttributes<HTMLDivElement> & TabsContextValue) => <TabsContext.Provider value={{ value, onValueChange }}><div {...props}>{children}</div></TabsContext.Provider>,
  TabsList: (props: React.HTMLAttributes<HTMLDivElement>) => <div {...props} />,
  TabsTrigger: ({ value, children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { value: string }) => {
    const context = useContext(TabsContext);
    return <button {...props} aria-pressed={context.value === value} onClick={() => context.onValueChange(value)}>{children}</button>;
  },
  TabsContent: ({ value, children, ...props }: React.HTMLAttributes<HTMLDivElement> & { value: string }) => {
    const context = useContext(TabsContext);
    return <div {...props} data-active={context.value === value}>{children}</div>;
  },
}));
const { MeetingDetailsSplitView } = await import('../../src/components/MeetingDetails/MeetingDetailsSplitView');

const storageValues = new Map<string, string>();
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
const listeners = new Set<(event: MediaQueryListEvent) => void>();
let desktop = true;
let storageThrows = false;
let renderer: ReactTestRenderer | undefined;
let pointerCapture = 0;

function installBrowser() {
  const storage: Storage = {
    get length() { return storageValues.size; },
    clear() { storageValues.clear(); },
    getItem(key) { if (storageThrows) throw new Error('storage denied'); return storageValues.get(key) ?? null; },
    key(index) { return [...storageValues.keys()][index] ?? null; },
    removeItem(key) { storageValues.delete(key); },
    setItem(key, value) { if (storageThrows) throw new Error('storage denied'); storageValues.set(key, String(value)); },
  };
  const browserWindow = {
    matchMedia: () => ({
      get matches() { return desktop; },
      media: '(min-width: 768px)',
      onchange: null,
      addEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => listeners.add(listener),
      removeEventListener: (_type: string, listener: (event: MediaQueryListEvent) => void) => listeners.delete(listener),
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => true,
    }),
  };
  Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: browserWindow });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: storage });
}

function render(activeTab: 'transcript' | 'summary' = 'transcript') {
  renderer = create(<MeetingDetailsSplitView
    transcript={<p>Transcript content</p>}
    summary={<p>Summary content</p>}
    activeTab={activeTab}
    onTabChange={() => undefined}
  />, {
    createNodeMock: (element) => element.type === 'div' && String(element.props.className).includes('md:flex-row')
      ? { getBoundingClientRect: () => ({ left: 100, width: 1000 }), setPointerCapture: () => { pointerCapture += 1; } }
      : {},
  });
}

beforeEach(() => {
  storageValues.clear();
  listeners.clear();
  desktop = true;
  storageThrows = false;
  pointerCapture = 0;
  installBrowser();
});
afterEach(async () => {
  if (renderer) await act(async () => renderer!.unmount());
  renderer = undefined;
  if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
  else Reflect.deleteProperty(globalThis, 'window');
  if (originalLocalStorage) Object.defineProperty(globalThis, 'localStorage', originalLocalStorage);
  else Reflect.deleteProperty(globalThis, 'localStorage');
});
afterAll(() => mock.module('@/components/ui/tabs', () => originalTabs));

describe('MeetingDetailsSplitView layout and persistence', () => {
  it('loads a valid saved split ratio and exposes desktop regions', async () => {
    storageValues.set('minomeet.meetingDetails.transcriptPaneRatio', '0.42');
    render();
    await act(async () => undefined);
    const separator = renderer!.root.findByProps({ role: 'separator' });
    expect(separator.props['aria-valuenow']).toBe(42);
    expect(renderer!.root.findByProps({ 'aria-label': 'Transcript' }).props.tabIndex).toBe(-1);
    expect(renderer!.root.findByProps({ 'aria-label': 'Summary' }).props.tabIndex).toBe(-1);
    expect(renderer!.root.findAllByType('button').map(button => button.props.children?.[1])).toEqual(['Transcript', 'Summary']);
  });

  it('uses the default ratio for invalid or inaccessible storage and clamps keyboard changes', async () => {
    storageThrows = true;
    render();
    await act(async () => undefined);
    expect(renderer!.root.findByProps({ role: 'separator' }).props['aria-valuenow']).toBe(30);
    await act(async () => renderer!.unmount());
    renderer = undefined;
    storageThrows = false;
    storageValues.set('minomeet.meetingDetails.transcriptPaneRatio', '0.9');
    render();
    await act(async () => undefined);
    const separator = renderer!.root.findByProps({ role: 'separator' });
    expect(separator.props['aria-valuenow']).toBe(30);
    act(() => separator.props.onKeyDown({ key: 'ArrowLeft', preventDefault: () => undefined }));
    expect(renderer!.root.findByProps({ role: 'separator' }).props['aria-valuenow']).toBe(30);
    act(() => renderer!.root.findByProps({ role: 'separator' }).props.onKeyDown({ key: 'ArrowRight', preventDefault: () => undefined }));
    expect(renderer!.root.findByProps({ role: 'separator' }).props['aria-valuenow']).toBe(35);
    expect(storageValues.get('minomeet.meetingDetails.transcriptPaneRatio')).toBe('0.35');
    act(() => renderer!.root.findByProps({ role: 'separator' }).props.onKeyDown({ key: 'End', preventDefault: () => undefined }));
    expect(renderer!.root.findByProps({ role: 'separator' }).props['aria-valuenow']).toBe(50);
    expect(storageValues.get('minomeet.meetingDetails.transcriptPaneRatio')).toBe('0.5');
    act(() => renderer!.root.findByProps({ role: 'separator' }).props.onKeyDown({ key: 'Home', preventDefault: () => undefined }));
    expect(renderer!.root.findByProps({ role: 'separator' }).props['aria-valuenow']).toBe(30);
    expect(storageValues.get('minomeet.meetingDetails.transcriptPaneRatio')).toBe('0.3');
    act(() => renderer!.root.findByProps({ role: 'separator' }).props.onKeyDown({ key: 'Enter', preventDefault: () => undefined }));
    storageThrows = true;
    act(() => renderer!.root.findByProps({ role: 'separator' }).props.onKeyDown({ key: 'ArrowRight', preventDefault: () => undefined }));
    expect(renderer!.root.findByProps({ role: 'separator' }).props['aria-valuenow']).toBe(35);
  });

  it('resizes by pointer, persists on release, and updates responsive region semantics', async () => {
    render('summary');
    await act(async () => undefined);
    const container = renderer!.root.findAllByType('div').find(node => String(node.props.className).includes('md:flex-row'))!;
    const separator = renderer!.root.findByProps({ role: 'separator' });
    act(() => container.props.onPointerMove({ clientX: 700 }));
    expect(renderer!.root.findByProps({ role: 'separator' }).props['aria-valuenow']).toBe(30);
    act(() => separator.props.onPointerDown({ preventDefault: () => undefined, pointerId: 2, currentTarget: { setPointerCapture: () => { pointerCapture += 1; } } }));
    expect(pointerCapture).toBe(1);
    act(() => container.props.onPointerMove({ clientX: 700 }));
    expect(renderer!.root.findByProps({ role: 'separator' }).props['aria-valuenow']).toBe(50);
    act(() => container.props.onPointerUp());
    expect(renderer!.root.findByProps({ role: 'separator' }).props['aria-valuenow']).toBe(50);
    expect(storageValues.get('minomeet.meetingDetails.transcriptPaneRatio')).toBe('0.5');
    act(() => container.props.onPointerCancel());

    desktop = false;
    act(() => { for (const listener of listeners) listener({ matches: false } as MediaQueryListEvent); });
    expect(renderer!.root.findAllByProps({ role: 'region' })).toHaveLength(0);
    expect(renderer!.root.findAllByType('button').some(button => button.props['aria-pressed'] === true)).toBe(true);
  });
});
