# Updates and versioning

## 1. Purpose and user-visible behavior
The General tab shows the application version, supports checking GitHub for new releases, and controls startup notices. Tauri updater metadata is configured for signed update artifacts.

## 2. Where it lives
UI: `UpdateCheckProvider.tsx`, `UpdateDialog.tsx`, `UpdateNoticeToast.tsx`, `useUpdateCheck.ts`, `useAutoUpdateNotice.ts`, `services/updateService.ts`, `config/app.ts`; native updater plugin in `lib.rs` and `tauri.conf.json`.

## 3. High-level architecture diagram
```mermaid
%% Title: Updates architecture
%% Caption: Frontend checks the GitHub latest-release API for notices; Tauri updater plugin uses a signed manifest endpoint for installation updates.
flowchart LR
  UI[UpdateCheckProvider and SettingsScreen] --> Check[updateService.ts / api.github.com]
  Check --> Notice[UpdateNoticeToast / UpdateDialog]
  UI --> Native[Tauri updater plugin]
  Native --> Manifest[GitHub latest.json manifest]
  Manifest --> Artifact[platform package and signature]
  UI --> Local[(lastCheckedAt / lastSeenLatest / dismissedVersion)]
```

*Caption: Frontend checks the GitHub latest-release API for notices; Tauri updater plugin uses a signed manifest endpoint for installation updates.*

## 4. Main flow sequence diagram
```mermaid
%% Title: Update check sequence
%% Caption: On startup or user request, the frontend checks latest GitHub release metadata, applies notice rules, and optionally delegates installation to the updater plugin.
sequenceDiagram
  actor User
  participant UI as UpdateCheckProvider
  participant Service as updateService.ts
  participant GitHub as GitHub releases API
  participant Native as Tauri updater plugin
  User->>UI: Startup or check updates
  UI->>Service: check latest version
  Service->>GitHub: GET latest release metadata
  GitHub-->>Service: version and release data
  Service->>UI: update notice decision
  UI-->>User: show notice/dialog if eligible
  opt Install update
    UI->>Native: check/download/install signed update
  end
```

*Caption: On startup or user request, the frontend checks latest GitHub release metadata, applies notice rules, and optionally delegates installation to the updater plugin.*

## 5. State machine (if any)
```mermaid
%% Title: Update notice states
%% Caption: The UI tracks the last check, latest seen version, and dismissed version to avoid repeating a dismissed notice.
stateDiagram-v2
  [*] --> NotChecked
  NotChecked --> Checking: check on startup or request
  Checking --> UpToDate: no newer version
  Checking --> Notice: newer version and notice eligible
  Checking --> Error: request failed
  Notice --> Dismissed: dismiss version
  Notice --> Installing: choose update
  Installing --> Updated: install/restart succeeds
  Error --> Checking: retry
```

*Caption: The UI tracks the last check, latest seen version, and dismissed version to avoid repeating a dismissed notice.*

## 6. Data and network flow
Update checks send a request to GitHub for release metadata. The Tauri updater fetches a manifest from the configured GitHub latest release and downloads signed artifacts. Local notice keys include `autoCheckUpdates`, `notifyOnStartup`, `lastCheckedAt`, `lastSeenLatest`, and `dismissedVersion`.

## 7. Commands and events used
Frontend update checks are handled by `updateService.ts`/hooks; Tauri updater plugin is configured in `tauri.conf.json`. The configured endpoint is `https://github.com/shareefmx/Minomeet/releases/latest/download/latest.json`. Release assets carry signatures verified in CI.
See the linked exhaustive inventory in [05-tauri-commands-and-events.md](../05-tauri-commands-and-events.md).

## 8. Error handling and fallbacks
Network errors are caught by frontend update services; the notice provider tracks last check and dismissal state. Update installation depends on signed platform artifacts.

## 9. Settings that affect it
`autoCheckUpdates`, `notifyOnStartup`, `lastCheckedAt`, `lastSeenLatest`, and `dismissedVersion`.

## 10. Tests that cover it
`frontend/tests/components/version-consistency.test.ts`; no dedicated updater runtime test was identified. Release verification is in `scripts/verify-release.mjs` and workflow steps.

## 11. Known limitations and Not verified items
No update was downloaded or installed here. GitHub release state is time-dependent and not inspected. Signed update behavior on each platform is Not verified.