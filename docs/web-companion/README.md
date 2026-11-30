# Minomeet AI web companion

The sibling repository `../minomeet-website` is the Minomeet AI marketing, policy, changelog, and download website. Its README identifies the desktop application repository and describes this website as a static Next.js export. The sibling checkout was inspected read-only; its `git status --short` was empty at inspection time.

This folder documents the website from its source. Product claims on the site are documented as published copy; they are not treated as proof of desktop runtime behavior. For desktop source findings, see [the desktop overview](../01-overview.md), [security and privacy](../08-security-privacy.md), and [known issues](../11-known-issues-and-limitations.md).

## Reading order

1. [Overview, routes, and components](01-overview-and-routes.md)
2. [Release lookup and download flow](02-release-and-download.md)
3. [Privacy, content, and trust boundaries](03-privacy-and-content.md)
4. [Build, tests, deployment, and measurements](04-build-testing-deployment.md)

The web companion is a static site; its GitHub release lookups are outbound requests to GitHub’s public API. The desktop app’s relative `/api/...` browser fallbacks are not implemented by this website, and the relationship between those paths and any backend is **Not verified**.
