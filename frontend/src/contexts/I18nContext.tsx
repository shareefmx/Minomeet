'use client';
// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_LOCALE,
  SUPPORTED_LOCALES,
  type LocaleDefinition,
  type SupportedLocale,
  type TextDirection,
  applyDocumentLocale,
  detectPreferredLocale,
  formatDate as formatDateIntl,
  formatNumber as formatNumberIntl,
  formatTime as formatTimeIntl,
  getLocaleDirection,
  normalizeLocale,
  persistPreferredLocale,
  translate,
  translatePlural,
} from '../lib/i18n';

export interface I18nContextValue {
  locale: SupportedLocale;
  dir: TextDirection;
  locales: readonly LocaleDefinition[];
  setLocale: (next: string) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
  tPlural: (keyPrefix: string, count: number, params?: Record<string, string | number>) => string;
  formatDate: (value: Date | number | string, options?: Intl.DateTimeFormatOptions) => string;
  formatTime: (value: Date | number | string, options?: Intl.DateTimeFormatOptions) => string;
  formatNumber: (value: number, options?: Intl.NumberFormatOptions) => string;
}

const fallbackValue: I18nContextValue = {
  locale: DEFAULT_LOCALE,
  dir: 'ltr',
  locales: SUPPORTED_LOCALES,
  setLocale: () => {},
  t: (key, params) => translate(DEFAULT_LOCALE, key, params),
  tPlural: (keyPrefix, count, params) => translatePlural(DEFAULT_LOCALE, keyPrefix, count, params),
  formatDate: (value, options) => formatDateIntl(value, DEFAULT_LOCALE, options),
  formatTime: (value, options) => formatTimeIntl(value, DEFAULT_LOCALE, options),
  formatNumber: (value, options) => formatNumberIntl(value, DEFAULT_LOCALE, options),
};

const I18nContext = createContext<I18nContextValue>(fallbackValue);

export const I18nProvider: React.FC<{
  initialLocale?: SupportedLocale;
  children: React.ReactNode;
}> = ({ initialLocale, children }) => {
  const [locale, setLocaleState] = useState<SupportedLocale>(() =>
    initialLocale ? normalizeLocale(initialLocale) : DEFAULT_LOCALE,
  );

  useEffect(() => {
    if (!initialLocale) {
      const detected = detectPreferredLocale();
      setLocaleState(detected);
      applyDocumentLocale(detected);
    }
  }, [initialLocale]);

  useEffect(() => {
    applyDocumentLocale(locale);
  }, [locale]);

  const setLocale = useCallback((next: string) => {
    const normalized = normalizeLocale(next);
    setLocaleState(normalized);
    persistPreferredLocale(normalized);
    applyDocumentLocale(normalized);
  }, []);

  const value = useMemo<I18nContextValue>(() => ({
    locale,
    dir: getLocaleDirection(locale),
    locales: SUPPORTED_LOCALES,
    setLocale,
    t: (key, params) => translate(locale, key, params),
    tPlural: (keyPrefix, count, params) => translatePlural(locale, keyPrefix, count, params),
    formatDate: (v, options) => formatDateIntl(v, locale, options),
    formatTime: (v, options) => formatTimeIntl(v, locale, options),
    formatNumber: (v, options) => formatNumberIntl(v, locale, options),
  }), [locale, setLocale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
};

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
