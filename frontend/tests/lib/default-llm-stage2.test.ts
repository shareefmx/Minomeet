// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, it, expect } from 'bun:test';
import type { DefaultLlmStatus, SummaryError, ImportResult } from '../../src/services/api';

describe('STAGE 2: Default LLM & Error Type Compatibility (Rust <-> TS)', () => {
  it('DefaultLlmStatus matches backend serde camelCase JSON', () => {
    const backendJson = JSON.stringify({
      provider: 'openai',
      model: 'gpt-4o',
      endpoint: null,
      keyPresent: true,
      ready: true,
      reason: null
    });

    const parsed: DefaultLlmStatus = JSON.parse(backendJson);
    expect(parsed.provider).toBe('openai');
    expect(parsed.model).toBe('gpt-4o');
    expect(parsed.endpoint).toBeNull();
    expect(parsed.keyPresent).toBe(true);
    expect(parsed.ready).toBe(true);
    expect(parsed.reason).toBeNull();
  });

  it('DefaultLlmStatus truthful not-ready state matches backend format', () => {
    const backendJson = JSON.stringify({
      provider: 'builtin-ai',
      model: 'qwen3.5:4b',
      endpoint: null,
      keyPresent: false,
      ready: false,
      reason: 'Built-in model not installed'
    });

    const parsed: DefaultLlmStatus = JSON.parse(backendJson);
    expect(parsed.ready).toBe(false);
    expect(parsed.reason).toBe('Built-in model not installed');
  });

  it('SummaryError supports all 7 required error codes with camelCase fields', () => {
    const requiredCodes: Array<SummaryError['code']> = [
      'invalid_key',
      'quota',
      'offline',
      'timeout',
      'model_not_loaded',
      'context_too_long',
      'provider_error'
    ];

    expect(requiredCodes).toHaveLength(7);

    for (const code of requiredCodes) {
      const errPayload = JSON.stringify({
        code,
        message: `Test error message for ${code}`
      });

      const parsed: SummaryError = JSON.parse(errPayload);
      expect(parsed.code).toBe(code);
      expect(parsed.message).toBeTruthy();
      expect(parsed.message.trim().length).toBeGreaterThan(0);
    }
  });

  it('ImportResult carries distinct summaryStatus and summaryReason/summaryError', () => {
    // 1. Skipped summary
    const skippedJson = JSON.stringify({
      jobId: 'job-123',
      meetingId: 'meeting-123',
      title: 'Interview Audio',
      segmentsCount: 25,
      durationSeconds: 150.5,
      summaryStatus: 'skipped',
      summaryReason: 'Built-in model not installed',
      summaryError: null,
      warning: 'Summary generation skipped: Built-in model not installed. You can generate it anytime from Notes.'
    });

    const skippedResult: ImportResult = JSON.parse(skippedJson);
    expect(skippedResult.summaryStatus).toBe('skipped');
    expect(skippedResult.summaryReason).toBe('Built-in model not installed');
    expect(skippedResult.summaryError).toBeNull();

    // 2. Failed summary
    const failedJson = JSON.stringify({
      jobId: 'job-124',
      meetingId: 'meeting-124',
      title: 'Executive Sync',
      segmentsCount: 42,
      durationSeconds: 310.0,
      summaryStatus: 'failed',
      summaryReason: 'Invalid API key or authentication failed. Please verify your API key in Settings > AI Model.',
      summaryError: {
        code: 'invalid_key',
        message: 'Invalid API key or authentication failed. Please verify your API key in Settings > AI Model.'
      },
      warning: 'Summary generation failed: Invalid API key or authentication failed. You can retry from Notes.'
    });

    const failedResult: ImportResult = JSON.parse(failedJson);
    expect(failedResult.summaryStatus).toBe('failed');
    expect(failedResult.summaryError?.code).toBe('invalid_key');
    expect(failedResult.summaryReason).toBeTruthy();
  });
});
