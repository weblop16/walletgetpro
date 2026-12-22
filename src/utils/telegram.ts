import type {
  CurrencyCode,
  InvitedFriend,
  WalletSettings,
  WalletState,
  WalletTransaction,
} from '../types/wallet';

export interface TelegramUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  photo_url?: string;
  allows_write_to_pm?: boolean;
}

interface TelegramWebAppInstance {
  initData: string;
  initDataUnsafe?: {
    user?: TelegramUser;
    start_param?: string;
  };
  platform?: string;
  version?: string;
  isExpanded?: boolean;
  ready: () => void;
  expand: () => void;
  close: () => void;
  disableVerticalSwipes?: () => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  setBottomBarColor?: (color: string) => void;
  isVersionAtLeast?: (version: string) => boolean;
  openTelegramLink?: (url: string) => void;
  openLink?: (url: string, options?: { try_instant_view?: boolean }) => void;
  requestWriteAccess?: (callback?: (allowed: boolean) => void) => void;
  showScanQrPopup?: (
    params: { text?: string },
    callback?: (text: string) => boolean | void
  ) => void;
  closeScanQrPopup?: () => void;
  onEvent?: (eventType: string, callback: () => void) => void;
  offEvent?: (eventType: string, callback: () => void) => void;
  CloudStorage?: {
    setItem: (
      key: string,
      value: string,
      callback?: (error: string | null, success?: boolean) => void
    ) => void;
    getItem: (
      key: string,
      callback: (error: string | null, value?: string) => void
    ) => void;
    getItems?: (
      keys: string[],
      callback: (error: string | null, values?: Record<string, string>) => void
    ) => void;
  };
  BackButton?: {
    isVisible: boolean;
    show: () => void;
    hide: () => void;
    onClick: (cb: () => void) => void;
    offClick: (cb: () => void) => void;
  };
  HapticFeedback?: {
    impactOccurred: (style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft') => void;
    notificationOccurred: (type: 'error' | 'success' | 'warning') => void;
    selectionChanged: () => void;
  };
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebAppInstance;
    };
  }
}

export interface ResolvedTelegramProfile {
  telegramId: number | null;
  displayName: string;
  handle: string;
  photoUrl?: string;
  startParam?: string;
  isTelegram: boolean;
}

const REF_CODE_REGEX = /^ref_[a-zA-Z0-9_-]{4,36}$/;

const PENDING_INVITE_PROOF_KEY = 'gram_pending_invite_proof_v1';
const TG_SYNC_STATE_KEY_PREFIX = 'gram_tg_sync_state_v1_';
const REFERRAL_CLICK_LOCK_PREFIX = 'gram_ref_click_lock_v1_';
const TG_CLOUD_CORE_KEY_PREFIX = 'gw_core_v1_';
const TG_CLOUD_TXS_KEY_PREFIX = 'gw_txs_v1_';

export function getTelegramWebApp(): TelegramWebAppInstance | null {
  if (typeof window === 'undefined') return null;
  return window.Telegram?.WebApp ?? null;
}

export function getTelegramInitData(): string {
  const direct = getTelegramWebApp()?.initData || '';
  if (direct) return direct;

  if (typeof window !== 'undefined') {
    if (window.location.hash && window.location.hash.length > 1) {
      const hashParams = new URLSearchParams(window.location.hash.slice(1));
      const fromHash = hashParams.get('tgWebAppData') || '';
      if (fromHash) return fromHash;
    }
    const searchParams = new URLSearchParams(window.location.search);
    const fromSearch = searchParams.get('tgWebAppData') || '';
    if (fromSearch) return fromSearch;
  }

  return '';
}

export function isInsideTelegramClient(): boolean {
  return Boolean(getTelegramInitData());
}

export function canUseTelegramNativeQrScanner(): boolean {
  const tg = getTelegramWebApp();
  if (!tg || !isInsideTelegramClient()) return false;
  if (typeof tg.showScanQrPopup !== 'function') return false;
  if (typeof tg.isVersionAtLeast === 'function' && !tg.isVersionAtLeast('6.4')) {
    return false;
  }
  const platform = (tg.platform || '').toLowerCase();
  return platform === 'ios' || platform === 'android';
}

export function scanQrWithTelegram(
  promptText = 'Point your camera at a wallet QR code'
): Promise<string | null> {
  const tg = getTelegramWebApp();
  const showScanQrPopup = tg?.showScanQrPopup;
  if (!tg || !canUseTelegramNativeQrScanner() || typeof showScanQrPopup !== 'function') {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    let settled = false;
    const cleanup = () => {
      try {
        tg.offEvent?.('scanQrPopupClosed', handleClosed);
      } catch {
        // Ignore cleanup errors
      }
    };
    const finish = (value: string | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(value);
    };
    const handleClosed = () => {
      finish(null);
    };

    try {
      tg.onEvent?.('scanQrPopupClosed', handleClosed);
      showScanQrPopup.call(tg, { text: promptText }, (scannedText: string) => {
        const clean = (scannedText || '').trim();
        if (!clean) return false;
        try {
          tg.closeScanQrPopup?.();
        } catch {
          // Ignore close errors
        }
        finish(clean);
        return true;
      });
    } catch {
      finish(null);
    }
  });
}

