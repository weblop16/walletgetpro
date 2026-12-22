import React from 'react';

export const CHRISTMAS_EVENT_IMAGE_URL = '/assets/aistudio/images_ff856287.jpg';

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
  { left: '4%', size: 6, duration: '8.5s', delay: '-1.2s', drift: '20px', opacity: 0.9 },
  { left: '10%', size: 4, duration: '11s', delay: '-6.4s', drift: '-14px', opacity: 0.72 },
  { left: '16%', size: 7, duration: '7.4s', delay: '-3.1s', drift: '22px', opacity: 0.85, blur: true },
  { left: '23%', size: 3.5, duration: '9.8s', delay: '-7.8s', drift: '15px', opacity: 0.75 },
  { left: '30%', size: 5, duration: '8.2s', delay: '-2.5s', drift: '-18px', opacity: 0.88 },
  { left: '37%', size: 3.5, duration: '10.6s', delay: '-5.2s', drift: '12px', opacity: 0.65 },
  { left: '44%', size: 6, duration: '7.8s', delay: '-0.8s', drift: '-22px', opacity: 0.8, blur: true },
  { left: '51%', size: 4, duration: '9.5s', delay: '-4.3s', drift: '16px', opacity: 0.78 },
  { left: '58%', size: 5, duration: '8.8s', delay: '-8.1s', drift: '-14px', opacity: 0.85 },
  { left: '64%', size: 3.5, duration: '11.4s', delay: '-2.9s', drift: '18px', opacity: 0.68 },
  { left: '71%', size: 6.5, duration: '7.2s', delay: '-5.6s', drift: '-20px', opacity: 0.9, blur: true },
  { left: '78%', size: 4, duration: '9.9s', delay: '-1.7s', drift: '14px', opacity: 0.8 },
  { left: '84%', size: 5.5, duration: '8.4s', delay: '-6.9s', drift: '-16px', opacity: 0.85 },
  { left: '90%', size: 3.5, duration: '10.2s', delay: '-3.8s', drift: '12px', opacity: 0.72 },
  { left: '95%', size: 5, duration: '7.9s', delay: '-4.9s', drift: '-18px', opacity: 0.82 },
];

const BANNER_SNOWFLAKES: SnowflakeSpec[] = [
  { left: '6%', size: 4, duration: '5.4s', delay: '-1.2s', drift: '12px', opacity: 0.85 },
  { left: '19%', size: 3, duration: '6.8s', delay: '-3.6s', drift: '-10px', opacity: 0.72 },
  { left: '34%', size: 4.5, duration: '5.1s', delay: '-2.1s', drift: '14px', opacity: 0.82 },
  { left: '52%', size: 3.5, duration: '6.2s', delay: '-4.8s', drift: '-12px', opacity: 0.75 },
  { left: '68%', size: 4, duration: '5.6s', delay: '-0.7s', drift: '11px', opacity: 0.85 },
  { left: '83%', size: 3.5, duration: '6.5s', delay: '-2.9s', drift: '-11px', opacity: 0.76 },
  { left: '93%', size: 4, duration: '5.3s', delay: '-4.1s', drift: '13px', opacity: 0.85 },
];

const HERO_SPARKLES: SparkleSpec[] = [
  { left: '10%', top: '16%', size: 12, duration: '2.4s', delay: '-0.3s', color: '#0066FF' },
  { left: '18%', top: '42%', size: 10, duration: '3.0s', delay: '-1.5s', color: '#F7931A' },
  { left: '26%', top: '20%', size: 9, duration: '2.7s', delay: '-0.9s', color: '#3B82F6' },
  { left: '74%', top: '16%', size: 13, duration: '2.6s', delay: '-2.0s', color: '#0066FF' },
  { left: '84%', top: '38%', size: 11, duration: '2.9s', delay: '-0.6s', color: '#F7931A' },
  { left: '90%', top: '24%', size: 9, duration: '3.2s', delay: '-1.8s', color: '#60A5FA' },
  { left: '12%', top: '72%', size: 10, duration: '2.8s', delay: '-1.1s', color: '#3B82F6' },
  { left: '88%', top: '70%', size: 10, duration: '2.5s', delay: '-0.4s', color: '#F7931A' },
];

