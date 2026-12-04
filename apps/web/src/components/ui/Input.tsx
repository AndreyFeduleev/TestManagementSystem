import React from 'react';

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  uiSize?: 'sm' | 'md';
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ uiSize = 'md', className = '', ...props }, ref) => (
    <input
      ref={ref}
      className={`w-full min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500 disabled:bg-slate-50 dark:disabled:bg-slate-800/60 disabled:text-slate-400 dark:disabled:text-slate-500 ${
        uiSize === 'sm' ? 'h-8 px-2.5 text-xs' : 'h-9 px-3 text-sm'
      } ${className}`}
      {...props}
    />
  ),
);
Input.displayName = 'Input';
