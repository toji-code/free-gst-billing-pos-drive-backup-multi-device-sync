import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { VirtualTableBody } from '../../components/common/VirtualTableBody';
import { dispatchPrint } from '../../services/print-dispatcher';
import {
  Activity,
  Download,
  FileSpreadsheet,
  FileText,
  Printer,
  RefreshCw,
  ScrollText,
  Search,
  ShieldAlert,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useAuthStore } from '../../store/auth.store';
import { useUIStore } from '../../store/ui.store';
import { ActivityActionType, ActivityLogRecord } from '../../types/user';
import {
  canRoleViewActivityLogs,
  getDefaultRouteForRole,
  normalizeRole,
  ROLE_METADATA_MAP,
} from '../../utils/role-permissions';
import { DateRangePickers } from '../../components/common/CalendarDatePicker';
import { Button } from '../../components/ui/button';
import { exportReportToExcel, exportToCsv } from '../../utils/export-utils';
import { buildPrintableHtmlDocument } from '../../utils/print-calculations';
import { toLocalYMD } from '../../utils/date';
import { StandardPageHeader } from '../../components/common/StandardPageHeader';
import { getInitialRouteSnapshot, useRouteNavigationState } from '../../hooks/useRouteNavigationState';
import { ModernFilterSelect } from '../../components/common/ModernFilterSelect';

