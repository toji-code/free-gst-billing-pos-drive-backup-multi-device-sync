import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ExternalLink,
  FileText,
  Globe,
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
import {
  SETTINGS_ACTION_BTN_CLASS,
  SETTINGS_INPUT_CLASS,
  SETTINGS_SELECT_CLASS,
  SETTINGS_TEXTAREA_CLASS,
  SettingRow,
  SettingToggleSwitch,
  SettingsSectionCard,
} from './SettingsPrimitives';
import type { SettingsCategoryId } from './settings-registry';
import { DEFAULT_FOREIGN_CURRENCIES, useAppSettingsStore } from '../../store/settings.store';
import { useCompanyStore } from '../../store/company.store';
import { useUIStore } from '../../store/ui.store';
import { useInventoryStore } from '../../store/inventory.store';
import { useLedgerStore } from '../../store/ledger.store';
import { useBankingStore } from '../../store/banking.store';
import { usePrintStore } from '../../store/print.store';
import { useWhatsAppShareStore } from '../../store/whatsapp-share.store';
import { usePartyStore } from '../../store/party.store';
import {
  AUTO_WHATSAPP_DELAY_OPTIONS,
  AUTO_WHATSAPP_SCOPE_META,
  AUTO_WHATSAPP_SETTINGS_KEY,
  AUTO_WHATSAPP_VISIBILITY_KEY,
  AutoWhatsAppDelayDays,
  AutoWhatsAppScopeKey,
  getRuleForScope,
  parseAutoWhatsAppRules,
  parseAutoWhatsAppVisibility,
} from '../../utils/auto-whatsapp-rules';
import {
  DEFAULT_PARTY_MODULES,
  DEFAULT_PARTY_RULES_KEY,
  DefaultPartyChoice,
  DefaultPartyModuleKey,
  getDefaultPartyRule,
  parseDefaultPartyRules,
} from '../../utils/defaultParty';
import { ForeignCurrencyConfig } from '../../types/settings';
import { resolveEffectiveUpi } from '../../utils/print-calculations';
import { BASE_CURRENCY_OPTIONS, getActiveCurrencySymbol } from '../../utils/currency';
import {
  CUSTOMIZABLE_SHORTCUT_ACTIONS,
  CustomShortcutBinding,
  normalizeKeyboardComboFromEvent,
  parseCustomShortcuts,
} from '../../utils/keyboard-shortcuts';
import { ModernSelect } from '../../components/common/ModernSelect';

interface AdvProps {
  highlightKey?: string | null;
  onNavigateCategory?: (cat: SettingsCategoryId) => void;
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

  const masterMsgEnabled = getBool('txn_msg_master_enabled', false);
  const preferredChannel = getVal('msg_preferred_channel', 'whatsapp');
  const isWaConnected = waStatus.status === 'CONNECTED';
  const hasEmail = Boolean(googleStatus.isConnected || googleStatus.smtpConfigured);

