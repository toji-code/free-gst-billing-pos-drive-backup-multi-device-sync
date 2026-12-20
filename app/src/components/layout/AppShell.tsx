import React, { useEffect, useRef, useState } from 'react';
import { Bell, X } from 'lucide-react';
import { TopHeader } from './TopHeader';
import { LeftSidebar } from './LeftSidebar';
import { TopQuickActions } from './TopQuickActions';
import { BottomStatusBar } from './BottomStatusBar';
import { useCompanyStore } from '../../store/company.store';
import { useUIStore } from '../../store/ui.store';
import { useAuthStore } from '../../store/auth.store';
import { canRoleAccessRoute, canRoleManageCompanies, ROUTE_TITLES } from '../../utils/role-permissions';
import { useSalesStore } from '../../store/sales.store';
import { usePurchaseStore } from '../../store/purchase.store';
import { usePOSStore } from '../../store/pos.store';
import { usePartyStore } from '../../store/party.store';
import { useItemStore } from '../../store/item.store';
import {
  TXN_TYPE_DELIVERY_CHALLAN,
  TXN_TYPE_ESTIMATE,
  TXN_TYPE_PROFORMA_INVOICE,
  TXN_TYPE_SALE_INVOICE,
  TXN_TYPE_SALE_ORDER,
  TXN_TYPE_SALE_RETURN,
} from '../../types/transaction';
import {
  TXN_TYPE_PURCHASE_BILL,
  TXN_TYPE_PURCHASE_ORDER,
  TXN_TYPE_PURCHASE_RETURN,
} from '../../types/purchase';
import { CreateCompanyModal } from '../../features/company/CreateCompanyModal';
import { CompanyProfileModal } from '../../features/company/CompanyProfileModal';
import { FiscalYearManagerModal } from '../../features/company/FiscalYearManagerModal';
import { GlobalSearchModal } from './GlobalSearchModal';
import { LockScreenOverlay } from './LockScreenOverlay';
import { AddEditPartyModal } from '../../features/parties/AddEditPartyModal';
import { AddEditItemModal } from '../../features/items/AddEditItemModal';
import { GlobalTransactionEditorModal } from '../common/GlobalTransactionEditorModal';
import { UniversalWhatsAppShareModal } from '../common/UniversalWhatsAppShareModal';
import { UniversalEmailInvoiceModal } from '../common/UniversalEmailInvoiceModal';
import { GlobalQrLightboxModal } from '../shared/InteractiveQrCode';
import { useWhatsAppShareStore } from '../../store/whatsapp-share.store';
import { applySettingsToDocument, useAppSettingsStore } from '../../store/settings.store';
import { parseCustomShortcuts, matchesShortcutCombo } from '../../utils/keyboard-shortcuts';
import { useNavigationGestures } from '../../hooks/useNavigationGestures';
import { useKeyboardNavigation } from '../../hooks/useKeyboardNavigation';

interface AppShellProps {
  children: React.ReactNode;
}

const isEditableElement = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return false;
};

const dispatchShortcutAction = (action: string) => {
  (window as any).__bgsPendingShortcutAction = action;
  window.dispatchEvent(new CustomEvent('bgs:shortcut-action', { detail: { action } }));
};

