import { useState, useEffect } from 'react';
import packageJson from '../../package.json';

export interface AppVersionState {
  version: string;        // e.g. "0.1.23"
  displayVersion: string; // e.g. "v0.1.23 (dev, c154ad4)" or "v0.1.23"
  isDev: boolean;
  gitCommit: string;
  loading: boolean;
}

export function useAppVersion(): AppVersionState {
  const [version, setVersion] = useState<string>(packageJson.version || '0.1.23');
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

  const displayVersion = isDev
    ? `v${version} (dev${gitCommit ? `, ${gitCommit}` : ''})`
    : `v${version}`;

  return {
    version,
    displayVersion,
    isDev,
    gitCommit,
    loading,
  };
}
