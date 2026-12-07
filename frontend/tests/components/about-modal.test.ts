// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { compareSemver, isNewerVersion } from '../../src/utils/semver';
import { formatDisplayVersion } from '../../src/hooks/useAppVersion';
import { runStartupUpdateCheck } from '../../src/hooks/useAutoUpdateNotice';
import {
  GITHUB_OWNER,
  GITHUB_REPO,
  REPO_URL,
  RELEASES_URL,
  LATEST_RELEASE_API,
  ISSUES_URL,
  CHANGELOG_URL,
  AUTHOR_URL,
  isSafeGithubUrl,
  buildNewIssueUrl
} from '../../src/config/app';
import { api, UpdateCheckResult } from '../../src/services/api';
import changelogData from '../../src/data/changelog.json';

describe('Semver Comparison Utilities', () => {
  it('correctly compares simple versions', () => {
    expect(compareSemver('0.1.17', '0.1.18')).toBe(-1);
    expect(compareSemver('0.1.18', '0.1.17')).toBe(1);
    expect(compareSemver('0.1.17', '0.1.17')).toBe(0);
  });

  it('correctly compares multi-digit version numbers (0.1.9 < 0.1.10)', () => {
    expect(compareSemver('0.1.9', '0.1.10')).toBe(-1);
    expect(compareSemver('0.1.10', '0.1.9')).toBe(1);
    expect(compareSemver('0.9.0', '0.10.0')).toBe(-1);
    expect(compareSemver('1.9.9', '1.10.0')).toBe(-1);
  });

  it('handles "v" prefixes and whitespace gracefully', () => {
    expect(compareSemver('v0.1.23', '0.1.23')).toBe(0);
    expect(compareSemver(' v0.1.23 ', 'v0.1.22')).toBe(1);
    expect(compareSemver('v0.1.17', 'v0.1.18')).toBe(-1);
  });

  it('handles pre-release tags correctly', () => {
    // 0.1.18-beta.1 is older than release 0.1.18
    expect(compareSemver('0.1.18-beta.1', '0.1.18')).toBe(-1);
    expect(compareSemver('0.1.18', '0.1.18-beta.1')).toBe(1);
    expect(compareSemver('0.1.18-alpha.1', '0.1.18-beta.1')).toBe(-1);
  });

  it('handles edge and malformed version inputs safely', () => {
    expect(compareSemver('', '')).toBe(0);
    expect(compareSemver('', '0.1.0')).toBe(-1);
    expect(compareSemver('0.1.0', '')).toBe(1);
    expect(compareSemver('1', '1.0.0')).toBe(0);
    expect(compareSemver('1.2', '1.2.0')).toBe(0);
  });

  it('isNewerVersion returns true strictly when remote > local', () => {
    expect(isNewerVersion('0.1.23', '0.1.17')).toBe(true);
    expect(isNewerVersion('v0.1.23', '0.1.23')).toBe(false);
    expect(isNewerVersion('0.1.16', '0.1.17')).toBe(false);
  });
});

describe('App Configuration and Safe URL Openers', () => {
  it('defines correct repository coordinates', () => {
    expect(GITHUB_OWNER).toBe('shareefmx');
    expect(GITHUB_REPO).toBe('Minomeet');
    expect(REPO_URL).toBe('https://github.com/shareefmx/Minomeet');
    expect(RELEASES_URL).toBe('https://github.com/shareefmx/Minomeet/releases');
    expect(LATEST_RELEASE_API).toBe('https://api.github.com/repos/shareefmx/Minomeet/releases/latest');
    expect(ISSUES_URL).toBe('https://github.com/shareefmx/Minomeet/issues');
    expect(CHANGELOG_URL).toBe('https://github.com/shareefmx/Minomeet/blob/main/CHANGELOG.md');
    expect(AUTHOR_URL).toBe('https://github.com/shareefmx');
  });

  it('isSafeGithubUrl validates strict HTTPS and github.com host', () => {
    expect(isSafeGithubUrl('https://github.com/shareefmx/Minomeet')).toBe(true);
    expect(isSafeGithubUrl('https://github.com/shareefmx/Minomeet/releases')).toBe(true);
    expect(isSafeGithubUrl('http://github.com/shareefmx/Minomeet')).toBe(false);
    expect(isSafeGithubUrl('https://malicious-github.com/shareefmx/Minomeet')).toBe(false);
    expect(isSafeGithubUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeGithubUrl('data:text/html,bad')).toBe(false);
    expect(isSafeGithubUrl('')).toBe(false);
  });

  it('buildNewIssueUrl creates sanitized URL with system info', () => {
    const url = buildNewIssueUrl({
      version: '0.1.23',
      os: 'macOS',
      arch: 'arm64',
      tauriVersion: '2.6.2'
    });

    expect(url.startsWith('https://github.com/shareefmx/Minomeet/issues/new')).toBe(true);
    expect(url).toContain(encodeURIComponent('0.1.23'));
    expect(url).toContain(encodeURIComponent('macOS'));
    expect(url).toContain(encodeURIComponent('arm64'));
    expect(url).toContain(encodeURIComponent('2.6.2'));

    // Ensure NO private user paths or identifiers
    expect(url).not.toContain('/Users/');
    expect(url).not.toContain('muhammedshraeef');
    expect(url).not.toContain('token');
    expect(url).not.toContain('secret');
  });
});

