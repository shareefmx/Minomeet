// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import { useState, useEffect } from 'react';
import packageJson from '../../package.json';

export interface AppVersionState {
  version: string;
  displayVersion: string;
  isDev: boolean;
  gitCommit: string;
  loading: boolean;
}

export function formatDisplayVersion(version: string, isDev: boolean): string {
  const clean = String(version || '').replace(/^v/i, '').trim();
  if (!clean) return isDev ? 'v0.0.0-dev' : 'v0.0.0';
  return isDev ? `v${clean}-dev` : `v${clean}`;
}

export function useAppVersion(): AppVersionState {
  const [version, setVersion] = useState<string>(packageJson.version || '0.0.0');
  const [loading, setLoading] = useState(true);

  const gitCommit = process.env.NEXT_PUBLIC_GIT_COMMIT || '';
  const isDev = process.env.NODE_ENV === 'development';

  useEffect(() => {
    let mounted = true;

    const resolveVersion = async () => {
      try {
        const { isTauri } = await import('@tauri-apps/api/core');
        if (isTauri()) {
          const { getVersion } = await import('@tauri-apps/api/app');
          const v = await getVersion();
          if (mounted && v) {
            setVersion(v);
          }
        }
      } catch {
        // Fallback to packageJson.version
      } finally {
        if (mounted) setLoading(false);
      }
    };

    resolveVersion();
    return () => {
      mounted = false;
    };
  }, []);

  const displayVersion = formatDisplayVersion(version, isDev);

  return {
    version,
    displayVersion,
    isDev,
    gitCommit,
    loading,
  };
}
