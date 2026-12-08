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
      className={`w-full resize-none overflow-y-auto rounded-xl border border-black/[0.10] dark:border-white/[0.12] bg-white/70 dark:bg-[#1C1C1E]/70 backdrop-blur-md px-3 py-2 text-sm text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] dark:placeholder:text-[#8E8E93] focus:outline-none focus:ring-2 focus:ring-[#007AFF]/50 dark:focus:ring-[#0A84FF]/50 disabled:bg-black/[0.04] dark:disabled:bg-white/[0.04] disabled:text-[#86868B] dark:disabled:text-[#8E8E93] ${className}`}
      {...props}
    />
  );
}
