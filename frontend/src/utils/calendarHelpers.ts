// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { api } from '../services/api';
import { AudioCaptureMode, CalendarEvent, CalendarPreferences } from '../types/meeting';

export type TodayEventTiming = 'live' | 'soon' | 'upcoming' | 'all_day' | 'ended';

export interface TodayEventTimingInfo {
  status: TodayEventTiming;
  minutesUntilStart: number;
}

export interface TodayQuickMeetingsSelection {
  visibleEvents: CalendarEvent[];
  totalCount: number;
  upcomingCount: number;
  liveCount: number;
}

/**
 * Formats an ISO timestamp according to the user's calendar time format preference.
 */
export function formatCalendarEventTime(
  isoString: string,
  timeFormat?: CalendarPreferences['timeFormat']
): string {
  try {
    const d = new Date(isoString);
    if (Number.isNaN(d.getTime())) return isoString;
    if (timeFormat === '24h') {
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
    }
    if (timeFormat === '12h') {
      return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12: true });
    }
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  } catch {
    return isoString;
  }
}

/**
 * Computes local midnight-to-midnight ISO bounds for a given calendar day.
 */
export function getCalendarDayBounds(date: Date = new Date()): { fromIso: string; toIso: string } {
  const dayStart = new Date(date);
  dayStart.setHours(0, 0, 0, 0);
  const dayEnd = new Date(date);
  dayEnd.setHours(23, 59, 59, 999);
  return {
    fromIso: dayStart.toISOString(),
    toIso: dayEnd.toISOString(),
  };
}

/**
 * Classifies whether an event is live now, starting soon (<= 15m), upcoming, all-day, or ended.
 */
export function getTodayEventTiming(
  ev: Pick<CalendarEvent, 'start' | 'end' | 'isAllDay'>,
  now: Date = new Date()
): TodayEventTimingInfo {
  if (ev.isAllDay) {
    return { status: 'all_day', minutesUntilStart: 0 };
  }

  const nowMs = now.getTime();
  const startMs = new Date(ev.start).getTime();
  const endMs = new Date(ev.end).getTime();

  if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
    return { status: 'upcoming', minutesUntilStart: 0 };
  }

  if (nowMs >= startMs && nowMs <= endMs) {
    return { status: 'live', minutesUntilStart: 0 };
  }

  if (nowMs > endMs) {
    return { status: 'ended', minutesUntilStart: -1 };
  }

  const minutesUntilStart = Math.max(0, Math.round((startMs - nowMs) / 60000));
  if (minutesUntilStart <= 15) {
    return { status: 'soon', minutesUntilStart };
  }

  return { status: 'upcoming', minutesUntilStart };
}

const TIMING_PRIORITY: Record<TodayEventTiming, number> = {
  live: 0,
  soon: 1,
  upcoming: 2,
  all_day: 3,
  ended: 4,
};

/**
 * Filters, prioritizes (live -> starting soon -> upcoming -> all-day -> ended),
 * and caps today's events for the compact Home quick section.
 */
export function selectTodayQuickMeetings(
  events: CalendarEvent[],
  prefs?: Partial<CalendarPreferences>,
  now: Date = new Date(),
  maxItems = 4
): TodayQuickMeetingsSelection {
  const showCancelled = prefs?.showCancelled !== false;
  const showAllDay = prefs?.showAllDay !== false;

  const filtered = events.filter((ev) => {
    if (!showCancelled && ev.status === 'cancelled') return false;
    if (!showAllDay && ev.isAllDay) return false;
    return true;
  });

  let liveCount = 0;
  let upcomingCount = 0;

  const annotated = filtered.map((ev) => {
    const timing = getTodayEventTiming(ev, now);
    if (timing.status === 'live') liveCount += 1;
    if (timing.status === 'live' || timing.status === 'soon' || timing.status === 'upcoming') {
      upcomingCount += 1;
    }
    return { ev, timing };
  });

  annotated.sort((a, b) => {
    const prioDiff = TIMING_PRIORITY[a.timing.status] - TIMING_PRIORITY[b.timing.status];
    if (prioDiff !== 0) return prioDiff;

    const aStart = new Date(a.ev.start).getTime() || 0;
    const bStart = new Date(b.ev.start).getTime() || 0;
    // Ended meetings: show most recently ended first; active/upcoming: chronological
    if (a.timing.status === 'ended') {
      return bStart - aStart;
    }
    return aStart - bStart;
  });

  return {
    visibleEvents: annotated.slice(0, maxItems).map((item) => item.ev),
    totalCount: filtered.length,
    upcomingCount,
    liveCount,
  };
}

export function formatJoinProviderLabel(provider?: CalendarEvent['joinProvider']): string {
  switch (provider) {
    case 'meet':
      return 'Google Meet';
    case 'teams':
      return 'Teams';
    case 'zoom':
      return 'Zoom';
    case 'webex':
      return 'Webex';
    default:
      return 'Video Call';
  }
}

export async function openCalendarJoinUrl(url?: string, askBeforeJoin?: boolean): Promise<boolean> {
  if (!url || !url.startsWith('https://')) return false;
  if (askBeforeJoin && typeof window !== 'undefined') {
    const confirmed = window.confirm(`Open meeting link in your browser?\n\n${url}`);
    if (!confirmed) return false;
  }
  await api.openExternalUrl(url);
  return true;
}

export async function startRecordingAndJoinCalendarUrl(
  startRecording: (sourceType?: AudioCaptureMode, initialTitle?: string) => Promise<void>,
  title: string,
  url?: string
): Promise<void> {
  await startRecording(undefined, title);
  if (url && url.startsWith('https://')) {
    setTimeout(() => {
      api.openExternalUrl(url);
    }, 500);
  }
}