  return (
    <div className="space-y-5">
      {/* Master Kill-Switch for All Post-Invoice / Transaction Messages */}
      <Card
        className={`rounded-xl border-2 shadow-xs transition-all ${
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
            className={`shrink-0 h-9 px-4 rounded-lg text-[13px] font-semibold border transition-all cursor-pointer ${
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
        <SettingsSectionCard
          icon={<MessageSquare className="w-4 h-4 text-emerald-600" />}
          title="Real Delivery Channels (WhatsApp Web & Gmail / SMTP)"
          description="Connected directly to your multi-device WhatsApp link and encrypted Google OAuth / SMTP credentials."
          bodyClassName="space-y-4 text-xs"
        >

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
        </SettingsSectionCard>

        {/* Unified Auto-Send & Page Bar Rules Table */}
        <SettingsSectionCard
          icon={<FileText className="w-4 h-4 text-brand-600" />}
          title="Auto-Send & Page Bar Rules"
          description="One simple place to control Auto-WhatsApp delay rules (default OFF) and toggle bar visibility per page (default ON)"
          bodyClassName="space-y-4"
        >
          {(() => {
            const rawRules = useAppSettingsStore.getState().settings[AUTO_WHATSAPP_SETTINGS_KEY];
            const rulesMap = parseAutoWhatsAppRules(rawRules);
            const rawVis = useAppSettingsStore.getState().settings[AUTO_WHATSAPP_VISIBILITY_KEY];
            const vis = parseAutoWhatsAppVisibility(rawVis);

            const saveRule = (scopeKey: AutoWhatsAppScopeKey, patch: { enabled?: boolean; delayDays?: AutoWhatsAppDelayDays }) => {
              const latest = parseAutoWhatsAppRules(useAppSettingsStore.getState().settings[AUTO_WHATSAPP_SETTINGS_KEY]);
              const current = getRuleForScope(latest, scopeKey);
              void setSetting(
                AUTO_WHATSAPP_SETTINGS_KEY,
                JSON.stringify({ ...latest, [scopeKey]: { ...current, ...patch } })
              );
            };

            const saveVis = (next: { masterVisible: boolean; scopes: Partial<Record<AutoWhatsAppScopeKey, boolean>> }) => {
              void setSetting(AUTO_WHATSAPP_VISIBILITY_KEY, JSON.stringify(next));
            };

            return (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg border border-border bg-secondary/25">
                  <div>
                    <div className="text-xs font-semibold text-foreground">Show Auto-Send Bar Across App</div>
                    <div className="text-[11px] text-muted-foreground">
                      Master visibility switch — turning OFF hides every page bar without wiping saved rules
                    </div>
                  </div>
                  <SettingToggleSwitch
                    checked={vis.masterVisible}
                    onChange={(v) => saveVis({ ...vis, masterVisible: v })}
                  />
                </div>

                <div className="overflow-x-auto rounded-lg border border-border">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-secondary/50 text-muted-foreground uppercase text-[10.5px] font-semibold tracking-wider border-b border-border">
                      <tr>
                        <th className="py-2.5 px-3">Document / Trigger</th>
                        <th className="py-2.5 px-3">Auto-Send on WhatsApp</th>
                        <th className="py-2.5 px-3 text-right">Show Bar on Page</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {AUTO_WHATSAPP_SCOPE_META.map((item) => {
                        const rule = getRuleForScope(rulesMap, item.key);
                        const barVisible = vis.masterVisible && vis.scopes[item.key] !== false;
                        return (
                          <tr key={item.key} className="hover:bg-secondary/25 transition-colors">
                            <td className="py-2.5 px-3">
                              <div className="font-semibold text-foreground">{item.label}</div>
                              <div className="text-[10.5px] text-muted-foreground">{item.group}</div>
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="flex items-center gap-2.5 flex-wrap">
                                <SettingToggleSwitch
                                  checked={rule.enabled}
                                  onChange={(v) => saveRule(item.key, { enabled: v })}
                                />
                                <div className="flex items-center gap-1.5">
                                  <span className="text-[11px] text-muted-foreground">after</span>
                                  <ModernSelect
                                    aria-label={`Delay days for ${item.label}`}
                                    value={rule.delayDays}
                                    onChange={(e) =>
                                      saveRule(item.key, { delayDays: Number(e.target.value) as AutoWhatsAppDelayDays })
                                    }
                                    className="h-7 w-[68px] rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs font-mono font-semibold"
                                  >
                                    {AUTO_WHATSAPP_DELAY_OPTIONS.map((d) => (
                                      <option key={d} value={d}>
                                        {d}
                                      </option>
                                    ))}
                                  </ModernSelect>
                                  <span className="text-[11px] text-muted-foreground">days</span>
                                </div>
                              </div>
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="flex justify-end">
                                <SettingToggleSwitch
                                  checked={barVisible}
                                  disabled={!vis.masterVisible}
                                  onChange={(v) =>
                                    saveVis({
                                      ...vis,
                                      scopes: { ...vis.scopes, [item.key]: v },
                                    })
                                  }
                                />
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}

            <div className="pt-3 border-t border-slate-100 dark:border-border space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[13.5px] font-medium text-slate-900 dark:text-foreground">
                  Per-Document Editable Template
                </span>
                <div className="inline-flex flex-wrap rounded-lg bg-slate-100 dark:bg-slate-800 p-1 gap-1">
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
                      className={`h-7 px-3 rounded-md text-[12px] font-semibold transition-all ${
                        activeTemplateTab === tab.key
                          ? 'bg-white dark:bg-card text-slate-900 dark:text-foreground shadow-xs'
                          : 'text-slate-600 dark:text-muted-foreground hover:text-slate-900 dark:hover:text-foreground'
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
                className={`${SETTINGS_TEXTAREA_CLASS} p-3 font-sans leading-relaxed`}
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
        </SettingsSectionCard>
      </div>

      {/* Live Customer Preview */}
      <div className="lg:col-span-5">
        <SettingsSectionCard
          icon={<MessageSquare className="w-4 h-4 text-emerald-600" />}
          title={`Live Customer Preview (${preferredChannel === 'email' ? 'Email' : 'WhatsApp'})`}
          headerRight={
            <Badge variant="outline" className="text-[11px] font-semibold">
              {getBool('msg_auto_attach_pdf', true) ? 'PDF Attached' : 'Text Only'}
            </Badge>
          }
          bodyClassName="space-y-4 text-xs"
        >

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
        </SettingsSectionCard>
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
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        {/* Card 1: WhatsApp Top Bar, Startup & Failover */}
        <SettingsSectionCard
          icon={<MessageSquare className="w-4 h-4 text-emerald-600" />}
          title="WhatsApp Session & Failover Controls"
          description="Header number masking, auto-reconnect, and multi-device failover"
        >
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
              className={`${SETTINGS_ACTION_BTN_CLASS} gap-1.5`}
            >
              <QrCode className="w-3.5 h-3.5 text-emerald-600" />
              Open WhatsApp Connect Studio →
            </Button>
          </div>
        </SettingsSectionCard>

        {/* Card 2: Online Store Phone Preview & Operations */}
        <SettingsSectionCard
          icon={<Store className="w-4 h-4 text-indigo-600" />}
          title="Online Store Display Preferences"
          description="Live storefront mobile frame width and order list defaults"
        >
          <div className={isHi('store_live_phone_preview_width') ? 'ring-2 ring-amber-400/70 p-2 rounded-lg' : ''}>
            <label className="text-[12.5px] font-medium text-slate-700 dark:text-foreground block mb-1.5">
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
            <div className="flex justify-between text-[11px] text-slate-500 dark:text-muted-foreground">
              <span>Compact (260px)</span>
              <span className="font-semibold text-indigo-600">Default 310px</span>
              <span>Wide (420px)</span>
            </div>
          </div>

          <SettingRow
            label="Default Orders Date Filter"
            description="Pre-selected period when opening Online Orders"
            highlight={isHi('store_default_orders_date_filter')}
          >
            <ModernSelect
              value={getVal('store_default_orders_date_filter', 'ALL')}
              onChange={(e) => void setSetting('store_default_orders_date_filter', e.target.value)}
              className={`${SETTINGS_SELECT_CLASS} w-52`}
            >
              <option value="ALL">All Orders (Default)</option>
              <option value="TODAY">Today Only</option>
              <option value="THIS_WEEK">This Week</option>
              <option value="THIS_MONTH">This Month</option>
            </ModernSelect>
          </SettingRow>

          <div className="pt-2 border-t border-border">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setCurrentRoute('online-store-designer')}
              className={`${SETTINGS_ACTION_BTN_CLASS} gap-1.5`}
            >
              <Megaphone className="w-3.5 h-3.5 text-indigo-600" />
              Open Online Store Setup →
            </Button>
          </div>
        </SettingsSectionCard>
      </div>
    </div>
  );
};

export const PartySettingsTab: React.FC<AdvProps> = ({ highlightKey }) => {
  const { getBool, getVal, setSetting } = useAppSettingsStore();
  const { parties, loadParties } = usePartyStore();
  const isHi = (k: string) => highlightKey === k;

  useEffect(() => {
    if (parties.length === 0) void loadParties();
  }, [parties.length, loadParties]);

  const rawDefaultPartyJson = useAppSettingsStore((s) => s.settings[DEFAULT_PARTY_RULES_KEY]);
  const defaultPartyRules = useMemo(
    () => parseDefaultPartyRules(rawDefaultPartyJson),
    [rawDefaultPartyJson]
  );

  const sortedCustomers = useMemo(
    () =>
      [...parties]
        .filter((p) => {
          const t = Number(p.name_type ?? 0);
          return t === 1 || t === 3 || t === 0;
        })
        .sort((a, b) =>
          String(a.full_name || '').localeCompare(String(b.full_name || ''), undefined, {
            sensitivity: 'base',
          })
        ),
    [parties]
  );

  const sortedSuppliers = useMemo(
    () =>
      [...parties]
        .filter((p) => {
          const t = Number(p.name_type ?? 0);
          return t === 2 || t === 3 || t === 0;
        })
        .sort((a, b) =>
          String(a.full_name || '').localeCompare(String(b.full_name || ''), undefined, {
            sensitivity: 'base',
          })
        ),
    [parties]
  );

  const encodeChoice = (choice: DefaultPartyChoice): string => {
    if (choice.mode === 'none') return 'none';
    if (choice.mode === 'party') return `party:${choice.partyId}`;
    return 'first_asc';
  };

  const decodeChoice = (val: string): DefaultPartyChoice => {
    if (val === 'none') return { mode: 'none' };
    if (val.startsWith('party:')) {
      const id = Number(val.slice(6));
      if (Number.isFinite(id) && id > 0) return { mode: 'party', partyId: id };
    }
    return { mode: 'first_asc' };
  };

  const saveDefaultPartyRule = (moduleKey: DefaultPartyModuleKey, rawVal: string) => {
    const latest = parseDefaultPartyRules(
      useAppSettingsStore.getState().settings[DEFAULT_PARTY_RULES_KEY]
    );
    const next = {
      ...latest,
      [moduleKey]: decodeChoice(rawVal),
    };
    void setSetting(DEFAULT_PARTY_RULES_KEY, JSON.stringify(next));
  };

  return (
    <div className="space-y-5">
      <SettingsSectionCard
        icon={<Users className="w-4 h-4 text-primary" />}
        title="Default Party Selection (Per Module)"
        description="Choose which party auto-selects when creating a new Sale, POS bill, Purchase, or other voucher. Defaults to the first party alphabetically (A–Z) — never forces 'Cash Sale'."
      >
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {DEFAULT_PARTY_MODULES.map((mod) => {
            const rule = getDefaultPartyRule(defaultPartyRules, mod.key);
            const candidates =
              mod.partyKind === 'supplier'
                ? sortedSuppliers.length > 0
                  ? sortedSuppliers
                  : parties
                : sortedCustomers.length > 0
                ? sortedCustomers
                : parties;
            return (
              <div key={mod.key} className="space-y-1.5">
                <label className="text-[12.5px] font-medium text-slate-700 dark:text-foreground block">
                  {mod.label}
                </label>
                <ModernSelect
                  aria-label={`Default party for ${mod.label}`}
                  value={encodeChoice(rule)}
                  onChange={(e) => saveDefaultPartyRule(mod.key, e.target.value)}
                  className={SETTINGS_SELECT_CLASS}
                >
                  <option value="first_asc">Top party in list (A–Z)</option>
                  <option value="none">None (leave blank)</option>
                  {candidates.map((p) => {
                    const pid = p.name_id ?? (p as any).id;
                    return (
                      <option key={pid} value={`party:${pid}`}>
                        {p.full_name}
                      </option>
                    );
                  })}
                </ModernSelect>
              </div>
            );
          })}
        </div>
      </SettingsSectionCard>

      <SettingsSectionCard
        icon={<Users className="w-4 h-4" />}
        title="Customer Loyalty & Rewards Engine"
        description="Configure loyalty point earning & redemption in Counter POS"
      >
        <SettingToggleRow
          checked={getBool('party_loyalty_points', false)}
          onChange={(v) => void setSetting('party_loyalty_points', v)}
          label="Enable Customer Loyalty Points"
          description="Reward retail customers with redeemable points on invoices & POS"
          highlight={isHi('party_loyalty_points')}
        />

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-border">
          <div>
            <label className="text-[12.5px] font-medium text-slate-700 dark:text-foreground block mb-1.5">
              Redemption Value per 1 Point ({getActiveCurrencySymbol()} Discount)
            </label>
            <Input
              type="number"
              step="0.25"
              min={0.1}
              value={getVal('party_loyalty_rupees_per_point', '1')}
              onChange={(e) => void setSetting('party_loyalty_rupees_per_point', e.target.value)}
              className={`${SETTINGS_INPUT_CLASS} font-mono`}
            />
          </div>

          <div>
            <label className="text-[12.5px] font-medium text-slate-700 dark:text-foreground block mb-1.5">
              Minimum Points Required to Redeem
            </label>
            <Input
              type="number"
              min={0}
              value={getVal('party_loyalty_min_redeem', '50')}
              onChange={(e) => void setSetting('party_loyalty_min_redeem', e.target.value)}
              className={`${SETTINGS_INPUT_CLASS} font-mono`}
            />
          </div>
        </div>
      </SettingsSectionCard>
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
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        <SettingsSectionCard
          icon={<Package className="w-4 h-4" />}
          title="Catalog Creation Rules"
          description="Control how new items can be entered during invoicing"
        >
          <SettingToggleRow
            checked={getBool('item_block_adhoc_creation', false)}
            onChange={(v) => void setSetting('item_block_adhoc_creation', v)}
            label="Block Ad-Hoc Item Creation Inside Invoice Form"
            description="Require staff to add catalog SKUs from Items Master only"
            highlight={isHi('item_block_adhoc_creation')}
          />
          <SettingToggleRow
            checked={getBool('item_batch_tracking', true)}
            onChange={(v) => void setSetting('item_batch_tracking', v)}
            label="Batch & Expiry Tracking"
            description="Show batch picker and expiry tracking across POS & item batches"
            highlight={isHi('item_batch_tracking')}
          />
        </SettingsSectionCard>

        <SettingsSectionCard
          icon={<Warehouse className="w-4 h-4" />}
          title="Stock, Warehouse & Godown Rules"
          description="Multi-godown inventory tracking, default dispatch location, and negative stock policy"
        >
          <SettingToggleRow
            checked={getBool('app_godowns_enabled', true)}
            onChange={(val) => void setSetting('app_godowns_enabled', val)}
            label="Multi-Warehouse & Godown Transfers"
            description="Track inventory per warehouse and manage inter-godown stock transfers"
            highlight={isHi('app_godowns_enabled')}
          />

          <SettingRow
            label="Negative Stock Behavior"
            description="Action taken when selling beyond available quantity"
            highlight={isHi('item_negative_stock_behavior')}
          >
            <ModernSelect
              value={getVal('item_negative_stock_behavior', 'warn')}
              onChange={(e) => void setSetting('item_negative_stock_behavior', e.target.value)}
              className={`${SETTINGS_SELECT_CLASS} w-64`}
            >
              <option value="allow">Allow Negative Stock Silently</option>
              <option value="warn">Show Warning Alert (Allow Confirm)</option>
              <option value="block">Strictly Block Sale on Insufficient Stock</option>
            </ModernSelect>
          </SettingRow>

          <SettingRow
            label="Default Primary Warehouse"
            description="Pre-selected dispatch godown on new invoices & POS"
            highlight={isHi('app_default_warehouse_id')}
          >
            <ModernSelect
              value={getVal('app_default_warehouse_id', '1')}
              onChange={(e) => void setSetting('app_default_warehouse_id', e.target.value)}
              className={`${SETTINGS_SELECT_CLASS} w-64`}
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
            </ModernSelect>
          </SettingRow>
        </SettingsSectionCard>
      </div>
    </div>
  );
};

export const AccountingSettingsTab: React.FC<AdvProps> = ({ highlightKey }) => {
  const { getBool, getVal, setSetting } = useAppSettingsStore();
  const { activeCompany } = useCompanyStore();

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-start">
        <SettingsSectionCard
          icon={<BookOpen className="w-4 h-4" />}
          title="Financial Year & CA Book Locking"
          description="Set your fiscal year boundary and cut-off date preventing backdated edits"
        >
          {(() => {
            const fyM = Math.max(
              1,
              Math.min(12, Number(getVal('fy_start_month', '4')) || 4)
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
                    <div className="font-bold text-foreground text-[13px]">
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
                  <label className="text-[12px] font-medium text-slate-700 dark:text-foreground block mb-1.5">
                    Quick FY Start Presets
                  </label>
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
                          className={`h-8 px-2 rounded-lg border text-[11px] font-semibold transition-colors ${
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
                    <label className="text-[12.5px] font-medium text-slate-700 dark:text-foreground block mb-1.5">
                      Custom Start Month
                    </label>
                    <ModernSelect
                      value={String(fyM)}
                      onChange={(e) => {
                        const nextM = Number(e.target.value) || 4;
                        void setSetting('fy_start_month', String(nextM));
                      }}
                      className={`${SETTINGS_SELECT_CLASS} w-full`}
                    >
                      {MONTHS.map((name, idx) => (
                        <option key={name} value={String(idx + 1)}>
                          {name}
                        </option>
                      ))}
                    </ModernSelect>
                  </div>
                  <div>
                    <label className="text-[12.5px] font-medium text-slate-700 dark:text-foreground block mb-1.5">
                      Custom Start Day
                    </label>
                    <ModernSelect
                      value={String(fyD)}
                      onChange={(e) => void setSetting('fy_start_day', e.target.value)}
                      className={`${SETTINGS_SELECT_CLASS} w-full font-mono`}
                    >
                      {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                        <option key={d} value={String(d)}>
                          Day {d}
                        </option>
                      ))}
                    </ModernSelect>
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
              <label className="text-[13px] font-semibold text-foreground flex items-center gap-1.5">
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
        </SettingsSectionCard>

        <SettingsSectionCard
          icon={<ShieldCheck className="w-4 h-4" />}
          title="Double-Entry & Books Module"
          description="Enable general ledger, Day Book, Trial Balance, and Balance Sheet workflows"
        >
          <SettingToggleRow
            checked={getBool('acc_enabled', true)}
            onChange={(v) => void setSetting('acc_enabled', v)}
            label="Enable Double-Entry Accounting Engine"
            description="Controls visibility of the Accounting module & automated ledger posting"
            highlight={highlightKey === 'acc_enabled'}
          />
        </SettingsSectionCard>
      </div>
    </div>
  );
};

export const MultiCurrencySettingsTab: React.FC<AdvProps> = ({ highlightKey }) => {
  const { getBool, getVal, setSetting } = useAppSettingsStore();
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [newSymbol, setNewSymbol] = useState('');
  const [newRate, setNewRate] = useState('');
  const [fxSyncStatus, setFxSyncStatus] = useState<string | null>(null);
  const [fxSyncing, setFxSyncing] = useState(false);

  const rawRatesJson = getVal('currency_rates_json', '');
  const baseCode = String(getVal('currency_base_code', 'INR')).trim().toUpperCase();
  const baseSymbol = getActiveCurrencySymbol();

  const currencies = useMemo<ForeignCurrencyConfig[]>(() => {
    try {
      const parsed = JSON.parse(rawRatesJson || '[]');
      return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_FOREIGN_CURRENCIES;
    } catch {
      return DEFAULT_FOREIGN_CURRENCIES;
    }
  }, [rawRatesJson]);

  const visibleForeignCurrencies = useMemo(
    () => currencies.filter((c) => String(c.code || '').trim().toUpperCase() !== baseCode),
    [currencies, baseCode]
  );

  const persistCurrencies = (next: ForeignCurrencyConfig[]) => {
    void setSetting('currency_rates_json', JSON.stringify(next));
  };

  useEffect(() => {
    const trimmed = String(rawRatesJson || '').trim();
    let isEmptyOrInvalid = !trimmed || trimmed === '[]';
    if (!isEmptyOrInvalid) {
      try {
        const parsed = JSON.parse(trimmed);
        if (!Array.isArray(parsed) || parsed.length === 0) isEmptyOrInvalid = true;
      } catch {
        isEmptyOrInvalid = true;
      }
    }
    if (isEmptyOrInvalid) {
      void setSetting('currency_rates_json', JSON.stringify(DEFAULT_FOREIGN_CURRENCIES));
    }
  }, [rawRatesJson, setSetting]);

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
        const codeUpper = c.code.toUpperCase();
        if (codeUpper === baseCode) return c;
        const perBase = Number(rates[codeUpper]);
        if (perBase > 0) {
          updatedCount++;
          const rateToBase = Math.round((1 / perBase) * 10000) / 10000;
          return { ...c, rateToInr: rateToBase };
        }
        return c;
      });
      persistCurrencies(next);
      setFxSyncStatus(
        updatedCount > 0
          ? `Updated ${updatedCount} live exchange rate(s) against 1 ${baseCode} at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`
          : `No matching FX rates returned for ${baseCode}. Manual rates remain active.`
      );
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
    if (code === baseCode) {
      setFxSyncStatus(`${code} is already your Base Functional Currency and does not need an FX rate.`);
      return;
    }
    if (currencies.some((c) => c.code.toUpperCase() === code)) return;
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
    setFxSyncStatus(`Added foreign currency ${code} (1 ${code} = ${rate} ${baseCode}).`);
  };

  return (
    <div className="space-y-5">
      <SettingsSectionCard
        icon={<Globe className="w-4 h-4" />}
        title="Multi-Currency Billing & Functional Currency Control"
        description="Set your base business currency, foreign currency billing switches, and live FX rates"
        headerRight={
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={fxSyncing}
            onClick={() => void handleFetchLiveRates()}
            className={SETTINGS_ACTION_BTN_CLASS}
          >
            {fxSyncing ? 'Updating Rates...' : 'Fetch Live Rates'}
          </Button>
        }
      >
        {fxSyncStatus && (
          <div className="px-3 py-2 rounded-lg border border-border bg-secondary/40 text-[12px] font-medium text-foreground">
            {fxSyncStatus}
          </div>
        )}

        <SettingRow
          label="Base Business Currency"
          description="Functional accounting & invoice currency (updates symbol globally across bills, KPIs & prints)"
          highlight={highlightKey === 'currency_base_code' || highlightKey === 'app_currency_symbol'}
        >
          <ModernSelect
            value={getVal('currency_base_code', 'INR')}
            onChange={(e) => void setSetting('currency_base_code', e.target.value)}
            className={`${SETTINGS_SELECT_CLASS} w-64`}
          >
            {BASE_CURRENCY_OPTIONS.map((opt) => (
              <option key={opt.code} value={opt.code}>
                {opt.symbol} — {opt.name}
              </option>
            ))}
          </ModernSelect>
        </SettingRow>

        <SettingToggleRow
          checked={getBool('currency_multi_enabled', false)}
          onChange={(v) => {
            void setSetting('currency_multi_enabled', v);
            if (v) {
              if (!rawRatesJson || rawRatesJson.trim() === '' || rawRatesJson.trim() === '[]') {
                void setSetting('currency_rates_json', JSON.stringify(DEFAULT_FOREIGN_CURRENCIES));
              }
              if (getVal('currency_enable_pos', '') === '') {
                void setSetting('currency_enable_pos', true);
              }
            }
          }}
          label="Enable Multi-Currency Billing"
          description="Activates foreign currency switcher buttons & live conversion across vouchers"
          highlight={highlightKey === 'currency_multi_enabled'}
        />

        <SettingRow
          label="Foreign Currency Display Style"
          description="Format shown alongside base ledger currency"
          highlight={highlightKey === 'currency_display_mode'}
        >
          <ModernSelect
            value={getVal('currency_display_mode', 'dual_currency')}
            onChange={(e) => void setSetting('currency_display_mode', e.target.value)}
            className={`${SETTINGS_SELECT_CLASS} w-80`}
          >
            <option value="dual_currency">Dual Currency — $100.00 ({baseSymbol}8,450.00)</option>
            <option value="foreign_primary">Foreign Currency Primary — $100.00</option>
            <option value="base_only">Base Ledger Currency Only — {baseSymbol}8,450.00</option>
          </ModernSelect>
        </SettingRow>

        <div className="pt-2 border-t border-slate-100 dark:border-border space-y-2">
          <div className="text-[12.5px] font-semibold text-slate-900 dark:text-foreground">
            Where Currency Switcher Pills Appear
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <SettingToggleRow
              checked={getBool('currency_enable_sales', true)}
              onChange={(v) => void setSetting('currency_enable_sales', v)}
              label="Sale Invoices & Quotes"
              description="Show currency switcher in Sale forms"
            />
            <SettingToggleRow
              checked={getBool('currency_enable_purchase', true)}
              onChange={(v) => void setSetting('currency_enable_purchase', v)}
              label="Purchase Bills & POs"
              description="Show currency switcher in Purchase forms"
            />
            <SettingToggleRow
              checked={getBool('currency_enable_pos', true)}
              onChange={(v) => void setSetting('currency_enable_pos', v)}
              label="Counter POS Terminal"
              description="Allow FX payable view in POS"
            />
          </div>
        </div>
      </SettingsSectionCard>

      <SettingsSectionCard
        icon={<Globe className="w-4 h-4" />}
        title="Configured Foreign Currencies"
        description={`Rates defined per 1 foreign unit relative to your base currency (${baseSymbol} ${baseCode})`}
      >

          <div className="border border-border rounded-lg overflow-hidden">
            <table className="w-full text-xs">
              <thead className="bg-secondary/60 border-b border-border text-left font-semibold text-muted-foreground">
                <tr>
                  <th className="p-2.5">Code</th>
                  <th className="p-2.5">Currency Name</th>
                  <th className="p-2.5">Symbol</th>
                  <th className="p-2.5 text-right">Exchange Rate (1 Unit = {getActiveCurrencySymbol()} {baseCode})</th>
                  <th className="p-2.5 text-center">Decimals</th>
                  <th className="p-2.5 text-center">Active</th>
                  <th className="p-2.5 text-right">Remove</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {visibleForeignCurrencies.map((c) => (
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
                          const next = currencies.map((item) =>
                            item.code === c.code ? { ...item, rateToInr: rate } : item
                          );
                          persistCurrencies(next);
                        }}
                        className="h-7 w-28 ml-auto text-right font-mono text-xs"
                      />
                    </td>
                    <td className="p-2.5 text-center font-mono">{c.decimals}</td>
                    <td className="p-2.5 text-center">
                      <div className="flex justify-center">
                        <SettingToggleSwitch
                          checked={c.isActive !== false}
                          onChange={(checked) => {
                            const next = currencies.map((item) =>
                              item.code === c.code ? { ...item, isActive: checked } : item
                            );
                            persistCurrencies(next);
                          }}
                          ariaLabel={`Toggle ${c.code}`}
                        />
                      </div>
                    </td>
                    <td className="p-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => persistCurrencies(currencies.filter((item) => item.code !== c.code))}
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
              className={`${SETTINGS_INPUT_CLASS} w-24 font-mono`}
            />
            <Input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Currency Name (Japanese Yen)"
              className={`${SETTINGS_INPUT_CLASS} flex-1 min-w-[160px]`}
            />
            <Input
              value={newSymbol}
              onChange={(e) => setNewSymbol(e.target.value)}
              placeholder="Symbol (¥)"
              className={`${SETTINGS_INPUT_CLASS} w-24 font-mono`}
            />
            <Input
              type="number"
              step="0.01"
              value={newRate}
              onChange={(e) => setNewRate(e.target.value)}
              placeholder={`Rate ${getActiveCurrencySymbol()}`}
              className={`${SETTINGS_INPUT_CLASS} w-28 font-mono`}
            />
            <Button type="button" size="sm" onClick={handleAddCurrency} className={`${SETTINGS_ACTION_BTN_CLASS} gap-1.5`}>
              <Plus className="w-3.5 h-3.5" />
              Add Currency
            </Button>
          </div>
      </SettingsSectionCard>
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
    <div className="space-y-5">
      <SettingsSectionCard
        icon={<Keyboard className="w-4 h-4" />}
        title="Hotkey & Exit Navigation Preferences"
        description="Customize Esc exit behavior and shortcut badges across toolbar buttons"
        headerRight={<CheckCircle2 className="w-4 h-4 text-emerald-500" />}
      >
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
            highlight={highlightKey === 'shortcuts_show_button_hints'}
          />
        </div>
      </SettingsSectionCard>

      {/* Customizable Keyboard Shortcuts Builder */}
      <SettingsSectionCard
        icon={<Plus className="w-4 h-4" />}
        title="Add Your Own Custom Keyboard Shortcuts"
        description="Add custom hotkeys alongside built-in defaults (e.g. Alt+Q, Ctrl+Shift+B, or F4)"
        headerRight={
          customBindings.length > 0 ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => persistBindings([])}
              className={`${SETTINGS_ACTION_BTN_CLASS} text-rose-600 hover:bg-rose-500/10`}
            >
              Clear All Custom
            </Button>
          ) : undefined
        }
      >

          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
            <div className="md:col-span-4">
              <label className="text-[11px] font-semibold text-foreground block mb-1">
                Action / Page to Trigger
              </label>
              <ModernSelect
                value={selectedActionId}
                onChange={(e) => setSelectedActionId(e.target.value)}
                className={`${SETTINGS_SELECT_CLASS} w-full`}
              >
                {CUSTOMIZABLE_SHORTCUT_ACTIONS.map((a) => (
                  <option key={a.id} value={a.id}>
                    [{a.category}] {a.label}
                  </option>
                ))}
              </ModernSelect>
            </div>

            <div className="md:col-span-3">
              <label className="text-[12.5px] font-medium text-slate-700 dark:text-foreground block mb-1.5">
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
                className={`${SETTINGS_INPUT_CLASS} w-full font-mono font-bold cursor-pointer ${
                  isRecordingKey
                    ? 'border-brand-500 ring-2 ring-brand-500/25 bg-blue-50/40 dark:bg-blue-950/20 text-brand-600 dark:text-blue-400'
                    : ''
                }`}
              />
            </div>

            <div className="md:col-span-3">
              <label className="text-[12.5px] font-medium text-slate-700 dark:text-foreground block mb-1.5">
                Optional Note / Label
              </label>
              <Input
                value={customNote}
                onChange={(e) => setCustomNote(e.target.value)}
                placeholder="e.g. Fast Cash Sale"
                className={SETTINGS_INPUT_CLASS}
              />
            </div>

            <div className="md:col-span-2">
              <Button
                type="button"
                size="sm"
                onClick={handleAddCustomBinding}
                className={`${SETTINGS_ACTION_BTN_CLASS} w-full gap-1.5`}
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
                      <SettingToggleSwitch
                        checked={b.enabled !== false}
                        onChange={(checked) => {
                          const next = customBindings.map((item) =>
                            item.id === b.id ? { ...item, enabled: checked } : item
                          );
                          persistBindings(next);
                        }}
                        ariaLabel={`Enable shortcut ${b.combo}`}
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
      </SettingsSectionCard>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {SHORTCUT_GROUPS.map((grp) => (
          <SettingsSectionCard
            key={grp.group}
            icon={<Keyboard className="w-4 h-4" />}
            title={grp.group}
          >
            <div className="divide-y divide-border">
              {grp.items.map((item) => (
                <div key={item.keys} className="py-2 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[13px] font-medium text-foreground">{item.action}</div>
                    <div className="text-[11px] text-muted-foreground">{item.scope}</div>
                  </div>
                  <kbd className="px-2 py-1 rounded bg-secondary border border-border font-mono text-[11px] font-bold text-foreground shrink-0">
                    {item.keys}
                  </kbd>
                </div>
              ))}
            </div>
          </SettingsSectionCard>
        ))}
      </div>
    </div>
  );
};
