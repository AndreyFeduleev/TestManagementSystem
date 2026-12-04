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
        className={`z-[90] min-w-[180px] max-w-[calc(100vw-24px)] overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-1 shadow-lg dark:shadow-black/50 ${className}`}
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
      className={`flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs sm:text-sm outline-none select-none cursor-pointer transition-colors data-[disabled]:opacity-40 data-[disabled]:pointer-events-none ${
        destructive
          ? 'text-rose-700 dark:text-rose-300 data-[highlighted]:bg-rose-50 dark:data-[highlighted]:bg-rose-500/15'
          : 'text-slate-700 dark:text-slate-200 data-[highlighted]:bg-indigo-50 dark:data-[highlighted]:bg-indigo-500/20 data-[highlighted]:text-indigo-800 dark:data-[highlighted]:text-indigo-200'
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
