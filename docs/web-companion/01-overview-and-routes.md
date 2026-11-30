# Web companion: overview, routes, and components

## Purpose and boundaries

`minomeet-website` is a static marketing and information website for Minomeet AI. Source pages cover product overview, downloads, changelog, privacy policy, and terms. It contains no application database or authenticated user flow. The Next.js configuration uses `output: 'export'`; the deployment workflow publishes the generated `out/` directory.

## Stack and versions

| Area | Declared | Installed when inspected |
|---|---|---|
| Next.js | `^14.2.28` | `14.2.35` |
| React / React DOM | `^18.3.1` | `18.3.1` |
| TypeScript | `^5.6.2` | `5.6.3` |
| Tailwind CSS | `^3.4.17` | `3.4.19` |
| Icons | lucide-react `^0.468.0` | `0.468.0` |
| Node types / ESLint / CSS tools | package manifest and lockfile | `npm ls --depth=0` output is summarized in [build and deployment](04-build-testing-deployment.md) |

Versions are package-manager observations from this checkout, not a deployment verification.

## Routes and content

| Route | Source | Main content |
|---|---|---|
| `/` | `src/app/page.tsx` | Hero, current version, eight feature cards, three-step “How it works”, feature mockups, privacy comparison, release download card, nine FAQs, and contact links. |
| `/download/` | `src/app/download/page.tsx` | Release-aware Apple Silicon DMG card, release notes, changelog and privacy links. |
| `/changelog/` | `src/app/changelog/page.tsx` | Up to 15 GitHub releases, release notes and available Apple Silicon DMG links, with a GitHub fallback. |
| `/privacy/` | `src/app/privacy/page.tsx` | Published privacy policy covering local processing, calendar access, Google API policy, website storage, and revocation. |
| `/terms/` | `src/app/terms/page.tsx` | MIT license, warranty, recording-consent responsibility, third-party integrations, and contact. |

`src/app/not-found.tsx`, `robots.ts`, and `sitemap.ts` provide not-found content and static SEO metadata. The sitemap lists these five public routes. Page source, not a deployment crawl, is the basis of this inventory.

## Components and state

- Shared shell: `Navbar`, `Footer`, and `layout.tsx`.
- Home content: `AppDemoPlayer`, `FeatureMockups`, `FaqAccordion`, `RevealOnScroll`, `HeroVersionLine`, and `DownloadCard`.
- Download and changelog data: `src/lib/releases.ts`.
- Public product content, route labels, canonical origin, feature cards, FAQ text, and privacy comparison are centralized in `src/config/site.config.ts`.
- Release metadata is cached in browser localStorage under `minomeet_latest_release_cache_v1` for six hours. No account/session context or user data store was found.
- Styling uses global CSS and Tailwind utilities. `next/font/google` imports Inter; build-time font resolution behavior was not tested here. The demo media is shipped in `public/media/`.

```mermaid
%% Title: Web companion architecture
%% Caption: Next.js builds a static site; release-aware components read public GitHub metadata and cache it in the visitor's browser.
flowchart LR
  Source[site.config, app routes, components] --> Build[Next.js output export]
  Build --> Static[(out/ static files)]
  Static --> Browser[Visitor browser]
  Browser --> UI[Home, Download, Changelog]
  UI --> Cache[(localStorage release cache)]
  UI --> ReleaseLib[src/lib/releases.ts]
  ReleaseLib --> GH[GitHub Releases API]
  UI --> Assets[GitHub release and installer links]
  Config[siteUrl and basePath env] --> Build
```

*Caption: Next.js builds a static site; release-aware components read public GitHub metadata and cache it in the visitor's browser.*

## Responsive behavior and accessibility

Tailwind breakpoints shape the navigation, hero, feature grid, download card, and page spacing. `layout.tsx` provides a skip-to-content link, semantic page wrapper, and shared navigation/footer. `FaqAccordion` has keyboard behavior covered by a focused test file. Layout appearance at every viewport and browser accessibility behavior were not runtime-verified.

## Published product claims

The feature cards, FAQ, privacy comparison, and policy are data/code in this repository. Descriptions such as supported platforms, offline behavior, local model use, token encryption, and “no telemetry” are published statements; they are not independently verified by the website source. Cross-repository consistency findings are in [privacy and content](03-privacy-and-content.md).
