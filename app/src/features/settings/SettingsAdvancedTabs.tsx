import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ExternalLink,
  FileText,
  Globe,
  KeyRound,
  Keyboard,
  Lock,
  Mail,
  Megaphone,
  MessageSquare,
  Package,
  Plus,
  QrCode,
  ShieldCheck,
  Store,
  Trash2,
  Users,
  Warehouse,
} from 'lucide-react';
import { Card, CardContent } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { Badge } from '../../components/ui/badge';
import { Input } from '../../components/ui/input';
import { CalendarDatePicker } from '../../components/common/CalendarDatePicker';
import { SettingToggleRow } from './SettingsCoreTabs';
import { DEFAULT_FOREIGN_CURRENCIES, useAppSettingsStore } from '../../store/settings.store';
import { useCompanyStore } from '../../store/company.store';
import { useUIStore } from '../../store/ui.store';
import { SidebarCustomizationPanel } from './SidebarCustomizationPanel';
import { useAuthStore } from '../../store/auth.store';
import { useInventoryStore } from '../../store/inventory.store';
import { useLedgerStore } from '../../store/ledger.store';
import { useBankingStore } from '../../store/banking.store';
import { usePrintStore } from '../../store/print.store';
import { useWhatsAppShareStore } from '../../store/whatsapp-share.store';
import { ForeignCurrencyConfig } from '../../types/settings';
import { resolveEffectiveUpi } from '../../utils/print-calculations';
import { normalizeRole, ROLE_SWITCH_RULES_SUMMARY } from '../../utils/role-permissions';
import { BASE_CURRENCY_OPTIONS } from '../../utils/currency';
import {
  CUSTOMIZABLE_SHORTCUT_ACTIONS,
  CustomShortcutBinding,
  normalizeKeyboardComboFromEvent,
  parseCustomShortcuts,
} from '../../utils/keyboard-shortcuts';

interface AdvProps {
  highlightKey?: string | null;
}

const TEMPLATE_VARIABLES = [
  '{party_name}',
  '{invoice_no}',
  '{date}',
  '{amount}',
  '{received}',
  '{balance}',
  '{company_name}',
  '{upi_id}',
];

