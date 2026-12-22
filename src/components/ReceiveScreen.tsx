import React, { useState } from 'react';
import {
  Check,
  AlertTriangle,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Copy,
  RefreshCw,
  Share2,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { QRCodeSVG } from 'qrcode.react';
import { ASSETS } from '../data/assets';
import { AssetId } from '../types/wallet';
import { AssetIcon } from './AssetIcons';
import {
  fetchMyBnbWallet,
  fetchMyGramWallet,
  OnChainBnbDeposit,
  OnChainGramDeposit,
} from '../services/telegramReferralService';
import {
  copyTextToClipboard,
  getTelegramInitData,
  shareViaTelegramOrBrowser,
  triggerHaptic,
} from '../utils/telegram';
import { useI18n } from '../i18n';

interface ReceiveScreenProps {
  initialAssetId: AssetId;
  gramDepositAddress?: string;
  onGramBalanceChange?: (
    balanceTon: number,
    address?: string,
    deposits?: OnChainGramDeposit[]
  ) => void;
  bnbDepositAddress?: string;
  onBnbBalanceChange?: (
    balanceBnb: number,
    address?: string,
    deposits?: OnChainBnbDeposit[]
  ) => void;
  showBackButton?: boolean;
  onBack: () => void;
}

export const ReceiveScreen: React.FC<ReceiveScreenProps> = ({
  initialAssetId,
  gramDepositAddress,
  onGramBalanceChange,
  bnbDepositAddress,
  onBnbBalanceChange,
  showBackButton = true,
  onBack,
}) => {
  const { t } = useI18n();
  const [selectedAsset, setSelectedAsset] = useState<AssetId>(initialAssetId);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [sharedFeedback, setSharedFeedback] = useState('');
  const [personalGramAddress, setPersonalGramAddress] = useState<string>(gramDepositAddress || '');
  const [personalGramBalance, setPersonalGramBalance] = useState<number | null>(null);
  const [loadingGramWallet, setLoadingGramWallet] = useState(false);
  const [gramWalletError, setGramWalletError] = useState('');
  const [personalBnbAddress, setPersonalBnbAddress] = useState<string>(bnbDepositAddress || '');
  const [personalBnbBalance, setPersonalBnbBalance] = useState<number | null>(null);
  const [bnbWalletConfigured, setBnbWalletConfigured] = useState<boolean | null>(
    bnbDepositAddress ? true : null
  );
  const [loadingBnbWallet, setLoadingBnbWallet] = useState(false);
  const [bnbWalletError, setBnbWalletError] = useState('');

  React.useEffect(() => {
    if (gramDepositAddress) {
      setPersonalGramAddress(gramDepositAddress);
    }
  }, [gramDepositAddress]);

  React.useEffect(() => {
    if (bnbDepositAddress) {
      setPersonalBnbAddress(bnbDepositAddress);
      setBnbWalletConfigured(true);
    }
  }, [bnbDepositAddress]);

  const refreshGramWallet = React.useCallback(async () => {
    const initData = getTelegramInitData();
    if (!initData) return;
    setLoadingGramWallet(true);
    setGramWalletError('');
    try {
      const info = await fetchMyGramWallet(initData);
      if (info.ok && info.configured && info.address) {
        setPersonalGramAddress(info.address);
        const bal = typeof info.balanceTon === 'number' ? info.balanceTon : 0;
        setPersonalGramBalance(bal);
        if (!info.balanceError) {
          onGramBalanceChange?.(bal, info.address, info.deposits);
        } else {
          setGramWalletError(info.balanceError);
        }
      } else if (info.error) {
        setGramWalletError(info.error);
      }
    } finally {
      setLoadingGramWallet(false);
    }
  }, [onGramBalanceChange]);

  const refreshBnbWallet = React.useCallback(async () => {
    const initData = getTelegramInitData();
    if (!initData) {
      setBnbWalletError('Open inside Telegram to access your personal BNB deposit address.');
      return;
    }
    setLoadingBnbWallet(true);
    setBnbWalletError('');
    try {
      const info = await fetchMyBnbWallet(initData);
      if (info.ok) {
        setBnbWalletConfigured(Boolean(info.configured));
        if (info.configured && info.address) {
          setPersonalBnbAddress(info.address);
          const bal = typeof info.balanceBnb === 'number' ? info.balanceBnb : 0;
          setPersonalBnbBalance(bal);
          if (!info.balanceError) {
            onBnbBalanceChange?.(bal, info.address, info.deposits);
          } else {
            setBnbWalletError(info.balanceError);
          }
        } else if (!info.configured) {
          setBnbWalletError(
            'Personal BNB wallets are not configured on the server yet (set BNB_WALLET_MASTER_SECRET).'
          );
        }
      } else if (info.error) {
        setBnbWalletError(info.error);
      }
    } finally {
      setLoadingBnbWallet(false);
    }
  }, [onBnbBalanceChange]);

  React.useEffect(() => {
    if (selectedAsset === 'gram') {
      void refreshGramWallet();
    } else if (selectedAsset === 'bnb') {
      void refreshBnbWallet();
    }
  }, [selectedAsset, refreshGramWallet, refreshBnbWallet]);

  const asset = ASSETS[selectedAsset];
  const hasPersonalGramWallet = selectedAsset === 'gram' && Boolean(personalGramAddress);
  const hasPersonalBnbWallet = selectedAsset === 'bnb' && Boolean(personalBnbAddress);
  const isBnbUnavailable = selectedAsset === 'bnb' && !hasPersonalBnbWallet;
  const displayAddress = hasPersonalGramWallet
    ? personalGramAddress
    : hasPersonalBnbWallet
    ? personalBnbAddress
    : selectedAsset === 'bnb'
    ? ''
    : asset.address;

  const copyTimerRef = React.useRef<number | null>(null);
  const addressTextRef = React.useRef<HTMLDivElement | null>(null);
  const [copyHint, setCopyHint] = useState('');

  const handleSelectAsset = (id: AssetId) => {
    setSelectedAsset(id);
    setDropdownOpen(false);
    setCopied(false);
    setCopyHint('');
  };

  const handleCopyAddress = async () => {
    if (!displayAddress) return;
    const ok = await copyTextToClipboard(displayAddress);
    triggerHaptic(ok ? 'success' : 'warning');
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);

    if (ok) {
      setCopied(true);
      setCopyHint('');
      copyTimerRef.current = window.setTimeout(() => setCopied(false), 2000);
    } else {
      if (addressTextRef.current && typeof window !== 'undefined') {
        const range = document.createRange();
        range.selectNodeContents(addressTextRef.current);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
      setCopyHint(t('receive.tapHoldCopy'));
      copyTimerRef.current = window.setTimeout(() => setCopyHint(''), 3000);
    }
  };

  const handleShareDetails = async () => {
    if (!displayAddress) return;
    triggerHaptic('light');
    const shareText = `${asset.name} (${asset.symbol}) Deposit\nNetwork: ${asset.network}\nAddress: ${displayAddress}\nMinimum deposit: ${asset.minDeposit} ${asset.symbol}`;
    const result = await shareViaTelegramOrBrowser('', shareText);
    if (result === 'copied') {
      setSharedFeedback(t('receive.copiedDetails'));
      setTimeout(() => setSharedFeedback(''), 2500);
    }
  };

  return (
    <div className="space-y-4 pb-8">
      {showBackButton && (
        <div className="flex items-center">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-black/[0.06] dark:bg-white/[0.08] hover:bg-black/[0.1] dark:hover:bg-white/[0.14] text-[#111827] dark:text-slate-100 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
            <span>{t('common.back')}</span>
          </button>
        </div>
      )}

      {/* Asset & Network Selector */}
      <div className="relative">
        <button
          type="button"
          onClick={() => setDropdownOpen((o) => !o)}
          className="w-full bg-white dark:bg-[#151B26] rounded-[20px] px-4 py-3.5 shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07] flex items-center justify-between gap-3 text-left cursor-pointer hover:bg-[#FAFAFB] dark:hover:bg-[#19202D] transition-colors"
        >
          <div className="flex items-center gap-3 min-w-0">
            <AssetIcon assetId={selectedAsset} size={38} />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[16px] font-semibold text-[#111827] dark:text-slate-100">
                  {asset.name}
                </span>
                {dropdownOpen ? (
                  <ChevronUp className="w-4 h-4 text-[#6B7280] dark:text-slate-400" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-[#6B7280] dark:text-slate-400" />
                )}
              </div>
              <div className="text-[13px] text-[#6B7280] dark:text-slate-400">{asset.network}</div>
            </div>
          </div>
        </button>

        <AnimatePresence>
          {dropdownOpen && (
            <motion.div
              initial={{ opacity: 0, y: -6, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.98 }}
              transition={{ duration: 0.15 }}
              className="absolute left-0 right-0 top-[calc(100%+8px)] z-30 bg-white dark:bg-[#1B2230] rounded-[20px] shadow-xl border border-black/[0.06] dark:border-white/[0.1] overflow-hidden divide-y divide-black/[0.04] dark:divide-white/[0.06]"
            >
              {(['gram', 'usdt', 'btc', 'eth', 'bnb'] as AssetId[]).map((id) => {
                const item = ASSETS[id];
                const isSelected = id === selectedAsset;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => handleSelectAsset(id)}
                    className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#F8FAFC] dark:hover:bg-white/[0.05] transition-colors cursor-pointer text-left"
                  >
                    <div className="flex items-center gap-3">
                      <AssetIcon assetId={id} size={34} />
                      <span className="text-[15px] font-medium text-[#111827] dark:text-slate-100">
                        {item.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[13px] text-[#6B7280] dark:text-slate-400">
                        {item.network}
                      </span>
                      {isSelected && <Check className="w-4 h-4 text-[#2393F8]" />}
                    </div>
                  </button>
                );
              })}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* QR Code Card with Centered Asset Icon */}
      <div className="bg-white dark:bg-[#151B26] rounded-[24px] p-6 shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07] flex flex-col items-center justify-center">
        {selectedAsset === 'btc' ? (
          <div className="inline-flex items-center justify-center p-1 bg-white rounded-2xl">
            <img
              src="/assets/aistudio/2b96f7bb-f77d-4771-965a-c973e16f140f_93c24b6f.jpg"
              alt="Bitcoin receive QR code"
              className="w-[228px] h-[228px] object-contain rounded-2xl"
            />
          </div>
        ) : selectedAsset === 'eth' ? (
          <div className="inline-flex items-center justify-center p-1 bg-white rounded-2xl">
            <img
              src="/assets/aistudio/2cda7397-7a54-4d27-aed8-695c24bcd16f_43d416c1.jpg"
              alt="Ethereum receive QR code"
              className="w-[228px] h-[228px] object-contain rounded-2xl"
            />
          </div>
        ) : selectedAsset === 'usdt' ? (
          <div className="inline-flex items-center justify-center p-1 bg-white rounded-2xl">
            <img
              src="/assets/aistudio/photo_6127561843740971519_x_f1167f02.jpg"
              alt="USDT receive QR code"
              className="w-[228px] h-[228px] object-contain rounded-2xl"
            />
          </div>
        ) : selectedAsset === 'bnb' ? (
          hasPersonalBnbWallet ? (
            <div className="inline-flex flex-col items-center gap-2">
              <div className="inline-flex items-center justify-center p-3 bg-white rounded-2xl border border-black/[0.06]">
                <QRCodeSVG value={displayAddress} size={208} level="M" includeMargin={false} />
              </div>
              <span className="text-[12px] font-medium text-[#D97706] dark:text-amber-400">
                {t('receive.personalBnbLabel')}
              </span>
            </div>
          ) : (
            <div className="py-8 px-4 text-center max-w-[280px] space-y-2">
              <div className="w-11 h-11 rounded-full bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="text-sm font-semibold text-[#111827] dark:text-slate-100">
                {loadingBnbWallet
                  ? t('receive.loadingBnb')
                  : bnbWalletConfigured === false
                  ? t('receive.bnbSetupReq')
                  : t('receive.bnbUnavailable')}
              </div>
              <p className="text-xs text-[#6B7280] dark:text-slate-400 leading-relaxed">
                {bnbWalletError || t('receive.bnbOpenTg')}
              </p>
            </div>
          )
        ) : hasPersonalGramWallet ? (
          <div className="inline-flex flex-col items-center gap-2">
            <div className="inline-flex items-center justify-center p-3 bg-white rounded-2xl border border-black/[0.06]">
              <QRCodeSVG value={displayAddress} size={208} level="M" includeMargin={false} />
            </div>
            <span className="text-[12px] font-medium text-[#2393F8] dark:text-[#60B4FF]">
              {t('receive.personalGramLabel')}
            </span>
          </div>
        ) : (
          <div className="inline-flex items-center justify-center p-1 bg-white rounded-2xl">
            <img
              src="/assets/aistudio/photo_6127561843740971517_x_9d1dd8a9.jpg"
              alt="Toncoin receive QR code"
              className="w-[228px] h-[228px] object-contain rounded-2xl"
            />
          </div>
        )}
      </div>

      {/* Address Card */}
      <div className="bg-white dark:bg-[#151B26] rounded-[20px] p-4 shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07]">
        <div className="flex items-center justify-between gap-2">
          <div className="text-[13px] font-medium text-[#6B7280] dark:text-slate-400">
            {hasPersonalGramWallet
              ? t('receive.personalGramAddr')
              : hasPersonalBnbWallet
              ? t('receive.personalBnbAddr')
              : t('common.address')}
          </div>
          {hasPersonalGramWallet && (
            <button
              type="button"
              disabled={loadingGramWallet}
              onClick={() => void refreshGramWallet()}
              className="inline-flex items-center gap-1 text-[12px] font-medium text-[#2393F8] dark:text-[#60B4FF] hover:opacity-80 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingGramWallet ? 'animate-spin' : ''}`} />
              <span>
                {personalGramBalance !== null
                  ? `${personalGramBalance.toFixed(4)} GRAM`
                  : t('receive.refreshBalance')}
              </span>
            </button>
          )}
          {hasPersonalBnbWallet && (
            <button
              type="button"
              disabled={loadingBnbWallet}
              onClick={() => void refreshBnbWallet()}
              className="inline-flex items-center gap-1 text-[12px] font-medium text-[#D97706] dark:text-amber-400 hover:opacity-80 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingBnbWallet ? 'animate-spin' : ''}`} />
              <span>
                {personalBnbBalance !== null
                  ? `${personalBnbBalance.toFixed(6)} BNB`
                  : t('receive.refreshBalance')}
              </span>
            </button>
          )}
        </div>
        <div className="mt-1.5 flex items-center justify-between gap-3">
          <div
            ref={addressTextRef}
            onClick={() => void handleCopyAddress()}
            className="text-[14px] font-mono text-[#111827] dark:text-slate-100 break-all leading-relaxed select-all cursor-pointer"
          >
            {isBnbUnavailable ? t('receive.notAvailableYet') : displayAddress}
          </div>
          <button
            type="button"
            disabled={!displayAddress}
            onClick={() => void handleCopyAddress()}
            className="w-10 h-10 rounded-full bg-[#EBF5FF] dark:bg-[#2393F8]/15 hover:bg-[#DBEAFE] dark:hover:bg-[#2393F8]/25 text-[#2393F8] dark:text-[#60B4FF] flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            aria-label={t('common.copy')}
          >
            {copied ? (
              <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <Copy className="w-4 h-4" />
            )}
          </button>
        </div>
        {copied && (
          <div className="mt-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400">
            {t('common.addressCopied')}
          </div>
        )}
        {copyHint && (
          <div className="mt-1.5 text-xs font-medium text-[#2393F8] dark:text-[#60B4FF]">
            {copyHint}
          </div>
        )}
        {hasPersonalGramWallet && gramWalletError && (
          <div className="mt-1.5 text-xs text-amber-600 dark:text-amber-400">
            {gramWalletError}
          </div>
        )}
        {selectedAsset === 'bnb' && bnbWalletError && (
          <div className="mt-1.5 text-xs text-amber-600 dark:text-amber-400">
            {bnbWalletError}
          </div>
        )}
      </div>

      {/* Deposit Info Card */}
      <div className="bg-white dark:bg-[#151B26] rounded-[20px] px-4 py-1 shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07] divide-y divide-black/[0.05] dark:divide-white/[0.06]">
        <div className="py-3.5 flex items-center justify-between text-[14px]">
          <span className="text-[#6B7280] dark:text-slate-400">{t('common.network')}</span>
          <span className="font-semibold text-[#111827] dark:text-slate-100">{asset.network}</span>
        </div>
        <div className="py-3.5 flex items-center justify-between text-[14px]">
          <span className="text-[#6B7280] dark:text-slate-400">{t('receive.minDeposit')}</span>
          <span className="font-semibold text-[#111827] dark:text-slate-100 tabular-nums">
            {asset.minDeposit.toFixed(
              selectedAsset === 'btc' ? 4 : selectedAsset === 'eth' || selectedAsset === 'bnb' ? 3 : 2
            )}{' '}
            {asset.symbol}
          </span>
        </div>
        <div className="py-3.5 flex items-center justify-between text-[14px]">
          <span className="text-[#6B7280] dark:text-slate-400">{t('receive.arrival')}</span>
          <span className="font-semibold text-[#111827] dark:text-slate-100">
            {asset.arrivalText}
          </span>
        </div>
      </div>

      {/* Warning Card */}
      {asset.warningText && (
        <div className="rounded-[18px] bg-[#FEF9E7] dark:bg-amber-500/10 border border-[#FDE68A]/80 dark:border-amber-400/25 px-4 py-3.5 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-[#D97706] dark:text-amber-400 shrink-0 mt-0.5" />
          <p className="text-[13px] text-[#78350F] dark:text-amber-200 leading-snug">
            {asset.warningText}
          </p>
        </div>
      )}

      {sharedFeedback && (
        <div className="text-center text-xs font-medium text-[#2393F8] dark:text-[#60B4FF]">
          {sharedFeedback}
        </div>
      )}

      {/* Primary Share Action */}
      <button
        type="button"
        disabled={!displayAddress}
        onClick={handleShareDetails}
        className="w-full h-[52px] rounded-[14px] bg-[#2393F8] hover:bg-[#1B84E3] active:scale-[0.99] text-white font-semibold text-[16px] transition-all flex items-center justify-center gap-2 cursor-pointer shadow-sm disabled:opacity-45 disabled:cursor-not-allowed"
      >
        <Share2 className="w-4 h-4" />
        <span>{t('receive.shareDetails')}</span>
      </button>
    </div>
  );
};