export function buildTelegramReferralCode(telegramId: number | string): string {
  const clean = String(telegramId).replace(/[^0-9]/g, '');
  return clean ? `ref_tg_${clean}` : '';
}

export function applyTelegramThemeColors(isDark: boolean): void {
  const tg = getTelegramWebApp();
  if (!tg) return;
  try {
    tg.setHeaderColor?.(isDark ? '#0B0F17' : '#F3F4F6');
    tg.setBackgroundColor?.(isDark ? '#0B0F17' : '#F3F4F6');
    tg.setBottomBarColor?.(isDark ? '#111622' : '#FFFFFF');
  } catch {
    // Ignore unsupported methods on older Telegram clients
  }
}

export function initTelegramWebApp(): void {
  const tg = getTelegramWebApp();
  if (!tg) return;
  try {
    tg.ready();
    tg.expand();
    tg.disableVerticalSwipes?.();
    applyTelegramThemeColors(false);
  } catch {
    // Ignore unsupported methods on older Telegram clients
  }
}

function extractValidRefCode(raw?: string | null): string | undefined {
  const clean = (raw || '').trim();
  return REF_CODE_REGEX.test(clean) ? clean : undefined;
}

export function detectInviteProofToken(): string {
  if (typeof window === 'undefined') return '';
  const isValidToken = (val?: string | null) =>
    Boolean(val && /^[a-zA-Z0-9_-]{12,512}\.[a-zA-Z0-9_-]{20,128}$/.test(val.trim()));

  const searchParams = new URLSearchParams(window.location.search);
  const fromSearch = searchParams.get('invite_proof');
  if (isValidToken(fromSearch)) {
    const clean = fromSearch!.trim();
    try {
      localStorage.setItem(PENDING_INVITE_PROOF_KEY, clean);
    } catch {
      // Ignore storage errors
    }
    return clean;
  }

  if (window.location.hash && window.location.hash.length > 1) {
    const hashParams = new URLSearchParams(window.location.hash.slice(1));
    const fromHash = hashParams.get('invite_proof');
    if (isValidToken(fromHash)) {
      const clean = fromHash!.trim();
      try {
        localStorage.setItem(PENDING_INVITE_PROOF_KEY, clean);
      } catch {
        // Ignore storage errors
      }
      return clean;
    }
  }

  try {
    const stored = localStorage.getItem(PENDING_INVITE_PROOF_KEY) || '';
    return isValidToken(stored) ? stored : '';
  } catch {
    return '';
  }
}

export function clearPendingInviteProof(): void {
  try {
    localStorage.removeItem(PENDING_INVITE_PROOF_KEY);
  } catch {
    // Ignore
  }
}

export function detectReferralStartParam(): string | undefined {
  const tg = getTelegramWebApp();

  const unsafeParam = extractValidRefCode(tg?.initDataUnsafe?.start_param);
  if (unsafeParam) return unsafeParam;

  if (tg?.initData) {
    try {
      const initParams = new URLSearchParams(tg.initData);
      const fromInitData = extractValidRefCode(initParams.get('start_param'));
      if (fromInitData) return fromInitData;
    } catch {
      // Ignore malformed initData
    }
  }

  if (typeof window !== 'undefined') {
    const searchParams = new URLSearchParams(window.location.search);
    const fromQuery = extractValidRefCode(
      searchParams.get('tgWebAppStartParam') ||
        searchParams.get('startapp') ||
        searchParams.get('start') ||
        searchParams.get('ref')
    );
    if (fromQuery) return fromQuery;

    if (window.location.hash && window.location.hash.length > 1) {
      const hashParams = new URLSearchParams(window.location.hash.slice(1));
      const directHash = extractValidRefCode(
        hashParams.get('tgWebAppStartParam') || hashParams.get('startapp')
      );
      if (directHash) return directHash;

      const tgWebAppData = hashParams.get('tgWebAppData');
      if (tgWebAppData) {
        try {
          const dataParams = new URLSearchParams(tgWebAppData);
          const fromHashData = extractValidRefCode(dataParams.get('start_param'));
          if (fromHashData) return fromHashData;
        } catch {
          // Ignore malformed hash data
        }
      }
    }
  }

  return undefined;
}

