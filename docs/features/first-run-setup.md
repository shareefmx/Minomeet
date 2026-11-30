# First-run setup

## 1. Purpose and user-visible behavior
The four-step overlay collects a preferred setup mode (local or API), guides model setup/download, checks permissions, and completes onboarding. The UI offers permissions but can also skip the step.

## 2. Where it lives
UI: `components/onboarding/OnboardingFlow.tsx`, `WelcomeStep.tsx`, `SetupOverviewStep.tsx`, `DownloadProgressStep.tsx`, `PermissionsStep.tsx`; state: `contexts/OnboardingContext.tsx`; native status/download handlers: `src-tauri/src/onboarding.rs`, `database/commands.rs`, model command modules.

## 3. High-level architecture diagram
```mermaid
%% Title: First-run setup architecture
%% Caption: Onboarding uses frontend step state and native model/database commands; permissions are queried through Tauri.
flowchart LR
  UI[OnboardingFlow.tsx and OnboardingContext.tsx] --> DB[check_first_launch and get_onboarding_status]
  UI --> Model[builtin_ai_get_recommended_model and parakeet_download_model]
  Model --> DL[summary_engine and parakeet_engine]
  DL --> Disk[(app_data models directory)]
  UI --> Perm[PermissionsStep.tsx]
  Perm --> Audio[trigger_microphone_permission and screen capture commands]
  DB --> SQLite[(meeting_minutes.sqlite)]
```

*Caption: Onboarding uses frontend step state and native model/database commands; permissions are queried through Tauri.*

## 4. Main flow sequence diagram
```mermaid
%% Title: First-run setup sequence
%% Caption: The user chooses local/API setup, optionally downloads models, handles permission prompts, then completes setup.
sequenceDiagram
  actor User
  participant UI as OnboardingFlow.tsx
  participant Ctx as OnboardingContext.tsx
  participant Native as Tauri onboarding commands
  participant Models as builtin_ai / parakeet engines
  User->>UI: Open first run
  UI->>Ctx: initialize and read step state
  Ctx->>Native: check_first_launch / get_onboarding_status
  User->>UI: Choose local or API mode
  UI->>Models: builtin_ai_download_model or parakeet_download_model
  Models-->>UI: builtin-ai-download-progress / parakeet-model-download-progress
  User->>UI: Continue to permission step
  UI->>Native: permission check or trigger command
  User->>UI: Complete or skip setup
  UI->>Native: complete_onboarding
```

*Caption: The user chooses local/API setup, optionally downloads models, handles permission prompts, then completes setup.*

## 5. State machine (if any)
```mermaid
%% Title: First-run setup state
%% Caption: The frontend onboarding flow has four ordered steps and a terminal completion action.
stateDiagram-v2
  [*] --> Welcome: currentStep = 1
  Welcome --> SetupChoice: goNext
  SetupChoice --> DownloadAndConnect: goNext
  DownloadAndConnect --> Permissions: goNext
  Permissions --> Completed: completeOnboarding
  Permissions --> Completed: permissions skipped
  DownloadAndConnect --> DownloadAndConnect: retry / cancel download
```

*Caption: The frontend onboarding flow has four ordered steps and a terminal completion action.*

## 6. Data and network flow
Local state includes `currentStep`, selected provider/model, API test status, permission status, and download progress. Native onboarding commands report persisted status; local first-run completion also uses the `minomeet_first_time_setup_completed` key. Model files go to app data. Model downloads contact Hugging Face; provider connection tests contact the selected configured endpoint. No transcript or recording is sent by the wizard flow itself.

## 7. Commands and events used
Commands: `check_first_launch`, `get_onboarding_status`, `save_onboarding_status_cmd`, `reset_onboarding_status_cmd`, `complete_onboarding`, `get_available_disk_space`, `builtin_ai_get_recommended_model`, `builtin_ai_download_model`, `parakeet_download_model`, `trigger_microphone_permission`, `check_screen_recording_permission_command`, `request_screen_recording_permission_command`, `open_system_settings`. Events: `builtin-ai-download-progress`, `parakeet-model-download-progress`, `first-launch-detected`.
See the linked exhaustive inventory in [05-tauri-commands-and-events.md](../05-tauri-commands-and-events.md).

## 8. Error handling and fallbacks
OnboardingContext catches failed disk/model/status calls and uses UI fallback values. Download progress is surfaced through events. Permission-step code catches native failures and attempts an alternate system-settings command.

## 9. Settings that affect it
Local/API setup mode; chosen API provider, key, endpoint, and model; selected summary model; model availability; permission status; onboarding completion.

## 10. Tests that cover it
`frontend/tests/components/onboarding-wizard-redesign.test.tsx`, `download-progress-onboarding.test.tsx`, `stage0-to-4-simplification.test.tsx`; Rust tests in `src-tauri/src/onboarding.rs`.

## 11. Known limitations and Not verified items
`check_microphone_permission`, `check_system_audio_permission`, and `open_system_settings_pane` are literal frontend calls absent from the handler list. The setup does not prove permissions are granted on every OS. Exact persistence synchronization between localStorage and native onboarding status is Not verified.