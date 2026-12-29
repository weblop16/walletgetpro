import crypto from 'node:crypto';
import { Address, beginCell, internal, SendMode, toNano } from '@ton/core';
import { keyPairFromSeed } from '@ton/crypto';
import { TonClient, WalletContractV4 } from '@ton/ton';

const TONCENTER_BASE = 'https://toncenter.com/api/v2';
const MIN_MASTER_SECRET_LENGTH = 16;
const RESERVE_GAS_NANO = 12_000_000n; // 0.012 TON reserve for gas fees
const TON_ADDRESS_REGEX = /^(?:UQ|EQ|kQ|Ef|Uf)[a-zA-Z0-9_-]{46}$|^-?\d+:[a-fA-F0-9]{64}$/;

export const GRAM_TREASURY_ADDRESS = 'UQDITr7j3CztS4lx5wC14D2WUhglllyqcgb2VjCPCvP97tGn';
export const USDT_TON_FEE_USD = 10;
export const USDT_EARLY_ACCESS_USD = 50;

function getMasterSecret(): string {
  const raw = (process.env.GRAM_WALLET_MASTER_SECRET || '').trim();
  if (!raw || raw.length < MIN_MASTER_SECRET_LENGTH || raw === 'MY_GRAM_WALLET_MASTER_SECRET') {
    return '';
  }
  return raw;
}

function getTonCenterApiKey(): string {
  return (process.env.TONCENTER_API_KEY || '').trim();
}

export function isGramWalletMasterConfigured(): boolean {
  return Boolean(getMasterSecret());
}

export function isValidTelegramId(telegramId: string): boolean {
  return /^\d{4,16}$/.test(telegramId.trim());
}

export function isValidTonAddress(raw: string): boolean {
  const trimmed = raw.trim();
  if (!TON_ADDRESS_REGEX.test(trimmed)) return false;
  try {
    Address.parse(trimmed);
    return true;
  } catch {
    return false;
  }
}

export interface DerivedGramWalletInternal {
  telegramId: string;
  address: string;
  bounceableAddress: string;
  publicKeyHex: string;
  secretKeyHex: string;
  keyPair: { publicKey: Buffer; secretKey: Buffer };
  contract: WalletContractV4;
}

const derivedGramWalletCache = new Map<string, DerivedGramWalletInternal>();
const MAX_DERIVED_CACHE_ENTRIES = 1000;

function getMasterSecretHash(secret: string): string {
  return crypto.createHash('sha256').update(secret).digest('hex').slice(0, 12);
}

/**
 * Deterministically derives a unique TON Mainnet Wallet V4R2 per Telegram user ID.
 * No private keys are ever stored in Redis, Firestore, or client storage.
 */
export function deriveUserGramWallet(telegramIdRaw: string): DerivedGramWalletInternal | null {
  const telegramId = telegramIdRaw.trim();
  if (!isValidTelegramId(telegramId)) return null;

  const masterSecret = getMasterSecret();
  if (!masterSecret) return null;

  const cacheKey = `${getMasterSecretHash(masterSecret)}:${telegramId}`;
  const cached = derivedGramWalletCache.get(cacheKey);
  if (cached) return cached;

  const seed = crypto
    .createHmac('sha256', masterSecret)
    .update(`gram-wallet:v4r2:mainnet:tg:${telegramId}`)
    .digest();
  const keyPair = keyPairFromSeed(seed);
  const contract = WalletContractV4.create({
    workchain: 0,
    publicKey: keyPair.publicKey,
  });

  const derived: DerivedGramWalletInternal = {
    telegramId,
    address: contract.address.toString({ bounceable: false, urlSafe: true, testOnly: false }),
    bounceableAddress: contract.address.toString({
      bounceable: true,
      urlSafe: true,
      testOnly: false,
    }),
    publicKeyHex: keyPair.publicKey.toString('hex'),
    secretKeyHex: keyPair.secretKey.toString('hex'),
    keyPair,
    contract,
  };

  if (derivedGramWalletCache.size >= MAX_DERIVED_CACHE_ENTRIES) {
    const oldestKey = derivedGramWalletCache.keys().next().value;
    if (oldestKey) derivedGramWalletCache.delete(oldestKey);
  }
  derivedGramWalletCache.set(cacheKey, derived);
  return derived;
}

