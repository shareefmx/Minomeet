# Google Calendar OAuth Setup

Minomeet is a native desktop application. Its Google Calendar sign-in uses the system browser, an ephemeral loopback redirect, a random OAuth `state`, and PKCE (`S256`). It uses a Google **Desktop app** client ID only. The desktop build never embeds or sends a client secret.

## Google Cloud configuration

1. In the Google Cloud project used by Minomeet, enable the Google Calendar API and configure the OAuth consent screen and its approved scopes.
2. Create an OAuth client with application type **Desktop app**. Do not use a Web application client ID for the desktop build.
3. Set `MINOMEET_GOOGLE_CLIENT_ID` in `frontend/src-tauri/.env` for local development and as a GitHub Actions repository secret for release builds. Do not configure a client secret.
4. Rebuild the app after changing the client ID. The public client ID is compiled into the native application; user OAuth tokens remain stored locally by the app.

The local callback URI is `http://127.0.0.1:<ephemeral-port>` with no fixed path. Google returns the authorization code to the running app, which completes token exchange, validates Google user information, and saves credentials/account metadata before the browser callback displays success.

If Google reports `client_secret is missing`, the configured ID is behaving as a confidential OAuth client. Create or select a Google **Desktop app** OAuth client and replace `MINOMEET_GOOGLE_CLIENT_ID`; do not work around the error by embedding a Web application's secret. Release preflight sends a dummy authorization code without a secret and accepts only the expected `invalid_grant` response from a public Desktop client.

Google’s [OAuth 2.0 for Desktop Apps guide](https://developers.google.com/identity/protocols/oauth2/native-app) describes installed apps as public clients, requires PKCE, and lists `client_secret` as optional for token exchange. Release workflows read only the Desktop client ID from Actions secrets and never print it in build logs.