export const MessageSettingsTab: React.FC<AdvProps> = () => {
  const { getBool, getVal, setSetting } = useAppSettingsStore();
  const { waStatus, refreshWaStatus } = useWhatsAppShareStore();
  const { activeCompany } = useCompanyStore();
  const { accounts: bankAccounts, loadAccounts } = useBankingStore();
  const { config: printConfig, loadConfig: loadPrintConfig } = usePrintStore();
  const { setCurrentRoute } = useUIStore();

  const [activeTemplateTab, setActiveTemplateTab] = useState<
    'msg_tpl_sale' | 'msg_tpl_payment_in' | 'msg_tpl_estimate' | 'msg_tpl_reminder'
  >('msg_tpl_sale');
  const [googleStatus, setGoogleStatus] = useState<{
    isConnected?: boolean;
    email?: string;
    name?: string;
    picture?: string;
    smtpConfigured?: boolean;
    smtpUser?: string;
  }>({});
  const [googleAvatarError, setGoogleAvatarError] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    void refreshWaStatus();
    if (bankAccounts.length === 0) void loadAccounts();
    void loadPrintConfig();
    const loadGoogleAndSmtp = () => {
      Promise.all([
        window.api?.getGoogleCloudStatus?.().catch(() => null),
        window.api?.getSmtpConfig?.().catch(() => null),
      ]).then(([g, smtp]) => {
        const gUser = (g?.user as { email?: string; name?: string; picture?: string } | undefined) || undefined;
        setGoogleAvatarError(false);
        setGoogleStatus({
          isConnected: Boolean(g?.isConnected),
          email: gUser?.email || '',
          name: gUser?.name || '',
          picture: gUser?.picture || '',
          smtpConfigured: Boolean(smtp?.configured),
          smtpUser: smtp?.user || '',
        });
      });
    };
    loadGoogleAndSmtp();
    window.addEventListener('bgs:google-auth-changed', loadGoogleAndSmtp);
    return () => {
      window.removeEventListener('bgs:google-auth-changed', loadGoogleAndSmtp);
    };
  }, [refreshWaStatus, bankAccounts.length, loadAccounts, loadPrintConfig]);

  const effectiveUpi = useMemo(
    () => resolveEffectiveUpi(printConfig, activeCompany, bankAccounts).upiId || 'merchant@upi',
    [printConfig, activeCompany, bankAccounts]
  );

  const activeTemplateText = getVal(activeTemplateTab, '');
  const previewText = useMemo(() => {
    const sampleMap: Record<string, string> = {
      '{party_name}': 'Acme Distributors Pvt Ltd',
      '{invoice_no}': activeTemplateTab === 'msg_tpl_payment_in' ? 'RCPT-00042' : 'INV-00108',
      '{date}': '03-12-2026',
      '{amount}': '18,900.00',
      '{received}': activeTemplateTab === 'msg_tpl_reminder' ? '0.00' : '15,000.00',
      '{balance}': activeTemplateTab === 'msg_tpl_payment_in' ? '0.00' : '3,900.00',
      '{company_name}': activeCompany?.name || 'My Business Enterprise',
      '{upi_id}': effectiveUpi,
    };
    let out = activeTemplateText;
    for (const [token, val] of Object.entries(sampleMap)) {
      out = out.split(token).join(val);
    }
    return out;
  }, [activeTemplateText, activeTemplateTab, activeCompany?.name, effectiveUpi]);

  const handleInsertVariable = (token: string) => {
    const el = textareaRef.current;
    const current = activeTemplateText;
    if (!el) {
      void setSetting(activeTemplateTab, `${current}${current ? ' ' : ''}${token}`);
      return;
    }
    const start = el.selectionStart ?? current.length;
    const end = el.selectionEnd ?? current.length;
    const next = current.slice(0, start) + token + current.slice(end);
    void setSetting(activeTemplateTab, next);
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    }, 20);
  };

  const masterMsgEnabled = getBool('txn_msg_master_enabled', true);
  const preferredChannel = getVal('msg_preferred_channel', 'whatsapp');
  const isWaConnected = waStatus.status === 'CONNECTED';
  const hasEmail = Boolean(googleStatus.isConnected || googleStatus.smtpConfigured);

  return (
    <div className="space-y-5 max-w-6xl">
      {/* Phase 38 Master Kill-Switch for All Post-Invoice / Transaction Messages */}
      <Card
        className={`border-2 transition-all ${
          masterMsgEnabled
            ? 'border-emerald-500/40 bg-emerald-500/5'
            : 'border-rose-500/40 bg-rose-500/5'
        }`}
      >
        <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <MessageSquare
                className={`w-4 h-4 ${masterMsgEnabled ? 'text-emerald-600' : 'text-rose-600'}`}
              />
              <h3 className="text-sm font-extrabold text-foreground">
                Transaction Messaging Master Switch (WhatsApp &amp; Email)
              </h3>
              <Badge
                variant="outline"
                className={`text-[10px] font-bold ${
                  masterMsgEnabled
                    ? 'border-emerald-500/40 text-emerald-700 dark:text-emerald-300 bg-emerald-500/10'
                    : 'border-rose-500/40 text-rose-700 dark:text-rose-300 bg-rose-500/10'
                }`}
              >
                {masterMsgEnabled ? 'ENABLED (ACTIVE)' : 'DISABLED GLOBALLY'}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              When turned OFF, all automatic post-invoice WhatsApp/Email prompts and background alerts are muted immediately without losing your templates below.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void setSetting('txn_msg_master_enabled', !masterMsgEnabled)}
            className={`shrink-0 px-4 py-2 rounded-lg text-xs font-bold border transition-all cursor-pointer ${
              masterMsgEnabled
                ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-700'
                : 'bg-rose-600 hover:bg-rose-700 text-white border-rose-700'
            }`}
          >
            {masterMsgEnabled ? 'Master ON — Click to Mute All' : 'Master OFF — Click to Re-Enable'}
          </button>
        </CardContent>
      </Card>

      <div
        className={`grid grid-cols-1 lg:grid-cols-12 gap-6 items-start transition-opacity ${
          masterMsgEnabled ? 'opacity-100' : 'opacity-50 pointer-events-none select-none'
        }`}
      >
      <div className="lg:col-span-7 space-y-5">
        {/* Real Delivery Channel Selector */}
        <Card className="border-border shadow-sm bg-card">
          <CardContent className="p-5 space-y-4 text-xs">
            <div className="border-b border-border pb-2">
              <h3 className="text-sm font-bold text-foreground">
                Real Delivery Channels (WhatsApp Web &amp; Gmail / SMTP)
              </h3>
              <p className="text-[11px] text-muted-foreground">
                Connected directly to your multi-device WhatsApp link and encrypted Google OAuth / SMTP credentials.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Connected WhatsApp Card */}
              <div
                onClick={() => void setSetting('msg_preferred_channel', 'whatsapp')}
                className={`p-3.5 rounded-xl border cursor-pointer transition-all space-y-2 ${
                  preferredChannel === 'whatsapp'
                    ? 'border-emerald-500 bg-emerald-500/10 ring-1 ring-emerald-500/30'
                    : 'border-border hover:bg-secondary/40'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-bold text-foreground">
                    <MessageSquare className="w-4 h-4 text-emerald-600" />
                    <span>Connected WhatsApp Account</span>
                  </div>
                  <Badge
                    variant="outline"
                    className={`text-[10px] ${
                      isWaConnected
                        ? 'border-emerald-500/40 text-emerald-600 bg-emerald-500/10'
                        : 'border-amber-500/40 text-amber-600 bg-amber-500/10'
                    }`}
                  >
                    {isWaConnected ? 'CONNECTED' : 'QR NEEDED'}
                  </Badge>
                </div>
                <div className="text-[11px] text-muted-foreground">
                  {isWaConnected
                    ? `Active Number: +${waStatus.phoneNumber || 'Linked Device'}`
                    : 'QR not linked yet (wa.me fallback ready)'}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={(e) => {
                    e.stopPropagation();
                    (window as any).__bgsPendingMarketingTab = 'connect';
                    window.dispatchEvent(new CustomEvent('bgs:open-marketing-tab', { detail: { tab: 'connect' } }));
                    setCurrentRoute('marketing');
                  }}
                  className="h-7 w-full text-[11px] gap-1"
                >
                  <QrCode className="w-3 h-3" />
                  {isWaConnected ? 'Manage WhatsApp Link →' : 'Link WhatsApp QR →'}
                </Button>
              </div>

              {/* Connected Gmail / SMTP Card */}
              <div
                onClick={() => void setSetting('msg_preferred_channel', 'email')}
                className={`p-3.5 rounded-xl border cursor-pointer transition-all space-y-2 ${
                  preferredChannel === 'email'
                    ? 'border-primary bg-primary/10 ring-1 ring-primary/30'
                    : 'border-border hover:bg-secondary/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-bold text-foreground min-w-0">
                    {googleStatus.isConnected && googleStatus.picture && !googleAvatarError ? (
                      <img
                        src={googleStatus.picture}
                        alt={googleStatus.name || googleStatus.email || 'Google'}
                        referrerPolicy="no-referrer"
                        onError={() => setGoogleAvatarError(true)}
                        className="w-5 h-5 rounded-full object-cover border border-border shrink-0"
                      />
                    ) : (
                      <Mail className="w-4 h-4 text-primary shrink-0" />
                    )}
                    <span className="truncate">Connected Gmail / SMTP</span>
                  </div>
                  <Badge
                    variant="outline"
                    className={`text-[10px] ${
                      hasEmail
                        ? 'border-emerald-500/40 text-emerald-600 bg-emerald-500/10'
                        : 'border-border text-muted-foreground'
                    }`}
                  >
                    {hasEmail ? 'CONNECTED' : 'NOT LINKED'}
                  </Badge>
                </div>
                <div className="text-[11px] text-muted-foreground truncate">
                  {googleStatus.isConnected
                    ? `Google: ${googleStatus.email}`
                    : googleStatus.smtpConfigured
                      ? `SMTP: ${googleStatus.smtpUser}`
                      : 'Configure Google Account or SMTP mailer'}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={(e) => {
                    e.stopPropagation();
                    setCurrentRoute('sync-backup');
                  }}
                  className="h-7 w-full text-[11px] gap-1"
                >
                  <ExternalLink className="w-3 h-3" />
                  {hasEmail ? 'Manage Email Settings →' : 'Connect Gmail / SMTP →'}
                </Button>
              </div>
            </div>

            <div className="pt-2 border-t border-border">
              <SettingToggleRow
                checked={getBool('msg_auto_attach_pdf', true)}
                onChange={(v) => void setSetting('msg_auto_attach_pdf', v)}
                label="Auto-Attach Official PDF Document"
                description="Generate & attach formatted A4/Thermal PDF (Sale Invoice.pdf / Payment Receipt.pdf)"
              />
            </div>
          </CardContent>
        </Card>

        {/* Triggers & Per-Document Templates */}
        <Card className="border-border shadow-sm bg-card">
          <CardContent className="p-5 space-y-4 text-xs">
            <h3 className="text-sm font-bold text-foreground border-b border-border pb-2">
              Automated / Prompted Event Triggers
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {[
                { key: 'msg_trigger_sale_invoice', label: 'Sale Invoice Created', def: true },
                { key: 'msg_trigger_pos_receipt', label: 'POS Receipt Completed', def: false },
                { key: 'msg_trigger_payment_in', label: 'Payment-In Received', def: true },
                { key: 'msg_trigger_payment_out', label: 'Payment-Out Made', def: false },
                { key: 'msg_trigger_sale_order', label: 'Sale Order / Estimate Created', def: true },
                { key: 'msg_trigger_challan', label: 'Delivery Challan Dispatched', def: true },
                { key: 'msg_trigger_overdue_reminder', label: 'Overdue Receivable Reminder', def: true },
              ].map((t) => (
                <label key={t.key} className="flex items-center gap-2 cursor-pointer py-1">
                  <input
                    type="checkbox"
                    checked={getBool(t.key, t.def)}
                    onChange={(e) => void setSetting(t.key, e.target.checked)}
                    className="rounded border-border text-primary"
                  />
                  <span className="font-medium text-foreground">{t.label}</span>
                </label>
              ))}
            </div>

            <div className="pt-3 border-t border-border space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-foreground">Per-Document Editable Template</span>
                <div className="flex flex-wrap gap-1">
                  {[
                    { key: 'msg_tpl_sale' as const, label: 'Sale Invoice' },
                    { key: 'msg_tpl_payment_in' as const, label: 'Payment-In' },
                    { key: 'msg_tpl_estimate' as const, label: 'Estimate' },
                    { key: 'msg_tpl_reminder' as const, label: 'Reminder' },
                  ].map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setActiveTemplateTab(tab.key)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                        activeTemplateTab === tab.key
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-secondary text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              <textarea
                ref={textareaRef}
                rows={5}
                value={activeTemplateText}
                onChange={(e) => void setSetting(activeTemplateTab, e.target.value)}
                className="w-full p-3 text-xs border border-border rounded-lg bg-background font-sans leading-relaxed"
              />

              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-muted-foreground">
                  Click a variable chip to insert into template:
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {TEMPLATE_VARIABLES.map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => handleInsertVariable(v)}
                      className="px-2 py-0.5 rounded bg-secondary hover:bg-primary/15 hover:text-primary border border-border font-mono text-[11px] transition-colors"
                    >
                      {v}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Live Customer Preview */}
      <div className="lg:col-span-5">
        <Card className="border-border shadow-sm bg-card">
          <CardContent className="p-5 space-y-4 text-xs">
            <h3 className="text-sm font-bold text-foreground border-b border-border pb-2 flex items-center justify-between">
              <span>Live Customer Preview ({preferredChannel === 'email' ? 'Email' : 'WhatsApp'})</span>
              <Badge variant="outline" className="text-[10px]">
                {getBool('msg_auto_attach_pdf', true) ? 'PDF Attached' : 'Text Only'}
              </Badge>
            </h3>

            {preferredChannel === 'whatsapp' ? (
              <div className="p-4 rounded-xl bg-emerald-950/90 text-slate-100 border border-emerald-700/40 space-y-2.5">
                {getBool('msg_auto_attach_pdf', true) && (
                  <div className="flex items-center gap-2 p-2.5 rounded-lg bg-emerald-900/60 border border-emerald-600/30">
                    <FileText className="w-4 h-4 text-rose-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold truncate">
                        {activeTemplateTab === 'msg_tpl_payment_in' ? 'RCPT-00042.pdf' : 'INV-00108.pdf'}
                      </div>
                      <div className="text-[10px] text-emerald-300">PDF Document • Official GST Copy</div>
                    </div>
                  </div>
                )}
                <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-emerald-50">
                  {previewText}
                </pre>
                <div className="text-[10px] text-emerald-300/80 text-right">15:18 ✓✓</div>
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-background border border-border space-y-2.5">
                <div className="text-[11px] border-b border-border pb-2 space-y-0.5">
                  <div>
                    <span className="text-muted-foreground">From:</span>{' '}
                    <strong>{googleStatus.email || googleStatus.smtpUser || activeCompany?.name}</strong>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Subject:</span>{' '}
                    <strong>Document from {activeCompany?.name || 'Company'}</strong>
                  </div>
                </div>
                <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-foreground">
                  {previewText}
                </pre>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
      </div>
    </div>
  );
};

export const MarketingStoreSettingsTab: React.FC<AdvProps> = ({ highlightKey }) => {
  const { getBool, getVal, getNum, setSetting } = useAppSettingsStore();
  const { setCurrentRoute } = useUIStore();
  const isHi = (k: string) => highlightKey === k;
  const previewWidth = Math.min(420, Math.max(260, getNum('store_live_phone_preview_width', 310)));

  return (
    <div className="space-y-5 max-w-6xl text-xs">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Card 1: WhatsApp Top Bar, Startup & Failover */}
        <Card className="border-border shadow-sm bg-card">
          <CardContent className="p-5 space-y-3">
            <h3 className="text-sm font-bold text-foreground border-b border-border pb-2 flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-emerald-600" />
              WhatsApp Session &amp; Failover Controls
            </h3>

            <SettingToggleRow
              checked={getBool('wa_privacy_mask_header', false)}
              onChange={(v) => void setSetting('wa_privacy_mask_header', v)}
              label="Mask Phone Number in Top Bar Header"
              description="Displays +91 808••••416 instead of full number on counter displays"
              highlight={isHi('wa_privacy_mask_header')}
            />
            <SettingToggleRow
              checked={getBool('wa_auto_reconnect', true)}
              onChange={(v) => void setSetting('wa_auto_reconnect', v)}
              label="Auto-Reconnect Saved WhatsApp Session on Boot"
              description="Automatically reconnect linked Chrome/LocalAuth session silently when app launches"
              highlight={isHi('wa_auto_reconnect')}
            />
            <SettingToggleRow
              checked={getBool('wa_multi_account_enabled', false)}
              onChange={(v) => void setSetting('wa_multi_account_enabled', v)}
              label="Enable Multi-WhatsApp Accounts & Automatic Failover"
              description="Off = single-account mode (recommended). Turn ON to pair 2+ numbers and auto-failover if Primary drops."
              highlight={isHi('wa_multi_account_enabled')}
            />

            <div className="pt-2 border-t border-border">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setCurrentRoute('marketing-whatsapp')}
                className="h-8 text-xs gap-1.5"
              >
                <QrCode className="w-3.5 h-3.5 text-emerald-600" />
                Open WhatsApp Connect Studio →
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Card 2: Online Store Phone Preview & Operations */}
        <Card className="border-border shadow-sm bg-card">
          <CardContent className="p-5 space-y-3.5">
            <h3 className="text-sm font-bold text-foreground border-b border-border pb-2 flex items-center gap-2">
              <Store className="w-4 h-4 text-indigo-600" />
              Online Store Display &amp; Auto-Sync Preferences
            </h3>

            <div className={isHi('store_live_phone_preview_width') ? 'ring-2 ring-amber-400/70 p-2 rounded-lg' : ''}>
              <label className="text-xs font-semibold text-foreground block mb-1">
                Live Mobile Phone Preview Width ({previewWidth}px)
              </label>
              <input
                type="range"
                min={260}
                max={420}
                step={10}
                value={previewWidth}
                onChange={(e) => void setSetting('store_live_phone_preview_width', e.target.value)}
                className="w-full accent-indigo-600 cursor-pointer"
              />
              <div className="flex justify-between text-[10px] text-muted-foreground">
                <span>Compact (260px)</span>
                <span className="font-semibold text-indigo-600">Default 310px</span>
                <span>Wide (420px)</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-semibold block mb-1">Default Orders Date Filter</label>
                <select
                  value={getVal('store_default_orders_date_filter', 'ALL')}
                  onChange={(e) => void setSetting('store_default_orders_date_filter', e.target.value)}
                  className="w-full h-8 px-2 text-xs border border-border rounded-md bg-background text-foreground"
                >
                  <option value="ALL">All Orders (Default)</option>
                  <option value="TODAY">Today Only</option>
                  <option value="THIS_WEEK">This Week</option>
                  <option value="THIS_MONTH">This Month</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] font-semibold block mb-1">Order Relay Auto-Sync Interval</label>
                <select
                  value={getVal('store_auto_sync_interval_sec', '15')}
                  onChange={(e) => void setSetting('store_auto_sync_interval_sec', e.target.value)}
                  className="w-full h-8 px-2 text-xs border border-border rounded-md bg-background text-foreground"
                >
                  <option value="15">Every 15 Seconds (Fastest)</option>
                  <option value="30">Every 30 Seconds</option>
                  <option value="60">Every 60 Seconds</option>
                </select>
              </div>
            </div>

            <SettingToggleRow
              checked={getBool('store_show_stock_badges', true)}
              onChange={(v) => void setSetting('store_show_stock_badges', v)}
              label="Show Live Stock Availability Badges on Web Storefront"
              description="Displays 'In Stock' / 'Low Stock' pills on public customer product cards"
            />

            <div className="pt-1">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setCurrentRoute('online-store-orders')}
                className="h-8 text-xs gap-1.5"
              >
                <Megaphone className="w-3.5 h-3.5 text-indigo-600" />
                Open Online Store Control Center →
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      <SidebarCustomizationPanel highlightKey={highlightKey} />
    </div>
  );
};

