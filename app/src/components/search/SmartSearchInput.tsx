import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Search, X } from 'lucide-react';

const cn = (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' ');

export interface SmartSearchInputProps {
  value?: string;
  onChange?: (value: string) => void;
  onDebouncedChange?: (value: string) => void;
  debounceMs?: number;
  placeholder?: string;
  loading?: boolean;
  autoFocus?: boolean;
  disabled?: boolean;
  className?: string;
  inputClassName?: string;
  shortcutHint?: string;
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
  onFocus?: React.FocusEventHandler<HTMLInputElement>;
  onBlur?: React.FocusEventHandler<HTMLInputElement>;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}

export const SmartSearchInput: React.FC<SmartSearchInputProps> = ({
  value: controlledValue,
  onChange,
  onDebouncedChange,
  debounceMs = 100,
  placeholder = 'Search...',
  loading = false,
  autoFocus = false,
  disabled = false,
  className,
  inputClassName,
  shortcutHint,
  onKeyDown,
  onFocus,
  onBlur,
  inputRef: externalRef,
}) => {
  const internalRef = useRef<HTMLInputElement | null>(null);
  const inputRef = externalRef ?? internalRef;
  const isControlled = controlledValue !== undefined;
  const [innerValue, setInnerValue] = useState<string>(controlledValue ?? '');
  const currentValue = isControlled ? controlledValue : innerValue;

  useEffect(() => {
    if (!onDebouncedChange) return;
    const timer = window.setTimeout(() => {
      onDebouncedChange(currentValue);
    }, debounceMs);
    return () => window.clearTimeout(timer);
  }, [currentValue, debounceMs, onDebouncedChange]);

  const handleChange = (next: string) => {
    if (!isControlled) setInnerValue(next);
    onChange?.(next);
  };

  const handleClear = () => {
    handleChange('');
    onDebouncedChange?.('');
    inputRef.current?.focus();
  };

  const handleKeyDown: React.KeyboardEventHandler<HTMLInputElement> = (e) => {
    if (e.key === 'Escape' && currentValue) {
      e.preventDefault();
      e.stopPropagation();
      handleClear();
      return;
    }
    onKeyDown?.(e);
  };

  return (
    <div className={cn('relative flex items-center w-full', className)}>
      <Search className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400 dark:text-slate-500" />
      <input
        ref={inputRef}
        type="text"
        value={currentValue}
        onChange={(e) => handleChange(e.target.value)}
        onKeyDown={handleKeyDown}
        onFocus={onFocus}
        onBlur={onBlur}
        autoFocus={autoFocus}
        disabled={disabled}
        placeholder={placeholder}
        className={cn(
          'h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-14 text-sm text-slate-900 placeholder:text-slate-400',
          'focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20',
          'dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-400',
          'disabled:cursor-not-allowed disabled:opacity-60',
          inputClassName
        )}
      />
      <div className="absolute right-2 flex items-center gap-1">
        {loading && (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-500 dark:text-blue-400" />
        )}
        {currentValue ? (
          <button
            type="button"
            tabIndex={-1}
            onClick={handleClear}
            title="Clear (Esc)"
            className="flex h-5 w-5 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : shortcutHint ? (
          <kbd className="hidden sm:inline-flex items-center rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
            {shortcutHint}
          </kbd>
        ) : null}
      </div>
    </div>
  );
};