function parseUserFromInitDataString(raw?: string | null): TelegramUser | null {
  if (!raw) return null;
  try {
    const params = new URLSearchParams(raw);
    const userJson = params.get('user');
    if (!userJson) return null;
    const parsed = JSON.parse(userJson) as Partial<TelegramUser>;
    if (parsed && (typeof parsed.id === 'number' || typeof parsed.first_name === 'string' || typeof parsed.username === 'string')) {
      return {
        id: typeof parsed.id === 'number' ? parsed.id : 0,
        first_name: typeof parsed.first_name === 'string' ? parsed.first_name : '',
        last_name: typeof parsed.last_name === 'string' ? parsed.last_name : undefined,
        username: typeof parsed.username === 'string' ? parsed.username : undefined,
        language_code: typeof parsed.language_code === 'string' ? parsed.language_code : undefined,
        photo_url: typeof parsed.photo_url === 'string' ? parsed.photo_url : undefined,
      };
    }
  } catch {
    // Ignore malformed initData payload
  }
  return null;
}

function detectTelegramUser(): TelegramUser | null {
  const tg = getTelegramWebApp();
  if (tg?.initDataUnsafe?.user) {
    return tg.initDataUnsafe.user;
  }

  const fromInitData = parseUserFromInitDataString(tg?.initData);
  if (fromInitData) return fromInitData;

  if (typeof window !== 'undefined') {
    if (window.location.hash && window.location.hash.length > 1) {
      const hashParams = new URLSearchParams(window.location.hash.slice(1));
      const fromHash = parseUserFromInitDataString(hashParams.get('tgWebAppData'));
      if (fromHash) return fromHash;
    }

    const searchParams = new URLSearchParams(window.location.search);
    const fromSearch = parseUserFromInitDataString(searchParams.get('tgWebAppData'));
    if (fromSearch) return fromSearch;
  }

  return null;
}

export function getTelegramProfile(): ResolvedTelegramProfile {
  const tg = getTelegramWebApp();
  const user = detectTelegramUser();
  const startParam = detectReferralStartParam();

  if (!user) {
    return {
      telegramId: null,
      displayName: '',
      handle: '',
      isTelegram: Boolean(tg && tg.initData),
      startParam,
    };
  }

  const firstName = (user.first_name || '').trim();
  const cleanUsername = (user.username || '').replace(/^@/, '').trim();
  const displayName = firstName || cleanUsername || (user.id ? `User ${user.id}` : 'Telegram User');
  const cleanHandle = cleanUsername
    ? `@${cleanUsername}`
    : user.id
      ? `@id${user.id}`
      : '@user';

  return {
    telegramId: user.id || null,
    displayName,
    handle: cleanHandle,
    photoUrl: user.photo_url,
    startParam,
    isTelegram: Boolean((tg && tg.initData) || user.id || firstName || cleanUsername),
  };
}

export function getTelegramStorageKey(baseKey: string): string {
  const profile = getTelegramProfile();
  return profile.telegramId ? `${baseKey}_tg_${profile.telegramId}` : baseKey;
}

export type TelegramInviteLinkMode = 'miniapp' | 'bot_start';

export function getDefaultTelegramBotUsername(): string {
  const rawBot =
    (import.meta.env.VITE_TELEGRAM_BOT_USERNAME as string | undefined) || 'walletwebapp_bot';
  return rawBot.replace(/^@/, '').trim() || 'walletwebapp_bot';
}

export function getDefaultTelegramAppShortName(): string {
  return ((import.meta.env.VITE_TELEGRAM_APP_SHORT_NAME as string | undefined) ?? '').trim();
}

export function getInviteLink(
  referralCode: string,
  options?: {
    botUsername?: string;
    appShortName?: string;
    mode?: TelegramInviteLinkMode;
  }
): string {
  const botUsername =
    (options?.botUsername || getDefaultTelegramBotUsername()).replace(/^@/, '').trim() ||
    'walletwebapp_bot';
  const mode: TelegramInviteLinkMode = options?.mode ?? 'miniapp';
  if (mode === 'bot_start') {
    return `https://t.me/${botUsername}?start=${encodeURIComponent(referralCode)}`;
  }
  const shortName =
    options?.appShortName !== undefined
      ? options.appShortName.trim()
      : getDefaultTelegramAppShortName();
  if (shortName) {
    return `https://t.me/${botUsername}/${encodeURIComponent(shortName)}?startapp=${encodeURIComponent(
      referralCode
    )}`;
  }
  return `https://t.me/${botUsername}?startapp=${encodeURIComponent(referralCode)}`;
}

export function doesTelegramUserAllowWriteToPm(): boolean {
  const tg = getTelegramWebApp();
  return Boolean(tg?.initDataUnsafe?.user?.allows_write_to_pm);
}

