# Google Calendar OAuth Setup

Minomeet is a native desktop application. Its Google Calendar sign-in uses the system browser, an ephemeral loopback redirect, a random OAuth `state`, and PKCE (`S256`). The app uses the Google **Desktop app** client ID and its matching client secret in the token and refresh requests. A desktop client cannot keep that secret confidential, so PKCE and state remain the security controls.

## Google Cloud configuration

1. In the Google Cloud project used by Minomeet, enable the Google Calendar API and configure the OAuth consent screen and its approved scopes.
2. Create an OAuth client with application type **Desktop app**. Do not use a Web application client ID for the desktop build.
3. Configure the matching client ID and client secret as `MINOMEET_GOOGLE_CLIENT_ID` and `MINOMEET_GOOGLE_CLIENT_SECRET` in the local `frontend/src-tauri/.env` for development.
4. Add both values as GitHub Actions repository secrets with the same names for release builds. Do not commit either value. The Desktop app client secret is not a confidential credential once distributed; PKCE is still required.
5. Rebuild the app after changing either Actions secret. The build compiles both values into the native application.

The local callback URI is `http://127.0.0.1:<ephemeral-port>` with no fixed path. Google returns the authorization code to the running app, which completes token exchange, validates Google user information, and saves credentials/account metadata before the browser callback displays success.

If Google returns `client_secret is missing`, configure the matching `MINOMEET_GOOGLE_CLIENT_SECRET` for the Desktop app client and rebuild. Keep the client ID and secret from the same **Desktop app** credential; do not use a Web application client. Google documents that installed desktop clients cannot keep secrets confidential, and Minomeet relies on PKCE rather than treating this value as proof of a trusted client.

Google’s [OAuth 2.0 for Desktop Apps guide](https://developers.google.com/identity/protocols/oauth2/native-app) documents public installed clients, PKCE, and the loopback redirect flow. Release workflows read the matching Desktop client pair from Actions secrets and compile it into the app; the client secret is not confidential after distribution and must never be confused with a confidential Web application secret.
