// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { afterAll, afterEach, expect, mock, test } from 'bun:test';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { Event as TauriEvent } from '@tauri-apps/api/event';
const originals = await Promise.all(['@tauri-apps/api/core', '@tauri-apps/api/path', '@tauri-apps/api/event', '../../src/contexts/RecordingStateContext', '../../src/lib/analytics', '../../src/components/ui/tooltip'].map(async path =>
  [path, { ...await import(path) }] as const));
afterAll(() => { for (const [path, exports] of originals) mock.module(path, () => exports); });


let outcome = 'stopped';
let globalStopping = false;
let globalPaused = false;
let globalStarting = false;
let releaseStop: (() => void) | undefined;
const failCommands = new Set<string>();
const listeners = new Map<string, (event: TauriEvent<unknown>) => void>();
const invoke = mock(async (command: string) => {
  if (failCommands.has(command)) throw new Error(`${command} failed`);
  if (command !== 'stop_recording') return true;
  if (outcome === 'pending') {
    await new Promise<void>(resolve => { releaseStop = resolve; });
    return 'stopped';
  }
  if (outcome === 'failure') throw new Error('Save failed');
  return outcome;
});
mock.module('@tauri-apps/api/core', () => ({ invoke }));
mock.module('@tauri-apps/api/path', () => ({ appDataDir: async () => '/tmp' }));
mock.module('@tauri-apps/api/event', () => ({
  listen: async (name: string, callback: (event: TauriEvent<unknown>) => void) => {
    listeners.set(name, callback);
    return () => listeners.delete(name);
  },
}));
mock.module('../../src/contexts/RecordingStateContext', () => ({
  useRecordingState: () => ({ isPaused: globalPaused, isStartingRecording: globalStarting, isStopping: globalStopping }),
}));
mock.module('../../src/lib/analytics', () => ({ default: {
  trackButtonClick: () => {}, trackTranscriptionSuccess: () => {}, trackTranscriptionError: () => {},
} }));
const Container = ({ children }: React.PropsWithChildren) => <div>{children}</div>;
mock.module('../../src/components/ui/tooltip', () => ({
  Tooltip: Container, TooltipTrigger: Container, TooltipContent: Container, TooltipProvider: Container,
}));
const { RecordingControls } = await import('../../src/components/RecordingControls');
let renderer: ReactTestRenderer | undefined;
afterEach(async () => {
  if (renderer) await act(async () => renderer!.unmount());
  renderer = undefined;
  globalPaused = false;
  globalStarting = false;
  globalStopping = false;
  failCommands.clear();
  listeners.clear();
});

for (const result of ['stopped', 'already_stopping', 'not_active']) {
  test(`Stop outcome ${result} only processes the owning shutdown`, async () => {
    outcome = result;
    const postprocess = mock(() => {});
    const initiate = mock(() => {});
    await act(async () => {
      renderer = create(<RecordingControls isRecording barHeights={[]} onRecordingStop={postprocess}
        onRecordingStart={() => {}} onTranscriptReceived={() => {}}
        isRecordingDisabled={false} isParentProcessing={false} onStopInitiated={initiate} />);
    });
    await act(async () => {
      renderer!.root.findAllByType('button')[1].props.onClick();
    });
    if (result === 'stopped') expect(postprocess).toHaveBeenCalledWith(true);
    else expect(postprocess).not.toHaveBeenCalled();
    expect(initiate).toHaveBeenCalledTimes(result === 'stopped' ? 1 : 0);
    expect(JSON.stringify(renderer!.toJSON())).not.toContain('Processing recording...');
  });
}

