import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Activity,
  BarChart3,
  PieChart,
  Calendar,
  ChevronDown,
  Check,
  ArrowUpRight,
  TrendingUp,
  TrendingDown,
  Users,
  CreditCard,
  Loader2,
} from 'lucide-react';
import { useDashboardStore } from '../../store/dashboard.store';
import { useUIStore } from '../../store/ui.store';
import { SalesGraphPeriod } from '../../types/reports';
import { getBaseCurrencyMeta, getActiveCurrencySymbol, useActiveCurrencySymbol } from '../../utils/currency';
import { useEscapeKeyDismiss } from '../../hooks/useRouteNavigationState';

// ---------------------------------------------------------------------------
// 1. Monotone Cubic Spline (Fritsch-Carlson) Algorithm
// Guarantees zero overshooting and flat baselines at y=0 (no negative dips)
// ---------------------------------------------------------------------------
interface SplinePoint {
  x: number;
  y: number;
  key: string;
  label: string;
  revenue: number;
  invoiceCount: number;
}

export function computeMonotoneCubicSpline(points: { x: number; y: number }[]): string {
  const n = points.length;
  if (n === 0) return '';
  if (n === 1) return `M ${points[0].x} ${points[0].y}`;
  if (n === 2) {
    return `M ${points[0].x} ${points[0].y} L ${points[1].x} ${points[1].y}`;
  }

  // 1. Calculate secants (slopes)
  const d: number[] = [];
  const dx: number[] = [];
  for (let k = 0; k < n - 1; k++) {
    const deltaX = points[k + 1].x - points[k].x;
    dx.push(deltaX);
    d.push(deltaX === 0 ? 0 : (points[k + 1].y - points[k].y) / deltaX);
  }

  // 2. Initialize tangents m_k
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

  // 3. Fritsch & Carlson monotonicity check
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

  // 4. Construct SVG Bezier path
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

// ---------------------------------------------------------------------------
// 2. Smart Y-Axis Tick Calculation
// ---------------------------------------------------------------------------
function computeYAxis(maxValue: number): { maxVal: number; ticks: number[] } {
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
  // Large scale
  const step = Math.pow(10, Math.floor(Math.log10(maxValue))) / 2;
  const ceilLarge = Math.ceil(maxValue / step) * step;
  const ticks: number[] = [];
  for (let i = 0; i <= ceilLarge; i += step) ticks.push(i);
  return { maxVal: ceilLarge, ticks };
}

function formatCurrencyK(val: number): string {
  if (val === 0) return '0';
  const { locale, numberSystem } = getBaseCurrencyMeta();
  if (numberSystem === 'indian') {
    if (val >= 10000000) return `${(val / 10000000).toFixed(1)}Cr`;
    if (val >= 100000) return `${(val / 100000).toFixed(1)}L`;
  } else {
    if (val >= 1000000) return `${(val / 1000000).toFixed(1)}M`;
  }
  if (val >= 1000) return `${Math.round(val / 1000)}k`;
  return val.toLocaleString(locale);
}

// ---------------------------------------------------------------------------
// 3. Main SalesGraphWidget Component
// ---------------------------------------------------------------------------
interface SalesGraphWidgetProps {
  height?: number;
  enableDrillDown?: boolean;
  className?: string;
}

const PERIOD_OPTIONS: { id: SalesGraphPeriod; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'last_month', label: 'Last Month' },
  { id: 'this_week', label: 'This Week' },
  { id: 'this_month', label: 'This Month' },
  { id: 'this_quarter', label: 'This Quarter' },
  { id: 'half_year', label: 'Half Year' },
  { id: 'this_year', label: 'This Year' },
  { id: 'this_fiscal_year', label: 'This Fiscal Year' },
];

