// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, expect, test } from 'bun:test';
import { upsertInterpreterSegment } from '../../src/utils/interpreterTranscript';
import { InterpreterTranscriptSegment } from '../../src/types/interpreter';

function makeSeg(overrides: Partial<InterpreterTranscriptSegment> = {}): InterpreterTranscriptSegment {
  return {
    segmentId: 'seg-1',
    sessionId: 'sess-1',
    meetingId: null,
    streamId: 'System',
    direction: 'incoming',
    sequenceNumber: 1,
    revision: 1,
    configuredSourceLanguage: 'en',
    detectedLanguage: 'en',
    targetLanguage: 'ml',
    originalText: 'Hello, how are you?',
    translatedText: null,
    startTimeMs: 5000,
    endTimeMs: 7000,
    translationStatus: 'pending',
    isFinal: true,
    translationLatencyMs: null,
    ...overrides,
  };
}

describe('M1: interpreterTranscript upsert & chronological ordering', () => {
  test('orders segments monotonically by speech startTimeMs even when arriving out of order', () => {
    let list: InterpreterTranscriptSegment[] = [];
    list = upsertInterpreterSegment(list, makeSeg({ segmentId: 'seg-2', sequenceNumber: 2, startTimeMs: 20000 }), 'sess-1');
    list = upsertInterpreterSegment(list, makeSeg({ segmentId: 'seg-1', sequenceNumber: 1, startTimeMs: 12000 }), 'sess-1');
    list = upsertInterpreterSegment(list, makeSeg({ segmentId: 'seg-3', sequenceNumber: 3, startTimeMs: 12000 }), 'sess-1');

    expect(list.map((s) => s.segmentId)).toEqual(['seg-1', 'seg-3', 'seg-2']);
  });

  test('applies newer revision to the existing card and drops duplicate/stale revisions', () => {
    let list = upsertInterpreterSegment([], makeSeg({ revision: 1, translatedText: null }), 'sess-1');
    list = upsertInterpreterSegment(
      list,
      makeSeg({ revision: 2, translatedText: 'ഹലോ, സുഖമാണോ?', translationStatus: 'completed' }),
      'sess-1'
    );
    // Duplicate rev 2 and stale rev 1 must be ignored
    list = upsertInterpreterSegment(list, makeSeg({ revision: 2, translatedText: 'OVERWRITE' }), 'sess-1');
    list = upsertInterpreterSegment(list, makeSeg({ revision: 1, translatedText: null }), 'sess-1');

    expect(list).toHaveLength(1);
    expect(list[0].revision).toBe(2);
    expect(list[0].translatedText).toBe('ഹലോ, സുഖമാണോ?');
  });

  test('rejects events belonging to a previous/different sessionId', () => {
    const list = upsertInterpreterSegment([], makeSeg({ sessionId: 'old-sess' }), 'sess-1');
    expect(list).toHaveLength(0);
  });
});
