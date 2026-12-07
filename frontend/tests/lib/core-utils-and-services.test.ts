// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'bun:test';
import {
  calculateUniformSummaryProgress,
  estimateSummaryGenerationMs,
  isLocalAiProvider,
  loadTimingHistory,
  recordSummaryGenerationTiming,
} from '../../src/utils/summaryProgress';
import {
  buildGmailUrl,
  buildMailto,
  buildOutlookPersonalUrl,
  buildOutlookWorkUrl,
  buildWebmailUrls,
  isAllowedWebmailUrl,
  isUrlTruncated,
  truncateBodyForWebmail,
} from '../../src/utils/mailLinks';
import {
  formatCalendarEventTime,
  formatJoinProviderLabel,
  getCalendarDayBounds,
  getTodayEventTiming,
  selectTodayQuickMeetings,
} from '../../src/utils/calendarHelpers';
import type { CalendarEvent } from '../../src/types/meeting';

describe('Summary Progress Estimation & Timing History', () => {
  it('distinguishes local AI providers vs cloud providers cleanly', () => {
    expect(isLocalAiProvider('builtin-ai')).toBe(true);
    expect(isLocalAiProvider('ollama')).toBe(true);
    expect(isLocalAiProvider('Built-In Neural AI (Local)')).toBe(true);
    expect(isLocalAiProvider('')).toBe(true);
    expect(isLocalAiProvider('openai')).toBe(false);
    expect(isLocalAiProvider('anthropic')).toBe(false);
  });

  it('estimates duration from previous timing, stored history, or transcript length', () => {
    expect(
      estimateSummaryGenerationMs({
        provider: 'openai',
        modelId: 'gpt-4o',
        transcriptChars: 1500,
        previousMeetingGenMs: 14_200,
      })
    ).toBe(14_200);

    expect(
      estimateSummaryGenerationMs({
        provider: 'openai',
        modelId: 'gpt-4o',
        transcriptChars: 2400,
        history: {
          'openai:gpt-4o': { durationMs: 10_000, transcriptChars: 1200, updatedAt: Date.now() },
        },
      })
    ).toBe(20_000);

    const localDefault = estimateSummaryGenerationMs({
      provider: 'builtin-ai',
      transcriptChars: 1000,
    });
    expect(localDefault).toBeGreaterThanOrEqual(12_000);
  });

  it('records blended timing history safely into localStorage and advances monotonic progress', () => {
    const store = new Map<string, string>();
    const prevStorage = (globalThis as any).localStorage;
    try {
      (globalThis as any).localStorage = {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
      };

      recordSummaryGenerationTiming({
        provider: 'groq',
        modelId: 'llama-3.3',
        durationMs: 4000,
        transcriptChars: 1000,
      });
      const hist1 = loadTimingHistory();
      expect(hist1['groq:llama-3.3'].durationMs).toBe(4000);

      recordSummaryGenerationTiming({
        provider: 'groq',
        modelId: 'llama-3.3',
        durationMs: 8000,
        transcriptChars: 2000,
      });
      const hist2 = loadTimingHistory();
      expect(hist2['groq:llama-3.3'].durationMs).toBe(6600);

      // Ignore implausible timing samples (< 1500ms or > 300s)
      recordSummaryGenerationTiming({
        provider: 'groq',
        modelId: 'llama-3.3',
        durationMs: 500,
        transcriptChars: 100,
      });
      expect(loadTimingHistory()['groq:llama-3.3'].durationMs).toBe(6600);
    } finally {
      (globalThis as any).localStorage = prevStorage;
    }

    expect(calculateUniformSummaryProgress(0, 10_000)).toBe(1);
    expect(calculateUniformSummaryProgress(5_000, 10_000)).toBe(49);
    expect(calculateUniformSummaryProgress(10_500, 10_000)).toBe(98);
    expect(calculateUniformSummaryProgress(15_000, 10_000)).toBe(99);
  });
});

