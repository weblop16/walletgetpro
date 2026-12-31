import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bell,
  Check,
  ChevronDown,
  Clock,
  Copy,
  DollarSign,
  Eye,
  EyeOff,
  Gift,
  QrCode,
  Sparkles,
  Trophy,
  User,
  Users,
  Wallet as WalletIcon,
  X,
} from 'lucide-react';
import { onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import { THEME, useTonAddress, useTonConnectModal, useTonConnectUI } from '@tonconnect/ui-react';
import {
  applyLiveCurrencyRates,
  ASSET_ORDER,
  ASSETS,
  CURRENCY_ORDER,
  CURRENCY_RATES,
  formatAssetPrice,
  formatCryptoAmount,
  formatFiat,
} from './data/assets';
import {
  AssetConfig,
  AssetId,
  ChartTimeframe,
  CurrencyCode,
  InvitedFriend,
  MainTab,
  SubView,
  WalletNotification,
  WalletState,
  WalletTransaction,
} from './types/wallet';
import { AssetIcon } from './components/AssetIcons';
import { OnboardingScreen } from './components/OnboardingScreen';
import { WelcomeBonusSheet } from './components/WelcomeBonusSheet';
import { AssetDetailScreen } from './components/AssetDetailScreen';
import { SendScreen } from './components/SendScreen';
import { ReceiveScreen } from './components/ReceiveScreen';
import { EarnScreen } from './components/EarnScreen';
import { LeaderboardScreen } from './components/LeaderboardScreen';
import { FloatingLeaderboardButton } from './components/FloatingLeaderboardButton';
import { ProfileScreen } from './components/ProfileScreen';
import { AdminScreen } from './components/AdminScreen';
import { ActivityList } from './components/ActivityList';
import { NotificationsScreen } from './components/NotificationsScreen';
import { UsdtWithdrawalCountdownBanner } from './components/UsdtWithdrawalCountdown';
import { MiniSparkline } from './components/MiniSparkline';
import { PlatinumWavePattern, SilverWavePattern } from './components/SilverWavePattern';
import {
  BTC_MIN_WITHDRAWAL_USD,
  validateBnbAddress,
  validateBtcSegwitAddress,
  validateTonAddress,
} from './utils/qrParser';
import { auth } from './firebase';
import {
  fetchLiveCurrencyRates,
  fetchLiveTickers,
  LiveChartData,
  mergeLiveTickersIntoAssets,
} from './services/marketDataService';
import {
  claimReferralCode,
  clearPendingReferralCode,
  consumeCloudAuthRedirect,
  ensureCloudWallet,
  fetchCloudWallet,
  getPendingReferralCode,
  savePendingReferralCode,
  subscribeToInvites,
  syncCloudBalances,
  syncCloudProfile,
} from './services/referralService';
import {
  claimTelegramChannelTask,
  claimTelegramReferral,
  fetchMyBnbWallet,
  fetchMyGramWallet,
  fetchTelegramBotConfig,
  fetchWeeklyLeaderboard,
  OnChainBnbDeposit,
  OnChainGramDeposit,
  syncTelegramSession,
  TelegramBotPublicConfig,
  WeeklyLeaderboardPayout,
  WeeklyLeaderboardSummary,
} from './services/telegramReferralService';
import {
  getLanguageMeta,
  I18nProvider,
  translate,
  TranslationKey,
  TranslationVars,
} from './i18n';
import {
  applyTelegramThemeColors,
  buildTelegramReferralCode,
  clearPendingInviteProof,
  computeSentBtc,
  computeSentUsdt,
  copyTextToClipboard,
  detectInviteProofToken,
  detectReferralStartParam,
  getDefaultTelegramAppShortName,
  getDefaultTelegramBotUsername,
  getLockedReferralClick,
  getTelegramInitData,
  getTelegramProfile,
  getTelegramStorageKey,
  getTelegramWebApp,
  initTelegramWebApp,
  isInsideTelegramClient,
  loadLockedReferralClick,
  loadTelegramCloudWallet,
  loadTelegramSyncStateToken,
  lockFirstReferralClick,
  doesTelegramUserAllowWriteToPm,
  requestTelegramWriteAccess,
  saveAuthoritativeReferralLock,
  saveTelegramCloudWallet,
  saveTelegramSyncStateToken,
  triggerHaptic,
} from './utils/telegram';

const LOCAL_REF_CODE_KEY = 'gram_wallet_local_ref_code_v1';
const LOCAL_CLAIMED_REF_KEY = 'gram_wallet_local_claimed_ref_v1';

function getOrCreateLocalReferralCode(): string {
  try {
    const existing = localStorage.getItem(LOCAL_REF_CODE_KEY);
    if (existing && /^ref_[a-zA-Z0-9_-]{4,36}$/.test(existing)) {
      return existing;
    }
    const generated = `ref_${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(LOCAL_REF_CODE_KEY, generated);
    return generated;
  } catch {
    return 'ref_gramwallet';
  }
}

function getLocalClaimedReferral(): string {
  try {
    return localStorage.getItem(LOCAL_CLAIMED_REF_KEY) || '';
  } catch {
    return '';
  }
}

function saveLocalClaimedReferral(code: string): void {
  try {
    localStorage.setItem(LOCAL_CLAIMED_REF_KEY, code);
  } catch {
    // Ignore storage quota issues
  }
}

const BASE_STORAGE_KEY = 'gram_wallet_state_v2';

function computeCanonicalUsdtBalance(params: {
  welcomeBonusAmount: number;
  invitedFriends: WalletState['invitedFriends'];
  hasJoinedReferral: boolean;
  hasChannelTask: boolean;
  sentUsdt: number;
  adminUsdtAdjustment?: number;
  adminUsdtBalance?: number;
  adminUsdtUpdatedAt?: number;
  transactions?: WalletTransaction[];
}): number {
  if (
    typeof params.adminUsdtBalance === 'number' &&
    Number.isFinite(params.adminUsdtBalance) &&
    params.adminUsdtBalance >= 0
  ) {
    const overrideAt =
      typeof params.adminUsdtUpdatedAt === 'number' &&
      Number.isFinite(params.adminUsdtUpdatedAt) &&
      params.adminUsdtUpdatedAt > 0
        ? params.adminUsdtUpdatedAt
        : 0;
    const newInvitesBonus =
      overrideAt > 0
        ? params.invitedFriends.reduce(
            (sum, inv) =>
              inv.joinedAt > overrideAt
                ? sum +
                  (typeof inv.rewardUsdt === 'number' && inv.rewardUsdt > 0 ? inv.rewardUsdt : 10)
                : sum,
            0
          )
        : 0;
    const newChannelBonus =
      overrideAt > 0 && Array.isArray(params.transactions)
        ? params.transactions.some(
            (tx) => tx.id === 'tx_channel_task_join' && tx.timestamp > overrideAt
          )
          ? 10
          : 0
        : 0;
    const newSentUsdt =
      overrideAt > 0 && Array.isArray(params.transactions)
        ? params.transactions
            .filter(
              (tx) =>
                tx.type === 'send' &&
                tx.assetId === 'usdt' &&
                !tx.id.startsWith('tx_send_synced_') &&
                tx.timestamp > overrideAt
            )
            .reduce((sum, tx) => sum + (tx.amount || 0) + (tx.fee || 0), 0)
        : 0;
    return Math.max(
      0,
      +(params.adminUsdtBalance + newInvitesBonus + newChannelBonus - newSentUsdt).toFixed(2)
    );
  }

  const wb = Math.max(0, params.welcomeBonusAmount || 0);
  const friendsBonus = params.invitedFriends.reduce(
    (sum, inv) => sum + (typeof inv.rewardUsdt === 'number' && inv.rewardUsdt > 0 ? inv.rewardUsdt : 10),
    0
  );
  const inviteeBonus = params.hasJoinedReferral ? 10 : 0;
  const channelBonus = params.hasChannelTask ? 10 : 0;
  const adminAdj =
    typeof params.adminUsdtAdjustment === 'number' && Number.isFinite(params.adminUsdtAdjustment)
      ? params.adminUsdtAdjustment
      : 0;
  return Math.max(
    0,
    +(wb + friendsBonus + inviteeBonus + channelBonus + adminAdj - Math.max(0, params.sentUsdt || 0)).toFixed(2)
  );
}

function computeCanonicalBtcBalance(params: {
  transactions: WalletTransaction[];
  serverBtcRewardTotal?: number;
  sentBtc: number;
}): number {
  const fromWeeklyTxs = params.transactions
    .filter((tx) => tx.assetId === 'btc' && tx.id.startsWith('tx_weekly_btc_'))
    .reduce((sum, tx) => sum + (tx.amount || 0), 0);
  const totalEarned = Math.max(
    fromWeeklyTxs,
    typeof params.serverBtcRewardTotal === 'number' && params.serverBtcRewardTotal > 0
      ? params.serverBtcRewardTotal
      : 0
  );
  return Math.max(0, +(totalEarned - Math.max(0, params.sentBtc || 0)).toFixed(8));
}

function generateRandomWelcomeBonus(): number {
  return +(500 + Math.random() * 500).toFixed(2);
}

function createInitialWalletState(hasWallet = false): WalletState {
  const now = Date.now();
  const tgProfile = getTelegramProfile();
  const bonusAmount = hasWallet ? generateRandomWelcomeBonus() : 0;
  const formattedBonus = bonusAmount.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  return {
    hasWallet,
    bonusClaimed: hasWallet,
    username: tgProfile.displayName,
    handle: tgProfile.handle,
    welcomeBonusAmount: bonusAmount,
    balances: {
      usdt: bonusAmount,
      gram: 0,
      btc: 0,
      eth: 0,
      bnb: 0,
    },
    transactions: hasWallet
      ? [
          {
            id: `tx_welcome_${now}`,
            type: 'bonus',
            title: 'Welcome bonus',
            assetId: 'usdt',
            amount: bonusAmount,
            fiatUsd: bonusAmount,
            timestamp: now,
            txHash: '0x9f2a8c10e7d4b3a6541f92c8a3d5f01b4e8d29c7',
            status: 'Confirmed',
          },
        ]
      : [],
    notifications: hasWallet
      ? [
          {
            id: `notif_welcome_${now}`,
            type: 'bonus',
            title: 'Welcome bonus credited',
            amountText: `+${formattedBonus} USDT`,
            timestamp: now,
            read: false,
            assetId: 'usdt',
          },
        ]
      : [],
    invitedFriends: [],
    welcomeSheetDismissed: false,
    settings: {
      currency: 'USD',
      hideBalances: false,
      language: 'English',
      theme: 'light',
      faceId: false,
      transactionPin: false,
      pinCode: '1234',
      pushNotifications: true,
    },
  };
}

function loadStoredState(): WalletState {
  const storageKey = getTelegramStorageKey(BASE_STORAGE_KEY);
  const tgProfile = getTelegramProfile();
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) {
      const parsed = JSON.parse(raw) as WalletState;
      if (parsed && typeof parsed.hasWallet === 'boolean' && parsed.balances) {
        const alreadyClaimed =
          parsed.bonusClaimed ??
          (parsed.hasWallet || parsed.welcomeBonusAmount > 0 || (parsed.balances.usdt ?? 0) > 0);
        const legacySimInvites = (parsed.invitedFriends || []).filter((f) =>
          f.id?.startsWith('sim_')
        );
        const legacySimTotal = legacySimInvites.reduce(
          (sum, f) => sum + (f.rewardUsdt || 10),
          0
        );
        const simReceiveTotals: Record<AssetId, number> = {
          usdt: 0,
          gram: 0,
          btc: 0,
          eth: 0,
          bnb: 0,
        };
        for (const tx of parsed.transactions || []) {
          if (
            tx.type === 'receive' &&
            !tx.id?.startsWith('tx_gram_dep_') &&
            !tx.id?.startsWith('tx_bnb_dep_') &&
            tx.assetId in simReceiveTotals
          ) {
            simReceiveTotals[tx.assetId] += tx.amount || 0;
          }
        }

        const restoredUsdt = Math.max(
          0,
          +(
            (parsed.balances.usdt ?? 0) -
            legacySimTotal -
            simReceiveTotals.usdt
          ).toFixed(2)
        );
        const cleanedTransactions = (parsed.transactions || []).filter(
          (tx) =>
            (tx.type !== 'receive' ||
              tx.id?.startsWith('tx_gram_dep_') ||
              tx.id?.startsWith('tx_bnb_dep_')) &&
            !tx.id?.startsWith('tx_sim_') &&
            !tx.id?.startsWith('tx_referral_sim_')
        );
        const weeklyBtcTotal = cleanedTransactions
          .filter((tx) => tx.assetId === 'btc' && tx.id?.startsWith('tx_weekly_btc_'))
          .reduce((sum, tx) => sum + (tx.amount || 0), 0);
        const restoredSentBtc = computeSentBtc(cleanedTransactions);
        const restoredBtc = Math.max(
          0,
          +Math.max(
            (parsed.balances.btc ?? 0) - simReceiveTotals.btc,
            weeklyBtcTotal - restoredSentBtc
          ).toFixed(8)
        );

        return {
          ...parsed,
          username: tgProfile.displayName || parsed.username,
          handle: tgProfile.handle || parsed.handle,
          bonusClaimed: alreadyClaimed,
          balances: {
            usdt: restoredUsdt,
            gram: 0,
            btc: restoredBtc,
            eth: 0,
            bnb: 0,
          },
          invitedFriends: (parsed.invitedFriends || []).filter(
            (f) => !f.id?.startsWith('sim_')
          ),
          transactions: cleanedTransactions,
          notifications: (parsed.notifications || []).filter(
            (n) =>
              (n.type !== 'receive' ||
                n.id?.startsWith('notif_gram_dep_') ||
                n.id?.startsWith('notif_bnb_dep_')) &&
              !n.id?.startsWith('notif_sim_')
          ),
        };
      }
    }
  } catch {
    // Ignore parse errors
  }
  return createInitialWalletState(false);
}

export default function App() {
  const [tgProfile, setTgProfile] = useState(() => getTelegramProfile());
  const storageKey = useMemo(() => getTelegramStorageKey(BASE_STORAGE_KEY), []);
  const [wallet, setWallet] = useState<WalletState>(() => loadStoredState());
  const isDirectAdminUrl =
    typeof window !== 'undefined' &&
    (new URLSearchParams(window.location.search).get('admin') === '1' ||
      window.location.hash === '#admin' ||
      window.location.hash === '#/admin');
  const [activeTab, setActiveTab] = useState<MainTab>(() =>
    isDirectAdminUrl ? 'profile' : 'wallet'
  );
  const [subView, setSubView] = useState<SubView>(() =>
    isDirectAdminUrl ? { type: 'admin' } : { type: 'none' }
  );
  const [desktopFocusAsset, setDesktopFocusAsset] = useState<AssetId>('usdt');
  const [isSkeletonLoading, setIsSkeletonLoading] = useState(false);
  const [showWelcomeSheet, setShowWelcomeSheet] = useState(false);
  const [showCurrencyDropdown, setShowCurrencyDropdown] = useState(false);
  const [hideZeroAssets, setHideZeroAssets] = useState(false);
  const [copiedHeaderAddress, setCopiedHeaderAddress] = useState(false);
  const [liveAssets, setLiveAssets] = useState<Record<AssetId, AssetConfig>>(ASSETS);
  const [, setFxRatesTick] = useState(0);
  const lastFxFetchAtRef = useRef(0);
  const connectedTonAddress = useTonAddress(true);
  const { open: openTonConnectModal } = useTonConnectModal();
  const [, setTonConnectOptions] = useTonConnectUI();

  const [authReady, setAuthReady] = useState(false);
  const [cloudUser, setCloudUser] = useState<FirebaseUser | null>(null);
  const [cloudMeta, setCloudMeta] = useState<{
    referralCode: string;
    referredByCode: string;
    syncedUid: string | null;
  }>({
    referralCode: '',
    referredByCode: '',
    syncedUid: null,
  });
  const [pendingReferralCode, setPendingReferralCode] = useState<string>(() => {
    const tg = getTelegramProfile();
    const detected = detectReferralStartParam();
    const locked =
      lockFirstReferralClick(tg.telegramId, detected) || getLockedReferralClick(tg.telegramId);
    if (locked) {
      savePendingReferralCode(locked);
      return locked;
    }
    if (detected) savePendingReferralCode(detected);
    return detected || getPendingReferralCode();
  });
  const [localReferralCode] = useState<string>(() => getOrCreateLocalReferralCode());
  const [localReferredByCode, setLocalReferredByCode] = useState<string>(() => getLocalClaimedReferral());
  const [claimBanner, setClaimBanner] = useState('');
  const [weeklyLeaderboard, setWeeklyLeaderboard] = useState<WeeklyLeaderboardSummary | null>(null);
  const [tgBotConfigLoaded, setTgBotConfigLoaded] = useState(false);
  const [tgBotConfig, setTgBotConfig] = useState<TelegramBotPublicConfig>(() => ({
    botUsername: getDefaultTelegramBotUsername(),
    appShortName: getDefaultTelegramAppShortName(),
    telegramServerAuthEnabled: false,
  }));
  const [tgSyncMeta, setTgSyncMeta] = useState<{
    synced: boolean;
    referralCode: string;
    referredByCode: string;
    channelTaskClaimed: boolean;
    gramDepositAddress?: string;
    bnbDepositAddress?: string;
  }>({
    synced: false,
    referralCode: '',
    referredByCode: '',
    channelTaskClaimed: false,
    gramDepositAddress: '',
    bnbDepositAddress: '',
  });

  const creditedInviteCountRef = useRef<number>(0);
  const walletRef = useRef(wallet);
  walletRef.current = wallet;
  const cloudUserRef = useRef<FirebaseUser | null>(null);
  cloudUserRef.current = cloudUser;
  const telegramSyncFnRef = useRef<(() => Promise<void>) | null>(null);
  const leaderboardRefreshFnRef = useRef<(() => Promise<void>) | null>(null);
  const gramBalanceRefreshFnRef = useRef<(() => Promise<void>) | null>(null);
  const lastKnownOnChainGramRef = useRef<number | null>(null);
  const bnbBalanceRefreshFnRef = useRef<(() => Promise<void>) | null>(null);
  const lastKnownOnChainBnbRef = useRef<number | null>(null);
  const writeAccessPromptedRef = useRef(false);
  const isTelegramSyncInFlightRef = useRef(false);
  const telegramSyncQueuedRef = useRef(false);
  const replayingOnboardingRef = useRef(false);
  const hasHydratedCloudRef = useRef(
    !(typeof window !== 'undefined' && (isInsideTelegramClient() || Boolean(getTelegramProfile().telegramId)))
  );
  const tgSyncMetaRef = useRef(tgSyncMeta);
  tgSyncMetaRef.current = tgSyncMeta;

  const isDarkMode = wallet.settings.theme === 'dark';

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', isDarkMode);
    }
    applyTelegramThemeColors(isDarkMode);
    setTonConnectOptions({
      uiPreferences: {
        theme: isDarkMode ? THEME.DARK : THEME.LIGHT,
        borderRadius: 'm',
      },
    });
  }, [isDarkMode, setTonConnectOptions]);

  useEffect(() => {
    let cancelled = false;
    initTelegramWebApp();
    applyTelegramThemeColors(walletRef.current.settings.theme === 'dark');
    void consumeCloudAuthRedirect();
    const freshTg = getTelegramProfile();
    setTgProfile(freshTg);

    if (freshTg.displayName || freshTg.handle) {
      setWallet((prev) => {
        const nextName = freshTg.displayName || prev.username;
        const nextHandle = freshTg.handle || prev.handle;
        return prev.username === nextName && prev.handle === nextHandle
          ? prev
          : {
              ...prev,
              username: nextName,
              handle: nextHandle,
            };
      });
    }

    const hydrateCrossDevice = async () => {
      const failsafeTimer = window.setTimeout(() => {
        if (!cancelled) {
          hasHydratedCloudRef.current = true;
        }
      }, 2800);

      try {
        const [cloudSnapshot, cloudLockedRef] = await Promise.all([
          freshTg.telegramId ? loadTelegramCloudWallet(freshTg.telegramId) : Promise.resolve(null),
          freshTg.telegramId ? loadLockedReferralClick(freshTg.telegramId) : Promise.resolve(''),
        ]);
        if (cancelled) return;

        if (cloudSnapshot && !replayingOnboardingRef.current) {
          const snapWallet = cloudSnapshot.wallet;
          const authoritativeRef = cloudSnapshot.referredByCode || cloudLockedRef || '';
          if (authoritativeRef) {
            saveAuthoritativeReferralLock(freshTg.telegramId, authoritativeRef);
          }

          setWallet((prev) => {
            const mergedMap = new Map(prev.invitedFriends.map((f) => [f.id, f]));
            for (const f of snapWallet.invitedFriends) {
              mergedMap.set(f.id, f);
            }
            const mergedInvites = Array.from(mergedMap.values()).sort(
              (a, b) => b.joinedAt - a.joinedAt
            );

            const txMap = new Map(prev.transactions.map((t) => [t.id, t]));
            for (const t of snapWallet.transactions) {
              if (!txMap.has(t.id)) txMap.set(t.id, t);
            }
            const mergedTxs = Array.from(txMap.values()).sort((a, b) => b.timestamp - a.timestamp);

            const hasChannel = Boolean(
              cloudSnapshot.channelTaskClaimed ||
                mergedTxs.some((t) => t.id === 'tx_channel_task_join')
            );
            const joinedRefCode =
              cloudSnapshot.referredByCode ||
              mergedTxs.find((t) => t.id.startsWith('tx_ref_joined_'))?.address ||
              '';
            const hasJoined = Boolean(
              joinedRefCode || mergedTxs.some((t) => t.id.startsWith('tx_ref_joined_'))
            );
            const effectiveWb =
              prev.bonusClaimed && prev.welcomeBonusAmount > 0 && snapWallet.welcomeBonusAmount <= 0
                ? prev.welcomeBonusAmount
                : snapWallet.welcomeBonusAmount || prev.welcomeBonusAmount;
            const maxSent = Math.max(
              computeSentUsdt(mergedTxs),
              cloudSnapshot.sentUsdt || 0
            );
            if (maxSent > computeSentUsdt(mergedTxs)) {
              const delta = +(maxSent - computeSentUsdt(mergedTxs)).toFixed(2);
              mergedTxs.unshift({
                id: `tx_send_synced_${Math.round(maxSent * 100)}`,
                type: 'send',
                title: 'Sent USDT',
                assetId: 'usdt',
                amount: delta,
                fiatUsd: delta,
                timestamp: cloudSnapshot.updatedAt || Date.now(),
                txHash: `sync_send_${Math.round(maxSent * 100)}`,
                status: 'Confirmed',
              });
            }

            if (hasChannel && !mergedTxs.some((t) => t.id === 'tx_channel_task_join')) {
              mergedTxs.push({
                id: 'tx_channel_task_join',
                type: 'bonus',
                title: 'Telegram channel task',
                assetId: 'usdt',
                amount: 10,
                fiatUsd: 10,
                timestamp: cloudSnapshot.updatedAt || Date.now(),
                txHash: 'task_tg_channel_join',
                status: 'Confirmed',
              });
            }

            if (hasJoined && !mergedTxs.some((t) => t.id.startsWith('tx_ref_joined_'))) {
              const code = joinedRefCode || 'referral';
              mergedTxs.push({
                id: `tx_ref_joined_${code}`,
                type: 'referral',
                title: cloudSnapshot.referredByName
                  ? `Invite bonus (${cloudSnapshot.referredByName})`
                  : 'Invite bonus',
                assetId: 'usdt',
                amount: 10,
                fiatUsd: 10,
                timestamp: cloudSnapshot.updatedAt || Date.now(),
                address: joinedRefCode || undefined,
                txHash: `ref_${code.slice(0, 16)}`,
                status: 'Confirmed',
              });
            }

            const existingIds = new Set(mergedTxs.map((t) => t.id));
            for (const friend of [...mergedInvites].sort((a, b) => a.joinedAt - b.joinedAt)) {
              const txId = `tx_ref_${friend.id}`;
              if (existingIds.has(txId)) continue;
              existingIds.add(txId);
              const reward = typeof friend.rewardUsdt === 'number' && friend.rewardUsdt > 0 ? friend.rewardUsdt : 10;
              mergedTxs.push({
                id: txId,
                type: 'referral',
                title: `Referral bonus (${friend.name})`,
                assetId: 'usdt',
                amount: reward,
                fiatUsd: reward,
                timestamp: friend.joinedAt,
                address: friend.username,
                txHash: `ref_${friend.id.slice(0, 16)}`,
                status: 'Confirmed',
              });
            }
            mergedTxs.sort((a, b) => b.timestamp - a.timestamp);

            const hasAdminUsdtOverride =
              typeof prev.adminUsdtBalance === 'number' &&
              Number.isFinite(prev.adminUsdtBalance) &&
              prev.adminUsdtBalance >= 0;
            const canonicalUsdt =
              hasAdminUsdtOverride ||
              effectiveWb > 0 ||
              (typeof prev.adminUsdtAdjustment === 'number' && prev.adminUsdtAdjustment !== 0)
                ? computeCanonicalUsdtBalance({
                    welcomeBonusAmount: effectiveWb,
                    invitedFriends: mergedInvites,
                    hasJoinedReferral: hasJoined,
                    hasChannelTask: hasChannel,
                    sentUsdt: maxSent,
                    adminUsdtAdjustment: prev.adminUsdtAdjustment,
                    adminUsdtBalance: prev.adminUsdtBalance,
                    adminUsdtUpdatedAt: prev.adminUsdtUpdatedAt,
                    transactions: mergedTxs,
                  })
                : Math.max(prev.balances.usdt, snapWallet.balances.usdt);

            const maxSentBtc = Math.max(
              computeSentBtc(mergedTxs),
              cloudSnapshot.sentBtc || 0
            );
            if (maxSentBtc > computeSentBtc(mergedTxs) + 0.00000001) {
              const deltaBtc = +(maxSentBtc - computeSentBtc(mergedTxs)).toFixed(8);
              mergedTxs.unshift({
                id: `tx_send_btc_synced_${Math.round(maxSentBtc * 1e8)}`,
                type: 'send',
                title: 'Sent Bitcoin',
                assetId: 'btc',
                amount: deltaBtc,
                fiatUsd: +(deltaBtc * liveAssets.btc.priceUsd).toFixed(2),
                timestamp: cloudSnapshot.updatedAt || Date.now(),
                txHash: `sync_send_btc_${Math.round(maxSentBtc * 1e8)}`,
                status: 'Confirmed',
              });
            }
            const canonicalBtc = Math.max(
              prev.balances.btc || 0,
              snapWallet.balances.btc || 0,
              computeCanonicalBtcBalance({
                transactions: mergedTxs,
                sentBtc: maxSentBtc,
              })
            );

            return {
              ...prev,
              hasWallet: prev.hasWallet || snapWallet.hasWallet,
              bonusClaimed: prev.bonusClaimed || snapWallet.bonusClaimed,
              username: freshTg.displayName || snapWallet.username || prev.username,
              handle: freshTg.handle || snapWallet.handle || prev.handle,
              welcomeBonusAmount: effectiveWb,
              balances: {
                ...prev.balances,
                usdt: canonicalUsdt,
                btc: canonicalBtc,
              },
              transactions: mergedTxs,
              notifications:
                prev.notifications.length > 0 ? prev.notifications : snapWallet.notifications,
              invitedFriends: mergedInvites,
              welcomeSheetDismissed: prev.welcomeSheetDismissed || snapWallet.welcomeSheetDismissed,
              settings: prev.hasWallet ? prev.settings : snapWallet.settings,
            };
          });

          if (cloudSnapshot.referredByCode) {
            clearPendingReferralCode();
            setPendingReferralCode('');
            setLocalReferredByCode(cloudSnapshot.referredByCode);
          }
          setTgSyncMeta((m) => ({
            ...m,
            referredByCode: cloudSnapshot.referredByCode || m.referredByCode,
            channelTaskClaimed: Boolean(cloudSnapshot.channelTaskClaimed || m.channelTaskClaimed),
          }));
          hasHydratedCloudRef.current = true;
        } else if (cloudLockedRef) {
          savePendingReferralCode(cloudLockedRef);
          setPendingReferralCode(cloudLockedRef);
        } else {
          const detected = detectReferralStartParam();
          if (detected) {
            const alreadyJoined = walletRef.current.transactions.some((tx) =>
              tx.id.startsWith('tx_ref_joined_')
            );
            if (alreadyJoined) {
              clearPendingReferralCode();
              setPendingReferralCode('');
            } else {
              const locked =
                lockFirstReferralClick(freshTg.telegramId, detected) ||
                getLockedReferralClick(freshTg.telegramId);
              const effective = locked || detected;
              savePendingReferralCode(effective);
              setPendingReferralCode(effective);
            }
          }
        }
      } finally {
        window.clearTimeout(failsafeTimer);
        if (!cancelled) {
          hasHydratedCloudRef.current = true;
        }
      }

      const cfg = await fetchTelegramBotConfig();
      if (cancelled) return;
      setTgBotConfig(cfg);
      setTgBotConfigLoaded(true);
    };

    void hydrateCrossDevice();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const refreshTickers = async () => {
      try {
        const tickers = await fetchLiveTickers();
        if (!cancelled && Object.keys(tickers).length > 0) {
          setLiveAssets((prev) => mergeLiveTickersIntoAssets(prev, tickers));
        }
      } catch {
        // Keep last known prices if offline
      }
    };

    const refreshFxRates = async (force = false) => {
      const now = Date.now();
      if (!force && now - lastFxFetchAtRef.current < 55_000) return;
      lastFxFetchAtRef.current = now;
      try {
        const fx = await fetchLiveCurrencyRates();
        if (!cancelled && applyLiveCurrencyRates(fx)) {
          setFxRatesTick((t) => t + 1);
        }
      } catch {
        // Keep cached/default rates if offline
      }
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void refreshTickers();
        void refreshFxRates();
      }
    };

    void refreshTickers();
    void refreshFxRates(true);
    const tickerTimer = window.setInterval(refreshTickers, 15_000);
    const fxTimer = window.setInterval(() => void refreshFxRates(true), 60_000);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);
    return () => {
      cancelled = true;
      window.clearInterval(tickerTimer);
      window.clearInterval(fxTimer);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, []);

  useEffect(() => {
    const now = Date.now();
    if (now - lastFxFetchAtRef.current < 30_000) return;
    lastFxFetchAtRef.current = now;
    let cancelled = false;
    void fetchLiveCurrencyRates().then((fx) => {
      if (!cancelled && applyLiveCurrencyRates(fx)) {
        setFxRatesTick((t) => t + 1);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [wallet.settings.currency]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setCloudUser(user);
      setAuthReady(true);
      if (user) {
        const firstFromCloud = user.displayName?.trim().split(/\s+/)[0] || '';
        const handleFromEmail = user.email ? `@${user.email.split('@')[0]}` : '';
        if (firstFromCloud || handleFromEmail) {
          setWallet((prev) => {
            const hasTgName = Boolean(tgProfile.displayName);
            const shouldFillName = !hasTgName && (!prev.username || prev.username === 'Telegram User');
            const shouldFillHandle = !tgProfile.handle && (!prev.handle || prev.handle === '@user');
            if (!shouldFillName && !shouldFillHandle) return prev;
            return {
              ...prev,
              username: shouldFillName ? (firstFromCloud || prev.username) : prev.username,
              handle: shouldFillHandle ? (handleFromEmail || prev.handle) : prev.handle,
            };
          });
        }
      } else {
        creditedInviteCountRef.current = 0;
        setCloudMeta({
          referralCode: '',
          referredByCode: '',
          syncedUid: null,
        });
      }
    });
    return () => unsubscribe();
  }, [tgProfile.displayName, tgProfile.handle]);

  useEffect(() => {
    if (!authReady || !cloudUser) return;
    if (cloudMeta.syncedUid === cloudUser.uid && wallet.hasWallet) return;

    let cancelled = false;
    const activeUser = cloudUser;

    const syncAccount = async () => {
      try {
        if (!walletRef.current.hasWallet) {
          if (replayingOnboardingRef.current) return;
          const existingRecord = await fetchCloudWallet(activeUser.uid);
          if (cancelled || !existingRecord) return;

          creditedInviteCountRef.current = existingRecord.creditedInviteCount || 0;
          setCloudMeta({
            referralCode: existingRecord.referralCode,
            referredByCode: existingRecord.referredByCode || '',
            syncedUid: activeUser.uid,
          });
          if (existingRecord.referredByCode) {
            saveAuthoritativeReferralLock(tgProfile.telegramId, existingRecord.referredByCode);
            clearPendingReferralCode();
            setPendingReferralCode('');
            setLocalReferredByCode(existingRecord.referredByCode);
          }

          setWallet((prev) => {
            const now = Date.now();
            const nextTxs = [...prev.transactions];
            if (
              existingRecord.welcomeBonusAmount > 0 &&
              !nextTxs.some((tx) => tx.type === 'bonus' && tx.id.startsWith('tx_welcome_'))
            ) {
              nextTxs.push({
                id: `tx_welcome_${now}`,
                type: 'bonus',
                title: 'Welcome bonus',
                assetId: 'usdt',
                amount: existingRecord.welcomeBonusAmount,
                fiatUsd: existingRecord.welcomeBonusAmount,
                timestamp: now,
                txHash: '0x9f2a8c10e7d4b3a6541f92c8a3d5f01b4e8d29c7',
                status: 'Confirmed',
              });
            }
            if (
              existingRecord.referredByCode &&
              !nextTxs.some((tx) => tx.id.startsWith('tx_ref_joined_'))
            ) {
              nextTxs.unshift({
                id: `tx_ref_joined_${existingRecord.referredByCode}`,
                type: 'referral',
                title: 'Invite bonus',
                assetId: 'usdt',
                amount: 10,
                fiatUsd: 10,
                timestamp: now,
                address: existingRecord.referredByCode,
                txHash: `ref_${existingRecord.referredByCode.slice(0, 16)}`,
                status: 'Confirmed',
              });
            }
            return {
              ...prev,
              hasWallet: true,
              bonusClaimed: true,
              username:
                tgProfile.isTelegram && tgProfile.displayName
                  ? tgProfile.displayName
                  : existingRecord.username || prev.username,
              handle:
                tgProfile.isTelegram && tgProfile.handle
                  ? tgProfile.handle
                  : existingRecord.handle || prev.handle,
              welcomeBonusAmount: existingRecord.welcomeBonusAmount,
              balances: {
                usdt:
                  typeof prev.adminUsdtBalance === 'number' &&
                  Number.isFinite(prev.adminUsdtBalance) &&
                  prev.adminUsdtBalance >= 0
                    ? prev.balances.usdt
                    : Math.max(0, +(existingRecord.usdtBalance || 0).toFixed(2)),
                gram: Math.max(0, existingRecord.gramBalance || 0),
                btc: Math.max(0, existingRecord.btcBalance || 0),
                eth: Math.max(0, existingRecord.ethBalance || 0),
                bnb: 0,
              },
              transactions: nextTxs.sort((a, b) => b.timestamp - a.timestamp),
              welcomeSheetDismissed: true,
            };
          });
          return;
        }

        const effectiveUsername =
          tgProfile.displayName ||
          walletRef.current.username ||
          (activeUser.displayName ? activeUser.displayName.trim().split(/\s+/)[0] : '') ||
          'Telegram User';
        const effectiveHandle =
          tgProfile.handle ||
          walletRef.current.handle ||
          (activeUser.email ? `@${activeUser.email.split('@')[0]}` : `@${activeUser.uid.slice(0, 8)}`);

        const { record, isNew } = await ensureCloudWallet({
          user: activeUser,
          username: effectiveUsername,
          handle: effectiveHandle,
          telegramId: tgProfile.telegramId,
          welcomeBonusAmount: walletRef.current.welcomeBonusAmount,
          balances: walletRef.current.balances,
        });
        if (cancelled) return;

        creditedInviteCountRef.current = record.creditedInviteCount || 0;
        setCloudMeta({
          referralCode: record.referralCode,
          referredByCode: record.referredByCode || '',
          syncedUid: activeUser.uid,
        });

        if (!isNew) {
          const authoritativeUsdt = Math.max(0, +(record.usdtBalance ?? 0).toFixed(2));
          const authoritativeBalances: Record<AssetId, number> = {
            usdt: authoritativeUsdt,
            gram: Math.max(0, record.gramBalance || 0),
            btc: Math.max(0, record.btcBalance || 0),
            eth: Math.max(0, record.ethBalance || 0),
            bnb: 0,
          };

          const resolvedName =
            tgProfile.isTelegram && tgProfile.displayName
              ? tgProfile.displayName
              : walletRef.current.username || record.username;
          const resolvedHandle =
            tgProfile.isTelegram && tgProfile.handle
              ? tgProfile.handle
              : walletRef.current.handle || record.handle;

          if (record.referredByCode) {
            saveAuthoritativeReferralLock(tgProfile.telegramId, record.referredByCode);
            setLocalReferredByCode(record.referredByCode);
          }

          setWallet((prev) => {
            const joinedTxId = record.referredByCode
              ? `tx_ref_joined_${record.referredByCode}`
              : '';
            const hasJoinedTx =
              !joinedTxId || prev.transactions.some((tx) => tx.id.startsWith('tx_ref_joined_'));
            const joinedTx: WalletTransaction | null = hasJoinedTx
              ? null
              : {
                  id: joinedTxId,
                  type: 'referral',
                  title: 'Invite bonus',
                  assetId: 'usdt',
                  amount: 10,
                  fiatUsd: 10,
                  timestamp: Date.now(),
                  address: record.referredByCode,
                  txHash: `ref_${record.referredByCode.slice(0, 16)}`,
                  status: 'Confirmed',
                };

            const hasLocalAdminUsdtOverride =
              typeof prev.adminUsdtBalance === 'number' &&
              Number.isFinite(prev.adminUsdtBalance) &&
              prev.adminUsdtBalance >= 0;
            return {
              ...prev,
              bonusClaimed: true,
              username: resolvedName,
              handle: resolvedHandle,
              welcomeBonusAmount: record.welcomeBonusAmount,
              balances: hasLocalAdminUsdtOverride
                ? { ...authoritativeBalances, usdt: prev.balances.usdt }
                : authoritativeBalances,
              transactions: joinedTx ? [joinedTx, ...prev.transactions] : prev.transactions,
            };
          });

          if (resolvedName !== record.username || resolvedHandle !== record.handle) {
            void syncCloudProfile(activeUser.uid, resolvedName, resolvedHandle);
          }
        }

        const pending = getPendingReferralCode();
        const alreadyJoinedLocally = walletRef.current.transactions.some((tx) =>
          tx.id.startsWith('tx_ref_joined_')
        );
        if (
          pending &&
          !alreadyJoinedLocally &&
          !record.referredByUid &&
          pending !== record.referralCode
        ) {
          const res = await claimReferralCode({
            user: activeUser,
            referralCode: pending,
            inviteeName: walletRef.current.username,
            inviteeHandle: walletRef.current.handle,
          });
          if (cancelled) return;
          clearPendingReferralCode();
          setPendingReferralCode('');
          if (res.claimed) {
            lockFirstReferralClick(tgProfile.telegramId, pending);
            triggerHaptic('success');
            setCloudMeta((m) => ({ ...m, referredByCode: pending }));
            const now = Date.now();
            const joinedTxId = `tx_ref_joined_${pending}`;
            setWallet((prev) => {
              const hasTx = prev.transactions.some((tx) => tx.id.startsWith('tx_ref_joined_'));
              const joinedTx: WalletTransaction = {
                id: joinedTxId,
                type: 'referral',
                title: `Invite bonus (${res.referrerName || 'Friend'})`,
                assetId: 'usdt',
                amount: 10,
                fiatUsd: 10,
                timestamp: now,
                address: pending,
                txHash: `ref_${pending.slice(0, 16)}`,
                status: 'Confirmed',
              };
              return {
                ...prev,
                balances: {
                  ...prev.balances,
                  usdt: hasTx ? prev.balances.usdt : +(prev.balances.usdt + 10).toFixed(2),
                },
                transactions: hasTx ? prev.transactions : [joinedTx, ...prev.transactions],
                notifications: hasTx
                  ? prev.notifications
                  : [
                      {
                        id: `notif_invite_claim_${now}`,
                        type: 'referral',
                        title: `Joined via ${res.referrerName || 'friend'}`,
                        amountText: '+10.00 USDT',
                        timestamp: now,
                        read: false,
                        assetId: 'usdt',
                      },
                      ...prev.notifications,
                    ],
              };
            });
            setClaimBanner(
              `+10.00 USDT credited from ${res.referrerName || 'your friend'}'s invite!`
            );
          }
        } else if (pending && (record.referredByUid || pending === record.referralCode)) {
          setPendingReferralCode('');
        }
      } catch (err) {
        if (!cancelled) {
          console.warn('Unable to sync wallet with cloud:', err);
        }
      }
    };

    void syncAccount();
    return () => {
      cancelled = true;
    };
  }, [authReady, cloudUser, wallet.hasWallet, cloudMeta.syncedUid]);

  useEffect(() => {
    if (!authReady || !cloudUser || !wallet.hasWallet || cloudMeta.syncedUid !== cloudUser.uid) {
      return;
    }

    const unsubscribe = subscribeToInvites(cloudUser.uid, (invites) => {
      setWallet((prev) => {
        const merged = new Map(prev.invitedFriends.map((f) => [f.id, f]));
        for (const inv of invites) {
          merged.set(inv.id, inv);
        }
        return {
          ...prev,
          invitedFriends: Array.from(merged.values()).sort((a, b) => b.joinedAt - a.joinedAt),
        };
      });
    });

    return () => unsubscribe();
  }, [authReady, cloudUser, wallet.hasWallet, cloudMeta.syncedUid]);

  useEffect(() => {
    const initData = getTelegramInitData();
    if (
      !tgProfile.isTelegram ||
      !tgProfile.telegramId ||
      !initData ||
      !tgBotConfig.telegramServerAuthEnabled
    ) {
      return;
    }

    let cancelled = false;

    const runTelegramSync = async () => {
      if (isTelegramSyncInFlightRef.current) {
        telegramSyncQueuedRef.current = true;
        return;
      }
      isTelegramSyncInFlightRef.current = true;
      try {
        const hasWallet = Boolean(walletRef.current.hasWallet || walletRef.current.bonusClaimed);
        const inviteProof = detectInviteProofToken();
        const storedSyncToken = await loadTelegramSyncStateToken(tgProfile.telegramId);
        if (cancelled) return;

        const alreadyClaimedLocally = walletRef.current.transactions.some((tx) =>
          tx.id.startsWith('tx_ref_joined_')
        );
        const lockedCode =
          (await loadLockedReferralClick(tgProfile.telegramId)) ||
          getLockedReferralClick(tgProfile.telegramId);
        const candidatePending = alreadyClaimedLocally
          ? undefined
          : lockedCode || getPendingReferralCode() || undefined;

        const welcomeBonus =
          hasWallet &&
          walletRef.current.bonusClaimed &&
          walletRef.current.welcomeBonusAmount > 0
            ? walletRef.current.welcomeBonusAmount
            : undefined;
        const sentUsdt = hasWallet ? computeSentUsdt(walletRef.current.transactions) : 0;
        const sentBtc = hasWallet ? computeSentBtc(walletRef.current.transactions) : 0;
        const totalMiniAppUsdt =
          hasWallet && walletRef.current.balances.usdt > 0
            ? walletRef.current.balances.usdt
            : undefined;
        const knownInvites = hasWallet
          ? walletRef.current.invitedFriends
              .filter((f) => f && typeof f.id === 'string' && /^tg_\d{4,16}$/.test(f.id))
              .slice(0, 50)
              .map((f) => ({
                id: f.id,
                name: f.name,
                username: f.username,
                joinedAt: f.joinedAt,
              }))
          : undefined;

        const res = await syncTelegramSession({
          initData,
          referralCode: candidatePending,
          inviteProof: inviteProof || undefined,
          syncStateToken: storedSyncToken || undefined,
          knownInvites: knownInvites && knownInvites.length > 0 ? knownInvites : undefined,
          welcomeBonusAmount: welcomeBonus,
          sentUsdt,
          sentBtc,
          totalMiniAppUsdt,
          hasWallet,
        });
        if (cancelled || !res.ok || !res.profile) return;

        if (res.syncStateToken) {
          saveTelegramSyncStateToken(tgProfile.telegramId, res.syncStateToken);
        }

        const serverLockedCode =
          res.profile.referredByCode || res.profile.clickedReferralCode || '';
        if (serverLockedCode) {
          saveAuthoritativeReferralLock(tgProfile.telegramId, serverLockedCode);
          if (!res.profile.referredByCode && !hasWallet) {
            savePendingReferralCode(serverLockedCode);
            setPendingReferralCode(serverLockedCode);
          }
        }

        const syncedProfile = res.profile;
        const serverHasWallet = Boolean(
          syncedProfile.hasWallet ||
            (typeof syncedProfile.welcomeBonusAmount === 'number' &&
              syncedProfile.welcomeBonusAmount > 0)
        );
        const effectiveWalletExists = hasWallet || (serverHasWallet && !replayingOnboardingRef.current);

        const isInvitee = Boolean(
          res.newlyClaimed || syncedProfile.referredByCode || syncedProfile.referredByTelegramId
        );
        const needsBotDelivery =
          effectiveWalletExists &&
          ((Boolean(welcomeBonus || syncedProfile.welcomeBonusAmount) &&
            !res.welcomeNotified &&
            !(isInvitee && res.inviteeNotified)) ||
            ((Boolean(res.newlyClaimed) || Boolean(syncedProfile.referredByCode)) &&
              !res.inviteeNotified));
        if (
          needsBotDelivery &&
          !writeAccessPromptedRef.current &&
          !doesTelegramUserAllowWriteToPm()
        ) {
          writeAccessPromptedRef.current = true;
          void requestTelegramWriteAccess().then((allowed) => {
            if (allowed && !cancelled) {
              void telegramSyncFnRef.current?.();
            }
          });
        }

        if (inviteProof) {
          clearPendingInviteProof();
        }

        const serverChannelClaimed = Boolean(
          res.channelTaskClaimed || syncedProfile.channelTaskClaimedAt
        );
        setTgSyncMeta((prev) => ({
          synced: true,
          referralCode: syncedProfile.referralCode,
          referredByCode: syncedProfile.referredByCode || prev.referredByCode,
          channelTaskClaimed: prev.channelTaskClaimed || serverChannelClaimed,
          gramDepositAddress: syncedProfile.gramDepositAddress || prev.gramDepositAddress,
          bnbDepositAddress: syncedProfile.bnbDepositAddress || prev.bnbDepositAddress,
        }));

        if (syncedProfile.referredByCode) {
          clearPendingReferralCode();
          setPendingReferralCode('');
          setLocalReferredByCode(syncedProfile.referredByCode);
        }

        if (!effectiveWalletExists) {
          return;
        }

        const incomingInvites = res.invitedFriends || [];
        let newlyCreditedNames: string[] = [];
        let newlyCreditedUsdt = 0;
        let newlyCreditedBtc = 0;
        let newlyCreditedBtcRank: number | null = null;

        let nextBalancesFromSync: WalletState['balances'] | null = null;
        let adminUsdtAdjustedChanged = false;
        setWallet((prev) => {
          const adminAdjustedAt =
            typeof syncedProfile.adminAdjustedAt === 'number' && syncedProfile.adminAdjustedAt > 0
              ? syncedProfile.adminAdjustedAt
              : 0;
          const mergedMap = new Map<string, InvitedFriend>();
          if (adminAdjustedAt > 0) {
            for (const inv of incomingInvites) {
              mergedMap.set(inv.id, inv);
            }
            for (const f of prev.invitedFriends) {
              if (f.joinedAt > adminAdjustedAt && !mergedMap.has(f.id)) {
                mergedMap.set(f.id, f);
              }
            }
          } else {
            for (const f of prev.invitedFriends) {
              mergedMap.set(f.id, f);
            }
            for (const inv of incomingInvites) {
              mergedMap.set(inv.id, inv);
            }
          }
          const mergedInvites = Array.from(mergedMap.values()).sort(
            (a, b) => b.joinedAt - a.joinedAt
          );

          const serverWb =
            typeof syncedProfile.welcomeBonusAmount === 'number' &&
            syncedProfile.welcomeBonusAmount > 0
              ? +syncedProfile.welcomeBonusAmount.toFixed(2)
              : 0;
          const authoritativeWb = serverWb > 0 ? serverWb : prev.welcomeBonusAmount;
          const welcomeTs = syncedProfile.walletCreatedAt || Date.now();

          let nextTxs =
            adminAdjustedAt > 0
              ? prev.transactions.filter((tx) => {
                  if (!tx.id.startsWith('tx_ref_') || tx.id.startsWith('tx_ref_joined_')) {
                    return true;
                  }
                  const inviteId = tx.id.slice('tx_ref_'.length);
                  return mergedMap.has(inviteId);
                })
              : [...prev.transactions];
          let nextNotifs = [...prev.notifications];

          if (authoritativeWb > 0) {
            const existingWelcomeIdx = nextTxs.findIndex(
              (tx) => tx.type === 'bonus' && tx.id.startsWith('tx_welcome_')
            );
            if (existingWelcomeIdx === -1) {
              nextTxs.push({
                id: `tx_welcome_${welcomeTs}`,
                type: 'bonus',
                title: 'Welcome bonus',
                assetId: 'usdt',
                amount: authoritativeWb,
                fiatUsd: authoritativeWb,
                timestamp: welcomeTs,
                txHash: '0x9f2a8c10e7d4b3a6541f92c8a3d5f01b4e8d29c7',
                status: 'Confirmed',
              });
            } else if (Math.abs(nextTxs[existingWelcomeIdx].amount - authoritativeWb) > 0.001) {
              nextTxs[existingWelcomeIdx] = {
                ...nextTxs[existingWelcomeIdx],
                amount: authoritativeWb,
                fiatUsd: authoritativeWb,
              };
            }
          }

          const localSentUsdt = computeSentUsdt(nextTxs);
          const serverSentUsdt =
            typeof syncedProfile.sentUsdt === 'number' && syncedProfile.sentUsdt > 0
              ? +syncedProfile.sentUsdt.toFixed(2)
              : 0;
          if (serverSentUsdt > localSentUsdt + 0.005) {
            const diff = +(serverSentUsdt - localSentUsdt).toFixed(2);
            nextTxs = [
              {
                id: `tx_send_synced_${Math.round(serverSentUsdt * 100)}`,
                type: 'send',
                title: 'Sent USDT',
                assetId: 'usdt',
                amount: diff,
                fiatUsd: diff,
                timestamp: Date.now(),
                txHash: `sync_send_${Math.round(serverSentUsdt * 100)}`,
                status: 'Confirmed',
              },
              ...nextTxs,
            ];
          }

          if (serverChannelClaimed && !nextTxs.some((tx) => tx.id === 'tx_channel_task_join')) {
            nextTxs = [
              {
                id: 'tx_channel_task_join',
                type: 'bonus',
                title: 'Telegram channel task',
                assetId: 'usdt',
                amount: 10,
                fiatUsd: 10,
                timestamp: syncedProfile.channelTaskClaimedAt || Date.now(),
                address: tgBotConfig.channelUsername
                  ? `@${tgBotConfig.channelUsername}`
                  : 'Telegram channel',
                txHash: 'task_tg_channel_join',
                status: 'Confirmed',
              },
              ...nextTxs,
            ];
          }

          if (syncedProfile.referredByCode) {
            const joinedTxId = `tx_ref_joined_${syncedProfile.referredByCode}`;
            if (!nextTxs.some((tx) => tx.id.startsWith('tx_ref_joined_'))) {
              const now = Date.now();
              nextTxs = [
                {
                  id: joinedTxId,
                  type: 'referral',
                  title: `Invite bonus (${syncedProfile.referredByName || res.referrerName || 'Friend'})`,
                  assetId: 'usdt',
                  amount: 10,
                  fiatUsd: 10,
                  timestamp: now,
                  address: syncedProfile.referredByCode,
                  txHash: `ref_${syncedProfile.referredByCode.slice(0, 16)}`,
                  status: 'Confirmed',
                },
                ...nextTxs,
              ];
              if (res.newlyClaimed) {
                nextNotifs = [
                  {
                    id: `notif_invite_claim_${now}`,
                    type: 'referral',
                    title: `Joined via ${res.referrerName || syncedProfile.referredByName || 'friend'}`,
                    amountText: '+10.00 USDT',
                    timestamp: now,
                    read: false,
                    assetId: 'usdt',
                  },
                  ...nextNotifs,
                ];
              }
            }
          }

          const existingTxIds = new Set(nextTxs.map((tx) => tx.id));
          const rewardedInvites = [...mergedInvites].sort((a, b) => a.joinedAt - b.joinedAt);
          const newFriendTxs: WalletTransaction[] = [];
          let friendRewardTotal = 0;
          const joinedNames: string[] = [];

          for (const friend of rewardedInvites) {
            const txId = `tx_ref_${friend.id}`;
            if (existingTxIds.has(txId)) continue;
            const reward = typeof friend.rewardUsdt === 'number' && friend.rewardUsdt > 0 ? friend.rewardUsdt : 10;
            existingTxIds.add(txId);
            friendRewardTotal = +(friendRewardTotal + reward).toFixed(2);
            joinedNames.push(friend.name);
            newFriendTxs.push({
              id: txId,
              type: 'referral',
              title: `Referral bonus (${friend.name})`,
              assetId: 'usdt',
              amount: reward,
              fiatUsd: reward,
              timestamp: friend.joinedAt,
              address: friend.username,
              txHash: `ref_${friend.id.slice(0, 16)}`,
              status: 'Confirmed',
            });
          }

          if (newFriendTxs.length > 0) {
            nextTxs = [...newFriendTxs.reverse(), ...nextTxs];
            if (friendRewardTotal > 0 && prev.hasWallet) {
              const now = Date.now();
              nextNotifs = [
                {
                  id: `notif_tg_friend_joined_${now}`,
                  type: 'referral',
                  title:
                    joinedNames.length === 1
                      ? `${joinedNames[0]} joined your invite`
                      : `${joinedNames.length} friends joined your invite`,
                  amountText: `+${friendRewardTotal.toFixed(2)} USDT`,
                  timestamp: now,
                  read: false,
                  assetId: 'usdt',
                },
                ...nextNotifs,
              ];
              newlyCreditedNames = joinedNames;
              newlyCreditedUsdt = friendRewardTotal;
            }
          }

          const serverWeeklyRewards = Array.isArray(syncedProfile.weeklyRewards)
            ? syncedProfile.weeklyRewards
            : [];
          for (const payout of serverWeeklyRewards) {
            if (!payout || typeof payout.rewardBtc !== 'number' || payout.rewardBtc <= 0) continue;
            const weekPrefix = `tx_weekly_btc_${payout.weekId}_`;
            if (nextTxs.some((tx) => tx.id.startsWith(weekPrefix))) continue;
            const txId = `${weekPrefix}${payout.rank}`;
            const payoutTs = payout.distributedAt || Date.now();
            nextTxs = [
              {
                id: txId,
                type: 'bonus',
                title: `Weekly #${payout.rank} BTC reward`,
                assetId: 'btc',
                amount: +payout.rewardBtc.toFixed(8),
                fiatUsd: +payout.rewardUsd.toFixed(2),
                timestamp: payoutTs,
                txHash: `weekly_${payout.weekId}_r${payout.rank}`,
                status: 'Confirmed',
              },
              ...nextTxs,
            ];
            if (prev.hasWallet) {
              newlyCreditedBtc = +(newlyCreditedBtc + payout.rewardBtc).toFixed(8);
              newlyCreditedBtcRank = payout.rank;
              nextNotifs = [
                {
                  id: `notif_weekly_btc_${payout.weekId}_${payout.rank}`,
                  type: 'bonus',
                  title: `Weekly leaderboard #${payout.rank} (${payout.weekId})`,
                  amountText: `+${payout.rewardBtc.toFixed(6)} BTC`,
                  timestamp: payoutTs,
                  read: false,
                  assetId: 'btc',
                },
                ...nextNotifs,
              ];
            }
          }

          const localSentBtc = computeSentBtc(nextTxs);
          const serverSentBtc =
            typeof syncedProfile.sentBtc === 'number' && syncedProfile.sentBtc > 0
              ? +syncedProfile.sentBtc.toFixed(8)
              : 0;
          if (serverSentBtc > localSentBtc + 0.00000001) {
            const diffBtc = +(serverSentBtc - localSentBtc).toFixed(8);
            nextTxs = [
              {
                id: `tx_send_btc_synced_${Math.round(serverSentBtc * 1e8)}`,
                type: 'send',
                title: 'Sent Bitcoin',
                assetId: 'btc',
                amount: diffBtc,
                fiatUsd: +(diffBtc * liveAssets.btc.priceUsd).toFixed(2),
                timestamp: Date.now(),
                txHash: `sync_send_btc_${Math.round(serverSentBtc * 1e8)}`,
                status: 'Confirmed',
              },
              ...nextTxs,
            ];
          }
          const effectiveSentBtc = Math.max(computeSentBtc(nextTxs), serverSentBtc);
          const canonicalBtc = Math.max(
            computeCanonicalBtcBalance({
              transactions: nextTxs,
              serverBtcRewardTotal: syncedProfile.btcRewardTotal,
              sentBtc: effectiveSentBtc,
            }),
            typeof syncedProfile.btcBalance === 'number' && syncedProfile.btcBalance >= 0
              ? +syncedProfile.btcBalance.toFixed(8)
              : 0
          );

          const hasJoinedReferral = Boolean(
            syncedProfile.referredByCode || nextTxs.some((tx) => tx.id.startsWith('tx_ref_joined_'))
          );
          const hasChannelTask = Boolean(
            serverChannelClaimed || nextTxs.some((tx) => tx.id === 'tx_channel_task_join')
          );
          const nextAdminUsdtAdjustment =
            typeof syncedProfile.adminUsdtAdjustment === 'number' &&
            Number.isFinite(syncedProfile.adminUsdtAdjustment)
              ? +syncedProfile.adminUsdtAdjustment.toFixed(2)
              : 0;
          const prevAdminUsdtAdjustment =
            typeof prev.adminUsdtAdjustment === 'number' &&
            Number.isFinite(prev.adminUsdtAdjustment)
              ? +prev.adminUsdtAdjustment.toFixed(2)
              : 0;
          const hasNextAdminUsdtBalance =
            typeof syncedProfile.adminUsdtBalance === 'number' &&
            Number.isFinite(syncedProfile.adminUsdtBalance) &&
            syncedProfile.adminUsdtBalance >= 0;
          const nextAdminUsdtBalance = hasNextAdminUsdtBalance
            ? +syncedProfile.adminUsdtBalance!.toFixed(2)
            : undefined;
          const nextAdminUsdtUpdatedAt =
            typeof syncedProfile.adminUsdtUpdatedAt === 'number' &&
            Number.isFinite(syncedProfile.adminUsdtUpdatedAt) &&
            syncedProfile.adminUsdtUpdatedAt > 0
              ? Math.round(syncedProfile.adminUsdtUpdatedAt)
              : undefined;
          const nextAdminUsdtBaselineSent =
            typeof syncedProfile.adminUsdtBaselineSent === 'number' &&
            Number.isFinite(syncedProfile.adminUsdtBaselineSent) &&
            syncedProfile.adminUsdtBaselineSent >= 0
              ? +syncedProfile.adminUsdtBaselineSent.toFixed(2)
              : undefined;

          if (
            Math.abs(nextAdminUsdtAdjustment - prevAdminUsdtAdjustment) > 0.001 ||
            nextAdminUsdtBalance !== prev.adminUsdtBalance ||
            nextAdminUsdtUpdatedAt !== prev.adminUsdtUpdatedAt
          ) {
            adminUsdtAdjustedChanged = true;
          }
          const effectiveSentUsdt = Math.max(computeSentUsdt(nextTxs), serverSentUsdt);
          const canonicalUsdt =
            hasNextAdminUsdtBalance || authoritativeWb > 0 || nextAdminUsdtAdjustment !== 0
              ? computeCanonicalUsdtBalance({
                  welcomeBonusAmount: authoritativeWb,
                  invitedFriends: mergedInvites,
                  hasJoinedReferral,
                  hasChannelTask,
                  sentUsdt: effectiveSentUsdt,
                  adminUsdtAdjustment: nextAdminUsdtAdjustment,
                  adminUsdtBalance: nextAdminUsdtBalance,
                  adminUsdtUpdatedAt: nextAdminUsdtUpdatedAt,
                  transactions: nextTxs,
                })
              : typeof syncedProfile.usdtBalance === 'number' && syncedProfile.usdtBalance >= 0
                ? +syncedProfile.usdtBalance.toFixed(2)
                : prev.balances.usdt;

          const restoredName = prev.username || syncedProfile.displayName || 'Telegram User';
          const restoredHandle = prev.handle || syncedProfile.handle || '@user';

          nextBalancesFromSync = {
            ...prev.balances,
            usdt: canonicalUsdt,
            btc: canonicalBtc,
          };

          return {
            ...prev,
            hasWallet: replayingOnboardingRef.current ? prev.hasWallet : true,
            bonusClaimed: true,
            username: restoredName,
            handle: restoredHandle,
            welcomeBonusAmount: authoritativeWb,
            adminUsdtAdjustment: nextAdminUsdtAdjustment !== 0 ? nextAdminUsdtAdjustment : undefined,
            adminUsdtBalance: nextAdminUsdtBalance,
            adminUsdtUpdatedAt: nextAdminUsdtUpdatedAt,
            adminUsdtBaselineSent: nextAdminUsdtBaselineSent,
            welcomeSheetDismissed: prev.welcomeSheetDismissed || (!prev.hasWallet && serverHasWallet),
            balances: nextBalancesFromSync,
            invitedFriends: mergedInvites,
            transactions: nextTxs.sort((a, b) => b.timestamp - a.timestamp),
            notifications: nextNotifs,
          };
        });

        if (newlyCreditedBtc > 0) {
          triggerHaptic('success');
          setClaimBanner(
            `Weekly Leaderboard #${newlyCreditedBtcRank ?? ''} payout! +${newlyCreditedBtc.toFixed(6)} BTC credited to your wallet.`
          );
          if (cloudUserRef.current && nextBalancesFromSync) {
            void syncCloudBalances(cloudUserRef.current.uid, nextBalancesFromSync);
          }
        } else if (newlyCreditedUsdt > 0) {
          triggerHaptic('success');
          setClaimBanner(
            newlyCreditedNames.length === 1
              ? `+${newlyCreditedUsdt.toFixed(2)} USDT added! ${newlyCreditedNames[0]} joined using your invite link.`
              : `+${newlyCreditedUsdt.toFixed(2)} USDT added from ${newlyCreditedNames.length} friends who joined!`
          );
        } else if (res.newlyClaimed) {
          triggerHaptic('success');
          setClaimBanner(
            `+10.00 USDT credited from ${res.referrerName || syncedProfile.referredByName || 'your friend'}'s Telegram invite!`
          );
        }
        if (adminUsdtAdjustedChanged && cloudUserRef.current && nextBalancesFromSync) {
          void syncCloudBalances(cloudUserRef.current.uid, nextBalancesFromSync);
        }
        if (res.newlyClaimed || newlyCreditedUsdt > 0 || newlyCreditedBtc > 0) {
          void leaderboardRefreshFnRef.current?.();
        }
      } finally {
        isTelegramSyncInFlightRef.current = false;
        if (!cancelled) {
          hasHydratedCloudRef.current = true;
          if (telegramSyncQueuedRef.current) {
            telegramSyncQueuedRef.current = false;
            void runTelegramSync();
          }
        }
      }
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void runTelegramSync();
      }
    };

    telegramSyncFnRef.current = runTelegramSync;
    void runTelegramSync();
    const timer = window.setInterval(runTelegramSync, 15_000);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);
    return () => {
      cancelled = true;
      telegramSyncFnRef.current = null;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, [
    wallet.hasWallet,
    tgProfile.isTelegram,
    tgProfile.telegramId,
    tgBotConfig.telegramServerAuthEnabled,
  ]);

  useEffect(() => {
    let cancelled = false;

    const refreshLeaderboard = async () => {
      const initData = getTelegramInitData();
      const summary = await fetchWeeklyLeaderboard(initData || undefined);
      if (cancelled || !summary) return;
      setWeeklyLeaderboard(summary);

      if (summary.myWeeklyRewards.length > 0 && walletRef.current.hasWallet) {
        let unlockedBtc = 0;
        let topRank = 1;
        let updatedBalancesForCloud: WalletState['balances'] | null = null;
        const serverBtcRewardTotal = +summary.myWeeklyRewards
          .reduce((sum, r) => sum + (r && r.rewardBtc > 0 ? r.rewardBtc : 0), 0)
          .toFixed(8);

        setWallet((prev) => {
          let nextTxs = [...prev.transactions];
          let nextNotifs = [...prev.notifications];
          let added = false;

          for (const payout of summary.myWeeklyRewards) {
            if (!payout || payout.rewardBtc <= 0) continue;
            const weekPrefix = `tx_weekly_btc_${payout.weekId}_`;
            if (nextTxs.some((tx) => tx.id.startsWith(weekPrefix))) continue;
            added = true;
            unlockedBtc = +(unlockedBtc + payout.rewardBtc).toFixed(8);
            topRank = payout.rank;
            const ts = payout.distributedAt || Date.now();
            nextTxs = [
              {
                id: `${weekPrefix}${payout.rank}`,
                type: 'bonus',
                title: `Weekly #${payout.rank} BTC reward`,
                assetId: 'btc',
                amount: +payout.rewardBtc.toFixed(8),
                fiatUsd: +payout.rewardUsd.toFixed(2),
                timestamp: ts,
                txHash: `weekly_${payout.weekId}_r${payout.rank}`,
                status: 'Confirmed',
              },
              ...nextTxs,
            ];
            nextNotifs = [
              {
                id: `notif_weekly_btc_${payout.weekId}_${payout.rank}`,
                type: 'bonus',
                title: `Weekly leaderboard #${payout.rank} (${payout.weekId})`,
                amountText: `+${payout.rewardBtc.toFixed(6)} BTC`,
                timestamp: ts,
                read: false,
                assetId: 'btc',
              },
              ...nextNotifs,
            ];
          }

          const sentBtc = computeSentBtc(nextTxs);
          const canonicalBtc = computeCanonicalBtcBalance({
            transactions: nextTxs,
            serverBtcRewardTotal,
            sentBtc,
          });
          const nextBtc = Math.max(prev.balances.btc || 0, canonicalBtc);
          const balanceNeedsTopUp = nextBtc > (prev.balances.btc || 0) + 0.000000001;

          if (!added && !balanceNeedsTopUp) return prev;
          updatedBalancesForCloud = {
            ...prev.balances,
            btc: nextBtc,
          };
          return {
            ...prev,
            balances: updatedBalancesForCloud,
            transactions: nextTxs.sort((a, b) => b.timestamp - a.timestamp),
            notifications: nextNotifs,
          };
        });

        if (cloudUserRef.current && updatedBalancesForCloud) {
          void syncCloudBalances(cloudUserRef.current.uid, updatedBalancesForCloud);
        }
        if (unlockedBtc > 0) {
          triggerHaptic('success');
          setClaimBanner(
            `Weekly Leaderboard #${topRank} payout! +${unlockedBtc.toFixed(6)} BTC credited to your wallet.`
          );
        }
      }
    };

    leaderboardRefreshFnRef.current = refreshLeaderboard;
    void refreshLeaderboard();
    const timer = window.setInterval(() => void refreshLeaderboard(), 30_000);
    return () => {
      cancelled = true;
      leaderboardRefreshFnRef.current = null;
      window.clearInterval(timer);
    };
  }, [tgBotConfigLoaded, tgProfile.telegramId, wallet.invitedFriends.length]);

  const applyOnChainGramBalance = React.useCallback(
    (balanceTon: number, address?: string, deposits?: OnChainGramDeposit[]) => {
      const safeBal = Number.isFinite(balanceTon) && balanceTon >= 0 ? +balanceTon.toFixed(6) : 0;
      const prevKnown = lastKnownOnChainGramRef.current;
      const isInitialSync = prevKnown === null;
      lastKnownOnChainGramRef.current = safeBal;

      if (address) {
        setTgSyncMeta((prev) =>
          prev.gramDepositAddress === address ? prev : { ...prev, gramDepositAddress: address }
        );
      }

      const prevWalletBal = walletRef.current.balances.gram ?? 0;
      const depositDiff = !isInitialSync ? +(safeBal - prevKnown).toFixed(6) : 0;
      const changed = Math.abs(safeBal - prevWalletBal) > 0.000001;
      const incomingDeposits = Array.isArray(deposits) ? deposits : [];

      const existingTxIds = new Set(walletRef.current.transactions.map((t) => t.id));
      const existingNotifIds = new Set(walletRef.current.notifications.map((n) => n.id));
      const gramPriceUsd = liveAssets.gram.priceUsd || ASSETS.gram.priceUsd;

      const newDepositTxs: WalletTransaction[] = [];
      const newDepositNotifs: WalletNotification[] = [];

      for (const dep of incomingDeposits) {
        if (!dep?.hash || !Number.isFinite(dep.amountTon) || dep.amountTon <= 0) continue;
        const txId = `tx_gram_dep_${dep.hash}`;
        if (!existingTxIds.has(txId)) {
          existingTxIds.add(txId);
          newDepositTxs.push({
            id: txId,
            type: 'receive',
            title: 'GRAM Deposit',
            assetId: 'gram',
            amount: +dep.amountTon.toFixed(6),
            fiatUsd: +(dep.amountTon * gramPriceUsd).toFixed(2),
            timestamp: dep.timestamp || Date.now(),
            address: dep.fromAddress,
            txHash: dep.hash,
            status: 'Confirmed',
          });
        }
        const notifId = `notif_gram_dep_${dep.hash}`;
        if (!existingNotifIds.has(notifId)) {
          existingNotifIds.add(notifId);
          newDepositNotifs.push({
            id: notifId,
            type: 'receive',
            title: 'GRAM Deposit Received',
            amountText: `+${dep.amountTon.toFixed(4)} GRAM`,
            timestamp: dep.timestamp || Date.now(),
            read: isInitialSync,
            assetId: 'gram',
          });
        }
      }

      if (changed || newDepositTxs.length > 0 || newDepositNotifs.length > 0 || depositDiff > 0.0001) {
        const nextBalances: WalletState['balances'] = {
          ...walletRef.current.balances,
          gram: safeBal,
        };
        setWallet((prev) => {
          const prevTxIdSet = new Set(prev.transactions.map((t) => t.id));
          const prevNotifIdSet = new Set(prev.notifications.map((n) => n.id));
          const dedupedTxs = newDepositTxs.filter((t) => !prevTxIdSet.has(t.id));
          const dedupedNotifs = newDepositNotifs.filter((n) => !prevNotifIdSet.has(n.id));

          return {
            ...prev,
            balances: {
              ...prev.balances,
              gram: safeBal,
            },
            transactions:
              dedupedTxs.length > 0
                ? [...dedupedTxs, ...prev.transactions].sort((a, b) => b.timestamp - a.timestamp)
                : prev.transactions,
            notifications:
              dedupedNotifs.length > 0
                ? [...dedupedNotifs, ...prev.notifications].sort((a, b) => b.timestamp - a.timestamp)
                : prev.notifications,
          };
        });

        const freshLiveDeposit = !isInitialSync
          ? newDepositTxs[0]?.amount ?? (depositDiff > 0.0001 ? depositDiff : 0)
          : 0;
        if (freshLiveDeposit > 0.0001) {
          triggerHaptic('success');
          setClaimBanner(`+${freshLiveDeposit.toFixed(4)} GRAM deposit confirmed in your wallet!`);
        }
        if (cloudUserRef.current && changed) {
          void syncCloudBalances(cloudUserRef.current.uid, nextBalances);
        }
      }
    },
    [liveAssets.gram.priceUsd]
  );

  useEffect(() => {
    if (!wallet.hasWallet) return;
    let cancelled = false;
    let inFlight = false;

    const refreshOnChainGramBalance = async () => {
      const initData = getTelegramInitData();
      if (!initData || inFlight) return;
      inFlight = true;
      try {
        const info = await fetchMyGramWallet(initData);
        if (cancelled || !info.ok || !info.configured || info.balanceError) return;
        if (typeof info.balanceTon === 'number') {
          applyOnChainGramBalance(info.balanceTon, info.address, info.deposits);
        }
      } finally {
        inFlight = false;
      }
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void refreshOnChainGramBalance();
      }
    };

    gramBalanceRefreshFnRef.current = refreshOnChainGramBalance;
    void refreshOnChainGramBalance();
    const timer = window.setInterval(refreshOnChainGramBalance, 20_000);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);
    return () => {
      cancelled = true;
      gramBalanceRefreshFnRef.current = null;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, [wallet.hasWallet, tgProfile.isTelegram, tgProfile.telegramId, applyOnChainGramBalance]);

  const applyOnChainBnbBalance = React.useCallback(
    (balanceBnb: number, address?: string, deposits?: OnChainBnbDeposit[]) => {
      const safeBal = Number.isFinite(balanceBnb) && balanceBnb >= 0 ? +balanceBnb.toFixed(6) : 0;
      const prevKnown = lastKnownOnChainBnbRef.current;
      const isInitialSync = prevKnown === null;
      lastKnownOnChainBnbRef.current = safeBal;

      if (address) {
        setTgSyncMeta((prev) =>
          prev.bnbDepositAddress === address ? prev : { ...prev, bnbDepositAddress: address }
        );
      }

      const prevWalletBal = walletRef.current.balances.bnb ?? 0;
      const depositDiff = !isInitialSync ? +(safeBal - prevKnown).toFixed(6) : 0;
      const changed = Math.abs(safeBal - prevWalletBal) > 0.000001;
      const incomingDeposits = Array.isArray(deposits) ? deposits : [];

      const existingTxIds = new Set(walletRef.current.transactions.map((t) => t.id));
      const existingNotifIds = new Set(walletRef.current.notifications.map((n) => n.id));
      const bnbPriceUsd = liveAssets.bnb.priceUsd || ASSETS.bnb.priceUsd;

      const newDepositTxs: WalletTransaction[] = [];
      const newDepositNotifs: WalletNotification[] = [];

      for (const dep of incomingDeposits) {
        if (!dep?.hash || !Number.isFinite(dep.amountBnb) || dep.amountBnb <= 0) continue;
        const txId = `tx_bnb_dep_${dep.hash}`;
        if (!existingTxIds.has(txId)) {
          existingTxIds.add(txId);
          newDepositTxs.push({
            id: txId,
            type: 'receive',
            title: 'BNB Deposit',
            assetId: 'bnb',
            amount: +dep.amountBnb.toFixed(6),
            fiatUsd: +(dep.amountBnb * bnbPriceUsd).toFixed(2),
            timestamp: dep.timestamp || Date.now(),
            address: dep.fromAddress,
            txHash: dep.hash,
            status: 'Confirmed',
          });
        }
        const notifId = `notif_bnb_dep_${dep.hash}`;
        if (!existingNotifIds.has(notifId)) {
          existingNotifIds.add(notifId);
          newDepositNotifs.push({
            id: notifId,
            type: 'receive',
            title: 'BNB Deposit Received',
            amountText: `+${dep.amountBnb.toFixed(6)} BNB`,
            timestamp: dep.timestamp || Date.now(),
            read: isInitialSync,
            assetId: 'bnb',
          });
        }
      }

      if (changed || newDepositTxs.length > 0 || newDepositNotifs.length > 0 || depositDiff > 0.00001) {
        setWallet((prev) => {
          const prevTxIdSet = new Set(prev.transactions.map((t) => t.id));
          const prevNotifIdSet = new Set(prev.notifications.map((n) => n.id));
          const dedupedTxs = newDepositTxs.filter((t) => !prevTxIdSet.has(t.id));
          const dedupedNotifs = newDepositNotifs.filter((n) => !prevNotifIdSet.has(n.id));

          return {
            ...prev,
            balances: {
              ...prev.balances,
              bnb: safeBal,
            },
            transactions:
              dedupedTxs.length > 0
                ? [...dedupedTxs, ...prev.transactions].sort((a, b) => b.timestamp - a.timestamp)
                : prev.transactions,
            notifications:
              dedupedNotifs.length > 0
                ? [...dedupedNotifs, ...prev.notifications].sort((a, b) => b.timestamp - a.timestamp)
                : prev.notifications,
          };
        });

        const freshLiveDeposit = !isInitialSync
          ? newDepositTxs[0]?.amount ?? (depositDiff > 0.00001 ? depositDiff : 0)
          : 0;
        if (freshLiveDeposit > 0.00001) {
          triggerHaptic('success');
          setClaimBanner(`+${freshLiveDeposit.toFixed(6)} BNB deposit confirmed in your wallet!`);
        }
      }
    },
    [liveAssets.bnb.priceUsd]
  );

  useEffect(() => {
    if (!wallet.hasWallet) return;
    let cancelled = false;
    let inFlight = false;

    const refreshOnChainBnbBalance = async () => {
      const initData = getTelegramInitData();
      if (!initData || inFlight) return;
      inFlight = true;
      try {
        const info = await fetchMyBnbWallet(initData);
        if (cancelled || !info.ok || !info.configured || info.balanceError) return;
        if (typeof info.balanceBnb === 'number') {
          applyOnChainBnbBalance(info.balanceBnb, info.address, info.deposits);
        }
      } finally {
        inFlight = false;
      }
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void refreshOnChainBnbBalance();
      }
    };

    bnbBalanceRefreshFnRef.current = refreshOnChainBnbBalance;
    void refreshOnChainBnbBalance();
    const timer = window.setInterval(refreshOnChainBnbBalance, 20_000);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);
    return () => {
      cancelled = true;
      bnbBalanceRefreshFnRef.current = null;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, [wallet.hasWallet, tgProfile.isTelegram, tgProfile.telegramId, applyOnChainBnbBalance]);

  useEffect(() => {
    if (activeTab === 'earn' || activeTab === 'wallet' || activeTab === 'leaderboard') {
      void (async () => {
        if (telegramSyncFnRef.current) {
          await telegramSyncFnRef.current();
        }
        if (leaderboardRefreshFnRef.current) {
          await leaderboardRefreshFnRef.current();
        }
        if (activeTab === 'wallet' && gramBalanceRefreshFnRef.current) {
          await gramBalanceRefreshFnRef.current();
        }
        if (activeTab === 'wallet' && bnbBalanceRefreshFnRef.current) {
          await bnbBalanceRefreshFnRef.current();
        }
      })();
    }
  }, [activeTab]);

  useEffect(() => {
    if (
      !tgBotConfigLoaded ||
      tgBotConfig.telegramServerAuthEnabled ||
      !wallet.hasWallet ||
      !pendingReferralCode ||
      activeReferredByCode ||
      pendingReferralCode === activeReferralCode
    ) {
      return;
    }
    void handleClaimManualCode(pendingReferralCode);
  }, [
    tgBotConfigLoaded,
    tgBotConfig.telegramServerAuthEnabled,
    wallet.hasWallet,
    pendingReferralCode,
  ]);

  useEffect(() => {
    const isCloudSynced = Boolean(authReady && cloudUser && cloudMeta.syncedUid === cloudUser.uid);
    if (!wallet.hasWallet || (!isCloudSynced && !tgSyncMeta.synced)) {
      return;
    }

    const rewardedInvites = [...wallet.invitedFriends].sort((a, b) => a.joinedAt - b.joinedAt);
    const totalInviteCount = rewardedInvites.length;
    const cloudDelta = isCloudSynced
      ? Math.max(0, totalInviteCount - creditedInviteCountRef.current)
      : 0;

    const existingTxIds = new Set(walletRef.current.transactions.map((tx) => tx.id));
    const missingReferralTxs: WalletTransaction[] = rewardedInvites
      .filter((friend) => !existingTxIds.has(`tx_ref_${friend.id}`))
      .map((friend) => {
        const reward = typeof friend.rewardUsdt === 'number' && friend.rewardUsdt > 0 ? friend.rewardUsdt : 10;
        return {
          id: `tx_ref_${friend.id}`,
          type: 'referral',
          title: `Referral bonus (${friend.name})`,
          assetId: 'usdt',
          amount: reward,
          fiatUsd: reward,
          timestamp: friend.joinedAt,
          address: friend.username,
          txHash: `ref_${friend.id.slice(0, 16)}`,
          status: 'Confirmed',
        };
      });

    if (cloudDelta > 0 && isCloudSynced && cloudUser) {
      const rewardUsdt = cloudDelta * 10;
      creditedInviteCountRef.current = totalInviteCount;
      const nextBalances = {
        ...walletRef.current.balances,
        usdt: +(walletRef.current.balances.usdt + rewardUsdt).toFixed(2),
      };

      setWallet((prev) => {
        const prevTxIds = new Set(prev.transactions.map((tx) => tx.id));
        const toAdd = missingReferralTxs.filter((tx) => !prevTxIds.has(tx.id));
        if (toAdd.length === 0) return prev;
        return {
          ...prev,
          balances: {
            ...prev.balances,
            usdt: +(prev.balances.usdt + rewardUsdt).toFixed(2),
          },
          transactions: [...toAdd.reverse(), ...prev.transactions],
          notifications: [
            {
              id: `notif_friend_joined_${Date.now()}`,
              type: 'referral',
              title:
                cloudDelta === 1
                  ? 'Friend joined your invite'
                  : `${cloudDelta} friends joined your invite`,
              amountText: `+${rewardUsdt.toFixed(2)} USDT`,
              timestamp: Date.now(),
              read: false,
              assetId: 'usdt',
            },
            ...prev.notifications,
          ],
        };
      });

      triggerHaptic('success');
      void syncCloudBalances(cloudUser.uid, nextBalances, totalInviteCount);
    } else if (missingReferralTxs.length > 0) {
      const shouldCreditTelegramInvites = tgSyncMeta.synced || !isCloudSynced;
      const tgReward = shouldCreditTelegramInvites
        ? missingReferralTxs.reduce((sum, tx) => sum + tx.amount, 0)
        : 0;

      setWallet((prev) => {
        const prevTxIds = new Set(prev.transactions.map((tx) => tx.id));
        const toAdd = missingReferralTxs.filter((tx) => !prevTxIds.has(tx.id));
        if (toAdd.length === 0) return prev;
        const actualReward = shouldCreditTelegramInvites
          ? toAdd.reduce((sum, tx) => sum + tx.amount, 0)
          : 0;
        const nextTxs = [...toAdd.reverse(), ...prev.transactions];
        const hasAdminUsdtOverride =
          typeof prev.adminUsdtBalance === 'number' &&
          Number.isFinite(prev.adminUsdtBalance) &&
          prev.adminUsdtBalance >= 0;
        const nextUsdt =
          (hasAdminUsdtOverride ||
            prev.welcomeBonusAmount > 0 ||
            (typeof prev.adminUsdtAdjustment === 'number' && prev.adminUsdtAdjustment !== 0)) &&
          shouldCreditTelegramInvites
            ? computeCanonicalUsdtBalance({
                welcomeBonusAmount: prev.welcomeBonusAmount,
                invitedFriends: prev.invitedFriends,
                hasJoinedReferral: Boolean(
                  tgSyncMeta.referredByCode ||
                    cloudMeta.referredByCode ||
                    localReferredByCode ||
                    nextTxs.some((tx) => tx.id.startsWith('tx_ref_joined_'))
                ),
                hasChannelTask: Boolean(
                  tgSyncMeta.channelTaskClaimed ||
                    nextTxs.some((tx) => tx.id === 'tx_channel_task_join')
                ),
                sentUsdt: computeSentUsdt(nextTxs),
                adminUsdtAdjustment: prev.adminUsdtAdjustment,
                adminUsdtBalance: prev.adminUsdtBalance,
                adminUsdtUpdatedAt: prev.adminUsdtUpdatedAt,
                transactions: nextTxs,
              })
            : +(prev.balances.usdt + actualReward).toFixed(2);
        const now = Date.now();
        return {
          ...prev,
          balances: {
            ...prev.balances,
            usdt: nextUsdt,
          },
          transactions: nextTxs,
          notifications:
            actualReward > 0
              ? [
                  {
                    id: `notif_tg_friend_joined_${now}`,
                    type: 'referral',
                    title:
                      toAdd.length === 1
                        ? `${toAdd[0].title.replace('Referral bonus (', '').replace(')', '')} joined on Telegram`
                        : `${toAdd.length} friends joined on Telegram`,
                    amountText: `+${actualReward.toFixed(2)} USDT`,
                    timestamp: now,
                    read: false,
                    assetId: 'usdt',
                  },
                  ...prev.notifications,
                ]
              : prev.notifications,
        };
      });

      if (tgReward > 0) {
        triggerHaptic('success');
      }
    }
  }, [
    authReady,
    cloudUser,
    cloudMeta.syncedUid,
    tgSyncMeta.synced,
    wallet.hasWallet,
    wallet.invitedFriends,
  ]);

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(wallet));
    } catch {
      // Ignore quota issues
    }

    if (
      !hasHydratedCloudRef.current ||
      !tgProfile.telegramId ||
      (!wallet.hasWallet && !wallet.bonusClaimed)
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      saveTelegramCloudWallet(tgProfile.telegramId, walletRef.current, {
        referredByCode: tgSyncMetaRef.current.referredByCode || localReferredByCode || undefined,
        channelTaskClaimed: tgSyncMetaRef.current.channelTaskClaimed,
      });
    }, 250);

    return () => window.clearTimeout(timer);
  }, [
    storageKey,
    wallet,
    tgProfile.telegramId,
    tgSyncMeta.referredByCode,
    tgSyncMeta.channelTaskClaimed,
    localReferredByCode,
  ]);

  const sentUsdtTotal = useMemo(() => computeSentUsdt(wallet.transactions), [wallet.transactions]);
  const prevSentUsdtRef = useRef(sentUsdtTotal);
  useEffect(() => {
    if (sentUsdtTotal > prevSentUsdtRef.current) {
      prevSentUsdtRef.current = sentUsdtTotal;
      if (tgProfile.telegramId && (wallet.hasWallet || wallet.bonusClaimed)) {
        hasHydratedCloudRef.current = true;
        saveTelegramCloudWallet(tgProfile.telegramId, walletRef.current, {
          referredByCode: tgSyncMetaRef.current.referredByCode || localReferredByCode || undefined,
          channelTaskClaimed: tgSyncMetaRef.current.channelTaskClaimed,
        });
      }
      void telegramSyncFnRef.current?.();
    } else {
      prevSentUsdtRef.current = sentUsdtTotal;
    }
  }, [sentUsdtTotal, tgProfile.telegramId, wallet.hasWallet, wallet.bonusClaimed, localReferredByCode]);

  const sentBtcTotal = useMemo(() => computeSentBtc(wallet.transactions), [wallet.transactions]);
  const prevSentBtcRef = useRef(sentBtcTotal);
  useEffect(() => {
    if (sentBtcTotal > prevSentBtcRef.current) {
      prevSentBtcRef.current = sentBtcTotal;
      if (tgProfile.telegramId && (wallet.hasWallet || wallet.bonusClaimed)) {
        hasHydratedCloudRef.current = true;
        saveTelegramCloudWallet(tgProfile.telegramId, walletRef.current, {
          referredByCode: tgSyncMetaRef.current.referredByCode || localReferredByCode || undefined,
          channelTaskClaimed: tgSyncMetaRef.current.channelTaskClaimed,
        });
      }
      void telegramSyncFnRef.current?.();
    } else {
      prevSentBtcRef.current = sentBtcTotal;
    }
  }, [sentBtcTotal, tgProfile.telegramId, wallet.hasWallet, wallet.bonusClaimed, localReferredByCode]);

  useEffect(() => {
    const tg = getTelegramWebApp();
    if (!tg?.BackButton) return;

    const shouldShowBack = wallet.hasWallet && (subView.type !== 'none' || activeTab !== 'wallet');
    const handleNativeBack = () => {
      triggerHaptic('light');
      if (subView.type !== 'none') {
        setSubView({ type: 'none' });
      } else if (activeTab !== 'wallet') {
        setActiveTab('wallet');
      }
    };

    if (shouldShowBack) {
      tg.BackButton.show();
      tg.BackButton.onClick(handleNativeBack);
    } else {
      tg.BackButton.hide();
    }

    return () => {
      tg.BackButton?.offClick(handleNativeBack);
    };
  }, [wallet.hasWallet, subView.type, activeTab]);

  const handleChartLoaded = (
    assetId: AssetId,
    timeframe: ChartTimeframe,
    data: LiveChartData
  ) => {
    setLiveAssets((prev) => {
      const target = prev[assetId];
      return {
        ...prev,
        [assetId]: {
          ...target,
          changes: {
            ...target.changes,
            [timeframe]: data.changePct,
          },
          charts: {
            ...target.charts,
            [timeframe]: data.points,
          },
        },
      };
    });
  };

  const totalUsdBalance = useMemo(() => {
    return ASSET_ORDER.reduce((sum, id) => {
      return sum + (wallet.balances[id] || 0) * liveAssets[id].priceUsd;
    }, 0);
  }, [wallet.balances, liveAssets]);

  const portfolio24hChangeUsd = useMemo(() => {
    return ASSET_ORDER.reduce((sum, id) => {
      const val = (wallet.balances[id] || 0) * liveAssets[id].priceUsd;
      const pct = liveAssets[id].changes['24H'] / 100;
      return sum + val * pct;
    }, 0);
  }, [wallet.balances, liveAssets]);

  const portfolio24hPct = totalUsdBalance > 0 ? (portfolio24hChangeUsd / totalUsdBalance) * 100 : 0;
  const unreadNotifCount = wallet.notifications.filter((n) => !n.read).length;

  const handleCreateWallet = (profile?: { username?: string; handle?: string }) => {
    triggerHaptic('medium');
    replayingOnboardingRef.current = false;
    hasHydratedCloudRef.current = true;
    setActiveTab('wallet');
    setSubView({ type: 'none' });
    setIsSkeletonLoading(true);

    const liveTg = getTelegramProfile();
    const cloudFirstName = cloudUser?.displayName?.trim().split(/\s+/)[0] || '';
    const cloudHandle = cloudUser?.email ? `@${cloudUser.email.split('@')[0]}` : '';

    const resolvedName =
      liveTg.displayName ||
      profile?.username?.trim() ||
      wallet.username ||
      cloudFirstName ||
      'Telegram User';
    const resolvedHandle =
      liveTg.handle ||
      profile?.handle?.trim() ||
      wallet.handle ||
      cloudHandle ||
      '@user';

    if (wallet.bonusClaimed) {
      setWallet((prev) => ({
        ...prev,
        hasWallet: true,
        username: resolvedName,
        handle: resolvedHandle,
      }));
      setTimeout(() => {
        setIsSkeletonLoading(false);
      }, 450);
      return;
    }

    const fresh = createInitialWalletState(true);
    fresh.username = resolvedName;
    fresh.handle = resolvedHandle;
    fresh.settings = wallet.settings;
    setWallet(fresh);
    if (liveTg.telegramId) {
      saveTelegramCloudWallet(liveTg.telegramId, fresh, {
        referredByCode: tgSyncMetaRef.current.referredByCode || localReferredByCode || undefined,
        channelTaskClaimed: tgSyncMetaRef.current.channelTaskClaimed,
      });
    }

    setTimeout(() => {
      setIsSkeletonLoading(false);
      setShowWelcomeSheet(true);
      triggerHaptic('success');
    }, 650);
  };

  const handleUpdateProfile = (nextUsername: string, nextHandle: string) => {
    setWallet((prev) => ({
      ...prev,
      username: nextUsername,
      handle: nextHandle,
    }));
    if (cloudUser) {
      void syncCloudProfile(cloudUser.uid, nextUsername, nextHandle);
    }
  };

  const handleResetWallet = () => {
    replayingOnboardingRef.current = true;
    setShowWelcomeSheet(false);
    setSubView({ type: 'none' });
    setActiveTab('wallet');
    setWallet((prev) =>
      prev.bonusClaimed
        ? { ...prev, hasWallet: false }
        : createInitialWalletState(false)
    );
  };

  const handleExecuteSend = ({
    assetId,
    toAddress,
    amount,
    fee,
    network,
    txHash: providedTxHash,
    txId: providedTxId,
  }: {
    assetId: AssetId;
    toAddress: string;
    amount: number;
    fee: number;
    network?: 'ton' | 'bep20';
    txHash?: string;
    txId?: string;
  }) => {
    const asset = liveAssets[assetId];
    let normalizedAddress = toAddress.trim();
    if (assetId === 'btc') {
      const segwitCheck = validateBtcSegwitAddress(normalizedAddress);
      if (!segwitCheck.valid) return;
      if (amount * asset.priceUsd + 1e-6 < BTC_MIN_WITHDRAWAL_USD) return;
      normalizedAddress = segwitCheck.normalized;
    } else if (assetId === 'usdt') {
      if (network === 'bep20') {
        const bnbCheck = validateBnbAddress(normalizedAddress);
        if (!bnbCheck.valid) return;
        normalizedAddress = bnbCheck.normalized;
      } else {
        const tonCheck = validateTonAddress(normalizedAddress);
        if (!tonCheck.valid) return;
        normalizedAddress = tonCheck.normalized;
      }
    } else if (assetId === 'bnb') {
      const bnbCheck = validateBnbAddress(normalizedAddress);
      if (!bnbCheck.valid) return;
      normalizedAddress = bnbCheck.normalized;
    }
    const now = Date.now();
    const txHash = providedTxHash || `0x${Math.random().toString(16).slice(2, 18)}${now.toString(16)}`;
    const newTx: WalletTransaction = {
      id: providedTxId || `tx_send_${now}`,
      type: 'send',
      title: `Sent ${asset.symbol}`,
      assetId,
      amount,
      fiatUsd: amount * asset.priceUsd,
      timestamp: now,
      address: normalizedAddress,
      fee,
      txHash,
      status: 'Confirmed',
    };
    const newNotif: WalletNotification = {
      id: `notif_send_${now}`,
      type: 'send',
      title: `Sent ${asset.name}`,
      amountText: `-${formatCryptoAmount(amount, assetId)} ${asset.symbol}`,
      timestamp: now,
      read: false,
      assetId,
    };

    const nextBalances = {
      ...walletRef.current.balances,
      [assetId]: Math.max(0, +(walletRef.current.balances[assetId] - amount - fee).toFixed(8)),
    };

    setWallet((prev) => ({
      ...prev,
      balances: {
        ...prev.balances,
        [assetId]: Math.max(0, +(prev.balances[assetId] - amount - fee).toFixed(8)),
      },
      transactions: [newTx, ...prev.transactions],
      notifications: [newNotif, ...prev.notifications],
    }));

    if (cloudUser) {
      void syncCloudBalances(cloudUser.uid, nextBalances);
    }
  };

  const handleClaimManualCode = async (code: string) => {
    const cleanCode = code.trim();
    if (!/^ref_[a-zA-Z0-9_-]{4,36}$/.test(cleanCode)) {
      return { claimed: false, reason: 'Invalid referral code format.' };
    }
    if (cleanCode === activeReferralCode) {
      return { claimed: false, reason: 'You cannot claim your own referral code.' };
    }
    const alreadyJoinedTx = walletRef.current.transactions.some((tx) =>
      tx.id.startsWith('tx_ref_joined_')
    );
    if (activeReferredByCode || alreadyJoinedTx) {
      return { claimed: false, reason: 'Every user can only use a referral link once.' };
    }
    const lockedClick = getLockedReferralClick(tgProfile.telegramId);
    if (lockedClick && lockedClick !== cleanCode) {
      return { claimed: false, reason: 'Every user can only click one referral link.' };
    }

    const initData = getTelegramInitData();

    let res: {
      claimed: boolean;
      reason?: string;
      referrerName?: string;
      invitedFriends?: WalletState['invitedFriends'];
      profile?: {
        referredByCode?: string;
        clickedReferralCode?: string;
      };
      syncStateToken?: string;
    } = {
      claimed: false,
      reason: 'Could not claim referral code.',
    };

    if ((isInsideTelegramClient() || Boolean(initData)) && initData && tgBotConfig.telegramServerAuthEnabled) {
      const storedSyncToken = await loadTelegramSyncStateToken(tgProfile.telegramId);
      res = await claimTelegramReferral({
        initData,
        referralCode: cleanCode,
        syncStateToken: storedSyncToken || undefined,
        totalMiniAppUsdt: +(walletRef.current.balances.usdt + 10).toFixed(2),
      });
      if (res.syncStateToken) {
        saveTelegramSyncStateToken(tgProfile.telegramId, res.syncStateToken);
      }
      if (res.claimed) {
        saveAuthoritativeReferralLock(tgProfile.telegramId, cleanCode);
        setLocalReferredByCode(cleanCode);
        setTgSyncMeta((m) => ({ ...m, synced: true, referredByCode: cleanCode }));
      } else if (res.profile?.referredByCode) {
        saveAuthoritativeReferralLock(tgProfile.telegramId, res.profile.referredByCode);
        setLocalReferredByCode(res.profile.referredByCode);
        setTgSyncMeta((m) => ({
          ...m,
          synced: true,
          referredByCode: res.profile?.referredByCode || '',
        }));
        clearPendingReferralCode();
        setPendingReferralCode('');
      } else if (res.profile?.clickedReferralCode) {
        lockFirstReferralClick(tgProfile.telegramId, res.profile.clickedReferralCode);
      }
    } else if (cloudUser) {
      res = await claimReferralCode({
        user: cloudUser,
        referralCode: cleanCode,
        inviteeName: walletRef.current.username,
        inviteeHandle: walletRef.current.handle,
      });
      if (res.claimed) {
        saveAuthoritativeReferralLock(tgProfile.telegramId, cleanCode);
        setLocalReferredByCode(cleanCode);
        setCloudMeta((m) => ({ ...m, referredByCode: cleanCode }));
      }
    } else {
      saveAuthoritativeReferralLock(tgProfile.telegramId, cleanCode);
      saveLocalClaimedReferral(cleanCode);
      setLocalReferredByCode(cleanCode);
      res = { claimed: true, referrerName: 'your friend' };
    }

    if (res.claimed) {
      const now = Date.now();
      const joinedTxId = `tx_ref_joined_${cleanCode}`;
      clearPendingReferralCode();
      setPendingReferralCode('');
      setWallet((prev) => {
        const mergedMap = new Map(prev.invitedFriends.map((f) => [f.id, f]));
        for (const inv of res.invitedFriends || []) {
          mergedMap.set(inv.id, inv);
        }
        const mergedInvites = Array.from(mergedMap.values()).sort(
          (a, b) => b.joinedAt - a.joinedAt
        );
        const hasTx = prev.transactions.some((tx) => tx.id.startsWith('tx_ref_joined_'));
        const joinedTx: WalletTransaction = {
          id: joinedTxId,
          type: 'referral',
          title: `Invite bonus (${res.referrerName || 'Friend'})`,
          assetId: 'usdt',
          amount: 10,
          fiatUsd: 10,
          timestamp: now,
          address: cleanCode,
          txHash: `ref_${cleanCode.slice(0, 16)}`,
          status: 'Confirmed',
        };
        return {
          ...prev,
          invitedFriends: mergedInvites,
          balances: {
            ...prev.balances,
            usdt: hasTx ? prev.balances.usdt : +(prev.balances.usdt + 10).toFixed(2),
          },
          transactions: hasTx ? prev.transactions : [joinedTx, ...prev.transactions],
          notifications: hasTx
            ? prev.notifications
            : [
                {
                  id: `notif_invite_claim_${now}`,
                  type: 'referral',
                  title: `Joined via ${res.referrerName || 'friend'}`,
                  amountText: '+10.00 USDT',
                  timestamp: now,
                  read: false,
                  assetId: 'usdt',
                },
                ...prev.notifications,
              ],
        };
      });
      setClaimBanner(`+10.00 USDT credited from ${res.referrerName || 'your friend'}'s invite!`);
      void leaderboardRefreshFnRef.current?.();
    }
    return res;
  };

  const handleVerifyChannelTask = async (): Promise<{
    claimed: boolean;
    alreadyClaimed?: boolean;
    isMember?: boolean;
    rewardUsdt?: number;
    reason?: string;
  }> => {
    const initData = getTelegramInitData();
    if (!initData || !tgBotConfig.telegramServerAuthEnabled) {
      return {
        claimed: false,
        isMember: false,
        rewardUsdt: 10,
        reason: 'Open this Mini App inside Telegram to verify channel membership.',
      };
    }

    const alreadyClaimedLocally =
      tgSyncMeta.channelTaskClaimed ||
      walletRef.current.transactions.some((tx) => tx.id === 'tx_channel_task_join');
    if (alreadyClaimedLocally) {
      return {
        claimed: false,
        alreadyClaimed: true,
        isMember: true,
        rewardUsdt: 10,
        reason: 'Channel task reward (+10 USDT) already claimed.',
      };
    }

    const storedSyncToken = await loadTelegramSyncStateToken(tgProfile.telegramId);
    const res = await claimTelegramChannelTask({
      initData,
      syncStateToken: storedSyncToken || undefined,
    });

    if (res.syncStateToken) {
      saveTelegramSyncStateToken(tgProfile.telegramId, res.syncStateToken);
    }

    if (res.claimed || res.alreadyClaimed) {
      setTgSyncMeta((m) => ({
        ...m,
        synced: true,
        channelTaskClaimed: true,
      }));

      const now = Date.now();
      const reward = typeof res.rewardUsdt === 'number' && res.rewardUsdt > 0 ? res.rewardUsdt : 10;
      const hadTxBefore = walletRef.current.transactions.some(
        (tx) => tx.id === 'tx_channel_task_join'
      );
      const nextBalancesForCloud: WalletState['balances'] = {
        ...walletRef.current.balances,
        usdt: +(walletRef.current.balances.usdt + reward).toFixed(2),
      };

      setWallet((prev) => {
        if (prev.transactions.some((tx) => tx.id === 'tx_channel_task_join')) {
          return prev;
        }
        const taskTx: WalletTransaction = {
          id: 'tx_channel_task_join',
          type: 'bonus',
          title: 'Telegram channel task',
          assetId: 'usdt',
          amount: reward,
          fiatUsd: reward,
          timestamp: now,
          address: tgBotConfig.channelUsername
            ? `@${tgBotConfig.channelUsername}`
            : 'Telegram channel',
          txHash: 'task_tg_channel_join',
          status: 'Confirmed',
        };
        const taskNotif: WalletNotification = {
          id: `notif_channel_task_${now}`,
          type: 'bonus',
          title: 'Joined Telegram channel',
          amountText: `+${reward.toFixed(2)} USDT`,
          timestamp: now,
          read: false,
          assetId: 'usdt',
        };
        return {
          ...prev,
          balances: {
            ...prev.balances,
            usdt: +(prev.balances.usdt + reward).toFixed(2),
          },
          transactions: [taskTx, ...prev.transactions],
          notifications: res.claimed ? [taskNotif, ...prev.notifications] : prev.notifications,
        };
      });

      if (!hadTxBefore && cloudUser) {
        void syncCloudBalances(cloudUser.uid, nextBalancesForCloud);
      }

      if (res.claimed) {
        triggerHaptic('success');
        setClaimBanner('+10.00 USDT credited for joining the Telegram channel!');
      }
    }

    return {
      claimed: res.claimed,
      alreadyClaimed: res.alreadyClaimed,
      isMember: res.isMember,
      rewardUsdt: res.rewardUsdt,
      reason: res.reason,
    };
  };

  const handleOpenNotifications = () => {
    setSubView({ type: 'notifications' });
    setWallet((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => ({ ...n, read: true })),
    }));
  };

  const handleSelectAsset = (assetId: AssetId) => {
    triggerHaptic('light');
    setDesktopFocusAsset(assetId);
    setSubView({ type: 'asset', assetId });
  };

  const handleOpenSend = (assetId: AssetId = desktopFocusAsset) => {
    setDesktopFocusAsset(assetId);
    setSubView({ type: 'send', assetId });
  };

  const handleOpenReceive = (assetId: AssetId = desktopFocusAsset) => {
    setDesktopFocusAsset(assetId);
    setSubView({ type: 'receive', assetId });
  };

  const handleCopyHeaderAddress = async () => {
    if (!connectedTonAddress) {
      triggerHaptic('light');
      await openTonConnectModal();
      return;
    }
    const ok = await copyTextToClipboard(connectedTonAddress);
    if (ok) {
      triggerHaptic('success');
      setCopiedHeaderAddress(true);
      window.setTimeout(() => setCopiedHeaderAddress(false), 1800);
    }
  };

  const handleDismissWelcomeSheet = () => {
    setShowWelcomeSheet(false);
    setWallet((prev) => ({ ...prev, welcomeSheetDismissed: true }));
  };

  const appLocale = getLanguageMeta(wallet.settings.language).locale;
  const t = (key: TranslationKey, vars?: TranslationVars) =>
    translate(wallet.settings.language, key, vars);

  if (subView.type === 'admin' && !wallet.hasWallet) {
    return (
      <I18nProvider language={wallet.settings.language}>
        <div className="min-h-[var(--tg-viewport-stable-height,100dvh)] bg-[#F3F4F6] dark:bg-[#0B0F17] text-[#111827] dark:text-slate-100 px-4 py-6 transition-colors duration-200">
          <div className="max-w-3xl mx-auto">
            <AdminScreen
              showBackButton={true}
              onBack={() => {
                setSubView({ type: 'none' });
                if (typeof window !== 'undefined' && window.location.search.includes('admin=1')) {
                  window.history.replaceState({}, '', window.location.pathname);
                }
              }}
              onReferralDataUpdated={async () => {
                if (leaderboardRefreshFnRef.current) {
                  await leaderboardRefreshFnRef.current();
                }
              }}
            />
          </div>
        </div>
      </I18nProvider>
    );
  }

  if (!wallet.hasWallet) {
    return (
      <I18nProvider language={wallet.settings.language}>
        <OnboardingScreen
          bonusClaimed={wallet.bonusClaimed}
          telegramName={tgProfile.displayName}
          telegramHandle={tgProfile.handle}
          onCreateWallet={handleCreateWallet}
        />
      </I18nProvider>
    );
  }

  const currency = wallet.settings.currency;
  const hideBalances = wallet.settings.hideBalances;
  const isChannelTaskClaimed =
    tgSyncMeta.channelTaskClaimed ||
    wallet.transactions.some((tx) => tx.id === 'tx_channel_task_join');

  const formattedTotalBalance = formatFiat(totalUsdBalance, currency, hideBalances);
  const balanceDotIndex = !hideBalances ? formattedTotalBalance.lastIndexOf('.') : -1;
  const balanceWholePart =
    balanceDotIndex > 0 ? formattedTotalBalance.slice(0, balanceDotIndex) : formattedTotalBalance;
  const balanceDecimalPart =
    balanceDotIndex > 0 ? formattedTotalBalance.slice(balanceDotIndex) : '';

  const isLongBalance = !hideBalances && formattedTotalBalance.length > 11;

  const renderBalanceCard = () => (
    <section className="relative rounded-[24px] bg-gradient-to-br from-[#4B3D78] via-[#6CC6C2] to-[#E94AD6] dark:from-[#2F323A] dark:via-[#252A36] dark:to-[#171920] p-5 text-white border border-white/65 dark:border-white/[0.16] ring-1 ring-inset ring-white/45 dark:ring-white/[0.08] shadow-[0_16px_38px_-14px_rgba(62,34,114,0.34)] dark:shadow-[0_18px_40px_-14px_rgba(0,0,0,0.65)]">
      {/* Clipped inner background layer so the currency dropdown can overflow cleanly */}
      <div className="pointer-events-none absolute inset-0 rounded-[24px] overflow-hidden" aria-hidden="true">
        <SilverWavePattern />
        <PlatinumWavePattern />
      </div>

      <div className="relative flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span className="text-[13.5px] font-medium text-white/90 dark:text-slate-300/85 drop-shadow-[0_1px_4px_rgba(30,20,56,0.22)]">{t('home.totalBalance')}</span>
          <button
            type="button"
            onClick={() =>
              setWallet((prev) => ({
                ...prev,
                settings: { ...prev.settings, hideBalances: !prev.settings.hideBalances },
              }))
            }
            className="w-8 h-8 rounded-full hover:bg-white/15 dark:hover:bg-white/10 flex items-center justify-center text-white/90 dark:text-slate-300/85 transition-colors cursor-pointer"
            aria-label={hideBalances ? t('home.showBalances') : t('home.hideBalances')}
          >
            {hideBalances ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        </div>

        {/* Currency Selector */}
        <div className="relative z-20">
          <button
            type="button"
            onClick={() => setShowCurrencyDropdown((v) => !v)}
            className="h-7 px-2.5 rounded-full bg-white/20 hover:bg-white/30 dark:bg-white/[0.08] dark:hover:bg-white/[0.14] border border-white/45 dark:border-white/[0.16] text-white dark:text-slate-100 text-[12px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap backdrop-blur-xs shadow-[0_1px_4px_rgba(30,20,56,0.12)]"
          >
            <span>{currency}</span>
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
          {showCurrencyDropdown && (
            <div className="absolute end-0 top-[calc(100%+6px)] z-30 w-32 max-h-64 overflow-y-auto rounded-xl bg-white dark:bg-[#1B2230] text-[#111827] dark:text-slate-100 shadow-lg border border-black/[0.06] dark:border-white/[0.1] divide-y divide-black/[0.04] dark:divide-white/[0.05]">
              {CURRENCY_ORDER.map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => {
                    setWallet((prev) => ({
                      ...prev,
                      settings: { ...prev.settings, currency: code },
                    }));
                    setShowCurrencyDropdown(false);
                  }}
                  className={`w-full px-3 py-2 text-start text-xs font-semibold hover:bg-slate-50 dark:hover:bg-white/[0.06] transition-colors cursor-pointer flex items-center justify-between ${
                    currency === code ? 'text-[#2393F8] dark:text-[#60B4FF]' : 'text-[#111827] dark:text-slate-100'
                  }`}
                >
                  <span>{code}</span>
                  <span className="text-[#6B7280] dark:text-slate-400">{CURRENCY_RATES[code].symbol}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Main Balance Amount with optical integer/decimal hierarchy */}
      <div className="relative mt-2 font-display font-bold tracking-tight leading-none tabular-nums flex items-baseline flex-wrap drop-shadow-[0_2px_10px_rgba(32,20,66,0.22)]">
        {isSkeletonLoading ? (
          <span className="text-[40px] text-white">$0.00</span>
        ) : (
          <>
            <span
              className={`${
                isLongBalance ? 'text-[30px] sm:text-[36px]' : 'text-[40px]'
              } text-white`}
            >
              {balanceWholePart}
            </span>
            {balanceDecimalPart && (
              <span
                className={`${
                  isLongBalance ? 'text-[20px] sm:text-[23px]' : 'text-[25px]'
                } font-semibold text-white/80 dark:text-[#9CA3AF]`}
              >
                {balanceDecimalPart}
              </span>
            )}
          </>
        )}
      </div>

      {/* 24h Performance */}
      <div className="relative mt-2.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/18 dark:bg-transparent border border-white/25 dark:border-transparent text-[12.5px] font-medium text-white/95 dark:text-slate-300/90 tabular-nums backdrop-blur-xs">
        {isSkeletonLoading ? (
          <span>+$0.00 (0.00%) {t('common.today')}</span>
        ) : hideBalances ? (
          <span>••••</span>
        ) : (
          <>
            <span dir="ltr">
              {portfolio24hChangeUsd >= 0 ? '↑' : '↓'}{' '}
              {formatFiat(Math.abs(portfolio24hChangeUsd), currency, false)} ·{' '}
              {portfolio24hPct >= 0 ? '+' : ''}
              {portfolio24hPct.toFixed(2)}%
            </span>
            <span className="text-white/75 dark:text-slate-400">{t('common.today')}</span>
          </>
        )}
      </div>

      {/* 4-Column Tactile Fintech Action Grid */}
      <div className="relative mt-5 grid grid-cols-4 gap-2">
        <button
          type="button"
          onClick={() => handleOpenSend('usdt')}
          className="group flex flex-col items-center gap-1.5 cursor-pointer"
        >
          <span className="w-11 h-11 rounded-[15px] bg-white/22 group-hover:bg-white/32 dark:bg-white/[0.09] dark:group-hover:bg-white/[0.16] group-active:scale-95 border border-white/35 dark:border-white/[0.14] shadow-[0_2px_8px_rgba(32,20,66,0.14)] dark:shadow-none flex items-center justify-center transition-all backdrop-blur-xs text-white">
            <ArrowUp className="w-[18px] h-[18px]" strokeWidth={2.2} />
          </span>
          <span className="text-[12px] font-medium text-white/95 dark:text-slate-200 whitespace-nowrap drop-shadow-[0_1px_3px_rgba(32,20,66,0.22)]">{t('common.send')}</span>
        </button>

        <button
          type="button"
          onClick={() => handleOpenReceive('gram')}
          className="group flex flex-col items-center gap-1.5 cursor-pointer"
        >
          <span className="w-11 h-11 rounded-[15px] bg-white/22 group-hover:bg-white/32 dark:bg-white/[0.09] dark:group-hover:bg-white/[0.16] group-active:scale-95 border border-white/35 dark:border-white/[0.14] shadow-[0_2px_8px_rgba(32,20,66,0.14)] dark:shadow-none flex items-center justify-center transition-all backdrop-blur-xs text-white">
            <ArrowDown className="w-[18px] h-[18px]" strokeWidth={2.2} />
          </span>
          <span className="text-[12px] font-medium text-white/95 dark:text-slate-200 whitespace-nowrap drop-shadow-[0_1px_3px_rgba(32,20,66,0.22)]">{t('common.receive')}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            setActiveTab('activity');
            setSubView({ type: 'none' });
          }}
          className="group flex flex-col items-center gap-1.5 cursor-pointer"
        >
          <span className="w-11 h-11 rounded-[15px] bg-white/22 group-hover:bg-white/32 dark:bg-white/[0.09] dark:group-hover:bg-white/[0.16] group-active:scale-95 border border-white/35 dark:border-white/[0.14] shadow-[0_2px_8px_rgba(32,20,66,0.14)] dark:shadow-none flex items-center justify-center transition-all backdrop-blur-xs text-white">
            <Clock className="w-[18px] h-[18px]" strokeWidth={2.1} />
          </span>
          <span className="text-[12px] font-medium text-white/95 dark:text-slate-200 whitespace-nowrap drop-shadow-[0_1px_3px_rgba(32,20,66,0.22)]">{t('common.history')}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            setActiveTab('earn');
            setSubView({ type: 'none' });
          }}
          className="group flex flex-col items-center gap-1.5 cursor-pointer"
        >
          <span className="w-11 h-11 rounded-[15px] bg-white/22 group-hover:bg-white/32 dark:bg-white/[0.09] dark:group-hover:bg-white/[0.16] group-active:scale-95 border border-white/35 dark:border-white/[0.14] shadow-[0_2px_8px_rgba(32,20,66,0.14)] dark:shadow-none flex items-center justify-center transition-all backdrop-blur-xs text-white">
            <DollarSign className="w-[18px] h-[18px]" strokeWidth={2.2} />
          </span>
          <span className="text-[12px] font-medium text-white/95 dark:text-slate-200 whitespace-nowrap drop-shadow-[0_1px_3px_rgba(32,20,66,0.22)]">{t('common.earn')}</span>
        </button>
      </div>
    </section>
  );

  const activeReferralCode =
    tgSyncMeta.referralCode ||
    cloudMeta.referralCode ||
    (tgProfile.telegramId ? buildTelegramReferralCode(tgProfile.telegramId) : '') ||
    localReferralCode;
  const activeReferredByCode =
    tgSyncMeta.referredByCode || cloudMeta.referredByCode || localReferredByCode;
  const inTelegram = Boolean(tgProfile.isTelegram && tgProfile.telegramId);

  const renderPendingReferralBanner = () => {
    if (claimBanner) {
      return (
        <div className="rounded-[16px] bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/25 px-3.5 py-2.5 flex items-center justify-between gap-2 text-emerald-800 dark:text-emerald-200">
          <div className="flex items-center gap-2 text-[13px] font-medium">
            <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>{claimBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setClaimBanner('')}
            className="w-6 h-6 rounded-full hover:bg-emerald-100 dark:hover:bg-emerald-500/25 flex items-center justify-center shrink-0 cursor-pointer"
            aria-label="Dismiss"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      );
    }

    const hasJoinedReferralTx = wallet.transactions.some((tx) =>
      tx.id.startsWith('tx_ref_joined_')
    );
    if (
      pendingReferralCode &&
      !activeReferredByCode &&
      !hasJoinedReferralTx &&
      pendingReferralCode !== activeReferralCode
    ) {
      return (
        <div className="rounded-[18px] bg-white dark:bg-[#151B26] border border-[#2393F8]/25 dark:border-[#2393F8]/30 p-3.5 shadow-[0_1px_3px_rgba(16,24,40,0.04)] dark:shadow-none flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[13.5px] font-semibold text-[#111827] dark:text-slate-100 truncate">
              {t('home.inviteReadyTitle')}
            </div>
            <div className="text-[12px] text-[#6B7280] dark:text-slate-400 truncate">
              {t('home.claimInviteCode', { code: pendingReferralCode })}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleClaimManualCode(pendingReferralCode)}
            className="h-9 px-3.5 rounded-xl bg-[#2393F8] hover:bg-[#1B84E3] text-white text-xs font-semibold shrink-0 cursor-pointer transition-colors"
          >
            {t('home.claim10Usdt')}
          </button>
        </div>
      );
    }

    return null;
  };

  const sortedAssetOrder = [...ASSET_ORDER].sort((a, b) => {
    const balA = wallet.balances[a] || 0;
    const balB = wallet.balances[b] || 0;
    const fiatA = balA * (liveAssets[a]?.priceUsd || 0);
    const fiatB = balB * (liveAssets[b]?.priceUsd || 0);
    if (fiatB !== fiatA) return fiatB - fiatA;
    if (balB !== balA) return balB - balA;
    return ASSET_ORDER.indexOf(a) - ASSET_ORDER.indexOf(b);
  });
  const visibleAssets = hideZeroAssets
    ? sortedAssetOrder.filter((id) => (wallet.balances[id] || 0) > 0)
    : sortedAssetOrder;
  const displayedAssets = visibleAssets.length > 0 ? visibleAssets : sortedAssetOrder;

  const renderAssetsList = () => (
    <section className="space-y-2.5">
      <div className="px-1 flex items-center justify-between gap-2">
        <h2 className="text-[15px] font-semibold text-[#111827] dark:text-slate-100">{t('home.assets')}</h2>
        <button
          type="button"
          onClick={() => setHideZeroAssets((prev) => !prev)}
          className="text-[12.5px] font-medium text-[#2393F8] dark:text-[#60B4FF] hover:text-[#166FE5] transition-colors cursor-pointer whitespace-nowrap"
        >
          {hideZeroAssets ? t('common.showAll') : t('common.hideEmpty')}
        </button>
      </div>

      <div className="bg-white dark:bg-[#151B26] rounded-[20px] shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07] divide-y divide-black/[0.05] dark:divide-white/[0.06] overflow-hidden">
        {isSkeletonLoading
          ? ASSET_ORDER.map((id) => (
              <div key={id} className="px-4 py-3.5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full animate-shimmer" />
                  <div className="space-y-1.5">
                    <div className="w-24 h-3.5 rounded animate-shimmer" />
                    <div className="w-14 h-3 rounded animate-shimmer" />
                  </div>
                </div>
                <div className="space-y-1.5 flex flex-col items-end">
                  <div className="w-16 h-3.5 rounded animate-shimmer" />
                  <div className="w-10 h-3 rounded animate-shimmer" />
                </div>
              </div>
            ))
          : displayedAssets.map((id) => {
              const asset = liveAssets[id];
              const bal = wallet.balances[id] || 0;
              const fiatVal = bal * asset.priceUsd;
              const change24h = asset.changes['24H'] ?? 0;
              const isPositive = change24h >= 0;
              const isDesktopSelected =
                subView.type === 'asset' && subView.assetId === id;

              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleSelectAsset(id)}
                  className={`w-full px-4 py-3.5 flex items-center justify-between gap-2.5 hover:bg-[#F8FAFC] dark:hover:bg-white/[0.04] active:bg-[#F1F5F9] dark:active:bg-white/[0.07] transition-colors text-start cursor-pointer ${
                    isDesktopSelected ? 'lg:bg-[#F4F8FD] dark:lg:bg-white/[0.06]' : ''
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <AssetIcon assetId={id} size={42} />
                    <div className="min-w-0">
                      <div className="flex items-baseline gap-1.5 flex-wrap">
                        <span className="text-[15.5px] font-semibold text-[#111827] dark:text-slate-100 truncate">
                          {asset.name}
                        </span>
                        <span className="text-[12.5px] font-medium text-[#6B7280] dark:text-slate-400">
                          {asset.symbol}
                        </span>
                      </div>
                      <div className="flex items-center flex-wrap gap-x-1.5 gap-y-0.5 text-[12.5px] tabular-nums mt-0.5">
                        <span className="text-[#6B7280] dark:text-slate-400">
                          {formatAssetPrice(asset.priceUsd, currency)}
                        </span>
                        <span
                          className={`font-medium ${
                            isPositive
                              ? 'text-[#16A34A] dark:text-emerald-400'
                              : 'text-[#EF4444] dark:text-rose-400'
                          }`}
                        >
                          {isPositive ? '+' : ''}
                          {change24h.toFixed(2)}%
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="hidden sm:block">
                    <MiniSparkline
                      id={id}
                      points={asset.charts['24H']}
                      positive={isPositive}
                      width={48}
                      height={20}
                    />
                  </div>
                  <div className="sm:hidden">
                    <MiniSparkline
                      id={`${id}_sm`}
                      points={asset.charts['24H']}
                      positive={isPositive}
                      width={40}
                      height={18}
                    />
                  </div>

                  <div className="text-end shrink-0 min-w-[74px]">
                    <div className="text-[15.5px] font-semibold text-[#111827] dark:text-slate-100 tabular-nums">
                      {formatFiat(fiatVal, currency, hideBalances)}
                    </div>
                    <div className="text-[12.5px] font-medium text-[#6B7280] dark:text-slate-400 tabular-nums mt-0.5">
                      {formatCryptoAmount(bal, id, hideBalances)} {asset.symbol}
                    </div>
                  </div>
                </button>
              );
            })}
      </div>
    </section>
  );

  const recentTransactions = [...wallet.transactions]
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, 3);

  const renderRecentActivityPreview = () => {
    if (isSkeletonLoading || recentTransactions.length === 0) return null;

    return (
      <section className="space-y-2.5">
        <div className="px-1 flex items-center justify-between gap-2">
          <h2 className="text-[15px] font-semibold text-[#111827] dark:text-slate-100">
            {t('home.recentActivity')}
          </h2>
          <button
            type="button"
            onClick={() => {
              setActiveTab('activity');
              setSubView({ type: 'none' });
            }}
            className="text-[12.5px] font-medium text-[#2393F8] dark:text-[#60B4FF] hover:text-[#166FE5] transition-colors cursor-pointer whitespace-nowrap"
          >
            {t('common.seeAll')}
          </button>
        </div>

        <div className="bg-white dark:bg-[#151B26] rounded-[20px] shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07] divide-y divide-black/[0.05] dark:divide-white/[0.06] overflow-hidden">
          {recentTransactions.map((tx) => {
            const isCredit = tx.type !== 'send';
            const asset = liveAssets[tx.assetId];
            const d = new Date(tx.timestamp);
            const dateLabel = d.toLocaleDateString(appLocale, { month: 'short', day: 'numeric' });
            const timeLabel = d.toLocaleTimeString(appLocale, {
              hour: '2-digit',
              minute: '2-digit',
              hour12: false,
            });
            const statusLabel =
              tx.status === 'Pending'
                ? t('common.pending')
                : tx.status === 'Confirmed'
                  ? t('common.confirmed')
                  : tx.status;

            return (
              <button
                key={tx.id}
                type="button"
                onClick={() => {
                  setActiveTab('activity');
                  setSubView({ type: 'none' });
                }}
                className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#F8FAFC] dark:hover:bg-white/[0.04] transition-colors text-start cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                      tx.type === 'bonus' || tx.type === 'referral'
                        ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                        : tx.type === 'receive'
                        ? 'bg-[#EBF5FF] dark:bg-[#2393F8]/15 text-[#2393F8] dark:text-[#60B4FF]'
                        : 'bg-slate-100 dark:bg-white/[0.08] text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {tx.type === 'bonus' ? (
                      <Gift className="w-4 h-4" />
                    ) : tx.type === 'referral' ? (
                      <Users className="w-4 h-4" />
                    ) : tx.type === 'receive' ? (
                      <ArrowDown className="w-4 h-4" />
                    ) : (
                      <ArrowUp className="w-4 h-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-[14.5px] font-semibold text-[#111827] dark:text-slate-100 truncate">
                      {tx.title}
                    </div>
                    <div className="text-[12px] text-[#6B7280] dark:text-slate-400 tabular-nums">
                      {dateLabel} · {timeLabel} · {statusLabel}
                    </div>
                  </div>
                </div>
                <div
                  className={`text-[14px] font-semibold tabular-nums whitespace-nowrap ${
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
          })}
        </div>
      </section>
    );
  };

  const shortWalletAddress = connectedTonAddress
    ? `${connectedTonAddress.slice(0, 5)}…${connectedTonAddress.slice(-4)}`
    : t('common.connectTonWallet');

  const renderUserTopRow = () => (
    <div className="flex items-center justify-between gap-2 pb-0.5">
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={() => {
            setActiveTab('profile');
            setSubView({ type: 'none' });
          }}
          className="shrink-0 cursor-pointer rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2393F8]"
          aria-label="Open profile"
        >
          {tgProfile.photoUrl ? (
            <img
              src={tgProfile.photoUrl}
              alt={wallet.username}
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-full object-cover border border-black/[0.06] dark:border-white/[0.1]"
            />
          ) : (
            <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#34A4FC] to-[#1778E6] text-white font-semibold text-[16px] flex items-center justify-center uppercase shadow-xs">
              {(wallet.username || 'U').charAt(0)}
            </div>
          )}
        </button>

        <div className="min-w-0">
          <button
            type="button"
            onClick={() => {
              setActiveTab('profile');
              setSubView({ type: 'none' });
            }}
            className="block text-[16.5px] font-semibold text-[#111827] dark:text-slate-100 hover:text-[#2393F8] dark:hover:text-[#60B4FF] transition-colors truncate cursor-pointer leading-tight"
          >
            {wallet.username || t('home.telegramUser')}
          </button>
          <button
            type="button"
            onClick={() => void handleCopyHeaderAddress()}
            className={`inline-flex items-center gap-1 text-[12px] transition-colors cursor-pointer mt-0.5 ${
              connectedTonAddress
                ? 'font-mono text-[#6B7280] dark:text-slate-400 hover:text-[#111827] dark:hover:text-slate-200'
                : 'font-medium text-[#2393F8] dark:text-[#60B4FF] hover:text-[#1B84E3]'
            }`}
            aria-label={
              connectedTonAddress ? t('common.addressCopied') : t('common.connectTonWallet')
            }
          >
            <span dir={connectedTonAddress && !copiedHeaderAddress ? 'ltr' : undefined}>
              {connectedTonAddress && copiedHeaderAddress ? t('common.addressCopied') : shortWalletAddress}
            </span>
            {connectedTonAddress &&
              (copiedHeaderAddress ? (
                <Check className="w-3 h-3 text-[#16A34A] dark:text-emerald-400" />
              ) : (
                <Copy className="w-3 h-3" />
              ))}
          </button>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => handleOpenReceive('gram')}
          className="w-10 h-10 rounded-full bg-white dark:bg-[#151B26] hover:bg-slate-50 dark:hover:bg-[#1C2434] border border-black/[0.05] dark:border-white/[0.08] shadow-2xs flex items-center justify-center text-[#374151] dark:text-slate-200 transition-colors cursor-pointer"
          aria-label="Deposit QR code"
        >
          <QrCode className="w-[18px] h-[18px]" />
        </button>

        <button
          type="button"
          onClick={handleOpenNotifications}
          className="relative w-10 h-10 rounded-full bg-white dark:bg-[#151B26] hover:bg-slate-50 dark:hover:bg-[#1C2434] border border-black/[0.05] dark:border-white/[0.08] shadow-2xs flex items-center justify-center text-[#374151] dark:text-slate-200 transition-colors cursor-pointer"
          aria-label="Notifications"
        >
          <Bell className="w-[18px] h-[18px]" />
          {unreadNotifCount > 0 && (
            <span className="absolute top-2 end-2 w-2 h-2 rounded-full bg-[#2393F8] ring-2 ring-white dark:ring-[#151B26]" />
          )}
        </button>
      </div>
    </div>
  );

  const renderSubViewContent = (showBack: boolean) => {
    if (subView.type === 'asset') {
      return (
        <AssetDetailScreen
          assetId={subView.assetId}
          assetConfig={liveAssets[subView.assetId]}
          balance={wallet.balances[subView.assetId] || 0}
          currency={currency}
          hideBalances={hideBalances}
          transactions={wallet.transactions}
          showBackButton={showBack}
          onBack={() => setSubView({ type: 'none' })}
          onSend={(id) => handleOpenSend(id)}
          onReceive={(id) => handleOpenReceive(id)}
          onChartLoaded={handleChartLoaded}
        />
      );
    }
    if (subView.type === 'send') {
      return (
        <SendScreen
          initialAssetId={subView.assetId}
          assetsMap={liveAssets}
          balances={wallet.balances}
          currency={currency}
          gramDepositAddress={tgSyncMeta.gramDepositAddress}
          onGramBalanceChange={applyOnChainGramBalance}
          bnbDepositAddress={tgSyncMeta.bnbDepositAddress}
          onBnbBalanceChange={applyOnChainBnbBalance}
          transactionPinEnabled={wallet.settings.transactionPin}
          savedPin={wallet.settings.pinCode}
          showBackButton={showBack}
          onBack={() => setSubView({ type: 'none' })}
          onExecuteSend={handleExecuteSend}
        />
      );
    }
    if (subView.type === 'receive') {
      return (
        <ReceiveScreen
          initialAssetId={subView.assetId}
          gramDepositAddress={tgSyncMeta.gramDepositAddress}
          onGramBalanceChange={applyOnChainGramBalance}
          bnbDepositAddress={tgSyncMeta.bnbDepositAddress}
          onBnbBalanceChange={applyOnChainBnbBalance}
          showBackButton={showBack}
          onBack={() => setSubView({ type: 'none' })}
        />
      );
    }
    if (subView.type === 'notifications') {
      return (
        <NotificationsScreen
          notifications={wallet.notifications}
          showBackButton={showBack}
          onBack={() => setSubView({ type: 'none' })}
        />
      );
    }
    if (subView.type === 'admin') {
      return (
        <AdminScreen
          showBackButton={showBack}
          onBack={() => setSubView({ type: 'none' })}
          onReferralDataUpdated={async () => {
            if (telegramSyncFnRef.current) {
              await telegramSyncFnRef.current();
            }
            if (leaderboardRefreshFnRef.current) {
              await leaderboardRefreshFnRef.current();
            }
          }}
        />
      );
    }
    return null;
  };

  return (
    <I18nProvider language={wallet.settings.language}>
    <div className="min-h-[var(--tg-viewport-stable-height,100dvh)] bg-[#F3F4F6] dark:bg-[#0B0F17] text-[#111827] dark:text-slate-100 flex flex-col transition-colors duration-200">
      {/* Desktop Top Navigation Bar */}
      <header className="hidden lg:block sticky top-0 z-30 bg-[#F3F4F6]/90 dark:bg-[#0B0F17]/90 backdrop-blur-md">
        <div className="w-full max-w-5xl mx-auto px-4 pt-3 pb-2.5 flex items-center justify-center">
          <nav className="flex items-center gap-1 bg-black/[0.05] dark:bg-white/[0.08] p-1 rounded-full">
            {(
              [
                { id: 'wallet', label: t('nav.wallet') },
                { id: 'activity', label: t('nav.activity') },
                { id: 'earn', label: t('nav.earn') },
                { id: 'leaderboard', label: t('nav.leaderboard') },
                { id: 'profile', label: t('nav.profile') },
              ] as { id: MainTab; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  setSubView({ type: 'none' });
                }}
                className={`px-4 h-7 rounded-full text-[13px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  activeTab === tab.id && subView.type === 'none'
                    ? 'bg-white dark:bg-[#1B2332] text-[#111827] dark:text-slate-100 shadow-xs'
                    : 'text-[#6B7280] dark:text-slate-400 hover:text-[#111827] dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-4 pt-4 lg:pt-2">
        {/* Mobile & Tablet Single-Column View */}
        <div className="lg:hidden max-w-md mx-auto">
          {subView.type !== 'none' ? (
            renderSubViewContent(true)
          ) : activeTab === 'wallet' ? (
            <div className="space-y-4 pb-28">
              {renderUserTopRow()}
              {renderBalanceCard()}
              {renderPendingReferralBanner()}
              <UsdtWithdrawalCountdownBanner
                onClick={() => {
                  triggerHaptic('light');
                  handleOpenSend('usdt');
                }}
              />
              {renderAssetsList()}
              {renderRecentActivityPreview()}
            </div>
          ) : activeTab === 'activity' ? (
            <div className="space-y-4 pb-28">
              {renderUserTopRow()}
              {renderBalanceCard()}
              <ActivityList
                transactions={wallet.transactions}
                assetsMap={liveAssets}
                currency={currency}
                hideBalances={hideBalances}
              />
            </div>
          ) : activeTab === 'earn' ? (
            <EarnScreen
              invitedFriends={wallet.invitedFriends}
              referralCode={activeReferralCode}
              referredByCode={activeReferredByCode}
              pendingReferralCode={pendingReferralCode}
              isInsideTelegram={inTelegram}
              telegramId={tgProfile.telegramId}
              telegramHandle={tgProfile.handle}
              telegramBotUsername={tgBotConfig.botUsername}
              telegramAppShortName={tgBotConfig.appShortName}
              isTelegramSynced={tgSyncMeta.synced}
              channelUsername={tgBotConfig.channelUsername}
              channelUrl={tgBotConfig.channelUrl}
              channelVerificationEnabled={tgBotConfig.channelVerificationEnabled}
              channelTaskClaimed={isChannelTaskClaimed}
              tutorialVideoUrl={tgBotConfig.tutorialVideoUrl}
              leaderboard={weeklyLeaderboard}
              liveBtcPriceUsd={liveAssets.btc.priceUsd}
              showBackButton={true}
              onBack={() => setActiveTab('wallet')}
              onOpenLeaderboard={() => {
                triggerHaptic('light');
                setActiveTab('leaderboard');
                setSubView({ type: 'none' });
              }}
              onWithdrawUsdt={() => handleOpenSend('usdt')}
              onClaimManualCode={handleClaimManualCode}
              onVerifyChannelTask={handleVerifyChannelTask}
              onRefreshInvites={async () => {
                if (telegramSyncFnRef.current) {
                  await telegramSyncFnRef.current();
                }
                if (leaderboardRefreshFnRef.current) {
                  await leaderboardRefreshFnRef.current();
                }
              }}
            />
          ) : activeTab === 'leaderboard' ? (
            <LeaderboardScreen
              invitedFriends={wallet.invitedFriends}
              leaderboard={weeklyLeaderboard}
              liveBtcPriceUsd={liveAssets.btc.priceUsd}
              showBackButton={true}
              onBack={() => setActiveTab('wallet')}
              onOpenEarn={() => {
                triggerHaptic('light');
                setActiveTab('earn');
                setSubView({ type: 'none' });
              }}
              onRefreshLeaderboard={async () => {
                if (telegramSyncFnRef.current) {
                  await telegramSyncFnRef.current();
                }
                if (leaderboardRefreshFnRef.current) {
                  await leaderboardRefreshFnRef.current();
                }
              }}
            />
          ) : (
            <ProfileScreen
              username={wallet.username}
              handle={wallet.handle}
              photoUrl={tgProfile.photoUrl}
              isTelegramUser={inTelegram}
              isTelegramSynced={tgSyncMeta.synced}
              telegramBotUsername={tgBotConfig.botUsername}
              referralCode={activeReferralCode}
              settings={wallet.settings}
              onUpdateSettings={(partial) =>
                setWallet((prev) => ({
                  ...prev,
                  settings: { ...prev.settings, ...partial },
                }))
              }
              onUpdateProfile={handleUpdateProfile}
              onResetWallet={handleResetWallet}
            />
          )}
        </div>

        {/* Desktop Full-Width Leaderboard View */}
        {activeTab === 'leaderboard' && subView.type === 'none' ? (
          <div className="hidden lg:block max-w-4xl mx-auto pb-12 pt-2">
            <LeaderboardScreen
              invitedFriends={wallet.invitedFriends}
              leaderboard={weeklyLeaderboard}
              liveBtcPriceUsd={liveAssets.btc.priceUsd}
              showBackButton={false}
              onBack={() => setActiveTab('wallet')}
              onOpenEarn={() => {
                triggerHaptic('light');
                setActiveTab('earn');
                setSubView({ type: 'none' });
              }}
              onRefreshLeaderboard={async () => {
                if (telegramSyncFnRef.current) {
                  await telegramSyncFnRef.current();
                }
                if (leaderboardRefreshFnRef.current) {
                  await leaderboardRefreshFnRef.current();
                }
              }}
            />
          </div>
        ) : (
          /* Desktop 2-Column Adaptive Workspace */
          <div className="hidden lg:grid lg:grid-cols-[400px_1fr] lg:gap-6 lg:items-start pb-12">
            {/* Left Column: Primary Wallet Overview or Active Tab */}
            <div className="space-y-4">
              {renderUserTopRow()}
              {renderBalanceCard()}
              {renderPendingReferralBanner()}
              {activeTab === 'wallet' && (
                <>
                  <UsdtWithdrawalCountdownBanner
                    onClick={() => {
                      triggerHaptic('light');
                      handleOpenSend('usdt');
                    }}
                  />
                  {renderAssetsList()}
                  {renderRecentActivityPreview()}
                </>
              )}
              {activeTab === 'activity' && (
                <ActivityList
                  transactions={wallet.transactions}
                  assetsMap={liveAssets}
                  currency={currency}
                  hideBalances={hideBalances}
                />
              )}
              {activeTab === 'earn' && (
                <EarnScreen
                  invitedFriends={wallet.invitedFriends}
                  referralCode={activeReferralCode}
                  referredByCode={activeReferredByCode}
                  pendingReferralCode={pendingReferralCode}
                  isInsideTelegram={inTelegram}
                  telegramId={tgProfile.telegramId}
                  telegramHandle={tgProfile.handle}
                  telegramBotUsername={tgBotConfig.botUsername}
                  telegramAppShortName={tgBotConfig.appShortName}
                  isTelegramSynced={tgSyncMeta.synced}
                  channelUsername={tgBotConfig.channelUsername}
                  channelUrl={tgBotConfig.channelUrl}
                  channelVerificationEnabled={tgBotConfig.channelVerificationEnabled}
                  channelTaskClaimed={isChannelTaskClaimed}
                  tutorialVideoUrl={tgBotConfig.tutorialVideoUrl}
                  leaderboard={weeklyLeaderboard}
                  liveBtcPriceUsd={liveAssets.btc.priceUsd}
                  showBackButton={false}
                  onBack={() => setActiveTab('wallet')}
                  onOpenLeaderboard={() => {
                    triggerHaptic('light');
                    setActiveTab('leaderboard');
                    setSubView({ type: 'none' });
                  }}
                  onWithdrawUsdt={() => handleOpenSend('usdt')}
                  onClaimManualCode={handleClaimManualCode}
                  onVerifyChannelTask={handleVerifyChannelTask}
                  onRefreshInvites={async () => {
                    if (telegramSyncFnRef.current) {
                      await telegramSyncFnRef.current();
                    }
                    if (leaderboardRefreshFnRef.current) {
                      await leaderboardRefreshFnRef.current();
                    }
                  }}
                />
              )}
              {activeTab === 'profile' && (
                <ProfileScreen
                  username={wallet.username}
                  handle={wallet.handle}
                  photoUrl={tgProfile.photoUrl}
                  isTelegramUser={inTelegram}
                  isTelegramSynced={tgSyncMeta.synced}
                  telegramBotUsername={tgBotConfig.botUsername}
                  referralCode={activeReferralCode}
                  settings={wallet.settings}
                  onUpdateSettings={(partial) =>
                    setWallet((prev) => ({
                      ...prev,
                      settings: { ...prev.settings, ...partial },
                    }))
                  }
                  onUpdateProfile={handleUpdateProfile}
                  onResetWallet={handleResetWallet}
                />
              )}
            </div>

            {/* Right Column: Live Interactive Asset Detail / Send / Receive / Notifications */}
            <div className="min-w-0">
              {subView.type !== 'none' ? (
                renderSubViewContent(true)
              ) : (
                <AssetDetailScreen
                  assetId={desktopFocusAsset}
                  assetConfig={liveAssets[desktopFocusAsset]}
                  balance={wallet.balances[desktopFocusAsset] || 0}
                  currency={currency}
                  hideBalances={hideBalances}
                  transactions={wallet.transactions}
                  showBackButton={false}
                  onBack={() => setSubView({ type: 'none' })}
                  onSend={(id) => handleOpenSend(id)}
                  onReceive={(id) => handleOpenReceive(id)}
                  onChartLoaded={handleChartLoaded}
                />
              )}
            </div>
          </div>
        )}
      </main>

      {/* Floating Leaderboard Event Trophy (only visible on Wallet screen) */}
      {subView.type === 'none' && activeTab === 'wallet' && !showWelcomeSheet && (
        <FloatingLeaderboardButton
          poolUsd={weeklyLeaderboard?.poolUsd ?? 1000}
          onClick={() => {
            triggerHaptic('light');
            setActiveTab('leaderboard');
            setSubView({ type: 'none' });
          }}
        />
      )}

      {/* Mobile Fixed Bottom Navigation Bar (Only visible on mobile/tablet when not in a subview) */}
      {subView.type === 'none' && (
        <nav
          aria-label="Primary navigation"
          className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 dark:bg-[#111622]/95 backdrop-blur-md border-t border-black/[0.06] dark:border-white/[0.08] pb-safe"
        >
          <div className="max-w-md mx-auto grid grid-cols-5 h-[62px]">
            {[
              { id: 'wallet' as MainTab, label: t('nav.wallet'), Icon: WalletIcon },
              { id: 'activity' as MainTab, label: t('nav.activity'), Icon: Clock },
              { id: 'earn' as MainTab, label: t('nav.earn'), Icon: DollarSign },
              { id: 'leaderboard' as MainTab, label: t('nav.leaders'), Icon: Trophy },
              { id: 'profile' as MainTab, label: t('nav.profile'), Icon: User },
            ].map(({ id, label, Icon }) => {
              const isActive = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setActiveTab(id);
                    setSubView({ type: 'none' });
                  }}
                  className={`flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap px-0.5 ${
                    isActive
                      ? 'text-[#2393F8] dark:text-[#60B4FF]'
                      : 'text-[#9CA3AF] dark:text-slate-500 hover:text-[#6B7280] dark:hover:text-slate-300'
                  }`}
                >
                  <Icon className="w-[20px] h-[20px]" strokeWidth={isActive ? 2.3 : 1.9} />
                  <span className="text-[10.5px] font-medium tracking-tight">{label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      {/* Welcome Bonus Received Bottom Sheet (00:06 - 00:09) */}
      <WelcomeBonusSheet
        open={showWelcomeSheet}
        amount={wallet.welcomeBonusAmount}
        onInviteFriends={() => {
          handleDismissWelcomeSheet();
          setActiveTab('earn');
          setSubView({ type: 'none' });
        }}
        onDismiss={handleDismissWelcomeSheet}
      />
    </div>
    </I18nProvider>
  );
}
