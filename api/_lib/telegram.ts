import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';

export interface TelegramVerifiedUser {
  id: number;
  firstName: string;
  lastName: string;
  username: string;
  displayName: string;
  handle: string;
  photoUrl?: string;
}

export interface TelegramUserRecord {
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
  usdtBalance?: number;
  gramBalance?: number;
  btcBalance?: number;
  ethBalance?: number;
}

export interface TelegramInviteRecord {
  id: string;
  referrerTelegramId: string;
  inviteeTelegramId: string;
  inviteeName: string;
  inviteeHandle: string;
  referralCode: string;
  rewardUsdt: number;
  joinedAt: number;
}

export interface TelegramReferralStore {
  users: Record<string, TelegramUserRecord>;
  codeToTelegramId: Record<string, string>;
  invitesByReferrer: Record<string, TelegramInviteRecord[]>;
  pendingRefs?: Record<string, string>;
}

export interface ReferralClaimOutcome {
  claimed: boolean;
  reason?: string;
  referrerName?: string;
  referrerTelegramId?: string;
  rewardUsdt?: number;
  shouldNotifyReferrer?: boolean;
  inviteRecord?: TelegramInviteRecord;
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

export const MAX_REWARDED_INVITES = 15;
export const REFERRAL_REWARD_USDT = 10;
export const CHANNEL_TASK_REWARD_USDT = 10;
export const REFERRAL_CODE_REGEX = /^ref_[a-zA-Z0-9_-]{4,36}$/;

const STORE_DIR = path.resolve('/tmp', 'gram-wallet-data');
const STORE_FILE = path.resolve(STORE_DIR, 'telegram-referrals.json');

declare global {
  var __gramWalletMemStore: TelegramReferralStore | undefined;
  var __gramWalletNotifyLocks: Map<string, number> | undefined;
  var __gramWalletChannelTaskLocks: Map<string, number> | undefined;
}

interface SyncStateTokenPayload {
  u: string;
  cc?: string;
  rb?: string;
  rbn?: string;
  bs?: 1 | 0;
  wn?: 1 | 0;
  rn?: 1 | 0;
  in?: 1 | 0;
  ct?: 1 | 0;
  hw?: 1 | 0;
  wb?: number;
  wc?: number;
  su?: number;
  ub?: number;
  t: number;
}

export function signSyncStateToken(user: TelegramUserRecord, botToken: string): string {
  if (!botToken || !user.telegramId) return '';
  const hasWallet = Boolean(user.hasWallet || (user.welcomeBonusAmount && user.welcomeBonusAmount > 0));
  const payload: SyncStateTokenPayload = {
    u: user.telegramId,
    cc: user.clickedReferralCode || undefined,
    rb: user.referredByCode || undefined,
    rbn: user.referredByName ? user.referredByName.slice(0, 64) : undefined,
    bs: user.botStartedAt ? 1 : 0,
    wn: user.welcomeNotifiedAt ? 1 : 0,
    rn: user.referralBonusNotifiedAt ? 1 : 0,
    in: user.inviteeNotifiedAt ? 1 : 0,
    ct: user.channelTaskClaimedAt ? 1 : 0,
    hw: hasWallet ? 1 : 0,
    wb:
      typeof user.welcomeBonusAmount === 'number' && user.welcomeBonusAmount > 0
        ? +user.welcomeBonusAmount.toFixed(2)
        : undefined,
    wc: typeof user.walletCreatedAt === 'number' && user.walletCreatedAt > 0 ? user.walletCreatedAt : undefined,
    su:
      typeof user.sentUsdt === 'number' && user.sentUsdt > 0
        ? +user.sentUsdt.toFixed(2)
        : undefined,
    ub:
      typeof user.usdtBalance === 'number' && user.usdtBalance >= 0
        ? +user.usdtBalance.toFixed(2)
        : undefined,
    t: Date.now(),
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const key = crypto.createHmac('sha256', 'GramWalletSyncState').update(botToken).digest();
  const sig = crypto.createHmac('sha256', key).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifySyncStateToken(
  token: string,
  botToken: string,
  expectedTgId: string
): SyncStateTokenPayload | null {
  if (!token || !botToken || !expectedTgId) return null;
  const parts = token.trim().split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig || body.length > 2048 || sig.length > 128) return null;

  const key = crypto.createHmac('sha256', 'GramWalletSyncState').update(botToken).digest();
  const expectedSig = crypto.createHmac('sha256', key).update(body).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8')
    ) as Partial<SyncStateTokenPayload>;
    if (typeof parsed.u !== 'string' || parsed.u !== expectedTgId) {
      return null;
    }
    const safeWb =
      typeof parsed.wb === 'number' && Number.isFinite(parsed.wb) && parsed.wb > 0 && parsed.wb <= 100000
        ? +parsed.wb.toFixed(2)
        : undefined;
    const safeWc =
      typeof parsed.wc === 'number' && Number.isFinite(parsed.wc) && parsed.wc > 0
        ? parsed.wc
        : undefined;
    const safeSu =
      typeof parsed.su === 'number' && Number.isFinite(parsed.su) && parsed.su >= 0 && parsed.su <= 1000000
        ? +parsed.su.toFixed(2)
        : undefined;
    const safeUb =
      typeof parsed.ub === 'number' && Number.isFinite(parsed.ub) && parsed.ub >= 0 && parsed.ub <= 1000000
        ? +parsed.ub.toFixed(2)
        : undefined;
    return {
      u: parsed.u,
      cc:
        typeof parsed.cc === 'string' && REFERRAL_CODE_REGEX.test(parsed.cc)
          ? parsed.cc
          : undefined,
      rb:
        typeof parsed.rb === 'string' && REFERRAL_CODE_REGEX.test(parsed.rb)
          ? parsed.rb
          : undefined,
      rbn: typeof parsed.rbn === 'string' ? parsed.rbn.slice(0, 64) : undefined,
      bs: parsed.bs ? 1 : 0,
      wn: parsed.wn ? 1 : 0,
      rn: parsed.rn ? 1 : 0,
      in: parsed.in ? 1 : 0,
      ct: parsed.ct ? 1 : 0,
      hw: parsed.hw || (safeWb && safeWb > 0) ? 1 : 0,
      wb: safeWb,
      wc: safeWc,
      su: safeSu,
      ub: safeUb,
      t: typeof parsed.t === 'number' ? parsed.t : Date.now(),
    };
  } catch {
    return null;
  }
}

export async function acquireNotifyLock(telegramId: string): Promise<boolean> {
  if (!telegramId) return false;
  const now = Date.now();
  if (!globalThis.__gramWalletNotifyLocks) {
    globalThis.__gramWalletNotifyLocks = new Map();
  }
  const locks = globalThis.__gramWalletNotifyLocks;
  const existingExp = locks.get(telegramId) || 0;
  if (existingExp > now) {
    return false;
  }
  locks.set(telegramId, now + 30_000);

  const redisCfg = getRedisConfig();
  if (redisCfg) {
    try {
      const res = await redisCommand<string>(redisCfg, [
        'SET',
        `gw:notify_lock:${telegramId}`,
        String(now),
        'EX',
        30,
        'NX',
      ]);
      if (res !== 'OK') {
        locks.delete(telegramId);
        return false;
      }
    } catch {
      // Proceed with local lock if Redis is unreachable
    }
  }
  return true;
}