export const SalesGraphWidget: React.FC<SalesGraphWidgetProps> = ({
  height = 350,
  enableDrillDown = true,
  className = '',
}) => {
  useActiveCurrencySymbol();
  const { setCurrentRoute, setAnalyticsMode } = useUIStore();
  const {
    salesGraphData,
    selectedGraphPeriod,
    selectedChartType,
    pieBreakdownMode,
    graphLoading,
    setGraphPeriod,
    setChartType,
    setPieBreakdownMode,
    loadSalesGraphData,
  } = useDashboardStore();

  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [hoveredPieIndex, setHoveredPieIndex] = useState<number | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEscapeKeyDismiss(isDropdownOpen, () => setIsDropdownOpen(false));

  useEffect(() => {
    if (!isDropdownOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isDropdownOpen]);

  useEffect(() => {
    loadSalesGraphData();
  }, [loadSalesGraphData]);

  // Chart Dimensions
  const chartWidth = 620;
  const chartHeight = height;
  const paddingLeft = 44;
  const paddingRight = 16;
  const paddingTop = 12;
  const paddingBottom = 26;

  const innerWidth = chartWidth - paddingLeft - paddingRight;
  const innerHeight = chartHeight - paddingTop - paddingBottom;

  // Active buckets data
  const buckets = salesGraphData?.buckets || [];
  const maxRevenue = Math.max(...buckets.map((b) => b.revenue), 0);
  const { maxVal, ticks } = useMemo(() => computeYAxis(maxRevenue), [maxRevenue]);

  // Compute point coordinates
  const points: SplinePoint[] = useMemo(() => {
    if (buckets.length === 0) return [];
    return buckets.map((b, idx) => {
      const x =
        buckets.length === 1
          ? paddingLeft + innerWidth / 2
          : paddingLeft + (idx / (buckets.length - 1)) * innerWidth;
      const y = paddingTop + innerHeight - (b.revenue / maxVal) * innerHeight;
      return {
        x,
        y: Math.max(paddingTop, Math.min(paddingTop + innerHeight, y)),
        ...b,
      };
    });
  }, [buckets, maxVal, innerWidth, innerHeight, paddingLeft, paddingTop]);

  // Compute Monotone Cubic Spline Path
  const curveLine = useMemo(() => {
    return computeMonotoneCubicSpline(points);
  }, [points]);

  const areaPath = useMemo(() => {
    if (points.length === 0) return '';
    const baselineY = paddingTop + innerHeight;
    if (points.length === 1) {
      const p = points[0];
      return `M ${p.x - 18} ${baselineY} L ${p.x - 18} ${p.y} L ${p.x + 18} ${p.y} L ${p.x + 18} ${baselineY} Z`;
    }
    return `${curveLine} L ${points[points.length - 1].x} ${baselineY} L ${points[0].x} ${baselineY} Z`;
  }, [curveLine, points, paddingTop, innerHeight]);

  // Select which X-axis ticks to display to avoid label collisions
  const visibleXIndices = useMemo(() => {
    const len = buckets.length;
    if (len <= 7) return new Set(buckets.map((_, i) => i));
    if (len <= 12) return new Set(buckets.map((_, i) => i));
    // For 28-31 days (This Month, Last Month): step every 3 days (1, 4, 7, 10, 13, 16, 19, 22, 25, 28, 31)
    const set = new Set<number>();
    for (let i = 0; i < len; i += 3) {
      set.add(i);
    }
    // Always include the last day
    set.add(len - 1);
    return set;
  }, [buckets.length]);

  const handleCardClick = () => {
    if (enableDrillDown) {
      setAnalyticsMode('sales');
      setCurrentRoute('sales-analytics');
    }
  };

  const currentPeriodObj = PERIOD_OPTIONS.find((p) => p.id === selectedGraphPeriod) || PERIOD_OPTIONS[3];
  const isPositiveGrowth = (salesGraphData?.growthPercent || 0) >= 0;

  // Pie chart calculation
  const pieData =
    pieBreakdownMode === 'party'
      ? salesGraphData?.breakdownByParty || []
      : salesGraphData?.breakdownByPayment || [];

  const pieColors = ['#2563EB', '#10B981', '#F59E0B', '#8B5CF6', '#EC4899', '#64748B'];
  const totalPieVal = pieData.reduce((acc, item) => acc + item.value, 0) || 1;

  let accumulatedAngle = 0;
  const pieSlices = pieData.map((item, idx) => {
    const fraction = item.value / totalPieVal;
    const angle = fraction * 360;
    const startAngle = accumulatedAngle;
    accumulatedAngle += angle;
    return {
      ...item,
      fraction,
      startAngle,
      endAngle: accumulatedAngle,
      color: pieColors[idx % pieColors.length],
    };
  });

  return (
    <div
      ref={containerRef}
      className={`bg-card border border-border/90 rounded-2xl p-5 shadow-xs relative transition-all ${className} ${
        enableDrillDown ? 'cursor-pointer hover:border-primary/40' : ''
      }`}
      onClick={handleCardClick}
    >
      {/* =========================================================================
          TOP BAR: ANALYTICS DASHBOARD HEADER + CHART SWITCHER + REVENUE & PERIOD
      ========================================================================= */}
      <div className="flex flex-col gap-3 mb-3">
        {/* Header Row: Clickable Title + Arrow (left) & Segmented Switcher (right) */}
        <div className="flex items-center justify-between gap-3">
          {enableDrillDown ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleCardClick();
              }}
              className="group/title inline-flex items-center gap-1.5 text-sm font-bold text-foreground hover:text-blue-600 dark:hover:text-blue-400 transition-colors cursor-pointer"
              title="Open Deep Business Analytics"
            >
              <span>Analytics Dashboard</span>
              <ArrowUpRight className="w-4 h-4 text-muted-foreground group-hover/title:text-blue-600 dark:group-hover/title:text-blue-400 group-hover/title:translate-x-0.5 group-hover/title:-translate-y-0.5 transition-all" />
            </button>
          ) : (
            <span className="text-sm font-bold text-foreground">Analytics Dashboard</span>
          )}

          {/* Segmented Switcher (Spline | Bar | Pie) pinned to top-right */}
          <div
            className="inline-flex items-center p-1 bg-secondary/80 border border-border rounded-xl text-xs gap-1 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setChartType('spline')}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-medium transition-all ${
                selectedChartType === 'spline'
                  ? 'bg-background text-primary shadow-xs font-semibold'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
              title="Spline Area Chart"
            >
              <Activity className="w-3.5 h-3.5" />
              <span>Spline</span>
            </button>

            <button
              type="button"
              onClick={() => setChartType('bar')}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-medium transition-all ${
                selectedChartType === 'bar'
                  ? 'bg-background text-primary shadow-xs font-semibold'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
              title="Bar Chart"
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>Bar</span>
            </button>

            <button
              type="button"
              onClick={() => setChartType('pie')}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg font-medium transition-all ${
                selectedChartType === 'pie'
                  ? 'bg-background text-primary shadow-xs font-semibold'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
              title="Pie / Donut Breakdown"
            >
              <PieChart className="w-3.5 h-3.5" />
              <span>Pie</span>
            </button>
          </div>
        </div>

        {/* Sub-Row: Revenue KPI (left) & Timeframe Dropdown (right) */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div>
            <div className="text-xs font-medium text-muted-foreground">
              Total Sale
            </div>
            <div className="flex items-baseline gap-2.5 mt-0.5 flex-wrap">
              <span className="text-2xl font-bold font-mono tabular-nums text-foreground">
                {getActiveCurrencySymbol()} {(salesGraphData?.totalRevenue ?? 0).toLocaleString(getBaseCurrencyMeta().locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </span>

              {salesGraphData?.comparisonText && (
                <span
                  className={`text-xs font-medium flex items-center gap-1 ${
                    isPositiveGrowth
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-500 dark:text-rose-400'
                  }`}
                >
                  {salesGraphData.comparisonText}
                </span>
              )}

              {graphLoading && (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-primary ml-1" />
              )}
            </div>
          </div>

          {/* Right Side: Clean Pill Dropdown for Periods */}
          <div ref={dropdownRef} className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setIsDropdownOpen(!isDropdownOpen)}
              className="flex items-center gap-2 px-4 py-1.5 bg-background hover:bg-sky-50/50 dark:hover:bg-sky-950/20 text-xs font-medium rounded-full border border-sky-400 text-sky-700 dark:text-sky-300 transition-all shadow-xs hover:shadow-sm"
            >
              <span>{currentPeriodObj.label}</span>
              <ChevronDown className={`w-3.5 h-3.5 text-sky-600 dark:text-sky-400 transition-transform ${isDropdownOpen ? 'rotate-180' : ''}`} />
            </button>

            {isDropdownOpen && (
              <div className="absolute right-0 mt-2 w-44 bg-popover border border-border rounded-2xl shadow-xl py-1.5 z-40 text-xs animate-in fade-in zoom-in-95 duration-100">
                {PERIOD_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    onClick={() => {
                      setGraphPeriod(opt.id);
                      setIsDropdownOpen(false);
                    }}
                    className="w-full text-left px-3.5 py-2 hover:bg-secondary flex items-center justify-between text-foreground transition-colors"
                  >
                    <span className={opt.id === selectedGraphPeriod ? 'font-bold text-primary' : 'font-medium'}>
                      {opt.label}
                    </span>
                    {opt.id === selectedGraphPeriod && <Check className="w-3.5 h-3.5 text-primary stroke-[2.5]" />}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* =========================================================================
          CHART CANVAS
      ========================================================================= */}
      <div className="relative w-full" style={{ height: `${chartHeight}px` }}>
        {/* -------------------------------------------------------------
            MODE 1: SPLINE AREA CHART (Fritsch-Carlson Monotone Cubic)
        ------------------------------------------------------------- */}
        {selectedChartType === 'spline' && (
          <div className="relative w-full h-full select-none">
            <svg
              viewBox={`0 0 ${chartWidth} ${chartHeight}`}
              className="w-full h-full overflow-visible"
              preserveAspectRatio="none"
            >
              <defs>
                <linearGradient id="realTimeSplineGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#2563EB" stopOpacity="0.25" />
                  <stop offset="85%" stopColor="#2563EB" stopOpacity="0.04" />
                  <stop offset="100%" stopColor="#2563EB" stopOpacity="0.0" />
                </linearGradient>
              </defs>

              {/* Horizontal Grid lines & Y-Axis Labels */}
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
                      strokeOpacity="0.12"
                      strokeDasharray={tVal === 0 ? 'none' : '3 3'}
                    />
                    <text
                      x={paddingLeft - 8}
                      y={yPos + 3.5}
                      textAnchor="end"
                      fontSize="9"
                      fill="currentColor"
                      opacity="0.65"
                      className="font-mono font-medium"
                    >
                      {formatCurrencyK(tVal)}
                    </text>
                  </g>
                );
              })}

              {/* Soft Area Gradient Underneath Curve */}
              {areaPath && <path d={areaPath} fill="url(#realTimeSplineGradient)" />}

              {/* Monotone Cubic Curve Stroke */}
              {curveLine && (
                <path
                  d={curveLine}
                  fill="none"
                  stroke="#2563EB"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {/* Active Hover Crosshair Line */}
              {hoveredIndex !== null && points[hoveredIndex] && (
                <line
                  x1={points[hoveredIndex].x}
                  y1={paddingTop}
                  x2={points[hoveredIndex].x}
                  y2={paddingTop + innerHeight}
                  stroke="#2563EB"
                  strokeWidth="1.5"
                  strokeDasharray="2 2"
                  strokeOpacity="0.75"
                />
              )}

              {/* Points & Interactive Tooltips */}
              {points.map((pt, idx) => {
                const isHovered = hoveredIndex === idx;
                const isTickVisible = visibleXIndices.has(idx);

                return (
                  <g
                    key={idx}
                    onMouseEnter={() => setHoveredIndex(idx)}
                    onMouseLeave={() => setHoveredIndex(null)}
                    className="cursor-pointer"
                  >
                    {/* Hover Target Area */}
                    <rect
                      x={pt.x - innerWidth / Math.max(1, points.length) / 2}
                      y={paddingTop}
                      width={innerWidth / Math.max(1, points.length)}
                      height={innerHeight}
                      fill="transparent"
                    />

                    {/* Circle Node (Highlighted when hovered or has revenue) */}
                    {(isHovered || pt.revenue > 0) && (
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={isHovered ? 6 : pt.revenue > 0 ? 3.5 : 2}
                        fill="#FFFFFF"
                        stroke="#2563EB"
                        strokeWidth={isHovered ? 2.5 : 2}
                        className="transition-all"
                      />
                    )}

                    {/* X-Axis Tick Label */}
                    {isTickVisible && (
                      <text
                        x={pt.x}
                        y={chartHeight - 8}
                        textAnchor="middle"
                        fontSize="9.5"
                        fill="currentColor"
                        opacity={isHovered ? '1' : '0.65'}
                        className={`transition-opacity ${isHovered ? 'font-bold text-primary' : 'font-medium'}`}
                      >
                        {pt.label}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>

            {/* Hover Floating Tooltip Card */}
            {hoveredIndex !== null && points[hoveredIndex] && (
              <div
                className="absolute bg-popover/95 border border-border shadow-2xl rounded-xl p-3 text-xs pointer-events-none z-30 backdrop-blur-md animate-in fade-in zoom-in-95 duration-100"
                style={{
                  left: `${(points[hoveredIndex].x / chartWidth) * 100}%`,
                  top: `${Math.max(15, (points[hoveredIndex].y / chartHeight) * 100 - 25)}%`,
                  transform: 'translate(-50%, -100%)',
                }}
              >
                <div className="font-bold text-foreground text-[11px] mb-1 flex items-center justify-between gap-4">
                  <span>{points[hoveredIndex].label}</span>
                  <span className="text-muted-foreground font-mono text-[10px]">
                    {points[hoveredIndex].key}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-blue-600 dark:text-blue-400 font-mono text-sm font-bold">
                  <span>Sale:</span>
                  <span>{getActiveCurrencySymbol()} {points[hoveredIndex].revenue.toLocaleString(getBaseCurrencyMeta().locale)}</span>
                </div>
                <div className="text-[10px] text-muted-foreground mt-0.5">
                  {points[hoveredIndex].invoiceCount}{' '}
                  {points[hoveredIndex].invoiceCount === 1 ? 'Invoice' : 'Invoices'}
                </div>
              </div>
            )}
          </div>
        )}

        {/* -------------------------------------------------------------
            MODE 2: BAR CHART
        ------------------------------------------------------------- */}
        {selectedChartType === 'bar' && (
          <div className="relative w-full h-full select-none">
            <svg
              viewBox={`0 0 ${chartWidth} ${chartHeight}`}
              className="w-full h-full overflow-visible"
              preserveAspectRatio="none"
            >
              {/* Horizontal Gridlines */}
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
                      strokeOpacity="0.12"
                      strokeDasharray={tVal === 0 ? 'none' : '3 3'}
                    />
                    <text
                      x={paddingLeft - 8}
                      y={yPos + 3.5}
                      textAnchor="end"
                      fontSize="9"
                      fill="currentColor"
                      opacity="0.65"
                      className="font-mono font-medium"
                    >
                      {formatCurrencyK(tVal)}
                    </text>
                  </g>
                );
              })}

              {/* Bars */}
              {points.map((pt, idx) => {
                const barWidth = Math.min(56, Math.max(3, innerWidth / points.length - 4));
                const barHeight = (pt.revenue / maxVal) * innerHeight;
                const barX = pt.x - barWidth / 2;
                const barY = paddingTop + innerHeight - barHeight;
                const isHovered = hoveredIndex === idx;
                const isTickVisible = visibleXIndices.has(idx);

                return (
                  <g
                    key={idx}
                    onMouseEnter={() => setHoveredIndex(idx)}
                    onMouseLeave={() => setHoveredIndex(null)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={barX}
                      y={barY}
                      width={barWidth}
                      height={Math.max(2, barHeight)}
                      rx="3"
                      ry="3"
                      fill={isHovered ? '#1D4ED8' : '#2563EB'}
                      className="transition-all"
                    />

                    {isTickVisible && (
                      <text
                        x={pt.x}
                        y={chartHeight - 8}
                        textAnchor="middle"
                        fontSize="9.5"
                        fill="currentColor"
                        opacity={isHovered ? '1' : '0.65'}
                        className={`transition-opacity ${isHovered ? 'font-bold text-primary' : 'font-medium'}`}
                      >
                        {pt.label}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>

            {/* Hover Tooltip for Bars */}
            {hoveredIndex !== null && points[hoveredIndex] && (
              <div
                className="absolute bg-popover/95 border border-border shadow-2xl rounded-xl p-3 text-xs pointer-events-none z-30 backdrop-blur-md animate-in fade-in zoom-in-95 duration-100"
                style={{
                  left: `${(points[hoveredIndex].x / chartWidth) * 100}%`,
                  top: `${Math.max(15, (points[hoveredIndex].y / chartHeight) * 100 - 25)}%`,
                  transform: 'translate(-50%, -100%)',
                }}
              >
                <div className="font-bold text-foreground text-[11px] mb-1">
                  {points[hoveredIndex].label}
                </div>
                <div className="flex items-center gap-2 text-blue-600 font-mono text-sm font-bold">
                  <span>Sale:</span>
                  <span>{getActiveCurrencySymbol()} {points[hoveredIndex].revenue.toLocaleString(getBaseCurrencyMeta().locale)}</span>
                </div>
                <div className="text-[10px] text-muted-foreground mt-0.5">
                  {points[hoveredIndex].invoiceCount}{' '}
                  {points[hoveredIndex].invoiceCount === 1 ? 'Invoice' : 'Invoices'}
                </div>
              </div>
            )}
          </div>
        )}

        {/* -------------------------------------------------------------
            MODE 3: PIE / DONUT BREAKDOWN
        ------------------------------------------------------------- */}
        {selectedChartType === 'pie' && (
          <div
            className="flex flex-col sm:flex-row items-center justify-around h-full gap-6 px-4"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Donut SVG */}
            <div className="relative w-44 h-44 shrink-0 flex items-center justify-center">
              <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90 overflow-visible">
                {pieSlices.length === 0 ? (
                  <circle cx="50" cy="50" r="38" fill="none" stroke="currentColor" strokeWidth="16" opacity="0.1" />
                ) : (
                  pieSlices.map((slice, idx) => {
                    const isHovered = hoveredPieIndex === idx;
                    const strokeDasharray = `${(slice.fraction * 238.76).toFixed(2)} 238.76`;
                    const strokeDashoffset = (-((slice.startAngle / 360) * 238.76)).toFixed(2);
                    return (
                      <circle
                        key={idx}
                        cx="50"
                        cy="50"
                        r="38"
                        fill="none"
                        stroke={slice.color}
                        strokeWidth={isHovered ? '20' : '16'}
                        strokeDasharray={strokeDasharray}
                        strokeDashoffset={strokeDashoffset}
                        onMouseEnter={() => setHoveredPieIndex(idx)}
                        onMouseLeave={() => setHoveredPieIndex(null)}
                        className="transition-all cursor-pointer"
                        style={{ opacity: hoveredPieIndex === null || isHovered ? 1 : 0.45 }}
                      />
                    );
                  })
                )}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-4 pointer-events-none">
                <span className="text-[10px] font-semibold text-muted-foreground uppercase truncate max-w-[85px]">
                  {hoveredPieIndex !== null && pieSlices[hoveredPieIndex] ? pieSlices[hoveredPieIndex].name : 'Revenue'}
                </span>
                <span className="text-sm font-bold font-mono text-foreground">
                  {getActiveCurrencySymbol()} {formatCurrencyK(hoveredPieIndex !== null && pieSlices[hoveredPieIndex] ? pieSlices[hoveredPieIndex].value : (salesGraphData?.totalRevenue || 0))}
                </span>
                {hoveredPieIndex !== null && pieSlices[hoveredPieIndex] && (
                  <span className="text-[10px] font-mono font-bold text-primary">
                    {(pieSlices[hoveredPieIndex].fraction * 100).toFixed(1)}%
                  </span>
                )}
              </div>
            </div>

            {/* Breakdown Legend & Customer/Payment Toggle */}
            <div className="flex-1 max-w-sm flex flex-col justify-center gap-2.5">
              <div className="flex items-center justify-between pb-1 border-b border-border">
                <span className="text-xs font-bold text-foreground">
                  Revenue Share ({pieBreakdownMode === 'party' ? 'Customers' : 'Payment Modes'})
                </span>
                <button
                  type="button"
                  onClick={() => setPieBreakdownMode(pieBreakdownMode === 'party' ? 'payment' : 'party')}
                  className="text-[11px] font-semibold text-primary hover:underline flex items-center gap-1"
                >
                  {pieBreakdownMode === 'party' ? (
                    <>
                      <CreditCard className="w-3 h-3" />
                      <span>By Payment Mode</span>
                    </>
                  ) : (
                    <>
                      <Users className="w-3 h-3" />
                      <span>By Customer</span>
                    </>
                  )}
                </button>
              </div>

              {pieData.length === 0 ? (
                <div className="text-xs text-muted-foreground py-4 text-center space-y-2.5">
                  <p>No sales transactions found in this period.</p>
                  {selectedGraphPeriod === 'this_month' && (
                    <div className="flex items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => setGraphPeriod('last_month')}
                        className="px-2.5 py-1 rounded-md border border-border bg-secondary/70 hover:bg-secondary text-foreground font-semibold text-[11px] transition-colors"
                      >
                        Last Month
                      </button>
                      <button
                        type="button"
                        onClick={() => setGraphPeriod('this_fiscal_year')}
                        className="px-2.5 py-1 rounded-md border border-border bg-secondary/70 hover:bg-secondary text-foreground font-semibold text-[11px] transition-colors"
                      >
                        This Fiscal Year
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                  {pieSlices.map((item, idx) => (
                    <div key={idx} className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2 truncate pr-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: item.color }}
                        />
                        <span className="truncate font-medium text-foreground">{item.name}</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 font-mono">
                        <span className="text-muted-foreground text-[10px]">
                          {(item.fraction * 100).toFixed(1)}%
                        </span>
                        <span className="font-bold text-foreground">
                          {getActiveCurrencySymbol()} {item.value.toLocaleString(getBaseCurrencyMeta().locale)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
