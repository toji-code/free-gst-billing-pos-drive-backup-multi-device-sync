import React from 'react';
import { ArrowRight, Lock, ShieldCheck } from 'lucide-react';
import { Button } from '../ui/button';
import { useUIStore } from '../../store/ui.store';

interface MultiUserLockedBannerProps {
  onOpenSetupWizard: () => void;
  className?: string;
}

export const MultiUserLockedBanner: React.FC<MultiUserLockedBannerProps> = ({
  onOpenSetupWizard,
  className = '',
}) => {
  const { setCurrentRoute, setSettingsTargetTab } = useUIStore();

  return (
    <div
      className={`rounded-2xl border border-amber-300/80 dark:border-amber-700/60 bg-gradient-to-r from-amber-50 via-orange-50/60 to-rose-50/40 dark:from-amber-950/35 dark:via-amber-950/20 dark:to-rose-950/20 p-4 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${className}`}
    >
      <div className="flex items-start gap-3 min-w-0">
        <div className="h-10 w-10 rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-400/40 flex items-center justify-center shrink-0 mt-0.5">
          <Lock className="w-5 h-5" />
        </div>
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-foreground">
              Multi-User Staff Accounts Locked
            </h3>
            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-400/40">
              Multi-User PIN OFF
            </span>
          </div>
          <p className="text-xs text-slate-700 dark:text-muted-foreground leading-relaxed">
            Multi-User Staff PIN is currently OFF. To unlock staff accounts, custom role permissions, and 1-click operator switching, enable Multi-User Staff PIN in Security &amp; Access first.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        <Button
          type="button"
          size="sm"
          variant="primary"
          onClick={onOpenSetupWizard}
          className="h-9 px-3.5 rounded-lg text-xs font-bold gap-1.5 shadow-xs"
        >
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>Enable Multi-User Staff PIN (3-Step Setup)</span>
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => {
            setSettingsTargetTab('security-access');
            setCurrentRoute('settings');
          }}
          className="h-9 px-3.5 rounded-lg text-xs font-semibold gap-1.5 bg-white/80 dark:bg-card"
        >
          <span>Open Security &amp; Access Settings</span>
          <ArrowRight className="w-3.5 h-3.5 shrink-0" />
        </Button>
      </div>
    </div>
  );
};
