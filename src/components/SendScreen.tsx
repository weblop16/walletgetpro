import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Lock,
  RefreshCw,
  ScanLine,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { ASSET_ORDER, ASSETS, formatCryptoAmount, formatFiat } from '../data/assets';
import { AssetConfig, AssetId, CurrencyCode } from '../types/wallet';
import { AssetIcon } from './AssetIcons';
import { QrScannerModal } from './QrScannerModal';
import {
  BTC_MIN_WITHDRAWAL_USD,
  parseCryptoQrPayload,
  validateBnbAddress,
  validateBtcSegwitAddress,
  validateTonAddress,
} from '../utils/qrParser';
import {
  canUseTelegramNativeQrScanner,
  getTelegramInitData,
  scanQrWithTelegram,
  triggerHaptic,
} from '../utils/telegram';
import {
  fetchMyBnbWallet,
  fetchMyGramWallet,
  OnChainBnbDeposit,
  OnChainGramDeposit,
  payUsdtBep20FeeFromMyBnbWallet,
  payUsdtTonFeeFromMyGramWallet,
  withdrawMyBnbWallet,
  withdrawMyGramWallet,
} from '../services/telegramReferralService';
import { useI18n } from '../i18n';
import {
  UsdtWithdrawalCountdownCard,
  useUsdtCountdown,
} from './UsdtWithdrawalCountdown';

const GRAM_GAS_RESERVE = 0.012;
const USDT_TON_FEE_USD = 10;
const USDT_BEP20_FEE_USD = 10;

interface SendScreenProps {
  initialAssetId: AssetId;
  assetsMap?: Record<AssetId, AssetConfig>;
  balances: Record<AssetId, number>;
  currency: CurrencyCode;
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
  transactionPinEnabled: boolean;
  savedPin: string;
  showBackButton?: boolean;
  onBack: () => void;
  onExecuteSend: (payload: {
    assetId: AssetId;
    toAddress: string;
    amount: number;
    fee: number;
    network?: 'ton' | 'bep20';
    txHash?: string;
    txId?: string;
  }) => void;
}

