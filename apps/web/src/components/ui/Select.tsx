import React from 'react';
import * as SelectPrimitive from '@radix-ui/react-select';
import { Check, ChevronDown, ChevronUp } from 'lucide-react';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

interface AppSelectProps {
  value: string;
  onValueChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  size?: 'sm' | 'md';
  align?: 'start' | 'center' | 'end';
  ariaLabel?: string;
}

const EMPTY_SENTINEL = '__testfed_empty__';

export function AppSelect({
  value,
  onValueChange,
  options,
  placeholder,
  disabled = false,
  className = '',
  size = 'md',
  align = 'start',
  ariaLabel,
}: AppSelectProps) {
  const internalValue = value === '' ? EMPTY_SENTINEL : value;
  const hasEmptyOption = options.some((o) => o.value === '');
  const selectedOption = options.find((o) => o.value === value);

  return (
    <SelectPrimitive.Root
      value={value === '' && !hasEmptyOption ? undefined : internalValue}
      onValueChange={(next) => onValueChange(next === EMPTY_SENTINEL ? '' : next)}
      disabled={disabled}
    >
      <SelectPrimitive.Trigger
        aria-label={ariaLabel}
        title={selectedOption?.label}
        className={`inline-flex items-center justify-between gap-2 rounded-xl border border-black/[0.10] dark:border-white/[0.12] bg-white/70 dark:bg-[#1C1C1E]/70 backdrop-blur-md text-[#1D1D1F] dark:text-[#F5F5F7] transition-colors hover:border-black/[0.18] dark:hover:border-white/[0.22] focus:outline-none focus:ring-2 focus:ring-[#007AFF]/50 dark:focus:ring-[#0A84FF]/50 disabled:cursor-not-allowed disabled:bg-black/[0.04] dark:disabled:bg-white/[0.04] disabled:text-[#86868B] dark:disabled:text-[#8E8E93] cursor-pointer min-w-0 ${
          size === 'sm' ? 'h-8 px-2.5 text-xs' : 'h-9 px-3 text-sm'
        } ${className}`}
      >
        <span className="truncate text-left flex-1 min-w-0">
          <SelectPrimitive.Value placeholder={placeholder} />
        </span>
        <SelectPrimitive.Icon asChild>
          <ChevronDown className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>

      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          position="popper"
          align={align}
          sideOffset={4}
          collisionPadding={12}
          className="z-[90] min-w-[var(--radix-select-trigger-width)] max-w-[min(22rem,calc(100vw-24px))] max-h-[min(16rem,var(--radix-select-content-available-height))] flex flex-col overflow-hidden rounded-2xl border border-white/70 dark:border-white/15 bg-white/88 dark:bg-[#1A1E2A]/90 backdrop-blur-2xl shadow-xl dark:shadow-black/50"
        >
          <SelectPrimitive.ScrollUpButton className="flex items-center justify-center py-1 text-slate-400 bg-white dark:bg-slate-800 cursor-default">
            <ChevronUp className="w-3.5 h-3.5" />
          </SelectPrimitive.ScrollUpButton>
          <SelectPrimitive.Viewport className="p-1 overflow-y-auto flex-1">
            {options.map((opt) => {
              const itemVal = opt.value === '' ? EMPTY_SENTINEL : opt.value;
              return (
                <SelectPrimitive.Item
                  key={itemVal}
                  value={itemVal}
                  disabled={opt.disabled}
                  className="relative flex items-start gap-2 rounded-lg py-1.5 pl-7 pr-3 text-xs sm:text-sm text-slate-800 dark:text-slate-100 outline-none select-none cursor-pointer data-[highlighted]:bg-indigo-50 dark:data-[highlighted]:bg-indigo-500/20 data-[highlighted]:text-indigo-800 dark:data-[highlighted]:text-indigo-200 data-[disabled]:opacity-40 data-[disabled]:pointer-events-none whitespace-normal break-words leading-snug"
                >
                  <span className="absolute left-2 top-2 flex h-3.5 w-3.5 items-center justify-center">
                    <SelectPrimitive.ItemIndicator>
                      <Check className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                    </SelectPrimitive.ItemIndicator>
                  </span>
                  <SelectPrimitive.ItemText>{opt.label}</SelectPrimitive.ItemText>
                </SelectPrimitive.Item>
              );
            })}
          </SelectPrimitive.Viewport>
          <SelectPrimitive.ScrollDownButton className="flex items-center justify-center py-1 text-slate-400 bg-white dark:bg-slate-800 cursor-default">
            <ChevronDown className="w-3.5 h-3.5" />
          </SelectPrimitive.ScrollDownButton>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
