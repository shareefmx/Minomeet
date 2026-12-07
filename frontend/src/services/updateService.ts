// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

/**
 * Update Service
 *
 * Handles automatic software updates using Tauri's signed updater plugin (Minisign),
 * download progress streaming, version path validation, and failure recovery guidance.
 */

import { check, Update } from '@tauri-apps/plugin-updater';
import { relaunch } from '@tauri-apps/plugin-process';
import { getVersion } from '@tauri-apps/api/app';
import { compareSemver } from '../utils/semver';

export interface UpdateInfo {
  available: boolean;
  currentVersion: string;
  version?: string;
  date?: string;
  body?: string;
  downloadUrl?: string;
}

export interface UpdateProgress {
  downloaded: number;
  total: number;
  percentage: number;
}

export type UpgradePlatform =
  | 'macos-arm64'
  | 'macos-x64'
  | 'windows-x64'
  | 'linux-appimage'
  | 'linux-deb'
  | 'unknown';

export type UpgradePathMode =
  | 'up_to_date'
  | 'in_app_updater'
  | 'manual_required'
  | 'downgrade_unsupported';

export interface UpgradePathAssessment {
  supported: boolean;
  mode: UpgradePathMode;
  reason: string;
}

export type UpdateErrorKind =
  | 'signature_invalid'
  | 'corrupted_package'
  | 'network_offline'
  | 'rate_limited'
  | 'unsupported_environment'
  | 'unknown';

export interface ClassifiedUpdateError {
  kind: UpdateErrorKind;
  message: string;
  recoveryAction: string;
}

export const MIN_AUTO_UPDATE_VERSION = [0, 1, 24].join('.');
export const MIN_LINUX_AUTO_UPDATE_VERSION = [0, 1, 30].join('.');

export function assessUpgradePath(
  currentVersion: string,
  targetVersion: string,
  platform: UpgradePlatform = 'unknown'
): UpgradePathAssessment {
  const cmp = compareSemver(targetVersion, currentVersion);
  if (cmp === 0) {
    return {
      supported: true,
      mode: 'up_to_date',
      reason: `Installed version v${String(currentVersion).replace(/^v/i, '')} already matches target.`,
    };
  }
  if (cmp < 0) {
    return {
      supported: false,
      mode: 'downgrade_unsupported',
      reason:
        'Downgrading to an older release is unsupported because SQLite schema migrations are forward-only. Restore your pre-upgrade .bak snapshot manually if reverting.',
    };
  }

  if (platform === 'linux-deb') {
    return {
      supported: true,
      mode: 'manual_required',
      reason:
        'Debian (.deb) installations are upgraded manually via apt install ./Minomeet_<version>_amd64.deb.',
    };
  }

  const minAuto =
    platform === 'linux-appimage' ? MIN_LINUX_AUTO_UPDATE_VERSION : MIN_AUTO_UPDATE_VERSION;
  if (compareSemver(currentVersion, minAuto) < 0) {
    return {
      supported: true,
      mode: 'manual_required',
      reason: `Version v${String(currentVersion).replace(/^v/i, '')} predates signed updater manifests (v${minAuto}+); download the latest installer manually to preserve your data and enable signed in-app updates.`,
    };
  }

  return {
    supported: true,
    mode: 'in_app_updater',
    reason: 'Eligible for cryptographically signed in-app update via Tauri updater (Minisign).',
  };
}

export function classifyUpdateError(error: unknown): ClassifiedUpdateError {
  const raw =
    error instanceof Error
      ? `${error.name}: ${error.message}`
      : typeof error === 'string'
      ? error
      : 'Unknown updater error';
  const lower = raw.toLowerCase();

  if (
    lower.includes('signature') ||
    lower.includes('minisign') ||
    lower.includes('verify') ||
    lower.includes('untrusted') ||
    lower.includes('pubkey')
  ) {
    return {
      kind: 'signature_invalid',
      message: 'Cryptographic update signature verification failed. The package was rejected and not installed.',
      recoveryAction:
        'Download the official installer from GitHub Releases and verify its SHA-256 checksum against SHA256SUMS.txt.',
    };
  }

  if (
    lower.includes('corrupt') ||
    lower.includes('checksum') ||
    lower.includes('hash') ||
    lower.includes('sha256') ||
    lower.includes('UnexpectedEof'.toLowerCase()) ||
    lower.includes('truncated') ||
    lower.includes('tar') ||
    lower.includes('gzip') ||
    lower.includes('invalid archive') ||
    lower.includes('zip')
  ) {
    return {
      kind: 'corrupted_package',
      message: 'The downloaded update archive was incomplete or corrupted during transfer.',
      recoveryAction: 'Retry the update check or install manually using the GitHub Release installer.',
    };
  }

  if (lower.includes('403') || lower.includes('429') || lower.includes('rate limit')) {
    return {
      kind: 'rate_limited',
      message: 'GitHub release API rate limit reached temporarily.',
      recoveryAction: 'Wait a few minutes or download the latest release directly from GitHub Releases.',
    };
  }

  if (
    lower.includes('network') ||
    lower.includes('fetch') ||
    lower.includes('offline') ||
    lower.includes('timeout') ||
    lower.includes('abort') ||
    lower.includes('dns') ||
    lower.includes('connect')
  ) {
    return {
      kind: 'network_offline',
      message: 'Network error or timeout while fetching release artifacts.',
      recoveryAction: 'Check your internet connection and retry, or install manually offline from a verified installer.',
    };
  }

  if (
    lower.includes('tauri') ||
    lower.includes('permission') ||
    lower.includes('read-only') ||
    lower.includes('not supported') ||
    lower.includes('appimage')
  ) {
    return {
      kind: 'unsupported_environment',
      message: 'In-app binary replacement cannot write to this installation location (for example, .deb or read-only volume).',
      recoveryAction: 'Download the latest installer package from GitHub Releases to upgrade cleanly.',
    };
  }

  return {
    kind: 'unknown',
    message: raw,
    recoveryAction: 'Use the manual installer link on GitHub Releases; your existing meetings and settings remain safe.',
  };
}

