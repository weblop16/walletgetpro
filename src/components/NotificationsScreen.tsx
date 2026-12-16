import React from 'react';
import { ArrowDown, ArrowLeft, ArrowUp, Gift } from 'lucide-react';
import { WalletNotification } from '../types/wallet';

interface NotificationsScreenProps {
  notifications: WalletNotification[];
  showBackButton?: boolean;
  onBack: () => void;
}

function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(1, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(timestamp).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export const NotificationsScreen: React.FC<NotificationsScreenProps> = ({
  notifications,
  showBackButton = true,
  onBack,
}) => {
  return (
    <div className="space-y-4 pb-8">
      {showBackButton && (
        <div className="flex items-center">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-black/[0.06] dark:bg-white/[0.08] hover:bg-black/[0.1] dark:hover:bg-white/[0.14] text-[#111827] dark:text-slate-100 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
        </div>
      )}

      <div className="px-1 text-[14px] font-semibold text-[#6B7280] dark:text-slate-400">
        Today
      </div>

      <div className="bg-white dark:bg-[#151B26] rounded-[20px] shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07] divide-y divide-black/[0.05] dark:divide-white/[0.06] overflow-hidden">
        {notifications.length === 0 ? (
          <div className="py-10 px-4 text-center text-sm text-[#6B7280] dark:text-slate-400">
            No notifications yet.
          </div>
        ) : (
          notifications.map((item) => {
            const isCredit = item.type !== 'send';
            return (
              <div key={item.id} className="px-4 py-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-full bg-[#EBF5FF] dark:bg-[#2393F8]/15 text-[#2393F8] dark:text-[#60B4FF] flex items-center justify-center shrink-0">
                    {item.type === 'bonus' || item.type === 'referral' ? (
                      <Gift className="w-5 h-5" />
                    ) : item.type === 'receive' ? (
                      <ArrowDown className="w-5 h-5" />
                    ) : (
                      <ArrowUp className="w-5 h-5" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-[15px] font-semibold text-[#111827] dark:text-slate-100 truncate">
                      {item.title}
                    </div>
                    <div className="text-[12.5px] text-[#6B7280] dark:text-slate-400">
                      {formatRelativeTime(item.timestamp)}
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
                  {item.amountText}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
