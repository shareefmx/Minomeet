// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React, { useState } from 'react';
import { Volume2, VolumeX, Play, Info, ChevronDown, ChevronUp, Loader2 } from 'lucide-react';
import { shouldShowAudioLevelsCard, TranslationDirection } from '../../types/interpreter';

interface AudioLevelsCardProps {
  direction: TranslationDirection;
  originalLevel: number;
  translatedLevel: number;
  originalMuted?: boolean;
  translatedMuted?: boolean;
  controlledRoutingReady: boolean;
  onChangeOriginalLevel: (next: number) => void;
  onChangeTranslatedLevel: (next: number) => void;
  onToggleOriginalMute?: () => void;
  onToggleTranslatedMute?: () => void;
  onPreviewTranslated?: () => void;
  isPreviewing?: boolean;
  previewDisabled?: boolean;
  compact?: boolean;
}

export const AudioLevelsCard: React.FC<AudioLevelsCardProps> = ({
  direction,
  originalLevel,
  translatedLevel,
  originalMuted = false,
  translatedMuted = false,
  controlledRoutingReady,
  onChangeOriginalLevel,
  onChangeTranslatedLevel,
  onToggleOriginalMute,
  onToggleTranslatedMute,
  onPreviewTranslated,
  isPreviewing = false,
  previewDisabled = false,
  compact = false,
}) => {
  const [guideOpen, setGuideOpen] = useState(false);

  if (!shouldShowAudioLevelsCard(direction)) {
    return (
      <div
        data-testid="audio-levels-disabled"
        className="p-3 rounded-xl border border-[#e5e7eb] bg-[#f9fafb] text-xs text-[#4b5563]"
      >
        No audio is played in this mode.
      </div>
    );
  }

  const origPct = originalMuted ? 0 : Math.round(Math.max(0, Math.min(1, originalLevel)) * 100);
  const transPct = translatedMuted ? 0 : Math.round(Math.max(0, Math.min(1, translatedLevel)) * 100);

  return (
    <div
      data-testid="audio-levels-card"
      className={`rounded-xl border border-[#dbeafe] bg-[#f8fafc] ${
        compact ? 'p-3 space-y-2' : 'p-3.5 space-y-3'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-[#1e3a8a]">
          <Volume2 className="w-3.5 h-3.5 text-[#2563eb]" />
          <span>Audio levels</span>
        </div>
        {onPreviewTranslated && (
          <button
            type="button"
            disabled={previewDisabled || isPreviewing}
            onClick={onPreviewTranslated}
            data-testid="preview-translated-voice-btn"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#bfdbfe] bg-[#eff6ff] text-[11px] font-semibold text-[#1d4ed8] hover:bg-[#dbeafe] disabled:opacity-50 cursor-pointer"
          >
            {isPreviewing ? <Loader2 className="w-3 h-3 animate-spin" /> : <Play className="w-3 h-3" />}
            <span>Preview</span>
          </button>
        )}
      </div>

      {/* 1. Original audio level */}
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2 text-xs">
          <label htmlFor={compact ? 'live-orig-level' : 'orig-level-slider'} className="font-semibold text-[#374151]">
            Original audio level
          </label>
          <div className="flex items-center gap-2">
            <span data-testid="original-audio-level-pct" className="font-semibold text-[#2563eb] tabular-nums">
              {originalMuted ? 'Muted' : `${origPct}%`}
            </span>
            {onToggleOriginalMute && (
              <button
                type="button"
                onClick={onToggleOriginalMute}
                aria-label={originalMuted ? 'Unmute original audio' : 'Mute original audio'}
                data-testid="mute-original-audio-btn"
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold cursor-pointer ${
                  originalMuted
                    ? 'border-[#fecaca] bg-[#fef2f2] text-[#991b1b]'
                    : 'border-[#d6dbe2] bg-white text-[#374151] hover:bg-[#f3f4f6]'
                }`}
              >
                {originalMuted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                <span>{originalMuted ? 'Muted' : 'Mute'}</span>
              </button>
            )}
          </div>
        </div>
        <input
          id={compact ? 'live-orig-level' : 'orig-level-slider'}
          aria-label="Original audio level"
          type="range"
          min={0}
          max={100}
          step={1}
          value={origPct}
          onChange={(e) => onChangeOriginalLevel(Number(e.target.value) / 100)}
          className="w-full accent-[#2563eb]"
        />
        <p className="text-[11px] text-[#6b7280] leading-snug">
          Original audio level lowers the meeting&apos;s real voice while the translation plays. It never changes the saved recording.
        </p>

        {!controlledRoutingReady && (
          <div
            data-testid="controlled-routing-amber-note"
            className="mt-1 p-2 rounded-lg bg-[#fffbeb] border border-[#fde68a] text-[11px] text-[#92400e] space-y-1.5"
          >
            <div className="flex items-start gap-1.5">
              <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#d97706]" />
              <div className="flex-1">
                <span>
                  Original audio level needs the audio setup (
                  <button
                    type="button"
                    onClick={() => setGuideOpen((v) => !v)}
                    className="font-semibold underline hover:text-[#78350f] cursor-pointer inline-flex items-center gap-0.5"
                  >
                    <span>see guide</span>
                    {guideOpen ? <ChevronUp className="w-3 h-3 inline" /> : <ChevronDown className="w-3 h-3 inline" />}
                  </button>
                  ). Until then the meeting voice plays at normal volume.
                </span>
              </div>
            </div>
            {guideOpen && (
              <div
                data-testid="controlled-routing-setup-guide"
                className="pl-5 pt-1 text-[11px] text-[#78350f] space-y-1 border-t border-[#fde68a]"
              >
                <div>1. Install a loopback driver (e.g. BlackHole 2ch) and open macOS Audio MIDI Setup.</div>
                <div>2. Create a Multi-Output Device combining your Headphones + BlackHole 2ch, or select BlackHole / Multi-Output as your meeting output device.</div>
                <div>3. Set Output Device above to that Multi-Output / virtual route so Minomeet can mix and lower the original voice cleanly.</div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 2. Translated voice level */}
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2 text-xs">
          <label htmlFor={compact ? 'live-trans-level' : 'trans-level-slider'} className="font-semibold text-[#374151]">
            Translated voice level
          </label>
          <div className="flex items-center gap-2">
            <span data-testid="translated-voice-level-pct" className="font-semibold text-[#2563eb] tabular-nums">
              {translatedMuted ? 'Muted' : `${transPct}%`}
            </span>
            {onToggleTranslatedMute && (
              <button
                type="button"
                onClick={onToggleTranslatedMute}
                aria-label={translatedMuted ? 'Unmute translated voice' : 'Mute translated voice'}
                data-testid="mute-translated-voice-btn"
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold cursor-pointer ${
                  translatedMuted
                    ? 'border-[#fecaca] bg-[#fef2f2] text-[#991b1b]'
                    : 'border-[#d6dbe2] bg-white text-[#374151] hover:bg-[#f3f4f6]'
                }`}
              >
                {translatedMuted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                <span>{translatedMuted ? 'Muted' : 'Mute'}</span>
              </button>
            )}
          </div>
        </div>
        <input
          id={compact ? 'live-trans-level' : 'trans-level-slider'}
          aria-label="Translated voice level"
          type="range"
          min={0}
          max={100}
          step={1}
          value={transPct}
          onChange={(e) => onChangeTranslatedLevel(Number(e.target.value) / 100)}
          className="w-full accent-[#2563eb]"
        />
      </div>
    </div>
  );
};
