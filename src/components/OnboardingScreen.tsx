import React, { useEffect, useState } from 'react';
import { Gift, X, ShieldCheck } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { GramDiamondLogo } from './AssetIcons';

interface OnboardingScreenProps {
  bonusClaimed?: boolean;
  telegramName?: string;
  telegramHandle?: string;
  isTelegramUser?: boolean;
  onCreateWallet: (profile?: { username?: string; handle?: string }) => void;
  onRestoreWallet: (username?: string) => void;
}

export const OnboardingScreen: React.FC<OnboardingScreenProps> = ({
  bonusClaimed = false,
  telegramName = '',
  telegramHandle = '',
  isTelegramUser = false,
  onCreateWallet,
  onRestoreWallet,
}) => {
  const [brandTitle, setBrandTitle] = useState<'Gram' | 'Wallet'>('Gram');
  const [isCreating, setIsCreating] = useState(false);
  const [showRestoreModal, setShowRestoreModal] = useState(false);
  const [recoveryPhrase, setRecoveryPhrase] = useState('');
  const [restoreError, setRestoreError] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => {
      setBrandTitle('Wallet');
    }, 950);
    return () => clearTimeout(timer);
  }, []);

  const startCreationAnimation = (profile?: { username?: string; handle?: string }) => {
    setIsCreating(true);
    setTimeout(() => {
      onCreateWallet(profile);
    }, 950);
  };

  const handleStartCreate = () => {
    startCreationAnimation(
      telegramName || telegramHandle
        ? { username: telegramName, handle: telegramHandle }
        : undefined
    );
  };

  const handleRestoreSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const words = recoveryPhrase.trim().split(/\s+/).filter(Boolean);
    if (words.length < 3) {
      setRestoreError('Enter at least 3 recovery words or use Demo Restore.');
      return;
    }
    setShowRestoreModal(false);
    setIsCreating(true);
    setTimeout(() => {
      onRestoreWallet();
    }, 850);
  };

  if (isCreating) {
    return (
      <div className="min-h-screen bg-white flex flex-col items-center justify-center p-6">
        <motion.div
          initial={{ scale: 0.78, opacity: 0.4 }}
          animate={{ scale: [0.85, 1.05, 1], opacity: 1 }}
          transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
          className="flex flex-col items-center gap-4"
        >
          <GramDiamondLogo size={64} />
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F5F6F8] flex flex-col pt-4">
      {/* Main Content */}
      <main className="flex-1 w-full max-w-lg mx-auto px-5 pb-6 flex flex-col justify-between">
        {/* Centered Hero Brand Area */}
        <div className="flex-1 flex flex-col items-center justify-center text-center py-12">
          <div className="h-14 flex items-center justify-center">
            <AnimatePresence mode="wait">
              <motion.h1
                key={brandTitle}
                initial={{ opacity: 0, y: 6, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.96 }}
                transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
                className="font-display text-[44px] leading-none font-bold tracking-tight text-[#2393F8]"
              >
                {brandTitle}
              </motion.h1>
            </AnimatePresence>
          </div>
          <p className="mt-3 text-[16px] text-[#6B7280] font-normal max-w-[280px] text-balance">
            Your crypto wallet inside Telegram
          </p>
        </div>

        {/* Bottom Welcome Bonus Card + Actions */}
        <div className="w-full space-y-5">
          <div className="bg-white rounded-2xl p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)] border border-black/[0.04] flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-full bg-[#EBF5FF] flex items-center justify-center shrink-0">
              <Gift className="w-5 h-5 text-[#2393F8]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-[15px] font-semibold text-[#111827] leading-snug">
                Welcome bonus
              </h2>
              <p className="text-[13.5px] text-[#6B7280] leading-snug mt-0.5">
                Create a wallet and get <strong className="font-semibold text-[#111827]">500 to 1,000 USDT</strong> credited straight to your balance.
              </p>
            </div>
          </div>

          <div className="text-center text-[14px] text-[#6B7280]">
            Already have a wallet?{' '}
            <button
              type="button"
              onClick={() => setShowRestoreModal(true)}
              className="text-[#2393F8] font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2393F8] rounded px-1"
            >
              Restore
            </button>
          </div>

          <button
            type="button"
            onClick={handleStartCreate}
            className="w-full h-[52px] rounded-[14px] bg-[#2393F8] hover:bg-[#1B84E3] active:scale-[0.99] text-white font-semibold text-[16px] shadow-sm transition-all flex items-center justify-center cursor-pointer"
          >
            {bonusClaimed ? 'Open wallet' : 'Create wallet & get bonus'}
          </button>
        </div>
      </main>

      {/* Restore Wallet Modal */}
      <AnimatePresence>
        {showRestoreModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={() => setShowRestoreModal(false)}
          >
            <motion.div
              initial={{ y: 36, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 36, opacity: 0 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl"
            >
              <div className="w-10 h-1 bg-slate-200 rounded-full mx-auto mb-4 sm:hidden" />
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-full bg-[#EBF5FF] flex items-center justify-center">
                    <ShieldCheck className="w-5 h-5 text-[#2393F8]" />
                  </div>
                  <h3 className="text-lg font-semibold text-[#111827]">Restore wallet</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowRestoreModal(false)}
                  className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-600"
                  aria-label="Close restore modal"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-sm text-[#6B7280] mb-4">
                Enter your recovery phrase separated by spaces to restore your existing TON &amp; multi-chain wallet.
              </p>

              <form onSubmit={handleRestoreSubmit} className="space-y-3">
                <textarea
                  rows={3}
                  value={recoveryPhrase}
                  onChange={(e) => {
                    setRecoveryPhrase(e.target.value);
                    setRestoreError('');
                  }}
                  placeholder="e.g. ocean verify crystal bridge quantum ..."
                  className="w-full rounded-xl border border-slate-200 bg-[#F8FAFC] p-3 text-sm text-[#111827] font-mono focus:outline-none focus:ring-2 focus:ring-[#2393F8]"
                />
                {restoreError && <p className="text-xs text-red-600">{restoreError}</p>}

                <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setShowRestoreModal(false);
                      setIsCreating(true);
                      setTimeout(() => onRestoreWallet(telegramName || undefined), 850);
                    }}
                    className="flex-1 h-11 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#111827] text-sm font-medium transition-colors"
                  >
                    Use demo wallet
                  </button>
                  <button
                    type="submit"
                    className="flex-1 h-11 rounded-xl bg-[#2393F8] hover:bg-[#1B84E3] text-white text-sm font-semibold transition-colors"
                  >
                    Restore access
                  </button>
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
