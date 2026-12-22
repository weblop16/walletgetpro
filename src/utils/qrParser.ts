import { AssetId } from '../types/wallet';

export interface ParsedCryptoQr {
  address: string;
  detectedAsset?: AssetId;
  amount?: string;
}

export type ParseCryptoQrResult =
  | { ok: true; data: ParsedCryptoQr }
  | { ok: false; error: string };

export const BTC_MIN_WITHDRAWAL_USD = 500;

const BTC_ADDRESS_REGEX =
  /^(bc1[a-z0-9]{25,87}|tb1[a-z0-9]{25,87}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/i;
const ETH_ADDRESS_REGEX = /^0x[a-fA-F0-9]{40}$/;
const TON_ADDRESS_REGEX = /^(UQ|EQ|kQ|Ef|Uf)[a-zA-Z0-9_-]{46}$|^-?\d+:[a-fA-F0-9]{64}$/;

const BECH32_CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const BECH32_GENERATOR = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];

function bech32Polymod(values: number[]): number {
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) {
      if ((top >>> i) & 1) chk ^= BECH32_GENERATOR[i];
    }
  }
  return chk;
}

function bech32HrpExpand(hrp: string): number[] {
  const expanded: number[] = [];
  for (let i = 0; i < hrp.length; i++) expanded.push(hrp.charCodeAt(i) >>> 5);
  expanded.push(0);
  for (let i = 0; i < hrp.length; i++) expanded.push(hrp.charCodeAt(i) & 31);
  return expanded;
}

export type BtcSegwitValidationResult =
  | { valid: true; normalized: string }
  | { valid: false; error: string };

/**
 * Validates that a string is a Bitcoin mainnet Native SegWit (Bech32 v0, bc1q...)
 * address with a valid BIP-173 checksum and standard length (42 or 62 characters).
 */
export function validateBtcSegwitAddress(raw: string): BtcSegwitValidationResult {
  const address = raw.trim();
  if (!address) {
    return { valid: false, error: '' };
  }

  const hasLower = /[a-z]/.test(address);
  const hasUpper = /[A-Z]/.test(address);
  if (hasLower && hasUpper) {
    return {
      valid: false,
      error: 'SegWit address cannot mix uppercase and lowercase letters.',
    };
  }

  const lower = address.toLowerCase();
  if (
    /^[13][a-km-zA-HJ-NP-Z1-9]{25,34}$/.test(address) ||
    lower.startsWith('bc1p') ||
    lower.startsWith('tb1')
  ) {
    return {
      valid: false,
      error: 'Only Bitcoin Native SegWit (bc1q...) addresses are supported for withdrawals.',
    };
  }

  if (!lower.startsWith('bc1q')) {
    return {
      valid: false,
      error: 'Only Bitcoin Native SegWit (bc1q...) addresses are supported for withdrawals.',
    };
  }

  if (lower.length !== 42 && lower.length !== 62) {
    return {
      valid: false,
      error: 'Enter a valid Bitcoin SegWit (bc1q...) address (42 or 62 characters).',
    };
  }

  const dataPart = lower.slice(3);
  const data: number[] = [];
  for (let i = 0; i < dataPart.length; i++) {
    const idx = BECH32_CHARSET.indexOf(dataPart[i]);
    if (idx === -1) {
      return {
        valid: false,
        error: 'Bitcoin SegWit address contains invalid characters.',
      };
    }
    data.push(idx);
  }

  if (data[0] !== 0 || bech32Polymod([...bech32HrpExpand('bc'), ...data]) !== 1) {
    return {
      valid: false,
      error: 'Invalid Bitcoin SegWit address checksum. Please double-check the address.',
    };
  }

  return { valid: true, normalized: lower };
}

export type TonAddressValidationResult =
  | { valid: true; normalized: string }
  | { valid: false; error: string };

function tonCrc16Ccitt(bytes: Uint8Array): number {
  let crc = 0;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i] << 8;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc;
}

