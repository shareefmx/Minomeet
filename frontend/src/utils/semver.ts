// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

/**
 * Robust Semantic Versioning (SemVer) comparison utility.
 * Adheres strictly to SemVer spec (handles major.minor.patch[-prerelease]).
 */

export function compareSemver(v1: string, v2: string): number {
  if (!v1 && !v2) return 0;
  if (!v1) return -1;
  if (!v2) return 1;

  const clean1 = String(v1).replace(/^v/i, '').trim().split('+', 1)[0];
  const clean2 = String(v2).replace(/^v/i, '').trim().split('+', 1)[0];

  const prereleaseIndex1 = clean1.indexOf('-');
  const prereleaseIndex2 = clean2.indexOf('-');
  const core1 = prereleaseIndex1 < 0 ? clean1 : clean1.slice(0, prereleaseIndex1);
  const core2 = prereleaseIndex2 < 0 ? clean2 : clean2.slice(0, prereleaseIndex2);
  const pre1 = prereleaseIndex1 < 0 ? undefined : clean1.slice(prereleaseIndex1 + 1);
  const pre2 = prereleaseIndex2 < 0 ? undefined : clean2.slice(prereleaseIndex2 + 1);

  const parts1 = core1.split('.').map(p => parseInt(p, 10) || 0);
  const parts2 = core2.split('.').map(p => parseInt(p, 10) || 0);

  const len = Math.max(parts1.length, parts2.length, 3);
  for (let i = 0; i < len; i++) {
    const p1 = parts1[i] ?? 0;
    const p2 = parts2[i] ?? 0;
    if (p1 > p2) return 1;
    if (p1 < p2) return -1;
  }

  // A version with a pre-release suffix has lower precedence than without:
  // e.g., 0.1.18-beta.1 < 0.1.18
  if (pre1 !== undefined && pre2 === undefined) return -1;
  if (pre1 === undefined && pre2 !== undefined) return 1;
  if (pre1 !== undefined && pre2 !== undefined) {
    const identifiers1 = pre1.split('.');
    const identifiers2 = pre2.split('.');
    const identifierCount = Math.max(identifiers1.length, identifiers2.length);

    for (let i = 0; i < identifierCount; i++) {
      const identifier1 = identifiers1[i];
      const identifier2 = identifiers2[i];
      if (identifier1 === undefined) return -1;
      if (identifier2 === undefined) return 1;

      const numeric1 = /^\d+$/.test(identifier1);
      const numeric2 = /^\d+$/.test(identifier2);
      if (numeric1 && numeric2) {
        const normalized1 = identifier1.replace(/^0+(?=\d)/, '');
        const normalized2 = identifier2.replace(/^0+(?=\d)/, '');
        if (normalized1.length !== normalized2.length) {
          return normalized1.length > normalized2.length ? 1 : -1;
        }
        if (normalized1 !== normalized2) return normalized1 > normalized2 ? 1 : -1;
      } else if (numeric1 !== numeric2) {
        return numeric1 ? -1 : 1;
      } else if (identifier1 !== identifier2) {
        return identifier1 > identifier2 ? 1 : -1;
      }
    }
  }

  return 0;
}

export function isNewerVersion(remoteVersion: string, localVersion: string): boolean {
  return compareSemver(remoteVersion, localVersion) > 0;
}
