import React from 'react';
import * as SelectPrimitive from '@radix-ui/react-select';
import { Check, ChevronDown } from 'lucide-react';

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
  ariaLabel,
}: AppSelectProps) {
  const internalValue = value === '' ? EMPTY_SENTINEL : value;
  const hasEmptyOption = options.some((o) => o.value === '');

  return (
    <SelectPrimitive.Root
      value={value === '' && !hasEmptyOption ? undefined : internalValue}
      onValueChange={(next) => onValueChange(next === EMPTY_SENTINEL ? '' : next)}
      disabled={disabled}
    >
      <SelectPrimitive.Trigger
        aria-label={ariaLabel}
        className={`inline-flex items-center justify-between gap-2 rounded-lg border border-slate-300 bg-white text-slate-900 transition-colors hover:border-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400 cursor-pointer min-w-0 ${
          size === 'sm' ? 'h-8 px-2.5 text-xs' : 'h-9 px-3 text-sm'
        } ${className}`}
      >
        <span className="truncate text-left flex-1 min-w-0">
          <SelectPrimitive.Value placeholder={placeholder} />
        </span>
        <SelectPrimitive.Icon asChild>
          <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>

      <SelectPrimitive.Portal>
        <SelectPrimitive.Content
          position="popper"
          sideOffset={4}
          className="z-[80] min-w-[var(--radix-select-trigger-width)] max-h-72 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg"
        >
          <SelectPrimitive.Viewport className="p-1 max-h-72 overflow-y-auto">
            {options.map((opt) => {
              const itemVal = opt.value === '' ? EMPTY_SENTINEL : opt.value;
              return (
                <SelectPrimitive.Item
                  key={itemVal}
                  value={itemVal}
                  disabled={opt.disabled}
                  className="relative flex items-center gap-2 rounded-lg py-1.5 pl-7 pr-3 text-xs sm:text-sm text-slate-800 outline-none select-none cursor-pointer data-[highlighted]:bg-indigo-50 data-[highlighted]:text-indigo-800 data-[disabled]:opacity-40 data-[disabled]:pointer-events-none"
                >
                  <span className="absolute left-2 flex h-3.5 w-3.5 items-center justify-center">
                    <SelectPrimitive.ItemIndicator>
                      <Check className="w-3.5 h-3.5 text-indigo-600" />
                    </SelectPrimitive.ItemIndicator>
                  </span>
                  <SelectPrimitive.ItemText>{opt.label}</SelectPrimitive.ItemText>
                </SelectPrimitive.Item>
              );
            })}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}
