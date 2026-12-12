# Google Calendar OAuth Setup

Minomeet is a native desktop application. Its Google Calendar sign-in uses the system browser, an ephemeral loopback redirect, a random OAuth `state`, and PKCE (`S256`). The app exchanges the authorization code directly with Google using the public desktop client ID and does not send or contain a client secret.

## Google Cloud configuration

1. In the Google Cloud project used by Minomeet, enable the Google Calendar API and configure the OAuth consent screen and its approved scopes.
2. Create an OAuth client with application type **Desktop app**. Do not use a Web application client ID for the desktop build.
3. Set the returned client ID as `MINOMEET_GOOGLE_CLIENT_ID` in the local `frontend/src-tauri/.env` used for development and in the GitHub Actions secret of the same name used by release builds.
4. Do not create or add `MINOMEET_GOOGLE_CLIENT_SECRET`. A secret in a distributed desktop app cannot be kept confidential.
5. Rebuild the app after changing the Actions secret. The build script compiles the client ID into the native application.

The local callback URI is `http://127.0.0.1:<ephemeral-port>` with no fixed path. Google returns the authorization code to the running app, which completes token exchange, validates Google user information, and saves credentials/account metadata before the browser callback displays success.

If Google returns `client_secret is missing`, the configured client ID requires a confidential client secret. Replace it with a **Desktop app** client ID. Do not work around the error by embedding a web client secret in Minomeet.

Google’s [OAuth 2.0 for Desktop Apps guide](https://developers.google.com/identity/protocols/oauth2/native-app) documents public installed clients, PKCE, and the loopback redirect flow. Release workflows inject only the client ID; they must never inject a Google OAuth client secret.
