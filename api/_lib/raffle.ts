import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  deriveUserGramWallet,
  fetchTonAddressBalance,
  fetchTonIncomingDeposits,
  isGramWalletMasterConfigured,
  isValidTelegramId,
} from './gramWallet.js';
import { fetchLiveBtcPriceUsd, getRedisConfig } from './telegram.js';

export const RAFFLE_ID = 'xmas-2026';
export const RAFFLE_TITLE = 'Christmas Raffle Giveaway';
export const RAFFLE_MIN_GRAM = 5;
export const RAFFLE_PRIZE_POOL_BTC = 1;
export const RAFFLE_WINNERS_COUNT = 100;
export const RAFFLE_PRIZE_PER_WINNER_BTC = +(RAFFLE_PRIZE_POOL_BTC / RAFFLE_WINNERS_COUNT).toFixed(8);
export const RAFFLE_DRAW_AT = Date.UTC(2026, 11, 25, 0, 0, 0, 0);

const REDIS_ENTRIES_KEY = 'gw:raffle:xmas2026:entries';
const REDIS_DRAW_KEY = 'gw:raffle:xmas2026:draw';
const LOCAL_STORE_PATH = path.join(process.cwd(), '.data', 'xmas-raffle.json');

export interface RaffleEntryRecord {
  telegramId: string;
  ticketNumber: string;
  displayName: string;
  handle: string;
  depositAddress: string;
  verifiedBalanceGram: number;
  verifiedDepositedGram: number;
  qualifyingGram: number;
  enteredAt: number;
}

export interface RaffleWinnerRecord {
  rank: number;
  ticketNumber: string;
  telegramId: string;
  displayName: string;
  handle: string;
  prizeBtc: number;
}

export interface RafflePublicWinner {
  rank: number;
  ticketNumber: string;
  displayName: string;
  handle: string;
  prizeBtc: number;
}

export interface RaffleDrawRecord {
  raffleId: string;
  drawnAt: number;
  totalEntrants: number;
  winnersCount: number;
  prizePoolBtc: number;
  prizePerWinnerBtc: number;
  winners: RaffleWinnerRecord[];
}

export interface RaffleQualificationCheck {
  configured: boolean;
  address: string;
  currentBalanceGram: number;
  totalDepositedGram: number;
  qualifyingGram: number;
  minRequiredGram: number;
  qualified: boolean;
  depositCount: number;
  error?: string;
}

export interface RafflePublicState {
  raffleId: string;
  title: string;
  minGram: number;
  prizePoolBtc: number;
  winnersCount: number;
  prizePerWinnerBtc: number;
  drawAt: number;
  serverNow: number;
  btcPriceUsd: number;
  prizePoolUsd: number;
  prizePerWinnerUsd: number;
  totalEntrants: number;
  drawn: boolean;
  drawnAt: number | null;
  winners: RafflePublicWinner[];
  myQualification: RaffleQualificationCheck | null;
  myEntry: {
    ticketNumber: string;
    enteredAt: number;
    qualifyingGram: number;
    isWinner: boolean;
    winnerRank: number | null;
    prizeBtc: number;
  } | null;
}

interface LocalRaffleStore {
  entries: Record<string, RaffleEntryRecord>;
  draw: RaffleDrawRecord | null;
}

let localWriteChain: Promise<unknown> = Promise.resolve();

