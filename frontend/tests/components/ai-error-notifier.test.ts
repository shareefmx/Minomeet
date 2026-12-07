// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, it, expect, beforeEach } from 'bun:test';
import {
  clearAllAiErrors,
  dismissAiError,
  notifyAiError,
  parseAiError,
  setAiNotificationsEnabled,
  subscribeAiErrors,
  AiErrorNotification
} from '../../src/utils/aiErrorNotifier';

describe('aiErrorNotifier', () => {
  beforeEach(() => {
    clearAllAiErrors();
    setAiNotificationsEnabled(true);
  });

  it('deduplicates identical feature + code errors within 30s', () => {
    const first = notifyAiError({
      feature: 'Follow-Up Email',
      code: 'invalid_key',
      message: 'API key rejected (401)'
    });
    const second = notifyAiError({
      feature: 'Follow-Up Email',
      code: 'invalid_key',
      message: 'API key rejected (401)'
    });

    expect(first.shown).toBe(true);
    expect(second.shown).toBe(false);

    let list: AiErrorNotification[] = [];
    const unsub = subscribeAiErrors((items) => {
      list = items;
    });
    unsub();
    expect(list.length).toBe(1);
    expect(list[0].shortReason).toBe('Invalid key');
  });

  it('limits visible stack to max 3 cards', () => {
    notifyAiError({ feature: 'Ask AI', code: 'quota', message: 'Quota exceeded' });
    notifyAiError({ feature: 'Transcript Enhance', code: 'timeout', message: 'Timed out' });
    notifyAiError({ feature: 'Meeting Summary', code: 'offline', message: 'Offline' });
    notifyAiError({ feature: 'Title Suggestion', code: 'invalid_key', message: 'Invalid key' });

    let list: AiErrorNotification[] = [];
    const unsub = subscribeAiErrors((items) => {
      list = items;
    });
    unsub();
    expect(list.length).toBe(3);
    expect(list.map((i) => i.feature)).toEqual([
      'Transcript Enhance',
      'Meeting Summary',
      'Title Suggestion'
    ]);
  });

  it('suppresses popup cards when notifications are disabled while returning structured error', () => {
    setAiNotificationsEnabled(false);
    const res = notifyAiError({
      feature: 'Import Summary',
      code: 'offline',
      message: 'Cannot reach Gemini endpoint'
    });
    expect(res.shown).toBe(false);
    expect(res.notification.shortReason).toBe('Offline');
    expect(res.notification.message).toContain('Cannot reach Gemini endpoint');

    let list: AiErrorNotification[] = [];
    const unsub = subscribeAiErrors((items) => {
      list = items;
    });
    unsub();
    expect(list.length).toBe(0);
  });

  it('guarantees non-empty readable message from parseAiError', () => {
    expect(parseAiError('').message.length).toBeGreaterThan(5);
    expect(parseAiError({ code: 'quota', message: '{"code":"quota","message":"Rate limit hit"}' })).toEqual({
      code: 'quota',
      message: 'Rate limit hit'
    });
  });

  it('dismissAiError removes individual notification', () => {
    const { notification } = notifyAiError({
      feature: 'Ask AI',
      code: 'timeout',
      message: 'Request timed out'
    });
    dismissAiError(notification.id);

    let list: AiErrorNotification[] = [];
    const unsub = subscribeAiErrors((items) => {
      list = items;
    });
    unsub();
    expect(list.length).toBe(0);
  });
});
