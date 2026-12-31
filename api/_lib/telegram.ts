import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { getUserGramDepositAddress, isGramWalletMasterConfigured } from './gramWallet.js';
import { getUserBnbDepositAddress, isBnbWalletMasterConfigured } from './bnbWallet.js';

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
  sentBtc?: number;
  btcRewardTotal?: number;
  weeklyRewards?: WeeklyLeaderboardPayout[];
  usdtBalance?: number;
  gramBalance?: number;
  btcBalance?: number;
  ethBalance?: number;
  gramDepositAddress?: string;
  adminAdjustedAt?: number;
  adminUsdtAdjustment?: number;
  adminUsdtBalance?: number;
  adminUsdtUpdatedAt?: number;
  adminUsdtBaselineSent?: number;
}

export interface WeeklyLeaderboardPayout {
  weekId: string;
  weekStartAt: number;
  weekEndAt: number;
  rank: number;
  invitesCount: number;
  rewardUsd: number;
  rewardBtc: number;
  btcPriceUsd: number;
  distributedAt: number;
  telegramId?: string;
  displayName?: string;
  handle?: string;
  notifiedAt?: number;
}

export interface LeaderboardSettlementRecord {
  weekId: string;
  weekStartAt: number;
  weekEndAt: number;
  btcPriceUsd: number;
  totalPoolUsd: number;
  totalDistributedUsd: number;
  totalDistributedBtc: number;
  distributedAt: number;
  winners: WeeklyLeaderboardPayout[];
}

export interface LeaderboardEntryPublic {
  rank: number;
  displayName: string;
  handle: string;
  invitesCount: number;
  estimatedRewardUsd: number;
  estimatedRewardBtc: number;
  isCurrentUser: boolean;
  lastInviteAt: number;
}

