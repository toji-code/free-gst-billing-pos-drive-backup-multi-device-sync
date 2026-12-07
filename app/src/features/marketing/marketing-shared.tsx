import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  History,
  Loader2,
  RefreshCw,
  Search,
  Smartphone,
} from 'lucide-react';
import { Button } from '../../components/ui/button';
import { useCompanyStore } from '../../store/company.store';
import { useBankingStore } from '../../store/banking.store';
import { usePrintStore } from '../../store/print.store';
import { useUIStore } from '../../store/ui.store';
import { useMarketingSharedStore } from '../../store/marketing.store';
import { resolveEffectiveUpi } from '../../utils/print-calculations';
import {
  MarketingCampaignLogRecord,
  MarketingMessageType,
  WhatsAppSessionState,
} from '../../types/marketing';

export interface SubTabDefinition<T extends string> {
  id: T;
  label: string;
  badge?: number | string;
  icon?: React.ReactNode;
}

export function useMarketingToast() {
  const [toast, setToast] = useState<{ kind: 'success' | 'error' | 'info'; text: string } | null>(
    null
  );
  const showToast = useCallback((kind: 'success' | 'error' | 'info', text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => {
      setToast((cur) => (cur?.text === text ? null : cur));
    }, 4200);
  }, []);
  return { toast, showToast, dismissToast: () => setToast(null) };
}

export function useWhatsAppLiveStatus(): WhatsAppSessionState {
  const storeStatus = useMarketingSharedStore((s) => s.whatsappStatus);
  const setStoreStatus = useMarketingSharedStore((s) => s.setWhatsAppStatus);

  useEffect(() => {
    let active = true;
    void window.api.getWhatsAppStatus().then((st) => {
      if (active && st) setStoreStatus(st);
    });
    const unsub = window.api.onWhatsAppStatusChanged((st) => {
      if (st) setStoreStatus(st);
    });
    return () => {
      active = false;
      unsub();
    };
  }, [setStoreStatus]);

  return (
    storeStatus || {
      status: 'DISCONNECTED',
      phoneNumber: '',
      pushName: '',
      qrDataUrl: null,
      lastError: null,
      browserDetected: null,
      connectedAt: null,
    }
  );
}

export function useBusinessBranding() {
  const { activeCompany, fetchCompanies } = useCompanyStore();
  const { accounts: bankAccounts, loadAccounts } = useBankingStore();
  const { config: printConfig, loadConfig: loadPrintConfig } = usePrintStore();
  const [companyProfile, setCompanyProfile] = useState<any>(null);

  useEffect(() => {
    void fetchCompanies();
    void loadAccounts();
    void loadPrintConfig();
    void window.api
      .getCompanyProfile()
      .then((res) => {
        if (res?.success && res.profile) setCompanyProfile(res.profile);
      })
      .catch(() => {});
  }, [fetchCompanies, loadAccounts, loadPrintConfig]);

  const effectiveUpi = useMemo(
    () => resolveEffectiveUpi(printConfig, activeCompany, bankAccounts),
    [printConfig, activeCompany, bankAccounts]
  );

  const logoDataUrl = useMemo(() => {
    if (companyProfile?.firm_logo_base64) {
      return companyProfile.firm_logo_base64.startsWith('data:')
        ? companyProfile.firm_logo_base64
        : `data:image/png;base64,${companyProfile.firm_logo_base64}`;
    }
    return printConfig.logoDataUrl || null;
  }, [companyProfile, printConfig.logoDataUrl]);

  const businessName =
    companyProfile?.firm_name ||
    activeCompany?.name ||
    'My Business Enterprise';
  const businessPhone = companyProfile?.firm_phone || '';
  const businessAddress = companyProfile?.firm_address || '';
  const businessGstin = companyProfile?.firm_gstin || '';
  const businessState = companyProfile?.firm_state || '29-Karnataka';

  return {
    activeCompany,
    companyProfile,
    printConfig,
    bankAccounts,
    effectiveUpi,
    logoDataUrl,
    businessName,
    businessPhone,
    businessAddress,
    businessGstin,
    businessState,
  };
}

interface MarketingPageHeaderProps<T extends string = string> {
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  waState: WhatsAppSessionState;
  tabs?: SubTabDefinition<T>[];
  activeTab?: T;
  onTabChange?: (tab: T) => void;
  rightSlot?: React.ReactNode;
  toast?: { kind: 'success' | 'error' | 'info'; text: string } | null;
  equalWidthTabs?: boolean;
  hideWhatsAppPill?: boolean;
}