function decodeBase64UrlToBytes(input: string): Uint8Array | null {
  try {
    const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=');
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

/**
 * Validates that a string is a TON mainnet address (user-friendly UQ.../EQ... with
 * CRC16-CCITT checksum verification, or raw 0:/-1:<64 hex>).
 */
export function validateTonAddress(raw: string): TonAddressValidationResult {
  const address = raw.trim();
  if (!address) {
    return { valid: false, error: '' };
  }

  // Raw format: workchain:64-hex (only basechain 0 or masterchain -1)
  if (/^(0|-1):[a-fA-F0-9]{64}$/.test(address)) {
    return { valid: true, normalized: address };
  }

  // Reject testnet prefixes explicitly
  if (/^(kQ|0Q)[a-zA-Z0-9_-]{46}$/.test(address)) {
    return {
      valid: false,
      error: 'Testnet TON addresses are not supported. Use a TON mainnet address (UQ... or EQ...).',
    };
  }

  // Reject other networks with a clear message
  if (
    /^T[a-km-zA-HJ-NP-Z1-9]{33}$/.test(address) ||
    /^0x[a-fA-F0-9]{40}$/.test(address) ||
    BTC_ADDRESS_REGEX.test(address) ||
    !/^(UQ|EQ)[a-zA-Z0-9_-]{46}$/.test(address)
  ) {
    return {
      valid: false,
      error: 'Only USDT (TON Network) addresses are supported for withdrawals (starts with UQ or EQ).',
    };
  }

  const bytes = decodeBase64UrlToBytes(address);
  if (!bytes || bytes.length !== 36) {
    return {
      valid: false,
      error: 'Enter a valid TON Network address (48 characters, starts with UQ or EQ).',
    };
  }

  const tag = bytes[0];
  if (tag !== 0x11 && tag !== 0x51) {
    return {
      valid: false,
      error: 'Only TON mainnet addresses (UQ... or EQ...) are supported.',
    };
  }

  const workchain = bytes[1];
  if (workchain !== 0x00 && workchain !== 0xff) {
    return {
      valid: false,
      error: 'Invalid TON address workchain.',
    };
  }

  const expectedCrc = tonCrc16Ccitt(bytes.slice(0, 34));
  const actualCrc = (bytes[34] << 8) | bytes[35];
  if (expectedCrc !== actualCrc) {
    return {
      valid: false,
      error: 'Invalid TON address checksum. Please double-check the address.',
    };
  }

  return { valid: true, normalized: address };
}

export type BnbAddressValidationResult =
  | { valid: true; normalized: string }
  | { valid: false; error: string };

/**
 * Validates that a string is a BNB Smart Chain (BEP-20) address (0x + 40 hex characters).
 */
export function validateBnbAddress(raw: string): BnbAddressValidationResult {
  const address = raw.trim();
  if (!address) {
    return { valid: false, error: '' };
  }

  if (
    BTC_ADDRESS_REGEX.test(address) ||
    TON_ADDRESS_REGEX.test(address) ||
    /^T[a-km-zA-HJ-NP-Z1-9]{33}$/.test(address)
  ) {
    return {
      valid: false,
      error: 'Only BNB Smart Chain (BEP-20) addresses starting with 0x are supported.',
    };
  }

  if (!ETH_ADDRESS_REGEX.test(address)) {
    return {
      valid: false,
      error: 'Enter a valid BNB Smart Chain (BEP-20) address (0x followed by 40 hex characters).',
    };
  }

  return { valid: true, normalized: address };
}

function sanitizeAmount(raw: string | null, divisor = 1): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num <= 0) return undefined;
  const scaled = divisor !== 1 ? num / divisor : num;
  if (!Number.isFinite(scaled) || scaled <= 0) return undefined;
  return Number(scaled.toPrecision(10)).toString();
}

function detectAssetFromAddress(address: string, fallbackAsset: AssetId): AssetId | undefined {
  if (BTC_ADDRESS_REGEX.test(address)) return 'btc';
  if (ETH_ADDRESS_REGEX.test(address)) {
    return fallbackAsset === 'bnb' ? 'bnb' : 'eth';
  }
  if (TON_ADDRESS_REGEX.test(address)) {
    return fallbackAsset === 'usdt' ? 'usdt' : 'gram';
  }
  return undefined;
}

function normalizeBtcAddress(address: string): string {
  return /^bc1|^tb1/i.test(address) ? address.toLowerCase() : address;
}

