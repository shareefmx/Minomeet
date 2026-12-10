// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useMeeting } from '../../context/MeetingContext';
import { resolveDefaultLlmCardState } from '../../utils/defaultLlmCard';
import { api, DefaultLlmStatus } from '../../services/api';
import { TodayMeetingsSection } from './TodayMeetingsSection';
import {
  Mic,
  Upload,
  MessageSquare,
  FileText,
  Clock,
  FileCheck,
  Calendar,
  Sparkles,
  ArrowRight,
  Cpu,
  Cloud,
  MoreVertical,
  Edit3,
  Trash2,
  X
} from 'lucide-react';

interface BuiltInAiDownloadProgressEvent {
  model: string;
  progress: number;
  downloaded_mb?: number;
  total_mb?: number;
  speed_mbps?: number;
  status?: 'downloading' | 'completed' | 'cancelled' | 'error';
}

export const HomeScreen: React.FC = () => {
  const {
    meetings,
    settings,
    startRecording,
    openModal,
    openDeleteModal,
    openRenameModal,
    selectMeeting,
    navigateToAIModelSettings,
    showToast
  } = useMeeting();

  const [openCardMenuId, setOpenCardMenuId] = useState<string | null>(null);
  const [showWelcomeHero, setShowWelcomeHero] = useState<boolean>(true);
  const [summaryDownload, setSummaryDownload] = useState<{
    progress: number;
    downloadedMb: number;
    totalMb: number;
    speedMbps: number;
    status: string;
    model: string;
  } | null>(null);
  const [isSummaryPaused, setIsSummaryPaused] = useState(false);

  // Monitor background summary model download
  useEffect(() => {
    let unmounted = false;
    let unlisten: (() => void) | undefined;

    (async () => {
      try {
        const { listen } = await import('@tauri-apps/api/event');
        unlisten = await listen<BuiltInAiDownloadProgressEvent>('builtin-ai-download-progress', (event) => {
          if (unmounted) return;
          const { model, progress, downloaded_mb, total_mb, speed_mbps, status } = event.payload;
          if (status === 'completed' || progress >= 100) {
            setSummaryDownload(null);
            setIsSummaryPaused(false);
          } else if (status === 'downloading') {
            setSummaryDownload({
              model,
              progress,
              downloadedMb: downloaded_mb ?? 0,
              totalMb: total_mb ?? 2614,
              speedMbps: speed_mbps ?? 0,
              status,
            });
            setIsSummaryPaused(false);
          }
        });
      } catch (e) {
        console.warn('Failed to attach builtin-ai progress listener on Home:', e);
      }
    })();

    return () => {
      unmounted = true;
      if (unlisten) unlisten();
    };
  }, []);

  const handleToggleSummaryDownload = async () => {
    if (!summaryDownload) return;
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      if (isSummaryPaused) {
        setIsSummaryPaused(false);
        await invoke('builtin_ai_download_model', { modelName: summaryDownload.model || 'qwen3.5:4b' });
      } else {
        setIsSummaryPaused(true);
        await invoke('builtin_ai_cancel_download', { modelName: summaryDownload.model || 'qwen3.5:4b' });
      }
    } catch (e) {
      console.error('Failed to toggle summary download on Home:', e);
    }
  };

  // 5-second auto-dismissing welcome hero box on start
  useEffect(() => {
    let timer: NodeJS.Timeout | null = null;
    if (showWelcomeHero) {
      timer = setTimeout(() => {
        setShowWelcomeHero(false);
      }, 5000);
    }
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [showWelcomeHero]);

  // Close dropdown on click outside
  useEffect(() => {
    const handleClickOutside = () => setOpenCardMenuId(null);
    window.addEventListener('click', handleClickOutside);
    return () => window.removeEventListener('click', handleClickOutside);
  }, []);

  // Compute metrics
  const totalMeetings = meetings.length;
  const momConvertedMeetings = meetings.filter(
    m => !!(m.summary && (m.summary.summary || (m.summary.actionItems && m.summary.actionItems.length > 0) || (m.summary.keyDecisions && m.summary.keyDecisions.length > 0)))
  ).length;
  const momConversionRate = totalMeetings > 0 ? Math.round((momConvertedMeetings / totalMeetings) * 100) : 0;

  // Active Default AI Model Resolution via unified ai_provider_store::get_default_llm
  const [defaultLlm, setDefaultLlm] = useState<DefaultLlmStatus | null>(null);
  const [loadingDefaultLlm, setLoadingDefaultLlm] = useState<boolean>(true);
  const repairNotifiedRef = useRef<string | null>(null);

  const refreshDefaultLlm = useCallback(async () => {
    try {
      const res = await api.getDefaultLlm();
      setDefaultLlm(res);
      if (res.repairedNotice && repairNotifiedRef.current !== res.repairedNotice) {
        repairNotifiedRef.current = res.repairedNotice;
        showToast('AI Configuration Repaired', res.repairedNotice, 'info');
      }
    } catch {
      // Keep previous value on transient read error
    } finally {
      setLoadingDefaultLlm(false);
    }
  }, [showToast]);

  useEffect(() => {
    refreshDefaultLlm();
  }, [refreshDefaultLlm, settings]);

  useEffect(() => {
    const handleFocus = () => {
      refreshDefaultLlm();
    };
    const handleChanged = () => {
      refreshDefaultLlm();
    };
    window.addEventListener('focus', handleFocus);
    window.addEventListener('ai-settings-changed', handleChanged);

    let unmounted = false;
    const unlisteners: Array<() => void> = [];
    import('@tauri-apps/api/event')
      .then(async ({ listen }) => {
        const entries = await Promise.all([
          listen('ai-settings-changed', () => {
            if (!unmounted) refreshDefaultLlm();
          }),
          listen('ai-health-updated', () => {
            if (!unmounted) refreshDefaultLlm();
          }),
          listen<{ status?: string }>('builtin-ai-download-progress', (event) => {
            if (
              !unmounted &&
              (event.payload?.status === 'completed' || event.payload?.status === 'ready')
            ) {
              refreshDefaultLlm();
            }
          }),
        ]);
        if (unmounted) {
          entries.forEach((fn) => fn());
        } else {
          unlisteners.push(...entries);
        }
      })
      .catch(() => {});

    return () => {
      unmounted = true;
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('ai-settings-changed', handleChanged);
      unlisteners.forEach((fn) => fn());
    };
  }, [refreshDefaultLlm]);

  const llmCard = resolveDefaultLlmCardState(defaultLlm, loadingDefaultLlm);

  const welcomeOverviewButton = !showWelcomeHero ? (
    <button
      onClick={() => setShowWelcomeHero(true)}
      className="text-xs font-semibold text-[#1d4ed8] hover:text-[#1e40af] flex items-center gap-1.5 py-1 px-2.5 rounded-lg bg-[#eff6ff] hover:bg-[#dbeafe] border border-[#bfdbfe] transition cursor-pointer"
      title="Show welcome banner again"
    >
      <Sparkles className="w-3.5 h-3.5 text-[#2563eb]" />
      <span>Welcome Overview</span>
    </button>
  ) : null;

  return (
    <div className="flex-1 overflow-y-auto no-scrollbar p-4 sm:p-6 lg:p-8 bg-gradient-to-b from-white via-[#fcfdff] to-[#f8fafd]">
      <div className="max-w-5xl mx-auto space-y-6 sm:space-y-8">

        {/* Hero Section */}
        {showWelcomeHero && (
          <div className="relative overflow-hidden rounded-2xl bg-[linear-gradient(135deg,#3b82f6,#1d4ed8)] p-5 sm:p-7 md:p-8 pr-12 text-white shadow-xl animate-in fade-in slide-in-from-top-2 duration-300">
            {/* Close Button in Box Right Top (stays inside box at any width) */}
            <div className="absolute top-3.5 right-3.5 sm:top-4 sm:right-4 z-20">
              <button
                onClick={() => setShowWelcomeHero(false)}
                className="text-white/80 hover:text-white p-1.5 rounded-lg bg-white/10 hover:bg-white/20 transition cursor-pointer flex items-center justify-center backdrop-blur-xs"
                title="Dismiss welcome banner"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="relative z-10 max-w-2xl">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 backdrop-blur-md text-xs font-semibold mb-4 border border-white/20 text-white">
                <Sparkles className="w-3.5 h-3.5 text-yellow-300 flex-none" />
                <span>Next-Gen On-Device &amp; Cloud Meeting Intelligence</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight mb-2">
                Welcome to Minomeet
              </h1>
              <p className="text-xs sm:text-sm text-blue-100 leading-relaxed mb-6">
                Record system and microphone audio, capture live transcripts, and generate structured Minutes of Meeting (MOM) with actionable tasks, key decisions, and multi-model AI synthesis that stays private.
              </p>

              <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
                <button
                  onClick={() => { void startRecording().catch(() => {}); }}
                  className="inline-flex items-center gap-2 px-4 sm:px-5 py-2.5 rounded-xl bg-white text-[#1e3a8a] font-bold text-xs sm:text-sm shadow-md hover:bg-blue-50 transition active:scale-95 cursor-pointer"
                >
                  <Mic className="w-4 h-4 text-[#e2564c]" />
                  <span>Start Live Recording</span>
                </button>
                <button
                  onClick={() => openModal('import')}
                  className="inline-flex items-center gap-2 px-3.5 sm:px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-semibold text-xs sm:text-sm border border-white/20 transition cursor-pointer backdrop-blur-sm"
                >
                  <Upload className="w-4 h-4" />
                  <span>Import Recording</span>
                </button>
                <button
                  onClick={() => openModal('ask')}
                  className="inline-flex items-center gap-2 px-3.5 sm:px-4 py-2.5 rounded-xl bg-[#1e40af]/70 hover:bg-[#1e3a8a]/80 text-white font-semibold text-xs sm:text-sm border border-blue-300/30 transition cursor-pointer"
                >
                  <MessageSquare className="w-4 h-4 text-blue-200" />
                  <span>Ask Your Meetings</span>
                </button>
              </div>
            </div>

            {/* Decorative Background Elements */}
            <div className="absolute right-0 top-0 bottom-0 w-1/3 opacity-10 pointer-events-none flex items-center justify-center">
              <Sparkles className="w-72 h-72 text-white transform rotate-12" />
            </div>

            {/* Animated 10-Second Timeline Progress Bar matching banner palette */}
            <div className="absolute bottom-0 left-0 right-0 h-[3px] bg-gradient-to-r from-[#60a5fa] via-[#93c5fd] to-[#3b82f6] animate-banner-timeline" />
          </div>
        )}

        {/* Background Summary Download Card */}
        {summaryDownload && (
          <div className="bg-[#eff6ff] border border-[#bfdbfe] rounded-2xl p-4 sm:p-5 shadow-2xs flex flex-col sm:flex-row items-center justify-between gap-4 animate-in fade-in">
            <div className="flex items-start gap-3.5 w-full sm:w-auto min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#2563eb] text-white flex items-center justify-center flex-shrink-0 mt-0.5">
                <Sparkles className="w-5 h-5 stroke-[2]" />
              </div>
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-bold text-gray-900 tracking-tight">
                    {isSummaryPaused ? 'Summary Engine Download Paused' : 'Downloading Summary Engine'}
                  </h3>
                  <span className="text-xs font-semibold text-[#1d4ed8] font-mono">
                    {summaryDownload.progress}%
                  </span>
                  <span className="text-xs text-gray-500 font-mono">
                    • {(summaryDownload.downloadedMb / 1024).toFixed(1)} GB / {(summaryDownload.totalMb / 1024).toFixed(1)} GB
                  </span>
                </div>
                <p className="text-xs text-gray-500">
                  Downloading in the background. Live recording and transcription are ready to use.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3 w-full sm:w-auto flex-shrink-0">
              <div className="w-full sm:w-36 h-2 bg-[#dbeafe] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#2563eb] rounded-full transition-all duration-300"
                  style={{ width: `${summaryDownload.progress}%` }}
                />
              </div>
              <button
                type="button"
                onClick={handleToggleSummaryDownload}
                className="px-3 py-1.5 text-xs font-semibold rounded-xl border border-[#93c5fd] text-[#1d4ed8] hover:bg-[#dbeafe] transition cursor-pointer flex-shrink-0"
              >
                {isSummaryPaused ? 'Resume' : 'Pause'}
              </button>
            </div>
          </div>
        )}

        {/* Metrics Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {/* Total Meetings Card */}
          <div className="bg-white rounded-xl border border-[#e5e7eb] p-4 sm:p-5 shadow-sm hover:shadow-md transition flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between text-[#6b7280] mb-2">
                <span className="text-xs font-bold uppercase tracking-wider">Total Meetings</span>
                <FileText className="w-4 h-4 text-[#2563eb]" />
              </div>
              <div className="text-2xl sm:text-3xl font-black text-[#111827]">{totalMeetings}</div>
              <p className="text-xs text-[#9aa2af] mt-1">Transcribed and archived</p>
            </div>
            <div className="mt-3 text-[11.5px] font-medium text-[#6b7280]">
              {totalMeetings === 0 ? 'No recorded meetings yet' : `${totalMeetings} stored on device`}
            </div>
          </div>

          {/* MOM Docs Converted Card */}
          <div className="bg-white rounded-xl border border-[#e5e7eb] p-4 sm:p-5 shadow-sm hover:shadow-md transition flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between text-[#6b7280] mb-2">
                <span className="text-xs font-bold uppercase tracking-wider">MOM Docs Converted</span>
                <FileCheck className="w-4 h-4 text-[#15803d]" />
              </div>
              <div className="flex items-baseline gap-2">
                <div className="text-2xl sm:text-3xl font-black text-[#111827]">{momConvertedMeetings}</div>
                <span className="text-xs font-extrabold text-[#15803d] bg-[#f0fdf4] px-2 py-0.5 rounded-full border border-[#bbf7d0]">
                  {momConversionRate}% converted
                </span>
              </div>
              <p className="text-xs text-[#9aa2af] mt-1">
                {momConvertedMeetings} of {totalMeetings} {totalMeetings === 1 ? 'meeting' : 'meetings'} converted to MOM
              </p>
            </div>
            {/* Progress Bar */}
            <div className="mt-3 w-full bg-[#f1f5f9] rounded-full h-1.5 overflow-hidden">
              <div
                className="bg-[#22c55e] h-1.5 rounded-full transition-all duration-500"
                style={{ width: `${momConversionRate}%` }}
              />
            </div>
          </div>

          {/* Default AI LLM Model Card (stacks vertically cleanly) */}
          <div
            onClick={navigateToAIModelSettings}
            className="bg-white rounded-xl border border-[#e5e7eb] hover:border-[#bfdbfe] p-4 sm:p-5 shadow-sm hover:shadow-md transition flex flex-col justify-between cursor-pointer group sm:col-span-2 lg:col-span-1"
          >
            <div>
              <div className="flex items-center justify-between text-[#6b7280] mb-2">
                <span className="text-xs font-bold uppercase tracking-wider">Default AI Model</span>
                {llmCard.kind === 'cloud' ? (
                  <Cloud className="w-4 h-4 text-[#2563eb] group-hover:scale-110 transition-transform" />
                ) : (
                  <Cpu className="w-4 h-4 text-[#2563eb] group-hover:scale-110 transition-transform" />
                )}
              </div>

              {llmCard.loading ? (
                <div className="space-y-2 mt-1 animate-pulse" aria-label="Loading default AI model">
                  <div className="h-5 w-24 rounded-md bg-[#eff6ff]" />
                  <div className="h-5 w-36 rounded-md bg-gray-100" />
                </div>
              ) : llmCard.configured ? (
                <>
                  <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                    <span className="inline-flex items-center gap-1 text-[10px] uppercase font-extrabold tracking-wider px-2 py-0.5 rounded-md bg-[#eff6ff] text-[#1d4ed8] border border-[#bfdbfe]">
                      {llmCard.kind === 'cloud' ? (
                        <Cloud className="w-3 h-3 flex-none" />
                      ) : (
                        <Cpu className="w-3 h-3 flex-none" />
                      )}
                      <span>{llmCard.providerName}</span>
                    </span>
                  </div>

                  <div
                    className="text-sm font-extrabold text-[#111827] mt-1.5 truncate"
                    title={llmCard.tooltipReason ? `${llmCard.model} — ${llmCard.tooltipReason}` : llmCard.model}
                  >
                    {llmCard.model}
                  </div>
                </>
              ) : (
                <div className="mt-2 text-sm font-semibold text-gray-400">
                  Not set up
                </div>
              )}
            </div>

            <div className="flex items-center justify-between mt-3 pt-2.5 border-t border-[#f3f4f6] text-[11px]">
              {llmCard.loading ? (
                <div className="h-3.5 w-20 rounded bg-gray-100 animate-pulse" />
              ) : (
                <>
                  <div
                    className={`flex items-center gap-1.5 font-semibold min-w-0 pr-2 ${
                      llmCard.statusTone === 'ready'
                        ? 'text-[#15803d]'
                        : llmCard.statusTone === 'error'
                        ? 'text-[#dc2626]'
                        : llmCard.statusTone === 'warning'
                        ? 'text-[#b45309]'
                        : 'text-gray-400 font-medium'
                    }`}
                    title={llmCard.tooltipReason}
                  >
                    <span
                      className={`w-2 h-2 rounded-full flex-none ${
                        llmCard.statusTone === 'ready'
                          ? 'bg-[#22c55e] animate-pulse'
                          : llmCard.statusTone === 'error'
                          ? 'bg-[#ef4444]'
                          : llmCard.statusTone === 'warning'
                          ? 'bg-[#f59e0b]'
                          : 'bg-gray-300'
                      }`}
                    />
                    <span className="truncate">{llmCard.statusLabel}</span>
                  </div>
                  <span className="text-[#2563eb] group-hover:underline flex items-center gap-0.5 font-bold flex-none">
                    {llmCard.actionLabel} <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Quick Today's Meetings Section */}
        <TodayMeetingsSection headerAction={welcomeOverviewButton} />

        {/* Recent Meetings Section */}
        <div>
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-extrabold text-[#111827] flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#2563eb]" />
              <span>Recent Meeting Minutes</span>
            </h2>
            <div className="flex items-center gap-3">
              {settings?.calendarPreferences?.meetingsEnabled === false && welcomeOverviewButton}
              {meetings.length > 0 && (
                <span className="text-xs text-[#6b7280]">Showing {meetings.slice(0, 4).length} of {meetings.length}</span>
              )}
            </div>
          </div>

          {meetings.length === 0 ? (
            <div className="border-2 border-dashed border-[#e2e8f0] rounded-2xl p-8 text-center bg-[#fafbfc] flex flex-col items-center justify-center">
              <div className="w-12 h-12 rounded-2xl bg-[#eff6ff] border border-[#dbeafe] flex items-center justify-center text-[#2563eb] mb-3">
                <Calendar className="w-6 h-6" />
              </div>
              <h3 className="text-sm font-bold text-[#111827] mb-1">No Recorded Meetings Yet</h3>
              <p className="text-xs text-[#6b7280] max-w-md mx-auto mb-4 leading-relaxed">
                Start a live recording to capture your microphone and video conference audio, or import an existing audio file to generate executive meeting minutes.
              </p>
              <div className="flex items-center gap-3">
                <button
                  onClick={() => { void startRecording().catch(() => {}); }}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-[#2563eb] hover:bg-[#1d4ed8] text-white text-xs font-bold rounded-xl shadow-xs transition cursor-pointer"
                >
                  <Mic className="w-3.5 h-3.5" />
                  <span>Start Live Recording</span>
                </button>
                <button
                  onClick={() => openModal('import')}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-[#d6dbe2] hover:bg-[#f8fafc] text-[#374151] text-xs font-bold rounded-xl shadow-2xs transition cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-[#2563eb]" />
                  <span>Import Recording (Audio/Video)</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {meetings.slice(0, 4).map((meeting) => {
                const isMenuOpen = openCardMenuId === meeting.id;

                return (
                  <div
                    key={meeting.id}
                    onClick={() => selectMeeting(meeting)}
                    className="relative bg-white border border-[#e5e7eb] hover:border-[#bfdbfe] rounded-xl p-5 shadow-sm hover:shadow-md transition cursor-pointer flex flex-col justify-between group"
                  >
                    <div>
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-1.5 sm:gap-2 mb-2">
                        <h3 className="text-sm font-bold text-[#111827] group-hover:text-[#2563eb] transition truncate min-w-0 flex-1 pr-2" title={meeting.title}>
                          {meeting.title}
                        </h3>

                        {/* Top Right Duration & 3-Dot Menu */}
                        <div className="flex items-center gap-1.5 flex-none relative self-start sm:self-auto">
                          <span className="text-xs text-[#9aa2af] flex items-center gap-1">
                            <Clock className="w-3 h-3" /> {meeting.duration}
                          </span>

                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenCardMenuId(isMenuOpen ? null : meeting.id);
                            }}
                            className="p-1 rounded-md text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition opacity-0 group-hover:opacity-100 cursor-pointer"
                            title="Options"
                          >
                            <MoreVertical className="w-3.5 h-3.5" />
                          </button>

                          {/* Card Dropdown Menu */}
                          {isMenuOpen && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="absolute right-0 top-full mt-1 w-36 bg-white border border-[#e5e7eb] rounded-xl shadow-xl py-1 z-50 text-xs animate-in fade-in zoom-in-95 duration-100"
                            >
                              <button
                                onClick={() => {
                                  setOpenCardMenuId(null);
                                  openRenameModal(meeting);
                                }}
                                className="w-full flex items-center gap-2 px-3 py-2 text-left text-gray-700 hover:bg-gray-50 hover:text-blue-600 transition font-medium cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                <span>Rename</span>
                              </button>
                              <div className="h-px bg-gray-100 my-0.5" />
                              <button
                                onClick={() => {
                                  setOpenCardMenuId(null);
                                  openDeleteModal(meeting);
                                }}
                                className="w-full flex items-center gap-2 px-3 py-2 text-left text-red-600 hover:bg-red-50 transition font-medium cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Delete</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>

                      <p className="text-xs text-[#4b5563] line-clamp-2 leading-relaxed mb-4">
                        {meeting.summary?.summary || 'No summary generated yet. Click to view transcript and synthesize meeting minutes.'}
                      </p>
                    </div>

                    <div className="flex items-center justify-between pt-3 border-t border-[#f3f4f6] text-xs">
                      <div className="flex items-center gap-2">
                        {meeting.tags?.map((t, idx) => (
                          <span key={idx} className="px-2 py-0.5 rounded-md bg-[#f3f4f6] text-[#4b5563] font-medium text-[11px]">
                            {t}
                          </span>
                        ))}
                      </div>
                      <div className="flex items-center gap-1 text-[#2563eb] font-semibold group-hover:translate-x-0.5 transition">
                        <span>Open MOM</span>
                        <ArrowRight className="w-3 h-3" />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

      </div>
    </div>
  );
};