export const SendScreen: React.FC<SendScreenProps> = ({
  initialAssetId,
  assetsMap = ASSETS,
  balances,
  currency,
  gramDepositAddress,
  onGramBalanceChange,
  bnbDepositAddress,
  onBnbBalanceChange,
  transactionPinEnabled,
  savedPin,
  showBackButton = true,
  onBack,
  onExecuteSend,
}) => {
  const { t } = useI18n();

  const [selectedAsset, setSelectedAsset] = useState<AssetId>(initialAssetId);
  const [usdtNetwork, setUsdtNetwork] = useState<'ton' | 'bep20'>('ton');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [toAddress, setToAddress] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [step, setStep] = useState<'form' | 'confirm' | 'success'>('form');
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');
  const [statusNotice, setStatusNotice] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [botWalletAddress, setBotWalletAddress] = useState(gramDepositAddress || '');
  const [botWalletBalance, setBotWalletBalance] = useState<number | null>(null);
  const [botWalletConfigured, setBotWalletConfigured] = useState(Boolean(gramDepositAddress));
  const [loadingBotWallet, setLoadingBotWallet] = useState(false);
  const [isGramMax, setIsGramMax] = useState(false);
  const [isBroadcastingGram, setIsBroadcastingGram] = useState(false);
  const [gramSendError, setGramSendError] = useState('');
  const [botBnbAddress, setBotBnbAddress] = useState(bnbDepositAddress || '');
  const [botBnbBalance, setBotBnbBalance] = useState<number | null>(null);
  const [botBnbConfigured, setBotBnbConfigured] = useState(Boolean(bnbDepositAddress));
  const [botBnbFee, setBotBnbFee] = useState<number>(ASSETS.bnb.fee);
  const [loadingBotBnb, setLoadingBotBnb] = useState(false);
  const [isBnbMax, setIsBnbMax] = useState(false);
  const [isBroadcastingBnb, setIsBroadcastingBnb] = useState(false);
  const [bnbSendError, setBnbSendError] = useState('');
  const [lastSentTxHash, setLastSentTxHash] = useState('');
  const [lastChargedGramFee, setLastChargedGramFee] = useState<number | null>(null);
  const [lastChargedBnbFee, setLastChargedBnbFee] = useState<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const addressInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (gramDepositAddress) {
      setBotWalletAddress(gramDepositAddress);
      setBotWalletConfigured(true);
    }
  }, [gramDepositAddress]);

  useEffect(() => {
    if (bnbDepositAddress) {
      setBotBnbAddress(bnbDepositAddress);
      setBotBnbConfigured(true);
    }
  }, [bnbDepositAddress]);

  const refreshBotGramWallet = async () => {
    const initData = getTelegramInitData();
    if (!initData) return;
    setLoadingBotWallet(true);
    try {
      const info = await fetchMyGramWallet(initData);
      if (info.ok) {
        setBotWalletConfigured(Boolean(info.configured));
        if (info.address) setBotWalletAddress(info.address);
        if (info.configured) {
          const bal = typeof info.balanceTon === 'number' ? info.balanceTon : 0;
          setBotWalletBalance(bal);
          if (!info.balanceError) {
            onGramBalanceChange?.(bal, info.address, info.deposits);
          }
        }
      }
    } finally {
      setLoadingBotWallet(false);
    }
  };

  const refreshBotBnbWallet = async () => {
    const initData = getTelegramInitData();
    if (!initData) return;
    setLoadingBotBnb(true);
    try {
      const info = await fetchMyBnbWallet(initData);
      if (info.ok) {
        setBotBnbConfigured(Boolean(info.configured));
        if (info.address) setBotBnbAddress(info.address);
        if (typeof info.estimatedFeeBnb === 'number' && info.estimatedFeeBnb > 0) {
          setBotBnbFee(info.estimatedFeeBnb);
        }
        if (info.configured) {
          const bal = typeof info.balanceBnb === 'number' ? info.balanceBnb : 0;
          setBotBnbBalance(bal);
          if (!info.balanceError) {
            onBnbBalanceChange?.(bal, info.address, info.deposits);
          }
        }
      }
    } finally {
      setLoadingBotBnb(false);
    }
  };

  useEffect(() => {
    if (selectedAsset === 'gram' || (selectedAsset === 'usdt' && usdtNetwork === 'ton')) {
      void refreshBotGramWallet();
    }
    if (selectedAsset === 'bnb' || (selectedAsset === 'usdt' && usdtNetwork === 'bep20')) {
      void refreshBotBnbWallet();
    }
  }, [selectedAsset, usdtNetwork]);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const showNotice = (msg: string) => {
    setStatusNotice(msg);
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setStatusNotice(''), 2500);
  };

  const asset = assetsMap[selectedAsset];
  const isGram = selectedAsset === 'gram';
  const isBnb = selectedAsset === 'bnb';
  const useBotGramWallet = isGram && botWalletConfigured && Boolean(botWalletAddress);
  const useBotBnbWallet = isBnb && botBnbConfigured && Boolean(botBnbAddress);
  const isBroadcasting = isBroadcastingGram || isBroadcastingBnb;
  const effectiveFee = useBotGramWallet
    ? GRAM_GAS_RESERVE
    : useBotBnbWallet
    ? botBnbFee
    : asset.fee;
  const balance =
    useBotGramWallet && botWalletBalance !== null
      ? botWalletBalance
      : useBotBnbWallet && botBnbBalance !== null
      ? botBnbBalance
      : balances[selectedAsset] ?? 0;
  const parsedAmount = parseFloat(amountInput);
  const numericAmount = Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : 0;
  const isBtc = selectedAsset === 'btc';
  const isUsdt = selectedAsset === 'usdt';
  const withdrawalCountdown = useUsdtCountdown(isUsdt);
  const isUsdtCountdownActive = isUsdt && !withdrawalCountdown.ended;

  const shortBotWalletAddress =
    botWalletAddress && botWalletAddress.length > 14
      ? `${botWalletAddress.slice(0, 6)}...${botWalletAddress.slice(-4)}`
      : botWalletAddress;
  const shortBotBnbAddress =
    botBnbAddress && botBnbAddress.length > 14
      ? `${botBnbAddress.slice(0, 6)}...${botBnbAddress.slice(-4)}`
      : botBnbAddress;

  const isUsdtBep20 = isUsdt && usdtNetwork === 'bep20';
  const isUsdtTon = isUsdt && usdtNetwork === 'ton';
  const showPersonalGramCard =
    useBotGramWallet || (isUsdtTon && botWalletConfigured && Boolean(botWalletAddress));
  const gramPriceUsd = assetsMap.gram?.priceUsd || 0;
  const usdtTonFeeGram =
    gramPriceUsd > 0 ? Math.ceil((USDT_TON_FEE_USD / gramPriceUsd) * 10000) / 10000 : 0;
  const usdtTonFeeTotalGram =
    usdtTonFeeGram > 0 ? +(usdtTonFeeGram + GRAM_GAS_RESERVE).toFixed(4) : 0;
  const hasInsufficientGramForUsdtTonFee =
    isUsdtTon &&
    botWalletConfigured &&
    Boolean(botWalletAddress) &&
    botWalletBalance !== null &&
    usdtTonFeeTotalGram > 0 &&
    botWalletBalance + 1e-9 < usdtTonFeeTotalGram;
  const displayedUsdtTonFeeGram = lastChargedGramFee ?? usdtTonFeeGram;
  const usdtTonFeeLabel =
    displayedUsdtTonFeeGram > 0
      ? `$${USDT_TON_FEE_USD.toFixed(2)} (~${formatCryptoAmount(displayedUsdtTonFeeGram, 'gram')} GRAM)`
      : `$${USDT_TON_FEE_USD.toFixed(2)} GRAM`;
  const usdtTonFeePaidLabel =
    lastChargedGramFee !== null && lastChargedGramFee > 0
      ? `$${USDT_TON_FEE_USD.toFixed(2)} (${formatCryptoAmount(lastChargedGramFee, 'gram')} GRAM)`
      : usdtTonFeeLabel;
  const showPersonalBnbCard =
    useBotBnbWallet || (isUsdtBep20 && botBnbConfigured && Boolean(botBnbAddress));
  const bnbPriceUsd = assetsMap.bnb?.priceUsd || 0;
  const usdtBep20FeeBnb =
    bnbPriceUsd > 0 ? Math.ceil((USDT_BEP20_FEE_USD / bnbPriceUsd) * 1_000_000) / 1_000_000 : 0;
  const usdtBep20FeeTotalBnb =
    usdtBep20FeeBnb > 0 ? +(usdtBep20FeeBnb + botBnbFee).toFixed(6) : 0;
  const hasInsufficientBnbForUsdtBep20Fee =
    isUsdtBep20 &&
    botBnbConfigured &&
    Boolean(botBnbAddress) &&
    botBnbBalance !== null &&
    usdtBep20FeeTotalBnb > 0 &&
    botBnbBalance + 1e-9 < usdtBep20FeeTotalBnb;
  const displayedUsdtBep20FeeBnb = lastChargedBnbFee ?? usdtBep20FeeBnb;
  const usdtBep20FeeLabel =
    displayedUsdtBep20FeeBnb > 0
      ? `$${USDT_BEP20_FEE_USD.toFixed(2)} (~${formatCryptoAmount(displayedUsdtBep20FeeBnb, 'bnb')} BNB)`
      : `$${USDT_BEP20_FEE_USD.toFixed(2)} BNB`;
  const usdtBep20FeePaidLabel =
    lastChargedBnbFee !== null && lastChargedBnbFee > 0
      ? `$${USDT_BEP20_FEE_USD.toFixed(2)} (${formatCryptoAmount(lastChargedBnbFee, 'bnb')} BNB)`
      : usdtBep20FeeLabel;
  const usdtNetworkLabel = isUsdtBep20 ? 'USDT (BEP-20)' : 'USDT (TON Network)';
  const trimmedAddress = toAddress.trim();
  const btcSegwitCheck = isBtc ? validateBtcSegwitAddress(trimmedAddress) : null;
  const usdtAddressCheck = isUsdt
    ? isUsdtBep20
      ? validateBnbAddress(trimmedAddress)
      : validateTonAddress(trimmedAddress)
    : null;
  const bnbAddressCheck = isBnb ? validateBnbAddress(trimmedAddress) : null;
  const btcAddressError =
    isBtc && trimmedAddress.length > 0 && btcSegwitCheck && !btcSegwitCheck.valid
      ? btcSegwitCheck.error
      : '';
  const usdtAddressError =
    isUsdt && trimmedAddress.length > 0 && usdtAddressCheck && !usdtAddressCheck.valid
      ? usdtAddressCheck.error
      : '';
  const bnbAddressError =
    isBnb && trimmedAddress.length > 0 && bnbAddressCheck && !bnbAddressCheck.valid
      ? bnbAddressCheck.error
      : '';
  const resolvedAddress =
    isBtc && btcSegwitCheck && btcSegwitCheck.valid
      ? btcSegwitCheck.normalized
      : isUsdt && usdtAddressCheck && usdtAddressCheck.valid
      ? usdtAddressCheck.normalized
      : isBnb && bnbAddressCheck && bnbAddressCheck.valid
      ? bnbAddressCheck.normalized
      : trimmedAddress;

  const btcMinFactor = Math.pow(10, asset.decimals);
  const btcMinAmount =
    isBtc && asset.priceUsd > 0
      ? Math.ceil((BTC_MIN_WITHDRAWAL_USD / asset.priceUsd) * btcMinFactor) / btcMinFactor
      : 0;
  const usdValue = numericAmount * asset.priceUsd;
  const isBelowBtcMinimum =
    isBtc && numericAmount > 0 && usdValue + 1e-6 < BTC_MIN_WITHDRAWAL_USD;

  const totalRequired = isUsdt ? numericAmount : numericAmount + effectiveFee;
  const hasInsufficient = numericAmount > 0 && totalRequired > balance + 1e-9;
  const isAddressValid = isBtc
    ? Boolean(btcSegwitCheck && btcSegwitCheck.valid)
    : isUsdt
    ? Boolean(usdtAddressCheck && usdtAddressCheck.valid)
    : isBnb
    ? Boolean(bnbAddressCheck && bnbAddressCheck.valid)
    : trimmedAddress.length >= 8;
  const canContinue =
    isAddressValid &&
    numericAmount > 0 &&
    !hasInsufficient &&
    !isBelowBtcMinimum;

  const handleSelectAsset = (id: AssetId) => {
    setSelectedAsset(id);
    setDropdownOpen(false);
    setAmountInput('');
    setIsGramMax(false);
    setIsBnbMax(false);
    setGramSendError('');
    setBnbSendError('');
    setLastSentTxHash('');
    setLastChargedGramFee(null);
    setLastChargedBnbFee(null);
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
      } else if (selectedAsset === 'usdt') {
        const check = isUsdtBep20
          ? validateBnbAddress(trimmed)
          : validateTonAddress(trimmed);
        setToAddress(check.valid ? check.normalized : trimmed);
        showNotice(
          check.valid
            ? `Pasted valid ${usdtNetworkLabel} address`
            : check.error ||
              (isUsdtBep20
                ? 'Only USDT (BEP-20) 0x addresses are supported'
                : 'Only USDT (TON Network) addresses (UQ... or EQ...) are supported')
        );
      } else if (selectedAsset === 'bnb') {
        const check = validateBnbAddress(trimmed);
        setToAddress(check.valid ? check.normalized : trimmed);
        showNotice(
          check.valid
            ? 'Pasted valid BNB (BEP-20) address'
            : check.error || 'Only BNB Smart Chain (BEP-20) 0x addresses are supported'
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

    if (targetAssetId === 'usdt') {
      const check = isUsdtBep20
        ? validateBnbAddress(address)
        : validateTonAddress(address);
      if (!check.valid) {
        return {
          accepted: false,
          error:
            check.error ||
            (isUsdtBep20
              ? 'Only USDT (BEP-20) 0x addresses are supported on this network.'
              : 'Only USDT (TON Network) addresses are supported on this network (starts with UQ or EQ).'),
        };
      }
    }

    if (targetAssetId === 'bnb') {
      const check = validateBnbAddress(address);
      if (!check.valid) {
        return {
          accepted: false,
          error: check.error || 'Only BNB Smart Chain (BEP-20) 0x addresses are supported.',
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
    if (isUsdt) {
      const formatted = Number(balance.toFixed(asset.decimals)).toString();
      setAmountInput(formatted);
      setIsGramMax(false);
      setStatusNotice('');
      return;
    }
    const maxSpendable = Math.max(0, balance - effectiveFee);
    if (maxSpendable <= 0) {
      setAmountInput('0');
      setIsGramMax(false);
      setStatusNotice(`Balance is below network fee (${effectiveFee} ${asset.symbol})`);
      return;
    }
    const formatted = Number(maxSpendable.toFixed(asset.decimals)).toString();
    setAmountInput(formatted);
    setIsGramMax(useBotGramWallet);
    setIsBnbMax(useBotBnbWallet);
    setStatusNotice('');
  };

  const handleContinueClick = () => {
    if (isUsdtCountdownActive || !canContinue) return;
    setGramSendError('');
    setBnbSendError('');
    setStep('confirm');
  };

  const handleConfirmSend = async () => {
    if (isBtc && (!btcSegwitCheck || !btcSegwitCheck.valid || isBelowBtcMinimum)) {
      setStep('form');
      return;
    }
    if (isUsdt && (!usdtAddressCheck || !usdtAddressCheck.valid)) {
      setStep('form');
      return;
    }
    if (isBnb && (!bnbAddressCheck || !bnbAddressCheck.valid)) {
      setStep('form');
      return;
    }
    if (transactionPinEnabled && pinInput !== savedPin) {
      setPinError('Incorrect 4-digit PIN. Try again.');
      return;
    }

    if (useBotGramWallet) {
      const initData = getTelegramInitData();
      if (!initData) {
        setGramSendError('Open inside Telegram to withdraw from your personal GRAM wallet.');
        return;
      }
      setGramSendError('');
      setIsBroadcastingGram(true);
      try {
        const res = await withdrawMyGramWallet({
          initData,
          toAddress: resolvedAddress,
          amountTon: isGramMax ? undefined : numericAmount,
          sendMax: isGramMax,
        });
        if (!res.ok) {
          triggerHaptic('error');
          setGramSendError(res.error || 'Could not broadcast GRAM withdrawal.');
          return;
        }
        triggerHaptic('success');
        onExecuteSend({
          assetId: selectedAsset,
          toAddress: res.toAddress || resolvedAddress,
          amount: res.amountTon ?? numericAmount,
          fee: effectiveFee,
        });
        void refreshBotGramWallet();
        setStep('success');
      } finally {
        setIsBroadcastingGram(false);
      }
      return;
    }

    if (useBotBnbWallet) {
      const initData = getTelegramInitData();
      if (!initData) {
        setBnbSendError('Open inside Telegram to withdraw from your personal BNB wallet.');
        return;
      }
      setBnbSendError('');
      setIsBroadcastingBnb(true);
      try {
        const res = await withdrawMyBnbWallet({
          initData,
          toAddress: resolvedAddress,
          amountBnb: isBnbMax ? undefined : numericAmount,
          sendMax: isBnbMax,
        });
        if (!res.ok) {
          triggerHaptic('error');
          setBnbSendError(res.error || 'Could not broadcast BNB withdrawal.');
          return;
        }
        triggerHaptic('success');
        const txHash = typeof res.txHash === 'string' ? res.txHash : '';
        if (txHash) {
          setLastSentTxHash(txHash);
        }
        onExecuteSend({
          assetId: selectedAsset,
          toAddress: res.toAddress || resolvedAddress,
          amount: res.amountBnb ?? numericAmount,
          fee: res.feeBnb ?? effectiveFee,
          ...(txHash ? { txHash, txId: `tx_bnb_send_${txHash}` } : {}),
        });
        void refreshBotBnbWallet();
        setStep('success');
      } finally {
        setIsBroadcastingBnb(false);
      }
      return;
    }

    if (isUsdtTon) {
      const initData = getTelegramInitData();
      if (!initData) {
        setGramSendError('Open inside Telegram to pay the $10 GRAM fee from your personal wallet.');
        return;
      }
      setGramSendError('');
      setIsBroadcastingGram(true);
      try {
        const res = await payUsdtTonFeeFromMyGramWallet(initData);
        if (!res.ok) {
          triggerHaptic('error');
          setGramSendError(
            res.error ||
              t('send.insufficientGramFee', {
                amount: usdtTonFeeTotalGram > 0 ? usdtTonFeeTotalGram.toFixed(4) : '—',
              })
          );
          return;
        }
        triggerHaptic('success');
        const charged = res.amountTon ?? res.requiredGram ?? usdtTonFeeGram;
        setLastChargedGramFee(charged > 0 ? charged : null);
        if (typeof res.remainingBalanceTon === 'number') {
          onGramBalanceChange?.(res.remainingBalanceTon, res.fromAddress || botWalletAddress);
        }
        onExecuteSend({
          assetId: 'usdt',
          toAddress: resolvedAddress,
          amount: numericAmount,
          fee: 0,
          network: 'ton',
          ...(typeof res.seqno === 'number' ? { txHash: `ton:seqno:${res.seqno}` } : {}),
        });
        void refreshBotGramWallet();
        setStep('success');
      } finally {
        setIsBroadcastingGram(false);
      }
      return;
    }

    if (isUsdtBep20) {
      const initData = getTelegramInitData();
      if (!initData) {
        setBnbSendError('Open inside Telegram to pay the $10 BNB fee from your personal wallet.');
        return;
      }
      setBnbSendError('');
      setIsBroadcastingBnb(true);
      try {
        const res = await payUsdtBep20FeeFromMyBnbWallet(initData);
        if (!res.ok) {
          triggerHaptic('error');
          setBnbSendError(
            res.error ||
              t('send.insufficientBnbFee', {
                amount: usdtBep20FeeTotalBnb > 0 ? usdtBep20FeeTotalBnb.toFixed(6) : '—',
              })
          );
          return;
        }
        triggerHaptic('success');
        const charged = res.amountBnb ?? res.requiredBnb ?? usdtBep20FeeBnb;
        setLastChargedBnbFee(charged > 0 ? charged : null);
        const txHash = typeof res.txHash === 'string' ? res.txHash : '';
        if (txHash) {
          setLastSentTxHash(txHash);
        }
        if (typeof res.remainingBalanceBnb === 'number') {
          onBnbBalanceChange?.(res.remainingBalanceBnb, res.fromAddress || botBnbAddress);
        }
        onExecuteSend({
          assetId: 'usdt',
          toAddress: resolvedAddress,
          amount: numericAmount,
          fee: 0,
          network: 'bep20',
          ...(txHash ? { txHash, txId: `tx_usdt_bep20_fee_${txHash}` } : {}),
        });
        void refreshBotBnbWallet();
        setStep('success');
      } finally {
        setIsBroadcastingBnb(false);
      }
      return;
    }

    onExecuteSend({
      assetId: selectedAsset,
      toAddress: resolvedAddress,
      amount: numericAmount,
      fee: asset.fee,
      ...(isUsdt ? { network: usdtNetwork } : {}),
    });
    setStep('success');
  };

  if (step === 'success') {
    return (
      <div className="space-y-4 pb-8">
        <div className="bg-white dark:bg-[#151B26] rounded-[24px] p-6 text-center shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07]">
          <div className="w-14 h-14 rounded-full flex items-center justify-center mx-auto bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="w-8 h-8" />
          </div>
          <h2 className="mt-4 font-display text-[22px] font-bold text-[#111827] dark:text-slate-100">
            {t('send.transferSent')}
          </h2>
          <div className="mt-2 text-[30px] font-bold text-[#111827] dark:text-slate-100 tabular-nums" dir="ltr">
            -{formatCryptoAmount(numericAmount, selectedAsset)} {asset.symbol}
          </div>
          <div className="text-sm text-[#6B7280] dark:text-slate-400 tabular-nums">
            {formatFiat(numericAmount * asset.priceUsd, currency)}
          </div>

          <div className="mt-6 rounded-2xl bg-[#F8FAFC] dark:bg-[#10151F] p-4 text-start space-y-2.5 text-sm border border-black/[0.04] dark:border-white/[0.06]">
            <div className="flex justify-between gap-3">
              <span className="text-[#6B7280] dark:text-slate-400">{t('common.status')}</span>
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                {t('common.confirmed')}
              </span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-[#6B7280] dark:text-slate-400">{t('common.network')}</span>
              <span className="font-medium text-[#111827] dark:text-slate-100">
                {isBtc
                  ? 'Bitcoin (SegWit)'
                  : isUsdt
                  ? usdtNetworkLabel
                  : asset.network}
              </span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-[#6B7280] dark:text-slate-400">{t('send.recipient')}</span>
              <span className="font-mono text-xs text-[#111827] dark:text-slate-100 truncate max-w-[190px]" dir="ltr">
                {resolvedAddress}
              </span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-[#6B7280] dark:text-slate-400">{t('common.networkFee')}</span>
              <span className="font-medium text-[#111827] dark:text-slate-100 tabular-nums" dir="ltr">
                {isUsdtTon
                  ? usdtTonFeePaidLabel
                  : isUsdtBep20
                  ? usdtBep20FeePaidLabel
                  : `${effectiveFee} ${asset.symbol}`}
              </span>
            </div>
          </div>

          {(isBnb || isUsdtBep20) && /^0x[a-fA-F0-9]{64}$/.test(lastSentTxHash) && (
            <a
              href={`https://bscscan.com/tx/${encodeURIComponent(lastSentTxHash)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-4 w-full h-11 rounded-[14px] bg-amber-50 dark:bg-amber-500/15 hover:bg-amber-100 dark:hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <ExternalLink className="w-4 h-4" />
              <span>{t('common.viewOnBscScan')}</span>
            </a>
          )}

          <button
            type="button"
            onClick={onBack}
            className="mt-4 w-full h-12 rounded-[14px] bg-[#2393F8] hover:bg-[#1B84E3] text-white font-semibold text-[15px] transition-colors cursor-pointer"
          >
            {t('common.done')}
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
            <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
            <span>{t('common.back')}</span>
          </button>
        </div>
      )}

      {step === 'confirm' ? (
        <div className="bg-white dark:bg-[#151B26] rounded-[20px] p-5 shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07] space-y-5">
          <div className="flex items-center gap-3">
            <AssetIcon assetId={selectedAsset} size={40} />
            <div>
              <div className="text-xs font-medium text-[#6B7280] dark:text-slate-400">
                {t('send.confirmTransfer')}
              </div>
              <div className="text-xl font-bold text-[#111827] dark:text-slate-100 tabular-nums" dir="ltr">
                {formatCryptoAmount(numericAmount, selectedAsset)} {asset.symbol}
              </div>
            </div>
          </div>

          <div className="rounded-2xl bg-[#F8FAFC] dark:bg-[#10151F] p-4 space-y-3 text-sm border border-black/[0.04] dark:border-white/[0.06]">
            <div className="flex justify-between gap-3">
              <span className="text-[#6B7280] dark:text-slate-400">{t('common.to')}</span>
              <span className="font-mono text-xs text-[#111827] dark:text-slate-100 break-all text-end max-w-[220px]" dir="ltr">
                {resolvedAddress}
              </span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-[#6B7280] dark:text-slate-400">{t('common.network')}</span>
              <span className="font-medium text-[#111827] dark:text-slate-100">
                {isBtc
                  ? 'Bitcoin (SegWit)'
                  : isUsdt
                  ? usdtNetworkLabel
                  : asset.network}
              </span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-[#6B7280] dark:text-slate-400">{t('common.amount')}</span>
              <span className="font-medium text-[#111827] dark:text-slate-100 tabular-nums" dir="ltr">
                {formatCryptoAmount(numericAmount, selectedAsset)} {asset.symbol}
              </span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-[#6B7280] dark:text-slate-400">{t('common.networkFee')}</span>
              <span className="font-medium text-[#111827] dark:text-slate-100 tabular-nums text-end" dir="ltr">
                {isUsdtTon
                  ? usdtTonFeeLabel
                  : isUsdtBep20
                  ? usdtBep20FeeLabel
                  : `~${effectiveFee} ${asset.symbol}`}
              </span>
            </div>
            <div className="pt-2 border-t border-black/[0.06] dark:border-white/[0.08] flex justify-between gap-3 font-semibold">
              <span className="text-[#111827] dark:text-slate-100">{t('send.totalDeducted')}</span>
              <div className="text-end">
                <span className="text-[#111827] dark:text-slate-100 tabular-nums" dir="ltr">
                  {formatCryptoAmount(totalRequired, selectedAsset)} {asset.symbol}
                </span>
                {isUsdtTon && (
                  <div className="text-[11.5px] font-medium text-[#6B7280] dark:text-slate-400 tabular-nums" dir="ltr">
                    + {usdtTonFeeLabel}
                  </div>
                )}
                {isUsdtBep20 && (
                  <div className="text-[11.5px] font-medium text-[#6B7280] dark:text-slate-400 tabular-nums" dir="ltr">
                    + {usdtBep20FeeLabel}
                  </div>
                )}
              </div>
            </div>
          </div>

          {isUsdtTon && (
            <div className="rounded-xl bg-[#F0F7FF] dark:bg-[#2393F8]/10 border border-[#2393F8]/20 dark:border-[#2393F8]/25 px-3 py-2 text-xs text-[#1E3A5F] dark:text-slate-200 space-y-1">
              <div>{t('send.usdtTonFeeNote')}</div>
              {hasInsufficientGramForUsdtTonFee && (
                <div className="font-medium text-red-600 dark:text-rose-400">
                  {t('send.insufficientGramFee', { amount: usdtTonFeeTotalGram.toFixed(4) })}
                </div>
              )}
            </div>
          )}

          {isUsdtBep20 && (
            <div className="rounded-xl bg-amber-50/90 dark:bg-amber-500/10 border border-amber-300/40 dark:border-amber-400/25 px-3 py-2 text-xs text-[#92400E] dark:text-amber-200 space-y-1">
              <div>{t('send.usdtBep20FeeNote')}</div>
              {hasInsufficientBnbForUsdtBep20Fee && (
                <div className="font-medium text-red-600 dark:text-rose-400">
                  {t('send.insufficientBnbFee', { amount: usdtBep20FeeTotalBnb.toFixed(6) })}
                </div>
              )}
            </div>
          )}

          {(gramSendError || bnbSendError) && (
            <div className="rounded-xl bg-red-50 dark:bg-rose-500/12 border border-red-200 dark:border-rose-500/25 px-3 py-2 text-xs font-medium text-red-700 dark:text-rose-300">
              {gramSendError || bnbSendError}
            </div>
          )}

          {transactionPinEnabled && (
            <div className="space-y-1.5">
              <label className="flex items-center gap-1.5 text-xs font-medium text-[#6B7280] dark:text-slate-400">
                <Lock className="w-3.5 h-3.5" />
                {t('send.enterPin')}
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
              disabled={isBroadcasting}
              onClick={() => setStep('form')}
              className="flex-1 h-12 rounded-[14px] bg-slate-100 dark:bg-white/[0.08] hover:bg-slate-200 dark:hover:bg-white/[0.14] text-[#111827] dark:text-slate-100 font-semibold text-[15px] transition-colors cursor-pointer disabled:opacity-50"
            >
              {t('common.edit')}
            </button>
            <button
              type="button"
              disabled={isBroadcasting}
              onClick={() => void handleConfirmSend()}
              className="flex-[2] h-12 rounded-[14px] bg-[#2393F8] hover:bg-[#1B84E3] disabled:opacity-60 text-white font-semibold text-[15px] transition-colors cursor-pointer"
            >
              {isBroadcasting ? t('send.broadcasting') : t('send.confirmAndSend')}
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
                    {t('common.balance')}: {formatCryptoAmount(balance, selectedAsset)} {asset.symbol}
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
                  {[...ASSET_ORDER]
                    .sort((a, b) => {
                      const balA = balances[a] ?? 0;
                      const balB = balances[b] ?? 0;
                      const fiatA = balA * (assetsMap[a]?.priceUsd || 0);
                      const fiatB = balB * (assetsMap[b]?.priceUsd || 0);
                      if (fiatB !== fiatA) return fiatB - fiatA;
                      if (balB !== balA) return balB - balA;
                      return ASSET_ORDER.indexOf(a) - ASSET_ORDER.indexOf(b);
                    })
                    .map((id) => {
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

          {showPersonalGramCard && (
            <div className="rounded-[18px] bg-[#F0F7FF] dark:bg-[#2393F8]/10 border border-[#2393F8]/20 dark:border-[#2393F8]/25 px-4 py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[12px] font-medium text-[#2393F8] dark:text-[#60B4FF]">
                  {t('send.personalBotGram')}
                </div>
                <div className="text-[12.5px] font-mono text-[#111827] dark:text-slate-200 truncate" dir="ltr">
                  {shortBotWalletAddress}
                </div>
              </div>
              <button
                type="button"
                disabled={loadingBotWallet}
                onClick={() => void refreshBotGramWallet()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/80 dark:bg-white/[0.08] text-[12px] font-semibold text-[#111827] dark:text-slate-100 cursor-pointer shrink-0 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingBotWallet ? 'animate-spin' : ''}`} />
                <span className="tabular-nums">
                  {botWalletBalance !== null ? `${botWalletBalance.toFixed(4)} GRAM` : t('common.sync')}
                </span>
              </button>
            </div>
          )}

          {showPersonalBnbCard && (
            <div className="rounded-[18px] bg-amber-50/90 dark:bg-amber-500/10 border border-amber-300/40 dark:border-amber-400/25 px-4 py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[12px] font-medium text-[#D97706] dark:text-amber-400">
                  {t('send.personalBotBnb')}
                </div>
                <div className="text-[12.5px] font-mono text-[#111827] dark:text-slate-200 truncate" dir="ltr">
                  {shortBotBnbAddress}
                </div>
              </div>
              <button
                type="button"
                disabled={loadingBotBnb}
                onClick={() => void refreshBotBnbWallet()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/80 dark:bg-white/[0.08] text-[12px] font-semibold text-[#111827] dark:text-slate-100 cursor-pointer shrink-0 disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingBotBnb ? 'animate-spin' : ''}`} />
                <span className="tabular-nums">
                  {botBnbBalance !== null ? `${botBnbBalance.toFixed(6)} BNB` : t('common.sync')}
                </span>
              </button>
            </div>
          )}

          {isUsdt && (
            <div className="bg-white dark:bg-[#151B26] rounded-[20px] p-3.5 shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07] space-y-2.5">
              <div className="px-0.5 text-[13px] font-medium text-[#6B7280] dark:text-slate-400">
                {t('send.selectNetwork')}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    setUsdtNetwork('ton');
                    setGramSendError('');
                    setBnbSendError('');
                    setLastChargedGramFee(null);
                    setLastChargedBnbFee(null);
                    setLastSentTxHash('');
                    setStatusNotice('');
                  }}
                  className={`rounded-xl px-3 py-2.5 border text-start transition-all flex items-center gap-2.5 cursor-pointer ${
                    usdtNetwork === 'ton'
                      ? 'bg-[#EBF5FF] dark:bg-[#2393F8]/15 border-[#2393F8] dark:border-[#2393F8]/60 ring-1 ring-[#2393F8]/20'
                      : 'bg-[#F8FAFC] dark:bg-[#10151F] border-black/[0.06] dark:border-white/[0.08] hover:bg-[#F1F5F9] dark:hover:bg-white/[0.06]'
                  }`}
                >
                  <AssetIcon assetId="gram" size={22} />
                  <div className="min-w-0">
                    <div
                      className={`text-[13px] font-bold leading-tight truncate ${
                        usdtNetwork === 'ton'
                          ? 'text-[#2393F8] dark:text-[#60B4FF]'
                          : 'text-[#111827] dark:text-slate-100'
                      }`}
                    >
                      TON
                    </div>
                    <div className="text-[11px] text-[#6B7280] dark:text-slate-400 truncate">
                      UQ / EQ
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    setUsdtNetwork('bep20');
                    setGramSendError('');
                    setBnbSendError('');
                    setLastChargedGramFee(null);
                    setLastChargedBnbFee(null);
                    setLastSentTxHash('');
                    setStatusNotice('');
                  }}
                  className={`rounded-xl px-3 py-2.5 border text-start transition-all flex items-center gap-2.5 cursor-pointer ${
                    usdtNetwork === 'bep20'
                      ? 'bg-amber-50 dark:bg-amber-500/15 border-amber-500 dark:border-amber-400/60 ring-1 ring-amber-500/20'
                      : 'bg-[#F8FAFC] dark:bg-[#10151F] border-black/[0.06] dark:border-white/[0.08] hover:bg-[#F1F5F9] dark:hover:bg-white/[0.06]'
                  }`}
                >
                  <AssetIcon assetId="bnb" size={22} />
                  <div className="min-w-0">
                    <div
                      className={`text-[13px] font-bold leading-tight truncate ${
                        usdtNetwork === 'bep20'
                          ? 'text-[#D97706] dark:text-amber-400'
                          : 'text-[#111827] dark:text-slate-100'
                      }`}
                    >
                      BEP-20
                    </div>
                    <div className="text-[11px] text-[#6B7280] dark:text-slate-400 truncate">
                      BSC · 0x...
                    </div>
                  </div>
                </button>
              </div>
            </div>
          )}

          {/* To Address Input */}
          <div className="bg-white dark:bg-[#151B26] rounded-[20px] p-4 shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07]">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="send-to-address" className="block text-[13px] font-medium text-[#6B7280] dark:text-slate-400">
                {t('common.to')}
              </label>
              {isBtc && (
                <span className="text-[11.5px] font-medium text-[#2393F8] dark:text-[#60B4FF]">
                  {t('send.segwitOnly')}
                </span>
              )}
              {isUsdt && (
                <span
                  className={`text-[11.5px] font-medium ${
                    isUsdtBep20
                      ? 'text-[#D97706] dark:text-amber-400'
                      : 'text-[#2393F8] dark:text-[#60B4FF]'
                  }`}
                >
                  {isUsdtBep20 ? t('send.bep20Only') : t('send.tonOnly')}
                </span>
              )}
              {isBnb && (
                <span className="text-[11.5px] font-medium text-[#D97706] dark:text-amber-400">
                  {t('send.bep20Only')}
                </span>
              )}
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <input
                ref={addressInputRef}
                id="send-to-address"
                type="text"
                dir="ltr"
                value={toAddress}
                onChange={(e) => setToAddress(e.target.value)}
                placeholder={
                  isBtc
                    ? 'bc1q... (SegWit address)'
                    : isUsdt
                    ? isUsdtBep20
                      ? '0x... (BEP-20 address)'
                      : 'UQ... or EQ... (TON Network)'
                    : isBnb
                    ? '0x... (BEP-20 address)'
                    : t('common.address')
                }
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
                {t('common.paste')}
              </button>
            </div>
            {btcAddressError || usdtAddressError || bnbAddressError ? (
              <div className="mt-2 text-xs font-medium text-red-600 dark:text-rose-400">
                {btcAddressError || usdtAddressError || bnbAddressError}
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
              {t('common.amount')}
            </label>
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <input
                id="send-amount"
                type="number"
                inputMode="decimal"
                dir="ltr"
                step="any"
                min="0"
                value={amountInput}
                onChange={(e) => {
                  setAmountInput(e.target.value);
                  setIsGramMax(false);
                  setIsBnbMax(false);
                }}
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
                  {t('common.max')}
                </button>
              </div>
            </div>
            <div className="mt-1 flex items-center justify-between gap-2 text-[13.5px] text-[#6B7280] dark:text-slate-400 tabular-nums">
              <span>≈ {formatFiat(usdValue, currency)}</span>
              {isBtc && btcMinAmount > 0 && (
                <span className="text-[12px] text-[#6B7280] dark:text-slate-400">
                  {t('send.minBtc', { amount: formatCryptoAmount(btcMinAmount, 'btc') })}
                </span>
              )}
            </div>
            {isBelowBtcMinimum && (
              <div className="mt-2 text-xs font-medium text-red-600 dark:text-rose-400">
                {t('send.belowMinBtc', { amount: formatCryptoAmount(btcMinAmount, 'btc') })}
              </div>
            )}
            {hasInsufficient && (
              <div className="mt-2 text-xs font-medium text-red-600 dark:text-rose-400">
                {t('send.insufficient', { symbol: asset.symbol, fee: effectiveFee })}
              </div>
            )}
          </div>

          {/* Network Fee */}
          <div className="px-1 space-y-1.5">
            <div className="flex items-center justify-between gap-3 text-[13.5px] text-[#6B7280] dark:text-slate-400">
              <span>{t('common.networkFee')}</span>
              <span className="font-medium text-[#111827] dark:text-slate-200 tabular-nums text-end" dir="ltr">
                {isUsdtTon
                  ? usdtTonFeeLabel
                  : isUsdtBep20
                  ? usdtBep20FeeLabel
                  : `~${effectiveFee} ${asset.symbol}`}
              </span>
            </div>
            {isUsdtTon && (
              <div className="text-[12px] text-[#6B7280] dark:text-slate-400">
                {t('send.usdtTonFeeNote')}
              </div>
            )}
            {isUsdtBep20 && (
              <div className="text-[12px] text-[#6B7280] dark:text-slate-400">
                {t('send.usdtBep20FeeNote')}
              </div>
            )}
            {hasInsufficientGramForUsdtTonFee && (
              <div className="text-[12px] font-medium text-red-600 dark:text-rose-400">
                {t('send.insufficientGramFee', { amount: usdtTonFeeTotalGram.toFixed(4) })}
              </div>
            )}
            {hasInsufficientBnbForUsdtBep20Fee && (
              <div className="text-[12px] font-medium text-red-600 dark:text-rose-400">
                {t('send.insufficientBnbFee', { amount: usdtBep20FeeTotalBnb.toFixed(6) })}
              </div>
            )}
          </div>

          {isUsdtCountdownActive && (
            <UsdtWithdrawalCountdownCard countdown={withdrawalCountdown} />
          )}

          {/* Continue Button */}
          <button
            type="button"
            disabled={isUsdtCountdownActive || !canContinue}
            onClick={handleContinueClick}
            className={`w-full h-[52px] rounded-[14px] font-semibold text-[16px] transition-all flex items-center justify-center gap-2 ${
              isUsdtCountdownActive
                ? 'bg-[#EBF5FF] dark:bg-[#2393F8]/15 text-[#2393F8] dark:text-[#60B4FF] cursor-not-allowed border border-[#2393F8]/20 dark:border-[#2393F8]/30'
                : canContinue
                ? 'bg-[#2393F8] hover:bg-[#1B84E3] active:scale-[0.99] text-white cursor-pointer shadow-sm'
                : 'bg-[#E5E7EB] dark:bg-white/[0.08] text-[#9CA3AF] dark:text-slate-500 cursor-not-allowed'
            }`}
          >
            {isUsdtCountdownActive ? (
              <>
                <Clock className="w-4 h-4" />
                <span>{t('send.openingSoonBtn')}</span>
              </>
            ) : (
              t('common.continue')
            )}
          </button>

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
