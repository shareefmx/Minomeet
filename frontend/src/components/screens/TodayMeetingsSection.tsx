// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { getErrorMessage, isAbortError } from '@/utils/errors';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useMeeting } from '../../context/MeetingContext';
import { api } from '../../services/api';
import { CalendarEvent } from '../../types/meeting';
import {
  formatCalendarEventTime,
  formatJoinProviderLabel,
  getCalendarDayBounds,
  getTodayEventTiming,
  openCalendarJoinUrl,
  selectTodayQuickMeetings,
  startRecordingAndJoinCalendarUrl,
} from '../../utils/calendarHelpers';
import {
  CalendarDays,
  RefreshCw,
  ArrowRight,
  ExternalLink,
  Video,
  Users,
  User,
  Radio,
  AlertTriangle,
  Clock,
} from 'lucide-react';

const MAX_QUICK_MEETINGS = 4;

interface TodayMeetingsSectionProps {
  headerAction?: React.ReactNode;
}

export const TodayMeetingsSection: React.FC<TodayMeetingsSectionProps> = ({ headerAction }) => {
  const {
    calendarAccounts,
    settings,
    openModal,
    setCurrentScreen,
    startRecording,
  } = useMeeting();

  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState<Date>(() => new Date());

  const meetingsEnabled = settings?.calendarPreferences?.meetingsEnabled !== false;
  const isConnected = calendarAccounts.length > 0;
  const reconnectNeededCount = calendarAccounts.filter((a) => a.status === 'reconnect_needed').length;

  const loadTodayEvents = useCallback(
    async (showSpinner = false) => {
      if (!isConnected || !meetingsEnabled) {
        setEvents([]);
        setFetchError(null);
        return;
      }

      if (showSpinner) setIsLoading(true);
      setFetchError(null);

      try {
        const { fromIso, toIso } = getCalendarDayBounds(new Date());
        const fetched = await api.fetchCalendarEvents(fromIso, toIso);
        setEvents(fetched);
      } catch (err: unknown) {
        console.warn('Failed to fetch today calendar events for Home:', err);
        setFetchError(getErrorMessage(err) || 'Unable to load calendar events.');
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [isConnected, meetingsEnabled]
  );

  useEffect(() => {
    loadTodayEvents(true);
  }, [loadTodayEvents]);

  // Refresh on window focus & update relative "Now" / "In Xm" badges every minute
  useEffect(() => {
    if (!isConnected || !meetingsEnabled) return;

    const onFocus = () => {
      setNowTick(new Date());
      loadTodayEvents(false);
    };

    const tickInterval = setInterval(() => {
      setNowTick(new Date());
    }, 60 * 1000);

    window.addEventListener('focus', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      clearInterval(tickInterval);
    };
  }, [isConnected, meetingsEnabled, loadTodayEvents]);

  const { visibleEvents, totalCount, upcomingCount, liveCount } = useMemo(
    () =>
      selectTodayQuickMeetings(
        events,
        settings?.calendarPreferences,
        nowTick,
        MAX_QUICK_MEETINGS
      ),
    [events, settings?.calendarPreferences, nowTick]
  );

  if (!meetingsEnabled) {
    return null;
  }

  const timeFormat = settings?.calendarPreferences?.timeFormat;
  const askBeforeJoin = settings?.calendarPreferences?.askBeforeJoin;
  const showRecordAndJoin = settings?.calendarPreferences?.showRecordAndJoin !== false;

  const handleManualRefresh = () => {
    setIsRefreshing(true);
    setNowTick(new Date());
    loadTodayEvents(false);
  };

  return (
    <section aria-label="Today's Meetings">
      {/* Header Row */}
      <div className="flex items-center justify-between gap-2 mb-3.5">
        <div className="flex items-center gap-2 min-w-0">
          <CalendarDays className="w-4 h-4 text-[#2563eb] flex-none" />
          <h2 className="text-base font-extrabold text-[#111827] truncate">
            Today&apos;s Meetings
          </h2>

          {isConnected && liveCount > 0 && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#f0fdf4] text-[#15803d] border border-[#bbf7d0] text-[11px] font-bold flex-none">
              <span className="w-1.5 h-1.5 rounded-full bg-[#22c55e] animate-pulse" />
              <span>{liveCount} live</span>
            </span>
          )}

          {isConnected && liveCount === 0 && upcomingCount > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-[#eff6ff] text-[#1d4ed8] border border-[#bfdbfe] text-[11px] font-bold flex-none">
              {upcomingCount} upcoming
            </span>
          )}

          {isConnected && totalCount > 0 && liveCount === 0 && upcomingCount === 0 && (
            <span className="px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 text-[11px] font-semibold flex-none">
              {totalCount} today
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap justify-end">
          {headerAction}
          {isConnected && (
            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={isRefreshing || isLoading}
              className="p-1.5 rounded-lg border border-[#e5e7eb] bg-white hover:bg-[#f8fafc] text-[#6b7280] hover:text-[#111827] transition cursor-pointer disabled:opacity-50"
              title="Refresh today's schedule"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-[#2563eb]' : ''}`} />
            </button>
          )}
          <button
            type="button"
            onClick={() => (isConnected ? setCurrentScreen('meetings') : openModal('connectCalendar'))}
            className="text-xs font-bold text-[#2563eb] hover:text-[#1d4ed8] inline-flex items-center gap-1 py-1 px-2 rounded-lg hover:bg-[#eff6ff] transition cursor-pointer"
          >
            <span>{isConnected ? 'Open Meetings' : 'Connect'}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* State 1: No Calendar Connected */}
      {!isConnected && (
        <div className="bg-white border border-[#e5e7eb] rounded-xl p-4 sm:p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#eff6ff] border border-[#dbeafe] text-[#2563eb] flex items-center justify-center flex-none">
              <CalendarDays className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-[#111827]">
                Connect your calendar to see today&apos;s meetings
              </h3>
              <p className="text-xs text-[#6b7280] mt-0.5">
                View your schedule right here and join or record calls in one click. Data stays on this device.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => openModal('connectCalendar')}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#2563eb] hover:bg-[#1d4ed8] text-white text-xs font-bold shadow-xs transition cursor-pointer flex-none"
          >
            <span>Connect Calendar</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* State 2: Initial Loading Skeleton */}
      {isConnected && isLoading && events.length === 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {[0, 1].map((idx) => (
            <div
              key={idx}
              className="bg-white border border-[#e5e7eb] rounded-xl p-4 shadow-sm animate-pulse space-y-2.5"
            >
              <div className="h-3.5 w-28 bg-[#eff6ff] rounded" />
              <div className="h-4 w-48 bg-gray-100 rounded" />
              <div className="h-3 w-32 bg-gray-100 rounded" />
            </div>
          ))}
        </div>
      )}

      {/* State 3: Fetch Error or Reconnect Needed when empty */}
      {isConnected && !isLoading && (fetchError || reconnectNeededCount > 0) && events.length === 0 && (
        <div className="bg-amber-50/70 border border-amber-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-amber-800">
            <AlertTriangle className="w-4 h-4 text-amber-600 flex-none" />
            <span>
              {reconnectNeededCount > 0
                ? 'Your calendar session needs to be reconnected to sync today’s meetings.'
                : fetchError}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setCurrentScreen('meetings')}
            className="text-xs font-bold text-amber-900 bg-white border border-amber-200 hover:bg-amber-100/60 px-3 py-1.5 rounded-lg transition cursor-pointer flex-none self-start sm:self-auto"
          >
            Open Meetings
          </button>
        </div>
      )}

      {/* State 4: Connected & No Meetings Today */}
      {isConnected && !isLoading && !fetchError && reconnectNeededCount === 0 && totalCount === 0 && (
        <div className="bg-white border border-[#e5e7eb] rounded-xl p-4 sm:p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#f8fafc] border border-[#e5e7eb] text-[#6b7280] flex items-center justify-center flex-none">
              <Clock className="w-4 h-4" />
            </div>
            <div>
              <p className="text-sm font-bold text-[#111827]">No meetings scheduled for today</p>
              <p className="text-xs text-[#6b7280]">
                Your calendar is clear for today. Check upcoming days in Meetings anytime.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setCurrentScreen('meetings')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#e5e7eb] bg-white hover:bg-[#f8fafc] text-[#374151] text-xs font-bold transition cursor-pointer flex-none self-start sm:self-auto"
          >
            <span>View schedule</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* State 5: Today's Meetings Quick Cards */}
      {isConnected && visibleEvents.length > 0 && (
        <div className="space-y-2.5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {visibleEvents.map((ev) => {
              const timing = getTodayEventTiming(ev, nowTick);
              const isEnded = timing.status === 'ended';
              const accentClass =
                timing.status === 'live'
                  ? 'bg-[#22c55e]'
                  : timing.status === 'soon'
                  ? 'bg-[#f59e0b]'
                  : isEnded
                  ? 'bg-gray-300'
                  : 'bg-[#2563eb]';

              return (
                <div
                  key={`${ev.accountId}-${ev.id}`}
                  className={`relative overflow-hidden bg-white border rounded-xl p-4 pl-5 shadow-sm hover:shadow-md transition flex flex-col justify-between gap-3 ${
                    timing.status === 'live'
                      ? 'border-[#bbf7d0] hover:border-[#86efac]'
                      : isEnded
                      ? 'border-[#e5e7eb] opacity-75'
                      : 'border-[#e5e7eb] hover:border-[#bfdbfe]'
                  }`}
                >
                  {/* Left Timing Accent Bar */}
                  <div className={`absolute left-0 top-0 bottom-0 w-1 ${accentClass}`} />

                  <div className="space-y-1.5 min-w-0">
                    {/* Top Row: Time & Live/Soon/Ended Badge */}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#374151] flex items-center gap-1.5 truncate">
                        <Clock className="w-3.5 h-3.5 text-[#2563eb] flex-none" />
                        {ev.isAllDay ? (
                          <span>All Day</span>
                        ) : (
                          <span>
                            {formatCalendarEventTime(ev.start, timeFormat)} –{' '}
                            {formatCalendarEventTime(ev.end, timeFormat)}
                          </span>
                        )}
                      </span>

                      {timing.status === 'live' && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#f0fdf4] text-[#15803d] border border-[#bbf7d0] text-[10px] font-extrabold uppercase tracking-wide flex-none">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#22c55e] animate-pulse" />
                          <span>Live now</span>
                        </span>
                      )}
                      {timing.status === 'soon' && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-bold flex-none">
                          {timing.minutesUntilStart <= 1 ? 'Starting now' : `In ${timing.minutesUntilStart}m`}
                        </span>
                      )}
                      {timing.status === 'ended' && (
                        <span className="px-2 py-0.5 rounded-full bg-gray-100 text-gray-500 text-[10px] font-semibold flex-none">
                          Ended
                        </span>
                      )}
                    </div>

                    {/* Title */}
                    <h3 className="text-sm font-bold text-[#111827] truncate" title={ev.title}>
                      {ev.title}
                    </h3>

                    {/* Metadata */}
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#6b7280]">
                      {ev.joinProvider && (
                        <span className="inline-flex items-center gap-1 font-semibold px-2 py-0.5 rounded-full bg-[#eff6ff] text-[#2563eb] border border-[#dbeafe]">
                          <Video className="w-3 h-3" />
                          <span>{formatJoinProviderLabel(ev.joinProvider)}</span>
                        </span>
                      )}
                      {ev.organizer && (
                        <span className="inline-flex items-center gap-1 truncate max-w-[150px]">
                          <User className="w-3 h-3 text-gray-400 flex-none" />
                          <span className="truncate">{ev.organizer}</span>
                        </span>
                      )}
                      {ev.attendeesCount > 0 && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-gray-100 text-gray-600">
                          <Users className="w-3 h-3" />
                          <span>{ev.attendeesCount}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Quick Actions */}
                  <div className="flex items-center justify-end gap-2 pt-2.5 border-t border-[#f3f4f6]">
                    {ev.joinUrl ? (
                      <>
                        {showRecordAndJoin && (
                          <button
                            type="button"
                            onClick={() =>
                              startRecordingAndJoinCalendarUrl(startRecording, ev.title, ev.joinUrl)
                            }
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold transition cursor-pointer"
                            title="Start recording meeting and open video call"
                          >
                            <span className="w-2 h-2 rounded-full bg-rose-600 animate-pulse" />
                            <span>Record &amp; Join</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openCalendarJoinUrl(ev.joinUrl, askBeforeJoin)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2563eb] hover:bg-[#1d4ed8] text-white text-xs font-bold shadow-2xs transition cursor-pointer"
                          title="Open meeting link"
                        >
                          <span>Join</span>
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => startRecording(undefined, ev.title)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-200 bg-gray-50 hover:bg-gray-100 text-gray-700 text-xs font-semibold transition cursor-pointer"
                        title="Start recording this meeting"
                      >
                        <Radio className="w-3.5 h-3.5 text-rose-500" />
                        <span>Record</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {totalCount > visibleEvents.length && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setCurrentScreen('meetings')}
                className="text-xs font-semibold text-[#2563eb] hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <span>View all {totalCount} meetings today</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
