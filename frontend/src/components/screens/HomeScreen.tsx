import React, { useState, useEffect } from 'react';
import { useMeeting } from '../../context/MeetingContext';
import { getActiveAIModel } from '../../utils/aiModelConfig';
import { useAutoUpdateNotice } from '../../hooks/useAutoUpdateNotice';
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
  MoreVertical,
  Edit3,
  Trash2,
  Key,
  ChevronRight,
  Download,
  X
} from 'lucide-react';

export const HomeScreen: React.FC = () => {
  const {
    meetings,
    settings,
    startRecording,
    openModal,
    openDeleteModal,
    openRenameModal,
    selectMeeting,
    navigateToAIModelSettings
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
        unlisten = await listen<any>('builtin-ai-download-progress', (event) => {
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

  // Active Default AI Model Resolution
  const activeAI = getActiveAIModel(settings);

  // Startup Update Notice Hook
  const {
    notice,
    handleDownload,
    handleViewReleaseNotes,
    handleRemindLater,
    handleSkipVersion
  } = useAutoUpdateNotice();

  return (
    <div className="flex-1 overflow-y-auto no-scrollbar p-4 sm:p-6 lg:p-8 bg-gradient-to-b from-white via-[#fcfdff] to-[#f8fafd]">
      <div className="max-w-5xl mx-auto space-y-6 sm:space-y-8">

        {/* New Version Available Banner */}
        {notice && (
          <div className="bg-gradient-to-r from-[#eff6ff] via-[#f0f9ff] to-[#e0f2fe] border-2 border-[#60a5fa] rounded-2xl p-4 sm:p-5 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4 animate-in fade-in slide-in-from-top-2">
            <div className="flex items-start gap-3.5">
              <div className="p-2.5 bg-gradient-to-br from-[#2563eb] to-[#4f46e5] text-white rounded-xl shadow-xs flex-none mt-0.5 ring-4 ring-blue-50">
                <Sparkles className="w-5 h-5 text-white" />
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-black text-[#1e3a8a]">
                    New Version Available: {notice.version}
                  </h3>
                  <span className="text-[10px] font-extrabold px-2.5 py-0.5 rounded-full bg-blue-100 text-[#1e40af] border border-blue-200">
                    Latest Release
                  </span>
                  <span className="text-[11px] font-medium text-[#475569]">
                    (Current: {notice.currentVersion})
                  </span>
                </div>
                <p className="text-xs text-[#334155] leading-relaxed max-w-2xl">
                  {notice.releaseName ? `${notice.releaseName} is ready.` : `A new version of Minomeet (${notice.version}) is available.`}{' '}
                  Download the update from GitHub releases or view the release notes to see what&apos;s new.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap justify-end pt-1 md:pt-0">
              <button
                onClick={handleDownload}
                className="px-4 py-2 bg-gradient-to-r from-[#2563eb] to-[#4f46e5] hover:from-[#1d4ed8] hover:to-[#4338ca] text-white text-xs font-black rounded-xl shadow-xs transition cursor-pointer inline-flex items-center gap-1.5 active:scale-95 flex-none"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download</span>
              </button>
              <button
                onClick={handleViewReleaseNotes}
                className="px-3.5 py-2 bg-white hover:bg-[#f8fafd] text-[#1e3a8a] border border-[#bfdbfe] hover:border-[#93c5fd] text-xs font-bold rounded-xl transition cursor-pointer inline-flex items-center gap-1.5 active:scale-95 flex-none shadow-xs"
              >
                <FileText className="w-3.5 h-3.5 text-[#2563eb]" />
                <span>Release Notes</span>
              </button>
              <button
                onClick={handleRemindLater}
                className="px-3 py-2 text-[#475569] hover:text-[#1e293b] hover:bg-white/70 text-xs font-medium rounded-xl transition cursor-pointer inline-flex items-center gap-1 active:scale-95 flex-none"
                title="Dismiss for this session"
              >
                <Clock className="w-3.5 h-3.5" />
                <span>Remind me later</span>
              </button>
              <button
                onClick={handleSkipVersion}
                className="px-3 py-2 text-[#64748b] hover:text-[#0f172a] hover:bg-white/70 text-xs font-medium rounded-xl transition cursor-pointer inline-flex items-center gap-1 active:scale-95 flex-none"
                title="Do not show again for this version"
              >
                <X className="w-3.5 h-3.5" />
                <span>Skip this version</span>
              </button>
            </div>
          </div>
        )}

        {/* AI Setup Alert Banner if model not installed or not configured */}
        {!activeAI.isUsable && (
          <div className="bg-gradient-to-r from-[#eff6ff] via-[#f5f3ff] to-[#fffbeb] border-2 border-[#93c5fd] rounded-2xl p-5 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4 animate-in fade-in slide-in-from-top-2">
            <div className="flex items-start gap-4">
              <div className="p-3 bg-gradient-to-br from-[#2563eb] to-[#4f46e5] text-white rounded-xl shadow-xs flex-none mt-0.5 ring-4 ring-indigo-50">
                {activeAI.providerId === 'builtin-ai' ? <Download className="w-5 h-5" /> : <Key className="w-5 h-5" />}
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-black text-[#1e3a8a]">
                    {activeAI.providerId === 'builtin-ai'
                      ? 'AI model not installed. Install a model from Settings → AI Models to enable this feature.'
                      : 'AI Model Not Configured — First-Time Setup Required'}
                  </h3>
                  <span className="text-[10px] font-extrabold px-2.5 py-0.5 rounded-full bg-[#fef3c7] text-[#92400e] border border-[#fde68a]">
                    Action Required
                  </span>
                </div>
                <p className="text-xs text-[#334155] leading-relaxed max-w-2xl">
                  {activeAI.providerId === 'builtin-ai'
                    ? 'AI model not installed. Install a model from Settings → AI Models to enable this feature.'
                    : 'Minomeet requires an AI model API key to generate automated Minutes of Meeting (MOM), executive summaries, extract key decisions, assign action items, and power semantic Q&A.'}
                </p>
                {activeAI.providerId !== 'builtin-ai' && (
                  <div className="flex items-center gap-2 flex-wrap pt-0.5 text-[11px] text-[#475569]">
                    <span className="font-semibold text-[#1e293b]">Supported Providers:</span>
                    <span className="px-2 py-0.5 rounded-md bg-white border border-[#cbd5e1] font-medium text-[#1e3a8a]">Google Gemini</span>
                    <span className="px-2 py-0.5 rounded-md bg-white border border-[#cbd5e1] font-medium text-[#1e3a8a]">OpenAI GPT-4o</span>
                    <span className="px-2 py-0.5 rounded-md bg-white border border-[#cbd5e1] font-medium text-[#1e3a8a]">Claude 3.7</span>
                    <span className="px-2 py-0.5 rounded-md bg-white border border-[#cbd5e1] font-medium text-[#1e3a8a]">Groq</span>
                    <span className="px-2 py-0.5 rounded-md bg-white border border-[#cbd5e1] font-medium text-[#1e3a8a]">Ollama (Local)</span>
                  </div>
                )}
              </div>
            </div>

            <div className="flex-none pt-2 md:pt-0">
              <button
                onClick={navigateToAIModelSettings}
                className="w-full sm:w-auto px-5 py-2.5 bg-gradient-to-r from-[#2563eb] to-[#4f46e5] hover:from-[#1d4ed8] hover:to-[#4338ca] text-white text-xs font-black rounded-xl shadow-md transition cursor-pointer inline-flex items-center justify-center gap-2 active:scale-95"
              >
                {activeAI.providerId === 'builtin-ai' ? (
                  <>
                    <Download className="w-3.5 h-3.5" />
                    <span>Install Model</span>
                  </>
                ) : (
                  <>
                    <Key className="w-3.5 h-3.5" />
                    <span>Configure AI Model &amp; API Key</span>
                    <ChevronRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* Hero Section */}
        {showWelcomeHero && (
          <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-[#4f46e5] via-[#4338ca] to-[#3730a3] p-5 sm:p-7 md:p-8 pr-12 text-white shadow-xl animate-in fade-in slide-in-from-top-2 duration-300">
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
              <p className="text-xs sm:text-sm text-indigo-100 leading-relaxed mb-6">
                Record system and microphone audio, capture live transcripts, and generate structured Minutes of Meeting (MOM) with actionable tasks, key decisions, and multi-model AI synthesis that stays private.
              </p>

              <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
                <button
                  onClick={() => startRecording()}
                  className="inline-flex items-center gap-2 px-4 sm:px-5 py-2.5 rounded-xl bg-white text-[#312e81] font-bold text-xs sm:text-sm shadow-md hover:bg-indigo-50 transition active:scale-95 cursor-pointer"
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
                  className="inline-flex items-center gap-2 px-3.5 sm:px-4 py-2.5 rounded-xl bg-indigo-900/60 hover:bg-indigo-900/80 text-white font-semibold text-xs sm:text-sm border border-indigo-400/30 transition cursor-pointer"
                >
                  <MessageSquare className="w-4 h-4 text-indigo-200" />
                  <span>Ask Your Meetings</span>
                </button>
              </div>
            </div>

            {/* Decorative Background Elements */}
            <div className="absolute right-0 top-0 bottom-0 w-1/3 opacity-10 pointer-events-none flex items-center justify-center">
              <Sparkles className="w-72 h-72 text-white transform rotate-12" />
            </div>

            {/* Animated 10-Second Timeline Progress Bar matching banner palette */}
            <div className="absolute bottom-0 left-0 right-0 h-[3px] bg-gradient-to-r from-[#818cf8] via-[#a5b4fc] to-[#60a5fa] animate-banner-timeline" />
          </div>
        )}

        {/* Background Summary Download Card */}
        {summaryDownload && (
          <div className="bg-indigo-50/70 border border-indigo-200 rounded-2xl p-4 sm:p-5 shadow-2xs flex flex-col sm:flex-row items-center justify-between gap-4 animate-in fade-in">
            <div className="flex items-start gap-3.5 w-full sm:w-auto min-w-0">
              <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center flex-shrink-0 mt-0.5">
                <Sparkles className="w-5 h-5 stroke-[2]" />
              </div>
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-bold text-gray-900 tracking-tight">
                    {isSummaryPaused ? 'Summary Engine Download Paused' : 'Downloading Summary Engine'}
                  </h3>
                  <span className="text-xs font-semibold text-indigo-700 font-mono">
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
              <div className="w-full sm:w-36 h-2 bg-indigo-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-indigo-600 rounded-full transition-all duration-300"
                  style={{ width: `${summaryDownload.progress}%` }}
                />
              </div>
              <button
                type="button"
                onClick={handleToggleSummaryDownload}
                className="px-3 py-1.5 text-xs font-semibold rounded-xl border border-indigo-300 text-indigo-800 hover:bg-indigo-100 transition cursor-pointer flex-shrink-0"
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
                <FileText className="w-4 h-4 text-[#4f46e5]" />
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
                <Cpu className="w-4 h-4 text-[#7c3aed] group-hover:scale-110 transition-transform" />
              </div>

              <div className="flex items-center gap-1.5 flex-wrap mt-0.5">
                <span className="text-[10px] uppercase font-extrabold tracking-wider px-2 py-0.5 rounded-md bg-[#eff6ff] text-[#2563eb] border border-[#bfdbfe]">
                  {activeAI.providerName}
                </span>
              </div>

              <div className="text-sm font-extrabold text-[#111827] mt-1.5 truncate" title={activeAI.modelId}>
                {activeAI.modelId}
              </div>
            </div>

            <div className="flex items-center justify-between mt-3 pt-2.5 border-t border-[#f3f4f6] text-[11px]">
              <div className="flex items-center gap-1.5 font-semibold">
                <span className={`w-2 h-2 rounded-full ${
                  activeAI.status === 'connected' ? 'bg-[#22c55e] animate-pulse' :
                  activeAI.status === 'testing' ? 'bg-[#eab308] animate-pulse' :
                  'bg-[#ef4444]'
                }`} />
                <span className={
                  activeAI.status === 'connected' ? 'text-[#15803d]' :
                  activeAI.status === 'testing' ? 'text-[#b45309]' :
                  'text-[#dc2626]'
                }>
                  {activeAI.status === 'connected' ? 'Ready & Active' :
                   activeAI.status === 'testing' ? 'Testing…' :
                   activeAI.providerId === 'builtin-ai' ? 'Model Not Installed' : 'Configure in Settings'}
                </span>
              </div>

              <span className="text-[#2563eb] group-hover:underline flex items-center gap-0.5 font-bold">
                Change <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
              </span>
            </div>
          </div>
        </div>

        {/* Recent Meetings Section */}
        <div>
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-extrabold text-[#111827] flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#4f46e5]" />
              <span>Recent Meeting Minutes</span>
            </h2>
            <div className="flex items-center gap-3">
              {!showWelcomeHero && (
                <button
                  onClick={() => setShowWelcomeHero(true)}
                  className="text-xs font-semibold text-[#4f46e5] hover:text-[#4338ca] flex items-center gap-1.5 py-1 px-2.5 rounded-lg bg-indigo-50 hover:bg-indigo-100/70 border border-indigo-100 transition cursor-pointer"
                  title="Show welcome banner again"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#4f46e5]" />
                  <span>Welcome Overview</span>
                </button>
              )}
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
                  onClick={() => startRecording()}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-[#2563eb] hover:bg-[#1d4ed8] text-white text-xs font-bold rounded-xl shadow-xs transition cursor-pointer"
                >
                  <Mic className="w-3.5 h-3.5" />
                  <span>Start Live Recording</span>
                </button>
                <button
                  onClick={() => openModal('import')}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-[#d6dbe2] hover:bg-[#f8fafc] text-[#374151] text-xs font-bold rounded-xl shadow-2xs transition cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-[#4f46e5]" />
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
