import React, { useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Copy,
  ExternalLink,
  Megaphone,
  PlayCircle,
  RefreshCw,
  Send as SendIcon,
  Sparkles,
  Trophy,
  Users,
} from 'lucide-react';
import { InvitedFriend } from '../types/wallet';
import { WeeklyLeaderboardSummary } from '../services/telegramReferralService';
import {
  buildTelegramReferralCode,
  buildTelegramShareUrl,
  copyTextToClipboard,
  getInviteLink,
  getTelegramWebApp,
  shareViaTelegramOrBrowser,
  triggerHaptic,
} from '../utils/telegram';
import { PlatinumWavePattern, SilverWavePattern } from './SilverWavePattern';
import { UsdtTutorialModal } from './UsdtTutorialModal';
import { useI18n } from '../i18n';

interface EarnScreenProps {
  invitedFriends: InvitedFriend[];
  referralCode: string;
  referredByCode: string;
  pendingReferralCode: string;
  isInsideTelegram: boolean;
  telegramId: number | null;
  telegramHandle: string;
  telegramBotUsername: string;
  telegramAppShortName: string;
  isTelegramSynced: boolean;
  channelUsername?: string;
  channelUrl?: string;
  channelVerificationEnabled?: boolean;
  channelTaskClaimed: boolean;
  tutorialVideoUrl?: string;
  leaderboard?: WeeklyLeaderboardSummary | null;
  liveBtcPriceUsd?: number;
  showBackButton?: boolean;
  onBack: () => void;
  onOpenLeaderboard?: () => void;
  onWithdrawUsdt?: () => void;
  onClaimManualCode: (code: string) => Promise<{ claimed: boolean; reason?: string; referrerName?: string }>;
  onVerifyChannelTask: () => Promise<{
    claimed: boolean;
    alreadyClaimed?: boolean;
    isMember?: boolean;
    rewardUsdt?: number;
    reason?: string;
  }>;
  onRefreshInvites?: () => Promise<void>;
}

