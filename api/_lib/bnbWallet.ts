import crypto from 'node:crypto';
import { ethers } from 'ethers';

const DEFAULT_BSC_RPC_URL = 'https://bsc-rpc.publicnode.com';
const BSC_CHAIN_ID = 56;
const MIN_MASTER_SECRET_LENGTH = 16;
const NATIVE_TRANSFER_GAS_LIMIT = 21_000n;
const FALLBACK_GAS_PRICE_WEI = 1_000_000_000n; // 1 gwei fallback if RPC omits fee data
const BSC_NETWORK = ethers.Network.from({ chainId: BSC_CHAIN_ID, name: 'bnb' });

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

function getBscScanApiKey(): string {
  return (process.env.BSCSCAN_API_KEY || '').trim();
}

function createBscProvider(): ethers.JsonRpcProvider {
  return new ethers.JsonRpcProvider(getBscRpcUrl(), BSC_NETWORK, {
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

/**
 * Deterministically derives a unique BSC (BEP-20) wallet per Telegram user ID.
 * No private keys are ever stored in Redis, Firestore, or client storage.
 */
export function deriveUserBnbWallet(telegramIdRaw: string): DerivedBnbWalletInternal | null {
  const telegramId = telegramIdRaw.trim();
  if (!isValidTelegramId(telegramId)) return null;

  const masterSecret = getMasterSecret();
  if (!masterSecret) return null;

  const seed = crypto
    .createHmac('sha256', masterSecret)
    .update(`bnb-wallet:bsc:mainnet:tg:${telegramId}`)
    .digest();

  const privateKeyHex = `0x${seed.toString('hex')}`;
  const wallet = new ethers.Wallet(privateKeyHex);

  return {
    telegramId,
    address: wallet.address,
    publicKeyHex: wallet.signingKey.publicKey,
    privateKeyHex: wallet.privateKey,
    wallet,
  };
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
  try {
    const feeData = await provider.getFeeData();
    const candidate = feeData.gasPrice ?? feeData.maxFeePerGas;
    if (candidate && candidate > 0n) {
      return candidate;
    }
  } catch {
    // Fall back to safe default gas price
  }
  return FALLBACK_GAS_PRICE_WEI;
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
  const provider = createBscProvider();

  try {
    const [balanceWei, gasPriceWei] = await Promise.all([
      Promise.race([
        provider.getBalance(normalized),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('RPC timeout')), 8000)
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
    const fallbackFeeWei = NATIVE_TRANSFER_GAS_LIMIT * FALLBACK_GAS_PRICE_WEI;
    return {
      ok: false,
      wei: '0',
      balanceBnb: 0,
      estimatedFeeWei: fallbackFeeWei.toString(),
      estimatedFeeBnb: formatBnbNumber(fallbackFeeWei),
      error: 'Unable to check BNB balance from BSC RPC.',
    };
  } finally {
    provider.destroy();
  }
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

    return {
      ok: true,
      fromAddress: derived.address,
      toAddress: normalizedDest,
      amountBnb: formatBnbNumber(transferWei),
      feeBnb: formatBnbNumber(feeWei),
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
