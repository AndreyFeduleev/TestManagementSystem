import React from 'react';

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  uiSize?: 'sm' | 'md';
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ uiSize = 'md', className = '', ...props }, ref) => (
    <input
      ref={ref}
      className={`w-full min-w-0 rounded-xl border border-black/[0.10] dark:border-white/[0.12] bg-white/70 dark:bg-[#1C1C1E]/70 backdrop-blur-md text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] dark:placeholder:text-[#8E8E93] transition-colors focus:outline-none focus:ring-2 focus:ring-[#007AFF]/50 dark:focus:ring-[#0A84FF]/50 disabled:bg-black/[0.04] dark:disabled:bg-white/[0.04] disabled:text-[#86868B] dark:disabled:text-[#8E8E93] ${
        uiSize === 'sm' ? 'h-8 px-2.5 text-xs' : 'h-9 px-3 text-sm'
      } ${className}`}
      {...props}
    />
  ),
);
Input.displayName = 'Input';
