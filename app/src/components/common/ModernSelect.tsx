import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';

export interface ModernSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface ModernSelectProps
  extends Omit<
    React.SelectHTMLAttributes<HTMLSelectElement>,
    'value' | 'defaultValue' | 'onChange' | 'multiple'
  > {
  value?: string | number | readonly string[];
  defaultValue?: string | number | readonly string[];
  onChange?: (e: React.ChangeEvent<HTMLSelectElement>) => void;
  onValueChange?: (value: string) => void;
  options?: ModernSelectOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  searchable?: boolean;
}

function flattenNodeText(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(flattenNodeText).join('');
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return flattenNodeText(node.props.children);
  }
  return '';
}

function extractOptionsFromChildren(children: React.ReactNode): ModernSelectOption[] {
  const result: ModernSelectOption[] = [];
  const walk = (nodes: React.ReactNode) => {
    React.Children.forEach(nodes, (child) => {
      if (child === null || child === undefined || typeof child === 'boolean') return;
      if (Array.isArray(child)) {
        walk(child);
        return;
      }
      if (!React.isValidElement(child)) return;
      const props = (child.props || {}) as {
        value?: string | number;
        disabled?: boolean;
        children?: React.ReactNode;
      };

      if (child.type === 'option') {
        const label = flattenNodeText(props.children).trim();
        const rawVal =
          props.value !== undefined && props.value !== null
            ? String(props.value)
            : label;
        result.push({
          value: rawVal,
          label: label || rawVal,
          disabled: Boolean(props.disabled),
        });
        return;
      }

      if (props.children !== undefined) {
        walk(props.children);
      }
    });
  };
  walk(children);
  return result;
}

function buildSyntheticChangeEvent(
  nextValue: string,
  meta: { id?: string; name?: string }
): React.ChangeEvent<HTMLSelectElement> {
  const fakeTarget = {
    value: nextValue,
    name: meta.name || '',
    id: meta.id || '',
    type: 'select-one',
  } as unknown as HTMLSelectElement;

  return {
    target: fakeTarget,
    currentTarget: fakeTarget,
    bubbles: true,
    cancelable: false,
    defaultPrevented: false,
    eventPhase: 2,
    isTrusted: true,
    nativeEvent: new Event('change'),
    isDefaultPrevented: () => false,
    isPropagationStopped: () => false,
    persist: () => undefined,
    preventDefault: () => undefined,
    stopPropagation: () => undefined,
    timeStamp: Date.now(),
    type: 'change',
  } as unknown as React.ChangeEvent<HTMLSelectElement>;
}

/**
 * Drop-in modern portal-rendered replacement for native <select>.
 * Accepts <option> JSX children or explicit `options` prop, synthesizes standard
 * React.ChangeEvent<HTMLSelectElement> on change, and renders a crisp theme-aware
 * menu with upward flip, inline search (for 7+ options), and full keyboard navigation.
 */
