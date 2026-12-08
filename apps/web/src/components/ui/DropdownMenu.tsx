import React from 'react';
import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu';

export const DropdownMenu = DropdownMenuPrimitive.Root;
export const DropdownMenuTrigger = DropdownMenuPrimitive.Trigger;

export function DropdownMenuContent({
  className = '',
  align = 'end',
  sideOffset = 6,
  collisionPadding = 12,
  children,
  ...props
}: DropdownMenuPrimitive.DropdownMenuContentProps) {
  return (
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.Content
        align={align}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        className={`z-[90] min-w-[180px] max-w-[calc(100vw-24px)] overflow-hidden rounded-2xl border border-white/70 dark:border-white/15 bg-white/88 dark:bg-[#1A1E2A]/90 backdrop-blur-2xl p-1 shadow-xl dark:shadow-black/50 ${className}`}
        {...props}
      >
        {children}
      </DropdownMenuPrimitive.Content>
    </DropdownMenuPrimitive.Portal>
  );
}

export function DropdownMenuItem({
  className = '',
  destructive = false,
  ...props
}: DropdownMenuPrimitive.DropdownMenuItemProps & { destructive?: boolean }) {
  return (
    <DropdownMenuPrimitive.Item
      className={`flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs sm:text-sm outline-none select-none cursor-pointer transition-colors data-[disabled]:opacity-40 data-[disabled]:pointer-events-none ${
        destructive
          ? 'text-[#FF3B30] dark:text-[#FF453A] data-[highlighted]:bg-[#FF3B30]/10 dark:data-[highlighted]:bg-[#FF453A]/15'
          : 'text-[#1D1D1F] dark:text-[#F5F5F7] data-[highlighted]:bg-[#007AFF]/12 dark:data-[highlighted]:bg-[#0A84FF]/20 data-[highlighted]:text-[#007AFF] dark:data-[highlighted]:text-[#0A84FF]'
      } ${className}`}
      {...props}
    />
  );
}

export function DropdownMenuSeparator({
  className = '',
  ...props
}: DropdownMenuPrimitive.DropdownMenuSeparatorProps) {
  return (
    <DropdownMenuPrimitive.Separator
      className={`my-1 h-px bg-slate-100 dark:bg-slate-700 ${className}`}
      {...props}
    />
  );
}
