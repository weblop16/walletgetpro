import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Gift,
  RefreshCw,
  Ticket,
  Trophy,
  Wallet,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useTonAddress, useTonConnectModal, useTonConnectUI, useTonWallet } from '@tonconnect/ui-react';
import { ChristmasLiveBackground } from './ChristmasLiveBackground';
import {
  ChristmasRaffleState,
  enterChristmasRaffle,
  fetchChristmasRaffleStatus,
} from '../services/telegramReferralService';
import {
  copyTextToClipboard,
  getTelegramInitData,
  triggerHaptic,
} from '../utils/telegram';

interface ChristmasRaffleScreenProps {
  isInsideTelegram: boolean;
  gramDepositAddress?: string;
  liveBtcPriceUsd?: number;
  liveGramPriceUsd?: number;
  showBackButton?: boolean;
  onBack: () => void;
  onOpenReceiveGram?: () => void;
  onRaffleStateChange?: (state: ChristmasRaffleState) => void;
}

const DEFAULT_DRAW_AT = Date.UTC(2026, 11, 25, 0, 0, 0, 0);

function toNanotonsString(amountTon: number): string {
  const safe = Math.max(0, amountTon);
  return String(Math.ceil(safe * 1_000_000_000));
}

function getCountdownParts(targetMs: number, nowMs: number) {
  const remaining = Math.max(0, targetMs - nowMs);
  const totalSeconds = Math.floor(remaining / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return { remaining, days, hours, minutes, seconds };
}

function pad2(value: number): string {
  return String(Math.max(0, value)).padStart(2, '0');
}

function formatShortAddress(addr: string): string {
  if (!addr || addr.length <= 16) return addr;
  return `${addr.slice(0, 8)}…${addr.slice(-6)}`;
}

export const ChristmasRaffleScreen: React.FC<ChristmasRaffleScreenProps> = ({
  isInsideTelegram,
  gramDepositAddress,
  liveBtcPriceUsd = 68000,
  liveGramPriceUsd,
  showBackButton = true,
  onBack,
  onOpenReceiveGram,
  onRaffleStateChange,
}) => {
  const [raffle, setRaffle] = useState<ChristmasRaffleState | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [entering, setEntering] = useState(false);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [copiedTicket, setCopiedTicket] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [isDepositing, setIsDepositing] = useState(false);
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const mountedRef = useRef(true);

  const [tonConnectUI] = useTonConnectUI();
  const tonWallet = useTonWallet();
  const tonAddress = useTonAddress();
  const { open: openTonConnectModal } = useTonConnectModal();

  const loadRaffle = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      else setRefreshing(true);
      try {
        const initData = getTelegramInitData();
        const next = await fetchChristmasRaffleStatus(initData || undefined);
        if (!mountedRef.current) return;
        if (next) {
          setRaffle(next);
          if (next.serverNow > 0) {
            setClockOffsetMs(next.serverNow - Date.now());
          }
          onRaffleStateChange?.(next);
        }
      } finally {
        if (mountedRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [onRaffleStateChange]
  );

  useEffect(() => {
    mountedRef.current = true;
    void loadRaffle(false);
    const interval = window.setInterval(() => {
      setNowTick(Date.now());
    }, 1000);
    return () => {
      mountedRef.current = false;
      window.clearInterval(interval);
    };
  }, [loadRaffle]);

  const drawAt = raffle?.drawAt || DEFAULT_DRAW_AT;
  const countdown = useMemo(
    () => getCountdownParts(drawAt, nowTick + clockOffsetMs),
    [drawAt, nowTick, clockOffsetMs]
  );

  const minGram = raffle?.minGram ?? 5;
  const prizePoolBtc = raffle?.prizePoolBtc ?? 1;
  const winnersCount = raffle?.winnersCount ?? 100;
  const prizePerWinnerBtc = raffle?.prizePerWinnerBtc ?? 0.01;
  const effectiveBtcPrice =
    raffle?.btcPriceUsd && raffle.btcPriceUsd > 1000 ? raffle.btcPriceUsd : liveBtcPriceUsd;
  const prizePoolUsd = Math.round(prizePoolBtc * effectiveBtcPrice);
  const prizePerWinnerUsd = Math.round(prizePerWinnerBtc * effectiveBtcPrice);
  const totalEntrants = raffle?.totalEntrants ?? 0;

  const qualification = raffle?.myQualification || null;
  const depositAddress = qualification?.address || gramDepositAddress || '';
  const currentBalanceGram = qualification?.currentBalanceGram ?? 0;
  const totalDepositedGram = qualification?.totalDepositedGram ?? 0;
  const qualifyingGram = qualification?.qualifyingGram ?? 0;
  const shortfallGram = Math.max(0, +(minGram - qualifyingGram).toFixed(4));
  const progressPct = Math.min(100, Math.round((qualifyingGram / minGram) * 100));
  const isQualified = Boolean(qualification?.qualified || qualifyingGram >= minGram);
  const myEntry = raffle?.myEntry || null;
  const isDrawn = Boolean(raffle?.drawn);

  const handleCopyAddress = async () => {
    if (!depositAddress) return;
    const ok = await copyTextToClipboard(depositAddress);
    triggerHaptic(ok ? 'success' : 'warning');
    if (ok) {
      setCopiedAddr(true);
      window.setTimeout(() => setCopiedAddr(false), 1800);
    }
  };

  const handleCopyTicket = async () => {
    if (!myEntry?.ticketNumber) return;
    const ok = await copyTextToClipboard(myEntry.ticketNumber);
    triggerHaptic(ok ? 'success' : 'warning');
    if (ok) {
      setCopiedTicket(true);
      window.setTimeout(() => setCopiedTicket(false), 1800);
    }
  };

  const handleEnterRaffle = async () => {
    setFeedback(null);
    const initData = getTelegramInitData();
    if (!initData) {
      triggerHaptic('warning');
      setFeedback({
        ok: false,
        text: 'Open inside Telegram to verify your personal GRAM deposit and enter.',
      });
      return;
    }

    setEntering(true);
    triggerHaptic('light');
    try {
      const res = await enterChristmasRaffle(initData);
      if ('raffleId' in res) {
        setRaffle(res);
        if (res.serverNow > 0) {
          setClockOffsetMs(res.serverNow - Date.now());
        }
        onRaffleStateChange?.(res);
      }

      if (!res.ok) {
        triggerHaptic('warning');
        setFeedback({
          ok: false,
          text:
            res.error ||
            `Deposit at least ${minGram} GRAM to your personal GRAM wallet to qualify.`,
        });
        return;
      }

      triggerHaptic('success');
      setFeedback({
        ok: true,
        text: res.alreadyEntered
          ? 'Your raffle ticket is already confirmed for the Dec 25 draw.'
          : 'You are officially entered in the Christmas Raffle Giveaway!',
      });
    } finally {
      setEntering(false);
    }
  };

  const handleTonConnectDeposit = async () => {
    if (!depositAddress) return;
    setFeedback(null);
    if (!tonWallet || !tonAddress) {
      try {
        await openTonConnectModal();
      } catch {
        setFeedback({ ok: false, text: 'Could not open wallet selector. Please try again.' });
      }
      return;
    }

    const sendAmountGram = shortfallGram > 0 ? shortfallGram : minGram;
    setIsDepositing(true);
    triggerHaptic('light');
    try {
      const result = await tonConnectUI.sendTransaction({
        validUntil: Math.floor(Date.now() / 1000) + 300,
        messages: [
          {
            address: depositAddress,
            amount: toNanotonsString(sendAmountGram),
          },
        ],
      });
      if (!result?.boc) {
        setFeedback({ ok: false, text: 'Deposit was not confirmed by your wallet.' });
        return;
      }
      triggerHaptic('success');
      setFeedback({
        ok: true,
        text: `Deposit of ${sendAmountGram} GRAM sent! Wait ~10–20s for confirmation, then tap Verify Deposit & Enter.`,
      });
      window.setTimeout(() => void loadRaffle(true), 9000);
      window.setTimeout(() => void loadRaffle(true), 20000);
    } catch (err) {
      triggerHaptic('warning');
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (msg.includes('reject') || msg.includes('cancel') || msg.includes('abort')) {
        setFeedback({ ok: false, text: 'Deposit cancelled in your connected wallet.' });
      } else {
        setFeedback({ ok: false, text: 'Could not send deposit from your connected wallet.' });
      }
    } finally {
      setIsDepositing(false);
    }
  };

  const formattedDrawDate = 'Dec 25, 2026 · 00:00 UTC';

  return (
    <div className="space-y-4 pb-28 lg:pb-12">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          {showBackButton && (
            <button
              type="button"
              onClick={onBack}
              className="min-w-[44px] min-h-[44px] -ml-2 rounded-full flex items-center justify-center text-[#111827] dark:text-slate-100 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
              aria-label="Back"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <div className="min-w-0">
            <h1 className="text-[20px] font-bold tracking-tight text-[#111827] dark:text-white truncate">
              Christmas Raffle
            </h1>
            <p className="text-[12.5px] text-[#6B7280] dark:text-slate-400 truncate">
              {formattedDrawDate}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            void loadRaffle(true);
          }}
          disabled={refreshing || loading}
          className="min-w-[44px] min-h-[44px] rounded-full bg-white dark:bg-[#151B26] border border-black/[0.05] dark:border-white/[0.08] flex items-center justify-center text-[#374151] dark:text-slate-200 hover:bg-[#F8FAFC] dark:hover:bg-[#1B2332] disabled:opacity-50 transition-colors cursor-pointer shrink-0"
          aria-label="Refresh raffle status"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Festive Editorial Hero Card */}
      <section className="relative overflow-hidden rounded-[24px] bg-[#3B0A12] text-white shadow-[0_10px_30px_rgba(91,12,24,0.32)]">
        <ChristmasLiveBackground variant="hero" />

        <div className="relative px-5 py-7 text-center space-y-5">
          <div className="space-y-1.5">
            <div className="text-[11px] font-bold uppercase tracking-[0.22em] text-amber-200 drop-shadow-[0_1px_4px_rgba(0,0,0,0.6)]">
              Christmas Giveaway · Draw Dec 25
            </div>
            <div className="text-[42px] sm:text-[48px] font-bold leading-none tracking-tight tabular-nums text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.55)]">
              {prizePoolBtc} BTC
            </div>
            <div className="text-[13.5px] font-semibold text-amber-50/95 tabular-nums drop-shadow-[0_1px_6px_rgba(0,0,0,0.65)]">
              ≈ ${prizePoolUsd.toLocaleString('en-US')} USD · {winnersCount} winners share equally
            </div>
          </div>

          {/* Countdown */}
          {isDrawn ? (
            <div className="py-2 text-[14px] font-semibold text-amber-200 drop-shadow-[0_1px_4px_rgba(0,0,0,0.6)]">
              Draw completed · {raffle?.winners.length || 0} winners selected
            </div>
          ) : countdown.remaining <= 0 ? (
            <div className="py-2 text-[14px] font-semibold text-amber-200 drop-shadow-[0_1px_4px_rgba(0,0,0,0.6)]">
              Draw day is here · Winners announcing shortly
            </div>
          ) : (
            <div className="flex items-center justify-center gap-2 sm:gap-3">
              {[
                { label: 'Days', value: pad2(countdown.days) },
                { label: 'Hrs', value: pad2(countdown.hours) },
                { label: 'Min', value: pad2(countdown.minutes) },
                { label: 'Sec', value: pad2(countdown.seconds) },
              ].map((unit, idx) => (
                <React.Fragment key={unit.label}>
                  {idx > 0 && (
                    <span className="text-amber-200/85 font-semibold text-[20px] -mt-4 drop-shadow-[0_1px_4px_rgba(0,0,0,0.6)]">:</span>
                  )}
                  <div className="min-w-[54px] sm:min-w-[60px] rounded-2xl bg-[#2A050B]/65 backdrop-blur-md border border-amber-200/30 px-2 py-2.5 shadow-[0_4px_14px_rgba(0,0,0,0.28)]">
                    <div className="text-[22px] sm:text-[24px] font-bold leading-none tabular-nums text-white">
                      {unit.value}
                    </div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-100/85 mt-1">
                      {unit.label}
                    </div>
                  </div>
                </React.Fragment>
              ))}
            </div>
          )}

          <div className="pt-3 border-t border-white/20 grid grid-cols-3 gap-2 text-center">
            <div>
              <div className="text-[15px] font-bold tabular-nums text-amber-200 drop-shadow-[0_1px_4px_rgba(0,0,0,0.6)]">
                {prizePerWinnerBtc} BTC
              </div>
              <div className="text-[11px] font-medium text-amber-50/90 tabular-nums drop-shadow-[0_1px_4px_rgba(0,0,0,0.65)]">
                ≈ ${prizePerWinnerUsd.toLocaleString('en-US')} / winner
              </div>
            </div>
            <div>
              <div className="text-[15px] font-bold tabular-nums text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.6)]">
                {minGram} GRAM
              </div>
              <div className="text-[11px] font-medium text-amber-50/90 drop-shadow-[0_1px_4px_rgba(0,0,0,0.65)]">
                Min deposit
              </div>
            </div>
            <div>
              <div className="text-[15px] font-bold tabular-nums text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.6)]">
                {totalEntrants.toLocaleString('en-US')}
              </div>
              <div className="text-[11px] font-medium text-amber-50/90 drop-shadow-[0_1px_4px_rgba(0,0,0,0.65)]">
                Entered
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`rounded-[18px] px-4 py-3 text-[13px] font-medium flex items-start gap-2.5 border ${
            feedback.ok
              ? 'bg-emerald-50 dark:bg-emerald-500/15 border-emerald-200 dark:border-emerald-500/25 text-emerald-900 dark:text-emerald-200'
              : 'bg-amber-50 dark:bg-amber-500/15 border-amber-200 dark:border-amber-500/25 text-amber-900 dark:text-amber-200'
          }`}
        >
          {feedback.ok ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <Gift className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          )}
          <span className="leading-snug">{feedback.text}</span>
        </div>
      )}

      {/* Entered Ticket Card */}
      {myEntry ? (
        <section className="rounded-[22px] bg-white dark:bg-[#151B26] border border-emerald-200/80 dark:border-emerald-500/25 p-5 shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-11 h-11 rounded-full bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                {myEntry.isWinner ? <Trophy className="w-5 h-5" /> : <Ticket className="w-5 h-5" />}
              </div>
              <div className="min-w-0">
                <div className="text-[16px] font-bold text-[#111827] dark:text-white">
                  {myEntry.isWinner
                    ? `Winner · Rank #${myEntry.winnerRank}`
                    : "You're entered in the draw"}
                </div>
                <div className="text-[12.5px] text-[#6B7280] dark:text-slate-400 mt-0.5 tabular-nums">
                  {myEntry.isWinner
                    ? `Prize allocation: ${myEntry.prizeBtc} BTC`
                    : `Verified ${myEntry.qualifyingGram.toFixed(4)} GRAM deposit · Drawn Dec 25`}
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-2xl bg-[#F8FAFC] dark:bg-[#0D121B] border border-black/[0.05] dark:border-white/[0.07] px-4 py-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[11px] font-medium uppercase tracking-wider text-[#6B7280] dark:text-slate-400">
                Raffle ticket
              </div>
              <div className="text-[18px] font-bold tracking-wide text-[#111827] dark:text-white tabular-nums">
                {myEntry.ticketNumber}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyTicket()}
              className="min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#151B26] border border-black/[0.06] dark:border-white/[0.1] text-[13px] font-semibold text-[#111827] dark:text-slate-100 hover:bg-[#F1F5F9] dark:hover:bg-[#1E2636] flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
            >
              {copiedTicket ? (
                <>
                  <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />
                  Copy
                </>
              )}
            </button>
          </div>
        </section>
      ) : (
        /* Qualification & Entry Card */
        <section className="rounded-[22px] bg-white dark:bg-[#151B26] border border-black/[0.05] dark:border-white/[0.07] p-5 shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-[16px] font-bold text-[#111827] dark:text-white">
                {isQualified ? 'Ready to enter' : 'Deposit requirement'}
              </h2>
              <p className="text-[13px] text-[#6B7280] dark:text-slate-400 mt-0.5 tabular-nums">
                {isQualified
                  ? `You have ${qualifyingGram.toFixed(4)} GRAM verified on-chain.`
                  : `Deposit ${minGram} GRAM to your personal GRAM wallet to qualify.`}
              </p>
            </div>
            <div className="text-right shrink-0 tabular-nums">
              <div className="text-[15px] font-bold text-[#111827] dark:text-white">
                {qualifyingGram.toFixed(2)} / {minGram}
              </div>
              <div className="text-[11px] font-medium text-[#6B7280] dark:text-slate-400">
                GRAM
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="h-2.5 w-full rounded-full bg-[#EEF2F6] dark:bg-white/[0.08] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  isQualified ? 'bg-emerald-500' : 'bg-gradient-to-r from-[#0F766E] to-[#10B981]'
                }`}
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[12px] text-[#6B7280] dark:text-slate-400 tabular-nums">
              <span>
                Balance {currentBalanceGram.toFixed(4)} · Deposited {totalDepositedGram.toFixed(4)}
              </span>
              <span className={isQualified ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : ''}>
                {isQualified ? 'Qualified' : `${shortfallGram.toFixed(4)} GRAM left`}
              </span>
            </div>
          </div>

          {qualification?.error && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/25 px-3.5 py-2.5 text-[12.5px] text-rose-700 dark:text-rose-300">
              {qualification.error}
            </div>
          )}

          {!isInsideTelegram && (
            <div className="rounded-xl bg-[#F8FAFC] dark:bg-[#0D121B] border border-black/[0.05] dark:border-white/[0.07] px-3.5 py-2.5 text-[12.5px] text-[#4B5563] dark:text-slate-300">
              Open this app inside Telegram to access your personal GRAM deposit address and claim your raffle ticket.
            </div>
          )}

          {!isDrawn && (
            <button
              type="button"
              onClick={() => void handleEnterRaffle()}
              disabled={entering || loading || !isInsideTelegram}
              className="w-full min-h-[48px] rounded-xl bg-[#0F5132] hover:bg-[#0C4128] dark:bg-emerald-600 dark:hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-[14.5px] flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              {entering ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  Verifying on-chain deposit…
                </>
              ) : (
                <>
                  <Ticket className="w-4 h-4" />
                  {isQualified ? 'Enter Christmas Raffle' : 'Verify Deposit & Enter'}
                </>
              )}
            </button>
          )}
        </section>
      )}

      {/* Personal GRAM Deposit Card */}
      {!myEntry && !isDrawn && depositAddress && (
        <section className="rounded-[22px] bg-white dark:bg-[#151B26] border border-black/[0.05] dark:border-white/[0.07] p-5 shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-[15.5px] font-bold text-[#111827] dark:text-white">
                Your personal GRAM wallet
              </h3>
              <p className="text-[12.5px] text-[#6B7280] dark:text-slate-400 mt-0.5">
                Send at least {shortfallGram > 0 ? `${shortfallGram} GRAM` : `${minGram} GRAM`} on the TON network.
                {liveGramPriceUsd && liveGramPriceUsd > 0
                  ? ` (≈ $${((shortfallGram > 0 ? shortfallGram : minGram) * liveGramPriceUsd).toFixed(2)})`
                  : ''}
              </p>
            </div>
            {onOpenReceiveGram && (
              <button
                type="button"
                onClick={onOpenReceiveGram}
                className="min-h-[44px] px-3 rounded-xl text-[12.5px] font-semibold text-[#2393F8] dark:text-[#60B4FF] hover:bg-[#EBF5FF] dark:hover:bg-[#2393F8]/10 transition-colors cursor-pointer shrink-0"
              >
                Full view
              </button>
            )}
          </div>

          <div className="flex flex-col sm:flex-row items-center gap-4">
            <div className="p-3 rounded-2xl bg-white border border-black/[0.08] shrink-0">
              <QRCodeSVG value={depositAddress} size={132} level="M" includeMargin={false} />
            </div>

            <div className="w-full min-w-0 space-y-2.5">
              <div className="rounded-xl bg-[#F8FAFC] dark:bg-[#0D121B] border border-black/[0.05] dark:border-white/[0.07] px-3.5 py-2.5">
                <div className="text-[11px] font-medium uppercase tracking-wider text-[#6B7280] dark:text-slate-400">
                  TON / GRAM deposit address
                </div>
                <div className="text-[13px] font-mono text-[#111827] dark:text-slate-100 break-all mt-1">
                  {depositAddress}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopyAddress()}
                  className="min-h-[44px] px-3.5 rounded-xl bg-[#F3F4F6] hover:bg-[#E5E7EB] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] text-[13px] font-semibold text-[#111827] dark:text-slate-100 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  {copiedAddr ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      Address copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      Copy {formatShortAddress(depositAddress)}
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => void handleTonConnectDeposit()}
                  disabled={isDepositing}
                  className="min-h-[44px] px-3.5 rounded-xl bg-[#2393F8] hover:bg-[#1B84E3] disabled:opacity-50 text-white text-[13px] font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Wallet className="w-4 h-4" />
                  {isDepositing
                    ? 'Sending…'
                    : tonWallet
                      ? `Deposit ${shortfallGram > 0 ? shortfallGram : minGram} GRAM`
                      : 'Connect wallet'}
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* How It Works */}
      <section className="rounded-[22px] bg-white dark:bg-[#151B26] border border-black/[0.05] dark:border-white/[0.07] overflow-hidden shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none">
        <div className="px-5 pt-4 pb-2">
          <h3 className="text-[15px] font-bold text-[#111827] dark:text-white">How to qualify</h3>
        </div>
        <div className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
          {[
            {
              step: '1',
              title: `Deposit at least ${minGram} GRAM`,
              desc: 'Send GRAM on the TON network to your personal GRAM wallet address above.',
            },
            {
              step: '2',
              title: 'Verify & claim your ticket',
              desc: 'Tap Verify Deposit & Enter once confirmed on-chain to lock in your ticket number.',
            },
            {
              step: '3',
              title: '100 winners share 1 BTC on Dec 25',
              desc: `Each selected winner receives ${prizePerWinnerBtc} BTC (≈ $${prizePerWinnerUsd.toLocaleString('en-US')}) after the December 25 draw.`,
            },
          ].map((item) => (
            <div key={item.step} className="px-5 py-3.5 flex items-start gap-3">
              <div className="w-7 h-7 rounded-full bg-[#F3F4F6] dark:bg-white/[0.08] text-[#111827] dark:text-slate-100 text-[12.5px] font-bold flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                {item.step}
              </div>
              <div className="min-w-0">
                <div className="text-[14px] font-semibold text-[#111827] dark:text-slate-100">
                  {item.title}
                </div>
                <div className="text-[12.5px] text-[#6B7280] dark:text-slate-400 mt-0.5 leading-relaxed">
                  {item.desc}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Winners List (After Draw) */}
      {isDrawn && raffle && raffle.winners.length > 0 && (
        <section className="rounded-[22px] bg-white dark:bg-[#151B26] border border-black/[0.05] dark:border-white/[0.07] overflow-hidden shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none">
          <div className="px-5 pt-4 pb-2 flex items-center justify-between gap-2">
            <h3 className="text-[15px] font-bold text-[#111827] dark:text-white">
              Draw winners ({raffle.winners.length})
            </h3>
            <span className="text-[12px] text-[#6B7280] dark:text-slate-400 tabular-nums">
              {prizePerWinnerBtc} BTC each
            </span>
          </div>
          <div className="divide-y divide-black/[0.05] dark:divide-white/[0.06] max-h-[380px] overflow-y-auto">
            {raffle.winners.map((winner) => (
              <div
                key={winner.ticketNumber}
                className="px-5 py-3 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-7 text-[13px] font-bold text-[#6B7280] dark:text-slate-400 tabular-nums shrink-0">
                    #{winner.rank}
                  </div>
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-semibold text-[#111827] dark:text-slate-100 truncate">
                      {winner.displayName}
                    </div>
                    <div className="text-[12px] text-[#6B7280] dark:text-slate-400 truncate tabular-nums">
                      {winner.ticketNumber}
                      {winner.handle ? ` · ${winner.handle}` : ''}
                    </div>
                  </div>
                </div>
                <div className="text-[13px] font-bold text-emerald-600 dark:text-emerald-400 tabular-nums shrink-0">
                  +{winner.prizeBtc} BTC
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
