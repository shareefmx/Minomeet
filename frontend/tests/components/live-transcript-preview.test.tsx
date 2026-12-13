// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, describe, expect, it } from 'bun:test';
import { LiveTranscriptPreview } from '../../src/components/LiveTranscriptPreview';
import {
  createInitialLiveTranscriptState,
  reduceSegmentFinal,
  reduceSegmentOpen,
  reduceSegmentPartial,
} from '../../src/utils/liveTranscriptReducer';
import type { LiveTranscriptState } from '../../src/utils/liveTranscriptReducer';

let renderer: ReactTestRenderer | undefined;

function TranscriptHarness({ state }: { state: LiveTranscriptState }) {
  return (
    <section>
      {state.lines.map((line) => <p key={line.id} data-testid="final-transcript-line">{line.text}</p>)}
      <LiveTranscriptPreview segment={state.partial} />
    </section>
  );
}

function text(node: ReactTestInstance): string {
  return node.children.map((child) => typeof child === 'string' ? child : text(child)).join('');
}

afterEach(() => {
  if (renderer) act(() => renderer!.unmount());
  renderer = undefined;
});

describe('LiveTranscriptPreview', () => {
  it('shows the timestamped draft as the model updates it, then leaves only the finalized sentence', () => {
    let state = createInitialLiveTranscriptState();
    state = reduceSegmentOpen(state, { segmentId: 'seg-1', sequenceId: 1, startMs: 65_000 });
    act(() => { renderer = create(<TranscriptHarness state={state} />); });

    let preview = renderer!.root.findByProps({ 'data-testid': 'transcript-preview' });
    expect(preview.props['aria-live']).toBe('polite');
    expect(text(preview)).toContain('[01:05]');
    expect(text(preview)).toContain('Listening for words…');

    state = reduceSegmentPartial(state, {
      segmentId: 'seg-1', sequenceId: 1, startMs: 65_000, text: 'The draft is growing',
    });
    act(() => renderer!.update(<TranscriptHarness state={state} />));
    preview = renderer!.root.findByProps({ 'data-testid': 'transcript-preview' });
    expect(text(preview)).toContain('Live draft');
    expect(text(preview)).toContain('The draft is growing');

    state = reduceSegmentFinal(state, {
      segmentId: 'seg-1', sequenceId: 1, startMs: 65_000, endMs: 68_000,
      text: 'The finalized sentence.',
    });
    act(() => renderer!.update(<TranscriptHarness state={state} />));

    expect(renderer!.root.findAllByProps({ 'data-testid': 'transcript-preview' })).toHaveLength(0);
    expect(renderer!.root.findAllByProps({ 'data-testid': 'final-transcript-line' }).map(text))
      .toEqual(['The finalized sentence.']);
  });
});
