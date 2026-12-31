import crypto from 'node:crypto';
import { ethers } from 'ethers';

const DEFAULT_BSC_RPC_URL = 'https://bsc-rpc.publicnode.com';
const FALLBACK_BSC_RPC_URLS = [
  'https://bsc-dataseed.binance.org',
  'https://bsc-dataseed1.defibit.io',
  'https://bsc-dataseed1.ninicoin.io',
];
const BSC_CHAIN_ID = 56;
const MIN_MASTER_SECRET_LENGTH = 16;
const NATIVE_TRANSFER_GAS_LIMIT = 21_000n;
const FALLBACK_GAS_PRICE_WEI = 1_000_000_000n; // 1 gwei fallback if RPC omits fee data
const BSC_NETWORK = ethers.Network.from({ chainId: BSC_CHAIN_ID, name: 'bnb' });

export const BNB_TREASURY_ADDRESS = '0x699cc767ed0f0e493dd7d4663d9479666a203d2a';
export const USDT_BEP20_FEE_USD = 10;

function getMasterSecret(): string {
  const raw = (process.env.BNB_WALLET_MASTER_SECRET || '').trim();
  if (!raw || raw.length < MIN_MASTER_SECRET_LENGTH || raw === 'MY_BNB_WALLET_MASTER_SECRET') {
    return '';
  }
  return raw;
}

function getBscRpcUrl(): string {
  const raw = (process.env.BSC_RPC_URL || '').trim();
  if (raw && /^https?:\/\//i.test(raw)) {
    return raw;
  }
  return DEFAULT_BSC_RPC_URL;
}

function getBscRpcUrls(): string[] {
  const primary = getBscRpcUrl();
  const seen = new Set<string>([primary.replace(/\/$/, '').toLowerCase()]);
  const urls = [primary];
  for (const candidate of [DEFAULT_BSC_RPC_URL, ...FALLBACK_BSC_RPC_URLS]) {
    const key = candidate.replace(/\/$/, '').toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      urls.push(candidate);
    }
  }
  return urls;
}

function getBscScanApiKey(): string {
  return (process.env.BSCSCAN_API_KEY || '').trim();
}

function createBscProvider(rpcUrl?: string): ethers.JsonRpcProvider {
  return new ethers.JsonRpcProvider(rpcUrl || getBscRpcUrl(), BSC_NETWORK, {
    staticNetwork: BSC_NETWORK,
    batchMaxCount: 1,
  });
}

export function isBnbWalletMasterConfigured(): boolean {
  return Boolean(getMasterSecret());
}

export function isValidTelegramId(telegramId: string): boolean {
  return /^\d{4,16}$/.test(telegramId.trim());
}

export function isValidBscAddress(raw: string): boolean {
  const trimmed = raw.trim();
  if (!/^0x[a-fA-F0-9]{40}$/.test(trimmed)) return false;
  return ethers.isAddress(trimmed);
}

export interface DerivedBnbWalletInternal {
  telegramId: string;
  address: string;
  publicKeyHex: string;
  privateKeyHex: string;
  wallet: ethers.Wallet;
}

const derivedBnbWalletCache = new Map<string, DerivedBnbWalletInternal>();
const MAX_DERIVED_BNB_CACHE = 1000;
let cachedGasPrice: { wei: bigint; fetchedAt: number } | null = null;
const GAS_PRICE_TTL_MS = 30_000;

function getMasterSecretHash(secret: string): string {
  return crypto.createHash('sha256').update(secret).digest('hex').slice(0, 12);
}

/**
 * Deterministically derives a unique BSC (BEP-20) wallet per Telegram user ID.
 * No private keys are ever stored in Redis, Firestore, or client storage.
 */
