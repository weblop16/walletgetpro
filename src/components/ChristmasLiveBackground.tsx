import React from 'react';
import raffleHeroBg from '../assets/images/christmas_raffle_lively_1797913211447.jpg';

interface ChristmasLiveBackgroundProps {
  variant?: 'hero' | 'banner';
}

interface SnowflakeSpec {
  left: string;
  size: number;
  duration: string;
  delay: string;
  drift: string;
  opacity: number;
  blur?: boolean;
}

interface SparkleSpec {
  left: string;
  top: string;
  size: number;
  duration: string;
  delay: string;
  color: string;
}

const HERO_SNOWFLAKES: SnowflakeSpec[] = [
  { left: '4%', size: 5, duration: '8.5s', delay: '-1.2s', drift: '20px', opacity: 0.9 },
  { left: '10%', size: 3.5, duration: '11s', delay: '-6.4s', drift: '-14px', opacity: 0.7 },
  { left: '16%', size: 6, duration: '7.4s', delay: '-3.1s', drift: '22px', opacity: 0.85, blur: true },
  { left: '23%', size: 3, duration: '9.8s', delay: '-7.8s', drift: '15px', opacity: 0.75 },
  { left: '30%', size: 4.5, duration: '8.2s', delay: '-2.5s', drift: '-18px', opacity: 0.85 },
  { left: '37%', size: 3, duration: '10.6s', delay: '-5.2s', drift: '12px', opacity: 0.65 },
  { left: '44%', size: 5.5, duration: '7.8s', delay: '-0.8s', drift: '-22px', opacity: 0.8, blur: true },
  { left: '51%', size: 3.5, duration: '9.5s', delay: '-4.3s', drift: '16px', opacity: 0.75 },
  { left: '58%', size: 4.5, duration: '8.8s', delay: '-8.1s', drift: '-14px', opacity: 0.85 },
  { left: '64%', size: 3, duration: '11.4s', delay: '-2.9s', drift: '18px', opacity: 0.65 },
  { left: '71%', size: 6, duration: '7.2s', delay: '-5.6s', drift: '-20px', opacity: 0.9, blur: true },
  { left: '78%', size: 3.5, duration: '9.9s', delay: '-1.7s', drift: '14px', opacity: 0.78 },
  { left: '84%', size: 5, duration: '8.4s', delay: '-6.9s', drift: '-16px', opacity: 0.85 },
  { left: '90%', size: 3, duration: '10.2s', delay: '-3.8s', drift: '12px', opacity: 0.72 },
  { left: '95%', size: 4.5, duration: '7.9s', delay: '-4.9s', drift: '-18px', opacity: 0.82 },
  { left: '13%', size: 4, duration: '9.2s', delay: '-9.1s', drift: '17px', opacity: 0.75 },
  { left: '47%', size: 3.5, duration: '10.8s', delay: '-6.1s', drift: '-15px', opacity: 0.68 },
  { left: '74%', size: 4, duration: '8.7s', delay: '-0.3s', drift: '19px', opacity: 0.8 },
];

const BANNER_SNOWFLAKES: SnowflakeSpec[] = [
  { left: '6%', size: 3.5, duration: '5.4s', delay: '-1.2s', drift: '12px', opacity: 0.85 },
  { left: '16%', size: 2.5, duration: '6.8s', delay: '-3.6s', drift: '-10px', opacity: 0.7 },
  { left: '28%', size: 4, duration: '5.1s', delay: '-2.1s', drift: '14px', opacity: 0.8 },
  { left: '42%', size: 3, duration: '6.2s', delay: '-4.8s', drift: '-12px', opacity: 0.75 },
  { left: '56%', size: 3.5, duration: '5.6s', delay: '-0.7s', drift: '11px', opacity: 0.82 },
  { left: '69%', size: 2.5, duration: '6.5s', delay: '-2.9s', drift: '-11px', opacity: 0.72 },
  { left: '81%', size: 4, duration: '5.3s', delay: '-4.1s', drift: '13px', opacity: 0.85 },
  { left: '92%', size: 3, duration: '6.0s', delay: '-1.8s', drift: '-10px', opacity: 0.78 },
];

const HERO_SPARKLES: SparkleSpec[] = [
  { left: '8%', top: '18%', size: 12, duration: '2.4s', delay: '-0.3s', color: '#FDE68A' },
  { left: '18%', top: '62%', size: 9, duration: '3.1s', delay: '-1.5s', color: '#FEF3C7' },
  { left: '27%', top: '24%', size: 10, duration: '2.7s', delay: '-0.9s', color: '#FCD34D' },
  { left: '72%', top: '20%', size: 13, duration: '2.6s', delay: '-2.0s', color: '#FDE68A' },
  { left: '83%', top: '56%', size: 11, duration: '2.9s', delay: '-0.6s', color: '#FEF3C7' },
  { left: '91%', top: '28%', size: 9, duration: '3.3s', delay: '-1.8s', color: '#FCD34D' },
  { left: '14%', top: '80%', size: 10, duration: '2.8s', delay: '-1.1s', color: '#FDE68A' },
  { left: '86%', top: '78%', size: 10, duration: '2.5s', delay: '-0.4s', color: '#FEF3C7' },
  { left: '49%', top: '12%', size: 11, duration: '3.0s', delay: '-2.2s', color: '#FDE68A' },
];

