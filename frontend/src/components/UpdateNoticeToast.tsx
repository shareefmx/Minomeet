// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { useAutoUpdateNotice } from '../hooks/useAutoUpdateNotice';
import { AppLogo } from './common/AppLogo';
import { X, ExternalLink } from 'lucide-react';

export const UpdateNoticeToast: React.FC = () => {
  const { notice, handleView, handleLater } = useAutoUpdateNotice();

  if (!notice) return null;

  const newVer = String(notice.version).replace(/^v/i, '');
  const curVer = String(notice.currentVersion).replace(/^v/i, '');

  return (
    <div
      role="alert"
      aria-live="polite"
      className="fixed bottom-5 right-5 z-40 max-w-sm w-full bg-white rounded-2xl border border-[#e5e7eb] shadow-xl p-4 animate-in fade-in slide-in-from-bottom-3 duration-300 font-sans"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <AppLogo
            size="md"
            className="rounded-xl flex-shrink-0 mt-0.5 shadow-2xs"
          />
          <div className="min-w-0 space-y-1">
            <h4 className="text-xs font-bold text-[#111827] tracking-tight">
              Update available: v{newVer} <span className="text-[#6b7280] font-normal">(you have v{curVer})</span>
            </h4>
            <p className="text-[11px] text-[#6b7280] leading-snug">
              A new release of Minomeet is ready on GitHub.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleLater}
          className="text-gray-400 hover:text-gray-600 p-1 rounded-lg hover:bg-gray-100 transition cursor-pointer flex-shrink-0"
          aria-label="Close update notice"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex items-center justify-end gap-2 mt-3 pt-2.5 border-t border-[#f3f4f6]">
        <button
          type="button"
          onClick={handleLater}
          className="px-3 py-1.5 text-xs font-semibold text-[#4b5563] hover:text-[#111827] hover:bg-gray-100 rounded-xl transition cursor-pointer"
        >
          Later
        </button>
        <button
          type="button"
          onClick={handleView}
          className="px-3.5 py-1.5 text-xs font-bold text-white bg-[#2563eb] hover:bg-[#1d4ed8] rounded-xl shadow-xs transition cursor-pointer inline-flex items-center gap-1.5 active:scale-95"
        >
          <span>View</span>
          <ExternalLink className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
};

export default UpdateNoticeToast;