export interface WeeklyLeaderboardSummary {
  weekId: string;
  weekStartAt: number;
  weekEndAt: number;
  serverNow: number;
  poolUsd: number;
  btcPriceUsd: number;
  poolBtcEstimate: number;
  totalWeeklyInvites: number;
  qualifiedParticipants: number;
  entries: LeaderboardEntryPublic[];
  myRank: number | null;
  myWeeklyInvites: number;
  myEstimatedRewardUsd: number;
  myEstimatedRewardBtc: number;
  lastSettlement: LeaderboardSettlementRecord | null;
  myWeeklyRewards: WeeklyLeaderboardPayout[];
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
  settledWeeks?: Record<string, LeaderboardSettlementRecord>;
  adminAuthHash?: string;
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

export const REFERRAL_REWARD_USDT = 10;
export const CHANNEL_TASK_REWARD_USDT = 10;
export const REFERRAL_CODE_REGEX = /^ref_[a-zA-Z0-9_-]{4,36}$/;
export const WEEKLY_POOL_USD = 1000;
export const WEEKLY_PRIZE_WEIGHTS = [40, 20, 12, 8, 5, 3, 3, 3, 3, 3];
export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const MONDAY_EPOCH_MS = Date.UTC(2024, 0, 1, 0, 0, 0, 0);
const FALLBACK_BTC_PRICE_USD = 44493;

const STORE_DIR = path.resolve('/tmp', 'gram-wallet-data');
const STORE_FILE = path.resolve(STORE_DIR, 'telegram-referrals.json');

declare global {
  var __gramWalletMemStore: TelegramReferralStore | undefined;
  var __gramWalletNotifyLocks: Map<string, number> | undefined;
  var __gramWalletChannelTaskLocks: Map<string, number> | undefined;
  var __gramWalletBtcPriceCache: { priceUsd: number; fetchedAt: number } | undefined;
}

export interface KnownInviteInput {
  id: string;
  name?: string;
  username?: string;
  joinedAt: number;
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
  ua?: number;
  aub?: number;
  aut?: number;
  aus?: number;
  br?: number;
  sb?: number;
  iv?: Array<[string, number, string?]>;
  wr?: Array<[string, number, number, number, number, number]>;
  t: number;
}

export function signSyncStateToken(
  user: TelegramUserRecord,
  botToken: string,
  invitedFriends?: TelegramInviteRecord[]
): string {
  if (!botToken || !user.telegramId) return '';
  const hasWallet = Boolean(user.hasWallet || (user.welcomeBonusAmount && user.welcomeBonusAmount > 0));
  const compactInvites: Array<[string, number, string?]> | undefined =
    Array.isArray(invitedFriends) && invitedFriends.length > 0
      ? invitedFriends
          .filter(
            (inv) =>
              inv &&
              typeof inv.inviteeTelegramId === 'string' &&
              /^\d{4,16}$/.test(inv.inviteeTelegramId) &&
              inv.inviteeTelegramId !== user.telegramId &&
              typeof inv.joinedAt === 'number'
          )
          .sort((a, b) => b.joinedAt - a.joinedAt)
          .slice(0, 35)
          .map((inv): [string, number, string?] => [
            inv.inviteeTelegramId,
            Math.round(inv.joinedAt),
            inv.inviteeName ? inv.inviteeName.slice(0, 24) : undefined,
          ])
      : undefined;

  const compactRewards: Array<[string, number, number, number, number, number]> | undefined =
    Array.isArray(user.weeklyRewards) && user.weeklyRewards.length > 0
      ? user.weeklyRewards
          .filter(
            (r) =>
              r &&
              typeof r.weekId === 'string' &&
              /^\d{4}-\d{2}-\d{2}$/.test(r.weekId) &&
              typeof r.rewardBtc === 'number' &&
              r.rewardBtc > 0
          )
          .slice(0, 8)
          .map((r): [string, number, number, number, number, number] => [
            r.weekId,
            Math.max(1, Math.round(r.rank || 1)),
            Math.max(0, Math.round(r.invitesCount || 0)),
            +(r.rewardUsd || 0).toFixed(2),
            +(r.rewardBtc || 0).toFixed(8),
            Math.round(r.distributedAt || Date.now()),
          ])
      : undefined;

  const basePayload: SyncStateTokenPayload = {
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
    ua:
      typeof user.adminUsdtAdjustment === 'number' &&
      Number.isFinite(user.adminUsdtAdjustment) &&
      user.adminUsdtAdjustment !== 0
        ? +user.adminUsdtAdjustment.toFixed(2)
        : undefined,
    aub:
      typeof user.adminUsdtBalance === 'number' &&
      Number.isFinite(user.adminUsdtBalance) &&
      user.adminUsdtBalance >= 0
        ? +user.adminUsdtBalance.toFixed(2)
        : undefined,
    aut:
      typeof user.adminUsdtUpdatedAt === 'number' &&
      Number.isFinite(user.adminUsdtUpdatedAt) &&
      user.adminUsdtUpdatedAt > 0
        ? Math.round(user.adminUsdtUpdatedAt)
        : undefined,
    aus:
      typeof user.adminUsdtBaselineSent === 'number' &&
      Number.isFinite(user.adminUsdtBaselineSent) &&
      user.adminUsdtBaselineSent >= 0
        ? +user.adminUsdtBaselineSent.toFixed(2)
        : undefined,
    br:
      typeof user.btcRewardTotal === 'number' && user.btcRewardTotal > 0
        ? +user.btcRewardTotal.toFixed(8)
        : undefined,
    sb:
      typeof user.sentBtc === 'number' && user.sentBtc > 0
        ? +user.sentBtc.toFixed(8)
        : undefined,
    iv: compactInvites && compactInvites.length > 0 ? compactInvites : undefined,
    wr: compactRewards && compactRewards.length > 0 ? compactRewards : undefined,
    t: Date.now(),
  };

  let body = Buffer.from(JSON.stringify(basePayload), 'utf8').toString('base64url');
  if (body.length > 2000 && basePayload.iv) {
    // Drop invitee display names first, then trim oldest invites so token stays within 2048 limit
    let trimmed: Array<[string, number]> = basePayload.iv.map(([id, ts]) => [id, ts]);
    while (trimmed.length > 0) {
      const candidate = { ...basePayload, iv: trimmed };
      body = Buffer.from(JSON.stringify(candidate), 'utf8').toString('base64url');
      if (body.length <= 2000) break;
      trimmed = trimmed.slice(0, trimmed.length - 1);
    }
    if (body.length > 2000) {
      const { iv: _drop, ...withoutInvites } = basePayload;
      body = Buffer.from(JSON.stringify(withoutInvites), 'utf8').toString('base64url');
    }
  }
  if (body.length > 2000 && basePayload.wr) {
    let trimmedWr = [...basePayload.wr];
    while (trimmedWr.length > 0) {
      const candidate = { ...basePayload, iv: undefined, wr: trimmedWr };
      body = Buffer.from(JSON.stringify(candidate), 'utf8').toString('base64url');
      if (body.length <= 2000) break;
      trimmedWr = trimmedWr.slice(0, trimmedWr.length - 1);
    }
    if (body.length > 2000) {
      const { iv: _dropIv, wr: _dropWr, ...minimal } = basePayload;
      body = Buffer.from(JSON.stringify(minimal), 'utf8').toString('base64url');
    }
  }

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
    const safeBr =
      typeof parsed.br === 'number' && Number.isFinite(parsed.br) && parsed.br >= 0 && parsed.br <= 1000
        ? +parsed.br.toFixed(8)
        : undefined;
    const safeSb =
      typeof parsed.sb === 'number' && Number.isFinite(parsed.sb) && parsed.sb >= 0 && parsed.sb <= 1000
        ? +parsed.sb.toFixed(8)
        : undefined;
    const safeIv: Array<[string, number, string?]> | undefined = Array.isArray(parsed.iv)
      ? parsed.iv
          .filter(
            (item): item is [string, number, string?] =>
              Array.isArray(item) &&
              typeof item[0] === 'string' &&
              /^\d{4,16}$/.test(item[0]) &&
              item[0] !== expectedTgId &&
              typeof item[1] === 'number' &&
              Number.isFinite(item[1]) &&
              item[1] > 1_700_000_000_000
          )
          .slice(0, 35)
          .map(([id, ts, name]): [string, number, string?] => [
            id,
            Math.round(ts),
            typeof name === 'string' ? name.slice(0, 32) : undefined,
          ])
      : undefined;

    const safeWr: Array<[string, number, number, number, number, number]> | undefined = Array.isArray(
      parsed.wr
    )
      ? parsed.wr
          .filter(
            (item): item is [string, number, number, number, number, number] =>
              Array.isArray(item) &&
              typeof item[0] === 'string' &&
              /^\d{4}-\d{2}-\d{2}$/.test(item[0]) &&
              typeof item[1] === 'number' &&
              typeof item[2] === 'number' &&
              typeof item[3] === 'number' &&
              typeof item[4] === 'number' &&
              Number.isFinite(item[4]) &&
              item[4] > 0 &&
              item[4] <= 100 &&
              typeof item[5] === 'number'
          )
          .slice(0, 8)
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
      br: safeBr,
      sb: safeSb,
      iv: safeIv && safeIv.length > 0 ? safeIv : undefined,
      wr: safeWr && safeWr.length > 0 ? safeWr : undefined,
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

async function redisPipeline(
  cfg: { url: string; token: string },
  commands: Array<Array<string | number>>
): Promise<Array<{ result?: unknown; error?: string }>> {
  if (commands.length === 0) return [];
  try {
    const res = await fetch(`${cfg.url}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(commands),
    });
    if (res.ok) {
      const data = (await res.json()) as unknown;
      if (Array.isArray(data)) {
        return data as Array<{ result?: unknown; error?: string }>;
      }
    }
  } catch {
    // Fall back to bounded sequential/batched redisCommand calls below
  }

  const results: Array<{ result?: unknown; error?: string }> = new Array(commands.length);
  const CONCURRENCY = 8;
  let cursor = 0;
  const worker = async () => {
    while (cursor < commands.length) {
      const idx = cursor++;
      try {
        const result = await redisCommand(cfg, commands[idx]);
        results[idx] = { result };
      } catch (err) {
        results[idx] = { error: err instanceof Error ? err.message : 'Redis error' };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, commands.length) }, () => worker()));
  return results;
}

function parseRedisFlatHash(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw) return out;
  if (Array.isArray(raw)) {
    for (let i = 0; i + 1 < raw.length; i += 2) {
      const k = raw[i];
      const v = raw[i + 1];
      if (typeof k === 'string' && typeof v === 'string') {
        out[k] = v;
      }
    }
  } else if (typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof v === 'string') out[k] = v;
    }
  }
  return out;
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

export const DEFAULT_APP_URL = 'https://getwallet.pro';

export function getSafeAppUrl(_req?: IncomingMessage): string {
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
      settledWeeks: parsed.settledWeeks || {},
    };
    globalThis.__gramWalletMemStore = loaded;
    return loaded;
  } catch {
    const empty: TelegramReferralStore = {
      users: {},
      codeToTelegramId: {},
      invitesByReferrer: {},
      pendingRefs: {},
      settledWeeks: {},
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
  const resolvedAppBase =
    appBase && appBase.startsWith('https://') ? appBase : getSafeAppUrl();
  const webAppUrl = pendingReferralCode
    ? `${resolvedAppBase}/?startapp=${encodeURIComponent(pendingReferralCode)}`
    : resolvedAppBase;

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

  const resolvedAppBase =
    appBase && appBase.startsWith('https://') ? appBase : getSafeAppUrl();
  if (resolvedAppBase && resolvedAppBase.startsWith('https://')) {
    payload.reply_markup = {
      inline_keyboard: [
        [
          {
            text: '💎 Open Wallet',
            web_app: { url: resolvedAppBase },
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

  const resolvedAppBase =
    appBase && appBase.startsWith('https://') ? appBase : getSafeAppUrl();
  if (resolvedAppBase && resolvedAppBase.startsWith('https://')) {
    payload.reply_markup = {
      inline_keyboard: [
        [
          {
            text: '💎 Open Wallet',
            web_app: { url: resolvedAppBase },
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
  if (
    typeof syncState.aub === 'number' &&
    Number.isFinite(syncState.aub) &&
    syncState.aub >= 0 &&
    typeof syncState.aut === 'number' &&
    Number.isFinite(syncState.aut) &&
    syncState.aut > (userRecord.adminUsdtUpdatedAt || 0)
  ) {
    userRecord.adminUsdtBalance = +syncState.aub.toFixed(2);
    userRecord.adminUsdtUpdatedAt = Math.round(syncState.aut);
    userRecord.adminUsdtBaselineSent =
      typeof syncState.aus === 'number' && Number.isFinite(syncState.aus) && syncState.aus >= 0
        ? +syncState.aus.toFixed(2)
        : 0;
  } else if (
    typeof syncState.ua === 'number' &&
    Number.isFinite(syncState.ua) &&
    typeof userRecord.adminUsdtAdjustment !== 'number' &&
    typeof userRecord.adminUsdtBalance !== 'number'
  ) {
    userRecord.adminUsdtAdjustment = +syncState.ua.toFixed(2);
  }
  if (
    typeof syncState.br === 'number' &&
    syncState.br > (userRecord.btcRewardTotal || 0)
  ) {
    userRecord.btcRewardTotal = syncState.br;
  }
  if (typeof syncState.sb === 'number' && syncState.sb > (userRecord.sentBtc || 0)) {
    userRecord.sentBtc = syncState.sb;
  }
  if (Array.isArray(syncState.wr) && syncState.wr.length > 0) {
    if (!Array.isArray(userRecord.weeklyRewards)) {
      userRecord.weeklyRewards = [];
    }
    let added = false;
    for (const [weekId, rank, invitesCount, rewardUsd, rewardBtc, distributedAt] of syncState.wr) {
      if (userRecord.weeklyRewards.some((r) => r.weekId === weekId)) continue;
      const [yr, mo, dy] = weekId.split('-').map(Number);
      const weekStartAt = Date.UTC(yr, (mo || 1) - 1, dy || 1, 0, 0, 0, 0);
      userRecord.weeklyRewards.push({
        weekId,
        weekStartAt,
        weekEndAt: weekStartAt + WEEK_MS,
        rank,
        invitesCount,
        rewardUsd: +rewardUsd.toFixed(2),
        rewardBtc: +rewardBtc.toFixed(8),
        btcPriceUsd: rewardBtc > 0 ? +(rewardUsd / rewardBtc).toFixed(2) : FALLBACK_BTC_PRICE_USD,
        distributedAt,
      });
      added = true;
    }
    if (added) {
      const sumBtc = +userRecord.weeklyRewards
        .reduce((s, r) => s + (r.rewardBtc || 0), 0)
        .toFixed(8);
      userRecord.btcRewardTotal = Math.max(userRecord.btcRewardTotal || 0, sumBtc);
    }
  }
}

export function computeAuthoritativeUserUsdt(
  userRecord: TelegramUserRecord,
  invitedFriends: TelegramInviteRecord[]
): number {
  if (
    typeof userRecord.adminUsdtBalance === 'number' &&
    Number.isFinite(userRecord.adminUsdtBalance) &&
    userRecord.adminUsdtBalance >= 0
  ) {
    const overrideAt =
      typeof userRecord.adminUsdtUpdatedAt === 'number' &&
      Number.isFinite(userRecord.adminUsdtUpdatedAt) &&
      userRecord.adminUsdtUpdatedAt > 0
        ? userRecord.adminUsdtUpdatedAt
        : 0;
    const newInvitesBonus =
      overrideAt > 0
        ? invitedFriends.reduce(
            (sum, inv) =>
              inv.joinedAt > overrideAt
                ? sum +
                  (typeof inv.rewardUsdt === 'number' && inv.rewardUsdt > 0
                    ? inv.rewardUsdt
                    : REFERRAL_REWARD_USDT)
                : sum,
            0
          )
        : 0;
    const newChannelBonus =
      overrideAt > 0 &&
      typeof userRecord.channelTaskClaimedAt === 'number' &&
      userRecord.channelTaskClaimedAt > overrideAt
        ? CHANNEL_TASK_REWARD_USDT
        : 0;
    const baselineSent =
      typeof userRecord.adminUsdtBaselineSent === 'number' &&
      Number.isFinite(userRecord.adminUsdtBaselineSent) &&
      userRecord.adminUsdtBaselineSent >= 0
        ? userRecord.adminUsdtBaselineSent
        : 0;
    const currentSent =
      typeof userRecord.sentUsdt === 'number' && userRecord.sentUsdt > 0 ? userRecord.sentUsdt : 0;
    const newSent = Math.max(0, currentSent - baselineSent);
    return Math.max(
      0,
      +(userRecord.adminUsdtBalance + newInvitesBonus + newChannelBonus - newSent).toFixed(2)
    );
  }

  const wb =
    typeof userRecord.welcomeBonusAmount === 'number' && userRecord.welcomeBonusAmount > 0
      ? userRecord.welcomeBonusAmount
      : 0;
  const friendTotal = invitedFriends.reduce(
    (sum, inv) =>
      sum +
      (typeof inv.rewardUsdt === 'number' && inv.rewardUsdt > 0
        ? inv.rewardUsdt
        : REFERRAL_REWARD_USDT),
    0
  );
  const inviteeBonus =
    userRecord.referredByCode || userRecord.referredByTelegramId ? REFERRAL_REWARD_USDT : 0;
  const channelBonus = userRecord.channelTaskClaimedAt ? CHANNEL_TASK_REWARD_USDT : 0;
  const adminAdj =
    typeof userRecord.adminUsdtAdjustment === 'number' &&
    Number.isFinite(userRecord.adminUsdtAdjustment)
      ? userRecord.adminUsdtAdjustment
      : 0;
  const sent = typeof userRecord.sentUsdt === 'number' && userRecord.sentUsdt > 0 ? userRecord.sentUsdt : 0;
  return Math.max(0, +(wb + friendTotal + inviteeBonus + channelBonus + adminAdj - sent).toFixed(2));
}

export function computeAuthoritativeUserBtc(userRecord: TelegramUserRecord): number {
  const rewardsSum = Array.isArray(userRecord.weeklyRewards)
    ? userRecord.weeklyRewards.reduce(
        (sum, r) => sum + (typeof r.rewardBtc === 'number' && r.rewardBtc > 0 ? r.rewardBtc : 0),
        0
      )
    : 0;
  const totalEarned = Math.max(
    typeof userRecord.btcRewardTotal === 'number' && userRecord.btcRewardTotal > 0
      ? userRecord.btcRewardTotal
      : 0,
    rewardsSum
  );
  const sent =
    typeof userRecord.sentBtc === 'number' && userRecord.sentBtc > 0 ? userRecord.sentBtc : 0;
  return Math.max(0, +(totalEarned - sent).toFixed(8));
}

export function getWeekBounds(ts = Date.now()): {
  weekId: string;
  weekStartAt: number;
  weekEndAt: number;
} {
  const weekIdx = Math.floor((ts - MONDAY_EPOCH_MS) / WEEK_MS);
  const weekStartAt = MONDAY_EPOCH_MS + weekIdx * WEEK_MS;
  const weekEndAt = weekStartAt + WEEK_MS;
  const d = new Date(weekStartAt);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return { weekId: `${yyyy}-${mm}-${dd}`, weekStartAt, weekEndAt };
}

export async function fetchLiveBtcPriceUsd(): Promise<number> {
  const cached = globalThis.__gramWalletBtcPriceCache;
  if (cached && Date.now() - cached.fetchedAt < 60_000 && cached.priceUsd > 1000) {
    return cached.priceUsd;
  }

  const tryFetch = async (url: string, extractor: (data: unknown) => number | undefined) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) return undefined;
      const json = (await res.json()) as unknown;
      const price = extractor(json);
      if (typeof price === 'number' && Number.isFinite(price) && price > 1000 && price < 10_000_000) {
        return +price.toFixed(2);
      }
      return undefined;
    } catch {
      return undefined;
    } finally {
      clearTimeout(timer);
    }
  };

  const coinbasePrice = await tryFetch(
    'https://api.coinbase.com/v2/prices/BTC-USD/spot',
    (d) => Number((d as { data?: { amount?: string } })?.data?.amount)
  );
  if (coinbasePrice) {
    globalThis.__gramWalletBtcPriceCache = { priceUsd: coinbasePrice, fetchedAt: Date.now() };
    return coinbasePrice;
  }

  const coingeckoPrice = await tryFetch(
    'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd',
    (d) => Number((d as { bitcoin?: { usd?: number } })?.bitcoin?.usd)
  );
  if (coingeckoPrice) {
    globalThis.__gramWalletBtcPriceCache = { priceUsd: coingeckoPrice, fetchedAt: Date.now() };
    return coingeckoPrice;
  }

  return cached?.priceUsd || FALLBACK_BTC_PRICE_USD;
}

interface RawLeaderboardCandidate {
  telegramId: string;
  displayName: string;
  handle: string;
  invitesCount: number;
  lastInviteAt: number;
}

export function allocateWeeklyPrizes(
  candidates: RawLeaderboardCandidate[],
  btcPriceUsd: number
): Array<
  RawLeaderboardCandidate & {
    rank: number;
    rewardUsd: number;
    rewardBtc: number;
  }
> {
  const safePrice =
    typeof btcPriceUsd === 'number' && Number.isFinite(btcPriceUsd) && btcPriceUsd > 1000
      ? btcPriceUsd
      : FALLBACK_BTC_PRICE_USD;
  const sorted = [...candidates]
    .filter((c) => c.invitesCount > 0)
    .sort((a, b) => {
      if (b.invitesCount !== a.invitesCount) return b.invitesCount - a.invitesCount;
      if (a.lastInviteAt !== b.lastInviteAt) return a.lastInviteAt - b.lastInviteAt;
      return a.telegramId.localeCompare(b.telegramId);
    });

  const activeTop = sorted.slice(0, WEEKLY_PRIZE_WEIGHTS.length);
  const totalWeight = activeTop.reduce(
    (sum, _, idx) => sum + (WEEKLY_PRIZE_WEIGHTS[idx] || 0),
    0
  );

  if (sorted.length === 0 || totalWeight <= 0) {
    return [];
  }

  const allocatedUsd = activeTop.map((_, idx) =>
    +((WEEKLY_POOL_USD * WEEKLY_PRIZE_WEIGHTS[idx]) / totalWeight).toFixed(2)
  );
  const sumUsd = allocatedUsd.reduce((s, v) => s + v, 0);
  const centDiff = +(WEEKLY_POOL_USD - sumUsd).toFixed(2);
  if (Math.abs(centDiff) > 0 && allocatedUsd.length > 0) {
    allocatedUsd[0] = +(allocatedUsd[0] + centDiff).toFixed(2);
  }

  return sorted.map((c, idx) => {
    const rewardUsd = idx < allocatedUsd.length ? allocatedUsd[idx] : 0;
    const rewardBtc = rewardUsd > 0 ? +(rewardUsd / safePrice).toFixed(8) : 0;
    return {
      ...c,
      rank: idx + 1,
      rewardUsd,
      rewardBtc,
    };
  });
}

export function settleCompletedWeeksInStore(
  store: TelegramReferralStore,
  now: number,
  btcPriceUsd: number
): WeeklyLeaderboardPayout[] {
  if (!store.settledWeeks) {
    store.settledWeeks = {};
  }
  const currentWeek = getWeekBounds(now);
  const pastWeeks = new Map<string, { weekStartAt: number; weekEndAt: number }>();

  for (const invites of Object.values(store.invitesByReferrer)) {
    for (const inv of invites) {
      if (!inv || typeof inv.joinedAt !== 'number') continue;
      if (inv.joinedAt < currentWeek.weekStartAt) {
        const bounds = getWeekBounds(inv.joinedAt);
        const existingSettled = store.settledWeeks[bounds.weekId];
        if (!existingSettled || !existingSettled.winners || existingSettled.winners.length === 0) {
          pastWeeks.set(bounds.weekId, {
            weekStartAt: bounds.weekStartAt,
            weekEndAt: bounds.weekEndAt,
          });
        }
      }
    }
  }

  if (pastWeeks.size === 0) return [];

  const sortedWeeks = Array.from(pastWeeks.entries()).sort(
    (a, b) => a[1].weekStartAt - b[1].weekStartAt
  );
  const newlyCredited: WeeklyLeaderboardPayout[] = [];

  for (const [weekId, bounds] of sortedWeeks) {
    const existingSettled = store.settledWeeks[weekId];
    if (existingSettled && existingSettled.winners && existingSettled.winners.length > 0) {
      continue;
    }

    const candidates: RawLeaderboardCandidate[] = [];
    for (const [referrerId, invites] of Object.entries(store.invitesByReferrer)) {
      const weekInvites = invites.filter(
        (inv) => inv.joinedAt >= bounds.weekStartAt && inv.joinedAt < bounds.weekEndAt
      );
      if (weekInvites.length === 0) continue;
      const refUser = store.users[referrerId];
      const lastInviteAt = weekInvites.reduce(
        (max, inv) => Math.max(max, inv.joinedAt),
        bounds.weekStartAt
      );
      candidates.push({
        telegramId: referrerId,
        displayName: refUser?.displayName || `User ${referrerId.slice(-4)}`,
        handle: refUser?.handle || `@id${referrerId}`,
        invitesCount: weekInvites.length,
        lastInviteAt,
      });
    }

    const ranked = allocateWeeklyPrizes(candidates, btcPriceUsd);
    const winningEntries = ranked.filter((r) => r.rewardUsd > 0 && r.rewardBtc > 0);
    const winners: WeeklyLeaderboardPayout[] = winningEntries.map((w) => ({
      weekId,
      weekStartAt: bounds.weekStartAt,
      weekEndAt: bounds.weekEndAt,
      rank: w.rank,
      invitesCount: w.invitesCount,
      rewardUsd: w.rewardUsd,
      rewardBtc: w.rewardBtc,
      btcPriceUsd,
      distributedAt: now,
      telegramId: w.telegramId,
      displayName: w.displayName,
      handle: w.handle,
    }));

    const totalDistributedUsd = +winners.reduce((s, w) => s + w.rewardUsd, 0).toFixed(2);
    const totalDistributedBtc = +winners.reduce((s, w) => s + w.rewardBtc, 0).toFixed(8);

    store.settledWeeks[weekId] = {
      weekId,
      weekStartAt: bounds.weekStartAt,
      weekEndAt: bounds.weekEndAt,
      btcPriceUsd,
      totalPoolUsd: WEEKLY_POOL_USD,
      totalDistributedUsd,
      totalDistributedBtc,
      distributedAt: now,
      winners,
    };

    for (const payout of winners) {
      const winnerId = payout.telegramId;
      if (!winnerId) continue;
      let userRec = store.users[winnerId];
      if (!userRec) {
        userRec = {
          telegramId: winnerId,
          referralCode: `ref_tg_${winnerId}`,
          displayName: payout.displayName || 'Friend',
          handle: payout.handle || `@id${winnerId}`,
          referredByCode: '',
          referredByTelegramId: '',
          referredByName: '',
          joinedAt: now,
          updatedAt: now,
        };
        store.users[winnerId] = userRec;
      }
      if (!Array.isArray(userRec.weeklyRewards)) {
        userRec.weeklyRewards = [];
      }
      if (!userRec.weeklyRewards.some((r) => r.weekId === weekId)) {
        const cleanPayout: WeeklyLeaderboardPayout = {
          weekId: payout.weekId,
          weekStartAt: payout.weekStartAt,
          weekEndAt: payout.weekEndAt,
          rank: payout.rank,
          invitesCount: payout.invitesCount,
          rewardUsd: payout.rewardUsd,
          rewardBtc: payout.rewardBtc,
          btcPriceUsd: payout.btcPriceUsd,
          distributedAt: payout.distributedAt,
        };
        userRec.weeklyRewards = [cleanPayout, ...userRec.weeklyRewards];
        userRec.btcRewardTotal = +((userRec.btcRewardTotal || 0) + payout.rewardBtc).toFixed(8);
        userRec.btcBalance = computeAuthoritativeUserBtc(userRec);
        userRec.updatedAt = now;
        newlyCredited.push(payout);
      }
    }
  }

  return newlyCredited;
}

export function buildWeeklyLeaderboardFromStore(
  store: TelegramReferralStore,
  currentTgId: string | null,
  now: number,
  btcPriceUsd: number
): WeeklyLeaderboardSummary {
  const currentWeek = getWeekBounds(now);
  const candidates: RawLeaderboardCandidate[] = [];
  let totalWeeklyInvites = 0;

  for (const [referrerId, invites] of Object.entries(store.invitesByReferrer)) {
    const weekInvites = invites.filter(
      (inv) => inv.joinedAt >= currentWeek.weekStartAt && inv.joinedAt < currentWeek.weekEndAt
    );
    if (weekInvites.length === 0) continue;
    totalWeeklyInvites += weekInvites.length;
    const refUser = store.users[referrerId];
    const lastInviteAt = weekInvites.reduce(
      (max, inv) => Math.max(max, inv.joinedAt),
      currentWeek.weekStartAt
    );
    candidates.push({
      telegramId: referrerId,
      displayName: refUser?.displayName || `User ${referrerId.slice(-4)}`,
      handle: refUser?.handle || `@id${referrerId}`,
      invitesCount: weekInvites.length,
      lastInviteAt,
    });
  }

  const ranked = allocateWeeklyPrizes(candidates, btcPriceUsd);
  const entries: LeaderboardEntryPublic[] = ranked.slice(0, 10).map((r) => ({
    rank: r.rank,
    displayName: r.displayName,
    handle: r.handle,
    invitesCount: r.invitesCount,
    estimatedRewardUsd: r.rewardUsd,
    estimatedRewardBtc: r.rewardBtc,
    isCurrentUser: Boolean(currentTgId && r.telegramId === currentTgId),
    lastInviteAt: r.lastInviteAt,
  }));

  const myEntry = currentTgId ? ranked.find((r) => r.telegramId === currentTgId) : undefined;

  const settledList = Object.values(store.settledWeeks || {})
    .filter((s) => s.winners && s.winners.length > 0)
    .sort((a, b) => b.weekStartAt - a.weekStartAt);
  const lastSettlementRaw = settledList[0] || null;
  const lastSettlement: LeaderboardSettlementRecord | null = lastSettlementRaw
    ? {
        ...lastSettlementRaw,
        winners: lastSettlementRaw.winners.map((w) => ({
          weekId: w.weekId,
          weekStartAt: w.weekStartAt,
          weekEndAt: w.weekEndAt,
          rank: w.rank,
          invitesCount: w.invitesCount,
          rewardUsd: w.rewardUsd,
          rewardBtc: w.rewardBtc,
          btcPriceUsd: w.btcPriceUsd,
          distributedAt: w.distributedAt,
          displayName: w.displayName,
          handle: w.handle,
        })),
      }
    : null;

  const currentUserRec = currentTgId ? store.users[currentTgId] : undefined;
  return {
    weekId: currentWeek.weekId,
    weekStartAt: currentWeek.weekStartAt,
    weekEndAt: currentWeek.weekEndAt,
    serverNow: now,
    poolUsd: WEEKLY_POOL_USD,
    btcPriceUsd,
    poolBtcEstimate: +(WEEKLY_POOL_USD / btcPriceUsd).toFixed(8),
    totalWeeklyInvites,
    qualifiedParticipants: ranked.length,
    entries,
    myRank: myEntry ? myEntry.rank : null,
    myWeeklyInvites: myEntry ? myEntry.invitesCount : 0,
    myEstimatedRewardUsd: myEntry ? myEntry.rewardUsd : 0,
    myEstimatedRewardBtc: myEntry ? myEntry.rewardBtc : 0,
    lastSettlement,
    myWeeklyRewards: currentUserRec?.weeklyRewards || [],
  };
}

export async function sendWeeklyWinnerNotifications(params: {
  botToken: string;
  winners: WeeklyLeaderboardPayout[];
  appBase?: string;
}): Promise<void> {
  const { botToken, winners, appBase } = params;
  if (!botToken || winners.length === 0) return;

  await Promise.allSettled(
    winners
      .filter((w) => w.telegramId && w.rewardBtc > 0)
      .map((w) => {
        const text = [
          '🏆 <b>Weekly Referral Leaderboard Payout!</b>',
          '',
          `You ranked <b>#${w.rank}</b> for the week of <b>${w.weekId}</b> with <b>${w.invitesCount}</b> referral${w.invitesCount === 1 ? '' : 's'}.`,
          `Automatic BTC distribution credited: <b>+${w.rewardBtc.toFixed(6)} BTC</b> ($${w.rewardUsd.toFixed(2)} USD).`,
        ].join('\n');

        const payload: Record<string, unknown> = {
          chat_id: w.telegramId,
          text,
          parse_mode: 'HTML',
        };
        const resolvedAppBase =
          appBase && appBase.startsWith('https://') ? appBase : getSafeAppUrl();
        if (resolvedAppBase && resolvedAppBase.startsWith('https://')) {
          payload.reply_markup = {
            inline_keyboard: [[{ text: '💎 View BTC in Wallet', web_app: { url: resolvedAppBase } }]],
          };
        }
        return callTelegramBotApi(botToken, 'sendMessage', payload);
      })
  );
}