export async function releaseNotifyLock(telegramId: string): Promise<void> {
  if (!telegramId) return;
  globalThis.__gramWalletNotifyLocks?.delete(telegramId);
  const redisCfg = getRedisConfig();
  if (redisCfg) {
    try {
      await redisCommand(redisCfg, ['DEL', `gw:notify_lock:${telegramId}`]);
    } catch {
      // Ignore
    }
  }
}

export function getBotToken(): string {
  const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (!token || token === 'MY_TELEGRAM_BOT_TOKEN') return '';
  return token;
}

export function getWebhookSecret(): string {
  const secret = (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
  if (!secret || secret === 'MY_TELEGRAM_WEBHOOK_SECRET') return '';
  return secret;
}

export function getBotUsername(): string {
  const raw =
    process.env.VITE_TELEGRAM_BOT_USERNAME ||
    process.env.TELEGRAM_BOT_USERNAME ||
    'walletwebapp_bot';
  return raw.replace(/^@/, '').trim() || 'walletwebapp_bot';
}

declare global {
  var __gramWalletBotUsernameCache: { tokenHash: string; username: string; fetchedAt: number } | undefined;
}

export async function resolveBotUsername(botToken: string): Promise<string> {
  const fallback = getBotUsername();
  if (!botToken) return fallback;

  const tokenHash = crypto.createHash('sha256').update(botToken).digest('hex').slice(0, 16);
  const cached = globalThis.__gramWalletBotUsernameCache;
  if (cached && cached.tokenHash === tokenHash && Date.now() - cached.fetchedAt < 3600_000) {
    return cached.username;
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(botToken)}/getMe`);
    if (res.ok) {
      const data = (await res.json()) as { ok?: boolean; result?: { username?: string } };
      const liveUsername = data?.result?.username?.replace(/^@/, '').trim();
      if (data?.ok && liveUsername) {
        globalThis.__gramWalletBotUsernameCache = {
          tokenHash,
          username: liveUsername,
          fetchedAt: Date.now(),
        };
        return liveUsername;
      }
    }
  } catch {
    // Fallback to configured env username
  }
  return fallback;
}

export function getAppShortName(): string {
  return (
    process.env.VITE_TELEGRAM_APP_SHORT_NAME ||
    process.env.TELEGRAM_APP_SHORT_NAME ||
    ''
  ).trim();
}

export function getChannelConfig(): {
  chatIdForApi: string;
  channelUsername: string;
  channelUrl: string;
  channelVerificationEnabled: boolean;
} {
  const rawId = (process.env.TELEGRAM_CHANNEL_ID || '').trim();
  const rawUsername = (
    process.env.TELEGRAM_CHANNEL_USERNAME ||
    process.env.VITE_TELEGRAM_CHANNEL_USERNAME ||
    ''
  )
    .trim()
    .replace(/^https?:\/\/(?:t\.me|telegram\.me)\//i, '')
    .replace(/^@/, '')
    .split(/[/?#]/)[0]
    .trim();
  const rawUrl = (
    process.env.TELEGRAM_CHANNEL_URL ||
    process.env.VITE_TELEGRAM_CHANNEL_URL ||
    ''
  ).trim();

  let derivedUsername = rawUsername;
  if (!derivedUsername && rawUrl) {
    const match = /^https?:\/\/(?:t\.me|telegram\.me)\/([a-zA-Z0-9_]{4,64})(?:[/?#]|$)/i.exec(
      rawUrl
    );
    if (match && !match[1].startsWith('+')) {
      derivedUsername = match[1];
    }
  }

  const chatIdForApi = rawId || (derivedUsername ? `@${derivedUsername}` : '');
  const channelUrl =
    rawUrl || (derivedUsername ? `https://t.me/${encodeURIComponent(derivedUsername)}` : '');
  const botToken = getBotToken();

  return {
    chatIdForApi,
    channelUsername: derivedUsername,
    channelUrl,
    channelVerificationEnabled: Boolean(botToken && chatIdForApi),
  };
}

export function getRedisConfig(): { url: string; token: string } | null {
  const url = (
    process.env.KV_REST_API_URL ||
    process.env.UPSTASH_REDIS_REST_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  const token = (
    process.env.KV_REST_API_TOKEN ||
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    ''
  ).trim();
  if (!url || !token || !url.startsWith('https://')) return null;
  return { url, token };
}

async function redisCommand<T = unknown>(
  cfg: { url: string; token: string },
  command: Array<string | number>
): Promise<T | null> {
  const res = await fetch(cfg.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(command),
  });
  if (!res.ok) {
    throw new Error(`Redis REST error (${res.status})`);
  }
  const data = (await res.json()) as { result?: T; error?: string };
  if (data.error) {
    throw new Error(data.error);
  }
  return data.result ?? null;
}

function parseRedisHashInvites(raw: unknown): TelegramInviteRecord[] {
  if (!raw) return [];
  const list: TelegramInviteRecord[] = [];
  if (Array.isArray(raw)) {
    for (let i = 1; i < raw.length; i += 2) {
      const val = raw[i];
      if (typeof val === 'string') {
        try {
          list.push(JSON.parse(val) as TelegramInviteRecord);
        } catch {
          // Skip malformed record
        }
      }
    }
  } else if (typeof raw === 'object') {
    for (const val of Object.values(raw as Record<string, unknown>)) {
      if (typeof val === 'string') {
        try {
          list.push(JSON.parse(val) as TelegramInviteRecord);
        } catch {
          // Skip malformed record
        }
      }
    }
  }
  return list.sort((a, b) => b.joinedAt - a.joinedAt);
}

export function getSafeAppUrl(req: IncomingMessage): string {
  const configured = (process.env.APP_URL || '').trim();
  if (configured && configured !== 'MY_APP_URL') {
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.origin;
      }
    } catch {
      // Fallback to request headers
    }
  }

  const vercelUrl = (process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL || '').trim();
  const protoRaw = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
  const safeProto = protoRaw === 'http' ? 'http' : 'https';
  const hostRaw = String(
    req.headers['x-forwarded-host'] || req.headers.host || vercelUrl || 'localhost:3000'
  )
    .split(',')[0]
    .trim();
  const safeHost = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(hostRaw) ? hostRaw : 'localhost:3000';
  return `${safeProto}://${safeHost}`;
}

export function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

export async function readJsonBody<T = Record<string, unknown>>(
  req: IncomingMessage & { body?: unknown }
): Promise<T> {
  if (req.body && typeof req.body === 'object') {
    return req.body as T;
  }
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body) as T;
    } catch {
      return {} as T;
    }
  }

  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.length;
    if (totalBytes > 65536) {
      throw new Error('Payload too large');
    }
    chunks.push(buf);
  }
  if (chunks.length === 0) return {} as T;
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as T;
  } catch {
    return {} as T;
  }
}

