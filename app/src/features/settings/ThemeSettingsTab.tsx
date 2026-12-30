import React from 'react';
import { Check, Monitor, Moon, Palette, Sparkles, Sun, Type } from 'lucide-react';
import { ACCENT_PALETTES, useAppSettingsStore } from '../../store/settings.store';
import { TextSizeOption, useUIStore } from '../../store/ui.store';
import { ModernSelect } from '../../components/common/ModernSelect';
import {
  SETTINGS_SELECT_CLASS,
  SettingRow,
  SettingSegmentedGroup,
  SettingsSectionCard,
  SettingToggleRow,
} from './SettingsPrimitives';

interface ThemeSettingsTabProps {
  highlightKey?: string | null;
}

const THEME_MODES: Array<{
  id: 'light' | 'dark' | 'system';
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  previewCls: string;
  previewHeaderCls: string;
  previewLineCls: string;
}> = [
  {
    id: 'light',
    label: 'Light',
    description: 'Clean bright interface for well-lit counters and daytime billing.',
    icon: Sun,
    previewCls: 'bg-white border-slate-200',
    previewHeaderCls: 'bg-slate-900',
    previewLineCls: 'bg-slate-200',
  },
  {
    id: 'dark',
    label: 'Dark',
    description: 'Low-glare dark workspace that reduces eye strain in dim rooms.',
    icon: Moon,
    previewCls: 'bg-slate-950 border-slate-800',
    previewHeaderCls: 'bg-slate-800',
    previewLineCls: 'bg-slate-700',
  },
  {
    id: 'system',
    label: 'System',
    description: 'Matches your operating system appearance automatically.',
    icon: Monitor,
    previewCls: 'bg-gradient-to-br from-white via-slate-100 to-slate-900 border-slate-300 dark:border-slate-700',
    previewHeaderCls: 'bg-slate-900',
    previewLineCls: 'bg-blue-500/40',
  },
];

