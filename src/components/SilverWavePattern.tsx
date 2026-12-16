import React, { useMemo } from 'react';

interface WavePatternProps {
  className?: string;
}

/**
 * Flowing white guilloché / topographic ribbon lines for Light Mode metallic silver cards.
 */
export const SilverWavePattern: React.FC<WavePatternProps> = ({ className = '' }) => {
  const paths = useMemo(() => {
    const count = 54;
    const result: { d: string; opacity: number }[] = [];

    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);

      const x0 = -16;
      const y0 = 38 + t * 178;

      const cx1 = 54 + Math.sin(t * Math.PI) * 14;
      const cy1 = 104 + t * 112;

      const cx2 = 82 + t * 24;
      const cy2 = 12 + t * 140;

      const xMid1 = 104 + t * 28;
      const yMid1 = 22 + t * 172;

      const cx3 = 166 + t * 18;
      const cy3 = 48 + t * 168 - Math.sin(t * Math.PI) * 28;

      const cx4 = 228 - t * 22;
      const cy4 = 16 + t * 155 + Math.cos(t * Math.PI * 1.1) * 18;

      const xMid2 = 285 + t * 20;
      const yMid2 = 54 + t * 158;

      const cx5 = 335 + t * 14;
      const cy5 = 78 + t * 138 - Math.sin(t * Math.PI) * 24;

      const cx6 = 378 + t * 12;
      const cy6 = 32 + t * 150;

      const xEnd = 420;
      const yEnd = 46 + t * 162;

      const d = [
        `M ${x0.toFixed(1)} ${y0.toFixed(1)}`,
        `C ${cx1.toFixed(1)} ${cy1.toFixed(1)}, ${cx2.toFixed(1)} ${cy2.toFixed(1)}, ${xMid1.toFixed(1)} ${yMid1.toFixed(1)}`,
        `C ${cx3.toFixed(1)} ${cy3.toFixed(1)}, ${cx4.toFixed(1)} ${cy4.toFixed(1)}, ${xMid2.toFixed(1)} ${yMid2.toFixed(1)}`,
        `C ${cx5.toFixed(1)} ${cy5.toFixed(1)}, ${cx6.toFixed(1)} ${cy6.toFixed(1)}, ${xEnd.toFixed(1)} ${yEnd.toFixed(1)}`,
      ].join(' ');

      const edgeFade = 0.42 + 0.34 * Math.sin(t * Math.PI);
      result.push({ d, opacity: Number(edgeFade.toFixed(2)) });
    }

    return result;
  }, []);

  return (
    <div
      className={`pointer-events-none absolute inset-0 overflow-hidden select-none dark:hidden ${className}`}
      aria-hidden="true"
    >
      <div className="absolute -top-14 -left-10 w-56 h-56 rounded-full bg-white/35 blur-2xl" />
      <div className="absolute -bottom-16 -right-8 w-64 h-52 rounded-full bg-[#E5DEC9]/45 blur-2xl" />

      <svg viewBox="0 0 400 220" preserveAspectRatio="none" className="w-full h-full">
        <defs>
          <linearGradient id="silverWaveStroke" x1="0" y1="0" x2="1" y2="0.4">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.92" />
            <stop offset="55%" stopColor="#FFFFFF" stopOpacity="0.82" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.68" />
          </linearGradient>
        </defs>
        {paths.map((item, idx) => (
          <path
            key={idx}
            d={item.d}
            fill="none"
            stroke="url(#silverWaveStroke)"
            strokeWidth="0.9"
            strokeOpacity={item.opacity}
          />
        ))}
      </svg>
    </div>
  );
};

/**
 * Sculpted dark obsidian/steel-indigo diagonal ribbon mesh for Dark Mode Platinum cards.
 */
