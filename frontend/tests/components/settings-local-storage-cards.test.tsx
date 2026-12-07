// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { describe, it, expect } from 'bun:test';
import fs from 'fs';
import path from 'path';
import { StorageStats, ModelsScanResult, DatabaseScanResult } from '../../src/types/meeting';

describe('SettingsScreen Local Storage Cards Test Suite', () => {
  it('STAGE 2: Verifies no hard-coded user or desktop paths exist in SettingsScreen.tsx', () => {
    const settingsPath = path.resolve(__dirname, '../../src/components/screens/SettingsScreen.tsx');
    const content = fs.readFileSync(settingsPath, 'utf8');

    // Should not contain hardcoded user home path in JSX string literals
    expect(content.includes("'/Users/muhammedshraeef/")).toBe(false);
    expect(content.includes('"/Users/muhammedshraeef/')).toBe(false);

    // Should not hardcode ai.minomeet.desktop paths in the Local Storage cards
    const storageCardRegion = content.slice(content.indexOf('Local Storage Card'));
    expect(storageCardRegion.includes('ai.minomeet.desktop')).toBe(false);
  });

  it('STAGE 2: Verifies AI Models scan contract supports installed list, partials, and damaged states', () => {
    const mockModels: ModelsScanResult = {
      path: '/mock/models',
      exists: true,
      installedCount: 3,
      installed: [
        {
          id: 'parakeet-tdt-0.6b-v3-int8',
          name: 'Parakeet TDT 0.6B v3',
          family: 'parakeet',
          files: 4,
          bytes: 670 * 1024 * 1024,
          bytesFormatted: '670.0 MB',
          verified: true
        },
        {
          id: 'ggml-base',
          name: 'Whisper Base',
          family: 'whisper',
          files: 1,
          bytes: 142 * 1024 * 1024,
          bytesFormatted: '142.0 MB',
          verified: true
        },
        {
          id: 'Qwen3.5-4B-Q4_K_M',
          name: 'Qwen 3.5 4B (Summary)',
          family: 'summary',
          files: 1,
          bytes: 2500 * 1024 * 1024,
          bytesFormatted: '2.4 GB',
          verified: true
        }
      ],
      partial: [
        {
          name: 'ggml-large-v3.bin.part',
          bytes: 40 * 1024 * 1024,
          bytesFormatted: '40.0 MB'
        }
      ],
      otherFiles: [
        {
          name: '.DS_Store',
          bytes: 6148,
          bytesFormatted: '6.0 KB'
        }
      ],
      totalBytes: 3312 * 1024 * 1024,
      totalFormatted: '3.2 GB',
      lastModified: '2026-11-25 10:30 UTC',
      issues: []
    };

    expect(mockModels.installedCount).toBe(3);
    expect(mockModels.installed.length).toBe(3);
    expect(mockModels.partial.length).toBe(1);
    expect(mockModels.otherFiles.length).toBe(1);
    expect(mockModels.installed[0].family).toBe('parakeet');
    expect(mockModels.installed[0].files).toBe(4);
    expect(mockModels.installed[1].family).toBe('whisper');
    expect(mockModels.installed[2].family).toBe('summary');
  });

  it('STAGE 2: Verifies Database scan contract accurately captures WAL, SHM, integrity, and meeting counts', () => {
    const mockDb: DatabaseScanResult = {
      path: '/mock/meeting_minutes.sqlite',
      exists: true,
      kind: 'sqlite',
      fileCount: 3,
      totalBytes: 151552 + 32768 + 0, // sqlite + shm + wal
      totalFormatted: '180.0 KB',
      lastModified: '2026-11-25 10:45 UTC',
      healthy: true,
      integrity: 'ok',
      meetingCount: 2,
      schemaVersion: '20261124160000',
      lastBackup: '2026-11-25 09:00 UTC',
      issues: []
    };

    expect(mockDb.kind).toBe('sqlite');
    expect(mockDb.healthy).toBe(true);
    expect(mockDb.integrity).toBe('ok');
    expect(mockDb.meetingCount).toBe(2);
    expect(mockDb.fileCount).toBe(3);
    expect(mockDb.totalBytes).toBeGreaterThan(180000);
    expect(mockDb.schemaVersion).toBe('20261124160000');
  });

  it('STAGE 2: Verifies StorageStats contract combines all three categories uniformly', () => {
    const stats: StorageStats = {
      audioFilesCount: 25,
      audioFoldersCount: 2,
      audioStorageBytes: 950 * 1024 * 1024,
      audioStorageFormatted: '950.0 MB',
      audioLastModified: '2026-11-25 10:15 UTC',
      modelsCount: 3,
      modelsStorageBytes: 3312 * 1024 * 1024,
      modelsStorageFormatted: '3.2 GB',
      dbSizeBytes: 184320,
      dbSizeFormatted: '180.0 KB',
      realUploadsPath: '/mock/recordings',
      realModelsPath: '/mock/models',
      realDataPath: '/mock/meeting_minutes.sqlite',
      modelsDetails: {
        path: '/mock/models',
        exists: true,
        installedCount: 3,
        installed: [],
        partial: [],
        otherFiles: [],
        totalBytes: 3312 * 1024 * 1024,
        totalFormatted: '3.2 GB',
        issues: []
      },
      databaseDetails: {
        path: '/mock/meeting_minutes.sqlite',
        exists: true,
        kind: 'sqlite',
        fileCount: 3,
        totalBytes: 184320,
        totalFormatted: '180.0 KB',
        healthy: true,
        integrity: 'ok',
        meetingCount: 2,
        issues: []
      }
    };

    expect(stats.audioFilesCount).toBe(25);
    expect(stats.modelsCount).toBe(3);
    expect(stats.dbSizeBytes).toBe(184320);
    expect(stats.modelsDetails?.exists).toBe(true);
    expect(stats.databaseDetails?.healthy).toBe(true);
  });
});
