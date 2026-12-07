// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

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

export interface StartupUpdateCheckDeps {
  checkUpdate: (opts: { currentVersion: string; force: boolean }) => Promise<UpdateCheckResult>;
  sendDesktopNotification?: (notice: UpdateNoticeData) => Promise<void>;
  notifyOnStartup: boolean;
  notificationsEnabled: boolean;
  isSetupWizardActive: boolean;
  currentVersion: string;
  sessionTracker: { checked: boolean };
}

export async function runStartupUpdateCheck(
  deps: StartupUpdateCheckDeps
): Promise<UpdateNoticeData | null> {
  if (!deps.notifyOnStartup || deps.isSetupWizardActive || deps.sessionTracker.checked) {
    return null;
  }

  deps.sessionTracker.checked = true;

  try {
    const res = await deps.checkUpdate({
      currentVersion: deps.currentVersion,
      force: false,
    });

    if (res.status === 'update_available' && res.hasUpdate && res.latestVersion) {
      const notice: UpdateNoticeData = {
        version: res.latestVersion,
        currentVersion: deps.currentVersion,
        releaseName: res.releaseName || `Minomeet ${res.latestVersion}`,
        releaseUrl: res.releaseUrl,
        releaseNotes: res.releaseNotes || '',
        publishedAt: res.publishedAt,
      };

      if (deps.notificationsEnabled && deps.sendDesktopNotification) {
        try {
          await deps.sendDesktopNotification(notice);
        } catch {
          // Silently ignore desktop notification failures
        }
      }

      return notice;
    }
  } catch {
    // Offline, timeout, 403, 404, or malformed response: stay completely silent on startup
  }

  return null;
}

// Session-level tracker to ensure startup check runs at most once per session
const sessionChecked = { checked: false };

export function resetAutoUpdateNoticeSessionForTests() {
  sessionChecked.checked = false;
}

function detectSetupWizardActive(): boolean {
  if (typeof document !== 'undefined' && document.querySelector('.onboarding-flow')) {
    return true;
  }
  if (typeof localStorage !== 'undefined') {
    const completed = localStorage.getItem('minomeet_first_time_setup_completed');
    if (completed === 'false') return true;
  }
  return false;
}

async function sendTauriUpdateNotification(notice: UpdateNoticeData): Promise<void> {
  const { isPermissionGranted, requestPermission, sendNotification } = await import(
    '@tauri-apps/plugin-notification'
  );
  let granted = await isPermissionGranted();
  if (!granted) {
    const perm = await requestPermission();
    granted = perm === 'granted';
  }
  if (granted) {
    const cleanNew = String(notice.version).replace(/^v/i, '');
    const cleanCur = String(notice.currentVersion).replace(/^v/i, '');
    sendNotification({
      title: 'Minomeet Update Available',
      body: `Update available: v${cleanNew} (you have v${cleanCur})`,
    });
  }
}

export function useAutoUpdateNotice() {
  const { settings } = useMeeting();
  const { version: currentVersion, loading: versionLoading } = useAppVersion();
  const [notice, setNotice] = useState<UpdateNoticeData | null>(null);
  const autoHideTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (versionLoading) return;

    if (settings?.notifyOnStartup === false) {
      setNotice(null);
      return;
    }

    if (detectSetupWizardActive() || sessionChecked.checked) {
      return;
    }

    let cancelled = false;

    // Delay 3 seconds after UI & runtime version are ready, never blocking startup
    const timer = setTimeout(async () => {
      if (cancelled || detectSetupWizardActive()) return;
      const found = await runStartupUpdateCheck({
        checkUpdate: (opts) => api.checkUpdate(opts),
        sendDesktopNotification: sendTauriUpdateNotification,
        notifyOnStartup: settings?.notifyOnStartup !== false,
        notificationsEnabled: settings?.notifications !== false,
        isSetupWizardActive: detectSetupWizardActive(),
        currentVersion,
        sessionTracker: sessionChecked,
      });

      if (!cancelled && found) {
        setNotice(found);
      }
    }, 3000);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [settings?.notifyOnStartup, settings?.notifications, currentVersion, versionLoading]);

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
    setNotice(null);
  };

  return {
    notice,
    handleView,
    handleLater,
  };
}