export const ThemeSettingsTab: React.FC<ThemeSettingsTabProps> = ({ highlightKey }) => {
  const { getVal, getBool, setSetting } = useAppSettingsStore();
  const { setTextSize } = useUIStore();
  const activeMode = (getVal('app_theme_mode', 'light') as 'light' | 'dark' | 'system') || 'light';
  const showTopBarToggle = getBool('app_show_theme_button_topbar', false);
  const isHi = (k: string) => highlightKey === k;

  return (
    <div className="space-y-5">
      <SettingsSectionCard
        icon={<Palette className="w-4 h-4" />}
        title="Appearance & Theme Mode"
        description="Choose how BGS Billing looks. Changes apply instantly with no reload required."
      >
        <div
          className={`grid grid-cols-1 md:grid-cols-3 gap-4 ${
            highlightKey === 'app_theme_mode' ? 'ring-2 ring-primary/60 rounded-xl p-1' : ''
          }`}
        >
          {THEME_MODES.map((mode) => {
            const Icon = mode.icon;
            const isSelected = activeMode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                onClick={() => void setSetting('app_theme_mode', mode.id)}
                className={`group relative flex flex-col text-left rounded-xl border p-4 transition-all cursor-pointer ${
                  isSelected
                    ? 'border-primary bg-primary/5 ring-2 ring-primary/25 shadow-sm'
                    : 'border-border bg-card hover:border-primary/50 hover:bg-secondary/30'
                }`}
              >
                {/* Mini preview card */}
                <div className={`w-full h-20 rounded-lg border overflow-hidden mb-3 flex flex-col ${mode.previewCls}`}>
                  <div className={`h-4 w-full px-2 flex items-center gap-1 ${mode.previewHeaderCls}`}>
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-400/80" />
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400/80" />
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400/80" />
                  </div>
                  <div className="flex-1 p-2.5 flex flex-col gap-1.5 justify-center">
                    <div className={`h-2 w-2/3 rounded ${mode.previewLineCls}`} />
                    <div className={`h-2 w-1/2 rounded ${mode.previewLineCls} opacity-70`} />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 mb-1">
                  <div className="flex items-center gap-2">
                    <Icon className={`w-4 h-4 ${isSelected ? 'text-primary' : 'text-muted-foreground'}`} />
                    <span className="text-sm font-bold text-foreground">{mode.label}</span>
                  </div>
                  {isSelected && (
                    <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-primary text-primary-foreground">
                      <Check className="w-3 h-3" />
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">{mode.description}</p>
              </button>
            );
          })}
        </div>
      </SettingsSectionCard>

      <SettingsSectionCard
        icon={<Sun className="w-4 h-4" />}
        title="Top Bar Controls"
        description="Control whether the quick Light/Dark theme switcher appears in the top header bar."
      >
        <SettingToggleRow
          checked={showTopBarToggle}
          onChange={(v) => void setSetting('app_show_theme_button_topbar', v)}
          label="Show theme switcher button in top bar"
          description="Off by default to keep the top bar clean. Turn on for one-click Light/Dark switching."
          highlight={isHi('app_show_theme_button_topbar')}
        />
      </SettingsSectionCard>

      <SettingsSectionCard
        icon={<Sparkles className="w-4 h-4" />}
        title="Accent & Typography"
        description="Brand accent color palette, global interface text scale, and font family."
      >
        <div
          className={`py-2.5 border-b border-slate-100/80 dark:border-border/60 space-y-2 ${
            isHi('app_accent_palette') ? 'ring-2 ring-amber-400/70 rounded-lg px-2 bg-amber-50/40 dark:bg-amber-950/20' : ''
          }`}
        >
          <div className="text-[13.5px] font-medium text-slate-900 dark:text-foreground">
            Brand Accent Color Palette
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2.5">
            {ACCENT_PALETTES.map((pal) => {
              const active = getVal('app_accent_palette', 'indigo') === pal.id;
              return (
                <button
                  key={pal.id}
                  type="button"
                  title={`${pal.label} (${pal.brand600.toUpperCase()})`}
                  onClick={() => void setSetting('app_accent_palette', pal.id)}
                  className={`h-10 px-2.5 rounded-xl border text-[12px] font-semibold flex items-center gap-2 transition-all cursor-pointer ${
                    active
                      ? 'border-brand-600 bg-brand-50 text-brand-700 dark:text-brand-contrast ring-1 ring-brand-500/25 shadow-xs'
                      : 'border-slate-200 dark:border-border hover:bg-slate-50 dark:hover:bg-secondary text-slate-700 dark:text-foreground'
                  }`}
                >
                  <span
                    className="w-5 h-5 rounded-full shrink-0 flex items-center justify-center border"
                    style={{ backgroundColor: pal.brand50, borderColor: pal.brand200 }}
                  >
                    <span
                      className="w-3 h-3 rounded-full"
                      style={{ backgroundColor: pal.brand600 }}
                    />
                  </span>
                  <span className="truncate flex-1 text-left">{pal.label}</span>
                  {active && <Check className="w-3.5 h-3.5 shrink-0 text-brand-600" />}
                </button>
              );
            })}
          </div>
        </div>

        <div
          className={`py-2.5 border-b border-slate-100/80 dark:border-border/60 space-y-2.5 ${
            isHi('app_font_scale_pct') ? 'ring-2 ring-amber-400/70 rounded-lg px-2 bg-amber-50/40 dark:bg-amber-950/20' : ''
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13.5px] font-medium text-slate-900 dark:text-foreground">
              Global Typography Scale
            </span>
            <span className="text-[12px] font-semibold text-brand-600 tabular-nums">
              {getVal('app_font_scale_pct', '112.5')}%
            </span>
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {[
              { pct: '95', label: '95%', size: 'compact' as TextSizeOption },
              { pct: '100', label: '100%', size: 'comfortable' as TextSizeOption },
              { pct: '112.5', label: '112.5% ★', size: 'comfortable' as TextSizeOption },
              { pct: '125', label: '125%', size: 'large' as TextSizeOption },
              { pct: '135', label: '135%', size: 'extra-large' as TextSizeOption },
            ].map((opt) => {
              const active = getVal('app_font_scale_pct', '112.5') === opt.pct;
              return (
                <button
                  key={opt.pct}
                  type="button"
                  onClick={() => {
                    setTextSize(opt.size);
                    void setSetting('app_font_scale_pct', opt.pct);
                  }}
                  className={`h-8 px-1 text-[11px] rounded-lg border font-semibold transition-colors ${
                    active
                      ? 'bg-brand-btn text-white border-brand-btn'
                      : 'border-slate-200 dark:border-border hover:bg-slate-50 dark:hover:bg-secondary text-slate-700 dark:text-foreground'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          <input
            type="range"
            min={90}
            max={135}
            step={2.5}
            value={parseFloat(getVal('app_font_scale_pct', '112.5')) || 112.5}
            onChange={(e) => void setSetting('app_font_scale_pct', e.target.value)}
            className="w-full cursor-pointer"
          />
          <div className="flex justify-between text-[11px] text-slate-500 dark:text-muted-foreground">
            <span>Compact 90%</span>
            <span>Recommended 112.5%</span>
            <span>Max 135%</span>
          </div>
        </div>

        <SettingRow
          label="Interface Font Family"
          description="Typography applied across billing, tables, and financial reports"
          highlight={isHi('app_font_family')}
        >
          <ModernSelect
            value={getVal('app_font_family', 'inter')}
            onChange={(e) => void setSetting('app_font_family', e.target.value)}
            className={`${SETTINGS_SELECT_CLASS} w-56`}
          >
            <option value="inter">Inter (Modern UI)</option>
            <option value="jakarta">Plus Jakarta Sans</option>
            <option value="roboto">Roboto (Classic)</option>
            <option value="system">System UI Default</option>
            <option value="mono">JetBrains Mono</option>
          </ModernSelect>
        </SettingRow>
      </SettingsSectionCard>

      <SettingsSectionCard
        icon={<Type className="w-4 h-4" />}
        title="Density & Display Scale"
        description="Tune table row padding and overall viewport zoom multiplier."
      >
        <SettingRow
          label="Table Row Density"
          description="Adjust table padding across invoices, ledgers, and stock lists"
          highlight={isHi('app_table_density')}
        >
          <SettingSegmentedGroup
            value={getVal('app_table_density', 'comfortable')}
            options={[
              { value: 'comfortable', label: 'Comfortable' },
              { value: 'compact', label: 'Compact' },
            ]}
            onChange={(val) => void setSetting('app_table_density', val)}
          />
        </SettingRow>

        <SettingRow
          label="Display Zoom Scale"
          description="Global viewport zoom multiplier across windows"
          highlight={isHi('app_screen_scale')}
        >
          <SettingSegmentedGroup
            value={getVal('app_screen_scale', '100%')}
            options={[
              { value: '90%', label: '90%' },
              { value: '100%', label: '100%' },
              { value: '110%', label: '110%' },
              { value: '120%', label: '120%' },
            ]}
            onChange={(val) => void setSetting('app_screen_scale', val)}
          />
        </SettingRow>
      </SettingsSectionCard>
    </div>
  );
};
