// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, it, expect } from 'bun:test';
import fs from 'fs';
import path from 'path';

function walkFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (/\.(ts|tsx|css)$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

describe('brand theme consistency (zero purple across frontend/src)', () => {
  it('defines blue gradient brand CSS variables in globals.css', () => {
    const cssPath = path.resolve(__dirname, '../../src/app/globals.css');
    const css = fs.readFileSync(cssPath, 'utf-8');
    expect(css).toContain('--brand-from: #3b82f6');
    expect(css).toContain('--brand-to: #1d4ed8');
  });

  it('contains zero purple, violet, fuchsia, or purple-indigo classes/hex values in frontend/src', () => {
    const srcDir = path.resolve(__dirname, '../../src');
    const files = walkFiles(srcDir);
    const forbidden =
      /(purple|violet|fuchsia|#7c3aed|#6d28d9|#8b5cf6|#a855f7|#9333ea|#5b21b6|#4f46e5|#312e81|#7e22ce|#6366f1|#4338ca|bg-indigo|text-indigo|border-indigo)/i;

    const offenders: Array<{ file: string; line: number; text: string }> = [];
    for (const file of files) {
      const lines = fs.readFileSync(file, 'utf-8').split('\n');
      lines.forEach((text, i) => {
        if (forbidden.test(text)) {
          offenders.push({
            file: path.relative(srcDir, file),
            line: i + 1,
            text: text.trim()
          });
        }
      });
    }

    expect(offenders).toEqual([]);
  });
});
