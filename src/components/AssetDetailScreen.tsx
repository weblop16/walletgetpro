import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowUp, Gift, Users } from 'lucide-react';
import { ASSETS, formatAssetPrice, formatCryptoAmount, formatFiat } from '../data/assets';
import {
  AssetConfig,
  AssetId,
  ChartTimeframe,
  CurrencyCode,
  PricePoint,
  WalletTransaction,
} from '../types/wallet';
import { fetchLiveAssetChart, LiveChartData } from '../services/marketDataService';
import { AssetIcon } from './AssetIcons';
import { AssetChart } from './AssetChart';
import { useI18n } from '../i18n';

interface AssetDetailScreenProps {
  assetId: AssetId;
  assetConfig?: AssetConfig;
  balance: number;
  currency: CurrencyCode;
  hideBalances: boolean;
  transactions: WalletTransaction[];
  showBackButton?: boolean;
  onBack: () => void;
  onSend: (assetId: AssetId) => void;
  onReceive: (assetId: AssetId) => void;
  onChartLoaded?: (assetId: AssetId, timeframe: ChartTimeframe, data: LiveChartData) => void;
}

export const AssetDetailScreen: React.FC<AssetDetailScreenProps> = ({
  assetId,
  assetConfig,
  balance,
  currency,
  hideBalances,
  transactions,
  showBackButton = true,
  onBack,
  onSend,
  onReceive,
  onChartLoaded,
}) => {
  const { t, locale } = useI18n();
  const asset = assetConfig || ASSETS[assetId];
  const [timeframe, setTimeframe] = useState<ChartTimeframe>('7D');
  const [hoveredPoint, setHoveredPoint] = useState<PricePoint | null>(null);
  const [liveChart, setLiveChart] = useState<{
    assetId: AssetId;
    timeframe: ChartTimeframe;
    points: PricePoint[];
    changePct: number;
  } | null>(null);
  const [isLoadingChart, setIsLoadingChart] = useState(false);

  useEffect(() => {
    setHoveredPoint(null);
  }, [assetId, timeframe]);

  useEffect(() => {
    let cancelled = false;
    setIsLoadingChart(true);

    fetchLiveAssetChart(assetId, timeframe, asset.priceUsd)
      .then((data) => {
        if (cancelled) return;
        setLiveChart({
          assetId,
          timeframe,
          points: data.points,
          changePct: data.changePct,
        });
        onChartLoaded?.(assetId, timeframe, data);
      })
      .catch(() => {
        // Fallback smoothly to current cached/static chart
      })
      .finally(() => {
        if (!cancelled) setIsLoadingChart(false);
      });

    return () => {
      cancelled = true;
    };
  }, [assetId, timeframe, asset.priceUsd]);

  const hasMatchingLive =
    liveChart && liveChart.assetId === assetId && liveChart.timeframe === timeframe;
  const chartPoints = hasMatchingLive ? liveChart.points : asset.charts[timeframe];
  const changePct = hasMatchingLive ? liveChart.changePct : asset.changes[timeframe];
  const isPositive = changePct >= 0;
  const displayedPrice = hoveredPoint ? hoveredPoint.price : asset.priceUsd;
  const fiatBalance = balance * asset.priceUsd;

  const assetTxs = transactions
    .filter((tx) => tx.assetId === assetId)
    .sort((a, b) => b.timestamp - a.timestamp);

  return (
    <div className="space-y-4 pb-8">
      {showBackButton && (
        <div className="flex items-center">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-black/[0.06] hover:bg-black/[0.1] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] text-[#111827] dark:text-slate-100 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
            <span>{t('common.back')}</span>
          </button>
        </div>
      )}

      {/* Price & Chart Card */}
      <section className="bg-white dark:bg-[#151B26] rounded-[20px] p-4 sm:p-5 shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07]">
        <div className="flex items-center gap-2.5">
          <AssetIcon assetId={assetId} size={30} />
          <h2 className="font-display text-[19px] font-semibold text-[#111827] dark:text-slate-100">{asset.name}</h2>
        </div>

        <div className="mt-2.5 flex items-baseline gap-2.5 flex-wrap">
          <span className="font-display text-[32px] font-bold tracking-tight text-[#111827] dark:text-slate-100 tabular-nums">
            {formatAssetPrice(displayedPrice, currency)}
          </span>
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded-md text-[13px] font-semibold tabular-nums ${
              isPositive
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400'
                : 'bg-red-50 text-red-700 dark:bg-rose-500/15 dark:text-rose-400'
            }`}
          >
            {isPositive ? '+' : ''}
            {changePct.toFixed(2)}%
          </span>
        </div>

        <div className="mt-4">
          <AssetChart
            points={chartPoints}
            isPositive={isPositive}
            currency={currency}
            timeframe={timeframe}
            isLoading={isLoadingChart && !hasMatchingLive}
            onTimeframeChange={setTimeframe}
            onHoverPoint={setHoveredPoint}
          />
        </div>
      </section>

      {/* Balance & Actions Card */}
      <section className="bg-white dark:bg-[#151B26] rounded-[20px] p-4 sm:p-5 shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07]">
        <div className="text-[13px] font-medium text-[#6B7280] dark:text-slate-400">{t('asset.yourBalance')}</div>
        <div className="mt-1 text-[26px] font-bold text-[#111827] dark:text-slate-100 tabular-nums leading-tight">
          {hideBalances ? '••••' : `${formatCryptoAmount(balance, assetId)} ${asset.symbol}`}
        </div>
        <div className="text-[14px] text-[#6B7280] dark:text-slate-400 tabular-nums mt-0.5">
          {formatFiat(fiatBalance, currency, hideBalances)}
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => onSend(assetId)}
            className="h-12 rounded-[14px] bg-[#F1F3F5] hover:bg-[#E5E8EC] dark:bg-[#1E2636] dark:hover:bg-[#263044] active:scale-[0.98] text-[#111827] dark:text-slate-100 text-[15px] font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer"
          >
            <ArrowUp className="w-4 h-4 text-[#2393F8]" />
            <span>{t('common.send')}</span>
          </button>
          <button
            type="button"
            onClick={() => onReceive(assetId)}
            className="h-12 rounded-[14px] bg-[#F1F3F5] hover:bg-[#E5E8EC] dark:bg-[#1E2636] dark:hover:bg-[#263044] active:scale-[0.98] text-[#111827] dark:text-slate-100 text-[15px] font-semibold flex items-center justify-center gap-2 transition-all cursor-pointer"
          >
            <ArrowDown className="w-4 h-4 text-[#2393F8]" />
            <span>{t('common.receive')}</span>
          </button>
        </div>
      </section>

      {/* Asset Specs Card */}
      <section className="bg-white dark:bg-[#151B26] rounded-[20px] px-4 sm:px-5 py-1 shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07] divide-y divide-black/[0.05] dark:divide-white/[0.06]">
        <div className="py-3.5 flex items-center justify-between text-[14.5px]">
          <span className="text-[#6B7280] dark:text-slate-400">{t('asset.price')}</span>
          <span className="font-semibold text-[#111827] dark:text-slate-100 tabular-nums">
            {formatAssetPrice(asset.priceUsd, currency)}
          </span>
        </div>
        <div className="py-3.5 flex items-center justify-between text-[14.5px]">
          <span className="text-[#6B7280] dark:text-slate-400">{t('common.network')}</span>
          <span className="font-semibold text-[#111827] dark:text-slate-100">{asset.network}</span>
        </div>
        <div className="py-3.5 flex items-center justify-between text-[14.5px]">
          <span className="text-[#6B7280] dark:text-slate-400">{t('asset.high24h')}</span>
          <span className="font-semibold text-[#111827] dark:text-slate-100 tabular-nums">
            {formatAssetPrice(asset.high24h, currency)}
          </span>
        </div>
        <div className="py-3.5 flex items-center justify-between text-[14.5px]">
          <span className="text-[#6B7280] dark:text-slate-400">{t('asset.low24h')}</span>
          <span className="font-semibold text-[#111827] dark:text-slate-100 tabular-nums">
            {formatAssetPrice(asset.low24h, currency)}
          </span>
        </div>
      </section>

      {/* Recent Activity */}
      <section className="space-y-2.5">
        <h3 className="px-1 text-[14px] font-semibold text-[#6B7280] dark:text-slate-400">{t('asset.recentActivity')}</h3>
        <div className="bg-white dark:bg-[#151B26] rounded-[20px] shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07] overflow-hidden">
          {assetTxs.length === 0 ? (
            <div className="py-8 px-4 text-center text-sm text-[#6B7280] dark:text-slate-400">
              {t('asset.noTx', { symbol: asset.symbol })}
            </div>
          ) : (
            <div className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
              {assetTxs.map((tx) => {
                const isCredit = tx.type !== 'send';
                const date = new Date(tx.timestamp);
                const timeStr = date.toLocaleTimeString(locale, {
                  hour: '2-digit',
                  minute: '2-digit',
                  hour12: false,
                });
                const dayStr = date.toLocaleDateString(locale, { month: 'short', day: 'numeric' });
                return (
                  <div key={tx.id} className="px-4 py-3.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                          tx.type === 'bonus' || tx.type === 'referral'
                            ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400'
                            : tx.type === 'receive'
                            ? 'bg-sky-50 text-[#2393F8] dark:bg-[#2393F8]/15 dark:text-[#60B4FF]'
                            : 'bg-slate-100 text-slate-700 dark:bg-white/[0.08] dark:text-slate-200'
                        }`}
                      >
                        {tx.type === 'bonus' ? (
                          <Gift className="w-5 h-5" />
                        ) : tx.type === 'referral' ? (
                          <Users className="w-5 h-5" />
                        ) : tx.type === 'receive' ? (
                          <ArrowDown className="w-5 h-5" />
                        ) : (
                          <ArrowUp className="w-5 h-5" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-[15px] font-semibold text-[#111827] dark:text-slate-100 truncate">
                          {tx.title}
                        </div>
                        <div className="text-[12.5px] text-[#6B7280] dark:text-slate-400 tabular-nums">
                          {timeStr} · {dayStr}
                        </div>
                      </div>
                    </div>
                    <div
                      className={`text-[15px] font-semibold tabular-nums whitespace-nowrap ${
                        isCredit ? 'text-[#16A34A] dark:text-emerald-400' : 'text-[#111827] dark:text-slate-100'
                      }`}
                    >
                      {hideBalances
                        ? '••••'
                        : `${isCredit ? '+' : '-'}${formatCryptoAmount(tx.amount, tx.assetId)} ${
                            ASSETS[tx.assetId].symbol
                          }`}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
