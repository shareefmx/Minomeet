// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, expect, test } from 'bun:test';
import fs from 'fs';
import path from 'path';
import { INTERPRETER_BETA_NOTICES } from '../../src/types/interpreter';

const ROOT = path.resolve(import.meta.dir, '../..');

describe('M4: Simplified AI Interpreter (Beta) Settings Tab & Notices', () => {
  test('SettingsTab union and SettingsScreen keep all existing tabs plus AI Interpreter (Beta)', () => {
    const meetingTypes = fs.readFileSync(path.join(ROOT, 'src/types/meeting.ts'), 'utf-8');
    expect(meetingTypes).toContain("'interpreter'");

    const settingsScreen = fs.readFileSync(
      path.join(ROOT, 'src/components/screens/SettingsScreen.tsx'),
      'utf-8'
    );
    expect(settingsScreen).toContain("id: 'interpreter'");
    expect(settingsScreen).toContain("badge: 'Beta'");
    expect(settingsScreen).toContain('<InterpreterSettingsTab');
  });

  test('InterpreterSettingsTab displays read-only Engines line and synced Audio Levels controls without outgoing/virtual-mic controls', () => {
    const tab = fs.readFileSync(
      path.join(ROOT, 'src/components/screens/InterpreterSettingsTab.tsx'),
      'utf-8'
    );
    expect(tab).toContain('Speech recognition: {FIXED_SPEECH_RECOGNITION_LABEL}');
    expect(tab).toContain('ModePortalDropdown');
    expect(tab).toContain('AudioLevelsCard');
    expect(tab).not.toContain('Outgoing Original Gain');
    expect(tab).not.toContain('Outgoing Translated Gain');
    expect(tab).not.toContain('Test Virtual Mic');
    expect(tab).not.toContain('Virtual Microphone');
    expect(tab).toContain('Pitch');
    expect(tab).toContain('Speed');
    expect(tab).toContain('Test Microphone');
    expect(tab).toContain('Test Speaker');
    expect(tab).toContain('Test Translated Audio');
    expect(tab).toContain('Save original audio');
    expect(tab).toContain('Save translated audio');
    expect(tab).toContain('Reset');
    expect(tab).toContain('INTERPRETER_BETA_NOTICES.languagesFooter');
    expect(INTERPRETER_BETA_NOTICES.languagesFooter).toContain('Indian languages and Japanese');
  });

  test('RecordingScreen renders compact info icon popover, live measured delay indicator, and incoming controls only', () => {
    const rec = fs.readFileSync(
      path.join(ROOT, 'src/components/screens/RecordingScreen.tsx'),
      'utf-8'
    );
    expect(rec).toContain('live-interpreter-info-popover');
    expect(rec).toContain('live-measured-delay-pill');
    expect(rec).toContain('Mute Voice');
    expect(rec).not.toContain('Mute Out');
    expect(rec).not.toContain('<AudioLevelsCard');
  });
});
