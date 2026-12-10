// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, expect, it } from 'bun:test';
import type { Update } from '@tauri-apps/plugin-updater';
import {
  MIN_AUTO_UPDATE_VERSION,
  MIN_LINUX_AUTO_UPDATE_VERSION,
  UpdateService,
  assessUpgradePath,
  classifyUpdateError,
  getManualUpgradeGuidance,
} from '../../src/services/updateService';
import { api } from '../../src/services/api';

describe('Upgrade Path Assessment & Unsupported Version Handling', () => {
  it('supports forward in-app auto-updates from v0.1.24+ across macOS and Windows', () => {
    const macUpgrade = assessUpgradePath('0.1.25', '0.1.30', 'macos-arm64');
    expect(macUpgrade.supported).toBe(true);
    expect(macUpgrade.mode).toBe('in_app_updater');

    const winUpgrade = assessUpgradePath(MIN_AUTO_UPDATE_VERSION, '0.1.30', 'windows-x64');
    expect(winUpgrade.supported).toBe(true);
    expect(winUpgrade.mode).toBe('in_app_updater');
  });

  it('requires manual installer upgrades for legacy versions predating signed updater manifests', () => {
    const legacyWin = assessUpgradePath('0.1.18', '0.1.30', 'windows-x64');
    expect(legacyWin.supported).toBe(true);
    expect(legacyWin.mode).toBe('manual_required');
    expect(legacyWin.reason).toContain('0.1.24');

    const legacyLinuxAppImage = assessUpgradePath('0.1.28', '0.1.30', 'linux-appimage');
    expect(legacyLinuxAppImage.supported).toBe(true);
    expect(legacyLinuxAppImage.mode).toBe('manual_required');
    expect(legacyLinuxAppImage.reason).toContain(MIN_LINUX_AUTO_UPDATE_VERSION);

    const linuxAppImageSupported = assessUpgradePath('0.1.30', '0.1.31', 'linux-appimage');
    expect(linuxAppImageSupported.mode).toBe('in_app_updater');

    const debManual = assessUpgradePath('0.1.30', '0.1.31', 'linux-deb');
    expect(debManual.mode).toBe('manual_required');
    expect(debManual.reason).toContain('.deb');
  });

  it('rejects unsupported downgrades while reporting already up-to-date versions cleanly', () => {
    const downgrade = assessUpgradePath('0.1.30', '0.1.26', 'macos-arm64');
    expect(downgrade.supported).toBe(false);
    expect(downgrade.mode).toBe('downgrade_unsupported');
    expect(downgrade.reason).toContain('forward-only');

    const same = assessUpgradePath('0.1.30', '0.1.30', 'windows-x64');
    expect(same.supported).toBe(true);
    expect(same.mode).toBe('up_to_date');
  });

  it('provides actionable manual upgrade guidance per target platform', () => {
    expect(getManualUpgradeGuidance('windows-x64')).toContain('SHA256SUMS.txt');
    expect(getManualUpgradeGuidance('macos-arm64')).toContain('com.apple.quarantine');
    expect(getManualUpgradeGuidance('macos-x64')).toContain('.dmg');
    expect(getManualUpgradeGuidance('linux-deb')).toContain('apt install');
    expect(getManualUpgradeGuidance('linux-appimage')).toContain('.AppImage');
  });
});