interface RedisWeeklyEntry {
  telegramId: string;
  displayName: string;
  handle: string;
  count: number;
  lastInviteAt: number;
}

export async function fetchTelegramUserProfileViaBot(
  botToken: string,
  telegramId: string
): Promise<{ displayName: string; handle: string } | null> {
  if (!botToken || !/^\d+$/.test(telegramId)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1600);
  try {
    const res = await fetch(
      `https://api.telegram.org/bot${encodeURIComponent(botToken)}/getChat`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: Number(telegramId) }),
        signal: controller.signal,
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      ok?: boolean;
      result?: {
        first_name?: string;
        last_name?: string;
        username?: string;
      };
    };
    if (!data?.ok || !data.result) return null;
    const firstName = String(data.result.first_name || '').trim().slice(0, 64);
    const lastName = String(data.result.last_name || '').trim().slice(0, 64);
    const username = String(data.result.username || '').replace(/^@/, '').trim().slice(0, 64);
    const displayName =
      [firstName, lastName].filter(Boolean).join(' ').trim() || username || '';
    const handle = username ? `@${username}` : `@id${telegramId}`;
    if (!displayName && !username) return null;
    return {
      displayName: (displayName || `User ${telegramId.slice(-4)}`).slice(0, 64),
      handle: handle.slice(0, 64),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function recordRedisWeeklyInvite(
  redisCfg: { url: string; token: string },
  referrer: TelegramUserRecord,
  joinedAt: number
): Promise<void> {
  const bounds = getWeekBounds(joinedAt);
  const weekKey = `gw:lb:week:${bounds.weekId}`;
  const raw = await redisCommand<string>(redisCfg, ['HGET', weekKey, referrer.telegramId]);
  let entry: RedisWeeklyEntry;
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<RedisWeeklyEntry>;
      entry = {
        telegramId: referrer.telegramId,
        displayName: referrer.displayName || parsed.displayName || 'Friend',
        handle: referrer.handle || parsed.handle || `@id${referrer.telegramId}`,
        count: (typeof parsed.count === 'number' ? parsed.count : 0) + 1,
        lastInviteAt: Math.max(joinedAt, parsed.lastInviteAt || 0),
      };
    } catch {
      entry = {
        telegramId: referrer.telegramId,
        displayName: referrer.displayName || 'Friend',
        handle: referrer.handle || `@id${referrer.telegramId}`,
        count: 1,
        lastInviteAt: joinedAt,
      };
    }
  } else {
    entry = {
      telegramId: referrer.telegramId,
      displayName: referrer.displayName || 'Friend',
      handle: referrer.handle || `@id${referrer.telegramId}`,
      count: 1,
      lastInviteAt: joinedAt,
    };
  }
  await redisCommand(redisCfg, ['HSET', weekKey, referrer.telegramId, JSON.stringify(entry)]);
  await redisCommand(redisCfg, ['SADD', 'gw:lb:active_weeks', bounds.weekId]);
}

export async function reconcileRedisUserWeeklyLeaderboard(
  redisCfg: { url: string; token: string },
  referrer: TelegramUserRecord,
  invites: TelegramInviteRecord[],
  now = Date.now()
): Promise<void> {
  if (!referrer.telegramId) return;

  const currentWeek = getWeekBounds(now);
  const grouped = new Map<string, { count: number; lastInviteAt: number }>();
  for (const inv of invites) {
    if (!inv || typeof inv.joinedAt !== 'number') continue;
    const bounds = getWeekBounds(inv.joinedAt);
    const prev = grouped.get(bounds.weekId);
    if (prev) {
      prev.count += 1;
      if (inv.joinedAt > prev.lastInviteAt) prev.lastInviteAt = inv.joinedAt;
    } else {
      grouped.set(bounds.weekId, { count: 1, lastInviteAt: inv.joinedAt });
    }
  }

  if (!grouped.has(currentWeek.weekId)) {
    await redisCommand(redisCfg, [
      'HDEL',
      `gw:lb:week:${currentWeek.weekId}`,
      referrer.telegramId,
    ]);
  }

  for (const [weekId, stats] of grouped.entries()) {
    if (weekId < currentWeek.weekId) {
      const alreadySettledRaw = await redisCommand<string>(redisCfg, [
        'GET',
        `gw:lb:settled:${weekId}`,
      ]);
      if (alreadySettledRaw) {
        try {
          const parsedSettled = JSON.parse(alreadySettledRaw) as LeaderboardSettlementRecord;
          if (parsedSettled.winners && parsedSettled.winners.length > 0) {
            continue;
          }
        } catch {
          continue;
        }
      }
    }
    const weekKey = `gw:lb:week:${weekId}`;
    const entry: RedisWeeklyEntry = {
      telegramId: referrer.telegramId,
      displayName: referrer.displayName || `User ${referrer.telegramId.slice(-4)}`,
      handle: referrer.handle || `@id${referrer.telegramId}`,
      count: stats.count,
      lastInviteAt: stats.lastInviteAt,
    };
    await redisCommand(redisCfg, ['HSET', weekKey, referrer.telegramId, JSON.stringify(entry)]);
    await redisCommand(redisCfg, ['SADD', 'gw:lb:active_weeks', weekId]);
  }
}

function isPlaceholderIdentity(user?: { displayName?: string; handle?: string } | null): boolean {
  if (!user) return true;
  const name = (user.displayName || '').trim();
  const handle = (user.handle || '').trim();
  if (!name || name === 'Friend' || /^User \d+$/i.test(name)) return true;
  if (!handle || /^@id\d+$/.test(handle)) return true;
  return false;
}

async function listAllRedisKeys(
  redisCfg: { url: string; token: string },
  pattern: string
): Promise<string[]> {
  try {
    const direct = await redisCommand<string[]>(redisCfg, ['KEYS', pattern]);
    if (Array.isArray(direct)) {
      return direct.filter((k): k is string => typeof k === 'string');
    }
  } catch {
    // Fall back to SCAN below
  }

  const prefix = pattern.replace(/\*$/, '');
  const collected = new Set<string>();
  let cursor = '0';
  for (let step = 0; step < 200; step += 1) {
    const scanRes = await redisCommand<[string | number, string[]]>(redisCfg, [
      'SCAN',
      cursor,
      'MATCH',
      pattern,
      'COUNT',
      200,
    ]);
    if (!Array.isArray(scanRes) || scanRes.length < 2) break;
    const nextCursor = String(scanRes[0] ?? '0');
    const keys = Array.isArray(scanRes[1]) ? scanRes[1] : [];
    for (const k of keys) {
      if (typeof k === 'string' && (!prefix || k.startsWith(prefix))) {
        collected.add(k);
      }
    }
    cursor = nextCursor;
    if (cursor === '0') break;
  }
  return Array.from(collected);
}

