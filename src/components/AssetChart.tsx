import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChartTimeframe, CurrencyCode, PricePoint } from '../types/wallet';
import { formatAssetPrice } from '../data/assets';

interface AssetChartProps {
  points: PricePoint[];
  isPositive: boolean;
  currency: CurrencyCode;
  timeframe: ChartTimeframe;
  isLoading?: boolean;
  onTimeframeChange: (tf: ChartTimeframe) => void;
  onHoverPoint?: (point: PricePoint | null) => void;
}

const TIMEFRAMES: ChartTimeframe[] = ['24H', '7D', '1M', '1Y', 'ALL'];

export const AssetChart: React.FC<AssetChartProps> = ({
  points,
  isPositive,
  currency,
  timeframe,
  isLoading = false,
  onTimeframeChange,
  onHoverPoint,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  useEffect(() => {
    setHoverIdx(null);
    onHoverPoint?.(null);
  }, [timeframe, points.length]);

  const width = 360;
  const height = 144;
  const padX = 4;
  const padY = 12;

  const { linePath, areaPath, coords } = useMemo(() => {
    if (points.length === 0) {
      return { linePath: '', areaPath: '', coords: [] as { x: number; y: number }[] };
    }
    const prices = points.map((p) => p.price);
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    const range = max - min || max * 0.01 || 1;

    const mapped = points.map((p, i) => {
      const x = padX + (i / (points.length - 1)) * (width - padX * 2);
      const y = height - padY - ((p.price - min) / range) * (height - padY * 2);
      return { x, y };
    });

    const d = mapped
      .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(2)} ${pt.y.toFixed(2)}`)
      .join(' ');

    const last = mapped[mapped.length - 1];
    const first = mapped[0];
    const area = `${d} L ${last.x.toFixed(2)} ${height} L ${first.x.toFixed(2)} ${height} Z`;

    return { linePath: d, areaPath: area, coords: mapped };
  }, [points]);

  const strokeColor = isPositive ? '#16A34A' : '#B91C1C';
  const gradientId = isPositive ? 'chartGradPos' : 'chartGradNeg';

  const handlePointerMove = (clientX: number) => {
    if (!svgRef.current || points.length === 0) return;
    const rect = svgRef.current.getBoundingClientRect();
    const relX = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const idx = Math.round(relX * (points.length - 1));
    setHoverIdx(idx);
    onHoverPoint?.(points[idx]);
  };

  const handleLeave = () => {
    setHoverIdx(null);
    onHoverPoint?.(null);
  };

  const activeCoord = hoverIdx !== null ? coords[hoverIdx] : null;
  const activePoint = hoverIdx !== null ? points[hoverIdx] : null;

  return (
    <div className="w-full">
      <div
        className={`relative w-full h-[148px] select-none touch-pan-y transition-opacity duration-200 ${
          isLoading ? 'opacity-65' : 'opacity-100'
        }`}
      >
        {activePoint && activeCoord && (
          <div className="absolute top-0 left-0 z-10 pointer-events-none text-xs font-medium text-[#374151] dark:text-slate-200 bg-white/90 dark:bg-[#1B2230]/95 backdrop-blur-sm px-2 py-0.5 rounded-md border border-black/[0.06] dark:border-white/[0.1] shadow-xs tabular-nums">
            {formatAssetPrice(activePoint.price, currency)} · {activePoint.label}
          </div>
        )}
        <svg
          ref={svgRef}
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
          className="w-full h-full overflow-visible cursor-crosshair"
          onMouseMove={(e) => handlePointerMove(e.clientX)}
          onMouseLeave={handleLeave}
          onTouchMove={(e) => {
            if (e.touches[0]) handlePointerMove(e.touches[0].clientX);
          }}
          onTouchEnd={handleLeave}
        >
          <defs>
            <linearGradient id="chartGradPos" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#16A34A" stopOpacity="0.16" />
              <stop offset="100%" stopColor="#16A34A" stopOpacity="0.0" />
            </linearGradient>
            <linearGradient id="chartGradNeg" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#B91C1C" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#B91C1C" stopOpacity="0.0" />
            </linearGradient>
          </defs>

          <path d={areaPath} fill={`url(#${gradientId})`} />
          <path
            d={linePath}
            fill="none"
            stroke={strokeColor}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {activeCoord && (
            <g>
              <line
                x1={activeCoord.x}
                y1={0}
                x2={activeCoord.x}
                y2={height}
                stroke="#9CA3AF"
                strokeWidth="1"
                strokeDasharray="3 3"
              />
              <circle
                cx={activeCoord.x}
                cy={activeCoord.y}
                r="4.5"
                fill={strokeColor}
                stroke="#FFFFFF"
                strokeWidth="2"
              />
            </g>
          )}
        </svg>
      </div>

      {/* Timeframe Tabs */}
      <div className="mt-3 grid grid-cols-5 gap-1 p-1 rounded-xl bg-[#F3F4F6] dark:bg-[#0D121B]">
        {TIMEFRAMES.map((tf) => {
          const active = tf === timeframe;
          return (
            <button
              key={tf}
              type="button"
              onClick={() => onTimeframeChange(tf)}
              className={`h-8 rounded-lg text-[13px] font-medium transition-all cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-white dark:bg-[#1C2434] text-[#111827] dark:text-slate-100 shadow-[0_1px_2px_rgba(0,0,0,0.06)] dark:shadow-none'
                  : 'text-[#6B7280] dark:text-slate-400 hover:text-[#111827] dark:hover:text-slate-200'
              }`}
            >
              {tf}
            </button>
          );
        })}
      </div>
    </div>
  );
};
