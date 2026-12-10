// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { getErrorMessage, isAbortError } from '@/utils/errors';
import React, { useState, useEffect, useRef } from 'react';
import { useMeeting } from '../../context/MeetingContext';
import { api, AudioFileInfo } from '../../services/api';
import { getEffectiveModelForAgent } from '../../utils/aiModelConfig';
import { notifyAiError, parseAiError } from '../../utils/aiErrorNotifier';
import { listen, UnlistenFn } from '@tauri-apps/api/event';
import { useOperationProgress } from '../../hooks/useOperationProgress';
import { OperationProgressBar } from '../ui/OperationProgressBar';
import {
  Upload,
  X,
  FileAudio,
  FileVideo,
  Check,
  Minus,
  Loader2,
  Cpu,
  Sparkles,
  Activity,
  CheckCircle2,
  Lock,
  AlertCircle,
  AlertTriangle,
  RefreshCw,
  ExternalLink,
  ArrowRight,
  RotateCcw
} from 'lucide-react';

type ImportModalState = 'form' | 'running' | 'finished' | 'failed' | 'cancelled';

interface PipelineStageChip {
  id: string;
  label: string;
}

export const ImportAudioModal: React.FC = () => {
  const {
    modals,
    closeModal,
    setCurrentScreen,
    setSettingsTab,
    selectMeeting,
    refreshMeetings,
    showToast,
    settings,
    transcriptionModels,
    activeTranscriptionModel,
    generateSummaryForActive,
    openNameMeetingModal
  } = useMeeting();

  // Primary State Machine
  const [modalState, setModalState] = useState<ImportModalState>('form');
  const [selectedFile, setSelectedFile] = useState<AudioFileInfo | null>(null);
  const [autoSummarize, setAutoSummarize] = useState<boolean>(true);
  const [selectedModel, setSelectedModel] = useState<string>(
    activeTranscriptionModel?.id || 'parakeet-tdt-0.6b-v3-int8'
  );

  // Active Job State
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [backendModelName, setBackendModelName] = useState<string | null>(null);
  const [progressPercent, setProgressPercent] = useState<number>(0);
  const [stagePercent, setStagePercent] = useState<number>(0);
  const [currentStageIndex, setCurrentStageIndex] = useState<number>(1);
  const [progressStage, setProgressStage] = useState<string>('preparing');
  const [progressMessage, setProgressMessage] = useState<string>('Initializing pipeline...');
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [etaSeconds, setEtaSeconds] = useState<number | null>(null);
  const [isCancelling, setIsCancelling] = useState<boolean>(false);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [summaryStatus, setSummaryStatus] = useState<string | null>(null);
  const [summaryReason, setSummaryReason] = useState<string | null>(null);
  const [summaryWarning, setSummaryWarning] = useState<string | null>(null);
  const [completedMeetingId, setCompletedMeetingId] = useState<string | null>(null);
  const [completedSegmentsCount, setCompletedSegmentsCount] = useState<number>(0);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const importOp = useOperationProgress(30_000);
  const cancelTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Keep ref to activeJobId for event listeners
  const activeJobIdRef = useRef<string | null>(null);
  useEffect(() => {
    activeJobIdRef.current = activeJobId;
  }, [activeJobId]);

  // Downloaded models
  const downloadedModels = transcriptionModels.filter((m) => m.status === 'downloaded');

  // Reset ALL modal state when modal is opened
  useEffect(() => {
    if (modals.import) {
      setModalState('form');
      setSelectedFile(null);
      setProgressPercent(0);
      setStagePercent(0);
      setCurrentStageIndex(1);
      setProgressStage('preparing');
      setProgressMessage('Initializing pipeline...');
      setElapsedSeconds(0);
      setEtaSeconds(null);
      setIsCancelling(false);
      setInlineError(null);
      setSummaryStatus(null);
      setSummaryReason(null);
      setSummaryWarning(null);
      setCompletedMeetingId(null);
      setCompletedSegmentsCount(0);
      setActiveJobId(null);
      setBackendModelName(null);
    }
  }, [modals.import]);

  // Sync selectedModel if active model loads or changes
  useEffect(() => {
    if (downloadedModels.length > 0) {
      const match = downloadedModels.find((m) => m.id === selectedModel);
      if (!match) {
        const activeMatch = downloadedModels.find((m) => m.id === activeTranscriptionModel?.id);
        setSelectedModel(activeMatch ? activeMatch.id : downloadedModels[0].id);
      }
    }
  }, [downloadedModels, activeTranscriptionModel, selectedModel]);

  // Listen to Tauri import events with strict jobId scoping
  useEffect(() => {
    const unlisteners: UnlistenFn[] = [];
    let isSubscribed = true;

    const setupListeners = async () => {
      try {
        // 1. Progress updates
        const unlistenProgress = await listen<{
          jobId?: string;
          stage?: string;
          stageIndex?: number;
          stageCount?: number;
          stagePercent?: number;
          overallPercent?: number;
          elapsedMs?: number;
          etaMs?: number | null;
          modelId?: string;
          modelName?: string;
          message?: string;
          // legacy aliases
          progress_percentage?: number;
          elapsed_seconds?: number;
        }>('import-progress', (event) => {
          if (!isSubscribed) return;
          const p = event.payload;
          if (activeJobIdRef.current && p.jobId && p.jobId !== activeJobIdRef.current) {
            return;
          }

          setModalState('running');
          const rawPct =
            typeof p.overallPercent === 'number'
              ? p.overallPercent
              : typeof p.progress_percentage === 'number'
              ? p.progress_percentage
              : undefined;
          if (typeof rawPct === 'number') {
            const clampedPct = Math.max(1, Math.min(99, Math.round(rawPct)));
            setProgressPercent((prev) => Math.max(prev, clampedPct));
            importOp.update({
              jobId: p.jobId,
              phase: p.stage,
              phasePercent: p.stagePercent,
              overallPercent: clampedPct,
              message: p.message,
              elapsedMs: p.elapsedMs,
              waiting: p.stage === 'transcribing' || p.stage === 'saving',
            });
          }

          if (typeof p.stagePercent === 'number') {
            setStagePercent(p.stagePercent);
          }

          if (typeof p.stageIndex === 'number') {
            setCurrentStageIndex(p.stageIndex);
          }

          if (p.stage) setProgressStage(p.stage);
          if (p.message) setProgressMessage(p.message);
          if (p.modelName) setBackendModelName(p.modelName);

          if (typeof p.elapsedMs === 'number') {
            setElapsedSeconds(Math.floor(p.elapsedMs / 1000));
          } else if (typeof p.elapsed_seconds === 'number') {
            setElapsedSeconds(Math.floor(p.elapsed_seconds));
          }

          if (typeof p.etaMs === 'number') {
            setEtaSeconds(Math.max(0, Math.round(p.etaMs / 1000)));
          } else {
            setEtaSeconds(null);
          }
        });
        unlisteners.push(unlistenProgress);

        // 2. Saved event (DB transaction committed before completion)
        const unlistenSaved = await listen<{
          jobId?: string;
          meetingId?: string;
          segmentCount?: number;
          hasSpeech?: boolean;
        }>('import-saved', async (event) => {
          if (!isSubscribed) return;
          const p = event.payload;
          if (activeJobIdRef.current && p.jobId && p.jobId !== activeJobIdRef.current) {
            return;
          }

          if (p.meetingId) {
            setCompletedMeetingId(p.meetingId);
          }
          if (typeof p.segmentCount === 'number') {
            setCompletedSegmentsCount(p.segmentCount);
          }

          // Immediate library refresh so meetings appear everywhere
          refreshMeetings().catch(() => {});
        });
        unlisteners.push(unlistenSaved);

        // 3. Complete event
        const unlistenComplete = await listen<{
          jobId?: string;
          meetingId?: string;
          meeting_id?: string;
          title?: string;
          segmentsCount?: number;
          segments_count?: number;
          durationSeconds?: number;
          summaryStatus?: string;
          summaryReason?: string;
          summaryError?: { code: string; message: string };
          warning?: string | null;
        }>('import-complete', async (event) => {
          if (!isSubscribed) return;
          const p = event.payload;
          if (activeJobIdRef.current && p.jobId && p.jobId !== activeJobIdRef.current) {
            return;
          }

          const mid = p.meetingId || p.meeting_id;
          const count = typeof p.segmentsCount === 'number' ? p.segmentsCount : (p.segments_count || 0);

          if (mid) setCompletedMeetingId(mid);
          setCompletedSegmentsCount(count);

          const askToName = settings?.askToNameMeetings !== false;
          if (askToName && mid) {
            // Stay below 100% until naming modal hands off and final state is ready
            setProgressPercent((prev) => Math.max(prev, 95));
            setStagePercent(95);
            setProgressStage('saving');
            setProgressMessage('Waiting for your meeting name...');
            importOp.update({
              jobId: p.jobId,
              phase: 'naming',
              phasePercent: 95,
              overallPercent: 96,
              message: 'Waiting for your meeting name...',
              waiting: true,
            });
          }

          await refreshMeetings().catch(() => {});

          if (p.summaryStatus === 'failed' || p.summaryError) {
            const parsed = p.summaryError
              ? parseAiError(p.summaryError)
              : parseAiError(p.summaryReason || 'Auto-summary failed during import.');
            setSummaryStatus(p.summaryStatus || 'failed');
            setSummaryReason(parsed.message);
            notifyAiError({
              feature: 'Import Summary',
              code: parsed.code,
              message: parsed.message
            });
          }

          if (settings?.notifications !== false) {
            showToast(
              'Recording imported successfully!',
              `${count} segments transcribed`,
              'success'
            );
          }

          // Automatically prompt to name the meeting note after transcription and before summary
          if (askToName && mid) {
            try {
              const meeting = await api.getMeeting(mid);
              if (meeting && isSubscribed) {
                importOp.commitComplete('Saved — opening meeting naming dialog', p.jobId);
                setProgressPercent(100);
                setModalState('finished');
                setIsCancelling(false);
                closeModal('import');
                selectMeeting(meeting, { keepNameModal: true });
                openNameMeetingModal({
                  meetingId: meeting.id,
                  defaultTitle: meeting.title,
                  transcript: meeting.transcript || [],
                  duration: meeting.duration,
                  shouldAutoSummarize: true
                });
                return;
              }
            } catch (err) {
              console.warn('[Import] Failed to auto-trigger name modal:', err);
            }
          }

          importOp.commitComplete('Import completed successfully!', p.jobId);
          setProgressPercent(100);
          setStagePercent(100);
          setProgressStage('done');
          setModalState('finished');
          setIsCancelling(false);
          setProgressMessage('Import completed successfully!');
        });
        unlisteners.push(unlistenComplete);

        // 4. Cancelled event
        const unlistenCancelled = await listen<{
          jobId?: string;
          message?: string;
        }>('import-cancelled', (event) => {
          if (!isSubscribed) return;
          const p = event.payload;
          if (activeJobIdRef.current && p.jobId && p.jobId !== activeJobIdRef.current) {
            return;
          }
          if (cancelTimerRef.current) {
            clearTimeout(cancelTimerRef.current);
            cancelTimerRef.current = null;
          }
          importOp.markCancelled(p.message || 'Import cancelled', p.jobId);
          setModalState('cancelled');
          setIsCancelling(false);
          refreshMeetings().catch(() => {});
        });
        unlisteners.push(unlistenCancelled);

        // 5. Error event
        const unlistenError = await listen<{
          jobId?: string;
          error?: string;
        }>('import-error', (event) => {
          if (!isSubscribed) return;
          const p = event.payload;
          if (activeJobIdRef.current && p.jobId && p.jobId !== activeJobIdRef.current) {
            return;
          }
          setModalState('failed');
          setIsCancelling(false);
          const errMsg = p.error || 'Import failed';
          setInlineError(errMsg);
          if (settings?.notifications !== false) {
            showToast('Import failed', errMsg, 'error');
          }
        });
        unlisteners.push(unlistenError);
      } catch (e) {
        console.warn('Could not register Tauri import listeners:', e);
      }
    };

    setupListeners();

    return () => {
      isSubscribed = false;
      unlisteners.forEach((u) => u());
    };
  }, [refreshMeetings, showToast, settings?.notifications]);

  if (!modals.import) return null;

  const isVideoFormat = (format?: string) => {
    if (!format) return false;
    const f = format.toUpperCase();
    return ['MP4', 'MOV', 'MKV', 'WEBM', 'AVI', 'WMV', 'M4V', 'FLV', '3GP', 'TS'].includes(f);
  };

  const isVideo = selectedFile ? isVideoFormat(selectedFile.format) : false;

  // Build pipeline chips strictly before starting from media type & settings
  const pipelineChips: PipelineStageChip[] = isVideo
    ? [
        { id: 'preparing', label: 'Prepare' },
        { id: 'extracting_audio', label: 'Extract audio' },
        { id: 'decoding', label: 'Decode' },
        { id: 'detecting_speech', label: 'Detect speech' },
        { id: 'transcribing', label: 'Transcribe' },
        { id: 'saving', label: 'Save' }
      ]
    : [
        { id: 'preparing', label: 'Prepare' },
        { id: 'decoding', label: 'Decode' },
        { id: 'detecting_speech', label: 'Detect speech' },
        { id: 'transcribing', label: 'Transcribe' },
        { id: 'saving', label: 'Save' }
      ];

  const formatDuration = (totalSeconds: number): string => {
    if (!totalSeconds || isNaN(totalSeconds) || totalSeconds <= 0) return '00:00';
    const total = Math.round(totalSeconds);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h > 0) {
      return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
    }
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const formatFileSize = (bytes: number): string => {
    if (!bytes || bytes <= 0) return '0 B';
    const mb = bytes / (1024 * 1024);
    if (mb >= 1024) {
      return `${(mb / 1024).toFixed(2)} GB`;
    }
    return `${mb.toFixed(2)} MB`;
  };

  const handleSelectFile = async () => {
    setInlineError(null);
    try {
      const info = await api.selectAndValidateAudio();
      if (info) {
        setSelectedFile(info);
      }
    } catch (err: unknown) {
      const msg = typeof err === 'string' ? err : (getErrorMessage(err) || 'File validation failed');
      setInlineError(msg);
      showToast('Validation Error', msg, 'error');
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    setInlineError(null);

    const files = e.dataTransfer.files;
    if (files && files[0]) {
      const file = files[0];
      const filePath = 'path' in file && typeof file.path === 'string' ? file.path : undefined;
      if (filePath) {
        try {
          const info = await api.validateAudioFile(filePath);
          setSelectedFile(info);
        } catch (err: unknown) {
          const msg = typeof err === 'string' ? err : (getErrorMessage(err) || 'Validation failed');
          setInlineError(msg);
          showToast('Validation Error', msg, 'error');
        }
      } else {
        setInlineError('Please click the selector button to pick files with native file access.');
      }
    }
  };

  const handleStartImport = async () => {
    if (!selectedFile) {
      showToast('No file selected', 'Please select an audio or video file first', 'warning');
      return;
    }

    if (downloadedModels.length === 0) {
      showToast(
        'No Model Downloaded',
        'Please download a model in Settings > Transcription',
        'warning'
      );
      return;
    }

    setInlineError(null);
    setSummaryWarning(null);
    setModalState('running');
    setProgressPercent(1);
    setStagePercent(1);
    setCurrentStageIndex(1);
    setProgressStage('preparing');
    setProgressMessage('Starting import job...');
    setElapsedSeconds(0);
    setEtaSeconds(null);
    setIsCancelling(false);
    importOp.start('import-pending', 'preparing', 'Starting import job...');

    const chosenModelObj = downloadedModels.find((m) => m.id === selectedModel);
    const provider = chosenModelObj?.family === 'parakeet' || selectedModel.startsWith('parakeet')
      ? 'parakeet'
      : 'whisper';

    const activeMomModel = getEffectiveModelForAgent(settings, 'mom_synthesis');

    try {
      const jobId = await api.importStart({
        sourcePath: selectedFile.path,
        title: selectedFile.filename,
        model: selectedModel,
        provider,
        autoSummarize: false,
        summaryProvider: activeMomModel.providerId,
        summaryModel: activeMomModel.modelId
      });
      activeJobIdRef.current = jobId;
      setActiveJobId(jobId);
      importOp.bindJobId(jobId);
    } catch (err: unknown) {
      importOp.markFailed('Failed to start import');
      setModalState('failed');
      const msg = typeof err === 'string' ? err : (getErrorMessage(err) || 'Failed to start import');
      setInlineError(msg);
      showToast('Import Error', msg, 'error');
    }
  };

  const handleCancel = async () => {
    setIsCancelling(true);
    setProgressMessage('Cancelling import and cleaning up resources...');
    const targetJobId = activeJobIdRef.current || activeJobId || undefined;
    if (cancelTimerRef.current) clearTimeout(cancelTimerRef.current);
    cancelTimerRef.current = setTimeout(() => {
      // Guarantee UI exits running state cleanly even if backend finished/dropped event
      setModalState((prev) => (prev === 'running' ? 'cancelled' : prev));
      setIsCancelling(false);
      importOp.markCancelled('Import cancelled', targetJobId);
    }, 3500);
    try {
      await api.importCancel(targetJobId);
    } catch (err) {
      console.error('Failed to cancel import:', err);
    }
  };

  const handleOpenMeeting = async () => {
    if (!completedMeetingId) {
      closeModal('import');
      return;
    }

    try {
      await refreshMeetings();
      const meeting = await api.getMeeting(completedMeetingId);
      closeModal('import');

      if (meeting) {
        selectMeeting(meeting, { keepNameModal: true });
        const askToName = settings?.askToNameMeetings !== false;
        if (askToName) {
          openNameMeetingModal({
            meetingId: meeting.id,
            defaultTitle: meeting.title,
            transcript: meeting.transcript || [],
            duration: meeting.duration,
            shouldAutoSummarize: true
          });
        } else {
          setCurrentScreen('notes');
        }
      } else {
        setCurrentScreen('notes');
      }
    } catch (err) {
      console.error('Failed to load meeting:', err);
      closeModal('import');
      setCurrentScreen('notes');
    }
  };

  const handleResetForm = () => {
    setModalState('form');
    setSelectedFile(null);
    setProgressPercent(0);
    setStagePercent(0);
    setCurrentStageIndex(1);
    setProgressStage('preparing');
    setProgressMessage('Initializing pipeline...');
    setElapsedSeconds(0);
    setEtaSeconds(null);
    setIsCancelling(false);
    setInlineError(null);
    setSummaryWarning(null);
    setCompletedMeetingId(null);
    setCompletedSegmentsCount(0);
    setActiveJobId(null);
    setBackendModelName(null);
  };

  const chosenModel = downloadedModels.find((m) => m.id === selectedModel) || downloadedModels[0];
  const activeModelDisplay = backendModelName || chosenModel?.name || 'Local Speech Model';

  return (
    <div className="fixed inset-0 bg-[#0f1117]/65 backdrop-blur-xs flex items-center justify-center z-50 p-3 sm:p-4 select-none">
      <div className="bg-white rounded-3xl shadow-2xl border border-[#e5e7eb] w-[calc(100vw-2rem)] max-w-xl max-h-[calc(100dvh-2rem)] overflow-y-auto no-scrollbar animate-in fade-in zoom-in-95 duration-200 flex flex-col">
        
        {/* ================= VIEW A: ACTIVE PROCESSING / COMPLETE / CANCELLED / FAILED ================= */}
        {modalState !== 'form' ? (
          <div className="p-5 sm:p-8 space-y-6">
            {/* Header Status */}
            <div className="flex items-center justify-between border-b border-[#f1f3f5] pb-4">
              <div className="flex items-center gap-2.5">
                <div
                  className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                    modalState === 'finished'
                      ? 'bg-green-50 text-green-600'
                      : modalState === 'failed'
                      ? 'bg-red-50 text-red-600'
                      : modalState === 'cancelled'
                      ? 'bg-amber-50 text-amber-600'
                      : 'bg-blue-50 text-[#2563eb]'
                  }`}
                >
                  {modalState === 'finished' ? (
                    <CheckCircle2 className="w-4 h-4 text-green-600" />
                  ) : modalState === 'failed' ? (
                    <AlertCircle className="w-4 h-4 text-red-600" />
                  ) : modalState === 'cancelled' ? (
                    <RotateCcw className="w-4 h-4 text-amber-600" />
                  ) : (
                    <Activity className="w-4 h-4 animate-pulse text-[#2563eb]" />
                  )}
                </div>
                <div>
                  <h3 className="font-extrabold text-sm text-[#111827]">
                    {modalState === 'finished'
                      ? 'Import & Transcription Complete'
                      : modalState === 'failed'
                      ? 'Import Failed'
                      : modalState === 'cancelled'
                      ? 'Import Cancelled'
                      : 'On-Device AI Import & Transcription'}
                  </h3>
                  <p className="text-[11px] text-[#6b7280]">
                    {modalState === 'finished'
                      ? `${completedSegmentsCount} transcript segments saved & structured`
                      : modalState === 'failed'
                      ? 'The import encountered an issue'
                      : modalState === 'cancelled'
                      ? 'Temporary processing resources cleaned up'
                      : 'Authoritative local neural processing in progress'}
                  </p>
                </div>
              </div>

              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#eff6ff] border border-[#bfdbfe] text-[11px] font-bold text-[#1e3a8a]">
                <Cpu className="w-3 h-3 text-[#2563eb]" />
                <span className="truncate max-w-[140px]">{activeModelDisplay}</span>
              </div>
            </div>

            {/* Big Percentage & Equalizer Display */}
            <div className="flex flex-col items-center justify-center py-2 space-y-3">
              {modalState === 'running' && (
                <div className="flex items-center justify-center gap-1.5 h-10">
                  <span className="w-1.5 bg-gradient-to-t from-[#2563eb] to-[#60a5fa] rounded-full animate-eq-1 shadow-xs" />
                  <span className="w-1.5 bg-gradient-to-t from-[#1d4ed8] to-[#3b82f6] rounded-full animate-eq-2 shadow-xs" />
                  <span className="w-1.5 bg-gradient-to-t from-[#2563eb] to-[#93c5fd] rounded-full animate-eq-3 shadow-xs" />
                  <span className="w-1.5 bg-gradient-to-t from-[#2563eb] to-[#38bdf8] rounded-full animate-eq-4 shadow-xs" />
                  <span className="w-1.5 bg-gradient-to-t from-[#1d4ed8] to-[#60a5fa] rounded-full animate-eq-5 shadow-xs" />
                  <span className="w-1.5 bg-gradient-to-t from-[#2563eb] to-[#60a5fa] rounded-full animate-eq-6 shadow-xs" />
                  <span className="w-1.5 bg-gradient-to-t from-[#1d4ed8] to-[#60a5fa] rounded-full animate-eq-7 shadow-xs" />
                </div>
              )}

              {/* Big Overall Percentage */}
              <div className="text-center">
                <div className="flex items-baseline justify-center gap-1">
                  <span className="text-5xl sm:text-6xl font-black tracking-tight text-[#111827] tabular-nums font-sans">
                    {progressPercent}
                  </span>
                  <span className="text-2xl sm:text-3xl font-extrabold text-[#2563eb]">
                    %
                  </span>
                </div>
                <div className="text-xs font-bold text-[#4b5563] mt-1 flex items-center justify-center gap-2">
                  {modalState === 'finished' ? (
                    <span className="text-green-600 flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" /> 100% Complete &bull; Saved to Library
                    </span>
                  ) : modalState === 'cancelled' ? (
                    <span className="text-amber-600 flex items-center gap-1">
                      <RotateCcw className="w-3.5 h-3.5" /> Cancelled
                    </span>
                  ) : modalState === 'failed' ? (
                    <span className="text-red-600 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5" /> Processing Terminated
                    </span>
                  ) : (
                    <>
                      <Loader2 className="w-3.5 h-3.5 text-[#2563eb] animate-spin flex-none" />
                      <span className="truncate max-w-sm">{progressMessage}</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Clean Progress Bar (smooth solid fill synced to backend job) */}
            <OperationProgressBar
              percent={modalState === 'finished' ? 100 : progressPercent}
              phase={progressStage}
              phasePercent={stagePercent}
              message={progressMessage}
              elapsedMs={importOp.progress.elapsedMs || elapsedSeconds * 1000}
              waiting={importOp.progress.waiting}
              stalled={importOp.progress.stalled}
              status={
                modalState === 'finished'
                  ? 'done'
                  : modalState === 'cancelled'
                  ? 'cancelled'
                  : modalState === 'failed'
                  ? 'failed'
                  : 'running'
              }
            />

            {/* Stage Line & Real Clocks */}
            <div className="flex justify-between items-center text-[11px] font-mono text-[#6b7280]">
              <span>
                Stage: <strong className="text-[#111827]">{progressStage}</strong> ({stagePercent}%)
              </span>
              <div className="flex items-center gap-2">
                <span>Elapsed: {formatDuration(elapsedSeconds)}</span>
                {etaSeconds !== null && etaSeconds > 0 && modalState === 'running' && (
                  <>
                    <span>&bull;</span>
                    <span className="text-[#2563eb]">ETA: {formatDuration(etaSeconds)}</span>
                  </>
                )}
              </div>
            </div>

            {/* Stable Pipeline Stage Chips */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1 text-xs">
              {pipelineChips.map((chip, idx) => {
                const chipIndex1 = idx + 1;
                const isPassed =
                  modalState === 'finished' ||
                  (modalState === 'running' && chipIndex1 < currentStageIndex);
                const isCurrent =
                  modalState === 'running' && chipIndex1 === currentStageIndex;
                const isFailed =
                  modalState === 'failed' && chipIndex1 === currentStageIndex;
                const isCancelled =
                  modalState === 'cancelled' && chipIndex1 === currentStageIndex;
                const isSkipped = false;

                return (
                  <div
                    key={chip.id}
                    className={`p-2.5 rounded-xl border flex items-center gap-2 transition text-xs ${
                      isPassed
                        ? 'bg-[#f0fdf4] border-[#bbf7d0] text-[#15803d]'
                        : isSkipped
                        ? 'bg-gray-100 border-gray-200 text-gray-500'
                        : isCurrent
                        ? 'bg-[#eff6ff] border-[#bfdbfe] text-[#1e3a8a] font-bold shadow-xs'
                        : isFailed
                        ? 'bg-red-50 border-red-200 text-red-700 font-bold'
                        : isCancelled
                        ? 'bg-amber-50 border-amber-200 text-amber-800'
                        : 'bg-[#f9fafb] border-[#e5e7eb] text-[#6b7280]'
                    }`}
                  >
                    {isPassed ? (
                      <Check className="w-3.5 h-3.5 flex-none text-[#15803d]" />
                    ) : isSkipped ? (
                      <Minus className="w-3.5 h-3.5 flex-none text-gray-400" />
                    ) : isCurrent ? (
                      <Loader2 className="w-3.5 h-3.5 flex-none animate-spin text-[#2563eb]" />
                    ) : isFailed ? (
                      <X className="w-3.5 h-3.5 flex-none text-red-600" />
                    ) : isCancelled ? (
                      <RotateCcw className="w-3.5 h-3.5 flex-none text-amber-600" />
                    ) : (
                      <span className="w-2 h-2 rounded-full bg-gray-300 flex-none ml-1" />
                    )}
                    <span className="truncate">{chip.label}</span>
                    {isSkipped && <span className="text-[10px] text-gray-400 ml-auto font-normal">(Skipped)</span>}
                    {isFailed && <span className="text-[10px] text-red-500 ml-auto font-normal">(Failed)</span>}
                  </div>
                );
              })}
            </div>

            {/* Runtime Failure Card (when active import fails, e.g. missing Audio tools) */}
            {modalState === 'failed' && inlineError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 flex-none text-red-500 mt-0.5" />
                <div className="flex-1 space-y-1">
                  <p className="text-[11px] leading-relaxed text-red-700">{inlineError}</p>
                  {inlineError.includes('Audio converter needed') && (
                    <button
                      type="button"
                      onClick={() => {
                        closeModal('import');
                        setSettingsTab('general');
                        setCurrentScreen('settings');
                      }}
                      className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#2563eb] hover:text-[#1d4ed8] underline cursor-pointer"
                    >
                      <span>Open Settings to download Audio tools</span>
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Footer Actions */}
            <div className="flex items-center justify-between pt-3 border-t border-[#f1f3f5]">
              <div className="flex items-center gap-1.5 text-[11px] text-[#6b7280]">
                <Lock className="w-3 h-3 text-[#15803d]" />
                <span>100% On-Device Processing</span>
              </div>

              {/* Dynamic Buttons based on state */}
              <div className="flex items-center gap-2">
                {modalState === 'running' && (
                  <button
                    type="button"
                    onClick={handleCancel}
                    className="px-3.5 py-1.5 rounded-xl border border-red-200 text-xs font-semibold text-red-600 hover:bg-red-50 transition cursor-pointer"
                  >
                    {isCancelling ? 'Cancelling...' : 'Cancel Import'}
                  </button>
                )}

                {modalState === 'finished' && (
                  <>
                    <button
                      type="button"
                      onClick={handleResetForm}
                      className="px-3.5 py-2 rounded-xl border border-[#d6dbe2] text-xs font-semibold text-[#374151] hover:bg-gray-50 transition cursor-pointer"
                    >
                      Import another
                    </button>
                    <button
                      type="button"
                      onClick={handleOpenMeeting}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#2563eb] text-white text-xs font-bold hover:bg-[#1d4ed8] shadow-sm transition cursor-pointer"
                    >
                      <span>Open Meeting</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}

                {modalState === 'cancelled' && (
                  <>
                    <button
                      type="button"
                      onClick={() => closeModal('import')}
                      className="px-3.5 py-2 rounded-xl border border-[#d6dbe2] text-xs font-semibold text-[#374151] hover:bg-gray-50 transition cursor-pointer"
                    >
                      Close
                    </button>
                    <button
                      type="button"
                      onClick={handleResetForm}
                      className="px-4 py-2 rounded-xl bg-[#111827] text-white text-xs font-bold hover:bg-[#1f2937] transition cursor-pointer"
                    >
                      Import another
                    </button>
                  </>
                )}

                {modalState === 'failed' && (
                  <>
                    <button
                      type="button"
                      onClick={() => closeModal('import')}
                      className="px-3.5 py-2 rounded-xl border border-[#d6dbe2] text-xs font-semibold text-[#374151] hover:bg-gray-50 transition cursor-pointer"
                    >
                      Close
                    </button>
                    <button
                      type="button"
                      onClick={handleResetForm}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-bold hover:bg-red-700 transition cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Retry</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        ) : (
          /* ================= VIEW B: SELECTION & CONFIGURATION FORM ================= */
          <>
            {/* Header */}
            <div className="flex items-center justify-between px-6 pt-5 pb-3 border-b border-[#e5e7eb]">
              <div className="flex items-center gap-2 font-extrabold text-base text-[#111827]">
                <Upload className="w-4 h-4 text-[#2563eb]" />
                <span>Import Recording (Audio &amp; Video)</span>
              </div>
              <button
                onClick={() => closeModal('import')}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-lg hover:bg-gray-100 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body */}
            <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto">
              <p className="text-xs text-[#6b7280]">
                Import an audio or video recording from Zoom, Google Meet, Microsoft Teams, or local files to transcribe offline with timestamped dialogues and structured MOM notes.
              </p>

              {/* Inline Error Card with Retry Button */}
              {inlineError && (
                <div className="p-3.5 rounded-2xl bg-red-50 border border-red-200 text-red-700 text-xs flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 flex-none text-red-500 mt-0.5" />
                  <div className="flex-1 space-y-1">
                    <p className="font-bold">Validation or Import Error</p>
                    <p className="text-[11px] leading-relaxed text-red-600">{inlineError}</p>
                    {inlineError.includes('Audio converter needed') && (
                      <button
                        type="button"
                        onClick={() => {
                          closeModal('import');
                          setSettingsTab('general');
                          setCurrentScreen('settings');
                        }}
                        className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#2563eb] hover:text-[#1d4ed8] underline cursor-pointer"
                      >
                        <span>Open Settings to download Audio tools</span>
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleSelectFile}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-100 hover:bg-red-200 text-red-800 text-[11px] font-bold transition flex-none cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Retry</span>
                  </button>
                </div>
              )}

              {/* Native Dropzone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                onClick={handleSelectFile}
                className={`border-2 border-dashed rounded-2xl p-6 text-center transition flex flex-col items-center justify-center cursor-pointer ${
                  isDragging
                    ? 'border-[#2563eb] bg-blue-50/50'
                    : selectedFile
                    ? 'border-green-300 bg-green-50/20'
                    : 'border-[#d6dbe2] hover:border-[#2563eb] bg-[#fafbfc]'
                }`}
              >
                <div
                  className={`w-10 h-10 rounded-2xl flex items-center justify-center mb-2 ${
                    selectedFile && isVideo
                      ? 'bg-[#eff6ff] text-[#1d4ed8]'
                      : selectedFile
                      ? 'bg-green-50 text-green-600'
                      : 'bg-blue-50 text-[#2563eb]'
                  }`}
                >
                  {selectedFile && isVideo ? (
                    <FileVideo className="w-5 h-5" />
                  ) : (
                    <FileAudio className="w-5 h-5" />
                  )}
                </div>

                {selectedFile ? (
                  <div className="space-y-1.5 w-full">
                    <div className="text-sm font-bold text-[#111827] flex items-center justify-center gap-1.5">
                      <Check className="w-4 h-4 text-green-600 flex-none" />
                      <span className="truncate max-w-sm">{selectedFile.filename}</span>
                    </div>
                    <div className="text-xs text-[#6b7280] flex items-center justify-center gap-2 flex-wrap">
                      <span className="font-mono">{formatFileSize(selectedFile.size_bytes)}</span>
                      <span>&bull;</span>
                      <span className="inline-flex items-center gap-1 font-semibold text-xs px-2 py-0.5 rounded-md bg-gray-100 text-gray-700">
                        {isVideo ? '🎬 Video File' : '🎙️ Audio File'} ({selectedFile.format})
                      </span>
                      {selectedFile.duration_seconds > 0 && (
                        <>
                          <span>&bull;</span>
                          <span className="inline-flex items-center gap-1 font-bold text-[#1e3a8a] bg-[#dbeafe] px-2 py-0.5 rounded-md border border-[#bfdbfe]">
                            Length: {formatDuration(selectedFile.duration_seconds)}
                          </span>
                        </>
                      )}
                    </div>
                    <p className="text-[11px] text-blue-600 hover:underline pt-1">
                      Click to choose a different file
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <button
                      type="button"
                      className="px-4 py-2 rounded-xl bg-[#111827] text-white text-xs font-bold shadow-sm hover:bg-[#1f2937] transition cursor-pointer"
                    >
                      Select Audio or Video File
                    </button>
                    <div className="text-[11px] text-[#9aa2af] pt-1">
                      MP3, WAV, M4A, AAC, FLAC, OGG, OPUS, MP4, MOV, MKV, WEBM, AVI, WMV, 3GP
                    </div>
                  </div>
                )}
              </div>

              {/* Model Selector strictly from downloaded models */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-[#374151] flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Cpu className="w-3.5 h-3.5 text-[#2563eb]" />
                    <span>Transcription Model (Offline On-Device)</span>
                  </div>
                  {downloadedModels.length > 0 && (
                    <span className="text-[11px] font-semibold text-green-600">
                      {downloadedModels.length} installed
                    </span>
                  )}
                </label>

                {downloadedModels.length > 0 ? (
                  <select
                    value={selectedModel}
                    onChange={(e) => setSelectedModel(e.target.value)}
                    className="w-full text-xs font-semibold px-3 py-2 border border-[#d6dbe2] rounded-xl focus:outline-none focus:ring-1 focus:ring-[#2563eb] bg-white text-[#111827]"
                  >
                    {downloadedModels.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.sizeFormatted}) &bull; Ready
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-center justify-between">
                    <span>No transcription models downloaded yet.</span>
                    <button
                      type="button"
                      onClick={() => {
                        closeModal('import');
                        setSettingsTab('transcription');
                        setCurrentScreen('settings');
                      }}
                      className="inline-flex items-center gap-1 font-bold text-[#2563eb] hover:underline"
                    >
                      <span>Settings &gt; Transcription</span>
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Footer */}
            <div className="flex items-center justify-end gap-2 px-6 py-4 bg-[#f9fafb] border-t border-[#e5e7eb]">
              <button
                type="button"
                onClick={() => closeModal('import')}
                className="px-4 py-2 rounded-xl border border-[#d6dbe2] text-xs font-bold text-[#374151] hover:bg-white transition cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleStartImport}
                disabled={!selectedFile || downloadedModels.length === 0}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#2563eb] text-white text-xs font-bold hover:bg-[#1d4ed8] shadow-sm transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-yellow-300" />
                <span>Import &amp; Transcribe</span>
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