export function deriveUserBnbWallet(telegramIdRaw: string): DerivedBnbWalletInternal | null {
  const telegramId = telegramIdRaw.trim();
  if (!isValidTelegramId(telegramId)) return null;

  const masterSecret = getMasterSecret();
  if (!masterSecret) return null;

  const cacheKey = `${getMasterSecretHash(masterSecret)}:${telegramId}`;
  const cached = derivedBnbWalletCache.get(cacheKey);
  if (cached) return cached;

  const seed = crypto
    .createHmac('sha256', masterSecret)
    .update(`bnb-wallet:bsc:mainnet:tg:${telegramId}`)
    .digest();

  const privateKeyHex = `0x${seed.toString('hex')}`;
  const wallet = new ethers.Wallet(privateKeyHex);

  const derived: DerivedBnbWalletInternal = {
    telegramId,
    address: wallet.address,
    publicKeyHex: wallet.signingKey.publicKey,
    privateKeyHex: wallet.privateKey,
    wallet,
  };

  if (derivedBnbWalletCache.size >= MAX_DERIVED_BNB_CACHE) {
    const oldestKey = derivedBnbWalletCache.keys().next().value;
    if (oldestKey) derivedBnbWalletCache.delete(oldestKey);
  }
  derivedBnbWalletCache.set(cacheKey, derived);
  return derived;
}

export function getUserBnbDepositAddress(telegramId: string): string | undefined {
  const derived = deriveUserBnbWallet(telegramId);
  return derived ? derived.address : undefined;
}

function formatBnbNumber(wei: bigint): number {
  const formatted = Number(ethers.formatEther(wei));
  if (!Number.isFinite(formatted) || formatted < 0) return 0;
  return +formatted.toFixed(6);
}

async function resolveGasPriceWei(provider: ethers.JsonRpcProvider): Promise<bigint> {
  const now = Date.now();
  if (cachedGasPrice && now - cachedGasPrice.fetchedAt < GAS_PRICE_TTL_MS) {
    return cachedGasPrice.wei;
  }
  try {
    const feeData = await provider.getFeeData();
    const candidate = feeData.gasPrice ?? feeData.maxFeePerGas;
    if (candidate && candidate > 0n) {
      cachedGasPrice = { wei: candidate, fetchedAt: now };
      return candidate;
    }
  } catch {
    // Fall back to safe default gas price
  }
  return cachedGasPrice?.wei ?? FALLBACK_GAS_PRICE_WEI;
}

export async function fetchBnbAddressBalance(addressRaw: string): Promise<{
  ok: boolean;
  wei: string;
  balanceBnb: number;
  estimatedFeeWei: string;
  estimatedFeeBnb: number;
  error?: string;
}> {
  if (!isValidBscAddress(addressRaw)) {
    return {
      ok: false,
      wei: '0',
      balanceBnb: 0,
      estimatedFeeWei: (NATIVE_TRANSFER_GAS_LIMIT * FALLBACK_GAS_PRICE_WEI).toString(),
      estimatedFeeBnb: formatBnbNumber(NATIVE_TRANSFER_GAS_LIMIT * FALLBACK_GAS_PRICE_WEI),
      error: 'Invalid BSC/BNB address.',
    };
  }

  const normalized = ethers.getAddress(addressRaw.trim());
  const rpcUrls = getBscRpcUrls();

  for (const rpcUrl of rpcUrls) {
    const provider = createBscProvider(rpcUrl);
    try {
      const [balanceWei, gasPriceWei] = await Promise.all([
        Promise.race([
          provider.getBalance(normalized),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('RPC timeout')), 7000)
          ),
        ]),
        resolveGasPriceWei(provider),
      ]);

      const feeWei = NATIVE_TRANSFER_GAS_LIMIT * gasPriceWei;
      return {
        ok: true,
        wei: balanceWei.toString(),
        balanceBnb: formatBnbNumber(balanceWei),
        estimatedFeeWei: feeWei.toString(),
        estimatedFeeBnb: Math.max(0.000021, formatBnbNumber(feeWei)),
      };
    } catch {
      // Try next BSC RPC endpoint
    } finally {
      provider.destroy();
    }
  }

  const fallbackFeeWei = NATIVE_TRANSFER_GAS_LIMIT * FALLBACK_GAS_PRICE_WEI;
  return {
    ok: false,
    wei: '0',
    balanceBnb: 0,
    estimatedFeeWei: fallbackFeeWei.toString(),
    estimatedFeeBnb: formatBnbNumber(fallbackFeeWei),
    error: 'Unable to check BNB balance from BSC RPC.',
  };
}