export function requestTelegramWriteAccess(): Promise<boolean> {
  const tg = getTelegramWebApp();
  if (!tg?.requestWriteAccess) {
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (allowed: boolean) => {
      if (settled) return;
      settled = true;
      resolve(allowed);
    };
    const timer = window.setTimeout(() => finish(false), 15_000);
    try {
      tg.requestWriteAccess?.((allowed) => {
        window.clearTimeout(timer);
        finish(Boolean(allowed));
      });
    } catch {
      window.clearTimeout(timer);
      finish(false);
    }
  });
}

function getSyncStateStorageKey(telegramId?: number | string | null): string {
  const cleanId = telegramId ? String(telegramId).replace(/[^0-9]/g, '') : '';
  return `${TG_SYNC_STATE_KEY_PREFIX}${cleanId || 'anon'}`;
}

export async function loadTelegramSyncStateToken(
  telegramId?: number | string | null
): Promise<string> {
  const key = getSyncStateStorageKey(telegramId);
  let localVal = '';
  try {
    localVal = localStorage.getItem(key) || '';
  } catch {
    // Ignore storage read errors
  }
  if (localVal) return localVal;

  const tg = getTelegramWebApp();
  if (!tg?.CloudStorage?.getItem) return '';

  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: string) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    const timer = window.setTimeout(() => finish(''), 2500);
    try {
      tg.CloudStorage?.getItem(key, (err, value) => {
        window.clearTimeout(timer);
        if (!err && typeof value === 'string' && value.trim()) {
          const clean = value.trim();
          try {
            localStorage.setItem(key, clean);
          } catch {
            // Ignore
          }
          finish(clean);
          return;
        }
        finish('');
      });
    } catch {
      window.clearTimeout(timer);
      finish('');
    }
  });
}

export function saveTelegramSyncStateToken(
  telegramId: number | string | null | undefined,
  token: string | undefined
): void {
  if (!token || typeof token !== 'string') return;
  const clean = token.trim();
  if (!clean) return;
  const key = getSyncStateStorageKey(telegramId);
  try {
    localStorage.setItem(key, clean);
  } catch {
    // Ignore
  }
  const tg = getTelegramWebApp();
  try {
    tg?.CloudStorage?.setItem(key, clean);
  } catch {
    // Ignore
  }
}

export function getLockedReferralClick(telegramId?: number | string | null): string {
  const cleanId = telegramId ? String(telegramId).replace(/[^0-9]/g, '') : '';
  const key = `${REFERRAL_CLICK_LOCK_PREFIX}${cleanId || 'local'}`;
  try {
    const val = localStorage.getItem(key) || '';
    return REF_CODE_REGEX.test(val) ? val : '';
  } catch {
    return '';
  }
}

export async function loadLockedReferralClick(
  telegramId?: number | string | null
): Promise<string> {
  const localVal = getLockedReferralClick(telegramId);
  if (localVal) return localVal;

  const cleanId = telegramId ? String(telegramId).replace(/[^0-9]/g, '') : '';
  const tg = getTelegramWebApp();
  if (!cleanId || !tg?.CloudStorage?.getItem) return '';

  const key = `${REFERRAL_CLICK_LOCK_PREFIX}${cleanId}`;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: string) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    const timer = window.setTimeout(() => finish(''), 2000);
    try {
      tg.CloudStorage?.getItem(key, (err, value) => {
        window.clearTimeout(timer);
        if (!err && typeof value === 'string' && REF_CODE_REGEX.test(value.trim())) {
          const clean = value.trim();
          try {
            localStorage.setItem(key, clean);
          } catch {
            // Ignore
          }
          finish(clean);
          return;
        }
        finish('');
      });
    } catch {
      window.clearTimeout(timer);
      finish('');
    }
  });
}

export function lockFirstReferralClick(
  telegramId: number | string | null | undefined,
  code: string | undefined
): string {
  const existing = getLockedReferralClick(telegramId);
  if (existing) return existing;
  if (!code || !REF_CODE_REGEX.test(code.trim())) return '';
  const cleanCode = code.trim();
  const cleanId = telegramId ? String(telegramId).replace(/[^0-9]/g, '') : '';
  const key = `${REFERRAL_CLICK_LOCK_PREFIX}${cleanId || 'local'}`;
  try {
    localStorage.setItem(key, cleanCode);
  } catch {
    // Ignore
  }
  const tg = getTelegramWebApp();
  if (cleanId && tg?.CloudStorage) {
    try {
      // Only write to CloudStorage if no lock exists yet on another device
      tg.CloudStorage.getItem(key, (err, cloudExisting) => {
        if (!err && cloudExisting && REF_CODE_REGEX.test(cloudExisting.trim())) {
          try {
            localStorage.setItem(key, cloudExisting.trim());
          } catch {
            // Ignore
          }
          return;
        }
        try {
          tg.CloudStorage?.setItem(key, cleanCode);
        } catch {
          // Ignore
        }
      });
    } catch {
      // Ignore
    }
  }
  return cleanCode;
}

