// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import type { TranscriptSegmentData } from '../../src/types';

let virtualizerOptions: { count: number } | undefined;
let streamingSegmentId: string | null = null;
let lastObserver: MockIntersectionObserver | undefined;
let scheduledFrame: FrameRequestCallback | undefined;

class MockIntersectionObserver {
  static instances: MockIntersectionObserver[] = [];
  readonly observed: Element[] = [];
  disconnected = false;

  constructor(
    readonly callback: IntersectionObserverCallback,
    readonly options?: IntersectionObserverInit,
  ) {
    MockIntersectionObserver.instances.push(this);
    lastObserver = MockIntersectionObserver.instances.at(-1);
  }

  observe(element: Element) { this.observed.push(element); }
  unobserve(element: Element) { this.observed.splice(this.observed.indexOf(element), 1); }
  disconnect() { this.disconnected = true; }
  trigger(isIntersecting: boolean) {
    this.callback([{ isIntersecting } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
  }
}

mock.module('@tanstack/react-virtual', () => ({
  useVirtualizer: (options: { count: number }) => {
    virtualizerOptions = options;
    return {
      getTotalSize: () => options.count * 60,
      getVirtualItems: () => Array.from({ length: options.count }, (_, index) => ({
        index, start: index * 60,
      })),
      measureElement: () => undefined,
      scrollToOffset: () => undefined,
      scrollToIndex: () => undefined,
    };
  },
}));
mock.module('@/hooks/useAutoScroll', () => ({ useAutoScroll: () => ({ autoScroll: true }) }));
mock.module('@/hooks/useTranscriptStreaming', () => ({
  useTranscriptStreaming: () => ({
    streamingSegmentId,
    getDisplayText: (segment: TranscriptSegmentData) => segment.text,
  }),
}));
mock.module('../../src/components/ConfidenceIndicator', () => ({
  ConfidenceIndicator: ({ confidence }: { confidence: number }) => <span>{`Confidence ${confidence}`}</span>,
}));
mock.module('../../src/components/ui/tooltip', () => ({
  Tooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  TooltipTrigger: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  TooltipContent: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
mock.module('../../src/components/RecordingStatusBar', () => ({
  RecordingStatusBar: ({ isPaused }: { isPaused: boolean }) => <span>{isPaused ? 'Paused status' : 'Recording status'}</span>,
}));
mock.module('framer-motion', () => ({
  motion: { div: ({ children, ...props }: React.HTMLAttributes<HTMLDivElement>) => <div {...props}>{children}</div> },
  AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

const { VirtualizedTranscriptView } = await import('../../src/components/VirtualizedTranscriptView');
const originalObserver = Object.getOwnPropertyDescriptor(globalThis, 'IntersectionObserver');
const originalAnimationFrame = Object.getOwnPropertyDescriptor(globalThis, 'requestAnimationFrame');

beforeEach(() => {
  Object.defineProperty(globalThis, 'IntersectionObserver', { configurable: true, value: MockIntersectionObserver });
});

function text(node: ReactTestInstance): string {
  return node.children.map(child => typeof child === 'string' ? child : text(child)).join('');
}

function segment(id: string, textValue: string, timestamp = 0, confidence?: number): TranscriptSegmentData {
  return { id, text: textValue, timestamp, confidence };
}

function mount(
  props: Partial<React.ComponentProps<typeof VirtualizedTranscriptView>> = {},
  scrollTop = 0,
) {
  const onLoadMore = props.onLoadMore ?? (() => undefined);
  const scrollListeners = new Map<string, EventListener>();
  const scrollElement = {
    scrollTop,
    scrollHeight: 1000,
    clientHeight: 200,
    addEventListener: (type: string, listener: EventListener) => scrollListeners.set(type, listener),
    removeEventListener: (type: string) => scrollListeners.delete(type),
  };
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(<VirtualizedTranscriptView segments={[]} {...props} onLoadMore={onLoadMore} />, {
      createNodeMock: element => {
        if (element.props.className?.includes('overflow-y-auto')) return scrollElement;
        return {};
      },
    });
  });
  return {
    renderer,
    scrollElement,
    scrollListeners,
    update: (nextProps: Partial<React.ComponentProps<typeof VirtualizedTranscriptView>>) => {
      act(() => renderer.update(<VirtualizedTranscriptView segments={[]} {...nextProps} onLoadMore={nextProps.onLoadMore ?? onLoadMore} />));
    },
  };
}

afterEach(() => {
  virtualizerOptions = undefined;
  streamingSegmentId = null;
  lastObserver = undefined;
  MockIntersectionObserver.instances = [];
  if (originalObserver) Object.defineProperty(globalThis, 'IntersectionObserver', originalObserver);
  else Reflect.deleteProperty(globalThis, 'IntersectionObserver');
  if (originalAnimationFrame) Object.defineProperty(globalThis, 'requestAnimationFrame', originalAnimationFrame);
  else Reflect.deleteProperty(globalThis, 'requestAnimationFrame');
});

describe('VirtualizedTranscriptView rendering and loading', () => {
  it('renders the welcome, paused, and active recording empty states', () => {
    const idle = mount();
    expect(idle.renderer.root.findAllByType('p').map(text)).toContain('Welcome to Minomeet AI!');
    act(() => idle.renderer.update(<VirtualizedTranscriptView segments={[]} isRecording isPaused />));
    expect(idle.renderer.root.findAllByType('p').map(text)).toContain('Recording paused');
    expect(idle.renderer.root.findAllByType('span').map(text)).toContain('Paused status');
    act(() => idle.renderer.update(<VirtualizedTranscriptView segments={[]} isRecording />));
    expect(idle.renderer.root.findAllByType('p').map(text)).toContain('Listening for speech...');
    expect(idle.renderer.root.findAllByType('span').map(text)).toContain('Recording status');
    act(() => idle.renderer.unmount());
  });

  it('cleans filler words, displays silence and confidence, and applies the streaming style', () => {
    streamingSegmentId = 'live';
    const items = [
      segment('cleaned', 'Um, hello uh there!', 65, 0.85),
      segment('silent', '   ', 0),
      segment('live', 'hmm the final words', 12, 0.55),
    ];
    const state = mount({ segments: items, isRecording: true, enableStreaming: true });
    const paragraphs = state.renderer.root.findAllByType('p').map(text);
    expect(paragraphs).toContain('hello there!');
    expect(paragraphs).toContain('[Silence]');
    expect(paragraphs).toContain('the final words');
    expect(state.renderer.root.findAllByType('span').map(text)).toContain('[01:05]');
    expect(state.renderer.root.findAllByType('span').map(text)).toContain('Confidence 0.85');
    expect(state.renderer.root.findAllByProps({ className: 'bg-gray-100 border border-gray-200 rounded-lg px-3 py-2' })).toHaveLength(1);
    act(() => state.renderer.unmount());
  });

  it('supports hidden confidence, missing timestamps, and status indicator gates', () => {
    const items = [{ ...segment('one', 'Hello', 0, 0.4), timestamp: undefined as unknown as number }];
    const state = mount({ segments: items, showConfidence: false, isRecording: true, isProcessing: true });
    expect(state.renderer.root.findAllByType('span').map(text)).toContain('[--:--]');
    expect(state.renderer.root.findAllByType('span').some(node => text(node).startsWith('Confidence'))).toBe(false);
    expect(state.renderer.root.findAllByType('span').map(text)).not.toContain('Listening...');
    act(() => state.renderer.update(<VirtualizedTranscriptView segments={items} isRecording isStopping />));
    expect(state.renderer.root.findAllByType('span').map(text)).not.toContain('Listening...');
    act(() => state.renderer.unmount());
  });

  it('renders the virtualized list and loading count for long transcripts', () => {
    const items = Array.from({ length: 12 }, (_, index) => segment(`s${index}`, `Line ${index}`, index));
    const state = mount({ segments: items, hasMore: true, totalCount: 28, loadedCount: 12 });
    expect(virtualizerOptions?.count).toBe(12);
    expect(state.renderer.root.findAllByProps({ 'data-index': 11 })).toHaveLength(1);
    expect(state.renderer.root.findAllByType('span').map(text)).toContain('Showing 12 of 28 segments');
    act(() => state.renderer.unmount());

    const loading = mount({ segments: items, isLoadingMore: true });
    expect(loading.renderer.root.findAllByType('span').map(text)).toContain('Loading more...');
    act(() => loading.renderer.unmount());
  });

  it('loads more on intersection and near-bottom scrolling, then disconnects its observer', () => {
    Object.defineProperty(globalThis, 'IntersectionObserver', { configurable: true, value: MockIntersectionObserver });
    Object.defineProperty(globalThis, 'requestAnimationFrame', {
      configurable: true,
      value: (callback: FrameRequestCallback) => { scheduledFrame = callback; return 1; },
    });
    const onLoadMore = mock(() => undefined);
    const state = mount({ segments: [segment('one', 'One')], hasMore: true, onLoadMore }, 700);
    expect(lastObserver?.observed).toHaveLength(1);
    expect(lastObserver?.options?.rootMargin).toBe('100px');
    lastObserver?.trigger(true);
    expect(onLoadMore).toHaveBeenCalledTimes(1);
    const scroll = state.scrollListeners.get('scroll');
    expect(scroll).toBeDefined();
    scroll!({} as Event);
    expect(scheduledFrame).toBeDefined();
    scheduledFrame!(0);
    expect(onLoadMore).toHaveBeenCalledTimes(2);
    act(() => state.renderer.unmount());
    expect(lastObserver?.disconnected).toBe(true);
    expect(state.scrollListeners.has('scroll')).toBe(false);
  });

  it('skips pagination observers while recording, loading, or without segments', () => {
    Object.defineProperty(globalThis, 'IntersectionObserver', { configurable: true, value: MockIntersectionObserver });
    const onLoadMore = mock(() => undefined);
    const empty = mount({ segments: [], hasMore: true, onLoadMore });
    expect(lastObserver).toBeUndefined();
    act(() => empty.renderer.unmount());
    const recording = mount({ segments: [segment('one', 'One')], hasMore: true, isRecording: true, onLoadMore });
    expect(lastObserver).toBeUndefined();
    act(() => recording.renderer.unmount());
    const loading = mount({ segments: [segment('one', 'One')], hasMore: true, isLoadingMore: true, onLoadMore });
    expect(lastObserver).toBeUndefined();
    act(() => loading.renderer.unmount());
  });
});
