import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Check, Clock, Copy, ExternalLink, Gift, Users, X } from 'lucide-react';
import { ASSETS, formatCryptoAmount, formatFiat } from '../data/assets';
import { AssetConfig, AssetId, CurrencyCode, WalletTransaction } from '../types/wallet';
import { copyTextToClipboard, triggerHaptic } from '../utils/telegram';
import { useI18n } from '../i18n';

interface ActivityListProps {
  transactions: WalletTransaction[];
  assetsMap?: Record<AssetId, AssetConfig>;
  currency: CurrencyCode;
  hideBalances: boolean;
}

export const ActivityList: React.FC<ActivityListProps> = ({
  transactions,
  assetsMap = ASSETS,
  currency,
  hideBalances,
}) => {
  const { t, locale } = useI18n();
  const [selectedTx, setSelectedTx] = useState<WalletTransaction | null>(null);
  const [copiedHash, setCopiedHash] = useState(false);
  const visibleTransactions = [...transactions].sort((a, b) => b.timestamp - a.timestamp);

  const handleCopyHash = async (hash: string) => {
    const ok = await copyTextToClipboard(hash);
    triggerHaptic(ok ? 'success' : 'warning');
    if (ok) {
      setCopiedHash(true);
      window.setTimeout(() => setCopiedHash(false), 1800);
    }
  };

  return (
    <div className="space-y-2.5 pb-24">
      <h2 className="px-1 text-[14.5px] font-medium text-[#6B7280] dark:text-slate-400">
        {t('activity.title')}
      </h2>

      <div className="bg-white dark:bg-[#151B26] rounded-[20px] shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07] divide-y divide-black/[0.05] dark:divide-white/[0.06] overflow-hidden">
        {visibleTransactions.length === 0 ? (
          <div className="py-10 px-4 text-center text-sm text-[#6B7280] dark:text-slate-400">
            {t('activity.empty')}
          </div>
        ) : (
          visibleTransactions.map((tx) => {
            const isCredit = tx.type !== 'send';
            const asset = assetsMap[tx.assetId];
            const d = new Date(tx.timestamp);
            const timeStr = d.toLocaleTimeString(locale, {
              hour: '2-digit',
              minute: '2-digit',
              hour12: false,
            });
            const dateStr = d.toLocaleDateString(locale, { month: 'short', day: 'numeric' });

            return (
              <button
                key={tx.id}
                type="button"
                onClick={() => setSelectedTx(tx)}
                className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-[#F8FAFC] dark:hover:bg-white/[0.04] transition-colors text-left cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                      tx.status === 'Pending'
                        ? 'bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400'
                        : tx.type === 'bonus' || tx.type === 'referral'
                        ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                        : tx.type === 'receive'
                        ? 'bg-[#EBF5FF] dark:bg-[#2393F8]/15 text-[#2393F8] dark:text-[#60B4FF]'
                        : 'bg-slate-100 dark:bg-white/[0.08] text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {tx.status === 'Pending' ? (
                      <Clock className="w-5 h-5" />
                    ) : tx.type === 'bonus' ? (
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
                    <div className="text-[15.5px] font-semibold text-[#111827] dark:text-slate-100 truncate">
                      {tx.title}
                    </div>
                    <div className="text-[12.5px] text-[#6B7280] dark:text-slate-400 tabular-nums">
                      {timeStr} · {dateStr}
                      {tx.status === 'Pending' && (
                        <>
                          {' · '}
                          <span className="font-semibold text-amber-600 dark:text-amber-400">
                            {t('common.pending')}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
                <div
                  className={`text-[15px] font-semibold tabular-nums whitespace-nowrap ${
                    isCredit
                      ? 'text-[#16A34A] dark:text-emerald-400'
                      : 'text-[#111827] dark:text-slate-100'
                  }`}
                >
                  {hideBalances
                    ? '••••'
                    : `${isCredit ? '+' : '-'}${formatCryptoAmount(tx.amount, tx.assetId)} ${
                        asset.symbol
                      }`}
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* Transaction Detail Modal */}
      {selectedTx && (
        <div
          className="fixed inset-0 z-50 bg-black/40 dark:bg-black/65 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSelectedTx(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#151B26] border-t sm:border border-transparent dark:border-white/[0.08] rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-[#111827] dark:text-slate-100">
                {selectedTx.title}
              </h3>
              <button
                type="button"
                onClick={() => setSelectedTx(null)}
                className="w-8 h-8 rounded-full bg-slate-100 dark:bg-white/[0.08] flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              className={`text-2xl font-bold tabular-nums ${
                selectedTx.type !== 'send'
                  ? 'text-[#16A34A] dark:text-emerald-400'
                  : 'text-[#111827] dark:text-slate-100'
              }`}
            >
              {selectedTx.type !== 'send' ? '+' : '-'}
              {formatCryptoAmount(selectedTx.amount, selectedTx.assetId)}{' '}
              {assetsMap[selectedTx.assetId].symbol}
            </div>
            <div className="text-sm text-[#6B7280] dark:text-slate-400 tabular-nums">
              {formatFiat(selectedTx.amount * assetsMap[selectedTx.assetId].priceUsd, currency)}
            </div>

            <div className="rounded-2xl bg-[#F8FAFC] dark:bg-[#10151F] p-4 space-y-2.5 text-sm border border-black/[0.04] dark:border-white/[0.06]">
              <div className="flex justify-between">
                <span className="text-[#6B7280] dark:text-slate-400">{t('common.status')}</span>
                <span
                  className={`font-semibold ${
                    selectedTx.status === 'Pending'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {selectedTx.status === 'Pending'
                    ? t('common.pending')
                    : selectedTx.status === 'Confirmed'
                    ? t('common.confirmed')
                    : selectedTx.status}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6B7280] dark:text-slate-400">{t('common.network')}</span>
                <span className="font-medium text-[#111827] dark:text-slate-100">
                  {selectedTx.assetId === 'usdt'
                    ? 'USDT (TON Network)'
                    : assetsMap[selectedTx.assetId].network}
                </span>
              </div>
              {selectedTx.address && (
                <div className="flex justify-between gap-4">
                  <span className="text-[#6B7280] dark:text-slate-400">
                    {selectedTx.type === 'referral'
                      ? t('common.referral')
                      : selectedTx.id.startsWith('tx_gram_dep_') ||
                        selectedTx.id.startsWith('tx_bnb_dep_')
                      ? t('common.from')
                      : t('common.address')}
                  </span>
                  <span className="font-mono text-xs text-[#111827] dark:text-slate-100 truncate max-w-[200px]">
                    {selectedTx.address}
                  </span>
                </div>
              )}
              {selectedTx.fee !== undefined && (
                <div className="flex justify-between">
                  <span className="text-[#6B7280] dark:text-slate-400">{t('common.fee')}</span>
                  <span className="font-medium text-[#111827] dark:text-slate-100 tabular-nums">
                    {selectedTx.fee} {assetsMap[selectedTx.assetId].symbol}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between gap-3">
                <span className="text-[#6B7280] dark:text-slate-400">{t('common.hash')}</span>
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="font-mono text-xs text-[#111827] dark:text-slate-100 truncate max-w-[175px]">
                    {selectedTx.txHash}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyHash(selectedTx.txHash)}
                    className="p-1 rounded-md hover:bg-black/5 dark:hover:bg-white/10 text-[#6B7280] dark:text-slate-400 cursor-pointer shrink-0"
                    aria-label="Copy transaction hash"
                  >
                    {copiedHash ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>
            </div>

            {selectedTx.status === 'Pending' && (
              <div className="rounded-2xl bg-amber-50 dark:bg-amber-500/12 border border-amber-200 dark:border-amber-400/25 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2 leading-snug">
                <Clock className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                <span>
                  {selectedTx.assetId === 'usdt'
                    ? t('activity.pendingUsdtNote')
                    : t('activity.pendingGenericNote')}
                </span>
              </div>
            )}

            {selectedTx.id.startsWith('tx_gram_dep_') &&
              /^[a-fA-F0-9]{64}$/.test(selectedTx.txHash) && (
                <a
                  href={`https://tonviewer.com/transaction/${encodeURIComponent(selectedTx.txHash)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full h-11 rounded-2xl bg-[#EBF5FF] dark:bg-[#2393F8]/15 hover:bg-[#DBEAFE] dark:hover:bg-[#2393F8]/25 text-[#2393F8] dark:text-[#60B4FF] text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>{t('common.viewOnTonviewer')}</span>
                </a>
              )}

            {(selectedTx.id.startsWith('tx_bnb_dep_') ||
              selectedTx.id.startsWith('tx_bnb_send_')) &&
              /^0x[a-fA-F0-9]{64}$/.test(selectedTx.txHash) && (
                <a
                  href={`https://bscscan.com/tx/${encodeURIComponent(selectedTx.txHash)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full h-11 rounded-2xl bg-amber-50 dark:bg-amber-500/15 hover:bg-amber-100 dark:hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>{t('common.viewOnBscScan')}</span>
                </a>
              )}
          </div>
        </div>
      )}
    </div>
  );
};
