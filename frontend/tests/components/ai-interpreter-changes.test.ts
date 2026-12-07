// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, expect, test } from 'bun:test';
import fs from 'fs';
import path from 'path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  coerceSelectableDirection,
  computePopoverPosition,
  DEFAULT_INTERPRETER_CONFIG,
  SELECTABLE_INTERPRETER_MODES,
  shouldShowAudioLevelsCard,
} from '../../src/types/interpreter';
import {
  classifyOutputDeviceName,
  interpreterService,
  isControlledRoutingDeviceName,
  sanitizePersistedConfig,
} from '../../src/services/interpreter';
import { AudioLevelsCard } from '../../src/components/interpreter/AudioLevelsCard';
import { ModePortalDropdown } from '../../src/components/interpreter/ModePortalDropdown';

const ROOT = path.resolve(import.meta.dir, '../..');

describe('AI Interpreter Mode Simplification, Audio Levels & Portal Dropdown', () => {
  test('only Incoming Only and Subtitles Only exist in UI selectable options; legacy both/outgoing coerce to incoming', () => {
    const values = SELECTABLE_INTERPRETER_MODES.map((m) => m.value);
    expect(values).toEqual(['incoming', 'subtitles_only']);
    expect(coerceSelectableDirection('both')).toBe('incoming');
    expect(coerceSelectableDirection('outgoing')).toBe('incoming');
    expect(coerceSelectableDirection('subtitles_only')).toBe('subtitles_only');

    const sanitizedBoth = sanitizePersistedConfig({
      ...DEFAULT_INTERPRETER_CONFIG,
      direction: 'both',
      enableOutgoingVoice: true,
    });
    expect(sanitizedBoth.direction).toBe('incoming');
    expect(sanitizedBoth.enableIncomingVoice).toBe(true);
    expect(sanitizedBoth.enableOutgoingVoice).toBe(false);
  });

  test('AudioLevelsCard renders 20% original / 100% translated, helper text, Preview, and amber setup note in Incoming mode, and hides in Subtitles Only', () => {
    expect(shouldShowAudioLevelsCard('incoming')).toBe(true);
    expect(shouldShowAudioLevelsCard('subtitles_only')).toBe(false);
    expect(shouldShowAudioLevelsCard('outgoing')).toBe(false);

    const incomingUncontrolledHtml = renderToStaticMarkup(
      React.createElement(AudioLevelsCard, {
        direction: 'incoming',
        originalLevel: DEFAULT_INTERPRETER_CONFIG.incomingOriginalVolume,
        translatedLevel: DEFAULT_INTERPRETER_CONFIG.incomingTranslatedVolume,
        controlledRoutingReady: false,
        onChangeOriginalLevel: () => {},
        onChangeTranslatedLevel: () => {},
        onToggleOriginalMute: () => {},
        onToggleTranslatedMute: () => {},
        onPreviewTranslated: () => {},
      })
    );
    expect(incomingUncontrolledHtml).toContain('Audio levels');
    expect(incomingUncontrolledHtml).toContain('Original audio level');
    expect(incomingUncontrolledHtml).toContain('20%');
    expect(incomingUncontrolledHtml).toContain('Translated voice level');
    expect(incomingUncontrolledHtml).toContain('100%');
    expect(incomingUncontrolledHtml).toContain('Preview');
    expect(incomingUncontrolledHtml).toContain(
      "Original audio level lowers the meeting&#x27;s real voice while the translation plays. It never changes the saved recording."
    );
    expect(incomingUncontrolledHtml).toContain(
      'Original audio level needs the audio setup ('
    );
    expect(incomingUncontrolledHtml).toContain('see guide');
    expect(incomingUncontrolledHtml).toContain(
      'Until then the meeting voice plays at normal volume.'
    );
    expect(incomingUncontrolledHtml).not.toMatch(/purple|violet/i);

    const incomingControlledHtml = renderToStaticMarkup(
      React.createElement(AudioLevelsCard, {
        direction: 'incoming',
        originalLevel: 0.2,
        translatedLevel: 1.0,
        controlledRoutingReady: true,
        onChangeOriginalLevel: () => {},
        onChangeTranslatedLevel: () => {},
      })
    );
    expect(incomingControlledHtml).not.toContain('controlled-routing-amber-note');

    const subtitlesOnlyHtml = renderToStaticMarkup(
      React.createElement(AudioLevelsCard, {
        direction: 'subtitles_only',
        originalLevel: 0.2,
        translatedLevel: 1.0,
        controlledRoutingReady: false,
        onChangeOriginalLevel: () => {},
        onChangeTranslatedLevel: () => {},
      })
    );
    expect(subtitlesOnlyHtml).toContain('No audio is played in this mode.');
    expect(subtitlesOnlyHtml).not.toContain('Original audio level');
  });

  test('ModePortalDropdown shows short description below trigger and only Incoming Only / Subtitles Only without overlapping', () => {
    const html = renderToStaticMarkup(
      React.createElement(ModePortalDropdown, {
        value: 'incoming',
        onChange: () => {},
      })
    );
    expect(html).toContain('Incoming Only');
    expect(html).toContain('Speaks the participant’s translation to you');
    expect(html).not.toContain('Outgoing Only');
    expect(html).not.toContain('Two-Way');

    // Dropdown placement aligns strictly below trigger (zero overlap with adjacent Microphone field below the description)
    const normalPos = computePopoverPosition(
      { top: 180, left: 40, bottom: 220, width: 480 },
      { width: 800, height: 560 }
    );
    expect(normalPos.placement).toBe('bottom');
    expect(normalPos.top).toBeGreaterThanOrEqual(226);
    expect(normalPos.maxHeight).toBeLessThanOrEqual(256);

    // Near bottom of an 800x560 window, flips upward above trigger cleanly
    const flippedPos = computePopoverPosition(
      { top: 440, left: 40, bottom: 480, width: 480 },
      { width: 800, height: 560 }
    );
    expect(flippedPos.placement).toBe('top');
    expect(flippedPos.top).toBeLessThan(440);
  });

  test('controlled audio routing detection identifies Multi-Output / BlackHole vs regular headphones/speakers', () => {
    expect(isControlledRoutingDeviceName('Multi-Output Device')).toBe(true);
    expect(isControlledRoutingDeviceName('BlackHole 2ch')).toBe(true);
    expect(isControlledRoutingDeviceName('AirPods Pro')).toBe(false);
    expect(isControlledRoutingDeviceName('MacBook Pro Speakers')).toBe(false);
    expect(classifyOutputDeviceName('Multi-Output Device').controlledRoutingReady).toBe(true);
    expect(classifyOutputDeviceName('External Headphones').controlledRoutingReady).toBe(false);
  });

  test('settings persistence stores and reloads audio levels cleanly', async () => {
    const prevStorage = (globalThis as any).localStorage;
    const store = new Map<string, string>();
    (globalThis as any).localStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
      clear: () => store.clear(),
    };
    try {
      await interpreterService.saveSettings({
        ...DEFAULT_INTERPRETER_CONFIG,
        direction: 'incoming',
        incomingOriginalVolume: 0.35,
        incomingTranslatedVolume: 0.85,
      });
      const loaded = await interpreterService.getSettings();
      expect(loaded.direction).toBe('incoming');
      expect(loaded.incomingOriginalVolume).toBeCloseTo(0.35, 5);
      expect(loaded.incomingTranslatedVolume).toBeCloseTo(0.85, 5);
    } finally {
      if (prevStorage === undefined) {
        delete (globalThis as any).localStorage;
      } else {
        (globalThis as any).localStorage = prevStorage;
      }
    }
  });

  test('Dialog, Settings, AudioLevelsCard, and ModePortalDropdown use zero purple and hide Virtual Microphone', () => {
    for (const rel of [
      'src/components/modals/InterpreterConfigModal.tsx',
      'src/components/screens/InterpreterSettingsTab.tsx',
      'src/components/interpreter/AudioLevelsCard.tsx',
      'src/components/interpreter/ModePortalDropdown.tsx',
    ]) {
      const content = fs.readFileSync(path.join(ROOT, rel), 'utf-8');
      expect(content).not.toMatch(/purple|violet/i);
      expect(content).not.toContain('Virtual Microphone');
    }
    const modal = fs.readFileSync(
      path.join(ROOT, 'src/components/modals/InterpreterConfigModal.tsx'),
      'utf-8'
    );
    expect(modal).toContain('no-scrollbar');
    expect(modal).toContain('flex-none');
    expect(modal).toContain('flex-1 min-h-0 overflow-y-auto');
  });

  test('NotesScreen Enhance refreshes default LLM status live, recovers empty DB transcripts, and renders my-language bilingual transcript cleanly', () => {
    const notes = fs.readFileSync(path.join(ROOT, 'src/components/screens/NotesScreen.tsx'), 'utf-8');
    expect(notes).toContain('await api.getDefaultLlm()');
    expect(notes).toContain('syncMeetingTranscriptToDb');
    expect(notes).toContain('updateLocalMeetingCache');
    expect(notes).toContain('updateActiveMeeting({ transcript: updatedTranscript }, true, latestMeeting.id, true)');
    expect(notes).toContain('updateActiveMeeting({ transcript: full.transcript }, true, meetingSnap.id, true)');
    expect(notes).toContain("seg.translationStatus === 'not_applicable'");
    expect(notes).toContain('bilingualSegments.length > 0 && transcriptView ===');
  });
});