/**
 * Fetches native BNB balances for many BSC addresses using a single JSON-RPC batch request per chunk.
 */
export async function fetchBnbAddressesBalancesBulk(
  addressesRaw: string[]
): Promise<Record<string, { ok: boolean; wei: string; balanceBnb: number; error?: string }>> {
  const results: Record<string, { ok: boolean; wei: string; balanceBnb: number; error?: string }> = {};
  const validEntries: Array<{ original: string; normalized: string }> = [];

  for (const addr of addressesRaw) {
    if (!isValidBscAddress(addr)) {
      results[addr] = { ok: false, wei: '0', balanceBnb: 0, error: 'Invalid BSC/BNB address.' };
      continue;
    }
    validEntries.push({ original: addr, normalized: ethers.getAddress(addr.trim()) });
  }

  if (validEntries.length === 0) return results;

  const rpcUrls = getBscRpcUrls();
  const CHUNK_SIZE = 25;
  let remaining = [...validEntries];

  for (const rpcUrl of rpcUrls) {
    if (remaining.length === 0) break;
    const nextRemaining: Array<{ original: string; normalized: string }> = [];

    for (let i = 0; i < remaining.length; i += CHUNK_SIZE) {
      const chunk = remaining.slice(i, i + CHUNK_SIZE);
      const batchBody = chunk.map((entry, idx) => ({
        jsonrpc: '2.0',
        id: idx + 1,
        method: 'eth_getBalance',
        params: [entry.normalized, 'latest'],
      }));

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        const res = await fetch(rpcUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(batchBody),
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (!res.ok) {
          nextRemaining.push(...chunk);
          continue;
        }
        const payload = (await res.json()) as unknown;
        if (!Array.isArray(payload)) {
          nextRemaining.push(...chunk);
          continue;
        }
        const byId = new Map<number, { result?: unknown; error?: { message?: string } }>();
        for (const item of payload) {
          if (item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'number') {
            byId.set((item as { id: number }).id, item as { result?: unknown; error?: { message?: string } });
          }
        }

        chunk.forEach((entry, idx) => {
          const resp = byId.get(idx + 1);
          if (resp && typeof resp.result === 'string' && /^0x[0-9a-fA-F]+$/.test(resp.result)) {
            try {
              const wei = BigInt(resp.result);
              results[entry.original] = {
                ok: true,
                wei: wei.toString(),
                balanceBnb: formatBnbNumber(wei),
              };
              return;
            } catch {
              // Fall through to nextRemaining
            }
          }
          nextRemaining.push(entry);
        });
      } catch {
        clearTimeout(timer);
        nextRemaining.push(...chunk);
      }
    }

    remaining = nextRemaining;
  }

  // Fallback to single eth_getBalance calls across RPC endpoints if batching failed
  if (remaining.length > 0) {
    for (const rpcUrl of rpcUrls) {
      if (remaining.length === 0) break;
      const stillPending: Array<{ original: string; normalized: string }> = [];
      const provider = createBscProvider(rpcUrl);
      try {
        const CONCURRENCY = 4;
        let cursor = 0;
        const worker = async () => {
          while (cursor < remaining.length) {
            const entry = remaining[cursor++];
            try {
              const wei = await Promise.race([
                provider.getBalance(entry.normalized),
                new Promise<never>((_, reject) =>
                  setTimeout(() => reject(new Error('RPC timeout')), 6000)
                ),
              ]);
              results[entry.original] = {
                ok: true,
                wei: wei.toString(),
                balanceBnb: formatBnbNumber(wei),
              };
            } catch {
              stillPending.push(entry);
            }
          }
        };
        await Promise.all(
          Array.from({ length: Math.min(CONCURRENCY, remaining.length) }, () => worker())
        );
      } finally {
        provider.destroy();
      }
      remaining = stillPending;
    }

    for (const entry of remaining) {
      results[entry.original] = {
        ok: false,
        wei: '0',
        balanceBnb: 0,
        error: 'Unable to check BNB balance from BSC RPC.',
      };
    }
  }

  return results;
}

