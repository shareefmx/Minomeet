// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { validateMeetingTitle } from '../../src/utils/titleValidator';
import { api } from '../../src/services/api';
import { Meeting } from '../../src/types/meeting';

// Setup mock localStorage for headless test environment
const storageStore: Record<string, string> = {};
const mockLocalStorage = {
  getItem: (key: string) => storageStore[key] || null,
  setItem: (key: string, val: string) => { storageStore[key] = String(val); },
  removeItem: (key: string) => { delete storageStore[key]; },
  clear: () => {
    for (const k of Object.keys(storageStore)) {
      delete storageStore[k];
    }
  }
};

let prevWindow: unknown;
let prevLocalStorage: unknown;

describe('Import & Title Synchronization Regression Suite', () => {
  beforeEach(() => {
    prevWindow = (globalThis as any).window;
    prevLocalStorage = (globalThis as any).localStorage;
    (globalThis as any).window = { localStorage: mockLocalStorage };
    (globalThis as any).localStorage = mockLocalStorage;
    mockLocalStorage.clear();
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

  describe('Title Validator & Sanitizer', () => {
    it('collapses internal whitespace and strips control characters', () => {
      const result = validateMeetingTitle('\x00\x1b  shareef   \t\n  meeting  \x7f');
      expect(result.valid).toBe(true);
      expect(result.title).toBe('shareef meeting');
    });

    it('rejects empty or whitespace-only titles', () => {
      const result = validateMeetingTitle('   \t\n  ');
      expect(result.valid).toBe(false);
      expect(result.title).toBe('');
      expect(result.error).toContain('cannot be empty');
    });

    it('enforces 120 character limit', () => {
      const longTitle = 'A'.repeat(150);
      const result = validateMeetingTitle(longTitle);
      expect(result.valid).toBe(false);
      expect(result.title.length).toBe(120);
      expect(result.error).toContain('120 characters');
    });

    it('accepts valid alphanumeric, unicode, and punctuated titles', () => {
      const result = validateMeetingTitle('Sprint 42: Frontend & AI Sync (Q4 Roadmap) 🚀');
      expect(result.valid).toBe(true);
      expect(result.title).toBe('Sprint 42: Frontend & AI Sync (Q4 Roadmap) 🚀');
    });
  });

  describe('Meeting Update Integrity & Non-Overwriting', () => {
    it('preserves existing transcript, duration, and title when saving summary', async () => {
      const meetingId = 'm-test-101';
      const initialMeeting: Meeting = {
        id: meetingId,
        title: 'shareef',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        duration: '14:32',
        transcript: [
          { id: 't-1', time: '00:00', speaker: 'Speaker 1', text: 'Discussing the release roadmap.' }
        ],
        summary: undefined,
        summaryStatus: 'generating'
      };

      // Store initial meeting
      mockLocalStorage.setItem('minomeet_meetings_store', JSON.stringify([initialMeeting]));

      // Update with summary only (title not specified in updates)
      const mockSummary = {
        title: 'shareef',
        date: '2026-11-25',
        attendees: ['Speaker 1'],
        summary: 'Executive summary content',
        keyDecisions: ['Approved roadmap'],
        actionItems: [],
        discussionHighlights: [],
        nextSteps: [],
        template: 'Standard',
        language: 'English',
        modelUsed: 'test-model',
        generatedAt: new Date().toISOString()
      };

      const updated = await api.updateMeeting(meetingId, {
        summary: mockSummary,
        summaryStatus: 'completed'
      });

      // Verification: title must remain 'shareef', NOT revert to 'Meeting'
      expect(updated.title).toBe('shareef');
      // Duration must remain '14:32', NOT reset to '00:00'
      expect(updated.duration).toBe('14:32');
      // Transcript lines must remain intact, NOT wiped to empty
      expect(updated.transcript?.length).toBe(1);
      expect(updated.transcript?.[0].text).toBe('Discussing the release roadmap.');
      expect(updated.summaryStatus).toBe('completed');
    });

    it('preserves existing custom title when updating other metadata', async () => {
      const meetingId = 'm-test-102';
      const initialMeeting: Meeting = {
        id: meetingId,
        title: 'Client Demo & Feedback',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        duration: '08:15',
        transcript: [{ id: 't-2', time: '00:01', text: 'Hello' }],
        isPinned: false
      };

      mockLocalStorage.setItem('minomeet_meetings_store', JSON.stringify([initialMeeting]));

      const updated = await api.updateMeeting(meetingId, { isPinned: true });
      expect(updated.title).toBe('Client Demo & Feedback');
      expect(updated.isPinned).toBe(true);
      expect(updated.duration).toBe('08:15');
      expect(updated.transcript?.length).toBe(1);
    });

    it('immediately updates title when user renames or names the meeting', async () => {
      const meetingId = 'm-test-103';
      const initialMeeting: Meeting = {
        id: meetingId,
        title: 'Meeting 2026-11-25',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        duration: '05:00',
        transcript: [{ id: 't-3', time: '00:02', text: 'Kickoff notes' }]
      };

      mockLocalStorage.setItem('minomeet_meetings_store', JSON.stringify([initialMeeting]));

      const updated = await api.updateMeeting(meetingId, { title: 'shareef design review' });
      expect(updated.title).toBe('shareef design review');
      expect(updated.duration).toBe('05:00');
      expect(updated.transcript?.length).toBe(1);
    });
  });

  describe('Isolation Between Multiple Meetings', () => {
    it('maintains completely separate records for two imported meetings', async () => {
      const meetingA: Meeting = {
        id: 'meeting-a-1',
        title: 'First Meeting',
        createdAt: '2026-11-25T10:00:00Z',
        updatedAt: '2026-11-25T10:00:00Z',
        duration: '10:00',
        transcript: [{ id: 't-4', time: '00:00', text: 'Topic A' }]
      };

      const meetingB: Meeting = {
        id: 'meeting-b-2',
        title: 'Second Meeting',
        createdAt: '2026-11-25T10:05:00Z',
        updatedAt: '2026-11-25T10:05:00Z',
        duration: '04:20',
        transcript: [{ id: 't-5', time: '00:00', text: 'Topic B' }]
      };

      mockLocalStorage.setItem('minomeet_meetings_store', JSON.stringify([meetingA, meetingB]));

      // Update meeting A
      await api.updateMeeting('meeting-a-1', { title: 'Updated First Meeting' });

      // Verify meeting B is untouched
      const raw = mockLocalStorage.getItem('minomeet_meetings_store');
      const list: Meeting[] = JSON.parse(raw || '[]');
      const storedA = list.find(m => m.id === 'meeting-a-1');
      const storedB = list.find(m => m.id === 'meeting-b-2');

      expect(storedA?.title).toBe('Updated First Meeting');
      expect(storedB?.title).toBe('Second Meeting');
      expect(storedB?.duration).toBe('04:20');
      expect(storedB?.transcript?.[0].text).toBe('Topic B');
    });
  });
});
