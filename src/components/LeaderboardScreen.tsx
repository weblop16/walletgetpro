import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Clock,
  RefreshCw,
  Send as SendIcon,
  Trophy,
  Users,
} from 'lucide-react';
import { InvitedFriend } from '../types/wallet';
import { WeeklyLeaderboardSummary } from '../services/telegramReferralService';
import { PlatinumWavePattern, SilverWavePattern } from './SilverWavePattern';

const MONDAY_EPOCH_MS = Date.UTC(2024, 0, 1, 0, 0, 0, 0);
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const PRIZE_TIER_SPLITS = [
  { rank: '#1', share: '40%', usd: '$400' },
  { rank: '#2', share: '20%', usd: '$200' },
  { rank: '#3', share: '12%', usd: '$120' },
  { rank: '#4', share: '8%', usd: '$80' },
  { rank: '#5', share: '5%', usd: '$50' },
  { rank: '#6–10', share: '3% ea', usd: '$30 ea' },
];

function getFallbackWeekBounds(now = Date.now()) {
  const idx = Math.floor((now - MONDAY_EPOCH_MS) / WEEK_MS);
  const weekStartAt = MONDAY_EPOCH_MS + idx * WEEK_MS;
  const weekEndAt = weekStartAt + WEEK_MS;
  return { weekStartAt, weekEndAt };
}

