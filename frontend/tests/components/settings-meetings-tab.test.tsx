// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, it, expect } from 'bun:test';
import { readFileSync, existsSync } from 'fs';
import { resolve } from 'path';

describe('STAGE 6: Settings > Meetings Tab Verification Suite', () => {
  const desktopRoot = resolve(__dirname, '../../');
  const webRoot = [resolve(__dirname, '../../../../Minomeet-prototype/client'), resolve(__dirname, '../../../../minomeet/client')].find(p => existsSync(p)) || resolve(__dirname, '../../../../minomeet/client');
  const roots = existsSync(webRoot) ? [desktopRoot, webRoot] : [desktopRoot];

  it('STEP 1: SettingsScreen has "Meetings" tab placed after "Templates" and before "General"', () => {
    for (const root of roots) {
      const settingsScreenPath = resolve(root, 'src/components/screens/SettingsScreen.tsx');
      const content = readFileSync(settingsScreenPath, 'utf8');

      expect(content).toContain("id: 'meetings'");
      expect(content).toContain("label: 'Meetings'");
      expect(content).toContain("icon: Calendar");

      const templatesIdx = content.indexOf("id: 'templates'");
      const meetingsIdx = content.indexOf("id: 'meetings'");
      const generalIdx = content.indexOf("id: 'general'");

      expect(templatesIdx).toBeGreaterThan(-1);
      expect(meetingsIdx).toBeGreaterThan(templatesIdx);
      expect(generalIdx).toBeGreaterThan(meetingsIdx);

      // Tab content rendered
      expect(content).toContain("settingsTab === 'meetings'");
      expect(content).toContain("<MeetingsSettingsTab");
    }
  });

  it('STEP 2: Card 1 - Connected Accounts shows Google and Microsoft rows with privacy reassurance', () => {
    for (const root of roots) {
      const tabPath = resolve(root, 'src/components/screens/MeetingsSettingsTab.tsx');
      expect(existsSync(tabPath)).toBe(true);
      const content = readFileSync(tabPath, 'utf8');

      expect(content).toContain('title="Connected Accounts"');
      expect(content).toContain('Google Calendar');
      expect(content).toContain('Microsoft Outlook');
      expect(content).toContain('reconnect_needed');
      expect(content).toContain('Connected');
      expect(content).toContain('Not connected');
      expect(content).toContain('Not configured');
      expect(content).toContain('docs/MEETINGS_SETUP.md');
      expect(content).toContain('Minomeet reads your calendar events only. Nothing is written to your calendar. Tokens stay on this device.');
    }
  });

  it('STEP 3: Card 2 - Calendar Preferences has all required settings controls', () => {
    for (const root of roots) {
      const tabPath = resolve(root, 'src/components/screens/MeetingsSettingsTab.tsx');
      const content = readFileSync(tabPath, 'utf8');

      expect(content).toContain('title="Calendar Preferences"');
      expect(content).toContain('Meetings Feature');
      expect(content).toContain('Default View');
      expect(content).toContain('Time Format');
      expect(content).toContain('Week Starts On');
      expect(content).toContain('Show Cancelled Meetings');
      expect(content).toContain('Show All-Day Events');
      expect(content).toContain('Auto-Refresh Interval');

      // Check values and pills
      expect(content).toContain("'today'");
      expect(content).toContain("'tomorrow'");
      expect(content).toContain("'last_viewed'");
      expect(content).toContain("'12h'");
      expect(content).toContain("'24h'");
      expect(content).toContain("'system'");
      expect(content).toContain("'monday'");
      expect(content).toContain("'sunday'");
      expect(content).toContain("'off'");
      expect(content).toContain("'5m'");
      expect(content).toContain("'15m'");
    }
  });

  it('STEP 4: Card 3 - Reminders renders toggle, lead time pills, and notification gating note', () => {
    for (const root of roots) {
      const tabPath = resolve(root, 'src/components/screens/MeetingsSettingsTab.tsx');
      const content = readFileSync(tabPath, 'utf8');

      expect(content).toContain('title="Reminders"');
      expect(content).toContain('Remind me before meetings');
      expect(content).toContain('Reminder Lead Time');
      expect(content).toContain("'1'");
      expect(content).toContain("'5'");
      expect(content).toContain("'10'");
      expect(content).toContain("'15'");
      expect(content).toContain('Reminders appear only while Minomeet is open and Notifications are ON.');
      expect(content).toContain('Desktop notifications are currently disabled in General settings.');
    }
  });

  it('STEP 5: Card 4 - Join Behaviour renders ask before join and Record & Join toggles', () => {
    for (const root of roots) {
      const tabPath = resolve(root, 'src/components/screens/MeetingsSettingsTab.tsx');
      const content = readFileSync(tabPath, 'utf8');

      expect(content).toContain('title="Join Behaviour"');
      expect(content).toContain('Ask before opening the meeting link in the browser');
      expect(content).toContain('Show Record & Join button');
      expect(content).toContain('askBeforeJoin');
      expect(content).toContain('showRecordAndJoin');
    }
  });

  it('STEP 6: Card 5 - Privacy & Data displays read-only scopes, cache clearing, and revocation links', () => {
    for (const root of roots) {
      const tabPath = resolve(root, 'src/components/screens/MeetingsSettingsTab.tsx');
      const content = readFileSync(tabPath, 'utf8');

      expect(content).toContain('title="Privacy & Data"');
      expect(content).toContain('https://www.googleapis.com/auth/calendar.readonly');
      expect(content).toContain('Calendars.Read');
      expect(content).toContain('Clear cached meetings');
      expect(content).toContain('api.clearCalendarCache()');
      expect(content).toContain('Sign out of all accounts and delete all calendar data');
      expect(content).toContain('api.signOutAllCalendar()');
      expect(content).toContain('Google Account Security');
      expect(content).toContain('Microsoft Account Privacy');
      if (root === desktopRoot) {
        expect(content).toContain('Google identity: openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile');
      }
    }
  });

  it('shows a concise Google Calendar disclosure before the consent action and links to full details', () => {
    const modalPath = resolve(desktopRoot, 'src/components/modals/ConnectCalendarModal.tsx');
    const content = readFileSync(modalPath, 'utf8');

    expect(content).toContain('text-[10.5px]');
    expect(content).toContain('Read-only access shows your primary calendar&apos;s events and meeting links.');
    expect(content).toContain('Data stays on your device and isn&apos;t sent to Minomeet or cloud AI.');
    expect(content).toContain('Disconnect in Settings &gt; Meetings; see our');
    expect(content).toContain('Privacy Policy');
    expect(content).toContain('https://minomeet.in/privacy/');
    expect(content).not.toContain('attendee entries (to calculate a count)');
  });
});