export function saveAuthoritativeReferralLock(
  telegramId: number | string | null | undefined,
  code: string | undefined
): void {
  if (!code || !REF_CODE_REGEX.test(code.trim())) return;
  const cleanCode = code.trim();
  const cleanId = telegramId ? String(telegramId).replace(/[^0-9]/g, '') : '';
  const key = `${REFERRAL_CLICK_LOCK_PREFIX}${cleanId || 'local'}`;
  try {
    localStorage.setItem(key, cleanCode);
  } catch {
    // Ignore
  }
  const tg = getTelegramWebApp();
  if (cleanId && tg?.CloudStorage?.setItem) {
    try {
      tg.CloudStorage.setItem(key, cleanCode);
    } catch {
      // Ignore
    }
  }
}

export interface TelegramCloudWalletResult {
  wallet: WalletState;
  referredByCode?: string;
  referredByName?: string;
  channelTaskClaimed?: boolean;
  sentUsdt: number;
  sentBtc: number;
  updatedAt: number;
}

type CompactCloudCoreV1 = {
  v: 1;
  hw: 1 | 0;
  bc: 1 | 0;
  wb: number;
  ub: number;
  su: number;
  bb?: number;
  sb?: number;
  rb?: string;
  rbn?: string;
  ct?: 1 | 0;
  wd?: 1 | 0;
  u: [string, string];
  s: {
    c: CurrencyCode;
    h: 1 | 0;
    l: string;
    t: 'd' | 'l';
    f: 1 | 0;
    tp: 1 | 0;
    p: string;
    pn: 1 | 0;
  };
  fr: Array<[string, string, string, number, number]>;
  t: number;
};

type CompactCloudTxTuple = [
  string, // id
  WalletTransaction['type'],
  string, // title
  WalletTransaction['assetId'],
  number, // amount
  number, // timestamp
  string, // address
  number, // fee
  ('P' | 'C')?, // optional status ('P' = Pending, default Confirmed)
];

export function computeSentUsdt(transactions: WalletTransaction[]): number {
  return +transactions
    .filter((tx) => tx.type === 'send' && tx.assetId === 'usdt')
    .reduce((sum, tx) => sum + tx.amount + (tx.fee || 0), 0)
    .toFixed(2);
}

export function computeSentBtc(transactions: WalletTransaction[]): number {
  return +transactions
    .filter((tx) => tx.type === 'send' && tx.assetId === 'btc')
    .reduce((sum, tx) => sum + tx.amount + (tx.fee || 0), 0)
    .toFixed(8);
}

function getCloudStorageKeys(telegramId: number | string): { coreKey: string; txsKey: string } {
  const cleanId = String(telegramId).replace(/[^0-9]/g, '');
  return {
    coreKey: `${TG_CLOUD_CORE_KEY_PREFIX}${cleanId}`,
    txsKey: `${TG_CLOUD_TXS_KEY_PREFIX}${cleanId}`,
  };
}

function readCloudStorageValues(keys: string[]): Promise<Record<string, string>> {
  const tg = getTelegramWebApp();
  if (!tg?.CloudStorage || keys.length === 0) return Promise.resolve({});

  if (typeof tg.CloudStorage.getItems === 'function') {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (vals: Record<string, string>) => {
        if (settled) return;
        settled = true;
        resolve(vals);
      };
      const timer = window.setTimeout(() => finish({}), 2500);
      try {
        tg.CloudStorage?.getItems?.(keys, (err, values) => {
          window.clearTimeout(timer);
          if (!err && values && typeof values === 'object') {
            finish(values);
          } else {
            finish({});
          }
        });
      } catch {
        window.clearTimeout(timer);
        finish({});
      }
    });
  }

  return Promise.all(
    keys.map(
      (k) =>
        new Promise<[string, string]>((resolve) => {
          let settled = false;
          const finish = (val: string) => {
            if (settled) return;
            settled = true;
            resolve([k, val]);
          };
          const timer = window.setTimeout(() => finish(''), 2500);
          try {
            tg.CloudStorage?.getItem(k, (err, value) => {
              window.clearTimeout(timer);
              finish(!err && typeof value === 'string' ? value : '');
            });
          } catch {
            window.clearTimeout(timer);
            finish('');
          }
        })
    )
  ).then((entries) => Object.fromEntries(entries.filter(([, v]) => Boolean(v))));
}

