// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { afterEach, describe, expect, it, beforeEach } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import {
  api,
  stripApiKeysFromSettings,
  validateClientEndpointUrl,
  validateSafeExternalUrl,
} from '../../src/services/api';
import {
  renderMomDocumentHtml,
  sanitizeHexColor,
} from '../../src/utils/momDocumentRenderer';
import type { AppSettings, MOMTemplate } from '../../src/types/meeting';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

describe('Security Controls & Sanitization', () => {
  it('sanitizeHexColor allows valid hex colors and neutralizes CSS injection payloads', () => {
    expect(sanitizeHexColor('#2563eb')).toBe('#2563eb');
    expect(sanitizeHexColor(' #0f172a ')).toBe('#0f172a');
    expect(sanitizeHexColor('#abc')).toBe('#abc');
    expect(sanitizeHexColor('#11223344')).toBe('#11223344');

    // Injection payloads fall back safely
    expect(sanitizeHexColor('#2563eb; background: url(https://evil.test)')).toBe('#2563eb');
    expect(sanitizeHexColor('red" onclick="alert(1)')).toBe('#2563eb');
    expect(sanitizeHexColor('<script>alert(1)</script>')).toBe('#2563eb');
    expect(sanitizeHexColor(undefined)).toBe('#2563eb');
  });

  it('renderMomDocumentHtml escapes HTML/XSS in meeting fields and template metadata', () => {
    const template: MOMTemplate = {
      id: 'custom-xss',
      name: '<script>alert(1)</script>',
      description: 'XSS test',
      category: 'Custom',
      promptInstructions: 'Extract security items.',
      accentColor: '#ff0000; position:fixed; background:url(javascript:alert(1))',
      sections: [
        { id: 'summary', title: 'Executive Summary', type: 'text' },
        { id: 'decisions', title: 'Key Decisions', type: 'bullets' },
        {
          id: 'actions',
          title: 'Action Items',
          type: 'table',
          columns: ['Task', 'Owner', 'Due', 'Status'],
        },
      ],
    };

    const html = renderMomDocumentHtml(template, {
      title: '<img src=x onerror=alert(1)>Q3 Sync',
      date: '2026-12-07',
      duration: '05:00',
      participants: ['Alice <script>'],
      summary: {
        executiveSummary: 'Summary with <script>evil()</script>',
        keyDecisions: ['Decision <svg onload=alert(1)>'],
        discussionHighlights: [],
        actionItems: [
          {
            id: '1',
            task: 'Patch <b>XSS</b> & validate inputs',
            owner: 'Bob <script>',
            due: 'Friday',
            status: 'Pending',
          },
        ],
        nextSteps: [],
      },
    });

    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).not.toContain('<img src=x onerror=alert(1)>');
    expect(html).not.toContain('<svg onload=alert(1)>');
    expect(html).not.toContain('url(javascript:alert(1))');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;Q3 Sync');
    expect(html).toContain('#2563eb');
  });

  it('validateSafeExternalUrl only permits valid https URLs', () => {
    expect(validateSafeExternalUrl('https://www.minomeet.in/download/')).toBe(
      'https://www.minomeet.in/download/'
    );
    expect(validateSafeExternalUrl('javascript:alert(1)')).toBeNull();
    expect(validateSafeExternalUrl('data:text/html,<script>1</script>')).toBeNull();
    expect(validateSafeExternalUrl('file:///etc/passwd')).toBeNull();
    expect(validateSafeExternalUrl('http://example.com')).toBeNull();
    expect(validateSafeExternalUrl('')).toBeNull();
    expect(validateSafeExternalUrl('not-a-url')).toBeNull();
  });

  it('validateClientEndpointUrl enforces HTTPS remotely, allows loopback HTTP, and blocks SSRF targets', () => {
    expect(validateClientEndpointUrl('http://localhost:11434/')).toBe('http://localhost:11434');
    expect(validateClientEndpointUrl('http://127.0.0.1:8000/v1/')).toBe('http://127.0.0.1:8000/v1');
    expect(validateClientEndpointUrl('https://llm.internal.example/v1')).toBe(
      'https://llm.internal.example/v1'
    );

    expect(() => validateClientEndpointUrl('http://api.openai.com/v1')).toThrow();
    expect(() => validateClientEndpointUrl('https://user:pass@api.openai.com/v1')).toThrow();
    expect(() => validateClientEndpointUrl('http://169.254.169.254/latest/meta-data')).toThrow();
    expect(() => validateClientEndpointUrl('https://metadata.google.internal')).toThrow();
    expect(() => validateClientEndpointUrl('http://0.0.0.0:11434')).toThrow();
    expect(() => validateClientEndpointUrl('ftp://example.com')).toThrow();
  });

  it('stripApiKeysFromSettings removes plaintext apiKey secrets while preserving model metadata', () => {
    const rawSettings = {
      activeAIProvider: 'openai',
      selectedModel: 'gpt-4o',
      summaryLanguage: 'en',
      aiProviders: {
        openai: {
          apiKey: 'sk-live-secret-should-never-export',
          selectedModel: 'gpt-4o',
          status: 'connected',
        },
        custom: {
          apiKey: 'secret-token-123',
          baseUrl: 'https://llm.internal.example/v1',
          selectedModel: 'qwen',
          status: 'connected',
        },
      },
    } as unknown as AppSettings;

    const cleaned = stripApiKeysFromSettings(rawSettings);
    expect((cleaned.aiProviders?.openai as any)?.apiKey).toBeUndefined();
    expect(cleaned.aiProviders?.openai?.selectedModel).toBe('gpt-4o');
    expect((cleaned.aiProviders?.custom as any)?.apiKey).toBeUndefined();
    expect(cleaned.aiProviders?.custom?.baseUrl).toBe('https://llm.internal.example/v1');
    // Original object untouched
    expect((rawSettings.aiProviders?.openai as any)?.apiKey).toBe(
      'sk-live-secret-should-never-export'
    );
  });
});