export function getUserGramDepositAddress(telegramId: string): string | undefined {
  const derived = deriveUserGramWallet(telegramId);
  return derived ? derived.address : undefined;
}

function nanoStringToTon(nanotons: string): number {
  try {
    const nano = BigInt(nanotons);
    const balanceTon = Number(nano) / 1e9;
    return Number.isFinite(balanceTon) && balanceTon >= 0 ? +balanceTon.toFixed(6) : 0;
  } catch {
    return 0;
  }
}

function toRawTonAddress(addr: string): string | null {
  try {
    return Address.parse(addr.trim()).toRawString().toLowerCase();
  } catch {
    return null;
  }
}

async function fetchTonBalanceViaTonApi(normalized: string): Promise<{
  ok: boolean;
  nanotons: string;
  balanceTon: number;
  error?: string;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(`https://tonapi.io/v2/accounts/${encodeURIComponent(normalized)}`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) {
      return {
        ok: false,
        nanotons: '0',
        balanceTon: 0,
        error: `TonAPI returned HTTP ${res.status}.`,
      };
    }
    const payload = (await res.json()) as { balance?: number | string };
    const rawBal =
      typeof payload.balance === 'number'
        ? Math.max(0, Math.trunc(payload.balance)).toString()
        : typeof payload.balance === 'string' && /^\d+$/.test(payload.balance)
          ? payload.balance
          : null;
    if (rawBal === null) {
      return { ok: false, nanotons: '0', balanceTon: 0, error: 'Invalid TonAPI balance response.' };
    }
    return {
      ok: true,
      nanotons: rawBal,
      balanceTon: nanoStringToTon(rawBal),
    };
  } catch {
    return { ok: false, nanotons: '0', balanceTon: 0, error: 'TonAPI timeout.' };
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchTonAddressBalance(addressRaw: string): Promise<{
  ok: boolean;
  nanotons: string;
  balanceTon: number;
  error?: string;
}> {
  if (!isValidTonAddress(addressRaw)) {
    return { ok: false, nanotons: '0', balanceTon: 0, error: 'Invalid TON address.' };
  }

  const normalized = Address.parse(addressRaw.trim()).toString({
    bounceable: false,
    urlSafe: true,
    testOnly: false,
  });
  const apiKey = getTonCenterApiKey();
  const headers: Record<string, string> = {};
  if (apiKey) {
    headers['X-API-Key'] = apiKey;
  }

  let lastError = 'Could not read on-chain balance.';
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const res = await fetch(
        `${TONCENTER_BASE}/getAddressBalance?address=${encodeURIComponent(normalized)}`,
        { headers, signal: controller.signal }
      );
      clearTimeout(timer);

      if (res.status === 429 && attempt === 0) {
        lastError = 'TonCenter returned HTTP 429.';
        await new Promise((resolve) => setTimeout(resolve, 350));
        continue;
      }

      if (!res.ok) {
        lastError = `TonCenter returned HTTP ${res.status}.`;
        break;
      }

      const payload = (await res.json()) as { ok?: boolean; result?: string; error?: string };
      if (!payload.ok || typeof payload.result !== 'string' || !/^\d+$/.test(payload.result)) {
        lastError = payload.error || 'Could not read on-chain balance.';
        break;
      }

      return {
        ok: true,
        nanotons: payload.result,
        balanceTon: nanoStringToTon(payload.result),
      };
    } catch {
      clearTimeout(timer);
      lastError = 'Network timeout while checking on-chain balance.';
      break;
    }
  }

  // Fallback to TonAPI if TonCenter rate-limits or times out
  const tonApiFallback = await fetchTonBalanceViaTonApi(normalized);
  if (tonApiFallback.ok) {
    return tonApiFallback;
  }

  return {
    ok: false,
    nanotons: '0',
    balanceTon: 0,
    error: lastError,
  };
}

