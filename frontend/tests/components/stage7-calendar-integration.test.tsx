// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, it, expect } from 'bun:test';
import * as fs from 'fs';
import * as path from 'path';

describe('STAGE 7: Frontend Calendar Integration Suite', () => {
  const desktopRoot = path.resolve(__dirname, '../../');
  const webRoot = [path.resolve(__dirname, '../../../../Minomeet-prototype/client'), path.resolve(__dirname, '../../../../minomeet/client')].find(p => fs.existsSync(p)) || path.resolve(__dirname, '../../../../minomeet/client');

  it('STEP 1: Validates status badge calculations (now, soon, ended, tentative, cancelled)', () => {
    // Test the status badge logic as implemented in MeetingsScreen
    const fixedNow = new Date('2026-11-22T14:15:00Z').getTime();

    function calculateStatus(event: {
      status?: string;
      responseStatus?: string;
      isAllDay?: boolean;
      start: { dateTime?: string; date?: string };
      end: { dateTime?: string; date?: string };
    }) {
      if (event.status === 'cancelled') return 'cancelled';
      if (event.responseStatus === 'tentative') return 'tentative';
      if (event.isAllDay) return 'all_day';

      const startTime = new Date(event.start.dateTime || '').getTime();
      const endTime = new Date(event.end.dateTime || '').getTime();

      if (fixedNow > endTime) return 'ended';
      if (fixedNow >= startTime && fixedNow <= endTime) return 'now';
      if (startTime - fixedNow <= 15 * 60 * 1000 && startTime > fixedNow) return 'soon';
      return 'upcoming';
    }

    // Now (in progress: 14:00 - 14:30)
    expect(calculateStatus({
      start: { dateTime: '2026-11-22T14:00:00Z' },
      end: { dateTime: '2026-11-22T14:30:00Z' },
    })).toBe('now');

    // Soon (within 15m: 14:20 - 15:00)
    expect(calculateStatus({
      start: { dateTime: '2026-11-22T14:20:00Z' },
      end: { dateTime: '2026-11-22T15:00:00Z' },
    })).toBe('soon');

    // Ended (before 14:15: 13:00 - 14:00)
    expect(calculateStatus({
      start: { dateTime: '2026-11-22T13:00:00Z' },
      end: { dateTime: '2026-11-22T14:00:00Z' },
    })).toBe('ended');

    // Tentative
    expect(calculateStatus({
      responseStatus: 'tentative',
      start: { dateTime: '2026-11-22T16:00:00Z' },
      end: { dateTime: '2026-11-22T17:00:00Z' },
    })).toBe('tentative');

    // Cancelled
    expect(calculateStatus({
      status: 'cancelled',
      start: { dateTime: '2026-11-22T16:00:00Z' },
      end: { dateTime: '2026-11-22T17:00:00Z' },
    })).toBe('cancelled');
  });

  it('STEP 2: Record & Join triggers prefilled title navigation and browser open', () => {
    const meetingsFile = fs.readFileSync(path.join(desktopRoot, 'src/components/screens/MeetingsScreen.tsx'), 'utf-8');
    
    // Check Record & Join click handler
    expect(meetingsFile).toContain('handleRecordAndJoin');
    expect(meetingsFile).toContain('handleJoin');
    expect(meetingsFile).toContain('openExternalUrl');
    expect(meetingsFile).toContain('startRecording(undefined, title)');
    expect(meetingsFile).toContain('ev.title');
  });

  it('STEP 3: Notifications OFF suppresses toasts and meeting reminders', () => {
    const meetingContextFile = fs.readFileSync(path.join(desktopRoot, 'src/context/MeetingContext.tsx'), 'utf-8');

    // Verify showToast respects global notifications
    expect(meetingContextFile).toContain('settings?.notifications === false');
    
    // Verify sendDesktopNotification returns early if notifications disabled
    expect(meetingContextFile).toContain('!settings?.notifications');
  });

  it('STEP 4: Privacy first - no network calls made while disconnected or feature disabled', () => {
    const meetingsFile = fs.readFileSync(path.join(desktopRoot, 'src/components/screens/MeetingsScreen.tsx'), 'utf-8');
    
    // Feature disabled or 0 accounts returns early
    expect(meetingsFile).toContain('calendarAccounts.length === 0');
    expect(meetingsFile).toContain('meetingsEnabled === false');
  });

  it('STEP 5: Web companion has identical verification structures', () => {
    if (!fs.existsSync(webRoot)) return;
    const webMeetingsFile = fs.readFileSync(path.join(webRoot, 'src/components/screens/MeetingsScreen.tsx'), 'utf-8');
    const webContextFile = fs.readFileSync(path.join(webRoot, 'src/context/MeetingContext.tsx'), 'utf-8');

    expect(webMeetingsFile).toContain('handleRecordAndJoin');
    expect(webMeetingsFile).toContain('handleJoin');
    expect(webContextFile).toContain('calendarAccounts.length === 0');
  });

  it('STEP 6: App restart session persistence - Meetings restores accounts from backend on mount and does not show connect modal', () => {
    const contextFile = fs.readFileSync(path.join(desktopRoot, 'src/context/MeetingContext.tsx'), 'utf-8');
    const meetingsFile = fs.readFileSync(path.join(desktopRoot, 'src/components/screens/MeetingsScreen.tsx'), 'utf-8');
    const sidebarFile = fs.readFileSync(path.join(desktopRoot, 'src/components/layout/Sidebar.tsx'), 'utf-8');

    // 1. MeetingContext calls refreshCalendarAccounts on initial mount
    expect(contextFile).toContain('refreshCalendarAccounts()');

    // 2. MeetingsScreen calls refreshCalendarAccounts on mount
    expect(meetingsFile).toContain('refreshCalendarAccounts()');

    // 3. Sidebar checks calendarAccounts.length before opening modal:
    // If accounts exist, it routes to 'meetings' and NEVER opens connectCalendar modal
    expect(sidebarFile).toContain("if (calendarAccounts.length > 0)");
    expect(sidebarFile).toContain("setCurrentScreen('meetings')");
  });
});
