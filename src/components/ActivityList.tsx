import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Gift, Users, X } from 'lucide-react';
import { ASSETS, formatCryptoAmount, formatFiat } from '../data/assets';
import { AssetConfig, AssetId, CurrencyCode, WalletTransaction } from '../types/wallet';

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
  const [selectedTx, setSelectedTx] = useState<WalletTransaction | null>(null);
  const visibleTransactions = [...transactions].sort((a, b) => b.timestamp - a.timestamp);

  return (
    <div className="space-y-2.5 pb-24">
      <h2 className="px-1 text-[14.5px] font-medium text-[#6B7280]">Activity</h2>

      <div className="bg-white rounded-[20px] shadow-[0_1px_3px_rgba(16,24,40,0.05)] border border-black/[0.04] divide-y divide-black/[0.05] overflow-hidden">
        {visibleTransactions.length === 0 ? (
          <div className="py-10 px-4 text-center text-sm text-[#6B7280]">
            No wallet activity yet.
          </div>
        ) : (
          visibleTransactions.map((tx) => {
            const isCredit = tx.type !== 'send';
            const asset = assetsMap[tx.assetId];
            const d = new Date(tx.timestamp);
            const timeStr = d.toLocaleTimeString('en-US', {
              hour: '2-digit',
              minute: '2-digit',
              hour12: false,
            });
            const dateStr = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

            return (
              <button
                key={tx.id}
                type="button"
                onClick={() => setSelectedTx(tx)}
                className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-[#F8FAFC] transition-colors text-left cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${
                      tx.type === 'bonus' || tx.type === 'referral'
                        ? 'bg-emerald-50 text-emerald-600'
                        : tx.type === 'receive'
                        ? 'bg-[#EBF5FF] text-[#2393F8]'
                        : 'bg-slate-100 text-slate-700'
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
                    <div className="text-[15.5px] font-semibold text-[#111827] truncate">
                      {tx.title}
                    </div>
                    <div className="text-[12.5px] text-[#6B7280] tabular-nums">
                      {timeStr} · {dateStr}
                    </div>
                  </div>
                </div>
                <div
                  className={`text-[15px] font-semibold tabular-nums whitespace-nowrap ${
                    isCredit ? 'text-[#16A34A]' : 'text-[#111827]'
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
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setSelectedTx(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold text-[#111827]">{selectedTx.title}</h3>
              <button
                type="button"
                onClick={() => setSelectedTx(null)}
                className="w-8 h-8 rounded-full bg-slate-100 flex items-center justify-center text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div
              className={`text-2xl font-bold tabular-nums ${
                selectedTx.type !== 'send' ? 'text-[#16A34A]' : 'text-[#111827]'
              }`}
            >
              {selectedTx.type !== 'send' ? '+' : '-'}
              {formatCryptoAmount(selectedTx.amount, selectedTx.assetId)}{' '}
              {assetsMap[selectedTx.assetId].symbol}
            </div>
            <div className="text-sm text-[#6B7280] tabular-nums">
              {formatFiat(selectedTx.amount * assetsMap[selectedTx.assetId].priceUsd, currency)}
            </div>

            <div className="rounded-2xl bg-[#F8FAFC] p-4 space-y-2.5 text-sm border border-black/[0.04]">
              <div className="flex justify-between">
                <span className="text-[#6B7280]">Status</span>
                <span className="font-semibold text-emerald-600">{selectedTx.status}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6B7280]">Network</span>
                <span className="font-medium text-[#111827]">
                  {assetsMap[selectedTx.assetId].network}
                </span>
              </div>
              {selectedTx.address && (
                <div className="flex justify-between gap-4">
                  <span className="text-[#6B7280]">
                    {selectedTx.type === 'referral' ? 'Referral' : 'Address'}
                  </span>
                  <span className="font-mono text-xs text-[#111827] truncate max-w-[200px]">
                    {selectedTx.address}
                  </span>
                </div>
              )}
              {selectedTx.fee !== undefined && (
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">Fee</span>
                  <span className="font-medium text-[#111827] tabular-nums">
                    {selectedTx.fee} {assetsMap[selectedTx.assetId].symbol}
                  </span>
                </div>
              )}
              <div className="flex justify-between gap-4">
                <span className="text-[#6B7280]">Hash</span>
                <span className="font-mono text-xs text-[#111827] truncate max-w-[200px]">
                  {selectedTx.txHash}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