export function parseCryptoQrPayload(
  rawText: string,
  fallbackAsset: AssetId
): ParseCryptoQrResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { ok: false, error: 'Scanned QR code is empty.' };
  }

  // Handle BIP-21 bitcoin:<address>?amount=...
  if (/^bitcoin:/i.test(trimmed)) {
    const withoutScheme = trimmed.replace(/^bitcoin:/i, '').replace(/^\/\//, '');
    const [rawAddr, query = ''] = withoutScheme.split('?');
    const address = normalizeBtcAddress(rawAddr.trim());
    if (!address || address.length < 12) {
      return { ok: false, error: 'Invalid Bitcoin QR code.' };
    }
    const params = new URLSearchParams(query);
    const amount = sanitizeAmount(params.get('amount'));
    return {
      ok: true,
      data: { address, detectedAsset: 'btc', amount },
    };
  }

  // Handle EIP-681 ethereum:[pay-]<address>[@chainId][/transfer]?value=...
  if (/^ethereum:/i.test(trimmed)) {
    const withoutScheme = trimmed.replace(/^ethereum:/i, '').replace(/^\/\//, '');
    const [targetPart, query = ''] = withoutScheme.split('?');
    const cleanedTarget = targetPart
      .replace(/^pay-/i, '')
      .split('/')[0]
      .split('@')[0]
      .trim();
    const params = new URLSearchParams(query);
    const recipientParam = params.get('address')?.trim();
    const address = ETH_ADDRESS_REGEX.test(cleanedTarget)
      ? cleanedTarget
      : recipientParam && ETH_ADDRESS_REGEX.test(recipientParam)
      ? recipientParam
      : cleanedTarget;

    if (!ETH_ADDRESS_REGEX.test(address)) {
      return { ok: false, error: 'Invalid Ethereum QR code.' };
    }

    const explicitAmount = sanitizeAmount(params.get('amount'));
    const rawValue = params.get('value');
    const uintAmount = params.get('uint256');
    let amount = explicitAmount;
    if (!amount && rawValue) {
      const n = Number(rawValue);
      amount = Number.isFinite(n) && n >= 1e12 ? sanitizeAmount(rawValue, 1e18) : sanitizeAmount(rawValue);
    } else if (!amount && uintAmount) {
      amount = sanitizeAmount(uintAmount, 1e6);
    }

    return {
      ok: true,
      data: { address, detectedAsset: 'eth', amount },
    };
  }

  // Handle TON / Tonkeeper / Tonhub URIs: ton://transfer/<address>?amount=...
  if (/^(ton:\/\/transfer\/|https?:\/\/(app\.tonkeeper\.com|tonhub\.com)\/transfer\/)/i.test(trimmed)) {
    const afterTransfer = trimmed
      .replace(/^ton:\/\/transfer\//i, '')
      .replace(/^https?:\/\/(app\.tonkeeper\.com|tonhub\.com)\/transfer\//i, '');
    const [rawAddr, query = ''] = afterTransfer.split('?');
    const address = rawAddr.trim();
    if (!address || address.length < 16) {
      return { ok: false, error: 'Invalid TON transfer QR code.' };
    }
    const params = new URLSearchParams(query);
    const jetton = params.get('jetton')?.trim();
    const rawAmount = params.get('amount');
    let amount: string | undefined;
    if (rawAmount) {
      // TON transfer URIs use nanotons (10^9) when integer without decimal
      const isNano = /^\d+$/.test(rawAmount.trim()) && Number(rawAmount) >= 1_000_000;
      amount = sanitizeAmount(rawAmount, isNano ? 1e9 : 1);
    }
    const detectedAsset: AssetId = jetton
      ? 'usdt'
      : fallbackAsset === 'usdt'
      ? 'usdt'
      : 'gram';

    return {
      ok: true,
      data: { address, detectedAsset, amount },
    };
  }

  // Handle usdt: / tether: / tron: / solana: style schemes if scanned
  const genericSchemeMatch = trimmed.match(/^(usdt|tether|ton|gram|bnb|bsc):(?:\/\/)?([^?]+)(?:\?(.*))?$/i);
  if (genericSchemeMatch) {
    const scheme = genericSchemeMatch[1].toLowerCase();
    const address = genericSchemeMatch[2].trim();
    const query = genericSchemeMatch[3] || '';
    const params = new URLSearchParams(query);
    const amount = sanitizeAmount(params.get('amount'));
    if (address.length >= 12) {
      const detectedAsset: AssetId | undefined =
        scheme === 'usdt' || scheme === 'tether'
          ? 'usdt'
          : scheme === 'ton' || scheme === 'gram'
          ? 'gram'
          : scheme === 'bnb' || scheme === 'bsc'
          ? 'bnb'
          : detectAssetFromAddress(address, fallbackAsset);
      return {
        ok: true,
        data: { address, detectedAsset, amount },
      };
    }
  }

  // Reject unrelated web URLs that are not wallet transfer links
  if (/^https?:\/\//i.test(trimmed)) {
    return {
      ok: false,
      error: 'Scanned QR code is a web link, not a crypto wallet address.',
    };
  }

  // Handle raw wallet addresses (possibly surrounded by whitespace or single token)
  const firstToken = trimmed.split(/\s+/)[0];
  const detectedAsset = detectAssetFromAddress(firstToken, fallbackAsset);
  if (detectedAsset) {
    const normalizedAddress =
      detectedAsset === 'btc' ? normalizeBtcAddress(firstToken) : firstToken;
    return {
      ok: true,
      data: { address: normalizedAddress, detectedAsset },
    };
  }

  if (firstToken.length >= 16 && firstToken.length <= 128 && /^[a-zA-Z0-9:_-]+$/.test(firstToken)) {
    return {
      ok: true,
      data: { address: firstToken },
    };
  }

  return {
    ok: false,
    error: 'Could not recognize a valid wallet address in this QR code.',
  };
}
