import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Circle, Loader2, Sparkles } from 'lucide-react';

export interface ImportStageDef {
  id: number;
  title: string;
  subtitle: string;
  minPct: number;
  maxPct: number;
}

export const IMPORT_STAGES: ImportStageDef[] = [
  { id: 1, title: 'Unpacking & Verifying Backup', subtitle: 'Extracting archive & checking SQLite integrity...', minPct: 0, maxPct: 18 },
  { id: 2, title: 'Company Profile, GST Slabs & Units', subtitle: 'Mapping firm GSTIN, tax slabs (0%–40%), and measurement units...', minPct: 18, maxPct: 32 },
  { id: 3, title: 'Parties, Catalog & Stock', subtitle: 'Importing parties, item catalog & opening inventory...', minPct: 32, maxPct: 52 },
  { id: 4, title: 'Invoices, Bills & Payments', subtitle: 'Importing vouchers, line items & bank/cash mappings...', minPct: 52, maxPct: 80 },
  { id: 5, title: 'Reconciling Ledgers & GST ITC', subtitle: 'Syncing settled balances, canonical bill numbers & ITC eligibility...', minPct: 80, maxPct: 89 },
  { id: 6, title: 'Building High-Speed Search & Indexes', subtitle: 'Creating composite SQLite indexes & FTS5 instant search...', minPct: 89, maxPct: 94 },
  { id: 7, title: 'Finalizing & Pre-Warming Workspace', subtitle: 'Running ANALYZE, query optimizer & WAL checkpoint...', minPct: 94, maxPct: 100 },
];

const OPTIMIZATION_TIPS = [
  'Pre-building search indexes now so Ctrl+K searches 70,000+ line items in <5ms.',
  'Mapping Vyapar payment modes to your exact Bank & Cash ledgers without double-counting.',
  'Remapping GST tax slabs (0%, 5%, 12%, 18%, 28%, 40%) and verifying CGST/SGST symmetry.',
  'Preventing unit-ID collisions so Pcs./Kgs./Gms. import accurately for GSTR-1 HSN & prints.',
  'Running SQLite WAL checkpoint & ANALYZE so opening the company shows real data on Frame 1.',
  'Reconciling settled credit purchases and sales so Dashboard KPIs and balances stay exact.',
];

function formatTimer(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export interface ImportProgressConsoleProps {
  percent: number;
  stage: string;
  detail?: string;
  elapsedSec: number;
  title?: string;
  warningText?: string;
}

export const ImportProgressConsole: React.FC<ImportProgressConsoleProps> = ({
  percent,
  stage,
  detail,
  elapsedSec,
  title = 'Preparing Your Workspace...',
  warningText = 'Do not close the app while importing. Everything is being indexed so your Dashboard opens instantly.',
}) => {
  const [tipIndex, setTipIndex] = useState(0);
  const clampedPct = Math.max(0, Math.min(100, Math.round(percent || 0)));

  useEffect(() => {
    const t = setInterval(() => {
      setTipIndex((i) => (i + 1) % OPTIMIZATION_TIPS.length);
    }, 3600);
    return () => clearInterval(t);
  }, []);

  const etaSec = useMemo(() => {
    if (clampedPct <= 4 || clampedPct >= 100 || elapsedSec < 2) return null;
    const estTotal = (elapsedSec / clampedPct) * 100;
    return Math.max(1, Math.round(estTotal - elapsedSec));
  }, [clampedPct, elapsedSec]);

  return (
    <div className="space-y-4 py-1">
      {/* Header row with large percentage & timers */}
      <div className="flex items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Loader2 className="w-4 h-4 text-primary animate-spin shrink-0" />
            <h3 className="text-sm font-bold text-foreground truncate">{title}</h3>
          </div>
          <p className="text-[11px] text-muted-foreground truncate mt-0.5">
            {detail || stage || 'Processing database...'}
          </p>
        </div>
        <div className="text-right shrink-0">
          <div className="text-2xl font-black font-mono tabular-nums text-primary leading-none">
            {clampedPct}%
          </div>
          <div className="text-[10px] font-mono tabular-nums text-muted-foreground mt-1">
            Elapsed: {formatTimer(elapsedSec)}
            {etaSec !== null ? ` • ~${etaSec}s left` : ''}
          </div>
        </div>
      </div>

      {/* Animated gradient progress bar */}
      <div className="w-full h-3.5 rounded-full bg-secondary overflow-hidden border border-border/60 p-0.5">
        <div
          className="h-full rounded-full bg-gradient-to-r from-primary via-sky-500 to-emerald-500 transition-all duration-500 ease-out"
          style={{ width: `${Math.max(4, clampedPct)}%` }}
        />
      </div>

      {/* 7-stage checklist */}
      <div className="rounded-xl border border-border bg-card/60 divide-y divide-border/60 max-h-56 overflow-y-auto">
        {IMPORT_STAGES.map((st) => {
          const isDone = clampedPct >= st.maxPct || clampedPct === 100;
          const isActive = !isDone && clampedPct >= st.minPct && clampedPct < st.maxPct;
          return (
            <div
              key={st.id}
              className={`flex items-start gap-2.5 px-3 py-2 text-xs transition-colors ${
                isActive ? 'bg-primary/5' : ''
              }`}
            >
              <div className="mt-0.5 shrink-0">
                {isDone ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                ) : isActive ? (
                  <Loader2 className="w-3.5 h-3.5 text-primary animate-spin" />
                ) : (
                  <Circle className="w-3.5 h-3.5 text-muted-foreground/40" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div
                  className={`font-semibold leading-tight ${
                    isDone
                      ? 'text-emerald-700 dark:text-emerald-300'
                      : isActive
                        ? 'text-foreground'
                        : 'text-muted-foreground/70'
                  }`}
                >
                  {st.id}. {st.title}
                </div>
                {isActive && (
                  <div className="text-[11px] text-muted-foreground mt-0.5 truncate">
                    {detail || st.subtitle}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Rotating status ticker */}
      <div className="p-2.5 rounded-xl border border-primary/20 bg-primary/5 flex items-center gap-2 text-[11px] text-foreground/90">
        <Sparkles className="w-3.5 h-3.5 text-primary shrink-0" />
        <span className="truncate">{OPTIMIZATION_TIPS[tipIndex]}</span>
      </div>

      {/* Warning banner */}
      <div className="p-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 flex items-center gap-2 text-[11px] text-amber-700 dark:text-amber-300">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        <span>{warningText}</span>
      </div>
    </div>
  );
};
