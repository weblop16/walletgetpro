import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  ExternalLink,
  Gift,
  Lock,
  RefreshCw,
  ScanLine,
  Wallet,
  Zap,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { QRCodeSVG } from 'qrcode.react';
import {
  useTonAddress,
  useTonConnectModal,
  useTonConnectUI,
  useTonWallet,
} from '@tonconnect/ui-react';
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
  copyTextToClipboard,
  getTelegramInitData,
  scanQrWithTelegram,
  triggerHaptic,
} from '../utils/telegram';
import {
  fetchMyBnbWallet,
  fetchMyGramWallet,
  OnChainBnbDeposit,
  OnChainGramDeposit,
  payEarlyAccessFromMyGramWallet,
  withdrawMyBnbWallet,
  withdrawMyGramWallet,
} from '../services/telegramReferralService';

const USDT_EARLY_ACCESS_USD = 50;
const GRAM_GAS_RESERVE = 0.012;

interface SendScreenProps {
  initialAssetId: AssetId;
  assetsMap?: Record<AssetId, AssetConfig>;
  balances: Record<AssetId, number>;
  currency: CurrencyCode;
  invitedFriendsCount: number;
  usdtEarlyAccessUnlocked?: boolean;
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
  onInviteFriends: () => void;
  onUnlockUsdtEarlyAccess?: (payload: {
    method: 'ton_connect' | 'in_app' | 'bot_wallet';
    amountGram: number;
    fiatUsd: number;
    toAddress: string;
    txBoc?: string;
    fromAddress?: string;
  }) => void;
  onExecuteSend: (payload: {
    assetId: AssetId;
    toAddress: string;
    amount: number;
    fee: number;
    txHash?: string;
    txId?: string;
  }) => void;
}

