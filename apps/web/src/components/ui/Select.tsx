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
        className={`inline-flex items-center justify-between gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 transition-colors hover:border-slate-400 dark:hover:border-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:cursor-not-allowed disabled:bg-slate-50 dark:disabled:bg-slate-800/60 disabled:text-slate-400 dark:disabled:text-slate-500 cursor-pointer min-w-0 ${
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
          className="z-[90] min-w-[var(--radix-select-trigger-width)] max-w-[min(22rem,calc(100vw-24px))] max-h-[min(16rem,var(--radix-select-content-available-height))] flex flex-col overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 shadow-lg dark:shadow-black/50"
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
