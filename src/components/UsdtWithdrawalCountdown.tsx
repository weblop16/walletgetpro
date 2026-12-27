import React, { useEffect, useState } from 'react';
import { ChevronRight, Clock } from 'lucide-react';
import { AssetIcon } from './AssetIcons';
import { useI18n } from '../i18n';

export const USDT_WITHDRAWAL_OPEN_AT = Date.UTC(2026, 11, 30, 0, 0, 0, 0);

export interface UsdtCountdownParts {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  ended: boolean;
}

export function getUsdtCountdownParts(targetMs: number, nowMs: number): UsdtCountdownParts {
  const diff = Math.max(0, targetMs - nowMs);
  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  return { days, hours, minutes, seconds, ended: diff === 0 };
}

export function useUsdtCountdown(active = true): UsdtCountdownParts {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!active) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [active]);

  return getUsdtCountdownParts(USDT_WITHDRAWAL_OPEN_AT, nowMs);
}

const UsdtClockBadgeIcon: React.FC<{ size?: number }> = ({ size = 38 }) => (
  <span className="relative inline-flex items-center justify-center shrink-0">
    <AssetIcon assetId="usdt" size={size} />
    <span
      aria-hidden="true"
      className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-white dark:bg-[#151B26] border border-[#26A17B]/35 shadow-xs flex items-center justify-center"
    >
      <Clock className="w-2.5 h-2.5 text-[#26A17B] dark:text-emerald-400" />
    </span>
  </span>
);

export const UsdtWithdrawalCountdownCard: React.FC<{ countdown: UsdtCountdownParts }> = ({
  countdown,
}) => {
  const { t } = useI18n();
  if (countdown.ended) return null;

  return (
    <div className="rounded-[18px] bg-[#ECFDF5] dark:bg-emerald-500/10 border border-[#26A17B]/20 dark:border-emerald-400/25 p-4 space-y-3">
      <div className="flex items-center justify-center gap-2 text-[12.5px] font-semibold text-[#177A5C] dark:text-emerald-300">
        <UsdtClockBadgeIcon size={24} />
        <span>{t('send.opensDec30')}</span>
      </div>
      <div className="grid grid-cols-4 gap-2" dir="ltr">
        {[
          { value: countdown.days, label: t('raffle.days') },
          { value: countdown.hours, label: t('raffle.hrs') },
          { value: countdown.minutes, label: t('raffle.min') },
          { value: countdown.seconds, label: t('raffle.sec') },
        ].map((unit) => (
          <div
            key={unit.label}
            className="rounded-xl bg-white dark:bg-[#151B26] border border-black/[0.04] dark:border-white/[0.07] py-2.5 text-center shadow-xs"
          >
            <div className="text-[20px] font-bold leading-none text-[#111827] dark:text-slate-100 tabular-nums">
              {String(unit.value).padStart(2, '0')}
            </div>
            <div className="mt-1 text-[10.5px] font-medium uppercase tracking-wide text-[#6B7280] dark:text-slate-400">
              {unit.label}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

interface UsdtWithdrawalCountdownBannerProps {
  onClick: () => void;
}

export const UsdtWithdrawalCountdownBanner: React.FC<UsdtWithdrawalCountdownBannerProps> = ({
  onClick,
}) => {
  const { t } = useI18n();
  const countdown = useUsdtCountdown(true);
  if (countdown.ended) return null;

  const pad = (n: number) => String(n).padStart(2, '0');

  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full rounded-[20px] bg-gradient-to-r from-[#ECFDF5] via-[#F0FDF9] to-[#E6FAF3] dark:from-[#0D211C] dark:via-[#102620] dark:to-[#0C1E19] border border-[#26A17B]/25 dark:border-emerald-400/25 shadow-[0_6px_18px_rgba(38,161,123,0.1)] dark:shadow-none px-3.5 py-3 flex items-center justify-between gap-3 text-start active:scale-[0.99] transition-transform cursor-pointer"
    >
      <div className="flex items-center gap-3 min-w-0">
        <UsdtClockBadgeIcon size={38} />
        <div className="min-w-0">
          <div className="text-[14px] font-bold text-[#111827] dark:text-slate-100 truncate">
            {t('send.usdtOpeningTitle')}
          </div>
          <div className="text-[11.5px] font-medium text-[#177A5C] dark:text-emerald-300/90 truncate">
            {t('send.opensDec30')}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <div
          dir="ltr"
          className="px-2.5 py-1.5 rounded-xl bg-white/90 dark:bg-[#151B26] border border-[#26A17B]/20 dark:border-emerald-400/25 text-[12.5px] font-bold text-[#111827] dark:text-emerald-200 tabular-nums shadow-2xs"
        >
          {pad(countdown.days)}d:{pad(countdown.hours)}h:{pad(countdown.minutes)}m:{pad(countdown.seconds)}s
        </div>
        <ChevronRight className="w-4 h-4 text-[#26A17B] dark:text-emerald-400 rtl:rotate-180" />
      </div>
    </button>
  );
};
