// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, test, expect } from 'bun:test';
import { buildMailto, buildWebmailUrls } from '../../src/components/modals/FollowUpEmailModal';

describe('Mail Client Integration & mailto URI Builder Suite', () => {
  test('buildMailto generates valid mailto scheme with proper component encoding', () => {
    const url = buildMailto({
      to: 'team@minomeet.ai',
      cc: 'lead@minomeet.ai',
      subject: 'Sprint 45 Meeting Minutes & MOM',
      body: 'Hello Team,\n\nHere are the key takeaways:\n1. Metal GPU optimization verified.\n2. Templates normalized.'
    });

    expect(url.startsWith('mailto:team%40minomeet.ai?')).toBe(true);
    expect(url).toContain('cc=lead%40minomeet.ai');
    expect(url).toContain('subject=Sprint%2045%20Meeting%20Minutes%20%26%20MOM');
    // CRLF encoding check: %0D%0A
    expect(url).toContain('%0D%0A');
  });

  test('buildMailto handles empty recipient and cc gracefully', () => {
    const url = buildMailto({
      subject: 'Quick Note',
      body: 'Body text'
    });

    expect(url.startsWith('mailto:?')).toBe(true);
    expect(url).toContain('subject=Quick%20Note');
    expect(url).toContain('body=Body%20text');
    expect(url).not.toContain('cc=');
  });

  test('buildMailto limits long bodies to guard against OS URI overflows and appends clipboard note', () => {
    const veryLongBody = 'A'.repeat(3000);
    const url = buildMailto({
      subject: 'Long Meeting Summary',
      body: veryLongBody
    });

    const decoded = decodeURIComponent(url);
    expect(decoded.length).toBeLessThan(2500);
    expect(decoded).toContain('[Full email text copied to clipboard]');
  });

  test('buildWebmailUrls creates valid Gmail and Outlook compose endpoints', () => {
    const urls = buildWebmailUrls('Weekly Review', 'All tasks completed successfully.');

    expect(urls.gmail).toContain('https://mail.google.com/mail/?view=cm');
    expect(urls.gmail).toContain('fs=1');
    expect(urls.gmail).toContain('su=Weekly%20Review');

    expect(urls.outlook).toContain('https://outlook.live.com/mail/0/deeplink/compose');
    expect(urls.outlook).toContain('subject=Weekly%20Review');
  });
});
