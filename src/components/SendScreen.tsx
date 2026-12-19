import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, CheckCircle2, ChevronDown, ChevronUp, Clock, Gift, Lock, ScanLine } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { ASSET_ORDER, ASSETS, formatCryptoAmount, formatFiat } from '../data/assets';
import { AssetConfig, AssetId, CurrencyCode } from '../types/wallet';
import { AssetIcon } from './AssetIcons';
import { QrScannerModal } from './QrScannerModal';
import {
  BTC_MIN_WITHDRAWAL_USD,
  parseCryptoQrPayload,
  validateBtcSegwitAddress,
} from '../utils/qrParser';
import {
  canUseTelegramNativeQrScanner,
  scanQrWithTelegram,
  triggerHaptic,
} from '../utils/telegram';

interface SendScreenProps {
  initialAssetId: AssetId;
  assetsMap?: Record<AssetId, AssetConfig>;
  balances: Record<AssetId, number>;
  currency: CurrencyCode;
  invitedFriendsCount: number;
  transactionPinEnabled: boolean;
  savedPin: string;
  showBackButton?: boolean;
  onBack: () => void;
  onInviteFriends: () => void;
  onExecuteSend: (payload: {
    assetId: AssetId;
    toAddress: string;
    amount: number;
    fee: number;
  }) => void;
}

