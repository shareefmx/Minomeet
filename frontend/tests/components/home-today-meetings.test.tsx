// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, it, expect } from 'bun:test';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { CalendarEvent } from '../../src/types/meeting';
import {
  formatJoinProviderLabel,
  getCalendarDayBounds,
  getTodayEventTiming,
  selectTodayQuickMeetings,
} from '../../src/utils/calendarHelpers';

const makeEvent = (overrides: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: 'ev-1',
  accountId: 'acc-1',
  provider: 'google',
  title: 'Daily Standup',
  start: '2026-11-28T10:00:00.000Z',
  end: '2026-11-28T10:30:00.000Z',
  isAllDay: false,
  attendeesCount: 4,
  status: 'confirmed',
  ...overrides,
});

describe('Home Quick Section: Today Meetings', () => {
  it('prioritizes live, starting soon, upcoming, all-day, and ended events accurately', () => {
    const now = new Date('2026-11-28T10:15:00.000Z');
    const events: CalendarEvent[] = [
      makeEvent({
        id: 'ended-early',
        title: 'Early Breakfast',
        start: '2026-11-28T07:00:00.000Z',
        end: '2026-11-28T07:30:00.000Z',
      }),
      makeEvent({
        id: 'later',
        title: 'Design Review',
        start: '2026-11-28T13:00:00.000Z',
        end: '2026-11-28T14:00:00.000Z',
      }),
      makeEvent({
        id: 'all-day',
        title: 'Company Summit',
        start: '2026-11-28T00:00:00.000Z',
        end: '2026-11-28T23:59:59.000Z',
        isAllDay: true,
      }),
      makeEvent({
        id: 'soon',
        title: '1:1 Check-in',
        start: '2026-11-28T10:25:00.000Z',
        end: '2026-11-28T10:55:00.000Z',
      }),
      makeEvent({
        id: 'live',
        title: 'Live Architecture Sync',
        start: '2026-11-28T10:00:00.000Z',
        end: '2026-11-28T10:45:00.000Z',
      }),
    ];

    const result = selectTodayQuickMeetings(events, {}, now, 4);
    expect(result.totalCount).toBe(5);
    expect(result.liveCount).toBe(1);
    expect(result.upcomingCount).toBe(3); // live + soon + later
    expect(result.visibleEvents.map((e) => e.id)).toEqual([
      'live',
      'soon',
      'later',
      'all-day',
    ]);
  });

  it('respects showCancelled and showAllDay preferences', () => {
    const now = new Date('2026-11-28T08:00:00.000Z');
    const events: CalendarEvent[] = [
      makeEvent({ id: 'cancelled', status: 'cancelled' }),
      makeEvent({ id: 'allday', isAllDay: true }),
      makeEvent({
        id: 'active',
        start: '2026-11-28T09:00:00.000Z',
        end: '2026-11-28T09:30:00.000Z',
      }),
    ];

    const res = selectTodayQuickMeetings(
      events,
      { showCancelled: false, showAllDay: false },
      now,
      4
    );
    expect(res.totalCount).toBe(1);
    expect(res.visibleEvents[0].id).toBe('active');
  });

  it('classifies timing status correctly across live, soon, upcoming, all_day, and ended', () => {
    const now = new Date('2026-11-28T10:00:00.000Z');
    expect(
      getTodayEventTiming(
        makeEvent({ start: '2026-11-28T09:45:00.000Z', end: '2026-11-28T10:15:00.000Z' }),
        now
      ).status
    ).toBe('live');

    const soon = getTodayEventTiming(
      makeEvent({ start: '2026-11-28T10:10:00.000Z', end: '2026-11-28T10:40:00.000Z' }),
      now
    );
    expect(soon.status).toBe('soon');
    expect(soon.minutesUntilStart).toBe(10);

    expect(
      getTodayEventTiming(
        makeEvent({ start: '2026-11-28T11:30:00.000Z', end: '2026-11-28T12:00:00.000Z' }),
        now
      ).status
    ).toBe('upcoming');

    expect(
      getTodayEventTiming(
        makeEvent({ start: '2026-11-28T08:00:00.000Z', end: '2026-11-28T09:00:00.000Z' }),
        now
      ).status
    ).toBe('ended');

    expect(getTodayEventTiming(makeEvent({ isAllDay: true }), now).status).toBe('all_day');
  });

  it('computes local day bounds spanning 24h window and formats join providers cleanly', () => {
    const bounds = getCalendarDayBounds(new Date(2026, 10, 28, 15, 30, 0));
    expect(new Date(bounds.toIso).getTime() - new Date(bounds.fromIso).getTime()).toBe(
      24 * 60 * 60 * 1000 - 1
    );
    expect(formatJoinProviderLabel('meet')).toBe('Google Meet');
    expect(formatJoinProviderLabel('teams')).toBe('Teams');
    expect(formatJoinProviderLabel('zoom')).toBe('Zoom');
    expect(formatJoinProviderLabel(undefined)).toBe('Video Call');
  });

  it('HomeScreen embeds TodayMeetingsSection and contains zero purple or violet styling', () => {
    const homeCode = readFileSync(
      resolve(__dirname, '../../src/components/screens/HomeScreen.tsx'),
      'utf8'
    );
    const sectionCode = readFileSync(
      resolve(__dirname, '../../src/components/screens/TodayMeetingsSection.tsx'),
      'utf8'
    );

    expect(homeCode).toContain('<TodayMeetingsSection');
    expect(homeCode).toContain('headerAction={');
    expect(sectionCode).toContain('{headerAction}');
    expect(sectionCode).toContain("Today&apos;s Meetings");
    expect(sectionCode).toContain("openModal('connectCalendar')");
    expect(sectionCode).toContain("setCurrentScreen('meetings')");
    expect(sectionCode).toContain('openCalendarJoinUrl');
    expect(sectionCode).toContain('startRecordingAndJoinCalendarUrl');
    expect(homeCode).not.toMatch(/purple|violet/i);
    expect(sectionCode).not.toMatch(/purple|violet/i);
  });
});