export function MarketingPageHeader<T extends string = string>({
  title,
  subtitle,
  icon,
  waState,
  tabs = [],
  activeTab,
  onTabChange,
  rightSlot,
  toast,
  equalWidthTabs = true,
  hideWhatsAppPill = false,
}: MarketingPageHeaderProps<T>) {
  const setCurrentRoute = useUIStore((s) => s.setCurrentRoute);
  const tabGridClass =
    tabs.length <= 1
      ? 'grid-cols-1'
      : tabs.length === 2
        ? 'grid-cols-1 sm:grid-cols-2'
        : tabs.length === 3
          ? 'grid-cols-1 md:grid-cols-3'
          : tabs.length === 4
            ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
            : 'grid-cols-2 md:grid-cols-3 lg:grid-cols-5';

  return (
    <div className="space-y-5 shrink-0">
      <div className="rounded-xl border border-slate-200/90 dark:border-border bg-white dark:bg-card px-5 py-4 shadow-xs flex flex-wrap items-center justify-between gap-4 min-h-[72px]">
        <div className="flex items-center gap-3.5 min-w-0 flex-1">
          <div className="h-10 w-10 rounded-xl bg-blue-500/10 text-primary flex items-center justify-center border border-primary/20 shrink-0">
            {icon}
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="font-sans text-[19px] font-bold tracking-[-0.015em] text-slate-900 dark:text-foreground leading-snug truncate">
              {title}
            </h1>
            <p className="text-[13px] font-normal text-slate-500 dark:text-muted-foreground leading-normal mt-0.5 truncate">{subtitle}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {rightSlot}
          {!hideWhatsAppPill && (
            <button
              type="button"
              onClick={() => setCurrentRoute('marketing-whatsapp')}
              className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold border transition-all ${
                waState.status === 'CONNECTED'
                  ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/20'
                  : 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30 hover:bg-amber-500/20'
              }`}
              title="Manage WhatsApp Multi-Device Connection"
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  waState.status === 'CONNECTED' ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'
                }`}
              />
              {waState.status === 'CONNECTED' ? (
                <span>
                  WhatsApp Connected: +{waState.phoneNumber} ({waState.pushName || 'WA'})
                </span>
              ) : (
                <span className="flex items-center gap-1">
                  <Smartphone className="w-3.5 h-3.5" />
                  WhatsApp Disconnected (Phone OTP Off)
                </span>
              )}
            </button>
          )}
        </div>
      </div>

      {toast && (
        <div
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl border text-xs font-semibold shadow-sm ${
            toast.kind === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : toast.kind === 'error'
                ? 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
                : 'bg-blue-500/10 border-blue-500/30 text-blue-700 dark:text-blue-300'
          }`}
        >
          {toast.kind === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span className="flex-1">{toast.text}</span>
        </div>
      )}

      {tabs.length > 0 && (
        <div
          className={
            equalWidthTabs
              ? `grid ${tabGridClass} gap-2.5 bg-card border border-border rounded-2xl p-2 shadow-sm w-full`
              : 'flex flex-wrap items-center justify-center gap-2.5 bg-card border border-border rounded-2xl p-2 shadow-sm w-full'
          }
        >
          {tabs.map((tab) => {
            const active = tab.id === activeTab;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onTabChange?.(tab.id)}
                className={`w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-[13px] font-bold text-center border transition-all cursor-pointer ${
                  active
                    ? 'bg-primary text-primary-foreground border-primary shadow-sm'
                    : 'bg-secondary/35 dark:bg-secondary/20 border-border/60 text-slate-600 dark:text-slate-300 hover:bg-muted/80 hover:border-border hover:text-foreground'
                }`}
              >
                {tab.icon}
                <span className="truncate">{tab.label}</span>
                {tab.badge !== undefined && Number(tab.badge) > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold shrink-0 ${
                      active ? 'bg-white/20 text-white' : 'bg-primary/15 text-primary'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface ScopedHistoryLogsPanelProps {
  title: string;
  subtitle: string;
  messageTypes: MarketingMessageType[];
  typeLabels?: Partial<Record<MarketingMessageType, string>>;
}

export const ScopedHistoryLogsPanel: React.FC<ScopedHistoryLogsPanelProps> = ({
  title,
  subtitle,
  messageTypes,
  typeLabels,
}) => {
  const [logs, setLogs] = useState<MarketingCampaignLogRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [selectedType, setSelectedType] = useState<string>('ALL');

  const fetchLogs = useCallback(async () => {
    setLoading(true);
    try {
      const filterPayload: any = {
        limit: 300,
        status: statusFilter,
        search: search.trim() || undefined,
      };
      if (selectedType !== 'ALL') {
        filterPayload.messageTypes = [selectedType];
      } else {
        filterPayload.messageTypes = messageTypes;
      }
      const rows = await window.api.listMarketingLogs(filterPayload);
      setLogs(Array.isArray(rows) ? rows : []);
    } finally {
      setLoading(false);
    }
  }, [messageTypes, selectedType, statusFilter, search]);

  useEffect(() => {
    void fetchLogs();
  }, [fetchLogs]);

  const badgeForStatus = (status: string) => {
    if (status === 'SENT')
      return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30';
    if (status === 'WA_FALLBACK')
      return 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30';
    if (status === 'FAILED')
      return 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30';
    return 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30';
  };

  return (
    <div className="bg-card border border-border rounded-xl shadow-sm overflow-hidden flex flex-col">
      <div className="px-5 py-4 border-b border-border flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <History className="w-4 h-4 text-primary" />
          <div>
            <h2 className="text-sm font-extrabold text-foreground">{title}</h2>
            <p className="text-[11px] text-muted-foreground">{subtitle}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search party, phone, ref..."
              className="pl-8 pr-3 py-1.5 text-xs bg-background border border-input rounded-lg focus:outline-none focus:border-primary w-56"
            />
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void fetchLogs()}
            disabled={loading}
          >
            {loading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
            )}
            Refresh Logs
          </Button>
        </div>
      </div>

      <div className="bg-card border border-border rounded-xl px-4 py-3 border-b flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedType('ALL')}
            className={`h-8 px-3 rounded-lg text-[12.5px] font-semibold transition-colors whitespace-nowrap ${
              selectedType === 'ALL'
                ? 'bg-primary text-primary-foreground shadow-xs'
                : 'bg-background border border-border text-muted-foreground hover:text-foreground'
            }`}
          >
            All Types
          </button>
          {messageTypes.map((mt) => (
            <button
              key={mt}
              type="button"
              onClick={() => setSelectedType(mt)}
              className={`h-8 px-3 rounded-lg text-[12.5px] font-semibold transition-colors whitespace-nowrap ${
                selectedType === mt
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'bg-background border border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              {typeLabels?.[mt] || mt.replace(/_/g, ' ')}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(['ALL', 'SENT', 'WA_FALLBACK', 'FAILED', 'SKIPPED'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`h-8 px-3 rounded-lg text-[12.5px] font-semibold transition-colors whitespace-nowrap ${
                statusFilter === st
                  ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900'
                  : 'text-muted-foreground hover:bg-muted'
              }`}
            >
              {st === 'WA_FALLBACK' ? 'wa.me' : st}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto max-h-[540px]">
        <table className="w-full text-left border-collapse">
          <thead className="sticky top-0 z-20 bg-slate-50/90 dark:bg-slate-800 border-b border-border text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-muted-foreground">
            <tr>
              <th className="py-3 px-4 font-semibold">Time</th>
              <th className="py-3 px-4 font-semibold">Type</th>
              <th className="py-3 px-4 font-semibold">Recipient / Action</th>
              <th className="py-3 px-4 font-semibold">Phone / Ref</th>
              <th className="py-3 px-4 font-semibold">Message / Attachment</th>
              <th className="py-3 px-4 font-semibold text-right">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border text-[13px]">
            {logs.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-12 text-center text-[13px] text-muted-foreground">
                  No dispatch logs recorded for this category yet.
                </td>
              </tr>
            ) : (
              logs.map((row) => (
                <tr key={row.log_id} className="hover:bg-muted/40 transition-colors">
                  <td className="py-3 px-4 whitespace-nowrap text-[12px] text-muted-foreground tabular-nums">
                    {row.sent_at}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <span className="px-2.5 py-1 rounded-full text-[11.5px] font-semibold leading-none whitespace-nowrap bg-primary/10 text-primary border border-primary/20">
                      {typeLabels?.[row.message_type] || row.message_type.replace(/_/g, ' ')}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-[13.5px] font-medium text-foreground">
                    {row.party_name || '—'}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap text-[12.5px] tabular-nums text-slate-600 dark:text-slate-300">
                    <div>{row.phone_number ? `+${row.phone_number}` : 'Local'}</div>
                    {row.ref_number && (
                      <div className="text-[11px] text-primary font-semibold tabular-nums">{row.ref_number}</div>
                    )}
                  </td>
                  <td className="py-3 px-4 max-w-md">
                    <div className="truncate text-slate-600 dark:text-slate-300" title={row.message_preview}>
                      {row.message_preview || '—'}
                    </div>
                    {row.attachment_name && (
                      <div className="text-[11px] text-muted-foreground font-mono mt-0.5 flex items-center gap-1">
                        <ExternalLink className="w-3 h-3" /> {row.attachment_name}
                      </div>
                    )}
                    {row.error_message && (
                      <div className="text-[11px] text-rose-500 mt-0.5">{row.error_message}</div>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <span
                      className={`inline-flex px-2.5 py-1 rounded-full text-[11.5px] font-semibold leading-none whitespace-nowrap border ${badgeForStatus(
                        row.status
                      )}`}
                    >
                      {row.status}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
