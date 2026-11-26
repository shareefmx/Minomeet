import { useState, useEffect, useRef } from 'react';
import { useMeeting } from '../context/MeetingContext';
import { api, UpdateCheckResult } from '../services/api';
import { useAppVersion } from './useAppVersion';
import { isSafeGithubUrl } from '../config/app';

export interface UpdateNoticeData {
  version: string;
  currentVersion: string;
  releaseName: string;
  releaseUrl: string;
  releaseNotes: string;
  publishedAt?: string;
}

// Session-level tracker to ensure notice is shown at most once per session
let sessionChecked = false;

export function useAutoUpdateNotice() {
  const { settings } = useMeeting();
  const { version: currentVersion } = useAppVersion();
  const [notice, setNotice] = useState<UpdateNoticeData | null>(null);
  const autoHideTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    // 1. Only proceed if setting is ON (default ON unless explicitly false)
    if (settings?.notifyOnStartup === false) {
      setNotice(null);
      return;
    }

    // 2. Only run once at app start per session
    if (sessionChecked) return;
    sessionChecked = true;

    // 3. Delay 3 seconds after UI is ready, never blocking startup
    const timer = setTimeout(async () => {
      try {
        const res: UpdateCheckResult = await api.checkUpdate({
          currentVersion,
          force: false
        });

        // If newer version found, show update notice toast
        if (res.status === 'update_available' && res.hasUpdate && res.latestVersion) {
          setNotice({
            version: res.latestVersion,
            currentVersion,
            releaseName: res.releaseName || `Minomeet ${res.latestVersion}`,
            releaseUrl: res.releaseUrl,
            releaseNotes: res.releaseNotes || '',
            publishedAt: res.publishedAt
          });

          // Send desktop notification only if global Notifications setting is ON
          if (settings?.notifications !== false) {
            try {
              const { isPermissionGranted, requestPermission, sendNotification } = await import('@tauri-apps/plugin-notification');
              let granted = await isPermissionGranted();
              if (!granted) {
                const perm = await requestPermission();
                granted = perm === 'granted';
              }
              if (granted) {
                sendNotification({
                  title: 'Minomeet Update Available',
                  body: `Minomeet ${res.latestVersion} is available (you have ${currentVersion}).`
                });
              }
            } catch {
              // Silently fallback if notification plugin is unavailable
            }
          }
        }
      } catch {
        // Offline or any error: stay silent, no crash, no toast
      }
    }, 3000);

    return () => clearTimeout(timer);
  }, [settings?.notifyOnStartup, currentVersion]);

  // Auto-hide after 12 seconds
  useEffect(() => {
    if (!notice) return;
    autoHideTimerRef.current = setTimeout(() => {
      setNotice(null);
    }, 12000);

    return () => {
      if (autoHideTimerRef.current) {
        clearTimeout(autoHideTimerRef.current);
      }
    };
  }, [notice]);

  const handleView = () => {
    if (notice?.releaseUrl && isSafeGithubUrl(notice.releaseUrl)) {
      api.openExternalUrl(notice.releaseUrl);
    }
    setNotice(null);
  };

  const handleLater = () => {
    // Dismiss notice for this session
    setNotice(null);
  };

  return {
    notice,
    handleView,
    handleLater
  };
}
