import React, { useMemo } from 'react';

interface WavePatternProps {
  className?: string;
}

/**
 * Iridescent violet/mint/magenta aurora mesh with delicate deep-indigo wireframe ribbon for Light Mode cards.
 */
export const SilverWavePattern: React.FC<WavePatternProps> = ({ className = '' }) => {
  const paths = useMemo(() => {
    const count = 26;
    const result: { d: string; opacity: number }[] = [];

    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      const fan = t - 0.5;

      // Sweeps from the bottom-left edge up through a pinched loop at upper-left,
      // then flares gently across the middle-left behind the balance figure.
      const x0 = 18 + t * 52;
      const y0 = 236;

      const cx1 = -28 + t * 88;
      const cy1 = 162 - fan * 34;

      const cx2 = -12 + Math.sin(t * Math.PI) * 32;
      const cy2 = 64 + t * 54;

      const xMid = 48 + t * 56;
      const yMid = 12 + t * 38;

      const cx3 = 112 + t * 92;
      const cy3 = -18 + t * 84;

      const cx4 = 168 + t * 68;
      const cy4 = 58 + t * 96 - Math.sin(t * Math.PI) * 24;

      const xEnd = 104 + Math.cos(t * Math.PI * 0.9) * 96;
      const yEnd = 228 + t * 14;

      const d = [
        `M ${x0.toFixed(1)} ${y0.toFixed(1)}`,
        `C ${cx1.toFixed(1)} ${cy1.toFixed(1)}, ${cx2.toFixed(1)} ${cy2.toFixed(1)}, ${xMid.toFixed(1)} ${yMid.toFixed(1)}`,
        `C ${cx3.toFixed(1)} ${cy3.toFixed(1)}, ${cx4.toFixed(1)} ${cy4.toFixed(1)}, ${xEnd.toFixed(1)} ${yEnd.toFixed(1)}`,
      ].join(' ');

      const edgeFade = 0.28 + 0.44 * Math.sin(t * Math.PI);
      result.push({ d, opacity: Number(edgeFade.toFixed(2)) });
    }

    return result;
  }, []);

  return (
    <div
      className={`pointer-events-none absolute inset-0 overflow-hidden select-none dark:hidden ${className}`}
      aria-hidden="true"
    >
      {/* Multi-stop iridescent aurora mesh matching the sample banner */}
      <div
        className="absolute inset-0"
        style={{
          backgroundImage: [
            'radial-gradient(62% 72% at 14% 26%, rgba(62, 34, 114, 0.88) 0%, rgba(88, 66, 134, 0.56) 42%, rgba(88, 66, 134, 0) 78%)',
            'radial-gradient(58% 68% at 92% 96%, rgba(235, 42, 212, 0.92) 0%, rgba(232, 92, 220, 0.58) 38%, rgba(232, 92, 220, 0) 72%)',
            'radial-gradient(56% 70% at 88% 12%, rgba(146, 240, 224, 0.88) 0%, rgba(118, 216, 206, 0.55) 48%, rgba(118, 216, 206, 0) 82%)',
            'radial-gradient(54% 62% at 18% 92%, rgba(132, 228, 220, 0.72) 0%, rgba(132, 228, 220, 0) 74%)',
            'linear-gradient(128deg, #4B3D78 0%, #5F799A 34%, #6CC6C2 68%, #D858CF 100%)',
          ].join(', '),
        }}
      />

      {/* Subtle violet wireframe ribbon sweeping down the left side */}
      <svg viewBox="0 0 400 220" preserveAspectRatio="none" className="relative w-full h-full">
        <defs>
          <linearGradient id="auroraRibbonStroke" x1="0" y1="0" x2="0.6" y2="1">
            <stop offset="0%" stopColor="#2E1172" stopOpacity="0.9" />
            <stop offset="55%" stopColor="#432394" stopOpacity="0.72" />
            <stop offset="100%" stopColor="#3B2B8C" stopOpacity="0.55" />
          </linearGradient>
        </defs>
        {paths.map((item, idx) => (
          <path
            key={idx}
            d={item.d}
            fill="none"
            stroke="url(#auroraRibbonStroke)"
            strokeWidth="0.7"
            strokeOpacity={item.opacity}
          />
        ))}
      </svg>

      {/* Subtle soft scrim so white balance & controls stay ultra-crisp */}
      <div className="absolute inset-0 bg-gradient-to-b from-[#1E1438]/12 via-[#1E1438]/8 to-[#22143B]/18" />

      {/* Top edge metallic glass reflection */}
      <div className="absolute inset-x-6 top-0 h-[1.5px] bg-gradient-to-r from-transparent via-white/85 to-transparent" />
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
