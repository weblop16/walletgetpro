import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  RefreshCw,
  Send as SendIcon,
  Trophy,
} from 'lucide-react';
import { InvitedFriend } from '../types/wallet';
import {
  LeaderboardEntryPublic,
  WeeklyLeaderboardPayout,
  WeeklyLeaderboardSummary,
} from '../services/telegramReferralService';

const MONDAY_EPOCH_MS = Date.UTC(2024, 0, 1, 0, 0, 0, 0);
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const PRIZE_ALLOCATIONS: Record<number, { sharePct: number; usd: number }> = {
  1: { sharePct: 40, usd: 400 },
  2: { sharePct: 20, usd: 200 },
  3: { sharePct: 12, usd: 120 },
  4: { sharePct: 8, usd: 80 },
  5: { sharePct: 5, usd: 50 },
  6: { sharePct: 3, usd: 30 },
  7: { sharePct: 3, usd: 30 },
  8: { sharePct: 3, usd: 30 },
  9: { sharePct: 3, usd: 30 },
  10: { sharePct: 3, usd: 30 },
};

function getFallbackWeekBounds(now = Date.now()) {
  const idx = Math.floor((now - MONDAY_EPOCH_MS) / WEEK_MS);
  const weekStartAt = MONDAY_EPOCH_MS + idx * WEEK_MS;
  const weekEndAt = weekStartAt + WEEK_MS;
  return { weekStartAt, weekEndAt };
}

