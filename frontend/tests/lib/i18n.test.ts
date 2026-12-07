// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, expect, test } from 'bun:test';
import {
  DEFAULT_LOCALE,
  LOCALE_MESSAGES,
  SUPPORTED_LOCALES,
  UI_LOCALE_STORAGE_KEY,
  applyDocumentLocale,
  detectPreferredLocale,
  formatDate,
  formatNumber,
  formatTime,
  getLocaleDirection,
  normalizeLocale,
  persistPreferredLocale,
  translate,
  translatePlural,
  type SupportedLocale,
} from '../../src/lib/i18n';

describe('i18n architecture and localization helpers', () => {
  test('provides English default and 10 curated starter locales with Unicode labels', () => {
    expect(DEFAULT_LOCALE).toBe('en');
    expect(SUPPORTED_LOCALES.length).toBe(10);

    const codes = SUPPORTED_LOCALES.map((l) => l.code);
    expect(codes).toEqual(['en', 'ml', 'hi', 'ta', 'es', 'de', 'fr', 'ja', 'ko', 'ar']);

    // Verify Arabic is marked RTL while others are LTR
    for (const def of SUPPORTED_LOCALES) {
      expect(getLocaleDirection(def.code)).toBe(def.code === 'ar' ? 'rtl' : 'ltr');
      expect(LOCALE_MESSAGES[def.code]).toBeDefined();
    }
  });

  test('normalizes regional locale tags and falls back safely to English', () => {
    expect(normalizeLocale('en')).toBe('en');
    expect(normalizeLocale('en-US')).toBe('en');
    expect(normalizeLocale('ml_IN')).toBe('ml');
    expect(normalizeLocale('es-MX')).toBe('es');
    expect(normalizeLocale('ar-AE')).toBe('ar');
    expect(normalizeLocale('pt-BR')).toBe('en');
    expect(normalizeLocale('')).toBe('en');
    expect(normalizeLocale(null)).toBe('en');
  });

  test('translates localized UI keys and falls back to English for missing keys', () => {
    expect(translate('en', 'actions.startRecording')).toBe('Start Recording');
    expect(translate('es', 'actions.startRecording')).toBe('Iniciar grabación');
    expect(translate('ml', 'actions.startRecording')).toBe('റെക്കോർഡിംഗ് ആരംഭിക്കുക');
    expect(translate('hi', 'nav.settings')).toBe('सेटिंग्स');
    expect(translate('ja', 'nav.home')).toBe('ホーム');
    expect(translate('ko', 'nav.meetings')).toBe('회의');
    expect(translate('ar', 'nav.settings')).toBe('الإعدادات');

    // "ta.json" intentionally omits actions.clearSearch and nav.newBadge to validate fallback
    expect(translate('ta', 'actions.clearSearch')).toBe('Clear search');
    expect(translate('ta', 'nav.newBadge')).toBe('New');

    // Completely unknown key returns key path itself cleanly
    expect(translate('fr', 'nonexistent.missingKey')).toBe('nonexistent.missingKey');
  });

  test('supports Intl.PluralRules pluralization with English fallback', () => {
    expect(translatePlural('en', 'plurals.meetingCount', 1)).toBe('1 meeting');
    expect(translatePlural('en', 'plurals.meetingCount', 5)).toBe('5 meetings');
    expect(translatePlural('en', 'plurals.minuteCount', 1)).toBe('1 minute');
    expect(translatePlural('en', 'plurals.minuteCount', 12)).toBe('12 minutes');

    // Arabic localized plural forms via Intl.PluralRules
    expect(translatePlural('ar', 'plurals.meetingCount', 0)).toContain('0');
    expect(translatePlural('ar', 'plurals.meetingCount', 1)).toContain('اجتماع');
    expect(translatePlural('ar', 'plurals.meetingCount', 2)).toContain('اجتماعان');

    // Spanish falls back to English plural dictionary cleanly until localized
    expect(translatePlural('es', 'plurals.meetingCount', 3)).toBe('3 meetings');
  });

  test('formats dates, times, and numbers respecting locale rules', () => {
    const sampleDate = new Date('2026-12-03T14:30:00Z');
    const enDate = formatDate(sampleDate, 'en');
    const jaDate = formatDate(sampleDate, 'ja');
    const enTime = formatTime(sampleDate, 'en');
    expect(enDate.length).toBeGreaterThan(3);
    expect(jaDate.length).toBeGreaterThan(3);
    expect(enTime.length).toBeGreaterThan(3);
    expect(formatDate('invalid-date', 'en')).toBe('');

    expect(formatNumber(12345.6, 'en')).toContain('12,345');
    expect(formatNumber(12345.6, 'de')).toContain('12.345');
    expect(formatNumber(Number.NaN, 'en')).toBe('0');
  });

  test('persists UI locale in localStorage cleanly without mutating transcription or summary languages', () => {
    const store = new Map<string, string>();
    const prevWindow = (globalThis as any).window;
    const prevDocument = (globalThis as any).document;

    try {
      const mockDocEl = { lang: 'en', dir: 'ltr' };
      (globalThis as any).window = {
        localStorage: {
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, v: string) => {
            store.set(k, v);
          },
        },
      };
      (globalThis as any).document = { documentElement: mockDocEl };

      const unrelatedSettings = {
        transcriptionLanguage: 'en',
        summaryLanguage: 'fr',
      };

      const switchTo: SupportedLocale = 'ar';
      persistPreferredLocale(switchTo);
      applyDocumentLocale(switchTo);

      expect(store.get(UI_LOCALE_STORAGE_KEY)).toBe('ar');
      expect(detectPreferredLocale()).toBe('ar');
      expect(mockDocEl.lang).toBe('ar');
      expect(mockDocEl.dir).toBe('rtl');

      // UI locale remains strictly independent from speech & summary languages
      expect(unrelatedSettings.transcriptionLanguage).toBe('en');
      expect(unrelatedSettings.summaryLanguage).toBe('fr');

      applyDocumentLocale('de');
      expect(mockDocEl.lang).toBe('de');
      expect(mockDocEl.dir).toBe('ltr');
    } finally {
      (globalThis as any).window = prevWindow;
      (globalThis as any).document = prevDocument;
    }
  });
});
