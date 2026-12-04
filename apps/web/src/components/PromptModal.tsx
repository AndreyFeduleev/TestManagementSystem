import React, { useEffect, useRef, useState } from 'react';
import { Button, Dialog, Input } from './ui';

interface PromptModalProps {
  open: boolean;
  title: string;
  description?: string;
  label: string;
  placeholder?: string;
  initialValue?: string;
  confirmLabel: string;
  cancelLabel: string;
  loading?: boolean;
  onSubmit: (value: string) => void | Promise<void>;
  onCancel: () => void;
}

export function PromptModal({
  open,
  title,
  description,
  label,
  placeholder,
  initialValue = '',
  confirmLabel,
  cancelLabel,
  loading = false,
  onSubmit,
  onCancel,
}: PromptModalProps) {
  const [value, setValue] = useState(initialValue);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setValue(initialValue);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open, initialValue]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = value.trim();
    if (!trimmed) return;
    await onSubmit(trimmed);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !loading) onCancel();
      }}
      title={title}
      description={description}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
            {label}
          </label>
          <Input
            ref={inputRef}
            type="text"
            required
            value={value}
            placeholder={placeholder}
            onChange={(e) => setValue(e.target.value)}
          />
        </div>

        <div className="flex justify-end gap-2">
          <Button variant="outline" disabled={loading} onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button type="submit" variant="primary" disabled={loading || !value.trim()}>
            {loading ? '...' : confirmLabel}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