export function saveTelegramCloudWallet(
  telegramId: number | string | null | undefined,
  wallet: WalletState,
  meta?: {
    referredByCode?: string;
    referredByName?: string;
    channelTaskClaimed?: boolean;
  }
): void {
  const cleanId = telegramId ? String(telegramId).replace(/[^0-9]/g, '') : '';
  const tg = getTelegramWebApp();
  if (!cleanId || !tg?.CloudStorage?.setItem) return;
  if (!wallet.hasWallet && !wallet.bonusClaimed) return;

  const { coreKey, txsKey } = getCloudStorageKeys(cleanId);
  const joinedRefTx = wallet.transactions.find((tx) => tx.id.startsWith('tx_ref_joined_'));
  const referredByCode =
    meta?.referredByCode ||
    joinedRefTx?.address ||
    (joinedRefTx ? joinedRefTx.id.replace(/^tx_ref_joined_/, '') : '') ||
    '';
  const referredByName = meta?.referredByName || '';
  const channelTaskClaimed = Boolean(
    meta?.channelTaskClaimed || wallet.transactions.some((tx) => tx.id === 'tx_channel_task_join')
  );

  let friends = wallet.invitedFriends
    .filter((f) => f && f.id && !f.id.startsWith('sim_'))
    .slice(0, 50);

  const buildCoreJson = (frList: InvitedFriend[]): string => {
    const core: CompactCloudCoreV1 = {
      v: 1,
      hw: wallet.hasWallet || wallet.bonusClaimed ? 1 : 0,
      bc: wallet.bonusClaimed ? 1 : 0,
      wb: +(wallet.welcomeBonusAmount || 0).toFixed(2),
      ub: +Math.max(0, wallet.balances.usdt || 0).toFixed(2),
      su: computeSentUsdt(wallet.transactions),
      bb: wallet.balances.btc > 0 ? +wallet.balances.btc.toFixed(8) : undefined,
      sb: computeSentBtc(wallet.transactions) > 0 ? computeSentBtc(wallet.transactions) : undefined,
      rb: referredByCode || undefined,
      rbn: referredByName ? referredByName.slice(0, 48) : undefined,
      ct: channelTaskClaimed ? 1 : 0,
      wd: wallet.welcomeSheetDismissed ? 1 : 0,
      u: [(wallet.username || '').slice(0, 64), (wallet.handle || '').slice(0, 64)],
      s: {
        c: wallet.settings.currency,
        h: wallet.settings.hideBalances ? 1 : 0,
        l: (wallet.settings.language || 'English').slice(0, 24),
        t: wallet.settings.theme === 'dark' ? 'd' : 'l',
        f: wallet.settings.faceId ? 1 : 0,
        tp: wallet.settings.transactionPin ? 1 : 0,
        p: (wallet.settings.pinCode || '1234').slice(0, 8),
        pn: wallet.settings.pushNotifications ? 1 : 0,
      },
      fr: frList.map((f) => [
        f.id.slice(0, 40),
        (f.name || 'Friend').slice(0, 40),
        (f.username || '').slice(0, 40),
        f.joinedAt,
        typeof f.rewardUsdt === 'number' ? f.rewardUsdt : 10,
      ]),
      t: Date.now(),
    };
    return JSON.stringify(core);
  };

  let coreJson = buildCoreJson(friends);
  while (coreJson.length > 3800 && friends.length > 0) {
    friends = friends.slice(0, friends.length - 1);
    coreJson = buildCoreJson(friends);
  }

  // Prioritize preserving send transactions and weekly BTC payouts under 3800 chars
  const priorityTxs = wallet.transactions.filter(
    (tx) => tx.type === 'send' || tx.id.startsWith('tx_weekly_btc_')
  );
  const otherTxs = wallet.transactions.filter(
    (tx) => tx.type !== 'send' && !tx.id.startsWith('tx_weekly_btc_')
  );
  let compactedTxs = [...priorityTxs.slice(0, 22), ...otherTxs.slice(0, 15)].map(
    (tx): CompactCloudTxTuple => {
      const base: CompactCloudTxTuple = [
        tx.id.slice(0, 48),
        tx.type,
        (tx.title || '').slice(0, 48),
        tx.assetId,
        +tx.amount.toFixed(8),
        tx.timestamp,
        (tx.address || '').slice(0, 64),
        typeof tx.fee === 'number' ? +tx.fee.toFixed(8) : 0,
      ];
      if (tx.status === 'Pending') {
        base.push('P');
      }
      return base;
    }
  );

  let txsJson = JSON.stringify(compactedTxs);
  while (txsJson.length > 3800 && compactedTxs.length > 0) {
    compactedTxs = compactedTxs.slice(0, compactedTxs.length - 1);
    txsJson = JSON.stringify(compactedTxs);
  }

  try {
    tg.CloudStorage.setItem(coreKey, coreJson);
    tg.CloudStorage.setItem(txsKey, txsJson);
  } catch {
    // Ignore CloudStorage write errors
  }
}