function formatResetCountdown(msRemaining: number): string {
  const clamped = Math.max(0, Math.floor(msRemaining / 1000));
  const days = Math.floor(clamped / 86400);
  const hours = Math.floor((clamped % 86400) / 3600);
  const mins = Math.floor((clamped % 3600) / 60);
  const secs = clamped % 60;
  if (days > 0) {
    return `${days}d ${hours}h ${mins}m ${String(secs).padStart(2, '0')}s`;
  }
  return `${String(hours).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
}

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
      : +(poolUsd / effectiveBtcPrice).toFixed(6);

  const elapsedWeekPct = Math.min(
    100,
    Math.max(2, ((nowTick - weekStartAt) / Math.max(1, weekEndAt - weekStartAt)) * 100)
  );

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
      {/* Top Action Row */}
      <div className="flex items-center justify-between gap-2">
        {showBackButton ? (
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-full bg-black/[0.06] hover:bg-black/[0.1] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] text-[#111827] dark:text-slate-100 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
        ) : (
          <h2 className="text-[18px] font-semibold text-[#111827] dark:text-slate-100">
            Leaderboard
          </h2>
        )}

        {onRefreshLeaderboard && (
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={isRefreshing}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-full bg-white hover:bg-slate-50 dark:bg-[#151B26] dark:hover:bg-[#1C2434] border border-black/[0.06] dark:border-white/[0.08] text-[#111827] dark:text-slate-100 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>{isRefreshing ? 'Updating...' : 'Refresh'}</span>
          </button>
        )}
      </div>

      {/* Weekly BTC Pool Hero Card */}
      <section className="relative overflow-hidden rounded-[22px] bg-gradient-to-br from-[#D0D4DC] via-[#E5E7EC] to-[#C8CCD4] dark:from-[#2F323A] dark:via-[#252A36] dark:to-[#171920] p-5 text-[#181C24] dark:text-white border border-[#9DA4B2]/55 dark:border-white/[0.16] ring-1 ring-inset ring-white/75 dark:ring-white/[0.08] shadow-[0_14px_32px_-12px_rgba(17,24,39,0.20)] dark:shadow-[0_18px_40px_-14px_rgba(0,0,0,0.65)]">
        <SilverWavePattern />
        <PlatinumWavePattern />

        <div className="relative flex items-center justify-between gap-2">
          <span className="text-[14px] text-[#4B5563] dark:text-slate-300/85 font-medium">
            Weekly referral leaderboard
          </span>
          <Trophy className="w-5 h-5 text-[#4B5563] dark:text-amber-300/90 shrink-0" />
        </div>

        <div className="relative mt-2 flex items-baseline gap-2.5 flex-wrap">
          <span className="font-display text-[32px] font-bold tracking-tight leading-none tabular-nums text-[#181C24] dark:text-white">
            ${poolUsd.toLocaleString('en-US')} in BTC
          </span>
          <span className="text-[14px] font-semibold text-[#374151] dark:text-slate-300 tabular-nums">
            ~{poolBtcEstimate.toFixed(4)} BTC
          </span>
        </div>

        <div className="relative mt-1.5 text-[13.5px] text-[#374151] dark:text-slate-300/90">
          Auto-distributed every Monday at 00:00 UTC
        </div>

        <div className="relative mt-4 h-1.5 w-full rounded-full bg-black/10 dark:bg-white/15 overflow-hidden">
          <div
            className="h-full rounded-full bg-[#181C24] dark:bg-white transition-all duration-500"
            style={{ width: `${elapsedWeekPct}%` }}
          />
        </div>

        <div className="relative mt-2.5 flex items-center justify-between gap-2 text-[12.5px] text-[#4B5563] dark:text-slate-300/85 tabular-nums">
          <span className="inline-flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 shrink-0" />
            <span>Resets in {formatResetCountdown(weekEndAt - nowTick)}</span>
          </span>
          <span>
            {leaderboard?.qualifiedParticipants ?? 0} participant
            {(leaderboard?.qualifiedParticipants ?? 0) === 1 ? '' : 's'}
          </span>
        </div>
      </section>

      {/* Personal Standing Summary Card */}
      <section className="bg-white dark:bg-[#151B26] rounded-[20px] p-4 shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07] flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[14px] font-semibold text-[#111827] dark:text-slate-100 tabular-nums">
            {myRank
              ? `Your standing: #${myRank} · ${myWeeklyInvites} invite${myWeeklyInvites === 1 ? '' : 's'}`
              : myWeeklyInvites > 0
                ? `${myWeeklyInvites} invite${myWeeklyInvites === 1 ? '' : 's'} this week`
                : 'Not ranked this week yet'}
          </div>
          <div className="text-[12.5px] text-[#6B7280] dark:text-slate-400 mt-0.5 tabular-nums">
            {myRank && myEstimatedUsd > 0
              ? `Projected BTC payout: +${myEstimatedBtc.toFixed(5)} BTC (~$${myEstimatedUsd.toFixed(2)})`
              : 'Share your invite link on Earn to climb the Top 10'}
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenEarn}
          className="min-h-[40px] px-3.5 rounded-xl bg-[#2393F8] hover:bg-[#1B84E3] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors whitespace-nowrap"
        >
          <SendIcon className="w-3.5 h-3.5" />
          <span>Invite</span>
        </button>
      </section>

      {/* Rankings Container with Segmented Filter */}
      <section className="bg-white dark:bg-[#151B26] rounded-[20px] p-4 shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07] space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[15px] font-semibold text-[#111827] dark:text-slate-100">
            {activeSegment === 'current' ? 'Top 10 this week' : 'Last week winners'}
          </h3>

          <div className="inline-flex items-center bg-[#F4F6F9] dark:bg-[#0D121B] p-1 rounded-xl border border-black/[0.04] dark:border-white/[0.07]">
            <button
              type="button"
              onClick={() => setActiveSegment('current')}
              className={`px-3 h-7 rounded-lg text-[12px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
                activeSegment === 'current'
                  ? 'bg-white dark:bg-[#1C2434] text-[#111827] dark:text-slate-100 shadow-2xs'
                  : 'text-[#6B7280] dark:text-slate-400 hover:text-[#111827] dark:hover:text-slate-200'
              }`}
            >
              This week
            </button>
            <button
              type="button"
              onClick={() => setActiveSegment('previous')}
              className={`px-3 h-7 rounded-lg text-[12px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
                activeSegment === 'previous'
                  ? 'bg-white dark:bg-[#1C2434] text-[#111827] dark:text-slate-100 shadow-2xs'
                  : 'text-[#6B7280] dark:text-slate-400 hover:text-[#111827] dark:hover:text-slate-200'
              }`}
            >
              Last week
            </button>
          </div>
        </div>

        {activeSegment === 'current' ? (
          leaderboard && leaderboard.entries.length > 0 ? (
            <div className="divide-y divide-black/[0.05] dark:divide-white/[0.06] border-t border-black/[0.05] dark:border-white/[0.06]">
              {leaderboard.entries.map((entry) => (
                <div
                  key={`${entry.rank}-${entry.handle}-${entry.displayName}`}
                  className={`py-3 px-2 -mx-2 rounded-xl flex items-center justify-between gap-2.5 ${
                    entry.isCurrentUser ? 'bg-[#EBF5FF]/70 dark:bg-[#2393F8]/15' : ''
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`w-7 h-7 rounded-full text-[12px] font-bold flex items-center justify-center shrink-0 tabular-nums ${
                        entry.rank === 1
                          ? 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300'
                          : entry.rank === 2
                            ? 'bg-slate-200 text-slate-700 dark:bg-slate-400/20 dark:text-slate-200'
                            : entry.rank === 3
                              ? 'bg-orange-100 text-orange-700 dark:bg-orange-500/20 dark:text-orange-300'
                              : 'bg-[#F4F6F9] text-[#6B7280] dark:bg-white/[0.07] dark:text-slate-400'
                      }`}
                    >
                      {entry.rank}
                    </span>

                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[14px] font-semibold text-[#111827] dark:text-slate-100 truncate">
                          {entry.displayName}
                        </span>
                        {entry.isCurrentUser && (
                          <span className="text-[11px] font-semibold text-[#2393F8] dark:text-[#60B4FF] shrink-0">
                            You
                          </span>
                        )}
                      </div>
                      <div className="text-[12px] text-[#6B7280] dark:text-slate-400 truncate tabular-nums">
                        {entry.handle} · {entry.invitesCount} invite{entry.invitesCount === 1 ? '' : 's'}
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0 tabular-nums">
                    <div className="text-[13.5px] font-semibold text-[#16A34A] dark:text-emerald-400">
                      {entry.estimatedRewardBtc.toFixed(5)} BTC
                    </div>
                    <div className="text-[11.5px] text-[#6B7280] dark:text-slate-400">
                      ${entry.estimatedRewardUsd.toFixed(2)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-7 px-3 text-center space-y-2 border-t border-black/[0.05] dark:border-white/[0.06]">
              <Users className="w-7 h-7 mx-auto text-[#9CA3AF] dark:text-slate-500" />
              <div className="text-[14px] font-semibold text-[#111827] dark:text-slate-100">
                Fresh week — #1 rank is open
              </div>
              <div className="text-[12.5px] text-[#6B7280] dark:text-slate-400 max-w-xs mx-auto">
                Refer friends this week to lead the $1,000 BTC reward pool.
              </div>
            </div>
          )
        ) : (
          <div className="space-y-3 border-t border-black/[0.05] dark:border-white/[0.06] pt-3">
            {leaderboard?.lastSettlement ? (
              <>
                <div className="rounded-xl bg-emerald-50/75 dark:bg-emerald-500/10 border border-emerald-200/70 dark:border-emerald-500/20 px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-emerald-900 dark:text-emerald-200 tabular-nums">
                      Week {leaderboard.lastSettlement.weekId} distributed
                    </div>
                    <div className="text-[11.5px] text-emerald-700 dark:text-emerald-300/90">
                      Automatically sent in BTC at Monday reset
                    </div>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <div className="text-[13.5px] font-bold text-emerald-700 dark:text-emerald-300">
                      {leaderboard.lastSettlement.totalDistributedBtc.toFixed(5)} BTC
                    </div>
                    <div className="text-[11.5px] text-emerald-700/80 dark:text-emerald-300/80">
                      ${leaderboard.lastSettlement.totalDistributedUsd.toFixed(2)}
                    </div>
                  </div>
                </div>

                <div className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
                  {leaderboard.lastSettlement.winners.map((w) => (
                    <div
                      key={`${w.weekId}-${w.rank}`}
                      className="py-2.5 flex items-center justify-between gap-2.5"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="w-7 h-7 rounded-full bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[12px] font-bold flex items-center justify-center shrink-0 tabular-nums">
                          {w.rank}
                        </span>
                        <div className="min-w-0">
                          <div className="text-[14px] font-semibold text-[#111827] dark:text-slate-100 truncate">
                            {w.displayName || 'Winner'}
                          </div>
                          <div className="text-[12px] text-[#6B7280] dark:text-slate-400 truncate tabular-nums">
                            {w.handle || ''} · {w.invitesCount} invite{w.invitesCount === 1 ? '' : 's'}
                          </div>
                        </div>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <div className="text-[13.5px] font-semibold text-emerald-600 dark:text-emerald-400">
                          +{w.rewardBtc.toFixed(5)} BTC
                        </div>
                        <div className="text-[11.5px] text-[#6B7280] dark:text-slate-400">
                          ${w.rewardUsd.toFixed(2)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="py-7 px-3 text-center space-y-1.5">
                <div className="text-[14px] font-semibold text-[#111827] dark:text-slate-100">
                  No settled week yet
                </div>
                <div className="text-[12.5px] text-[#6B7280] dark:text-slate-400 max-w-xs mx-auto">
                  The first $1,000 BTC distribution runs automatically every Monday at 00:00 UTC.
                </div>
              </div>
            )}

            {leaderboard && leaderboard.myWeeklyRewards.length > 0 && (
              <div className="rounded-xl bg-[#F8FAFC] dark:bg-[#0D121B] border border-black/[0.05] dark:border-white/[0.07] p-3.5 space-y-2">
                <div className="text-[12.5px] font-semibold text-[#111827] dark:text-slate-200">
                  Your credited weekly BTC payouts
                </div>
                {leaderboard.myWeeklyRewards.slice(0, 6).map((r) => (
                  <div
                    key={`my-${r.weekId}-${r.rank}`}
                    className="flex items-center justify-between text-[12px] tabular-nums"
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
            )}
          </div>
        )}
      </section>

      {/* Prize Distribution Rules Card */}
      <section className="bg-white dark:bg-[#151B26] rounded-[20px] p-4 shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[14px] font-semibold text-[#111827] dark:text-slate-100">
            Weekly BTC prize split
          </h3>
          <span className="text-[12px] text-[#6B7280] dark:text-slate-400 tabular-nums">
            $1,000 USD total
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[12.5px] tabular-nums">
          {PRIZE_TIER_SPLITS.map((tier) => (
            <div
              key={tier.rank}
              className="rounded-xl bg-[#F8FAFC] dark:bg-[#0D121B] border border-black/[0.04] dark:border-white/[0.06] px-3 py-2 flex items-center justify-between gap-2"
            >
              <span className="font-semibold text-[#111827] dark:text-slate-100">{tier.rank}</span>
              <span className="text-[#6B7280] dark:text-slate-400">
                {tier.usd} · {tier.share}
              </span>
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={onOpenEarn}
          className="w-full min-h-[44px] rounded-xl bg-[#EBF5FF] hover:bg-[#DBEAFE] dark:bg-[#2393F8]/15 dark:hover:bg-[#2393F8]/25 text-[#2393F8] dark:text-[#60B4FF] text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
        >
          <span>Get your invite link on Earn</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </section>
    </div>
  );
};