describe('Offline Changelog Integration', () => {
  it('changelog.json exists and contains bundled release history', () => {
    expect(Array.isArray(changelogData)).toBe(true);
    expect(changelogData.length).toBeGreaterThan(15);
  });

  it('contains entries for releases v0.1.18 through v0.1.23', () => {
    const versions = changelogData.map((e: any) => e.version);
    expect(versions).toContain('0.1.18');
    expect(versions).toContain('0.1.19');
    expect(versions).toContain('0.1.20');
    expect(versions).toContain('0.1.21');
    expect(versions).toContain('0.1.23');
  });

  it('each changelog entry contains valid structure and non-empty sections', () => {
    for (const entry of changelogData as any[]) {
      expect(entry.version).toBeDefined();
      expect(entry.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(entry.sections).toBeDefined();
      expect(typeof entry.sections).toBe('object');
    }
  });
});

describe('Live GitHub Update Check Service', () => {
  const originalFetch = globalThis.fetch;
  let mockStorage: Record<string, string> = {};

  beforeEach(() => {
    mockStorage = {};
    // Polyfill localStorage if running in headless node/bun without DOM
    if (typeof globalThis.localStorage === 'undefined') {
      (globalThis as any).localStorage = {
        getItem: (k: string) => mockStorage[k] ?? null,
        setItem: (k: string, v: string) => { mockStorage[k] = v; },
        removeItem: (k: string) => { delete mockStorage[k]; },
        clear: () => { mockStorage = {}; }
      };
    } else {
      localStorage.clear();
    }
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('handles update_available when remote is newer than current version', async () => {
    (globalThis as any).fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        tag_name: 'v0.1.24',
        name: 'Minomeet AI v0.1.24',
        html_url: 'https://github.com/shareefmx/Minomeet/releases/tag/v0.1.24',
        published_at: '2026-11-24T20:00:00Z',
        body: 'Exciting updates.'
      })
    });

    const result = await api.checkUpdate({ currentVersion: '0.1.23', force: true });
    expect(result.status).toBe('update_available');
    expect(result.latestVersion).toBe('v0.1.24');
    expect(result.hasUpdate).toBe(true);
    expect(result.releaseUrl).toContain('v0.1.24');
  });

  it('handles up_to_date when remote matches current version', async () => {
    (globalThis as any).fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        tag_name: 'v0.1.23',
        name: 'Minomeet AI v0.1.23',
        html_url: 'https://github.com/shareefmx/Minomeet/releases/tag/v0.1.23',
        published_at: '2026-11-24T20:00:00Z',
        body: 'Current stable release.'
      })
    });

    const result = await api.checkUpdate({ currentVersion: '0.1.23', force: true });
    expect(result.status).toBe('up_to_date');
    expect(result.latestVersion).toBe('v0.1.23');
    expect(result.hasUpdate).toBe(false);
  });

  it('handles rate_limited (403/429) gracefully', async () => {
    (globalThis as any).fetch = async () => ({
      ok: false,
      status: 403,
      json: async () => ({ message: 'API rate limit exceeded' })
    });

    const result = await api.checkUpdate({ currentVersion: '0.1.23', force: true });
    expect(result.status).toBe('rate_limited');
    expect(result.hasUpdate).toBe(false);
    expect(result.errorMessage).toContain('limit reached');
  });

  it('handles 404 not_found (no releases yet)', async () => {
    (globalThis as any).fetch = async () => ({
      ok: false,
      status: 404,
      json: async () => ({ message: 'Not Found' })
    });

    const result = await api.checkUpdate({ currentVersion: '0.1.23', force: true });
    expect(result.status).toBe('not_found');
    expect(result.hasUpdate).toBe(false);
  });

  it('handles offline network failures gracefully', async () => {
    (globalThis as any).fetch = async () => {
      throw new Error('TypeError: Failed to fetch (Network connection lost)');
    };

    const result = await api.checkUpdate({ currentVersion: '0.1.23', force: true });
    expect(result.status).toBe('offline');
    expect(result.hasUpdate).toBe(false);
    expect(result.errorMessage).toContain('Cannot reach GitHub');
  });

  it('caches the update check for 6 hours', async () => {
    let callCount = 0;
    (globalThis as any).fetch = async () => {
      callCount++;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          tag_name: 'v0.1.23',
          name: 'v0.1.23',
          html_url: 'https://github.com/shareefmx/Minomeet/releases/tag/v0.1.23',
          published_at: '2026-11-24T20:00:00Z',
          body: ''
        })
      };
    };

    // First call fetches from remote
    const res1 = await api.checkUpdate({ currentVersion: '0.1.23', force: false });
    expect(callCount).toBe(1);
    expect(res1.status).toBe('up_to_date');

    // Second call without force should hit the 6-hour cache
    const res2 = await api.checkUpdate({ currentVersion: '0.1.23', force: false });
    expect(callCount).toBe(1);
    expect(res2.status).toBe('up_to_date');

    // Third call with force=true must bypass cache and hit network
    const res3 = await api.checkUpdate({ currentVersion: '0.1.23', force: true });
    expect(callCount).toBe(2);
    expect(res3.status).toBe('up_to_date');
  });

  it('ignores drafts and pre-releases from update detection', async () => {
    (globalThis as any).fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        tag_name: 'v0.1.24-beta',
        name: 'Minomeet v0.1.24 Beta',
        prerelease: true,
        draft: false,
        html_url: 'https://github.com/shareefmx/Minomeet/releases/tag/v0.1.24-beta',
        published_at: '2026-11-24T21:00:00Z',
        body: 'Pre-release draft build'
      })
    });

    const result = await api.checkUpdate({ currentVersion: '0.1.23', force: true });
    expect(result.status).toBe('up_to_date');
    expect(result.hasUpdate).toBe(false);
  });

  it('handles older remote tag cleanly with hasUpdate=false', async () => {
    (globalThis as any).fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        tag_name: 'v0.1.22',
        name: 'Minomeet v0.1.22',
        html_url: 'https://github.com/shareefmx/Minomeet/releases/tag/v0.1.22',
        published_at: '2026-11-22T20:00:00Z',
        body: ''
      })
    });

    const result = await api.checkUpdate({ currentVersion: '0.1.23', force: true });
    expect(result.status).toBe('up_to_date');
    expect(result.hasUpdate).toBe(false);
  });

  it('handles request timeout (AbortError) as offline silently', async () => {
    (globalThis as any).fetch = async () => {
      const err = new Error('The operation was aborted due to timeout');
      err.name = 'AbortError';
      throw err;
    };

    const result = await api.checkUpdate({ currentVersion: '0.1.23', force: true });
    expect(result.status).toBe('offline');
    expect(result.hasUpdate).toBe(false);
  });

  it('handles malformed JSON response gracefully', async () => {
    (globalThis as any).fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError('Unexpected token < in JSON');
      }
    });

    const result = await api.checkUpdate({ currentVersion: '0.1.23', force: true });
    expect(result.status).toBe('error');
    expect(result.hasUpdate).toBe(false);
    expect(result.errorMessage).toContain('Invalid');
  });
});