export async function loadTelegramCloudWallet(
  telegramId?: number | string | null
): Promise<TelegramCloudWalletResult | null> {
  const cleanId = telegramId ? String(telegramId).replace(/[^0-9]/g, '') : '';
  if (!cleanId) return null;

  const { coreKey, txsKey } = getCloudStorageKeys(cleanId);
  const values = await readCloudStorageValues([coreKey, txsKey]);
  const rawCore = values[coreKey];
  if (!rawCore) return null;

  try {
    const core = JSON.parse(rawCore) as Partial<CompactCloudCoreV1>;
    if (!core || core.v !== 1 || (!core.hw && !core.bc && !(core.wb && core.wb > 0))) {
      return null;
    }

    const validCurrencies: CurrencyCode[] = [
      'USD',
      'EUR',
      'GBP',
      'NGN',
      'RUB',
      'IDR',
      'INR',
      'PKR',
      'CAD',
      'PHP',
      'ZAR',
    ];
    const currency: CurrencyCode =
      core.s?.c && validCurrencies.includes(core.s.c) ? core.s.c : 'USD';

    const settings: WalletSettings = {
      currency,
      hideBalances: Boolean(core.s?.h),
      language: core.s?.l || 'English',
      theme: core.s?.t === 'd' ? 'dark' : 'light',
      faceId: Boolean(core.s?.f),
      transactionPin: Boolean(core.s?.tp),
      pinCode: core.s?.p || '1234',
      pushNotifications: core.s?.pn !== 0,
    };

    const invitedFriends: InvitedFriend[] = Array.isArray(core.fr)
      ? core.fr
          .filter((item) => Array.isArray(item) && item.length >= 4 && typeof item[0] === 'string')
          .map((item) => ({
            id: item[0],
            name: item[1] || 'Friend',
            username: item[2] || '',
            joinedAt: typeof item[3] === 'number' ? item[3] : Date.now(),
            rewardUsdt: typeof item[4] === 'number' ? item[4] : 10,
          }))
      : [];

    let transactions: WalletTransaction[] = [];
    if (values[txsKey]) {
      try {
        const rawTxs = JSON.parse(values[txsKey]) as CompactCloudTxTuple[];
        if (Array.isArray(rawTxs)) {
          transactions = rawTxs
            .filter((t) => Array.isArray(t) && t.length >= 6)
            .map((t) => ({
              id: t[0],
              type: t[1],
              title: t[2],
              assetId: t[3],
              amount: t[4],
              fiatUsd: t[4],
              timestamp: t[5],
              address: t[6] || undefined,
              fee: typeof t[7] === 'number' && t[7] > 0 ? t[7] : undefined,
              txHash: t[0],
              status: t[8] === 'P' ? 'Pending' : 'Confirmed',
            }));
        }
      } catch {
        // Ignore malformed tx list
      }
    }

    const welcomeBonusAmount =
      typeof core.wb === 'number' && Number.isFinite(core.wb) && core.wb > 0
        ? +core.wb.toFixed(2)
        : 0;
    const savedTime = typeof core.t === 'number' ? core.t : Date.now();

    if (welcomeBonusAmount > 0 && !transactions.some((tx) => tx.type === 'bonus' && tx.id.startsWith('tx_welcome_'))) {
      transactions.push({
        id: `tx_welcome_${savedTime}`,
        type: 'bonus',
        title: 'Welcome bonus',
        assetId: 'usdt',
        amount: welcomeBonusAmount,
        fiatUsd: welcomeBonusAmount,
        timestamp: savedTime,
        txHash: '0x9f2a8c10e7d4b3a6541f92c8a3d5f01b4e8d29c7',
        status: 'Confirmed',
      });
    }

    const tgProfile = getTelegramProfile();
    const resolvedName = tgProfile.displayName || core.u?.[0] || 'Telegram User';
    const resolvedHandle = tgProfile.handle || core.u?.[1] || '@user';

    const wallet: WalletState = {
      hasWallet: true,
      bonusClaimed: true,
      username: resolvedName,
      handle: resolvedHandle,
      welcomeBonusAmount,
      balances: {
        usdt:
          typeof core.ub === 'number' && Number.isFinite(core.ub)
            ? Math.max(0, +core.ub.toFixed(2))
            : welcomeBonusAmount,
        gram: 0,
        btc:
          typeof core.bb === 'number' && Number.isFinite(core.bb)
            ? Math.max(0, +core.bb.toFixed(8))
            : 0,
        eth: 0,
        bnb: 0,
      },
      transactions: transactions.sort((a, b) => b.timestamp - a.timestamp),
      notifications:
        welcomeBonusAmount > 0
          ? [
              {
                id: `notif_welcome_${savedTime}`,
                type: 'bonus',
                title: 'Welcome bonus credited',
                amountText: `+${welcomeBonusAmount.toFixed(2)} USDT`,
                timestamp: savedTime,
                read: true,
                assetId: 'usdt',
              },
            ]
          : [],
      invitedFriends,
      welcomeSheetDismissed: core.wd !== 0,
      settings,
    };

    return {
      wallet,
      referredByCode: core.rb || undefined,
      referredByName: core.rbn || undefined,
      channelTaskClaimed: Boolean(core.ct),
      sentUsdt:
        typeof core.su === 'number' && Number.isFinite(core.su)
          ? Math.max(0, +core.su.toFixed(2))
          : computeSentUsdt(transactions),
      sentBtc:
        typeof core.sb === 'number' && Number.isFinite(core.sb)
          ? Math.max(0, +core.sb.toFixed(8))
          : computeSentBtc(transactions),
      updatedAt: savedTime,
    };
  } catch {
    return null;
  }
}