/**
 * Fetches TON balances for many addresses in minimal HTTP round trips:
 * 1) TonCenter v3 /accountStates bulk endpoint
 * 2) TonAPI /v2/accounts/_bulk fallback
 * 3) TonCenter v2 bounded-concurrency (3) fallback
 */
export async function fetchTonAddressesBalancesBulk(
  addressesRaw: string[]
): Promise<
  Record<string, { ok: boolean; nanotons: string; balanceTon: number; error?: string }>
> {
  const results: Record<
    string,
    { ok: boolean; nanotons: string; balanceTon: number; error?: string }
  > = {};

  const validNormalized: string[] = [];
  const rawToNormalized = new Map<string, string[]>();

  for (const addr of addressesRaw) {
    if (!isValidTonAddress(addr)) {
      results[addr] = { ok: false, nanotons: '0', balanceTon: 0, error: 'Invalid TON address.' };
      continue;
    }
    const normalized = Address.parse(addr.trim()).toString({
      bounceable: false,
      urlSafe: true,
      testOnly: false,
    });
    const rawKey = toRawTonAddress(normalized);
    if (!rawKey) {
      results[addr] = { ok: false, nanotons: '0', balanceTon: 0, error: 'Invalid TON address.' };
      continue;
    }
    if (!rawToNormalized.has(rawKey)) {
      rawToNormalized.set(rawKey, []);
      validNormalized.push(normalized);
    }
    rawToNormalized.get(rawKey)!.push(addr);
  }

  if (validNormalized.length === 0) return results;

  const setForRaw = (rawKey: string, val: { ok: boolean; nanotons: string; balanceTon: number; error?: string }) => {
    const originals = rawToNormalized.get(rawKey) || [];
    for (const orig of originals) {
      results[orig] = val;
    }
  };

  const apiKey = getTonCenterApiKey();
  const tonCenterHeaders: Record<string, string> = { Accept: 'application/json' };
  if (apiKey) tonCenterHeaders['X-API-Key'] = apiKey;

  // Attempt 1: TonCenter v3 bulk /accountStates (fast, supports up to 1000 addresses)
  const chunkSize = 50;
  let unresolved = [...validNormalized];
  let lastBulkError = '';

  const remainingAfterV3: string[] = [];
  for (let i = 0; i < unresolved.length; i += chunkSize) {
    const chunk = unresolved.slice(i, i + chunkSize);
    const params = new URLSearchParams();
    params.set('include_boc', 'false');
    for (const addr of chunk) {
      params.append('address', addr);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const res = await fetch(`https://toncenter.com/api/v3/accountStates?${params.toString()}`, {
        headers: tonCenterHeaders,
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) {
        lastBulkError = `TonCenter v3 returned HTTP ${res.status}.`;
        remainingAfterV3.push(...chunk);
        continue;
      }
      const payload = (await res.json()) as {
        accounts?: Array<{ address?: string; balance?: string | number }>;
      };
      if (!Array.isArray(payload.accounts)) {
        lastBulkError = 'Invalid TonCenter v3 bulk response.';
        remainingAfterV3.push(...chunk);
        continue;
      }

      const seenRaw = new Set<string>();
      for (const acc of payload.accounts) {
        if (!acc?.address) continue;
        const rawKey = toRawTonAddress(acc.address);
        if (!rawKey) continue;
        const nano =
          typeof acc.balance === 'string' && /^\d+$/.test(acc.balance)
            ? acc.balance
            : typeof acc.balance === 'number' && Number.isFinite(acc.balance) && acc.balance >= 0
              ? Math.trunc(acc.balance).toString()
              : '0';
        seenRaw.add(rawKey);
        setForRaw(rawKey, {
          ok: true,
          nanotons: nano,
          balanceTon: nanoStringToTon(nano),
        });
      }
      // Addresses omitted by TonCenter v3 /accountStates are uninitialized (0 balance)
      for (const addr of chunk) {
        const rawKey = toRawTonAddress(addr);
        if (rawKey && !seenRaw.has(rawKey)) {
          setForRaw(rawKey, { ok: true, nanotons: '0', balanceTon: 0 });
        }
      }
    } catch {
      clearTimeout(timer);
      lastBulkError = 'TonCenter v3 request timed out.';
      remainingAfterV3.push(...chunk);
    }
  }

  unresolved = remainingAfterV3;

  // Attempt 2: TonAPI POST /v2/accounts/_bulk for any unresolved chunk
  if (unresolved.length > 0) {
    const remainingAfterTonApi: string[] = [];
    for (let i = 0; i < unresolved.length; i += 100) {
      const chunk = unresolved.slice(i, i + 100);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      try {
        const res = await fetch('https://tonapi.io/v2/accounts/_bulk', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({ account_ids: chunk }),
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (!res.ok) {
          lastBulkError = `TonAPI bulk returned HTTP ${res.status}.`;
          remainingAfterTonApi.push(...chunk);
          continue;
        }
        const payload = (await res.json()) as {
          accounts?: Array<{ address?: string; balance?: number | string }>;
        };
        if (!Array.isArray(payload.accounts)) {
          lastBulkError = 'Invalid TonAPI bulk response.';
          remainingAfterTonApi.push(...chunk);
          continue;
        }
        const seenRaw = new Set<string>();
        for (const acc of payload.accounts) {
          if (!acc?.address) continue;
          const rawKey = toRawTonAddress(acc.address);
          if (!rawKey) continue;
          const nano =
            typeof acc.balance === 'number' && Number.isFinite(acc.balance) && acc.balance >= 0
              ? Math.trunc(acc.balance).toString()
              : typeof acc.balance === 'string' && /^\d+$/.test(acc.balance)
                ? acc.balance
                : '0';
          seenRaw.add(rawKey);
          setForRaw(rawKey, {
            ok: true,
            nanotons: nano,
            balanceTon: nanoStringToTon(nano),
          });
        }
        for (const addr of chunk) {
          const rawKey = toRawTonAddress(addr);
          if (rawKey && !seenRaw.has(rawKey)) {
            remainingAfterTonApi.push(addr);
          }
        }
      } catch {
        clearTimeout(timer);
        lastBulkError = 'TonAPI bulk request timed out.';
        remainingAfterTonApi.push(...chunk);
      }
    }
    unresolved = remainingAfterTonApi;
  }

  // Attempt 3: Bounded concurrency fallback (max 3 concurrent) for any still-unresolved addresses
  if (unresolved.length > 0) {
    const CONCURRENCY = 3;
    let cursor = 0;
    const worker = async () => {
      while (cursor < unresolved.length) {
        const idx = cursor++;
        const addr = unresolved[idx];
        const rawKey = toRawTonAddress(addr);
        if (!rawKey) continue;
        const bal = await fetchTonAddressBalance(addr);
        setForRaw(rawKey, bal.ok ? bal : { ...bal, error: bal.error || lastBulkError });
        if (cursor < unresolved.length) {
          await new Promise((resolve) => setTimeout(resolve, 120));
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, unresolved.length) }, () => worker()));
  }

  return results;
}

export interface OnChainGramDeposit {
  hash: string;
  amountTon: number;
  nanotons: string;
  timestamp: number;
  fromAddress: string;
  toAddress: string;
  comment?: string;
}

function normalizeHashToHex(rawHash: string): string {
  const trimmed = rawHash.trim();
  if (/^[a-fA-F0-9]{64}$/.test(trimmed)) return trimmed.toLowerCase();
  try {
    const buf = Buffer.from(trimmed, 'base64');
    if (buf.length === 32) {
      return buf.toString('hex');
    }
  } catch {
    // Fallback below
  }
  return trimmed.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}

export async function fetchTonIncomingDeposits(
  addressRaw: string,
  limit = 25
): Promise<{
  ok: boolean;
  deposits: OnChainGramDeposit[];
  error?: string;
}> {
  if (!isValidTonAddress(addressRaw)) {
    return { ok: false, deposits: [], error: 'Invalid TON address.' };
  }

  const normalized = Address.parse(addressRaw.trim()).toString({
    bounceable: false,
    urlSafe: true,
    testOnly: false,
  });
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit) || 25));
  const apiKey = getTonCenterApiKey();
  const headers: Record<string, string> = {};
  if (apiKey) {
    headers['X-API-Key'] = apiKey;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(
      `${TONCENTER_BASE}/getTransactions?address=${encodeURIComponent(normalized)}&limit=${safeLimit}`,
      { headers, signal: controller.signal }
    );
    clearTimeout(timer);

    if (!res.ok) {
      return { ok: false, deposits: [], error: `TonCenter returned HTTP ${res.status}.` };
    }

    const payload = (await res.json()) as {
      ok?: boolean;
      result?: Array<{
        utime?: number;
        transaction_id?: { hash?: string };
        in_msg?: {
          source?: string;
          destination?: string;
          value?: string;
          message?: string;
        };
      }>;
      error?: string;
    };

    if (!payload.ok || !Array.isArray(payload.result)) {
      return {
        ok: false,
        deposits: [],
        error: payload.error || 'Could not load on-chain transactions.',
      };
    }

    const deposits: OnChainGramDeposit[] = [];
    const seen = new Set<string>();

    for (const tx of payload.result) {
      const inMsg = tx?.in_msg;
      const rawSource = typeof inMsg?.source === 'string' ? inMsg.source.trim() : '';
      const rawValue = typeof inMsg?.value === 'string' ? inMsg.value.trim() : '';
      const rawHash = typeof tx?.transaction_id?.hash === 'string' ? tx.transaction_id.hash : '';

      if (!rawSource || !/^\d+$/.test(rawValue) || !rawHash) continue;
      const nano = BigInt(rawValue);
      if (nano <= 0n) continue;

      const hash = normalizeHashToHex(rawHash);
      if (!hash || seen.has(hash)) continue;
      seen.add(hash);

      let fromAddress = rawSource;
      try {
        fromAddress = Address.parse(rawSource).toString({
          bounceable: false,
          urlSafe: true,
          testOnly: false,
        });
      } catch {
        // Keep rawSource if unparseable
      }

      if (fromAddress === normalized) continue;

      const amountTon = Number(nano) / 1e9;
      if (!Number.isFinite(amountTon) || amountTon <= 0) continue;

      const timestamp =
        typeof tx.utime === 'number' && Number.isFinite(tx.utime) && tx.utime > 0
          ? Math.round(tx.utime * 1000)
          : Date.now();
      const comment =
        typeof inMsg?.message === 'string' && inMsg.message.trim()
          ? inMsg.message.trim().slice(0, 80)
          : undefined;

      deposits.push({
        hash,
        amountTon: +amountTon.toFixed(6),
        nanotons: rawValue,
        timestamp,
        fromAddress,
        toAddress: normalized,
        ...(comment ? { comment } : {}),
      });
    }

    deposits.sort((a, b) => b.timestamp - a.timestamp);
    return { ok: true, deposits };
  } catch {
    return {
      ok: false,
      deposits: [],
      error: 'Network timeout while loading on-chain deposits.',
    };
  }
}

