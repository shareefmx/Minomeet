// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, it, expect } from 'bun:test';
import { readFileSync, existsSync } from 'fs';
import { resolve } from 'path';

describe('STAGE 5: Multi-Account and Sign Out Verification Suite', () => {
  const desktopRoot = resolve(__dirname, '../../');
  const webRoot = [resolve(__dirname, '../../../../Minomeet-prototype/client'), resolve(__dirname, '../../../../minomeet/client')].find(p => existsSync(p)) || resolve(__dirname, '../../../../minomeet/client');
  const roots = existsSync(webRoot) ? [desktopRoot, webRoot] : [desktopRoot];

  it('STEP 1: CalendarSignOutModal handles single account confirmation', () => {
    for (const root of roots) {
      const modalPath = resolve(root, 'src/components/modals/CalendarSignOutModal.tsx');
      expect(existsSync(modalPath)).toBe(true);
      const content = readFileSync(modalPath, 'utf8');

      expect(content).toContain('Sign out of Calendar');
      expect(content).toContain('Sign out of');
      expect(content).toContain('Your meetings will no longer appear.');
      expect(content).toContain('Cancel');
      expect(content).toContain('Sign out');
      expect(content).toContain('singleAccount');
    }
  });

  it('STEP 2: CalendarSignOutModal handles two accounts with radio chooser and "Both accounts" option', () => {
    for (const root of roots) {
      const modalPath = resolve(root, 'src/components/modals/CalendarSignOutModal.tsx');
      const content = readFileSync(modalPath, 'utf8');

      expect(content).toContain('Which account do you want to sign out of?');
      expect(content).toContain('name="account-signout-choice"');
      expect(content).toContain('type="radio"');
      expect(content).toContain('Both accounts');
      expect(content).toContain('selectedTarget');
      expect(content).toContain('signOutCalendarAccount');
      expect(content).toContain('api.signOutAllCalendar()');
    }
  });

  it('STEP 3: ConnectCalendarModal displays switch account confirmation when provider already connected', () => {
    for (const root of roots) {
      const modalPath = resolve(root, 'src/components/modals/ConnectCalendarModal.tsx');
      const content = readFileSync(modalPath, 'utf8');

      expect(content).toContain('Switch {switchConfirmProvider === \'google\' ? \'Google\' : \'Microsoft Outlook\'} Account?');
      expect(content).toContain('Connecting a new');
      expect(content).toContain('account will replace this one.');
      expect(content).toContain('Switch Account');
      expect(content).toContain('handleConfirmSwitch');
      expect(content).toContain('switchConfirmProvider');
    }
  });

  it('STEP 4: MeetingsScreen has account chip menu with connected accounts and Sign Out action', () => {
    for (const root of roots) {
      const screenPath = resolve(root, 'src/components/screens/MeetingsScreen.tsx');
      const content = readFileSync(screenPath, 'utf8');

      expect(content).toContain('isAccountMenuOpen');
      expect(content).toContain('accountMenuRef');
      expect(content).toContain('Connected Calendars');
      expect(content).toContain('openModal(\'calendarSignOut\')');
      expect(content).toContain('Connect another account');
    }
  });

  it('STEP 5: MeetingContext implements optimistic sign out with rollback on failure', () => {
    for (const root of roots) {
      const contextPath = resolve(root, 'src/context/MeetingContext.tsx');
      const content = readFileSync(contextPath, 'utf8');

      expect(content).toContain('signOutCalendarAccount');
      expect(content).toContain('prevAccounts');
      expect(content).toContain('setCalendarAccounts(remaining)');
      expect(content).toContain('setCalendarAccounts(prevAccounts)');
      expect(content).toContain('Signed out of');
      if (root === desktopRoot) {
        expect(content).toContain("closeModal('connectCalendar')");
        expect(content).toContain("closeModal('calendarSignOut')");
        expect(content).toContain("setCurrentScreen('home')");
      } else {
        expect(content).toContain("openModal('connectCalendar')");
      }
    }

    const modalContent = readFileSync(resolve(desktopRoot, 'src/components/modals/CalendarSignOutModal.tsx'), 'utf8');
    expect(modalContent).toContain("setCurrentScreen('home')");
    expect(modalContent).not.toContain("openModal('connectCalendar')");

    const settingsTabContent = readFileSync(resolve(desktopRoot, 'src/components/screens/MeetingsSettingsTab.tsx'), 'utf8');
    expect(settingsTabContent).toContain("setCurrentScreen('home')");
  });
});
