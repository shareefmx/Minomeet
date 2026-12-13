// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, test, expect, beforeEach } from 'bun:test';
import fs from 'fs';
import path from 'path';

describe('STAGE 1: Sidebar Meetings Entry & Connect Calendar Modal Verification Suite', () => {
  const desktopRoot = path.resolve(__dirname, '../../');
  const webRoot = [path.resolve(__dirname, '../../../../Minomeet-prototype/client'), path.resolve(__dirname, '../../../../minomeet/client')].find(p => fs.existsSync(p)) || path.resolve(__dirname, '../../../../minomeet/client');
  const hasWeb = fs.existsSync(webRoot);
  const readPair = (rel: string) => {
    const res = [fs.readFileSync(path.join(desktopRoot, rel), 'utf-8')];
    if (hasWeb) res.push(fs.readFileSync(path.join(webRoot, rel), 'utf-8'));
    return res;
  };

  test('STEP 1: Sidebar nav item "Meetings" is placed directly BELOW "Home"', () => {
    for (const code of readPair('src/components/layout/Sidebar.tsx')) {
      // Must contain Home button
      expect(code).toContain('title="Home Dashboard"');
      // Must contain Meetings button
      expect(code).toContain('title="Meetings"');
      expect(code).toContain('aria-label="Meetings"');

      // Index of Home must be strictly before Meetings
      const homeIdx = code.indexOf('title="Home Dashboard"');
      const meetingsIdx = code.indexOf('title="Meetings"');
      const askAiIdx = code.indexOf('title="Ask Your Meetings AI"');

      expect(homeIdx).toBeGreaterThan(-1);
      expect(meetingsIdx).toBeGreaterThan(homeIdx);
      expect(askAiIdx).toBeGreaterThan(meetingsIdx);
    }
  });

  test('STEP 2: Sidebar nav item supports responsive expanded and collapsed rail modes', () => {
    for (const code of readPair('src/components/layout/Sidebar.tsx')) {
      // Collapsed rail mode uses justify-center, expanded uses lg:justify-start
      expect(code).toContain('justify-center lg:justify-start');
      // Meetings label is hidden on rail, inline on expanded
      expect(code).toContain('hidden lg:inline');
      // Contains Calendar icon
      expect(code).toContain('<Calendar');
      // Contains 'New' badge pill
      expect(code).toContain('New');
      expect(code).toContain('hasSeenMeetingsNav');
    }
  });

  test('STEP 3: Click behavior checks connection status before routing or opening modal', () => {
    for (const code of readPair('src/components/layout/Sidebar.tsx')) {
      expect(code).toContain('calendarAccounts.length > 0');
      expect(code).toContain("setCurrentScreen('meetings')");
      expect(code).toContain("openModal('connectCalendar')");
      expect(code).toContain('markMeetingsNavSeen()');
    }
  });

  test('STEP 4: ConnectCalendarModal has required privacy statement and SVG marks', () => {
    for (const code of readPair('src/components/modals/ConnectCalendarModal.tsx')) {
      // Max width sm & rounded-2xl
      expect(code).toContain('max-w-sm');
      expect(code).toContain('rounded-2xl');

      // Title
      expect(code).toContain('Connect your calendar');

      // Google and Microsoft buttons
      expect(code).toContain('Continue with Google');
      expect(code).toContain('Continue with Microsoft Outlook');

      // Inline SVG marks (no external images)
      expect(code).toContain('<svg');
      expect(code).toContain('#4285F4'); // Google blue
      expect(code).toContain('#f25022'); // Microsoft orange
    }

    const desktopModal = fs.readFileSync(path.join(desktopRoot, 'src/components/modals/ConnectCalendarModal.tsx'), 'utf8');
    expect(desktopModal).toContain('Read-only access shows your primary calendar&apos;s events and meeting links.');
    expect(desktopModal).toContain('Data stays on your device and isn&apos;t sent to Minomeet or cloud AI.');
  });

  test('STEP 5: ConnectCalendarModal verifies browser authorization, supports cancel, and 3-minute timeout', () => {
    const desktopModal = fs.readFileSync(path.join(desktopRoot, 'src/components/modals/ConnectCalendarModal.tsx'), 'utf8');
    const desktopContext = fs.readFileSync(path.join(desktopRoot, 'src/context/MeetingContext.tsx'), 'utf8');
    expect(desktopModal).toContain('Continue in your system browser. Minomeet will verify the response before confirming sign-in.');
    expect(desktopModal).toContain('cancelCalendarSignIn');
    expect(desktopModal).toContain('isAuthorizing');
    expect(desktopModal).toContain('isCompleting');
    // 3-minute (180,000 ms) timeout with clear error.
    expect(desktopContext).toContain('180000');
    expect(desktopContext).toContain('Sign-in timed out after 3 minutes. Please try again.');
  });

  test('STEP 6: ConnectCalendarModal inline error handling and Retry button', () => {
    for (const code of readPair('src/components/modals/ConnectCalendarModal.tsx')) {
      expect(code).toContain('hasError');
      expect(code).toContain('Sign-in Error:');
      expect(code).toContain('Retry');
      expect(code).toContain('startCalendarSignIn(currentProvider)');
    }
  });

  test('STEP 7: App shell mounts MeetingsScreen and ConnectCalendarModal', () => {
    for (const code of readPair('src/App.tsx')) {
      expect(code).toContain("currentScreen === 'meetings' && <MeetingsScreen");
      expect(code).toContain('<ConnectCalendarModal');
    }
  });
});
