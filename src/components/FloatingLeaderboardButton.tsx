import React, { useCallback, useEffect, useRef, useState } from 'react';

interface FloatingLeaderboardButtonProps {
  poolUsd?: number;
  onClick: () => void;
}

interface Position {
  x: number;
  y: number;
}

const BUTTON_SIZE = 44;
const EDGE_MARGIN = 12;
const STORAGE_KEY = 'gram_wallet_floating_trophy_pos_v1';

function clampPosition(x: number, y: number): Position {
  if (typeof window === 'undefined') {
    return { x: 217, y: 14 };
  }
  const maxX = Math.max(EDGE_MARGIN, window.innerWidth - BUTTON_SIZE - EDGE_MARGIN);
  const maxY = Math.max(EDGE_MARGIN, window.innerHeight - BUTTON_SIZE - EDGE_MARGIN);
  return {
    x: Math.min(Math.max(EDGE_MARGIN, x), maxX),
    y: Math.min(Math.max(EDGE_MARGIN, y), maxY),
  };
}

function getDefaultPosition(): Position {
  if (typeof window === 'undefined') {
    return { x: 217, y: 14 };
  }
  const isDesktop = window.innerWidth >= 1024;
  if (isDesktop) {
    return clampPosition(window.innerWidth - BUTTON_SIZE - 24, 12);
  }
  // Mobile: compact 44px medallion vertically aligned with top header row, left of QR & Bell
  return clampPosition(window.innerWidth - BUTTON_SIZE - 114, 14);
}