describe('Cryptographic Signature, Corrupted Package & Interrupted Download Handling', () => {
  it('classifies invalid Minisign signature failures securely without bypassing checks', () => {
    const sigErr = classifyUpdateError(
      new Error('Failed to verify minisign signature against configured pubkey')
    );
    expect(sigErr.kind).toBe('signature_invalid');
    expect(sigErr.message).toContain('rejected');
    expect(sigErr.recoveryAction).toContain('SHA256SUMS.txt');
  });

  it('classifies truncated, hash-mismatch, or corrupted archive downloads', () => {
    const corruptErr = classifyUpdateError(new Error('Invalid archive / checksum mismatch: UnexpectedEof'));
    expect(corruptErr.kind).toBe('corrupted_package');
    expect(corruptErr.recoveryAction).toContain('manual');
  });

  it('classifies offline, rate-limited, and read-only environment errors', () => {
    expect(classifyUpdateError(new Error('Network connection aborted timeout')).kind).toBe('network_offline');
    expect(classifyUpdateError(new Error('HTTP 403 API rate limit exceeded')).kind).toBe('rate_limited');
    expect(classifyUpdateError(new Error('Read-only permission denied for .deb binary')).kind).toBe('unsupported_environment');
  });

  it('streams progress updates and rejects cleanly on signature/transfer failure without invoking install/relaunch', async () => {
    const svc = new UpdateService();
    const events: number[] = [];
    let installedCalled = false;
    let relaunchCalled = false;

    const fakeGoodUpdate = {
      available: true,
      version: '0.1.31',
      async download(onEvent?: (ev: any) => void) {
        onEvent?.({ event: 'Started', data: { contentLength: 1000 } });
        onEvent?.({ event: 'Progress', data: { chunkLength: 400 } });
        onEvent?.({ event: 'Progress', data: { chunkLength: 600 } });
        onEvent?.({ event: 'Finished', data: {} });
      },
      async install() {
        installedCalled = true;
      },
    } as unknown as Update;

    await svc.downloadAndInstall(
      fakeGoodUpdate,
      (p) => events.push(p.percentage),
      async () => {
        relaunchCalled = true;
      }
    );

    expect(events[0]).toBe(0);
    expect(events).toContain(40);
    expect(events[events.length - 1]).toBe(100);
    expect(installedCalled).toBe(true);
    expect(relaunchCalled).toBe(true);

    // Simulate invalid Minisign signature during download() -> must NOT install or relaunch
    let badInstalled = false;
    let badRelaunched = false;
    const fakeBadSigUpdate = {
      available: true,
      version: '0.1.31',
      async download() {
        throw new Error('signature verification failed: invalid signature');
      },
      async install() {
        badInstalled = true;
      },
    } as unknown as Update;

    await expect(
      svc.downloadAndInstall(
        fakeBadSigUpdate,
        undefined,
        async () => {
          badRelaunched = true;
        }
      )
    ).rejects.toThrow('signature');

    expect(badInstalled).toBe(false);
    expect(badRelaunched).toBe(false);
  });
});

describe('Upgrade Backup/Restore Config & Meeting Data Preservation', () => {
  it('exports settings without secrets and restores templates/preferences/meetings cleanly across upgrades', async () => {
    const store = new Map<string, string>();
    const prevWindow = (globalThis as any).window;
    const prevLocalStorage = (globalThis as any).localStorage;

    try {
      const storageMock = {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      };
      (globalThis as any).window = { localStorage: storageMock };
      (globalThis as any).localStorage = storageMock;

      storageMock.setItem(
        'minomeet_meetings_store',
        JSON.stringify([
          {
            id: 'mtg-legacy-1',
            title: 'Q4 Planning',
            date: '2026-11-20',
            duration: '30m',
            transcript: [{ id: 't1', time: '00:05', text: 'Confirmed roadmap scope.' }],
            summary: { summary: 'Agreed Q4 priorities', actionItems: ['Publish upgrade guide'] },
          },
        ])
      );
      storageMock.setItem(
        'minomeet_settings_store',
        JSON.stringify({
          activeAIProvider: 'openai',
          apiKey: 'sk-legacy-top-key-stripped',
          aiProviders: {
            openai: {
              apiKey: 'sk-should-be-stripped-in-backup',
              model: 'gpt-4o',
              enabled: true,
            },
          },
          notifyOnStartup: true,
        })
      );

      const exported = await api.exportBackup();
      const parsedExport = JSON.parse(exported);
      expect(parsedExport.settings.apiKey).toBeUndefined();
      expect(parsedExport.settings.aiProviders?.openai?.apiKey).toBeUndefined();
      expect(parsedExport.settings.aiProviders?.openai?.model).toBe('gpt-4o');
      expect(parsedExport.totalMeetings).toBe(1);
      expect(parsedExport.meetings[0].title).toBe('Q4 Planning');

      // Simulate clean upgraded app store before restore
      store.clear();
      const restoreRes = await api.restoreBackup(exported);
      expect(restoreRes.success).toBe(true);
      expect(restoreRes.restoredMeetings).toBe(1);

      const restoredMeetings = JSON.parse(storageMock.getItem('minomeet_meetings_store') || '[]');
      expect(restoredMeetings[0].id).toBe('mtg-legacy-1');
      expect(restoredMeetings[0].summary.actionItems).toContainEqual(
        expect.objectContaining({ task: 'Publish upgrade guide' }),
      );
    } finally {
      if (prevWindow === undefined) {
        Reflect.deleteProperty(globalThis, 'window');
      } else {
        (globalThis as any).window = prevWindow;
      }
      if (prevLocalStorage === undefined) {
        Reflect.deleteProperty(globalThis, 'localStorage');
      } else {
        (globalThis as any).localStorage = prevLocalStorage;
      }
    }
  });
});
