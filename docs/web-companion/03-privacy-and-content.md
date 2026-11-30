# Web companion: privacy, content, and trust boundaries

## What the website handles

The website serves static pages and images/video. No sign-in, contact form, meeting-data input, or payment UI was found. Contact links use `mailto:`. Release-aware components fetch public release metadata from GitHub and cache it in browser localStorage under `minomeet_latest_release_cache_v1` for six hours.

The source has no analytics package, pixel, tracking-cookie integration, or website telemetry call. The privacy page explicitly states there are no trackers and identifies localStorage use for the public release cache. This is a source scan, not a deployed network capture.

## External destinations visible in source

| Destination | Trigger or context |
|---|---|
| `api.github.com` | Build-time and browser-side release metadata lookup. |
| `github.com` / `objects.githubusercontent.com` | Release pages and filtered installer downloads. |
| `developers.google.com` | Link to Google API Services User Data Policy from the privacy page. |
| `myaccount.google.com` | Link explaining how a user can revoke Google account access. |
| `mailto:` links | User-initiated contact links. |
| `next/font/google` | Inter font import in `layout.tsx`; exact network behavior at build time was not verified. |

No remote calendar or AI provider call is implemented in the website itself; those integrations belong to the desktop app.

## Published legal and product copy

`privacy/page.tsx` states that transcription and default summary processing are on-device, cloud AI is used when a user supplies a provider key, Google Calendar is read-only, calendar tokens are encrypted locally, and the website uses no trackers. It includes a Google API Limited Use statement and displays a last-updated date of **2026-11-28**, sourced from `site.config.ts`. `terms/page.tsx` states MIT licensing, “as is” warranty language, recording-consent responsibility, and separate third-party provider terms.

These statements describe the public policy text, not independent legal or runtime verification. The site itself warns that the policy is not legal advice.

## Cross-check against the desktop source

The desktop source provides local transcription and local summary options, but it also supports cloud LLM providers, calendar network calls, and a user-configured action-item webhook. The website’s broad privacy descriptions should be read together with the desktop’s [outbound data-flow inventory](../08-security-privacy.md).

Two claims need careful interpretation against the checked-out desktop code:

- The website privacy comparison says tokens and credentials are stored encrypted. Calendar tokens use an encrypted file option, but AI provider keys use a macOS-only Keychain helper in the current provider path; legacy SQLite key columns and local frontend config fields also remain. Uniform encrypted storage across all platforms/providers is **Not verified**.
- The website describes cloud AI as occurring only after a user supplies a provider key and lists its provider choices. The desktop also supports custom endpoints and configurable webhook destinations; the full range of outbound paths is broader than that short list.

The desktop’s current analytics implementation stores/logs event state and no outbound analytics HTTP transport was found in the inspected code. Website copy says there is no telemetry. Broader telemetry behavior outside inspected source is **Not verified**.

## Trust boundary diagram

```mermaid
%% Title: Web companion privacy boundary
%% Caption: The static website exchanges only public release metadata with GitHub in its release flow; local browser storage holds the cache.
flowchart LR
  Browser[Visitor browser] -->|GET static pages| Site[Static Next.js site]
  Site -->|public release metadata| GitHubAPI[GitHub Releases API]
  GitHubAPI -->|release JSON| Browser
  Browser -->|public release cache| Local[(localStorage)]
  Browser -->|user click| Asset[GitHub release or installer host]
  Browser -->|user click| Mail[Mail client via mailto]
  Policy[Privacy and terms copy] --> Site
  Site -. no site account or meeting upload endpoint found .-> Data[No site meeting-data store found]
```

*Caption: The static website exchanges only public release metadata with GitHub in its release flow; local browser storage holds the cache.*
