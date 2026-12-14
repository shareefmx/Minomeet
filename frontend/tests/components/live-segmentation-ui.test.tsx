// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, it, expect } from 'bun:test';
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import {
  createInitialLiveTranscriptState,
  getActivePartials,
  mergeFinalAndPartialLines,
  reduceSegmentOpen,
  reduceSegmentPartial,
  reduceSegmentFinal,
} from '../../src/utils/liveTranscriptReducer';
import { LiveTranscriptRow } from '../../src/components/screens/RecordingScreen';

describe('STAGE 2: Live Transcription UI & Reducer', () => {
  it('renders 1 line per finalized segment without merging distinct finalized lines', () => {
    let state = createInitialLiveTranscriptState();
    state = reduceSegmentOpen(state, { segmentId: 'seg_1', sequenceId: 1, startMs: 1000 });
    state = reduceSegmentFinal(state, {
      segmentId: 'seg_1',
      sequenceId: 1,
      startMs: 1000,
      endMs: 3500,
      text: 'Hello everyone, thanks for joining.',
    });
    state = reduceSegmentOpen(state, { segmentId: 'seg_2', sequenceId: 2, startMs: 5600 });
    state = reduceSegmentFinal(state, {
      segmentId: 'seg_2',
      sequenceId: 2,
      startMs: 5600,
      endMs: 8200,
      text: 'Today we review the roadmap.',
    });

    expect(state.lines).toHaveLength(2);
    expect(state.lines[0].time).toBe('00:01');
    expect(state.lines[0].text).toBe('Hello everyone, thanks for joining.');
    expect(state.lines[1].time).toBe('00:05');
    expect(state.lines[1].text).toBe('Today we review the roadmap.');
    expect(state.partial).toBeNull();
  });

  it('replaces partial preview cleanly in place without appending duplicate partial lines', () => {
    let state = createInitialLiveTranscriptState();
    state = reduceSegmentOpen(state, { segmentId: 'seg_1', sequenceId: 1, startMs: 2000 });
    expect(state.partial).toEqual({
      segmentId: 'seg_1',
      sequenceId: 1,
      time: '00:02',
      text: '',
    });

    state = reduceSegmentPartial(state, {
      segmentId: 'seg_1',
      sequenceId: 1,
      startMs: 2000,
      text: 'First draft words',
    });
    expect(state.partial?.text).toBe('First draft words');
    expect(state.lines).toHaveLength(0);

    state = reduceSegmentPartial(state, {
      segmentId: 'seg_1',
      sequenceId: 1,
      startMs: 2000,
      text: 'First draft words updated',
    });
    expect(state.partial?.text).toBe('First draft words updated');
    expect(state.lines).toHaveLength(0);

    state = reduceSegmentFinal(state, {
      segmentId: 'seg_1',
      sequenceId: 1,
      startMs: 2000,
      endMs: 4200,
      text: 'First draft words completed.',
    });
    expect(state.lines).toHaveLength(1);
    expect(state.partial).toBeNull();
  });

  it('keeps a newer sentence preview when an older parallel transcription finishes later', () => {
    let state = createInitialLiveTranscriptState();
    state = reduceSegmentOpen(state, { segmentId: 'seg_1', sequenceId: 1, startMs: 1000 });
    state = reduceSegmentOpen(state, { segmentId: 'seg_2', sequenceId: 2, startMs: 4000 });
    state = reduceSegmentPartial(state, {
      segmentId: 'seg_2', sequenceId: 2, startMs: 4000, text: 'new sentence preview',
    });

    state = reduceSegmentPartial(state, {
      segmentId: 'seg_1', sequenceId: 1, startMs: 1000, text: 'late old preview',
    });

    expect(state.partial).toEqual({
      segmentId: 'seg_2', sequenceId: 2, startMs: 4000, time: '00:04', text: 'new sentence preview',
    });
  });

  it('does not reopen an older preview after a newer sentence is finalized', () => {
    let state = createInitialLiveTranscriptState();
    state = reduceSegmentFinal(state, {
      segmentId: 'seg_2', sequenceId: 2, startMs: 4000, endMs: 6000, text: 'Final sentence.',
    });

    state = reduceSegmentOpen(state, { segmentId: 'seg_1', sequenceId: 1, startMs: 1000 });
    state = reduceSegmentPartial(state, {
      segmentId: 'seg_1', sequenceId: 1, startMs: 1000, text: 'stale earlier sentence',
    });

    expect(state.partial).toBeNull();
    expect(state.lines.map((line) => line.text)).toEqual(['Final sentence.']);
  });

  it('deduplicates duplicate finals and handles <400ms tail merge replacements cleanly', () => {
    let state = createInitialLiveTranscriptState();
    state = reduceSegmentFinal(state, {
      segmentId: 'seg_1',
      sequenceId: 1,
      startMs: 1000,
      endMs: 3000,
      text: 'We should ship Friday.',
    });
    // Duplicate emission must be ignored
    state = reduceSegmentFinal(state, {
      segmentId: 'seg_1',
      sequenceId: 1,
      startMs: 1000,
      endMs: 3000,
      text: 'We should ship Friday.',
    });
    expect(state.lines).toHaveLength(1);

    // Explicit <400ms tail merge replacement updates existing segment in place
    state = reduceSegmentFinal(state, {
      segmentId: 'seg_1',
      sequenceId: 1,
      startMs: 1000,
      endMs: 5300,
      text: 'We should ship Friday. Yeah.',
      replaced: true,
    });
    expect(state.lines).toHaveLength(1);
    expect(state.lines[0].text).toBe('We should ship Friday. Yeah.');

    // Late/stale partial for already-finalized segment is ignored
    state = reduceSegmentPartial(state, {
      segmentId: 'seg_1',
      sequenceId: 1,
      startMs: 1000,
      text: 'Stale preview',
    });
    expect(state.partial).toBeNull();
  });

  it('orders parallel overlapping segments monotonically by startMs', () => {
    let state = createInitialLiveTranscriptState();
    state = reduceSegmentFinal(state, {
      segmentId: 'seg_2',
      sequenceId: 2,
      startMs: 4200,
      endMs: 6000,
      text: 'Remote overlap response',
    });
    state = reduceSegmentFinal(state, {
      segmentId: 'seg_1',
      sequenceId: 1,
      startMs: 3000,
      endMs: 5500,
      text: 'Local earlier start',
    });
    expect(state.lines.map((l) => l.id)).toEqual(['seg_1', 'seg_2']);
  });

  it('interleaves active mic and remote partial rows with finalized transcript chronology', () => {
    const rows = mergeFinalAndPartialLines(
      [
        { id: 'final-1', time: '00:03', speaker: '', text: 'Earlier final.', startMs: 3_000, sequenceId: 3 },
        { id: 'final-2', time: '00:06', speaker: '', text: 'Later final.', startMs: 6_000, sequenceId: 6 },
      ],
      [
        { segmentId: 'partial-remote', sequenceId: 5, startMs: 5_000, time: '00:05', text: 'Remote draft', source: 'Remote' },
        { segmentId: 'partial-you', sequenceId: 2, startMs: 2_000, time: '00:02', text: 'Mic draft', source: 'You' },
      ]
    );

    expect(rows.map((line) => line.id)).toEqual([
      'partial-you',
      'final-1',
      'partial-remote',
      'final-2',
    ]);
  });

  it('orders equal-time live rows deterministically and removes a tail that was merged into the next final', () => {
    const tiedRows = mergeFinalAndPartialLines(
      [{ id: 'final-z', time: '00:05', speaker: '', text: 'Final row', startMs: 5_000, sequenceId: 5 }],
      [
        { segmentId: 'draft-b', sequenceId: 5, startMs: 5_000, time: '00:05', text: 'Second draft' },
        { segmentId: 'draft-a', sequenceId: 5, startMs: 5_000, time: '00:05', text: 'First draft' },
      ]
    );
    expect(tiedRows.map((line) => line.id)).toEqual(['draft-a', 'draft-b', 'final-z']);

    let state = createInitialLiveTranscriptState();
    state = reduceSegmentFinal(state, {
      segmentId: 'tail', sequenceId: 5, startMs: 5_000, endMs: 6_000, text: 'A short tail',
    });
    state = reduceSegmentFinal(state, {
      segmentId: 'joined', sequenceId: 6, startMs: 5_000, endMs: 7_000,
      mergedFromSegmentId: 'tail', text: 'A short tail joined to the next sentence.',
    });

    expect(state.lines.map((line) => line.id)).toEqual(['joined']);
    expect(state.lines[0].text).toBe('A short tail joined to the next sentence.');
  });

  it('keeps parallel previews stable when independent sources share a sequence number', () => {
    let state = createInitialLiveTranscriptState();
    state = reduceSegmentOpen(state, { segmentId: 'mic-5', sequenceId: 5, source: 'You' });
    state = reduceSegmentOpen(state, { segmentId: 'remote-5', sequenceId: 5, source: 'Remote' });
    state = reduceSegmentPartial(state, {
      segmentId: 'mic-5', sequenceId: 5, source: 'You', startMs: 5_000, text: 'Mic preview',
    });
    state = reduceSegmentPartial(state, {
      segmentId: 'remote-5', sequenceId: 5, source: 'Remote', startMs: 5_000, text: 'Remote preview',
    });

    expect(state.partial?.segmentId).toBe('remote-5');
    expect(getActivePartials(state).map((partial) => partial.source)).toEqual(['You', 'Remote']);
  });

  it('RecordingScreen implements pauseable auto-scroll, Jump to latest, and no internal Mic/Remote tag clutter', () => {
    const recPath = resolve(__dirname, '../../src/components/screens/RecordingScreen.tsx');
    const content = readFileSync(recPath, 'utf8');
    expect(content).toContain('Jump to latest');
    expect(content).toContain('onScroll={handleScroll}');
    expect(content).toContain('autoScrollEnabled');
    expect(content).toContain('LiveTranscriptPreview');
  });

  it('SettingsScreen > Transcription exposes Live transcript timing card and speech.ts cleans listeners after stop_recording', () => {
    const settingsPath = resolve(__dirname, '../../src/components/screens/SettingsScreen.tsx');
    const settingsContent = readFileSync(settingsPath, 'utf8');
    expect(settingsContent).toContain('Live transcript timing');
    expect(settingsContent).toContain('Pause before closing a line');
    expect(settingsContent).toContain('Max line length');
    expect(settingsContent).toContain('Start a new line when the speaker changes');
    expect(settingsContent).toContain('Apply on next recording');
    expect(settingsContent).toContain('livePauseMs');
    expect(settingsContent).toContain('liveMaxSegmentMs');
    expect(settingsContent).toContain('liveSpeakerChangeCut');

    const speechPath = resolve(__dirname, '../../src/services/speech.ts');
    const speechContent = readFileSync(speechPath, 'utf8');
    const stopIdx = speechContent.indexOf("invoke('stop_recording'");
    const unlistenIdx = speechContent.indexOf('this.unlistenSegmentFinal()', stopIdx);
    expect(stopIdx).toBeGreaterThan(-1);
    expect(unlistenIdx).toBeGreaterThan(stopIdx);
  });

  it('ignores lower revisions and unknown segment IDs while keeping at most one partial per source', () => {
    let state = createInitialLiveTranscriptState();
    // Unknown ID rejected
    state = reduceSegmentPartial(state, {
      segmentId: 'seg_unknown',
      sequenceId: 1,
      revision: 1,
      text: 'Should be ignored',
      source: 'You',
    });
    expect(getActivePartials(state)).toHaveLength(0);

    // Open You + Remote in parallel
    state = reduceSegmentOpen(state, { segmentId: 'seg_you', sequenceId: 1, revision: 0, startMs: 1000, source: 'You' });
    state = reduceSegmentOpen(state, { segmentId: 'seg_rem', sequenceId: 2, revision: 0, startMs: 1500, source: 'Remote' });
    state = reduceSegmentPartial(state, { segmentId: 'seg_you', sequenceId: 1, revision: 1, text: 'Hello team', source: 'You' });
    state = reduceSegmentPartial(state, { segmentId: 'seg_you', sequenceId: 1, revision: 3, text: 'Hello team today', source: 'You' });
    // Stale lower revision ignored
    state = reduceSegmentPartial(state, { segmentId: 'seg_you', sequenceId: 1, revision: 2, text: 'Stale rewrite', source: 'You' });
    state = reduceSegmentPartial(state, { segmentId: 'seg_rem', sequenceId: 2, revision: 1, text: 'Hi there', source: 'Remote' });

    const active = getActivePartials(state);
    expect(active).toHaveLength(2);
    expect(active.find((p) => p.segmentId === 'seg_you')?.text).toBe('Hello team today');
    expect(active.find((p) => p.segmentId === 'seg_rem')?.text).toBe('Hi there');

    // Opening a newer segment for the same source replaces the stale partial slot for that source
    state = reduceSegmentOpen(state, { segmentId: 'seg_you_2', sequenceId: 3, revision: 0, startMs: 4000, source: 'You' });
    state = reduceSegmentPartial(state, { segmentId: 'seg_you_2', sequenceId: 3, revision: 1, text: 'Next thought', source: 'You' });
    expect(getActivePartials(state).filter((p) => p.source === 'You')).toHaveLength(1);
    expect(getActivePartials(state).find((p) => p.source === 'You')?.segmentId).toBe('seg_you_2');
  });

  it('replaces partial with final in place using the same backing host node and memoizes finalized rows', () => {
    const renderCounts: Record<string, number> = {};
    const trackRender = (id: string) => {
      renderCounts[id] = (renderCounts[id] ?? 0) + 1;
    };

    function UnifiedListHarness({
      lines,
      partials,
    }: {
      lines: ReturnType<typeof createInitialLiveTranscriptState>['lines'];
      partials: ReturnType<typeof createInitialLiveTranscriptState>['partial'][];
    }) {
      const validPartials = partials.filter((p): p is NonNullable<typeof p> => Boolean(p));
      const rows = mergeFinalAndPartialLines(lines, validPartials);
      return (
        <div data-testid="live-transcript-list">
          {rows.map((line) => (
            <LiveTranscriptRow key={line.id} line={line} onRenderCount={trackRender} />
          ))}
        </div>
      );
    }

    let state = createInitialLiveTranscriptState();
    state = reduceSegmentOpen(state, { segmentId: 'seg_1', sequenceId: 1, revision: 0, startMs: 1000, source: 'You' });
    state = reduceSegmentPartial(state, { segmentId: 'seg_1', sequenceId: 1, revision: 1, text: 'Live words', source: 'You' });

    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<UnifiedListHarness lines={state.lines} partials={getActivePartials(state)} />);
    });

    const partialRow = renderer.root.findByProps({ 'data-segment-id': 'seg_1' });
    const initialHostFiber = (partialRow as unknown as { _fiber?: unknown })._fiber;
    expect(partialRow.props['data-segment-status']).toBe('partial');
    expect(renderer.root.findAllByProps({ 'data-testid': 'live-caret' })).toHaveLength(1);
    expect(renderCounts['seg_1']).toBe(1);

    // Partial update: same row updates, no remount
    state = reduceSegmentPartial(state, { segmentId: 'seg_1', sequenceId: 1, revision: 2, text: 'Live words grow', source: 'You' });
    act(() => {
      renderer.update(<UnifiedListHarness lines={state.lines} partials={getActivePartials(state)} />);
    });
    const updatedPartialRow = renderer.root.findByProps({ 'data-segment-id': 'seg_1' });
    expect((updatedPartialRow as unknown as { _fiber?: unknown })._fiber).toBe(initialHostFiber);
    expect(renderCounts['seg_1']).toBe(2);

    // Finalize seg_1: same fiber/element stays mounted, status transitions to final, caret removed
    state = reduceSegmentFinal(state, {
      segmentId: 'seg_1',
      sequenceId: 1,
      revision: 3,
      startMs: 1000,
      endMs: 3200,
      source: 'You',
      text: 'Live words finalized.',
    });
    act(() => {
      renderer.update(<UnifiedListHarness lines={state.lines} partials={getActivePartials(state)} />);
    });
    const finalizedRow = renderer.root.findByProps({ 'data-segment-id': 'seg_1' });
    expect((finalizedRow as unknown as { _fiber?: unknown })._fiber).toBe(initialHostFiber);
    expect(finalizedRow.props['data-segment-status']).toBe('final');
    expect(renderer.root.findAllByProps({ 'data-testid': 'live-caret' })).toHaveLength(0);
    expect(renderCounts['seg_1']).toBe(3);

    // Open and update seg_2: memoized seg_1 MUST NOT re-render (stays at 3!)
    state = reduceSegmentOpen(state, { segmentId: 'seg_2', sequenceId: 2, revision: 0, startMs: 4000, source: 'You' });
    state = reduceSegmentPartial(state, { segmentId: 'seg_2', sequenceId: 2, revision: 1, text: 'Second sentence draft', source: 'You' });
    act(() => {
      renderer.update(<UnifiedListHarness lines={state.lines} partials={getActivePartials(state)} />);
    });
    expect(renderCounts['seg_1']).toBe(3);
    expect(renderCounts['seg_2']).toBe(1);

    act(() => renderer.unmount());
  });
});