export interface OnChainBnbDeposit {
  hash: string;
  amountBnb: number;
  wei: string;
  timestamp: number;
  fromAddress: string;
  toAddress: string;
}

export async function fetchBnbIncomingDeposits(
  addressRaw: string,
  limit = 25
): Promise<{
  ok: boolean;
  deposits: OnChainBnbDeposit[];
  error?: string;
}> {
  if (!isValidBscAddress(addressRaw)) {
    return { ok: false, deposits: [], error: 'Invalid BSC/BNB address.' };
  }

  const apiKey = getBscScanApiKey();
  if (!apiKey) {
    return { ok: true, deposits: [] };
  }

  const normalized = ethers.getAddress(addressRaw.trim());
  const normalizedLower = normalized.toLowerCase();
  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit) || 25));

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const url =
      `https://api.etherscan.io/v2/api?chainid=${BSC_CHAIN_ID}` +
      `&module=account&action=txlist&address=${encodeURIComponent(normalized)}` +
      `&startblock=0&endblock=99999999&page=1&offset=${safeLimit}&sort=desc` +
      `&apikey=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);

    if (!res.ok) {
      return { ok: false, deposits: [], error: `BscScan returned HTTP ${res.status}.` };
    }

    const payload = (await res.json()) as {
      status?: string;
      message?: string;
      result?:
        | Array<{
            hash?: string;
            from?: string;
            to?: string;
            value?: string;
            timeStamp?: string;
            isError?: string;
            txreceipt_status?: string;
          }>
        | string;
    };

    if (!Array.isArray(payload.result)) {
      return { ok: true, deposits: [] };
    }

    const deposits: OnChainBnbDeposit[] = [];
    const seen = new Set<string>();

    for (const tx of payload.result) {
      if (tx?.isError === '1' || tx?.txreceipt_status === '0') continue;
      const hash = typeof tx?.hash === 'string' ? tx.hash.trim() : '';
      const toAddr = typeof tx?.to === 'string' ? tx.to.trim() : '';
      const fromAddr = typeof tx?.from === 'string' ? tx.from.trim() : '';
      const rawValue = typeof tx?.value === 'string' ? tx.value.trim() : '';

      if (!/^0x[a-fA-F0-9]{64}$/.test(hash) || seen.has(hash.toLowerCase())) continue;
      if (!toAddr || toAddr.toLowerCase() !== normalizedLower) continue;
      if (!fromAddr || fromAddr.toLowerCase() === normalizedLower) continue;
      if (!/^\d+$/.test(rawValue)) continue;

      const valueWei = BigInt(rawValue);
      if (valueWei <= 0n) continue;

      const amountBnb = formatBnbNumber(valueWei);
      if (amountBnb <= 0) continue;

      seen.add(hash.toLowerCase());
      const tsSec = Number(tx.timeStamp);
      const timestamp =
        Number.isFinite(tsSec) && tsSec > 0 ? Math.round(tsSec * 1000) : Date.now();

      deposits.push({
        hash,
        amountBnb,
        wei: rawValue,
        timestamp,
        fromAddress: isValidBscAddress(fromAddr) ? ethers.getAddress(fromAddr) : fromAddr,
        toAddress: normalized,
      });
    }

    deposits.sort((a, b) => b.timestamp - a.timestamp);
    return { ok: true, deposits };
  } catch {
    return {
      ok: false,
      deposits: [],
      error: 'Network timeout while loading BNB deposits.',
    };
  }
}

export async function fetchLiveBnbPriceUsd(): Promise<number> {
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
    'https://api.coingecko.com/api/v3/simple/price?ids=binancecoin&vs_currencies=usd',
    (d) => (d as { binancecoin?: { usd?: number } }).binancecoin?.usd
  );
  if (coingecko) return coingecko;

  const coinbase = await tryFetch(
    'https://api.coinbase.com/v2/prices/BNB-USD/spot',
    (d) => Number((d as { data?: { amount?: string } }).data?.amount)
  );
  if (coinbase) return coinbase;

  return 600;
}

export async function sendFromDerivedBnbWallet(params: {
  telegramId: string;
  toAddress: string;
  amountBnb?: number;
  sendMax?: boolean;
}): Promise<{
  ok: boolean;
  fromAddress?: string;
  toAddress?: string;
  amountBnb?: number;
  feeBnb?: number;
  remainingBalanceBnb?: number;
  txHash?: string;
  error?: string;
}> {
  if (!isBnbWalletMasterConfigured()) {
    return {
      ok: false,
      error: 'BNB_WALLET_MASTER_SECRET is not configured on the server.',
    };
  }

  const derived = deriveUserBnbWallet(params.telegramId);
  if (!derived) {
    return { ok: false, error: 'Invalid Telegram user ID.' };
  }

  if (!isValidBscAddress(params.toAddress)) {
    return { ok: false, error: 'Enter a valid BNB Smart Chain (BEP-20) address (0x...).' };
  }

  const normalizedDest = ethers.getAddress(params.toAddress.trim());
  if (normalizedDest.toLowerCase() === derived.address.toLowerCase()) {
    return { ok: false, error: 'Destination address cannot be the same as the source wallet.' };
  }

  const provider = createBscProvider();
  try {
    const [balanceWei, gasPriceWei] = await Promise.all([
      provider.getBalance(derived.address),
      resolveGasPriceWei(provider),
    ]);

    const feeWei = NATIVE_TRANSFER_GAS_LIMIT * gasPriceWei;
    let transferWei: bigint;

    if (params.sendMax) {
      if (balanceWei <= feeWei) {
        return {
          ok: false,
          error: `Wallet balance (${formatBnbNumber(balanceWei).toFixed(6)} BNB) is too low to cover network gas (~${formatBnbNumber(feeWei).toFixed(6)} BNB).`,
        };
      }
      transferWei = balanceWei - feeWei;
    } else {
      const numAmount = Number(params.amountBnb);
      if (!Number.isFinite(numAmount) || numAmount <= 0) {
        return { ok: false, error: 'Enter a valid withdrawal amount greater than 0.' };
      }
      try {
        transferWei = ethers.parseEther(numAmount.toFixed(18));
      } catch {
        return { ok: false, error: 'Invalid BNB transfer amount.' };
      }
      if (transferWei <= 0n) {
        return { ok: false, error: 'Amount must be greater than 0.' };
      }
      if (balanceWei < transferWei + feeWei) {
        return {
          ok: false,
          error: `Insufficient balance (${formatBnbNumber(balanceWei).toFixed(6)} BNB available; need ${numAmount.toFixed(6)} BNB + ~${formatBnbNumber(feeWei).toFixed(6)} BNB gas).`,
        };
      }
    }

    const connectedWallet = derived.wallet.connect(provider);
    const tx = await connectedWallet.sendTransaction({
      to: normalizedDest,
      value: transferWei,
      gasLimit: NATIVE_TRANSFER_GAS_LIMIT,
      gasPrice: gasPriceWei,
      type: 0,
    });

    const remainingWei = params.sendMax
      ? 0n
      : balanceWei > transferWei + feeWei
        ? balanceWei - transferWei - feeWei
        : 0n;

    return {
      ok: true,
      fromAddress: derived.address,
      toAddress: normalizedDest,
      amountBnb: formatBnbNumber(transferWei),
      feeBnb: formatBnbNumber(feeWei),
      remainingBalanceBnb: formatBnbNumber(remainingWei),
      txHash: tx.hash,
    };
  } catch (err) {
    console.error('BNB transfer broadcast failed:', err instanceof Error ? err.message : err);
    return {
      ok: false,
      error: 'Failed to broadcast transfer on BNB Smart Chain. Please try again shortly.',
    };
  } finally {
    provider.destroy();
  }
}
