// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React, { useRef } from 'react';
import { afterEach, describe, expect, it } from 'bun:test';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { Virtualizer } from '@tanstack/react-virtual';
import { useAutoScroll } from '../../src/hooks/useAutoScroll';

type Segment = { id: string; timestamp: number; text: string };
const segment = (id: string): Segment => ({ id, timestamp: 0, text: 'transcript' });
type ScrollElement = {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
  addEventListener: (type: string, listener: EventListener) => void;
  removeEventListener: (type: string, listener: EventListener) => void;
};
type TestVirtualizer = {
  getTotalSize: () => number;
  scrollToOffset: (offset: number, options: { align: string }) => void;
  scrollToIndex: (index: number, options: { align: string; behavior: string }) => void;
};

let current: ReturnType<typeof useAutoScroll>;
let renderer: ReactTestRenderer | undefined;
let element: ScrollElement;
let listeners: Map<string, EventListener>;

function Harness({
  segments,
  isRecording = false,
  isPaused = false,
  activeSegmentId,
  virtualizer,
  virtualizationThreshold,
  disableAutoScroll,
}: {
  segments: Segment[];
  isRecording?: boolean;
  isPaused?: boolean;
  activeSegmentId?: string;
  virtualizer?: TestVirtualizer;
  virtualizationThreshold?: number;
  disableAutoScroll?: boolean;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  current = useAutoScroll({
    scrollRef,
    segments,
    isRecording,
    isPaused,
    activeSegmentId,
    virtualizer: virtualizer as unknown as Virtualizer<HTMLDivElement, Element> | undefined,
    virtualizationThreshold,
    disableAutoScroll,
  });
  return <div ref={scrollRef} data-testid="scroll-root" />;
}

function mount(props: React.ComponentProps<typeof Harness>, scrollTop = 300) {
  listeners = new Map();
  element = {
    scrollTop,
    scrollHeight: 500,
    clientHeight: 200,
    addEventListener: (type, listener) => listeners.set(type, listener),
    removeEventListener: type => listeners.delete(type),
  };
  act(() => {
    renderer = create(<Harness {...props} />, {
      createNodeMock: () => element,
    });
  });
}

async function update(props: React.ComponentProps<typeof Harness>) {
  await act(async () => { renderer!.update(<Harness {...props} />); });
}

async function waitForScrollDebounce() {
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 120)); });
}

function fireScroll() {
  listeners.get('scroll')!({} as Event);
}

afterEach(async () => {
  if (renderer) await act(async () => renderer!.unmount());
  renderer = undefined;
});

describe('useAutoScroll', () => {
  it('starts enabled and scrollToBottom moves the container to its content end', () => {
    mount({ segments: [] }, 12);
    expect(current.autoScroll).toBe(true);
    current.scrollToBottom();
    expect(element.scrollTop).toBe(500);
    expect(current.autoScroll).toBe(true);
  });

  it('debounces manual scrolling and resumes when the reader returns near the bottom', async () => {
    mount({ segments: [] }, 120);
    fireScroll();
    await waitForScrollDebounce();
    expect(current.autoScroll).toBe(false);

    element.scrollTop = 350;
    fireScroll();
    await waitForScrollDebounce();
    expect(current.autoScroll).toBe(true);
  });

  it('scrolls on new live segments only while unpaused and near the bottom', async () => {
    mount({ segments: [], isRecording: true }, 300);
    await update({ segments: [segment('first')], isRecording: true });
    expect(element.scrollTop).toBe(500);

    element.scrollTop = 80;
    await update({ segments: [segment('first'), segment('second')], isRecording: true });
    expect(element.scrollTop).toBe(80);

    element.scrollTop = 300;
    await update({ segments: [segment('first'), segment('second'), segment('third')], isRecording: true, isPaused: true });
    expect(element.scrollTop).toBe(300);
  });

  it('uses virtualizer scrolling for long transcripts and backs it up with scrollTop', async () => {
    const offsets: Array<[number, unknown]> = [];
    const virtualizer = {
      getTotalSize: () => 900,
      scrollToOffset: (offset: number, options: { align: string }) => offsets.push([offset, options]),
      scrollToIndex: () => undefined,
    };
    const segments = Array.from({ length: 10 }, (_, index) => segment(String(index)));
    mount({ segments, isRecording: true, virtualizer, virtualizationThreshold: 10 }, 300);
    await update({ segments: [...segments, segment('10')], isRecording: true, virtualizer, virtualizationThreshold: 10 });
    expect(offsets).toEqual([[1900, { align: 'end' }]]);
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 60)); });
    expect(element.scrollTop).toBe(500);
  });

  it('jumps to active segments in both simple and virtualized lists', async () => {
    const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
    const scrollIntoView = () => undefined;
    let scrolledId: string | null = null;
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: { getElementById: (id: string) => { scrolledId = id; return { scrollIntoView }; } },
    });
    try {
      const segments = [segment('a'), segment('b')];
      mount({ segments });
      await update({ segments, activeSegmentId: 'b' });
      expect(scrolledId as string | null).toBe('segment-b');

      const indexes: Array<[number, unknown]> = [];
      const virtualizer = {
        getTotalSize: () => 1000,
        scrollToOffset: () => undefined,
        scrollToIndex: (index: number, options: { align: string; behavior: string }) => indexes.push([index, options]),
      };
      const long = Array.from({ length: 12 }, (_, index) => segment(`s${index}`));
      await update({ segments: long, activeSegmentId: 's8', virtualizer });
      expect(indexes).toEqual([[8, { align: 'center', behavior: 'smooth' }]]);
      await update({ segments: long, activeSegmentId: 'missing', virtualizer });
      expect(indexes).toHaveLength(1);
    } finally {
      if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
      else Reflect.deleteProperty(globalThis, 'document');
    }
  });

  it('does not auto-scroll when explicitly disabled', async () => {
    mount({ segments: [], isRecording: true, disableAutoScroll: true }, 45);
    await update({ segments: [segment('new')], isRecording: true, disableAutoScroll: true });
    expect(element.scrollTop).toBe(45);
  });
});