export async function backfillRedisWeeklyLeaderboardIfNeeded(params: {
  redisCfg: { url: string; token: string };
  botToken?: string;
  now?: number;
  force?: boolean;
}): Promise<void> {
  const { redisCfg, botToken, now = Date.now(), force = false } = params;
  const currentWeek = getWeekBounds(now);
  const markerKey = `gw:lb:backfill:v2:${currentWeek.weekId}`;
  if (!force) {
    const existingMarker = await redisCommand<string>(redisCfg, ['GET', markerKey]);
    if (existingMarker) return;
  }

  const lockRes = await redisCommand<string>(redisCfg, [
    'SET',
    `gw:lb:backfill_lock:${currentWeek.weekId}`,
    String(now),
    'EX',
    15,
    'NX',
  ]);
  if (lockRes !== 'OK') return;

  try {
    const userKeys = await listAllRedisKeys(redisCfg, 'gw:user:*');
    const codeCache = new Map<string, string>();
    const touchedReferrerIds = new Set<string>();

    // Phase 1: Reconstruct missing gw:invites:* hashes from gw:user:* referral attributions
    for (const userKey of userKeys) {
      const inviteeRaw = await redisCommand<string>(redisCfg, ['GET', userKey]);
      if (!inviteeRaw) continue;
      let invitee: TelegramUserRecord;
      try {
        invitee = JSON.parse(inviteeRaw) as TelegramUserRecord;
      } catch {
        continue;
      }
      if (!invitee?.telegramId || !/^\d+$/.test(invitee.telegramId)) continue;

      let refId = (invitee.referredByTelegramId || '').trim();
      const refCode = (invitee.referredByCode || '').trim();
      if (!refId && refCode) {
        const tgMatch = /^ref_tg_(\d+)$/.exec(refCode);
        if (tgMatch) {
          refId = tgMatch[1];
        } else {
          if (!codeCache.has(refCode)) {
            const lookedUp = await redisCommand<string>(redisCfg, ['GET', `gw:code:${refCode}`]);
            if (lookedUp) codeCache.set(refCode, lookedUp);
          }
          refId = codeCache.get(refCode) || '';
        }
        if (refId) {
          invitee.referredByTelegramId = refId;
          await redisCommand(redisCfg, ['SET', `gw:user:${invitee.telegramId}`, JSON.stringify(invitee)]);
        }
      }

      if (!refId || !/^\d+$/.test(refId) || refId === invitee.telegramId) continue;

      const existingHashVal = await redisCommand<string>(redisCfg, [
        'HGET',
        `gw:invites:${refId}`,
        invitee.telegramId,
      ]);
      if (!existingHashVal) {
        const refUserRaw = await redisCommand<string>(redisCfg, ['GET', `gw:user:${refId}`]);
        let refAdminAdjustedAt = 0;
        if (refUserRaw) {
          try {
            refAdminAdjustedAt = (JSON.parse(refUserRaw) as TelegramUserRecord).adminAdjustedAt || 0;
          } catch {
            refAdminAdjustedAt = 0;
          }
        }
        const attributedJoinedAt =
          typeof invitee.walletCreatedAt === 'number' && invitee.walletCreatedAt > 1_700_000_000_000
            ? invitee.walletCreatedAt
            : typeof invitee.joinedAt === 'number' && invitee.joinedAt > 1_700_000_000_000
              ? invitee.joinedAt
              : now;
        if (refAdminAdjustedAt > 0 && attributedJoinedAt <= refAdminAdjustedAt) {
          continue;
        }
        const reconstructed: TelegramInviteRecord = {
          id: `tg_${invitee.telegramId}`,
          referrerTelegramId: refId,
          inviteeTelegramId: invitee.telegramId,
          inviteeName: invitee.displayName || 'Friend',
          inviteeHandle: invitee.handle || `@id${invitee.telegramId}`,
          referralCode: refCode || `ref_tg_${refId}`,
          rewardUsdt: REFERRAL_REWARD_USDT,
          joinedAt: attributedJoinedAt,
        };
        await redisCommand(redisCfg, [
          'HSETNX',
          `gw:invites:${refId}`,
          invitee.telegramId,
          JSON.stringify(reconstructed),
        ]);
        await redisCommand(redisCfg, [
          'SET',
          `gw:invitee_claimed:${invitee.telegramId}`,
          refId,
          'NX',
        ]);
        touchedReferrerIds.add(refId);
      }
    }

    // Phase 2: Reconcile all gw:invites:* hashes into weekly leaderboard & hydrate referrer usernames
    const inviteKeys = await listAllRedisKeys(redisCfg, 'gw:invites:*');
    for (const tid of touchedReferrerIds) {
      const expectedKey = `gw:invites:${tid}`;
      if (!inviteKeys.includes(expectedKey)) inviteKeys.push(expectedKey);
    }

    for (const key of inviteKeys) {
      const referrerId = key.slice('gw:invites:'.length).trim();
      if (!/^\d+$/.test(referrerId)) continue;
      const rawInvites = await redisCommand(redisCfg, ['HGETALL', key]);
      const invites = parseRedisHashInvites(rawInvites);
      if (invites.length === 0) continue;

      const userRaw = await redisCommand<string>(redisCfg, ['GET', `gw:user:${referrerId}`]);
      let userRecord: TelegramUserRecord = userRaw
        ? (JSON.parse(userRaw) as TelegramUserRecord)
        : {
            telegramId: referrerId,
            referralCode: `ref_tg_${referrerId}`,
            displayName: 'Friend',
            handle: `@id${referrerId}`,
            referredByCode: '',
            referredByTelegramId: '',
            referredByName: '',
            joinedAt: now,
            updatedAt: now,
          };

      if (isPlaceholderIdentity(userRecord) && botToken) {
        const fetched = await fetchTelegramUserProfileViaBot(botToken, referrerId);
        if (fetched) {
          userRecord = {
            ...userRecord,
            displayName: fetched.displayName,
            handle: fetched.handle,
            updatedAt: now,
          };
          await redisCommand(redisCfg, [
            'SET',
            `gw:user:${referrerId}`,
            JSON.stringify(userRecord),
          ]);
        }
      }

      await reconcileRedisUserWeeklyLeaderboard(redisCfg, userRecord, invites, now);
    }

    await redisCommand(redisCfg, ['SET', markerKey, '1', 'EX', 45]);
  } finally {
    await redisCommand(redisCfg, ['DEL', `gw:lb:backfill_lock:${currentWeek.weekId}`]);
  }
}

function parseRedisWeeklyHash(raw: unknown): RedisWeeklyEntry[] {
  const list: RedisWeeklyEntry[] = [];
  if (!raw) return list;
  const pushVal = (val: unknown) => {
    if (typeof val !== 'string') return;
    try {
      const parsed = JSON.parse(val) as Partial<RedisWeeklyEntry>;
      if (parsed.telegramId && typeof parsed.count === 'number' && parsed.count > 0) {
        list.push({
          telegramId: parsed.telegramId,
          displayName: parsed.displayName || `User ${parsed.telegramId.slice(-4)}`,
          handle: parsed.handle || `@id${parsed.telegramId}`,
          count: parsed.count,
          lastInviteAt: typeof parsed.lastInviteAt === 'number' ? parsed.lastInviteAt : 0,
        });
      }
    } catch {
      // Skip malformed entry
    }
  };
  if (Array.isArray(raw)) {
    for (let i = 1; i < raw.length; i += 2) pushVal(raw[i]);
  } else if (typeof raw === 'object') {
    for (const val of Object.values(raw as Record<string, unknown>)) pushVal(val);
  }
  return list;
}

async function ensureWinnerRewardsSyncedFromSettlementRedis(
  redisCfg: { url: string; token: string },
  userRecord: TelegramUserRecord,
  settlement: LeaderboardSettlementRecord,
  now: number
): Promise<boolean> {
  if (!settlement?.winners || settlement.winners.length === 0) return false;
  const match = settlement.winners.find((w) => w.telegramId === userRecord.telegramId && w.rewardBtc > 0);
  if (!match) return false;
  if (!Array.isArray(userRecord.weeklyRewards)) {
    userRecord.weeklyRewards = [];
  }
  if (userRecord.weeklyRewards.some((r) => r.weekId === settlement.weekId)) {
    return false;
  }
  userRecord.weeklyRewards = [
    {
      weekId: settlement.weekId,
      weekStartAt: settlement.weekStartAt,
      weekEndAt: settlement.weekEndAt,
      rank: match.rank,
      invitesCount: match.invitesCount,
      rewardUsd: match.rewardUsd,
      rewardBtc: match.rewardBtc,
      btcPriceUsd: match.btcPriceUsd,
      distributedAt: match.distributedAt || now,
    },
    ...userRecord.weeklyRewards,
  ];
  const rewardsSum = +userRecord.weeklyRewards
    .reduce((s, r) => s + (r.rewardBtc || 0), 0)
    .toFixed(8);
  userRecord.btcRewardTotal = Math.max(
    +((userRecord.btcRewardTotal || 0) + match.rewardBtc).toFixed(8),
    rewardsSum
  );
  userRecord.btcBalance = computeAuthoritativeUserBtc(userRecord);
  userRecord.updatedAt = now;
  return true;
}

async function reconcileUserWeeklyPayoutsRedis(
  redisCfg: { url: string; token: string },
  userRecord: TelegramUserRecord,
  now: number
): Promise<boolean> {
  let mutated = false;
  const settledKeys = await listAllRedisKeys(redisCfg, 'gw:lb:settled:*');
  for (const key of settledKeys) {
    const raw = await redisCommand<string>(redisCfg, ['GET', key]);
    if (!raw) continue;
    try {
      const settlement = JSON.parse(raw) as LeaderboardSettlementRecord;
      if (await ensureWinnerRewardsSyncedFromSettlementRedis(redisCfg, userRecord, settlement, now)) {
        mutated = true;
      }
    } catch {
      // Skip malformed settlement record
    }
  }
  if (mutated) {
    await redisCommand(redisCfg, ['SET', `gw:user:${userRecord.telegramId}`, JSON.stringify(userRecord)]);
  }
  return mutated;
}

