import React, { useRef, useEffect, useState, useCallback } from 'react';
import { useMeeting } from '../../context/MeetingContext';
import { Copy, Pause, Play, Square, X, ArrowDown } from 'lucide-react';
import { exportService } from '../../services/export';
import { speechService } from '../../services/speech';

const SCROLL_BOTTOM_THRESHOLD_PX = 48;

export const RecordingScreen: React.FC = () => {
  const {
    recordingTimer,
    liveTranscript,
    interimTranscript,
    interimLine,
    stopRecording,
    cancelRecording,
    showToast
  } = useMeeting();

  const [isPaused, setIsPaused] = useState(false);
  const [autoScrollEnabled, setAutoScrollEnabled] = useState(true);
  const scrollRef = useRef<HTMLDivElement>(null);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setAutoScrollEnabled(distanceFromBottom < SCROLL_BOTTOM_THRESHOLD_PX);
  }, []);

  const jumpToLatest = useCallback(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
    setAutoScrollEnabled(true);
  }, []);

  // Auto-scroll only when the user has not scrolled up away from the bottom
  useEffect(() => {
    if (autoScrollEnabled && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [liveTranscript, interimTranscript, interimLine, autoScrollEnabled]);

  const formatTimer = (seconds: number) => {
    const m = String(Math.floor(seconds / 60)).padStart(2, '0');
    const s = String(seconds % 60).padStart(2, '0');
    return `${m}:${s}`;
  };

  const handleCopy = async () => {
    const text = liveTranscript.map(l => `[${l.time}] ${l.speaker ? `${l.speaker}: ` : ''}${l.text}`).join('\n');
    await exportService.copyToClipboard(text);
    showToast('Copied to clipboard', `${liveTranscript.length} transcript lines copied.`, 'success');
  };

  const togglePause = async () => {
    try {
      if (isPaused) {
        await speechService.resumeCapture();
        setIsPaused(false);
        showToast('Recording Resumed', '', 'info');
      } else {
        await speechService.pauseCapture();
        setIsPaused(true);
        showToast('Recording Paused', '', 'info');
      }
    } catch (e: any) {
      showToast('Pause Error', e?.message || String(e), 'error');
    }
  };

  const getSpeakerBadgeStyle = (speaker?: string) => {
    const s = (speaker || 'You (Microphone)').toLowerCase();
    if (s.includes('mic') || s.includes('you') || s.includes('1')) {
      return 'bg-[#eff6ff] text-[#1e40af] border border-[#bfdbfe]';
    } else if (s.includes('system') || s.includes('remote') || s.includes('participant') || s.includes('meeting') || s.includes('2')) {
      return 'bg-[#ecfdf5] text-[#065f46] border border-[#a7f3d0]';
    }
    return 'bg-[#f3f4f6] text-[#374151] border border-[#e5e7eb]';
  };

  return (
    <div className="flex-1 flex flex-col h-full relative overflow-hidden bg-white text-[#111827]">
      {/* Top Header Bar */}
      <div className="flex items-center justify-between px-4 sm:px-6 py-3 border-b border-[#e5e7eb] bg-[#fdfdfe] flex-wrap gap-2 flex-none">
        {/* Status Pill */}
        <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
          <div className="flex items-center gap-2 bg-[#f9fafb] border border-[#e5e7eb] px-3 sm:px-3.5 py-1.5 rounded-full text-xs font-bold text-[#374151] shadow-inner">
            <span className={`w-2.5 h-2.5 rounded-full bg-[#e2564c] ${isPaused ? 'opacity-40' : 'animate-pulse'}`} />
            <span>{isPaused ? 'Paused' : 'Recording'} &bull; {formatTimer(recordingTimer)}</span>
          </div>
        </div>

        {/* Right actions */}
        <div className="flex items-center gap-2">
          <button
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#d6dbe2] bg-white text-xs font-bold text-[#374151] hover:bg-[#f3f4f6] transition shadow-sm cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>Copy</span>
          </button>
          <button
            onClick={cancelRecording}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#fee2e2] bg-[#fef2f2] text-xs font-bold text-[#991b1b] hover:bg-[#fee2e2] transition shadow-sm cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            <span>Cancel</span>
          </button>
        </div>
      </div>

      {/* Live Transcript Stream Container */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-8 py-4 sm:py-6 space-y-2.5 pb-36 sm:pb-28 no-scrollbar relative"
      >
        {liveTranscript.length === 0 && !interimLine && !interimTranscript ? (
          <div className="flex flex-col items-center justify-center h-full text-center py-20">
            <div className="flex items-center gap-2 text-sm text-[#9aa2af] font-medium animate-pulse">
              <span className="w-2.5 h-2.5 rounded-full bg-[#3b82f6] animate-ping" />
              <span>Listening in real-time with sub-50ms latency…</span>
            </div>
            <p className="text-xs text-[#9aa2af] mt-2">
              Ready to transcribe speech in real-time
            </p>
          </div>
        ) : (
          <>
            {liveTranscript.map((line, idx) => (
              <div
                key={line.id || idx}
                data-segment-id={line.id}
                className="flex items-start gap-3 text-[14.5px] leading-relaxed group py-1"
              >
                <span className="text-xs text-[#9aa2af] font-mono tabular-nums select-none pt-0.5 min-w-[48px]">
                  [{line.time}]
                </span>
                <div className="flex-1 min-w-0">
                  {line.speaker && !['you', 'remote', 'audio', 'speaker', 'unknown'].includes(line.speaker.trim().toLowerCase()) && (
                    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded mr-1.5 ${getSpeakerBadgeStyle(line.speaker)}`}>
                      {line.speaker}
                    </span>
                  )}
                  <span
                    contentEditable
                    suppressContentEditableWarning
                    className="text-[#1f2937] hover:bg-yellow-50/70 p-0.5 rounded transition"
                  >
                    {line.text}
                  </span>
                </div>
              </div>
            ))}

            {/* Open Segment Partial / In-Progress Line (replaced in place without layout jump) */}
            {(interimLine || interimTranscript) && (
              <div
                data-segment-partial={interimLine?.segmentId || 'live-interim'}
                className="flex items-start gap-3 text-[14.5px] leading-relaxed py-1 min-h-[28px] transition-opacity"
              >
                <span className="text-xs text-[#9ca3af] font-mono tabular-nums select-none pt-0.5 min-w-[48px] flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#9ca3af] animate-pulse" />
                  <span>{interimLine?.time ? `[${interimLine.time}]` : 'Live'}</span>
                </span>
                <div className="flex-1 min-w-0">
                  <span className="text-[#6b7280] italic">
                    {(interimLine?.text || interimTranscript) && (interimLine?.text || interimTranscript) !== '...'
                      ? (interimLine?.text || interimTranscript)
                      : '…'}
                  </span>
                </div>
              </div>
            )}
          </>
        )}

        {/* Live Listening Indicator */}
        {!isPaused && (liveTranscript.length > 0 || Boolean(interimLine) || Boolean(interimTranscript)) && (
          <div className="flex items-center gap-2 text-xs text-[#9aa2af] pt-2 font-medium">
            <span className="w-2 h-2 rounded-full bg-[#10b981] animate-pulse-dot" />
            <span>Live transcription active…</span>
          </div>
        )}
      </div>

      {/* Jump to latest button when user scrolled up */}
      {!autoScrollEnabled && (liveTranscript.length > 0 || Boolean(interimLine) || Boolean(interimTranscript)) && (
        <button
          type="button"
          onClick={jumpToLatest}
          className="absolute bottom-20 left-1/2 -translate-x-1/2 z-30 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#1e293b] text-white text-xs font-semibold shadow-lg hover:bg-[#0f172a] transition cursor-pointer"
        >
          <ArrowDown className="w-3.5 h-3.5" />
          <span>Jump to latest</span>
        </button>
      )}

      {/* Floating Bottom Recording Control Bar */}
      <div className="absolute bottom-4 sm:bottom-6 left-1/2 transform -translate-x-1/2 bg-white/95 backdrop-blur-md rounded-2xl sm:rounded-full shadow-2xl border border-[#d6dbe2] flex flex-wrap items-center justify-center gap-2.5 sm:gap-3.5 px-3.5 sm:px-4 py-2 z-30 max-w-[calc(100vw-2rem)]">
        {/* Pause/Resume button */}
        <button
          onClick={togglePause}
          className="w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center bg-white border border-[#d6dbe2] text-[#374151] hover:bg-[#f3f4f6] transition cursor-pointer shadow-sm flex-none"
          title={isPaused ? 'Resume Recording' : 'Pause Recording'}
        >
          {isPaused ? <Play className="w-4 h-4 fill-current ml-0.5" /> : <Pause className="w-4 h-4 fill-current" />}
        </button>

        {/* Stop Button */}
        <button
          onClick={stopRecording}
          className="inline-flex items-center gap-2 px-4 sm:px-5 py-2 sm:py-2.5 rounded-full bg-[#e2564c] hover:bg-[#c2453c] text-white font-bold text-xs shadow-md transition active:scale-95 cursor-pointer ring-4 ring-[#e2564c]/20 flex-none"
          title="Stop & Save Meeting"
        >
          <Square className="w-3.5 h-3.5 fill-current" />
          <span>STOP RECORDING</span>
        </button>

        {/* Animated Wave Bars */}
        <div className="flex items-center gap-1 px-1.5 sm:px-2 h-6 flex-none">
          <span className={`w-1 bg-[#e2564c] rounded-full h-3 ${isPaused ? 'h-1' : 'animate-wave-1'}`} />
          <span className={`w-1 bg-[#e2564c] rounded-full h-5 ${isPaused ? 'h-1' : 'animate-wave-2'}`} />
          <span className={`w-1 bg-[#e2564c] rounded-full h-2.5 ${isPaused ? 'h-1' : 'animate-wave-3'}`} />
          <span className={`w-1 bg-[#e2564c] rounded-full h-4.5 ${isPaused ? 'h-1' : 'animate-wave-4'}`} />
          <span className={`w-1 bg-[#e2564c] rounded-full h-3.5 ${isPaused ? 'h-1' : 'animate-wave-5'}`} />
        </div>
      </div>
    </div>
  );
};