const ACTION_BADGE_MAP: Record<ActivityActionType, { label: string; cls: string }> = {
  DELETE: { label: 'DELETE / CANCEL', cls: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30' },
  CREATE: { label: 'CREATE', cls: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30' },
  UPDATE: { label: 'UPDATE / EDIT', cls: 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/30' },
  FEATURE_CLICK: { label: 'FEATURE CLICK', cls: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30' },
  PAGE_VIEW: { label: 'PAGE OPEN', cls: 'bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-500/30' },
  AUTH: { label: 'AUTH / SWITCH', cls: 'bg-purple-500/15 text-purple-600 dark:text-purple-400 border-purple-500/30' },
  BACKUP: { label: 'BACKUP / RESTORE', cls: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 border-cyan-500/30' },
  EXPORT: { label: 'EXPORT / PRINT', cls: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border-indigo-500/30' },
};

function formatAuditTimestamp(raw: string): string {
  if (!raw) return '';
  const dt = new Date(raw.replace(' ', 'T'));
  if (Number.isNaN(dt.getTime())) return raw;
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const yyyy = dt.getFullYear();
  const hh = String(dt.getHours()).padStart(2, '0');
  const min = String(dt.getMinutes()).padStart(2, '0');
  const ss = String(dt.getSeconds()).padStart(2, '0');
  return `${dd}-${mm}-${yyyy} ${hh}:${min}:${ss}`;
}

export const ActivityLogsView: React.FC = () => {
  const { currentUser, users } = useAuthStore();
  const { setCurrentRoute } = useUIStore();
  const isOwner = canRoleViewActivityLogs(currentUser?.role);

  const [logs, setLogs] = useState<ActivityLogRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState({
    totalToday: 0,
    createdOrUpdated: 0,
    deletionsAndCancellations: 0,
    activeUsersCount: 0,
    uniqueUsers: [] as Array<{ user_id: number | null; user_name: string; user_role: string }>,
  });
  const [loading, setLoading] = useState(false);
  const activityScrollRef = useRef<HTMLDivElement>(null);

  // Filters
  const initialSnap = useMemo(() => getInitialRouteSnapshot('activity-logs'), []);
  const initialSnapFilters = initialSnap?.filters as Record<string, any> | undefined;
  const [search, setSearch] = useState(
    () => (typeof initialSnapFilters?.search === 'string' ? initialSnapFilters.search : '')
  );
  const [staffOrRoleFilter, setStaffOrRoleFilter] = useState<string>(
    () => (typeof initialSnapFilters?.staffOrRoleFilter === 'string' ? initialSnapFilters.staffOrRoleFilter : 'ALL')
  );
  const [actionFilter, setActionFilter] = useState<string>(
    () => (typeof initialSnapFilters?.actionFilter === 'string' ? initialSnapFilters.actionFilter : 'ALL')
  );
  const [datePreset, setDatePreset] = useState<'TODAY' | 'WEEK' | 'MONTH' | 'ALL'>(() => {
    const dp = initialSnapFilters?.datePreset;
    return dp === 'TODAY' || dp === 'WEEK' || dp === 'MONTH' ? dp : 'ALL';
  });
  const [startDate, setStartDate] = useState<string>(
    () => (typeof initialSnapFilters?.startDate === 'string' ? initialSnapFilters.startDate : '')
  );
  const [endDate, setEndDate] = useState<string>(
    () => (typeof initialSnapFilters?.endDate === 'string' ? initialSnapFilters.endDate : '')
  );

  useRouteNavigationState({
    route: 'activity-logs',
    filters: { search, staffOrRoleFilter, actionFilter, datePreset, startDate, endDate },
    onRestore: (snap) => {
      const f = snap.filters as Record<string, any> | undefined;
      if (!f || snap.isOverlayRestore) return;
      if (typeof f.search === 'string') setSearch(f.search);
      if (typeof f.staffOrRoleFilter === 'string') setStaffOrRoleFilter(f.staffOrRoleFilter);
      if (typeof f.actionFilter === 'string') setActionFilter(f.actionFilter);
      if (f.datePreset === 'TODAY' || f.datePreset === 'WEEK' || f.datePreset === 'MONTH' || f.datePreset === 'ALL') {
        setDatePreset(f.datePreset);
      }
      if (typeof f.startDate === 'string') setStartDate(f.startDate);
      if (typeof f.endDate === 'string') setEndDate(f.endDate);
    },
  });

  // Strict Owner Guard
  useEffect(() => {
    if (currentUser && !isOwner) {
      setCurrentRoute(getDefaultRouteForRole(currentUser.role));
    }
  }, [currentUser, isOwner, setCurrentRoute]);

  const applyDatePreset = (preset: 'TODAY' | 'WEEK' | 'MONTH' | 'ALL') => {
    setDatePreset(preset);
    const now = new Date();
    const today = toLocalYMD(now);
    if (preset === 'ALL') {
      setStartDate('');
      setEndDate('');
    } else if (preset === 'TODAY') {
      setStartDate(today);
      setEndDate(today);
    } else if (preset === 'WEEK') {
      const start = new Date(now);
      start.setDate(now.getDate() - 6);
      setStartDate(toLocalYMD(start));
      setEndDate(today);
    } else if (preset === 'MONTH') {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      setStartDate(toLocalYMD(start));
      setEndDate(today);
    }
  };

  const loadLogs = useCallback(async () => {
    if (!isOwner) return;
    setLoading(true);
    try {
      const isRoleFilter = staffOrRoleFilter.startsWith('ROLE:');
      const isUserFilter = staffOrRoleFilter.startsWith('USER:');
      const res = await window.api.listActivityLogs({
        search: search.trim() || undefined,
        userId: isUserFilter ? Number(staffOrRoleFilter.slice(5)) : undefined,
        role: isRoleFilter ? staffOrRoleFilter.slice(5) : 'ALL',
        actionType: actionFilter,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        limit: 500,
      });
      if (res.success) {
        setLogs(res.logs || []);
        setTotal(res.total || 0);
        if (res.summary) setSummary(res.summary);
      }
    } finally {
      setLoading(false);
    }
  }, [isOwner, search, staffOrRoleFilter, actionFilter, startDate, endDate]);

  useEffect(() => {
    if (isOwner) {
      void loadLogs();
    }
  }, [isOwner, loadLogs]);

  if (!isOwner) {
    return (
      <div className="max-w-lg mx-auto my-20 p-8 rounded-2xl border border-rose-500/30 bg-card text-center space-y-3">
        <ShieldAlert className="w-10 h-10 text-rose-600 mx-auto" />
        <h2 className="text-base font-bold text-foreground">Owner-Only Forensic Audit Trail</h2>
        <p className="text-xs text-muted-foreground">
          Activity Logs are strictly restricted to the Master Owner account. Redirecting to your authorized workspace...
        </p>
      </div>
    );
  }

  const handleExportExcel = () => {
    const rows = logs.map((l) => ({
      Timestamp: formatAuditTimestamp(l.created_at),
      User: l.user_name,
      Role: l.user_role,
      Action: l.action_type,
      Module: l.module_name,
      Reference: l.entity_id || '-',
      Description: l.description,
    }));
    exportReportToExcel(`Activity_Audit_Logs_${toLocalYMD(new Date())}`, [
      { name: 'Activity Logs', data: rows },
    ]);
  };

  const handleExportCsv = () => {
    exportToCsv(
      `Activity_Audit_Logs_${toLocalYMD(new Date())}`,
      ['Timestamp', 'User', 'Role', 'Action Type', 'Module', 'Reference', 'Description'],
      logs.map((l) => [
        formatAuditTimestamp(l.created_at),
        l.user_name,
        l.user_role,
        l.action_type,
        l.module_name,
        l.entity_id || '-',
        l.description,
      ])
    );
  };

  const handleExportPdfOrPrint = async (mode: 'pdf' | 'print') => {
    const esc = (s: string) =>
      String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
    const bodyHtml = `
      <div style="font-family: Arial, sans-serif; color: #0f172a; padding: 12px;">
        <h2 style="margin:0 0 4px 0;">Forensic Activity Audit Trail</h2>
        <p style="margin:0 0 12px 0; font-size:11px; color:#475569;">
          Generated by ${esc(currentUser?.username || 'Owner')} on ${new Date().toLocaleString()} • ${logs.length} Events
        </p>
        <table style="width:100%; border-collapse:collapse; font-size:10px;">
          <thead>
            <tr style="background:#f1f5f9; border-bottom:1px solid #cbd5e1;">
              <th style="text-align:left; padding:6px;">Timestamp</th>
              <th style="text-align:left; padding:6px;">User & Role</th>
              <th style="text-align:left; padding:6px;">Action</th>
              <th style="text-align:left; padding:6px;">Module</th>
              <th style="text-align:left; padding:6px;">Description</th>
            </tr>
          </thead>
          <tbody>
            ${logs
              .slice(0, 400)
              .map(
                (l) => `
              <tr style="border-bottom:1px solid #e2e8f0;">
                <td style="padding:5px; white-space:nowrap;">${esc(formatAuditTimestamp(l.created_at))}</td>
                <td style="padding:5px;"><strong>${esc(l.user_name)}</strong> (${esc(l.user_role)})</td>
                <td style="padding:5px;">${esc(l.action_type)}</td>
                <td style="padding:5px;">${esc(l.module_name)}</td>
                <td style="padding:5px;">${esc(l.description)}</td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;
    const html = buildPrintableHtmlDocument({
      bodyHtml,
      title: 'Forensic Activity Logs',
      paperSize: 'A4',
      orientation: 'landscape',
      marginTopMm: 8,
      marginBottomMm: 8,
      marginLeftMm: 8,
      marginRightMm: 8,
    });
    if (mode === 'pdf') {
      await window.api.exportPdf(html, {
        defaultFileName: `Activity_Logs_${toLocalYMD(new Date())}`,
        paperSize: 'A4',
        orientation: 'landscape',
      });
    } else {
      await dispatchPrint({
        module: 'reports',
        kind: 'html',
        title: `Activity_Logs_${toLocalYMD(new Date())}`,
        data: html,
      });
    }
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-150">
      <StandardPageHeader
        icon={<ScrollText className="w-5 h-5" />}
        iconClassName="bg-rose-500/10 text-rose-500 border border-rose-500/20"
        title="Forensic Activity Logs"
        subtitle="Immutable audit trail recording every page open, feature click, bill create/edit, deletion, and backup across all staff accounts"
        badge={
          <span className="text-[11.5px] px-2.5 py-1 rounded-full font-semibold leading-none whitespace-nowrap bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/30">
            OWNER ONLY
          </span>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => loadLogs()} className="h-9 px-3 rounded-lg text-[13px] font-semibold gap-1.5">
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={handleExportExcel} className="h-9 px-3 rounded-lg text-[13px] font-semibold gap-1.5">
              <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
              <span>Excel</span>
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={handleExportCsv} className="h-9 px-3 rounded-lg text-[13px] font-semibold gap-1.5">
              <Download className="w-3.5 h-3.5 text-sky-600" />
              <span>CSV</span>
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => handleExportPdfOrPrint('pdf')} className="h-9 px-3 rounded-lg text-[13px] font-semibold gap-1.5">
              <FileText className="w-3.5 h-3.5 text-rose-600" />
              <span>PDF</span>
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => handleExportPdfOrPrint('print')} className="h-9 px-3 rounded-lg text-[13px] font-semibold gap-1.5">
              <Printer className="w-3.5 h-3.5" />
              <span>Print</span>
            </Button>
          </div>
        }
      />

      {/* 4 Executive Audit KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-card border border-border rounded-2xl p-4 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold">
            <span>Total Actions Today</span>
            <Activity className="w-4 h-4 text-primary" />
          </div>
          <div className="text-2xl font-extrabold font-mono text-foreground">{summary.totalToday}</div>
          <div className="text-[11px] text-muted-foreground">Showing {logs.length} of {total} matching records</div>
        </div>

        <div className="bg-card border border-border rounded-2xl p-4 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold">
            <span>Records Created / Edited</span>
            <FileText className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="text-2xl font-extrabold font-mono text-emerald-600 dark:text-emerald-400">
            {summary.createdOrUpdated}
          </div>
          <div className="text-[11px] text-muted-foreground">Invoices, bills, payments, items &amp; vouchers</div>
        </div>

        <div className="bg-card border border-rose-500/35 bg-rose-500/5 rounded-2xl p-4 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-xs text-rose-600 dark:text-rose-400 font-bold">
            <span>Deletions &amp; Cancellations</span>
            <Trash2 className="w-4 h-4 text-rose-500" />
          </div>
          <div className="text-2xl font-extrabold font-mono text-rose-600 dark:text-rose-400">
            {summary.deletionsAndCancellations}
          </div>
          <div className="text-[11px] text-rose-600/80 dark:text-rose-300/80">Voided bills, cancelled entries &amp; purged items</div>
        </div>

        <div className="bg-card border border-border rounded-2xl p-4 shadow-xs space-y-1">
          <div className="flex items-center justify-between text-xs text-muted-foreground font-semibold">
            <span>Active Staff Accounts</span>
            <Users className="w-4 h-4 text-indigo-500" />
          </div>
          <div className="text-2xl font-extrabold font-mono text-foreground">{summary.activeUsersCount || users.length}</div>
          <div className="text-[11px] text-muted-foreground">Monitored across Owner, Manager, Accountant &amp; Biller</div>
        </div>
      </div>

      {/* Compact Two-Row Forensic Filter Card matching Sale Invoices Standard */}
      <div className="bg-card border border-border rounded-xl px-3.5 py-2.5 shadow-xs space-y-2 text-xs">
        <div className="flex flex-wrap xl:flex-nowrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 flex-1 min-w-[200px]">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search user, action description, reference ID..."
                className="w-full h-8 bg-secondary/35 border border-border rounded-lg pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/35 focus:border-primary/40 transition-all"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5 rounded"
                  title="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <ModernFilterSelect
              value={staffOrRoleFilter}
              defaultValue="ALL"
              onChange={setStaffOrRoleFilter}
              ariaLabel="Filter by Staff User or Role"
              icon={<Users className="w-3.5 h-3.5" />}
              searchPlaceholder="Filter staff or roles..."
              options={[
                { value: 'ALL', label: 'All Staff Users' },
                { value: 'ROLE:OWNER', label: 'Role: Owner' },
                { value: 'ROLE:MANAGER', label: 'Role: Manager' },
                { value: 'ROLE:ACCOUNTANT', label: 'Role: Accountant' },
                { value: 'ROLE:COUNTER_BILLER', label: 'Role: Counter Biller' },
                ...users.map((u) => ({
                  value: `USER:${u.user_id}`,
                  label: `${u.username} [${u.role}]`,
                })),
              ]}
            />
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 ml-auto shrink-0 max-w-full">
            <DateRangePickers
              startDate={startDate}
              endDate={endDate}
              onStartChange={(d) => {
                setDatePreset('ALL');
                setStartDate(d);
              }}
              onEndChange={(d) => {
                setDatePreset('ALL');
                setEndDate(d);
              }}
              allowClear
              variant="compact"
              className="shrink-0 flex-nowrap"
            />

            <div
              className="inline-flex items-center gap-0.5 bg-slate-100/90 dark:bg-slate-800/80 p-0.5 rounded-lg border border-border/70 overflow-x-auto max-w-full"
              role="group"
              aria-label="Log date range presets"
            >
              {(['TODAY', 'WEEK', 'MONTH', 'ALL'] as const).map((preset) => {
                const isActive = datePreset === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => applyDatePreset(preset)}
                    className={`px-2.5 py-1 rounded-md text-[11.5px] leading-tight transition-all whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-400 shadow-xs ring-1 ring-border/60 font-semibold'
                        : 'text-muted-foreground hover:text-foreground hover:bg-white/60 dark:hover:bg-slate-700/40 font-medium'
                    }`}
                  >
                    {preset === 'TODAY'
                      ? 'Today'
                      : preset === 'WEEK'
                        ? 'This Week'
                        : preset === 'MONTH'
                          ? 'This Month'
                          : 'All Dates'}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Action Type Pills (Role selector consolidated into Row 1 Modern Dropdown) */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-muted-foreground mr-0.5">Action:</span>
            {[
              { id: 'ALL', label: 'All Actions' },
              { id: 'DELETE', label: 'Deletions' },
              { id: 'CREATES_UPDATES', label: 'Creates & Edits' },
              { id: 'FEATURE_CLICK', label: 'Feature Clicks' },
              { id: 'PAGE_VIEW', label: 'Page Opens' },
              { id: 'AUTH_BACKUP', label: 'Logins & Backups' },
            ].map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setActionFilter(pill.id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                  actionFilter === pill.id
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'bg-secondary/40 text-muted-foreground hover:bg-secondary hover:text-foreground'
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Forensic Timeline Table (Virtualized) */}
      <div className="bg-card border border-border rounded-2xl shadow-sm overflow-hidden">
        <div ref={activityScrollRef} className="overflow-x-auto max-h-[68vh] overflow-y-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-secondary/60 text-[11px] uppercase text-muted-foreground border-b border-border">
              <tr>
                <th className="p-3 whitespace-nowrap">Timestamp</th>
                <th className="p-3">User &amp; Role</th>
                <th className="p-3">Action Type</th>
                <th className="p-3">Module / Page</th>
                <th className="p-3">Detailed Description</th>
              </tr>
            </thead>
            {logs.length === 0 ? (
              <tbody className="divide-y divide-border">
                <tr>
                  <td colSpan={5} className="p-10 text-center text-muted-foreground">
                    {loading ? 'Loading forensic logs...' : 'No activity logs match the active filters.'}
                  </td>
                </tr>
              </tbody>
            ) : (
              <VirtualTableBody
                items={logs}
                rowHeight={44}
                colCount={5}
                containerRef={activityScrollRef}
                resetKey={`${search}:${staffOrRoleFilter}:${actionFilter}:${datePreset}:${startDate}:${endDate}`}
                className="divide-y divide-border"
                renderRow={(log) => {
                  const actionMeta = ACTION_BADGE_MAP[log.action_type] || ACTION_BADGE_MAP.FEATURE_CLICK;
                  const roleMeta = ROLE_METADATA_MAP[normalizeRole(log.user_role)];
                  return (
                    <tr
                      key={log.log_id}
                      className={`hover:bg-secondary/25 transition-colors ${
                        log.action_type === 'DELETE' ? 'bg-rose-500/[0.03]' : ''
                      }`}
                    >
                      <td className="p-3 font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                        {formatAuditTimestamp(log.created_at)}
                      </td>
                      <td className="p-3 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-foreground">{log.user_name}</span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${roleMeta.badgeColor}`}>
                            {roleMeta.label}
                          </span>
                        </div>
                      </td>
                      <td className="p-3 whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${actionMeta.cls}`}>
                          {actionMeta.label}
                        </span>
                      </td>
                      <td className="p-3 whitespace-nowrap font-semibold text-foreground">
                        {log.module_name}
                      </td>
                      <td className="p-3 text-foreground">
                        <span>{log.description}</span>
                        {log.entity_id && (
                          <span className="ml-2 px-1.5 py-0.5 rounded bg-secondary font-mono text-[10px] text-muted-foreground">
                            {log.entity_id}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                }}
              />
            )}
          </table>
        </div>
      </div>
    </div>
  );
};
