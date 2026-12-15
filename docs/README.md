# Minomeet AI documentation

This documentation describes the desktop repository from its source, migrations, manifests, workflows, and measured repository scans. The current coverage and security status are in [`QUALITY_REPORT.md`](QUALITY_REPORT.md) and [`SECURITY_AND_TRUST.md`](SECURITY_AND_TRUST.md); historical audit reports are dated snapshots.

## Reading order

1. [Overview](01-overview.md)
2. [Repository map and measured size](02-repository-map.md)
3. [System architecture](03-system-architecture.md)
4. [Data and storage](04-data-and-storage.md)
5. [Tauri commands and events](05-tauri-commands-and-events.md)
6. [Frontend screens and state](06-frontend.md)
7. [Feature guides](#feature-guides)
8. [Build, release, and CI](07-build-release-ci.md)
9. [Security and privacy](08-security-privacy.md)
10. [Testing](09-testing.md), [dependencies and licenses](10-dependencies-and-licenses.md), [known issues](11-known-issues-and-limitations.md), and [glossary](12-glossary.md)

## Core reference

- [Installation and update guide](INSTALLATION.md), [troubleshooting](TROUBLESHOOTING.md), and [release verification](RELEASE_VERIFICATION.md)
- [Security and trust snapshot](SECURITY_AND_TRUST.md), [quality report](QUALITY_REPORT.md), and [test coverage](TEST_COVERAGE.md)
- [Centralized lifecycle & CI/CD activity tracker](../tracking/README.md) ([`tracking-data` branch](https://github.com/shareefmx/Minomeet/tree/tracking-data/tracking))
- [Coverage check](COVERAGE_CHECK.md)
- [Standalone Mermaid diagrams](diagrams/)
- [Architecture decision records](adr/)
- [Web companion documentation](web-companion/README.md): [overview and routes](web-companion/01-overview-and-routes.md), [release/download](web-companion/02-release-and-download.md), [privacy/content](web-companion/03-privacy-and-content.md), [build/tests/deployment](web-companion/04-build-testing-deployment.md)

## Feature guides

- [First-run setup](features/first-run-setup.md)
- [Recording](features/recording.md)
- [Live transcription](features/live-transcription.md)
- [Import](features/import.md)
- [Transcription models](features/transcription-models.md)
- [AI providers](features/ai-providers.md)
- [Summary and MOM](features/summary-and-mom.md)
- [Notes and Enhance](features/notes-and-enhance.md)
- [Exports and email](features/exports-and-email.md)
- [Ask your meetings](features/ask-your-meetings.md)
- [Meetings and calendar](features/meetings-calendar.md)
- [AI interpreter](features/ai-interpreter.md)
- [Settings](features/settings.md)
- [Storage and backup](features/storage-and-backup.md)
- [Updates and versioning](features/updates-and-versioning.md)
- [Notifications](features/notifications.md)

## Architecture decision records

These short records describe choices visible in source; they do not claim access to the historical rationale.

- [ADR-0001: Tauri shell and static frontend](adr/ADR-0001-tauri-and-static-frontend.md)
- [ADR-0002: Local data and optional cloud providers](adr/ADR-0002-local-data-and-optional-cloud-providers.md)
- [ADR-0003: Split settings persistence](adr/ADR-0003-split-persistence-for-settings.md)
- [ADR-0004: Calendar token storage](adr/ADR-0004-calendar-token-storage.md)
- [ADR-0005: Default transcription engine](adr/ADR-0005-default-transcription-engine.md)
- [ADR-0006: Live transcript segmentation](adr/ADR-0006-live-transcript-segmentation.md)

The figures in the current reports are dated source/API or workflow snapshots and must be rechecked after changes. This documentation update does not claim fresh interactive runtime verification on Intel macOS, Windows, or Linux; see [known issues and limitations](11-known-issues-and-limitations.md) and the [web companion limits](web-companion/04-build-testing-deployment.md). The public installer and security page are deployed and verified at [minomeet.in/install.sh](https://minomeet.in/install.sh) and [minomeet.in/security/](https://minomeet.in/security/). The latest stable release is v0.1.33; its cross-platform artifacts and signing evidence passed the release workflow and are documented in [release verification](RELEASE_VERIFICATION.md).