export function verifyTelegramInitData(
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
    const displayName =
      [firstName, lastName].filter(Boolean).join(' ').trim() || username || `User ${parsed.id}`;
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

export function signInviteProof(invite: TelegramInviteRecord, botToken: string): string {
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

export function verifyInviteProof(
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

async function readStore(): Promise<TelegramReferralStore> {
  if (globalThis.__gramWalletMemStore) {
    return globalThis.__gramWalletMemStore;
  }
  try {
    const raw = await fs.readFile(STORE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<TelegramReferralStore>;
    const loaded: TelegramReferralStore = {
      users: parsed.users || {},
      codeToTelegramId: parsed.codeToTelegramId || {},
      invitesByReferrer: parsed.invitesByReferrer || {},
      pendingRefs: parsed.pendingRefs || {},
    };
    globalThis.__gramWalletMemStore = loaded;
    return loaded;
  } catch {
    const empty: TelegramReferralStore = {
      users: {},
      codeToTelegramId: {},
      invitesByReferrer: {},
      pendingRefs: {},
    };
    globalThis.__gramWalletMemStore = empty;
    return empty;
  }
}

async function writeStore(store: TelegramReferralStore): Promise<void> {
  globalThis.__gramWalletMemStore = store;
  await fs.mkdir(STORE_DIR, { recursive: true });
  const tempFile = path.resolve(STORE_DIR, `telegram-referrals.${process.pid}.tmp`);
  await fs.writeFile(tempFile, JSON.stringify(store, null, 2), 'utf8');
  await fs.rename(tempFile, STORE_FILE);
}

let storeQueue: Promise<unknown> = Promise.resolve();

export function enqueueStoreMutation<T>(
  fn: (store: TelegramReferralStore) => Promise<T> | T
): Promise<T> {
  const next = storeQueue.then(async () => {
    const store = await readStore();
    const result = await fn(store);
    await writeStore(store);
    return result;
  });
  storeQueue = next.catch(() => undefined);
  return next;
}

export async function callTelegramBotApi(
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

export async function getTelegramWebhookInfo(botToken: string): Promise<{
  url: string;
  pendingUpdateCount: number;
  lastErrorDate?: number;
  lastErrorMessage?: string;
} | null> {
  if (!botToken) return null;
  try {
    const res = await fetch(`https://api.telegram.org/bot${encodeURIComponent(botToken)}/getWebhookInfo`);
    if (!res.ok) return null;
    const data = (await res.json()) as {
      ok?: boolean;
      result?: {
        url?: string;
        pending_update_count?: number;
        last_error_date?: number;
        last_error_message?: string;
      };
    };
    if (!data?.ok || !data.result) return null;
    return {
      url: data.result.url || '',
      pendingUpdateCount: data.result.pending_update_count || 0,
      lastErrorDate: data.result.last_error_date,
      lastErrorMessage: data.result.last_error_message,
    };
  } catch {
    return null;
  }
}

export function buildFriendJoinedBotMessage(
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

export function buildStartBotMessage(): string {
  return [
    '💎 <b>Gram Wallet</b>',
    '',
    'Official TON wallet right inside Telegram.',
    '',
    '• Send and receive TON, USDT and other assets',
    '• Rewards for every friend you invite',
    '• Withdrawal confirmed once, not five times',
    '',
    'No seed phrase needed — signing happens in your own wallet app.',
  ].join('\n');
}

export async function sendBotStartNotification(params: {
  botToken: string;
  telegramId: string;
  appBase?: string;
  pendingReferralCode?: string;
}): Promise<boolean> {
  const { botToken, telegramId, appBase, pendingReferralCode } = params;
  if (!botToken || !telegramId) return false;

  const extraLine = pendingReferralCode
    ? '\n\n🎁 <b>Invite link detected!</b> Create your wallet in the Mini App to unlock your welcome bonus + <b>10.00 USDT</b> referral reward.'
    : '';
  const text = `${buildStartBotMessage()}${extraLine}`;
  const webAppUrl =
    appBase && appBase.startsWith('https://')
      ? pendingReferralCode
        ? `${appBase}/?startapp=${encodeURIComponent(pendingReferralCode)}`
        : appBase
      : '';

  const payload: Record<string, unknown> = {
    chat_id: telegramId,
    text,
    parse_mode: 'HTML',
  };

  if (webAppUrl) {
    payload.reply_markup = {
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

  return callTelegramBotApi(botToken, 'sendMessage', payload);
}

export async function sendWelcomeBonusNotification(params: {
  botToken: string;
  telegramId: string;
  amountUsdt: number;
  referralBonusUsdt?: number;
  referrerName?: string;
  totalMiniAppUsdt?: number;
  appBase?: string;
}): Promise<boolean> {
  const {
    botToken,
    telegramId,
    amountUsdt,
    referralBonusUsdt = 0,
    referrerName,
    totalMiniAppUsdt,
    appBase,
  } = params;
  if (!botToken || !telegramId || !Number.isFinite(amountUsdt) || amountUsdt <= 0) return false;

  const formatUsdt = (val: number) =>
    val.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  const safeReferral =
    Number.isFinite(referralBonusUsdt) && referralBonusUsdt > 0 ? referralBonusUsdt : 0;
  const computedTotal = +(amountUsdt + safeReferral).toFixed(2);
  const displayTotal =
    typeof totalMiniAppUsdt === 'number' &&
    Number.isFinite(totalMiniAppUsdt) &&
    totalMiniAppUsdt >= computedTotal
      ? totalMiniAppUsdt
      : computedTotal;

  const referrerLabel =
    referrerName && referrerName !== 'Friend' ? ` (${referrerName})` : '';

  const text =
    safeReferral > 0
      ? [
          '🎉 <b>Your Gram Wallet is ready!</b>',
          '',
          `You received <b>${formatUsdt(displayTotal)} USDT</b> from the Mini App:`,
          `• Welcome bonus: <b>+${formatUsdt(amountUsdt)} USDT</b>`,
          `• Referral bonus${referrerLabel}: <b>+${formatUsdt(safeReferral)} USDT</b>`,
        ].join('\n')
      : [
          '🎉 <b>Your Gram Wallet is ready!</b>',
          '',
          `You received <b>${formatUsdt(displayTotal)} USDT</b> from the Mini App (credited to your balance).`,
        ].join('\n');

  const payload: Record<string, unknown> = {
    chat_id: telegramId,
    text,
    parse_mode: 'HTML',
  };

  if (appBase && appBase.startsWith('https://')) {
    payload.reply_markup = {
      inline_keyboard: [
        [
          {
            text: '💎 Open Wallet',
            web_app: { url: appBase },
          },
        ],
      ],
    };
  }

  return callTelegramBotApi(botToken, 'sendMessage', payload);
}

export async function sendInviteeReferralBonusNotification(params: {
  botToken: string;
  telegramId: string;
  rewardUsdt: number;
  referrerName?: string;
  totalMiniAppUsdt?: number;
  appBase?: string;
}): Promise<boolean> {
  const { botToken, telegramId, rewardUsdt, referrerName, totalMiniAppUsdt, appBase } = params;
  if (!botToken || !telegramId || !Number.isFinite(rewardUsdt) || rewardUsdt <= 0) return false;

  const formatUsdt = (val: number) =>
    val.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  const fromLabel =
    referrerName && referrerName !== 'Friend' ? ` from <b>${referrerName}</b>'s invite` : '';
  const balanceLine =
    typeof totalMiniAppUsdt === 'number' && Number.isFinite(totalMiniAppUsdt) && totalMiniAppUsdt > 0
      ? `\n\nTotal Mini App balance: <b>${formatUsdt(totalMiniAppUsdt)} USDT</b>`
      : '';

  const text = [
    '🎁 <b>Referral bonus credited!</b>',
    '',
    `You received <b>+${formatUsdt(rewardUsdt)} USDT</b> in the Mini App${fromLabel}.${balanceLine}`,
  ].join('\n');

  const payload: Record<string, unknown> = {
    chat_id: telegramId,
    text,
    parse_mode: 'HTML',
  };

  if (appBase && appBase.startsWith('https://')) {
    payload.reply_markup = {
      inline_keyboard: [
        [
          {
            text: '💎 Open Wallet',
            web_app: { url: appBase },
          },
        ],
      ],
    };
  }

  return callTelegramBotApi(botToken, 'sendMessage', payload);
}

export async function sendFriendJoinedNotification(params: {
  botToken: string;
  referrerTelegramId: string;
  invitee: TelegramUserRecord;
  rewardUsdt: number;
  inviteRecord?: TelegramInviteRecord;
  appBase?: string;
}): Promise<void> {
  const { botToken, referrerTelegramId, invitee, rewardUsdt, inviteRecord, appBase } = params;
  const text = buildFriendJoinedBotMessage(invitee, rewardUsdt);
  const payload: Record<string, unknown> = {
    chat_id: referrerTelegramId,
    text,
  };

  if (appBase && appBase.startsWith('https://') && inviteRecord) {
    const proof = signInviteProof(inviteRecord, botToken);
    payload.reply_markup = {
      inline_keyboard: [
        [
          {
            text:
              rewardUsdt > 0
                ? `Open Wallet (+${rewardUsdt.toFixed(2)} USDT)`
                : 'Open Gram Wallet',
            web_app: { url: `${appBase}/?invite_proof=${encodeURIComponent(proof)}` },
          },
        ],
      ],
    };
  }

  await callTelegramBotApi(botToken, 'sendMessage', payload);
}

export function applyReferralClaim(params: {
  store: TelegramReferralStore;
  invitee: TelegramUserRecord;
  candidateCode: string;
}): ReferralClaimOutcome {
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
    ? existingMatch.rewardUsdt
    : existingInvites.length < MAX_REWARDED_INVITES
      ? REFERRAL_REWARD_USDT
      : 0;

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

export async function recordBotStartReferral(params: {
  telegramId: number | string;
  firstName?: string;
  lastName?: string;
  username?: string;
  referralCode: string;
}): Promise<void> {
  const tgId = String(params.telegramId).replace(/[^0-9]/g, '');
  const cleanCode = params.referralCode.trim();
  if (!tgId || !REFERRAL_CODE_REGEX.test(cleanCode)) return;
  if (cleanCode === `ref_tg_${tgId}`) return;

  const firstName = String(params.firstName || '').trim().slice(0, 64);
  const lastName = String(params.lastName || '').trim().slice(0, 64);
  const username = String(params.username || '').replace(/^@/, '').trim().slice(0, 64);
  const displayName =
    [firstName, lastName].filter(Boolean).join(' ').trim() || username || `User ${tgId}`;
  const handle = username ? `@${username}` : `@id${tgId}`;
  const ownCode = `ref_tg_${tgId}`;
  const now = Date.now();

  const redisCfg = getRedisConfig();
  if (redisCfg) {
    try {
      await redisCommand(redisCfg, ['SET', `gw:code:${ownCode}`, tgId]);
      const existingRaw = await redisCommand<string>(redisCfg, ['GET', `gw:user:${tgId}`]);
      const existing = existingRaw ? (JSON.parse(existingRaw) as TelegramUserRecord) : undefined;
      if (!existing) {
        const newUser: TelegramUserRecord = {
          telegramId: tgId,
          referralCode: ownCode,
          displayName,
          handle,
          referredByCode: '',
          referredByTelegramId: '',
          referredByName: '',
          clickedReferralCode: cleanCode,
          joinedAt: now,
          updatedAt: now,
        };
        await redisCommand(redisCfg, ['SET', `gw:user:${tgId}`, JSON.stringify(newUser)]);
      } else if (!existing.clickedReferralCode && !existing.referredByTelegramId) {
        existing.clickedReferralCode = cleanCode;
        existing.updatedAt = now;
        await redisCommand(redisCfg, ['SET', `gw:user:${tgId}`, JSON.stringify(existing)]);
      }
      if (!existing?.referredByTelegramId && !existing?.clickedReferralCode) {
        await redisCommand(redisCfg, [
          'SET',
          `gw:pending_ref:${tgId}`,
          cleanCode,
          'EX',
          604800,
          'NX',
        ]);
      }
      return;
    } catch {
      // Fall through to local/tmp file store if Redis is unreachable
    }
  }

  await enqueueStoreMutation((store) => {
    store.codeToTelegramId[ownCode] = tgId;
    const existing = store.users[tgId];
    if (!existing) {
      store.users[tgId] = {
        telegramId: tgId,
        referralCode: ownCode,
        displayName,
        handle,
        referredByCode: '',
        referredByTelegramId: '',
        referredByName: '',
        clickedReferralCode: cleanCode,
        joinedAt: now,
        updatedAt: now,
      };
    } else if (!existing.clickedReferralCode && !existing.referredByTelegramId) {
      existing.clickedReferralCode = cleanCode;
      existing.updatedAt = now;
    }
    if (!store.users[tgId].referredByTelegramId) {
      if (!store.pendingRefs) store.pendingRefs = {};
      if (!store.pendingRefs[tgId]) {
        store.pendingRefs[tgId] = store.users[tgId].clickedReferralCode || cleanCode;
      }
    }
  });
}

export async function markBotNotificationsDelivered(params: {
  telegramId: string;
  botStarted?: boolean;
  welcomeNotified?: boolean;
  referralBonusNotified?: boolean;
  inviteeNotified?: boolean;
}): Promise<TelegramUserRecord | undefined> {
  const { telegramId, botStarted, welcomeNotified, referralBonusNotified, inviteeNotified } = params;
  if (!telegramId || (!botStarted && !welcomeNotified && !referralBonusNotified && !inviteeNotified)) {
    return undefined;
  }
  const now = Date.now();

  const redisCfg = getRedisConfig();
  if (redisCfg) {
    try {
      const existingRaw = await redisCommand<string>(redisCfg, ['GET', `gw:user:${telegramId}`]);
      if (existingRaw) {
        const userRecord = JSON.parse(existingRaw) as TelegramUserRecord;
        if (botStarted && !userRecord.botStartedAt) userRecord.botStartedAt = now;
        if (welcomeNotified && !userRecord.welcomeNotifiedAt) {
          userRecord.welcomeNotifiedAt = now;
          userRecord.botStartedAt = userRecord.botStartedAt || now;
        }
        if (referralBonusNotified && !userRecord.referralBonusNotifiedAt) {
          userRecord.referralBonusNotifiedAt = now;
          userRecord.botStartedAt = userRecord.botStartedAt || now;
        }
        if (inviteeNotified && !userRecord.inviteeNotifiedAt) {
          userRecord.inviteeNotifiedAt = now;
          userRecord.botStartedAt = userRecord.botStartedAt || now;
        }
        userRecord.updatedAt = now;
        await redisCommand(redisCfg, ['SET', `gw:user:${telegramId}`, JSON.stringify(userRecord)]);
        return userRecord;
      }
      return undefined;
    } catch {
      // Fallback to local/tmp file store
    }
  }

  return enqueueStoreMutation((store) => {
    const userRecord = store.users[telegramId];
    if (!userRecord) return undefined;
    if (botStarted && !userRecord.botStartedAt) userRecord.botStartedAt = now;
    if (welcomeNotified && !userRecord.welcomeNotifiedAt) {
      userRecord.welcomeNotifiedAt = now;
      userRecord.botStartedAt = userRecord.botStartedAt || now;
    }
    if (referralBonusNotified && !userRecord.referralBonusNotifiedAt) {
      userRecord.referralBonusNotifiedAt = now;
      userRecord.botStartedAt = userRecord.botStartedAt || now;
    }
    if (inviteeNotified && !userRecord.inviteeNotifiedAt) {
      userRecord.inviteeNotifiedAt = now;
      userRecord.botStartedAt = userRecord.botStartedAt || now;
    }
    userRecord.updatedAt = now;
    return userRecord;
  });
}

function hydrateUserFromSyncState(
  userRecord: TelegramUserRecord,
  syncState: SyncStateTokenPayload | null,
  now: number
): void {
  if (!syncState) return;
  if (syncState.cc && !userRecord.clickedReferralCode) {
    userRecord.clickedReferralCode = syncState.cc;
  }
  if (syncState.rb && !userRecord.referredByCode) {
    userRecord.referredByCode = syncState.rb;
    const tgMatch = /^ref_tg_(\d+)$/.exec(syncState.rb);
    if (tgMatch && !userRecord.referredByTelegramId) {
      userRecord.referredByTelegramId = tgMatch[1];
    }
    if (syncState.rbn && !userRecord.referredByName) {
      userRecord.referredByName = syncState.rbn;
    }
    if (!userRecord.clickedReferralCode) {
      userRecord.clickedReferralCode = syncState.rb;
    }
  }
  if (syncState.bs && !userRecord.botStartedAt) userRecord.botStartedAt = now;
  if (syncState.wn && !userRecord.welcomeNotifiedAt) userRecord.welcomeNotifiedAt = now;
  if (syncState.rn && !userRecord.referralBonusNotifiedAt) userRecord.referralBonusNotifiedAt = now;
  if (syncState.in && !userRecord.inviteeNotifiedAt) userRecord.inviteeNotifiedAt = now;
  if (syncState.ct && !userRecord.channelTaskClaimedAt) userRecord.channelTaskClaimedAt = now;
  if (syncState.wb && syncState.wb > 0 && !userRecord.welcomeBonusAmount) {
    userRecord.welcomeBonusAmount = syncState.wb;
    userRecord.hasWallet = true;
  }
  if (syncState.hw && !userRecord.hasWallet) {
    userRecord.hasWallet = true;
  }
  if (syncState.wc && !userRecord.walletCreatedAt) {
    userRecord.walletCreatedAt = syncState.wc;
  }
  if (typeof syncState.su === 'number' && syncState.su > (userRecord.sentUsdt || 0)) {
    userRecord.sentUsdt = syncState.su;
  }
  if (
    typeof syncState.ub === 'number' &&
    syncState.ub >= 0 &&
    typeof userRecord.usdtBalance !== 'number'
  ) {
    userRecord.usdtBalance = syncState.ub;
  }
}

export function computeAuthoritativeUserUsdt(
  userRecord: TelegramUserRecord,
  invitedFriends: TelegramInviteRecord[]
): number {
  const wb =
    typeof userRecord.welcomeBonusAmount === 'number' && userRecord.welcomeBonusAmount > 0
      ? userRecord.welcomeBonusAmount
      : 0;
  const rewardedInvites = [...invitedFriends]
    .sort((a, b) => a.joinedAt - b.joinedAt)
    .slice(0, MAX_REWARDED_INVITES);
  const friendTotal = rewardedInvites.reduce(
    (sum, inv) => sum + (typeof inv.rewardUsdt === 'number' ? inv.rewardUsdt : REFERRAL_REWARD_USDT),
    0
  );
  const inviteeBonus =
    userRecord.referredByCode || userRecord.referredByTelegramId ? REFERRAL_REWARD_USDT : 0;
  const channelBonus = userRecord.channelTaskClaimedAt ? CHANNEL_TASK_REWARD_USDT : 0;
  const sent = typeof userRecord.sentUsdt === 'number' && userRecord.sentUsdt > 0 ? userRecord.sentUsdt : 0;
  return Math.max(0, +(wb + friendTotal + inviteeBonus + channelBonus - sent).toFixed(2));
}

async function acquireChannelTaskLock(telegramId: string): Promise<boolean> {
  if (!telegramId) return false;
  const now = Date.now();
  const memLocks =
    globalThis.__gramWalletChannelTaskLocks ||
    (globalThis.__gramWalletChannelTaskLocks = new Map<string, number>());
  const memUntil = memLocks.get(telegramId);
  if (memUntil && memUntil > now) {
    return false;
  }
  memLocks.set(telegramId, now + 15_000);

  const redisCfg = getRedisConfig();
  if (redisCfg) {
    try {
      const res = await redisCommand<string>(redisCfg, [
        'SET',
        `gw:channel_task_lock:${telegramId}`,
        '1',
        'EX',
        15,
        'NX',
      ]);
      if (res !== 'OK') {
        memLocks.delete(telegramId);
        return false;
      }
    } catch {
      // Continue with in-memory lock if Redis is unreachable
    }
  }
  return true;
}

async function releaseChannelTaskLock(telegramId: string): Promise<void> {
  if (!telegramId) return;
  globalThis.__gramWalletChannelTaskLocks?.delete(telegramId);
  const redisCfg = getRedisConfig();
  if (redisCfg) {
    try {
      await redisCommand(redisCfg, ['DEL', `gw:channel_task_lock:${telegramId}`]);
    } catch {
      // Ignore cleanup error
    }
  }
}

export async function checkTelegramChannelMembership(
  botToken: string,
  chatId: string,
  telegramId: string
): Promise<{ ok: boolean; isMember: boolean; status?: string; error?: string }> {
  if (!botToken || !chatId || !telegramId) {
    return { ok: false, isMember: false, error: 'Missing bot or channel configuration.' };
  }
  const userIdNum = Number(telegramId);
  if (!Number.isSafeInteger(userIdNum) || userIdNum <= 0) {
    return { ok: false, isMember: false, error: 'Invalid Telegram user ID.' };
  }

  try {
    const res = await fetch(
      `https://api.telegram.org/bot${encodeURIComponent(botToken)}/getChatMember`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          user_id: userIdNum,
        }),
      }
    );
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      description?: string;
      result?: {
        status?: string;
        is_member?: boolean;
      };
    } | null;

    if (!res.ok || !data?.ok || !data.result) {
      return {
        ok: false,
        isMember: false,
        error: data?.description || `Telegram API error (${res.status})`,
      };
    }

    const status = data.result.status || '';
    const isMember =
      status === 'creator' ||
      status === 'administrator' ||
      status === 'member' ||
      (status === 'restricted' && data.result.is_member !== false);

    return { ok: true, isMember, status };
  } catch (err) {
    return {
      ok: false,
      isMember: false,
      error: err instanceof Error ? err.message : 'Network error checking channel membership.',
    };
  }
}

export async function claimTelegramChannelTask(params: {
  verifiedUser: TelegramVerifiedUser;
  syncStateToken?: string;
  botToken: string;
}): Promise<{
  ok: boolean;
  configured: boolean;
  isMember: boolean;
  claimed: boolean;
  alreadyClaimed: boolean;
  rewardUsdt: number;
  reason?: string;
  profile?: TelegramUserRecord;
  syncStateToken?: string;
}> {
  const { verifiedUser, syncStateToken, botToken } = params;
  const tgId = String(verifiedUser.id);
  const referralCode = `ref_tg_${tgId}`;
  const now = Date.now();
  const channelCfg = getChannelConfig();

  if (!channelCfg.channelVerificationEnabled || !channelCfg.chatIdForApi) {
    return {
      ok: false,
      configured: false,
      isMember: false,
      claimed: false,
      alreadyClaimed: false,
      rewardUsdt: CHANNEL_TASK_REWARD_USDT,
      reason: 'Telegram channel is not configured on the server yet.',
    };
  }

  const parsedSyncState = syncStateToken
    ? verifySyncStateToken(syncStateToken, botToken, tgId)
    : null;

  const lockAcquired = await acquireChannelTaskLock(tgId);
  if (!lockAcquired) {
    return {
      ok: false,
      configured: true,
      isMember: false,
      claimed: false,
      alreadyClaimed: false,
      rewardUsdt: CHANNEL_TASK_REWARD_USDT,
      reason: 'Verification already in progress. Please wait a moment.',
    };
  }

  try {
    const loadOrCreateUserRecord = (existing?: TelegramUserRecord): TelegramUserRecord => {
      const record: TelegramUserRecord = existing
        ? {
            ...existing,
            displayName: verifiedUser.displayName,
            handle: verifiedUser.handle,
            photoUrl: verifiedUser.photoUrl,
            updatedAt: now,
          }
        : {
            telegramId: tgId,
            referralCode,
            displayName: verifiedUser.displayName,
            handle: verifiedUser.handle,
            photoUrl: verifiedUser.photoUrl,
            referredByCode: '',
            referredByTelegramId: '',
            referredByName: '',
            joinedAt: now,
            updatedAt: now,
          };
      hydrateUserFromSyncState(record, parsedSyncState, now);
      return record;
    };

    const redisCfg = getRedisConfig();
    let userRecord: TelegramUserRecord;

    if (redisCfg) {
      const existingRaw = await redisCommand<string>(redisCfg, ['GET', `gw:user:${tgId}`]);
      const existing = existingRaw ? (JSON.parse(existingRaw) as TelegramUserRecord) : undefined;
      userRecord = loadOrCreateUserRecord(existing);
    } else {
      userRecord = await enqueueStoreMutation((store) => {
        const record = loadOrCreateUserRecord(store.users[tgId]);
        store.users[tgId] = record;
        store.codeToTelegramId[referralCode] = tgId;
        return record;
      });
    }

    if (userRecord.channelTaskClaimedAt) {
      return {
        ok: true,
        configured: true,
        isMember: true,
        claimed: false,
        alreadyClaimed: true,
        rewardUsdt: CHANNEL_TASK_REWARD_USDT,
        reason: `Channel task reward (+${CHANNEL_TASK_REWARD_USDT} USDT) already claimed.`,
        profile: userRecord,
        syncStateToken: signSyncStateToken(userRecord, botToken),
      };
    }

    const membership = await checkTelegramChannelMembership(
      botToken,
      channelCfg.chatIdForApi,
      tgId
    );

    if (!membership.ok) {
      console.error('Telegram getChatMember failed:', membership.error);
      return {
        ok: false,
        configured: true,
        isMember: false,
        claimed: false,
        alreadyClaimed: false,
        rewardUsdt: CHANNEL_TASK_REWARD_USDT,
        reason:
          'Unable to verify channel membership. Make sure the bot is an admin of the channel and try again.',
        profile: userRecord,
        syncStateToken: signSyncStateToken(userRecord, botToken),
      };
    }

    if (!membership.isMember) {
      return {
        ok: true,
        configured: true,
        isMember: false,
        claimed: false,
        alreadyClaimed: false,
        rewardUsdt: CHANNEL_TASK_REWARD_USDT,
        reason:
          'You have not joined the Telegram channel yet. Tap Join Channel first, then tap Verify & Claim!',
        profile: userRecord,
        syncStateToken: signSyncStateToken(userRecord, botToken),
      };
    }

    userRecord.channelTaskClaimedAt = now;
    userRecord.updatedAt = now;

    if (redisCfg) {
      await redisCommand(redisCfg, ['SET', `gw:user:${tgId}`, JSON.stringify(userRecord)]);
    } else {
      await enqueueStoreMutation((store) => {
        store.users[tgId] = userRecord;
        store.codeToTelegramId[referralCode] = tgId;
      });
    }

    return {
      ok: true,
      configured: true,
      isMember: true,
      claimed: true,
      alreadyClaimed: false,
      rewardUsdt: CHANNEL_TASK_REWARD_USDT,
      profile: userRecord,
      syncStateToken: signSyncStateToken(userRecord, botToken),
    };
  } finally {
    await releaseChannelTaskLock(tgId);
  }
}

export async function processTelegramSessionMutation(params: {
  verifiedUser: TelegramVerifiedUser;
  candidateCode: string;
  inviteProof?: string;
  syncStateToken?: string;
  welcomeBonusAmount?: number;
  sentUsdt?: number;
  hasWallet?: boolean;
  botToken: string;
  requireExplicitClaim: boolean;
}): Promise<{
  profile: TelegramUserRecord;
  invitedFriends: TelegramInviteRecord[];
  claimResult: ReferralClaimOutcome;
  shouldNotifyBotStart?: boolean;
  pendingReferralCode?: string;
  shouldNotifyWelcomeBonus?: boolean;
  welcomeBonusAmount?: number;
  shouldNotifyReferralBonus?: boolean;
  referralBonusAmount?: number;
}> {
  const {
    verifiedUser,
    candidateCode,
    inviteProof,
    syncStateToken,
    welcomeBonusAmount,
    sentUsdt,
    hasWallet = true,
    botToken,
    requireExplicitClaim,
  } = params;
  const tgId = String(verifiedUser.id);
  const referralCode = `ref_tg_${tgId}`;
  const now = Date.now();
  const safeWelcomeBonus =
    typeof welcomeBonusAmount === 'number' &&
    Number.isFinite(welcomeBonusAmount) &&
    welcomeBonusAmount > 0 &&
    welcomeBonusAmount <= 100000
      ? +welcomeBonusAmount.toFixed(2)
      : 0;
  const safeSentUsdt =
    typeof sentUsdt === 'number' &&
    Number.isFinite(sentUsdt) &&
    sentUsdt >= 0 &&
    sentUsdt <= 1000000
      ? +sentUsdt.toFixed(2)
      : 0;
  const proofInvite = inviteProof ? verifyInviteProof(inviteProof, botToken, tgId) : null;
  const parsedSyncState = syncStateToken
    ? verifySyncStateToken(syncStateToken, botToken, tgId)
    : null;

  const redisCfg = getRedisConfig();
  if (redisCfg) {
    try {
      const existingRaw = await redisCommand<string>(redisCfg, ['GET', `gw:user:${tgId}`]);
      const existing = existingRaw ? (JSON.parse(existingRaw) as TelegramUserRecord) : undefined;
      const userRecord: TelegramUserRecord = existing
        ? {
            ...existing,
            displayName: verifiedUser.displayName,
            handle: verifiedUser.handle,
            photoUrl: verifiedUser.photoUrl,
            updatedAt: now,
          }
        : {
            telegramId: tgId,
            referralCode,
            displayName: verifiedUser.displayName,
            handle: verifiedUser.handle,
            photoUrl: verifiedUser.photoUrl,
            referredByCode: '',
            referredByTelegramId: '',
            referredByName: '',
            joinedAt: now,
            updatedAt: now,
          };

      hydrateUserFromSyncState(userRecord, parsedSyncState, now);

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
      }

      const effectiveHasWallet = Boolean(
        hasWallet ||
          userRecord.hasWallet ||
          (userRecord.welcomeBonusAmount && userRecord.welcomeBonusAmount > 0)
      );

      await redisCommand(redisCfg, ['SET', `gw:code:${referralCode}`, tgId]);

      if (proofInvite) {
        await redisCommand(redisCfg, [
          'HSETNX',
          `gw:invites:${tgId}`,
          proofInvite.inviteeTelegramId,
          JSON.stringify(proofInvite),
        ]);
      }

      let effectiveCandidateCode = candidateCode.trim();
      let hasPendingRef = false;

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
          await redisCommand(redisCfg, [
            'SET',
            `gw:pending_ref:${tgId}`,
            lockedCode,
            'EX',
            604800,
            'NX',
          ]);
        }

        await redisCommand(redisCfg, ['SET', `gw:user:${tgId}`, JSON.stringify(userRecord)]);
        const myInvitesRaw = await redisCommand(redisCfg, ['HGETALL', `gw:invites:${tgId}`]);
        return {
          profile: userRecord,
          invitedFriends: parseRedisHashInvites(myInvitesRaw),
          claimResult: { claimed: false },
          shouldNotifyBotStart: false,
          pendingReferralCode:
            lockedCode && !userRecord.referredByTelegramId ? lockedCode : undefined,
        };
      }

      if (!effectiveCandidateCode && !requireExplicitClaim && !userRecord.referredByTelegramId) {
        const pendingRef =
          userRecord.clickedReferralCode ||
          (await redisCommand<string>(redisCfg, ['GET', `gw:pending_ref:${tgId}`])) ||
          '';
        if (pendingRef && REFERRAL_CODE_REGEX.test(pendingRef.trim())) {
          effectiveCandidateCode = pendingRef.trim();
          hasPendingRef = true;
        }
      }

      if (
        userRecord.clickedReferralCode &&
        effectiveCandidateCode &&
        effectiveCandidateCode !== userRecord.clickedReferralCode &&
        !userRecord.referredByTelegramId
      ) {
        if (!requireExplicitClaim) {
          effectiveCandidateCode = userRecord.clickedReferralCode;
        }
      }

      let claimResult: ReferralClaimOutcome = { claimed: false };
      if (effectiveCandidateCode && (requireExplicitClaim || !userRecord.referredByTelegramId)) {
        const cleanCode = effectiveCandidateCode.trim();
        if (!REFERRAL_CODE_REGEX.test(cleanCode)) {
          claimResult = { claimed: false, reason: 'Invalid referral code format.' };
        } else if (userRecord.referredByTelegramId || userRecord.referredByCode) {
          claimResult = {
            claimed: false,
            reason: 'Every user can only use a referral link once.',
          };
        } else if (
          userRecord.clickedReferralCode &&
          userRecord.clickedReferralCode !== cleanCode
        ) {
          claimResult = {
            claimed: false,
            reason: 'Every user can only click one referral link.',
          };
        } else if (userRecord.referralCode === cleanCode) {
          claimResult = { claimed: false, reason: 'You cannot use your own referral link.' };
        } else {
          let referrerId = await redisCommand<string>(redisCfg, ['GET', `gw:code:${cleanCode}`]);
          if (!referrerId) {
            const tgMatch = /^ref_tg_(\d+)$/.exec(cleanCode);
            if (tgMatch) {
              referrerId = tgMatch[1];
              await redisCommand(redisCfg, ['SET', `gw:code:${cleanCode}`, referrerId]);
            }
          }

          if (!referrerId) {
            claimResult = { claimed: false, reason: 'Referral code not found on Telegram sync yet.' };
          } else if (referrerId === tgId) {
            claimResult = { claimed: false, reason: 'You cannot refer yourself.' };
          } else {
            const refUserRaw = await redisCommand<string>(redisCfg, ['GET', `gw:user:${referrerId}`]);
            const referrer: TelegramUserRecord = refUserRaw
              ? (JSON.parse(refUserRaw) as TelegramUserRecord)
              : {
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
            if (!refUserRaw) {
              await redisCommand(redisCfg, [
                'SET',
                `gw:user:${referrerId}`,
                JSON.stringify(referrer),
              ]);
            }

            const existingRefInvitesRaw = await redisCommand(redisCfg, [
              'HGETALL',
              `gw:invites:${referrerId}`,
            ]);
            const existingRefInvites = parseRedisHashInvites(existingRefInvitesRaw);
            const existingMatch = existingRefInvites.find(
              (inv) => inv.inviteeTelegramId === tgId
            );

            userRecord.clickedReferralCode = userRecord.clickedReferralCode || cleanCode;
            userRecord.referredByCode = cleanCode;
            userRecord.referredByTelegramId = referrerId;
            userRecord.referredByName = referrer.displayName;
            userRecord.updatedAt = now;

            const rewardUsdt = existingMatch
              ? existingMatch.rewardUsdt
              : existingRefInvites.length < MAX_REWARDED_INVITES
                ? REFERRAL_REWARD_USDT
                : 0;

            const inviteRecord: TelegramInviteRecord = existingMatch || {
              id: `tg_${tgId}`,
              referrerTelegramId: referrerId,
              inviteeTelegramId: tgId,
              inviteeName: userRecord.displayName,
              inviteeHandle: userRecord.handle,
              referralCode: cleanCode,
              rewardUsdt,
              joinedAt: now,
            };

            if (!existingMatch) {
              await redisCommand(redisCfg, [
                'HSET',
                `gw:invites:${referrerId}`,
                tgId,
                JSON.stringify(inviteRecord),
              ]);
            }

            claimResult = {
              claimed: true,
              referrerName: referrer.displayName,
              referrerTelegramId: referrerId,
              rewardUsdt,
              shouldNotifyReferrer: !existingMatch,
              inviteRecord,
            };
          }
        }
      }

      if (
        hasPendingRef ||
        claimResult.claimed ||
        userRecord.referredByTelegramId ||
        effectiveCandidateCode === userRecord.referralCode
      ) {
        await redisCommand(redisCfg, ['DEL', `gw:pending_ref:${tgId}`]);
      }

      const isInvitee = Boolean(claimResult.claimed || userRecord.referredByTelegramId || userRecord.referredByCode);
      const alreadyNotifiedInvitee = Boolean(userRecord.inviteeNotifiedAt);
      const shouldNotifyWelcomeBonus =
        !requireExplicitClaim &&
        safeWelcomeBonus > 0 &&
        !userRecord.welcomeNotifiedAt &&
        !(isInvitee && alreadyNotifiedInvitee);
      const hasReferralBonus = Boolean(
        claimResult.claimed || (userRecord.referredByTelegramId && !userRecord.referralBonusNotifiedAt)
      );
      const referralBonusAmount = hasReferralBonus ? REFERRAL_REWARD_USDT : 0;
      const shouldNotifyReferralBonus =
        !shouldNotifyWelcomeBonus &&
        hasReferralBonus &&
        !userRecord.referralBonusNotifiedAt &&
        !alreadyNotifiedInvitee;
      const shouldNotifyBotStart = false;

      const myInvitesRaw = await redisCommand(redisCfg, ['HGETALL', `gw:invites:${tgId}`]);
      const invitedFriendsList = parseRedisHashInvites(myInvitesRaw);
      if (userRecord.welcomeBonusAmount && userRecord.welcomeBonusAmount > 0) {
        userRecord.usdtBalance = computeAuthoritativeUserUsdt(userRecord, invitedFriendsList);
      }
      await redisCommand(redisCfg, ['SET', `gw:user:${tgId}`, JSON.stringify(userRecord)]);
      return {
        profile: userRecord,
        invitedFriends: invitedFriendsList,
        claimResult,
        shouldNotifyBotStart,
        shouldNotifyWelcomeBonus,
        welcomeBonusAmount: shouldNotifyWelcomeBonus ? (userRecord.welcomeBonusAmount || safeWelcomeBonus) : undefined,
        shouldNotifyReferralBonus,
        referralBonusAmount: referralBonusAmount > 0 ? referralBonusAmount : undefined,
      };
    } catch {
      // Fallback to local/tmp file store if Redis REST is unreachable
    }
  }

  return enqueueStoreMutation((store) => {
    const existing = store.users[tgId];
    const userRecord: TelegramUserRecord = existing
      ? {
          ...existing,
          displayName: verifiedUser.displayName,
          handle: verifiedUser.handle,
          photoUrl: verifiedUser.photoUrl,
          updatedAt: now,
        }
      : {
          telegramId: tgId,
          referralCode,
          displayName: verifiedUser.displayName,
          handle: verifiedUser.handle,
          photoUrl: verifiedUser.photoUrl,
          referredByCode: '',
          referredByTelegramId: '',
          referredByName: '',
          joinedAt: now,
          updatedAt: now,
        };

    hydrateUserFromSyncState(userRecord, parsedSyncState, now);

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

    let effectiveCandidateCode = candidateCode.trim();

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

      const invitedFriends = [...(store.invitesByReferrer[tgId] || [])].sort(
        (a, b) => b.joinedAt - a.joinedAt
      );
      return {
        profile: userRecord,
        invitedFriends,
        claimResult: { claimed: false },
        shouldNotifyBotStart: false,
        pendingReferralCode:
          lockedCode && !userRecord.referredByTelegramId ? lockedCode : undefined,
      };
    }

    if (!effectiveCandidateCode && !requireExplicitClaim && !userRecord.referredByTelegramId) {
      const pendingRef = userRecord.clickedReferralCode || store.pendingRefs?.[tgId] || '';
      if (pendingRef && REFERRAL_CODE_REGEX.test(pendingRef.trim())) {
        effectiveCandidateCode = pendingRef.trim();
      }
    }

    if (
      userRecord.clickedReferralCode &&
      effectiveCandidateCode &&
      effectiveCandidateCode !== userRecord.clickedReferralCode &&
      !userRecord.referredByTelegramId &&
      !requireExplicitClaim
    ) {
      effectiveCandidateCode = userRecord.clickedReferralCode;
    }

    let claimResult: ReferralClaimOutcome = { claimed: false };
    if (effectiveCandidateCode && (requireExplicitClaim || !userRecord.referredByTelegramId)) {
      if (userRecord.referredByTelegramId || userRecord.referredByCode) {
        claimResult = {
          claimed: false,
          reason: 'Every user can only use a referral link once.',
        };
      } else if (
        userRecord.clickedReferralCode &&
        userRecord.clickedReferralCode !== effectiveCandidateCode
      ) {
        claimResult = {
          claimed: false,
          reason: 'Every user can only click one referral link.',
        };
      } else {
        claimResult = applyReferralClaim({
          store,
          invitee: userRecord,
          candidateCode: effectiveCandidateCode,
        });
        if (claimResult.claimed) {
          userRecord.clickedReferralCode = userRecord.clickedReferralCode || effectiveCandidateCode;
        }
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

    const isInvitee = Boolean(claimResult.claimed || userRecord.referredByTelegramId || userRecord.referredByCode);
    const alreadyNotifiedInvitee = Boolean(userRecord.inviteeNotifiedAt);
    const shouldNotifyWelcomeBonus =
      !requireExplicitClaim &&
      safeWelcomeBonus > 0 &&
      !userRecord.welcomeNotifiedAt &&
      !(isInvitee && alreadyNotifiedInvitee);
    const hasReferralBonus = Boolean(
      claimResult.claimed || (userRecord.referredByTelegramId && !userRecord.referralBonusNotifiedAt)
    );
    const referralBonusAmount = hasReferralBonus ? REFERRAL_REWARD_USDT : 0;
    const shouldNotifyReferralBonus =
      !shouldNotifyWelcomeBonus &&
      hasReferralBonus &&
      !userRecord.referralBonusNotifiedAt &&
      !alreadyNotifiedInvitee;
    const shouldNotifyBotStart = false;

    const invitedFriends = [...(store.invitesByReferrer[tgId] || [])].sort(
      (a, b) => b.joinedAt - a.joinedAt
    );
    if (userRecord.welcomeBonusAmount && userRecord.welcomeBonusAmount > 0) {
      userRecord.usdtBalance = computeAuthoritativeUserUsdt(userRecord, invitedFriends);
    }

    return {
      profile: userRecord,
      invitedFriends,
      claimResult,
      shouldNotifyBotStart,
      shouldNotifyWelcomeBonus,
      welcomeBonusAmount: shouldNotifyWelcomeBonus ? (userRecord.welcomeBonusAmount || safeWelcomeBonus) : undefined,
      shouldNotifyReferralBonus,
      referralBonusAmount: referralBonusAmount > 0 ? referralBonusAmount : undefined,
    };
  });
}
