import React from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger' | 'success';
export type ButtonSize = 'xs' | 'sm' | 'md';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white border border-transparent shadow-[0_1px_2px_rgba(0,0,0,0.08)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.28)]',
  secondary:
    'bg-black/[0.05] dark:bg-white/[0.08] text-[var(--text-primary)] hover:bg-black/[0.09] dark:hover:bg-white/[0.13] border border-black/[0.06] dark:border-white/[0.10] backdrop-blur-md',
  outline:
    'bg-[var(--surface-card)] text-[var(--text-primary)] border border-[var(--border-default)] hover:bg-[var(--surface-elevated)] hover:border-[var(--border-strong)] backdrop-blur-md shadow-[0_1px_2px_rgba(0,0,0,0.03)]',
  ghost:
    'bg-transparent text-[var(--text-secondary)] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] hover:text-[var(--text-primary)] border border-transparent',
  danger:
    'bg-[var(--semantic-red)] hover:bg-[var(--semantic-red-hover)] text-white border border-transparent shadow-[0_1px_2px_rgba(0,0,0,0.08)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.28)]',
  success:
    'bg-[var(--semantic-green)] hover:bg-[var(--semantic-green-hover)] text-white border border-transparent shadow-[0_1px_2px_rgba(0,0,0,0.08)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.28)]',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: 'h-7 px-2 text-xs rounded-[10px] gap-1',
  sm: 'h-8 px-2.5 text-xs rounded-[10px] gap-1.5',
  md: 'h-9 px-3.5 text-sm rounded-xl gap-2',
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = 'outline', size = 'md', type = 'button', className = '', ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={`inline-flex items-center justify-center font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/40 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0 ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...props}
    />
  ),
);
Button.displayName = 'Button';
