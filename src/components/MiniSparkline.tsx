import React from 'react';
import { PricePoint } from '../types/wallet';

interface MiniSparklineProps {
  id: string;
  points: PricePoint[];
  positive: boolean;
  width?: number;
  height?: number;
}

export const MiniSparkline: React.FC<MiniSparklineProps> = ({
  id,
  points,
  positive,
  width = 52,
  height = 22,
}) => {
  if (!points || points.length < 2) {
    return <div style={{ width, height }} aria-hidden="true" />;
  }

  const values = points.map((p) => p.price);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min;
  const padY = 2.5;
  const usableH = height - padY * 2;

  const coords = values.map((val, idx) => {
    const x = (idx / (values.length - 1)) * width;
    const norm = range > 0 ? (val - min) / range : 0.5;
    const y = padY + usableH * (1 - norm);
    return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
  });

  const linePath = coords
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${pt.x} ${pt.y}`)
    .join(' ');
  const areaPath = `${linePath} L${width} ${height} L0 ${height} Z`;
  const strokeColor = positive ? '#16A34A' : '#EF4444';
  const gradId = `spark_grad_${id}`;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      fill="none"
      className="shrink-0 overflow-visible"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2={height} gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={strokeColor} stopOpacity="0.22" />
          <stop offset="100%" stopColor={strokeColor} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradId})`} />
      <path
        d={linePath}
        stroke={strokeColor}
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};
