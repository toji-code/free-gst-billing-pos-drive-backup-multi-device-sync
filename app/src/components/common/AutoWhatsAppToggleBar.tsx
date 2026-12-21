import React, { useMemo, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { ModernSelect } from './ModernSelect';
import { useAppSettingsStore } from '../../store/settings.store';
import {
  AUTO_WHATSAPP_DELAY_OPTIONS,
  AUTO_WHATSAPP_SETTINGS_KEY,
  AUTO_WHATSAPP_VISIBILITY_KEY,
  AutoWhatsAppDelayDays,
  AutoWhatsAppScopeKey,
  getRuleForScope,
  isAutoWhatsAppScopeVisible,
  parseAutoWhatsAppRules,
  parseAutoWhatsAppVisibility,
} from '../../utils/auto-whatsapp-rules';

interface AutoWhatsAppToggleBarProps {
  scopeKey: AutoWhatsAppScopeKey;
  /** Contextual noun for helper text, e.g., "unpaid invoices", "payment receipts", "payment reminders" */
  subjectLabel: string;
  /** Contextual date anchor, e.g., "invoice date", "receipt date", "due date" */
  dateAnchorLabel?: string;
  className?: string;
}

export const AutoWhatsAppToggleBar: React.FC<AutoWhatsAppToggleBarProps> = ({
  scopeKey,
  subjectLabel,
  dateAnchorLabel = 'document date',
  className = '',
}) => {
  const rawJson = useAppSettingsStore((s) => s.settings[AUTO_WHATSAPP_SETTINGS_KEY]);
  const rawVisibilityJson = useAppSettingsStore((s) => s.settings[AUTO_WHATSAPP_VISIBILITY_KEY]);
  const saveSetting = useAppSettingsStore((s) => s.setSetting);
  const [saving, setSaving] = useState(false);

  const visibility = useMemo(() => parseAutoWhatsAppVisibility(rawVisibilityJson), [rawVisibilityJson]);
  const rulesMap = useMemo(() => parseAutoWhatsAppRules(rawJson), [rawJson]);
  const rule = useMemo(() => getRuleForScope(rulesMap, scopeKey), [rulesMap, scopeKey]);

  // Hide UI toggle bar cleanly without mutating or deleting saved auto_whatsapp_rules_json
  if (!isAutoWhatsAppScopeVisible(visibility, scopeKey)) {
    return null;
  }

  const persistRule = async (patch: { enabled?: boolean; delayDays?: AutoWhatsAppDelayDays }) => {
    setSaving(true);
    try {
      const currentRaw = useAppSettingsStore.getState().settings[AUTO_WHATSAPP_SETTINGS_KEY];
      const latestMap = parseAutoWhatsAppRules(currentRaw);
      const currentRule = getRuleForScope(latestMap, scopeKey);
      const nextMap = {
        ...latestMap,
        [scopeKey]: {
          ...currentRule,
          ...patch,
        },
      };
      await saveSetting(AUTO_WHATSAPP_SETTINGS_KEY, JSON.stringify(nextMap));
    } catch (err) {
      console.error('[AutoWhatsAppToggleBar] Failed to save rule:', err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-3 px-3.5 py-2 rounded-xl border text-xs transition-colors ${
        rule.enabled
          ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-300 dark:border-emerald-800/60'
          : 'bg-slate-50/80 dark:bg-slate-900/40 border-border'
      } ${className}`}
      data-auto-wa-scope={scopeKey}
    >
      <div className="flex flex-wrap items-center gap-3 min-w-0">
        <div className="flex items-center gap-2 shrink-0">
          <MessageCircle
            className={`w-4 h-4 shrink-0 ${
              rule.enabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground'
            }`}
          />
          <button
            type="button"
            role="switch"
            aria-checked={rule.enabled}
            aria-label={`Auto-Send ${subjectLabel} on WhatsApp`}
            disabled={saving}
            onClick={() => void persistRule({ enabled: !rule.enabled })}
            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-500 ${
              rule.enabled ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            <span
              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-sm transition-transform ${
                rule.enabled ? 'translate-x-4.5' : 'translate-x-0.5'
              }`}
              style={{ transform: rule.enabled ? 'translateX(19px)' : 'translateX(2px)' }}
            />
          </button>
          <span className="font-semibold text-foreground whitespace-nowrap">
            Auto-Send on WhatsApp
          </span>
          <span
            className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide ${
              rule.enabled
                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300'
                : 'bg-slate-200/80 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
            }`}
          >
            {rule.enabled ? 'ON' : 'OFF'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-muted-foreground">After</span>
          <ModernSelect
            aria-label={`Delay days for ${subjectLabel}`}
            value={rule.delayDays}
            disabled={saving}
            onChange={(e) =>
              void persistRule({ delayDays: Number(e.target.value) as AutoWhatsAppDelayDays })
            }
            className="h-7 w-[72px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs font-mono font-semibold text-foreground"
          >
            {AUTO_WHATSAPP_DELAY_OPTIONS.map((days) => (
              <option key={days} value={days}>
                {days}
              </option>
            ))}
          </ModernSelect>
          <span className="text-muted-foreground">days</span>
        </div>
      </div>

      <span className="text-[11px] text-muted-foreground select-text">
        {rule.enabled
          ? `Automatically sends ${subjectLabel} via WhatsApp ${rule.delayDays} days after ${dateAnchorLabel}`
          : `OFF by default — enable to auto-send ${subjectLabel} via WhatsApp ${rule.delayDays} days after ${dateAnchorLabel}`}
      </span>
    </div>
  );
};