export const SendScreen: React.FC<SendScreenProps> = ({
  initialAssetId,
  assetsMap = ASSETS,
  balances,
  currency,
  invitedFriendsCount,
  transactionPinEnabled,
  savedPin,
  showBackButton = true,
  onBack,
  onInviteFriends,
  onExecuteSend,
}) => {
  const [selectedAsset, setSelectedAsset] = useState<AssetId>(initialAssetId);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [toAddress, setToAddress] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [step, setStep] = useState<'form' | 'confirm' | 'success'>('form');
  const [isSending, setIsSending] = useState(false);
  const [showAlmostThereSheet, setShowAlmostThereSheet] = useState(false);
  const [showOpenSoonSheet, setShowOpenSoonSheet] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');
  const [statusNotice, setStatusNotice] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const sendTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const addressInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      if (sendTimerRef.current) window.clearTimeout(sendTimerRef.current);
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const showNotice = (msg: string) => {
    setStatusNotice(msg);
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setStatusNotice(''), 2500);
  };

  const asset = assetsMap[selectedAsset];
  const balance = balances[selectedAsset] ?? 0;
  const parsedAmount = parseFloat(amountInput);
  const numericAmount = Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : 0;
  const isBtc = selectedAsset === 'btc';
  const remainingFriends = Math.max(0, 15 - invitedFriendsCount);
  const isUsdtBonusLocked = selectedAsset === 'usdt' && remainingFriends > 0;
  const isUsdtOpeningSoon = selectedAsset === 'usdt' && remainingFriends === 0;

  const trimmedAddress = toAddress.trim();
  const btcSegwitCheck = isBtc ? validateBtcSegwitAddress(trimmedAddress) : null;
  const btcAddressError =
    isBtc && trimmedAddress.length > 0 && btcSegwitCheck && !btcSegwitCheck.valid
      ? btcSegwitCheck.error
      : '';
  const resolvedAddress =
    isBtc && btcSegwitCheck && btcSegwitCheck.valid ? btcSegwitCheck.normalized : trimmedAddress;

  const btcMinFactor = Math.pow(10, asset.decimals);
  const btcMinAmount =
    isBtc && asset.priceUsd > 0
      ? Math.ceil((BTC_MIN_WITHDRAWAL_USD / asset.priceUsd) * btcMinFactor) / btcMinFactor
      : 0;
  const usdValue = numericAmount * asset.priceUsd;
  const isBelowBtcMinimum =
    isBtc && numericAmount > 0 && usdValue + 1e-6 < BTC_MIN_WITHDRAWAL_USD;

  const totalRequired =
    isUsdtBonusLocked || isUsdtOpeningSoon ? numericAmount : numericAmount + asset.fee;
  const hasInsufficient = numericAmount > 0 && totalRequired > balance + 1e-9;
  const isAddressValid = isBtc
    ? Boolean(btcSegwitCheck && btcSegwitCheck.valid)
    : trimmedAddress.length >= 8;
  const canContinue =
    isAddressValid &&
    numericAmount > 0 &&
    !hasInsufficient &&
    !isBelowBtcMinimum &&
    !isSending;

  const handleSelectAsset = (id: AssetId) => {
    setSelectedAsset(id);
    setDropdownOpen(false);
    setAmountInput('');
    setStatusNotice('');
  };

  const handlePaste = async () => {
    if (!navigator.clipboard?.readText) {
      addressInputRef.current?.focus();
      showNotice('Tap the address field and paste manually');
      return;
    }

    try {
      const clip = await navigator.clipboard.readText();
      const trimmed = clip.trim();
      if (!trimmed) {
        addressInputRef.current?.focus();
        showNotice('Your clipboard is empty');
        return;
      }
      if (selectedAsset === 'btc') {
        const check = validateBtcSegwitAddress(trimmed);
        setToAddress(check.valid ? check.normalized : trimmed);
        showNotice(
          check.valid
            ? 'Pasted valid SegWit address'
            : check.error || 'Only Bitcoin SegWit (bc1q...) addresses are supported'
        );
      } else {
        setToAddress(trimmed);
        showNotice('Pasted from your clipboard');
      }
    } catch {
      addressInputRef.current?.focus();
      showNotice('Clipboard access blocked — paste directly into the address field');
    }
  };

  const applyScannedQrPayload = (rawText: string): { accepted: boolean; error?: string } => {
    const parsed = parseCryptoQrPayload(rawText, selectedAsset);
    if (!parsed.ok) {
      return { accepted: false, error: parsed.error };
    }

    const { address, detectedAsset, amount } = parsed.data;
    const targetAssetId = detectedAsset ?? selectedAsset;
    const targetAsset = assetsMap[targetAssetId];

    if (targetAssetId === 'btc') {
      const check = validateBtcSegwitAddress(address);
      if (!check.valid) {
        return {
          accepted: false,
          error:
            check.error ||
            'Only Bitcoin Native SegWit (bc1q...) addresses are supported for withdrawals.',
        };
      }
    }

    if (detectedAsset && detectedAsset !== selectedAsset) {
      setSelectedAsset(detectedAsset);
      setDropdownOpen(false);
    }

    setToAddress(targetAssetId === 'btc' ? address.toLowerCase() : address);
    if (amount) {
      setAmountInput(amount);
    }

    showNotice(
      detectedAsset && detectedAsset !== selectedAsset
        ? `Scanned ${targetAsset.name} (${targetAsset.symbol}) address`
        : `Scanned ${targetAsset.networkShort} recipient address`
    );
    return { accepted: true };
  };

  const handleScanClick = async () => {
    triggerHaptic('light');
    if (canUseTelegramNativeQrScanner()) {
      const scannedText = await scanQrWithTelegram(`Scan ${asset.symbol} or wallet QR code`);
      if (!scannedText) return;
      const result = applyScannedQrPayload(scannedText);
      if (!result.accepted) {
        triggerHaptic('warning');
        showNotice(result.error || 'Could not read wallet address from QR code');
      } else {
        triggerHaptic('success');
      }
      return;
    }

    setScannerOpen(true);
  };

  const handleMax = () => {
    if (isUsdtBonusLocked || isUsdtOpeningSoon) {
      const formatted = Number(balance.toFixed(asset.decimals)).toString();
      setAmountInput(formatted);
      setStatusNotice('');
      return;
    }
    const maxSpendable = Math.max(0, balance - asset.fee);
    if (maxSpendable <= 0) {
      setAmountInput('0');
      setStatusNotice(`Balance is below network fee (${asset.fee} ${asset.symbol})`);
      return;
    }
    const formatted = Number(maxSpendable.toFixed(asset.decimals)).toString();
    setAmountInput(formatted);
    setStatusNotice('');
  };

  const handleContinueClick = () => {
    if (isUsdtOpeningSoon) {
      setShowOpenSoonSheet(true);
      return;
    }
    if (!canContinue) return;
    if (isUsdtBonusLocked) {
      setIsSending(true);
      sendTimerRef.current = window.setTimeout(() => {
        setIsSending(false);
        setShowAlmostThereSheet(true);
      }, 1100);
      return;
    }
    setStep('confirm');
  };

  const handleConfirmSend = () => {
    if (isBtc && (!btcSegwitCheck || !btcSegwitCheck.valid || isBelowBtcMinimum)) {
      setStep('form');
      return;
    }
    if (transactionPinEnabled && pinInput !== savedPin) {
      setPinError('Incorrect 4-digit PIN. Try again.');
      return;
    }
    onExecuteSend({
      assetId: selectedAsset,
      toAddress: resolvedAddress,
      amount: numericAmount,
      fee: asset.fee,
    });
    setStep('success');
  };

  if (step === 'success') {
    return (
      <div className="space-y-4 pb-8">
        <div className="bg-white dark:bg-[#151B26] rounded-[24px] p-6 text-center shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07]">
          <div className="w-14 h-14 rounded-full bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-8 h-8" />
          </div>
          <h2 className="mt-4 font-display text-[22px] font-bold text-[#111827] dark:text-slate-100">
            Transfer sent
          </h2>
          <div className="mt-2 text-[30px] font-bold text-[#111827] dark:text-slate-100 tabular-nums">
            -{formatCryptoAmount(numericAmount, selectedAsset)} {asset.symbol}
          </div>
          <div className="text-sm text-[#6B7280] dark:text-slate-400 tabular-nums">
            {formatFiat(numericAmount * asset.priceUsd, currency)}
          </div>

          <div className="mt-6 rounded-2xl bg-[#F8FAFC] dark:bg-[#10151F] p-4 text-left space-y-2.5 text-sm border border-black/[0.04] dark:border-white/[0.06]">
            <div className="flex justify-between gap-3">
              <span className="text-[#6B7280] dark:text-slate-400">Network</span>
              <span className="font-medium text-[#111827] dark:text-slate-100">
                {isBtc ? 'Bitcoin (SegWit)' : asset.network}
              </span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-[#6B7280] dark:text-slate-400">Recipient</span>
              <span className="font-mono text-xs text-[#111827] dark:text-slate-100 truncate max-w-[190px]">
                {resolvedAddress}
              </span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-[#6B7280] dark:text-slate-400">Network fee</span>
              <span className="font-medium text-[#111827] dark:text-slate-100 tabular-nums">
                {asset.fee} {asset.symbol}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onBack}
            className="mt-6 w-full h-12 rounded-[14px] bg-[#2393F8] hover:bg-[#1B84E3] text-white font-semibold text-[15px] transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-8">
      {showBackButton && (
        <div className="flex items-center">
          <button
            type="button"
            onClick={step === 'confirm' ? () => setStep('form') : onBack}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-black/[0.06] dark:bg-white/[0.08] hover:bg-black/[0.1] dark:hover:bg-white/[0.14] text-[#111827] dark:text-slate-100 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
        </div>
      )}

      {step === 'confirm' ? (
        <div className="bg-white dark:bg-[#151B26] rounded-[20px] p-5 shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07] space-y-5">
          <div className="flex items-center gap-3">
            <AssetIcon assetId={selectedAsset} size={40} />
            <div>
              <div className="text-xs font-medium text-[#6B7280] dark:text-slate-400">
                Confirm transfer
              </div>
              <div className="text-xl font-bold text-[#111827] dark:text-slate-100 tabular-nums">
                {formatCryptoAmount(numericAmount, selectedAsset)} {asset.symbol}
              </div>
            </div>
          </div>

          <div className="rounded-2xl bg-[#F8FAFC] dark:bg-[#10151F] p-4 space-y-3 text-sm border border-black/[0.04] dark:border-white/[0.06]">
            <div className="flex justify-between gap-3">
              <span className="text-[#6B7280] dark:text-slate-400">To</span>
              <span className="font-mono text-xs text-[#111827] dark:text-slate-100 break-all text-right max-w-[220px]">
                {resolvedAddress}
              </span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-[#6B7280] dark:text-slate-400">Network</span>
              <span className="font-medium text-[#111827] dark:text-slate-100">
                {isBtc ? 'Bitcoin (SegWit)' : asset.network}
              </span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-[#6B7280] dark:text-slate-400">Amount</span>
              <span className="font-medium text-[#111827] dark:text-slate-100 tabular-nums">
                {formatCryptoAmount(numericAmount, selectedAsset)} {asset.symbol}
              </span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-[#6B7280] dark:text-slate-400">Network fee</span>
              <span className="font-medium text-[#111827] dark:text-slate-100 tabular-nums">
                ~{asset.fee} {asset.symbol}
              </span>
            </div>
            <div className="pt-2 border-t border-black/[0.06] dark:border-white/[0.08] flex justify-between gap-3 font-semibold">
              <span className="text-[#111827] dark:text-slate-100">Total deducted</span>
              <span className="text-[#111827] dark:text-slate-100 tabular-nums">
                {formatCryptoAmount(totalRequired, selectedAsset)} {asset.symbol}
              </span>
            </div>
          </div>

          {transactionPinEnabled && (
            <div className="space-y-1.5">
              <label className="flex items-center gap-1.5 text-xs font-medium text-[#6B7280] dark:text-slate-400">
                <Lock className="w-3.5 h-3.5" />
                Enter 4-digit transaction PIN
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={4}
                value={pinInput}
                onChange={(e) => {
                  setPinInput(e.target.value.replace(/\D/g, ''));
                  setPinError('');
                }}
                placeholder="••••"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-[#F8FAFC] dark:bg-[#0D121B] text-[#111827] dark:text-slate-100 text-center tracking-[0.5em] text-lg font-mono focus:outline-none focus:ring-2 focus:ring-[#2393F8]"
              />
              {pinError && <p className="text-xs text-red-600 dark:text-rose-400">{pinError}</p>}
            </div>
          )}

          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={() => setStep('form')}
              className="flex-1 h-12 rounded-[14px] bg-slate-100 dark:bg-white/[0.08] hover:bg-slate-200 dark:hover:bg-white/[0.14] text-[#111827] dark:text-slate-100 font-semibold text-[15px] transition-colors cursor-pointer"
            >
              Edit
            </button>
            <button
              type="button"
              onClick={handleConfirmSend}
              className="flex-[2] h-12 rounded-[14px] bg-[#2393F8] hover:bg-[#1B84E3] text-white font-semibold text-[15px] transition-colors cursor-pointer"
            >
              Confirm &amp; Send
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Asset Selector Dropdown */}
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
                  <div className="text-[13px] text-[#6B7280] dark:text-slate-400 tabular-nums">
                    Balance: {formatCryptoAmount(balance, selectedAsset)} {asset.symbol}
                  </div>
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
                  {ASSET_ORDER.map((id) => {
                    const item = assetsMap[id];
                    const itemBal = balances[id] ?? 0;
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
                        <div className="flex items-center gap-2.5">
                          <span className="text-[14px] text-[#6B7280] dark:text-slate-400 tabular-nums">
                            {formatCryptoAmount(itemBal, id)}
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

          {/* To Address Input */}
          <div className="bg-white dark:bg-[#151B26] rounded-[20px] p-4 shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07]">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="send-to-address" className="block text-[13px] font-medium text-[#6B7280] dark:text-slate-400">
                To
              </label>
              {isBtc && (
                <span className="text-[11.5px] font-medium text-[#2393F8] dark:text-[#60B4FF]">
                  SegWit (bc1q...) only
                </span>
              )}
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <input
                ref={addressInputRef}
                id="send-to-address"
                type="text"
                value={toAddress}
                onChange={(e) => setToAddress(e.target.value)}
                placeholder={isBtc ? 'bc1q... (SegWit address)' : 'Address'}
                className="flex-1 min-w-0 bg-transparent text-[15px] text-[#111827] dark:text-slate-100 placeholder:text-[#9CA3AF] dark:placeholder:text-slate-500 focus:outline-none font-mono"
              />
              <button
                type="button"
                onClick={() => void handleScanClick()}
                className="w-10 h-10 rounded-full bg-[#EBF5FF] dark:bg-[#2393F8]/15 hover:bg-[#DBEAFE] dark:hover:bg-[#2393F8]/25 text-[#2393F8] dark:text-[#60B4FF] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                aria-label="Scan QR code address"
                title="Scan QR code"
              >
                <ScanLine className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handlePaste}
                className="h-10 px-3.5 rounded-xl bg-[#EBF5FF] dark:bg-[#2393F8]/15 hover:bg-[#DBEAFE] dark:hover:bg-[#2393F8]/25 text-[#2393F8] dark:text-[#60B4FF] text-[13px] font-semibold shrink-0 transition-colors cursor-pointer"
              >
                Paste
              </button>
            </div>
            {btcAddressError ? (
              <div className="mt-2 text-xs font-medium text-red-600 dark:text-rose-400">
                {btcAddressError}
              </div>
            ) : statusNotice ? (
              <div className="mt-2 text-xs text-[#2393F8] dark:text-[#60B4FF] font-medium">
                {statusNotice}
              </div>
            ) : null}
          </div>

          {/* Amount Card */}
          <div className="bg-white dark:bg-[#151B26] rounded-[20px] p-4 shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07]">
            <label htmlFor="send-amount" className="block text-[13px] font-medium text-[#6B7280] dark:text-slate-400">
              Amount
            </label>
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <input
                id="send-amount"
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="0.00"
                className="flex-1 min-w-0 bg-transparent text-[28px] font-bold text-[#111827] dark:text-slate-100 placeholder:text-[#9CA3AF] dark:placeholder:text-slate-600 focus:outline-none tabular-nums"
              />
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-[14px] font-medium text-[#6B7280] dark:text-slate-400">
                  {asset.symbol}
                </span>
                <button
                  type="button"
                  onClick={handleMax}
                  className="h-8 px-2.5 rounded-lg bg-[#EBF5FF] dark:bg-[#2393F8]/15 hover:bg-[#DBEAFE] dark:hover:bg-[#2393F8]/25 text-[#2393F8] dark:text-[#60B4FF] text-[12px] font-bold tracking-wide transition-colors cursor-pointer"
                >
                  MAX
                </button>
              </div>
            </div>
            <div className="mt-1 flex items-center justify-between gap-2 text-[13.5px] text-[#6B7280] dark:text-slate-400 tabular-nums">
              <span>≈ {formatFiat(usdValue, currency)}</span>
              {isBtc && btcMinAmount > 0 && (
                <span className="text-[12px] text-[#6B7280] dark:text-slate-400">
                  Min: $500.00 USD (~{formatCryptoAmount(btcMinAmount, 'btc')} BTC)
                </span>
              )}
            </div>
            {isBelowBtcMinimum && (
              <div className="mt-2 text-xs font-medium text-red-600 dark:text-rose-400">
                Minimum BTC withdrawal is $500 USD (~{formatCryptoAmount(btcMinAmount, 'btc')} BTC).
              </div>
            )}
            {hasInsufficient && (
              <div className="mt-2 text-xs font-medium text-red-600 dark:text-rose-400">
                Insufficient {asset.symbol} balance (including {asset.fee} {asset.symbol} fee).
              </div>
            )}
          </div>

          {/* Network Fee */}
          <div className="px-1 flex items-center justify-between text-[13.5px] text-[#6B7280] dark:text-slate-400">
            <span>Network fee</span>
            <span className="font-medium text-[#111827] dark:text-slate-200 tabular-nums">
              ~{asset.fee} {asset.symbol}
            </span>
          </div>

          {isUsdtOpeningSoon && (
            <div className="rounded-[18px] bg-[#EBF5FF] dark:bg-[#2393F8]/12 border border-[#2393F8]/20 dark:border-[#2393F8]/30 px-4 py-3 flex items-start gap-3">
              <Clock className="w-5 h-5 text-[#2393F8] dark:text-[#60B4FF] shrink-0 mt-0.5" />
              <div className="text-[13px] leading-snug">
                <div className="font-semibold text-[#111827] dark:text-slate-100">
                  USDT withdrawal opening soon
                </div>
                <div className="text-[#4B5563] dark:text-slate-300 mt-0.5">
                  You&apos;ve reached 15 referrals and qualified. USDT withdrawals will open soon.
                </div>
              </div>
            </div>
          )}

          {/* Continue / Sending Button */}
          <button
            type="button"
            disabled={!isUsdtOpeningSoon && !canContinue}
            onClick={handleContinueClick}
            className={`w-full h-[52px] rounded-[14px] font-semibold text-[16px] transition-all flex items-center justify-center gap-2 ${
              isSending
                ? 'bg-[#74BDFC] text-white cursor-wait'
                : isUsdtOpeningSoon
                ? 'bg-[#EBF5FF] dark:bg-[#2393F8]/15 hover:bg-[#DBEAFE] dark:hover:bg-[#2393F8]/25 text-[#2393F8] dark:text-[#60B4FF] cursor-pointer border border-[#2393F8]/20 dark:border-[#2393F8]/30'
                : canContinue
                ? 'bg-[#2393F8] hover:bg-[#1B84E3] active:scale-[0.99] text-white cursor-pointer shadow-sm'
                : 'bg-[#E5E7EB] dark:bg-white/[0.08] text-[#9CA3AF] dark:text-slate-500 cursor-not-allowed'
            }`}
          >
            {isUsdtOpeningSoon ? (
              <>
                <Clock className="w-4 h-4" />
                <span>Opening soon</span>
              </>
            ) : isSending ? (
              'Sending...'
            ) : (
              'Continue'
            )}
          </button>

          {/* Almost There Bottom Sheet (00:05 - 00:06) */}
          <AnimatePresence>
            {showAlmostThereSheet && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="fixed inset-0 z-50 bg-black/35 dark:bg-black/65 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
                onClick={() => setShowAlmostThereSheet(false)}
              >
                <motion.div
                  initial={{ y: '100%' }}
                  animate={{ y: 0 }}
                  exit={{ y: '100%' }}
                  transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-md bg-white dark:bg-[#151B26] border-t sm:border border-transparent dark:border-white/[0.08] rounded-t-[24px] sm:rounded-[24px] px-6 pt-3 pb-7 shadow-2xl text-center"
                >
                  <div className="w-10 h-1 bg-slate-200 dark:bg-white/15 rounded-full mx-auto mb-5" />

                  <div className="w-14 h-14 rounded-full bg-[#EBF5FF] dark:bg-[#2393F8]/15 text-[#2393F8] dark:text-[#60B4FF] flex items-center justify-center mx-auto">
                    <Gift className="w-7 h-7" />
                  </div>

                  <h3 className="mt-4 font-display text-[22px] font-bold text-[#111827] dark:text-slate-100">
                    Almost there!
                  </h3>

                  <p className="mt-2.5 text-[15px] text-[#6B7280] dark:text-slate-400 leading-relaxed max-w-[320px] mx-auto">
                    You&apos;re just {remainingFriends}{' '}
                    {remainingFriends === 1 ? 'friend' : 'friends'} away from withdrawing your bonus
                    funds. Each invite also earns you +10 USDT!
                  </p>

                  <div className="mt-6 space-y-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setShowAlmostThereSheet(false);
                        onInviteFriends();
                      }}
                      className="w-full h-[50px] rounded-[14px] bg-[#2393F8] hover:bg-[#1B84E3] active:scale-[0.99] text-white font-semibold text-[16px] transition-all cursor-pointer"
                    >
                      Invite friends
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowAlmostThereSheet(false)}
                      className="w-full h-11 rounded-[12px] text-[15px] font-medium text-[#6B7280] dark:text-slate-400 hover:text-[#111827] dark:hover:text-slate-100 hover:bg-slate-50 dark:hover:bg-white/[0.05] transition-colors cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Opening Soon Bottom Sheet (when 15+ referrals reached) */}
          <AnimatePresence>
            {showOpenSoonSheet && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="fixed inset-0 z-50 bg-black/35 dark:bg-black/65 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
                onClick={() => setShowOpenSoonSheet(false)}
              >
                <motion.div
                  initial={{ y: '100%' }}
                  animate={{ y: 0 }}
                  exit={{ y: '100%' }}
                  transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-md bg-white dark:bg-[#151B26] border-t sm:border border-transparent dark:border-white/[0.08] rounded-t-[24px] sm:rounded-[24px] px-6 pt-3 pb-7 shadow-2xl text-center"
                >
                  <div className="w-10 h-1 bg-slate-200 dark:bg-white/15 rounded-full mx-auto mb-5" />

                  <div className="w-14 h-14 rounded-full bg-[#EBF5FF] dark:bg-[#2393F8]/15 text-[#2393F8] dark:text-[#60B4FF] flex items-center justify-center mx-auto">
                    <Clock className="w-7 h-7" />
                  </div>

                  <h3 className="mt-4 font-display text-[22px] font-bold text-[#111827] dark:text-slate-100">
                    Opening soon
                  </h3>

                  <p className="mt-2.5 text-[15px] text-[#6B7280] dark:text-slate-400 leading-relaxed max-w-[320px] mx-auto">
                    You&apos;ve reached 15 referrals! USDT withdrawal is qualified and will be open
                    soon.
                  </p>

                  <div className="mt-6 space-y-2.5">
                    <button
                      type="button"
                      onClick={() => setShowOpenSoonSheet(false)}
                      className="w-full h-[50px] rounded-[14px] bg-[#2393F8] hover:bg-[#1B84E3] active:scale-[0.99] text-white font-semibold text-[16px] transition-all cursor-pointer"
                    >
                      Got it
                    </button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>

          <QrScannerModal
            open={scannerOpen}
            assetLabel={asset.symbol}
            onClose={() => setScannerOpen(false)}
            onScanText={applyScannedQrPayload}
          />
        </>
      )}
    </div>
  );
};
