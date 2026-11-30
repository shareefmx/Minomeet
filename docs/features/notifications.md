# Notifications

## 1. Purpose and user-visible behavior
The app displays in-app toasts and can request desktop notification permission. Recording and meeting reminders, do-not-disturb, AI errors, startup notices, and provider/error feedback have separate controls or event paths.

## 2. Where it lives
UI: `ToastHost.tsx`, `AiErrorToastHost.tsx`, `ComplianceNotification.tsx`, `AnalyticsProvider.tsx`, `lib/recordingNotification.tsx`, `utils/aiErrorNotifier.ts`; native: `notifications/commands.rs`, `notifications/manager.rs`, Tauri notification plugin.

## 3. High-level architecture diagram
```mermaid
%% Title: Notifications architecture
%% Caption: React toast hosts handle in-app notices; native NotificationManager and the OS plugin handle desktop notifications and permission.
flowchart LR
  UI[MeetingContext and toast hosts] --> Toast[ToastHost.tsx / sonner]
  UI --> Cmd[show_notification / request_notification_permission]
  Cmd --> Manager[notifications/manager.rs]
  Manager --> OS[Tauri notification plugin / OS]
  Provider[AI provider failure] --> Error[aiErrorNotifier.ts]
  Error --> ErrorToast[AiErrorToastHost.tsx]
  Settings[notification settings] --> Manager
```

*Caption: React toast hosts handle in-app notices; native NotificationManager and the OS plugin handle desktop notifications and permission.*

## 4. Main flow sequence diagram
```mermaid
%% Title: Notification sequence
%% Caption: The frontend reads preferences, requests consent/permission as needed, then emits a toast or native notification for the event.
sequenceDiagram
  participant Feature as Recording / AI / Calendar feature
  participant UI as MeetingContext or AiErrorToastHost
  participant Rust as notifications commands/manager
  participant OS as Desktop notification plugin
  Feature-->>UI: event or error
  UI->>UI: check mute and notification preferences
  opt Desktop notification enabled
    UI->>Rust: show_notification
    Rust->>OS: send notification
    OS-->>User: display notification
  end
  UI-->>User: render in-app toast
```

*Caption: The frontend reads preferences, requests consent/permission as needed, then emits a toast or native notification for the event.*

## 5. State machine (if any)
```mermaid
%% Title: Notification permission and mute states
%% Caption: Native permission and user consent are separate from do-not-disturb and per-event preferences.
stateDiagram-v2
  [*] --> NotRequested
  NotRequested --> PermissionGranted: request permission accepted
  NotRequested --> PermissionDenied: request denied
  PermissionGranted --> Muted: DND or manual mute
  PermissionGranted --> Delivering: eligible event
  Muted --> Delivering: unmute and eligible event
  Delivering --> PermissionGranted: notification shown
  PermissionDenied --> NotRequested: user retries from settings
```

*Caption: Native permission and user consent are separate from do-not-disturb and per-event preferences.*

## 6. Data and network flow
Notification settings are stored as a structured object and include consent, OS permission, recording/reminder/error toggles, sound, DND, and reminder lead-time options. Toasts remain in UI state; desktop notifications go through Tauri plugin. No meeting transcript content is included by default in notification bodies unless the caller supplies it.

## 7. Commands and events used
Commands include `get_notification_settings`, `set_notification_settings`, `request_notification_permission`, `show_notification`, `show_test_notification`, `is_dnd_active`, `get_system_dnd_status`, `set_manual_dnd`, `set_notification_consent`, `clear_notifications`, and notification manager initialization/status commands. AI errors use `aiErrorNotifier.ts`; recording UI listens to recording/transcription events.
See the linked exhaustive inventory in [05-tauri-commands-and-events.md](../05-tauri-commands-and-events.md).

## 8. Error handling and fallbacks
Permission and delivery errors are caught and returned; AI error notices are deduplicated/muted by the notifier. DND, consent, and OS permission gate desktop output independently.

## 9. Settings that affect it
`notifications`, `notifyOnStartup`, `recordingStartNotification`, calendar reminder preferences, per-event notification toggles, sound, consent, DND/manual mute.

## 10. Tests that cover it
`frontend/tests/components/ai-error-notifier.test.ts`, recording notification-related component tests; native notification command tests are in `notifications/types.rs` and command modules.

## 11. Known limitations and Not verified items
Exact OS notification appearance and permission state were not verified. Analytics command names exist, but outbound analytics transport was not found in the inspected client implementation.