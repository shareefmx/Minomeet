# Meetings and calendar

## 1. Purpose and user-visible behavior
The Meetings screen shows cached Google/Microsoft calendar events and connected account status. Users can connect, reauthenticate, refresh, sign out, and open meeting links.

## 2. Where it lives
UI: `screens/MeetingsScreen.tsx`, `screens/MeetingsSettingsTab.tsx`, connect/sign-out modals, `utils/calendarHelpers.ts`; native: `calendar/commands.rs`, `google.rs`, `microsoft.rs`, `oauth.rs`, `token_store.rs`.

## 3. High-level architecture diagram
```mermaid
%% Title: Calendar architecture
%% Caption: The UI calls calendar commands; Rust performs loopback OAuth/PKCE, stores tokens, fetches provider events, and caches them in SQLite.
flowchart LR
  UI[MeetingsScreen.tsx] --> Cmd[calendar_start_sign_in / calendar_fetch_events]
  Cmd --> OAuth[calendar/oauth.rs loopback listener]
  OAuth --> Google[Google OAuth and Calendar API]
  OAuth --> MS[Microsoft identity and Graph]
  Cmd --> Store[calendar/token_store.rs]
  Store --> Secret[(encrypted token file or system keychain)]
  Cmd --> DB[(calendar_accounts and calendar_events_cache)]
  DB --> UI
```

*Caption: The UI calls calendar commands; Rust performs loopback OAuth/PKCE, stores tokens, fetches provider events, and caches them in SQLite.*

## 4. Main flow sequence diagram
```mermaid
%% Title: Calendar connection sequence
%% Caption: The user starts sign-in; native code launches the provider auth URL, validates the loopback callback, exchanges tokens, and fetches events.
sequenceDiagram
  actor User
  participant UI as ConnectCalendarModal.tsx
  participant Rust as calendar/commands.rs
  participant Loop as oauth.rs loopback listener
  participant Provider as Google or Microsoft OAuth
  participant Store as token_store.rs
  User->>UI: Connect account
  UI->>Rust: calendar_start_sign_in
  Rust->>Loop: create PKCE verifier/state and callback listener
  Rust->>Provider: open authorization URL
  Provider-->>Loop: redirect with code and state
  Loop->>Rust: validate state and return code
  Rust->>Provider: exchange code and fetch profile
  Rust->>Store: persist access/refresh tokens
  Rust-->>UI: calendar-sign-in-result / account status
  UI->>Rust: calendar_fetch_events
  Rust->>Provider: fetch calendar window
  Rust->>UI: cached event response
```

*Caption: The user starts sign-in; native code launches the provider auth URL, validates the loopback callback, exchanges tokens, and fetches events.*

## 5. State machine (if any)
```mermaid
%% Title: Calendar account states
%% Caption: Account status includes active/reconnect-needed plus keychain/store access error states; OAuth has pending/success/error/cancel outcomes.
stateDiagram-v2
  [*] --> Disconnected
  Disconnected --> Authorizing: calendar_start_sign_in
  Authorizing --> Active: OAuth success and token save
  Authorizing --> Error: OAuth/provider/store failure
  Authorizing --> Disconnected: calendar_cancel_sign_in
  Active --> ReconnectNeeded: refresh/token rejected
  Active --> KeychainLocked: keychain access locked
  Active --> StoreError: token-store read/write error
  ReconnectNeeded --> Authorizing: calendar_reauthenticate
  KeychainLocked --> Active: retry keychain access
  Active --> Disconnected: calendar_sign_out
```

*Caption: Account status includes active/reconnect-needed plus keychain/store access error states; OAuth has pending/success/error/cancel outcomes.*

## 6. Data and network flow
Calendar account metadata and event details are cached in `calendar_accounts` and `calendar_events_cache`; token values are held in secure storage. Google read-only calendar scope and Microsoft Graph calendar view requests occur after consent. Join URLs and event metadata are sent only between the app and connected calendar provider; cached event summaries remain local.

## 7. Commands and events used
Commands: `calendar_get_providers_config`, `calendar_start_sign_in`, `calendar_cancel_sign_in`, `calendar_list_accounts`, `calendar_retry_keychain_access`, `calendar_sign_out`, `calendar_reauthenticate`, `calendar_fetch_events`, `calendar_clear_cached_events`, `calendar_sign_out_all`, `calendar_get_use_keychain`, `calendar_set_use_keychain`, `calendar_proactive_refresh`. Event: `calendar-sign-in-result`.
See the linked exhaustive inventory in [05-tauri-commands-and-events.md](../05-tauri-commands-and-events.md).

## 8. Error handling and fallbacks
OAuth uses PKCE state validation and a loopback callback. Token refresh errors can mark an account `reconnect_needed`; keychain/store failures have separate statuses/reasons. Sign-out removes tokens and cached data according to the native command flow.

## 9. Settings that affect it
Calendar preferences include visibility, default view, time format, week start, cancelled/all-day display, refresh interval, reminders, lead time, ask-before-join, record/join visibility, and keychain selection.

## 10. Tests that cover it
`frontend/tests/components/stage7-calendar-integration.test.tsx`, `calendar-multi-account-signout.test.tsx`, `settings-meetings-tab.test.tsx`; native tests in `calendar/google.rs`, `microsoft.rs`, `oauth.rs`, `token_store.rs`, `keychain.rs`.

## 11. Known limitations and Not verified items
Credentials are compile-time environment values; secret values were not inspected. Exact OAuth deployment configuration is Not verified. The encrypted file backend stores its key next to ciphertext; OS-specific keychain support was not runtime-tested.