test('owner completion waits for the native stop and preserves errors', async () => {
  for (const result of ['pending', 'failure']) {
    outcome = result;
    releaseStop = undefined;
    const postprocess = mock(() => {});
    await act(async () => {
      renderer = create(<RecordingControls isRecording barHeights={[]} onRecordingStop={postprocess}
        onRecordingStart={() => {}} onTranscriptReceived={() => {}}
        isRecordingDisabled={false} isParentProcessing={false} />);
    });
    await act(async () => { renderer!.root.findAllByType('button')[1].props.onClick(); });
    if (result === 'pending') {
      expect(postprocess).not.toHaveBeenCalled();
      expect(releaseStop).toBeDefined();
      await act(async () => releaseStop!());
      expect(postprocess).toHaveBeenCalledWith(true);
    } else expect(postprocess).toHaveBeenCalledWith(false);
    await act(async () => renderer!.unmount());
    renderer = undefined;
  }
});

for (const message of [
  'Your saved audio selection needs updating. Choose a device in Recording Settings.',
  'Your saved microphone selection needs updating. Choose a device in Recording Settings.',
  'Your saved system-audio selection needs updating. Choose a device in Recording Settings.',
]) {
  test(`Start preserves migration repair guidance: ${message}`, async () => {
    await act(async () => {
      renderer = create(<RecordingControls isRecording={false} barHeights={[]} onRecordingStop={() => {}}
        onRecordingStart={() => { throw new Error(message); }} onTranscriptReceived={() => {}}
        isRecordingDisabled={false} isParentProcessing={false} />);
    });
    await act(async () => { renderer!.root.findAllByType('button')[0].props.onClick(); });
    expect(JSON.stringify(renderer!.toJSON())).toContain(message);
  });
}

test('global stopping keeps the processing indicator after a losing Stop', async () => {
  outcome = 'already_stopping';
  globalStopping = false;
  const postprocess = mock(() => {});
  const props = { isRecording: true, barHeights: [], onRecordingStop: postprocess,
    onRecordingStart: () => {}, onTranscriptReceived: () => {},
    isRecordingDisabled: false, isParentProcessing: false };
  await act(async () => { renderer = create(<RecordingControls {...props} />); });
  await act(async () => { renderer!.root.findAllByType('button')[1].props.onClick(); });
  globalStopping = true;
  await act(async () => { renderer!.update(<RecordingControls {...props} />); });
  expect(JSON.stringify(renderer!.toJSON())).toContain('Processing recording...');
  expect(postprocess).not.toHaveBeenCalled();
  globalStopping = false;
});

test('pause and resume call the matching native commands and report failures', async () => {
  const originalAlert = Object.getOwnPropertyDescriptor(globalThis, 'alert');
  const alerts: string[] = [];
  Object.defineProperty(globalThis, 'alert', { configurable: true, value: (message: string) => alerts.push(message) });
  try {
    const renderControls = async () => {
      await act(async () => {
        renderer = create(<RecordingControls isRecording barHeights={[]} onRecordingStop={() => {}}
          onRecordingStart={() => {}} onTranscriptReceived={() => {}}
          isRecordingDisabled={false} isParentProcessing={false} />);
      });
      return renderer!.root.findAllByType('button')[0];
    };

    globalPaused = false;
    let control = await renderControls();
    await act(async () => control.props.onClick());
    expect(invoke).toHaveBeenCalledWith('pause_recording');
    await act(async () => renderer!.unmount());
    renderer = undefined;

    failCommands.add('pause_recording');
    control = await renderControls();
    await act(async () => control.props.onClick());
    expect(alerts.at(-1)).toContain('Failed to pause recording');
    await act(async () => renderer!.unmount());
    renderer = undefined;

    failCommands.clear();
    globalPaused = true;
    control = await renderControls();
    await act(async () => control.props.onClick());
    expect(invoke).toHaveBeenCalledWith('resume_recording');
    await act(async () => renderer!.unmount());
    renderer = undefined;

    failCommands.add('resume_recording');
    control = await renderControls();
    await act(async () => control.props.onClick());
    expect(alerts.at(-1)).toContain('Failed to resume recording');
  } finally {
    if (originalAlert) Object.defineProperty(globalThis, 'alert', originalAlert);
    else Reflect.deleteProperty(globalThis, 'alert');
  }
});