export function getWebInviteLink(referralCode: string): string {
  if (typeof window === 'undefined') return getInviteLink(referralCode);
  return `${window.location.origin}/?startapp=${encodeURIComponent(referralCode)}`;
}

export function buildTelegramShareUrl(url: string, text: string): string {
  return `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
}

export function openInExternalBrowser(targetUrl?: string): boolean {
  const url = targetUrl || (typeof window !== 'undefined' ? window.location.href : '');
  if (!url) return false;
  const tg = getTelegramWebApp();
  if (tg?.openLink) {
    try {
      tg.openLink(url);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function triggerHaptic(
  type: 'light' | 'medium' | 'success' | 'warning' | 'error' = 'light'
): void {
  const tg = getTelegramWebApp();
  if (!tg?.HapticFeedback) return;
  try {
    if (type === 'light' || type === 'medium') {
      tg.HapticFeedback.impactOccurred(type);
    } else {
      tg.HapticFeedback.notificationOccurred(type);
    }
  } catch {
    // Ignore on unsupported clients
  }
}

function execCommandCopy(text: string): boolean {
  if (typeof document === 'undefined' || !document.body) return false;
  const activeEl = document.activeElement as HTMLElement | null;
  const scrollX = typeof window !== 'undefined' ? window.scrollX : 0;
  const scrollY = typeof window !== 'undefined' ? window.scrollY : 0;

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.inputMode = 'none';
  textarea.setAttribute('aria-hidden', 'true');
  textarea.style.position = 'fixed';
  textarea.style.top = '0';
  textarea.style.left = '0';
  textarea.style.width = '2em';
  textarea.style.height = '2em';
  textarea.style.padding = '0';
  textarea.style.border = 'none';
  textarea.style.outline = 'none';
  textarea.style.boxShadow = 'none';
  textarea.style.background = 'transparent';
  textarea.style.opacity = '0';
  textarea.style.fontSize = '16px';
  textarea.style.pointerEvents = 'none';

  document.body.appendChild(textarea);

  let succeeded = false;
  try {
    const isIos =
      typeof navigator !== 'undefined' &&
      (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

    if (isIos) {
      textarea.contentEditable = 'true';
      textarea.readOnly = false;
      textarea.focus({ preventScroll: true });
      const range = document.createRange();
      range.selectNodeContents(textarea);
      const selection = window.getSelection();
      if (selection) {
        selection.removeAllRanges();
        selection.addRange(range);
      }
      textarea.setSelectionRange(0, text.length);
    } else {
      textarea.setAttribute('readonly', '');
      textarea.focus({ preventScroll: true });
      textarea.select();
      textarea.setSelectionRange(0, text.length);
    }

    succeeded = document.execCommand('copy');
  } catch {
    succeeded = false;
  } finally {
    try {
      window.getSelection()?.removeAllRanges();
    } catch {
      // Ignore selection cleanup error
    }
    if (textarea.parentNode) {
      textarea.parentNode.removeChild(textarea);
    }
    if (activeEl && typeof activeEl.focus === 'function') {
      try {
        activeEl.focus({ preventScroll: true });
      } catch {
        // Ignore focus restore error
      }
    }
    if (typeof window !== 'undefined') {
      window.scrollTo(scrollX, scrollY);
    }
  }

  return succeeded;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;

  const copiedSynchronously = execCommandCopy(text);

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return copiedSynchronously;
    }
  }

  return copiedSynchronously;
}

export async function shareViaTelegramOrBrowser(
  url: string,
  text: string
): Promise<'telegram' | 'native' | 'copied'> {
  const tg = getTelegramWebApp();
  if (tg?.openTelegramLink && tg.initData) {
    tg.openTelegramLink(buildTelegramShareUrl(url, text));
    return 'telegram';
  }

  if (typeof navigator !== 'undefined' && navigator.share) {
    try {
      await navigator.share({ title: 'Gram Wallet', text, url });
      return 'native';
    } catch {
      // Fallback to clipboard copy
    }
  }

  await copyTextToClipboard(url || text);
  return 'copied';
}
