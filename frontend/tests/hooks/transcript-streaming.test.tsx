// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { afterEach, describe, expect, it } from 'bun:test';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { useTranscriptStreaming } from '../../src/hooks/useTranscriptStreaming';
import type { TranscriptSegmentData } from '../../src/types';

let renderer: ReactTestRenderer | undefined;
let streamingId: string | null;
let displayText: string;

function Harness({
  segments,
  isRecording,
  enableStreaming,
}: {
  segments: TranscriptSegmentData[];
  isRecording: boolean;
  enableStreaming: boolean;
}) {
  const stream = useTranscriptStreaming(segments, isRecording, enableStreaming);
  streamingId = stream.streamingSegmentId;
  displayText = segments.length ? stream.getDisplayText(segments[segments.length - 1]) : '';
  return <output>{displayText}</output>;
}

async function show(segments: TranscriptSegmentData[], isRecording: boolean, enableStreaming: boolean) {
  await act(async () => {
    if (renderer) renderer.update(<Harness segments={segments} isRecording={isRecording} enableStreaming={enableStreaming} />);
    else renderer = create(<Harness segments={segments} isRecording={isRecording} enableStreaming={enableStreaming} />);
  });
}

async function wait(ms: number) {
  await act(async () => { await new Promise(resolve => setTimeout(resolve, ms)); });
}

afterEach(async () => {
  if (renderer) await act(async () => renderer!.unmount());
  renderer = undefined;
});

describe('useTranscriptStreaming', () => {
  it('returns full text when recording or streaming is disabled and for an empty list', async () => {
    const segment = { id: 'a', text: 'complete text', timestamp: 0 };
    await show([segment], false, true);
    expect(streamingId).toBeNull();
    expect(displayText).toBe('complete text');
    await show([segment], true, false);
    expect(streamingId).toBeNull();
    expect(displayText).toBe('complete text');
    await show([], true, true);
    expect(streamingId).toBeNull();
    expect(displayText).toBe('');
  });

  it('reveals short new transcript text immediately without a timer', async () => {
    await show([{ id: 'short', text: 'hello', timestamp: 0 }], true, true);
    expect(streamingId).toBe('short');
    expect(displayText).toBe('hello');
  });

  it('starts with five characters, streams incrementally, and completes the latest sentence', async () => {
    const segment = { id: 'long', text: 'The quick brown fox jumps over the quiet dog', timestamp: 0 };
    await show([segment], true, true);
    expect(streamingId).toBe('long');
    expect(displayText).toBe('The q');
    await wait(40);
    expect(displayText.length).toBeGreaterThan(5);
    expect(displayText.length).toBeLessThan(segment.text.length);
    await wait(800);
    expect(displayText).toBe(segment.text);
  });

  it('replaces an active stream when a new segment arrives and clears it when recording ends', async () => {
    const first = { id: 'first', text: 'First segment has enough text to stream', timestamp: 0 };
    const second = { id: 'second', text: 'Second segment also has enough text', timestamp: 1 };
    await show([first], true, true);
    expect(streamingId).toBe('first');
    await show([first, second], true, true);
    expect(streamingId).toBe('second');
    expect(displayText).toBe('Secon');
    await show([first, second], false, true);
    expect(streamingId).toBeNull();
    expect(displayText).toBe(second.text);
  });
});