async function redisCmd<T = unknown>(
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

function parseHashRecords<T>(raw: unknown): T[] {
  if (!raw) return [];
  const items: T[] = [];
  if (Array.isArray(raw)) {
    for (let i = 1; i < raw.length; i += 2) {
      const val = raw[i];
      if (typeof val === 'string') {
        try {
          items.push(JSON.parse(val) as T);
        } catch {
          // ignore malformed entry
        }
      }
    }
  } else if (typeof raw === 'object') {
    for (const val of Object.values(raw as Record<string, unknown>)) {
      if (typeof val === 'string') {
        try {
          items.push(JSON.parse(val) as T);
        } catch {
          // ignore malformed entry
        }
      }
    }
  }
  return items;
}

async function readLocalStore(): Promise<LocalRaffleStore> {
  try {
    const raw = await fs.readFile(LOCAL_STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<LocalRaffleStore>;
    return {
      entries: parsed && typeof parsed.entries === 'object' && parsed.entries ? parsed.entries : {},
      draw: parsed && parsed.draw ? parsed.draw : null,
    };
  } catch {
    return { entries: {}, draw: null };
  }
}

async function writeLocalStore(store: LocalRaffleStore): Promise<void> {
  await fs.mkdir(path.dirname(LOCAL_STORE_PATH), { recursive: true });
  await fs.writeFile(LOCAL_STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
}

function withLocalLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = localWriteChain.then(fn, fn);
  localWriteChain = next.catch(() => {});
  return next;
}

function maskDisplayName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return 'Participant';
  if (trimmed.length <= 2) return `${trimmed[0]}*`;
  return trimmed.slice(0, 28);
}

function maskHandle(handle: string): string {
  const clean = handle.trim().replace(/^@+/, '');
  if (!clean) return '';
  if (clean.length <= 3) return `@${clean[0]}***`;
  return `@${clean.slice(0, 3)}***${clean.slice(-2)}`;
}

function formatTicketNumber(indexZeroBased: number, telegramId: string): string {
  const suffix = telegramId.slice(-2).padStart(2, '0');
  const seq = 1001 + indexZeroBased;
  return `XMAS-${seq}-${suffix}`;
}

export async function listRaffleEntries(): Promise<RaffleEntryRecord[]> {
  const redisCfg = getRedisConfig();
  if (redisCfg) {
    try {
      const raw = await redisCmd(redisCfg, ['HGETALL', REDIS_ENTRIES_KEY]);
      return parseHashRecords<RaffleEntryRecord>(raw).sort((a, b) => a.enteredAt - b.enteredAt);
    } catch {
      // Fall back to local file store if Redis fails transiently
    }
  }
  const local = await readLocalStore();
  return Object.values(local.entries).sort((a, b) => a.enteredAt - b.enteredAt);
}

export async function getRaffleEntryByTelegramId(
  telegramId: string
): Promise<RaffleEntryRecord | null> {
  const redisCfg = getRedisConfig();
  if (redisCfg) {
    try {
      const raw = await redisCmd<string>(redisCfg, ['HGET', REDIS_ENTRIES_KEY, telegramId]);
      if (typeof raw === 'string' && raw) {
        return JSON.parse(raw) as RaffleEntryRecord;
      }
      return null;
    } catch {
      // Fall back to local file store
    }
  }
  const local = await readLocalStore();
  return local.entries[telegramId] || null;
}

export async function getRaffleDrawRecord(): Promise<RaffleDrawRecord | null> {
  const redisCfg = getRedisConfig();
  if (redisCfg) {
    try {
      const raw = await redisCmd<string>(redisCfg, ['GET', REDIS_DRAW_KEY]);
      if (typeof raw === 'string' && raw) {
        return JSON.parse(raw) as RaffleDrawRecord;
      }
      return null;
    } catch {
      // Fall back to local file store
    }
  }
  const local = await readLocalStore();
  return local.draw;
}

async function saveRaffleEntry(entry: RaffleEntryRecord): Promise<RaffleEntryRecord> {
  const redisCfg = getRedisConfig();
  if (redisCfg) {
    const existingRaw = await redisCmd<string>(redisCfg, ['HGET', REDIS_ENTRIES_KEY, entry.telegramId]);
    if (typeof existingRaw === 'string' && existingRaw) {
      return JSON.parse(existingRaw) as RaffleEntryRecord;
    }
    const created = await redisCmd<number>(redisCfg, [
      'HSETNX',
      REDIS_ENTRIES_KEY,
      entry.telegramId,
      JSON.stringify(entry),
    ]);
    if (created === 0) {
      const racedRaw = await redisCmd<string>(redisCfg, ['HGET', REDIS_ENTRIES_KEY, entry.telegramId]);
      if (typeof racedRaw === 'string' && racedRaw) {
        return JSON.parse(racedRaw) as RaffleEntryRecord;
      }
    }
    return entry;
  }

  return withLocalLock(async () => {
    const store = await readLocalStore();
    if (store.entries[entry.telegramId]) {
      return store.entries[entry.telegramId];
    }
    const nextTicket = formatTicketNumber(Object.keys(store.entries).length, entry.telegramId);
    const finalized: RaffleEntryRecord = { ...entry, ticketNumber: nextTicket };
    store.entries[entry.telegramId] = finalized;
    await writeLocalStore(store);
    return finalized;
  });
}

async function saveRaffleDrawRecord(draw: RaffleDrawRecord): Promise<void> {
  const redisCfg = getRedisConfig();
  if (redisCfg) {
    await redisCmd(redisCfg, ['SET', REDIS_DRAW_KEY, JSON.stringify(draw)]);
    return;
  }
  await withLocalLock(async () => {
    const store = await readLocalStore();
    store.draw = draw;
    await writeLocalStore(store);
  });
}

export async function checkUserGramQualification(
  telegramIdRaw: string
): Promise<RaffleQualificationCheck> {
  const telegramId = telegramIdRaw.trim();
  if (!isValidTelegramId(telegramId)) {
    return {
      configured: false,
      address: '',
      currentBalanceGram: 0,
      totalDepositedGram: 0,
      qualifyingGram: 0,
      minRequiredGram: RAFFLE_MIN_GRAM,
      qualified: false,
      depositCount: 0,
      error: 'Invalid Telegram user ID.',
    };
  }

  if (!isGramWalletMasterConfigured()) {
    return {
      configured: false,
      address: '',
      currentBalanceGram: 0,
      totalDepositedGram: 0,
      qualifyingGram: 0,
      minRequiredGram: RAFFLE_MIN_GRAM,
      qualified: false,
      depositCount: 0,
      error: 'Personal GRAM wallets are not configured on the server yet.',
    };
  }

  const derived = deriveUserGramWallet(telegramId);
  if (!derived) {
    return {
      configured: false,
      address: '',
      currentBalanceGram: 0,
      totalDepositedGram: 0,
      qualifyingGram: 0,
      minRequiredGram: RAFFLE_MIN_GRAM,
      qualified: false,
      depositCount: 0,
      error: 'Unable to derive your personal GRAM deposit wallet.',
    };
  }

  const [balanceRes, depositsRes] = await Promise.all([
    fetchTonAddressBalance(derived.address),
    fetchTonIncomingDeposits(derived.address, 50),
  ]);

  const currentBalanceGram = balanceRes.ok ? +Math.max(0, balanceRes.balanceTon).toFixed(4) : 0;
  const deposits = depositsRes.ok ? depositsRes.deposits : [];
  const totalDepositedGram = +deposits
    .reduce((sum, dep) => sum + (Number.isFinite(dep.amountTon) && dep.amountTon > 0 ? dep.amountTon : 0), 0)
    .toFixed(4);
  const qualifyingGram = +Math.max(currentBalanceGram, totalDepositedGram).toFixed(4);
  const bothFailed = !balanceRes.ok && !depositsRes.ok;

  return {
    configured: true,
    address: derived.address,
    currentBalanceGram,
    totalDepositedGram,
    qualifyingGram,
    minRequiredGram: RAFFLE_MIN_GRAM,
    qualified: qualifyingGram >= RAFFLE_MIN_GRAM,
    depositCount: deposits.length,
    error: bothFailed
      ? balanceRes.error || depositsRes.error || 'Could not reach TON network to verify your deposit.'
      : undefined,
  };
}

export async function getChristmasRaffleState(params?: {
  telegramId?: string;
}): Promise<RafflePublicState> {
  const telegramId = params?.telegramId?.trim() || '';
  const [entries, draw, btcPriceUsd, myQualification] = await Promise.all([
    listRaffleEntries(),
    getRaffleDrawRecord(),
    fetchLiveBtcPriceUsd().catch(() => 68000),
    telegramId ? checkUserGramQualification(telegramId) : Promise.resolve(null),
  ]);

  const existingEntry = telegramId
    ? entries.find((item) => item.telegramId === telegramId) || null
    : null;
  const winningEntry =
    existingEntry && draw
      ? draw.winners.find((w) => w.telegramId === existingEntry.telegramId) || null
      : null;

  const publicWinners: RafflePublicWinner[] = draw
    ? draw.winners.map((w) => ({
        rank: w.rank,
        ticketNumber: w.ticketNumber,
        displayName: maskDisplayName(w.displayName),
        handle: maskHandle(w.handle),
        prizeBtc: w.prizeBtc,
      }))
    : [];

  return {
    raffleId: RAFFLE_ID,
    title: RAFFLE_TITLE,
    minGram: RAFFLE_MIN_GRAM,
    prizePoolBtc: RAFFLE_PRIZE_POOL_BTC,
    winnersCount: RAFFLE_WINNERS_COUNT,
    prizePerWinnerBtc: RAFFLE_PRIZE_PER_WINNER_BTC,
    drawAt: RAFFLE_DRAW_AT,
    serverNow: Date.now(),
    btcPriceUsd,
    prizePoolUsd: Math.round(RAFFLE_PRIZE_POOL_BTC * btcPriceUsd),
    prizePerWinnerUsd: Math.round(RAFFLE_PRIZE_PER_WINNER_BTC * btcPriceUsd),
    totalEntrants: entries.length,
    drawn: Boolean(draw),
    drawnAt: draw ? draw.drawnAt : null,
    winners: publicWinners,
    myQualification,
    myEntry: existingEntry
      ? {
          ticketNumber: existingEntry.ticketNumber,
          enteredAt: existingEntry.enteredAt,
          qualifyingGram: existingEntry.qualifyingGram,
          isWinner: Boolean(winningEntry),
          winnerRank: winningEntry ? winningEntry.rank : null,
          prizeBtc: winningEntry ? winningEntry.prizeBtc : 0,
        }
      : null,
  };
}

export async function enterChristmasRaffle(params: {
  telegramId: string;
  displayName: string;
  handle: string;
}): Promise<{
  ok: boolean;
  alreadyEntered?: boolean;
  error?: string;
  state: RafflePublicState;
}> {
  const telegramId = params.telegramId.trim();
  const existing = await getRaffleEntryByTelegramId(telegramId);
  if (existing) {
    const state = await getChristmasRaffleState({ telegramId });
    return { ok: true, alreadyEntered: true, state };
  }

  const draw = await getRaffleDrawRecord();
  if (draw) {
    const state = await getChristmasRaffleState({ telegramId });
    return {
      ok: false,
      error: 'The Christmas Raffle has already been drawn.',
      state,
    };
  }

  const qualification = await checkUserGramQualification(telegramId);
  if (!qualification.configured) {
    const state = await getChristmasRaffleState({ telegramId });
    return {
      ok: false,
      error: qualification.error || 'Personal GRAM wallet is not configured on the server.',
      state,
    };
  }

  if (qualification.error && qualification.qualifyingGram < RAFFLE_MIN_GRAM) {
    const state = await getChristmasRaffleState({ telegramId });
    return {
      ok: false,
      error: qualification.error,
      state,
    };
  }

  if (!qualification.qualified) {
    const remaining = Math.max(0, +(RAFFLE_MIN_GRAM - qualification.qualifyingGram).toFixed(4));
    const state = await getChristmasRaffleState({ telegramId });
    return {
      ok: false,
      error: `Deposit at least ${remaining} more GRAM to your personal GRAM wallet to qualify (minimum ${RAFFLE_MIN_GRAM} GRAM).`,
      state,
    };
  }

  const existingEntries = await listRaffleEntries();
  const ticketNumber = formatTicketNumber(existingEntries.length, telegramId);
  const record: RaffleEntryRecord = {
    telegramId,
    ticketNumber,
    displayName: (params.displayName || 'Telegram User').trim().slice(0, 64),
    handle: (params.handle || '').trim().slice(0, 64),
    depositAddress: qualification.address,
    verifiedBalanceGram: qualification.currentBalanceGram,
    verifiedDepositedGram: qualification.totalDepositedGram,
    qualifyingGram: qualification.qualifyingGram,
    enteredAt: Date.now(),
  };

  await saveRaffleEntry(record);
  const state = await getChristmasRaffleState({ telegramId });
  return { ok: true, alreadyEntered: false, state };
}

export async function drawChristmasRaffleWinners(): Promise<{
  ok: boolean;
  alreadyDrawn?: boolean;
  draw?: RaffleDrawRecord;
  error?: string;
}> {
  const existingDraw = await getRaffleDrawRecord();
  if (existingDraw) {
    return { ok: true, alreadyDrawn: true, draw: existingDraw };
  }

  const entries = await listRaffleEntries();
  if (entries.length === 0) {
    return { ok: false, error: 'No qualified participants have entered the Christmas Raffle yet.' };
  }

  const pool = [...entries];
  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = pool[i];
    pool[i] = pool[j];
    pool[j] = tmp;
  }

  const selected = pool.slice(0, Math.min(RAFFLE_WINNERS_COUNT, pool.length));
  const winners: RaffleWinnerRecord[] = selected.map((entry, idx) => ({
    rank: idx + 1,
    ticketNumber: entry.ticketNumber,
    telegramId: entry.telegramId,
    displayName: entry.displayName,
    handle: entry.handle,
    prizeBtc: RAFFLE_PRIZE_PER_WINNER_BTC,
  }));

  const drawRecord: RaffleDrawRecord = {
    raffleId: RAFFLE_ID,
    drawnAt: Date.now(),
    totalEntrants: entries.length,
    winnersCount: winners.length,
    prizePoolBtc: RAFFLE_PRIZE_POOL_BTC,
    prizePerWinnerBtc: RAFFLE_PRIZE_PER_WINNER_BTC,
    winners,
  };

  await saveRaffleDrawRecord(drawRecord);
  return { ok: true, alreadyDrawn: false, draw: drawRecord };
}

