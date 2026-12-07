// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Check } from 'lucide-react';
import {
  coerceSelectableDirection,
  computePopoverPosition,
  PopoverPositionResult,
  SELECTABLE_INTERPRETER_MODES,
  SelectableInterpreterMode,
} from '../../types/interpreter';

interface ModePortalDropdownProps {
  value: SelectableInterpreterMode | string;
  onChange: (next: SelectableInterpreterMode) => void;
  ariaLabel?: string;
}

export const ModePortalDropdown: React.FC<ModePortalDropdownProps> = ({
  value,
  onChange,
  ariaLabel = 'Translation Direction',
}) => {
  const safeVal = coerceSelectableDirection(value);
  const selected =
    SELECTABLE_INTERPRETER_MODES.find((m) => m.value === safeVal) ||
    SELECTABLE_INTERPRETER_MODES[0];

  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number>(() =>
    Math.max(0, SELECTABLE_INTERPRETER_MODES.findIndex((m) => m.value === safeVal))
  );
  const [pos, setPos] = useState<PopoverPositionResult | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const updatePosition = () => {
    if (!triggerRef.current || typeof window === 'undefined') return;
    const rect = triggerRef.current.getBoundingClientRect();
    setPos(
      computePopoverPosition(
        {
          top: rect.top,
          left: rect.left,
          bottom: rect.bottom,
          width: rect.width,
        },
        { width: window.innerWidth, height: window.innerHeight }
      )
    );
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((i) => (i + 1) % SELECTABLE_INTERPRETER_MODES.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex(
          (i) => (i - 1 + SELECTABLE_INTERPRETER_MODES.length) % SELECTABLE_INTERPRETER_MODES.length
        );
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        const choice = SELECTABLE_INTERPRETER_MODES[activeIndex];
        if (choice) {
          onChange(choice.value);
          setOpen(false);
          triggerRef.current?.focus();
        }
      }
    };
    const handleReposition = () => updatePosition();

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKey, true);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKey, true);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open, activeIndex, onChange]);

  const portalRoot = typeof document !== 'undefined' ? document.body : null;

  return (
    <div className="space-y-1">
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        data-testid="mode-dropdown-trigger"
        onClick={() => {
          setActiveIndex(
            Math.max(0, SELECTABLE_INTERPRETER_MODES.findIndex((m) => m.value === safeVal))
          );
          setOpen((v) => !v);
        }}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-[#d6dbe2] bg-white text-sm text-left text-[#111827] hover:border-[#93c5fd] focus:outline-none focus:border-[#2563eb] focus:ring-1 focus:ring-[#2563eb] cursor-pointer"
      >
        <span className="truncate font-medium">{selected.label}</span>
        <ChevronDown
          className={`w-4 h-4 shrink-0 text-[#6b7280] transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>
      <p data-testid="mode-selected-description" className="text-[11px] text-[#6b7280] leading-snug">
        {selected.shortDescription}
      </p>

      {open &&
        pos &&
        portalRoot &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label={ariaLabel}
            data-testid="mode-dropdown-popover"
            data-placement={pos.placement}
            style={{
              position: 'fixed',
              top: `${pos.top}px`,
              left: `${pos.left}px`,
              width: `${pos.width}px`,
              maxHeight: `${pos.maxHeight}px`,
            }}
            className="z-[9999] overflow-y-auto rounded-xl border border-[#bfdbfe] bg-white shadow-xl p-1.5 space-y-1"
          >
            {SELECTABLE_INTERPRETER_MODES.map((opt, idx) => {
              const isSelected = opt.value === safeVal;
              const isFocused = idx === activeIndex;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  data-testid={`mode-option-${opt.value}`}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                    triggerRef.current?.focus();
                  }}
                  className={`w-full text-left px-2.5 py-2 rounded-lg transition cursor-pointer flex items-start justify-between gap-2 ${
                    isSelected
                      ? 'bg-[#eff6ff] text-[#1e3a8a]'
                      : isFocused
                      ? 'bg-[#f8fafc] text-[#111827]'
                      : 'text-[#111827] hover:bg-[#f8fafc]'
                  }`}
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-xs font-semibold">{opt.label}</div>
                    <div className="text-[11px] text-[#6b7280] leading-snug">{opt.optionDescription}</div>
                  </div>
                  {isSelected && <Check className="w-4 h-4 shrink-0 text-[#2563eb] mt-0.5" />}
                </button>
              );
            })}
          </div>,
          portalRoot
        )}
    </div>
  );
};
