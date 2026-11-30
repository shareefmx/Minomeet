# Web companion: release lookup and download flow

## Source path

`src/app/page.tsx` and `src/app/download/page.tsx` call `fetchLatestRelease()` while rendering. `src/app/changelog/page.tsx` calls `fetchReleasesList()`. Client components `DownloadCard` and `HeroVersionLine` can refresh the displayed release after hydration. Helpers live in `src/lib/releases.ts`.

## Release selection and validation

- Latest release metadata comes from the GitHub Releases API configured in `site.config.ts`.
- Requests use `AbortController` with a five-second timeout. HTTP errors, 403/429 rate limits, invalid JSON shape, and network failures resolve to a fallback state rather than throwing to the page.
- The Apple Silicon installer picker accepts `.dmg` URLs only when HTTPS and hosted on `github.com` or `objects.githubusercontent.com`; it prefers arm64/aarch64/Apple Silicon names, then universal, then a non-Intel-only DMG.
- The release page URL is also restricted to the two allowed hosts, otherwise the configured releases page is used.
- A checksum is displayed only when the GitHub asset digest or release notes contain a SHA-256 value associated with the asset name. The website does not download the installer to recompute or verify that checksum.
- Windows and Linux assets are detected for display, but the primary installer and documented availability are macOS Apple Silicon. UI text marks Windows/Linux builds as coming soon.
- The changelog requests up to 15 releases, filters drafts, and renders available release notes. Prereleases are not filtered out in the inspected mapping.

`siteConfig.isNotarized` is `false` in the checked-out config, so `DownloadCard` renders its Gatekeeper guidance. This is a source flag, not a check of the current release artifact.

## Cache behavior

`DownloadCard` reads a timestamped localStorage cache. A cache younger than six hours is used without an immediate network refresh; a successful fresh response is saved back. Browser storage errors are caught. The server-rendered initial release is supplied as a fallback/first paint. `HeroVersionLine` also checks the cache and can refresh its version label.

## Main sequence

```mermaid
%% Title: Download page release flow
%% Caption: Build-time rendering supplies an initial release result; the browser can reuse a six-hour cache or refresh from GitHub.
sequenceDiagram
  participant Build as Next static render
  participant Page as DownloadPage
  participant API as GitHub Releases API
  participant Browser as DownloadCard
  participant Store as localStorage
  Build->>Page: render page
  Page->>API: fetchLatestRelease, timeout 5s
  API-->>Page: release JSON or network/error fallback
  Page->>Page: select trusted Apple Silicon DMG
  Page-->>Browser: initialRelease in static markup
  Browser->>Store: read cache key and timestamp
  alt cache younger than 6 hours
    Store-->>Browser: cached ReleasePickResult
  else no valid cache
    Browser->>API: fetchLatestRelease
    API-->>Browser: validated release metadata or fallback
    Browser->>Store: save successful fresh result
  end
  Browser-->>Browser: render release details or GitHub fallback
```

*Caption: Build-time rendering supplies an initial release result; the browser can reuse a six-hour cache or refresh from GitHub.*

## Release state

```mermaid
%% Title: Release card states
%% Caption: The release card distinguishes a trusted Apple Silicon installer, a release without one, and a metadata/network fallback.
stateDiagram-v2
  [*] --> Loading
  Loading --> Available: valid release and Apple Silicon DMG
  Loading --> NoInstaller: valid release, no selected DMG
  Loading --> Fallback: API, timeout, or payload failure
  Available --> Cached: successful result stored for six hours
  NoInstaller --> Cached: successful result stored for six hours
  Cached --> Available: selected DMG remains valid
  Cached --> NoInstaller: no selected DMG
  Fallback --> Loading: later page load/retry
```

*Caption: The release card distinguishes a trusted Apple Silicon installer, a release without one, and a metadata/network fallback.*

## Data and network flow

The site requests public release metadata and links users to public release pages/assets. The localStorage cache contains release metadata and download URL/checksum fields, not meeting data or credentials. Browser fetches go to GitHub’s API; download links may redirect through GitHub’s approved asset hosts. Build-time static rendering also invokes the same release helpers; whether the deployment build can reach GitHub is external to this repository.

## Failure behavior and limits

The API helper catches network, rate-limit, HTTP, and malformed-payload cases. The UI offers the GitHub Releases page when no usable DMG is available. There is no server-side API proxy or database in this checkout. Current release availability and behavior after deployment are **Not verified** because no request or website build was run during this documentation pass.

```mermaid
%% Title: Release metadata trust boundary
%% Caption: The site caches public release metadata locally and restricts installer and release-page links to HTTPS GitHub hosts.
flowchart LR
  Visitor[Visitor] --> Static[Static website]
  Static --> API[api.github.com public release metadata]
  API --> Check[HTTPS host and DMG selection checks]
  Check --> Cache[(Browser cache, six hours)]
  Check --> Page[Release details]
  Page --> Click[User clicks installer]
  Click --> GH[github.com or objects.githubusercontent.com]
```

*Caption: The site caches public release metadata locally and restricts installer and release-page links to HTTPS GitHub hosts.*
