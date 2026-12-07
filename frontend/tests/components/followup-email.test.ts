// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { api } from '../../src/services/api';

const memoryStore: Record<string, string> = {};
const mockStorage = {
  getItem: (key: string) => (key in memoryStore ? memoryStore[key] : null),
  setItem: (key: string, val: string) => {
    memoryStore[key] = String(val);
  },
  removeItem: (key: string) => {
    delete memoryStore[key];
  },
  clear: () => {
    for (const k of Object.keys(memoryStore)) delete memoryStore[k];
  }
};

describe('follow-up email generation (web/non-Tauri fallback)', () => {
  const prevWindow = (globalThis as any).window;
  const prevStorage = (globalThis as any).localStorage;

  beforeEach(() => {
    (globalThis as any).localStorage = mockStorage;
    (globalThis as any).window = prevWindow ? { ...prevWindow, localStorage: mockStorage } : { localStorage: mockStorage };
    mockStorage.clear();
  });

  afterEach(() => {
    if (prevWindow === undefined) delete (globalThis as any).window;
    else (globalThis as any).window = prevWindow;
    if (prevStorage === undefined) delete (globalThis as any).localStorage;
    else (globalThis as any).localStorage = prevStorage;
  });

  it('asks to generate summary first when meeting has no summary and allowTranscriptExcerpt is false', async () => {
    const meeting = await api.createMeeting({
      id: 'email-test-no-sum',
      title: 'Weekly Engineering Sync',
      duration: '05:00',
      transcript: [
        { id: '1', time: '00:01', speaker: 'Alice', text: 'TRANSCRIPT_LINE_SHOULD_NEVER_BE_PASTED' }
      ],
      autoSummarize: false
    });

    const res = await api.generateFollowUpEmail(meeting.id, 'professional', undefined, 0, false);
    expect(res.needsSummary).toBe(true);
    expect(res.body).toBe('');
  });

  it('produces short email (< 180 words, subject < 70 chars) without pasting transcript or MOM headings', async () => {
    const longTranscriptSentence = 'Detailed verbatim conversation about database indexing that must never appear in the email body.';
    const meeting = await api.createMeeting({
      id: 'email-test-with-sum',
      title: 'Architecture Alignment & Deployment Readiness',
      duration: '12:00',
      transcript: [
        { id: '1', time: '00:01', speaker: 'Alice', text: longTranscriptSentence }
      ],
      autoSummarize: false
    });
    await api.updateMeeting(meeting.id, {
      summaryStatus: 'completed',
      summary: {
        title: 'Architecture Alignment & Deployment Readiness',
        date: '2026-11-26',
        attendees: ['Alice', 'Bob'],
        summary: 'Executive overview prose here.',
        keyDecisions: ['D-01: Approved canary rollout before full traffic switch'],
        actionItems: [
          { id: 'a1', owner: 'Bob', task: 'Run staging load test', due: '2026-11-28', notes: '', completed: false }
        ],
        discussionHighlights: ['Reviewed latency metrics'],
        nextSteps: ['Confirm metrics on Friday'],
        template: 'Standard Meeting Notes & MOM',
        language: 'English',
        modelUsed: 'Gemini • gemini-2.5-flash',
        generatedAt: '2026-11-26T10:00:00Z'
      }
    });

    const pro = await api.generateFollowUpEmail(meeting.id, 'professional', undefined, 0, false);
    const con = await api.generateFollowUpEmail(meeting.id, 'concise', undefined, 1, false);

    expect(pro.needsSummary).toBeFalsy();
    expect(pro.subject.length).toBeLessThan(70);
    expect(con.subject.length).toBeLessThan(70);
    expect(pro.subject).not.toBe(con.subject);
    expect(pro.body).not.toContain(longTranscriptSentence);
    expect(pro.body).not.toContain('Executive Summary:');
    expect(pro.body.split(/\s+/).filter(Boolean).length).toBeLessThanOrEqual(180);
  });
});
