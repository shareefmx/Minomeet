// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'bun:test';
import { compareSemver, isNewerVersion } from '../../src/utils/semver';
import { validateMeetingTitle } from '../../src/utils/titleValidator';

describe('meeting title validation', () => {
  it('removes control characters and collapses whitespace before validation', () => {
    expect(validateMeetingTitle('  Planning\n\t\u0001 session  ')).toEqual({
      valid: true,
      title: 'Planning session',
    });
  });

  it('rejects titles that become empty after cleanup', () => {
    expect(validateMeetingTitle('\n\t\u0000\u007f')).toEqual({
      valid: false,
      title: '',
      error: 'Meeting title cannot be empty.',
    });
  });

  it('accepts the 120 character boundary and truncates longer input with an error', () => {
    const limit = 'x'.repeat(120);
    expect(validateMeetingTitle(limit)).toEqual({ valid: true, title: limit });
    expect(validateMeetingTitle(`${limit}y`)).toEqual({
      valid: false,
      title: limit,
      error: 'Meeting title must be 120 characters or fewer.',
    });
  });
});

describe('semantic version ordering', () => {
  it('compares release components and optional v prefixes', () => {
    expect(compareSemver('v1.10.0', '1.9.9')).toBe(1);
    expect(compareSemver('1.2', '1.2.0')).toBe(0);
    expect(compareSemver('', '')).toBe(0);
    expect(compareSemver('', '1.0.0')).toBe(-1);
    expect(compareSemver('1.0.0', '')).toBe(1);
  });

  it('orders prerelease identifiers by SemVer numeric and lexical rules', () => {
    expect(compareSemver('1.0.0-alpha.10', '1.0.0-alpha.2')).toBe(1);
    expect(compareSemver('1.0.0-1', '1.0.0-alpha')).toBe(-1);
    expect(compareSemver('1.0.0-alpha', '1.0.0-alpha.1')).toBe(-1);
    expect(compareSemver('1.0.0-alpha-beta', '1.0.0-alpha')).toBe(1);
    expect(compareSemver('1.0.0-alpha+build.8', '1.0.0-alpha+build.2')).toBe(0);
    expect(compareSemver('1.0.0-rc.2', '1.0.0')).toBe(-1);
  });

  it('uses release ordering to decide whether an update is newer', () => {
    expect(isNewerVersion('2.0.0', '1.9.9')).toBe(true);
    expect(isNewerVersion('1.0.0-alpha.10', '1.0.0-alpha.2')).toBe(true);
    expect(isNewerVersion('1.0.0-alpha.1', '1.0.0-alpha.10')).toBe(false);
  });
});
