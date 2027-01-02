import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoreVertical } from 'lucide-react';

export type RowActionVariant = 'default' | 'primary' | 'success' | 'warning' | 'danger';

export interface RowActionMenuItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  shortcutHint?: string;
  variant?: RowActionVariant;
  disabled?: boolean;
  hidden?: boolean;
  dividerBefore?: boolean;
  onClick: () => void;
}

interface RowActionMenuProps {
  items?: RowActionMenuItem[];
  title?: string;
  align?: 'right' | 'left';
  buttonClassName?: string;
  menuClassName?: string;
  iconClassName?: string;
  triggerLabel?: string;
  trigger?: React.ReactNode;
  children?: React.ReactNode | ((close: () => void) => React.ReactNode);
}

const VARIANT_CLASSES: Record<RowActionVariant, string> = {
  default: 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/90',
  primary: 'text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50',
  success: 'text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50',
  warning: 'text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/50',
  danger: 'text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50',
};

/**
 * Viewport-aware Portal 3-dot (⋮) Row Action Menu.
 * Renders into document.body at z-[9999] with automatic bottom/top collision
 * flipping so menus are never clipped by table overflow containers.
 */
interface RowMenuCoords {
  top: number;
  left: number;
  openUpward: boolean;
}

function computeRowMenuCoords(
  triggerEl: HTMLElement,
  align: 'right' | 'left',
  estimatedItemCount: number,
  menuEl?: HTMLElement | null
): RowMenuCoords {
  const rect = triggerEl.getBoundingClientRect();
  const menuWidth = menuEl?.offsetWidth || 204;
  const menuHeight = menuEl?.offsetHeight || Math.max(80, estimatedItemCount * 36 + 16);

  const spaceBelow = window.innerHeight - rect.bottom;
  const openUpward = spaceBelow < menuHeight + 12 && rect.top > menuHeight + 12;

  const top = openUpward
    ? Math.max(8, rect.top - menuHeight - 6)
    : Math.min(window.innerHeight - menuHeight - 8, rect.bottom + 6);

  const rawLeft = align === 'left' ? rect.left : rect.right - menuWidth;
  const left = Math.max(8, Math.min(window.innerWidth - menuWidth - 8, rawLeft));

  return { top, left, openUpward };
}

export const RowActionMenu: React.FC<RowActionMenuProps> = ({
  items,
  title = 'Row Actions',
  align = 'right',
  buttonClassName,
  menuClassName,
  iconClassName = 'w-4 h-4',
  triggerLabel,
  trigger,
  children,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [coords, setCoords] = useState<RowMenuCoords | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const visibleItems = (items || []).filter((item) => !item.hidden);

  const close = useCallback(() => {
    setIsOpen(false);
    setCoords(null);
  }, []);

  useLayoutEffect(() => {
    if (!isOpen || !triggerRef.current) return;
    setCoords(computeRowMenuCoords(triggerRef.current, align, visibleItems.length, menuRef.current));
  }, [align, isOpen, visibleItems.length]);

  useEffect(() => {
    if (!isOpen) return;

    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      close();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        close();
        triggerRef.current?.focus();
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const focusable = menuRef.current?.querySelectorAll<HTMLButtonElement>(
          'button[role="menuitem"]:not(:disabled)'
        );
        if (!focusable || focusable.length === 0) return;
        e.preventDefault();
        const arr = Array.from(focusable);
        const activeIdx = arr.indexOf(document.activeElement as HTMLButtonElement);
        const nextIdx =
          e.key === 'ArrowDown'
            ? (activeIdx + 1) % arr.length
            : (activeIdx - 1 + arr.length) % arr.length;
        arr[nextIdx]?.focus();
      }
    };

    const handleScrollOrResize = (e: Event) => {
      const target = e.target as Node | null;
      if (target && menuRef.current?.contains(target)) return;
      close();
    };

    document.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);

    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [close, isOpen]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        onClick={(e) => {
          e.stopPropagation();
          if (isOpen) {
            close();
          } else {
            setCoords(computeRowMenuCoords(e.currentTarget, align, visibleItems.length));
            setIsOpen(true);
          }
        }}
        className={
          buttonClassName ||
          `inline-flex items-center justify-center ${triggerLabel ? 'h-8 px-2.5 gap-1.5' : 'w-8 h-8'} rounded-lg border transition-colors ${
            isOpen
              ? 'border-indigo-500/40 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 ring-2 ring-indigo-500/15'
              : 'border-border/80 bg-card/80 text-muted-foreground hover:text-foreground hover:bg-slate-100 dark:hover:bg-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
          }`
        }
        title={title}
      >
        {trigger ?? (
          <>
            <MoreVertical className={iconClassName} />
            {triggerLabel && <span className="text-xs font-medium">{triggerLabel}</span>}
          </>
        )}
      </button>

      {isOpen &&
        coords !== null &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              zIndex: 9999,
            }}
            className={
              menuClassName ||
              `min-w-[196px] max-w-[260px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 shadow-xl py-1.5 backdrop-blur-sm text-xs text-left transition-[opacity,transform] duration-100 ${
                coords.openUpward ? 'origin-bottom' : 'origin-top'
              } animate-in fade-in zoom-in-95`
            }
            onClick={(e) => e.stopPropagation()}
          >
            {visibleItems.length > 0
              ? visibleItems.map((item, idx) => (
                  <React.Fragment key={item.id}>
                    {item.dividerBefore && idx > 0 && (
                      <div className="my-1 border-t border-slate-200/80 dark:border-slate-700/80" />
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      disabled={item.disabled}
                      onClick={() => {
                        if (item.disabled) return;
                        close();
                        item.onClick();
                      }}
                      className={`w-full px-3 py-2 text-left flex items-center justify-between gap-3 transition-colors font-medium disabled:opacity-45 disabled:cursor-not-allowed ${
                        VARIANT_CLASSES[item.variant || 'default']
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0 truncate">
                        {item.icon && <span className="shrink-0 flex items-center">{item.icon}</span>}
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.shortcutHint && (
                        <span className="text-[10px] font-mono text-muted-foreground/80 shrink-0">
                          {item.shortcutHint}
                        </span>
                      )}
                    </button>
                  </React.Fragment>
                ))
              : typeof children === 'function'
                ? children(close)
                : children}
          </div>,
          document.body
        )}
    </>
  );
};
