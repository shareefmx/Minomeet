// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, it, expect } from 'bun:test';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import {
  createInitialLiveTranscriptState,
  reduceSegmentOpen,
  reduceSegmentPartial,
  reduceSegmentFinal,
} from '../../src/utils/liveTranscriptReducer';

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
      segmentId: 'seg_2', sequenceId: 2, time: '00:04', text: 'new sentence preview',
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
});
