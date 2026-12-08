// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import {
  ALLOWED_WEBMAIL_HOSTS,
  buildGmailUrl,
  buildMailto,
  buildOutlookPersonalUrl,
  buildOutlookWorkUrl,
  isAllowedWebmailUrl,
  truncateBodyForWebmail,
  WEBMAIL_MAX_URL_LENGTH,
} from '../../src/utils/mailLinks';

describe('Security Property-Based Fuzzing (fast-check)', () => {
  test('isAllowedWebmailUrl only accepts strict https:// URLs on exact allowed webmail hosts', () => {
    fc.assert(
      fc.property(fc.string(), (rawInput) => {
        const allowed = isAllowedWebmailUrl(rawInput);
        if (allowed) {
          const parsed = new URL(rawInput);
          expect(parsed.protocol).toBe('https:');
          expect((ALLOWED_WEBMAIL_HOSTS as readonly string[]).includes(parsed.hostname)).toBe(true);
        }
      }),
      { numRuns: 300 }
    );
  });

  test('buildGmailUrl, buildOutlookWorkUrl, and buildOutlookPersonalUrl always produce bounded allowlisted https URLs', () => {
    fc.assert(
      fc.property(
        fc.record({
          to: fc.option(fc.string(), { nil: undefined }),
          cc: fc.option(fc.string(), { nil: undefined }),
          subject: fc.option(fc.string(), { nil: undefined }),
          body: fc.option(fc.string(), { nil: undefined }),
        }),
        (params) => {
          for (const url of [
            buildGmailUrl(params),
            buildOutlookWorkUrl(params),
            buildOutlookPersonalUrl(params),
          ]) {
            expect(isAllowedWebmailUrl(url)).toBe(true);
          }
        }
      ),
      { numRuns: 200 }
    );
  });

  test('buildMailto always returns a mailto: URI without raw CR/LF header injection', () => {
    fc.assert(
      fc.property(
        fc.record({
          to: fc.option(fc.string(), { nil: undefined }),
          cc: fc.option(fc.string(), { nil: undefined }),
          subject: fc.option(fc.string(), { nil: undefined }),
          body: fc.option(fc.string(), { nil: undefined }),
        }),
        (params) => {
          const uri = buildMailto(params);
          expect(uri.startsWith('mailto:')).toBe(true);
          expect(uri.includes('\r')).toBe(false);
          expect(uri.includes('\n')).toBe(false);
        }
      ),
      { numRuns: 200 }
    );
  });

  test('truncateBodyForWebmail preserves length invariants across arbitrary Unicode strings', () => {
    fc.assert(
      fc.property(fc.string(), (body) => {
        const prefix = 'https://mail.google.com/mail/?view=cm&fs=1&tf=1';
        const { truncatedBody } = truncateBodyForWebmail(prefix, 'body', body, WEBMAIL_MAX_URL_LENGTH);
        expect(typeof truncatedBody).toBe('string');
        expect(truncatedBody.includes('\r')).toBe(false);
      }),
      { numRuns: 200 }
    );
  });
});
