# Google Calendar OAuth Setup

Minomeet is a native desktop application. Its Google Calendar sign-in uses the system browser, an ephemeral loopback redirect, a random OAuth `state`, and PKCE (`S256`). It uses a Google **Desktop app** client ID and includes the matching generated Desktop client secret in token and refresh requests when configured. Google classifies installed apps as public clients: the generated value cannot be kept confidential, so PKCE and state remain mandatory protections.

## Google Cloud configuration

1. In the Google Cloud project used by Minomeet, enable the Google Calendar API and configure the OAuth consent screen and its approved scopes.
2. Create an OAuth client with application type **Desktop app**. Do not use a Web application client ID for the desktop build.
3. Configure `MINOMEET_GOOGLE_CLIENT_ID` and its matching `MINOMEET_GOOGLE_CLIENT_SECRET` in `frontend/src-tauri/.env` for local development and as GitHub Actions repository secrets for release builds. The generated Desktop secret is not confidential, but keep it out of source control. Never use a Web application's client secret in the desktop app.
4. Rebuild the app after changing either value. Both are compiled into the native application; user OAuth tokens remain stored locally by the app.

The local callback URI is `http://127.0.0.1:<ephemeral-port>` with no fixed path. Google returns the authorization code to the running app, which completes token exchange, validates Google user information, and saves credentials/account metadata before the browser callback displays success.

If Google reports `client_secret is missing`, verify that the client ID is a **Desktop app** client and that the matching Desktop client's generated secret is set in `MINOMEET_GOOGLE_CLIENT_SECRET`. A Web application client is not supported by Minomeet's native loopback flow. Google documents this secret as optional for installed-app token exchanges, but Minomeet sends it when configured to support clients that require it.

Google’s [OAuth 2.0 for Desktop Apps guide](https://developers.google.com/identity/protocols/oauth2/native-app) documents public installed clients, generated client credentials, optional token-exchange secrets, PKCE, and loopback redirects. Release workflows read the Desktop client credentials from Actions secrets and compile them into the app without printing them in build logs.