function getCountdownParts(msRemaining: number) {
  const clamped = Math.max(0, Math.floor(msRemaining / 1000));
  const days = Math.floor(clamped / 86400);
  const hours = Math.floor((clamped % 86400) / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  return {
    days: String(days).padStart(2, '0'),
    hours: String(hours).padStart(2, '0'),
    mins: String(mins).padStart(2, '0'),
    secs: String(secs).padStart(2, '0'),
  };
}

function formatOrdinal(rank: number): string {
  if (rank === 1) return '1st';
  if (rank === 2) return '2nd';
  if (rank === 3) return '3rd';
  return `${rank}th`;
}

interface NormalizedRow {
  rank: number;
  displayName: string;
  handle: string;
  invitesCount: number;
  rewardUsd: number;
  rewardBtc: number;
  isCurrentUser: boolean;
  isFilled: boolean;
}

function buildRowsFromEntries(
  entries: LeaderboardEntryPublic[],
  btcPriceUsd: number
): NormalizedRow[] {
  const byRank = new Map<number, LeaderboardEntryPublic>();
  for (const e of entries) {
    byRank.set(e.rank, e);
  }
  const rows: NormalizedRow[] = [];
  for (let rank = 1; rank <= 10; rank += 1) {
    const existing = byRank.get(rank);
    const tier = PRIZE_ALLOCATIONS[rank];
    const fallbackUsd = tier?.usd ?? 30;
    const fallbackBtc = +(fallbackUsd / Math.max(1000, btcPriceUsd)).toFixed(6);
    if (existing) {
      rows.push({
        rank,
        displayName: existing.displayName,
        handle: existing.handle || existing.displayName,
        invitesCount: existing.invitesCount,
        rewardUsd: existing.estimatedRewardUsd || fallbackUsd,
        rewardBtc: existing.estimatedRewardBtc || fallbackBtc,
        isCurrentUser: existing.isCurrentUser,
        isFilled: true,
      });
    } else {
      rows.push({
        rank,
        displayName: `Rank #${rank} open`,
        handle: 'Unclaimed spot',
        invitesCount: 0,
        rewardUsd: fallbackUsd,
        rewardBtc: fallbackBtc,
        isCurrentUser: false,
        isFilled: false,
      });
    }
  }
  return rows;
}

function buildRowsFromSettlement(
  winners: WeeklyLeaderboardPayout[],
  btcPriceUsd: number
): NormalizedRow[] {
  const byRank = new Map<number, WeeklyLeaderboardPayout>();
  for (const w of winners) {
    byRank.set(w.rank, w);
  }
  const rows: NormalizedRow[] = [];
  for (let rank = 1; rank <= 10; rank += 1) {
    const existing = byRank.get(rank);
    const tier = PRIZE_ALLOCATIONS[rank];
    const fallbackUsd = tier?.usd ?? 30;
    const fallbackBtc = +(fallbackUsd / Math.max(1000, btcPriceUsd)).toFixed(6);
    if (existing) {
      rows.push({
        rank,
        displayName: existing.displayName || `Winner #${rank}`,
        handle: existing.handle || existing.displayName || `Winner #${rank}`,
        invitesCount: existing.invitesCount,
        rewardUsd: existing.rewardUsd,
        rewardBtc: existing.rewardBtc,
        isCurrentUser: false,
        isFilled: true,
      });
    } else {
      rows.push({
        rank,
        displayName: `Rank #${rank} unfilled`,
        handle: 'No qualifier',
        invitesCount: 0,
        rewardUsd: fallbackUsd,
        rewardBtc: fallbackBtc,
        isCurrentUser: false,
        isFilled: false,
      });
    }
  }
  return rows;
}

const FlipDigitTile: React.FC<{ digit: string }> = ({ digit }) => (
  <span className="relative inline-flex items-center justify-center w-[26px] h-[36px] sm:w-[40px] sm:h-[54px] rounded-[7px] sm:rounded-[10px] bg-gradient-to-b from-[#EBF0F7] via-[#F5F8FC] to-[#DCE4F0] dark:from-[#172B3F] dark:via-[#142537] dark:to-[#0E1C2B] border border-[#CBD5E1] dark:border-white/[0.1] shadow-[0_3px_8px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,0.85)] dark:shadow-[0_6px_14px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.08)] font-display font-bold text-[17px] sm:text-[26px] leading-none text-[#0F172A] dark:text-white tabular-nums select-none overflow-hidden">
    <span className="relative z-10">{digit}</span>
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-slate-400/30 dark:bg-black/45"
    />
  </span>
);

const BtcCoinBadge: React.FC<{ size?: 'sm' | 'md' }> = ({ size = 'sm' }) => {
  const cls = size === 'md' ? 'w-4 h-4 text-[9px]' : 'w-3.5 h-3.5 text-[8px]';
  return (
    <span
      aria-hidden="true"
      className={`inline-flex items-center justify-center rounded-full bg-gradient-to-br from-[#F7931A] to-[#D97706] text-white font-bold shrink-0 shadow-[0_1px_3px_rgba(247,147,26,0.45)] ${cls}`}
    >
      ₿
    </span>
  );
};

const HexRankBadge: React.FC<{
  rank: number;
  variant?: 'gold' | 'silver' | 'bronze' | 'muted';
  size?: 'sm' | 'md';
}> = ({ rank, variant = 'muted', size = 'sm' }) => {
  const palette =
    variant === 'gold'
      ? {
          fill: 'url(#hex-gold)',
          stroke: '#FDE047',
          text: '#422006',
        }
      : variant === 'silver'
        ? {
            fill: 'url(#hex-silver)',
            stroke: '#E2E8F0',
            text: '#0F172A',
          }
        : variant === 'bronze'
          ? {
              fill: 'url(#hex-bronze)',
              stroke: '#FDBA74',
              text: '#431407',
            }
          : {
              fill: '#1D2F43',
              stroke: '#334E68',
              text: '#CBD5E1',
            };

  const dims = size === 'md' ? 'w-7 h-7 sm:w-8 sm:h-8' : 'w-5 h-5';
  const fontSize = size === 'md' ? 'text-[12px] sm:text-[13px]' : 'text-[10px]';

  return (
    <span className={`relative inline-flex items-center justify-center shrink-0 ${dims}`}>
      <svg viewBox="0 0 32 32" className="w-full h-full drop-shadow-xs" aria-hidden="true">
        <defs>
          <linearGradient id="hex-gold" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#FDE047" />
            <stop offset="100%" stopColor="#CA8A04" />
          </linearGradient>
          <linearGradient id="hex-silver" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#F1F5F9" />
            <stop offset="100%" stopColor="#94A3B8" />
          </linearGradient>
          <linearGradient id="hex-bronze" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#FDBA74" />
            <stop offset="100%" stopColor="#C2410C" />
          </linearGradient>
        </defs>
        <polygon
          points="16,2 28,9 28,23 16,30 4,23 4,9"
          fill={palette.fill}
          stroke={palette.stroke}
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      </svg>
      <span
        className={`absolute inset-0 flex items-center justify-center font-bold tabular-nums leading-none ${fontSize}`}
        style={{ color: palette.text }}
      >
        {rank}
      </span>
    </span>
  );
};

const PodiumTrophy: React.FC<{ tier: 1 | 2 | 3 }> = ({ tier }) => {
  const uid = `trophy-tier-${tier}`;
  const stops =
    tier === 1
      ? {
          a: '#FFF3B0',
          b: '#FACC15',
          c: '#CA8A04',
          wing: '#FDE047',
          gem: '#FEF9C3',
          glow: 'rgba(250, 204, 21, 0.36)',
        }
      : tier === 2
        ? {
            a: '#F8FAFC',
            b: '#CBD5E1',
            c: '#64748B',
            wing: '#E2E8F0',
            gem: '#FFFFFF',
            glow: 'rgba(148, 163, 184, 0.32)',
          }
        : {
            a: '#FED7AA',
            b: '#FB923C',
            c: '#9A3412',
            wing: '#FDBA74',
            gem: '#FFEDD5',
            glow: 'rgba(249, 115, 22, 0.30)',
          };

  return (
    <div className="relative flex items-center justify-center my-1 sm:my-2">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute w-14 h-14 sm:w-24 sm:h-24 rounded-full blur-xl opacity-80"
        style={{ background: stops.glow }}
      />
      <svg
        viewBox="0 0 96 88"
        className={`relative z-10 drop-shadow-[0_6px_12px_rgba(0,0,0,0.35)] ${
          tier === 1 ? 'w-12 h-12 sm:w-[76px] sm:h-[70px]' : 'w-10 h-10 sm:w-[64px] sm:h-[60px]'
        }`}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={`${uid}-body`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={stops.a} />
            <stop offset="48%" stopColor={stops.b} />
            <stop offset="100%" stopColor={stops.c} />
          </linearGradient>
          <linearGradient id={`${uid}-wing`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={stops.wing} />
            <stop offset="100%" stopColor={stops.c} />
          </linearGradient>
        </defs>

        {/* Wing handles */}
        <path
          d="M27 22 C13 18, 9 29, 17 37 C21 41, 27 42, 31 40"
          fill="none"
          stroke={`url(#${uid}-wing)`}
          strokeWidth="5"
          strokeLinecap="round"
        />
        <path
          d="M69 22 C83 18, 87 29, 79 37 C75 41, 69 42, 65 40"
          fill="none"
          stroke={`url(#${uid}-wing)`}
          strokeWidth="5"
          strokeLinecap="round"
        />

        {/* Subtle side laurels */}
        <path
          d="M15 24 L25 26 M14 31 L24 31"
          stroke={stops.a}
          strokeWidth="1.6"
          strokeLinecap="round"
          opacity="0.7"
        />
        <path
          d="M81 24 L71 26 M82 31 L72 31"
          stroke={stops.a}
          strokeWidth="1.6"
          strokeLinecap="round"
          opacity="0.7"
        />

        {/* Cup */}
        <path
          d="M27 16 H69 V34 C69 49, 59 57, 48 57 C37 57, 27 49, 27 34 Z"
          fill={`url(#${uid}-body)`}
          stroke={stops.a}
          strokeWidth="1.4"
        />

        {/* Center diamond star */}
        <path
          d="M48 25 L52 33 L60 35 L52 38 L48 46 L44 38 L36 35 L44 33 Z"
          fill={stops.gem}
          opacity="0.92"
        />

        {/* Stem & Base */}
        <rect x="43" y="56" width="10" height="12" rx="2" fill={`url(#${uid}-body)`} />
        <path
          d="M34 68 H62 L65 75 H31 Z"
          fill={`url(#${uid}-body)`}
          stroke={stops.a}
          strokeWidth="1.1"
        />
        <rect x="27" y="75" width="42" height="6" rx="3" fill={stops.c} />
      </svg>
    </div>
  );
};

interface LeaderboardScreenProps {
  invitedFriends: InvitedFriend[];
  leaderboard: WeeklyLeaderboardSummary | null;
  liveBtcPriceUsd: number;
  showBackButton?: boolean;
  onBack: () => void;
  onOpenEarn: () => void;
  onRefreshLeaderboard?: () => Promise<void>;
}

export const LeaderboardScreen: React.FC<LeaderboardScreenProps> = ({
  invitedFriends,
  leaderboard,
  liveBtcPriceUsd,
  showBackButton = true,
  onBack,
  onOpenEarn,
  onRefreshLeaderboard,
}) => {
  const [activeSegment, setActiveSegment] = useState<'current' | 'previous'>('current');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const rolloverTriggeredRef = useRef<number>(0);

  const fallbackBounds = getFallbackWeekBounds(nowTick);
  const weekStartAt = leaderboard?.weekStartAt || fallbackBounds.weekStartAt;
  const weekEndAt = leaderboard?.weekEndAt || fallbackBounds.weekEndAt;

  useEffect(() => {
    const timer = window.setInterval(() => {
      const t = Date.now();
      setNowTick(t);
      if (t >= weekEndAt && rolloverTriggeredRef.current !== weekEndAt) {
        rolloverTriggeredRef.current = weekEndAt;
        void onRefreshLeaderboard?.();
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [weekEndAt, onRefreshLeaderboard]);

  const effectiveBtcPrice =
    leaderboard?.btcPriceUsd && leaderboard.btcPriceUsd > 1000
      ? leaderboard.btcPriceUsd
      : liveBtcPriceUsd > 1000
        ? liveBtcPriceUsd
        : 68000;
  const poolUsd = leaderboard?.poolUsd || 1000;
  const poolBtcEstimate =
    leaderboard?.poolBtcEstimate && leaderboard.poolBtcEstimate > 0
      ? leaderboard.poolBtcEstimate
      : +(poolUsd / effectiveBtcPrice).toFixed(5);

  const countdown = getCountdownParts(weekEndAt - nowTick);

  const localWeeklyInvites = invitedFriends.filter(
    (f) => f.joinedAt >= weekStartAt && f.joinedAt < weekEndAt
  ).length;
  const myWeeklyInvites =
    leaderboard && leaderboard.myWeeklyInvites > 0
      ? leaderboard.myWeeklyInvites
      : localWeeklyInvites;
  const myRank = leaderboard?.myRank ?? null;
  const myEstimatedUsd = leaderboard?.myEstimatedRewardUsd ?? 0;
  const myEstimatedBtc = leaderboard?.myEstimatedRewardBtc ?? 0;

  const activeRows =
    activeSegment === 'current'
      ? buildRowsFromEntries(leaderboard?.entries || [], effectiveBtcPrice)
      : leaderboard?.lastSettlement
        ? buildRowsFromSettlement(
            leaderboard.lastSettlement.winners,
            leaderboard.lastSettlement.btcPriceUsd || effectiveBtcPrice
          )
        : [];

  const podiumRows =
    activeRows.length >= 3 ? [activeRows[1], activeRows[0], activeRows[2]] : [];
  const tableRows = activeRows.slice(3, 10);

  const handleRefresh = async () => {
    if (!onRefreshLeaderboard || isRefreshing) return;
    setIsRefreshing(true);
    try {
      await onRefreshLeaderboard();
    } finally {
      setIsRefreshing(false);
    }
  };

  return (
    <div className="space-y-4 pb-24 lg:pb-8">
      {/* Main Leaderboard Stage Card */}
      <section className="relative overflow-hidden rounded-[24px] bg-white dark:bg-[#0B1724] border border-black/[0.06] dark:border-[#1B3044] shadow-[0_14px_34px_-16px_rgba(15,23,42,0.16)] dark:shadow-[0_24px_56px_-18px_rgba(0,0,0,0.75)] px-3.5 py-4 sm:px-7 sm:py-6 text-[#0F172A] dark:text-white">
        {/* Subtle Top Ambient Radial Glow */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-28 left-1/2 -translate-x-1/2 w-[520px] h-[280px] rounded-full bg-[#2393F8]/[0.08] dark:bg-[#1E4976]/25 blur-3xl"
        />

        {/* Top Bar: Back / Segment Switcher / Refresh */}
        <div className="relative flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            {showBackButton ? (
              <button
                type="button"
                onClick={onBack}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-full bg-black/[0.05] hover:bg-black/[0.09] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] text-[#0F172A] dark:text-slate-100 text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back</span>
              </button>
            ) : (
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-100 dark:bg-[#132436] border border-black/[0.05] dark:border-white/[0.08]">
                <Trophy className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
                <span className="text-xs font-semibold text-[#0F172A] dark:text-slate-100 tabular-nums">
                  ${poolUsd.toLocaleString('en-US')} in BTC · ~{poolBtcEstimate.toFixed(4)} BTC
                </span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 ml-auto">
            <div className="inline-flex items-center bg-[#F1F5F9] dark:bg-[#102031] p-1 rounded-xl border border-black/[0.05] dark:border-white/[0.08]">
              <button
                type="button"
                onClick={() => setActiveSegment('current')}
                className={`px-2.5 sm:px-3 h-7 rounded-lg text-[11.5px] sm:text-[12px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  activeSegment === 'current'
                    ? 'bg-white dark:bg-[#1A3148] text-[#0F172A] dark:text-white shadow-2xs'
                    : 'text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-slate-200'
                }`}
              >
                This week
              </button>
              <button
                type="button"
                onClick={() => setActiveSegment('previous')}
                className={`px-2.5 sm:px-3 h-7 rounded-lg text-[11.5px] sm:text-[12px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  activeSegment === 'previous'
                    ? 'bg-white dark:bg-[#1A3148] text-[#0F172A] dark:text-white shadow-2xs'
                    : 'text-[#64748B] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-slate-200'
                }`}
              >
                Last week
              </button>
            </div>

            {onRefreshLeaderboard && (
              <button
                type="button"
                onClick={() => void handleRefresh()}
                disabled={isRefreshing}
                aria-label="Refresh leaderboard"
                className="w-9 h-9 rounded-xl bg-[#F1F5F9] hover:bg-[#E2E8F0] dark:bg-[#102031] dark:hover:bg-[#183047] border border-black/[0.05] dark:border-white/[0.08] flex items-center justify-center text-[#334155] dark:text-slate-200 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
              </button>
            )}
          </div>
        </div>

        {/* Centered Time Remaining + Split-Flap Countdown */}
        <div className="relative mt-5 sm:mt-6 flex flex-col items-center text-center">
          <div className="inline-flex items-center gap-2 text-[15px] sm:text-[18px] font-semibold text-[#0F172A] dark:text-white">
            <Clock className="w-4 h-4 sm:w-5 sm:h-5 text-[#2393F8] dark:text-[#60B4FF]" />
            <span>
              {activeSegment === 'current'
                ? 'Time remaining'
                : leaderboard?.lastSettlement
                  ? `Week ${leaderboard.lastSettlement.weekId} settled`
                  : 'Previous week'}
            </span>
          </div>

          {activeSegment === 'current' ? (
            <>
              <div
                aria-label={`Resets in ${countdown.days} days ${countdown.hours} hours ${countdown.mins} minutes ${countdown.secs} seconds`}
                className="mt-3 flex items-center justify-center gap-1 sm:gap-2 flex-nowrap"
              >
                {/* Days */}
                <div className="flex items-center gap-1">
                  <FlipDigitTile digit={countdown.days[0]} />
                  <FlipDigitTile digit={countdown.days[1]} />
                </div>
                <span className="text-[11px] sm:text-[13px] font-semibold text-[#64748B] dark:text-slate-400 pr-0.5 sm:pr-1">
                  d
                </span>

                {/* Hours */}
                <div className="flex items-center gap-1">
                  <FlipDigitTile digit={countdown.hours[0]} />
                  <FlipDigitTile digit={countdown.hours[1]} />
                </div>
                <span className="text-[11px] sm:text-[13px] font-semibold text-[#64748B] dark:text-slate-400">
                  h<span className="ml-0.5 opacity-60">:</span>
                </span>

                {/* Minutes */}
                <div className="flex items-center gap-1">
                  <FlipDigitTile digit={countdown.mins[0]} />
                  <FlipDigitTile digit={countdown.mins[1]} />
                </div>
                <span className="text-[11px] sm:text-[13px] font-semibold text-[#64748B] dark:text-slate-400">
                  m<span className="ml-0.5 opacity-60">:</span>
                </span>

                {/* Seconds */}
                <div className="flex items-center gap-1">
                  <FlipDigitTile digit={countdown.secs[0]} />
                  <FlipDigitTile digit={countdown.secs[1]} />
                </div>
                <span className="text-[11px] sm:text-[13px] font-semibold text-[#64748B] dark:text-slate-400">
                  s
                </span>
              </div>

              <div className="mt-2.5 flex items-center justify-center gap-2 flex-wrap text-[11.5px] sm:text-[12.5px] text-[#64748B] dark:text-slate-400 tabular-nums">
                <span className="font-semibold text-[#0F172A] dark:text-slate-200">
                  ${poolUsd.toLocaleString('en-US')} USD in BTC (~{poolBtcEstimate.toFixed(4)} BTC)
                </span>
                <span aria-hidden="true">·</span>
                <span>Auto-distributed Monday 00:00 UTC</span>
                <span aria-hidden="true">·</span>
                <span>
                  {leaderboard?.qualifiedParticipants ?? 0} qualified
                </span>
              </div>
            </>
          ) : leaderboard?.lastSettlement ? (
            <div className="mt-2.5 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-xs font-semibold tabular-nums">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>
                Distributed {leaderboard.lastSettlement.totalDistributedBtc.toFixed(5)} BTC ($
                {leaderboard.lastSettlement.totalDistributedUsd.toFixed(2)}) automatically
              </span>
            </div>
          ) : (
            <div className="mt-3 py-6 px-4 text-center max-w-sm">
              <p className="text-[13.5px] font-semibold text-[#0F172A] dark:text-slate-100">
                No settled week yet
              </p>
              <p className="text-[12.5px] text-[#64748B] dark:text-slate-400 mt-1">
                The first $1,000 BTC distribution runs automatically every Monday at 00:00 UTC.
              </p>
            </div>
          )}
        </div>

        {/* Top 3 Podium Cards: #2 Left · #1 Center Elevated · #3 Right */}
        {podiumRows.length === 3 && (
          <div className="relative mt-7 sm:mt-10 grid grid-cols-3 gap-2 sm:gap-4 items-end max-w-[740px] mx-auto pt-3">
            {podiumRows.map((row) => {
              const tier = row.rank as 1 | 2 | 3;
              const isGold = tier === 1;
              const isSilver = tier === 2;

              const cardTheme = isGold
                ? 'bg-gradient-to-b from-[#FFFBEB] via-[#FEF3C7]/65 to-white dark:from-[#162724] dark:via-[#111E24] dark:to-[#0C1621] border-amber-300/80 dark:border-amber-400/30 shadow-[0_12px_30px_-14px_rgba(245,158,11,0.35)] dark:shadow-[0_16px_38px_-14px_rgba(0,0,0,0.75)]'
                : isSilver
                  ? 'bg-gradient-to-b from-[#F8FAFC] via-[#EFF4F9] to-white dark:from-[#17283D] dark:via-[#122031] dark:to-[#0D1824] border-slate-300/85 dark:border-slate-400/25 shadow-[0_10px_24px_-14px_rgba(100,116,139,0.28)] dark:shadow-[0_14px_32px_-14px_rgba(0,0,0,0.7)]'
                  : 'bg-gradient-to-b from-[#FFF7ED] via-[#FFEDD5]/65 to-white dark:from-[#261B15] dark:via-[#1A1516] dark:to-[#0E1620] border-orange-300/80 dark:border-orange-400/25 shadow-[0_10px_24px_-14px_rgba(234,88,12,0.25)] dark:shadow-[0_14px_32px_-14px_rgba(0,0,0,0.7)]';

              const patternDotColor = isGold
                ? 'rgba(250,204,21,0.12)'
                : isSilver
                  ? 'rgba(148,163,184,0.12)'
                  : 'rgba(251,146,60,0.11)';

              const hasRealHandle = Boolean(
                row.handle && row.handle.startsWith('@') && !/^@id\d+$/.test(row.handle)
              );
              const handleDisplay = row.isFilled
                ? hasRealHandle
                  ? row.handle
                  : row.displayName
                : `Rank #${row.rank}`;

              return (
                <div
                  key={`podium-${row.rank}`}
                  className={`relative rounded-[14px] sm:rounded-[18px] border p-2 sm:p-4 pt-5 sm:pt-7 flex flex-col items-center justify-between text-center transition-transform ${cardTheme} ${
                    isGold
                      ? 'min-h-[178px] sm:min-h-[252px] -translate-y-2.5 sm:-translate-y-5 z-10'
                      : 'min-h-[156px] sm:min-h-[222px]'
                  } ${
                    row.isCurrentUser ? 'ring-2 ring-[#2393F8]' : ''
                  }`}
                  style={{
                    backgroundImage: `radial-gradient(${patternDotColor} 1px, transparent 1px)`,
                    backgroundSize: '14px 14px',
                  }}
                >
                  {/* Top-Center Overlapping Hexagon Rank Badge */}
                  <div className="absolute -top-3 sm:-top-4 left-1/2 -translate-x-1/2">
                    <HexRankBadge
                      rank={row.rank}
                      variant={isGold ? 'gold' : isSilver ? 'silver' : 'bronze'}
                      size="md"
                    />
                  </div>

                  {/* Trophy */}
                  <PodiumTrophy tier={tier} />

                  {/* User Handle & Prize */}
                  <div className="w-full min-w-0 space-y-1">
                    <div
                      className={`text-[11px] sm:text-[13px] font-semibold truncate ${
                        row.isFilled
                          ? 'text-[#0F172A] dark:text-slate-100'
                          : 'text-[#64748B] dark:text-slate-400'
                      }`}
                    >
                      {handleDisplay}
                      {row.isCurrentUser && (
                        <span className="ml-1 text-[#2393F8] dark:text-[#60B4FF]">· You</span>
                      )}
                    </div>

                    <div className="inline-flex items-center justify-center gap-1 text-[11.5px] sm:text-[14.5px] font-bold text-[#0F172A] dark:text-white tabular-nums">
                      <BtcCoinBadge size="sm" />
                      <span className="truncate">
                        ${row.rewardUsd.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                      </span>
                    </div>
                    <div className="text-[9.5px] sm:text-[11px] font-medium text-[#64748B] dark:text-slate-400 tabular-nums truncate">
                      {row.rewardBtc.toFixed(4)} BTC
                    </div>
                  </div>

                  {/* Bottom Stat Bar (matches screenshot bottom bar) */}
                  <div className="mt-2 sm:mt-3 w-full rounded-lg sm:rounded-xl bg-black/[0.05] dark:bg-black/35 border border-black/[0.05] dark:border-white/[0.07] px-1.5 py-1 sm:px-2.5 sm:py-1.5 flex items-center justify-between gap-1 text-[9.5px] sm:text-[10.5px] tabular-nums">
                    <span className="font-semibold tracking-normal text-[#64748B] dark:text-slate-400 whitespace-nowrap">
                      Invites
                    </span>
                    <span className="font-bold text-[#0F172A] dark:text-slate-100 shrink-0 whitespace-nowrap">
                      {row.isFilled ? row.invitesCount : 'Open'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Ranks 4th - 10th Table */}
        {tableRows.length > 0 && (
          <div className="relative mt-6 sm:mt-8 max-w-[740px] mx-auto">
            {/* Table Column Header */}
            <div className="grid grid-cols-[1fr_auto] items-center px-3 sm:px-4 pb-2 text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
              <div className="flex items-center gap-2.5 sm:gap-5">
                <span className="w-[56px] sm:w-16">Rank</span>
                <span>User</span>
              </div>
              <div className="text-right">Reward / Invites</div>
            </div>

            <div className="space-y-1">
              {tableRows.map((row, index) => {
                const isZebra = index % 2 === 1;
                const hasRealRowHandle = Boolean(
                  row.handle && row.handle.startsWith('@') && !/^@id\d+$/.test(row.handle)
                );
                return (
                  <div
                    key={`rank-row-${row.rank}`}
                    className={`grid grid-cols-[1fr_auto] items-center gap-2 px-3 sm:px-4 py-2.5 sm:py-3 rounded-xl transition-colors ${
                      row.isCurrentUser
                        ? 'bg-[#EBF5FF] dark:bg-[#16314D] ring-1 ring-[#2393F8]/45'
                        : isZebra
                          ? 'bg-[#F4F7FB] dark:bg-[#112131]'
                          : 'bg-transparent'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 sm:gap-5 min-w-0">
                      <div className="flex items-center gap-1.5 sm:gap-2 w-[56px] sm:w-16 shrink-0">
                        <HexRankBadge rank={row.rank} variant="muted" size="sm" />
                        <span className="text-[12px] sm:text-[13px] font-semibold text-[#64748B] dark:text-slate-400 tabular-nums whitespace-nowrap">
                          {formatOrdinal(row.rank)}
                        </span>
                      </div>

                      <div className="min-w-0 flex items-center gap-1.5">
                        <span
                          className={`text-[13px] sm:text-[14.5px] font-semibold truncate ${
                            row.isFilled
                              ? 'text-[#0F172A] dark:text-white'
                              : 'text-[#64748B] dark:text-slate-400'
                          }`}
                        >
                          {row.isFilled ? row.displayName : `Open #${row.rank}`}
                        </span>
                        {row.isFilled &&
                          hasRealRowHandle &&
                          row.handle !== row.displayName && (
                            <span className="hidden sm:inline text-[12px] text-[#64748B] dark:text-slate-400 truncate">
                              {row.handle}
                            </span>
                          )}
                        {row.isCurrentUser && (
                          <span className="text-[11px] font-semibold text-[#2393F8] dark:text-[#60B4FF] shrink-0">
                            You
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 sm:gap-3 shrink-0 tabular-nums">
                      {row.isFilled && (
                        <span className="hidden sm:inline text-[12px] text-[#64748B] dark:text-slate-400">
                          {row.invitesCount} invite{row.invitesCount === 1 ? '' : 's'}
                        </span>
                      )}
                      <div className="flex items-center gap-1.5 text-right">
                        <BtcCoinBadge size="sm" />
                        <div>
                          <div className="text-[12.5px] sm:text-[14px] font-bold text-[#0F172A] dark:text-white leading-tight">
                            ${row.rewardUsd.toFixed(0)} · {row.rewardBtc.toFixed(4)} BTC
                          </div>
                          {row.isFilled && (
                            <div className="sm:hidden text-[10.5px] text-[#64748B] dark:text-slate-400 leading-tight">
                              {row.invitesCount} invite{row.invitesCount === 1 ? '' : 's'}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* Your Standing & Invite Action Strip */}
      <section className="rounded-[20px] bg-white dark:bg-[#0F1D2B] border border-black/[0.05] dark:border-[#1B3044] p-4 shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[14px] font-semibold text-[#111827] dark:text-white tabular-nums">
            {myRank
              ? `Your rank: #${myRank} · ${myWeeklyInvites} invite${myWeeklyInvites === 1 ? '' : 's'}`
              : myWeeklyInvites > 0
                ? `${myWeeklyInvites} weekly invite${myWeeklyInvites === 1 ? '' : 's'}`
                : 'Unranked this week'}
          </div>
          <div className="text-[12px] sm:text-[12.5px] text-[#6B7280] dark:text-slate-400 mt-0.5 tabular-nums">
            {myRank && myEstimatedUsd > 0
              ? `Projected BTC payout: +${myEstimatedBtc.toFixed(5)} BTC (~$${myEstimatedUsd.toFixed(2)})`
              : 'Top 10 referrers share $1,000 in BTC every Monday at 00:00 UTC'}
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenEarn}
          className="min-h-[42px] px-4 rounded-xl bg-[#2393F8] hover:bg-[#1B84E3] text-white text-xs sm:text-[13px] font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors whitespace-nowrap"
        >
          <SendIcon className="w-3.5 h-3.5" />
          <span>Invite</span>
        </button>
      </section>

      {/* User's Credited Weekly BTC Payouts History (when available) */}
      {leaderboard && leaderboard.myWeeklyRewards.length > 0 && (
        <section className="rounded-[20px] bg-white dark:bg-[#0F1D2B] border border-black/[0.05] dark:border-[#1B3044] p-4 shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none space-y-2.5">
          <div className="text-[13.5px] font-semibold text-[#111827] dark:text-white">
            Your credited weekly BTC payouts
          </div>
          <div className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
            {leaderboard.myWeeklyRewards.slice(0, 6).map((r) => (
              <div
                key={`my-${r.weekId}-${r.rank}`}
                className="py-2 first:pt-0 last:pb-0 flex items-center justify-between text-[12.5px] tabular-nums"
              >
                <span className="text-[#6B7280] dark:text-slate-400">
                  Week {r.weekId} · Rank #{r.rank}
                </span>
                <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                  +{r.rewardBtc.toFixed(6)} BTC (${r.rewardUsd.toFixed(2)})
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