export async function getAdminRaffleSummary(): Promise<{
  raffleId: string;
  title: string;
  minGram: number;
  prizePoolBtc: number;
  winnersCount: number;
  prizePerWinnerBtc: number;
  drawAt: number;
  totalEntrants: number;
  totalVerifiedGram: number;
  drawn: boolean;
  drawnAt: number | null;
  entries: RaffleEntryRecord[];
  winners: RaffleWinnerRecord[];
}> {
  const [entries, draw] = await Promise.all([listRaffleEntries(), getRaffleDrawRecord()]);
  const totalVerifiedGram = +entries
    .reduce((sum, e) => sum + (Number.isFinite(e.qualifyingGram) ? e.qualifyingGram : 0), 0)
    .toFixed(4);

  return {
    raffleId: RAFFLE_ID,
    title: RAFFLE_TITLE,
    minGram: RAFFLE_MIN_GRAM,
    prizePoolBtc: RAFFLE_PRIZE_POOL_BTC,
    winnersCount: RAFFLE_WINNERS_COUNT,
    prizePerWinnerBtc: RAFFLE_PRIZE_PER_WINNER_BTC,
    drawAt: RAFFLE_DRAW_AT,
    totalEntrants: entries.length,
    totalVerifiedGram,
    drawn: Boolean(draw),
    drawnAt: draw ? draw.drawnAt : null,
    entries: [...entries].sort((a, b) => b.enteredAt - a.enteredAt),
    winners: draw ? draw.winners : [],
  };
}
