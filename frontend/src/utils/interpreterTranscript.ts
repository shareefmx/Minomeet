// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { InterpreterTranscriptSegment } from '../types/interpreter';

/**
 * Deterministic, idempotent upsert for interpreter transcript segments:
 * - Drops events belonging to stale/other sessions when `activeSessionId` is provided.
 * - Drops stale or duplicate revisions (`incoming.revision <= existing.revision`).
 * - Sorts monotonically by original speech `startTimeMs`, `sequenceNumber`, then `segmentId`.
 */
export function upsertInterpreterSegment(
  current: InterpreterTranscriptSegment[],
  incoming: InterpreterTranscriptSegment,
  activeSessionId?: string | null
): InterpreterTranscriptSegment[] {
  if (activeSessionId && incoming.sessionId !== activeSessionId) {
    return current;
  }

  const idx = current.findIndex((s) => s.segmentId === incoming.segmentId);
  if (idx >= 0) {
    const existing = current[idx];
    if (incoming.revision < existing.revision) {
      return current;
    }
    if (incoming.revision === existing.revision) {
      // Finalized segments are strictly idempotent; partial streams only update while unfinalized
      if (existing.isFinal || !incoming.isFinal) {
        if (existing.isFinal || incoming.originalText === existing.originalText) {
          return current;
        }
      }
    }
    const next = [...current];
    next[idx] = incoming;
    return sortInterpreterSegments(next);
  }

  return sortInterpreterSegments([...current, incoming]);
}

export function sortInterpreterSegments(
  segments: InterpreterTranscriptSegment[]
): InterpreterTranscriptSegment[] {
  return [...segments].sort(
    (a, b) =>
      a.startTimeMs - b.startTimeMs ||
      a.sequenceNumber - b.sequenceNumber ||
      a.segmentId.localeCompare(b.segmentId)
  );
}
