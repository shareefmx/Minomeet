# Minomeet — Calendar Integration & OAuth Setup Guide

This guide provides step-by-step instructions to register your OAuth 2.0 applications with **Google Cloud Console** and **Microsoft Entra ID (Azure Portal)** so you can connect Google Calendar and Microsoft Outlook calendars to Minomeet.

---

## Architecture Overview & Security Model

- **Protocol:** OAuth 2.0 with Authorization Code Flow + PKCE (Proof Key for Code Exchange, RFC 7636).
- **Redirection:** Local loopback HTTP listener (`http://127.0.0.1:<random-port>/callback`).
- **Token Security:** 
  - Refresh tokens and access token expiry timestamps are stored **strictly in the OS Keychain** (macOS Keychain, Windows Credential Manager, Linux Secret Service).
  - SQLite tables store only account metadata (display name, email, color, sync timestamps, status) and cached event data. **No tokens or secrets are ever stored in SQLite, localStorage, or application settings files.**
- **Network Boundaries:** Minomeet makes zero calendar network calls until you explicitly connect an account. If an account provider is not configured, Minomeet displays an inline "Not configured" state and keeps other providers working.

---

## Part 1: Google Calendar Setup (Google Cloud Console)

### 1. Create or Select a Project
1. Navigate to the [Google Cloud Console](https://console.cloud.google.com/).
2. Click the project dropdown in the top navigation bar and click **New Project**.
3. Name your project (e.g., `Minomeet Desktop`) and click **Create**.

### 2. Enable Google Calendar API
1. In the left navigation menu, go to **APIs & Services > Library**.
2. Search for `Google Calendar API`.
3. Click on **Google Calendar API** and click **Enable**.

### 3. Configure OAuth Consent Screen
1. Go to **APIs & Services > OAuth consent screen**.
2. Select User Type:
   - **External** (standard for personal Gmail and any Google Workspace account).
   - Click **Create**.
3. **App Information**:
   - **App name:** `Minomeet`
   - **User support email:** Select your email address.
   - **Developer contact information:** Enter your email address.
   - Click **Save and Continue**.
4. **Scopes**:
   - Click **Add or Remove Scopes**.
   - Filter or manually add the following scopes:
     - `openid`
     - `https://www.googleapis.com/auth/userinfo.email`
     - `https://www.googleapis.com/auth/userinfo.profile`
     - `https://www.googleapis.com/auth/calendar.readonly`
   - Click **Update**, then **Save and Continue**.
5. **Test Users (Crucial while in Testing mode)**:
   - While the app is in **Testing** status:
     - > [!IMPORTANT]
     - > **7-Day Refresh Token Expiry:** Google enforces a 7-day maximum lifespan on refresh tokens for OAuth apps in "Testing" status with external user types. You will be prompted to re-authenticate weekly unless the app is published.
     - > **Restricted Sign-in:** Only email addresses added to the **Test users** list can successfully authenticate.
   - Click **Add Users** and add your Google email address(es).
   - Click **Save and Continue**.

### 4. Publishing to Production (Avoiding 7-Day Token Expiry)
- To keep your refresh tokens persistent beyond 7 days without weekly re-logins, click **Publish App** on the OAuth consent screen.
- **Sensitive Scope Notice (`calendar.readonly`):**
  - Google classifies `calendar.readonly` as a **sensitive scope**.
  - When publishing for personal or internal team use (fewer than 100 users): Google allows you to publish without completing full third-party CASA security verification. When signing in, your browser will display an "unverified app" screen with an **Advanced > Proceed to Minomeet (unsafe)** link. Click **Proceed** once, and your refresh token will remain valid indefinitely until revoked.

### 5. Create Desktop OAuth Client Credentials
1. Go to **APIs & Services > Credentials**.
2. Click **+ Create Credentials > OAuth client ID**.
3. In **Application type**, select **Desktop app**.
4. Enter a name (e.g., `Minomeet Desktop Client`).
5. Click **Create**.
6. A dialog will show your **Client ID** and **Client Secret**.
   - Note: In desktop native applications, client secrets cannot be kept confidential in the binary, but Google's OAuth endpoints expect the parameter if issued. Store both values safely in your environment variables.

---

## Part 2: Microsoft Outlook Setup (Microsoft Entra ID / Azure Portal)

### 1. Register a New Application
1. Navigate to the [Microsoft Azure Portal - App Registrations](https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade).
2. Sign in with your personal Microsoft account or work/school account.
3. Click **+ New registration**.
4. Configure registration settings:
   - **Name:** `Minomeet`
   - **Supported account types:** Select **Accounts in any organizational directory (Any Microsoft Entra ID tenant - Multitenant) and personal Microsoft accounts (e.g. Skype, Xbox)**. This corresponds to the `common` authority.
   - **Redirect URI (optional at this step):**
     - Platform: **Public client/native (mobile & desktop)**
     - Redirect URI: `http://localhost` (Microsoft supports arbitrary dynamic loopback ports on `localhost` for native public clients).
5. Click **Register**.

### 2. Configure Desktop Platform & Redirect URIs
1. In your app registration's left sidebar, click **Authentication**.
2. Under **Platform configurations**, ensure **Mobile and desktop applications** is present:
   - Ensure `http://localhost` is checked.
3. Under **Advanced settings > Allow public client flows**:
   - Set **Enable the following mobile and desktop flows** to **Yes**.
4. Click **Save**.

### 3. Configure API Permissions
1. In the left sidebar, click **API permissions**.
2. Click **+ Add a permission > Microsoft Graph > Delegated permissions**.
3. Select and add the following permissions:
   - `openid`
   - `profile`
   - `email`
   - `offline_access` (enables persistent refresh tokens)
   - `User.Read` (reads basic profile for name and avatar)
   - `Calendars.Read` (read-only calendar events access)
4. Click **Add permissions**.
   - > [!NOTE]
   - > **Work / School Tenants:** Some enterprise Entra ID tenants require an IT administrator to grant tenant-wide consent for `Calendars.Read`. Personal Microsoft accounts (`@outlook.com`, `@hotmail.com`) do not require admin consent.

### 4. Obtain Client ID
1. In the left sidebar, click **Overview**.
2. Copy the **Application (client) ID** (a GUID format string like `12345678-abcd-1234-ef01-123456789abc`).
3. Microsoft desktop/native public clients use PKCE and do not require a client secret.

---

## Part 3: Environment Configuration in Minomeet

Minomeet reads client credentials from environment variables or a local `.env` configuration file located in the project root or user config directory.

### Environment Variable Keys

| Variable | Provider | Required | Description |
| :--- | :--- | :--- | :--- |
| `MINOMEET_GOOGLE_CLIENT_ID` | Google | Yes (for Google) | The OAuth 2.0 Client ID ending in `.apps.googleusercontent.com` |
| `MINOMEET_GOOGLE_CLIENT_SECRET` | Google | Yes (for Google) | The client secret issued by Google Cloud Console |
| `MINOMEET_MICROSOFT_CLIENT_ID` | Microsoft | Yes (for Microsoft) | The Application (client) GUID from Azure Portal |

### Setting Up `.env`

Create or update `.env` in the repository root (and check `.env.example`):

```bash
# Minomeet Calendar Integration Configuration

# Google OAuth 2.0 Client Credentials (Desktop App)
MINOMEET_GOOGLE_CLIENT_ID="your-google-client-id.apps.googleusercontent.com"
MINOMEET_GOOGLE_CLIENT_SECRET="your-google-client-secret"

# Microsoft Entra ID (Azure) Application Client ID
MINOMEET_MICROSOFT_CLIENT_ID="your-microsoft-app-guid"
```

> [!CAUTION]
> Never commit `.env` or any production secrets to GitHub. `.env` is included in `.gitignore`.

---

## Part 4: Graceful Degradation & Troubleshooting

1. **"Google sign-in is not configured":**
   - If `MINOMEET_GOOGLE_CLIENT_ID` is empty or missing, Minomeet displays an inline notice informing the user that Google sign-in is not configured, while allowing Microsoft Outlook sign-in to function normally.
2. **"Microsoft sign-in is not configured":**
   - If `MINOMEET_MICROSOFT_CLIENT_ID` is missing, Microsoft sign-in displays an inline message while Google sign-in remains active.
3. **Loopback Port Binding:**
   - Minomeet binds to `127.0.0.1` on a random ephemeral free port (e.g. `127.0.0.1:49152/callback`) and verifies the cryptographically random `state` parameter and PKCE verifier before token exchange.
   - The loopback listener automatically times out after 3 minutes if the user abandons the browser window.
4. **Account Revocation:**
   - You can sign out inside Minomeet (which deletes tokens from the OS Keychain and removes local cached data) or revoke permissions directly in your Google Security settings or Microsoft Account privacy portal.