function loadInitialPosition(): Position {
  if (typeof window === 'undefined') {
    return { x: 217, y: 14 };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Position>;
      if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
        return clampPosition(parsed.x, parsed.y);
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return getDefaultPosition();
}

export const FloatingLeaderboardButton: React.FC<FloatingLeaderboardButtonProps> = ({
  poolUsd = 1000,
  onClick,
}) => {
  const [pos, setPos] = useState<Position>(() => loadInitialPosition());
  const [isDragging, setIsDragging] = useState(false);

  const posRef = useRef<Position>(pos);
  posRef.current = pos;

  const dragRef = useRef<{
    pointerId: number | null;
    startPointerX: number;
    startPointerY: number;
    startPosX: number;
    startPosY: number;
    hasMoved: boolean;
  }>({
    pointerId: null,
    startPointerX: 0,
    startPointerY: 0,
    startPosX: 0,
    startPosY: 0,
    hasMoved: false,
  });

  const suppressNextClickRef = useRef(false);

  useEffect(() => {
    const handleResize = () => {
      setPos((prev) => clampPosition(prev.x, prev.y));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const persistPosition = useCallback((next: Position) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage write errors
    }
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    suppressNextClickRef.current = false;
    dragRef.current = {
      pointerId: e.pointerId,
      startPointerX: e.clientX,
      startPointerY: e.clientY,
      startPosX: posRef.current.x,
      startPosY: posRef.current.y,
      hasMoved: false,
    };

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Fallback safely if pointer capture is unavailable
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (drag.pointerId !== e.pointerId) return;

    const dx = e.clientX - drag.startPointerX;
    const dy = e.clientY - drag.startPointerY;

    if (!drag.hasMoved && Math.hypot(dx, dy) > 6) {
      drag.hasMoved = true;
      suppressNextClickRef.current = true;
      setIsDragging(true);
    }

    if (drag.hasMoved) {
      const next = clampPosition(drag.startPosX + dx, drag.startPosY + dy);
      setPos(next);
    }
  };

  const finishDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (drag.pointerId !== e.pointerId) return;

    const moved = drag.hasMoved;
    drag.pointerId = null;
    drag.hasMoved = false;

    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore release errors
      }
    }

    if (moved) {
      setIsDragging(false);
      persistPosition(posRef.current);
      window.setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 60);
    }
  };

  const handleButtonClick = () => {
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    onClick();
  };

  const formattedPool =
    poolUsd >= 1000 && poolUsd % 1000 === 0
      ? `$${poolUsd / 1000}K`
      : `$${Math.round(poolUsd).toLocaleString('en-US')}`;

  return (
    <div
      className="fixed top-0 left-0 z-40 pointer-events-none"
      style={{
        transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`,
      }}
    >
      <button
        type="button"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onClick={handleButtonClick}
        aria-label={`Open ongoing ${formattedPool} BTC Leaderboard event (drag to move)`}
        title={`Weekly ${formattedPool} BTC Leaderboard event — drag to reposition`}
        className={`pointer-events-auto touch-none group relative w-11 h-11 min-w-[44px] min-h-[44px] rounded-[14px] bg-white/95 dark:bg-[#172030]/95 backdrop-blur-md border border-amber-400/60 dark:border-amber-400/40 shadow-[0_8px_20px_-6px_rgba(245,158,11,0.38),0_3px_10px_rgba(15,23,42,0.1)] dark:shadow-[0_10px_24px_-6px_rgba(0,0,0,0.68),0_0_18px_-4px_rgba(250,204,21,0.26)] flex flex-col items-center justify-center select-none transition-transform duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#0B0F17] ${
          isDragging
            ? 'cursor-grabbing scale-[1.08] shadow-[0_14px_28px_-6px_rgba(245,158,11,0.5),0_6px_14px_rgba(15,23,42,0.18)]'
            : 'animate-trophy-float cursor-grab hover:scale-105 active:scale-95'
        }`}
      >
        {/* Subtle warm radial glow behind trophy */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-1 rounded-[10px] bg-gradient-to-b from-amber-300/25 via-amber-400/10 to-transparent dark:from-amber-400/20 dark:via-amber-500/5 dark:to-transparent"
        />

        {/* Compact gold winged trophy matching Leaderboard podium */}
        <svg
          viewBox="0 0 96 88"
          className="relative z-10 w-[23px] h-[23px] -mt-0.5 drop-shadow-[0_2px_4px_rgba(180,83,9,0.28)] pointer-events-none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="fab-trophy-body" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#FFF3B0" />
              <stop offset="48%" stopColor="#FACC15" />
              <stop offset="100%" stopColor="#CA8A04" />
            </linearGradient>
            <linearGradient id="fab-trophy-wing" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FDE047" />
              <stop offset="100%" stopColor="#B45309" />
            </linearGradient>
          </defs>

          <path
            d="M27 22 C13 18, 9 29, 17 37 C21 41, 27 42, 31 40"
            fill="none"
            stroke="url(#fab-trophy-wing)"
            strokeWidth="5.5"
            strokeLinecap="round"
          />
          <path
            d="M69 22 C83 18, 87 29, 79 37 C75 41, 69 42, 65 40"
            fill="none"
            stroke="url(#fab-trophy-wing)"
            strokeWidth="5.5"
            strokeLinecap="round"
          />
          <path
            d="M27 16 H69 V34 C69 49, 59 57, 48 57 C37 57, 27 49, 27 34 Z"
            fill="url(#fab-trophy-body)"
            stroke="#FEF08A"
            strokeWidth="1.5"
          />
          <path
            d="M48 25 L52 33 L60 35 L52 38 L48 46 L44 38 L36 35 L44 33 Z"
            fill="#FEF9C3"
            opacity="0.95"
          />
          <rect x="43" y="56" width="10" height="12" rx="2" fill="url(#fab-trophy-body)" />
          <path
            d="M34 68 H62 L65 75 H31 Z"
            fill="url(#fab-trophy-body)"
            stroke="#FEF08A"
            strokeWidth="1.1"
          />
          <rect x="27" y="75" width="42" height="6" rx="3" fill="#B45309" />
        </svg>

        {/* Minimized prize tag */}
        <span className="relative z-10 -mt-0.5 px-1 py-[0.5px] rounded bg-gradient-to-r from-[#F59E0B] via-[#FACC15] to-[#D97706] text-[#422006] text-[8.5px] font-extrabold leading-none tracking-tight tabular-nums shadow-2xs pointer-events-none">
          {formattedPool}
        </span>
      </button>
    </div>
  );
};