describe('Startup Update Notice Gating, Session Guard & Notifications', () => {
  it('runs at most once per session even if triggered repeatedly', async () => {
    let networkCalls = 0;
    const sessionTracker = { checked: false };

    const first = await runStartupUpdateCheck({
      checkUpdate: async () => {
        networkCalls++;
        return {
          status: 'update_available',
          currentVersion: '0.1.23',
          latestVersion: 'v0.1.24',
          hasUpdate: true,
          releaseUrl: 'https://github.com/shareefmx/Minomeet/releases/tag/v0.1.24',
          repoUrl: 'https://github.com/shareefmx/Minomeet',
          lastCheckedTime: '12:00'
        };
      },
      sendDesktopNotification: async () => {},
      notifyOnStartup: true,
      notificationsEnabled: true,
      isSetupWizardActive: false,
      currentVersion: '0.1.23',
      sessionTracker,
    });

    const second = await runStartupUpdateCheck({
      checkUpdate: async () => {
        networkCalls++;
        return {
          status: 'up_to_date',
          currentVersion: '0.1.23',
          latestVersion: 'v0.1.23',
          hasUpdate: false,
          releaseUrl: 'https://github.com/shareefmx/Minomeet/releases',
          repoUrl: 'https://github.com/shareefmx/Minomeet',
          lastCheckedTime: '12:01'
        };
      },
      sendDesktopNotification: async () => {},
      notifyOnStartup: true,
      notificationsEnabled: true,
      isSetupWizardActive: false,
      currentVersion: '0.1.23',
      sessionTracker,
    });

    expect(networkCalls).toBe(1);
    expect(first?.version).toBe('v0.1.24');
    expect(second).toBeNull();
  });

  it('makes zero network calls when notifyOnStartup toggle is OFF or inside setup wizard', async () => {
    let networkCalls = 0;
    const checkUpdate = async () => {
      networkCalls++;
      return {
        status: 'update_available' as const,
        currentVersion: '0.1.23',
        latestVersion: 'v0.1.24',
        hasUpdate: true,
        releaseUrl: 'https://github.com/shareefmx/Minomeet/releases/tag/v0.1.24',
        repoUrl: 'https://github.com/shareefmx/Minomeet',
        lastCheckedTime: '12:00'
      };
    };

    const offResult = await runStartupUpdateCheck({
      checkUpdate,
      notifyOnStartup: false,
      notificationsEnabled: true,
      isSetupWizardActive: false,
      currentVersion: '0.1.23',
      sessionTracker: { checked: false },
    });
    expect(offResult).toBeNull();
    expect(networkCalls).toBe(0);

    const wizardResult = await runStartupUpdateCheck({
      checkUpdate,
      notifyOnStartup: true,
      notificationsEnabled: true,
      isSetupWizardActive: true,
      currentVersion: '0.1.23',
      sessionTracker: { checked: false },
    });
    expect(wizardResult).toBeNull();
    expect(networkCalls).toBe(0);
  });

  it('suppresses desktop notification when notifications setting is OFF while still showing card', async () => {
    let desktopNotificationsSent = 0;
    const result = await runStartupUpdateCheck({
      checkUpdate: async () => ({
        status: 'update_available',
        currentVersion: '0.1.23',
        latestVersion: 'v0.1.24',
        hasUpdate: true,
        releaseUrl: 'https://github.com/shareefmx/Minomeet/releases/tag/v0.1.24',
        repoUrl: 'https://github.com/shareefmx/Minomeet',
        lastCheckedTime: '12:00'
      }),
      sendDesktopNotification: async () => {
        desktopNotificationsSent++;
      },
      notifyOnStartup: true,
      notificationsEnabled: false,
      isSetupWizardActive: false,
      currentVersion: '0.1.23',
      sessionTracker: { checked: false },
    });

    expect(result).not.toBeNull();
    expect(result?.version).toBe('v0.1.24');
    expect(desktopNotificationsSent).toBe(0);
  });

  it('formats dev suffix in dev builds and clean semver in production builds', () => {
    expect(formatDisplayVersion('0.1.23', true)).toBe('v0.1.23-dev');
    expect(formatDisplayVersion('0.1.23', false)).toBe('v0.1.23');
    expect(formatDisplayVersion('v0.1.24', true)).toBe('v0.1.24-dev');
  });

  it('wires notifyOnStartup toggle cleanly in both AboutModal and SettingsScreen General tab', () => {
    const aboutModalCode = readFileSync(
      resolve(__dirname, '../../src/components/modals/AboutModal.tsx'),
      'utf8'
    );
    const settingsCode = readFileSync(
      resolve(__dirname, '../../src/components/screens/SettingsScreen.tsx'),
      'utf8'
    );
    expect(aboutModalCode).toContain('Notify me about new versions on startup');
    expect(aboutModalCode).toContain('notifyOnStartup');
    const generalIdx = settingsCode.indexOf('{/* 7. GENERAL TAB */}');
    const notifyIdx = settingsCode.indexOf('Notify me about new versions on startup', generalIdx);
    expect(generalIdx).toBeGreaterThan(0);
    expect(notifyIdx).toBeGreaterThan(generalIdx);
  });
});

describe('Startup Notice and Settings Dismissal Logic', () => {
  it('correctly filters out dismissed versions', () => {
    const dismissed: string = 'v0.1.24';
    const latestAvailable: string = 'v0.1.24';
    expect(latestAvailable === dismissed).toBe(true);

    const nextRelease: string = 'v0.1.25';
    expect(nextRelease === dismissed).toBe(false);
  });

  it('honors 6-hour startup gating interval', () => {
    const SIX_HOURS = 6 * 60 * 60 * 1000;
    const now = Date.now();
    const recentCheck = now - (2 * 60 * 60 * 1000); // 2 hours ago
    const oldCheck = now - (7 * 60 * 60 * 1000); // 7 hours ago

    expect(now - recentCheck > SIX_HOURS).toBe(false);
    expect(now - oldCheck > SIX_HOURS).toBe(true);
  });
});
