# Localization & Internationalization Guide

Minomeet AI separates **Interface Language** (navigation, labels, controls) from **Speech Transcription Language** and **AI Summary Output Language** so users can keep any preferred UI language while transcribing and summarizing multilingual meetings.

---

## 1. Architecture Overview

| Component | Location | Role |
|---|---|---|
| Locale Dictionaries | `frontend/src/locales/*.json` | Structured JSON message catalogs (`en.json` authoritative baseline + curated starter packs) |
| i18n Core & `Intl` Formatters | `frontend/src/lib/i18n.ts` | Locale normalization, English fallback, `{param}` interpolation, `Intl.PluralRules`, `Intl.DateTimeFormat`, `Intl.NumberFormat`, RTL helpers |
| React Context Provider | `frontend/src/contexts/I18nContext.tsx` | Exposes `useI18n()`, persists `minomeet_ui_locale` in `localStorage`, and synchronizes `<html lang>` & `<html dir>` (`ltr` / `rtl`) |
| Root Provider Wiring | `frontend/src/app/page.tsx` | Wraps both `OnboardingProvider` and `MeetingProvider` cleanly for Next.js static export (`output: 'export'`) |
| Settings UI Selector | `frontend/src/components/screens/SettingsScreen.tsx` | **Settings → General → Interface Language** selector (`ui-language-select`) |

---

## 2. Currently Included Locales (`10` Languages)

1. `en` — **English** (`ltr`, complete baseline)
2. `ml` — **മലയാളം** / Malayalam (`ltr`, starter navigation & general settings translations + English fallback)
3. `hi` — **हिन्दी** / Hindi (`ltr`, starter navigation & general settings translations + English fallback)
4. `ta` — **தமிழ்** / Tamil (`ltr`, starter navigation & general settings translations + English fallback)
5. `es` — **Español** / Spanish (`ltr`, starter navigation & general settings translations + English fallback)
6. `de` — **Deutsch** / German (`ltr`, starter navigation & general settings translations + English fallback)
7. `fr` — **Français** / French (`ltr`, starter navigation & general settings translations + English fallback)
8. `ja` — **日本語** / Japanese (`ltr`, starter navigation & general settings translations + English fallback)
9. `ko` — **한국어** / Korean (`ltr`, starter navigation & general settings translations + English fallback)
10. `ar` — **العربية** / Arabic (`rtl` document direction + `Intl.PluralRules` plural forms + English fallback)

> **Coverage Note:** `en.json` provides full baseline keys for externalized shell/settings controls, while additional screens and deep settings modals remain progressively externalized. Missing keys in any locale automatically fall back to `en.json` without rendering broken key paths.

---

## 3. Independence of Language Settings

Changing **Interface Language** in **Settings → General** updates only UI chrome and `localStorage` (`minomeet_ui_locale`). It never overwrites:
- **Transcription Language** (Whisper / Parakeet speech recognition language)
- **AI Summary Output Language** (Minutes of Meeting & follow-up draft output language)

---

## 4. Adding a New Language (Contributor Checklist)

1. Copy `frontend/src/locales/en.json` to `frontend/src/locales/<code >.json` (using BCP-47 lowercase language tags, e.g., `pt`, `it`, `nl`).
2. Translate string values in UTF-8 without HTML markup, preserving `{placeholder}` variables untouched.
3. Import and register `<code >` in `SupportedLocale`, `SUPPORTED_LOCALES`, and `LOCALE_MESSAGES` inside `frontend/src/lib/i18n.ts` (set `dir: 'rtl'` for right-to-left scripts such as Hebrew `he`, Persian `fa`, or Urdu `ur`).
4. Add plural rules under `"plurals"` where required for the language's `Intl.PluralRules` categories (`zero`, `one`, `two`, `few`, `many`, `other`).
5. Add unit checks in `frontend/tests/lib/i18n.test.ts` and run:
   ```bash
   cd frontend && pnpm test && pnpm typecheck
   ```