test('transcript and structured transcription events notify callers according to phase', async () => {
  const stopped: boolean[] = [];
  const errors: string[] = [];
  await act(async () => {
    renderer = create(<RecordingControls isRecording={false} barHeights={[]} onRecordingStop={value => stopped.push(value ?? false)}
      onRecordingStart={() => {}} onTranscriptReceived={() => {}}
      onTranscriptionError={message => errors.push(message)}
      isRecordingDisabled={false} isParentProcessing={false} />);
  });
  await act(async () => { await Promise.resolve(); });

  await act(async () => listeners.get('transcript-error')?.({ event: 'transcript-error', id: 1, payload: 'legacy decoder failure' }));
  expect(stopped).toEqual([false]);
  expect(errors).toEqual(['legacy decoder failure']);

  await act(async () => listeners.get('transcription-error')?.({ event: 'transcription-error', id: 2, payload: {
    error: 'active decoder failure', userMessage: 'Please select another model', phase: 'active',
  } }));
  expect(stopped).toEqual([false, false]);
  expect(errors).toEqual(['legacy decoder failure']);

  await act(async () => listeners.get('transcription-error')?.({ event: 'transcription-error', id: 3, payload: {
    error: 'download issue', phase: 'setup',
  } }));
  expect(stopped).toEqual([false, false]);
});

test('a global start in progress prevents the local start callback', async () => {
  globalStarting = true;
  const start = mock(() => {});
  await act(async () => {
    renderer = create(<RecordingControls isRecording={false} barHeights={[]} onRecordingStop={() => {}}
      onRecordingStart={start} onTranscriptReceived={() => {}}
      isRecordingDisabled={false} isParentProcessing={false} />);
  });
  const button = renderer!.root.findAllByType('button')[0];
  expect(button.props.disabled).toBe(true);
  await act(async () => button.props.onClick());
  expect(start).not.toHaveBeenCalled();
});

test('maps microphone, system-audio, permission, and unknown start failures to actionable alerts', async () => {
  const cases = [
    { error: 'microphone is unavailable', title: 'Microphone Not Available', detail: 'microphone is connected' },
    { error: 'system audio output unavailable', title: 'System Audio Not Available', detail: 'virtual audio device' },
    { error: 'permission denied', title: 'Permission Required', detail: 'System Settings' },
    { error: 'unexpected failure', title: 'Recording Failed', detail: 'audio device settings' },
  ];

  for (const item of cases) {
    await act(async () => {
      renderer = create(<RecordingControls isRecording={false} barHeights={[]} onRecordingStop={() => {}}
        onRecordingStart={() => { throw new Error(item.error); }} onTranscriptReceived={() => {}}
        isRecordingDisabled={false} isParentProcessing={false} />);
    });
    await act(async () => renderer!.root.findAllByType('button')[0].props.onClick());
    expect(JSON.stringify(renderer!.toJSON())).toContain(item.title);
    expect(JSON.stringify(renderer!.toJSON())).toContain(item.detail);

    const close = renderer!.root.findByProps({ 'aria-label': 'Close alert' });
    await act(async () => close.props.onClick());
    expect(JSON.stringify(renderer!.toJSON())).not.toContain(item.title);
    await act(async () => renderer!.unmount());
    renderer = undefined;
  }
});

test('renders waveform bars with paused styling and fixed paused height', async () => {
  globalPaused = true;
  await act(async () => {
    renderer = create(<RecordingControls isRecording barHeights={['10px', '14px', '18px']} onRecordingStop={() => {}}
      onRecordingStart={() => {}} onTranscriptReceived={() => {}}
      isRecordingDisabled={false} isParentProcessing={false} />);
  });

  const bars = renderer!.root.findAll((node) => typeof node.props.className === 'string' && node.props.className.includes('rounded-full transition-all duration-200'));
  expect(bars).toHaveLength(3);
  expect(bars.every((bar) => bar.props.className.includes('bg-orange-500') && bar.props.style.height === '4px')).toBe(true);
});