export const AppShell: React.FC<AppShellProps> = ({ children }) => {
  const { gestureIndicator } = useNavigationGestures();
  useKeyboardNavigation();
  const { companies, activeCompany, fetchCompanies, switchCompany, setCreateModalOpen, setFiscalYearModalOpen } = useCompanyStore();
  const {
    currentRoute,
    pendingScrollRestore,
    setPendingScrollRestore,
    fetchDbHealth,
    setSearchOpen,
    setCurrentRoute,
  } = useUIStore();
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const prevRouteForScrollRef = useRef(currentRoute);
  const [newOrderToast, setNewOrderToast] = useState<{
    orderNumber: string;
    title: string;
    subtitle: string;
  } | null>(null);

  useEffect(() => {
    if (!newOrderToast) return;
    const t = window.setTimeout(() => setNewOrderToast(null), 10000);
    return () => window.clearTimeout(t);
  }, [newOrderToast]);
  const currentRootId = activeCompany?.parentCompanyId || activeCompany?.id;
  const primaryActiveBook = companies.find(
    (c) => !c.isFiscalArchive && (c.parentCompanyId || c.id) === currentRootId
  );

  useEffect(() => {
    fetchCompanies();
    fetchDbHealth();
    void useAppSettingsStore.getState().loadAllSettings();

    // Global keyboard shortcuts
    let lastEscPressMs = 0;

    const executeCustomAction = (actionId: string) => {
      const actorRole = useAuthStore.getState().currentUser?.role;
      const navigateIfAllowed = (route: any, after?: () => void) => {
        if (!canRoleAccessRoute(actorRole, route)) return;
        setCurrentRoute(route);
        after?.();
      };

      switch (actionId) {
        case 'new_sale_invoice':
          navigateIfAllowed('sales-invoices', () => useSalesStore.getState().openCreateEditor(TXN_TYPE_SALE_INVOICE));
          break;
        case 'open_pos':
          usePOSStore.getState().startFreshPOSBill();
          navigateIfAllowed('pos');
          break;
        case 'new_purchase_bill':
          navigateIfAllowed('purchase-bills', () => usePurchaseStore.getState().openCreateEditor(TXN_TYPE_PURCHASE_BILL));
          break;
        case 'new_estimate':
          navigateIfAllowed('sales-estimates', () => useSalesStore.getState().openCreateEditor(TXN_TYPE_ESTIMATE));
          break;
        case 'new_proforma':
          navigateIfAllowed('sales-proforma', () => useSalesStore.getState().openCreateEditor(TXN_TYPE_PROFORMA_INVOICE));
          break;
        case 'new_sale_order':
          navigateIfAllowed('sales-orders', () => useSalesStore.getState().openCreateEditor(TXN_TYPE_SALE_ORDER));
          break;
        case 'new_delivery_challan':
          navigateIfAllowed('sales-challans', () => useSalesStore.getState().openCreateEditor(TXN_TYPE_DELIVERY_CHALLAN));
          break;
        case 'new_sale_return':
          navigateIfAllowed('sales-returns', () => useSalesStore.getState().openCreateEditor(TXN_TYPE_SALE_RETURN));
          break;
        case 'new_payment_in':
          navigateIfAllowed('sales-payment-in', () => dispatchShortcutAction('new-payment-in'));
          break;
        case 'new_payment_out':
          navigateIfAllowed('purchase-payment-out', () => dispatchShortcutAction('new-payment-out'));
          break;
        case 'new_expense':
          navigateIfAllowed('purchase-expenses', () => dispatchShortcutAction('new-expense'));
          break;
        case 'new_party':
          if (canRoleAccessRoute(actorRole, 'parties')) usePartyStore.getState().openCreateModal();
          break;
        case 'new_item':
          if (canRoleAccessRoute(actorRole, 'items')) useItemStore.getState().openCreateModal();
          break;
        case 'nav_dashboard':
          navigateIfAllowed('dashboard');
          break;
        case 'nav_sales':
          navigateIfAllowed('sales-invoices');
          break;
        case 'nav_sale_orders':
          navigateIfAllowed('sales-orders');
          break;
        case 'nav_purchases':
          navigateIfAllowed('purchase-bills');
          break;
        case 'nav_parties':
          navigateIfAllowed('parties');
          break;
        case 'nav_items':
          navigateIfAllowed('items');
          break;
        case 'nav_accounting':
          navigateIfAllowed('accounting');
          break;
        case 'nav_reports':
          navigateIfAllowed('reports');
          break;
        case 'nav_banking':
          navigateIfAllowed('banking-banks');
          break;
        case 'nav_online_store':
          navigateIfAllowed('online-store-orders');
          break;
        case 'nav_whatsapp':
          navigateIfAllowed('marketing-whatsapp');
          break;
        case 'nav_settings':
          navigateIfAllowed('settings');
          break;
        case 'global_search':
          setSearchOpen(true);
          break;
        case 'lock_screen':
          useAuthStore.getState().lockScreen();
          break;
        default:
          break;
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();

      // 0. Double-Esc -> Exit full-screen billing / transaction pages cleanly
      if (e.key === 'Escape' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && !e.repeat) {
        const doubleEscEnabled = useAppSettingsStore.getState().settings.shortcuts_double_esc_exit !== '0';
        if (doubleEscEnabled) {
          const now = Date.now();
          if (now - lastEscPressMs <= 650) {
            lastEscPressMs = 0;
            window.dispatchEvent(new CustomEvent('bgs:double-esc-exit'));
            return;
          }
          lastEscPressMs = now;
        }
      }

      // 0.5 User-customized keyboard shortcuts (from Settings -> Keyboard Shortcuts)
      if (!e.repeat) {
        const customRaw = useAppSettingsStore.getState().settings.shortcuts_custom_bindings_json;
        const customBindings = parseCustomShortcuts(customRaw);
        if (customBindings.length > 0) {
          const hasModifierCtrlOrAlt = e.ctrlKey || e.metaKey || e.altKey;
          if (hasModifierCtrlOrAlt || !isEditableElement(e.target)) {
            const matched = customBindings.find((b) => b.enabled !== false && matchesShortcutCombo(e, b.combo));
            if (matched) {
              e.preventDefault();
              executeCustomAction(matched.actionId);
              return;
            }
          }
        }
      }

      // 1. Ctrl/Cmd + K or Ctrl/Cmd + F -> Global Search / Open Anything
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (key === 'k' || key === 'f')) {
        e.preventDefault();
        setSearchOpen(true);
        return;
      }

      // 1.5 Ctrl/Cmd + L -> Switch User / Lock Terminal when lock mode enabled
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && key === 'l') {
        const authState = useAuthStore.getState();
        const lockActive = Boolean(
          authState.securityStatus?.appLockEnabled ||
            authState.securityStatus?.multiUserStaffEnabled ||
            authState.lockMode !== 'OFF'
        );
        if (lockActive) {
          e.preventDefault();
          authState.lockScreen();
        }
        return;
      }

      const actorRole = useAuthStore.getState().currentUser?.role;
      const navigateIfAllowed = (route: any, after?: () => void) => {
        if (!canRoleAccessRoute(actorRole, route)) return;
        setCurrentRoute(route);
        after?.();
      };

      // 2. Alt + Key -> Voucher & Master Creation Actions (RBAC enforced)
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        switch (key) {
          case 's':
            e.preventDefault();
            navigateIfAllowed('sales-invoices', () =>
              useSalesStore.getState().openCreateEditor(TXN_TYPE_SALE_INVOICE)
            );
            return;
          case 'z':
            e.preventDefault();
            usePOSStore.getState().startFreshPOSBill();
            navigateIfAllowed('pos');
            return;
          case 'm':
            e.preventDefault();
            navigateIfAllowed('sales-estimates', () =>
              useSalesStore.getState().openCreateEditor(TXN_TYPE_ESTIMATE)
            );
            return;
          case 'f':
            e.preventDefault();
            navigateIfAllowed('sales-proforma', () =>
              useSalesStore.getState().openCreateEditor(TXN_TYPE_PROFORMA_INVOICE)
            );
            return;
          case 'g':
            e.preventDefault();
            navigateIfAllowed('sales-orders', () =>
              useSalesStore.getState().openCreateEditor(TXN_TYPE_SALE_ORDER)
            );
            return;
          case 'd':
            e.preventDefault();
            navigateIfAllowed('sales-challans', () =>
              useSalesStore.getState().openCreateEditor(TXN_TYPE_DELIVERY_CHALLAN)
            );
            return;
          case 'r':
            e.preventDefault();
            navigateIfAllowed('sales-returns', () =>
              useSalesStore.getState().openCreateEditor(TXN_TYPE_SALE_RETURN)
            );
            return;
          case 'i':
            e.preventDefault();
            navigateIfAllowed('sales-payment-in', () => dispatchShortcutAction('new-payment-in'));
            return;
          case 'p':
            e.preventDefault();
            navigateIfAllowed('purchase-bills', () =>
              usePurchaseStore.getState().openCreateEditor(TXN_TYPE_PURCHASE_BILL)
            );
            return;
          case 'k':
            e.preventDefault();
            navigateIfAllowed('purchase-orders', () =>
              usePurchaseStore.getState().openCreateEditor(TXN_TYPE_PURCHASE_ORDER)
            );
            return;
          case 'l':
            e.preventDefault();
            navigateIfAllowed('purchase-returns', () =>
              usePurchaseStore.getState().openCreateEditor(TXN_TYPE_PURCHASE_RETURN)
            );
            return;
          case 'o':
            e.preventDefault();
            navigateIfAllowed('purchase-payment-out', () => dispatchShortcutAction('new-payment-out'));
            return;
          case 'e':
            e.preventDefault();
            navigateIfAllowed('purchase-expenses', () => dispatchShortcutAction('new-expense'));
            return;
          case 'b':
            e.preventDefault();
            navigateIfAllowed('banking-banks', () => dispatchShortcutAction('new-bank-account'));
            return;
          case 'n':
            e.preventDefault();
            if (canRoleAccessRoute(actorRole, 'parties')) {
              usePartyStore.getState().openCreateModal();
            }
            return;
          case 'a':
            e.preventDefault();
            if (canRoleAccessRoute(actorRole, 'items')) {
              useItemStore.getState().openCreateModal();
            }
            return;
          case 'c':
            e.preventDefault();
            if (canRoleManageCompanies(actorRole)) {
              setCreateModalOpen(true);
            }
            return;
          default:
            break;
        }
      }

      // 3. Shift + Key -> Screen Navigation (only when NOT typing in an input)
      if (e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !isEditableElement(e.target)) {
        if (e.key === '!') {
          e.preventDefault();
          navigateIfAllowed('settings');
          return;
        }
        if (e.key === '?') {
          e.preventDefault();
          window.dispatchEvent(new CustomEvent('bgs:open-shortcuts'));
          return;
        }
        switch (key) {
          case 'h':
            e.preventDefault();
            navigateIfAllowed('dashboard');
            return;
          case 'p':
            e.preventDefault();
            navigateIfAllowed('parties');
            return;
          case 'i':
            e.preventDefault();
            navigateIfAllowed('items');
            return;
          case 's':
            e.preventDefault();
            navigateIfAllowed('sales-invoices');
            return;
          case 'u':
            e.preventDefault();
            navigateIfAllowed('purchase-bills');
            return;
          case 'r':
            e.preventDefault();
            navigateIfAllowed('reports');
            return;
          case 'b':
            e.preventDefault();
            navigateIfAllowed('banking-banks');
            return;
          case 'c':
            e.preventDefault();
            navigateIfAllowed('accounting');
            return;
          case 'e':
            e.preventDefault();
            navigateIfAllowed('purchase-expenses');
            return;
          default:
            break;
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    // Global delegated click telemetry for Owner-only Forensic Activity Logs
    let lastClickKey = '';
    let lastClickTs = 0;
    const handleGlobalFeatureClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const btn = target.closest('button, [role="button"]') as HTMLElement | null;
      if (!btn || btn.hasAttribute('disabled')) return;

      const rawLabel =
        btn.getAttribute('data-audit-label') ||
        btn.getAttribute('aria-label') ||
        btn.innerText ||
        btn.getAttribute('title') ||
        '';
      const label = rawLabel.replace(/\s+/g, ' ').trim().slice(0, 72);
      if (!label || label.length < 2) return;

      const route = useUIStore.getState().currentRoute;
      const routeMeta = ROUTE_TITLES[route];
      const moduleName = routeMeta?.moduleName || 'Navigation';

      const dedupeKey = `${moduleName}:${label}`;
      const now = Date.now();
      if (dedupeKey === lastClickKey && now - lastClickTs < 1200) return;
      lastClickKey = dedupeKey;
      lastClickTs = now;

      const lower = label.toLowerCase();
      const actionType =
        lower.includes('export') || lower.includes('excel') || lower.includes('csv') || lower.includes('pdf') || lower.includes('print')
          ? 'EXPORT'
          : lower.includes('backup') || lower.includes('restore')
            ? 'BACKUP'
            : 'FEATURE_CLICK';

      window.api
        ?.recordActivityLog?.({
          actionType,
          moduleName,
          description: `Clicked "${label}" in ${routeMeta?.pageTitle || route}`,
          entityType: 'ui_action',
          entityId: label,
        })
        .catch(() => undefined);
    };

    document.addEventListener('click', handleGlobalFeatureClick, true);
    const unsubRemoteSync = window.api?.onSyncRemoteApplied?.(() => {
      window.dispatchEvent(new CustomEvent('bgs:data-changed'));
    });
    const unsubStoreOrders = window.api?.onStoreNewOrders?.((payload) => {
      window.dispatchEvent(new CustomEvent('bgs:data-changed'));
      const incoming = payload?.orders || [];
      const first = incoming[0];
      if (incoming.length > 0) {
        setNewOrderToast({
          orderNumber: first?.order_code || '',
          title: `${incoming.length} New Online Store Order${incoming.length > 1 ? 's' : ''}!`,
          subtitle: first
            ? `${first.order_code} from ${first.customer_name} • Click to view Online Orders`
            : 'Click to open Online Orders',
        });
      }
    });
    const unsubWaStoreOrders = window.api?.onWhatsAppStoreOrderReceived?.((newOrder) => {
      window.dispatchEvent(new CustomEvent('bgs:data-changed'));
      if (newOrder) {
        setNewOrderToast({
          orderNumber: newOrder.order_code || '',
          title: `New WhatsApp Order ${newOrder.order_code}`,
          subtitle: `From ${newOrder.customer_name} • Click to view Online Orders`,
        });
      }
    });
    const handleOpenOnlineOrdersNav = (payload: { orderNumber?: string }) => {
      setNewOrderToast(null);
      useUIStore.getState().navigateToOnlineOrders(payload?.orderNumber || null);
    };
    const unsubOpenOrders = window.api?.onOpenOnlineOrders?.(handleOpenOnlineOrdersNav);
    const unsubOpenOrdersCompat = window.electronAPI?.onOpenOnlineOrders?.(handleOpenOnlineOrdersNav);
    const unsubWaStatus = useWhatsAppShareStore.getState().initWaStatusTracking();
    const handleOnline = () => {
      void window.api?.reconnectLan?.();
    };
    window.addEventListener('online', handleOnline);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('click', handleGlobalFeatureClick, true);
      unsubRemoteSync?.();
      unsubStoreOrders?.();
      unsubWaStoreOrders?.();
      unsubOpenOrders?.();
      unsubOpenOrdersCompat?.();
      unsubWaStatus?.();
    };
  }, [fetchCompanies, fetchDbHealth, setSearchOpen, setCreateModalOpen, setCurrentRoute]);

  // Live theme sync (for "system" mode) and Inactivity Auto-Lock enforcement
  const settingsMap = useAppSettingsStore((s) => s.settings);
  useEffect(() => {
    applySettingsToDocument(settingsMap);

    const mediaQuery = window.matchMedia?.('(prefers-color-scheme: dark)');
    const handleMediaChange = () => {
      if ((useAppSettingsStore.getState().settings.app_theme_mode || 'dark') === 'system') {
        applySettingsToDocument(useAppSettingsStore.getState().settings);
      }
    };
    mediaQuery?.addEventListener?.('change', handleMediaChange);

    const lockMins = Number(settingsMap.app_inactivity_lock_mins || 0);
    let idleTimer: number | null = null;
    const resetIdleTimer = () => {
      if (idleTimer !== null) window.clearTimeout(idleTimer);
      if (lockMins > 0) {
        idleTimer = window.setTimeout(() => {
          const authState = useAuthStore.getState();
          const lockActive = Boolean(
            authState.securityStatus?.appLockEnabled ||
              authState.securityStatus?.multiUserStaffEnabled ||
              authState.lockMode !== 'OFF'
          );
          if (lockActive && authState.isAuthenticated && !authState.isLocked) {
            authState.lockScreen();
          }
        }, lockMins * 60 * 1000);
      }
    };

    const activityEvents = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll'];
    if (lockMins > 0) {
      resetIdleTimer();
      activityEvents.forEach((evt) => window.addEventListener(evt, resetIdleTimer, { passive: true }));
    }

    return () => {
      mediaQuery?.removeEventListener?.('change', handleMediaChange);
      if (idleTimer !== null) window.clearTimeout(idleTimer);
      activityEvents.forEach((evt) => window.removeEventListener(evt, resetIdleTimer));
    };
  }, [settingsMap]);

  // Async-safe Scroll, Inner Panel, Filter & Row-Highlight Restoration (on Back / Esc / Overlay Close)
  useEffect(() => {
    const el = mainScrollRef.current;
    if (!el) return;

    const routeChanged = prevRouteForScrollRef.current !== currentRoute;
    prevRouteForScrollRef.current = currentRoute;

    if (!pendingScrollRestore || pendingScrollRestore.route !== currentRoute) {
      if (routeChanged) {
        el.scrollTop = 0;
        const resetRaf = window.requestAnimationFrame(() => {
          if (mainScrollRef.current) {
            mainScrollRef.current.scrollTop = 0;
          }
        });
        return () => window.cancelAnimationFrame(resetRaf);
      }
      return;
    }

    const targetTop = Math.max(0, pendingScrollRestore.scrollTop || 0);
    const innerMap = pendingScrollRestore.innerScrolls;
    const interactedId = pendingScrollRestore.lastInteractedId;
    const hasInnerTargets = Boolean(innerMap && Object.keys(innerMap).length > 0);
    const hasInteractedId =
      interactedId !== undefined && interactedId !== null && String(interactedId).trim() !== '';

    if (targetTop === 0 && !hasInnerTargets && !hasInteractedId) {
      el.scrollTop = 0;
      setPendingScrollRestore(null);
      return;
    }

    let cancelled = false;
    let rafId: number | null = null;
    let endTimer: number | null = null;
    let settleTimer: number | null = null;
    let ro: ResizeObserver | null = null;
    let flashedRow = false;
    const deadlineMs = performance.now() + 2000;

    const findRowElement = (): HTMLElement | null => {
      if (!hasInteractedId) return null;
      const raw = String(interactedId);
      const esc = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(raw) : raw.replace(/"/g, '\\"');
      return (
        (el.querySelector(`[data-row-id="${esc}"]`) as HTMLElement | null) ||
        (document.querySelector(`[data-row-id="${esc}"]`) as HTMLElement | null)
      );
    };

    const flashInteractedRow = (rowEl: HTMLElement | null) => {
      if (!rowEl || flashedRow) return;
      flashedRow = true;
      const elRect = el.getBoundingClientRect();
      const rowRect = rowEl.getBoundingClientRect();
      const isRowVisible =
        rowRect.height > 0 &&
        rowRect.top >= elRect.top + 8 &&
        rowRect.bottom <= elRect.bottom - 8;
      if (!isRowVisible) {
        rowEl.scrollIntoView({ block: 'center', behavior: 'auto' });
      }
      rowEl.classList.remove('bgs-row-flash');
      void rowEl.offsetWidth;
      rowEl.classList.add('bgs-row-flash');
      window.setTimeout(() => {
        rowEl.classList.remove('bgs-row-flash');
      }, 1600);
    };

    const cleanup = () => {
      cancelled = true;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (endTimer !== null) window.clearTimeout(endTimer);
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      ro?.disconnect();
      el.removeEventListener('wheel', cancelByUser);
      el.removeEventListener('touchmove', cancelByUser);
      el.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleScrollKeyDown, true);
    };

    const cancelByUser = () => {
      if (cancelled) return;
      cleanup();
      setPendingScrollRestore(null);
    };

    const handlePointerDown = (e: PointerEvent) => {
      const rect = el.getBoundingClientRect();
      if (e.clientX >= rect.right - 20) {
        cancelByUser();
      }
    };

    const handleScrollKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        e.key === 'PageUp' ||
        e.key === 'PageDown' ||
        (e.key === ' ' && !isEditableElement(e.target))
      ) {
        cancelByUser();
      }
    };

    const applySnapshot = (): { reachedScroll: boolean; rowEl: HTMLElement | null } => {
      if (cancelled) return { reachedScroll: true, rowEl: null };
      if (innerMap) {
        el.querySelectorAll('[data-scroll-key], [data-scroll-restore]').forEach((node) => {
          if (node instanceof HTMLElement) {
            const key = node.dataset.scrollKey || node.dataset.scrollRestore;
            const saved = key ? innerMap[key] : undefined;
            if (typeof saved === 'number' && saved > 0) {
              const innerMax = Math.max(0, node.scrollHeight - node.clientHeight);
              node.scrollTop = Math.min(saved, innerMax);
            }
          }
        });
      }

      const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
      const nextTop = Math.min(targetTop, maxScroll);
      if (targetTop > 0) {
        el.scrollTop = nextTop;
      }
      const reachedScroll = targetTop === 0 || (maxScroll >= targetTop && Math.abs(el.scrollTop - targetTop) <= 2);
      const rowEl = findRowElement();
      return { reachedScroll, rowEl };
    };

    const scheduleTry = () => {
      if (cancelled) return;
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        if (cancelled) return;
        const { reachedScroll, rowEl } = applySnapshot();
        const ready = reachedScroll && (!hasInteractedId || Boolean(rowEl));
        if (ready) {
          if (settleTimer !== null) window.clearTimeout(settleTimer);
          settleTimer = window.setTimeout(() => {
            if (cancelled) return;
            const finalCheck = applySnapshot();
            flashInteractedRow(finalCheck.rowEl);
            cleanup();
            setPendingScrollRestore(null);
          }, 90);
        } else if (performance.now() >= deadlineMs) {
          flashInteractedRow(rowEl);
          cleanup();
          setPendingScrollRestore(null);
        }
      });
    };

    el.addEventListener('wheel', cancelByUser, { passive: true });
    el.addEventListener('touchmove', cancelByUser, { passive: true });
    el.addEventListener('pointerdown', handlePointerDown, { passive: true });
    window.addEventListener('keydown', handleScrollKeyDown, true);

    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        scheduleTry();
      });
      ro.observe(el);
      if (el.firstElementChild) {
        ro.observe(el.firstElementChild);
      }
    }

    endTimer = window.setTimeout(() => {
      if (!cancelled) {
        const finalCheck = applySnapshot();
        flashInteractedRow(finalCheck.rowEl);
        cleanup();
        setPendingScrollRestore(null);
      }
    }, 2000);

    scheduleTry();

    return () => {
      cleanup();
    };
  }, [currentRoute, pendingScrollRestore, setPendingScrollRestore]);

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden bg-background text-foreground">
      {/* 1. Header Bar */}
      <TopHeader />

      {/* 2. Middle Row: Left Sidebar + Viewport */}
      <div className="flex flex-1 overflow-hidden relative">
        <LeftSidebar />

        <div className="flex-1 flex flex-col overflow-hidden bg-background">
          {activeCompany?.isFiscalArchive && (
            <div className="bg-amber-500/15 border-b border-amber-500/30 px-4 py-1.5 flex items-center justify-between text-xs">
              <span className="font-semibold text-amber-800 dark:text-amber-300">
                Viewing Archived Fiscal Year: <strong>{activeCompany.fiscalYearLabel || activeCompany.name}</strong> (Historical Data Archive)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setFiscalYearModalOpen(true)}
                  className="px-2.5 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-800 dark:text-amber-300 font-medium"
                >
                  Fiscal Year Manager
                </button>
                {primaryActiveBook && (
                  <button
                    type="button"
                    onClick={() => switchCompany(primaryActiveBook.id)}
                    className="px-2.5 py-0.5 rounded bg-amber-600 hover:bg-amber-700 text-white font-semibold"
                  >
                    Return to Live Year
                  </button>
                )}
              </div>
            </div>
          )}
          {activeCompany?.isDemo && (
            <div className="bg-rose-500/10 border-b border-rose-500/25 px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-rose-700 dark:text-rose-300">
                Demo Sandbox Mode — Create your real company anytime
              </span>
              <button
                type="button"
                onClick={() => setCreateModalOpen(true)}
                className="px-2.5 py-1 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] text-white font-bold text-[11px] transition-colors cursor-pointer"
              >
                + Create Real Company
              </button>
            </div>
          )}
          <TopQuickActions />
          <main
            ref={mainScrollRef}
            data-main-scroll="true"
            className="flex-1 overflow-y-auto px-6 pt-5 pb-8 bg-secondary/15"
          >
            {children}
          </main>
        </div>
      </div>

      {/* 3. Bottom Status Bar */}
      <BottomStatusBar />

      {/* Clickable New Online Order Floating Toast */}
      {newOrderToast && (
        <div
          role="button"
          tabIndex={0}
          onClick={() => {
            const ordNo = newOrderToast.orderNumber;
            setNewOrderToast(null);
            useUIStore.getState().navigateToOnlineOrders(ordNo || null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              const ordNo = newOrderToast.orderNumber;
              setNewOrderToast(null);
              useUIStore.getState().navigateToOnlineOrders(ordNo || null);
            }
          }}
          className="fixed bottom-12 right-5 z-[90] max-w-sm w-full bg-white dark:bg-slate-900 border border-blue-500/40 rounded-xl shadow-2xl px-4 py-3 flex items-start gap-3 cursor-pointer hover:border-blue-500 hover:bg-blue-50/40 dark:hover:bg-slate-800/90 transition-all"
          title="Click to open Online Orders"
        >
          <div className="h-9 w-9 rounded-lg bg-blue-500/15 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0 mt-0.5">
            <Bell className="w-4 h-4" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-[13px] font-bold text-slate-900 dark:text-foreground truncate">
              {newOrderToast.title}
            </div>
            <div className="text-[11.5px] text-slate-600 dark:text-muted-foreground mt-0.5 truncate">
              {newOrderToast.subtitle}
            </div>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setNewOrderToast(null);
            }}
            className="text-muted-foreground hover:text-foreground p-1 rounded-md shrink-0"
            aria-label="Dismiss notification"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Modals & Overlays */}
      <CreateCompanyModal />
      <CompanyProfileModal />
      <FiscalYearManagerModal />
      <GlobalSearchModal />
      <LockScreenOverlay />
      <AddEditPartyModal />
      <AddEditItemModal />
      <GlobalTransactionEditorModal />
      <UniversalWhatsAppShareModal />
      <UniversalEmailInvoiceModal />
      <GlobalQrLightboxModal />

      {/* Subtle Brave-style Back/Forward Gesture Pill */}
      {gestureIndicator && (
        <div
          className={`fixed top-1/2 -translate-y-1/2 z-[120] pointer-events-none px-4 py-2 rounded-full bg-slate-900/90 text-white text-xs font-bold shadow-xl backdrop-blur-sm border border-white/15 flex items-center gap-1.5 select-none ${
            gestureIndicator === 'back' ? 'left-4' : 'right-4'
          }`}
        >
          <span>{gestureIndicator === 'back' ? '← Back' : 'Forward →'}</span>
        </div>
      )}
    </div>
  );
};