export const ModernSelect: React.FC<ModernSelectProps> = ({
  value,
  defaultValue,
  onChange,
  onValueChange,
  onBlur,
  onFocus,
  options: explicitOptions,
  children,
  className = '',
  disabled = false,
  required = false,
  id,
  name,
  title,
  placeholder = 'Select...',
  searchPlaceholder = 'Search options...',
  searchable,
  style,
  'aria-label': ariaLabel,
  tabIndex,
  autoFocus,
}) => {
  const parsedOptions = useMemo(
    () => explicitOptions ?? extractOptionsFromChildren(children),
    [explicitOptions, children]
  );

  const isControlled = value !== undefined;
  const [internalValue, setInternalValue] = useState<string>(() => {
    if (defaultValue !== undefined && defaultValue !== null) return String(defaultValue);
    return parsedOptions[0]?.value ?? '';
  });

  const currentValue = useMemo(() => {
    if (isControlled) {
      return value === null || value === undefined ? '' : Array.isArray(value) ? String(value[0] ?? '') : String(value);
    }
    return internalValue;
  }, [internalValue, isControlled, value]);

  const activeOption = useMemo(
    () =>
      parsedOptions.find((o) => o.value === currentValue) ||
      (currentValue === '' ? undefined : parsedOptions.find((o) => o.value.toLowerCase() === currentValue.toLowerCase())) ||
      parsedOptions[0],
    [parsedOptions, currentValue]
  );

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const [pos, setPos] = useState<{
    top: number;
    left: number;
    width: number;
    flipUp: boolean;
    maxMenuHeight: number;
  }>({
    top: 0,
    left: 0,
    width: 200,
    flipUp: false,
    maxMenuHeight: 260,
  });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const visibleOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return parsedOptions;
    return parsedOptions.filter(
      (o) => o.label.toLowerCase().includes(q) || o.value.toLowerCase().includes(q)
    );
  }, [parsedOptions, query]);

  const updatePosition = useCallback(() => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const spaceBelow = Math.max(120, window.innerHeight - rect.bottom - 12);
    const spaceAbove = Math.max(120, rect.top - 12);
    const flipUp = spaceBelow < 240 && spaceAbove > spaceBelow;
    const availHeight = flipUp ? spaceAbove : spaceBelow;
    const menuWidth = Math.min(Math.max(rect.width, 200), Math.max(200, window.innerWidth - 16));
    const maxLeft = Math.max(8, window.innerWidth - menuWidth - 8);
    setPos({
      top: flipUp ? rect.top - 6 : rect.bottom + 6,
      left: Math.min(Math.max(8, rect.left), maxLeft),
      width: menuWidth,
      flipUp,
      maxMenuHeight: Math.min(272, Math.max(140, availHeight - 48)),
    });
  }, []);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    updatePosition();
    const activeIdx = Math.max(
      0,
      parsedOptions.findIndex((o) => o.value === currentValue)
    );
    setHighlightedIdx(activeIdx);

    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        menuRef.current &&
        !menuRef.current.contains(target)
      ) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onReposition = () => updatePosition();

    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onReposition);
    window.addEventListener('scroll', onReposition, true);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onReposition);
      window.removeEventListener('scroll', onReposition, true);
    };
  }, [currentValue, open, parsedOptions, updatePosition]);

  const commitSelect = useCallback(
    (opt: ModernSelectOption) => {
      if (opt.disabled) return;
      if (!isControlled) {
        setInternalValue(opt.value);
      }
      setOpen(false);
      if (onChange) {
        onChange(buildSyntheticChangeEvent(opt.value, { id, name }));
      }
      if (onValueChange) {
        onValueChange(opt.value);
      }
      if (onBlur) {
        onBlur({
          target: { value: opt.value, id: id || '', name: name || '' },
          currentTarget: { value: opt.value, id: id || '', name: name || '' },
        } as unknown as React.FocusEvent<HTMLSelectElement>);
      }
    },
    [id, isControlled, name, onBlur, onChange, onValueChange]
  );

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIdx((prev) => (visibleOptions.length > 0 ? (prev + 1) % visibleOptions.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIdx((prev) =>
        visibleOptions.length > 0 ? (prev - 1 + visibleOptions.length) % visibleOptions.length : 0
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const picked = visibleOptions[highlightedIdx];
      if (picked && !picked.disabled) {
        commitSelect(picked);
      }
    }
  };

  // Preserve layout sizing classes while ensuring modern chrome & clean trigger appearance
  const classTokens = className.trim().split(/\s+/).filter(Boolean);
  const hasUnprefixedToken = (pattern: RegExp) => classTokens.some((token) => pattern.test(token));
  const isTransparentInline = hasUnprefixedToken(/^!?bg-transparent$/);
  const isDarkToolbar =
    hasUnprefixedToken(/^!?bg-slate-(800|900)(\/\d+)?$/) ||
    (hasUnprefixedToken(/^!?text-slate-100$/) && !isTransparentInline);
  const isDarkTransparent = isTransparentInline && hasUnprefixedToken(/^!?text-slate-100$/);

  const baseChrome = isTransparentInline
    ? `inline-flex items-center justify-between gap-1.5 rounded-md cursor-pointer transition-colors ${className}`
    : isDarkToolbar
      ? `inline-flex items-center justify-between gap-2 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700/85 text-slate-100 px-2.5 shadow-2xs transition-all cursor-pointer ${className}`
      : `inline-flex items-center justify-between gap-2 rounded-lg border border-slate-200/90 dark:border-border bg-white dark:bg-secondary/45 hover:border-slate-300 dark:hover:border-slate-600 text-foreground shadow-2xs transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/35 ${className}`;

  const showSearch = searchable ?? parsedOptions.length > 7;

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        title={title || activeOption?.label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-required={required || undefined}
        aria-label={ariaLabel || title}
        tabIndex={tabIndex}
        autoFocus={autoFocus}
        style={style}
        onFocus={onFocus as unknown as React.FocusEventHandler<HTMLButtonElement>}
        onClick={() => {
          if (!disabled) setOpen((prev) => !prev);
        }}
        onKeyDown={handleKeyDown}
        className={`${baseChrome} overflow-hidden ${
          isTransparentInline
            ? 'px-1 py-0.5'
            : !/\bh-/.test(className) && !/\bp[xy]?-/.test(className)
              ? 'h-9 px-3 text-xs'
              : /\bp-2\b|\bp-2\.5\b|\bpy-/.test(className) && !/\bpx-/.test(className)
                ? 'px-3'
                : !/\bpx-/.test(className)
                  ? 'px-2.5'
                  : ''
        } ${/\bw-\d+/.test(className) ? 'shrink-0' : ''} ${disabled ? 'opacity-50 cursor-not-allowed pointer-events-none' : ''} ${
          open && !isTransparentInline
            ? 'ring-2 ring-primary/30 border-primary/60'
            : ''
        }`}
      >
        <span className="truncate text-left flex-1 min-w-0">
          {activeOption ? activeOption.label : placeholder}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
            isDarkToolbar || isDarkTransparent
              ? 'text-slate-300'
              : 'text-slate-400 dark:text-muted-foreground'
          } ${open ? 'rotate-180 text-primary' : ''}`}
        />
      </button>

      {required && (
        <input
          tabIndex={-1}
          aria-hidden="true"
          required
          value={currentValue}
          onChange={() => undefined}
          className="sr-only pointer-events-none w-0 h-0 opacity-0"
        />
      )}

      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            style={{
              position: 'fixed',
              top: pos.flipUp ? undefined : pos.top,
              bottom: pos.flipUp ? window.innerHeight - pos.top : undefined,
              left: pos.left,
              minWidth: pos.width,
            }}
            onKeyDown={handleKeyDown}
            className="z-[10050] max-w-[min(360px,calc(100vw-16px))] rounded-xl border border-slate-200/90 dark:border-border bg-white/95 dark:bg-card/95 backdrop-blur-md shadow-xl p-1.5 space-y-1 animate-in fade-in zoom-in-95 duration-100"
          >
            {showSearch && (
              <div className="relative pb-0.5">
                <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={searchRef}
                  type="text"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setHighlightedIdx(0);
                  }}
                  placeholder={searchPlaceholder}
                  autoFocus
                  className="w-full h-7 pl-7 pr-6 rounded-lg bg-slate-100/80 dark:bg-secondary/50 border border-slate-200 dark:border-border text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      searchRef.current?.focus();
                    }}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}

            <div
              style={{ maxHeight: pos.maxMenuHeight }}
              className="overflow-y-auto space-y-0.5 pr-0.5"
            >
              {visibleOptions.length > 0 ? (
                visibleOptions.map((opt, idx) => {
                  const selected = opt.value === currentValue;
                  const highlighted = idx === highlightedIdx;
                  return (
                    <button
                      key={`${opt.value}_${idx}`}
                      type="button"
                      role="option"
                      disabled={opt.disabled}
                      aria-selected={selected}
                      onMouseEnter={() => setHighlightedIdx(idx)}
                      onClick={() => commitSelect(opt)}
                      className={`w-full px-2.5 py-1.5 rounded-lg text-xs text-left flex items-center justify-between gap-2 transition-colors ${
                        opt.disabled
                          ? 'opacity-45 cursor-not-allowed text-muted-foreground'
                          : selected
                            ? 'bg-primary/12 text-primary font-semibold cursor-pointer'
                            : highlighted
                              ? 'bg-slate-100 dark:bg-secondary/75 text-foreground cursor-pointer'
                              : 'text-foreground hover:bg-slate-100/80 dark:hover:bg-secondary/60 cursor-pointer'
                      }`}
                    >
                      <span className="truncate">{opt.label}</span>
                      {selected && <Check className="w-3.5 h-3.5 shrink-0 text-primary" />}
                    </button>
                  );
                })
              ) : (
                <div className="px-2.5 py-3 text-[11px] text-center text-muted-foreground">
                  No matching options
                </div>
              )}
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
