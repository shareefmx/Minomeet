import React, { forwardRef } from 'react';
import { ChevronDown } from 'lucide-react';

export type ToolbarButtonVariant = 'default' | 'primary' | 'active' | 'danger' | 'purple' | 'navy';

export interface ToolbarButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ToolbarButtonVariant;
  icon?: React.ReactNode;
  iconOnly?: boolean;
  hasDot?: boolean;
  tooltip?: string;
  chevron?: boolean;
}

export const ToolbarButton = forwardRef<HTMLButtonElement, ToolbarButtonProps>(
  (
    {
      variant = 'default',
      icon,
      iconOnly = false,
      hasDot = false,
      tooltip,
      chevron = false,
      children,
      className = '',
      disabled,
      title,
      type = 'button',
      ...props
    },
    ref
  ) => {
    const isPrimary = variant === 'primary' || variant === 'active';
    const isDanger = variant === 'danger';
    const isPurple = variant === 'purple';
    const isNavy = variant === 'navy';

    // Base spec: height 40px (h-10), rounded-xl, border 1px #e5e7eb, shadow-xs, text-sm font-semibold text-[#374151]
    const baseClasses =
      'group inline-flex items-center justify-between h-10 rounded-xl text-xs sm:text-sm font-semibold shadow-xs transition cursor-pointer select-none shrink-0 disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563eb]/40';

    // Default padding classes: px-3.5 gap-2 (compact responsive fallback if overridden or tight container)
    const paddingClasses = iconOnly ? 'w-10 px-0' : (className.includes('px-') ? '' : 'px-2 sm:px-3.5 gap-1.5 sm:gap-2');

    const variantClasses = isDanger
      ? 'bg-white dark:bg-neutral-800 border border-red-200 dark:border-red-900/50 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30'
      : isPrimary
      ? 'bg-[#eff6ff] dark:bg-blue-950/40 border border-[#bfdbfe] dark:border-blue-800 text-[#1d4ed8] dark:text-blue-300 hover:bg-[#dbeafe] hover:border-[#93c5fd]'
      : isPurple
      ? 'bg-[#faf5ff] dark:bg-purple-950/40 border border-[#e9d5ff] dark:border-purple-800 text-[#7e22ce] dark:text-purple-300 hover:bg-[#f3e8ff] hover:border-[#d8b4fe]'
      : isNavy
      ? 'bg-[#0f172a] dark:bg-slate-900 border border-[#0f172a] dark:border-slate-800 text-white hover:bg-[#1e293b] hover:border-[#1e293b]'
      : 'bg-white dark:bg-neutral-800 border border-[#e5e7eb] dark:border-neutral-700 text-[#374151] dark:text-neutral-200 hover:bg-[#f9fafb] dark:hover:bg-neutral-700 hover:border-[#cbd5e1]';

    return (
      <button
        ref={ref}
        type={type}
        disabled={disabled}
        title={tooltip || title}
        aria-label={iconOnly && typeof children === 'string' ? children : props['aria-label'] || tooltip || title}
        className={`${baseClasses} ${paddingClasses} ${variantClasses} ${className}`}
        {...props}
      >
        <div className={`flex items-center gap-1.5 sm:gap-2 min-w-0 ${chevron ? 'truncate flex-1 text-left' : 'justify-center w-full'}`}>
          {icon && (
            <span className="flex-none flex items-center justify-center [&>svg]:w-3.5 sm:[&>svg]:w-4 [&>svg]:h-3.5 sm:[&>svg]:h-4">
              {icon}
            </span>
          )}
          {!iconOnly && children && (
            <span className="truncate flex items-center gap-1 sm:gap-1.5 min-w-0">
              {children}
              {hasDot && <span className="w-1.5 h-1.5 rounded-full bg-[#2563eb] inline-block animate-pulse" />}
            </span>
          )}
        </div>
        {chevron && !iconOnly && (
          <ChevronDown className="w-3 sm:w-3.5 h-3 sm:h-3.5 text-[#94a3b8] flex-none ml-1 sm:ml-1.5 group-hover:text-gray-600 dark:group-hover:text-neutral-300 transition-colors" aria-hidden="true" />
        )}
      </button>
    );
  }
);

ToolbarButton.displayName = 'ToolbarButton';

export interface ToolbarSelectProps extends Omit<ToolbarButtonProps, 'chevron'> {
  label: React.ReactNode;
  isOpen?: boolean;
  chevron?: boolean;
}

export const ToolbarSelect = forwardRef<HTMLButtonElement, ToolbarSelectProps>(
  ({ label, isOpen = false, iconOnly = false, chevron = true, ...props }, ref) => {
    return (
      <ToolbarButton
        ref={ref}
        chevron={!iconOnly && chevron}
        iconOnly={iconOnly}
        aria-haspopup="true"
        aria-expanded={isOpen}
        {...props}
      >
        {label}
      </ToolbarButton>
    );
  }
);

ToolbarSelect.displayName = 'ToolbarSelect';

