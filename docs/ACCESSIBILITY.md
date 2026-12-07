# Accessibility & WCAG 2.2 AA Status

Minomeet AI aims to make local-first meeting capture, transcription, minutes editing, and companion web documentation usable with keyboard navigation, zoom scaling, reduced motion preferences, and assistive technologies targeting **WCAG 2.2 Level AA**.

---

## 1. Current Conformance Summary (Honest Scope)

> **Conformance Status:** **Partial / Iterative WCAG 2.2 AA Progress** — automated `axe-core` checks pass with zero violations on static informational website pages (`/download/`, `/compare/`, `/privacy/`, `/feedback/`) and verified desktop accessibility controls have been added, while a full manual screen-reader end-to-end pass (`VoiceOver` / `NVDA` / `Orca`) across all desktop recording modals and a responsive target-size adjustment inside the homepage interactive desktop preview remain open.

---

## 2. Automated Website Audit (`axe-core 4.14.1`, WCAG 2.0/2.1/2.2 A+AA)

Executed locally against `minomeet-website-deploy/site/` via headless Chrome DevTools (`wcag2a`, `wcag2aa`, `wcag21aa`, `wcag22aa`):

| Page | Passes | Violations (Before Fixes) | Violations (After Fixes) | Remaining / Notes |
|---|---|---|---|---|
| `/` | `30` | `1` (`target-size`, `7` nodes) | `1` (`target-size`, `5` nodes) | Remaining `5` nodes are compact controls inside the interactive hero preview sidebar (`.mapp-sidebar`); rest of landing page has `0` violations |
| `/download/` | `26` | `0` | `0` | Clean |
| `/compare/` | `28` | `1` (`aria-prohibited-attr`, `36` nodes) | **`0`** | Added `role="img"` alongside `aria-label` on status badges in `site/comparison.js` |
| `/privacy/` | `22` | `0` | `0` | Clean |
| `/feedback/` | `24` | `0` | `0` | Clean |

Website built-in controls already verified:
- **Skip link:** First focusable link (`Skip to main content`).
- **Focus styling:** High-contrast `:focus-visible` outlines across links, navigation items, and buttons.
- **Reduced motion:** `@media (prefers-reduced-motion: reduce)` honors OS motion preferences, and live demo marquee/status captions expose `aria-live="polite"`.

---

## 3. Desktop Application Fixes & Controls Implemented (`frontend/src/`)

| Control / Improvement | File(s) | WCAG 2.2 Criterion Addressed |
|---|---|---|
| **Removed viewport zoom lock** (`maximum-scale=1` removed from `<meta name="viewport">`) | `frontend/src/app/layout.tsx` | SC 1.4.4 Resize Text & SC 1.4.10 Reflow |
| **Skip-to-content link & `<main id="main-content">` focus target** | `frontend/src/App.tsx` | SC 2.4.1 Bypass Blocks |
| **Consistent keyboard `:focus-visible` indicator & `[contenteditable="true"]:focus-visible` ring** | `frontend/src/app/globals.css` | SC 2.4.7 Focus Visible / SC 2.4.11 |
| **`@media (prefers-reduced-motion: reduce)` CSS rules** disabling infinite pulse/ping/spin/shimmer/equalizer & toast animations | `frontend/src/app/globals.css` | SC 2.3.3 Animation from Interactions |
| **Screen-reader live regions & icon-button labels on toast alerts** (`role="status"` / `role="alert"`, `aria-live="polite"` / `"assertive"`, `aria-label="Dismiss notification"`) | `frontend/src/components/layout/ToastHost.tsx` | SC 4.1.2 Name, Role, Value / SC 4.1.3 Status Messages |
| **Navigation landmark & search/clear/close `aria-label` attributes** | `frontend/src/components/layout/Sidebar.tsx` | SC 1.3.1 Info & Relationships / SC 4.1.2 |
| **Live transcript `role="region"` + `aria-live="polite"` stream** | `frontend/src/components/screens/RecordingScreen.tsx` | SC 4.1.3 Status Messages |
| **Dynamic `<html lang>` and `dir` attribute synchronization (`ltr` / `rtl`)** | `frontend/src/lib/i18n.ts`, `frontend/src/contexts/I18nContext.tsx` | SC 3.1.1 Language of Page |
| **Accessible UI primitives** (`@radix-ui/react-dialog`, `tabs`, `select`, `switch`, `dropdown-menu`, `visually-hidden`) | `frontend/src/components/ui/` | Focus trapping, Escape close, ARIA roles |

---

## 4. Known Desktop & Website Gaps Remaining

1. **Interactive Hero Preview Target Size on `www.minomeet.in/`:** Five simulated desktop buttons inside `.mapp-sidebar` currently render slightly below `24×24px` (`target-size` SC 2.5.8). Planned follow-up: increase sidebar preview row spacing/minimum dimensions without clipping the simulated window.
2. **Rich-Text BlockNote / TipTap Editor Keyboard Shortcuts & Full Screen-Reader Pass:** Live recording, MOM editing, and modal keyboard navigation inside the packaged Tauri WebView on macOS (`VoiceOver`), Windows (`NVDA`), and Linux (`Orca`) still need an end-to-end manual assistive technology walkthrough.
3. **Color Contrast Audit Inside Desktop Modals:** A full contrast pass across all Tailwind secondary/muted hex labels (e.g., light gray `#9aa2af` subtitles and badges) is scheduled on the Silver/Gold accessibility track.

---

## 5. Reporting Accessibility Issues

If you encounter a keyboard trap, unlabeled button, contrast barrier, or screen-reader issue:
- Open an issue on [GitHub Issues](https://github.com/shareefmx/Minomeet/issues/new/choose) tagged with `accessibility`, or
- Email `info@minomeet.in` or `shareef@minomeet.in`.
