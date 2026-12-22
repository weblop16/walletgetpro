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
import { ChristmasGiftArtwork, ChristmasLiveBackground } from './ChristmasLiveBackground';
import { AssetIcon } from './AssetIcons';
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
import { useI18n } from '../i18n';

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
  const { t, locale } = useI18n();
  const ticketWord = (count: number) =>
    count === 1 ? t('raffle.ticketSingular') : t('raffle.ticketPlural');
  const [raffle, setRaffle] = useState<ChristmasRaffleState | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [entering, setEntering] = useState(false);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [copiedTicket, setCopiedTicket] = useState(false);
  const [showAllTickets, setShowAllTickets] = useState(false);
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
  const totalTickets = raffle?.totalTickets ?? totalEntrants;

  const qualification = raffle?.myQualification || null;
  const depositAddress = qualification?.address || gramDepositAddress || '';
  const currentBalanceGram = qualification?.currentBalanceGram ?? 0;
  const eligibleTickets =
    qualification?.eligibleTickets ?? Math.max(0, Math.floor((currentBalanceGram + 1e-9) / minGram));
  const nextTicketAtGram = qualification?.nextTicketAtGram ?? (eligibleTickets + 1) * minGram;
  const gramToNextTicket =
    qualification?.gramToNextTicket ?? Math.max(0, +(nextTicketAtGram - currentBalanceGram).toFixed(4));
  const progressToNextPct = Math.min(
    100,
    Math.round((((currentBalanceGram % minGram) + 1e-9) / minGram) * 100)
  );
  const shortfallGram = Math.max(0, +(minGram - currentBalanceGram).toFixed(4));
  const firstTicketProgressPct = Math.min(100, Math.round((currentBalanceGram / minGram) * 100));
  const isQualified = Boolean(qualification?.qualified && eligibleTickets >= 1);
  const myEntry = raffle?.myEntry || null;
  const myTicketCount = myEntry?.ticketCount ?? 0;
  const myTicketNumbers = myEntry?.ticketNumbers ?? (myEntry?.ticketNumber ? [myEntry.ticketNumber] : []);
  const extraTicketsClaimable = myEntry ? Math.max(0, eligibleTickets - myTicketCount) : 0;
  const depositForNextGram = myEntry
    ? gramToNextTicket > 0
      ? gramToNextTicket
      : minGram
    : shortfallGram > 0
      ? shortfallGram
      : minGram;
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
        text: 'Open inside Telegram to verify your personal GRAM balance and enter.',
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
            `Hold at least ${minGram} GRAM balance in your personal GRAM wallet to qualify.`,
        });
        return;
      }

      triggerHaptic('success');
      const added = res.addedTickets ?? 0;
      const removed = res.removedTickets ?? 0;
      const newTotal = res.myEntry?.ticketCount ?? 1;
      setFeedback({
        ok: true,
        text: res.alreadyEntered
          ? added > 0
            ? `Claimed +${added} extra ticket${added === 1 ? '' : 's'}! You now hold ${newTotal} ticket${newTotal === 1 ? '' : 's'}.`
            : removed > 0
              ? `Updated for your current balance: ${removed} ticket${removed === 1 ? ' was' : 's were'} removed. You now hold ${newTotal} ticket${newTotal === 1 ? '' : 's'}.`
              : `Your ${newTotal} raffle ticket${newTotal === 1 ? ' is' : 's are'} confirmed. Hold ${gramToNextTicket.toFixed(4)} more GRAM to unlock ticket #${newTotal + 1}.`
          : `You're in! Claimed ${newTotal} raffle ticket${newTotal === 1 ? '' : 's'} for the Dec 25 draw.`,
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

    const sendAmountGram = depositForNextGram;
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
        text: `Deposit of ${sendAmountGram} GRAM sent! Wait ~10–20s for confirmation, then tap ${myEntry ? 'Update Tickets' : 'Verify Balance & Enter'}.`,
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

  const formattedDrawDate = t('raffle.dateLabel');

  return (
    <div className="space-y-4 pb-28 lg:pb-12">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          {showBackButton && (
            <button
              type="button"
              onClick={onBack}
              className="min-w-[44px] min-h-[44px] -ms-2 rounded-full flex items-center justify-center text-[#111827] dark:text-slate-100 hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
              aria-label={t('common.back')}
            >
              <ArrowLeft className="w-5 h-5 rtl:rotate-180" />
            </button>
          )}
          <div className="min-w-0">
            <h1 className="text-[20px] font-bold tracking-tight text-[#111827] dark:text-white truncate">
              {t('raffle.title')}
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
          aria-label={t('common.refresh')}
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Festive Event Hero Card */}
      <section className="relative overflow-hidden rounded-[24px] bg-[#F4F8FF] text-[#0F172A] shadow-[0_12px_34px_rgba(0,102,255,0.16)] border border-[#0066FF]/15">
        <ChristmasLiveBackground variant="hero" />

        <div className="relative px-5 pt-5 pb-6 text-center space-y-4">
          {/* Cropped floating 3D royal-blue gift box, BTC coin, and red alarm clock */}
          <div className="flex justify-center -mb-1 animate-raffle-float">
            <ChristmasGiftArtwork className="w-[164px] sm:w-[184px]" />
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] font-bold uppercase tracking-[0.22em] text-[#0066FF]">
              {t('raffle.heroTag')}
            </div>
            <div className="flex items-center justify-center gap-2.5 pt-1" dir="ltr">
              <div className="inline-flex items-center justify-center rounded-full ring-2 ring-[#F7931A]/35 shadow-[0_6px_18px_rgba(247,147,26,0.35)] shrink-0 leading-none">
                <AssetIcon assetId="btc" size={38} />
              </div>
              <span className="inline-flex items-center text-[42px] sm:text-[46px] font-extrabold leading-none tracking-tight tabular-nums text-[#0066FF] -translate-y-[1px]">
                {prizePoolBtc} BTC
              </span>
            </div>
            <div className="text-[13.5px] font-semibold text-[#334155] tabular-nums">
              {t('raffle.heroSub', { usd: prizePoolUsd.toLocaleString(locale), winners: winnersCount })}
            </div>
          </div>

          {/* Countdown */}
          {isDrawn ? (
            <div className="py-2 text-[14px] font-semibold text-[#0066FF]">
              {t('raffle.drawCompleted', { count: raffle?.winners.length || 0 })}
            </div>
          ) : countdown.remaining <= 0 ? (
            <div className="py-2 text-[14px] font-semibold text-[#0066FF]">
              {t('raffle.drawDayHere')}
            </div>
          ) : (
            <div className="flex items-center justify-center gap-2 sm:gap-3" dir="ltr">
              {[
                { key: 'days', label: t('raffle.days'), value: pad2(countdown.days) },
                { key: 'hrs', label: t('raffle.hrs'), value: pad2(countdown.hours) },
                { key: 'min', label: t('raffle.min'), value: pad2(countdown.minutes) },
                { key: 'sec', label: t('raffle.sec'), value: pad2(countdown.seconds) },
              ].map((unit, idx) => (
                <React.Fragment key={unit.key}>
                  {idx > 0 && (
                    <span className="text-[#E63946] font-bold text-[20px] -mt-4">:</span>
                  )}
                  <div className="min-w-[56px] sm:min-w-[62px] rounded-2xl bg-white/85 backdrop-blur-md border border-[#0066FF]/15 px-2 py-2.5 shadow-[0_4px_14px_rgba(0,102,255,0.08)]">
                    <div className="text-[22px] sm:text-[24px] font-bold leading-none tabular-nums text-[#0052CC]">
                      {unit.value}
                    </div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B] mt-1">
                      {unit.label}
                    </div>
                  </div>
                </React.Fragment>
              ))}
            </div>
          )}

          <div className="pt-3 border-t border-[#0066FF]/12 grid grid-cols-3 gap-2 text-center">
            <div>
              <div className="text-[15px] font-bold tabular-nums text-[#0052CC]">
                {prizePerWinnerBtc} BTC
              </div>
              <div className="text-[11px] font-medium text-[#475569] tabular-nums">
                {t('raffle.perWinner', { usd: prizePerWinnerUsd.toLocaleString(locale) })}
              </div>
            </div>
            <div>
              <div className="text-[15px] font-bold tabular-nums text-[#0F172A]">
                {minGram} GRAM
              </div>
              <div className="text-[11px] font-medium text-[#475569]">
                {t('raffle.perTicket')}
              </div>
            </div>
            <div>
              <div className="text-[15px] font-bold tabular-nums text-[#0F172A]">
                {totalTickets.toLocaleString(locale)}
              </div>
              <div className="text-[11px] font-medium text-[#475569] tabular-nums">
                {t('raffle.ticketsUsers', { label: ticketWord(totalTickets), users: totalEntrants })}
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
                <div className="text-[16px] font-bold text-[#111827] dark:text-white tabular-nums">
                  {myEntry.isWinner
                    ? t('raffle.winnerRank', { rank: myEntry.winnerRank || 0 })
                    : t('raffle.lockedIn', { count: myTicketCount, label: ticketWord(myTicketCount) })}
                </div>
                <div className="text-[12.5px] text-[#6B7280] dark:text-slate-400 mt-0.5 tabular-nums">
                  {myEntry.isWinner
                    ? t('raffle.prizeAlloc', { btc: myEntry.prizeBtc || 0 })
                    : `${myEntry.qualifyingGram.toFixed(4)} GRAM · ${totalTickets > 0 ? `${Math.min(100, (myTicketCount / totalTickets) * 100).toFixed(1)}%` : t('raffle.dateLabel')}`}
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-2xl bg-[#F8FAFC] dark:bg-[#0D121B] border border-black/[0.05] dark:border-white/[0.07] px-4 py-3 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] font-medium uppercase tracking-wider text-[#6B7280] dark:text-slate-400">
                  {myTicketCount > 1 ? t('raffle.primaryTicket', { count: myTicketCount }) : t('raffle.raffleTicket')}
                </div>
                <div className="text-[18px] font-bold tracking-wide text-[#111827] dark:text-white tabular-nums" dir="ltr">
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
                    {t('common.copied')}
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" />
                    {t('common.copy')}
                  </>
                )}
              </button>
            </div>

            {myTicketNumbers.length > 1 && (
              <div className="pt-2 border-t border-black/[0.05] dark:border-white/[0.06]">
                <button
                  type="button"
                  onClick={() => setShowAllTickets((prev) => !prev)}
                  className="text-[12.5px] font-semibold text-[#0066FF] dark:text-[#60A5FA] hover:underline cursor-pointer"
                >
                  {showAllTickets
                    ? t('raffle.hideTickets')
                    : t('raffle.viewAllTickets', { count: myTicketCount })}
                </button>
                {showAllTickets && (
                  <div className="mt-2 flex flex-wrap gap-1.5 max-h-[120px] overflow-y-auto" dir="ltr">
                    {myTicketNumbers.map((code) => (
                      <span
                        key={code}
                        className="px-2 py-1 rounded-lg bg-white dark:bg-[#151B26] border border-black/[0.06] dark:border-white/[0.08] text-[11.5px] font-mono text-[#111827] dark:text-slate-200 tabular-nums"
                      >
                        {code}
                      </span>
                    ))}
                    {myTicketCount > myTicketNumbers.length && (
                      <span className="px-2 py-1 text-[11.5px] font-medium text-[#6B7280] dark:text-slate-400 tabular-nums">
                        +{myTicketCount - myTicketNumbers.length}
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {!isDrawn && (
            <div className="space-y-2.5 pt-1">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[12px] text-[#6B7280] dark:text-slate-400 tabular-nums">
                  <span>
                    {extraTicketsClaimable > 0
                      ? t('raffle.extraReady', { count: extraTicketsClaimable, label: ticketWord(extraTicketsClaimable) })
                      : t('raffle.nextTicketAt', { gram: nextTicketAtGram })}
                  </span>
                  <span className="font-semibold text-[#0066FF] dark:text-[#60A5FA]">
                    {extraTicketsClaimable > 0
                      ? t('raffle.eligibleCount', { count: eligibleTickets })
                      : t('raffle.gramAway', { gram: gramToNextTicket.toFixed(4) })}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-[#E8F1FF] dark:bg-white/[0.08] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      extraTicketsClaimable > 0
                        ? 'bg-emerald-500'
                        : 'bg-gradient-to-r from-[#0066FF] to-[#3B82F6]'
                    }`}
                    style={{ width: `${extraTicketsClaimable > 0 ? 100 : progressToNextPct}%` }}
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={() => void handleEnterRaffle()}
                disabled={entering || loading || !isInsideTelegram}
                className="w-full min-h-[46px] rounded-xl bg-[#0066FF] hover:bg-[#0052CC] disabled:opacity-50 text-white font-semibold text-[14px] flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-[0_6px_16px_rgba(0,102,255,0.2)]"
              >
                {entering ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    {t('raffle.checkingBalance')}
                  </>
                ) : (
                  <>
                    <Ticket className="w-4 h-4" />
                    {extraTicketsClaimable > 0
                      ? t('raffle.claimExtraBtn', { count: extraTicketsClaimable, label: ticketWord(extraTicketsClaimable) })
                      : t('raffle.refreshUpdateTickets')}
                  </>
                )}
              </button>
            </div>
          )}
        </section>
      ) : (
        /* Qualification & Entry Card */
        <section className="rounded-[22px] bg-white dark:bg-[#151B26] border border-black/[0.05] dark:border-white/[0.07] p-5 shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-[16px] font-bold text-[#111827] dark:text-white">
                {isQualified
                  ? t('raffle.ticketsReadyTitle', { count: eligibleTickets, label: ticketWord(eligibleTickets) })
                  : t('raffle.earnTicketsTitle')}
              </h2>
              <p className="text-[13px] text-[#6B7280] dark:text-slate-400 mt-0.5 tabular-nums">
                {isQualified
                  ? t('raffle.earnMoreDesc', { gram: minGram })
                  : t('raffle.earnFirstDesc', { gram: minGram })}
              </p>
            </div>
            <div className="text-end shrink-0 tabular-nums">
              <div className="text-[15px] font-bold text-[#111827] dark:text-white">
                {eligibleTickets} {ticketWord(eligibleTickets)}
              </div>
              <div className="text-[11px] font-medium text-[#6B7280] dark:text-slate-400">
                {t('raffle.gramHeld', { gram: currentBalanceGram.toFixed(2) })}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="h-2.5 w-full rounded-full bg-[#E8F1FF] dark:bg-white/[0.08] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  isQualified ? 'bg-emerald-500' : 'bg-gradient-to-r from-[#0066FF] to-[#3B82F6]'
                }`}
                style={{ width: `${isQualified ? progressToNextPct : firstTicketProgressPct}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[12px] text-[#6B7280] dark:text-slate-400 tabular-nums">
              <span>{t('raffle.currentBalance', { gram: currentBalanceGram.toFixed(4) })}</span>
              <span className={isQualified ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : ''}>
                {isQualified
                  ? t('raffle.toNextTicket', { gram: gramToNextTicket.toFixed(4), num: eligibleTickets + 1 })
                  : t('raffle.toFirstTicket', { gram: shortfallGram.toFixed(4) })}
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
              {t('raffle.openTgNotice')}
            </div>
          )}

          {!isDrawn && (
            <button
              type="button"
              onClick={() => void handleEnterRaffle()}
              disabled={entering || loading || !isInsideTelegram}
              className="w-full min-h-[48px] rounded-xl bg-[#0066FF] hover:bg-[#0052CC] disabled:opacity-50 text-white font-semibold text-[14.5px] flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-[0_6px_16px_rgba(0,102,255,0.22)]"
            >
              {entering ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  {t('raffle.verifyingWallet')}
                </>
              ) : (
                <>
                  <Ticket className="w-4 h-4" />
                  {isQualified
                    ? t('raffle.enterClaimBtn', { count: eligibleTickets, label: ticketWord(eligibleTickets) })
                    : t('raffle.verifyEnterBtn')}
                </>
              )}
            </button>
          )}
        </section>
      )}

      {/* Personal GRAM Deposit Card */}
      {!isDrawn && depositAddress && (
        <section className="rounded-[22px] bg-white dark:bg-[#151B26] border border-black/[0.05] dark:border-white/[0.07] p-5 shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="text-[15.5px] font-bold text-[#111827] dark:text-white">
                {myEntry ? t('raffle.addGramTitle') : t('raffle.yourGramWalletTitle')}
              </h3>
              <p className="text-[12.5px] text-[#6B7280] dark:text-slate-400 mt-0.5">
                {myEntry
                  ? t('raffle.holdMoreDesc', { gram: depositForNextGram })
                  : t('raffle.sendAtLeastDesc', { gram: depositForNextGram })}
                {liveGramPriceUsd && liveGramPriceUsd > 0
                  ? ` (≈ $${(depositForNextGram * liveGramPriceUsd).toFixed(2)})`
                  : ''}
              </p>
            </div>
            {onOpenReceiveGram && (
              <button
                type="button"
                onClick={onOpenReceiveGram}
                className="min-h-[44px] px-3 rounded-xl text-[12.5px] font-semibold text-[#2393F8] dark:text-[#60B4FF] hover:bg-[#EBF5FF] dark:hover:bg-[#2393F8]/10 transition-colors cursor-pointer shrink-0"
              >
                {t('raffle.fullView')}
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
                  {t('raffle.depositAddrLabel')}
                </div>
                <div className="text-[13px] font-mono text-[#111827] dark:text-slate-100 break-all mt-1" dir="ltr">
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
                      {t('common.addressCopied')}
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      {t('common.copy')} {formatShortAddress(depositAddress)}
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
                    ? t('common.sending')
                    : tonWallet
                      ? t('raffle.depositGramBtn', { gram: depositForNextGram })
                      : t('raffle.connectWallet')}
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* How It Works */}
      <section className="rounded-[22px] bg-white dark:bg-[#151B26] border border-black/[0.05] dark:border-white/[0.07] overflow-hidden shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none">
        <div className="px-5 pt-4 pb-2">
          <h3 className="text-[15px] font-bold text-[#111827] dark:text-white">{t('raffle.howToQualify')}</h3>
        </div>
        <div className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
          {[
            {
              step: '1',
              title: t('raffle.q1Title', { gram: minGram }),
              desc: t('raffle.q1Desc', { gram: minGram }),
            },
            {
              step: '2',
              title: t('raffle.q2Title'),
              desc: t('raffle.q2Desc'),
            },
            {
              step: '3',
              title: t('raffle.q3Title'),
              desc: t('raffle.q3Desc', { btc: prizePerWinnerBtc, usd: prizePerWinnerUsd.toLocaleString(locale) }),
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
              {t('raffle.drawWinners', { count: raffle.winners.length })}
            </h3>
            <span className="text-[12px] text-[#6B7280] dark:text-slate-400 tabular-nums">
              {t('raffle.each', { btc: prizePerWinnerBtc })}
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
                    <div className="text-[12px] text-[#6B7280] dark:text-slate-400 truncate tabular-nums" dir="ltr">
                      {winner.ticketNumber}
                      {winner.handle ? ` · ${winner.handle}` : ''}
                    </div>
                  </div>
                </div>
                <div className="text-[13px] font-bold text-emerald-600 dark:text-emerald-400 tabular-nums shrink-0" dir="ltr">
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
