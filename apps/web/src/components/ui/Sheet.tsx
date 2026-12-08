import React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';

interface SheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  headerActions?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
}

export function Sheet({
  open,
  onOpenChange,
  title,
  subtitle,
  headerActions,
  footer,
  children,
}: SheetProps) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-[60] bg-slate-900/35 dark:bg-black/60 backdrop-blur-xs" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed inset-y-0 right-0 z-[65] w-full sm:max-w-2xl bg-white/88 dark:bg-[#161A26]/90 backdrop-blur-2xl shadow-2xl border-l border-white/70 dark:border-white/15 flex flex-col focus:outline-none"
        >
          <div className="px-4 sm:px-6 py-3.5 border-b border-black/[0.08] dark:border-white/[0.10] flex items-start justify-between gap-3 shrink-0 bg-white/40 dark:bg-white/[0.03]">
            <div className="min-w-0 flex-1 space-y-1">
              {subtitle && <div className="flex flex-wrap items-center gap-1.5">{subtitle}</div>}
              <DialogPrimitive.Title className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 break-words">
                {title}
              </DialogPrimitive.Title>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {headerActions}
              <DialogPrimitive.Close
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                aria-label="Close"
              >
                <X className="w-5 h-5" />
              </DialogPrimitive.Close>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">{children}</div>

          {footer && (
            <div className="px-4 sm:px-6 py-3 border-t border-black/[0.08] dark:border-white/[0.10] bg-black/[0.02] dark:bg-white/[0.03] flex items-center justify-end gap-2 shrink-0">
              {footer}
            </div>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