const BANNER_SPARKLES: SparkleSpec[] = [
  { left: '22%', top: '20%', size: 9, duration: '2.4s', delay: '-0.4s', color: '#0066FF' },
  { left: '62%', top: '20%', size: 8, duration: '2.9s', delay: '-1.7s', color: '#F7931A' },
  { left: '80%', top: '74%', size: 9, duration: '2.6s', delay: '-0.9s', color: '#3B82F6' },
  { left: '91%', top: '24%', size: 10, duration: '2.2s', delay: '-1.3s', color: '#0066FF' },
];

const HERO_BOKEH = [
  {
    left: '62%',
    top: '-10%',
    size: 210,
    color: 'rgba(0, 102, 255, 0.28)',
    duration: '10s',
    delay: '-1s',
    x: '-18px',
    y: '20px',
  },
  {
    left: '-14%',
    top: '56%',
    size: 190,
    color: 'rgba(59, 130, 246, 0.24)',
    duration: '12s',
    delay: '-3s',
    x: '22px',
    y: '-18px',
  },
  {
    left: '34%',
    top: '18%',
    size: 130,
    color: 'rgba(247, 147, 26, 0.14)',
    duration: '9s',
    delay: '-5s',
    x: '14px',
    y: '-14px',
  },
];

const BANNER_BOKEH = [
  {
    left: '68%',
    top: '-40%',
    size: 140,
    color: 'rgba(0, 102, 255, 0.28)',
    duration: '9s',
    delay: '-1s',
    x: '-16px',
    y: '12px',
  },
  {
    left: '-6%',
    top: '20%',
    size: 110,
    color: 'rgba(96, 165, 250, 0.24)',
    duration: '11s',
    delay: '-4s',
    x: '14px',
    y: '-10px',
  },
];

/**
 * Displays the cropped 3D royal-blue gift box, golden Bitcoin coin, and red alarm clock
 * centered from the user-provided Christmas event image (/assets/aistudio/images_ff856287.jpg),
 * clipping out the top brand logo and bottom promotional caption.
 */
export const ChristmasGiftArtwork: React.FC<{
  className?: string;
}> = ({ className = 'w-[164px] sm:w-[180px]' }) => (
  <div
    className={`relative aspect-[1.12/1] overflow-hidden select-none pointer-events-none [mask-image:radial-gradient(ellipse_at_center,black_62%,transparent_98%)] [-webkit-mask-image:radial-gradient(ellipse_at_center,black_62%,transparent_98%)] ${className}`}
  >
    <img
      src={CHRISTMAS_EVENT_IMAGE_URL}
      alt="Bitcoin Christmas gift box with red alarm clock"
      className="absolute max-w-none w-[140%] left-[-20%] top-[-74%] h-auto mix-blend-multiply"
    />
  </div>
);

export const ChristmasLiveBackground: React.FC<ChristmasLiveBackgroundProps> = ({
  variant = 'hero',
}) => {
  const isHero = variant === 'hero';
  const snowflakes = isHero ? HERO_SNOWFLAKES : BANNER_SNOWFLAKES;
  const sparkles = isHero ? HERO_SPARKLES : BANNER_SPARKLES;
  const bokeh = isHero ? HERO_BOKEH : BANNER_BOKEH;

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {/* Crisp icy-white to sky-blue frost base matching the event image */}
      <div className="absolute inset-0 bg-gradient-to-br from-[#FFFFFF] via-[#F2F7FF] to-[#D9E9FF]" />

      {/* Gently moving royal-blue & warm gold radial glow clouds */}
      {bokeh.map((orb, idx) => (
        <div
          key={idx}
          className="absolute rounded-full blur-3xl animate-raffle-bokeh"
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

      {/* Subtle diagonal frosted light sweep */}
      <div className="absolute inset-y-0 -left-1/3 w-1/2 bg-gradient-to-r from-transparent via-white/55 to-transparent animate-raffle-sheen" />

      {/* Falling winter snowflakes */}
      {snowflakes.map((flake, idx) => (
        <span
          key={idx}
          className={`absolute -top-4 rounded-full bg-white shadow-[0_0_8px_rgba(0,102,255,0.28)] ${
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

      {/* Twinkling royal-blue & Bitcoin-gold sparkles */}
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
            filter: 'drop-shadow(0 0 4px rgba(0, 102, 255, 0.35))',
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
