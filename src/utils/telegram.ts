export interface TelegramUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  photo_url?: string;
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
  openTelegramLink?: (url: string) => void;
  openLink?: (url: string, options?: { try_instant_view?: boolean }) => void;
  requestWriteAccess?: (callback?: (allowed: boolean) => void) => void;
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

export function buildTelegramReferralCode(telegramId: number | string): string {
  const clean = String(telegramId).replace(/[^0-9]/g, '');
  return clean ? `ref_tg_${clean}` : '';
}

export function initTelegramWebApp(): void {
  const tg = getTelegramWebApp();
  if (!tg) return;
  try {
    tg.ready();
    tg.expand();
    tg.disableVerticalSwipes?.();
    tg.setHeaderColor?.('#F3F4F6');
    tg.setBackgroundColor?.('#F3F4F6');
    tg.setBottomBarColor?.('#FFFFFF');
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
  }
): string {
  const botUsername =
    (options?.botUsername || getDefaultTelegramBotUsername()).replace(/^@/, '').trim() ||
    'walletwebapp_bot';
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
  try {
    tg?.CloudStorage?.setItem(key, cleanCode);
  } catch {
    // Ignore
  }
  return cleanCode;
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

  try {
    await navigator.clipboard.writeText(url || text);
  } catch {
    // Ignore clipboard rejection
  }
  return 'copied';
}
