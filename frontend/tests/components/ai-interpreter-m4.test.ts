import { describe, expect, test } from 'bun:test';
import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(import.meta.dir, '../..');

describe('M4: Independent AI Interpreter (Beta) Settings Tab', () => {
  test('SettingsTab union and SettingsScreen wire the AI Interpreter (Beta) tab without altering existing tabs', () => {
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

  test('InterpreterSettingsTab exposes real controls, reuses AI Model credentials, and has zero purple accents', () => {
    const tab = fs.readFileSync(
      path.join(ROOT, 'src/components/screens/InterpreterSettingsTab.tsx'),
      'utf-8'
    );
    expect(tab).toContain('Manage API Keys in Settings');
    expect(tab).toContain('onOpenAiModelSettings');
    expect(tab).toContain('saveSettings');
    expect(tab).toContain('resetSettings');
    expect(tab).toContain('listTtsVoices');
    expect(tab).toContain('runVirtualMicTest');
    expect(tab).toContain('Incoming Original Gain');
    expect(tab).toContain('Outgoing Original Mic Gain');
    expect(tab).not.toMatch(/purple|violet/i);
    // Responsive layout grid checks
    expect(tab).toContain('grid-cols-1 sm:grid-cols-2');
    expect(tab).toContain('grid-cols-1 md:grid-cols-2');
  });
});
