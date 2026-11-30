# 06. Frontend

## Routing and screens

The Next.js app includes `/`, `/feedback`, `/meeting-details`, and `/settings` page files. The root page mounts `App.tsx`, whose main screen switch is driven by `MeetingContext.currentScreen`.

| Main screen | Implementation |
|---|---|
| Home | `components/screens/HomeScreen.tsx` |
| Meetings | `components/screens/MeetingsScreen.tsx` |
| Recording | `components/screens/RecordingScreen.tsx` |
| Notes | `components/screens/NotesScreen.tsx` |
| Settings | `components/screens/SettingsScreen.tsx` |

Settings has eight tabs: Recording, Transcription, AI Model, Summary, Templates, Meetings, AI Interpreter, General. `SettingsTab` in `types/meeting.ts` also includes `beta`, but the `SettingsScreen` tab array does not render a beta tab; beta switches are surfaced elsewhere. Narrow tab bars scroll the active tab into view. The main sidebar tracks collapsed state and compact navigation styling; `StatusOverlays` offsets content for collapsed/expanded widths.

## Modal and overlay inventory

`App.tsx` mounts these 11 primary modals: Import Audio, Model Settings, Ask Meetings, Follow-up Email, About, Delete Confirm, Rename Meeting, Name Meeting, Connect Calendar, Calendar Sign Out, Interpreter Config. A filename scan (`rg --files frontend/src | rg -i '(modal|dialog|popup|drawer|overlay)'`) returned 26 matches: the 11 direct `App.tsx` modal mounts above and 15 additional modal, overlay, primitive, or state files. The additional files are `app/_components/SettingsModal.tsx`, `app/_components/StatusOverlays.tsx`, `components/AnalyticsDataModal.tsx`, `components/AskMeetingsModal.tsx`, `components/ConfirmationModel/confirmation-modal.tsx`, `components/CustomDialog.tsx`, `components/ImportAudio/ImportAudioDialog.tsx`, `components/ImportAudio/ImportDropOverlay.tsx`, `components/MeetingDetails/ActionItemSyncModal.tsx`, `components/MeetingDetails/RetranscribeDialog.tsx`, `components/ModelSettingsModal.tsx`, `components/UpdateDialog.tsx`, `components/ui/dialog.tsx`, `contexts/ImportDialogContext.tsx`, and `hooks/useModalState.ts`. The duplicate Ask Meetings and Model Settings components are distinct source files; the filename scan does not prove each is mounted in every route.

Onboarding is an overlay flow with four steps: Welcome, Setup/engine choice, Download & Connect, and Permissions.

## Components and state

- `MeetingContext.tsx`: main screen, current meeting, recording, live transcript, modals, toasts, model state, templates, calendar accounts, interpreter state, and actions.
- `ConfigContext.tsx`: summary/transcription model configuration, audio devices, UI preferences, notification settings, storage locations, provider API keys, and beta flags.
- `TranscriptContext.tsx`: active meeting transcript and IndexedDB/session restoration behavior.
- `OnboardingContext.tsx`: first-run steps, permission state, provider setup, and model download state.
- `ImportDialogContext.tsx`, `OllamaDownloadContext.tsx`, `RecordingStateContext.tsx`, and `RecordingPostProcessingProvider.tsx`: narrower workflow state.

Service modules include `services/api.ts`, `configService.ts`, `recordingService.ts`, `speech.ts`, `transcriptService.ts`, `storageService.ts`, `export.ts`, `interpreter.ts`, and `updateService.ts`. Most native calls use Tauri `invoke`; browser-only fallbacks use localStorage or relative `/api/...` endpoints.

## Editors, styling, and responsive behavior

Notes and summary editing use BlockNote and associated Markdown conversion/rendering helpers. UI primitives are in `components/ui` and use Radix packages, Tailwind, class-variance-authority, and lucide-react icons. Global CSS defines palette and sizing variables, animation classes, and WebKit scrollbar styles. `layout.tsx` sets a fixed viewport and the main app uses a full-height flex layout; the sidebar can collapse, and Settings tabs horizontally scroll to keep the selected tab visible.

The compiled app points `frontendDist` to `frontend/out`. There are no Next API route files in this checkout; web-mode `/api/...` fallback behavior is therefore not backed by a server implementation here.
