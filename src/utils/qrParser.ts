import { AssetId } from '../types/wallet';

export interface ParsedCryptoQr {
  address: string;
  detectedAsset?: AssetId;
  amount?: string;
}

export type ParseCryptoQrResult =
  | { ok: true; data: ParsedCryptoQr }
  | { ok: false; error: string };

const BTC_ADDRESS_REGEX =
  /^(bc1[a-z0-9]{25,87}|tb1[a-z0-9]{25,87}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/i;
const ETH_ADDRESS_REGEX = /^0x[a-fA-F0-9]{40}$/;
const TON_ADDRESS_REGEX = /^(UQ|EQ|kQ|Ef|Uf)[a-zA-Z0-9_-]{46}$|^-?\d+:[a-fA-F0-9]{64}$/;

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
  if (ETH_ADDRESS_REGEX.test(address)) return 'eth';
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
  const genericSchemeMatch = trimmed.match(/^(usdt|tether|ton|gram):(?:\/\/)?([^?]+)(?:\?(.*))?$/i);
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
