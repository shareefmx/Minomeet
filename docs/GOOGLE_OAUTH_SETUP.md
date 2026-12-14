# Google Calendar OAuth Setup

Minomeet is a native desktop application. Its Google Calendar sign-in uses the system browser, an ephemeral loopback redirect, a random OAuth `state`, and PKCE (`S256`). It uses a matching Google **Desktop app** client ID and generated client secret. Google classifies Desktop apps as public clients: the generated secret cannot be kept confidential, so it is not a security boundary. PKCE and `state` remain mandatory protections.

## Google Cloud configuration

1. In the Google Cloud project used by Minomeet, enable the Google Calendar API and configure the OAuth consent screen and its approved scopes.
2. Create an OAuth client with application type **Desktop app**. Do not use a Web application client ID for the desktop build.
3. Set the matching `MINOMEET_GOOGLE_CLIENT_ID` and `MINOMEET_GOOGLE_CLIENT_SECRET` in `frontend/.env` or `frontend/src-tauri/.env` for local development, and as GitHub Actions repository secrets for release builds. Keep values out of source control and logs. Do not substitute a Web application client or its generated credential.
4. Rebuild the app after changing either value. Both Desktop client values are compiled into the native application because Google currently requires the generated secret in token and refresh requests for this client. User OAuth tokens remain stored locally by the app.

The local callback URI is `http://127.0.0.1:<ephemeral-port>` with no fixed path. Google returns the authorization code to the running app, which completes token exchange, validates Google user information, and saves credentials/account metadata before the browser callback displays success.

If Google reports `client_secret is missing`, verify that both environment values are present and belong to the same Google **Desktop app** client, then rebuild. The release preflight sends a dummy authorization code with the configured pair and accepts only Google's expected `invalid_grant` response. It never prints either value.

Google’s [OAuth 2.0 for Desktop Apps guide](https://developers.google.com/identity/protocols/oauth2/native-app) classifies installed apps as public clients, requires PKCE, and describes the generated client secret as optional in the token exchange. The token endpoint currently returns `client_secret is missing` for this configured Desktop client when omitted, so Minomeet sends its generated Desktop value while retaining PKCE. Anyone who can inspect the distributed app can extract that value; it must never be treated as a confidential credential.
