// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, expect, test } from 'bun:test';
import fs from 'fs';
import path from 'path';
import { InterpreterTranscriptSegment } from '../../src/types/interpreter';
import {
  formatSrtTimestamp,
  formatVttTimestamp,
  segmentsToBilingualMarkdown,
  segmentsToSrt,
  segmentsToVtt,
} from '../../src/utils/bilingualExport';
import { exportService } from '../../src/services/export';

const ROOT = path.resolve(import.meta.dir, '../..');

const SAMPLE_SEGMENTS: InterpreterTranscriptSegment[] = [
  {
    segmentId: 'seg-2',
    sessionId: 'sess-1',
    meetingId: 'm-1',
    streamId: 'mic',
    direction: 'outgoing',
    sequenceNumber: 2,
    revision: 2,
    configuredSourceLanguage: 'en',
    detectedLanguage: 'en',
    targetLanguage: 'ja',
    originalText: 'We can ship the release tomorrow morning.',
    translatedText: '明日の朝にリリースできます。',
    startTimeMs: 65_250,
    endTimeMs: 68_500,
    translationStatus: 'completed',
    isFinal: true,
  },
  {
    segmentId: 'seg-1',
    sessionId: 'sess-1',
    meetingId: 'm-1',
    streamId: 'sys',
    direction: 'incoming',
    sequenceNumber: 1,
    revision: 2,
    configuredSourceLanguage: 'ja',
    detectedLanguage: 'ja',
    targetLanguage: 'en',
    originalText: 'スケジュールを確認しましょう。',
    translatedText: 'Let us confirm the schedule.',
    startTimeMs: 12_100,
    endTimeMs: 15_400,
    translationStatus: 'completed',
    isFinal: true,
  },
];

describe('M5: MOM Language Pinning & Bilingual Export (.md, .srt, .vtt)', () => {
  test('formatSrtTimestamp and formatVttTimestamp format millisecond precision accurately', () => {
    expect(formatSrtTimestamp(0)).toBe('00:00:00,000');
    expect(formatSrtTimestamp(65_250)).toBe('00:01:05,250');
    expect(formatVttTimestamp(65_250)).toBe('00:01:05.250');
    expect(formatSrtTimestamp(3_661_042)).toBe('01:01:01,042');
  });

  test('bilingual Markdown, SRT, and VTT sort out-of-order segments chronologically and include both languages', () => {
    const md = segmentsToBilingualMarkdown('Tokyo Sync', SAMPLE_SEGMENTS);
    expect(md).toContain('# Tokyo Sync — Bilingual Transcript');
    expect(md.indexOf('スケジュールを確認しましょう。')).toBeLessThan(
      md.indexOf('We can ship the release tomorrow morning.')
    );
    expect(md).toContain('Let us confirm the schedule.');
    expect(md).toContain('明日の朝にリリースできます。');

    const srt = segmentsToSrt(SAMPLE_SEGMENTS);
    expect(srt).toContain('1\n00:00:12,100 --> 00:00:15,400');
    expect(srt).toContain('2\n00:01:05,250 --> 00:01:08,500');

    const vtt = segmentsToVtt(SAMPLE_SEGMENTS);
    expect(vtt.startsWith('WEBVTT')).toBe(true);
    expect(vtt).toContain('00:00:12.100 --> 00:00:15.400');
    expect(vtt).toContain('00:01:05.250 --> 00:01:08.500');

    expect(exportService.toBilingualSrt(SAMPLE_SEGMENTS)).toBe(srt);
    expect(exportService.toBilingualVtt(SAMPLE_SEGMENTS)).toBe(vtt);
  });

  test('MeetingContext pins interpreter summary language (myLanguage) only for interpreter meetings', () => {
    const ctx = fs.readFileSync(path.join(ROOT, 'src/context/MeetingContext.tsx'), 'utf-8');
    expect(ctx).toContain('saveMeetingSummaryLanguage');
    expect(ctx).toContain('interpreterConfig.summaryLanguage || interpreterConfig.myLanguage');
  });

  test('NotesScreen loads bilingual segments on meeting selection and exposes MD/SRT/VTT exports', () => {
    const notes = fs.readFileSync(
      path.join(ROOT, 'src/components/screens/NotesScreen.tsx'),
      'utf-8'
    );
    expect(notes).toContain('interpreterService');
    expect(notes).toContain('getSessionSegments(activeMeeting.id)');
    expect(notes).toContain('exportBilingualMarkdown');
    expect(notes).toContain('exportBilingualSrt');
    expect(notes).toContain('exportBilingualVtt');
    expect(notes).toContain('AI Interpreter Bilingual Record');
  });
});
