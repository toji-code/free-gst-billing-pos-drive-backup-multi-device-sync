import React from 'react';
import { Check, Monitor, Moon, Palette, Sun } from 'lucide-react';
import { useAppSettingsStore } from '../../store/settings.store';
import { SettingsSectionCard, SettingToggleRow } from './SettingsPrimitives';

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
  const activeMode = (getVal('app_theme_mode', 'light') as 'light' | 'dark' | 'system') || 'light';
  const showTopBarToggle = getBool('app_show_theme_button_topbar', false);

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
          highlight={highlightKey === 'app_show_theme_button_topbar'}
        />
      </SettingsSectionCard>
    </div>
  );
};
