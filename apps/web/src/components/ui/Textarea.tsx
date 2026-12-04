import React, { useLayoutEffect, useRef } from 'react';

interface AutoTextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  minHeightPx?: number;
  maxHeightPx?: number;
}

/**
 * Auto-growing textarea with resize disabled so users cannot crush it below 1–2 lines
 * or stretch it past maxHeightPx (switches cleanly to vertical scroll beyond maxHeightPx).
 */
export function AutoTextarea({
  minHeightPx = 72,
  maxHeightPx = 200,
  className = '',
  value,
  onChange,
  ...props
}: AutoTextareaProps) {
  const ref = useRef<HTMLTextAreaElement | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(Math.max(el.scrollHeight, minHeightPx), maxHeightPx);
    el.style.height = `${nextHeight}px`;
  }, [value, minHeightPx, maxHeightPx]);

  return (
    <textarea
      ref={ref}
      value={value}
      onChange={onChange}
      style={{ minHeight: `${minHeightPx}px`, maxHeight: `${maxHeightPx}px` }}
      className={`w-full resize-none overflow-y-auto rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:bg-slate-50 dark:disabled:bg-slate-800/60 disabled:text-slate-500 dark:disabled:text-slate-400 ${className}`}
      {...props}
    />
  );
}