const BANNER_SPARKLES: SparkleSpec[] = [
  { left: '12%', top: '26%', size: 9, duration: '2.4s', delay: '-0.4s', color: '#FDE68A' },
  { left: '46%', top: '18%', size: 8, duration: '2.9s', delay: '-1.7s', color: '#FEF3C7' },
  { left: '74%', top: '68%', size: 9, duration: '2.6s', delay: '-0.9s', color: '#FCD34D' },
  { left: '89%', top: '28%', size: 10, duration: '2.2s', delay: '-1.3s', color: '#FDE68A' },
];

const HERO_BOKEH = [
  { left: '6%', top: '30%', size: 78, color: 'rgba(251, 191, 36, 0.28)', duration: '7s', delay: '-1s', x: '18px', y: '-16px' },
  { left: '76%', top: '18%', size: 88, color: 'rgba(248, 113, 113, 0.26)', duration: '8.5s', delay: '-3s', x: '-16px', y: '18px' },
  { left: '68%', top: '62%', size: 72, color: 'rgba(253, 224, 71, 0.22)', duration: '9.2s', delay: '-5s', x: '-14px', y: '-20px' },
  { left: '20%', top: '64%', size: 68, color: 'rgba(52, 211, 153, 0.18)', duration: '8s', delay: '-2s', x: '14px', y: '-14px' },
];

export const ChristmasLiveBackground: React.FC<ChristmasLiveBackgroundProps> = ({
  variant = 'hero',
}) => {
  const isHero = variant === 'hero';
  const snowflakes = isHero ? HERO_SNOWFLAKES : BANNER_SNOWFLAKES;
  const sparkles = isHero ? HERO_SPARKLES : BANNER_SPARKLES;

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {/* Slowly panning & breathing Christmas photo */}
      <img
        src={raffleHeroBg}
        alt=""
        className={`absolute inset-0 w-full h-full object-cover animate-raffle-pan ${
          isHero ? 'opacity-95' : 'opacity-90'
        }`}
      />

      {/* Contrast scrim keeping lights & ornaments lively while text stays crisp */}
      {isHero ? (
        <>
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(56,6,14,0.72)_0%,rgba(48,6,12,0.48)_55%,rgba(22,4,8,0.66)_100%)]" />
          <div className="absolute inset-0 bg-gradient-to-b from-[#2A050B]/40 via-transparent to-[#1B0307]/72" />
        </>
      ) : (
        <div className="absolute inset-0 bg-gradient-to-r from-[#2D050B]/80 via-[#480B16]/58 to-[#2A060C]/72" />
      )}

      {/* Drifting warm holiday bokeh orbs */}
      {isHero &&
        HERO_BOKEH.map((orb, idx) => (
          <div
            key={idx}
            className="absolute rounded-full blur-2xl animate-raffle-bokeh"
            style={
              {
                left: orb.left,
                top: orb.top,
                width: `${orb.size}px`,
                height: `${orb.size}px`,
                background: orb.color,
                animationDuration: orb.duration,
                animationDelay: orb.delay,
                '--bokeh-x': orb.x,
                '--bokeh-y': orb.y,
              } as React.CSSProperties
            }
          />
        ))}

      {/* Soft diagonal golden shimmer sweep */}
      <div className="absolute inset-y-0 -left-1/3 w-1/2 bg-gradient-to-r from-transparent via-amber-200/18 to-transparent animate-raffle-sheen" />

      {/* Falling snowflakes */}
      {snowflakes.map((flake, idx) => (
        <span
          key={idx}
          className={`absolute -top-4 rounded-full bg-white shadow-[0_0_6px_rgba(255,255,255,0.8)] ${
            isHero ? 'animate-raffle-snow-hero' : 'animate-raffle-snow-banner'
          } ${flake.blur ? 'blur-[0.6px]' : ''}`}
          style={
            {
              left: flake.left,
              width: `${flake.size}px`,
              height: `${flake.size}px`,
              animationDuration: flake.duration,
              animationDelay: flake.delay,
              '--snow-drift': flake.drift,
              '--snow-opacity': String(flake.opacity),
            } as React.CSSProperties
          }
        />
      ))}

      {/* Twinkling 4-point golden fairy sparkles */}
      {sparkles.map((spark, idx) => (
        <svg
          key={idx}
          viewBox="0 0 24 24"
          className="absolute animate-raffle-twinkle"
          style={{
            left: spark.left,
            top: spark.top,
            width: `${spark.size}px`,
            height: `${spark.size}px`,
            animationDuration: spark.duration,
            animationDelay: spark.delay,
            color: spark.color,
            filter: 'drop-shadow(0 0 5px rgba(253, 224, 71, 0.85))',
          }}
        >
          <path
            fill="currentColor"
            d="M12 1.5l2.15 7.35L21.5 11l-7.35 2.15L12 20.5l-2.15-7.35L2.5 11l7.35-2.15L12 1.5z"
          />
        </svg>
      ))}
    </div>
  );
};
