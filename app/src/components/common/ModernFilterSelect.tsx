import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';

interface FilterPopoverCoords {
  top: number;
  left: number;
  width: number;
  flipUp: boolean;
}

function computeFilterPopoverCoords(
  triggerEl: HTMLElement,
  menuHeight?: number
): FilterPopoverCoords {
  const rect = triggerEl.getBoundingClientRect();
  const spaceBelow = window.innerHeight - rect.bottom;
  const threshold = menuHeight && menuHeight > 0 ? menuHeight + 12 : 250;
  const flipUp = spaceBelow < threshold && rect.top > 230;
  return {
    top: flipUp ? rect.top - 6 : rect.bottom + 6,
    left: Math.min(rect.left, Math.max(8, window.innerWidth - 256)),
    width: Math.max(rect.width, 210),
    flipUp,
  };
}

export interface ModernFilterOption {
  value: string;
  label: string;
}

interface ModernFilterSelectProps {
  value: string;
  options: ModernFilterOption[];
  onChange: (value: string) => void;
  defaultValue?: string;
  icon?: React.ReactNode;
  ariaLabel?: string;
  searchPlaceholder?: string;
  showCountBadge?: boolean;
}

/**
 * Modern portal-rendered dropdown matching the application theme, with automatic
 * upward flip near viewport bottom, Escape/outside-click close, and inline search.
 */
export const ModernFilterSelect: React.FC<ModernFilterSelectProps> = ({
  value,
  options,
  onChange,
  defaultValue = options[0]?.value ?? '',
  icon,
  ariaLabel,
  searchPlaceholder = 'Filter options...',
  showCountBadge = false,
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [pos, setPos] = useState<FilterPopoverCoords | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const activeOption = options.find((o) => o.value === value) || options[0];
  const isFiltered = value !== defaultValue;

  const visibleOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => o.label.toLowerCase().includes(q));
  }, [options, query]);

  const closeMenu = useCallback(() => {
    setOpen(false);
    setPos(null);
  }, []);

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    setPos(computeFilterPopoverCoords(triggerRef.current, menuRef.current?.offsetHeight));
  }, [open, visibleOptions.length]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        menuRef.current &&
        !menuRef.current.contains(target)
      ) {
        closeMenu();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeMenu();
    };
    const onReposition = () => {
      if (!triggerRef.current) return;
      setPos(computeFilterPopoverCoords(triggerRef.current, menuRef.current?.offsetHeight));
    };

    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onReposition);
    window.addEventListener('scroll', onReposition, true);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onReposition);
      window.removeEventListener('scroll', onReposition, true);
    };
  }, [closeMenu, open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={(e) => {
          if (open) {
            closeMenu();
          } else {
            setPos(computeFilterPopoverCoords(e.currentTarget));
            setOpen(true);
          }
        }}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        className={`h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-2 border transition-colors cursor-pointer whitespace-nowrap ${
          isFiltered
            ? 'bg-primary text-primary-foreground border-primary shadow-xs'
            : 'bg-secondary/45 text-foreground border-border hover:bg-secondary/80 hover:border-border/90'
        }`}
      >
        {icon && (
          <span className={`shrink-0 ${isFiltered ? 'text-primary-foreground' : 'text-primary'}`}>
            {icon}
          </span>
        )}
        <span className="truncate max-w-[180px]">{activeOption?.label || 'Select'}</span>
        {showCountBadge && (
          <span
            className={`text-[10.5px] px-1.5 py-0.2 rounded-md tabular-nums font-semibold ${
              isFiltered
                ? 'bg-white/20 text-white'
                : 'bg-background/80 text-muted-foreground border border-border/60'
            }`}
          >
            {Math.max(0, options.length - 1)}
          </span>
        )}
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open &&
        pos !== null &&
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
            className={`z-[9999] max-w-[260px] rounded-xl border border-border bg-card/95 backdrop-blur-md shadow-xl p-1.5 space-y-1 transition-[opacity,transform] duration-100 ${
              pos.flipUp ? 'origin-bottom' : 'origin-top'
            } animate-in fade-in zoom-in-95`}
          >
            {options.length > 6 && (
              <div className="relative pb-0.5">
                <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={searchPlaceholder}
                  autoFocus
                  className="w-full h-7 pl-7 pr-6 rounded-lg bg-secondary/40 border border-border text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}

            <div className="max-h-60 overflow-y-auto space-y-0.5 pr-0.5">
              {visibleOptions.length > 0 ? (
                visibleOptions.map((opt) => {
                  const selected = opt.value === value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      onClick={() => {
                        onChange(opt.value);
                        closeMenu();
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs text-left transition-colors ${
                        selected
                          ? 'bg-primary text-primary-foreground font-semibold shadow-2xs'
                          : 'text-foreground hover:bg-secondary/70 font-medium'
                      }`}
                    >
                      <span className="truncate">{opt.label}</span>
                      {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                    </button>
                  );
                })
              ) : (
                <div className="px-2.5 py-3 text-center text-[11px] text-muted-foreground">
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
