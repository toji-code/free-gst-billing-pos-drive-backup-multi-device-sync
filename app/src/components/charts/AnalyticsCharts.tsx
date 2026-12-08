import React, { useMemo, useState } from 'react';
import { getBaseCurrencyMeta, getActiveCurrencySymbol, useActiveCurrencySymbol } from '../../utils/currency';

export interface ChartBucketPoint {
  key: string;
  label: string;
  value: number;
  secondaryValue?: number;
  count?: number;
}

export interface PieSliceItem {
  name: string;
  subLabel?: string;
  value: number;
  percentage?: number;
}

export function computeMonotoneCubicSpline(points: { x: number; y: number }[]): string {
  const n = points.length;
  if (n === 0) return '';
  if (n === 1) return `M ${points[0].x} ${points[0].y}`;
  if (n === 2) {
    return `M ${points[0].x} ${points[0].y} L ${points[1].x} ${points[1].y}`;
  }

  const d: number[] = [];
  const dx: number[] = [];
  for (let k = 0; k < n - 1; k++) {
    const deltaX = points[k + 1].x - points[k].x;
    dx.push(deltaX);
    d.push(deltaX === 0 ? 0 : (points[k + 1].y - points[k].y) / deltaX);
  }

  const m: number[] = new Array(n).fill(0);
  m[0] = d[0];
  m[n - 1] = d[n - 2];

  for (let k = 1; k < n - 1; k++) {
    if (d[k - 1] * d[k] <= 0) {
      m[k] = 0;
    } else {
      m[k] = (d[k - 1] + d[k]) / 2;
    }
  }

  for (let k = 0; k < n - 1; k++) {
    if (d[k] === 0) {
      m[k] = 0;
      m[k + 1] = 0;
    } else {
      const alpha = m[k] / d[k];
      const beta = m[k + 1] / d[k];
      const dist = alpha * alpha + beta * beta;
      if (dist > 9) {
        const tau = 3 / Math.sqrt(dist);
        m[k] = tau * alpha * d[k];
        m[k + 1] = tau * beta * d[k];
      }
    }
  }

  let path = `M ${points[0].x} ${points[0].y}`;
  for (let k = 0; k < n - 1; k++) {
    const h = dx[k];
    const cp1x = points[k].x + h / 3;
    const cp1y = points[k].y + (m[k] * h) / 3;
    const cp2x = points[k + 1].x - h / 3;
    const cp2y = points[k + 1].y - (m[k + 1] * h) / 3;
    path += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${points[k + 1].x.toFixed(2)} ${points[k + 1].y.toFixed(2)}`;
  }

  return path;
}

export function computeYAxis(maxValue: number): { maxVal: number; ticks: number[] } {
  if (maxValue <= 0) {
    return { maxVal: 1000, ticks: [0, 200, 400, 600, 800, 1000] };
  }
  if (maxValue <= 1000) {
    return { maxVal: 1000, ticks: [0, 200, 400, 600, 800, 1000] };
  }
  if (maxValue <= 5000) {
    return { maxVal: 5000, ticks: [0, 1000, 2000, 3000, 4000, 5000] };
  }
  if (maxValue <= 10000) {
    return { maxVal: 10000, ticks: [0, 2000, 4000, 6000, 8000, 10000] };
  }
  if (maxValue <= 50000) {
    const ceil50 = Math.ceil(maxValue / 10000) * 10000;
    const ticks: number[] = [];
    for (let i = 0; i <= ceil50; i += 10000) ticks.push(i);
    return { maxVal: ceil50, ticks };
  }
  const magnitude = Math.pow(10, Math.floor(Math.log10(maxValue)));
  let step = magnitude / 2;
  if (maxValue / step > 6) step = magnitude;
  const ceilLarge = Math.ceil(maxValue / step) * step;
  const ticks: number[] = [];
  for (let i = 0; i <= ceilLarge + 0.001; i += step) {
    ticks.push(Math.round(i));
  }
  return { maxVal: ceilLarge, ticks };
}

export function formatCurrencyK(val: number): string {
  const { symbol, locale, numberSystem } = getBaseCurrencyMeta();
  if (val === 0) return `${symbol}0`;
  if (numberSystem === 'indian') {
    if (val >= 10000000) return `${symbol}${(val / 10000000).toFixed(1)}Cr`;
    if (val >= 100000) return `${symbol}${(val / 100000).toFixed(1)}L`;
  } else {
    if (val >= 1000000) return `${symbol}${(val / 1000000).toFixed(1)}M`;
  }
  if (val >= 1000) return `${symbol}${Math.round(val / 1000)}k`;
  return `${symbol}${val.toLocaleString(locale)}`;
}

interface CartesianChartProps {
  data: ChartBucketPoint[];
  primaryLabel: string;
  secondaryLabel?: string;
  countLabel?: string;
  accentColor?: string;
  height?: number;
}

export const InteractiveSplineChart: React.FC<CartesianChartProps> = ({
  data,
  primaryLabel,
  secondaryLabel,
  countLabel = 'Bills',
  accentColor = '#2563EB',
  height = 290,
}) => {
  useActiveCurrencySymbol();
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const chartWidth = 860;
  const chartHeight = height;
  const paddingLeft = 64;
  const paddingRight = 24;
  const paddingTop = 28;
  const paddingBottom = 34;

  const innerWidth = chartWidth - paddingLeft - paddingRight;
  const innerHeight = chartHeight - paddingTop - paddingBottom;

  const maxRevenue = useMemo(() => Math.max(...data.map((d) => d.value), 0), [data]);
  const { maxVal, ticks } = useMemo(() => computeYAxis(maxRevenue), [maxRevenue]);

  const points = useMemo(() => {
    if (data.length === 0) return [];
    return data.map((b, idx) => {
      const x =
        data.length === 1
          ? paddingLeft + innerWidth / 2
          : paddingLeft + (idx / (data.length - 1)) * innerWidth;
      const y = paddingTop + innerHeight - (b.value / maxVal) * innerHeight;
      return {
        ...b,
        x,
        y: Math.max(paddingTop, Math.min(paddingTop + innerHeight, y)),
      };
    });
  }, [data, maxVal, innerWidth, innerHeight, paddingLeft, paddingTop]);

  const curveLine = useMemo(() => computeMonotoneCubicSpline(points), [points]);

  const areaPath = useMemo(() => {
    if (points.length === 0) return '';
    const baselineY = paddingTop + innerHeight;
    if (points.length === 1) {
      const p = points[0];
      return `M ${p.x - 24} ${baselineY} L ${p.x - 24} ${p.y} L ${p.x + 24} ${p.y} L ${p.x + 24} ${baselineY} Z`;
    }
    return `${curveLine} L ${points[points.length - 1].x} ${baselineY} L ${points[0].x} ${baselineY} Z`;
  }, [curveLine, points, paddingTop, innerHeight]);

  const visibleXIndices = useMemo(() => {
    const len = data.length;
    if (len <= 14) return new Set(data.map((_, i) => i));
    const set = new Set<number>();
    const step = Math.ceil(len / 10);
    for (let i = 0; i < len; i += step) set.add(i);
    set.add(len - 1);
    return set;
  }, [data]);

  const colWidth = innerWidth / Math.max(1, points.length);

  return (
    <div className="relative w-full select-none" style={{ height: `${chartHeight}px` }}>
      <svg viewBox={`0 0 ${chartWidth} ${chartHeight}`} className="w-full h-full overflow-visible">
        <defs>
          <linearGradient id="analyticsSplineFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={accentColor} stopOpacity="0.28" />
            <stop offset="85%" stopColor={accentColor} stopOpacity="0.04" />
            <stop offset="100%" stopColor={accentColor} stopOpacity="0.0" />
          </linearGradient>
        </defs>

        {/* Y-Axis Gridlines & Currency Ticks */}
        {ticks.map((tVal, tIdx) => {
          const yPos = paddingTop + innerHeight - (tVal / maxVal) * innerHeight;
          return (
            <g key={tIdx}>
              <line
                x1={paddingLeft}
                y1={yPos}
                x2={chartWidth - paddingRight}
                y2={yPos}
                stroke="currentColor"
                strokeOpacity={tVal === 0 ? '0.2' : '0.1'}
                strokeDasharray={tVal === 0 ? 'none' : '3 3'}
              />
              <text
                x={paddingLeft - 10}
                y={yPos + 3.5}
                textAnchor="end"
                fontSize="10.5"
                fill="currentColor"
                opacity="0.7"
                className="font-mono font-medium"
              >
                {formatCurrencyK(tVal)}
              </text>
            </g>
          );
        })}

        {/* Area & Monotone Spline Stroke */}
        {areaPath && <path d={areaPath} fill="url(#analyticsSplineFill)" />}
        {curveLine && (
          <path
            d={curveLine}
            fill="none"
            stroke={accentColor}
            strokeWidth="2.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {/* Active Hover Crosshair */}
        {hoveredIndex !== null && points[hoveredIndex] && (
          <line
            x1={points[hoveredIndex].x}
            y1={paddingTop}
            x2={points[hoveredIndex].x}
            y2={paddingTop + innerHeight}
            stroke={accentColor}
            strokeWidth="1.5"
            strokeDasharray="3 3"
            strokeOpacity="0.75"
          />
        )}

        {/* Data Nodes, Non-Zero Price Callouts & Hover Columns */}
        {points.map((pt, idx) => {
          const isHovered = hoveredIndex === idx;
          const isTickVisible = visibleXIndices.has(idx);
          const showInlinePrice = pt.value > 0 && (data.length <= 14 || isHovered || pt.value === maxRevenue);

          return (
            <g
              key={pt.key}
              onMouseEnter={() => setHoveredIndex(idx)}
              onMouseLeave={() => setHoveredIndex(null)}
              className="cursor-pointer"
            >
              <rect
                x={pt.x - colWidth / 2}
                y={paddingTop}
                width={colWidth}
                height={innerHeight}
                fill="transparent"
              />

              {(isHovered || pt.value > 0) && (
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={isHovered ? 6 : 3.75}
                  fill="#FFFFFF"
                  stroke={accentColor}
                  strokeWidth={isHovered ? 2.75 : 2}
                />
              )}

              {showInlinePrice && !isHovered && (
                <text
                  x={pt.x}
                  y={Math.max(12, pt.y - 9)}
                  textAnchor="middle"
                  fontSize="9.5"
                  fill={accentColor}
                  className="font-mono font-bold pointer-events-none"
                >
                  {formatCurrencyK(pt.value)}
                </text>
              )}

              {isTickVisible && (
                <text
                  x={pt.x}
                  y={chartHeight - 10}
                  textAnchor="middle"
                  fontSize="10.5"
                  fill="currentColor"
                  opacity={isHovered ? '1' : '0.68'}
                  className={isHovered ? 'font-bold text-primary' : 'font-medium'}
                >
                  {pt.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {/* Interactive Floating Price & Telemetry Tooltip */}
      {hoveredIndex !== null && points[hoveredIndex] && (
        <div
          className="absolute bg-popover/95 border border-border shadow-2xl rounded-xl p-3 text-xs pointer-events-none z-30 backdrop-blur-md min-w-[170px]"
          style={{
            left: `${Math.min(86, Math.max(14, (points[hoveredIndex].x / chartWidth) * 100))}%`,
            top: `${Math.max(14, (points[hoveredIndex].y / chartHeight) * 100 - 8)}%`,
            transform: 'translate(-50%, -100%)',
          }}
        >
          <div className="font-bold text-foreground text-[11px] mb-1 flex items-center justify-between gap-3">
            <span>{points[hoveredIndex].label}</span>
            <span className="text-muted-foreground font-mono text-[10px]">{points[hoveredIndex].key}</span>
          </div>
          <div className="flex items-center justify-between gap-3 font-mono text-sm font-bold" style={{ color: accentColor }}>
            <span>{primaryLabel}:</span>
            <span>{getActiveCurrencySymbol()} {points[hoveredIndex].value.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          </div>
          {secondaryLabel && points[hoveredIndex].secondaryValue !== undefined && (
            <div className="flex items-center justify-between gap-3 text-[11px] font-mono text-emerald-600 dark:text-emerald-400 mt-0.5">
              <span>{secondaryLabel}:</span>
              <span>{getActiveCurrencySymbol()} {points[hoveredIndex].secondaryValue!.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 0 })}</span>
            </div>
          )}
          {points[hoveredIndex].count !== undefined && (
            <div className="text-[10px] text-muted-foreground mt-1 border-t border-border/50 pt-1">
              {points[hoveredIndex].count} {countLabel}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const InteractiveBarChart: React.FC<CartesianChartProps> = ({
  data,
  primaryLabel,
  secondaryLabel,
  countLabel = 'Bills',
  accentColor = '#2563EB',
  height = 290,
}) => {
  useActiveCurrencySymbol();
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const chartWidth = 860;
  const chartHeight = height;
  const paddingLeft = 64;
  const paddingRight = 24;
  const paddingTop = 28;
  const paddingBottom = 34;

  const innerWidth = chartWidth - paddingLeft - paddingRight;
  const innerHeight = chartHeight - paddingTop - paddingBottom;

  const maxRevenue = useMemo(() => Math.max(...data.map((d) => d.value), 0), [data]);
  const { maxVal, ticks } = useMemo(() => computeYAxis(maxRevenue), [maxRevenue]);

  const bars = useMemo(() => {
    const slotW = innerWidth / Math.max(1, data.length);
    const barW = Math.min(44, Math.max(6, slotW * 0.62));
    return data.map((b, idx) => {
      const centerX = paddingLeft + idx * slotW + slotW / 2;
      const barH = b.value > 0 ? Math.max(4, (b.value / maxVal) * innerHeight) : 0;
      const y = paddingTop + innerHeight - barH;
      return {
        ...b,
        centerX,
        barX: centerX - barW / 2,
        barW,
        barH,
        y,
      };
    });
  }, [data, maxVal, innerWidth, innerHeight, paddingLeft, paddingTop]);

  const visibleXIndices = useMemo(() => {
    const len = data.length;
    if (len <= 14) return new Set(data.map((_, i) => i));
    const set = new Set<number>();
    const step = Math.ceil(len / 10);
    for (let i = 0; i < len; i += step) set.add(i);
    set.add(len - 1);
    return set;
  }, [data]);

  return (
    <div className="relative w-full select-none" style={{ height: `${chartHeight}px` }}>
      <svg viewBox={`0 0 ${chartWidth} ${chartHeight}`} className="w-full h-full overflow-visible">
        <defs>
          <linearGradient id="analyticsBarGradient" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={accentColor} stopOpacity="1" />
            <stop offset="100%" stopColor={accentColor} stopOpacity="0.65" />
          </linearGradient>
        </defs>

        {/* Y-Axis Gridlines & Currency Labels */}
        {ticks.map((tVal, tIdx) => {
          const yPos = paddingTop + innerHeight - (tVal / maxVal) * innerHeight;
          return (
            <g key={tIdx}>
              <line
                x1={paddingLeft}
                y1={yPos}
                x2={chartWidth - paddingRight}
                y2={yPos}
                stroke="currentColor"
                strokeOpacity={tVal === 0 ? '0.2' : '0.1'}
                strokeDasharray={tVal === 0 ? 'none' : '3 3'}
              />
              <text
                x={paddingLeft - 10}
                y={yPos + 3.5}
                textAnchor="end"
                fontSize="10.5"
                fill="currentColor"
                opacity="0.7"
                className="font-mono font-medium"
              >
                {formatCurrencyK(tVal)}
              </text>
            </g>
          );
        })}

        {/* Bars & Top Price Tags */}
        {bars.map((bar, idx) => {
          const isHovered = hoveredIndex === idx;
          const isTickVisible = visibleXIndices.has(idx);
          const slotW = innerWidth / Math.max(1, data.length);
          const showTopValue = bar.value > 0 && (data.length <= 15 || isHovered || bar.value === maxRevenue);

          return (
            <g
              key={bar.key}
              onMouseEnter={() => setHoveredIndex(idx)}
              onMouseLeave={() => setHoveredIndex(null)}
              className="cursor-pointer"
            >
              {/* Invisible Full Slot Hover Column */}
              <rect
                x={bar.centerX - slotW / 2}
                y={paddingTop}
                width={slotW}
                height={innerHeight}
                fill={isHovered ? accentColor : 'transparent'}
                fillOpacity={isHovered ? '0.05' : '0'}
              />

              {/* Visible Bar */}
              <rect
                x={bar.barX}
                y={bar.value > 0 ? bar.y : paddingTop + innerHeight - 2}
                width={bar.barW}
                height={bar.value > 0 ? bar.barH : 2}
                rx="4"
                ry="4"
                fill={bar.value > 0 ? 'url(#analyticsBarGradient)' : '#cbd5e1'}
                opacity={bar.value > 0 ? (isHovered ? 1 : 0.88) : 0.4}
                className="transition-all duration-150"
              />

              {/* Top Value Label */}
              {showTopValue && !isHovered && (
                <text
                  x={bar.centerX}
                  y={Math.max(12, bar.y - 6)}
                  textAnchor="middle"
                  fontSize="9.5"
                  fill={accentColor}
                  className="font-mono font-bold pointer-events-none"
                >
                  {formatCurrencyK(bar.value)}
                </text>
              )}

              {isTickVisible && (
                <text
                  x={bar.centerX}
                  y={chartHeight - 10}
                  textAnchor="middle"
                  fontSize="10.5"
                  fill="currentColor"
                  opacity={isHovered ? '1' : '0.68'}
                  className={isHovered ? 'font-bold text-primary' : 'font-medium'}
                >
                  {bar.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {/* Interactive Hover Tooltip */}
      {hoveredIndex !== null && bars[hoveredIndex] && (
        <div
          className="absolute bg-popover/95 border border-border shadow-2xl rounded-xl p-3 text-xs pointer-events-none z-30 backdrop-blur-md min-w-[170px]"
          style={{
            left: `${Math.min(86, Math.max(14, (bars[hoveredIndex].centerX / chartWidth) * 100))}%`,
            top: `${Math.max(14, (bars[hoveredIndex].y / chartHeight) * 100 - 8)}%`,
            transform: 'translate(-50%, -100%)',
          }}
        >
          <div className="font-bold text-foreground text-[11px] mb-1 flex items-center justify-between gap-3">
            <span>{bars[hoveredIndex].label}</span>
            <span className="text-muted-foreground font-mono text-[10px]">{bars[hoveredIndex].key}</span>
          </div>
          <div className="flex items-center justify-between gap-3 font-mono text-sm font-bold" style={{ color: accentColor }}>
            <span>{primaryLabel}:</span>
            <span>{getActiveCurrencySymbol()} {bars[hoveredIndex].value.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          </div>
          {secondaryLabel && bars[hoveredIndex].secondaryValue !== undefined && (
            <div className="flex items-center justify-between gap-3 text-[11px] font-mono text-emerald-600 dark:text-emerald-400 mt-0.5">
              <span>{secondaryLabel}:</span>
              <span>{getActiveCurrencySymbol()} {bars[hoveredIndex].secondaryValue!.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 0 })}</span>
            </div>
          )}
          {bars[hoveredIndex].count !== undefined && (
            <div className="text-[10px] text-muted-foreground mt-1 border-t border-border/50 pt-1">
              {bars[hoveredIndex].count} {countLabel}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const PIE_PALETTE = ['#2563EB', '#10B981', '#F59E0B', '#8B5CF6', '#EC4899', '#06B6D4', '#64748B'];

interface InteractivePieChartProps {
  title: string;
  centerLabel: string;
  items: PieSliceItem[];
  emptyMessage?: string;
}

export const InteractivePieChart: React.FC<InteractivePieChartProps> = ({
  title,
  centerLabel,
  items,
  emptyMessage = 'No data available for selected period.',
}) => {
  useActiveCurrencySymbol();
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const validItems = useMemo(() => items.filter((i) => i.value > 0), [items]);
  const total = useMemo(() => validItems.reduce((sum, i) => sum + i.value, 0), [validItems]);

  const slices = useMemo(() => {
    const radius = 38;
    const circumference = 2 * Math.PI * radius;
    let accum = 0;

    return validItems.map((item, idx) => {
      const fraction = total > 0 ? item.value / total : 0;
      const pct = item.percentage !== undefined ? item.percentage : Math.round(fraction * 1000) / 10;
      const dashLen = fraction * circumference;
      const dashOffset = -(accum * circumference);
      accum += fraction;

      return {
        ...item,
        fraction,
        pct,
        dashArray: `${dashLen.toFixed(2)} ${circumference.toFixed(2)}`,
        dashOffset: dashOffset.toFixed(2),
        color: PIE_PALETTE[idx % PIE_PALETTE.length],
      };
    });
  }, [validItems, total]);

  const activeSlice = hoveredIdx !== null ? slices[hoveredIdx] : null;

  return (
    <div className="flex flex-col gap-3 bg-secondary/20 dark:bg-slate-900/50 border border-border/80 rounded-xl p-4">
      <div className="flex items-center justify-between pb-2 border-b border-border/70">
        <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">{title}</h4>
        <span className="text-[11px] font-mono font-bold text-primary">
          Total: {getActiveCurrencySymbol()} {total.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 0 })}
        </span>
      </div>

      {slices.length === 0 ? (
        <div className="h-44 flex items-center justify-center text-xs text-muted-foreground text-center px-4">
          {emptyMessage}
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row items-center gap-5">
          {/* Interactive Circular SVG Donut Chart */}
          <div className="relative w-44 h-44 shrink-0 flex items-center justify-center">
            <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90 overflow-visible">
              <circle cx="50" cy="50" r="38" fill="none" stroke="currentColor" strokeWidth="15" opacity="0.08" />
              {slices.map((slice, idx) => {
                const isHovered = hoveredIdx === idx;
                return (
                  <circle
                    key={`${slice.name}-${idx}`}
                    cx="50"
                    cy="50"
                    r="38"
                    fill="none"
                    stroke={slice.color}
                    strokeWidth={isHovered ? 19 : 15}
                    strokeDasharray={slice.dashArray}
                    strokeDashoffset={slice.dashOffset}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                    className="transition-all duration-150 cursor-pointer"
                    style={{
                      opacity: hoveredIdx === null || isHovered ? 1 : 0.45,
                    }}
                  />
                );
              })}
            </svg>

            {/* Center Telemetry Display */}
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-5 pointer-events-none">
              <span className="text-[9.5px] font-bold uppercase tracking-wider text-muted-foreground truncate max-w-[92px]">
                {activeSlice ? activeSlice.name : centerLabel}
              </span>
              <span className="text-sm font-extrabold font-mono text-foreground mt-0.5">
                {formatCurrencyK(activeSlice ? activeSlice.value : total)}
              </span>
              {activeSlice && (
                <span className="text-[10px] font-mono font-bold mt-0.5" style={{ color: activeSlice.color }}>
                  {activeSlice.pct}%
                </span>
              )}
            </div>
          </div>

          {/* Interactive Legend with Exact ₹ Prices & Percentages */}
          <div className="flex-1 w-full space-y-2 max-h-44 overflow-y-auto pr-1">
            {slices.map((slice, idx) => {
              const isHovered = hoveredIdx === idx;
              return (
                <div
                  key={`${slice.name}-legend-${idx}`}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  className={`flex items-center justify-between text-xs px-2 py-1.5 rounded-lg cursor-pointer transition-colors ${
                    isHovered ? 'bg-card shadow-xs ring-1 ring-border' : 'hover:bg-card/60'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0 pr-2">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: slice.color }}
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-foreground truncate">{slice.name}</div>
                      {slice.subLabel && (
                        <div className="text-[10px] text-muted-foreground truncate">{slice.subLabel}</div>
                      )}
                    </div>
                  </div>
                  <div className="text-right font-mono shrink-0">
                    <div className="font-bold text-foreground">
                      {getActiveCurrencySymbol()} {slice.value.toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 0 })}
                    </div>
                    <div className="text-[10px] font-semibold text-muted-foreground">{slice.pct}%</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