export async function fetchLiveGramPriceUsd(): Promise<number> {
  const tryFetch = async (url: string, extractor: (data: unknown) => number | undefined) => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) return undefined;
      const data = await res.json();
      const price = extractor(data);
      return typeof price === 'number' && Number.isFinite(price) && price > 0 ? price : undefined;
    } catch {
      return undefined;
    }
  };

  const coingecko = await tryFetch(
    'https://api.coingecko.com/api/v3/simple/price?ids=the-open-network&vs_currencies=usd',
    (d) => (d as { 'the-open-network'?: { usd?: number } })['the-open-network']?.usd
  );
  if (coingecko) return coingecko;

  const coinbase = await tryFetch(
    'https://api.coinbase.com/v2/prices/TON-USD/spot',
    (d) => Number((d as { data?: { amount?: string } }).data?.amount)
  );
  if (coinbase) return coinbase;

  return 5.42;
}

export async function sendFromDerivedGramWallet(params: {
  telegramId: string;
  toAddress: string;
  amountTon?: number;
  sendMax?: boolean;
  comment?: string;
}): Promise<{
  ok: boolean;
  fromAddress?: string;
  toAddress?: string;
  amountTon?: number;
  remainingBalanceTon?: number;
  seqno?: number;
  error?: string;
}> {
  if (!isGramWalletMasterConfigured()) {
    return {
      ok: false,
      error: 'GRAM_WALLET_MASTER_SECRET is not configured on the server.',
    };
  }

  const derived = deriveUserGramWallet(params.telegramId);
  if (!derived) {
    return { ok: false, error: 'Invalid Telegram user ID.' };
  }

  if (!isValidTonAddress(params.toAddress)) {
    return { ok: false, error: 'Enter a valid TON/GRAM destination address (UQ... or EQ...).' };
  }

  const destination = Address.parse(params.toAddress.trim());
  const normalizedDest = destination.toString({
    bounceable: false,
    urlSafe: true,
    testOnly: false,
  });

  if (normalizedDest === derived.address) {
    return { ok: false, error: 'Destination address cannot be the same as the source wallet.' };
  }

  const balResult = await fetchTonAddressBalance(derived.address);
  if (!balResult.ok) {
    return { ok: false, error: balResult.error || 'Could not fetch source wallet balance.' };
  }

  const balanceNano = BigInt(balResult.nanotons);
  let transferNano: bigint;
  let sendMode: SendMode;

  if (params.sendMax) {
    if (balanceNano <= RESERVE_GAS_NANO) {
      return {
        ok: false,
        error: `Wallet balance (${balResult.balanceTon.toFixed(4)} GRAM) is too low to cover network gas fees (~0.012 GRAM).`,
      };
    }
    transferNano = balanceNano - RESERVE_GAS_NANO;
    sendMode = SendMode.CARRY_ALL_REMAINING_BALANCE;
  } else {
    const numAmount = Number(params.amountTon);
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      return { ok: false, error: 'Enter a valid withdrawal amount greater than 0.' };
    }
    try {
      transferNano = toNano(numAmount.toFixed(9));
    } catch {
      return { ok: false, error: 'Invalid transfer amount.' };
    }
    if (transferNano <= 0n) {
      return { ok: false, error: 'Amount must be greater than 0.' };
    }
    if (balanceNano < transferNano + RESERVE_GAS_NANO) {
      return {
        ok: false,
        error: `Insufficient balance (${balResult.balanceTon.toFixed(4)} GRAM available; need ${numAmount.toFixed(4)} GRAM + ~0.012 GRAM gas).`,
      };
    }
    sendMode = SendMode.PAY_GAS_SEPARATELY + SendMode.IGNORE_ERRORS;
  }

  const apiKey = getTonCenterApiKey();
  const client = new TonClient({
    endpoint: `${TONCENTER_BASE}/jsonRPC`,
    ...(apiKey ? { apiKey } : {}),
  });

  try {
    const opened = client.open(derived.contract);
    const seqno = await opened.getSeqno();

    const safeComment = (params.comment || '').trim().slice(0, 120);
    const bodyCell = safeComment
      ? beginCell().storeUint(0, 32).storeStringTail(safeComment).endCell()
      : undefined;

    await opened.sendTransfer({
      seqno,
      secretKey: derived.keyPair.secretKey,
      sendMode,
      messages: [
        internal({
          to: destination,
          value: params.sendMax ? 0n : transferNano,
          bounce: false,
          ...(bodyCell ? { body: bodyCell } : {}),
        }),
      ],
    });

    const remainingNano = params.sendMax
      ? 0n
      : balanceNano > transferNano
        ? balanceNano - transferNano
        : 0n;
    const remainingBalanceTon = Math.max(0, +(Number(remainingNano) / 1e9).toFixed(6));

    return {
      ok: true,
      fromAddress: derived.address,
      toAddress: normalizedDest,
      amountTon: +(Number(transferNano) / 1e9).toFixed(6),
      remainingBalanceTon,
      seqno,
    };
  } catch (err) {
    console.error('TON transfer broadcast failed:', err instanceof Error ? err.message : err);
    return {
      ok: false,
      error: 'Failed to broadcast transfer on the TON network. Please try again shortly.',
    };
  }
}
