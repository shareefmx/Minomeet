# ADR-0004: Encrypted calendar token file with optional system keychain

- **Status:** Observed in source; original rationale Not verified.
- **Evidence:** Calendar token-store implementation under `frontend/src-tauri/src/calendar`; `calendar_tokens.enc`, adjacent key-file handling, AES-256-GCM code, and a selectable system-keychain path.

## Observed architecture

Calendar tokens may be stored as AES-256-GCM ciphertext in a local file. A separate `calendar.key` file is stored beside it. Unix permissions are set to 0600. A system keychain backend can be selected in settings.

## Consequences visible in code

- The file backend protects token contents at rest with encryption, but colocating the key and ciphertext limits protection if both files are copied.
- Keychain use depends on platform implementation and user preference.
- Runtime access controls and backup behavior were not exercised in this documentation pass.

## Rationale and trade-offs

The reason for retaining both storage backends and the intended threat model are Not verified.