export const EarnScreen: React.FC<EarnScreenProps> = ({
  invitedFriends,
  referralCode,
  referredByCode,
  pendingReferralCode,
  isInsideTelegram,
  telegramId,
  telegramHandle,
  telegramBotUsername,
  telegramAppShortName,
  isTelegramSynced,
  channelUsername,
  channelUrl,
  channelVerificationEnabled,
  channelTaskClaimed,
  tutorialVideoUrl,
  leaderboard,
  liveBtcPriceUsd = 68000,
  showBackButton = true,
  onBack,
  onOpenLeaderboard,
  onWithdrawUsdt,
  onClaimManualCode,
  onVerifyChannelTask,
  onRefreshInvites,
}) => {
  const { t, locale } = useI18n();
  const [copied, setCopied] = useState(false);
  const [sharedNotice, setSharedNotice] = useState('');
  const [manualCode, setManualCode] = useState(pendingReferralCode || '');
  const [claimStatus, setClaimStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [isClaiming, setIsClaiming] = useState(false);
  const [isRefreshingInvites, setIsRefreshingInvites] = useState(false);
  const [hasOpenedChannel, setHasOpenedChannel] = useState(false);
  const [isVerifyingChannel, setIsVerifyingChannel] = useState(false);
  const [channelTaskStatus, setChannelTaskStatus] = useState<{ ok: boolean; text: string } | null>(
    null
  );
  const tutorialStorageKey = `gw_usdt_tutorial_watched_${telegramId || 'default'}`;
  const [showTutorialModal, setShowTutorialModal] = useState(false);
  const [tutorialWatched, setTutorialWatched] = useState<boolean>(() => {
    try {
      return typeof window !== 'undefined' && window.localStorage.getItem(tutorialStorageKey) === '1';
    } catch {
      return false;
    }
  });

  React.useEffect(() => {
    try {
      setTutorialWatched(
        typeof window !== 'undefined' && window.localStorage.getItem(tutorialStorageKey) === '1'
      );
    } catch {
      setTutorialWatched(false);
    }
  }, [tutorialStorageKey]);

  const handleMarkTutorialWatched = React.useCallback(() => {
    setTutorialWatched(true);
    try {
      window.localStorage.setItem(tutorialStorageKey, '1');
    } catch {
      // ignore storage errors
    }
  }, [tutorialStorageKey]);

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
      : +(poolUsd / effectiveBtcPrice).toFixed(4);

  const effectiveCode =
    referralCode || (telegramId ? buildTelegramReferralCode(telegramId) : '');
  const hasInviteLink = Boolean(effectiveCode);

  const inviteLink = effectiveCode
    ? getInviteLink(effectiveCode, {
        botUsername: telegramBotUsername,
        appShortName: telegramAppShortName,
      })
    : '';

  const shareMessage = t('earn.shareMessage');
  const telegramShareHref = inviteLink ? buildTelegramShareUrl(inviteLink, shareMessage) : '';

  const maxFriends = 15;
  const totalInvited = invitedFriends.length;
  const count = Math.min(maxFriends, totalInvited);
  const remainingUsdt = Math.max(0, (maxFriends - count) * 10);
  const progressPct = (count / maxFriends) * 100;

  const copyTimerRef = React.useRef<number | null>(null);
  const linkTextRef = React.useRef<HTMLDivElement | null>(null);

  const handleCopy = async () => {
    if (!hasInviteLink || !inviteLink) return;
    const ok = await copyTextToClipboard(inviteLink);
    triggerHaptic(ok ? 'success' : 'warning');
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);

    if (ok) {
      setCopied(true);
      setSharedNotice(t('earn.linkCopied'));
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        setSharedNotice('');
      }, 2000);
    } else {
      if (linkTextRef.current && typeof window !== 'undefined') {
        const range = document.createRange();
        range.selectNodeContents(linkTextRef.current);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
      setSharedNotice(t('earn.tapHoldLink'));
      copyTimerRef.current = window.setTimeout(() => setSharedNotice(''), 3000);
    }
  };

  const handleInviteFriends = async () => {
    if (!hasInviteLink) return;
    triggerHaptic('medium');
    const result = await shareViaTelegramOrBrowser(inviteLink, shareMessage);
    if (result === 'copied') {
      setSharedNotice(t('earn.inviteCopiedToast'));
      setTimeout(() => setSharedNotice(''), 2500);
    }
  };

  const handleManualClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim() || isClaiming) return;
    setIsClaiming(true);
    setClaimStatus(null);
    const res = await onClaimManualCode(manualCode.trim());
    setIsClaiming(false);
    if (res.claimed) {
      triggerHaptic('success');
      setClaimStatus({
        ok: true,
        text: `+10 USDT credited! Referred by ${res.referrerName || 'your friend'}.`,
      });
      setManualCode('');
    } else {
      triggerHaptic('error');
      setClaimStatus({ ok: false, text: res.reason || 'Could not claim referral code.' });
    }
  };

  const cleanChannelUsername = (channelUsername || '').replace(/^@/, '').trim();
  const resolvedChannelUrl =
    channelUrl ||
    (cleanChannelUsername ? `https://t.me/${encodeURIComponent(cleanChannelUsername)}` : '');
  const displayInviteLink = inviteLink.replace(/^https?:\/\//, '');

  const handleOpenChannel = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!resolvedChannelUrl) {
      e.preventDefault();
      return;
    }
    triggerHaptic('light');
    setHasOpenedChannel(true);
    setChannelTaskStatus(null);
    const tg = getTelegramWebApp();
    if (tg?.openTelegramLink && tg.initData) {
      e.preventDefault();
      tg.openTelegramLink(resolvedChannelUrl);
    }
  };

  const handleVerifyChannelTask = async () => {
    if (isVerifyingChannel || channelTaskClaimed) return;
    setIsVerifyingChannel(true);
    setChannelTaskStatus(null);
    const res = await onVerifyChannelTask();
    setIsVerifyingChannel(false);

    if (res.claimed) {
      triggerHaptic('success');
      setChannelTaskStatus({
        ok: true,
        text: `+${res.rewardUsdt ?? 10} USDT credited to your wallet!`,
      });
    } else if (res.alreadyClaimed) {
      triggerHaptic('success');
      setChannelTaskStatus({
        ok: true,
        text: 'Channel task reward (+10 USDT) already claimed.',
      });
    } else {
      triggerHaptic('error');
      setChannelTaskStatus({
        ok: false,
        text: res.reason || 'Join the Telegram channel first, then verify.',
      });
    }
  };

  return (
    <div className="space-y-4 pb-24 lg:pb-8">
      {showBackButton && (
        <div className="flex items-center">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-full bg-black/[0.06] hover:bg-black/[0.1] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] text-[#111827] dark:text-slate-100 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
            <span>{t('common.back')}</span>
          </button>
        </div>
      )}

      {/* Referral Program Hero Card */}
      <section className="relative overflow-hidden rounded-[22px] bg-gradient-to-br from-[#4B3D78] via-[#6CC6C2] to-[#E94AD6] dark:from-[#2F323A] dark:via-[#252A36] dark:to-[#171920] p-5 text-white border border-white/65 dark:border-white/[0.16] ring-1 ring-inset ring-white/45 dark:ring-white/[0.08] shadow-[0_16px_38px_-14px_rgba(62,34,114,0.34)] dark:shadow-[0_18px_40px_-14px_rgba(0,0,0,0.65)]">
        <SilverWavePattern />
        <PlatinumWavePattern />

        <div className="relative flex items-center justify-between">
          <span className="text-[14px] text-white/90 dark:text-slate-300/85 font-medium drop-shadow-[0_1px_4px_rgba(30,20,56,0.22)]">{t('earn.heroTitle')}</span>
          <Users className="w-5 h-5 text-white/90 dark:text-slate-300/80" />
        </div>

        <div className="relative mt-2 font-display text-[34px] font-bold tracking-tight leading-none tabular-nums text-white drop-shadow-[0_2px_10px_rgba(32,20,66,0.22)]">
          +10 USDT
        </div>
        <div className="relative mt-1.5 text-[14.5px] text-white/90 dark:text-slate-300/90 drop-shadow-[0_1px_3px_rgba(30,20,56,0.18)]">
          {t('earn.heroSub')}
        </div>

        <div className="relative mt-4 h-1.5 w-full rounded-full bg-white/25 dark:bg-white/15 overflow-hidden">
          <div
            className="h-full rounded-full bg-white transition-all duration-300"
            style={{ width: `${Math.max(4, progressPct)}%` }}
          />
        </div>

        <div className="relative mt-2 flex items-center justify-between gap-2 text-[13px] text-white/90 dark:text-slate-300/85 tabular-nums drop-shadow-[0_1px_3px_rgba(30,20,56,0.18)]">
          <span>
            {totalInvited >= maxFriends
              ? t('earn.friendsQualified', { total: totalInvited, count, max: maxFriends })
              : t('earn.friendsProgress', { count, max: maxFriends })}
          </span>
          <span className="text-end">
            {totalInvited >= maxFriends ? t('earn.keepInviting') : t('earn.usdtToGo', { amount: remainingUsdt })}
          </span>
        </div>
      </section>

      {/* Telegram Connection Status */}
      {isInsideTelegram && isTelegramSynced && (
        <section className="rounded-[18px] bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/25 px-4 py-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[13.5px] font-semibold text-emerald-900 dark:text-emerald-200 truncate">
              {t('earn.connectedToTg', { handle: telegramHandle || `@id${telegramId}` })}
            </div>
            <div className="text-[12px] text-emerald-700 dark:text-emerald-300/90 truncate">
              {t('earn.liveRefSync', { bot: telegramBotUsername })}
            </div>
          </div>
          <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
        </section>
      )}

      {/* Weekly Leaderboard Entry Card */}
      {onOpenLeaderboard && (
        <button
          type="button"
          onClick={onOpenLeaderboard}
          className="w-full text-start bg-white dark:bg-[#151B26] hover:bg-[#F8FAFC] dark:hover:bg-[#1A2130] rounded-[20px] p-4 shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07] flex items-center justify-between gap-3 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-full bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Trophy className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-[15px] font-semibold text-[#111827] dark:text-slate-100 truncate">
                {t('earn.weeklyLeaderboard')}
              </div>
              <div className="text-[12.5px] text-[#6B7280] dark:text-slate-400 truncate tabular-nums">
                {t('lb.inBtc', { usd: poolUsd.toLocaleString(locale), btc: poolBtcEstimate.toFixed(4) })} ·{' '}
                {leaderboard?.myRank
                  ? t('earn.yourRank', { rank: leaderboard.myRank })
                  : t('earn.resetsMonday')}
              </div>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-[#9CA3AF] dark:text-slate-500 shrink-0 rtl:rotate-180" />
        </button>
      )}

      {/* Earn Task: Join Telegram Channel */}
      <section className="bg-white dark:bg-[#151B26] rounded-[20px] p-4 shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07] space-y-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                channelTaskClaimed
                  ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400'
                  : 'bg-[#EBF5FF] text-[#2393F8] dark:bg-[#2393F8]/15 dark:text-[#60B4FF]'
              }`}
            >
              {channelTaskClaimed ? (
                <Check className="w-5 h-5" />
              ) : (
                <Megaphone className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <div className="text-[15px] font-semibold text-[#111827] dark:text-slate-100">
                {channelTaskClaimed ? t('earn.tgChannel') : t('earn.joinChannel')}
              </div>
              <div className="text-[12.5px] text-[#6B7280] dark:text-slate-400 mt-0.5 leading-relaxed">
                {channelTaskClaimed
                  ? cleanChannelUsername
                    ? t('earn.channelClaimedDesc', { channel: cleanChannelUsername })
                    : t('earn.channelClaimedDescNoUser')
                  : cleanChannelUsername
                    ? t('earn.joinChannelDesc', { channel: cleanChannelUsername })
                    : t('earn.joinChannelDescNoUser')}
              </div>
            </div>
          </div>
          <span
            className={`text-[12.5px] font-semibold tabular-nums whitespace-nowrap shrink-0 pt-0.5 ${
              channelTaskClaimed
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-[#2393F8] dark:text-[#60B4FF]'
            }`}
          >
            {channelTaskClaimed ? t('earn.claimed10') : '+10.00 USDT'}
          </span>
        </div>

        {channelTaskClaimed ? (
          resolvedChannelUrl ? (
            <a
              href={resolvedChannelUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={handleOpenChannel}
              className="w-full min-h-[44px] px-4 rounded-xl bg-[#2393F8] hover:bg-[#1B84E3] active:scale-[0.99] text-white text-[13.5px] font-semibold inline-flex items-center justify-center gap-2 transition-all whitespace-nowrap"
            >
              <SendIcon className="w-4 h-4 shrink-0" />
              <span>{cleanChannelUsername ? `@${cleanChannelUsername}` : t('earn.joinChannelBtn')}</span>
              <ExternalLink className="w-3.5 h-3.5 opacity-85 shrink-0" />
            </a>
          ) : (
            <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200/70 dark:border-emerald-500/20 px-3.5 py-2.5 text-[12.5px] font-medium text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" />
              <span>{t('earn.channelCredited')}</span>
            </div>
          )
        ) : (
          <>
            {resolvedChannelUrl ? (
              <div className="grid grid-cols-2 gap-2.5">
                <a
                  href={resolvedChannelUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={handleOpenChannel}
                  className="min-h-[44px] px-4 rounded-xl bg-[#2393F8] hover:bg-[#1B84E3] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <span>{t('earn.joinChannelBtn')}</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                </a>
                <button
                  type="button"
                  disabled={isVerifyingChannel}
                  onClick={() => void handleVerifyChannelTask()}
                  className={`min-h-[44px] px-4 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap ${
                    hasOpenedChannel
                      ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      : 'bg-[#EBF5FF] hover:bg-[#DBEAFE] text-[#2393F8] dark:bg-[#2393F8]/15 dark:hover:bg-[#2393F8]/25 dark:text-[#60B4FF]'
                  }`}
                >
                  <span>{isVerifyingChannel ? t('common.checking') : t('earn.verifyClaimBtn')}</span>
                </button>
              </div>
            ) : (
              <div className="rounded-xl bg-[#F8FAFC] dark:bg-[#0D121B] border border-black/[0.05] dark:border-white/[0.07] px-3 py-2 text-[12px] text-[#6B7280] dark:text-slate-400">
                Channel not connected yet. Set <span className="font-mono text-[#111827] dark:text-slate-200">TELEGRAM_CHANNEL_USERNAME</span> and make{' '}
                <span className="font-semibold text-[#111827] dark:text-slate-200">@{telegramBotUsername}</span> an admin of your channel to enable verification.
              </div>
            )}

            {resolvedChannelUrl && !channelVerificationEnabled && (
              <p className="text-[11.5px] text-[#6B7280] dark:text-slate-400">
                Verification requires the Mini App inside Telegram with{' '}
                <span className="font-semibold text-[#111827] dark:text-slate-200">@{telegramBotUsername}</span> as channel admin.
              </p>
            )}

            {channelTaskStatus && (
              <p
                className={`text-xs font-medium ${
                  channelTaskStatus.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-rose-400'
                }`}
              >
                {channelTaskStatus.text}
              </p>
            )}
          </>
        )}
      </section>

      {/* Earn Task: Watch USDT Withdrawal Video Tutorial */}
      <section className="bg-white dark:bg-[#151B26] rounded-[20px] p-4 shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07] space-y-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                tutorialWatched
                  ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400'
                  : 'bg-[#EBF5FF] text-[#2393F8] dark:bg-[#2393F8]/15 dark:text-[#60B4FF]'
              }`}
            >
              {tutorialWatched ? (
                <Check className="w-5 h-5" />
              ) : (
                <PlayCircle className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <div className="text-[15px] font-semibold text-[#111827] dark:text-slate-100">
                {t('earn.watchTutorialTitle')}
              </div>
              <div className="text-[12.5px] text-[#6B7280] dark:text-slate-400 mt-0.5 leading-relaxed">
                {t('earn.watchTutorialDesc')}
              </div>
            </div>
          </div>
          <span
            className={`text-[12.5px] font-semibold whitespace-nowrap shrink-0 pt-0.5 ${
              tutorialWatched
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-[#2393F8] dark:text-[#60B4FF]'
            }`}
          >
            {tutorialWatched ? t('earn.completed') : t('earn.guideBadge')}
          </span>
        </div>

        <div className={`grid gap-2.5 ${onWithdrawUsdt ? 'grid-cols-2' : 'grid-cols-1'}`}>
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setShowTutorialModal(true);
            }}
            className={`min-h-[44px] px-4 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              tutorialWatched
                ? 'bg-[#EBF5FF] hover:bg-[#DBEAFE] text-[#2393F8] dark:bg-[#2393F8]/15 dark:hover:bg-[#2393F8]/25 dark:text-[#60B4FF]'
                : 'bg-[#2393F8] hover:bg-[#1B84E3] text-white'
            }`}
          >
            <PlayCircle className="w-4 h-4 shrink-0" />
            <span>{tutorialWatched ? t('earn.rewatchTutorialBtn') : t('earn.watchTutorialBtn')}</span>
          </button>
          {onWithdrawUsdt && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                onWithdrawUsdt();
              }}
              className="min-h-[44px] px-4 rounded-xl bg-[#F4F6F9] hover:bg-[#E5E9F0] dark:bg-white/[0.07] dark:hover:bg-white/[0.12] text-[#111827] dark:text-slate-100 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>{t('earn.withdrawUsdtBtn')}</span>
              <ChevronRight className="w-3.5 h-3.5 shrink-0 rtl:rotate-180" />
            </button>
          )}
        </div>
      </section>

      {/* Invite Link Card */}
      <section className="bg-white dark:bg-[#151B26] rounded-[20px] p-4 shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[13.5px] font-semibold text-[#111827] dark:text-slate-100">
            {t('earn.yourReferralLink')}
          </span>
          <span className="text-[12px] text-[#6B7280] dark:text-slate-400 truncate" dir="ltr">
            @{telegramBotUsername}
          </span>
        </div>

        <div className="flex items-center gap-2 min-h-[48px] ps-3.5 pe-1.5 py-1.5 rounded-xl bg-[#F4F6F9] dark:bg-[#0D121B] border border-black/[0.05] dark:border-white/[0.08]">
          <div
            ref={linkTextRef}
            onClick={() => void handleCopy()}
            title={inviteLink}
            dir="ltr"
            className="flex-1 min-w-0 truncate text-[13px] font-mono text-[#111827] dark:text-slate-100 cursor-pointer select-all"
          >
            {displayInviteLink || t('earn.generatingLink')}
          </div>
          <button
            type="button"
            onClick={() => void handleCopy()}
            disabled={!hasInviteLink}
            className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 ${
              copied
                ? 'bg-emerald-600 text-white'
                : 'bg-[#2393F8] hover:bg-[#1B84E3] text-white'
            }`}
            aria-label={t('earn.copyLink')}
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 shrink-0" />
                <span>{t('common.copied')}</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 shrink-0" />
                <span>{t('common.copy')}</span>
              </>
            )}
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 text-[12px] text-[#6B7280] dark:text-slate-400">
          <span className="truncate">
            {t('earn.inviteCode')} <span aria-hidden="true">·</span>{' '}
            <span className="font-mono text-[#111827] dark:text-slate-200" dir="ltr">{effectiveCode || '—'}</span>
          </span>
          {copied && (
            <span className="font-medium text-emerald-600 dark:text-emerald-400 whitespace-nowrap shrink-0">
              {t('earn.readyToShare')}
            </span>
          )}
        </div>
      </section>

      {/* Claim Friend's Code Box */}
      {!referredByCode ? (
        <section className="bg-white dark:bg-[#151B26] rounded-[20px] p-4 shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07]">
          <form onSubmit={handleManualClaim} className="space-y-2.5">
            <label htmlFor="manual-ref-code" className="block text-[13px] font-medium text-[#6B7280] dark:text-slate-400">
              {t('earn.haveFriendCode')}
            </label>
            <div className="flex gap-2">
              <input
                id="manual-ref-code"
                type="text"
                dir="ltr"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder="ref_tg_..."
                className="flex-1 min-w-0 h-10 px-3 rounded-xl border border-black/[0.08] dark:border-white/[0.1] bg-[#F8FAFC] dark:bg-[#0D121B] text-sm font-mono text-[#111827] dark:text-slate-100 placeholder:text-[#9CA3AF] dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#2393F8]"
              />
              <button
                type="submit"
                disabled={!manualCode.trim() || isClaiming}
                className="h-10 px-4 rounded-xl bg-[#EBF5FF] hover:bg-[#DBEAFE] dark:bg-[#2393F8]/15 dark:hover:bg-[#2393F8]/25 disabled:opacity-50 text-[#2393F8] dark:text-[#60B4FF] text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                {isClaiming ? t('earn.claiming') : t('home.claim10Usdt')}
              </button>
            </div>
            {claimStatus && (
              <p className={`text-xs font-medium ${claimStatus.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-rose-400'}`}>
                {claimStatus.text}
              </p>
            )}
          </form>
        </section>
      ) : (
        <div className="px-1 flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
          <Sparkles className="w-3.5 h-3.5" />
          <span>{t('earn.joinedWithCode', { code: referredByCode })}</span>
        </div>
      )}

      {/* Your Invites */}
      <section className="space-y-2">
        <div className="px-1 flex items-center justify-between">
          <h3 className="text-[14px] font-semibold text-[#6B7280] dark:text-slate-400 tabular-nums">
            {t('earn.yourInvites', { count: invitedFriends.length })}
          </h3>
          {onRefreshInvites && isInsideTelegram && (
            <button
              type="button"
              disabled={isRefreshingInvites}
              onClick={async () => {
                if (isRefreshingInvites) return;
                setIsRefreshingInvites(true);
                try {
                  await onRefreshInvites();
                } finally {
                  setIsRefreshingInvites(false);
                }
              }}
              className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-[#2393F8] hover:text-[#1B84E3] disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingInvites ? 'animate-spin' : ''}`} />
              <span>{isRefreshingInvites ? t('common.checking') : t('common.refresh')}</span>
            </button>
          )}
        </div>

        <div className="bg-white dark:bg-[#151B26] rounded-[20px] shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07] overflow-hidden">
          {invitedFriends.length === 0 ? (
            <div className="py-6 px-4 text-center text-[14.5px] text-[#9CA3AF] dark:text-slate-500">
              {t('earn.noInvitesYet')}
            </div>
          ) : (
            <div className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
              {invitedFriends.map((friend) => (
                <div key={friend.id} className="px-4 py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-[#EBF5FF] dark:bg-[#2393F8]/15 text-[#2393F8] dark:text-[#60B4FF] font-semibold text-sm flex items-center justify-center">
                      {friend.name.charAt(0).toUpperCase()}
                    </div>
                    <div>
                      <div className="text-[14.5px] font-semibold text-[#111827] dark:text-slate-100">{friend.name}</div>
                      <div className="text-[12.5px] text-[#6B7280] dark:text-slate-400" dir="ltr">{friend.username}</div>
                    </div>
                  </div>
                  <div className="text-[14.5px] font-semibold text-[#16A34A] dark:text-emerald-400 tabular-nums">
                    +{(friend.rewardUsdt && friend.rewardUsdt > 0 ? friend.rewardUsdt : 10).toFixed(2)} USDT
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* How it works */}
      <section className="bg-white dark:bg-[#151B26] rounded-[20px] p-4 shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07]">
        <h3 className="text-[14px] font-semibold text-[#6B7280] dark:text-slate-400 mb-3.5">{t('earn.howItWorks')}</h3>
        <div className="space-y-3.5">
          {[
            t('earn.step1'),
            t('earn.step2', { bot: telegramBotUsername }),
            t('earn.step3'),
          ].map((stepText, idx) => (
            <div key={idx} className="flex items-center gap-3">
              <span className="w-7 h-7 rounded-full bg-[#EBF5FF] dark:bg-[#2393F8]/15 text-[#2393F8] dark:text-[#60B4FF] text-[13px] font-bold flex items-center justify-center shrink-0">
                {idx + 1}
              </span>
              <span className="text-[15px] text-[#111827] dark:text-slate-100 font-medium">{stepText}</span>
            </div>
          ))}
        </div>
      </section>

      {sharedNotice && (
        <div className="text-center text-xs font-medium text-[#2393F8]">{sharedNotice}</div>
      )}

      {isInsideTelegram ? (
        <button
          type="button"
          onClick={handleInviteFriends}
          className="w-full h-[52px] rounded-[14px] bg-[#2393F8] hover:bg-[#1B84E3] active:scale-[0.99] text-white font-semibold text-[16px] transition-all cursor-pointer shadow-sm inline-flex items-center justify-center gap-2"
        >
          <SendIcon className="w-4 h-4" />
          <span>{t('earn.inviteFriendsTg')}</span>
        </button>
      ) : (
        <div className="grid grid-cols-2 gap-2.5">
          <a
            href={telegramShareHref}
            target="_blank"
            rel="noopener noreferrer"
            className="h-[52px] rounded-[14px] bg-[#2393F8] hover:bg-[#1B84E3] active:scale-[0.99] text-white font-semibold text-[15px] transition-all shadow-sm inline-flex items-center justify-center gap-2"
          >
            <SendIcon className="w-4 h-4" />
            <span>{t('earn.sendInTg')}</span>
          </a>
          <button
            type="button"
            onClick={handleCopy}
            className="h-[52px] rounded-[14px] bg-white hover:bg-slate-50 dark:bg-[#151B26] dark:hover:bg-[#1C2434] border border-black/[0.08] dark:border-white/[0.08] text-[#111827] dark:text-slate-100 font-semibold text-[15px] transition-all cursor-pointer inline-flex items-center justify-center gap-2"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" /> : <Copy className="w-4 h-4" />}
            <span>{copied ? t('common.copied') : t('earn.copyLink')}</span>
          </button>
        </div>
      )}
      <UsdtTutorialModal
        open={showTutorialModal}
        videoUrl={tutorialVideoUrl}
        watched={tutorialWatched}
        onClose={() => setShowTutorialModal(false)}
        onMarkWatched={handleMarkTutorialWatched}
        onWithdrawUsdt={onWithdrawUsdt}
      />
    </div>
  );
};
