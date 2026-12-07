// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React from 'react';
import { Check, Loader2, AlertCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import type { PermissionRowProps } from '@/types/onboarding';

export function PermissionRow({ icon, title, description, status, isPending = false, onAction }: PermissionRowProps) {
  const isAuthorized = status === 'authorized';
  const isDenied = status === 'denied';
  const isChecking = isPending;

  const getButtonText = () => {
    if (isChecking) return 'Checking...';
    if (isDenied) return 'Settings';
    return 'Enable';
  };

  return (
    <div className="flex items-center justify-between p-4 transition-colors">
      {/* Left side: Icon + Info */}
      <div className="flex items-center gap-3.5 flex-1 min-w-0">
        {/* Icon */}
        <div className="w-10 h-10 rounded-full bg-gray-100 flex items-center justify-center text-gray-700 flex-shrink-0">
          {icon}
        </div>

        {/* Title + Description */}
        <div className="min-w-0 flex-1">
          <div className="font-semibold text-sm text-gray-900">{title}</div>
          <div className="text-xs text-gray-400 mt-0.5">
            {isAuthorized ? (
              <span className="text-emerald-600 font-medium">Access Granted</span>
            ) : isDenied ? (
              <span className="text-red-500 font-medium flex items-center gap-1">
                <AlertCircle className="w-3 h-3 inline" />
                Access Denied - Grant in System Settings
              </span>
            ) : (
              <span>{description}</span>
            )}
          </div>
        </div>
      </div>

      {/* Right side: Action button or checkmark matching reference image */}
      <div className="flex items-center gap-2 flex-shrink-0 ml-3">
        {!isAuthorized ? (
          <Button
            variant="outline"
            size="sm"
            onClick={onAction}
            disabled={isChecking}
            className={cn(
              "h-8 px-4 text-xs font-medium rounded-lg shadow-2xs cursor-pointer",
              isDenied
                ? "border-red-300 text-red-600 hover:bg-red-50"
                : "border-gray-300 text-gray-700 bg-white hover:bg-gray-50"
            )}
          >
            {isChecking && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
            {getButtonText()}
          </Button>
        ) : (
          <div className="w-6 h-6 rounded-full bg-emerald-50 border border-emerald-300 flex items-center justify-center text-emerald-600">
            <Check className="w-3.5 h-3.5 stroke-[2.5]" />
          </div>
        )}
      </div>
    </div>
  );
}
