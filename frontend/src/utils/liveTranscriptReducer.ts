// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { TranscriptLine } from '../types/meeting';

export interface LivePartialSegment {
  segmentId: string;
  sequenceId: number;
  time: string;
  text: string;
}

export interface LiveTranscriptState {
  lines: TranscriptLine[];
  partial: LivePartialSegment | null;
  finalizedIds: Record<string, true>;
  highestPartialSeqById: Record<string, number>;
  highestFinalSequence: number;
}

export function createInitialLiveTranscriptState(): LiveTranscriptState {
  return {
    lines: [],
    partial: null,
    finalizedIds: {},
    highestPartialSeqById: {},
    highestFinalSequence: 0,
  };
}

export function formatMsAsMMSS(ms?: number): string {
  const safeMs = typeof ms === 'number' && Number.isFinite(ms) && ms >= 0 ? ms : 0;
  const totalSec = Math.floor(safeMs / 1000);
  const m = String(Math.floor(totalSec / 60)).padStart(2, '0');
  const s = String(totalSec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

export function reduceSegmentOpen(
  state: LiveTranscriptState,
  payload: { segmentId: string; sequenceId: number; startMs?: number; displayTime?: string }
): LiveTranscriptState {
  if (!payload.segmentId || state.finalizedIds[payload.segmentId]) {
    return state;
  }
  if (payload.sequenceId > 0 && payload.sequenceId <= state.highestFinalSequence) {
    return state;
  }
  if (state.partial && state.partial.sequenceId > payload.sequenceId) {
    return state;
  }
  const time =
    payload.displayTime?.replace(/^\[|\]$/g, '') || formatMsAsMMSS(payload.startMs);
  return {
    ...state,
    partial: {
      segmentId: payload.segmentId,
      sequenceId: payload.sequenceId,
      time,
      text: '',
    },
  };
}

export function reduceSegmentPartial(
  state: LiveTranscriptState,
  payload: { segmentId: string; sequenceId: number; text: string; startMs?: number; time?: string }
): LiveTranscriptState {
  const cleanText = payload.text.trim();
  if (!payload.segmentId || state.finalizedIds[payload.segmentId]) {
    return state;
  }
  if (payload.sequenceId > 0 && payload.sequenceId <= state.highestFinalSequence) {
    return state;
  }
  if (state.partial && state.partial.sequenceId > payload.sequenceId) {
    return state;
  }
  const prevSeq = state.highestPartialSeqById[payload.segmentId] ?? -1;
  if (payload.sequenceId < prevSeq) {
    return state;
  }
  const time = payload.time?.replace(/^\[|\]$/g, '') || formatMsAsMMSS(payload.startMs);
  return {
    ...state,
    highestPartialSeqById: {
      ...state.highestPartialSeqById,
      [payload.segmentId]: payload.sequenceId,
    },
    partial: {
      segmentId: payload.segmentId,
      sequenceId: payload.sequenceId,
      time,
      text: cleanText,
    },
  };
}

export function reduceSegmentFinal(
  state: LiveTranscriptState,
  payload: {
    segmentId: string;
    sequenceId: number;
    text: string;
    time?: string;
    startMs?: number;
    endMs?: number;
    replaced?: boolean;
  }
): LiveTranscriptState {
  const cleanText = payload.text.trim();
  if (!cleanText || !payload.segmentId) {
    return state;
  }

  // Drop stale duplicate final if already recorded unless explicit merge replacement occurred.
  if (state.finalizedIds[payload.segmentId] && !payload.replaced) {
    return state;
  }

  const time = payload.time?.replace(/^\[|\]$/g, '') || formatMsAsMMSS(payload.startMs);
  const newLine: TranscriptLine = {
    id: payload.segmentId,
    time,
    speaker: '',
    text: cleanText,
    sequenceId: payload.sequenceId,
    startMs: payload.startMs,
    endMs: payload.endMs,
  };

  const existingIdx = state.lines.findIndex(
    (l) => l.id === payload.segmentId || (l.sequenceId !== undefined && l.sequenceId === payload.sequenceId)
  );

  let nextLines: TranscriptLine[];
  if (existingIdx >= 0) {
    nextLines = state.lines.map((l, idx) => (idx === existingIdx ? newLine : l));
  } else {
    nextLines = [...state.lines, newLine].sort((a, b) => {
      const aStart = a.startMs ?? (a.sequenceId ?? 0) * 1000;
      const bStart = b.startMs ?? (b.sequenceId ?? 0) * 1000;
      if (aStart !== bStart) return aStart - bStart;
      return (a.sequenceId ?? 0) - (b.sequenceId ?? 0);
    });
  }

  const nextPartial =
    state.partial &&
    (state.partial.segmentId === payload.segmentId ||
      state.partial.sequenceId <= payload.sequenceId)
      ? null
      : state.partial;

  return {
    ...state,
    lines: nextLines,
    partial: nextPartial,
    finalizedIds: {
      ...state.finalizedIds,
      [payload.segmentId]: true,
    },
    highestFinalSequence: Math.max(state.highestFinalSequence, payload.sequenceId),
  };
}
