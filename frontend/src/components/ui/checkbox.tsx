'use client';
// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import * as React from 'react';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface CheckboxProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'checked' | 'onChange'> {
  checked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
}

const Checkbox = React.forwardRef<HTMLInputElement, CheckboxProps>(
  ({ className, checked = false, onCheckedChange, disabled, id, ...props }, ref) => {
    return (
      <div className="relative inline-flex items-center">
        <input
          type="checkbox"
          id={id}
          ref={ref}
          checked={checked}
          disabled={disabled}
          onChange={(e) => onCheckedChange?.(e.target.checked)}
          className="sr-only"
          {...props}
        />
        <label
          htmlFor={id}
          className={cn(
            'flex h-4 w-4 shrink-0 cursor-pointer items-center justify-center rounded-sm border border-gray-300 transition-colors',
            'focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
            'disabled:cursor-not-allowed disabled:opacity-50',
            checked
              ? 'bg-blue-600 border-blue-600 text-white'
              : 'bg-white dark:bg-slate-800 dark:border-slate-600 hover:border-blue-400',
            className
          )}
        >
          {checked && <Check className="h-3 w-3 stroke-[3]" />}
        </label>
      </div>
    );
  }
);

Checkbox.displayName = 'Checkbox';

export { Checkbox };