export async function settleCompletedWeeksRedis(
  redisCfg: { url: string; token: string },
  now: number,
  btcPriceUsd: number
): Promise<WeeklyLeaderboardPayout[]> {
  const currentWeek = getWeekBounds(now);
  const [activeWeeksRaw, weekKeysRaw] = await Promise.all([
    redisCommand<string[]>(redisCfg, ['SMEMBERS', 'gw:lb:active_weeks']),
    listAllRedisKeys(redisCfg, 'gw:lb:week:*'),
  ]);

  const candidateWeekIds = new Set<string>();
  if (Array.isArray(activeWeeksRaw)) {
    for (const w of activeWeeksRaw) {
      if (typeof w === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(w) && w < currentWeek.weekId) {
        candidateWeekIds.add(w);
      }
    }
  }
  for (const key of weekKeysRaw) {
    const weekId = key.slice('gw:lb:week:'.length).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(weekId) && weekId < currentWeek.weekId) {
      candidateWeekIds.add(weekId);
    }
  }

  const pastWeeks = Array.from(candidateWeekIds).sort();
  if (pastWeeks.length === 0) return [];

  const newlyCredited: WeeklyLeaderboardPayout[] = [];

  for (const weekId of pastWeeks) {
    const hashRawPre = await redisCommand(redisCfg, ['HGETALL', `gw:lb:week:${weekId}`]);
    const preEntries = parseRedisWeeklyHash(hashRawPre);
    const alreadySettledRaw = await redisCommand<string>(redisCfg, [
      'GET',
      `gw:lb:settled:${weekId}`,
    ]);
    if (alreadySettledRaw) {
      let skipWeek = true;
      try {
        const parsedSettled = JSON.parse(alreadySettledRaw) as LeaderboardSettlementRecord;
        if ((!parsedSettled.winners || parsedSettled.winners.length === 0) && preEntries.length > 0) {
          skipWeek = false;
        }
      } catch {
        skipWeek = true;
      }
      if (skipWeek) {
        await redisCommand(redisCfg, ['SREM', 'gw:lb:active_weeks', weekId]);
        continue;
      }
    }

    const lockRes = await redisCommand<string>(redisCfg, [
      'SET',
      `gw:lb:settle_lock:${weekId}`,
      String(now),
      'EX',
      30,
      'NX',
    ]);
    if (lockRes !== 'OK') continue;

    try {
      const hashRaw = await redisCommand(redisCfg, ['HGETALL', `gw:lb:week:${weekId}`]);
      const entries = parseRedisWeeklyHash(hashRaw);

      const doubleCheckRaw = await redisCommand<string>(redisCfg, [
        'GET',
        `gw:lb:settled:${weekId}`,
      ]);
      if (doubleCheckRaw) {
        let skipWeek = true;
        try {
          const parsedSettled = JSON.parse(doubleCheckRaw) as LeaderboardSettlementRecord;
          if ((!parsedSettled.winners || parsedSettled.winners.length === 0) && entries.length > 0) {
            skipWeek = false;
          }
        } catch {
          skipWeek = true;
        }
        if (skipWeek) {
          await redisCommand(redisCfg, ['SREM', 'gw:lb:active_weeks', weekId]);
          continue;
        }
      }

      const [yr, mo, dy] = weekId.split('-').map(Number);
      const weekStartAt = Date.UTC(yr, (mo || 1) - 1, dy || 1, 0, 0, 0, 0);
      const weekEndAt = weekStartAt + WEEK_MS;

      const ranked = allocateWeeklyPrizes(
        entries.map((e) => ({
          telegramId: e.telegramId,
          displayName: e.displayName,
          handle: e.handle,
          invitesCount: e.count,
          lastInviteAt: e.lastInviteAt || weekStartAt,
        })),
        btcPriceUsd
      );
      const winningEntries = ranked.filter((r) => r.rewardUsd > 0 && r.rewardBtc > 0);
      const winners: WeeklyLeaderboardPayout[] = winningEntries.map((w) => ({
        weekId,
        weekStartAt,
        weekEndAt,
        rank: w.rank,
        invitesCount: w.invitesCount,
        rewardUsd: w.rewardUsd,
        rewardBtc: w.rewardBtc,
        btcPriceUsd,
        distributedAt: now,
        telegramId: w.telegramId,
        displayName: w.displayName,
        handle: w.handle,
      }));

      // Credit every winner BEFORE marking the week settled so partial failures safely retry
      for (const payout of winners) {
        const winnerId = payout.telegramId;
        if (!winnerId) continue;
        const userRaw = await redisCommand<string>(redisCfg, ['GET', `gw:user:${winnerId}`]);
        const userRec: TelegramUserRecord = userRaw
          ? (JSON.parse(userRaw) as TelegramUserRecord)
          : {
              telegramId: winnerId,
              referralCode: `ref_tg_${winnerId}`,
              displayName: payout.displayName || 'Friend',
              handle: payout.handle || `@id${winnerId}`,
              referredByCode: '',
              referredByTelegramId: '',
              referredByName: '',
              joinedAt: now,
              updatedAt: now,
            };
        if (!Array.isArray(userRec.weeklyRewards)) {
          userRec.weeklyRewards = [];
        }
        if (!userRec.weeklyRewards.some((r) => r.weekId === weekId)) {
          userRec.weeklyRewards = [
            {
              weekId: payout.weekId,
              weekStartAt: payout.weekStartAt,
              weekEndAt: payout.weekEndAt,
              rank: payout.rank,
              invitesCount: payout.invitesCount,
              rewardUsd: payout.rewardUsd,
              rewardBtc: payout.rewardBtc,
              btcPriceUsd: payout.btcPriceUsd,
              distributedAt: payout.distributedAt,
            },
            ...userRec.weeklyRewards,
          ];
          const rewardsSum = +userRec.weeklyRewards
            .reduce((s, r) => s + (r.rewardBtc || 0), 0)
            .toFixed(8);
          userRec.btcRewardTotal = Math.max(
            +((userRec.btcRewardTotal || 0) + payout.rewardBtc).toFixed(8),
            rewardsSum
          );
          userRec.btcBalance = computeAuthoritativeUserBtc(userRec);
          userRec.updatedAt = now;
          await redisCommand(redisCfg, ['SET', `gw:user:${winnerId}`, JSON.stringify(userRec)]);
          newlyCredited.push(payout);
        }
      }

      const settlement: LeaderboardSettlementRecord = {
        weekId,
        weekStartAt,
        weekEndAt,
        btcPriceUsd,
        totalPoolUsd: WEEKLY_POOL_USD,
        totalDistributedUsd: +winners.reduce((s, w) => s + w.rewardUsd, 0).toFixed(2),
        totalDistributedBtc: +winners.reduce((s, w) => s + w.rewardBtc, 0).toFixed(8),
        distributedAt: now,
        winners,
      };

      await redisCommand(redisCfg, ['SET', `gw:lb:settled:${weekId}`, JSON.stringify(settlement)]);
      if (winners.length > 0) {
        await redisCommand(redisCfg, ['SET', 'gw:lb:last_settled', JSON.stringify(settlement)]);
      }

      await redisCommand(redisCfg, ['SREM', 'gw:lb:active_weeks', weekId]);
    } finally {
      await redisCommand(redisCfg, ['DEL', `gw:lb:settle_lock:${weekId}`]);
    }
  }

  return newlyCredited;
}

