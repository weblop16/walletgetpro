import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  deriveUserGramWallet,
  fetchTonAddressBalance,
  fetchTonAddressesBalancesBulk,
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
  ticketCount?: number;
  ticketNumbers?: string[];
  displayName: string;
  handle: string;
  depositAddress: string;
  verifiedBalanceGram: number;
  verifiedDepositedGram: number;
  qualifyingGram: number;
  enteredAt: number;
  updatedAt?: number;
}

export interface RaffleWinnerRecord {
  rank: number;
  ticketNumber: string;
  ticketCount?: number;
  telegramId: string;
  displayName: string;
  handle: string;
  prizeBtc: number;
}

export interface RafflePublicWinner {
  rank: number;
  ticketNumber: string;
  ticketCount: number;
  displayName: string;
  handle: string;
  prizeBtc: number;
}

export interface RaffleDrawRecord {
  raffleId: string;
  drawnAt: number;
  totalEntrants: number;
  totalTickets?: number;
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
  eligibleTickets: number;
  nextTicketAtGram: number;
  gramToNextTicket: number;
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
  totalTickets: number;
  drawn: boolean;
  drawnAt: number | null;
  winners: RafflePublicWinner[];
  myQualification: RaffleQualificationCheck | null;
  myEntry: {
    ticketNumber: string;
    ticketCount: number;
    ticketNumbers: string[];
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

const MAX_STORED_TICKET_CODES = 200;

export function computeTicketsForGram(gramBalance: number): number {
  const safe = Number.isFinite(gramBalance) ? Math.max(0, gramBalance) : 0;
  return Math.max(0, Math.floor((safe + 1e-9) / RAFFLE_MIN_GRAM));
}

function getEntryTicketCount(entry: RaffleEntryRecord): number {
  if (typeof entry.ticketCount === 'number' && Number.isFinite(entry.ticketCount) && entry.ticketCount >= 1) {
    return Math.floor(entry.ticketCount);
  }
  return Math.max(1, computeTicketsForGram(entry.qualifyingGram));
}

function getEntryTicketNumbers(entry: RaffleEntryRecord): string[] {
  if (Array.isArray(entry.ticketNumbers) && entry.ticketNumbers.length > 0) {
    return entry.ticketNumbers;
  }
  return entry.ticketNumber ? [entry.ticketNumber] : [];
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

async function upsertRaffleEntry(entry: RaffleEntryRecord): Promise<RaffleEntryRecord> {
  const redisCfg = getRedisConfig();
  if (redisCfg) {
    await redisCmd(redisCfg, ['HSET', REDIS_ENTRIES_KEY, entry.telegramId, JSON.stringify(entry)]);
    return entry;
  }

  return withLocalLock(async () => {
    const store = await readLocalStore();
    store.entries[entry.telegramId] = entry;
    await writeLocalStore(store);
    return entry;
  });
}

async function deleteRaffleEntry(telegramId: string): Promise<void> {
  const redisCfg = getRedisConfig();
  if (redisCfg) {
    await redisCmd(redisCfg, ['HDEL', REDIS_ENTRIES_KEY, telegramId]);
    return;
  }

  await withLocalLock(async () => {
    const store = await readLocalStore();
    if (store.entries[telegramId]) {
      delete store.entries[telegramId];
      await writeLocalStore(store);
    }
  });
}

/**
 * Adjusts or removes a user's raffle entry when their current GRAM balance drops.
 * Safe against transient RPC errors: callers must only invoke with a verified live
 * balance or immediately after a confirmed withdrawal broadcast.
 */
export async function syncUserRaffleEntryWithBalance(params: {
  telegramId: string;
  currentBalanceGram: number;
  totalDepositedGram?: number;
  depositAddress?: string;
}): Promise<{
  changed: boolean;
  removed: boolean;
  prevTickets: number;
  nextTickets: number;
  entry: RaffleEntryRecord | null;
}> {
  const telegramId = params.telegramId.trim();
  const draw = await getRaffleDrawRecord();
  if (draw) {
    return { changed: false, removed: false, prevTickets: 0, nextTickets: 0, entry: null };
  }

  const existing = await getRaffleEntryByTelegramId(telegramId);
  if (!existing) {
    return { changed: false, removed: false, prevTickets: 0, nextTickets: 0, entry: null };
  }

  const safeBalance = +Math.max(0, Number.isFinite(params.currentBalanceGram) ? params.currentBalanceGram : 0).toFixed(4);
  const prevTickets = getEntryTicketCount(existing);
  const eligibleTickets = computeTicketsForGram(safeBalance);

  if (eligibleTickets <= 0) {
    await deleteRaffleEntry(telegramId);
    return { changed: true, removed: true, prevTickets, nextTickets: 0, entry: null };
  }

  if (eligibleTickets < prevTickets) {
    const prevCodes = getEntryTicketNumbers(existing);
    const trimmedCodes = prevCodes.slice(0, Math.min(eligibleTickets, MAX_STORED_TICKET_CODES));
    const updated: RaffleEntryRecord = {
      ...existing,
      ticketNumber: trimmedCodes[0] || existing.ticketNumber,
      ticketCount: eligibleTickets,
      ticketNumbers: trimmedCodes,
      depositAddress: params.depositAddress || existing.depositAddress,
      verifiedBalanceGram: safeBalance,
      verifiedDepositedGram:
        typeof params.totalDepositedGram === 'number'
          ? params.totalDepositedGram
          : existing.verifiedDepositedGram,
      qualifyingGram: safeBalance,
      updatedAt: Date.now(),
    };
    await upsertRaffleEntry(updated);
    return { changed: true, removed: false, prevTickets, nextTickets: eligibleTickets, entry: updated };
  }

  return { changed: false, removed: false, prevTickets, nextTickets: prevTickets, entry: existing };
}

/**
 * Bulk-verifies all stored raffle entrants against live TON balances and trims or
 * removes entries whose wallets have withdrawn GRAM. Skips any address whose RPC check
 * fails so transient errors never wipe valid tickets.
 */
export async function reconcileAllRaffleEntriesOnChain(
  entriesInput?: RaffleEntryRecord[]
): Promise<{ entries: RaffleEntryRecord[]; removedCount: number; trimmedCount: number }> {
  const entries = entriesInput ?? (await listRaffleEntries());
  if (entries.length === 0 || !isGramWalletMasterConfigured()) {
    return { entries, removedCount: 0, trimmedCount: 0 };
  }

  const addrByTgId = new Map<string, string>();
  const addresses: string[] = [];
  for (const entry of entries) {
    const derived = deriveUserGramWallet(entry.telegramId);
    const addr = derived?.address || entry.depositAddress;
    if (!addr) continue;
    addrByTgId.set(entry.telegramId, addr);
    addresses.push(addr);
  }

  if (addresses.length === 0) {
    return { entries, removedCount: 0, trimmedCount: 0 };
  }

  const liveBalances = await fetchTonAddressesBalancesBulk(addresses);
  const kept: RaffleEntryRecord[] = [];
  const toDelete: string[] = [];
  const toUpdate: RaffleEntryRecord[] = [];
  let removedCount = 0;
  let trimmedCount = 0;

  for (const entry of entries) {
    const addr = addrByTgId.get(entry.telegramId);
    const live = addr ? liveBalances[addr] : undefined;
    if (!live || !live.ok) {
      // Keep entry untouched if on-chain lookup failed transiently
      kept.push(entry);
      continue;
    }

    const safeBalance = +Math.max(0, live.balanceTon).toFixed(4);
    const prevTickets = getEntryTicketCount(entry);
    const eligibleTickets = computeTicketsForGram(safeBalance);

    if (eligibleTickets <= 0) {
      toDelete.push(entry.telegramId);
      removedCount += 1;
      continue;
    }

    if (eligibleTickets < prevTickets) {
      const trimmedCodes = getEntryTicketNumbers(entry).slice(
        0,
        Math.min(eligibleTickets, MAX_STORED_TICKET_CODES)
      );
      const updated: RaffleEntryRecord = {
        ...entry,
        ticketNumber: trimmedCodes[0] || entry.ticketNumber,
        ticketCount: eligibleTickets,
        ticketNumbers: trimmedCodes,
        verifiedBalanceGram: safeBalance,
        qualifyingGram: safeBalance,
        updatedAt: Date.now(),
      };
      toUpdate.push(updated);
      kept.push(updated);
      trimmedCount += 1;
      continue;
    }

    kept.push(entry);
  }

  if (toDelete.length > 0 || toUpdate.length > 0) {
    const redisCfg = getRedisConfig();
    if (redisCfg) {
      try {
        if (toDelete.length > 0) {
          await redisCmd(redisCfg, ['HDEL', REDIS_ENTRIES_KEY, ...toDelete]);
        }
        if (toUpdate.length > 0) {
          const hsetArgs: Array<string | number> = [];
          for (const u of toUpdate) {
            hsetArgs.push(u.telegramId, JSON.stringify(u));
          }
          await redisCmd(redisCfg, ['HSET', REDIS_ENTRIES_KEY, ...hsetArgs]);
        }
      } catch {
        // Fallback best-effort individual updates
        await Promise.all([
          ...toDelete.map((id) => deleteRaffleEntry(id).catch(() => {})),
          ...toUpdate.map((u) => upsertRaffleEntry(u).catch(() => {})),
        ]);
      }
    } else {
      await withLocalLock(async () => {
        const store = await readLocalStore();
        for (const id of toDelete) delete store.entries[id];
        for (const u of toUpdate) store.entries[u.telegramId] = u;
        await writeLocalStore(store);
      });
    }
  }

  return { entries: kept, removedCount, trimmedCount };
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
      eligibleTickets: 0,
      nextTicketAtGram: RAFFLE_MIN_GRAM,
      gramToNextTicket: RAFFLE_MIN_GRAM,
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
      eligibleTickets: 0,
      nextTicketAtGram: RAFFLE_MIN_GRAM,
      gramToNextTicket: RAFFLE_MIN_GRAM,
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
      eligibleTickets: 0,
      nextTicketAtGram: RAFFLE_MIN_GRAM,
      gramToNextTicket: RAFFLE_MIN_GRAM,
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
  const qualifyingGram = currentBalanceGram;
  const eligibleTickets = balanceRes.ok ? computeTicketsForGram(currentBalanceGram) : 0;
  const nextTicketAtGram = (eligibleTickets + 1) * RAFFLE_MIN_GRAM;
  const gramToNextTicket = +Math.max(0, nextTicketAtGram - currentBalanceGram).toFixed(4);

  return {
    configured: true,
    address: derived.address,
    currentBalanceGram,
    totalDepositedGram,
    qualifyingGram,
    minRequiredGram: RAFFLE_MIN_GRAM,
    eligibleTickets,
    nextTicketAtGram,
    gramToNextTicket,
    qualified: balanceRes.ok && eligibleTickets >= 1,
    depositCount: deposits.length,
    error: !balanceRes.ok
      ? balanceRes.error || 'Could not reach TON network to verify your GRAM balance.'
      : undefined,
  };
}

export async function getChristmasRaffleState(params?: {
  telegramId?: string;
}): Promise<RafflePublicState> {
  const telegramId = params?.telegramId?.trim() || '';
  const [rawEntries, draw, btcPriceUsd, myQualification] = await Promise.all([
    listRaffleEntries(),
    getRaffleDrawRecord(),
    fetchLiveBtcPriceUsd().catch(() => 68000),
    telegramId ? checkUserGramQualification(telegramId) : Promise.resolve(null),
  ]);

  let entries = rawEntries;
  let existingEntry = telegramId
    ? entries.find((item) => item.telegramId === telegramId) || null
    : null;

  // Automatically trim or remove the user's tickets if their verified live balance dropped
  if (
    !draw &&
    existingEntry &&
    myQualification &&
    myQualification.configured &&
    !myQualification.error
  ) {
    const syncRes = await syncUserRaffleEntryWithBalance({
      telegramId,
      currentBalanceGram: myQualification.currentBalanceGram,
      totalDepositedGram: myQualification.totalDepositedGram,
      depositAddress: myQualification.address,
    });
    if (syncRes.changed) {
      if (syncRes.removed) {
        entries = entries.filter((item) => item.telegramId !== telegramId);
        existingEntry = null;
      } else if (syncRes.entry) {
        entries = entries.map((item) => (item.telegramId === telegramId ? syncRes.entry! : item));
        existingEntry = syncRes.entry;
      }
    }
  }

  const winningEntry =
    existingEntry && draw
      ? draw.winners.find((w) => w.telegramId === existingEntry.telegramId) || null
      : null;

  const publicWinners: RafflePublicWinner[] = draw
    ? draw.winners.map((w) => ({
        rank: w.rank,
        ticketNumber: w.ticketNumber,
        ticketCount: typeof w.ticketCount === 'number' && w.ticketCount >= 1 ? w.ticketCount : 1,
        displayName: maskDisplayName(w.displayName),
        handle: maskHandle(w.handle),
        prizeBtc: w.prizeBtc,
      }))
    : [];

  const totalTickets = entries.reduce((sum, e) => sum + getEntryTicketCount(e), 0);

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
    totalTickets,
    drawn: Boolean(draw),
    drawnAt: draw ? draw.drawnAt : null,
    winners: publicWinners,
    myQualification,
    myEntry: existingEntry
      ? {
          ticketNumber: existingEntry.ticketNumber,
          ticketCount: getEntryTicketCount(existingEntry),
          ticketNumbers: getEntryTicketNumbers(existingEntry),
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
  addedTickets?: number;
  removedTickets?: number;
  entryRemoved?: boolean;
  error?: string;
  state: RafflePublicState;
}> {
  const telegramId = params.telegramId.trim();
  const draw = await getRaffleDrawRecord();
  if (draw) {
    const state = await getChristmasRaffleState({ telegramId });
    return {
      ok: false,
      error: 'The Christmas Raffle has already been drawn.',
      state,
    };
  }

  const [existing, existingEntries, qualification] = await Promise.all([
    getRaffleEntryByTelegramId(telegramId),
    listRaffleEntries(),
    checkUserGramQualification(telegramId),
  ]);

  if (!qualification.configured) {
    const state = await getChristmasRaffleState({ telegramId });
    return {
      ok: false,
      error: qualification.error || 'Personal GRAM wallet is not configured on the server.',
      state,
    };
  }

  if (qualification.error && qualification.eligibleTickets < 1) {
    if (existing) {
      const state = await getChristmasRaffleState({ telegramId });
      return {
        ok: true,
        alreadyEntered: true,
        addedTickets: 0,
        state,
      };
    }
    const state = await getChristmasRaffleState({ telegramId });
    return {
      ok: false,
      error: qualification.error,
      state,
    };
  }

  if (!existing && !qualification.qualified) {
    const remaining = Math.max(0, +(RAFFLE_MIN_GRAM - qualification.currentBalanceGram).toFixed(4));
    const state = await getChristmasRaffleState({ telegramId });
    return {
      ok: false,
      error: `Hold at least ${remaining} more GRAM in your personal GRAM wallet to earn your first ticket (1 ticket per ${RAFFLE_MIN_GRAM} GRAM balance).`,
      state,
    };
  }

  const totalExistingTickets = existingEntries.reduce((sum, e) => sum + getEntryTicketCount(e), 0);

  if (existing) {
    const prevCount = getEntryTicketCount(existing);
    const prevCodes = getEntryTicketNumbers(existing);
    const targetCount = qualification.eligibleTickets;

    if (targetCount <= 0) {
      await deleteRaffleEntry(telegramId);
      const state = await getChristmasRaffleState({ telegramId });
      return {
        ok: false,
        removedTickets: prevCount,
        entryRemoved: true,
        error: `Your current balance is below ${RAFFLE_MIN_GRAM} GRAM, so your ${prevCount} raffle ${prevCount === 1 ? 'ticket has' : 'tickets have'} been removed.`,
        state,
      };
    }

    if (targetCount < prevCount) {
      const removedTickets = prevCount - targetCount;
      const trimmedCodes = prevCodes.slice(0, Math.min(targetCount, MAX_STORED_TICKET_CODES));
      const updated: RaffleEntryRecord = {
        ...existing,
        displayName: (params.displayName || existing.displayName || 'Telegram User').trim().slice(0, 64),
        handle: (params.handle || existing.handle || '').trim().slice(0, 64),
        depositAddress: qualification.address || existing.depositAddress,
        ticketNumber: trimmedCodes[0] || existing.ticketNumber,
        ticketCount: targetCount,
        ticketNumbers: trimmedCodes,
        verifiedBalanceGram: qualification.currentBalanceGram,
        verifiedDepositedGram: qualification.totalDepositedGram,
        qualifyingGram: qualification.currentBalanceGram,
        updatedAt: Date.now(),
      };
      await upsertRaffleEntry(updated);
      const state = await getChristmasRaffleState({ telegramId });
      return {
        ok: true,
        alreadyEntered: true,
        addedTickets: 0,
        removedTickets,
        state,
      };
    }

    if (targetCount === prevCount) {
      const state = await getChristmasRaffleState({ telegramId });
      return {
        ok: true,
        alreadyEntered: true,
        addedTickets: 0,
        removedTickets: 0,
        state,
      };
    }

    const extraNeeded = targetCount - prevCount;
    const newCodes = [...prevCodes];
    for (let i = 0; i < extraNeeded && newCodes.length < MAX_STORED_TICKET_CODES; i += 1) {
      newCodes.push(formatTicketNumber(totalExistingTickets + i, telegramId));
    }

    const updated: RaffleEntryRecord = {
      ...existing,
      displayName: (params.displayName || existing.displayName || 'Telegram User').trim().slice(0, 64),
      handle: (params.handle || existing.handle || '').trim().slice(0, 64),
      depositAddress: qualification.address || existing.depositAddress,
      ticketNumber: newCodes[0] || existing.ticketNumber,
      ticketCount: targetCount,
      ticketNumbers: newCodes,
      verifiedBalanceGram: qualification.currentBalanceGram,
      verifiedDepositedGram: qualification.totalDepositedGram,
      qualifyingGram: qualification.currentBalanceGram,
      updatedAt: Date.now(),
    };

    await upsertRaffleEntry(updated);
    const state = await getChristmasRaffleState({ telegramId });
    return {
      ok: true,
      alreadyEntered: true,
      addedTickets: extraNeeded,
      removedTickets: 0,
      state,
    };
  }

  const ticketCount = Math.max(1, qualification.eligibleTickets);
  const ticketNumbers: string[] = [];
  for (let i = 0; i < ticketCount && ticketNumbers.length < MAX_STORED_TICKET_CODES; i += 1) {
    ticketNumbers.push(formatTicketNumber(totalExistingTickets + i, telegramId));
  }

  const record: RaffleEntryRecord = {
    telegramId,
    ticketNumber: ticketNumbers[0],
    ticketCount,
    ticketNumbers,
    displayName: (params.displayName || 'Telegram User').trim().slice(0, 64),
    handle: (params.handle || '').trim().slice(0, 64),
    depositAddress: qualification.address,
    verifiedBalanceGram: qualification.currentBalanceGram,
    verifiedDepositedGram: qualification.totalDepositedGram,
    qualifyingGram: qualification.qualifyingGram,
    enteredAt: Date.now(),
    updatedAt: Date.now(),
  };

  await upsertRaffleEntry(record);
  const state = await getChristmasRaffleState({ telegramId });
  return {
    ok: true,
    alreadyEntered: false,
    addedTickets: ticketCount,
    state,
  };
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

  const rawEntries = await listRaffleEntries();
  if (rawEntries.length === 0) {
    return { ok: false, error: 'No qualified participants have entered the Christmas Raffle yet.' };
  }

  // Re-verify all entrants' current live GRAM balances before drawing so withdrawn wallets cannot win
  const { entries } = await reconcileAllRaffleEntriesOnChain(rawEntries);
  if (entries.length === 0) {
    return {
      ok: false,
      error: `No participants currently hold at least ${RAFFLE_MIN_GRAM} GRAM in their wallet.`,
    };
  }

  // Weighted sampling without replacement: every ticket held gives 1 proportional draw slot.
  const remaining = entries.map((entry) => ({
    entry,
    weight: getEntryTicketCount(entry),
  }));
  const totalTickets = remaining.reduce((sum, item) => sum + item.weight, 0);
  const targetWinners = Math.min(RAFFLE_WINNERS_COUNT, remaining.length);
  const winners: RaffleWinnerRecord[] = [];

  for (let rank = 1; rank <= targetWinners; rank += 1) {
    const remainingWeight = remaining.reduce((sum, item) => sum + item.weight, 0);
    if (remainingWeight <= 0) break;

    let pick = crypto.randomInt(0, remainingWeight);
    let chosenIdx = remaining.length - 1;
    for (let i = 0; i < remaining.length; i += 1) {
      pick -= remaining[i].weight;
      if (pick < 0) {
        chosenIdx = i;
        break;
      }
    }

    const chosen = remaining.splice(chosenIdx, 1)[0];
    const codes = getEntryTicketNumbers(chosen.entry);
    const winningTicket =
      codes.length > 0 ? codes[crypto.randomInt(0, codes.length)] : chosen.entry.ticketNumber;

    winners.push({
      rank,
      ticketNumber: winningTicket,
      ticketCount: chosen.weight,
      telegramId: chosen.entry.telegramId,
      displayName: chosen.entry.displayName,
      handle: chosen.entry.handle,
      prizeBtc: RAFFLE_PRIZE_PER_WINNER_BTC,
    });
  }

  const drawRecord: RaffleDrawRecord = {
    raffleId: RAFFLE_ID,
    drawnAt: Date.now(),
    totalEntrants: entries.length,
    totalTickets,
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
  totalTickets: number;
  totalVerifiedGram: number;
  drawn: boolean;
  drawnAt: number | null;
  entries: Array<RaffleEntryRecord & { ticketCount: number }>;
  winners: RaffleWinnerRecord[];
}> {
  const [rawEntries, draw] = await Promise.all([listRaffleEntries(), getRaffleDrawRecord()]);
  const entries = !draw && rawEntries.length > 0
    ? (await reconcileAllRaffleEntriesOnChain(rawEntries)).entries
    : rawEntries;
  const normalizedEntries = entries.map((e) => ({
    ...e,
    ticketCount: getEntryTicketCount(e),
  }));
  const totalTickets = normalizedEntries.reduce((sum, e) => sum + e.ticketCount, 0);
  const totalVerifiedGram = +normalizedEntries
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
    totalEntrants: normalizedEntries.length,
    totalTickets,
    totalVerifiedGram,
    drawn: Boolean(draw),
    drawnAt: draw ? draw.drawnAt : null,
    entries: [...normalizedEntries].sort((a, b) => b.ticketCount - a.ticketCount || b.enteredAt - a.enteredAt),
    winners: draw ? draw.winners : [],
  };
}