export const PlatinumWavePattern: React.FC<WavePatternProps> = ({ className = '' }) => {
  const paths = useMemo(() => {
    const count = 58;
    const result: { d: string; highlightOpacity: number; grooveOpacity: number }[] = [];

    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);

      // Ribbon enters along the bottom edge from left-center across to bottom-right
      const x0 = 18 + t * 238;
      const y0 = 236;

      // Sweeps diagonally up-right through the middle curve
      const cx1 = 112 + t * 182;
      const cy1 = 188 + Math.sin(t * Math.PI) * 14;

      const cx2 = 178 + t * 145;
      const cy2 = 112 + t * 48;

      const xMid1 = 232 + t * 110;
      const yMid1 = 82 + t * 44;

      // Dramatic pinched fold & twist near upper-right edge
      const cx3 = 276 + t * 88 - Math.sin(t * Math.PI * 1.4) * 18;
      const cy3 = 44 + t * 46;

      const cx4 = 315 + t * 92;
      const cy4 = 16 + t * 72 + Math.cos(t * Math.PI) * 16;

      const xMid2 = 342 + t * 72;
      const yMid2 = 24 + t * 62;

      // Exits cleanly past the top-right / right border
      const cx5 = 374 + t * 44;
      const cy5 = -10 + t * 94;

      const cx6 = 398 + t * 26;
      const cy6 = -14 + t * 112;

      const xEnd = 422;
      const yEnd = -12 + t * 124;

      const d = [
        `M ${x0.toFixed(1)} ${y0.toFixed(1)}`,
        `C ${cx1.toFixed(1)} ${cy1.toFixed(1)}, ${cx2.toFixed(1)} ${cy2.toFixed(1)}, ${xMid1.toFixed(1)} ${yMid1.toFixed(1)}`,
        `C ${cx3.toFixed(1)} ${cy3.toFixed(1)}, ${cx4.toFixed(1)} ${cy4.toFixed(1)}, ${xMid2.toFixed(1)} ${yMid2.toFixed(1)}`,
        `C ${cx5.toFixed(1)} ${cy5.toFixed(1)}, ${cx6.toFixed(1)} ${cy6.toFixed(1)}, ${xEnd.toFixed(1)} ${yEnd.toFixed(1)}`,
      ].join(' ');

      const crest = Math.sin(t * Math.PI);
      result.push({
        d,
        highlightOpacity: Number((0.18 + 0.34 * crest).toFixed(2)),
        grooveOpacity: Number((0.45 + 0.35 * (1 - crest * 0.5)).toFixed(2)),
      });
    }

    return result;
  }, []);

  return (
    <div
      className={`pointer-events-none hidden dark:block absolute inset-0 overflow-hidden select-none ${className}`}
      aria-hidden="true"
    >
      {/* Cool indigo-steel atmospheric glow upper right + deep obsidian bottom-right shadow */}
      <div className="absolute -top-14 right-8 w-64 h-56 rounded-full bg-[#3A4A6B]/35 blur-2xl" />
      <div className="absolute -bottom-16 -right-10 w-60 h-52 rounded-full bg-[#090B10]/85 blur-2xl" />

      <svg viewBox="0 0 400 220" preserveAspectRatio="none" className="w-full h-full">
        <defs>
          <linearGradient id="platinumHighlight" x1="0.1" y1="1" x2="1" y2="0">
            <stop offset="0%" stopColor="#6B7A96" stopOpacity="0.28" />
            <stop offset="55%" stopColor="#8899B8" stopOpacity="0.48" />
            <stop offset="100%" stopColor="#A6B7D4" stopOpacity="0.55" />
          </linearGradient>
          <linearGradient id="platinumGroove" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0%" stopColor="#090B10" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#121620" stopOpacity="0.72" />
          </linearGradient>
        </defs>

        {/* Deep shadow sweep under the right fold */}
        <path
          d="M 190 220 C 260 175, 318 112, 405 64 L 405 225 Z"
          fill="#0E1016"
          fillOpacity="0.55"
        />

        {paths.map((item, idx) => (
          <g key={idx}>
            <path
              d={item.d}
              fill="none"
              stroke="url(#platinumGroove)"
              strokeWidth="1.35"
              strokeOpacity={item.grooveOpacity}
            />
            <path
              d={item.d}
              fill="none"
              stroke="url(#platinumHighlight)"
              strokeWidth="0.65"
              strokeOpacity={item.highlightOpacity}
            />
          </g>
        ))}
      </svg>
    </div>
  );
};
