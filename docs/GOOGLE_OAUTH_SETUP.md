# Google Calendar OAuth Setup

Minomeet is a native desktop application. Its Google Calendar sign-in uses the system browser, an ephemeral loopback redirect, a random OAuth `state`, and PKCE (`S256`). The app uses a Google **Desktop app** client ID and does not send a client secret. Google marks the token-exchange secret optional for installed clients, which cannot keep it confidential; PKCE and state are the security controls.

## Google Cloud configuration

1. In the Google Cloud project used by Minomeet, enable the Google Calendar API and configure the OAuth consent screen and its approved scopes.
2. Create an OAuth client with application type **Desktop app**. Do not use a Web application client ID for the desktop build.
3. Configure `MINOMEET_GOOGLE_CLIENT_ID` in `frontend/src-tauri/.env` for local development and as a GitHub Actions repository secret for release builds. Do not configure or commit a client secret.
4. Rebuild the app after changing the client ID. The ID is compiled into the native application; user OAuth tokens remain stored locally by the app.

The local callback URI is `http://127.0.0.1:<ephemeral-port>` with no fixed path. Google returns the authorization code to the running app, which completes token exchange, validates Google user information, and saves credentials/account metadata before the browser callback displays success.

If Google reports that a client secret is required, check that `MINOMEET_GOOGLE_CLIENT_ID` belongs to a **Desktop app** client. A Web application client is not supported by Minomeet's native loopback flow. Google documents `client_secret` as optional for installed-app token exchanges; Minomeet relies on PKCE and state.

Google’s [OAuth 2.0 for Desktop Apps guide](https://developers.google.com/identity/protocols/oauth2/native-app) documents public installed clients, optional token-exchange secrets, PKCE, and the loopback redirect flow. Release workflows read the Desktop client ID from Actions secrets and compile it into the app.
