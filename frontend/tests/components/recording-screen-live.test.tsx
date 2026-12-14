// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { describe, expect, it, mock } from 'bun:test';
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer';
import type { TranscriptLine } from '../../src/types/meeting';
import type {
  InterpreterConfig,
  InterpreterDiagnostics,
  InterpreterTranscriptSegment,
} from '../../src/types/interpreter';
import type { LivePartialSegment } from '../../src/utils/liveTranscriptReducer';

let pausedState = false;
let rejectPause = false;
let rejectResume = false;
const copiedTexts: string[] = [];
const toastCalls: Array<[string, string, string]> = [];
const recordingEventListeners = new Map<string, () => void>();
const recordingEventUnlistens: string[] = [];

mock.module('../../src/services/speech', () => ({
  speechService: {
    getIsPaused: () => pausedState,
    pauseCapture: async () => {
      if (rejectPause) throw new Error('pause unavailable');
      pausedState = true;
    },
    resumeCapture: async () => {
      if (rejectResume) throw new Error('resume unavailable');
      pausedState = false;
    },
  },
}));

mock.module('../../src/services/export', () => ({
  exportService: {
    copyToClipboard: async (text: string) => {
      copiedTexts.push(text);
      return true;
    },
  },
}));

mock.module('@tauri-apps/api/event', () => ({
  listen: async (name: string, callback: () => void) => {
    recordingEventListeners.set(name, callback);
    return () => {
      recordingEventListeners.delete(name);
      recordingEventUnlistens.push(name);
    };
  },
}));

let meetingMockState: {
  recordingTimer: number;
  liveTranscript: TranscriptLine[];
  interimTranscript: string;
  interimLine: LivePartialSegment | null;
  interimLines: LivePartialSegment[];
  stopRecording: () => Promise<void>;
  cancelRecording: () => Promise<void>;
  showToast: (title: string, message: string, level: string) => void;
  isInterpreterActive: boolean;
  interpreterConfig: InterpreterConfig | null;
  interpreterSegments: InterpreterTranscriptSegment[];
  interpreterDiagnostics: InterpreterDiagnostics | null;
  isInterpreterPaused: boolean;
  isIncomingMuted: boolean;
  toggleInterpreterPause: () => Promise<void>;
  toggleIncomingMute: () => Promise<void>;
  switchInterpreterDirection: (direction: 'incoming' | 'subtitles_only') => Promise<void>;
} = {
  recordingTimer: 12,
  liveTranscript: [],
  interimTranscript: '',
  interimLine: null,
  interimLines: [],
  stopRecording: async () => {},
  cancelRecording: async () => {},
  showToast: (...args: [string, string, string]) => {
    toastCalls.push(args);
  },
  isInterpreterActive: false,
  interpreterConfig: null,
  interpreterSegments: [],
  interpreterDiagnostics: null,
  isInterpreterPaused: false,
  isIncomingMuted: false,
  toggleInterpreterPause: async () => {},
  toggleIncomingMute: async () => {},
  switchInterpreterDirection: async () => {},
};

mock.module('../../src/context/MeetingContext', () => ({
  useMeeting: () => meetingMockState,
}));

const { RecordingScreen } = await import('../../src/components/screens/RecordingScreen');
const { LiveTranscriptPreview } = await import('../../src/components/LiveTranscriptPreview');

function allText(node: ReactTestInstance): string {
  return node.children
    .map((child) => (typeof child === 'string' ? child : allText(child)))
    .join('');
}

