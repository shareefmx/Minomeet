import React, { useState, useEffect, useRef } from 'react';
import { useMeeting } from '../../context/MeetingContext';
import { api, AudioFileInfo } from '../../services/api';
import { listen, UnlistenFn } from '@tauri-apps/api/event';
import {
  Upload,
  X,
  FileAudio,
  FileVideo,
  Check,
  Loader2,
  Cpu,
  Sparkles,
  Activity,
  CheckCircle2,
  Lock,
  AlertCircle,
  RefreshCw,
  ExternalLink
} from 'lucide-react';

export const ImportAudioModal: React.FC = () => {
  const {
    modals,
    closeModal,
    setCurrentScreen,
    setSettingsTab,
    selectMeeting,
    refreshMeetings,
    showToast,
    transcriptionModels,
    activeTranscriptionModel,
    generateSummaryForActive
  } = useMeeting();

  const [selectedFile, setSelectedFile] = useState<AudioFileInfo | null>(null);
  const [autoSummarize, setAutoSummarize] = useState<boolean>(true);
  const [selectedModel, setSelectedModel] = useState<string>(activeTranscriptionModel?.id || 'parakeet-tdt-0.6b-v3-int8');
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [progressPercent, setProgressPercent] = useState<number>(0);
  const [progressStage, setProgressStage] = useState<string>('preparing');
  const [progressMessage, setProgressMessage] = useState<string>('Preparing media pipeline...');
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);

  // Filter downloaded models strictly
  const downloadedModels = transcriptionModels.filter(
    (m) => m.status === 'downloaded'
  );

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

  // Listen to Tauri import events (import-progress, import-complete, import-error)
  useEffect(() => {
    const unlisteners: UnlistenFn[] = [];
    let isSubscribed = true;

    const setupListeners = async () => {
      try {
        const unlistenProgress = await listen<{
          stage: string;
          progress_percentage: number;
          message: string;
          elapsed_seconds: number;
        }>('import-progress', (event) => {
          if (!isSubscribed) return;
          setIsUploading(true);
          setProgressPercent(event.payload.progress_percentage || 0);
          setProgressStage(event.payload.stage || 'processing');
          setProgressMessage(event.payload.message || 'Processing audio...');
          if (typeof event.payload.elapsed_seconds === 'number') {
            setElapsedSeconds(event.payload.elapsed_seconds);
          }
        });
        unlisteners.push(unlistenProgress);

        const unlistenComplete = await listen<{
          meeting_id: string;
          title: string;
          segments_count: number;
          duration_seconds: number;
        }>('import-complete', async (event) => {
          if (!isSubscribed) return;
          setProgressPercent(100);
          setProgressMessage('Import complete! Opening meeting...');

          await refreshMeetings();

          try {
            const meeting = await api.getMeeting(event.payload.meeting_id);
            if (meeting) {
              selectMeeting(meeting);
              if (autoSummarize) {
                setTimeout(() => {
                  generateSummaryForActive().catch((e) =>
                    console.warn('Auto-summary error on import:', e)
                  );
                }, 250);
              }
            }
          } catch (e) {
            console.error('Failed to load imported meeting:', e);
          }

          showToast(
            'Recording imported successfully!',
            `${event.payload.segments_count} segments transcribed`,
            'success'
          );

          setTimeout(() => {
            if (!isSubscribed) return;
            setIsUploading(false);
            closeModal('import');
            setSelectedFile(null);
            setProgressPercent(0);
            setInlineError(null);
          }, 400);
        });
        unlisteners.push(unlistenComplete);

        const unlistenError = await listen<{ error: string }>('import-error', (event) => {
          if (!isSubscribed) return;
          setIsUploading(false);
          setProgressPercent(0);
          const errMsg = event.payload?.error || 'Import failed';
          setInlineError(errMsg);
          showToast('Import failed', errMsg, 'error');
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
  }, [closeModal, refreshMeetings, selectMeeting, showToast, autoSummarize, generateSummaryForActive]);

  if (!modals.import) return null;

  const isVideoFormat = (format?: string) => {
    if (!format) return false;
    const f = format.toUpperCase();
    return ['MP4', 'MOV', 'MKV', 'WEBM', 'AVI', 'WMV', 'M4V', 'FLV', '3GP', 'TS'].includes(f);
  };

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
    } catch (err: any) {
      const msg = typeof err === 'string' ? err : (err?.message || 'File validation failed');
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
      const filePath = (file as any).path;
      if (filePath) {
        try {
          const info = await api.validateAudioFile(filePath);
          setSelectedFile(info);
        } catch (err: any) {
          const msg = typeof err === 'string' ? err : (err?.message || 'Validation failed');
          setInlineError(msg);
          showToast('Validation Error', msg, 'error');
        }
      } else {
        // Browser File object fallback when drag path is restricted
        setInlineError('Please click the selector button to pick files with native file access.');
      }
    }
  };

  const handleImport = async () => {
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
    setIsUploading(true);
    setProgressPercent(2);
    setProgressStage('preparing');
    setProgressMessage('Initializing transcription engine...');
    setElapsedSeconds(0);

    const chosenModelObj = downloadedModels.find((m) => m.id === selectedModel);
    const provider = chosenModelObj?.family === 'parakeet' || selectedModel.startsWith('parakeet')
      ? 'parakeet'
      : 'whisper';

    try {
      await api.startImportAudio({
        sourcePath: selectedFile.path,
        title: selectedFile.filename,
        model: selectedModel,
        provider
      });
    } catch (err: any) {
      setIsUploading(false);
      setProgressPercent(0);
      const msg = typeof err === 'string' ? err : (err?.message || 'Failed to start import');
      setInlineError(msg);
      showToast('Import Error', msg, 'error');
    }
  };

  const handleCancel = async () => {
    try {
      await api.cancelImport();
      setIsUploading(false);
      setProgressPercent(0);
      showToast('Import Cancelled', 'Temporary resources cleaned up.', 'info');
    } catch (err) {
      console.error('Failed to cancel import:', err);
    }
  };

  const chosenModel = downloadedModels.find((m) => m.id === selectedModel) || downloadedModels[0];
  const isVideo = selectedFile ? isVideoFormat(selectedFile.format) : false;

  // Stages array for the progress stepper
  const stages = isVideo
    ? [
        { id: 'preparing', label: '1. Ingestion', matchPct: 5 },
        { id: 'extracting_audio', label: '2. Video Audio Extract', matchPct: 10 },
        { id: 'decoding', label: '3. Decode & Resample', matchPct: 20 },
        { id: 'detecting_speech', label: '4. VAD Speech Filter', matchPct: 25 },
        { id: 'transcribing', label: '5. Neural Transcription', matchPct: 30 },
        { id: 'saving', label: '6. MOM Storage', matchPct: 88 }
      ]
    : [
        { id: 'preparing', label: '1. Ingestion', matchPct: 5 },
        { id: 'decoding', label: '2. Decode & Resample', matchPct: 15 },
        { id: 'detecting_speech', label: '3. VAD Speech Filter', matchPct: 25 },
        { id: 'transcribing', label: '4. Neural Transcription', matchPct: 30 },
        { id: 'saving', label: '5. MOM Storage', matchPct: 88 }
      ];

  return (
    <div className="fixed inset-0 bg-[#0f1117]/65 backdrop-blur-xs flex items-center justify-center z-50 p-3 sm:p-4 select-none">
      <div className="bg-white rounded-3xl shadow-2xl border border-[#e5e7eb] w-[calc(100vw-2rem)] max-w-xl max-h-[calc(100dvh-2rem)] overflow-y-auto no-scrollbar animate-in fade-in zoom-in-95 duration-200 flex flex-col">
        
        {/* ================= STAGE 1: REAL ON-DEVICE PROGRESS UI ================= */}
        {isUploading ? (
          <div className="p-5 sm:p-8 space-y-6">
            {/* Header Status */}
            <div className="flex items-center justify-between border-b border-[#f1f3f5] pb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-blue-50 text-[#2563eb] flex items-center justify-center">
                  <Activity className="w-4 h-4 animate-pulse" />
                </div>
                <div>
                  <h3 className="font-extrabold text-sm text-[#111827]">
                    On-Device AI Transcription
                  </h3>
                  <p className="text-[11px] text-[#6b7280]">
                    Local neural speech decoding in progress
                  </p>
                </div>
              </div>

              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#eff6ff] border border-[#bfdbfe] text-[11px] font-bold text-[#1e3a8a]">
                <Cpu className="w-3 h-3 text-[#2563eb]" />
                <span>{chosenModel?.name || 'Whisper'}</span>
              </div>
            </div>

            {/* Giant Percentage & Soundwave Equalizer Display */}
            <div className="flex flex-col items-center justify-center py-4 space-y-4">
              {/* Soundwave Bouncing Bars */}
              <div className="flex items-center justify-center gap-1.5 h-12">
                <span className="w-1.5 bg-gradient-to-t from-[#2563eb] to-[#60a5fa] rounded-full animate-eq-1 shadow-xs" />
                <span className="w-1.5 bg-gradient-to-t from-[#2563eb] to-[#818cf8] rounded-full animate-eq-2 shadow-xs" />
                <span className="w-1.5 bg-gradient-to-t from-[#4f46e5] to-[#a78bfa] rounded-full animate-eq-3 shadow-xs" />
                <span className="w-1.5 bg-gradient-to-t from-[#2563eb] to-[#38bdf8] rounded-full animate-eq-4 shadow-xs" />
                <span className="w-1.5 bg-gradient-to-t from-[#7c3aed] to-[#c084fc] rounded-full animate-eq-5 shadow-xs" />
                <span className="w-1.5 bg-gradient-to-t from-[#2563eb] to-[#60a5fa] rounded-full animate-eq-6 shadow-xs" />
                <span className="w-1.5 bg-gradient-to-t from-[#4f46e5] to-[#818cf8] rounded-full animate-eq-7 shadow-xs" />
              </div>

              {/* Numerical Percentage & Elapsed Time */}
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
                  {progressPercent === 100 ? (
                    <span className="text-green-600 flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Complete
                    </span>
                  ) : (
                    <>
                      <Loader2 className="w-3.5 h-3.5 text-[#2563eb] animate-spin" />
                      <span>{progressMessage}</span>
                      {elapsedSeconds > 0 && (
                        <span className="font-mono text-[11px] text-[#6b7280] bg-gray-100 px-1.5 py-0.5 rounded">
                          {formatDuration(elapsedSeconds)}
                        </span>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Progress Bar */}
            <div className="space-y-2">
              <div className="w-full h-3 bg-[#e2e8f0] rounded-full overflow-hidden p-0.5 relative shadow-inner">
                <div
                  className="h-full bg-gradient-to-r from-[#2563eb] via-[#4f46e5] to-[#7c3aed] rounded-full transition-all duration-300 ease-out relative overflow-hidden"
                  style={{ width: `${Math.max(progressPercent, 4)}%` }}
                >
                  <div className="absolute inset-0 bg-white/30 animate-shimmer w-1/2" />
                </div>
              </div>
              <div className="flex justify-between text-[11px] font-mono text-[#9aa2af]">
                <span>Stage: {progressStage}</span>
                <span>Elapsed: {formatDuration(elapsedSeconds)}</span>
              </div>
            </div>

            {/* Stepper Indicators */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2 text-xs">
              {stages.map((st) => {
                const isPassed = progressPercent > st.matchPct || progressPercent === 100;
                const isCurrent = progressStage === st.id;
                return (
                  <div
                    key={st.id}
                    className={`p-2 rounded-xl border flex items-center gap-2 transition ${
                      isPassed
                        ? 'bg-[#f0fdf4] border-[#bbf7d0] text-[#15803d]'
                        : isCurrent
                        ? 'bg-[#eff6ff] border-[#bfdbfe] text-[#1e3a8a] font-bold'
                        : 'bg-[#f9fafb] border-[#e5e7eb] text-[#6b7280]'
                    }`}
                  >
                    {isPassed ? (
                      <Check className="w-3.5 h-3.5 flex-none text-[#15803d]" />
                    ) : isCurrent ? (
                      <Loader2 className="w-3.5 h-3.5 flex-none animate-spin text-[#2563eb]" />
                    ) : (
                      <span className="w-2 h-2 rounded-full bg-gray-300 flex-none ml-1" />
                    )}
                    <span className="truncate">{st.label}</span>
                  </div>
                );
              })}
            </div>

            {/* Cancel Button & Privacy Footer */}
            <div className="flex items-center justify-between pt-2 border-t border-[#f1f3f5]">
              <div className="flex items-center gap-1.5 text-[11px] text-[#6b7280]">
                <Lock className="w-3 h-3 text-[#15803d]" />
                <span>100% On-Device Processing</span>
              </div>
              <button
                type="button"
                onClick={handleCancel}
                className="px-3.5 py-1.5 rounded-xl border border-red-200 text-xs font-semibold text-red-600 hover:bg-red-50 transition cursor-pointer"
              >
                Cancel Import
              </button>
            </div>
          </div>
        ) : (
          /* ================= STAGE 2: SELECTION & CONFIGURATION UI ================= */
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
                      ? 'bg-purple-50 text-[#7c3aed]'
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

              {/* Auto Summarize Checkbox */}
              <label className="flex items-center gap-2.5 text-xs text-[#374151] cursor-pointer select-none pt-1">
                <input
                  type="checkbox"
                  checked={autoSummarize}
                  onChange={(e) => setAutoSummarize(e.target.checked)}
                  className="w-4 h-4 text-[#2563eb] rounded border-gray-300 focus:ring-[#2563eb]"
                />
                <span className="font-medium">
                  Automatically generate structured AI Minutes of Meeting (MOM) on complete
                </span>
              </label>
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
                onClick={handleImport}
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