export const SendScreen: React.FC<SendScreenProps> = ({
  initialAssetId,
  assetsMap = ASSETS,
  balances,
  currency,
  invitedFriendsCount,
  usdtEarlyAccessUnlocked = false,
  gramDepositAddress,
  onGramBalanceChange,
  bnbDepositAddress,
  onBnbBalanceChange,
  transactionPinEnabled,
  savedPin,
  showBackButton = true,
  onBack,
  onInviteFriends,
  onUnlockUsdtEarlyAccess,
  onExecuteSend,
}) => {
  const [tonConnectUI] = useTonConnectUI();
  const { open: openTonConnectModal } = useTonConnectModal();
  const tonWallet = useTonWallet();
  const tonAddress = useTonAddress(true);

  const [selectedAsset, setSelectedAsset] = useState<AssetId>(initialAssetId);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [toAddress, setToAddress] = useState('');
  const [amountInput, setAmountInput] = useState('');
  const [step, setStep] = useState<'form' | 'confirm' | 'success'>('form');
  const [isSending, setIsSending] = useState(false);
  const [showAlmostThereSheet, setShowAlmostThereSheet] = useState(false);
  const [showEarlyAccessSheet, setShowEarlyAccessSheet] = useState(false);
  const [isPayingEarlyAccess, setIsPayingEarlyAccess] = useState(false);
  const [earlyAccessError, setEarlyAccessError] = useState('');
  const [earlyAccessPinInput, setEarlyAccessPinInput] = useState('');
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
  const [earlyAccessCopied, setEarlyAccessCopied] = useState(false);
  const [isDepositingViaTonConnect, setIsDepositingViaTonConnect] = useState(false);
  const [earlyAccessDepositNotice, setEarlyAccessDepositNotice] = useState('');
  const sendTimerRef = useRef<number | null>(null);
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
    if (selectedAsset === 'gram' || selectedAsset === 'usdt' || showEarlyAccessSheet) {
      void refreshBotGramWallet();
    }
    if (selectedAsset === 'bnb') {
      void refreshBotBnbWallet();
    }
  }, [selectedAsset, showEarlyAccessSheet]);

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
  const remainingFriends = Math.max(0, 15 - invitedFriendsCount);
  const isUsdtBonusLocked = isUsdt && !usdtEarlyAccessUnlocked && remainingFriends > 0;
  const isUsdtOpeningSoon = isUsdt && !usdtEarlyAccessUnlocked && remainingFriends === 0;

  const gramAsset = assetsMap.gram;
  const gramBalance = balances.gram ?? 0;
  const shortBotWalletAddress =
    botWalletAddress && botWalletAddress.length > 14
      ? `${botWalletAddress.slice(0, 6)}...${botWalletAddress.slice(-4)}`
      : botWalletAddress;
  const shortBotBnbAddress =
    botBnbAddress && botBnbAddress.length > 14
      ? `${botBnbAddress.slice(0, 6)}...${botBnbAddress.slice(-4)}`
      : botBnbAddress;
  const earlyAccessGramAmount =
    gramAsset.priceUsd > 0
      ? Math.ceil((USDT_EARLY_ACCESS_USD / gramAsset.priceUsd) * 10000) / 10000
      : 0;
  const earlyAccessTotalNeededGram =
    earlyAccessGramAmount > 0 ? +(earlyAccessGramAmount + GRAM_GAS_RESERVE).toFixed(4) : 0;
  const earlyAccessShortfallGram =
    botWalletBalance !== null
      ? Math.max(0, +(earlyAccessTotalNeededGram - botWalletBalance).toFixed(4))
      : earlyAccessTotalNeededGram;
  const hasEnoughBotWalletGram =
    botWalletConfigured &&
    Boolean(botWalletAddress) &&
    botWalletBalance !== null &&
    botWalletBalance + 1e-9 >= earlyAccessTotalNeededGram;
  const earlyAccessDepositGram =
    earlyAccessShortfallGram > 0 ? earlyAccessShortfallGram : earlyAccessTotalNeededGram;
  const earlyAccessDepositNanotons =
    earlyAccessDepositGram > 0 ? BigInt(Math.ceil(earlyAccessDepositGram * 1e9)).toString() : '0';
  const hasEnoughInAppGram = earlyAccessGramAmount > 0 && gramBalance + 1e-9 >= earlyAccessGramAmount;
  const shortTonAddress =
    tonAddress && tonAddress.length > 14
      ? `${tonAddress.slice(0, 6)}...${tonAddress.slice(-4)}`
      : tonAddress;
  const isTonTestnet = tonWallet?.account?.chain === '-3';

  const trimmedAddress = toAddress.trim();
  const btcSegwitCheck = isBtc ? validateBtcSegwitAddress(trimmedAddress) : null;
  const usdtTonCheck = isUsdt ? validateTonAddress(trimmedAddress) : null;
  const bnbAddressCheck = isBnb ? validateBnbAddress(trimmedAddress) : null;
  const btcAddressError =
    isBtc && trimmedAddress.length > 0 && btcSegwitCheck && !btcSegwitCheck.valid
      ? btcSegwitCheck.error
      : '';
  const usdtAddressError =
    isUsdt && trimmedAddress.length > 0 && usdtTonCheck && !usdtTonCheck.valid
      ? usdtTonCheck.error
      : '';
  const bnbAddressError =
    isBnb && trimmedAddress.length > 0 && bnbAddressCheck && !bnbAddressCheck.valid
      ? bnbAddressCheck.error
      : '';
  const resolvedAddress =
    isBtc && btcSegwitCheck && btcSegwitCheck.valid
      ? btcSegwitCheck.normalized
      : isUsdt && usdtTonCheck && usdtTonCheck.valid
      ? usdtTonCheck.normalized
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

  const totalRequired =
    isUsdtBonusLocked || isUsdtOpeningSoon ? numericAmount : numericAmount + effectiveFee;
  const hasInsufficient = numericAmount > 0 && totalRequired > balance + 1e-9;
  const isAddressValid = isBtc
    ? Boolean(btcSegwitCheck && btcSegwitCheck.valid)
    : isUsdt
    ? Boolean(usdtTonCheck && usdtTonCheck.valid)
    : isBnb
    ? Boolean(bnbAddressCheck && bnbAddressCheck.valid)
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
    setIsGramMax(false);
    setIsBnbMax(false);
    setGramSendError('');
    setBnbSendError('');
    setLastSentTxHash('');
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
        const check = validateTonAddress(trimmed);
        setToAddress(check.valid ? check.normalized : trimmed);
        showNotice(
          check.valid
            ? 'Pasted valid USDT (TON Network) address'
            : check.error || 'Only USDT (TON Network) addresses (UQ... or EQ...) are supported'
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
      const check = validateTonAddress(address);
      if (!check.valid) {
        return {
          accepted: false,
          error:
            check.error ||
            'Only USDT (TON Network) addresses are supported for withdrawals (starts with UQ or EQ).',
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
    if (isUsdtBonusLocked || isUsdtOpeningSoon) {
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

  const handleOpenEarlyAccess = () => {
    setEarlyAccessError('');
    setEarlyAccessDepositNotice('');
    setEarlyAccessPinInput('');
    setShowEarlyAccessSheet(true);
    void refreshBotGramWallet();
  };

  const handleCopyEarlyAccessAddress = async () => {
    if (!botWalletAddress) return;
    const ok = await copyTextToClipboard(botWalletAddress);
    triggerHaptic(ok ? 'success' : 'warning');
    if (ok) {
      setEarlyAccessCopied(true);
      window.setTimeout(() => setEarlyAccessCopied(false), 2000);
    }
  };

  const handleDepositToPersonalGramWithTonConnect = async () => {
    if (!botWalletConfigured || !botWalletAddress) {
      setEarlyAccessError('Your personal GRAM deposit address is not ready yet.');
      return;
    }
    if (!tonWallet || !tonAddress) {
      setEarlyAccessError('');
      try {
        await openTonConnectModal();
      } catch {
        setEarlyAccessError('Could not open wallet selector. Please try again.');
      }
      return;
    }
    if (earlyAccessDepositNanotons === '0') {
      setEarlyAccessError('Unable to calculate the GRAM deposit amount right now.');
      return;
    }

    setEarlyAccessError('');
    setEarlyAccessDepositNotice('');
    setIsDepositingViaTonConnect(true);
    triggerHaptic('light');
    try {
      const result = await tonConnectUI.sendTransaction({
        validUntil: Math.floor(Date.now() / 1000) + 300,
        messages: [
          {
            address: botWalletAddress,
            amount: earlyAccessDepositNanotons,
          },
        ],
      });
      if (!result?.boc) {
        setEarlyAccessError('Deposit was not confirmed by your wallet.');
        return;
      }
      triggerHaptic('success');
      setEarlyAccessDepositNotice(
        `Deposit sent to your GRAM wallet! Wait ~10–20s for confirmation, then tap Refresh & Unlock.`
      );
      window.setTimeout(() => void refreshBotGramWallet(), 8000);
      window.setTimeout(() => void refreshBotGramWallet(), 18000);
    } catch (err) {
      triggerHaptic('warning');
      const message = err instanceof Error ? err.message.toLowerCase() : '';
      if (message.includes('reject') || message.includes('cancel') || message.includes('abort')) {
        setEarlyAccessError('Deposit cancelled in your connected wallet.');
      } else {
        setEarlyAccessError(
          `Could not complete deposit. Ensure your connected wallet has at least ~${earlyAccessDepositGram.toFixed(4)} GRAM plus network fee.`
        );
      }
    } finally {
      setIsDepositingViaTonConnect(false);
    }
  };

  const handlePayEarlyAccessInApp = () => {
    if (!onUnlockUsdtEarlyAccess) return;
    if (!hasEnoughInAppGram) {
      setEarlyAccessError(
        `Insufficient in-app GRAM balance. Need ${formatCryptoAmount(earlyAccessGramAmount, 'gram')} GRAM ($50.00 USD).`
      );
      return;
    }
    if (transactionPinEnabled && earlyAccessPinInput !== savedPin) {
      setEarlyAccessError('Incorrect 4-digit PIN. Try again.');
      return;
    }
    setEarlyAccessError('');
    onUnlockUsdtEarlyAccess({
      method: 'in_app',
      amountGram: earlyAccessGramAmount,
      fiatUsd: USDT_EARLY_ACCESS_USD,
      toAddress: gramAsset.address,
    });
    triggerHaptic('success');
    setShowEarlyAccessSheet(false);
    setEarlyAccessPinInput('');
    showNotice('USDT withdrawal early access unlocked!');
  };

  const handlePayEarlyAccessFromBotWallet = async () => {
    if (!onUnlockUsdtEarlyAccess) return;
    const initData = getTelegramInitData();
    if (!initData) {
      setEarlyAccessError('Open inside Telegram to pay from your personal bot GRAM wallet.');
      return;
    }
    setEarlyAccessError('');
    setIsPayingEarlyAccess(true);
    triggerHaptic('light');
    try {
      const res = await payEarlyAccessFromMyGramWallet(initData);
      if (!res.ok) {
        triggerHaptic('warning');
        setEarlyAccessError(
          res.error ||
            `Could not deduct GRAM from your bot wallet. Deposit at least ~${formatCryptoAmount(earlyAccessGramAmount, 'gram')} GRAM plus gas.`
        );
        return;
      }
      onUnlockUsdtEarlyAccess({
        method: 'bot_wallet',
        amountGram: res.amountTon ?? earlyAccessGramAmount,
        fiatUsd: res.fiatUsd ?? USDT_EARLY_ACCESS_USD,
        toAddress: res.toAddress || gramAsset.address,
        fromAddress: res.fromAddress || botWalletAddress,
        txBoc: typeof res.seqno === 'number' ? `ton:seqno:${res.seqno}` : undefined,
      });
      triggerHaptic('success');
      setShowEarlyAccessSheet(false);
      showNotice('USDT withdrawal early access unlocked!');
      void refreshBotGramWallet();
    } finally {
      setIsPayingEarlyAccess(false);
    }
  };

  const handleContinueClick = () => {
    if (isUsdtOpeningSoon) {
      handleOpenEarlyAccess();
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
    setGramSendError('');
    setBnbSendError('');
    setStep('confirm');
  };

  const handleConfirmSend = async () => {
    if (isBtc && (!btcSegwitCheck || !btcSegwitCheck.valid || isBelowBtcMinimum)) {
      setStep('form');
      return;
    }
    if (isUsdt && (!usdtTonCheck || !usdtTonCheck.valid)) {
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

    onExecuteSend({
      assetId: selectedAsset,
      toAddress: resolvedAddress,
      amount: numericAmount,
      fee: asset.fee,
    });
    setStep('success');
  };

  if (step === 'success') {
    const isPendingUsdtWithdrawal = isUsdt && usdtEarlyAccessUnlocked;
    return (
      <div className="space-y-4 pb-8">
        <div className="bg-white dark:bg-[#151B26] rounded-[24px] p-6 text-center shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07]">
          <div
            className={`w-14 h-14 rounded-full flex items-center justify-center mx-auto ${
              isPendingUsdtWithdrawal
                ? 'bg-amber-50 dark:bg-amber-500/15 text-amber-600 dark:text-amber-400'
                : 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {isPendingUsdtWithdrawal ? (
              <Clock className="w-8 h-8" />
            ) : (
              <CheckCircle2 className="w-8 h-8" />
            )}
          </div>
          <h2 className="mt-4 font-display text-[22px] font-bold text-[#111827] dark:text-slate-100">
            {isPendingUsdtWithdrawal ? 'Withdrawal pending' : 'Transfer sent'}
          </h2>
          <div className="mt-2 text-[30px] font-bold text-[#111827] dark:text-slate-100 tabular-nums">
            -{formatCryptoAmount(numericAmount, selectedAsset)} {asset.symbol}
          </div>
          <div className="text-sm text-[#6B7280] dark:text-slate-400 tabular-nums">
            {formatFiat(numericAmount * asset.priceUsd, currency)}
          </div>

          <div className="mt-6 rounded-2xl bg-[#F8FAFC] dark:bg-[#10151F] p-4 text-left space-y-2.5 text-sm border border-black/[0.04] dark:border-white/[0.06]">
            <div className="flex justify-between gap-3">
              <span className="text-[#6B7280] dark:text-slate-400">Status</span>
              <span
                className={`font-semibold ${
                  isPendingUsdtWithdrawal
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {isPendingUsdtWithdrawal ? 'Pending' : 'Confirmed'}
              </span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-[#6B7280] dark:text-slate-400">Network</span>
              <span className="font-medium text-[#111827] dark:text-slate-100">
                {isBtc
                  ? 'Bitcoin (SegWit)'
                  : isUsdt
                  ? 'USDT (TON Network)'
                  : asset.network}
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
                {effectiveFee} {asset.symbol}
              </span>
            </div>
          </div>

          {isPendingUsdtWithdrawal && (
            <p className="mt-3 text-xs text-[#6B7280] dark:text-slate-400 leading-relaxed">
              Your USDT withdrawal on the TON Network is now pending and visible in your transaction
              activity.
            </p>
          )}

          {isBnb && /^0x[a-fA-F0-9]{64}$/.test(lastSentTxHash) && (
            <a
              href={`https://bscscan.com/tx/${encodeURIComponent(lastSentTxHash)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-4 w-full h-11 rounded-[14px] bg-amber-50 dark:bg-amber-500/15 hover:bg-amber-100 dark:hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <ExternalLink className="w-4 h-4" />
              <span>View on BscScan</span>
            </a>
          )}

          <button
            type="button"
            onClick={onBack}
            className="mt-4 w-full h-12 rounded-[14px] bg-[#2393F8] hover:bg-[#1B84E3] text-white font-semibold text-[15px] transition-colors cursor-pointer"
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
                {isBtc
                  ? 'Bitcoin (SegWit)'
                  : isUsdt
                  ? 'USDT (TON Network)'
                  : asset.network}
              </span>
            </div>
            {isUsdt && usdtEarlyAccessUnlocked && (
              <div className="flex justify-between gap-3">
                <span className="text-[#6B7280] dark:text-slate-400">Status</span>
                <span className="font-semibold text-amber-600 dark:text-amber-400">
                  Pending after submit
                </span>
              </div>
            )}
            <div className="flex justify-between gap-3">
              <span className="text-[#6B7280] dark:text-slate-400">Amount</span>
              <span className="font-medium text-[#111827] dark:text-slate-100 tabular-nums">
                {formatCryptoAmount(numericAmount, selectedAsset)} {asset.symbol}
              </span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-[#6B7280] dark:text-slate-400">Network fee</span>
              <span className="font-medium text-[#111827] dark:text-slate-100 tabular-nums">
                ~{effectiveFee} {asset.symbol}
              </span>
            </div>
            <div className="pt-2 border-t border-black/[0.06] dark:border-white/[0.08] flex justify-between gap-3 font-semibold">
              <span className="text-[#111827] dark:text-slate-100">Total deducted</span>
              <span className="text-[#111827] dark:text-slate-100 tabular-nums">
                {formatCryptoAmount(totalRequired, selectedAsset)} {asset.symbol}
              </span>
            </div>
          </div>

          {(gramSendError || bnbSendError) && (
            <div className="rounded-xl bg-red-50 dark:bg-rose-500/12 border border-red-200 dark:border-rose-500/25 px-3 py-2 text-xs font-medium text-red-700 dark:text-rose-300">
              {gramSendError || bnbSendError}
            </div>
          )}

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
              disabled={isBroadcasting}
              onClick={() => setStep('form')}
              className="flex-1 h-12 rounded-[14px] bg-slate-100 dark:bg-white/[0.08] hover:bg-slate-200 dark:hover:bg-white/[0.14] text-[#111827] dark:text-slate-100 font-semibold text-[15px] transition-colors cursor-pointer disabled:opacity-50"
            >
              Edit
            </button>
            <button
              type="button"
              disabled={isBroadcasting}
              onClick={() => void handleConfirmSend()}
              className="flex-[2] h-12 rounded-[14px] bg-[#2393F8] hover:bg-[#1B84E3] disabled:opacity-60 text-white font-semibold text-[15px] transition-colors cursor-pointer"
            >
              {isBroadcasting ? 'Broadcasting…' : 'Confirm & Send'}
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

          {useBotGramWallet && (
            <div className="rounded-[18px] bg-[#F0F7FF] dark:bg-[#2393F8]/10 border border-[#2393F8]/20 dark:border-[#2393F8]/25 px-4 py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[12px] font-medium text-[#2393F8] dark:text-[#60B4FF]">
                  Personal Bot GRAM Wallet
                </div>
                <div className="text-[12.5px] font-mono text-[#111827] dark:text-slate-200 truncate">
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
                  {botWalletBalance !== null ? `${botWalletBalance.toFixed(4)} GRAM` : 'Sync'}
                </span>
              </button>
            </div>
          )}

          {useBotBnbWallet && (
            <div className="rounded-[18px] bg-amber-50/90 dark:bg-amber-500/10 border border-amber-300/40 dark:border-amber-400/25 px-4 py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[12px] font-medium text-[#D97706] dark:text-amber-400">
                  Personal Bot BNB Wallet (BEP-20)
                </div>
                <div className="text-[12.5px] font-mono text-[#111827] dark:text-slate-200 truncate">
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
                  {botBnbBalance !== null ? `${botBnbBalance.toFixed(6)} BNB` : 'Sync'}
                </span>
              </button>
            </div>
          )}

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
              {isUsdt && (
                <span className="text-[11.5px] font-medium text-[#2393F8] dark:text-[#60B4FF]">
                  TON Network (UQ... / EQ...) only
                </span>
              )}
              {isBnb && (
                <span className="text-[11.5px] font-medium text-[#D97706] dark:text-amber-400">
                  BEP-20 (0x...) only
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
                placeholder={
                  isBtc
                    ? 'bc1q... (SegWit address)'
                    : isUsdt
                    ? 'UQ... or EQ... (TON Network)'
                    : isBnb
                    ? '0x... (BEP-20 address)'
                    : 'Address'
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
                Paste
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
                Insufficient {asset.symbol} balance (including {effectiveFee} {asset.symbol} fee).
              </div>
            )}
          </div>

          {/* Network Fee */}
          <div className="px-1 flex items-center justify-between text-[13.5px] text-[#6B7280] dark:text-slate-400">
            <span>Network fee</span>
            <span className="font-medium text-[#111827] dark:text-slate-200 tabular-nums">
              ~{effectiveFee} {asset.symbol}
            </span>
          </div>

          {isUsdt && usdtEarlyAccessUnlocked && (
            <div className="rounded-[18px] bg-emerald-50 dark:bg-emerald-500/12 border border-emerald-200 dark:border-emerald-500/25 px-4 py-3 flex items-center gap-3">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <div className="text-[13px] leading-snug">
                <div className="font-semibold text-emerald-900 dark:text-emerald-200">
                  Early access active
                </div>
                <div className="text-emerald-700 dark:text-emerald-300/90 mt-0.5">
                  USDT withdrawals are unlocked (TON Network only). Submitted withdrawals appear as
                  Pending in your transaction activity.
                </div>
              </div>
            </div>
          )}

          {isUsdt && !usdtEarlyAccessUnlocked && (
            <div className="rounded-[18px] bg-[#EBF5FF] dark:bg-[#2393F8]/12 border border-[#2393F8]/20 dark:border-[#2393F8]/30 p-4 space-y-3">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-[#2393F8]/15 dark:bg-[#2393F8]/20 text-[#2393F8] dark:text-[#60B4FF] flex items-center justify-center shrink-0">
                  <Zap className="w-4 h-4" />
                </div>
                <div className="min-w-0 text-[13px] leading-snug">
                  <div className="font-semibold text-[#111827] dark:text-slate-100">
                    USDT Withdrawal Early Access
                  </div>
                  <div className="text-[#4B5563] dark:text-slate-300 mt-0.5">
                    {isUsdtOpeningSoon
                      ? 'You qualified with 15+ referrals. Free withdrawals open soon — or deposit $50.00 in GRAM to your personal GRAM wallet to unlock USDT (TON Network) withdrawals.'
                      : 'Deposit $50.00 USD in GRAM to your personal GRAM wallet to unlock USDT (TON Network) withdrawals.'}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 text-[12px] pt-2 border-t border-[#2393F8]/15 dark:border-[#2393F8]/25">
                <span className="text-[#4B5563] dark:text-slate-300 tabular-nums">
                  Required: <strong className="text-[#111827] dark:text-slate-100">$50.00</strong> (~
                  {formatCryptoAmount(earlyAccessTotalNeededGram, 'gram')} GRAM)
                </span>
                <span
                  className={
                    hasEnoughBotWalletGram
                      ? 'text-emerald-700 dark:text-emerald-400 font-medium tabular-nums'
                      : 'text-[#6B7280] dark:text-slate-400 tabular-nums'
                  }
                >
                  {botWalletConfigured && botWalletAddress
                    ? botWalletBalance !== null
                      ? `Wallet: ${botWalletBalance.toFixed(4)} GRAM`
                      : shortBotWalletAddress
                    : 'Open in Telegram'}
                </span>
              </div>

              <button
                type="button"
                onClick={handleOpenEarlyAccess}
                className="w-full h-10 rounded-xl bg-[#2393F8] hover:bg-[#1B84E3] text-white text-[13.5px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>Deposit &amp; Unlock · $50 in GRAM</span>
              </button>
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
                <span>Opening soon · Get Early Access</span>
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
                      onClick={() => {
                        setShowAlmostThereSheet(false);
                        handleOpenEarlyAccess();
                      }}
                      className="w-full h-[46px] rounded-[14px] bg-[#EBF5FF] dark:bg-[#2393F8]/15 hover:bg-[#DBEAFE] dark:hover:bg-[#2393F8]/25 text-[#2393F8] dark:text-[#60B4FF] font-semibold text-[14.5px] inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                    >
                      <Zap className="w-4 h-4" />
                      <span>Unlock Early Access · $50 in GRAM</span>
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

          {/* Early Access Deposit Bottom Sheet */}
          <AnimatePresence>
            {showEarlyAccessSheet && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.2 }}
                className="fixed inset-0 z-50 bg-black/35 dark:bg-black/65 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
                onClick={() => {
                  if (!isPayingEarlyAccess && !isDepositingViaTonConnect) {
                    setShowEarlyAccessSheet(false);
                  }
                }}
              >
                <motion.div
                  initial={{ y: '100%' }}
                  animate={{ y: 0 }}
                  exit={{ y: '100%' }}
                  transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-white dark:bg-[#151B26] border-t sm:border border-transparent dark:border-white/[0.08] rounded-t-[24px] sm:rounded-[24px] px-6 pt-3 pb-7 shadow-2xl"
                >
                  <div className="w-10 h-1 bg-slate-200 dark:bg-white/15 rounded-full mx-auto mb-4" />

                  <div className="w-12 h-12 rounded-full bg-[#EBF5FF] dark:bg-[#2393F8]/15 text-[#2393F8] dark:text-[#60B4FF] flex items-center justify-center mx-auto">
                    <Zap className="w-6 h-6" />
                  </div>

                  <h3 className="mt-3 font-display text-[20px] font-bold text-[#111827] dark:text-slate-100 text-center">
                    USDT Withdrawal Early Access
                  </h3>

                  <p className="mt-1.5 text-[13.5px] text-[#6B7280] dark:text-slate-400 leading-relaxed text-center max-w-[330px] mx-auto">
                    Deposit <strong className="text-[#111827] dark:text-slate-100">$50.00 USD</strong> worth of GRAM (plus gas) to your personal GRAM wallet, then tap unlock.
                  </p>

                  {botWalletConfigured && botWalletAddress ? (
                    <div className="mt-4 rounded-2xl bg-[#F8FAFC] dark:bg-[#10151F] p-4 border border-black/[0.04] dark:border-white/[0.06] space-y-3">
                      <div className="flex flex-col items-center gap-2">
                        <div className="inline-flex items-center justify-center p-2.5 bg-white rounded-2xl border border-black/[0.06]">
                          <QRCodeSVG
                            value={botWalletAddress}
                            size={136}
                            level="M"
                            includeMargin={false}
                          />
                        </div>
                        <span className="text-[11.5px] font-medium text-[#2393F8] dark:text-[#60B4FF]">
                          Your personal GRAM deposit address
                        </span>
                      </div>

                      <div className="flex items-center gap-2 bg-white dark:bg-[#151B26] rounded-xl px-3 py-2 border border-black/[0.05] dark:border-white/[0.08]">
                        <span className="flex-1 min-w-0 font-mono text-[11.5px] text-[#111827] dark:text-slate-100 break-all leading-snug">
                          {botWalletAddress}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopyEarlyAccessAddress()}
                          className="w-8 h-8 rounded-lg bg-[#EBF5FF] dark:bg-[#2393F8]/15 text-[#2393F8] dark:text-[#60B4FF] flex items-center justify-center shrink-0 cursor-pointer"
                          aria-label="Copy personal GRAM address"
                        >
                          {earlyAccessCopied ? (
                            <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <Copy className="w-4 h-4" />
                          )}
                        </button>
                      </div>

                      <div className="space-y-2 pt-1 text-[13px]">
                        <div className="flex justify-between gap-3">
                          <span className="text-[#6B7280] dark:text-slate-400">Early access fee</span>
                          <span className="font-semibold text-[#111827] dark:text-slate-100 tabular-nums">
                            $50.00 (~{formatCryptoAmount(earlyAccessGramAmount, 'gram')} GRAM)
                          </span>
                        </div>
                        <div className="flex justify-between gap-3">
                          <span className="text-[#6B7280] dark:text-slate-400">Gas reserve</span>
                          <span className="font-medium text-[#111827] dark:text-slate-100 tabular-nums">
                            ~{GRAM_GAS_RESERVE} GRAM
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-3 pt-2 border-t border-black/[0.05] dark:border-white/[0.07]">
                          <span className="text-[#6B7280] dark:text-slate-400">Your GRAM balance</span>
                          <button
                            type="button"
                            disabled={loadingBotWallet}
                            onClick={() => void refreshBotGramWallet()}
                            className="inline-flex items-center gap-1.5 font-semibold text-[#2393F8] dark:text-[#60B4FF] tabular-nums cursor-pointer disabled:opacity-50"
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${loadingBotWallet ? 'animate-spin' : ''}`}
                            />
                            <span>
                              {botWalletBalance !== null
                                ? `${botWalletBalance.toFixed(4)} GRAM`
                                : 'Refresh'}
                            </span>
                          </button>
                        </div>
                      </div>

                      {hasEnoughBotWalletGram ? (
                        <div className="rounded-xl bg-emerald-50 dark:bg-emerald-500/12 border border-emerald-200 dark:border-emerald-500/25 px-3 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span>Deposit detected! Tap Unlock Early Access below.</span>
                        </div>
                      ) : (
                        <div className="rounded-xl bg-amber-50 dark:bg-amber-500/12 border border-amber-200 dark:border-amber-500/25 px-3 py-2 text-xs text-amber-800 dark:text-amber-200 tabular-nums">
                          Deposit ~<strong>{earlyAccessShortfallGram.toFixed(4)} GRAM</strong> more
                          to your personal address above (TON Mainnet) to unlock.
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="mt-4 rounded-2xl bg-amber-50 dark:bg-amber-500/12 border border-amber-200 dark:border-amber-500/25 p-4 text-[13px] text-amber-900 dark:text-amber-200 space-y-1.5">
                      <div className="font-semibold">Personal GRAM wallet unavailable</div>
                      <p className="leading-snug text-xs opacity-90">
                        Open this app inside Telegram to access your personal GRAM deposit address
                        and unlock USDT withdrawal early access.
                      </p>
                    </div>
                  )}

                  {isTonTestnet && (
                    <div className="mt-3 rounded-xl bg-amber-50 dark:bg-amber-500/12 border border-amber-200 dark:border-amber-500/25 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                      Your connected wallet is on Testnet. Switch to Mainnet before depositing.
                    </div>
                  )}

                  {earlyAccessDepositNotice && (
                    <div className="mt-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/12 border border-emerald-200 dark:border-emerald-500/25 px-3 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                      {earlyAccessDepositNotice}
                    </div>
                  )}

                  {hasEnoughInAppGram && transactionPinEnabled && (
                    <div className="mt-3 space-y-1.5">
                      <label className="flex items-center gap-1.5 text-xs font-medium text-[#6B7280] dark:text-slate-400">
                        <Lock className="w-3.5 h-3.5" />
                        4-digit PIN (for in-app balance payment)
                      </label>
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={4}
                        value={earlyAccessPinInput}
                        onChange={(e) => {
                          setEarlyAccessPinInput(e.target.value.replace(/\D/g, ''));
                          setEarlyAccessError('');
                        }}
                        placeholder="••••"
                        className="w-full h-10 px-3.5 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-[#F8FAFC] dark:bg-[#0D121B] text-[#111827] dark:text-slate-100 text-center tracking-[0.5em] text-base font-mono focus:outline-none focus:ring-2 focus:ring-[#2393F8]"
                      />
                    </div>
                  )}

                  {earlyAccessError && (
                    <div className="mt-3 rounded-xl bg-red-50 dark:bg-rose-500/12 border border-red-200 dark:border-rose-500/25 px-3 py-2 text-xs font-medium text-red-700 dark:text-rose-300">
                      {earlyAccessError}
                    </div>
                  )}

                  <div className="mt-4 space-y-2.5">
                    {botWalletConfigured && botWalletAddress && (
                      <button
                        type="button"
                        disabled={isPayingEarlyAccess || isDepositingViaTonConnect}
                        onClick={() => void handlePayEarlyAccessFromBotWallet()}
                        className="w-full h-[50px] rounded-[14px] bg-[#2393F8] hover:bg-[#1B84E3] disabled:opacity-60 active:scale-[0.99] text-white font-semibold text-[15px] inline-flex items-center justify-center gap-2 transition-all cursor-pointer"
                      >
                        <Zap className="w-4 h-4" />
                        <span>
                          {isPayingEarlyAccess
                            ? 'Verifying & Unlocking…'
                            : hasEnoughBotWalletGram
                            ? `Unlock Early Access ($50 in GRAM)`
                            : 'Check Balance & Unlock'}
                        </span>
                      </button>
                    )}

                    {botWalletConfigured && botWalletAddress && !hasEnoughBotWalletGram && (
                      <button
                        type="button"
                        disabled={isPayingEarlyAccess || isDepositingViaTonConnect}
                        onClick={() => void handleDepositToPersonalGramWithTonConnect()}
                        className="w-full h-[46px] rounded-[14px] bg-[#EBF5FF] dark:bg-[#2393F8]/15 hover:bg-[#DBEAFE] dark:hover:bg-[#2393F8]/25 disabled:opacity-60 text-[#2393F8] dark:text-[#60B4FF] font-semibold text-[14px] inline-flex items-center justify-center gap-2 transition-all cursor-pointer"
                      >
                        <Wallet className="w-4 h-4" />
                        <span>
                          {isDepositingViaTonConnect
                            ? 'Confirm deposit in wallet…'
                            : tonAddress
                            ? `Deposit ~${earlyAccessDepositGram.toFixed(4)} GRAM via ${shortTonAddress}`
                            : 'Deposit via Connected Wallet'}
                        </span>
                      </button>
                    )}

                    {hasEnoughInAppGram && (
                      <button
                        type="button"
                        disabled={isPayingEarlyAccess || isDepositingViaTonConnect}
                        onClick={handlePayEarlyAccessInApp}
                        className="w-full h-[44px] rounded-[14px] bg-slate-100 dark:bg-white/[0.08] hover:bg-slate-200 dark:hover:bg-white/[0.14] text-[#111827] dark:text-slate-100 font-semibold text-[14px] transition-all cursor-pointer"
                      >
                        Pay from in-app GRAM balance
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isPayingEarlyAccess || isDepositingViaTonConnect}
                      onClick={() => setShowEarlyAccessSheet(false)}
                      className="w-full h-10 rounded-[12px] text-[14.5px] font-medium text-[#6B7280] dark:text-slate-400 hover:text-[#111827] dark:hover:text-slate-100 hover:bg-slate-50 dark:hover:bg-white/[0.05] transition-colors cursor-pointer"
                    >
                      Cancel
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