describe('Meeting CRUD, Search, Export Backup & Error Handling', () => {
  const prevWindow = (globalThis as any).window;
  const prevLocalStorage = (globalThis as any).localStorage;

  beforeEach(() => {
    const store = createMemoryStorage();
    (globalThis as any).window = {
      localStorage: store,
      navigator: {},
    };
    (globalThis as any).localStorage = store;
  });

  afterEach(() => {
    if (prevWindow === undefined) {
      Reflect.deleteProperty(globalThis, 'window');
    } else {
      (globalThis as any).window = prevWindow;
    }
    if (prevLocalStorage === undefined) {
      Reflect.deleteProperty(globalThis, 'localStorage');
    } else {
      (globalThis as any).localStorage = prevLocalStorage;
    }
  });

  it('creates, searches, renames, isolates, exports safely, and deletes meetings', async () => {
    const m1 = await api.createMeeting({
      title: 'Architecture Security Review',
      transcript: [{ id: 't1', time: '00:01', speaker: 'Alice', text: 'Verify OpenSSF criteria.' }],
      duration: '04:12',
    });
    const m2 = await api.createMeeting({
      title: 'Product Roadmap Sync',
      transcript: [{ id: 't2', time: '00:02', speaker: 'Bob', text: 'Ship v0.1.30 Linux build.' }],
      duration: '02:30',
    });

    const listed = await api.getMeetings();
    expect(listed.length).toBe(2);

    // Search across meeting titles and transcripts
    const query = 'openssf';
    const searchHits = listed.filter(
      (m) =>
        m.title.toLowerCase().includes(query) ||
        m.transcript.some((line) => line.text.toLowerCase().includes(query))
    );
    expect(searchHits.some((m) => m.id === m1.id)).toBe(true);
    expect(searchHits.some((m) => m.id === m2.id)).toBe(false);

    // Rename without overwriting second meeting
    await api.updateMeeting(m1.id, { title: 'Security Compliance Review' });
    const updated1 = await api.getMeeting(m1.id);
    const untouched2 = await api.getMeeting(m2.id);
    expect(updated1?.title).toBe('Security Compliance Review');
    expect(untouched2?.title).toBe('Product Roadmap Sync');

    // Backup export strips API keys
    await api.updateSettings({
      activeAIProvider: 'openai',
      aiProviders: {
        openai: {
          apiKey: 'sk-secret-value-never-in-backup',
          selectedModel: 'gpt-4o',
          status: 'connected',
        },
      } as any,
    });
    const backupJson = await api.exportBackup();
    expect(backupJson).not.toContain('sk-secret-value-never-in-backup');
    const parsedBackup = JSON.parse(backupJson);
    expect(parsedBackup.totalMeetings).toBe(2);

    // Restore rejects malformed JSON safely
    const badRestore = await api.restoreBackup('{not-valid-json');
    expect(badRestore.success).toBe(false);

    // Delete removes target meeting only
    await api.deleteMeeting(m1.id);
    const remaining = await api.getMeetings();
    expect(remaining.length).toBe(1);
    expect(remaining[0].id).toBe(m2.id);
  });

  it('rejects unsafe external URLs when invoking openExternalUrl', async () => {
    await expect(api.openExternalUrl('javascript:alert(1)')).rejects.toThrow(
      'Blocked unsafe external URL scheme'
    );
  });

  it('guards macOS-only system_audio_backend in recording_preferences tests and keeps globalThis.window writable in test suites', () => {
    const repoRoot = path.resolve(import.meta.dir, '../../..');
    const recPrefs = fs.readFileSync(
      path.join(repoRoot, 'frontend/src-tauri/src/audio/recording_preferences.rs'),
      'utf8'
    );
    const testMod = recPrefs.slice(recPrefs.indexOf('#[cfg(test)]'));
    const unguardedMatches = testMod
      .split('\n')
      .filter((l, i, arr) => l.includes('.system_audio_backend') && !arr.slice(Math.max(0, i - 3), i + 1).some((p) => p.includes('target_os = "macos"')));
    expect(unguardedMatches.length).toBe(0);

    const testFiles = [
      'frontend/tests/components/device-selection.test.tsx',
      'frontend/tests/lib/summary-language-preferences.test.js',
    ];
    for (const rel of testFiles) {
      const content = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
      if (content.includes('defineProperty(globalThis')) {
        expect(content).toContain('writable: true');
      }
    }
  });
});
