// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { TranscriptLine } from '../types/meeting';

export interface LivePartialSegment {
  segmentId: string;
  sequenceId: number;
  revision?: number;
  source?: string;
  startMs?: number;
  time: string;
  text: string;
}

export interface LiveTranscriptState {
  lines: TranscriptLine[];
  partial: LivePartialSegment | null;
  partialsBySource: Record<string, LivePartialSegment>;
  openIds: Record<string, true>;
  finalizedIds: Record<string, true>;
  highestRevisionById: Record<string, number>;
  highestPartialSeqById: Record<string, number>;
  highestFinalSequence: number;
}

export function createInitialLiveTranscriptState(): LiveTranscriptState {
  return {
    lines: [],
    partial: null,
    partialsBySource: {},
    openIds: {},
    finalizedIds: {},
    highestRevisionById: {},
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

function pickLatestPartial(partialsBySource: Record<string, LivePartialSegment>): LivePartialSegment | null {
  const entries = Object.values(partialsBySource);
  if (entries.length === 0) return null;
  entries.sort((a, b) => {
    const aStart = a.startMs ?? a.sequenceId * 1000;
    const bStart = b.startMs ?? b.sequenceId * 1000;
    if (aStart !== bStart) return aStart - bStart;
    return a.sequenceId - b.sequenceId;
  });
  return entries[entries.length - 1] ?? null;
}

export function getActivePartials(state: LiveTranscriptState): LivePartialSegment[] {
  return Object.values(state.partialsBySource)
    .filter((p) => p.text.trim().length > 0)
    .sort((a, b) => {
      const aStart = a.startMs ?? a.sequenceId * 1000;
      const bStart = b.startMs ?? b.sequenceId * 1000;
      if (aStart !== bStart) return aStart - bStart;
      return a.sequenceId - b.sequenceId;
    });
}

export function mergeFinalAndPartialLines(
  lines: TranscriptLine[],
  partials: LivePartialSegment[]
): TranscriptLine[] {
  if (partials.length === 0) return lines;
  const seenIds = new Set(lines.map((l) => l.id));
  const pendingRows: TranscriptLine[] = [];
  for (const p of partials) {
    if (!p.segmentId || !p.text.trim() || seenIds.has(p.segmentId)) continue;
    pendingRows.push({
      id: p.segmentId,
      time: p.time,
      speaker: '',
      text: p.text,
      sequenceId: p.sequenceId,
      startMs: p.startMs,
      source: p.source,
      revision: p.revision,
      isPartial: true,
    });
  }
  if (pendingRows.length === 0) return lines;
  const rowStart = (line: TranscriptLine) => line.startMs ?? (line.sequenceId ?? 0) * 1000;
  const compareRows = (a: TranscriptLine, b: TranscriptLine) =>
    rowStart(a) - rowStart(b) ||
    (a.sequenceId ?? 0) - (b.sequenceId ?? 0) ||
    a.id.localeCompare(b.id);

  // Final lines are kept chronologically ordered by reduceSegmentFinal; active
  // partials come from getActivePartials. Merge the two streams in O(n + m) so
  // simultaneous mic/system previews remain next to the matching timestamps.
  pendingRows.sort(compareRows);
  const merged: TranscriptLine[] = [];
  let finalIndex = 0;
  let partialIndex = 0;
  while (finalIndex < lines.length && partialIndex < pendingRows.length) {
    if (compareRows(lines[finalIndex], pendingRows[partialIndex]) <= 0) {
      merged.push(lines[finalIndex++]);
    } else {
      merged.push(pendingRows[partialIndex++]);
    }
  }
  merged.push(...lines.slice(finalIndex), ...pendingRows.slice(partialIndex));
  return merged;
}

export function reduceSegmentOpen(
  state: LiveTranscriptState,
  payload: {
    segmentId: string;
    sequenceId: number;
    revision?: number;
    startMs?: number;
    displayTime?: string;
    source?: string;
  }
): LiveTranscriptState {
  if (!payload.segmentId || state.finalizedIds[payload.segmentId]) {
    return state;
  }
  const sourceKey = (payload.source || 'default').trim() || 'default';
  const prevRev = state.highestRevisionById[payload.segmentId] ?? -1;
  if (payload.revision !== undefined && payload.revision < prevRev) {
    return state;
  }
  if (
    payload.revision === undefined &&
    payload.sequenceId > 0 &&
    payload.sequenceId <= state.highestFinalSequence
  ) {
    return state;
  }
  const existingForSource = state.partialsBySource[sourceKey];
  if (existingForSource && existingForSource.sequenceId > payload.sequenceId) {
    return state;
  }
  const time =
    payload.displayTime?.replace(/^\[|\]$/g, '') || formatMsAsMMSS(payload.startMs);
  const nextPartialsBySource: Record<string, LivePartialSegment> = {
    ...state.partialsBySource,
    [sourceKey]: {
      segmentId: payload.segmentId,
      sequenceId: payload.sequenceId,
      ...(payload.revision !== undefined ? { revision: payload.revision } : {}),
      ...(payload.source ? { source: payload.source } : {}),
      time,
      text: '',
    },
  };
  return {
    ...state,
    openIds: {
      ...state.openIds,
      [payload.segmentId]: true,
    },
    highestRevisionById: {
      ...state.highestRevisionById,
      [payload.segmentId]: Math.max(prevRev, payload.revision ?? 0),
    },
    partialsBySource: nextPartialsBySource,
    partial: pickLatestPartial(nextPartialsBySource),
  };
}

export function reduceSegmentPartial(
  state: LiveTranscriptState,
  payload: {
    segmentId: string;
    sequenceId: number;
    revision?: number;
    text: string;
    startMs?: number;
    time?: string;
    source?: string;
    allowImplicitOpen?: boolean;
  }
): LiveTranscriptState {
  const cleanText = payload.text.trim();
  if (!payload.segmentId || !cleanText || state.finalizedIds[payload.segmentId]) {
    return state;
  }
  if (!state.openIds[payload.segmentId] && !payload.allowImplicitOpen) {
    return state;
  }
  if (
    payload.revision === undefined &&
    payload.sequenceId > 0 &&
    payload.sequenceId <= state.highestFinalSequence
  ) {
    return state;
  }

  const prevRev = state.highestRevisionById[payload.segmentId] ?? -1;
  if (payload.revision !== undefined) {
    if (payload.revision <= prevRev) {
      return state;
    }
  } else {
    const prevSeq = state.highestPartialSeqById[payload.segmentId] ?? -1;
    if (payload.sequenceId < prevSeq) {
      return state;
    }
  }

  const sourceKey =
    (payload.source ||
      Object.values(state.partialsBySource).find((p) => p.segmentId === payload.segmentId)?.source ||
      'default')
      .trim() || 'default';
  const existingForSource = state.partialsBySource[sourceKey];
  if (
    existingForSource &&
    existingForSource.segmentId !== payload.segmentId &&
    existingForSource.sequenceId > payload.sequenceId
  ) {
    return state;
  }

  const existingSeg = existingForSource?.segmentId === payload.segmentId ? existingForSource : undefined;
  const time =
    payload.time?.replace(/^\[|\]$/g, '') ||
    existingSeg?.time ||
    formatMsAsMMSS(payload.startMs ?? existingSeg?.startMs);
  const startMs = payload.startMs ?? existingSeg?.startMs;

  if (existingSeg && existingSeg.text === cleanText && (payload.revision === undefined || existingSeg.revision === payload.revision)) {
    return state;
  }

  const nextPartialEntry: LivePartialSegment = {
    segmentId: payload.segmentId,
    sequenceId: payload.sequenceId,
    ...(startMs !== undefined ? { startMs } : {}),
    ...(payload.revision !== undefined ? { revision: payload.revision } : {}),
    ...(payload.source || existingSeg?.source ? { source: payload.source || existingSeg?.source } : {}),
    time,
    text: cleanText,
  };

  const nextPartialsBySource: Record<string, LivePartialSegment> = {
    ...state.partialsBySource,
    [sourceKey]: nextPartialEntry,
  };

  return {
    ...state,
    openIds: {
      ...state.openIds,
      [payload.segmentId]: true,
    },
    highestRevisionById: {
      ...state.highestRevisionById,
      [payload.segmentId]:
        payload.revision !== undefined ? payload.revision : Math.max(prevRev, 0),
    },
    highestPartialSeqById: {
      ...state.highestPartialSeqById,
      [payload.segmentId]: payload.sequenceId,
    },
    partialsBySource: nextPartialsBySource,
    partial: pickLatestPartial(nextPartialsBySource),
  };
}

export function reduceSegmentFinal(
  state: LiveTranscriptState,
  payload: {
    segmentId: string;
    sequenceId: number;
    revision?: number;
    text: string;
    time?: string;
    startMs?: number;
    endMs?: number;
    source?: string;
    replaced?: boolean;
    mergedFromSegmentId?: string;
  }
): LiveTranscriptState {
  const cleanText = payload.text.trim();
  if (!cleanText || !payload.segmentId) {
    return state;
  }

  const prevRev = state.highestRevisionById[payload.segmentId] ?? -1;
  if (payload.revision !== undefined) {
    if (payload.revision < prevRev) {
      return state;
    }
    if (state.finalizedIds[payload.segmentId] && payload.revision <= prevRev && !payload.replaced) {
      return state;
    }
  } else if (state.finalizedIds[payload.segmentId] && !payload.replaced) {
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
    isPartial: false,
    ...(payload.source ? { source: payload.source } : {}),
    ...(payload.revision !== undefined ? { revision: payload.revision } : {}),
  };

  let baseLines = state.lines;
  if (payload.mergedFromSegmentId) {
    baseLines = baseLines.filter((l) => l.id !== payload.mergedFromSegmentId);
  }

  const existingIdx = baseLines.findIndex(
    (l) => l.id === payload.segmentId || (l.sequenceId !== undefined && payload.sequenceId > 0 && l.sequenceId === payload.sequenceId)
  );

  let nextLines: TranscriptLine[];
  if (existingIdx >= 0) {
    nextLines = baseLines.map((l, idx) => (idx === existingIdx ? newLine : l));
  } else {
    const last = baseLines[baseLines.length - 1];
    const newStart = newLine.startMs ?? (newLine.sequenceId ?? 0) * 1000;
    const lastStart = last ? (last.startMs ?? (last.sequenceId ?? 0) * 1000) : -1;
    if (!last || newStart > lastStart || (newStart === lastStart && (newLine.sequenceId ?? 0) >= (last.sequenceId ?? 0))) {
      // Fast-path chronological append without re-sorting
      nextLines = [...baseLines, newLine];
    } else {
      nextLines = [...baseLines, newLine].sort((a, b) => {
        const aStart = a.startMs ?? (a.sequenceId ?? 0) * 1000;
        const bStart = b.startMs ?? (b.sequenceId ?? 0) * 1000;
        if (aStart !== bStart) return aStart - bStart;
        return (a.sequenceId ?? 0) - (b.sequenceId ?? 0);
      });
    }
  }

  const nextPartialsBySource: Record<string, LivePartialSegment> = {};
  for (const [src, entry] of Object.entries(state.partialsBySource)) {
    const matchesFinalized = entry.segmentId === payload.segmentId;
    const matchesMerged = Boolean(payload.mergedFromSegmentId && entry.segmentId === payload.mergedFromSegmentId);
    const matchesSameSourceOlder =
      Boolean(payload.source && entry.source === payload.source && entry.sequenceId <= payload.sequenceId);
    const matchesUntaggedOlder =
      !entry.source && !payload.source && entry.sequenceId <= payload.sequenceId;
    if (!matchesFinalized && !matchesMerged && !matchesSameSourceOlder && !matchesUntaggedOlder) {
      nextPartialsBySource[src] = entry;
    }
  }

  return {
    ...state,
    lines: nextLines,
    partialsBySource: nextPartialsBySource,
    partial: pickLatestPartial(nextPartialsBySource),
    finalizedIds: {
      ...state.finalizedIds,
      [payload.segmentId]: true,
    },
    highestRevisionById: {
      ...state.highestRevisionById,
      [payload.segmentId]: Math.max(prevRev, payload.revision ?? prevRev),
    },
    highestFinalSequence: Math.max(state.highestFinalSequence, payload.sequenceId),
  };
}
