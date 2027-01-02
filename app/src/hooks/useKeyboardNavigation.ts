import { useEffect } from 'react';
import { isEditableElement } from '../utils/dom';

/**
 * Global keyboard navigation across the sidebar, tabs, and data tables.
 * Respects native cursor movement inside <input>, <textarea>, <select>, and contentEditable.
 */
export function useKeyboardNavigation(): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.defaultPrevented) return;

      const active = document.activeElement as HTMLElement | null;

      // Allow Escape to blur inputs gracefully
      if (e.key === 'Escape' && isEditableElement(active)) {
        return;
      }

      if (isEditableElement(active)) return;

      // 1. Sidebar ArrowUp / ArrowDown / ArrowRight / ArrowLeft
      const sidebar = active?.closest('aside[data-sidebar-root]');
      if (sidebar) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          const items = Array.from(
            sidebar.querySelectorAll<HTMLElement>('button:not([disabled]), a[href]')
          ).filter((el) => el.offsetParent !== null);
          const idx = active ? items.indexOf(active) : -1;
          if (items.length > 0 && idx >= 0) {
            e.preventDefault();
            const nextIdx =
              e.key === 'ArrowDown'
                ? Math.min(items.length - 1, idx + 1)
                : Math.max(0, idx - 1);
            if (nextIdx !== idx) items[nextIdx].focus();
          }
          return;
        }
        if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && active) {
          const expanded = active.getAttribute('aria-expanded');
          if (e.key === 'ArrowRight' && expanded === 'false') {
            e.preventDefault();
            active.click();
          } else if (e.key === 'ArrowLeft' && expanded === 'true') {
            e.preventDefault();
            active.click();
          }
          return;
        }
      }

      // 2. Data Table Row Navigation (ArrowUp / ArrowDown / Enter)
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const focusedRow = active?.closest('tr[data-nav-row], tbody tr.cursor-pointer') as HTMLElement | null;
        if (focusedRow) {
          const tbody = focusedRow.closest('tbody');
          if (tbody) {
            const rows = Array.from(
              tbody.querySelectorAll<HTMLElement>('tr[data-nav-row], tr.cursor-pointer')
            ).filter((r) => r.offsetParent !== null);
            const idx = rows.indexOf(focusedRow);
            if (idx >= 0) {
              const nextIdx = e.key === 'ArrowDown' ? Math.min(rows.length - 1, idx + 1) : Math.max(0, idx - 1);
              if (nextIdx !== idx) {
                e.preventDefault();
                rows[nextIdx].setAttribute('tabindex', '0');
                rows[nextIdx].focus();
              }
            }
          }
        }
        return;
      }

      if (e.key === 'Enter' && active) {
        if (active.matches('tr[data-nav-row], tbody tr.cursor-pointer')) {
          e.preventDefault();
          active.click();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
