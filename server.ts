import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import {
  acquireNotifyLock,
  adminUpdateUserReferrals,
  adminUpdateUserUsdtBalance,
  buildStartBotMessage,
  buildWeeklyLeaderboardFromStore,
  CHANNEL_TASK_REWARD_USDT,
  claimInitialAdminPassword,
  claimTelegramChannelTask,
  computeAuthoritativeUserBtc,
  computeAuthoritativeUserUsdt,
  fetchLiveBtcPriceUsd,
  fetchTelegramUserProfileViaBot,
  getAdminAuthStatus,
  getChannelConfig,
  getRedisConfig,
  getTelegramWebhookInfo,
  getWeekBounds,
  getWeeklyLeaderboardState,
  type KnownInviteInput,
  type LeaderboardSettlementRecord,
  listAdminUsers,
  loginAdminSession,
  markBotNotificationsDelivered,
  processTelegramSessionMutation,
  recordBotStartReferral,
  releaseNotifyLock,
  resolveBotUsername,
  saveCachedBnbBalances,
  saveCachedGramBalances,
  sendInviteeReferralBonusNotification,
  sendWeeklyWinnerNotifications,
  sendWelcomeBonusNotification,
  settleCompletedWeeksInStore,
  settleCompletedWeeksRedis,
  signSyncStateToken,
  verifyAdminSessionToken,
  verifySyncStateToken,
  type WeeklyLeaderboardPayout,
} from './api/_lib/telegram.js';
import {
  deriveUserGramWallet,
  fetchLiveGramPriceUsd,
  fetchTonAddressBalance,
  fetchTonAddressesBalancesBulk,
  fetchTonIncomingDeposits,
  getUserGramDepositAddress,
  GRAM_TREASURY_ADDRESS,
  isGramWalletMasterConfigured,
  isValidTelegramId,
  sendFromDerivedGramWallet,
  USDT_TON_FEE_USD,
} from './api/_lib/gramWallet.js';
import {
  BNB_TREASURY_ADDRESS,
  deriveUserBnbWallet,
  fetchBnbAddressBalance,
  fetchBnbAddressesBalancesBulk,
  fetchBnbIncomingDeposits,
  fetchLiveBnbPriceUsd,
  getUserBnbDepositAddress,
  isBnbWalletMasterConfigured,
  sendFromDerivedBnbWallet,
  USDT_BEP20_FEE_USD,
} from './api/_lib/bnbWallet.js';

dotenv.config();

interface TelegramVerifiedUser {
  id: number;
  firstName: string;
  lastName: string;
  username: string;
  displayName: string;
  handle: string;
  photoUrl?: string;
}

interface TelegramUserRecord {
  telegramId: string;
  referralCode: string;
  displayName: string;
  handle: string;
  photoUrl?: string;
  referredByCode: string;
  referredByTelegramId: string;
  referredByName: string;
  joinedAt: number;
  updatedAt: number;
  clickedReferralCode?: string;
  botStartedAt?: number;
  welcomeNotifiedAt?: number;
  referralBonusNotifiedAt?: number;
  inviteeNotifiedAt?: number;
  channelTaskClaimedAt?: number;
  hasWallet?: boolean;
  welcomeBonusAmount?: number;
  walletCreatedAt?: number;
  sentUsdt?: number;
  sentBtc?: number;
  btcRewardTotal?: number;
  weeklyRewards?: WeeklyLeaderboardPayout[];
  usdtBalance?: number;
  gramBalance?: number;
  btcBalance?: number;
  ethBalance?: number;
  adminAdjustedAt?: number;
  adminUsdtAdjustment?: number;
  adminUsdtBalance?: number;
  adminUsdtUpdatedAt?: number;
  adminUsdtBaselineSent?: number;
}

interface TelegramInviteRecord {
  id: string;
  referrerTelegramId: string;
  inviteeTelegramId: string;
  inviteeName: string;
  inviteeHandle: string;
  referralCode: string;
  rewardUsdt: number;
  joinedAt: number;
}

interface TelegramReferralStore {
  users: Record<string, TelegramUserRecord>;
  codeToTelegramId: Record<string, string>;
  invitesByReferrer: Record<string, TelegramInviteRecord[]>;
  pendingRefs?: Record<string, string>;
  settledWeeks?: Record<string, LeaderboardSettlementRecord>;
}

const PORT = Number(process.env.PORT) || 3000;
const REFERRAL_REWARD_USDT = 10;
const REFERRAL_CODE_REGEX = /^ref_[a-zA-Z0-9_-]{4,36}$/;

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_FILE = path.resolve(DATA_DIR, 'telegram-referrals.json');

function getBotToken(): string {
  const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (!token || token === 'MY_TELEGRAM_BOT_TOKEN') return '';
  return token;
}