describe('Follow-Up Webmail & Mailto Link Builders', () => {
  it('validates allowed HTTPS webmail hosts strictly', () => {
    expect(isAllowedWebmailUrl('https://mail.google.com/mail/?view=cm')).toBe(true);
    expect(isAllowedWebmailUrl('https://outlook.office.com/mail/deeplink/compose')).toBe(true);
    expect(isAllowedWebmailUrl('https://outlook.live.com/mail/0/deeplink/compose')).toBe(true);
    expect(isAllowedWebmailUrl('http://mail.google.com/mail')).toBe(false);
    expect(isAllowedWebmailUrl('https://evil.example.com/mail')).toBe(false);
    expect(isAllowedWebmailUrl('not a url')).toBe(false);
  });

  it('builds Gmail, Outlook Work, Outlook Personal, and mailto URLs cleanly and truncates long bodies safely', () => {
    const gmail = buildGmailUrl({
      to: 'team@example.com',
      cc: 'lead@example.com',
      subject: 'Meeting Notes',
      body: 'Summary line 1\r\nLine 2',
    });
    expect(gmail.startsWith('https://mail.google.com/mail/')).toBe(true);
    expect(gmail).toContain('to=team%40example.com');
    expect(gmail).toContain('cc=lead%40example.com');

    const work = buildOutlookWorkUrl({ subject: 'Sync', body: 'Hello' });
    const personal = buildOutlookPersonalUrl({ subject: 'Sync', body: 'Hello' });
    expect(work.startsWith('https://outlook.office.com/')).toBe(true);
    expect(personal.startsWith('https://outlook.live.com/')).toBe(true);

    const bundled = buildWebmailUrls('Follow up', 'Body text');
    expect(bundled.gmail).toContain('Follow%20up');
    expect(bundled.outlook).toContain('Follow%20up');
    expect(bundled.outlookWork).toContain('Follow%20up');

    const longBody = Array.from({ length: 120 }, (_, i) => `Action item ${i}: complete milestone cleanly`).join('\n');
    const truncated = truncateBodyForWebmail('https://mail.google.com/mail/?view=cm', 'body', longBody, 450);
    expect(truncated.truncated).toBe(true);
    expect(isUrlTruncated(truncated.truncatedBody)).toBe(true);

    const mailto = buildMailto({
      to: 'alice@example.com',
      cc: 'bob@example.com',
      subject: 'Minutes',
      body: 'A'.repeat(2200),
    });
    expect(mailto.startsWith('mailto:alice%40example.com?')).toBe(true);
    expect(isUrlTruncated(mailto)).toBe(true);
  });
});

describe('Calendar Helpers Timing, Filtering & Join Labels', () => {
  it('classifies live, starting soon, upcoming, all-day, and ended events and orders today quick meetings', () => {
    const now = new Date('2026-12-07T10:00:00Z');
    const bounds = getCalendarDayBounds(now);
    expect(new Date(bounds.fromIso).getTime()).toBeLessThan(new Date(bounds.toIso).getTime());

    const events: CalendarEvent[] = [
      {
        id: 'ended-1',
        accountId: 'acc',
        provider: 'google',
        title: 'Early Standup',
        start: '2026-12-07T08:00:00Z',
        end: '2026-12-07T08:30:00Z',
        isAllDay: false,
        status: 'confirmed',
        attendeesCount: 3,
      },
      {
        id: 'live-1',
        accountId: 'acc',
        provider: 'google',
        title: 'Live Design Review',
        start: '2026-12-07T09:45:00Z',
        end: '2026-12-07T10:30:00Z',
        isAllDay: false,
        status: 'confirmed',
        attendeesCount: 4,
        joinProvider: 'meet',
      },
      {
        id: 'soon-1',
        accountId: 'acc',
        provider: 'microsoft',
        title: 'Sprint Sync',
        start: '2026-12-07T10:10:00Z',
        end: '2026-12-07T10:40:00Z',
        isAllDay: false,
        status: 'confirmed',
        attendeesCount: 2,
        joinProvider: 'teams',
      },
      {
        id: 'cancelled-1',
        accountId: 'acc',
        provider: 'google',
        title: 'Cancelled Sync',
        start: '2026-12-07T11:00:00Z',
        end: '2026-12-07T11:30:00Z',
        isAllDay: false,
        status: 'cancelled',
        attendeesCount: 1,
      },
    ];

    expect(getTodayEventTiming(events[1], now).status).toBe('live');
    expect(getTodayEventTiming(events[2], now)).toEqual({ status: 'soon', minutesUntilStart: 10 });
    expect(getTodayEventTiming(events[0], now).status).toBe('ended');

    const selected = selectTodayQuickMeetings(events, { showCancelled: false }, now, 4);
    expect(selected.totalCount).toBe(3);
    expect(selected.liveCount).toBe(1);
    expect(selected.upcomingCount).toBe(2);
    expect(selected.visibleEvents.map((e) => e.id)).toEqual(['live-1', 'soon-1', 'ended-1']);

    expect(formatJoinProviderLabel('meet')).toBe('Google Meet');
    expect(formatJoinProviderLabel('teams')).toBe('Teams');
    expect(formatJoinProviderLabel('zoom')).toBe('Zoom');
    expect(formatJoinProviderLabel('webex')).toBe('Webex');
    expect(formatJoinProviderLabel(undefined)).toBe('Video Call');

    expect(formatCalendarEventTime('not-a-date')).toBe('not-a-date');
    expect(formatCalendarEventTime('2026-12-07T10:00:00Z', '24h').length).toBeGreaterThan(2);
    expect(formatCalendarEventTime('2026-12-07T10:00:00Z', '12h').length).toBeGreaterThan(2);
  });
});
