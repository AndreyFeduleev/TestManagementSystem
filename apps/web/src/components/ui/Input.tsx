import React from 'react';

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  uiSize?: 'sm' | 'md';
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ uiSize = 'md', className = '', ...props }, ref) => (
    <input
      ref={ref}
      className={`w-full min-w-0 rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)] backdrop-blur-md text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/40 disabled:bg-[var(--surface-subtle)] disabled:text-[var(--text-muted)] ${
        uiSize === 'sm' ? 'h-8 px-2.5 text-xs' : 'h-9 px-3 text-sm'
      } ${className}`}
      {...props}
    />
  ),
);
Input.displayName = 'Input';
