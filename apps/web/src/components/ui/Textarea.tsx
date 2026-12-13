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
      className={`w-full resize-none overflow-y-auto rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)] backdrop-blur-md px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/40 disabled:bg-[var(--surface-subtle)] disabled:text-[var(--text-muted)] ${className}`}
      {...props}
    />
  );
}
