// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { afterAll, afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

const originalReactDom = { ...await import('react-dom') };
mock.module('react-dom', () => ({ ...originalReactDom, createPortal: (children: React.ReactNode) => children }));
const { ModePortalDropdown } = await import('../../src/components/interpreter/ModePortalDropdown');

type Listener = (event: any) => void;
function eventSurface() {
  const listeners = new Map<string, Set<Listener>>();
  return {
    listeners,
    addEventListener(name: string, callback: Listener) {
      if (!listeners.has(name)) listeners.set(name, new Set());
      listeners.get(name)!.add(callback);
    },
    removeEventListener(name: string, callback: Listener) { listeners.get(name)?.delete(callback); },
    dispatch(name: string, event: unknown) { for (const callback of [...(listeners.get(name) || [])]) callback(event); },
  };
}

const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
let documentEvents: ReturnType<typeof eventSurface>;
let windowEvents: ReturnType<typeof eventSurface>;
let rect = { top: 180, left: 40, bottom: 220, width: 240 };
let focused = false;
let renderer: ReactTestRenderer | undefined;
const changed = mock((_value: string) => {});

beforeEach(() => {
  documentEvents = eventSurface();
  windowEvents = eventSurface();
  rect = { top: 180, left: 40, bottom: 220, width: 240 };
  focused = false;
  changed.mockClear();
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: Object.assign(documentEvents, { body: {} }),
  });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: Object.assign(windowEvents, { innerWidth: 800, innerHeight: 560 }),
  });
  renderer = undefined;
});

afterEach(async () => {
  if (renderer) await act(async () => renderer?.unmount());
  if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
  else Reflect.deleteProperty(globalThis, 'document');
  if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
  else Reflect.deleteProperty(globalThis, 'window');
});

afterAll(() => mock.module('react-dom', () => originalReactDom));

async function mount(value: string, ariaLabel?: string) {
  await act(async () => {
    renderer = create(<ModePortalDropdown value={value} onChange={changed} ariaLabel={ariaLabel} />, {
      createNodeMock: element => ({
        getBoundingClientRect: () => rect,
        contains: () => false,
        focus: () => { focused = true; },
        tagName: element.type,
      }),
    });
  });
}

async function openDropdown() {
  await act(async () => renderer!.root.findByProps({ 'data-testid': 'mode-dropdown-trigger' }).props.onClick());
  return renderer!.root.findByProps({ 'data-testid': 'mode-dropdown-popover' });
}

function press(key: string) {
  const event = { key, preventDefault: mock(() => {}), stopPropagation: mock(() => {}) };
  act(() => documentEvents.dispatch('keydown', event));
  return event;
}

describe('ModePortalDropdown interactions and lifecycle', () => {
  it('coerces legacy values, positions the popup, selects an option, and repositions with the window', async () => {
    await mount('outgoing', 'Interpreter mode');
    expect(renderer!.root.findByProps({ 'data-testid': 'mode-dropdown-trigger' }).props['aria-label']).toBe('Interpreter mode');
    expect(renderer!.root.findByProps({ 'data-testid': 'mode-selected-description' }).children.join('')).toContain('Speaks the participant’s translation to you');

    const initialMenu = await openDropdown();
    expect(initialMenu.props['aria-label']).toBe('Interpreter mode');
    expect(initialMenu.props['data-placement']).toBe('bottom');
    expect(initialMenu.props.style.top).toBe('226px');
    expect(renderer!.root.findAllByProps({ role: 'option' })).toHaveLength(2);

    rect = { top: 450, left: 100, bottom: 480, width: 300 };
    act(() => windowEvents.dispatch('resize', {}));
    expect(renderer!.root.findByProps({ 'data-testid': 'mode-dropdown-popover' }).props['data-placement']).toBe('top');
    act(() => renderer!.root.findByProps({ 'data-testid': 'mode-option-subtitles_only' }).props.onMouseEnter());
    await act(async () => renderer!.root.findByProps({ 'data-testid': 'mode-option-subtitles_only' }).props.onClick());
    expect(changed).toHaveBeenCalledWith('subtitles_only');
    expect(renderer!.root.findByProps({ 'data-testid': 'mode-dropdown-trigger' }).props['aria-expanded']).toBe(false);
    expect(focused).toBe(true);
  });

  it('supports keyboard wrapping, Enter selection, Escape dismissal, outside clicks, and listener cleanup', async () => {
    await mount('incoming');
    await openDropdown();
    expect(documentEvents.listeners.get('keydown')?.size).toBe(1);

    const up = press('ArrowUp');
    expect(up.preventDefault).toHaveBeenCalled();
    const enter = press('Enter');
    expect(enter.preventDefault).toHaveBeenCalled();
    expect(changed).toHaveBeenCalledWith('subtitles_only');
    expect(renderer!.root.findByProps({ 'data-testid': 'mode-dropdown-trigger' }).props['aria-expanded']).toBe(false);

    await openDropdown();
    const escape = press('Escape');
    expect(escape.stopPropagation).toHaveBeenCalled();
    expect(renderer!.root.findByProps({ 'data-testid': 'mode-dropdown-trigger' }).props['aria-expanded']).toBe(false);
    expect(focused).toBe(true);

    await openDropdown();
    act(() => documentEvents.dispatch('mousedown', { target: {} }));
    expect(renderer!.root.findByProps({ 'data-testid': 'mode-dropdown-trigger' }).props['aria-expanded']).toBe(false);
    await act(async () => renderer!.unmount());
    renderer = undefined;
    expect(documentEvents.listeners.get('keydown')?.size ?? 0).toBe(0);
    expect(windowEvents.listeners.get('resize')?.size ?? 0).toBe(0);
    expect(windowEvents.listeners.get('scroll')?.size ?? 0).toBe(0);
  });
});
