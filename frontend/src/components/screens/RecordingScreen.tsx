import React, { useRef, useEffect, useState, useCallback } from 'react';
import { useMeeting } from '../../context/MeetingContext';
import {
  Copy,
  Pause,
  Play,
  Square,
  X,
  ArrowDown,
  Languages,
  Volume2,
  VolumeX,
  Mic,
  MicOff,
  Info,
} from 'lucide-react';
import { exportService } from '../../services/export';
import { speechService } from '../../services/speech';
import { INTERPRETER_BETA_NOTICES } from '../../types/interpreter';

const SCROLL_BOTTOM_THRESHOLD_PX = 48;

export const RecordingScreen: React.FC = () => {
  const {
    recordingTimer,
    liveTranscript,
    interimTranscript,
    interimLine,
    stopRecording,
    cancelRecording,
    showToast,
    isInterpreterActive,
    interpreterConfig,
    interpreterSegments,
    interpreterDiagnostics,
    isInterpreterPaused,
    isIncomingMuted,
    isOutgoingMuted,
    toggleInterpreterPause,
    toggleIncomingMute,
    toggleOutgoingMute,
  } = useMeeting();

  const [isPaused, setIsPaused] = useState(false);
  const [interpreterViewMode, setInterpreterViewMode] = useState<'both' | 'original' | 'translated'>('both');
  const [showBetaInfoPopover, setShowBetaInfoPopover] = useState(false);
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
    const text = isInterpreterActive
      ? interpreterSegments
          .map((s) => {
            const mm = String(Math.floor(s.startTimeMs / 60000)).padStart(2, '0');
            const ss = String(Math.floor((s.startTimeMs % 60000) / 1000)).padStart(2, '0');
            const who = s.direction === 'outgoing' ? 'You' : 'Participant';
            return `[${mm}:${ss}] ${who}: ${s.originalText}${s.translatedText ? `\n  -> ${s.translatedText}` : ''}`;
          })
          .join('\n')
      : liveTranscript.map((l) => `[${l.time}] ${l.speaker ? `${l.speaker}: ` : ''}${l.text}`).join('\n');
    await exportService.copyToClipboard(text);
    const count = isInterpreterActive ? interpreterSegments.length : liveTranscript.length;
    showToast('Copied to clipboard', `${count} transcript lines copied.`, 'success');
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
    } else if (
      s.includes('system') ||
      s.includes('remote') ||
      s.includes('participant') ||
      s.includes('meeting') ||
      s.includes('2')
    ) {
      return 'bg-[#ecfdf5] text-[#065f46] border border-[#a7f3d0]';
    }
    return 'bg-[#f3f4f6] text-[#374151] border border-[#e5e7eb]';
  };

  const measuredP50 = interpreterDiagnostics?.p50E2eLatencyMs ?? 0;
  const delayExceeded = Boolean(interpreterDiagnostics?.targetDelayExceeded || measuredP50 > 5000);

  return (
    <div className="flex-1 flex flex-col h-full relative overflow-hidden bg-white text-[#111827]">
      {/* Top Header Bar */}
      <div className="flex items-center justify-between px-4 sm:px-6 py-3 border-b border-[#e5e7eb] bg-[#fdfdfe] flex-wrap gap-2 flex-none relative">
        {/* Status Pill */}
        <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
          <div className="flex items-center gap-2 bg-[#f9fafb] border border-[#e5e7eb] px-3 sm:px-3.5 py-1.5 rounded-full text-xs font-bold text-[#374151] shadow-inner">
            <span className={`w-2.5 h-2.5 rounded-full bg-[#e2564c] ${isPaused ? 'opacity-40' : 'animate-pulse'}`} />
            <span>{isPaused ? 'Paused' : 'Recording'} &bull; {formatTimer(recordingTimer)}</span>
          </div>
          {isInterpreterActive && interpreterConfig && (
            <div className="flex items-center gap-1.5 bg-[#eff6ff] border border-[#bfdbfe] px-3 py-1 rounded-full text-xs font-bold text-[#1d4ed8]">
              <Languages className="w-3.5 h-3.5" />
              <span>
                AI Interpreter &bull; BETA &bull;{' '}
                {interpreterConfig.direction === 'incoming'
                  ? `${interpreterConfig.participantLanguage.toUpperCase()} \u2192 ${interpreterConfig.myLanguage.toUpperCase()}`
                  : interpreterConfig.direction === 'outgoing'
                  ? `${interpreterConfig.myLanguage.toUpperCase()} \u2192 ${interpreterConfig.participantLanguage.toUpperCase()}`
                  : `${interpreterConfig.myLanguage.toUpperCase()} \u2194 ${interpreterConfig.participantLanguage.toUpperCase()}`}
              </span>
              <button
                type="button"
                onClick={() => setShowBetaInfoPopover((v) => !v)}
                aria-label="AI Interpreter notices"
                title="Show AI Interpreter Beta notices"
                className="p-0.5 rounded-full hover:bg-[#dbeafe] text-[#1d4ed8] cursor-pointer"
              >
                <Info className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {isInterpreterActive && delayExceeded && (
            <div
              data-testid="live-measured-delay-pill"
              className="px-2.5 py-1 rounded-full bg-[#fffbeb] border border-[#fde68a] text-[11px] font-semibold text-[#92400e]"
            >
              Measured delay: {(measuredP50 / 1000).toFixed(1)}s P50
            </div>
          )}
        </div>

        {/* Compact Beta Info Popover on Live Screen */}
        {isInterpreterActive && showBetaInfoPopover && (
          <div
            data-testid="live-interpreter-info-popover"
            className="absolute left-4 top-14 z-40 w-full max-w-md rounded-2xl border border-[#bfdbfe] bg-white shadow-xl p-4 text-xs space-y-2 text-[#1e3a8a]"
          >
            <div className="flex items-center justify-between font-bold">
              <span>AI Interpreter (Beta) Notices</span>
              <button
                type="button"
                onClick={() => setShowBetaInfoPopover(false)}
                className="p-1 rounded-lg hover:bg-[#f3f4f6] text-[#6b7280] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="text-[#374151]">{INTERPRETER_BETA_NOTICES.whatItDoes}</p>
            <p className="text-[#1e40af] font-medium">{INTERPRETER_BETA_NOTICES.useHeadphones}</p>
            <p className="text-[#374151]">
              {measuredP50 > 5000
                ? `Live measured delay on this device: ${(measuredP50 / 1000).toFixed(1)}s P50.`
                : INTERPRETER_BETA_NOTICES.betaDelay}
            </p>
            <p className="text-[11px] text-[#6b7280]">{INTERPRETER_BETA_NOTICES.disclosure}</p>
          </div>
        )}

        {/* Right actions */}
        <div className="flex items-center gap-2 flex-wrap">
          {isInterpreterActive && (
            <>
              <div className="inline-flex rounded-lg border border-[#e5e7eb] bg-[#f9fafb] p-0.5 text-[11px] font-semibold">
                {(['original', 'translated', 'both'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setInterpreterViewMode(m)}
                    className={`px-2 py-1 rounded-md capitalize cursor-pointer ${
                      interpreterViewMode === m ? 'bg-white text-[#2563eb] shadow-2xs' : 'text-[#6b7280]'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={toggleInterpreterPause}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#d6dbe2] bg-white text-xs font-semibold text-[#374151] hover:bg-[#f3f4f6] cursor-pointer"
                title={isInterpreterPaused ? 'Resume Translation' : 'Pause Translation'}
              >
                {isInterpreterPaused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
                <span>{isInterpreterPaused ? 'Resume Trans.' : 'Pause Trans.'}</span>
              </button>
              {interpreterConfig?.enableIncomingVoice &&
                (interpreterConfig.direction === 'incoming' || interpreterConfig.direction === 'both') && (
                  <button
                    type="button"
                    onClick={toggleIncomingMute}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                      isIncomingMuted
                        ? 'border-[#fecaca] bg-[#fef2f2] text-[#991b1b]'
                        : 'border-[#bfdbfe] bg-[#eff6ff] text-[#1d4ed8]'
                    }`}
                    title={isIncomingMuted ? 'Unmute Incoming Voice' : 'Mute Incoming Voice'}
                  >
                    {isIncomingMuted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                    <span>{isIncomingMuted ? 'In Muted' : 'Mute In'}</span>
                  </button>
                )}
              {interpreterConfig?.enableOutgoingVoice &&
                (interpreterConfig.direction === 'outgoing' || interpreterConfig.direction === 'both') && (
                  <button
                    type="button"
                    onClick={toggleOutgoingMute}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                      isOutgoingMuted
                        ? 'border-[#fecaca] bg-[#fef2f2] text-[#991b1b]'
                        : 'border-[#bfdbfe] bg-[#eff6ff] text-[#1d4ed8]'
                    }`}
                    title={isOutgoingMuted ? 'Unmute Outgoing Voice' : 'Mute Outgoing Voice'}
                  >
                    {isOutgoingMuted ? <MicOff className="w-3 h-3" /> : <Mic className="w-3 h-3" />}
                    <span>{isOutgoingMuted ? 'Out Muted' : 'Mute Out'}</span>
                  </button>
                )}
            </>
          )}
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
        {isInterpreterActive ? (
          interpreterSegments.length === 0 && !interimLine && !interimTranscript ? (
            <div className="flex flex-col items-center justify-center h-full text-center py-20">
              <div className="flex items-center gap-2 text-sm text-[#9aa2af] font-medium animate-pulse">
                <span className="w-2.5 h-2.5 rounded-full bg-[#3b82f6] animate-ping" />
                <span>AI Interpreter listening in real time…</span>
              </div>
              <p className="text-xs text-[#9aa2af] mt-2">
                Speak normally; bilingual subtitles appear once sentences finalize (expect about 2 to 5 s)
              </p>
            </div>
          ) : (
            <>
              <div className="space-y-3" data-testid="interpreter-transcript-view">
                {interpreterSegments.map((seg) => {
                  const isYou = seg.direction === 'outgoing';
                  const srcCode = (seg.detectedLanguage || seg.configuredSourceLanguage).toUpperCase();
                  const dstCode = seg.targetLanguage.toUpperCase();
                  const mm = String(Math.floor(seg.startTimeMs / 60000)).padStart(2, '0');
                  const ss = String(Math.floor((seg.startTimeMs % 60000) / 1000)).padStart(2, '0');
                  const isOriginalOnly = seg.translationStatus === 'original_only';
                  return (
                    <div
                      key={seg.segmentId}
                      data-segment-id={seg.segmentId}
                      className="p-3.5 rounded-xl border border-[#e5e7eb] bg-[#fdfdfe] shadow-2xs space-y-1.5"
                    >
                      <div className="flex items-center justify-between text-xs text-[#6b7280]">
                        <span
                          className={`font-bold px-2 py-0.5 rounded uppercase tracking-wide ${
                            isYou
                              ? 'bg-[#eff6ff] text-[#1e40af]'
                              : 'bg-[#ecfdf5] text-[#065f46]'
                          }`}
                        >
                          {isYou
                            ? isOriginalOnly
                              ? 'YOU'
                              : `YOU (${srcCode} \u2192 ${dstCode})`
                            : isOriginalOnly
                            ? 'PARTICIPANT'
                            : `PARTICIPANT (${srcCode} \u2192 ${dstCode})`}
                        </span>
                        <span className="font-mono tabular-nums">{mm}:{ss}</span>
                      </div>

                      {isOriginalOnly ? (
                        <div className="text-[14px] text-[#111827]">
                          <span className="font-semibold text-[11px] uppercase tracking-wide text-[#6b7280] mr-1.5">
                            Original ({srcCode}):
                          </span>
                          {seg.originalText}
                        </div>
                      ) : (
                        <>
                          {(interpreterViewMode === 'original' || interpreterViewMode === 'both') && (
                            <div className="text-[13.5px] text-[#4b5563]">
                              <span className="font-semibold text-[11px] uppercase tracking-wide text-[#9ca3af] mr-1.5">
                                Original ({srcCode}):
                              </span>
                              {seg.originalText}
                            </div>
                          )}
                          {(interpreterViewMode === 'translated' || interpreterViewMode === 'both') && (
                            <div className="text-[14.5px] font-medium text-[#111827]">
                              <span className="font-semibold text-[11px] uppercase tracking-wide text-[#2563eb] mr-1.5">
                                Translated ({dstCode}):
                              </span>
                              {seg.translatedText ||
                                (seg.translationStatus === 'failed'
                                  ? '(Translation failed — original preserved)'
                                  : seg.translationStatus === 'paused'
                                  ? '(Translation paused)'
                                  : seg.translationStatus === 'same_language'
                                  ? seg.originalText
                                  : 'Translating…')}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
              {(interimLine || interimTranscript) && (
                <div
                  data-segment-partial={interimLine?.segmentId || 'live-interim'}
                  className="flex items-start gap-3 text-[13.5px] leading-relaxed py-1 min-h-[28px] text-[#6b7280] italic"
                >
                  <span className="text-xs text-[#9ca3af] font-mono tabular-nums">
                    {interimLine?.time ? `[${interimLine.time}]` : 'Live'}
                  </span>
                  <span>{interimLine?.text || interimTranscript}</span>
                </div>
              )}
            </>
          )
        ) : liveTranscript.length === 0 && !interimLine && !interimTranscript ? (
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
                  {line.speaker &&
                    !['you', 'remote', 'audio', 'speaker', 'unknown'].includes(
                      line.speaker.trim().toLowerCase()
                    ) && (
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded mr-1.5 ${getSpeakerBadgeStyle(
                          line.speaker
                        )}`}
                      >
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
                    {(interimLine?.text || interimTranscript) &&
                    (interimLine?.text || interimTranscript) !== '...'
                      ? interimLine?.text || interimTranscript
                      : '…'}
                  </span>
                </div>
              </div>
            )}
          </>
        )}

        {!isInterpreterActive &&
          !isPaused &&
          (liveTranscript.length > 0 || Boolean(interimLine) || Boolean(interimTranscript)) && (
            <div className="flex items-center gap-2 text-xs text-[#9aa2af] pt-2 font-medium">
              <span className="w-2 h-2 rounded-full bg-[#10b981] animate-pulse-dot" />
              <span>Live transcription active…</span>
            </div>
          )}
      </div>

      {!isInterpreterActive &&
        !autoScrollEnabled &&
        (liveTranscript.length > 0 || Boolean(interimLine) || Boolean(interimTranscript)) && (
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
        <button
          onClick={togglePause}
          className="w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center bg-white border border-[#d6dbe2] text-[#374151] hover:bg-[#f3f4f6] transition cursor-pointer shadow-sm flex-none"
          title={isPaused ? 'Resume Recording' : 'Pause Recording'}
        >
          {isPaused ? <Play className="w-4 h-4 fill-current ml-0.5" /> : <Pause className="w-4 h-4 fill-current" />}
        </button>

        <button
          onClick={stopRecording}
          className="inline-flex items-center gap-2 px-4 sm:px-5 py-2 sm:py-2.5 rounded-full bg-[#e2564c] hover:bg-[#c2453c] text-white font-bold text-xs shadow-md transition active:scale-95 cursor-pointer ring-4 ring-[#e2564c]/20 flex-none"
          title="Stop & Save Meeting"
        >
          <Square className="w-3.5 h-3.5 fill-current" />
          <span>STOP RECORDING</span>
        </button>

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