describe('RecordingScreen live auto-scroll & in-place finalization', () => {
  it('renders the live draft fallback and timestamped partial preview states', () => {
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<LiveTranscriptPreview segment={null} />);
    });
    expect(renderer.toJSON()).toBeNull();
    act(() => renderer.unmount());

    act(() => {
      renderer = create(<LiveTranscriptPreview segment={null} fallbackText="compatibility draft" />);
    });
    const fallback = renderer.root.findByProps({ 'data-testid': 'transcript-preview' });
    expect(allText(fallback)).toContain('Live');
    expect(allText(fallback)).toContain('compatibility draft');
    act(() => renderer.unmount());

    act(() => {
      renderer = create(
        <LiveTranscriptPreview
          segment={{ segmentId: 'seg-live', sequenceId: 4, time: '00:04', text: '...' }}
          fallbackText="stale fallback"
        />
      );
    });
    const partial = renderer.root.findByProps({ 'data-testid': 'transcript-preview' });
    expect(partial.props['data-segment-partial']).toBe('seg-live');
    expect(allText(partial)).toContain('[00:04]');
    expect(allText(partial)).toContain('Listening for words…');
    expect(allText(partial)).not.toContain('stale fallback');
    act(() => renderer.unmount());
  });

  it('subscribes to native recording pause and resume events and releases listeners', async () => {
    const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    recordingEventListeners.clear();
    recordingEventUnlistens.length = 0;
    pausedState = false;
    meetingMockState = {
      ...meetingMockState,
      isInterpreterActive: false,
      liveTranscript: [],
      interimTranscript: '',
      interimLine: null,
      interimLines: [],
    };
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: { __TAURI_INTERNALS__: {} },
    });

    let renderer!: ReactTestRenderer;
    try {
      await act(async () => {
        renderer = create(<RecordingScreen />);
        await Promise.resolve();
      });
      expect(recordingEventListeners.has('recording-paused')).toBe(true);
      expect(recordingEventListeners.has('recording-resumed')).toBe(true);

      act(() => recordingEventListeners.get('recording-paused')?.());
      expect(allText(renderer.root)).toContain('Paused');
      act(() => recordingEventListeners.get('recording-resumed')?.());
      expect(allText(renderer.root)).toContain('Recording');

      act(() => renderer.unmount());
      await Promise.resolve();
      expect(recordingEventUnlistens.sort()).toEqual(['recording-paused', 'recording-resumed']);
    } finally {
      if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
      else Reflect.deleteProperty(globalThis, 'window');
    }
  });

  it('renders interpreter variants, switches views and controls, and copies bilingual lines', async () => {
    pausedState = false;
    rejectPause = false;
    rejectResume = false;
    copiedTexts.length = 0;
    toastCalls.length = 0;
    const config: InterpreterConfig = {
      enabled: true,
      meetingName: 'Language review',
      myLanguage: 'en',
      participantLanguage: 'es',
      autoDetectSourceLanguage: false,
      direction: 'incoming',
      incomingOriginalVolume: 1,
      incomingTranslatedVolume: 1,
      outgoingOriginalVolume: 1,
      outgoingTranslatedVolume: 1,
      masterVolume: 1,
      voicePitch: 1,
      voiceSpeed: 1,
      audioDucking: false,
      echoCancellation: false,
      noiseSuppression: false,
      volumeNormalization: false,
      enableLiveTranscription: true,
      enableTranslatedTranscript: true,
      enableIncomingVoice: true,
      enableOutgoingVoice: true,
      saveOriginalAudio: true,
      saveTranslatedAudio: false,
      generateMeetingSummary: false,
      allowCloudThisSession: false,
      useBuiltinLocalThisSession: true,
      allowSpeakerOutputWarning: false,
      maxQueueSize: 8,
    };
    const segment = (
      segmentId: string,
      direction: 'incoming' | 'outgoing',
      translationStatus: string,
      originalText: string,
      translatedText: string | null,
      startTimeMs: number
    ): InterpreterTranscriptSegment => ({
      segmentId,
      sessionId: 'session-1',
      streamId: direction === 'outgoing' ? 'microphone' : 'system',
      direction,
      sequenceNumber: startTimeMs,
      revision: 1,
      configuredSourceLanguage: direction === 'outgoing' ? 'en' : 'es',
      detectedLanguage: null,
      targetLanguage: direction === 'outgoing' ? 'es' : 'en',
      originalText,
      translatedText,
      startTimeMs,
      endTimeMs: startTimeMs + 2000,
      translationStatus,
      isFinal: true,
    });
    const segments = [
      segment('mic-original', 'outgoing', 'original_only', 'Hello from mic', null, 65_000),
      segment('incoming-failed', 'incoming', 'failed', '¿Me escuchas?', null, 67_000),
      segment('incoming-paused', 'incoming', 'paused', 'Vamos a empezar.', null, 69_000),
      segment('incoming-same', 'incoming', 'same_language', 'Hello again.', null, 71_000),
      segment('incoming-pending', 'incoming', 'pending', 'Otra frase.', null, 73_000),
      segment('incoming-complete', 'incoming', 'complete', 'Hasta mañana.', 'See you tomorrow.', 75_000),
    ];
    const directionCalls: string[] = [];
    let pauseTranslationCalls = 0;
    let muteCalls = 0;
    meetingMockState = {
      ...meetingMockState,
      recordingTimer: 3605,
      liveTranscript: [],
      interimTranscript: '',
      interimLine: null,
      interimLines: [],
      isInterpreterActive: true,
      interpreterConfig: config,
      interpreterSegments: segments,
      interpreterDiagnostics: {
        state: 'interpreting',
        micFramesReceived: 1,
        systemFramesReceived: 1,
        nonSttFramesRejected: 0,
        duplicateEventsPrevented: 0,
        segmentsProcessed: 5,
        translationFailures: 1,
        lastSttLatencyMs: 100,
        lastTranslationLatencyMs: 200,
        avgTranslationLatencyMs: 200,
        lastTtsLatencyMs: 300,
        lastE2eLatencyMs: 6000,
        p50E2eLatencyMs: 6000,
        p95E2eLatencyMs: 7000,
        p99E2eLatencyMs: 8000,
        targetDelayExceeded: false,
        ttsQueueDepth: 0,
        ttsStaleDropped: 0,
        ttsFailures: 0,
        echoSuppressed: 0,
        outgoingTtsQueueDepth: 0,
        outgoingTtsFailures: 0,
        echoCancellationActive: false,
        aecReferenceFramesFed: 0,
        headphoneRecommendedWarning: false,
      },
      isInterpreterPaused: false,
      isIncomingMuted: false,
      toggleInterpreterPause: async () => {
        pauseTranslationCalls += 1;
      },
      toggleIncomingMute: async () => {
        muteCalls += 1;
      },
      switchInterpreterDirection: async (direction: 'incoming' | 'subtitles_only') => {
        directionCalls.push(direction);
      },
    };

    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<RecordingScreen />);
    });

    expect(allText(renderer.root.findByProps({ 'data-testid': 'interpreter-transcript-view' }))
      .includes('YOU')).toBe(true);
    expect(allText(renderer.root)).toContain('60:05');
    expect(allText(renderer.root)).toContain('Measured delay: 6.0s P50');
    expect(allText(renderer.root)).toContain('(Translation failed — original preserved)');
    expect(allText(renderer.root)).toContain('(Translation paused)');
    expect(allText(renderer.root)).toContain('Translating…');
    expect(allText(renderer.root)).toContain('Hello again.');

    const subtitlesOnly = renderer.root.findByProps({ 'data-testid': 'live-mode-subtitles_only' });
    await act(async () => {
      await subtitlesOnly.props.onClick();
    });
    expect(directionCalls).toEqual(['subtitles_only']);

    const pauseTranslation = renderer.root.find(
      (node) => node.type === 'button' && node.props.title === 'Pause Translation'
    );
    await act(async () => {
      await pauseTranslation.props.onClick();
    });
    expect(pauseTranslationCalls).toBe(1);
    const muteVoice = renderer.root.find(
      (node) => node.type === 'button' && node.props.title === 'Mute Translated Voice'
    );
    await act(async () => {
      await muteVoice.props.onClick();
    });
    expect(muteCalls).toBe(1);

    const noticesButton = renderer.root.find(
      (node) => node.type === 'button' && node.props['aria-label'] === 'AI Interpreter notices'
    );
    act(() => noticesButton.props.onClick());
    expect(allText(renderer.root.findByProps({ 'data-testid': 'live-interpreter-info-popover' })))
      .toContain('Live measured delay on this device: 6.0s P50.');
    const popover = renderer.root.findByProps({ 'data-testid': 'live-interpreter-info-popover' });
    act(() => popover.findByType('button').props.onClick());
    expect(renderer.root.findAllByProps({ 'data-testid': 'live-interpreter-info-popover' })).toHaveLength(0);

    const translatedMode = renderer.root.find(
      (node) => node.type === 'button' && allText(node) === 'translated'
    );
    act(() => translatedMode.props.onClick());
    expect(allText(renderer.root)).toContain('Translation failed');
    expect(allText(renderer.root)).not.toContain('Original (ES):');
    const originalMode = renderer.root.find(
      (node) => node.type === 'button' && allText(node) === 'original'
    );
    act(() => originalMode.props.onClick());
    expect(allText(renderer.root)).toContain('Original (ES):');

    const copyButton = renderer.root.find(
      (node) => node.type === 'button' && allText(node).trim() === 'Copy'
    );
    await act(async () => {
      await copyButton.props.onClick();
    });
    expect(copiedTexts[0]).toContain('[01:05] You: Hello from mic');
    expect(copiedTexts[0]).toContain('[01:07] Participant: ¿Me escuchas?');
    expect(copiedTexts[0]).toContain('  ->');
    expect(copiedTexts[0]).toContain('  -> See you tomorrow.');
    expect(toastCalls.at(-1)).toEqual(['Copied to clipboard', '6 transcript lines copied.', 'success']);

    act(() => renderer.unmount());
  });

  it('handles recording pause failures, resume, copy, stop, and cancel controls', async () => {
    pausedState = false;
    rejectPause = true;
    rejectResume = false;
    copiedTexts.length = 0;
    toastCalls.length = 0;
    let stopped = 0;
    let cancelled = 0;
    const finalLine: TranscriptLine = {
      id: 'final-1',
      time: '00:02',
      speaker: 'You',
      text: 'A saved sentence.',
      sequenceId: 1,
      startMs: 2000,
    };
    meetingMockState = {
      ...meetingMockState,
      recordingTimer: 125,
      liveTranscript: [finalLine],
      interimTranscript: '',
      interimLine: null,
      interimLines: [],
      isInterpreterActive: false,
      interpreterConfig: null,
      interpreterSegments: [],
      interpreterDiagnostics: null,
      stopRecording: async () => {
        stopped += 1;
      },
      cancelRecording: async () => {
        cancelled += 1;
      },
    };

    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<RecordingScreen />);
    });
    expect(allText(renderer.root)).toContain('02:05');

    const pauseButton = renderer.root.find(
      (node) => node.type === 'button' && node.props.title === 'Pause Recording'
    );
    await act(async () => {
      await pauseButton.props.onClick();
    });
    expect(toastCalls.at(-1)).toEqual(['Pause Error', 'pause unavailable', 'error']);
    expect(renderer.root.findAll((node) => node.type === 'button' && node.props.title === 'Pause Recording'))
      .toHaveLength(1);

    rejectPause = false;
    await act(async () => {
      await renderer.root.find((node) => node.type === 'button' && node.props.title === 'Pause Recording')
        .props.onClick();
    });
    expect(allText(renderer.root)).toContain('Paused');
    expect(toastCalls.at(-1)).toEqual(['Recording Paused', '', 'info']);

    rejectResume = true;
    await act(async () => {
      await renderer.root.find((node) => node.type === 'button' && node.props.title === 'Resume Recording')
        .props.onClick();
    });
    expect(toastCalls.at(-1)).toEqual(['Pause Error', 'resume unavailable', 'error']);

    const copyButton = renderer.root.find(
      (node) => node.type === 'button' && allText(node).trim() === 'Copy'
    );
    await act(async () => {
      await copyButton.props.onClick();
    });
    expect(copiedTexts.at(-1)).toBe('[00:02] You: A saved sentence.');

    await act(async () => {
      await renderer.root.find((node) => node.type === 'button' && allText(node).includes('STOP RECORDING'))
        .props.onClick();
      await renderer.root.find((node) => node.type === 'button' && allText(node).trim() === 'Cancel')
        .props.onClick();
    });
    expect(stopped).toBe(1);
    expect(cancelled).toBe(1);
    act(() => renderer.unmount());
  });

  it('transitions partial row to final in place and toggles Jump to latest on user scroll', () => {
    const scrollBoxMock = {
      scrollHeight: 800,
      scrollTop: 500,
      clientHeight: 300,
    };

    meetingMockState = {
      ...meetingMockState,
      liveTranscript: [],
      interimTranscript: 'First live words',
      interimLine: {
        segmentId: 'seg_1',
        sequenceId: 1,
        revision: 1,
        source: 'You',
        time: '00:01',
        text: 'First live words',
      },
      interimLines: [
        {
          segmentId: 'seg_1',
          sequenceId: 1,
          revision: 1,
          source: 'You',
          time: '00:01',
          text: 'First live words',
        },
      ],
    };

    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<RecordingScreen />, {
        createNodeMock: (el) => {
          if (el.type === 'div' && typeof el.props.onScroll === 'function') {
            return scrollBoxMock;
          }
          return {};
        },
      });
    });

    const partialRow = renderer.root.findByProps({ 'data-segment-id': 'seg_1' });
    const partialFiber = (partialRow as unknown as { _fiber?: unknown })._fiber;
    expect(partialRow.props['data-segment-status']).toBe('partial');
    expect(allText(partialRow)).toContain('[00:01]');
    expect(allText(partialRow)).toContain('First live words');
    expect(renderer.root.findAllByProps({ 'data-testid': 'live-caret' })).toHaveLength(1);
    expect(scrollBoxMock.scrollTop).toBe(800);

    // Finalize seg_1: exact same DOM node stays mounted
    meetingMockState = {
      ...meetingMockState,
      liveTranscript: [
        {
          id: 'seg_1',
          time: '00:01',
          text: 'First live words completed.',
          sequenceId: 1,
          revision: 2,
          startMs: 1000,
          endMs: 3000,
          isPartial: false,
        },
      ],
      interimTranscript: '',
      interimLine: null,
      interimLines: [],
    };
    act(() => renderer.update(<RecordingScreen />));

    const finalRow = renderer.root.findByProps({ 'data-segment-id': 'seg_1' });
    expect((finalRow as unknown as { _fiber?: unknown })._fiber).toBe(partialFiber);
    expect(finalRow.props['data-segment-status']).toBe('final');
    expect(allText(finalRow)).toContain('First live words completed.');
    expect(renderer.root.findAllByProps({ 'data-testid': 'live-caret' })).toHaveLength(0);

    // Simulate scrolling up far from bottom -> Jump to latest button appears
    const scrollable = renderer.root.find(
      (n) => typeof n.props.onScroll === 'function'
    );
    scrollBoxMock.scrollTop = 100; // 800 - 100 - 300 = 400 >= 48
    act(() => {
      scrollable.props.onScroll();
    });
    const jumpBtn = renderer.root.find(
      (n) => n.type === 'button' && allText(n).includes('Jump to latest')
    );
    expect(jumpBtn).toBeDefined();

    // Clicking Jump to latest snaps scrollTop to bottom and hides the button
    act(() => {
      jumpBtn.props.onClick();
    });
    expect(scrollBoxMock.scrollTop).toBe(800);
    expect(
      renderer.root.findAll((n) => n.type === 'button' && allText(n).includes('Jump to latest'))
    ).toHaveLength(0);

    act(() => renderer.unmount());
  });
});
