import React from 'react';
import { LayoutGrid } from 'lucide-react';

export interface ActiveTemplateCardProps {
  mode: 'thermal' | 'regular';
  templateName: string;
  subtitle: string;
  accentColor?: string;
  onOpenGallery: () => void;
}

/**
 * Shared, fixed-height (68px) active print template selector card used identically
 * in both Thermal Printer and Regular Printer setup panels.
 */
export const ActiveTemplateCard: React.FC<ActiveTemplateCardProps> = ({
  mode,
  templateName,
  subtitle,
  accentColor = '#4338ca',
  onOpenGallery,
}) => {
  return (
    <button
      type="button"
      onClick={onOpenGallery}
      data-testid={`active-template-card-${mode}`}
      className="group flex w-full h-[68px] min-h-[68px] items-center gap-3 rounded-xl border border-slate-200 dark:border-border bg-slate-50/75 dark:bg-secondary/30 px-3.5 py-2.5 text-left transition-colors hover:border-brand-500/60 hover:bg-white dark:hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 cursor-pointer"
    >
      {/* Slot A: Mini Format Thumbnail (fixed 36x44px footprint) */}
      <div
        aria-hidden="true"
        className="w-9 h-11 shrink-0 flex items-center justify-center"
      >
        {mode === 'regular' ? (
          <div className="w-8 h-11 rounded-[4px] border border-slate-300 dark:border-slate-600 bg-white shadow-xs overflow-hidden flex flex-col">
            <div
              className="h-2.5 w-full shrink-0"
              style={{ backgroundColor: accentColor }}
            />
            <div className="flex-1 p-1 flex flex-col justify-between">
              <div className="space-y-1">
                <div className="h-[2px] w-full rounded bg-slate-300" />
                <div className="h-[2px] w-4/5 rounded bg-slate-200" />
                <div className="h-[2px] w-full rounded bg-slate-200" />
              </div>
              <div className="flex justify-end">
                <div
                  className="h-[2.5px] w-3 rounded opacity-80"
                  style={{ backgroundColor: accentColor }}
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="w-7 h-11 rounded-t-[3px] border border-slate-300 dark:border-slate-600 bg-white shadow-xs overflow-hidden flex flex-col justify-between px-1 py-1.5">
            <div className="space-y-1">
              <div className="h-[2.5px] w-4/5 mx-auto rounded bg-slate-700" />
              <div className="border-t border-dashed border-slate-400" />
              <div className="h-[2px] w-full rounded bg-slate-300" />
              <div className="h-[2px] w-3/4 rounded bg-slate-300" />
              <div className="border-t border-dashed border-slate-400" />
              <div className="h-[2px] w-full rounded bg-slate-400" />
            </div>
            <div className="border-t border-dashed border-slate-300 -mx-1" />
          </div>
        )}
      </div>

      {/* Slot B: Strictly Clamped Metadata Stack */}
      <div className="min-w-0 flex-1 text-left">
        <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-muted-foreground leading-none mb-1">
          <span>Active Template</span>
          {mode === 'regular' && (
            <span
              className="inline-block w-2 h-2 rounded-full border border-black/15 shrink-0"
              style={{ backgroundColor: accentColor }}
              title={`Color: ${accentColor}`}
            />
          )}
        </div>
        <div
          className="text-[13.5px] font-semibold text-foreground leading-tight truncate"
          title={templateName}
        >
          {templateName}
        </div>
        <div
          className="text-[11.5px] text-muted-foreground leading-tight truncate mt-0.5"
          title={subtitle}
        >
          {subtitle}
        </div>
      </div>

      {/* Slot C: Fixed-Size Compact Action Pill (span inside outer button — no nested buttons) */}
      <span className="shrink-0 inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-card text-foreground text-[12px] font-semibold whitespace-nowrap transition-colors group-hover:border-brand-500 group-hover:bg-brand-50 group-hover:text-brand-700 dark:group-hover:bg-brand-100 dark:group-hover:text-brand-contrast">
        <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
        <span>Change Template</span>
      </span>
    </button>
  );
};
