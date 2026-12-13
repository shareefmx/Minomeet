// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import type { LivePartialSegment } from '@/utils/liveTranscriptReducer';

interface LiveTranscriptPreviewProps {
  segment: LivePartialSegment | null;
  fallbackText?: string;
  className?: string;
}

/** A timestamped, replaceable draft shown while the current sentence is being transcribed. */
export function LiveTranscriptPreview({
  segment,
  fallbackText = '',
  className = '',
}: LiveTranscriptPreviewProps) {
  const text = segment?.text || fallbackText;
  if (!segment && !text) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Live transcript preview"
      data-testid="transcript-preview"
      data-segment-partial={segment?.segmentId || 'live-interim'}
      className={`flex items-start gap-3 text-[14.5px] leading-relaxed py-1 min-h-[28px] ${className}`}
    >
      <span className="text-xs text-[#9ca3af] font-mono tabular-nums select-none pt-0.5 min-w-[48px] flex items-center gap-1.5">
        <span className="w-1.5 h-1.5 rounded-full bg-[#9ca3af] animate-pulse" aria-hidden="true" />
        <span>{segment?.time ? `[${segment.time}]` : 'Live'}</span>
      </span>
      <div className="flex-1 min-w-0">
        <span className="mr-2 rounded bg-[#eff6ff] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[#2563eb]">
          Live draft
        </span>
        <span className="text-[#6b7280] italic">
          {text && text !== '...' ? text : 'Listening for words…'}
        </span>
      </div>
    </div>
  );
}
