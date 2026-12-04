import React from 'react';
import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu';

export const DropdownMenu = DropdownMenuPrimitive.Root;
export const DropdownMenuTrigger = DropdownMenuPrimitive.Trigger;

export function DropdownMenuContent({
  className = '',
  align = 'end',
  sideOffset = 6,
  children,
  ...props
}: DropdownMenuPrimitive.DropdownMenuContentProps) {
  return (
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.Content
        align={align}
        sideOffset={sideOffset}
        className={`z-[80] min-w-[180px] overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-lg ${className}`}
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
          ? 'text-rose-700 data-[highlighted]:bg-rose-50'
          : 'text-slate-700 data-[highlighted]:bg-indigo-50 data-[highlighted]:text-indigo-800'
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
      className={`my-1 h-px bg-slate-100 ${className}`}
      {...props}
    />
  );
}
