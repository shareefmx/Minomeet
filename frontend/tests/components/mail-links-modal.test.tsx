// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, it, expect } from 'bun:test';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import {
  buildGmailUrl,
  buildOutlookWorkUrl,
  buildOutlookPersonalUrl,
  buildMailto,
  isAllowedWebmailUrl,
  isUrlTruncated,
  truncateBodyForWebmail,
  WEBMAIL_MAX_URL_LENGTH,
  MAILTO_MAX_BODY_LENGTH
} from '../../src/utils/mailLinks';

describe('Follow-Up Email Modal & Mail Links Suite', () => {
  const desktopRoot = resolve(__dirname, '../../');

  it('STAGE 1: buildGmailUrl formats correct URL with view=cm, fs=1, tf=1, su, and omits empty params', () => {
    const url = buildGmailUrl({
      to: 'client@example.com',
      cc: 'manager@example.com',
      subject: 'Executive Summary: Sprint 12',
      body: 'Hi Team,\nHere is the meeting recap.\nRegards'
    });

    expect(url.startsWith('https://mail.google.com/mail/?view=cm&fs=1&tf=1')).toBe(true);
    expect(url).toContain('to=client%40example.com');
    expect(url).toContain('cc=manager%40example.com');
    expect(url).toContain('su=Executive%20Summary%3A%20Sprint%2012');
    expect(url).toContain('body=Hi%20Team%2C%0AHere%20is%20the%20meeting%20recap.%0ARegards');

    // Omit empty parameters
    const urlNoRecipients = buildGmailUrl({
      subject: 'Quick Note',
      body: 'Hello'
    });
    expect(urlNoRecipients).not.toContain('to=');
    expect(urlNoRecipients).not.toContain('cc=');
    expect(urlNoRecipients).toContain('su=Quick%20Note');
    expect(urlNoRecipients).toContain('body=Hello');

    // Empty body
    const urlNoBody = buildGmailUrl({
      subject: 'Subject Only'
    });
    expect(urlNoBody).not.toContain('body=');
  });

  it('STAGE 2: buildOutlookWorkUrl and buildOutlookPersonalUrl construct correct endpoints', () => {
    // Work / School
    const workUrl = buildOutlookWorkUrl({
      to: 'director@enterprise.com',
      subject: 'Board Meeting Minutes',
      body: 'Please review the attached notes.'
    });
    expect(workUrl.startsWith('https://outlook.office.com/mail/deeplink/compose?')).toBe(true);
    expect(workUrl).toContain('to=director%40enterprise.com');
    expect(workUrl).toContain('subject=Board%20Meeting%20Minutes');
    expect(workUrl).toContain('body=Please%20review%20the%20attached%20notes.');

    // Personal
    const personalUrl = buildOutlookPersonalUrl({
      to: 'friend@outlook.com',
      subject: 'Coffee Catchup',
      body: 'See you tomorrow at 10am!'
    });
    expect(personalUrl.startsWith('https://outlook.live.com/mail/0/deeplink/compose?')).toBe(true);
    expect(personalUrl).toContain('to=friend%40outlook.com');
    expect(personalUrl).toContain('subject=Coffee%20Catchup');
    expect(personalUrl).toContain('body=See%20you%20tomorrow%20at%2010am!');
  });

  it('STAGE 3: Webmail URL length capping truncates at line boundary under 7000 chars', () => {
    const lines = [];
    for (let i = 1; i <= 300; i++) {
      lines.push(`Line ${i}: Project discussion item with details on roadmap, milestones, and deliverables.`);
    }
    const veryLongBody = lines.join('\n');
    expect(veryLongBody.length).toBeGreaterThan(20000);

    const gmailUrl = buildGmailUrl({
      subject: 'Huge Meeting Summary',
      body: veryLongBody
    });

    expect(gmailUrl.length).toBeLessThanOrEqual(WEBMAIL_MAX_URL_LENGTH);
    expect(isUrlTruncated(gmailUrl)).toBe(true);
    expect(decodeURIComponent(gmailUrl)).toContain('... (full text copied to clipboard)');

    const outlookUrl = buildOutlookWorkUrl({
      subject: 'Huge Meeting Summary',
      body: veryLongBody
    });
    expect(outlookUrl.length).toBeLessThanOrEqual(WEBMAIL_MAX_URL_LENGTH);
    expect(isUrlTruncated(outlookUrl)).toBe(true);

    const outlookPersonalUrl = buildOutlookPersonalUrl({
      subject: 'Huge Meeting Summary',
      body: veryLongBody
    });
    expect(outlookPersonalUrl.length).toBeLessThanOrEqual(WEBMAIL_MAX_URL_LENGTH);
    expect(isUrlTruncated(outlookPersonalUrl)).toBe(true);
  });

  it('STAGE 4: isAllowedWebmailUrl strictly validates https and allowed webmail hosts', () => {
    expect(isAllowedWebmailUrl('https://mail.google.com/mail/?view=cm&fs=1')).toBe(true);
    expect(isAllowedWebmailUrl('https://outlook.office.com/mail/deeplink/compose')).toBe(true);
    expect(isAllowedWebmailUrl('https://outlook.live.com/mail/0/deeplink/compose')).toBe(true);

    // Reject insecure HTTP
    expect(isAllowedWebmailUrl('http://mail.google.com/mail/?view=cm')).toBe(false);

    // Reject non-allowed domains
    expect(isAllowedWebmailUrl('https://google.com')).toBe(false);
    expect(isAllowedWebmailUrl('https://evil.com/phishing')).toBe(false);
    expect(isAllowedWebmailUrl('https://mail.google.com.attacker.com')).toBe(false);
    expect(isAllowedWebmailUrl('javascript:alert(1)')).toBe(false);
    expect(isAllowedWebmailUrl('file:///etc/passwd')).toBe(false);
  });

  it('STAGE 5: FollowUpEmailModal UI implementation satisfies all specifications', () => {
    const modalPath = resolve(desktopRoot, 'src/components/modals/FollowUpEmailModal.tsx');
    const modalCode = readFileSync(modalPath, 'utf8');

    // 1. Four distinct choices
    expect(modalCode).toContain('Open Gmail');
    expect(modalCode).toContain('Open Outlook (work or school)');
    expect(modalCode).toContain('Open Outlook.com (personal)');
    expect(modalCode).toContain('Open in mail app');

    // 2. Explanatory hints inside split button menu
    expect(modalCode).toContain('opens in your browser');
    expect(modalCode).toContain('outlook.office.com');
    expect(modalCode).toContain('outlook.live.com');

    // 3. Status message and copy fallback
    expect(modalCode).toContain('Draft opened in');
    expect(modalCode).toContain('The text was also copied to your clipboard in case your browser truncated it.');
    expect(modalCode).toContain('Copy email');

    // 4. 1.5s cooldown
    expect(modalCode).toContain('setTimeout(() => setCooldown(false), 1500)');

    // 5. Native command invocations in Tauri
    expect(modalCode).toContain("invoke('open_url', { url })");
    expect(modalCode).toContain("invoke('open_mailto', { url })");

    // 6. Synchronous window.open in web companion
    expect(modalCode).toContain("window.open(url, '_blank', 'noopener,noreferrer')");
  });
});
