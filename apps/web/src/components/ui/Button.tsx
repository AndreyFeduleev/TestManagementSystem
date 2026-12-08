import React from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger' | 'success';
export type ButtonSize = 'xs' | 'sm' | 'md';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-[#007AFF] hover:bg-[#0066D6] dark:bg-[#0A84FF] dark:hover:bg-[#409CFF] text-white border border-transparent shadow-[inset_0_1px_0_rgba(255,255,255,0.42),0_4px_14px_rgba(0,122,255,0.3)]',
  secondary:
    'bg-black/[0.05] dark:bg-white/[0.08] text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-black/[0.09] dark:hover:bg-white/[0.14] border border-white/60 dark:border-white/[0.12] backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.5)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]',
  outline:
    'bg-white/65 dark:bg-[#1C1C1E]/65 text-[#1D1D1F] dark:text-[#F5F5F7] border border-black/[0.10] dark:border-white/[0.14] hover:bg-white/85 dark:hover:bg-[#2C2C2E]/80 backdrop-blur-md shadow-[inset_0_1px_0_rgba(255,255,255,0.65)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.10)]',
  ghost:
    'bg-transparent text-[#6E6E73] dark:text-[#98989D] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7] border border-transparent',
  danger:
    'bg-[#FF3B30] hover:bg-[#E0352B] dark:bg-[#FF453A] dark:hover:bg-[#FF6961] text-white border border-transparent shadow-[inset_0_1px_0_rgba(255,255,255,0.38),0_4px_14px_rgba(255,59,48,0.28)]',
  success:
    'bg-[#34C759] hover:bg-[#2BB34D] dark:bg-[#30D158] dark:hover:bg-[#28B94C] text-white border border-transparent shadow-[inset_0_1px_0_rgba(255,255,255,0.42),0_4px_14px_rgba(52,199,89,0.28)]',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: 'h-7 px-2.5 text-xs rounded-full gap-1',
  sm: 'h-8 px-3.5 text-xs rounded-full gap-1.5',
  md: 'h-9 px-4 text-sm rounded-full gap-2',
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = 'outline', size = 'md', type = 'button', className = '', ...props }, ref) => (
    <button
      ref={ref}
      type={type}
      className={`inline-flex items-center justify-center font-medium transition-all focus:outline-none focus:ring-2 focus:ring-[#007AFF]/50 dark:focus:ring-[#0A84FF]/50 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0 ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`}
      {...props}
    />
  ),
);
Button.displayName = 'Button';