export async function getWeeklyLeaderboardState(params: {
  currentTgId: string | null;
  botToken?: string;
  appBase?: string;
}): Promise<WeeklyLeaderboardSummary> {
  const { currentTgId, botToken, appBase } = params;
  const now = Date.now();
  const btcPriceUsd = await fetchLiveBtcPriceUsd();
  const redisCfg = getRedisConfig();

  if (redisCfg) {
    try {
      const currentWeek = getWeekBounds(now);
      let weekRaw = await redisCommand(redisCfg, ['HGETALL', `gw:lb:week:${currentWeek.weekId}`]);
      let entries = parseRedisWeeklyHash(weekRaw);

      await backfillRedisWeeklyLeaderboardIfNeeded({
        redisCfg,
        botToken,
        now,
        force: entries.length === 0,
      });

      const newlyCredited = await settleCompletedWeeksRedis(redisCfg, now, btcPriceUsd);
      if (botToken && newlyCredited.length > 0) {
        await sendWeeklyWinnerNotifications({ botToken, winners: newlyCredited, appBase });
      }

      weekRaw = await redisCommand(redisCfg, ['HGETALL', `gw:lb:week:${currentWeek.weekId}`]);
      entries = parseRedisWeeklyHash(weekRaw);

      // Refresh top entries with latest gw:user:* names/usernames or Telegram Bot getChat
      const preliminarySorted = [...entries]
        .filter((e) => e.count > 0)
        .sort((a, b) => b.count - a.count || a.lastInviteAt - b.lastInviteAt);
      for (const e of preliminarySorted.slice(0, 15)) {
        const userRaw = await redisCommand<string>(redisCfg, ['GET', `gw:user:${e.telegramId}`]);
        let latestUser = userRaw ? (JSON.parse(userRaw) as TelegramUserRecord) : null;
        if (isPlaceholderIdentity(latestUser) && botToken) {
          const fetched = await fetchTelegramUserProfileViaBot(botToken, e.telegramId);
          if (fetched) {
            latestUser = latestUser
              ? {
                  ...latestUser,
                  displayName: fetched.displayName,
                  handle: fetched.handle,
                  updatedAt: now,
                }
              : {
                  telegramId: e.telegramId,
                  referralCode: `ref_tg_${e.telegramId}`,
                  displayName: fetched.displayName,
                  handle: fetched.handle,
                  referredByCode: '',
                  referredByTelegramId: '',
                  referredByName: '',
                  joinedAt: now,
                  updatedAt: now,
                };
            await redisCommand(redisCfg, [
              'SET',
              `gw:user:${e.telegramId}`,
              JSON.stringify(latestUser),
            ]);
          }
        }
        if (
          latestUser &&
          !isPlaceholderIdentity(latestUser) &&
          (latestUser.displayName !== e.displayName || latestUser.handle !== e.handle)
        ) {
          e.displayName = latestUser.displayName;
          e.handle = latestUser.handle;
          await redisCommand(redisCfg, [
            'HSET',
            `gw:lb:week:${currentWeek.weekId}`,
            e.telegramId,
            JSON.stringify(e),
          ]);
        }
      }

      const ranked = allocateWeeklyPrizes(
        entries.map((e) => ({
          telegramId: e.telegramId,
          displayName: e.displayName,
          handle: e.handle,
          invitesCount: e.count,
          lastInviteAt: e.lastInviteAt || currentWeek.weekStartAt,
        })),
        btcPriceUsd
      );
      const totalWeeklyInvites = ranked.reduce((s, r) => s + r.invitesCount, 0);
      const publicEntries: LeaderboardEntryPublic[] = ranked.slice(0, 10).map((r) => ({
        rank: r.rank,
        displayName: r.displayName,
        handle: r.handle,
        invitesCount: r.invitesCount,
        estimatedRewardUsd: r.rewardUsd,
        estimatedRewardBtc: r.rewardBtc,
        isCurrentUser: Boolean(currentTgId && r.telegramId === currentTgId),
        lastInviteAt: r.lastInviteAt,
      }));
      const myEntry = currentTgId ? ranked.find((r) => r.telegramId === currentTgId) : undefined;

      let lastSettlement: LeaderboardSettlementRecord | null = null;
      const lastRaw = await redisCommand<string>(redisCfg, ['GET', 'gw:lb:last_settled']);
      if (lastRaw) {
        try {
          const parsed = JSON.parse(lastRaw) as LeaderboardSettlementRecord;
          lastSettlement = {
            ...parsed,
            winners: (parsed.winners || []).map((w) => ({
              weekId: w.weekId,
              weekStartAt: w.weekStartAt,
              weekEndAt: w.weekEndAt,
              rank: w.rank,
              invitesCount: w.invitesCount,
              rewardUsd: w.rewardUsd,
              rewardBtc: w.rewardBtc,
              btcPriceUsd: w.btcPriceUsd,
              distributedAt: w.distributedAt,
              displayName: w.displayName,
              handle: w.handle,
            })),
          };
        } catch {
          lastSettlement = null;
        }
      }

      let myWeeklyRewards: WeeklyLeaderboardPayout[] = [];
      if (currentTgId) {
        const userRaw = await redisCommand<string>(redisCfg, ['GET', `gw:user:${currentTgId}`]);
        if (userRaw) {
          try {
            const u = JSON.parse(userRaw) as TelegramUserRecord;
            await reconcileUserWeeklyPayoutsRedis(redisCfg, u, now);
            myWeeklyRewards = u.weeklyRewards || [];
          } catch {
            myWeeklyRewards = [];
          }
        }
      }

      return {
        weekId: currentWeek.weekId,
        weekStartAt: currentWeek.weekStartAt,
        weekEndAt: currentWeek.weekEndAt,
        serverNow: now,
        poolUsd: WEEKLY_POOL_USD,
        btcPriceUsd,
        poolBtcEstimate: +(WEEKLY_POOL_USD / btcPriceUsd).toFixed(8),
        totalWeeklyInvites,
        qualifiedParticipants: ranked.length,
        entries: publicEntries,
        myRank: myEntry ? myEntry.rank : null,
        myWeeklyInvites: myEntry ? myEntry.invitesCount : 0,
        myEstimatedRewardUsd: myEntry ? myEntry.rewardUsd : 0,
        myEstimatedRewardBtc: myEntry ? myEntry.rewardBtc : 0,
        lastSettlement,
        myWeeklyRewards,
      };
    } catch {
      // Fallback to file store
    }
  }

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
  return summary;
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
  knownInvites?: KnownInviteInput[];
  welcomeBonusAmount?: number;
  sentUsdt?: number;
  sentBtc?: number;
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
    knownInvites,
    welcomeBonusAmount,
    sentUsdt,
    sentBtc,
    hasWallet = true,
    botToken,
    requireExplicitClaim,
  } = params;
  const tgId = String(verifiedUser.id);
  const referralCode = `ref_tg_${tgId}`;
  const now = Date.now();
  const safeKnownInvites = Array.isArray(knownInvites) ? knownInvites.slice(0, 50) : [];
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
  const safeSentBtc =
    typeof sentBtc === 'number' &&
    Number.isFinite(sentBtc) &&
    sentBtc >= 0 &&
    sentBtc <= 1000
      ? +sentBtc.toFixed(8)
      : 0;
  const proofInvite = inviteProof ? verifyInviteProof(inviteProof, botToken, tgId) : null;
  const parsedSyncState = syncStateToken
    ? verifySyncStateToken(syncStateToken, botToken, tgId)
    : null;

  const btcPriceForSettlement = await fetchLiveBtcPriceUsd();
  const redisCfg = getRedisConfig();
  if (redisCfg) {
    try {
      const newlySettled = await settleCompletedWeeksRedis(redisCfg, now, btcPriceForSettlement);
      if (newlySettled.length > 0) {
        await sendWeeklyWinnerNotifications({
          botToken,
          winners: newlySettled,
          appBase: getSafeAppUrl(),
        });
      }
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
        if (safeSentBtc > (userRecord.sentBtc || 0)) {
          userRecord.sentBtc = safeSentBtc;
        }
      }

      const effectiveHasWallet = Boolean(
        hasWallet ||
          userRecord.hasWallet ||
          (userRecord.welcomeBonusAmount && userRecord.welcomeBonusAmount > 0)
      );

      await redisCommand(redisCfg, ['SET', `gw:code:${referralCode}`, tgId]);

      if (proofInvite) {
        const addedProof = await redisCommand<number>(redisCfg, [
          'HSETNX',
          `gw:invites:${tgId}`,
          proofInvite.inviteeTelegramId,
          JSON.stringify(proofInvite),
        ]);
        if (addedProof === 1) {
          await redisCommand(redisCfg, [
            'SET',
            `gw:invitee_claimed:${proofInvite.inviteeTelegramId}`,
            tgId,
            'NX',
          ]);
          await recordRedisWeeklyInvite(redisCfg, userRecord, proofInvite.joinedAt);
        }
      }

      // Restore cryptographically signed invites from syncStateToken.iv
      if (parsedSyncState?.iv && parsedSyncState.iv.length > 0) {
        for (const [invId, invJoinedAt, invName] of parsedSyncState.iv) {
          if (!/^\d{4,16}$/.test(invId) || invId === tgId) continue;
          const alreadyHas = await redisCommand<string>(redisCfg, [
            'HGET',
            `gw:invites:${tgId}`,
            invId,
          ]);
          if (alreadyHas) continue;
          const safeJoinedAt =
            typeof invJoinedAt === 'number' &&
            Number.isFinite(invJoinedAt) &&
            invJoinedAt > 1_700_000_000_000 &&
            invJoinedAt <= now + 60_000
              ? Math.round(invJoinedAt)
              : now;
          if (userRecord.adminAdjustedAt && safeJoinedAt <= userRecord.adminAdjustedAt) continue;
          const invUserRaw = await redisCommand<string>(redisCfg, ['GET', `gw:user:${invId}`]);
          const invUser = invUserRaw ? (JSON.parse(invUserRaw) as TelegramUserRecord) : null;
          const restoredRecord: TelegramInviteRecord = {
            id: `tg_${invId}`,
            referrerTelegramId: tgId,
            inviteeTelegramId: invId,
            inviteeName: (invUser?.displayName || invName || 'Friend').slice(0, 64),
            inviteeHandle: (invUser?.handle || `@id${invId}`).slice(0, 64),
            referralCode,
            rewardUsdt: REFERRAL_REWARD_USDT,
            joinedAt: safeJoinedAt,
          };
          await redisCommand(redisCfg, [
            'HSETNX',
            `gw:invites:${tgId}`,
            invId,
            JSON.stringify(restoredRecord),
          ]);
          await redisCommand(redisCfg, ['SET', `gw:invitee_claimed:${invId}`, tgId, 'NX']);
        }
      }

      // Verify & recover any pre-existing CloudStorage invites sent by the user
      if (effectiveHasWallet && safeKnownInvites.length > 0) {
        for (const known of safeKnownInvites) {
          if (!known || typeof known.id !== 'string') continue;
          const tgMatch = /^tg_(\d{4,16})$/.exec(known.id.trim());
          if (!tgMatch) continue;
          const invId = tgMatch[1];
          if (invId === tgId) continue;

          const alreadyHas = await redisCommand<string>(redisCfg, [
            'HGET',
            `gw:invites:${tgId}`,
            invId,
          ]);
          if (alreadyHas) continue;

          const claimedOwner = await redisCommand<string>(redisCfg, [
            'GET',
            `gw:invitee_claimed:${invId}`,
          ]);
          if (claimedOwner && claimedOwner !== tgId) continue;

          const invUserRaw = await redisCommand<string>(redisCfg, ['GET', `gw:user:${invId}`]);
          const invUser = invUserRaw ? (JSON.parse(invUserRaw) as TelegramUserRecord) : null;
          if (
            invUser &&
            invUser.referredByTelegramId &&
            invUser.referredByTelegramId !== tgId
          ) {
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

          const lockClaimed = await redisCommand<string>(redisCfg, [
            'SET',
            `gw:invitee_claimed:${invId}`,
            tgId,
            'NX',
          ]);
          if (lockClaimed !== 'OK') {
            const ownerAfter = await redisCommand<string>(redisCfg, [
              'GET',
              `gw:invitee_claimed:${invId}`,
            ]);
            if (ownerAfter !== tgId) continue;
          }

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
          const recovered: TelegramInviteRecord = {
            id: `tg_${invId}`,
            referrerTelegramId: tgId,
            inviteeTelegramId: invId,
            inviteeName: verifiedName || cleanKnownName || 'Friend',
            inviteeHandle: verifiedHandle || cleanKnownHandle || `@id${invId}`,
            referralCode,
            rewardUsdt: REFERRAL_REWARD_USDT,
            joinedAt: safeJoinedAt,
          };
          await redisCommand(redisCfg, [
            'HSETNX',
            `gw:invites:${tgId}`,
            invId,
            JSON.stringify(recovered),
          ]);
          if (invUser && !invUser.referredByTelegramId) {
            invUser.referredByTelegramId = tgId;
            invUser.referredByCode = referralCode;
            invUser.referredByName = userRecord.displayName;
            invUser.updatedAt = now;
            await redisCommand(redisCfg, ['SET', `gw:user:${invId}`, JSON.stringify(invUser)]);
          }
        }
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
            let referrer: TelegramUserRecord = refUserRaw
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
            const isRefPlaceholder =
              !referrer.displayName ||
              referrer.displayName === 'Friend' ||
              !referrer.handle ||
              /^@id\d+$/.test(referrer.handle);
            if (isRefPlaceholder && botToken) {
              const fetched = await fetchTelegramUserProfileViaBot(botToken, referrerId);
              if (fetched) {
                referrer = {
                  ...referrer,
                  displayName: fetched.displayName,
                  handle: fetched.handle,
                  updatedAt: now,
                };
              }
            }
            if (!refUserRaw || isRefPlaceholder) {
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
              ? existingMatch.rewardUsdt > 0
                ? existingMatch.rewardUsdt
                : REFERRAL_REWARD_USDT
              : REFERRAL_REWARD_USDT;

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
              await redisCommand(redisCfg, ['SET', `gw:invitee_claimed:${tgId}`, referrerId]);
              await recordRedisWeeklyInvite(redisCfg, referrer, inviteRecord.joinedAt);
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
      if (invitedFriendsList.length > 0) {
        await reconcileRedisUserWeeklyLeaderboard(redisCfg, userRecord, invitedFriendsList, now);
      }
      await reconcileUserWeeklyPayoutsRedis(redisCfg, userRecord, now);
      if (
        (userRecord.welcomeBonusAmount && userRecord.welcomeBonusAmount > 0) ||
        typeof userRecord.adminUsdtBalance === 'number'
      ) {
        userRecord.usdtBalance = computeAuthoritativeUserUsdt(userRecord, invitedFriendsList);
      }
      userRecord.btcBalance = computeAuthoritativeUserBtc(userRecord);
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

  let fileStoreSettledWinners: WeeklyLeaderboardPayout[] = [];
  const fileOutcome = await enqueueStoreMutation(async (store) => {
    fileStoreSettledWinners = settleCompletedWeeksInStore(store, now, btcPriceForSettlement);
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
      let changed = false;
      const nextList = [...currentList];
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
    if (
      (userRecord.welcomeBonusAmount && userRecord.welcomeBonusAmount > 0) ||
      typeof userRecord.adminUsdtBalance === 'number'
    ) {
      userRecord.usdtBalance = computeAuthoritativeUserUsdt(userRecord, invitedFriends);
    }
    userRecord.btcBalance = computeAuthoritativeUserBtc(userRecord);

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
  if (fileStoreSettledWinners.length > 0) {
    void sendWeeklyWinnerNotifications({
      botToken,
      winners: fileStoreSettledWinners,
      appBase: getSafeAppUrl(),
    });
  }
  return fileOutcome;
}

// ============================================================================
// Admin Panel Auth & Referral Management
// ============================================================================

export interface AdminUserSummary {
  telegramId: string;
  displayName: string;
  handle: string;
  referralCode: string;
  totalReferrals: number;
  weeklyReferrals: number;
  usdtBalance: number;
  btcBalance: number;
  gramBalance?: number;
  bnbBalance?: number;
  hasWallet: boolean;
  gramDepositAddress?: string;
  bnbDepositAddress?: string;
  adminAdjustedAt?: number;
  adminUsdtAdjustment?: number;
  adminUsdtBalance?: number;
  adminUsdtUpdatedAt?: number;
  updatedAt: number;
}

export interface AdminDashboardData {
  users: AdminUserSummary[];
  stats: {
    totalUsers: number;
    totalReferrals: number;
    weeklyParticipants: number;
    weeklyReferrals: number;
    storageMode: 'upstash_redis' | 'local_file';
    weekId: string;
    gramWalletsConfigured: boolean;
    bnbWalletsConfigured: boolean;
  };
}

const ADMIN_EPHEMERAL_SECRET = crypto.randomBytes(32);
const ADMIN_AUTH_REDIS_KEY = 'gw:admin:auth';
const ADMIN_TOKEN_TTL_MS = 12 * 60 * 60 * 1000;

function getAdminSigningKey(): Buffer {
  const configured =
    (process.env.ADMIN_SESSION_SECRET || '').trim() ||
    getBotToken() ||
    (process.env.ADMIN_PASSCODE || '').trim();
  if (configured) {
    return crypto.createHmac('sha256', 'GramWalletAdminSession').update(configured).digest();
  }
  return ADMIN_EPHEMERAL_SECRET;
}

function getEnvAdminPasscode(): string {
  const raw = (process.env.ADMIN_PASSCODE || process.env.ADMIN_PASSWORD || '').trim();
  if (!raw || raw === 'MY_ADMIN_PASSCODE') return '';
  return raw;
}

export function getAllowedAdminTelegramIds(): string[] {
  const raw = (process.env.ADMIN_TELEGRAM_IDS || '').trim();
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^\d{4,16}$/.test(s));
}

function hashAdminPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function verifyScryptHash(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexDigest] = parts;
  if (!salt || !hexDigest) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hexDigest, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function verifyPlainSecretEqual(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const a = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

export function signAdminSessionToken(subject: string): string {
  const now = Date.now();
  const payload = {
    sub: subject.slice(0, 64),
    iat: now,
    exp: now + ADMIN_TOKEN_TTL_MS,
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getAdminSigningKey())
    .update(body)
    .digest('base64url');
  return `${body}.${sig}`;
}

export function verifyAdminSessionToken(authHeader?: string | null): { sub: string } | null {
  if (!authHeader || typeof authHeader !== 'string') return null;
  const match = /^Bearer\s+([^\s]+)$/i.exec(authHeader.trim());
  if (!match) return null;
  const token = match[1];
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig || body.length > 512 || sig.length > 128) return null;

  const expectedSig = crypto
    .createHmac('sha256', getAdminSigningKey())
    .update(body)
    .digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as {
      sub?: string;
      exp?: number;
    };
    if (
      typeof parsed.sub !== 'string' ||
      !parsed.sub ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Date.now()
    ) {
      return null;
    }
    return { sub: parsed.sub };
  } catch {
    return null;
  }
}

async function readClaimedAdminHash(): Promise<string> {
  const redisCfg = getRedisConfig();
  if (redisCfg) {
    try {
      const val = await redisCommand<string>(redisCfg, ['GET', ADMIN_AUTH_REDIS_KEY]);
      if (typeof val === 'string' && val.startsWith('scrypt:')) {
        return val;
      }
    } catch {
      // Fallback below
    }
  }
  const store = await readStore();
  return typeof store.adminAuthHash === 'string' && store.adminAuthHash.startsWith('scrypt:')
    ? store.adminAuthHash
    : '';
}

export async function getAdminAuthStatus(params: {
  authHeader?: string | null;
  initData?: string;
}): Promise<{
  authenticated: boolean;
  needsSetup: boolean;
  envPasscodeConfigured: boolean;
  telegramAdminEligible: boolean;
}> {
  const envPasscode = getEnvAdminPasscode();
  const claimedHash = envPasscode ? '' : await readClaimedAdminHash();
  const needsSetup = !envPasscode && !claimedHash;
  const session = verifyAdminSessionToken(params.authHeader);

  let telegramAdminEligible = false;
  const botToken = getBotToken();
  const allowedTgIds = getAllowedAdminTelegramIds();
  if (params.initData && botToken && allowedTgIds.length > 0) {
    const verified = verifyTelegramInitData(params.initData, botToken);
    if (verified && allowedTgIds.includes(String(verified.user.id))) {
      telegramAdminEligible = true;
    }
  }

  return {
    authenticated: Boolean(session),
    needsSetup,
    envPasscodeConfigured: Boolean(envPasscode),
    telegramAdminEligible,
  };
}

export async function claimInitialAdminPassword(password: string): Promise<{
  ok: boolean;
  token?: string;
  error?: string;
}> {
  const clean = typeof password === 'string' ? password.trim() : '';
  if (clean.length < 6 || clean.length > 128) {
    return { ok: false, error: 'Admin password must be between 6 and 128 characters.' };
  }
  if (getEnvAdminPasscode()) {
    return { ok: false, error: 'Admin passcode is already configured in server environment.' };
  }

  const hashed = hashAdminPassword(clean);
  const redisCfg = getRedisConfig();
  if (redisCfg) {
    const setRes = await redisCommand<string>(redisCfg, [
      'SET',
      ADMIN_AUTH_REDIS_KEY,
      hashed,
      'NX',
    ]);
    if (setRes !== 'OK') {
      return { ok: false, error: 'Admin password has already been claimed. Please sign in.' };
    }
    return { ok: true, token: signAdminSessionToken('admin_passcode') };
  }

  const claimed = await enqueueStoreMutation((store) => {
    if (store.adminAuthHash) return false;
    store.adminAuthHash = hashed;
    return true;
  });
  if (!claimed) {
    return { ok: false, error: 'Admin password has already been claimed. Please sign in.' };
  }
  return { ok: true, token: signAdminSessionToken('admin_passcode') };
}

export async function loginAdminSession(params: {
  password?: string;
  initData?: string;
}): Promise<{ ok: boolean; token?: string; error?: string }> {
  const botToken = getBotToken();
  const allowedTgIds = getAllowedAdminTelegramIds();
  if (params.initData && botToken && allowedTgIds.length > 0) {
    const verified = verifyTelegramInitData(params.initData, botToken);
    if (verified && allowedTgIds.includes(String(verified.user.id))) {
      return { ok: true, token: signAdminSessionToken(`tg:${verified.user.id}`) };
    }
  }

  const provided = typeof params.password === 'string' ? params.password.trim() : '';
  if (!provided) {
    return { ok: false, error: 'Enter your admin password.' };
  }

  const envPasscode = getEnvAdminPasscode();
  if (envPasscode) {
    if (!verifyPlainSecretEqual(provided, envPasscode)) {
      return { ok: false, error: 'Invalid admin password.' };
    }
    return { ok: true, token: signAdminSessionToken('admin_env') };
  }

  const claimedHash = await readClaimedAdminHash();
  if (!claimedHash) {
    return { ok: false, error: 'Admin password has not been set up yet.' };
  }
  if (!verifyScryptHash(provided, claimedHash)) {
    return { ok: false, error: 'Invalid admin password.' };
  }
  return { ok: true, token: signAdminSessionToken('admin_passcode') };
}

const GRAM_BALANCES_REDIS_KEY = 'gw:gram:balances';
const BNB_BALANCES_REDIS_KEY = 'gw:bnb:balances';
const localGramBalancesCache = new Map<string, number>();
const localBnbBalancesCache = new Map<string, number>();

export async function saveCachedGramBalances(balances: Record<string, number>): Promise<void> {
  const entries = Object.entries(balances).filter(
    ([tgId, val]) => /^\d{4,16}$/.test(tgId) && typeof val === 'number' && Number.isFinite(val) && val >= 0
  );
  if (entries.length === 0) return;

  const changed: Array<string | number> = [];
  for (const [tgId, val] of entries) {
    const rounded = +val.toFixed(6);
    if (localGramBalancesCache.get(tgId) === rounded) continue;
    localGramBalancesCache.set(tgId, rounded);
    changed.push(tgId, String(rounded));
  }
  if (changed.length === 0) return;

  const redisCfg = getRedisConfig();
  if (!redisCfg) return;
  try {
    await redisCommand(redisCfg, ['HSET', GRAM_BALANCES_REDIS_KEY, ...changed]);
  } catch {
    // Non-critical cache write
  }
}

export async function saveCachedBnbBalances(
  balances: Record<string, number>,
  options?: { forceWrite?: boolean }
): Promise<void> {
  const entries = Object.entries(balances).filter(
    ([tgId, val]) => /^\d{4,16}$/.test(tgId) && typeof val === 'number' && Number.isFinite(val) && val >= 0
  );
  if (entries.length === 0) return;

  const forceWrite = Boolean(options?.forceWrite);
  const changed: Array<string | number> = [];
  for (const [tgId, val] of entries) {
    const rounded = +val.toFixed(6);
    if (!forceWrite && localBnbBalancesCache.get(tgId) === rounded) continue;
    localBnbBalancesCache.set(tgId, rounded);
    changed.push(tgId, String(rounded));
  }
  if (changed.length === 0) return;

  const redisCfg = getRedisConfig();
  if (!redisCfg) return;
  try {
    await redisCommand(redisCfg, ['HSET', BNB_BALANCES_REDIS_KEY, ...changed]);
  } catch {
    // Non-critical cache write
  }
}

function buildAdminUserSummary(
  user: TelegramUserRecord,
  invites: TelegramInviteRecord[],
  currentWeek: { weekStartAt: number; weekEndAt: number },
  options?: {
    includeDerivedAddresses?: boolean;
    cachedGramBalance?: number;
    cachedBnbBalance?: number;
  }
): AdminUserSummary {
  const weeklyReferrals = invites.filter(
    (inv) => inv.joinedAt >= currentWeek.weekStartAt && inv.joinedAt < currentWeek.weekEndAt
  ).length;
  const computedUsdt =
    typeof user.usdtBalance === 'number' && user.usdtBalance >= 0
      ? user.usdtBalance
      : computeAuthoritativeUserUsdt(user, invites);
  const computedBtc =
    typeof user.btcBalance === 'number' && user.btcBalance >= 0
      ? user.btcBalance
      : computeAuthoritativeUserBtc(user);

  const includeAddresses = options?.includeDerivedAddresses !== false;
  const gramBal =
    typeof options?.cachedGramBalance === 'number' && Number.isFinite(options.cachedGramBalance)
      ? options.cachedGramBalance
      : undefined;
  const bnbBal =
    typeof options?.cachedBnbBalance === 'number' && Number.isFinite(options.cachedBnbBalance)
      ? options.cachedBnbBalance
      : undefined;

  return {
    telegramId: user.telegramId,
    displayName: user.displayName || `User ${user.telegramId.slice(-4)}`,
    handle: user.handle || `@id${user.telegramId}`,
    referralCode: user.referralCode || `ref_tg_${user.telegramId}`,
    totalReferrals: invites.length,
    weeklyReferrals,
    usdtBalance: +computedUsdt.toFixed(2),
    btcBalance: +computedBtc.toFixed(8),
    ...(gramBal !== undefined ? { gramBalance: gramBal } : {}),
    ...(bnbBal !== undefined ? { bnbBalance: bnbBal } : {}),
    hasWallet: Boolean(user.hasWallet || (user.welcomeBonusAmount && user.welcomeBonusAmount > 0)),
    ...(includeAddresses
      ? {
          gramDepositAddress: getUserGramDepositAddress(user.telegramId),
          bnbDepositAddress: getUserBnbDepositAddress(user.telegramId),
        }
      : {}),
    adminAdjustedAt: user.adminAdjustedAt,
    ...(typeof user.adminUsdtAdjustment === 'number' && user.adminUsdtAdjustment !== 0
      ? { adminUsdtAdjustment: +user.adminUsdtAdjustment.toFixed(2) }
      : {}),
    ...(typeof user.adminUsdtBalance === 'number' &&
    Number.isFinite(user.adminUsdtBalance) &&
    user.adminUsdtBalance >= 0
      ? { adminUsdtBalance: +user.adminUsdtBalance.toFixed(2) }
      : {}),
    ...(typeof user.adminUsdtUpdatedAt === 'number' &&
    Number.isFinite(user.adminUsdtUpdatedAt) &&
    user.adminUsdtUpdatedAt > 0
      ? { adminUsdtUpdatedAt: Math.round(user.adminUsdtUpdatedAt) }
      : {}),
    updatedAt: user.updatedAt || user.joinedAt || 0,
  };
}

function attachDerivedAddresses(users: AdminUserSummary[]): AdminUserSummary[] {
  return users.map((u) => ({
    ...u,
    gramDepositAddress: getUserGramDepositAddress(u.telegramId),
    bnbDepositAddress: getUserBnbDepositAddress(u.telegramId),
  }));
}

export async function listAdminUsers(queryText = ''): Promise<AdminDashboardData> {
  const now = Date.now();
  const currentWeek = getWeekBounds(now);
  const q = queryText.trim().toLowerCase();
  const redisCfg = getRedisConfig();

  const matchesQuery = (u: AdminUserSummary): boolean => {
    if (!q) return true;
    return (
      u.telegramId.toLowerCase().includes(q) ||
      u.displayName.toLowerCase().includes(q) ||
      u.handle.toLowerCase().includes(q) ||
      u.referralCode.toLowerCase().includes(q)
    );
  };

  if (redisCfg) {
    const [userKeys, inviteKeys, balRes] = await Promise.all([
      listAllRedisKeys(redisCfg, 'gw:user:*'),
      listAllRedisKeys(redisCfg, 'gw:invites:*'),
      redisPipeline(redisCfg, [
        ['HGETALL', GRAM_BALANCES_REDIS_KEY],
        ['HGETALL', BNB_BALANCES_REDIS_KEY],
      ]),
    ]);

    const cachedGramMap = new Map<string, number>();
    const rawGramHash = parseRedisFlatHash(balRes[0]?.result);
    for (const [tgId, valStr] of Object.entries(rawGramHash)) {
      const parsed = Number(valStr);
      if (Number.isFinite(parsed) && parsed >= 0) {
        cachedGramMap.set(tgId, parsed);
        localGramBalancesCache.set(tgId, parsed);
      }
    }

    const cachedBnbMap = new Map<string, number>();
    const rawBnbHash = parseRedisFlatHash(balRes[1]?.result);
    for (const [tgId, valStr] of Object.entries(rawBnbHash)) {
      const parsed = Number(valStr);
      if (Number.isFinite(parsed) && parsed >= 0) {
        cachedBnbMap.set(tgId, parsed);
        localBnbBalancesCache.set(tgId, parsed);
      }
    }

    const userMap = new Map<string, TelegramUserRecord>();
    // Batch user GETs using MGET chunks (100 keys per command inside one pipeline)
    const MGET_CHUNK = 100;
    const mgetCommands: Array<Array<string | number>> = [];
    for (let i = 0; i < userKeys.length; i += MGET_CHUNK) {
      mgetCommands.push(['MGET', ...userKeys.slice(i, i + MGET_CHUNK)]);
    }
    const invitesMap = new Map<string, TelegramInviteRecord[]>();
    const hgetCommands = inviteKeys.map((key) => ['HGETALL', key] as Array<string | number>);

    const [mgetResults, hgetResults] = await Promise.all([
      redisPipeline(redisCfg, mgetCommands),
      // Pipeline HGETALLs in chunks of 100 to keep payload sizes small
      (async () => {
        const out: Array<{ result?: unknown; error?: string }> = [];
        const HGET_CHUNK = 100;
        for (let i = 0; i < hgetCommands.length; i += HGET_CHUNK) {
          const batchRes = await redisPipeline(redisCfg, hgetCommands.slice(i, i + HGET_CHUNK));
          out.push(...batchRes);
        }
        return out;
      })(),
    ]);

    for (const chunkRes of mgetResults) {
      const values = Array.isArray(chunkRes?.result) ? (chunkRes.result as unknown[]) : [];
      for (const raw of values) {
        if (typeof raw !== 'string' || !raw) continue;
        try {
          const parsed = JSON.parse(raw) as TelegramUserRecord;
          if (parsed?.telegramId && /^\d+$/.test(parsed.telegramId)) {
            userMap.set(parsed.telegramId, parsed);
          }
        } catch {
          // Ignore malformed record
        }
      }
    }

    inviteKeys.forEach((key, idx) => {
      const tgId = key.slice('gw:invites:'.length).trim();
      if (!/^\d+$/.test(tgId)) return;
      const list = parseRedisHashInvites(hgetResults[idx]?.result);
      invitesMap.set(tgId, list);
      if (!userMap.has(tgId)) {
        userMap.set(tgId, {
          telegramId: tgId,
          referralCode: `ref_tg_${tgId}`,
          displayName: `User ${tgId.slice(-4)}`,
          handle: `@id${tgId}`,
          referredByCode: '',
          referredByTelegramId: '',
          referredByName: '',
          joinedAt: now,
          updatedAt: now,
        });
      }
    });

    const allSummaries: AdminUserSummary[] = [];
    let totalReferrals = 0;
    let weeklyParticipants = 0;
    let weeklyReferrals = 0;

    for (const [tgId, user] of userMap.entries()) {
      const invites = invitesMap.get(tgId) || [];
      const summary = buildAdminUserSummary(user, invites, currentWeek, {
        includeDerivedAddresses: false,
        cachedGramBalance: cachedGramMap.get(tgId),
        cachedBnbBalance: cachedBnbMap.get(tgId),
      });
      totalReferrals += summary.totalReferrals;
      if (summary.weeklyReferrals > 0) {
        weeklyParticipants += 1;
        weeklyReferrals += summary.weeklyReferrals;
      }
      if (matchesQuery(summary)) {
        allSummaries.push(summary);
      }
    }

    allSummaries.sort(
      (a, b) =>
        (b.gramBalance ?? -1) - (a.gramBalance ?? -1) ||
        b.weeklyReferrals - a.weeklyReferrals ||
        b.totalReferrals - a.totalReferrals ||
        b.updatedAt - a.updatedAt
    );

    return {
      users: attachDerivedAddresses(allSummaries.slice(0, 150)),
      stats: {
        totalUsers: userMap.size,
        totalReferrals,
        weeklyParticipants,
        weeklyReferrals,
        storageMode: 'upstash_redis',
        weekId: currentWeek.weekId,
        gramWalletsConfigured: isGramWalletMasterConfigured(),
        bnbWalletsConfigured: isBnbWalletMasterConfigured(),
      },
    };
  }

  const store = await readStore();
  const allIds = new Set([
    ...Object.keys(store.users),
    ...Object.keys(store.invitesByReferrer),
  ]);
  const allSummaries: AdminUserSummary[] = [];
  let totalReferrals = 0;
  let weeklyParticipants = 0;
  let weeklyReferrals = 0;

  for (const tgId of allIds) {
    if (!/^\d+$/.test(tgId)) continue;
    const user: TelegramUserRecord = store.users[tgId] || {
      telegramId: tgId,
      referralCode: `ref_tg_${tgId}`,
      displayName: `User ${tgId.slice(-4)}`,
      handle: `@id${tgId}`,
      referredByCode: '',
      referredByTelegramId: '',
      referredByName: '',
      joinedAt: now,
      updatedAt: now,
    };
    const invites = store.invitesByReferrer[tgId] || [];
    const summary = buildAdminUserSummary(user, invites, currentWeek, {
      includeDerivedAddresses: false,
      cachedGramBalance: localGramBalancesCache.get(tgId),
      cachedBnbBalance: localBnbBalancesCache.get(tgId),
    });
    totalReferrals += summary.totalReferrals;
    if (summary.weeklyReferrals > 0) {
      weeklyParticipants += 1;
      weeklyReferrals += summary.weeklyReferrals;
    }
    if (matchesQuery(summary)) {
      allSummaries.push(summary);
    }
  }

  allSummaries.sort(
    (a, b) =>
      (b.gramBalance ?? -1) - (a.gramBalance ?? -1) ||
      b.weeklyReferrals - a.weeklyReferrals ||
      b.totalReferrals - a.totalReferrals ||
      b.updatedAt - a.updatedAt
  );

  return {
    users: attachDerivedAddresses(allSummaries.slice(0, 150)),
    stats: {
      totalUsers: allIds.size,
      totalReferrals,
      weeklyParticipants,
      weeklyReferrals,
      storageMode: 'local_file',
      weekId: currentWeek.weekId,
      gramWalletsConfigured: isGramWalletMasterConfigured(),
      bnbWalletsConfigured: isBnbWalletMasterConfigured(),
    },
  };
}

function buildAdminAdjustedInvites(params: {
  referrerTelegramId: string;
  referralCode: string;
  existingInvites: TelegramInviteRecord[];
  targetTotal: number;
  targetWeekly: number;
  now: number;
  currentWeek: { weekStartAt: number; weekEndAt: number };
}): TelegramInviteRecord[] {
  const {
    referrerTelegramId,
    referralCode,
    existingInvites,
    targetTotal,
    targetWeekly,
    now,
    currentWeek,
  } = params;

  const isSynthetic = (inv: TelegramInviteRecord) => inv.inviteeTelegramId.startsWith('99');
  const realInvites = [...existingInvites]
    .filter((inv) => !isSynthetic(inv))
    .sort((a, b) => b.joinedAt - a.joinedAt);
  const syntheticInvites = [...existingInvites]
    .filter((inv) => isSynthetic(inv))
    .sort((a, b) => b.joinedAt - a.joinedAt);

  const selected: TelegramInviteRecord[] = [...realInvites, ...syntheticInvites].slice(
    0,
    targetTotal
  );

  const usedIds = new Set(selected.map((inv) => inv.inviteeTelegramId));
  const suffix = referrerTelegramId.slice(-6).padStart(6, '0');
  let seq = 1;
  while (selected.length < targetTotal) {
    let candidateId = `99${suffix}${String(seq).padStart(4, '0')}`;
    while (usedIds.has(candidateId) || candidateId === referrerTelegramId) {
      seq += 1;
      candidateId = `99${suffix}${String(seq).padStart(4, '0')}`;
    }
    usedIds.add(candidateId);
    seq += 1;
    selected.push({
      id: `tg_${candidateId}`,
      referrerTelegramId,
      inviteeTelegramId: candidateId,
      inviteeName: `Friend #${selected.length + 1}`,
      inviteeHandle: `@ref${selected.length + 1}`,
      referralCode,
      rewardUsdt: REFERRAL_REWARD_USDT,
      joinedAt: now,
    });
  }

  const inWeekBase = Math.min(
    Math.max(currentWeek.weekStartAt + 60_000, now - 1000),
    currentWeek.weekEndAt - 60_000
  );
  const priorWeekBase = currentWeek.weekStartAt - 24 * 60 * 60 * 1000;

  return selected
    .map((inv, idx) => {
      const shouldBeWeekly = idx < targetWeekly;
      const alreadyInWeek =
        inv.joinedAt >= currentWeek.weekStartAt && inv.joinedAt < currentWeek.weekEndAt;
      let nextJoinedAt = inv.joinedAt;
      if (shouldBeWeekly && !alreadyInWeek) {
        nextJoinedAt = Math.max(currentWeek.weekStartAt + 1000, inWeekBase - idx * 1000);
      } else if (!shouldBeWeekly && alreadyInWeek) {
        nextJoinedAt = priorWeekBase - idx * 1000;
      }
      return {
        ...inv,
        referrerTelegramId,
        referralCode,
        rewardUsdt:
          typeof inv.rewardUsdt === 'number' && inv.rewardUsdt > 0
            ? inv.rewardUsdt
            : REFERRAL_REWARD_USDT,
        joinedAt: nextJoinedAt,
      };
    })
    .sort((a, b) => b.joinedAt - a.joinedAt);
}

export async function adminUpdateUserReferrals(params: {
  telegramId: string;
  totalReferrals: number;
  weeklyReferrals?: number;
  botToken?: string;
}): Promise<{ ok: boolean; user?: AdminUserSummary; error?: string }> {
  const tgId = (params.telegramId || '').trim();
  if (!/^\d{4,16}$/.test(tgId)) {
    return { ok: false, error: 'Telegram ID must be 4 to 16 digits.' };
  }
  if (
    typeof params.totalReferrals !== 'number' ||
    !Number.isInteger(params.totalReferrals) ||
    params.totalReferrals < 0 ||
    params.totalReferrals > 10000
  ) {
    return { ok: false, error: 'Total referrals must be a whole number between 0 and 10,000.' };
  }

  const targetTotal = params.totalReferrals;
  const rawWeekly =
    typeof params.weeklyReferrals === 'number' && Number.isInteger(params.weeklyReferrals)
      ? params.weeklyReferrals
      : targetTotal;
  const targetWeekly = Math.min(Math.max(0, rawWeekly), targetTotal);

  const now = Date.now();
  const currentWeek = getWeekBounds(now);
  const referralCode = `ref_tg_${tgId}`;
  const redisCfg = getRedisConfig();

  if (redisCfg) {
    const existingRaw = await redisCommand<string>(redisCfg, ['GET', `gw:user:${tgId}`]);
    let userRecord: TelegramUserRecord = existingRaw
      ? (JSON.parse(existingRaw) as TelegramUserRecord)
      : {
          telegramId: tgId,
          referralCode,
          displayName: `User ${tgId.slice(-4)}`,
          handle: `@id${tgId}`,
          referredByCode: '',
          referredByTelegramId: '',
          referredByName: '',
          joinedAt: now,
          updatedAt: now,
        };

    if (isPlaceholderIdentity(userRecord) && params.botToken) {
      const fetched = await fetchTelegramUserProfileViaBot(params.botToken, tgId);
      if (fetched) {
        userRecord.displayName = fetched.displayName;
        userRecord.handle = fetched.handle;
      }
    }

    const rawInvites = await redisCommand(redisCfg, ['HGETALL', `gw:invites:${tgId}`]);
    const existingInvites = parseRedisHashInvites(rawInvites);

    const nextInvites = buildAdminAdjustedInvites({
      referrerTelegramId: tgId,
      referralCode: userRecord.referralCode || referralCode,
      existingInvites,
      targetTotal,
      targetWeekly,
      now,
      currentWeek,
    });

    await redisCommand(redisCfg, ['DEL', `gw:invites:${tgId}`]);
    if (nextInvites.length > 0) {
      const hsetArgs: (string | number)[] = ['HSET', `gw:invites:${tgId}`];
      for (const inv of nextInvites) {
        hsetArgs.push(inv.inviteeTelegramId, JSON.stringify(inv));
      }
      await redisCommand(redisCfg, hsetArgs);
    }

    userRecord.adminAdjustedAt = now;
    userRecord.updatedAt = now;
    userRecord.usdtBalance = computeAuthoritativeUserUsdt(userRecord, nextInvites);
    userRecord.btcBalance = computeAuthoritativeUserBtc(userRecord);

    await redisCommand(redisCfg, ['SET', `gw:code:${userRecord.referralCode}`, tgId]);
    await redisCommand(redisCfg, ['SET', `gw:user:${tgId}`, JSON.stringify(userRecord)]);
    await reconcileRedisUserWeeklyLeaderboard(redisCfg, userRecord, nextInvites, now);
    await redisCommand(redisCfg, ['DEL', `gw:lb:backfill:v2:${currentWeek.weekId}`]);

    return {
      ok: true,
      user: buildAdminUserSummary(userRecord, nextInvites, currentWeek),
    };
  }

  let fetchedProfile: { displayName: string; handle: string } | null = null;
  if (params.botToken) {
    fetchedProfile = await fetchTelegramUserProfileViaBot(params.botToken, tgId);
  }

  const updated = await enqueueStoreMutation((store) => {
    const existing = store.users[tgId];
    const userRecord: TelegramUserRecord = existing
      ? { ...existing }
      : {
          telegramId: tgId,
          referralCode,
          displayName: fetchedProfile?.displayName || `User ${tgId.slice(-4)}`,
          handle: fetchedProfile?.handle || `@id${tgId}`,
          referredByCode: '',
          referredByTelegramId: '',
          referredByName: '',
          joinedAt: now,
          updatedAt: now,
        };

    if (isPlaceholderIdentity(userRecord) && fetchedProfile) {
      userRecord.displayName = fetchedProfile.displayName;
      userRecord.handle = fetchedProfile.handle;
    }

    const existingInvites = store.invitesByReferrer[tgId] || [];
    const nextInvites = buildAdminAdjustedInvites({
      referrerTelegramId: tgId,
      referralCode: userRecord.referralCode || referralCode,
      existingInvites,
      targetTotal,
      targetWeekly,
      now,
      currentWeek,
    });

    store.codeToTelegramId[userRecord.referralCode] = tgId;
    store.invitesByReferrer[tgId] = nextInvites;

    userRecord.adminAdjustedAt = now;
    userRecord.updatedAt = now;
    userRecord.usdtBalance = computeAuthoritativeUserUsdt(userRecord, nextInvites);
    userRecord.btcBalance = computeAuthoritativeUserBtc(userRecord);
    store.users[tgId] = userRecord;

    return buildAdminUserSummary(userRecord, nextInvites, currentWeek);
  });

  return { ok: true, user: updated };
}

export async function adminUpdateUserUsdtBalance(params: {
  telegramId: string;
  usdtBalance: number;
  botToken?: string;
}): Promise<{ ok: boolean; user?: AdminUserSummary; error?: string }> {
  const tgId = (params.telegramId || '').trim();
  if (!/^\d{4,16}$/.test(tgId)) {
    return { ok: false, error: 'Telegram ID must be 4 to 16 digits.' };
  }
  const rawUsdt = params.usdtBalance;
  if (typeof rawUsdt !== 'number' || !Number.isFinite(rawUsdt) || rawUsdt < 0 || rawUsdt > 10_000_000) {
    return { ok: false, error: 'USDT balance must be a number between 0 and 10,000,000.' };
  }

  const targetUsdt = +rawUsdt.toFixed(2);
  const now = Date.now();
  const currentWeek = getWeekBounds(now);
  const referralCode = `ref_tg_${tgId}`;
  const redisCfg = getRedisConfig();

  if (redisCfg) {
    try {
      const existingRaw = await redisCommand<string>(redisCfg, ['GET', `gw:user:${tgId}`]);
      let parsedExisting: TelegramUserRecord | undefined;
      if (existingRaw) {
        try {
          parsedExisting = JSON.parse(existingRaw) as TelegramUserRecord;
        } catch {
          parsedExisting = undefined;
        }
      }
      const userRecord: TelegramUserRecord = parsedExisting
        ? { ...parsedExisting }
        : {
            telegramId: tgId,
            referralCode,
            displayName: `User ${tgId.slice(-4)}`,
            handle: `@id${tgId}`,
            referredByCode: '',
            referredByTelegramId: '',
            referredByName: '',
            joinedAt: now,
            updatedAt: now,
          };

      if (isPlaceholderIdentity(userRecord) && params.botToken) {
        const fetched = await fetchTelegramUserProfileViaBot(params.botToken, tgId);
        if (fetched) {
          userRecord.displayName = fetched.displayName;
          userRecord.handle = fetched.handle;
        }
      }

      const rawInvites = await redisCommand(redisCfg, ['HGETALL', `gw:invites:${tgId}`]);
      const existingInvites = parseRedisHashInvites(rawInvites);

      const baseWithoutAdj = computeAuthoritativeUserUsdt(
        {
          ...userRecord,
          adminUsdtAdjustment: 0,
          adminUsdtBalance: undefined,
          adminUsdtUpdatedAt: undefined,
          adminUsdtBaselineSent: undefined,
        },
        existingInvites
      );
      const nextAdj = +(targetUsdt - baseWithoutAdj).toFixed(2);
      userRecord.adminUsdtAdjustment = nextAdj === 0 ? undefined : nextAdj;
      userRecord.adminUsdtBalance = targetUsdt;
      userRecord.adminUsdtUpdatedAt = now;
      userRecord.adminUsdtBaselineSent =
        typeof userRecord.sentUsdt === 'number' && userRecord.sentUsdt > 0
          ? +userRecord.sentUsdt.toFixed(2)
          : 0;
      userRecord.usdtBalance = targetUsdt;
      userRecord.updatedAt = now;

      await redisCommand(redisCfg, ['SET', `gw:code:${userRecord.referralCode}`, tgId]);
      await redisCommand(redisCfg, ['SET', `gw:user:${tgId}`, JSON.stringify(userRecord)]);

      return {
        ok: true,
        user: buildAdminUserSummary(userRecord, existingInvites, currentWeek, {
          cachedGramBalance: localGramBalancesCache.get(tgId),
          cachedBnbBalance: localBnbBalancesCache.get(tgId),
        }),
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save USDT balance to storage.';
      return { ok: false, error: msg };
    }
  }

  let fetchedProfile: { displayName: string; handle: string } | null = null;
  if (params.botToken) {
    fetchedProfile = await fetchTelegramUserProfileViaBot(params.botToken, tgId);
  }

  try {
    const updated = await enqueueStoreMutation((store) => {
      const existing = store.users[tgId];
      const userRecord: TelegramUserRecord = existing
        ? { ...existing }
        : {
            telegramId: tgId,
            referralCode,
            displayName: fetchedProfile?.displayName || `User ${tgId.slice(-4)}`,
            handle: fetchedProfile?.handle || `@id${tgId}`,
            referredByCode: '',
            referredByTelegramId: '',
            referredByName: '',
            joinedAt: now,
            updatedAt: now,
          };

      if (isPlaceholderIdentity(userRecord) && fetchedProfile) {
        userRecord.displayName = fetchedProfile.displayName;
        userRecord.handle = fetchedProfile.handle;
      }

      const existingInvites = store.invitesByReferrer[tgId] || [];
      const baseWithoutAdj = computeAuthoritativeUserUsdt(
        {
          ...userRecord,
          adminUsdtAdjustment: 0,
          adminUsdtBalance: undefined,
          adminUsdtUpdatedAt: undefined,
          adminUsdtBaselineSent: undefined,
        },
        existingInvites
      );
      const nextAdj = +(targetUsdt - baseWithoutAdj).toFixed(2);
      userRecord.adminUsdtAdjustment = nextAdj === 0 ? undefined : nextAdj;
      userRecord.adminUsdtBalance = targetUsdt;
      userRecord.adminUsdtUpdatedAt = now;
      userRecord.adminUsdtBaselineSent =
        typeof userRecord.sentUsdt === 'number' && userRecord.sentUsdt > 0
          ? +userRecord.sentUsdt.toFixed(2)
          : 0;
      userRecord.usdtBalance = targetUsdt;
      userRecord.updatedAt = now;

      store.codeToTelegramId[userRecord.referralCode] = tgId;
      store.users[tgId] = userRecord;

      return buildAdminUserSummary(userRecord, existingInvites, currentWeek, {
        cachedGramBalance: localGramBalancesCache.get(tgId),
        cachedBnbBalance: localBnbBalancesCache.get(tgId),
      });
    });

    return { ok: true, user: updated };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Could not save USDT balance.';
    return { ok: false, error: msg };
  }
}


