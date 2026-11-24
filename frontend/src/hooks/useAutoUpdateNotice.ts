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

// Session-level tracker to ensure notice is shown only once per version per session
const sessionShownVersions = new Set<string>();

export function useAutoUpdateNotice() {
  const { settings, updateSettings, openModal } = useMeeting();
  const { version: currentVersion } = useAppVersion();
  const [notice, setNotice] = useState<UpdateNoticeData | null>(null);
  const checkInitiatedRef = useRef(false);

  useEffect(() => {
    // 1. Only proceed if setting is ON (default ON unless explicitly false)
    if (settings?.notifyOnStartup === false) {
      setNotice(null);
      return;
    }

    if (checkInitiatedRef.current) return;
    checkInitiatedRef.current = true;

    // 2. Delay 3 seconds after UI is ready, never blocking startup
    const timer = setTimeout(async () => {
      try {
        const lastChecked = settings?.lastCheckedAt || 0;
        const SIX_HOURS = 6 * 60 * 60 * 1000;
        const shouldFetchNetwork = Date.now() - lastChecked > SIX_HOURS;

        // If less than 6 hours since last check, do not make network calls
        if (!shouldFetchNetwork) {
          // If we previously recorded a latest version that is newer and not dismissed,
          // we can check if it needs to be shown
          if (
            settings?.lastSeenLatest &&
            settings.lastSeenLatest !== settings?.dismissedVersion &&
            !sessionShownVersions.has(settings.lastSeenLatest)
          ) {
            const isNewer = (await import('../utils/semver')).isNewerVersion(settings.lastSeenLatest, currentVersion);
            if (isNewer) {
              sessionShownVersions.add(settings.lastSeenLatest);
              setNotice({
                version: settings.lastSeenLatest,
                currentVersion,
                releaseName: `Minomeet ${settings.lastSeenLatest}`,
                releaseUrl: `https://github.com/shareefmx/Minomeet-Desktop-Application/releases/tag/${settings.lastSeenLatest}`,
                releaseNotes: ''
              });
            }
          }
          return;
        }

        // Perform unauthenticated GitHub releases check
        const res: UpdateCheckResult = await api.checkUpdate({
          currentVersion,
          force: false
        });

        // Store lastCheckedAt & lastSeenLatest in settings
        updateSettings({
          lastCheckedAt: Date.now(),
          lastSeenLatest: res.latestVersion || currentVersion
        });

        // If newer version found and not dismissed
        if (
          res.status === 'update_available' &&
          res.hasUpdate &&
          res.latestVersion !== settings?.dismissedVersion
        ) {
          if (!sessionShownVersions.has(res.latestVersion)) {
            sessionShownVersions.add(res.latestVersion);

            setNotice({
              version: res.latestVersion,
              currentVersion,
              releaseName: res.releaseName || `Minomeet ${res.latestVersion}`,
              releaseUrl: res.releaseUrl,
              releaseNotes: res.releaseNotes || '',
              publishedAt: res.publishedAt
            });

            // Send desktop notification if Notifications setting is ON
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
                // Silently fallback if notification plugin unavailable
              }
            }
          }
        }
      } catch {
        // Offline or any error: stay silent, no crash, no toast
      }
    }, 3000);

    return () => clearTimeout(timer);
  }, [settings?.notifyOnStartup, settings?.lastCheckedAt, settings?.dismissedVersion, currentVersion]);

  const handleDownload = () => {
    if (notice?.releaseUrl && isSafeGithubUrl(notice.releaseUrl)) {
      api.openExternalUrl(notice.releaseUrl);
    }
  };

  const handleViewReleaseNotes = () => {
    openModal('about');
  };

  const handleRemindLater = () => {
    // Dismiss notice for this session only
    setNotice(null);
  };

  const handleSkipVersion = () => {
    if (notice?.version) {
      updateSettings({ dismissedVersion: notice.version });
    }
    setNotice(null);
  };

  return {
    notice,
    handleDownload,
    handleViewReleaseNotes,
    handleRemindLater,
    handleSkipVersion
  };
}
