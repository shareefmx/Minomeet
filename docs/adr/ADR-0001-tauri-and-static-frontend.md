# ADR-0001: Tauri shell with a static Next.js frontend

- **Status:** Observed in source; original rationale Not verified.
- **Evidence:** `frontend/src-tauri/tauri.conf.json` points `frontendDist` to `../out`; `frontend/package.json` defines Next.js and Tauri scripts; `frontend/src-tauri/src/lib.rs` builds the Rust application and registers IPC commands.

## Observed architecture

The desktop app uses a Tauri v2 webview to load the frontend's static Next.js output. The React UI calls Rust through Tauri `invoke` and event APIs. FFmpeg and `llama-helper` are declared as sidecars.

## Consequences visible in code

- Desktop UI and native services are packaged as one application boundary with explicit IPC.
- Frontend routes must work with static output; this checkout has no Next API route implementation.
- Native functionality depends on the registered command surface and target-specific sidecars.

## Rationale and trade-offs

Why Tauri was selected over Electron, and the historical trade-off analysis, are Not verified from the checked-in source.
