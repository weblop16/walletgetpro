import React from 'react';
import { motion, AnimatePresence } from 'motion/react';

interface WelcomeBonusSheetProps {
  open: boolean;
  amount: number;
  onInviteFriends: () => void;
  onDismiss: () => void;
}

export const WelcomeBonusSheet: React.FC<WelcomeBonusSheetProps> = ({
  open,
  amount,
  onInviteFriends,
  onDismiss,
}) => {
  const formattedAmount = amount.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={onDismiss}
        >
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#151B26] rounded-t-[24px] sm:rounded-[24px] px-6 pt-3 pb-7 pb-safe shadow-2xl border-t sm:border border-black/[0.04] dark:border-white/[0.08] text-center"
          >
            <div className="w-10 h-1 bg-slate-200 dark:bg-white/15 rounded-full mx-auto mb-5" />

            <h2 className="font-display text-[22px] font-bold text-[#111827] dark:text-slate-100">
              Welcome bonus received
            </h2>

            <div className="mt-3 text-[34px] font-bold tracking-tight text-[#16A34A] dark:text-emerald-400 tabular-nums">
              {formattedAmount} USDT
            </div>

            <p className="mt-2.5 text-[15px] text-[#6B7280] dark:text-slate-400">
              The bonus has been added to your balance.
            </p>

            <button
              type="button"
              onClick={onInviteFriends}
              className="mt-1.5 text-[15px] text-[#2393F8] font-medium hover:underline cursor-pointer"
            >
              Invite 15 friends to earn up to 150 USDT more.
            </button>

            <div className="mt-6 space-y-2.5">
              <button
                type="button"
                onClick={onInviteFriends}
                className="w-full h-[50px] rounded-[14px] bg-[#2393F8] hover:bg-[#1B84E3] active:scale-[0.99] text-white font-semibold text-[16px] transition-all cursor-pointer"
              >
                Invite friends
              </button>

              <button
                type="button"
                onClick={onDismiss}
                className="w-full h-11 rounded-[12px] text-[15px] font-medium text-[#6B7280] dark:text-slate-400 hover:text-[#111827] dark:hover:text-slate-100 hover:bg-slate-50 dark:hover:bg-white/[0.05] transition-colors cursor-pointer"
              >
                Maybe later
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
