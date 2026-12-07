// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, it, expect } from 'bun:test';
import { readFileSync } from 'fs';
import { resolve } from 'path';

describe('Follow-Up Email Modal: Redesigned Split Button Footer Suite', () => {
  const root = resolve(__dirname, '../../');
  const modalPath = resolve(root, 'src/components/modals/FollowUpEmailModal.tsx');
  const modalCode = readFileSync(modalPath, 'utf8');

  it('Requirement 1: Footer renders Regenerate (ghost), Copy (secondary), and Split Button', () => {
    // Regenerate ghost button on the left with Sparkles icon and short label
    expect(modalCode).toContain('handleRegenerate');
    expect(modalCode).toContain('<Sparkles className="w-4 h-4 flex-none" />');
    expect(modalCode).toContain('title="Regenerate alternative draft"');
    expect(modalCode).toContain('Regenerate');
    expect(modalCode).toContain('Draft #{variantSeed + 1}');

    // Copy secondary button
    expect(modalCode).toContain('handleCopy');
    expect(modalCode).toContain('title={copied ? \'Copied to clipboard\' : \'Copy email\'}');
    expect(modalCode).toContain('border-[#e5e7eb]');

    // Split primary button with role="group"
    expect(modalCode).toContain('role="group"');
    expect(modalCode).toContain('aria-label="Send email options"');
    expect(modalCode).toContain('from-[#2563eb] to-[#1d4ed8]');
  });

  it('Requirement 2: Main part triggers the mailto handler with current draft by default', () => {
    expect(modalCode).toContain('mainServiceTarget');
    expect(modalCode).toContain('handleOpen(mainServiceTarget)');
    expect(modalCode).toContain('buildMailto');
    expect(modalCode).toContain('Open in mail app');
  });

  it('Requirement 3: Chevron opens upward menu popover with exactly 3 services by default', () => {
    // Chevron trigger button
    expect(modalCode).toContain('aria-haspopup="menu"');
    expect(modalCode).toContain('aria-expanded={menuOpen}');
    expect(modalCode).toContain('ChevronDown');

    // Popover opens upward
    expect(modalCode).toContain('bottom-full mb-1.5 right-0');
    expect(modalCode).toContain('Open draft in');

    // 3 services defined for default menu
    expect(modalCode).toContain('title: \'Gmail\', hint: \'opens in your browser\'');
    expect(modalCode).toContain('title: \'Outlook, work or school\', hint: \'outlook.office.com\'');
    expect(modalCode).toContain('title: \'Outlook.com, personal\', hint: \'outlook.live.com\'');
  });

  it('Requirement 4: Each item copies text first, calls right builder and opener', () => {
    // Clipboard copy first
    expect(modalCode).toContain('exportService.copyToClipboard(fullText)');

    // Correct builders
    expect(modalCode).toContain('buildGmailUrl(params)');
    expect(modalCode).toContain('buildOutlookWorkUrl(params)');
    expect(modalCode).toContain('buildOutlookPersonalUrl(params)');
    expect(modalCode).toContain('buildMailto(params)');

    // Opener invocations
    expect(modalCode).toContain("invoke('open_mailto', { url })");
    expect(modalCode).toContain("invoke('open_url', { url })");
    expect(modalCode).toContain("window.open(url, '_blank', 'noopener,noreferrer')");
  });

  it('Requirement 5: Keyboard navigation and Escape key closes menu and returns focus', () => {
    expect(modalCode).toContain("e.key === 'Escape'");
    expect(modalCode).toContain('setMenuOpen(false)');
    expect(modalCode).toContain('chevronButtonRef.current?.focus()');
    expect(modalCode).toContain("e.key === 'ArrowDown'");
    expect(modalCode).toContain("e.key === 'ArrowUp'");
    expect(modalCode).toContain("e.key === 'Enter'");
    expect(modalCode).toContain('role="menuitem"');
  });

  it('Requirement 6: Copy feedback displays check and "Copied" for 1.5 seconds', () => {
    expect(modalCode).toContain('setCopied(true)');
    expect(modalCode).toContain('setTimeout(() => setCopied(false), 1500)');
    expect(modalCode).toContain('Check className="w-4 h-4 text-emerald-600 flex-none"');
    expect(modalCode).toContain('Copied');
  });

  it('Requirement 7: Cooldown prevents double opens (1.5s timeout)', () => {
    expect(modalCode).toContain('setCooldown(true)');
    expect(modalCode).toContain('setTimeout(() => setCooldown(false), 1500)');
    expect(modalCode).toContain('if (cooldown || loading) return;');
  });

  it('Requirement 8: "Make this my default" changes main label and persists in localStorage', () => {
    expect(modalCode).toContain('minomeet_mail_target_as_default');
    expect(modalCode).toContain('minomeet_last_mail_target');
    expect(modalCode).toContain('makeDefault');
    expect(modalCode).toContain('setMakeDefault');
    expect(modalCode).toContain('Make this my default');
  });

  it('Requirement 9: Status line appears under footer and error allows copy', () => {
    // Status text format: "Opened in <Service>. Text also copied."
    expect(modalCode).toContain('Opened in ${serviceLabel}. Text also copied.');
    // Error state preserves copy
    expect(modalCode).toContain('statusMessage.type === \'error\'');
    expect(modalCode).toContain('Copy Email');
  });

  it('Requirement 10: Removed 3-line wrapped label and supports responsive 560px wrap', () => {
    // 3-line wrapped label must be removed
    expect(modalCode).not.toContain('If the wrong Gmail account opens, switch accounts in the browser.');
    // Responsive wrap: flex-col on mobile, sm:flex-row above 560px
    expect(modalCode).toContain('flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3');
  });

  it('Requirement 11: No purple classes anywhere in footer or modal', () => {
    const purpleMatches = modalCode.match(/purple/gi);
    expect(purpleMatches).toBeNull();
  });
});