function getWebhookSecret(): string {
  const secret = (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
  if (!secret || secret === 'MY_TELEGRAM_WEBHOOK_SECRET') return '';
  return secret;
}

function getBotUsername(): string {
  const raw =
    process.env.VITE_TELEGRAM_BOT_USERNAME ||
    process.env.TELEGRAM_BOT_USERNAME ||
    'walletwebapp_bot';
  return raw.replace(/^@/, '').trim() || 'walletwebapp_bot';
}

function getAppShortName(): string {
  return (
    process.env.VITE_TELEGRAM_APP_SHORT_NAME ||
    process.env.TELEGRAM_APP_SHORT_NAME ||
    ''
  ).trim();
}

const DEFAULT_APP_URL = 'https://getwallet.pro';

function getSafeAppUrl(_req?: express.Request): string {
  const configured = (process.env.APP_URL || '').trim();
  if (configured && configured !== 'MY_APP_URL') {
    try {
      const parsed = new URL(configured);
      const host = parsed.hostname.toLowerCase();
      if (
        (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
        host !== 'walletgetpro.vercel.app' &&
        !host.endsWith('.run.app')
      ) {
        return parsed.origin;
      }
    } catch {
      // Fallback to default app URL
    }
  }
  return DEFAULT_APP_URL;
}

function verifyTelegramInitData(
  initData: string,
  botToken: string
): { user: TelegramVerifiedUser; startParam: string } | null {
  if (!initData || typeof initData !== 'string' || initData.length > 8192 || !botToken) {
    return null;
  }

  const params = new URLSearchParams(initData);
  const hash = (params.get('hash') || '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(hash)) {
    return null;
  }

  const authDate = Number(params.get('auth_date') || '0');
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(authDate) || authDate <= 0 || nowSeconds - authDate > 86400 * 7) {
    return null;
  }

  params.delete('hash');
  const entries = Array.from(params.entries()).sort(([a], [b]) => a.localeCompare(b));
  const dataCheckString = entries.map(([k, v]) => `${k}=${v}`).join('\n');

  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const expectedHash = crypto
    .createHmac('sha256', secretKey)
    .update(dataCheckString)
    .digest('hex')
    .toLowerCase();

  const hashBuf = Buffer.from(hash, 'utf8');
  const expectedBuf = Buffer.from(expectedHash, 'utf8');
  if (hashBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(hashBuf, expectedBuf)) {
    return null;
  }

  const rawUser = params.get('user');
  if (!rawUser) return null;

  try {
    const parsed = JSON.parse(rawUser) as {
      id?: number;
      first_name?: string;
      last_name?: string;
      username?: string;
      photo_url?: string;
    };
    if (typeof parsed.id !== 'number' || !Number.isSafeInteger(parsed.id) || parsed.id <= 0) {
      return null;
    }

    const firstName = String(parsed.first_name || '').trim().slice(0, 64);
    const lastName = String(parsed.last_name || '').trim().slice(0, 64);
    const username = String(parsed.username || '').replace(/^@/, '').trim().slice(0, 64);
    const displayName = [firstName, lastName].filter(Boolean).join(' ').trim() || username || `User ${parsed.id}`;
    const handle = username ? `@${username}` : `@id${parsed.id}`;
    const photoUrl =
      typeof parsed.photo_url === 'string' && parsed.photo_url.startsWith('https://')
        ? parsed.photo_url.slice(0, 512)
        : undefined;

    return {
      user: {
        id: parsed.id,
        firstName,
        lastName,
        username,
        displayName: displayName.slice(0, 64),
        handle: handle.slice(0, 64),
        photoUrl,
      },
      startParam: (params.get('start_param') || '').trim(),
    };
  } catch {
    return null;
  }
}

async function readStore(): Promise<TelegramReferralStore> {
  if (!STORE_FILE.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid store path.');
  }
  try {
    const raw = await fs.readFile(STORE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<TelegramReferralStore>;
    return {
      users: parsed.users || {},
      codeToTelegramId: parsed.codeToTelegramId || {},
      invitesByReferrer: parsed.invitesByReferrer || {},
      pendingRefs: parsed.pendingRefs || {},
      settledWeeks: parsed.settledWeeks || {},
    };
  } catch {
    return {
      users: {},
      codeToTelegramId: {},
      invitesByReferrer: {},
      pendingRefs: {},
      settledWeeks: {},
    };
  }
}

async function writeStore(store: TelegramReferralStore): Promise<void> {
  if (!STORE_FILE.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid store path.');
  }
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tempFile = path.resolve(DATA_DIR, `telegram-referrals.${process.pid}.tmp`);
  if (!tempFile.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid temp store path.');
  }
  await fs.writeFile(tempFile, JSON.stringify(store, null, 2), 'utf8');
  await fs.rename(tempFile, STORE_FILE);
}

let storeQueue: Promise<unknown> = Promise.resolve();

function enqueueStoreMutation<T>(fn: (store: TelegramReferralStore) => Promise<T> | T): Promise<T> {
  const next = storeQueue.then(async () => {
    const store = await readStore();
    const result = await fn(store);
    await writeStore(store);
    return result;
  });
  storeQueue = next.catch(() => undefined);
  return next;
}

async function callTelegramBotApi(
  botToken: string,
  method: 'sendMessage',
  payload: Record<string, unknown>
): Promise<boolean> {
  if (!botToken) return false;
  try {
    const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(botToken)}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.ok) return true;
    const errText = await res.text().catch(() => '');
    console.error('Telegram API sendMessage failed:', res.status, errText);
    if (res.status === 400 && payload.reply_markup) {
      const { reply_markup: _dropped, ...fallbackPayload } = payload;
      const retryRes = await fetch(
        `https://api.telegram.org/bot${encodeURIComponent(botToken)}/${method}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(fallbackPayload),
        }
      );
      return retryRes.ok;
    }
    return false;
  } catch (err) {
    console.error('Telegram API request failed:', err);
    return false;
  }
}

interface InviteProofPayload {
  r: string;
  i: string;
  n: string;
  h: string;
  c: string;
  a: number;
  t: number;
}

function signInviteProof(invite: TelegramInviteRecord, botToken: string): string {
  const payload: InviteProofPayload = {
    r: invite.referrerTelegramId,
    i: invite.inviteeTelegramId,
    n: invite.inviteeName.slice(0, 64),
    h: invite.inviteeHandle.slice(0, 64),
    c: invite.referralCode,
    a: invite.rewardUsdt,
    t: invite.joinedAt,
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const key = crypto.createHmac('sha256', 'GramWalletInviteProof').update(botToken).digest();
  const sig = crypto.createHmac('sha256', key).update(body).digest('base64url');
  return `${body}.${sig}`;
}

function verifyInviteProof(
  token: string,
  botToken: string,
  expectedReferrerId: string
): TelegramInviteRecord | null {
  if (!token || !botToken || !expectedReferrerId) return null;
  const parts = token.trim().split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig || body.length > 512 || sig.length > 128) return null;

  const key = crypto.createHmac('sha256', 'GramWalletInviteProof').update(botToken).digest();
  const expectedSig = crypto.createHmac('sha256', key).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8')
    ) as Partial<InviteProofPayload>;
    if (
      typeof payload.r !== 'string' ||
      payload.r !== expectedReferrerId ||
      typeof payload.i !== 'string' ||
      !/^\d+$/.test(payload.i) ||
      payload.i === expectedReferrerId ||
      typeof payload.n !== 'string' ||
      typeof payload.h !== 'string' ||
      typeof payload.c !== 'string' ||
      !REFERRAL_CODE_REGEX.test(payload.c) ||
      typeof payload.t !== 'number'
    ) {
      return null;
    }

    const rewardUsdt = payload.a === REFERRAL_REWARD_USDT ? REFERRAL_REWARD_USDT : 0;
    return {
      id: `tg_${payload.i}`,
      referrerTelegramId: payload.r,
      inviteeTelegramId: payload.i,
      inviteeName: payload.n.slice(0, 64) || 'Friend',
      inviteeHandle: payload.h.slice(0, 64) || `@id${payload.i}`,
      referralCode: payload.c,
      rewardUsdt,
      joinedAt: payload.t,
    };
  } catch {
    return null;
  }
}

function buildFriendJoinedBotMessage(
  invitee: TelegramUserRecord,
  rewardUsdt: number
): string {
  const rawHandle = invitee.handle ? invitee.handle.replace(/^@/, '').trim() : '';
  const friendIdentifier =
    (rawHandle && !/^id\d+$/.test(rawHandle) ? rawHandle : '') ||
    invitee.displayName ||
    rawHandle ||
    'Friend';
  const earnedLine =
    rewardUsdt > 0 ? `\n\nYou earned +${rewardUsdt.toFixed(2)} USDT.` : '';
  return `A friend joined!\n\nYour friend (${friendIdentifier}) just created a Gram Wallet using your invite link.${earnedLine}`;
}

function sendFriendJoinedNotification(params: {
  botToken: string;
  referrerTelegramId: string;
  invitee: TelegramUserRecord;
  rewardUsdt: number;
  inviteRecord?: TelegramInviteRecord;
  appBase?: string;
}): void {
  const { botToken, referrerTelegramId, invitee, rewardUsdt, inviteRecord, appBase } = params;
  const text = buildFriendJoinedBotMessage(invitee, rewardUsdt);
  const payload: Record<string, unknown> = {
    chat_id: referrerTelegramId,
    text,
  };

  const resolvedAppBase =
    appBase && appBase.startsWith('https://') ? appBase : getSafeAppUrl();
  if (resolvedAppBase && resolvedAppBase.startsWith('https://') && inviteRecord) {
    const proof = signInviteProof(inviteRecord, botToken);
    payload.reply_markup = {
      inline_keyboard: [
        [
          {
            text:
              rewardUsdt > 0
                ? `Open Wallet (+${rewardUsdt.toFixed(2)} USDT)`
                : 'Open Gram Wallet',
            web_app: { url: `${resolvedAppBase}/?invite_proof=${encodeURIComponent(proof)}` },
          },
        ],
      ],
    };
  }

  void callTelegramBotApi(botToken, 'sendMessage', payload);
}

function applyReferralClaim(params: {
  store: TelegramReferralStore;
  invitee: TelegramUserRecord;
  candidateCode: string;
}): {
  claimed: boolean;
  reason?: string;
  referrerName?: string;
  referrerTelegramId?: string;
  rewardUsdt?: number;
  shouldNotifyReferrer?: boolean;
  inviteRecord?: TelegramInviteRecord;
} {
  const { store, invitee, candidateCode } = params;
  const cleanCode = candidateCode.trim();
  if (!REFERRAL_CODE_REGEX.test(cleanCode)) {
    return { claimed: false, reason: 'Invalid referral code format.' };
  }
  if (invitee.referredByTelegramId) {
    return { claimed: false, reason: 'Referral bonus already claimed for this Telegram account.' };
  }
  if (invitee.referralCode === cleanCode) {
    return { claimed: false, reason: 'You cannot use your own referral link.' };
  }

  let referrerId = store.codeToTelegramId[cleanCode];
  if (!referrerId) {
    const tgMatch = /^ref_tg_(\d+)$/.exec(cleanCode);
    if (tgMatch) {
      referrerId = tgMatch[1];
      store.codeToTelegramId[cleanCode] = referrerId;
    }
  }

  if (!referrerId) {
    return { claimed: false, reason: 'Referral code not found on Telegram sync yet.' };
  }
  if (referrerId === invitee.telegramId) {
    return { claimed: false, reason: 'You cannot refer yourself.' };
  }

  const now = Date.now();
  if (!store.users[referrerId]) {
    store.users[referrerId] = {
      telegramId: referrerId,
      referralCode: cleanCode,
      displayName: 'Friend',
      handle: `@id${referrerId}`,
      referredByCode: '',
      referredByTelegramId: '',
      referredByName: '',
      joinedAt: now,
      updatedAt: now,
    };
  }

  const referrer = store.users[referrerId];
  const existingInvites = store.invitesByReferrer[referrerId] || [];
  const existingMatch = existingInvites.find(
    (inv) => inv.inviteeTelegramId === invitee.telegramId
  );

  invitee.referredByCode = cleanCode;
  invitee.referredByTelegramId = referrerId;
  invitee.referredByName = referrer.displayName;
  invitee.updatedAt = now;

  const rewardUsdt = existingMatch
    ? existingMatch.rewardUsdt > 0
      ? existingMatch.rewardUsdt
      : REFERRAL_REWARD_USDT
    : REFERRAL_REWARD_USDT;

  let inviteRecord = existingMatch;
  if (!existingMatch) {
    inviteRecord = {
      id: `tg_${invitee.telegramId}`,
      referrerTelegramId: referrerId,
      inviteeTelegramId: invitee.telegramId,
      inviteeName: invitee.displayName,
      inviteeHandle: invitee.handle,
      referralCode: cleanCode,
      rewardUsdt,
      joinedAt: now,
    };
    store.invitesByReferrer[referrerId] = [inviteRecord, ...existingInvites];
  }

  return {
    claimed: true,
    referrerName: referrer.displayName,
    referrerTelegramId: referrerId,
    rewardUsdt,
    shouldNotifyReferrer: !existingMatch,
    inviteRecord,
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '64kb' }));

  const handleTonConnectManifest = (req: express.Request, res: express.Response) => {
    const origin = getSafeAppUrl(req);

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.json({
      url: origin,
      name: 'AI Wallet',
      iconUrl: `${origin}/ai-wallet-logo.png`,
    });
  };

  app.options(['/api/tonconnect-manifest', '/tonconnect-manifest.json'], (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.status(204).end();
  });
  app.get(['/api/tonconnect-manifest', '/tonconnect-manifest.json'], handleTonConnectManifest);

  app.get('/api/telegram/config', async (req, res) => {
    const botToken = getBotToken();
    const botUsername = await resolveBotUsername(botToken);
    const channelCfg = getChannelConfig();
    const checkWebhook = req.query.checkWebhook === '1';
    const webhookInfo = checkWebhook && botToken ? await getTelegramWebhookInfo(botToken) : undefined;
    const rawTutorialUrl = (
      process.env.USDT_TUTORIAL_VIDEO_URL ||
      process.env.VITE_USDT_TUTORIAL_VIDEO_URL ||
      ''
    ).trim();
    let tutorialVideoUrl = '';
    if (rawTutorialUrl) {
      try {
        const parsed = new URL(rawTutorialUrl);
        if (parsed.protocol === 'https:') {
          tutorialVideoUrl = parsed.toString();
        }
      } catch {
        tutorialVideoUrl = '';
      }
    }
    res.json({
      botUsername,
      appShortName: getAppShortName(),
      telegramServerAuthEnabled: Boolean(botToken),
      webhookSecretConfigured: Boolean(getWebhookSecret()),
      persistentStoreConfigured: Boolean(getRedisConfig()),
      channelUsername: channelCfg.channelUsername,
      channelUrl: channelCfg.channelUrl,
      channelVerificationEnabled: channelCfg.channelVerificationEnabled,
      ...(tutorialVideoUrl ? { tutorialVideoUrl } : {}),
      appUrl: getSafeAppUrl(req),
      ...(webhookInfo ? { webhookInfo } : {}),
    });
  });

  app.post('/api/telegram/sync', async (req, res) => {
    const botToken = getBotToken();
    if (!botToken) {
      res.json({
        ok: false,
        configured: false,
        reason: 'TELEGRAM_BOT_TOKEN is not configured on the server.',
      });
      return;
    }

    const body = (req.body || {}) as {
      initData?: string;
      referralCode?: string;
      inviteProof?: string;
      syncStateToken?: string;
      knownInvites?: KnownInviteInput[];
      welcomeBonusAmount?: number;
      sentUsdt?: number;
      sentBtc?: number;
      totalMiniAppUsdt?: number;
      hasWallet?: boolean;
    };
    const verified = verifyTelegramInitData(body.initData || '', botToken);
    if (!verified) {
      res.status(401).json({
        ok: false,
        configured: true,
        error: 'Invalid or expired Telegram initData signature.',
      });
      return;
    }

    const tgId = String(verified.user.id);
    const referralCode = `ref_tg_${tgId}`;
    const candidateCode = (verified.startParam || body.referralCode || '').trim();
    const hasWallet = body.hasWallet !== false;
    const safeKnownInvites = Array.isArray(body.knownInvites) ? body.knownInvites.slice(0, 50) : [];
    const safeWelcomeBonus =
      typeof body.welcomeBonusAmount === 'number' &&
      Number.isFinite(body.welcomeBonusAmount) &&
      body.welcomeBonusAmount > 0 &&
      body.welcomeBonusAmount <= 100000
        ? +body.welcomeBonusAmount.toFixed(2)
        : 0;
    const safeSentUsdt =
      typeof body.sentUsdt === 'number' &&
      Number.isFinite(body.sentUsdt) &&
      body.sentUsdt >= 0 &&
      body.sentUsdt <= 1000000
        ? +body.sentUsdt.toFixed(2)
        : 0;
    const safeSentBtc =
      typeof body.sentBtc === 'number' &&
      Number.isFinite(body.sentBtc) &&
      body.sentBtc >= 0 &&
      body.sentBtc <= 1000
        ? +body.sentBtc.toFixed(8)
        : 0;
    const safeTotalUsdt =
      typeof body.totalMiniAppUsdt === 'number' &&
      Number.isFinite(body.totalMiniAppUsdt) &&
      body.totalMiniAppUsdt > 0 &&
      body.totalMiniAppUsdt <= 1000000
        ? +body.totalMiniAppUsdt.toFixed(2)
        : undefined;
    const proofInvite = body.inviteProof ? verifyInviteProof(body.inviteProof, botToken, tgId) : null;
    const parsedSyncState = body.syncStateToken
      ? verifySyncStateToken(body.syncStateToken, botToken, tgId)
      : null;

    const useRedis = Boolean(getRedisConfig());
    const btcPriceForSettlement = useRedis ? 0 : await fetchLiveBtcPriceUsd();
    let localSettledWinners: WeeklyLeaderboardPayout[] = [];
    const outcome = useRedis
      ? await processTelegramSessionMutation({
          verifiedUser: verified.user,
          candidateCode,
          inviteProof: body.inviteProof,
          syncStateToken: body.syncStateToken,
          knownInvites: safeKnownInvites,
          welcomeBonusAmount: safeWelcomeBonus || undefined,
          sentUsdt: safeSentUsdt,
          sentBtc: safeSentBtc,
          hasWallet,
          botToken,
          requireExplicitClaim: false,
        })
      : await enqueueStoreMutation(async (store) => {
          const now = Date.now();
          localSettledWinners = settleCompletedWeeksInStore(store, now, btcPriceForSettlement);
          const existing = store.users[tgId];
          const userRecord: TelegramUserRecord = existing
            ? {
                ...existing,
                displayName: verified.user.displayName,
                handle: verified.user.handle,
                photoUrl: verified.user.photoUrl,
                updatedAt: now,
              }
            : {
                telegramId: tgId,
                referralCode,
                displayName: verified.user.displayName,
                handle: verified.user.handle,
                photoUrl: verified.user.photoUrl,
                referredByCode: '',
                referredByTelegramId: '',
                referredByName: '',
                joinedAt: now,
                updatedAt: now,
              };

          if (parsedSyncState) {
            if (parsedSyncState.cc && !userRecord.clickedReferralCode) {
              userRecord.clickedReferralCode = parsedSyncState.cc;
            }
            if (parsedSyncState.rb && !userRecord.referredByCode) {
              userRecord.referredByCode = parsedSyncState.rb;
              const tgMatch = /^ref_tg_(\d+)$/.exec(parsedSyncState.rb);
              if (tgMatch && !userRecord.referredByTelegramId) {
                userRecord.referredByTelegramId = tgMatch[1];
              }
              if (parsedSyncState.rbn && !userRecord.referredByName) {
                userRecord.referredByName = parsedSyncState.rbn;
              }
              if (!userRecord.clickedReferralCode) {
                userRecord.clickedReferralCode = parsedSyncState.rb;
              }
            }
            if (parsedSyncState.bs && !userRecord.botStartedAt) userRecord.botStartedAt = now;
            if (parsedSyncState.wn && !userRecord.welcomeNotifiedAt) userRecord.welcomeNotifiedAt = now;
            if (parsedSyncState.rn && !userRecord.referralBonusNotifiedAt) {
              userRecord.referralBonusNotifiedAt = now;
            }
            if (parsedSyncState.in && !userRecord.inviteeNotifiedAt) userRecord.inviteeNotifiedAt = now;
            if (parsedSyncState.ct && !userRecord.channelTaskClaimedAt) {
              userRecord.channelTaskClaimedAt = now;
            }
            if (parsedSyncState.wb && parsedSyncState.wb > 0 && !userRecord.welcomeBonusAmount) {
              userRecord.welcomeBonusAmount = parsedSyncState.wb;
              userRecord.hasWallet = true;
            }
            if (parsedSyncState.hw && !userRecord.hasWallet) {
              userRecord.hasWallet = true;
            }
            if (parsedSyncState.wc && !userRecord.walletCreatedAt) {
              userRecord.walletCreatedAt = parsedSyncState.wc;
            }
            if (typeof parsedSyncState.su === 'number' && parsedSyncState.su > (userRecord.sentUsdt || 0)) {
              userRecord.sentUsdt = parsedSyncState.su;
            }
            if (
              typeof parsedSyncState.ub === 'number' &&
              parsedSyncState.ub >= 0 &&
              typeof userRecord.usdtBalance !== 'number'
            ) {
              userRecord.usdtBalance = parsedSyncState.ub;
            }
            if (
              typeof parsedSyncState.aub === 'number' &&
              Number.isFinite(parsedSyncState.aub) &&
              parsedSyncState.aub >= 0 &&
              typeof parsedSyncState.aut === 'number' &&
              Number.isFinite(parsedSyncState.aut) &&
              parsedSyncState.aut > (userRecord.adminUsdtUpdatedAt || 0)
            ) {
              userRecord.adminUsdtBalance = +parsedSyncState.aub.toFixed(2);
              userRecord.adminUsdtUpdatedAt = Math.round(parsedSyncState.aut);
              userRecord.adminUsdtBaselineSent =
                typeof parsedSyncState.aus === 'number' &&
                Number.isFinite(parsedSyncState.aus) &&
                parsedSyncState.aus >= 0
                  ? +parsedSyncState.aus.toFixed(2)
                  : 0;
            } else if (
              typeof parsedSyncState.ua === 'number' &&
              Number.isFinite(parsedSyncState.ua) &&
              typeof userRecord.adminUsdtAdjustment !== 'number' &&
              typeof userRecord.adminUsdtBalance !== 'number'
            ) {
              userRecord.adminUsdtAdjustment = +parsedSyncState.ua.toFixed(2);
            }
            if (
              typeof parsedSyncState.br === 'number' &&
              parsedSyncState.br > (userRecord.btcRewardTotal || 0)
            ) {
              userRecord.btcRewardTotal = parsedSyncState.br;
            }
            if (typeof parsedSyncState.sb === 'number' && parsedSyncState.sb > (userRecord.sentBtc || 0)) {
              userRecord.sentBtc = parsedSyncState.sb;
            }
            if (Array.isArray(parsedSyncState.wr) && parsedSyncState.wr.length > 0) {
              if (!Array.isArray(userRecord.weeklyRewards)) {
                userRecord.weeklyRewards = [];
              }
              let addedWr = false;
              for (const [weekId, rank, invitesCount, rewardUsd, rewardBtc, distributedAt] of parsedSyncState.wr) {
                if (userRecord.weeklyRewards.some((r) => r.weekId === weekId)) continue;
                const [yr, mo, dy] = weekId.split('-').map(Number);
                const weekStartAt = Date.UTC(yr, (mo || 1) - 1, dy || 1, 0, 0, 0, 0);
                userRecord.weeklyRewards.push({
                  weekId,
                  weekStartAt,
                  weekEndAt: weekStartAt + 7 * 24 * 60 * 60 * 1000,
                  rank,
                  invitesCount,
                  rewardUsd: +rewardUsd.toFixed(2),
                  rewardBtc: +rewardBtc.toFixed(8),
                  btcPriceUsd: rewardBtc > 0 ? +(rewardUsd / rewardBtc).toFixed(2) : 68000,
                  distributedAt,
                });
                addedWr = true;
              }
              if (addedWr) {
                const sumBtc = +userRecord.weeklyRewards
                  .reduce((s, r) => s + (r.rewardBtc || 0), 0)
                  .toFixed(8);
                userRecord.btcRewardTotal = Math.max(userRecord.btcRewardTotal || 0, sumBtc);
              }
            }
          }

          if (hasWallet) {
            userRecord.hasWallet = true;
            if (!userRecord.walletCreatedAt) {
              userRecord.walletCreatedAt = now;
            }
            if (safeWelcomeBonus > 0 && !userRecord.welcomeBonusAmount) {
              userRecord.welcomeBonusAmount = safeWelcomeBonus;
            }
            if (safeSentUsdt > (userRecord.sentUsdt || 0)) {
              userRecord.sentUsdt = safeSentUsdt;
            }
            if (safeSentBtc > (userRecord.sentBtc || 0)) {
              userRecord.sentBtc = safeSentBtc;
            }
          }

          const effectiveHasWallet = Boolean(
            hasWallet ||
              userRecord.hasWallet ||
              (userRecord.welcomeBonusAmount && userRecord.welcomeBonusAmount > 0)
          );

          store.users[tgId] = userRecord;
          store.codeToTelegramId[referralCode] = tgId;

          if (proofInvite) {
            const currentList = store.invitesByReferrer[tgId] || [];
            if (!currentList.some((inv) => inv.inviteeTelegramId === proofInvite.inviteeTelegramId)) {
              store.invitesByReferrer[tgId] = [proofInvite, ...currentList].sort(
                (a, b) => b.joinedAt - a.joinedAt
              );
            }
          }

          if (parsedSyncState?.iv && parsedSyncState.iv.length > 0) {
            const currentList = store.invitesByReferrer[tgId] || [];
            const nextList = [...currentList];
            let changed = false;
            for (const [invId, invJoinedAt, invName] of parsedSyncState.iv) {
              if (!/^\d{4,16}$/.test(invId) || invId === tgId) continue;
              if (nextList.some((inv) => inv.inviteeTelegramId === invId)) continue;
              const safeJoinedAt =
                typeof invJoinedAt === 'number' &&
                Number.isFinite(invJoinedAt) &&
                invJoinedAt > 1_700_000_000_000 &&
                invJoinedAt <= now + 60_000
                  ? Math.round(invJoinedAt)
                  : now;
              if (userRecord.adminAdjustedAt && safeJoinedAt <= userRecord.adminAdjustedAt) continue;
              const invUser = store.users[invId];
              nextList.push({
                id: `tg_${invId}`,
                referrerTelegramId: tgId,
                inviteeTelegramId: invId,
                inviteeName: (invUser?.displayName || invName || 'Friend').slice(0, 64),
                inviteeHandle: (invUser?.handle || `@id${invId}`).slice(0, 64),
                referralCode,
                rewardUsdt: REFERRAL_REWARD_USDT,
                joinedAt: safeJoinedAt,
              });
              changed = true;
            }
            if (changed) {
              store.invitesByReferrer[tgId] = nextList.sort((a, b) => b.joinedAt - a.joinedAt);
            }
          }

          if (effectiveHasWallet && safeKnownInvites.length > 0) {
            const currentList = store.invitesByReferrer[tgId] || [];
            const nextList = [...currentList];
            let changed = false;
            for (const known of safeKnownInvites) {
              if (!known || typeof known.id !== 'string') continue;
              const tgMatch = /^tg_(\d{4,16})$/.exec(known.id.trim());
              if (!tgMatch) continue;
              const invId = tgMatch[1];
              if (invId === tgId) continue;
              if (nextList.some((inv) => inv.inviteeTelegramId === invId)) continue;
              const claimedByOther = Object.entries(store.invitesByReferrer).some(
                ([refId, list]) =>
                  refId !== tgId && list.some((inv) => inv.inviteeTelegramId === invId)
              );
              if (claimedByOther) continue;

              const invUser = store.users[invId];
              if (invUser && invUser.referredByTelegramId && invUser.referredByTelegramId !== tgId) {
                continue;
              }
              let verifiedName = invUser?.displayName || '';
              let verifiedHandle = invUser?.handle || '';
              let verifiedByServer = Boolean(
                invUser &&
                  (invUser.referredByTelegramId === tgId ||
                    invUser.referredByCode === referralCode ||
                    invUser.clickedReferralCode === referralCode ||
                    !invUser.referredByTelegramId)
              );
              if (!verifiedByServer && botToken) {
                const fetchedInvitee = await fetchTelegramUserProfileViaBot(botToken, invId);
                if (fetchedInvitee) {
                  verifiedByServer = true;
                  verifiedName = fetchedInvitee.displayName;
                  verifiedHandle = fetchedInvitee.handle;
                }
              }
              if (!verifiedByServer) continue;

              const safeJoinedAt =
                typeof known.joinedAt === 'number' &&
                Number.isFinite(known.joinedAt) &&
                known.joinedAt > 1_700_000_000_000 &&
                known.joinedAt <= now + 60_000
                  ? Math.round(known.joinedAt)
                  : invUser?.walletCreatedAt || invUser?.joinedAt || now;
              if (userRecord.adminAdjustedAt && safeJoinedAt <= userRecord.adminAdjustedAt) continue;
              const cleanKnownName =
                typeof known.name === 'string' ? known.name.trim().slice(0, 64) : '';
              const cleanKnownHandle =
                typeof known.username === 'string' ? known.username.trim().slice(0, 64) : '';
              nextList.push({
                id: `tg_${invId}`,
                referrerTelegramId: tgId,
                inviteeTelegramId: invId,
                inviteeName: verifiedName || cleanKnownName || 'Friend',
                inviteeHandle: verifiedHandle || cleanKnownHandle || `@id${invId}`,
                referralCode,
                rewardUsdt: REFERRAL_REWARD_USDT,
                joinedAt: safeJoinedAt,
              });
              if (invUser && !invUser.referredByTelegramId) {
                invUser.referredByTelegramId = tgId;
                invUser.referredByCode = referralCode;
                invUser.referredByName = userRecord.displayName;
                invUser.updatedAt = now;
              }
              changed = true;
            }
            if (changed) {
              store.invitesByReferrer[tgId] = nextList.sort((a, b) => b.joinedAt - a.joinedAt);
            }
          }

          let effectiveCandidateCode = candidateCode;

          if (
            !userRecord.clickedReferralCode &&
            !userRecord.referredByTelegramId &&
            effectiveCandidateCode &&
            REFERRAL_CODE_REGEX.test(effectiveCandidateCode) &&
            effectiveCandidateCode !== userRecord.referralCode
          ) {
            userRecord.clickedReferralCode = effectiveCandidateCode;
          }

          if (!effectiveHasWallet) {
            const lockedCode = userRecord.clickedReferralCode || '';
            if (lockedCode && !userRecord.referredByTelegramId) {
              if (!store.pendingRefs) store.pendingRefs = {};
              if (!store.pendingRefs[tgId]) {
                store.pendingRefs[tgId] = lockedCode;
              }
            }

            return {
              profile: userRecord,
              invitedFriends: store.invitesByReferrer[tgId] || [],
              claimResult: { claimed: false } as {
                claimed: boolean;
                referrerName?: string;
                referrerTelegramId?: string;
                rewardUsdt?: number;
                shouldNotifyReferrer?: boolean;
                inviteRecord?: TelegramInviteRecord;
                reason?: string;
              },
              shouldNotifyBotStart: false,
              pendingReferralCode:
                lockedCode && !userRecord.referredByTelegramId ? lockedCode : undefined,
              shouldNotifyWelcomeBonus: false,
              welcomeBonusAmount: undefined as number | undefined,
              shouldNotifyReferralBonus: false,
              referralBonusAmount: undefined as number | undefined,
            };
          }

          if (!effectiveCandidateCode && !userRecord.referredByTelegramId) {
            const pendingRef = userRecord.clickedReferralCode || store.pendingRefs?.[tgId] || '';
            if (pendingRef && REFERRAL_CODE_REGEX.test(pendingRef.trim())) {
              effectiveCandidateCode = pendingRef.trim();
            }
          }

          if (
            userRecord.clickedReferralCode &&
            effectiveCandidateCode &&
            effectiveCandidateCode !== userRecord.clickedReferralCode &&
            !userRecord.referredByTelegramId
          ) {
            effectiveCandidateCode = userRecord.clickedReferralCode;
          }

          let claimResult: {
            claimed: boolean;
            referrerName?: string;
            referrerTelegramId?: string;
            rewardUsdt?: number;
            shouldNotifyReferrer?: boolean;
            inviteRecord?: TelegramInviteRecord;
            reason?: string;
          } = { claimed: false };

          if (effectiveCandidateCode && !userRecord.referredByTelegramId) {
            claimResult = applyReferralClaim({
              store,
              invitee: userRecord,
              candidateCode: effectiveCandidateCode,
            });
            if (claimResult.claimed) {
              userRecord.clickedReferralCode = userRecord.clickedReferralCode || effectiveCandidateCode;
            }
          }

          if (
            store.pendingRefs?.[tgId] &&
            (claimResult.claimed ||
              userRecord.referredByTelegramId ||
              effectiveCandidateCode === userRecord.referralCode ||
              claimResult.reason === 'You cannot refer yourself.')
          ) {
            delete store.pendingRefs[tgId];
          }

          const isInvitee = Boolean(
            claimResult.claimed || userRecord.referredByTelegramId || userRecord.referredByCode
          );
          const alreadyNotifiedInvitee = Boolean(userRecord.inviteeNotifiedAt);
          const shouldNotifyWelcomeBonus =
            safeWelcomeBonus > 0 &&
            !userRecord.welcomeNotifiedAt &&
            !(isInvitee && alreadyNotifiedInvitee);
          const hasReferralBonus = Boolean(
            claimResult.claimed ||
              (userRecord.referredByTelegramId && !userRecord.referralBonusNotifiedAt)
          );
          const referralBonusAmount = hasReferralBonus ? REFERRAL_REWARD_USDT : 0;
          const shouldNotifyReferralBonus =
            !shouldNotifyWelcomeBonus &&
            hasReferralBonus &&
            !userRecord.referralBonusNotifiedAt &&
            !alreadyNotifiedInvitee;

          const myInvites = store.invitesByReferrer[tgId] || [];
          if (
            (userRecord.welcomeBonusAmount && userRecord.welcomeBonusAmount > 0) ||
            typeof userRecord.adminUsdtBalance === 'number'
          ) {
            userRecord.usdtBalance = computeAuthoritativeUserUsdt(userRecord, myInvites);
          }
          userRecord.btcBalance = computeAuthoritativeUserBtc(userRecord);

          return {
            profile: userRecord,
            invitedFriends: myInvites,
            claimResult,
            shouldNotifyBotStart: false,
            pendingReferralCode: undefined as string | undefined,
            shouldNotifyWelcomeBonus,
            welcomeBonusAmount: shouldNotifyWelcomeBonus
              ? userRecord.welcomeBonusAmount || safeWelcomeBonus
              : undefined,
            shouldNotifyReferralBonus,
            referralBonusAmount: referralBonusAmount > 0 ? referralBonusAmount : undefined,
          };
        });

    const appBase = getSafeAppUrl(req);
    if (localSettledWinners.length > 0 && botToken) {
      await sendWeeklyWinnerNotifications({ botToken, winners: localSettledWinners, appBase });
    }
    let latestProfile = outcome.profile;
    let botStartedDelivered = Boolean(latestProfile.botStartedAt);
    let welcomeDelivered = Boolean(latestProfile.welcomeNotifiedAt);
    let referralBonusDelivered = Boolean(latestProfile.referralBonusNotifiedAt);
    let inviteeNotifiedDelivered = Boolean(latestProfile.inviteeNotifiedAt);

    const isInvitee = Boolean(
      outcome.claimResult.claimed ||
        latestProfile.referredByTelegramId ||
        latestProfile.referredByCode
    );
    const needsWelcome = Boolean(outcome.shouldNotifyWelcomeBonus && outcome.welcomeBonusAmount);
    const needsReferral = Boolean(
      !needsWelcome && outcome.shouldNotifyReferralBonus && outcome.referralBonusAmount
    );

    if (needsWelcome || needsReferral) {
      const locked = await acquireNotifyLock(latestProfile.telegramId);
      if (locked) {
        let sent = false;
        try {
          if (needsWelcome && outcome.welcomeBonusAmount) {
            sent = await sendWelcomeBonusNotification({
              botToken,
              telegramId: latestProfile.telegramId,
              amountUsdt: outcome.welcomeBonusAmount,
              referralBonusUsdt: outcome.referralBonusAmount ?? 0,
              referrerName: outcome.claimResult.referrerName || latestProfile.referredByName,
              totalMiniAppUsdt: safeTotalUsdt,
              appBase,
            });
            if (sent) {
              welcomeDelivered = true;
              botStartedDelivered = true;
              if ((outcome.referralBonusAmount ?? 0) > 0 || isInvitee) {
                referralBonusDelivered = true;
                inviteeNotifiedDelivered = true;
              }
            }
          } else if (needsReferral && outcome.referralBonusAmount) {
            sent = await sendInviteeReferralBonusNotification({
              botToken,
              telegramId: latestProfile.telegramId,
              rewardUsdt: outcome.referralBonusAmount,
              referrerName: outcome.claimResult.referrerName || latestProfile.referredByName,
              totalMiniAppUsdt: safeTotalUsdt,
              appBase,
            });
            if (sent) {
              referralBonusDelivered = true;
              inviteeNotifiedDelivered = true;
              botStartedDelivered = true;
            }
          }
        } finally {
          if (!sent) {
            await releaseNotifyLock(latestProfile.telegramId);
          }
        }
      }
    }

    const markBotStarted = botStartedDelivered && !latestProfile.botStartedAt;
    const markWelcome = welcomeDelivered && !latestProfile.welcomeNotifiedAt;
    const markReferralBonus = referralBonusDelivered && !latestProfile.referralBonusNotifiedAt;
    const markInvitee = inviteeNotifiedDelivered && !latestProfile.inviteeNotifiedAt;

    if (markBotStarted || markWelcome || markReferralBonus || markInvitee) {
      if (useRedis) {
        const updated = await markBotNotificationsDelivered({
          telegramId: latestProfile.telegramId,
          botStarted: markBotStarted,
          welcomeNotified: markWelcome,
          referralBonusNotified: markReferralBonus,
          inviteeNotified: markInvitee,
        });
        if (updated) latestProfile = updated;
      } else {
        const now = Date.now();
        await enqueueStoreMutation((store) => {
          const rec = store.users[tgId];
          if (!rec) return;
          if (markBotStarted && !rec.botStartedAt) rec.botStartedAt = now;
          if (markWelcome && !rec.welcomeNotifiedAt) {
            rec.welcomeNotifiedAt = now;
            rec.botStartedAt = rec.botStartedAt || now;
          }
          if (markReferralBonus && !rec.referralBonusNotifiedAt) {
            rec.referralBonusNotifiedAt = now;
            rec.botStartedAt = rec.botStartedAt || now;
          }
          if (markInvitee && !rec.inviteeNotifiedAt) {
            rec.inviteeNotifiedAt = now;
            rec.botStartedAt = rec.botStartedAt || now;
          }
          rec.updatedAt = now;
          latestProfile = rec;
        });
      }
    }

    if (
      outcome.claimResult.claimed &&
      outcome.claimResult.shouldNotifyReferrer &&
      outcome.claimResult.referrerTelegramId
    ) {
      sendFriendJoinedNotification({
        botToken,
        referrerTelegramId: outcome.claimResult.referrerTelegramId,
        invitee: latestProfile,
        rewardUsdt: outcome.claimResult.rewardUsdt ?? REFERRAL_REWARD_USDT,
        inviteRecord: outcome.claimResult.inviteRecord,
        appBase,
      });
    }

    res.json({
      ok: true,
      configured: true,
      profile: {
        ...latestProfile,
        gramDepositAddress: getUserGramDepositAddress(latestProfile.telegramId),
        bnbDepositAddress: getUserBnbDepositAddress(latestProfile.telegramId),
      },
      invitedFriends: outcome.invitedFriends,
      newlyClaimed: outcome.claimResult.claimed,
      referrerName: outcome.claimResult.referrerName,
      botStarted: botStartedDelivered,
      welcomeNotified: welcomeDelivered,
      referralBonusNotified: referralBonusDelivered,
      inviteeNotified: inviteeNotifiedDelivered,
      channelTaskClaimed: Boolean(latestProfile.channelTaskClaimedAt),
      syncStateToken: signSyncStateToken(latestProfile, botToken, outcome.invitedFriends),
    });
  });

  app.all('/api/telegram/leaderboard', async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'POST') {
      res.status(405).json({ ok: false, error: 'Method not allowed' });
      return;
    }

    const botToken = getBotToken();
    const appBase = getSafeAppUrl(req);
    let currentTgId: string | null = null;

    if (req.method === 'POST') {
      const body = (req.body || {}) as { initData?: string };
      if (body.initData && botToken) {
        const verified = verifyTelegramInitData(body.initData, botToken);
        if (verified) {
          currentTgId = String(verified.user.id);
        }
      }
    }

    if (getRedisConfig()) {
      const leaderboard = await getWeeklyLeaderboardState({
        currentTgId,
        botToken,
        appBase,
      });
      res.json({ ok: true, ...leaderboard });
      return;
    }

    const now = Date.now();
    const btcPriceUsd = await fetchLiveBtcPriceUsd();
    let newlyCredited: WeeklyLeaderboardPayout[] = [];
    const summary = await enqueueStoreMutation(async (store) => {
      if (botToken) {
        const currentWeek = getWeekBounds(now);
        for (const [referrerId, invites] of Object.entries(store.invitesByReferrer)) {
          const hasWeekly = invites.some(
            (inv) => inv.joinedAt >= currentWeek.weekStartAt && inv.joinedAt < currentWeek.weekEndAt
          );
          if (!hasWeekly) continue;
          const existingUser = store.users[referrerId];
          const isPlaceholder =
            !existingUser ||
            !existingUser.displayName ||
            existingUser.displayName === 'Friend' ||
            !existingUser.handle ||
            /^@id\d+$/.test(existingUser.handle);
          if (!isPlaceholder) continue;
          const fetched = await fetchTelegramUserProfileViaBot(botToken, referrerId);
          if (fetched) {
            store.users[referrerId] = existingUser
              ? {
                  ...existingUser,
                  displayName: fetched.displayName,
                  handle: fetched.handle,
                  updatedAt: now,
                }
              : {
                  telegramId: referrerId,
                  referralCode: `ref_tg_${referrerId}`,
                  displayName: fetched.displayName,
                  handle: fetched.handle,
                  referredByCode: '',
                  referredByTelegramId: '',
                  referredByName: '',
                  joinedAt: now,
                  updatedAt: now,
                };
          }
        }
      }
      newlyCredited = settleCompletedWeeksInStore(store, now, btcPriceUsd);
      return buildWeeklyLeaderboardFromStore(store, currentTgId, now, btcPriceUsd);
    });
    if (botToken && newlyCredited.length > 0) {
      await sendWeeklyWinnerNotifications({ botToken, winners: newlyCredited, appBase });
    }
    res.json({ ok: true, ...summary });
  });

  app.get('/api/telegram/admin', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const authHeader = req.header('authorization');
    const status = await getAdminAuthStatus({ authHeader });
    res.json({ ok: true, ...status });
  });

  app.post('/api/telegram/admin', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = (req.body || {}) as {
      action?: string;
      password?: string;
      initData?: string;
      query?: string;
      telegramId?: string;
      telegramIds?: string[];
      toAddress?: string;
      amountTon?: number;
      amountBnb?: number;
      sendMax?: boolean;
      totalReferrals?: number;
      weeklyReferrals?: number;
      usdtBalance?: number;
    };
    const action = typeof body.action === 'string' ? body.action.trim() : '';

    if (action === 'status') {
      const authHeader = req.header('authorization');
      const status = await getAdminAuthStatus({
        authHeader,
        initData: typeof body.initData === 'string' ? body.initData : undefined,
      });
      res.json({ ok: true, ...status });
      return;
    }

    if (action === 'setup') {
      const result = await claimInitialAdminPassword(
        typeof body.password === 'string' ? body.password : ''
      );
      if (!result.ok) {
        res.status(400).json(result);
        return;
      }
      res.json(result);
      return;
    }

    if (action === 'login') {
      const result = await loginAdminSession({
        password: typeof body.password === 'string' ? body.password : undefined,
        initData: typeof body.initData === 'string' ? body.initData : undefined,
      });
      if (!result.ok) {
        res.status(401).json(result);
        return;
      }
      res.json(result);
      return;
    }

    const session = verifyAdminSessionToken(req.header('authorization'));
    if (!session) {
      res.status(401).json({ ok: false, error: 'Admin authentication required.' });
      return;
    }

    if (action === 'list_users') {
      const data = await listAdminUsers(typeof body.query === 'string' ? body.query : '');
      res.json({ ok: true, ...data });
      return;
    }

    if (action === 'update_user_referrals') {
      const result = await adminUpdateUserReferrals({
        telegramId: typeof body.telegramId === 'string' ? body.telegramId : '',
        totalReferrals:
          typeof body.totalReferrals === 'number'
            ? body.totalReferrals
            : Number(body.totalReferrals),
        weeklyReferrals:
          body.weeklyReferrals === undefined
            ? undefined
            : typeof body.weeklyReferrals === 'number'
              ? body.weeklyReferrals
              : Number(body.weeklyReferrals),
        botToken: getBotToken(),
      });
      if (!result.ok) {
        res.status(400).json(result);
        return;
      }
      res.json(result);
      return;
    }

    if (action === 'update_user_usdt_balance') {
      const result = await adminUpdateUserUsdtBalance({
        telegramId: typeof body.telegramId === 'string' ? body.telegramId : '',
        usdtBalance:
          typeof body.usdtBalance === 'number' ? body.usdtBalance : Number(body.usdtBalance),
        botToken: getBotToken(),
      });
      if (!result.ok) {
        res.status(400).json(result);
        return;
      }
      res.json(result);
      return;
    }

    if (action === 'get_wallet_balance') {
      const telegramId = typeof body.telegramId === 'string' ? body.telegramId.trim() : '';
      if (!isValidTelegramId(telegramId)) {
        res.status(400).json({ ok: false, error: 'Invalid Telegram user ID.' });
        return;
      }
      const derived = deriveUserGramWallet(telegramId);
      if (!derived) {
        res.status(400).json({
          ok: false,
          error: 'GRAM_WALLET_MASTER_SECRET is not configured on the server.',
        });
        return;
      }
      const balance = await fetchTonAddressBalance(derived.address);
      if (balance.ok) {
        void saveCachedGramBalances({ [telegramId]: balance.balanceTon });
      }
      res.json({
        ok: balance.ok,
        telegramId,
        address: derived.address,
        bounceableAddress: derived.bounceableAddress,
        balanceTon: balance.ok ? balance.balanceTon : 0,
        nanotons: balance.ok ? balance.nanotons : '0',
        error: balance.ok ? undefined : balance.error,
      });
      return;
    }

    if (action === 'get_wallets_balances') {
      const rawIds = Array.isArray(body.telegramIds) ? body.telegramIds : [];
      const safeIds = Array.from(
        new Set(
          rawIds
            .map((id) => (typeof id === 'string' ? id.trim() : ''))
            .filter((id) => isValidTelegramId(id))
        )
      ).slice(0, 100);

      const results: Record<
        string,
        { address: string; balanceTon: number; nanotons: string; ok: boolean; error?: string }
      > = {};
      const addressByTgId = new Map<string, string>();
      const addressesToFetch: string[] = [];

      for (const tgId of safeIds) {
        const derived = deriveUserGramWallet(tgId);
        if (!derived) {
          results[tgId] = {
            address: '',
            balanceTon: 0,
            nanotons: '0',
            ok: false,
            error: 'Master wallet secret not configured.',
          };
          continue;
        }
        addressByTgId.set(tgId, derived.address);
        addressesToFetch.push(derived.address);
      }

      const bulkBalances = await fetchTonAddressesBalancesBulk(addressesToFetch);
      const toCache: Record<string, number> = {};

      for (const [tgId, addr] of addressByTgId.entries()) {
        const bal = bulkBalances[addr];
        if (bal && bal.ok) {
          results[tgId] = {
            address: addr,
            balanceTon: bal.balanceTon,
            nanotons: bal.nanotons,
            ok: true,
          };
          toCache[tgId] = bal.balanceTon;
        } else {
          results[tgId] = {
            address: addr,
            balanceTon: 0,
            nanotons: '0',
            ok: false,
            error: bal?.error || 'Could not read on-chain balance.',
          };
        }
      }

      void saveCachedGramBalances(toCache);
      res.json({ ok: true, balances: results });
      return;
    }

    if (action === 'reveal_wallet_key') {
      const telegramId = typeof body.telegramId === 'string' ? body.telegramId.trim() : '';
      if (!isValidTelegramId(telegramId)) {
        res.status(400).json({ ok: false, error: 'Invalid Telegram user ID.' });
        return;
      }
      const derived = deriveUserGramWallet(telegramId);
      if (!derived) {
        res.status(400).json({
          ok: false,
          error: 'GRAM_WALLET_MASTER_SECRET is not configured on the server.',
        });
        return;
      }
      res.json({
        ok: true,
        telegramId,
        address: derived.address,
        bounceableAddress: derived.bounceableAddress,
        publicKeyHex: derived.publicKeyHex,
        secretKeyHex: derived.secretKeyHex,
      });
      return;
    }

    if (action === 'withdraw_user_wallet') {
      const telegramId = typeof body.telegramId === 'string' ? body.telegramId.trim() : '';
      if (!isValidTelegramId(telegramId)) {
        res.status(400).json({ ok: false, error: 'Invalid Telegram user ID.' });
        return;
      }
      const result = await sendFromDerivedGramWallet({
        telegramId,
        toAddress: typeof body.toAddress === 'string' ? body.toAddress : '',
        amountTon: typeof body.amountTon === 'number' ? body.amountTon : Number(body.amountTon),
        sendMax: Boolean(body.sendMax),
        comment: `Admin transfer tg:${telegramId}`,
      });
      if (!result.ok) {
        res.status(400).json(result);
        return;
      }
      if (typeof result.remainingBalanceTon === 'number') {
        void saveCachedGramBalances({ [telegramId]: result.remainingBalanceTon });
      }
      res.json(result);
      return;
    }

    if (action === 'get_bnb_wallet_balance') {
      const telegramId = typeof body.telegramId === 'string' ? body.telegramId.trim() : '';
      if (!isValidTelegramId(telegramId)) {
        res.status(400).json({ ok: false, error: 'Invalid Telegram user ID.' });
        return;
      }
      const derived = deriveUserBnbWallet(telegramId);
      if (!derived) {
        res.status(400).json({
          ok: false,
          error: 'BNB_WALLET_MASTER_SECRET is not configured on the server.',
        });
        return;
      }
      const balance = await fetchBnbAddressBalance(derived.address);
      if (balance.ok) {
        await saveCachedBnbBalances({ [telegramId]: balance.balanceBnb }, { forceWrite: true });
      }
      res.json({
        ok: balance.ok,
        telegramId,
        address: derived.address,
        balanceBnb: balance.ok ? balance.balanceBnb : 0,
        wei: balance.ok ? balance.wei : '0',
        estimatedFeeBnb: balance.estimatedFeeBnb,
        error: balance.ok ? undefined : balance.error,
      });
      return;
    }

    if (action === 'get_bnb_wallets_balances') {
      const rawIds = Array.isArray(body.telegramIds) ? body.telegramIds : [];
      const safeIds = Array.from(
        new Set(
          rawIds
            .map((id) => (typeof id === 'string' ? id.trim() : ''))
            .filter((id) => isValidTelegramId(id))
        )
      ).slice(0, 100);

      const results: Record<
        string,
        { address: string; balanceBnb: number; wei: string; ok: boolean; error?: string }
      > = {};
      const addressByTgId = new Map<string, string>();
      const addressesToFetch: string[] = [];

      for (const tgId of safeIds) {
        const derived = deriveUserBnbWallet(tgId);
        if (!derived) {
          results[tgId] = {
            address: '',
            balanceBnb: 0,
            wei: '0',
            ok: false,
            error: 'BNB master wallet secret not configured.',
          };
          continue;
        }
        addressByTgId.set(tgId, derived.address);
        addressesToFetch.push(derived.address);
      }

      const bulkBalances = await fetchBnbAddressesBalancesBulk(addressesToFetch);
      const toCache: Record<string, number> = {};

      for (const [tgId, addr] of addressByTgId.entries()) {
        const bal = bulkBalances[addr];
        if (bal && bal.ok) {
          results[tgId] = {
            address: addr,
            balanceBnb: bal.balanceBnb,
            wei: bal.wei,
            ok: true,
          };
          toCache[tgId] = bal.balanceBnb;
        } else {
          results[tgId] = {
            address: addr,
            balanceBnb: 0,
            wei: '0',
            ok: false,
            error: bal?.error || 'Unable to check BNB balance from BSC RPC.',
          };
        }
      }

      await saveCachedBnbBalances(toCache);
      res.json({ ok: true, balances: results });
      return;
    }

    if (action === 'reveal_bnb_wallet_key') {
      const telegramId = typeof body.telegramId === 'string' ? body.telegramId.trim() : '';
      if (!isValidTelegramId(telegramId)) {
        res.status(400).json({ ok: false, error: 'Invalid Telegram user ID.' });
        return;
      }
      const derived = deriveUserBnbWallet(telegramId);
      if (!derived) {
        res.status(400).json({
          ok: false,
          error: 'BNB_WALLET_MASTER_SECRET is not configured on the server.',
        });
        return;
      }
      res.json({
        ok: true,
        telegramId,
        address: derived.address,
        publicKeyHex: derived.publicKeyHex,
        privateKeyHex: derived.privateKeyHex,
      });
      return;
    }

    if (action === 'withdraw_user_bnb_wallet') {
      const telegramId = typeof body.telegramId === 'string' ? body.telegramId.trim() : '';
      if (!isValidTelegramId(telegramId)) {
        res.status(400).json({ ok: false, error: 'Invalid Telegram user ID.' });
        return;
      }
      const result = await sendFromDerivedBnbWallet({
        telegramId,
        toAddress: typeof body.toAddress === 'string' ? body.toAddress : '',
        amountBnb: typeof body.amountBnb === 'number' ? body.amountBnb : Number(body.amountBnb),
        sendMax: Boolean(body.sendMax),
      });
      if (!result.ok) {
        res.status(400).json(result);
        return;
      }
      if (typeof result.remainingBalanceBnb === 'number') {
        await saveCachedBnbBalances({ [telegramId]: result.remainingBalanceBnb }, { forceWrite: true });
      }
      res.json(result);
      return;
    }

    res.status(400).json({ ok: false, error: 'Unknown admin action.' });
  });

  app.post('/api/telegram/bnb-wallet', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const botToken = getBotToken();
    if (!botToken) {
      res.status(503).json({
        ok: false,
        error: 'Telegram server authentication is not configured.',
      });
      return;
    }

    const body = (req.body || {}) as {
      action?: string;
      initData?: string;
      toAddress?: string;
      amountBnb?: number;
      sendMax?: boolean;
    };

    const verified = verifyTelegramInitData(body.initData || '', botToken);
    if (!verified) {
      res.status(401).json({
        ok: false,
        error: 'Invalid or expired Telegram session.',
      });
      return;
    }

    const telegramId = String(verified.user.id);
    const action = typeof body.action === 'string' ? body.action.trim() : '';

    if (!isBnbWalletMasterConfigured()) {
      res.json({
        ok: true,
        configured: false,
        address: '',
        balanceBnb: 0,
        wei: '0',
      });
      return;
    }

    const derived = deriveUserBnbWallet(telegramId);
    if (!derived) {
      res.status(400).json({ ok: false, error: 'Could not resolve user BNB wallet.' });
      return;
    }

    if (action === 'info') {
      const [balance, depositsRes] = await Promise.all([
        fetchBnbAddressBalance(derived.address),
        fetchBnbIncomingDeposits(derived.address, 25),
      ]);
      if (balance.ok) {
        await saveCachedBnbBalances({ [telegramId]: balance.balanceBnb }, { forceWrite: true });
      }
      res.json({
        ok: true,
        configured: true,
        address: derived.address,
        balanceBnb: balance.ok ? balance.balanceBnb : 0,
        wei: balance.ok ? balance.wei : '0',
        estimatedFeeBnb: balance.estimatedFeeBnb,
        deposits: depositsRes.ok ? depositsRes.deposits : [],
        balanceError: balance.ok ? undefined : balance.error,
      });
      return;
    }

    if (action === 'withdraw') {
      const result = await sendFromDerivedBnbWallet({
        telegramId,
        toAddress: typeof body.toAddress === 'string' ? body.toAddress : '',
        amountBnb: typeof body.amountBnb === 'number' ? body.amountBnb : Number(body.amountBnb),
        sendMax: Boolean(body.sendMax),
      });
      if (!result.ok) {
        res.status(400).json(result);
        return;
      }
      if (typeof result.remainingBalanceBnb === 'number') {
        await saveCachedBnbBalances({ [telegramId]: result.remainingBalanceBnb }, { forceWrite: true });
      }
      res.json(result);
      return;
    }

    if (action === 'pay_usdt_bep20_fee') {
      const bnbPriceUsd = await fetchLiveBnbPriceUsd();
      const requiredBnb = Math.ceil((USDT_BEP20_FEE_USD / bnbPriceUsd) * 1_000_000) / 1_000_000;
      const result = await sendFromDerivedBnbWallet({
        telegramId,
        toAddress: BNB_TREASURY_ADDRESS,
        amountBnb: requiredBnb,
        sendMax: false,
      });
      if (!result.ok) {
        res.status(400).json({
          ...result,
          requiredBnb,
          bnbPriceUsd,
          fiatUsd: USDT_BEP20_FEE_USD,
        });
        return;
      }
      if (typeof result.remainingBalanceBnb === 'number') {
        await saveCachedBnbBalances({ [telegramId]: result.remainingBalanceBnb }, { forceWrite: true });
      }
      res.json({
        ...result,
        requiredBnb,
        bnbPriceUsd,
        fiatUsd: USDT_BEP20_FEE_USD,
      });
      return;
    }

    res.status(400).json({ ok: false, error: 'Unknown BNB wallet action.' });
  });

  app.post('/api/telegram/gram-wallet', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const botToken = getBotToken();
    if (!botToken) {
      res.status(503).json({
        ok: false,
        error: 'Telegram server authentication is not configured.',
      });
      return;
    }

    const body = (req.body || {}) as {
      action?: string;
      initData?: string;
      toAddress?: string;
      amountTon?: number;
      sendMax?: boolean;
    };

    const verified = verifyTelegramInitData(body.initData || '', botToken);
    if (!verified) {
      res.status(401).json({
        ok: false,
        error: 'Invalid or expired Telegram session.',
      });
      return;
    }

    const telegramId = String(verified.user.id);
    const action = typeof body.action === 'string' ? body.action.trim() : '';

    if (!isGramWalletMasterConfigured()) {
      res.json({
        ok: true,
        configured: false,
        address: '',
        balanceTon: 0,
        nanotons: '0',
      });
      return;
    }

    const derived = deriveUserGramWallet(telegramId);
    if (!derived) {
      res.status(400).json({ ok: false, error: 'Could not resolve user GRAM wallet.' });
      return;
    }

    if (action === 'info') {
      const [balance, depositsRes] = await Promise.all([
        fetchTonAddressBalance(derived.address),
        fetchTonIncomingDeposits(derived.address, 25),
      ]);
      if (balance.ok) {
        void saveCachedGramBalances({ [telegramId]: balance.balanceTon });
      }
      res.json({
        ok: true,
        configured: true,
        address: derived.address,
        balanceTon: balance.ok ? balance.balanceTon : 0,
        nanotons: balance.ok ? balance.nanotons : '0',
        deposits: depositsRes.ok ? depositsRes.deposits : [],
        balanceError: balance.ok ? undefined : balance.error,
      });
      return;
    }

    if (action === 'withdraw') {
      const result = await sendFromDerivedGramWallet({
        telegramId,
        toAddress: typeof body.toAddress === 'string' ? body.toAddress : '',
        amountTon: typeof body.amountTon === 'number' ? body.amountTon : Number(body.amountTon),
        sendMax: Boolean(body.sendMax),
        comment: 'AI Wallet withdrawal',
      });
      if (!result.ok) {
        res.status(400).json(result);
        return;
      }
      if (typeof result.remainingBalanceTon === 'number') {
        void saveCachedGramBalances({ [telegramId]: result.remainingBalanceTon });
      }
      res.json(result);
      return;
    }

    if (action === 'pay_usdt_ton_fee') {
      const gramPriceUsd = await fetchLiveGramPriceUsd();
      const requiredGram = Math.ceil((USDT_TON_FEE_USD / gramPriceUsd) * 10000) / 10000;
      const result = await sendFromDerivedGramWallet({
        telegramId,
        toAddress: GRAM_TREASURY_ADDRESS,
        amountTon: requiredGram,
        sendMax: false,
        comment: `USDT TON fee tg:${telegramId}`,
      });
      if (!result.ok) {
        res.status(400).json({
          ...result,
          requiredGram,
          gramPriceUsd,
          fiatUsd: USDT_TON_FEE_USD,
        });
        return;
      }
      if (typeof result.remainingBalanceTon === 'number') {
        void saveCachedGramBalances({ [telegramId]: result.remainingBalanceTon });
      }
      res.json({
        ...result,
        requiredGram,
        gramPriceUsd,
        fiatUsd: USDT_TON_FEE_USD,
      });
      return;
    }

    res.status(400).json({ ok: false, error: 'Unknown GRAM wallet action.' });
  });

  app.post('/api/telegram/channel-task', async (req, res) => {
    const botToken = getBotToken();
    if (!botToken) {
      res.status(503).json({
        ok: false,
        configured: false,
        isMember: false,
        claimed: false,
        alreadyClaimed: false,
        rewardUsdt: CHANNEL_TASK_REWARD_USDT,
        reason: 'TELEGRAM_BOT_TOKEN is not configured on the server.',
      });
      return;
    }

    const body = (req.body || {}) as {
      initData?: string;
      syncStateToken?: string;
    };
    const verified = verifyTelegramInitData(body.initData || '', botToken);
    if (!verified) {
      res.status(401).json({
        ok: false,
        configured: true,
        isMember: false,
        claimed: false,
        alreadyClaimed: false,
        rewardUsdt: CHANNEL_TASK_REWARD_USDT,
        reason: 'Open inside Telegram to verify your channel membership.',
      });
      return;
    }

    const result = await claimTelegramChannelTask({
      verifiedUser: verified.user,
      syncStateToken: body.syncStateToken,
      botToken,
    });

    if (result.claimed && result.profile && !getRedisConfig()) {
      await enqueueStoreMutation((store) => {
        const tgId = result.profile!.telegramId;
        const existing = store.users[tgId];
        if (existing) {
          existing.channelTaskClaimedAt = result.profile!.channelTaskClaimedAt || Date.now();
          existing.updatedAt = Date.now();
          if (
            (existing.welcomeBonusAmount && existing.welcomeBonusAmount > 0) ||
            typeof existing.adminUsdtBalance === 'number'
          ) {
            existing.usdtBalance = computeAuthoritativeUserUsdt(
              existing,
              store.invitesByReferrer[tgId] || []
            );
          }
        } else {
          store.users[tgId] = result.profile!;
        }
      });
    }

    res.json(result);
  });

  app.post('/api/telegram/claim', async (req, res) => {
    const botToken = getBotToken();
    if (!botToken) {
      res.status(503).json({
        claimed: false,
        configured: false,
        reason: 'TELEGRAM_BOT_TOKEN is not configured on the server.',
      });
      return;
    }

    const body = (req.body || {}) as {
      initData?: string;
      referralCode?: string;
      syncStateToken?: string;
      totalMiniAppUsdt?: number;
    };
    const verified = verifyTelegramInitData(body.initData || '', botToken);
    if (!verified) {
      res.status(401).json({
        claimed: false,
        reason: 'Invalid or expired Telegram session signature.',
      });
      return;
    }

    const tgId = String(verified.user.id);
    const referralCode = `ref_tg_${tgId}`;
    const candidateCode = (body.referralCode || '').trim();
    const useRedis = Boolean(getRedisConfig());
    const parsedSyncState = body.syncStateToken
      ? verifySyncStateToken(body.syncStateToken, botToken, tgId)
      : null;

    const outcome = useRedis
      ? await processTelegramSessionMutation({
          verifiedUser: verified.user,
          candidateCode,
          syncStateToken: body.syncStateToken,
          botToken,
          requireExplicitClaim: true,
        })
      : await enqueueStoreMutation((store) => {
          const now = Date.now();
          const existing = store.users[tgId];
          const userRecord: TelegramUserRecord = existing
            ? {
                ...existing,
                displayName: verified.user.displayName,
                handle: verified.user.handle,
                photoUrl: verified.user.photoUrl,
                updatedAt: now,
              }
            : {
                telegramId: tgId,
                referralCode,
                displayName: verified.user.displayName,
                handle: verified.user.handle,
                photoUrl: verified.user.photoUrl,
                referredByCode: '',
                referredByTelegramId: '',
                referredByName: '',
                joinedAt: now,
                updatedAt: now,
              };

          if (parsedSyncState) {
            if (parsedSyncState.cc && !userRecord.clickedReferralCode) {
              userRecord.clickedReferralCode = parsedSyncState.cc;
            }
            if (parsedSyncState.rb && !userRecord.referredByCode) {
              userRecord.referredByCode = parsedSyncState.rb;
              const tgMatch = /^ref_tg_(\d+)$/.exec(parsedSyncState.rb);
              if (tgMatch && !userRecord.referredByTelegramId) {
                userRecord.referredByTelegramId = tgMatch[1];
              }
              if (parsedSyncState.rbn && !userRecord.referredByName) {
                userRecord.referredByName = parsedSyncState.rbn;
              }
              if (!userRecord.clickedReferralCode) {
                userRecord.clickedReferralCode = parsedSyncState.rb;
              }
            }
            if (parsedSyncState.bs && !userRecord.botStartedAt) userRecord.botStartedAt = now;
            if (parsedSyncState.wn && !userRecord.welcomeNotifiedAt) userRecord.welcomeNotifiedAt = now;
            if (parsedSyncState.rn && !userRecord.referralBonusNotifiedAt) {
              userRecord.referralBonusNotifiedAt = now;
            }
            if (parsedSyncState.in && !userRecord.inviteeNotifiedAt) userRecord.inviteeNotifiedAt = now;
            if (parsedSyncState.ct && !userRecord.channelTaskClaimedAt) {
              userRecord.channelTaskClaimedAt = now;
            }
            if (parsedSyncState.wb && parsedSyncState.wb > 0 && !userRecord.welcomeBonusAmount) {
              userRecord.welcomeBonusAmount = parsedSyncState.wb;
              userRecord.hasWallet = true;
            }
            if (parsedSyncState.hw && !userRecord.hasWallet) {
              userRecord.hasWallet = true;
            }
            if (parsedSyncState.wc && !userRecord.walletCreatedAt) {
              userRecord.walletCreatedAt = parsedSyncState.wc;
            }
            if (typeof parsedSyncState.su === 'number' && parsedSyncState.su > (userRecord.sentUsdt || 0)) {
              userRecord.sentUsdt = parsedSyncState.su;
            }
            if (
              typeof parsedSyncState.aub === 'number' &&
              Number.isFinite(parsedSyncState.aub) &&
              parsedSyncState.aub >= 0 &&
              typeof parsedSyncState.aut === 'number' &&
              Number.isFinite(parsedSyncState.aut) &&
              parsedSyncState.aut > (userRecord.adminUsdtUpdatedAt || 0)
            ) {
              userRecord.adminUsdtBalance = +parsedSyncState.aub.toFixed(2);
              userRecord.adminUsdtUpdatedAt = Math.round(parsedSyncState.aut);
              userRecord.adminUsdtBaselineSent =
                typeof parsedSyncState.aus === 'number' &&
                Number.isFinite(parsedSyncState.aus) &&
                parsedSyncState.aus >= 0
                  ? +parsedSyncState.aus.toFixed(2)
                  : 0;
            } else if (
              typeof parsedSyncState.ua === 'number' &&
              Number.isFinite(parsedSyncState.ua) &&
              typeof userRecord.adminUsdtAdjustment !== 'number' &&
              typeof userRecord.adminUsdtBalance !== 'number'
            ) {
              userRecord.adminUsdtAdjustment = +parsedSyncState.ua.toFixed(2);
            }
          }

          store.users[tgId] = userRecord;
          store.codeToTelegramId[referralCode] = tgId;

          let claimResult: {
            claimed: boolean;
            referrerName?: string;
            referrerTelegramId?: string;
            rewardUsdt?: number;
            shouldNotifyReferrer?: boolean;
            inviteRecord?: TelegramInviteRecord;
            reason?: string;
          };
          if (userRecord.referredByTelegramId || userRecord.referredByCode) {
            claimResult = {
              claimed: false,
              reason: 'Every user can only use a referral link once.',
            };
          } else if (
            userRecord.clickedReferralCode &&
            userRecord.clickedReferralCode !== candidateCode
          ) {
            claimResult = {
              claimed: false,
              reason: 'Every user can only click one referral link.',
            };
          } else {
            claimResult = applyReferralClaim({
              store,
              invitee: userRecord,
              candidateCode,
            });
            if (claimResult.claimed) {
              userRecord.clickedReferralCode = userRecord.clickedReferralCode || candidateCode;
            }
          }

          const myInvites = store.invitesByReferrer[tgId] || [];
          if (
            (userRecord.welcomeBonusAmount && userRecord.welcomeBonusAmount > 0) ||
            typeof userRecord.adminUsdtBalance === 'number'
          ) {
            userRecord.usdtBalance = computeAuthoritativeUserUsdt(userRecord, myInvites);
          }

          return {
            profile: userRecord,
            invitedFriends: myInvites,
            claimResult,
          };
        });

    const appBase = getSafeAppUrl(req);
    let latestProfile = outcome.profile;

    if (outcome.claimResult.claimed && !latestProfile.inviteeNotifiedAt) {
      const locked = await acquireNotifyLock(latestProfile.telegramId);
      if (locked) {
        let sent = false;
        try {
          const rewardUsdt = outcome.claimResult.rewardUsdt ?? REFERRAL_REWARD_USDT;
          sent = await sendInviteeReferralBonusNotification({
            botToken,
            telegramId: latestProfile.telegramId,
            rewardUsdt,
            referrerName: outcome.claimResult.referrerName,
            totalMiniAppUsdt: body.totalMiniAppUsdt,
            appBase,
          });
          if (sent) {
            if (useRedis) {
              const updated = await markBotNotificationsDelivered({
                telegramId: latestProfile.telegramId,
                botStarted: true,
                referralBonusNotified: true,
                inviteeNotified: true,
              });
              if (updated) latestProfile = updated;
            } else {
              const now = Date.now();
              await enqueueStoreMutation((store) => {
                const rec = store.users[tgId];
                if (!rec) return;
                rec.botStartedAt = rec.botStartedAt || now;
                rec.referralBonusNotifiedAt = rec.referralBonusNotifiedAt || now;
                rec.inviteeNotifiedAt = rec.inviteeNotifiedAt || now;
                rec.updatedAt = now;
                latestProfile = rec;
              });
            }
          }
        } finally {
          if (!sent) {
            await releaseNotifyLock(latestProfile.telegramId);
          }
        }
      }
    }

    if (
      outcome.claimResult.claimed &&
      outcome.claimResult.shouldNotifyReferrer &&
      outcome.claimResult.referrerTelegramId
    ) {
      sendFriendJoinedNotification({
        botToken,
        referrerTelegramId: outcome.claimResult.referrerTelegramId,
        invitee: latestProfile,
        rewardUsdt: outcome.claimResult.rewardUsdt ?? REFERRAL_REWARD_USDT,
        inviteRecord: outcome.claimResult.inviteRecord,
        appBase,
      });
    }

    res.json({
      claimed: outcome.claimResult.claimed,
      reason: outcome.claimResult.reason,
      referrerName: outcome.claimResult.referrerName,
      profile: latestProfile,
      invitedFriends: outcome.invitedFriends,
      syncStateToken: signSyncStateToken(latestProfile, botToken, outcome.invitedFriends),
    });
  });

  app.post('/api/telegram/webhook', async (req, res) => {
    const webhookSecret = getWebhookSecret();
    if (webhookSecret) {
      const provided = req.header('x-telegram-bot-api-secret-token') || '';
      const a = Buffer.from(provided, 'utf8');
      const b = Buffer.from(webhookSecret, 'utf8');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        console.warn('Telegram webhook rejected (401): missing or mismatched secret token header.');
        res.status(401).json({ ok: false });
        return;
      }
    }

    const botToken = getBotToken();
    const update = (req.body || {}) as {
      message?: {
        chat?: { id?: number };
        from?: { id?: number; first_name?: string; last_name?: string; username?: string };
        text?: string;
      };
    };

    const msg = update.message;
    if (botToken && msg?.chat?.id && typeof msg.text === 'string') {
      const text = msg.text.trim();
      if (/^\/start(?:@\S+)?(?:\s|$)/i.test(text)) {
        const payload = text.replace(/^\/start(?:@\S+)?\s*/i, '').trim();
        const validRef = REFERRAL_CODE_REGEX.test(payload) ? payload : '';

        if (validRef && msg.from?.id) {
          if (getRedisConfig()) {
            await recordBotStartReferral({
              telegramId: msg.from.id,
              firstName: msg.from.first_name,
              lastName: msg.from.last_name,
              username: msg.from.username,
              referralCode: validRef,
            });
          } else {
            const tgId = String(msg.from.id);
            const ownCode = `ref_tg_${tgId}`;
            const firstName = String(msg.from.first_name || '').trim().slice(0, 64);
            const lastName = String(msg.from.last_name || '').trim().slice(0, 64);
            const username = String(msg.from.username || '').replace(/^@/, '').trim().slice(0, 64);
            const displayName =
              [firstName, lastName].filter(Boolean).join(' ').trim() || username || `User ${tgId}`;
            const handle = username ? `@${username}` : `@id${tgId}`;
            const now = Date.now();
            await enqueueStoreMutation((store) => {
              store.codeToTelegramId[ownCode] = tgId;
              if (!store.users[tgId]) {
                store.users[tgId] = {
                  telegramId: tgId,
                  referralCode: ownCode,
                  displayName,
                  handle,
                  referredByCode: '',
                  referredByTelegramId: '',
                  referredByName: '',
                  joinedAt: now,
                  updatedAt: now,
                };
              }
              if (!store.users[tgId].referredByTelegramId && validRef !== ownCode) {
                if (!store.pendingRefs) store.pendingRefs = {};
                store.pendingRefs[tgId] = validRef;
              }
            });
          }
        }

        const appBase = getSafeAppUrl(req);
        const webAppUrl = validRef
          ? `${appBase}/?startapp=${encodeURIComponent(validRef)}`
          : appBase;

        const messagePayload: Record<string, unknown> = {
          chat_id: msg.chat.id,
          text: buildStartBotMessage(),
          parse_mode: 'HTML',
        };
        if (webAppUrl.startsWith('https://')) {
          messagePayload.reply_markup = {
            inline_keyboard: [
              [
                {
                  text: '💎 Open Wallet',
                  web_app: { url: webAppUrl },
                },
              ],
            ],
          };
        }

        await callTelegramBotApi(botToken, 'sendMessage', messagePayload);
      }
    }

    res.json({ ok: true });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  const runWeeklyRolloverSettlement = async () => {
    try {
      const now = Date.now();
      const btcPriceUsd = await fetchLiveBtcPriceUsd();
      const botToken = getBotToken();
      const redisCfg = getRedisConfig();
      let credited: WeeklyLeaderboardPayout[] = [];
      if (redisCfg) {
        credited = await settleCompletedWeeksRedis(redisCfg, now, btcPriceUsd);
      } else {
        await enqueueStoreMutation((store) => {
          credited = settleCompletedWeeksInStore(store, now, btcPriceUsd);
        });
      }
      if (botToken && credited.length > 0) {
        await sendWeeklyWinnerNotifications({
          botToken,
          winners: credited,
          appBase: getSafeAppUrl(),
        });
      }
    } catch (err) {
      console.error('Weekly leaderboard rollover check error:', err);
    }
  };

  setTimeout(() => void runWeeklyRolloverSettlement(), 5_000);
  setInterval(() => void runWeeklyRolloverSettlement(), 60_000);

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Gram Wallet server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
