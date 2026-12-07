// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import en from '../locales/en.json';
import ml from '../locales/ml.json';
import hi from '../locales/hi.json';
import ta from '../locales/ta.json';
import es from '../locales/es.json';
import de from '../locales/de.json';
import fr from '../locales/fr.json';
import ja from '../locales/ja.json';
import ko from '../locales/ko.json';
import ar from '../locales/ar.json';

export type SupportedLocale =
  | 'en'
  | 'ml'
  | 'hi'
  | 'ta'
  | 'es'
  | 'de'
  | 'fr'
  | 'ja'
  | 'ko'
  | 'ar';

export type TextDirection = 'ltr' | 'rtl';

export interface LocaleDefinition {
  code: SupportedLocale;
  nativeLabel: string;
  englishLabel: string;
  dir: TextDirection;
}

export const DEFAULT_LOCALE: SupportedLocale = 'en';
export const UI_LOCALE_STORAGE_KEY = 'minomeet_ui_locale';

export const SUPPORTED_LOCALES: readonly LocaleDefinition[] = [
  { code: 'en', nativeLabel: 'English', englishLabel: 'English', dir: 'ltr' },
  { code: 'ml', nativeLabel: 'മലയാളം', englishLabel: 'Malayalam', dir: 'ltr' },
  { code: 'hi', nativeLabel: 'हिन्दी', englishLabel: 'Hindi', dir: 'ltr' },
  { code: 'ta', nativeLabel: 'தமிழ்', englishLabel: 'Tamil', dir: 'ltr' },
  { code: 'es', nativeLabel: 'Español', englishLabel: 'Spanish', dir: 'ltr' },
  { code: 'de', nativeLabel: 'Deutsch', englishLabel: 'German', dir: 'ltr' },
  { code: 'fr', nativeLabel: 'Français', englishLabel: 'French', dir: 'ltr' },
  { code: 'ja', nativeLabel: '日本語', englishLabel: 'Japanese', dir: 'ltr' },
  { code: 'ko', nativeLabel: '한국어', englishLabel: 'Korean', dir: 'ltr' },
  { code: 'ar', nativeLabel: 'العربية', englishLabel: 'Arabic', dir: 'rtl' },
] as const;

type MessageTree = {
  [key: string]: string | MessageTree;
};

export const LOCALE_MESSAGES: Record<SupportedLocale, MessageTree> = {
  en,
  ml,
  hi,
  ta,
  es,
  de,
  fr,
  ja,
  ko,
  ar,
};

export function normalizeLocale(input?: string | null): SupportedLocale {
  if (!input || typeof input !== 'string') return DEFAULT_LOCALE;
  const cleaned = input.trim().toLowerCase();
  if (!cleaned) return DEFAULT_LOCALE;

  const exact = SUPPORTED_LOCALES.find((l) => l.code === cleaned);
  if (exact) return exact.code;

  const base = cleaned.split(/[-_]/)[0];
  const baseMatch = SUPPORTED_LOCALES.find((l) => l.code === base);
  return baseMatch ? baseMatch.code : DEFAULT_LOCALE;
}

export function getLocaleDirection(locale: SupportedLocale): TextDirection {
  const def = SUPPORTED_LOCALES.find((l) => l.code === locale);
  return def ? def.dir : 'ltr';
}

function resolveDotPath(tree: MessageTree | undefined, key: string): string | undefined {
  if (!tree || !key) return undefined;
  const parts = key.split('.');
  let current: string | MessageTree | undefined = tree;
  for (const part of parts) {
    if (current == null || typeof current === 'string') return undefined;
    current = current[part];
  }
  return typeof current === 'string' ? current : undefined;
}

export function interpolateTemplate(
  template: string,
  params?: Record<string, string | number>,
): string {
  if (!params) return template;
  return template.replace(/\{\{?(\w+)\}?\}/g, (match, name) => {
    if (Object.prototype.hasOwnProperty.call(params, name)) {
      return String(params[name]);
    }
    return match;
  });
}

export function translate(
  locale: SupportedLocale,
  key: string,
  params?: Record<string, string | number>,
): string {
  const activeMessages = LOCALE_MESSAGES[locale] ?? LOCALE_MESSAGES.en;
  const localized = resolveDotPath(activeMessages, key);
  const template = localized ?? resolveDotPath(LOCALE_MESSAGES.en, key) ?? key;
  return interpolateTemplate(template, params);
}

export function translatePlural(
  locale: SupportedLocale,
  keyPrefix: string,
  count: number,
  params?: Record<string, string | number>,
): string {
  const safeCount = Number.isFinite(count) ? count : 0;
  let rule: Intl.LDMLPluralRule = safeCount === 1 ? 'one' : 'other';
  try {
    rule = new Intl.PluralRules(locale).select(safeCount);
  } catch {
    rule = safeCount === 1 ? 'one' : 'other';
  }

  const activeMessages = LOCALE_MESSAGES[locale] ?? LOCALE_MESSAGES.en;
  const candidateKeys = [
    `${keyPrefix}_${rule}`,
    `${keyPrefix}_other`,
  ];

  let template: string | undefined;
  for (const candidate of candidateKeys) {
    template = resolveDotPath(activeMessages, candidate);
    if (template) break;
  }
  if (!template) {
    for (const candidate of candidateKeys) {
      template = resolveDotPath(LOCALE_MESSAGES.en, candidate);
      if (template) break;
    }
  }

  return interpolateTemplate(template ?? `${keyPrefix} {count}`, {
    ...params,
    count: formatNumber(safeCount, locale),
  });
}

export function formatDate(
  value: Date | number | string,
  locale: SupportedLocale = DEFAULT_LOCALE,
  options: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'short', day: 'numeric' },
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(locale, options).format(date);
  } catch {
    return new Intl.DateTimeFormat(DEFAULT_LOCALE, options).format(date);
  }
}

export function formatTime(
  value: Date | number | string,
  locale: SupportedLocale = DEFAULT_LOCALE,
  options: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' },
): string {
  return formatDate(value, locale, options);
}

export function formatNumber(
  value: number,
  locale: SupportedLocale = DEFAULT_LOCALE,
  options?: Intl.NumberFormatOptions,
): string {
  if (!Number.isFinite(value)) return '0';
  try {
    return new Intl.NumberFormat(locale, options).format(value);
  } catch {
    return new Intl.NumberFormat(DEFAULT_LOCALE, options).format(value);
  }
}

export function detectPreferredLocale(): SupportedLocale {
  if (typeof window === 'undefined') return DEFAULT_LOCALE;
  try {
    const saved = window.localStorage?.getItem(UI_LOCALE_STORAGE_KEY);
    if (saved) return normalizeLocale(saved);
  } catch {
    // Ignore storage access errors in restricted environments
  }
  if (typeof navigator !== 'undefined' && navigator.language) {
    return normalizeLocale(navigator.language);
  }
  return DEFAULT_LOCALE;
}

export function persistPreferredLocale(locale: SupportedLocale): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage?.setItem(UI_LOCALE_STORAGE_KEY, locale);
  } catch {
    // Ignore storage quota or sandbox restrictions
  }
}

export function applyDocumentLocale(locale: SupportedLocale): void {
  if (typeof document === 'undefined' || !document.documentElement) return;
  document.documentElement.lang = locale;
  document.documentElement.dir = getLocaleDirection(locale);
}