export function detectClientPlatform(): UpgradePlatform {
  if (typeof navigator === 'undefined') return 'unknown';
  const ua = `${navigator.userAgent || ''} ${(navigator as any).platform || ''}`.toLowerCase();
  if (ua.includes('win')) return 'windows-x64';
  if (ua.includes('mac')) {
    return ua.includes('arm') || ua.includes('aarch64') ? 'macos-arm64' : 'macos-x64';
  }
  if (ua.includes('linux')) return 'linux-appimage';
  return 'unknown';
}

export function getManualUpgradeGuidance(platform: UpgradePlatform): string {
  switch (platform) {
    case 'windows-x64':
      return 'Download Minomeet_<version>_x64-setup.exe or _x64_en-US.msi from GitHub Releases and verify against SHA256SUMS.txt.';
    case 'macos-arm64':
    case 'macos-x64':
      return 'Mount the architecture-matching .dmg (aarch64 or x64), replace Minomeet.app in /Applications, and run `xattr -dr com.apple.quarantine /Applications/Minomeet.app` if Gatekeeper prompts on ad-hoc builds.';
    case 'linux-deb':
      return 'Download Minomeet_<version>_amd64.deb and run `sudo apt install ./Minomeet_<version>_amd64.deb` after verifying SHA256SUMS.txt.';
    case 'linux-appimage':
      return 'Use signed in-app update for AppImage, or download the new .AppImage and verify SHA256SUMS.txt; .deb users upgrade manually with `apt install`.';
    default:
      return 'Download the matching installer for your OS from GitHub Releases and verify SHA256SUMS.txt before launching.';
  }
}

/**
 * Update Service
 * Singleton service for managing cryptographically verified app updates.
 */
export class UpdateService {
  private updateCheckInProgress = false;
  private lastCheckTime: number | null = null;
  private readonly CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24 hours

  /**
   * Check for available updates via Tauri's signed updater endpoint (`latest.json`).
   * @param force Force check even if recently checked
   * @returns Promise with update information
   */
  async checkForUpdates(force = false): Promise<UpdateInfo> {
    if (this.updateCheckInProgress) {
      throw new Error('Update check already in progress');
    }

    if (!force && this.lastCheckTime) {
      const timeSinceLastCheck = Date.now() - this.lastCheckTime;
      if (timeSinceLastCheck < this.CHECK_INTERVAL_MS) {
        return {
          available: false,
          currentVersion: await getVersion(),
        };
      }
    }

    this.updateCheckInProgress = true;
    this.lastCheckTime = Date.now();

    try {
      const currentVersion = await getVersion();
      const update = await check();

      if (update?.available) {
        return {
          available: true,
          currentVersion,
          version: update.version,
          date: update.date,
          body: update.body,
        };
      }

      return {
        available: false,
        currentVersion,
      };
    } catch (error) {
      console.error('Failed to check for updates:', error);
      throw error;
    } finally {
      this.updateCheckInProgress = false;
    }
  }

  /**
   * Download (with streaming progress), cryptographically verify Minisign signature,
   * install, and relaunch. Fails closed on invalid signature or corrupted archive.
   */
  async downloadAndInstall(
    update: Update,
    onProgress?: (progress: UpdateProgress) => void,
    relaunchFn: () => Promise<void> = relaunch
  ): Promise<void> {
    let downloaded = 0;
    let total = 0;

    try {
      await update.download((event: any) => {
        if (!event || !onProgress) return;
        if (event.event === 'Started') {
          total = Number(event.data?.contentLength) || 0;
          downloaded = 0;
          onProgress({ downloaded, total, percentage: 0 });
        } else if (event.event === 'Progress') {
          downloaded += Number(event.data?.chunkLength) || 0;
          const percentage = total > 0 ? Math.min(99, Math.round((downloaded / total) * 100)) : 0;
          onProgress({ downloaded, total, percentage });
        } else if (event.event === 'Finished') {
          onProgress({
            downloaded: total || downloaded,
            total: total || downloaded,
            percentage: 100,
          });
        }
      });

      if (onProgress) {
        onProgress({
          downloaded: total || 100,
          total: total || 100,
          percentage: 100,
        });
      }

      await update.install();
      await relaunchFn();
    } catch (error) {
      console.error('Failed to download/install verified update:', error);
      throw error;
    }
  }

  async getCurrentVersion(): Promise<string> {
    return getVersion();
  }

  wasCheckedRecently(): boolean {
    if (!this.lastCheckTime) return false;
    return Date.now() - this.lastCheckTime < this.CHECK_INTERVAL_MS;
  }
}

export const updateService = new UpdateService();