export const PartySettingsTab: React.FC<AdvProps> = ({ highlightKey }) => {
  const { getBool, getVal, setSetting } = useAppSettingsStore();
  const isHi = (k: string) => highlightKey === k;

  return (
    <div className="space-y-6 max-w-6xl">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 text-xs">
        <Card className="border-border shadow-sm bg-card">
          <CardContent className="p-5 space-y-3">
            <h3 className="text-sm font-bold text-foreground border-b border-border pb-2 flex items-center gap-2">
              <Users className="w-4 h-4 text-primary" />
              Party Fields &amp; Validation
            </h3>

            <SettingToggleRow
              checked={getBool('party_grouping', true)}
              onChange={(v) => void setSetting('party_grouping', v)}
              label="Party Grouping / Categories"
              description="Retailer, Wholesaler, Distributor & VIP groups"
              highlight={isHi('party_grouping')}
            />
            <SettingToggleRow
              checked={getBool('party_shipping_address', true)}
              onChange={(v) => void setSetting('party_shipping_address', v)}
              label="Separate Shipping / Delivery Address"
            />
            <SettingToggleRow
              checked={getBool('party_unique_phone', false)}
              onChange={(v) => void setSetting('party_unique_phone', v)}
              label="Enforce Unique Party Phone Number"
            />
            <SettingToggleRow
              checked={getBool('party_unique_gstin', true)}
              onChange={(v) => void setSetting('party_unique_gstin', v)}
              label="Enforce Unique Party GSTIN"
            />
            <SettingToggleRow
              checked={getBool('party_validate_gstin_checksum', true)}
              onChange={(v) => void setSetting('party_validate_gstin_checksum', v)}
              label="Validate 15-Digit GSTIN Checksum"
            />
            <SettingToggleRow
              checked={getBool('party_custom_fields_enabled', true)}
              onChange={(v) => void setSetting('party_custom_fields_enabled', v)}
              label="Custom Fields (Drug License / FSSAI / Birthday)"
              description="Enable extra regulatory & greeting date fields on party profile"
            />
          </CardContent>
        </Card>

        <Card className="border-border shadow-sm bg-card">
          <CardContent className="p-5 space-y-4">
            <h3 className="text-sm font-bold text-foreground border-b border-border pb-2">
              Credit Control &amp; Receivables
            </h3>

            <div>
              <label className="text-[11px] font-semibold block mb-1">
                Default Party Credit Limit (₹) (0 = Unlimited)
              </label>
              <Input
                type="number"
                min={0}
                value={getVal('party_default_credit_limit', '0')}
                onChange={(e) => void setSetting('party_default_credit_limit', e.target.value)}
                className="h-8 text-xs font-mono"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold block mb-1">
                Default Credit Period (Days)
              </label>
              <Input
                type="number"
                min={0}
                value={getVal('party_default_credit_days', '15')}
                onChange={(e) => void setSetting('party_default_credit_days', e.target.value)}
                className="h-8 text-xs font-mono"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold block mb-1">
                Credit Limit Enforcement Action
              </label>
              <select
                value={getVal('party_credit_limit_action', 'warn')}
                onChange={(e) => void setSetting('party_credit_limit_action', e.target.value)}
                className="w-full h-8 px-2.5 text-xs border border-border rounded-md bg-background"
              >
                <option value="warn">Warn Biller on Exceeding Credit Limit</option>
                <option value="block">Strictly Block Credit Sale Until Cleared</option>
              </select>
            </div>

            <SettingToggleRow
              checked={getBool('party_payment_reminder', true)}
              onChange={(v) => void setSetting('party_payment_reminder', v)}
              label="Enable Automatic Payment Reminder Alerts"
            />

            <div>
              <label className="text-[11px] font-semibold block mb-1">
                Reminder Frequency (Days Overdue)
              </label>
              <Input
                type="number"
                min={1}
                value={getVal('party_reminder_overdue_days', '7')}
                onChange={(e) => void setSetting('party_reminder_overdue_days', e.target.value)}
                className="h-8 text-xs font-mono"
              />
            </div>
          </CardContent>
        </Card>

        <Card className="border-border shadow-sm bg-card">
          <CardContent className="p-5 space-y-4">
            <h3 className="text-sm font-bold text-foreground border-b border-border pb-2">
              Customer Loyalty &amp; Rewards Engine
            </h3>

            <SettingToggleRow
              checked={getBool('party_loyalty_points', false)}
              onChange={(v) => void setSetting('party_loyalty_points', v)}
              label="Enable Customer Loyalty Points"
              description="Reward retail customers with redeemable points on invoices & POS"
              highlight={isHi('party_loyalty_points')}
            />

            <div>
              <label className="text-[11px] font-semibold block mb-1">
                Earn Rate — Spend Required per 1 Point (₹)
              </label>
              <Input
                type="number"
                min={1}
                value={getVal('party_loyalty_spend_per_point', '100')}
                onChange={(e) => void setSetting('party_loyalty_spend_per_point', e.target.value)}
                className="h-8 text-xs font-mono"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold block mb-1">
                Redemption Value per 1 Point (₹ Discount)
              </label>
              <Input
                type="number"
                step="0.25"
                min={0.1}
                value={getVal('party_loyalty_rupees_per_point', '1')}
                onChange={(e) => void setSetting('party_loyalty_rupees_per_point', e.target.value)}
                className="h-8 text-xs font-mono"
              />
            </div>

            <div>
              <label className="text-[11px] font-semibold block mb-1">
                Minimum Points Required to Redeem
              </label>
              <Input
                type="number"
                min={0}
                value={getVal('party_loyalty_min_redeem', '50')}
                onChange={(e) => void setSetting('party_loyalty_min_redeem', e.target.value)}
                className="h-8 text-xs font-mono"
              />
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export const ItemInventorySettingsTab: React.FC<AdvProps> = ({ highlightKey }) => {
  const { getBool, getVal, setSetting } = useAppSettingsStore();
  const { stores, loadStores } = useInventoryStore();
  const isHi = (k: string) => highlightKey === k;

  useEffect(() => {
    if (stores.length === 0) void loadStores();
  }, [stores.length, loadStores]);

  return (
    <div className="space-y-6 max-w-6xl">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
        <Card className="border-border shadow-sm bg-card">
          <CardContent className="p-5 space-y-2.5">
            <h3 className="text-sm font-bold text-foreground border-b border-border pb-2 flex items-center gap-2">
              <Package className="w-4 h-4 text-primary" />
              Catalog &amp; Pricing Controls
            </h3>

            <SettingToggleRow
              checked={getBool('item_wholesale_price_enabled', true)}
              onChange={(v) => void setSetting('item_wholesale_price_enabled', v)}
              label="Enable Wholesale Price & Minimum Wholesale Qty"
              highlight={isHi('item_wholesale_price_enabled')}
            />
            <SettingToggleRow
              checked={getBool('item_mrp_enabled', true)}
              onChange={(v) => void setSetting('item_mrp_enabled', v)}
              label='Enable MRP & "You Saved" Calculation'
            />
            <SettingToggleRow
              checked={getBool('item_secondary_units_enabled', true)}
              onChange={(v) => void setSetting('item_secondary_units_enabled', v)}
              label="Enable Secondary / Alternate Units (e.g. Box = 12 Pcs)"
            />
            <SettingToggleRow
              checked={getBool('item_category_brand_enabled', true)}
              onChange={(v) => void setSetting('item_category_brand_enabled', v)}
              label="Enable Item Category & Brand / Manufacturer Fields"
            />
            <SettingToggleRow
              checked={getBool('item_description_enabled', true)}
              onChange={(v) => void setSetting('item_description_enabled', v)}
              label="Enable Custom Item Description / Specifications"
            />
            <SettingToggleRow
              checked={getBool('item_block_adhoc_creation', false)}
              onChange={(v) => void setSetting('item_block_adhoc_creation', v)}
              label="Block Ad-Hoc Item Creation Inside Invoice Form"
              description="Require staff to add catalog SKUs from Items Master only"
            />
          </CardContent>
        </Card>

        <Card className="border-border shadow-sm bg-card">
          <CardContent className="p-5 space-y-3">
            <h3 className="text-sm font-bold text-foreground border-b border-border pb-2 flex items-center gap-2">
              <Warehouse className="w-4 h-4 text-primary" />
              Stock, Warehouse &amp; Tracking Rules
            </h3>

            <div>
              <label className="text-[11px] font-semibold block mb-1">Negative Stock Behavior</label>
              <select
                value={getVal('item_negative_stock_behavior', 'warn')}
                onChange={(e) => void setSetting('item_negative_stock_behavior', e.target.value)}
                className={`w-full h-8 px-2.5 text-xs border border-border rounded-md bg-background ${
                  isHi('item_negative_stock_behavior') ? 'ring-2 ring-amber-400' : ''
                }`}
              >
                <option value="allow">Allow Negative Stock Silently</option>
                <option value="warn">Show Warning Alert (Allow Confirm)</option>
                <option value="block">Strictly Block Sale on Insufficient Stock</option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-semibold block mb-1">Default Primary Warehouse</label>
                <select
                  value={getVal('app_default_warehouse_id', '1')}
                  onChange={(e) => void setSetting('app_default_warehouse_id', e.target.value)}
                  className="w-full h-8 px-2 text-xs border border-border rounded-md bg-background"
                >
                  {stores.length === 0 ? (
                    <option value="1">Main Warehouse / Store</option>
                  ) : (
                    stores.map((s) => (
                      <option key={s.store_id} value={String(s.store_id)}>
                        {s.store_name} ({s.store_code})
                      </option>
                    ))
                  )}
                </select>
              </div>
              <div>
                <label className="text-[11px] font-semibold block mb-1">Inventory Valuation Method</label>
                <select
                  value={getVal('item_valuation_method', 'weighted_avg')}
                  onChange={(e) => void setSetting('item_valuation_method', e.target.value)}
                  className="w-full h-8 px-2 text-xs border border-border rounded-md bg-background"
                >
                  <option value="weighted_avg">Weighted Average Cost</option>
                  <option value="fifo">FIFO (First-In, First-Out)</option>
                  <option value="last_purchase">Last Purchase Price</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <SettingToggleRow
                checked={getBool('item_batch_tracking', true)}
                onChange={(v) => void setSetting('item_batch_tracking', v)}
                label="Batch & Expiry Tracking"
              />
              <div>
                <label className="text-[11px] font-semibold block mb-1">Expiry Alert Lead Time (Days)</label>
                <Input
                  type="number"
                  min={1}
                  value={getVal('item_expiry_lead_days', '30')}
                  onChange={(e) => void setSetting('item_expiry_lead_days', e.target.value)}
                  className="h-8 text-xs font-mono"
                />
              </div>
            </div>

            <SettingToggleRow
              checked={getBool('item_serial_tracking', true)}
              onChange={(v) => void setSetting('item_serial_tracking', v)}
              label="Enable Serial / IMEI Number Tracking"
            />
            <SettingToggleRow
              checked={getBool('item_low_stock_dialog', true)}
              onChange={(v) => void setSetting('item_low_stock_dialog', v)}
              label="Enable Low Stock Alert Dialog & Dashboard Badge"
            />
            <SettingToggleRow
              checked={getBool('item_barcode_scanning', true)}
              onChange={(v) => void setSetting('item_barcode_scanning', v)}
              label="Barcode & SKU Scanner Auto-Focus"
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export const AccountingSettingsTab: React.FC<AdvProps> = ({ highlightKey }) => {
  const { getBool, getVal, setSetting } = useAppSettingsStore();
  const { activeCompany } = useCompanyStore();
  const { accounts: ledgers, loadAccounts: loadLedgers } = useLedgerStore();
  const { accounts: bankAccounts, loadAccounts: loadBanks } = useBankingStore();

  useEffect(() => {
    if (ledgers.length === 0) void loadLedgers();
    if (bankAccounts.length === 0) void loadBanks();
  }, [ledgers.length, loadLedgers, bankAccounts.length, loadBanks]);

  const cashLedgers = useMemo(
    () => ledgers.filter((a) => /cash/i.test(a.account_name) || a.account_group === 'Cash & Bank'),
    [ledgers]
  );

  return (
    <div className="space-y-6 max-w-5xl">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-xs">
        <Card className="border-border shadow-sm bg-card">
          <CardContent className="p-5 space-y-4">
            <h3 className="text-sm font-bold text-foreground border-b border-border pb-2 flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-primary" />
              Financial Year &amp; CA Book Locking
            </h3>

            {(() => {
              const fyM = Math.max(
                1,
                Math.min(12, Number(getVal('fy_start_month', getVal('acc_fiscal_year_start_month', '4'))) || 4)
              );
              const fyD = Math.max(1, Math.min(31, Number(getVal('fy_start_day', '1')) || 1));
              const now = new Date();
              const maxDay = (y: number, m: number) => new Date(y, m, 0).getDate();
              const refM = now.getMonth() + 1;
              const refD = now.getDate();
              const fyStartYr =
                refM > fyM || (refM === fyM && refD >= Math.min(fyD, maxDay(now.getFullYear(), fyM)))
                  ? now.getFullYear()
                  : now.getFullYear() - 1;
              const sObj = new Date(fyStartYr, fyM - 1, Math.min(fyD, maxDay(fyStartYr, fyM)));
              const nextObj = new Date(fyStartYr + 1, fyM - 1, Math.min(fyD, maxDay(fyStartYr + 1, fyM)));
              const eObj = new Date(nextObj.getFullYear(), nextObj.getMonth(), nextObj.getDate() - 1);
              const derivedLabel =
                sObj.getFullYear() === eObj.getFullYear()
                  ? `FY ${sObj.getFullYear()}`
                  : `FY ${sObj.getFullYear()}-${String(eObj.getFullYear()).slice(-2)}`;
              const fmtPretty = (d: Date) =>
                d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
              const applyFyPreset = (mVal: number, dVal: number) => {
                void setSetting('fy_start_month', String(mVal));
                void setSetting('fy_start_day', String(dVal));
                void setSetting('acc_fiscal_year_start_month', String(mVal));
              };
              const MONTHS = [
                'January',
                'February',
                'March',
                'April',
                'May',
                'June',
                'July',
                'August',
                'September',
                'October',
                'November',
                'December',
              ];

              return (
                <div className="space-y-3">
                  <div className="p-3 rounded-lg bg-secondary/40 border border-border flex items-center justify-between gap-2">
                    <div>
                      <div className="font-bold text-foreground">
                        Active Financial Year: {derivedLabel}
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        Cycle: {fmtPretty(sObj)} – {fmtPretty(eObj)}
                        {activeCompany?.fiscalYearLabel ? ` (Company Tag: ${activeCompany.fiscalYearLabel})` : ''}
                      </div>
                    </div>
                    <Badge variant="outline" className="text-[10px] shrink-0 font-mono">
                      {fyD} {MONTHS[fyM - 1].slice(0, 3)} Start
                    </Badge>
                  </div>

                  <div>
                    <label className="text-[11px] font-semibold block mb-1.5">Quick FY Start Presets</label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                      {[
                        { label: '1 Apr (India FY)', m: 4, d: 1 },
                        { label: '1 Jan (Calendar)', m: 1, d: 1 },
                        { label: '1 Jul (Mid-Year)', m: 7, d: 1 },
                        { label: '1 Oct (Q3 Cycle)', m: 10, d: 1 },
                      ].map((p) => {
                        const isSel = fyM === p.m && fyD === p.d;
                        return (
                          <button
                            key={p.label}
                            type="button"
                            onClick={() => applyFyPreset(p.m, p.d)}
                            className={`px-2 py-1.5 rounded-md border text-[11px] font-semibold transition-colors ${
                              isSel
                                ? 'bg-primary text-primary-foreground border-primary'
                                : 'border-border bg-background hover:bg-secondary text-foreground'
                            }`}
                          >
                            {p.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[11px] font-semibold block mb-1">Custom Start Month</label>
                      <select
                        value={String(fyM)}
                        onChange={(e) => {
                          const nextM = Number(e.target.value) || 4;
                          void setSetting('fy_start_month', String(nextM));
                          void setSetting('acc_fiscal_year_start_month', String(nextM));
                        }}
                        className="w-full h-8 px-2.5 text-xs border border-border rounded-md bg-background"
                      >
                        {MONTHS.map((name, idx) => (
                          <option key={name} value={String(idx + 1)}>
                            {name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold block mb-1">Custom Start Day</label>
                      <select
                        value={String(fyD)}
                        onChange={(e) => void setSetting('fy_start_day', e.target.value)}
                        className="w-full h-8 px-2.5 text-xs border border-border rounded-md bg-background font-mono"
                      >
                        {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                          <option key={d} value={String(d)}>
                            Day {d}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              );
            })()}

            <div
              className={`p-3 rounded-lg border ${
                highlightKey === 'acc_lock_before_date'
                  ? 'border-amber-400 bg-amber-500/10'
                  : 'border-border bg-secondary/20'
              } space-y-2`}
            >
              <div className="flex items-center justify-between">
                <label className="font-bold text-foreground flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-rose-500" />
                  Lock Backdated Entries On or Before
                </label>
                {getVal('acc_lock_before_date', '') && (
                  <button
                    type="button"
                    onClick={() => void setSetting('acc_lock_before_date', '')}
                    className="text-[11px] text-rose-600 hover:underline font-medium"
                  >
                    Unlock
                  </button>
                )}
              </div>
              <CalendarDatePicker
                value={getVal('acc_lock_before_date', '')}
                onChange={(val) => void setSetting('acc_lock_before_date', val)}
                allowClear
                placeholder="No Period Lock Active"
                className="w-full"
              />
              <p className="text-[11px] text-muted-foreground">
                Prevents creating, editing, or cancelling transactions on or before this CA-audited cutoff date.
              </p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-border shadow-sm bg-card">
          <CardContent className="p-5 space-y-3">
            <h3 className="text-sm font-bold text-foreground border-b border-border pb-2">
              Double-Entry &amp; Voucher Controls
            </h3>

            <SettingToggleRow
              checked={getBool('acc_enabled', true)}
              onChange={(v) => void setSetting('acc_enabled', v)}
              label="Enable Double-Entry Accounting Engine"
            />
            <SettingToggleRow
              checked={getBool('acc_auto_post_journals', true)}
              onChange={(v) => void setSetting('acc_auto_post_journals', v)}
              label="Auto-Post Journals on Sales, Purchases & Payments"
            />
            <SettingToggleRow
              checked={getBool('acc_cost_centers_enabled', false)}
              onChange={(v) => void setSetting('acc_cost_centers_enabled', v)}
              label="Enable Cost Centers / Department Tagging"
            />
            <SettingToggleRow
              checked={getBool('acc_require_jv_narration', true)}
              onChange={(v) => void setSetting('acc_require_jv_narration', v)}
              label="Require Narration on Manual JV & Contra Vouchers"
            />
            <SettingToggleRow
              checked={getBool('acc_show_gstr1_errors', true)}
              onChange={(v) => void setSetting('acc_show_gstr1_errors', v)}
              label="Show GSTR-1 Mismatch Badges"
            />

            <div className="grid grid-cols-2 gap-3 pt-2 border-t border-border">
              <div>
                <label className="text-[11px] font-semibold block mb-1">Default Cash Ledger</label>
                <select
                  value={getVal('acc_default_cash_account_id', '1')}
                  onChange={(e) => void setSetting('acc_default_cash_account_id', e.target.value)}
                  className="w-full h-8 px-2 text-xs border border-border rounded-md bg-background"
                >
                  {cashLedgers.length === 0 ? (
                    <option value="1">Cash in Hand</option>
                  ) : (
                    cashLedgers.map((a) => (
                      <option key={a.account_id} value={String(a.account_id)}>
                        {a.account_name}
                      </option>
                    ))
                  )}
                </select>
              </div>
              <div>
                <label className="text-[11px] font-semibold block mb-1">Default Bank Account</label>
                <select
                  value={getVal('acc_default_bank_account_id', '1')}
                  onChange={(e) => void setSetting('acc_default_bank_account_id', e.target.value)}
                  className="w-full h-8 px-2 text-xs border border-border rounded-md bg-background"
                >
                  {bankAccounts.length === 0 ? (
                    <option value="1">Primary Bank Account</option>
                  ) : (
                    bankAccounts.map((b) => (
                      <option key={b.account_id} value={String(b.account_id)}>
                        {b.account_display_name}
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export const MultiCurrencySettingsTab: React.FC<AdvProps> = () => {
  const { getBool, getVal, setSetting, setManySettings } = useAppSettingsStore();
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newSymbol, setNewSymbol] = useState('');
  const [newRate, setNewRate] = useState('');
  const [fxSyncStatus, setFxSyncStatus] = useState<string | null>(null);
  const [fxSyncing, setFxSyncing] = useState(false);

  const currencies = useMemo<ForeignCurrencyConfig[]>(() => {
    try {
      const parsed = JSON.parse(getVal('currency_rates_json', '[]'));
      return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_FOREIGN_CURRENCIES;
    } catch {
      return DEFAULT_FOREIGN_CURRENCIES;
    }
  }, [getVal]);

  const persistCurrencies = (next: ForeignCurrencyConfig[]) => {
    void setSetting('currency_rates_json', JSON.stringify(next));
  };

  const baseCode = String(getVal('currency_base_code', 'INR')).toUpperCase();

  const handleBaseCurrencyChange = (nextCode: string) => {
    const matched = BASE_CURRENCY_OPTIONS.find((b) => b.code === nextCode);
    void setManySettings({
      currency_base_code: nextCode,
      app_currency_symbol: matched?.symbol || nextCode,
      app_number_system: matched?.numberSystem || 'international',
    });
  };

  const handleFetchLiveRates = async () => {
    setFxSyncing(true);
    setFxSyncStatus(null);
    try {
      const res = await fetch(`https://open.er-api.com/v6/latest/${encodeURIComponent(baseCode)}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as { result?: string; rates?: Record<string, number> };
      const rates = json?.rates || {};
      let updatedCount = 0;
      const next = currencies.map((c) => {
        const perBase = Number(rates[c.code.toUpperCase()]);
        if (perBase > 0) {
          updatedCount++;
          const rateToBase = Math.round((1 / perBase) * 10000) / 10000;
          return { ...c, rateToInr: rateToBase };
        }
        return c;
      });
      persistCurrencies(next);
      setFxSyncStatus(`Updated ${updatedCount} live exchange rate(s) against 1 ${baseCode}.`);
    } catch {
      setFxSyncStatus('Could not reach live FX feed right now — manual rates below remain active.');
    } finally {
      setFxSyncing(false);
    }
  };

  const handleAddCurrency = () => {
    const code = newCode.trim().toUpperCase();
    const rate = parseFloat(newRate);
    if (!code || !newName.trim() || !Number.isFinite(rate) || rate <= 0) return;
    if (currencies.some((c) => c.code === code)) return;
    persistCurrencies([
      ...currencies,
      {
        code,
        name: newName.trim(),
        symbol: newSymbol.trim() || code,
        rateToInr: rate,
        decimals: 2,
        isActive: true,
      },
    ]);
    setNewCode('');
    setNewName('');
    setNewSymbol('');
    setNewRate('');
  };

  return (
    <div className="space-y-5 max-w-5xl text-xs">
      <Card className="border-border shadow-sm bg-card">
        <CardContent className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                <Globe className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-foreground">
                  Multi-Currency Billing &amp; Functional Currency Control
                </h3>
                <p className="text-[11px] text-muted-foreground">
                  Choose your Base Functional Currency, toggle foreign currency conversion on bills/POS, and customize where currency switch buttons appear.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={fxSyncing}
                onClick={() => void handleFetchLiveRates()}
                className="h-7 text-[11px]"
              >
                {fxSyncing ? 'Updating Rates...' : 'Fetch Live Rates'}
              </Button>
              <Badge variant="outline" className="text-[11px]">
                Base: {baseCode} ({getVal('app_currency_symbol', '₹')})
              </Badge>
            </div>
          </div>

          {fxSyncStatus && (
            <div className="px-3 py-2 rounded-lg border border-border bg-secondary/40 text-[11px] font-medium text-foreground">
              {fxSyncStatus}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-semibold text-foreground block mb-1">
                Base Functional Currency (Accounting &amp; Default Symbol)
              </label>
              <select
                value={baseCode}
                onChange={(e) => handleBaseCurrencyChange(e.target.value)}
                className="w-full h-8 px-2.5 text-xs border border-border rounded-md bg-background text-foreground"
              >
                {BASE_CURRENCY_OPTIONS.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.symbol} — {opt.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-semibold text-foreground block mb-1">
                Foreign Currency Display Style
              </label>
              <select
                value={getVal('currency_display_mode', 'dual_currency')}
                onChange={(e) => void setSetting('currency_display_mode', e.target.value)}
                className="w-full h-8 px-2.5 text-xs border border-border rounded-md bg-background text-foreground"
              >
                <option value="dual_currency">Dual Currency — $100.00 (₹8,450.00)</option>
                <option value="foreign_primary">Foreign Currency Primary — $100.00</option>
                <option value="base_only">Base Ledger Currency Only — ₹8,450.00</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <SettingToggleRow
              checked={getBool('currency_multi_enabled', false)}
              onChange={(v) => void setSetting('currency_multi_enabled', v)}
              label="Enable Multi-Currency Billing"
              description="Activates currency switcher buttons & live conversion"
            />
            <SettingToggleRow
              checked={getBool('currency_auto_forex_gain_loss', true)}
              onChange={(v) => void setSetting('currency_auto_forex_gain_loss', v)}
              label="Auto-Calculate Forex Gain / Loss"
              description="Convert bill totals cleanly to base ledger"
            />
            <SettingToggleRow
              checked={getBool('currency_live_exchange', false)}
              onChange={(v) => void setSetting('currency_live_exchange', v)}
              label="Allow Per-Bill Exchange Rate Edit"
              description="Customize exchange rate directly while creating invoices"
            />
          </div>

          <div className="pt-3 border-t border-border space-y-2">
            <div className="text-xs font-bold text-foreground">
              Where &amp; When to Show Different Currency Switcher
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <SettingToggleRow
                checked={getBool('currency_enable_sales', true)}
                onChange={(v) => void setSetting('currency_enable_sales', v)}
                label="Sale Invoices & Quotes"
                description="Show Currency switcher in Sale forms"
              />
              <SettingToggleRow
                checked={getBool('currency_enable_purchase', true)}
                onChange={(v) => void setSetting('currency_enable_purchase', v)}
                label="Purchase Bills & POs"
                description="Show Currency switcher in Purchase forms"
              />
              <SettingToggleRow
                checked={getBool('currency_enable_pos', false)}
                onChange={(v) => void setSetting('currency_enable_pos', v)}
                label="Counter POS Terminal"
                description="Allow FX payable view in POS"
              />
              <SettingToggleRow
                checked={getBool('currency_enable_reports', true)}
                onChange={(v) => void setSetting('currency_enable_reports', v)}
                label="Reports & Export Views"
                description="Include FX currency conversion hints"
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="border-border shadow-sm bg-card">
        <CardContent className="p-5 space-y-4">
          <h3 className="text-sm font-bold text-foreground">Configured Foreign Currencies</h3>

          <div className="border border-border rounded-lg overflow-hidden">
            <table className="w-full text-xs">
              <thead className="bg-secondary/60 border-b border-border text-left font-semibold text-muted-foreground">
                <tr>
                  <th className="p-2.5">Code</th>
                  <th className="p-2.5">Currency Name</th>
                  <th className="p-2.5">Symbol</th>
                  <th className="p-2.5 text-right">Exchange Rate (1 Unit = ₹ INR)</th>
                  <th className="p-2.5 text-center">Decimals</th>
                  <th className="p-2.5 text-center">Active</th>
                  <th className="p-2.5 text-right">Remove</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {currencies.map((c, idx) => (
                  <tr key={c.code} className="hover:bg-secondary/20">
                    <td className="p-2.5 font-mono font-bold text-foreground">{c.code}</td>
                    <td className="p-2.5 font-medium">{c.name}</td>
                    <td className="p-2.5 font-mono">{c.symbol}</td>
                    <td className="p-2.5 text-right">
                      <Input
                        type="number"
                        step="0.01"
                        min={0.01}
                        value={c.rateToInr}
                        onChange={(e) => {
                          const rate = parseFloat(e.target.value);
                          if (!Number.isFinite(rate)) return;
                          const next = currencies.map((item, i) =>
                            i === idx ? { ...item, rateToInr: rate } : item
                          );
                          persistCurrencies(next);
                        }}
                        className="h-7 w-28 ml-auto text-right font-mono text-xs"
                      />
                    </td>
                    <td className="p-2.5 text-center font-mono">{c.decimals}</td>
                    <td className="p-2.5 text-center">
                      <input
                        type="checkbox"
                        checked={c.isActive !== false}
                        onChange={(e) => {
                          const next = currencies.map((item, i) =>
                            i === idx ? { ...item, isActive: e.target.checked } : item
                          );
                          persistCurrencies(next);
                        }}
                        className="rounded border-border text-primary"
                      />
                    </td>
                    <td className="p-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => persistCurrencies(currencies.filter((_, i) => i !== idx))}
                        className="p-1 text-rose-500 hover:bg-rose-500/10 rounded"
                        title="Remove currency"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border">
            <Input
              value={newCode}
              onChange={(e) => setNewCode(e.target.value.toUpperCase().slice(0, 4))}
              placeholder="Code (JPY)"
              className="h-8 w-24 text-xs font-mono"
            />
            <Input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Currency Name (Japanese Yen)"
              className="h-8 flex-1 min-w-[160px] text-xs"
            />
            <Input
              value={newSymbol}
              onChange={(e) => setNewSymbol(e.target.value)}
              placeholder="Symbol (¥)"
              className="h-8 w-24 text-xs font-mono"
            />
            <Input
              type="number"
              step="0.01"
              value={newRate}
              onChange={(e) => setNewRate(e.target.value)}
              placeholder="Rate ₹"
              className="h-8 w-28 text-xs font-mono"
            />
            <Button type="button" size="sm" onClick={handleAddCurrency} className="h-8 gap-1 text-xs">
              <Plus className="w-3.5 h-3.5" />
              Add Currency
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};

export const UsersSecuritySettingsTab: React.FC<AdvProps> = ({ highlightKey }) => {
  const { users, lockScreen, currentUser } = useAuthStore();
  const { setCurrentRoute } = useUIStore();
  const { getBool, getVal, setSetting } = useAppSettingsStore();
  const isOwner = normalizeRole(currentUser?.role) === 'OWNER';

  const roleCounts = useMemo(() => {
    const counts = { OWNER: 0, MANAGER: 0, ACCOUNTANT: 0, COUNTER_BILLER: 0 };
    for (const u of users) {
      if (u.role in counts) (counts as any)[u.role]++;
    }
    return counts;
  }, [users]);

  return (
    <div className="space-y-5 max-w-5xl text-xs">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { label: 'Owners', count: roleCounts.OWNER, cls: 'text-primary' },
          { label: 'Managers', count: roleCounts.MANAGER, cls: 'text-emerald-600' },
          { label: 'Accountants', count: roleCounts.ACCOUNTANT, cls: 'text-amber-600' },
          { label: 'Counter Billers', count: roleCounts.COUNTER_BILLER, cls: 'text-sky-600' },
        ].map((box) => (
          <Card key={box.label} className="border-border bg-card">
            <CardContent className="p-4">
              <div className="text-[11px] text-muted-foreground font-semibold">{box.label}</div>
              <div className={`text-2xl font-black font-mono mt-1 ${box.cls}`}>{box.count}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="border-border shadow-sm bg-card">
        <CardContent className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
            <div>
              <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-primary" />
                User Roles &amp; Session Lock Summary (`urp_users`)
              </h3>
              <p className="text-[11px] text-muted-foreground">
                Add/edit staff accounts, reset passwords/PINs, or inspect 2FA in Sync, Backup &amp; Manage Accounts.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                onClick={lockScreen}
                className="h-8 text-xs gap-1.5 bg-rose-600 hover:bg-rose-700 text-white"
              >
                <Lock className="w-3.5 h-3.5" />
                Lock Terminal
              </Button>
              {isOwner && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setCurrentRoute('sync-manage-users')}
                  className="h-8 text-xs gap-1.5"
                >
                  Open Full User &amp; Role Access Manager →
                </Button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
            <div>
              <label className="text-xs font-semibold text-foreground block mb-1">
                Default Startup User on App Open
              </label>
              <select
                value={getVal('startup_default_user_id', 'last')}
                onChange={(e) => void setSetting('startup_default_user_id', e.target.value)}
                className={`w-full h-8 px-2.5 text-xs border rounded-md bg-background text-foreground ${
                  highlightKey === 'startup_default_user_id' ? 'border-amber-400 ring-2 ring-amber-400/30' : 'border-border'
                }`}
              >
                <option value="last">Remember Last Active Session</option>
                <option value="owner">Always Load Master Owner First</option>
                {users
                  .filter((u) => u.is_active !== 0)
                  .map((u) => (
                    <option key={u.user_id} value={String(u.user_id)}>
                      {u.username} ({normalizeRole(u.role)})
                      {u.role === 'COUNTER_BILLER' && !u.require_password && !u.has_pin ? ' — 1-Click Start' : ' — PIN/Pass Login'}
                    </option>
                  ))}
              </select>
              <p className="text-[11px] text-muted-foreground mt-1">
                Select which operator opens first when launching the software. Passwordless Counter Billers start directly; passworded accounts prompt first.
              </p>
            </div>

            <div className="space-y-1">
              <SettingToggleRow
                checked={getBool('owner_require_password_on_startup', false)}
                onChange={(v) => void setSetting('owner_require_password_on_startup', v)}
                label="Require Owner PIN / Password Every Time Owner Opens App"
                description="OFF by default. Toggle ON if you want Master Owner prompted for PIN/Password every startup"
                highlight={highlightKey === 'owner_require_password_on_startup'}
              />
            </div>
          </div>

          <SettingToggleRow
            checked={getBool('app_passcode_enabled', false)}
            onChange={(v) => void setSetting('app_passcode_enabled', v)}
            label="Require User PIN / Passcode on Terminal Launch & Unlock (All Roles)"
          />

          <SettingToggleRow
            checked={getBool('users_mask_cost_margin_staff', false)}
            onChange={(v) => void setSetting('users_mask_cost_margin_staff', v)}
            label="Mask Purchase Cost & Profit Margins for Counter Staff"
            description="Hide buying cost & profit badges for Counter Billers on Sale & POS views"
          />

          <div>
            <label className="text-xs font-semibold text-foreground block mb-1">
              Auto-Lock Terminal on Inactivity
            </label>
            <select
              value={getVal('app_inactivity_lock_mins', '0')}
              onChange={(e) => void setSetting('app_inactivity_lock_mins', e.target.value)}
              className="w-full max-w-xs h-8 px-2.5 text-xs border border-border rounded-md bg-background text-foreground"
            >
              <option value="0">Never Auto-Lock</option>
              <option value="5">After 5 Minutes Idle</option>
              <option value="15">After 15 Minutes Idle</option>
              <option value="30">After 30 Minutes Idle</option>
            </select>
          </div>

          <div className="divide-y divide-border">
            {users.map((u) => (
              <div key={u.user_id} className="py-2.5 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-foreground">{u.username}</span>
                  <Badge variant={u.role === 'OWNER' ? 'default' : 'secondary'} className="text-[10px]">
                    {u.role}
                  </Badge>
                  {u.has_pin && (
                    <span className="text-[11px] text-emerald-600 font-medium flex items-center gap-1">
                      <KeyRound className="w-3 h-3" /> PIN Protected
                    </span>
                  )}
                </div>
                <span className="text-[11px] text-muted-foreground font-mono">
                  {u.is_active ? 'Active' : 'Disabled'}
                </span>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Clear Role Switching & Password Authorization Matrix */}
      <Card className="border-border shadow-sm bg-card">
        <CardContent className="p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-primary" />
              Role Switching &amp; Credential Policy Rules
            </h3>
            <span className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
              Owner Password Required Before Resetting Any Role&apos;s PIN / Password
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {ROLE_SWITCH_RULES_SUMMARY.map((rule) => (
              <div key={rule.role} className="p-3.5 rounded-xl border border-border bg-secondary/20 space-y-1.5">
                <div className="font-bold text-xs text-foreground">{rule.title}</div>
                <div className="text-[11px] text-muted-foreground leading-relaxed">
                  <strong className="text-foreground">Role Switching:</strong> {rule.switchRule}
                </div>
                <div className="text-[11px] text-muted-foreground leading-relaxed">
                  <strong className="text-foreground">Password / PIN:</strong> {rule.protection}
                </div>
                <div className="text-[11px] text-muted-foreground leading-relaxed">
                  <strong className="text-foreground">Access Scope:</strong> {rule.restrictions}
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
};

const SHORTCUT_GROUPS: Array<{
  group: string;
  items: Array<{ keys: string; action: string; scope: string }>;
}> = [
  {
    group: 'Billing & Quick Entry',
    items: [
      { keys: 'Alt + S', action: 'New Sale Invoice', scope: 'Global' },
      { keys: 'Alt + P', action: 'New Purchase Bill', scope: 'Global' },
      { keys: 'Alt + Z', action: 'Open High-Speed Counter POS', scope: 'Global' },
      { keys: 'Alt + I', action: 'Record Payment-In Receipt', scope: 'Global' },
      { keys: 'Alt + O', action: 'Record Payment-Out Voucher', scope: 'Global' },
      { keys: 'Alt + E', action: 'Record Business Expense', scope: 'Global' },
    ],
  },
  {
    group: 'POS Terminal & Navigation',
    items: [
      { keys: 'Esc × 2', action: 'Exit Full-Screen Sale, Purchase & POS Pages', scope: 'Full-Screen Forms' },
      { keys: 'Ctrl + K', action: 'Global Command Search (Parties, Items, Bills)', scope: 'Global' },
      { keys: 'Ctrl + S', action: 'Save Active Invoice / Form', scope: 'Voucher Forms' },
      { keys: 'Ctrl + P', action: 'Open Universal Print Preview', scope: 'Active Document' },
      { keys: 'F1 / F2 / F3', action: 'POS Customer / Catalog Grid / Barcode Focus', scope: 'Counter POS' },
      { keys: 'F8 / F9', action: 'Hold Current Bill / Checkout & Print', scope: 'Counter POS' },
      { keys: 'Esc', action: 'Close Active Modal / Share Sheet / Dropdown', scope: 'Global' },
    ],
  },
];

export const KeyboardShortcutsSettingsTab: React.FC<AdvProps> = ({ highlightKey }) => {
  const { getBool, getVal, setSetting } = useAppSettingsStore();
  const [selectedActionId, setSelectedActionId] = useState<string>(
    CUSTOMIZABLE_SHORTCUT_ACTIONS[0].id
  );
  const [recordedCombo, setRecordedCombo] = useState<string>('');
  const [isRecordingKey, setIsRecordingKey] = useState<boolean>(false);
  const [customNote, setCustomNote] = useState<string>('');
  const [shortcutFeedback, setShortcutFeedback] = useState<string | null>(null);

  const customBindings = useMemo<CustomShortcutBinding[]>(
    () => parseCustomShortcuts(getVal('shortcuts_custom_bindings_json', '[]')),
    [getVal]
  );

  const persistBindings = (next: CustomShortcutBinding[]) => {
    void setSetting('shortcuts_custom_bindings_json', JSON.stringify(next));
  };

  const handleAddCustomBinding = () => {
    setShortcutFeedback(null);
    const combo = recordedCombo.trim();
    if (!combo) {
      setShortcutFeedback('Click the key recorder box and press a key combination first (e.g. Alt+Q, Ctrl+Shift+S, F4).');
      return;
    }
    const actionMeta = CUSTOMIZABLE_SHORTCUT_ACTIONS.find((a) => a.id === selectedActionId);
    const filtered = customBindings.filter((b) => b.combo.toLowerCase() !== combo.toLowerCase());
    const next: CustomShortcutBinding[] = [
      ...filtered,
      {
        id: `sc-${Date.now()}`,
        actionId: selectedActionId,
        combo,
        label: customNote.trim() || actionMeta?.label || selectedActionId,
        enabled: true,
      },
    ];
    persistBindings(next);
    setRecordedCombo('');
    setCustomNote('');
    setIsRecordingKey(false);
    setShortcutFeedback(`Saved custom shortcut "${combo}" → ${actionMeta?.label || selectedActionId}`);
  };

  return (
    <div className="space-y-5 max-w-5xl text-xs">
      <Card className="border-border shadow-sm bg-card">
        <CardContent className="p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-border pb-2">
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <Keyboard className="w-4 h-4 text-primary" />
              Hotkey &amp; Exit Navigation Preferences
            </h3>
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <SettingToggleRow
              checked={getBool('shortcuts_double_esc_exit', true)}
              onChange={(v) => void setSetting('shortcuts_double_esc_exit', v)}
              label="Press Esc Twice (Esc × 2) to Exit Full-Screen Bill & POS Pages"
              description="Enabled by default. Double-tapping Esc exits Sale Bill, Purchase Bill & POS screens cleanly"
              highlight={highlightKey === 'shortcuts_double_esc_exit'}
            />
            <SettingToggleRow
              checked={getBool('shortcuts_show_button_hints', true)}
              onChange={(v) => void setSetting('shortcuts_show_button_hints', v)}
              label="Show Keyboard Shortcut Badges on Header Buttons"
              description="Displays Alt+S / Alt+P / Ctrl+K key hints inside toolbar buttons"
            />
            <SettingToggleRow
              checked={getBool('shortcuts_enable_function_keys', true)}
              onChange={(v) => void setSetting('shortcuts_enable_function_keys', v)}
              label="Enable High-Speed POS Function Keys (F1–F9)"
              description="Allow rapid cashier checkout without mouse navigation"
            />
          </div>
        </CardContent>
      </Card>

      {/* Customizable Keyboard Shortcuts Builder */}
      <Card className="border-border shadow-sm bg-card">
        <CardContent className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
            <div>
              <h4 className="text-sm font-bold text-foreground flex items-center gap-2">
                <Plus className="w-4 h-4 text-primary" />
                Add Your Own Custom Keyboard Shortcuts
              </h4>
              <p className="text-[11px] text-muted-foreground">
                Add custom hotkeys alongside built-in defaults (modifier + key like <kbd className="font-mono">Alt+Q</kbd>, <kbd className="font-mono">Ctrl+Shift+B</kbd>, or <kbd className="font-mono">F4</kbd>).
              </p>
            </div>
            {customBindings.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => persistBindings([])}
                className="h-7 text-[11px] text-rose-600 hover:bg-rose-500/10"
              >
                Clear All Custom
              </Button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
            <div className="md:col-span-4">
              <label className="text-[11px] font-semibold text-foreground block mb-1">
                Action / Page to Trigger
              </label>
              <select
                value={selectedActionId}
                onChange={(e) => setSelectedActionId(e.target.value)}
                className="w-full h-8 px-2.5 text-xs border border-border rounded-md bg-background text-foreground"
              >
                {CUSTOMIZABLE_SHORTCUT_ACTIONS.map((a) => (
                  <option key={a.id} value={a.id}>
                    [{a.category}] {a.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3">
              <label className="text-[11px] font-semibold text-foreground block mb-1">
                Record Key Combination
              </label>
              <input
                type="text"
                readOnly
                value={isRecordingKey ? 'Press keys now...' : recordedCombo}
                placeholder="Click & press e.g. Alt+Q"
                onFocus={() => setIsRecordingKey(true)}
                onBlur={() => setIsRecordingKey(false)}
                onKeyDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  const combo = normalizeKeyboardComboFromEvent(e);
                  if (combo) {
                    setRecordedCombo(combo);
                    setIsRecordingKey(false);
                    setShortcutFeedback(null);
                  }
                }}
                className={`w-full h-8 px-2.5 text-xs font-mono font-bold border rounded-md cursor-pointer focus:outline-none ${
                  isRecordingKey
                    ? 'border-primary ring-2 ring-primary/30 bg-primary/5 text-primary'
                    : 'border-border bg-background text-foreground'
                }`}
              />
            </div>

            <div className="md:col-span-3">
              <label className="text-[11px] font-semibold text-foreground block mb-1">
                Optional Note / Label
              </label>
              <Input
                value={customNote}
                onChange={(e) => setCustomNote(e.target.value)}
                placeholder="e.g. Fast Cash Sale"
                className="h-8 text-xs"
              />
            </div>

            <div className="md:col-span-2">
              <Button
                type="button"
                size="sm"
                onClick={handleAddCustomBinding}
                className="w-full h-8 text-xs font-bold gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Add Key
              </Button>
            </div>
          </div>

          {shortcutFeedback && (
            <div className="px-3 py-2 rounded-lg border border-border bg-secondary/40 text-[11px] font-medium text-foreground">
              {shortcutFeedback}
            </div>
          )}

          {customBindings.length === 0 ? (
            <div className="text-center py-4 border border-dashed border-border rounded-xl text-[11px] text-muted-foreground">
              No custom shortcuts added yet. Built-in shortcuts below remain active at all times.
            </div>
          ) : (
            <div className="border border-border rounded-xl divide-y divide-border overflow-hidden">
              {customBindings.map((b) => {
                const actionMeta = CUSTOMIZABLE_SHORTCUT_ACTIONS.find((a) => a.id === b.actionId);
                return (
                  <div
                    key={b.id}
                    className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 bg-background/60"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <input
                        type="checkbox"
                        checked={b.enabled !== false}
                        onChange={(e) => {
                          const next = customBindings.map((item) =>
                            item.id === b.id ? { ...item, enabled: e.target.checked } : item
                          );
                          persistBindings(next);
                        }}
                        className="rounded border-border text-primary cursor-pointer"
                      />
                      <div className="min-w-0">
                        <div className="font-semibold text-foreground truncate">
                          {b.label || actionMeta?.label || b.actionId}
                        </div>
                        <div className="text-[10px] text-muted-foreground">
                          Action: {actionMeta?.label || b.actionId}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <kbd className="px-2.5 py-1 rounded bg-primary/10 border border-primary/30 font-mono text-[11px] font-bold text-primary">
                        {b.combo}
                      </kbd>
                      <button
                        type="button"
                        onClick={() => persistBindings(customBindings.filter((item) => item.id !== b.id))}
                        className="p-1.5 text-rose-500 hover:bg-rose-500/10 rounded"
                        title="Remove custom shortcut"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {SHORTCUT_GROUPS.map((grp) => (
          <Card key={grp.group} className="border-border shadow-sm bg-card">
            <CardContent className="p-5 space-y-3">
              <h4 className="text-sm font-bold text-foreground border-b border-border pb-2">
                {grp.group}
              </h4>
              <div className="divide-y divide-border">
                {grp.items.map((item) => (
                  <div key={item.keys} className="py-2 flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-foreground">{item.action}</div>
                      <div className="text-[10px] text-muted-foreground">{item.scope}</div>
                    </div>
                    <kbd className="px-2 py-1 rounded bg-secondary border border-border font-mono text-[11px] font-bold text-foreground shrink-0">
                      {item.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
};
