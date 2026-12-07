# Minomeet Privacy Policy

**Last updated: December 3, 2026**

This policy explains how the Minomeet desktop app and website handle information. The public policy page is [minomeet.in/privacy](https://minomeet.in/privacy/).

## Google Calendar

Connecting Google Calendar is optional. Minomeet requests these OAuth scopes:

- `https://www.googleapis.com/auth/calendar.readonly`
- `openid`
- `https://www.googleapis.com/auth/userinfo.email`
- `https://www.googleapis.com/auth/userinfo.profile`

The Calendar scope allows read-only access to events on calendars available to the signed-in account. Minomeet's integration currently requests events only from the account's `primary` calendar and only for the date range being viewed. It does not list other calendars or create, edit, or delete calendar events.

Minomeet receives the Google account identifier, email address, and display name to identify the connected account. Event responses may contain event identifiers, titles, descriptions, start/end times, all-day status, location, organizer, attendees, conference details, and event links. The app uses event details to display calendar entries and meeting links. It may inspect descriptions and location text in memory to find a join link and reads attendee entries to calculate a count.

The local event cache stores event identifiers, titles, start/end times, all-day status, location, organizer name or email, attendee count, status, meeting link/provider, and the Google event link. It does not store descriptions or individual attendee email addresses in this cache. Account identifier, email, and display name are stored while the account is connected.

Google sign-in and Calendar API requests use HTTPS. The OAuth flow uses PKCE and a random state value, with a loopback callback on the device. Access and refresh tokens are held in app memory while needed and encrypted locally using AES-256-GCM by default. The key is in a separate file in the same app-data folder; on Unix systems, the key and encrypted token files are set to user-only mode `0600`. A system keychain can be enabled in Settings > Meetings; support depends on platform and build.

Account details and cached event rows are stored in the local SQLite database and are not separately encrypted by Minomeet. Use a secure operating-system account and full-disk encryption to protect local data. The app sends OAuth, account-profile, and Calendar API requests to Google over HTTPS so Google can provide the services you requested. Minomeet does not upload Google Calendar data to a Minomeet-operated server or disclose it to third parties for unrelated purposes. It is not sold, sent to data brokers or information resellers, or used for targeted, personalized, retargeted, or interest-based advertising; user profiling; creditworthiness or lending decisions; or developing, improving, or training generalized AI or machine-learning models. Calendar data is not sent to optional cloud AI providers that you may configure for meeting transcripts or other meeting content. People do not review Google Calendar data as part of ordinary operation. Other disclosures are limited to what is required by law or needed to protect security.

**Minomeet's use of information received from Google Workspace APIs will comply with the [Google API Services User Data Policy](https://developers.google.com/workspace/workspace-api-user-data-developer-policy), including the Limited Use requirements.**

### Retention and deletion

Calendar events remain in the local cache until the cache is cleared, the account is disconnected, or the corresponding date range is refreshed. A refresh replaces cached events for that range. Account identity and tokens remain on the device while the account is connected.

In Settings > Meetings, choose **Clear cached meetings** to remove cached events, **Sign out** to remove a connected account and its cache, or **Sign Out & Clear All** to remove all local calendar accounts, tokens, and cached events. Minomeet attempts to revoke Google access during sign-out. You can also revoke it in [Google Account permissions](https://myaccount.google.com/permissions).

## Meeting content and optional services

Imported audio and video, transcripts, Minutes of Meeting, Ask Your Meetings content, and exports are stored locally by default. Parakeet and Whisper can transcribe on the device. If you configure and use a cloud transcription or AI provider, the audio, transcript, or selected meeting context required for that feature may be sent to that provider. Its own privacy policy and terms apply. Google Calendar data is separate from this optional processing.

If you configure an action-item webhook and choose to send information to it, selected action-item data goes to the URL you configured. The app also contacts third-party services for calendar sign-in/sync, model downloads, update checks, or integrations you choose to use.

## Website

The Minomeet website does not use cookies, analytics, or tracking scripts, and it has no account or contact form. To show current download availability and release information, the browser requests public release data from GitHub. The website may save a theme preference and a cache of public GitHub release data in browser storage. GitHub receives release-data requests and installer visits under its own privacy policy. If you email Minomeet, your email provider processes your message.

## Policy updates

We update the date above when this policy changes. If Minomeet materially changes how it handles Google user data, we will update this policy and the in-app disclosure shown before connecting Google Calendar before the changed handling begins, and describe the change in the Minomeet changelog. If a change requires a new user choice, that processing will wait until you make that choice.

## Contact

For privacy questions or a data deletion request, email [info@minomeet.in](mailto:info@minomeet.in). Minomeet's source code is available at [github.com/shareefmx/Minomeet](https://github.com/shareefmx/Minomeet).
