import React, { useState } from 'react';
import { Gift } from 'lucide-react';
import { MotionConfig, motion } from 'motion/react';
import { AIWallet3DCanvas } from './AIWallet3DCanvas';
import { useI18n } from '../i18n';

interface OnboardingScreenProps {
  bonusClaimed?: boolean;
  telegramName?: string;
  telegramHandle?: string;
  onCreateWallet: (profile?: { username?: string; handle?: string }) => void;
}

export const OnboardingScreen: React.FC<OnboardingScreenProps> = ({
  bonusClaimed = false,
  telegramName = '',
  telegramHandle = '',
  onCreateWallet,
}) => {
  const { t } = useI18n();
  const [isCreating, setIsCreating] = useState(false);

  const startCreationAnimation = (profile?: { username?: string; handle?: string }) => {
    setIsCreating(true);
    window.setTimeout(() => {
      onCreateWallet(profile);
    }, 1150);
  };

  const handleStartCreate = () => {
    startCreationAnimation(
      telegramName || telegramHandle
        ? { username: telegramName, handle: telegramHandle }
        : undefined
    );
  };

  if (isCreating) {
    return (
      <MotionConfig reducedMotion="user">
        <div className="min-h-screen bg-white dark:bg-[#0B0F17] relative overflow-hidden flex flex-col items-center justify-center p-6">
          {/* Subtle ambient radial wash */}
          <motion.div
            initial={{ opacity: 0, scale: 0.7 }}
            animate={{ opacity: 1, scale: 1.15 }}
            transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
            className="pointer-events-none absolute w-72 h-72 rounded-full bg-[#EBF5FF] dark:bg-[#2393F8]/15 blur-3xl"
            aria-hidden="true"
          />

          <div className="relative flex flex-col items-center">
            <AIWallet3DCanvas mode="launch" size={204} />

            <motion.div
              initial={{ opacity: 0, y: 12, rotateX: 25, transformPerspective: 800 }}
              animate={{ opacity: 1, y: 0, rotateX: 0 }}
              transition={{ duration: 0.45, delay: 0.14, ease: [0.16, 1, 0.3, 1] }}
              className="mt-1 font-display text-[28px] font-bold tracking-tight text-[#111827] dark:text-slate-100"
            >
              <span className="text-[#2393F8]">AI</span> Wallet
            </motion.div>

            {/* Sleek compositor-only progress sweep */}
            <div className="mt-4 w-32 h-1 rounded-full bg-[#EBF5FF] dark:bg-white/10 overflow-hidden">
              <motion.div
                initial={{ x: '-100%' }}
                animate={{ x: '100%' }}
                transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1], repeat: Infinity }}
                className="w-full h-full rounded-full bg-gradient-to-r from-[#60B4FF] via-[#2393F8] to-[#166FE5]"
              />
            </div>
          </div>
        </div>
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-[#F5F6F8] dark:bg-[#0B0F17] flex flex-col pt-4 overflow-hidden">
        {/* Main Content */}
        <main className="flex-1 w-full max-w-lg mx-auto px-5 pb-6 flex flex-col justify-between">
          {/* Centered 3D Hero Brand Area */}
          <div className="flex-1 flex flex-col items-center justify-center text-center py-8">
            <div className="relative flex items-center justify-center">
              <AIWallet3DCanvas mode="idle" size={172} />
            </div>

            {/* 3D Perspective Headline */}
            <div className="h-14 flex items-center justify-center -mt-1">
              <motion.h1
                initial={{
                  opacity: 0,
                  y: 16,
                  rotateX: 28,
                  scale: 0.94,
                  transformPerspective: 900,
                }}
                animate={{ opacity: 1, y: 0, rotateX: 0, scale: 1 }}
                transition={{ duration: 0.52, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}
                className="font-display text-[42px] sm:text-[46px] leading-none font-bold tracking-tight"
              >
                <span className="bg-gradient-to-r from-[#166FE5] via-[#2393F8] to-[#38A9FF] bg-clip-text text-transparent">
                  AI
                </span>{' '}
                <span className="text-[#111827] dark:text-slate-100">Wallet</span>
              </motion.h1>
            </div>

            <motion.p
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="mt-2.5 text-[16px] text-[#6B7280] dark:text-slate-400 font-normal max-w-[280px] text-balance"
            >
              {t('onboarding.subtitle')}
            </motion.p>
          </div>

          {/* Bottom Welcome Bonus Card + Actions */}
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.46, delay: 0.24, ease: [0.16, 1, 0.3, 1] }}
            className="w-full space-y-5"
          >
            <div className="bg-white dark:bg-[#151B26] rounded-2xl p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07] flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-full bg-[#EBF5FF] dark:bg-[#2393F8]/15 flex items-center justify-center shrink-0">
                <Gift className="w-5 h-5 text-[#2393F8]" />
              </div>
              <div className="min-w-0">
                <h2 className="text-[15px] font-semibold text-[#111827] dark:text-slate-100 leading-snug">
                  {t('onboarding.welcomeBonus')}
                </h2>
                <p className="text-[13.5px] text-[#6B7280] dark:text-slate-400 leading-snug mt-0.5">
                  {t('onboarding.welcomeDescBefore')}
                  <strong className="font-semibold text-[#111827] dark:text-slate-100">
                    {t('onboarding.welcomeDescAmount')}
                  </strong>
                  {t('onboarding.welcomeDescAfter')}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleStartCreate}
              className="w-full h-[52px] rounded-[14px] bg-[#2393F8] hover:bg-[#1B84E3] active:scale-[0.99] text-white font-semibold text-[16px] shadow-sm transition-all flex items-center justify-center cursor-pointer"
            >
              {bonusClaimed ? t('onboarding.openWallet') : t('onboarding.createWallet')}
            </button>
          </motion.div>
        </main>
      </div>
    </MotionConfig>
  );
};
