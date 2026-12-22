import { AssetConfig, AssetId, ChartTimeframe, CurrencyCode, PricePoint } from '../types/wallet';

export const ASSET_ORDER: AssetId[] = ['usdt', 'gram', 'btc', 'eth', 'bnb'];

export const CURRENCY_ORDER: CurrencyCode[] = [
  'USD',
  'EUR',
  'GBP',
  'NGN',
  'RUB',
  'IDR',
  'INR',
  'PKR',
  'CAD',
  'PHP',
  'ZAR',
];

export const CURRENCY_RATES: Record<CurrencyCode, { rate: number; symbol: string }> = {
  USD: { rate: 1, symbol: '$' },
  EUR: { rate: 0.9343, symbol: '€' },
  GBP: { rate: 0.7831, symbol: '£' },
  NGN: { rate: 1381.38, symbol: '₦' },
  RUB: { rate: 83.8, symbol: '₽' },
  IDR: { rate: 18406.86, symbol: 'Rp' },
  INR: { rate: 92.14, symbol: '₹' },
  PKR: { rate: 276.34, symbol: '₨' },
  CAD: { rate: 1.4447, symbol: 'CA$' },
  PHP: { rate: 64.06, symbol: '₱' },
  ZAR: { rate: 17.69, symbol: 'R' },
};

const FX_CACHE_KEY = 'gram_wallet_fx_rates_v1';
const FX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

function hydrateCachedCurrencyRates(): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(FX_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as {
      updatedAt?: number;
      rates?: Partial<Record<CurrencyCode, number>>;
    };
    if (
      !parsed ||
      typeof parsed.updatedAt !== 'number' ||
      Date.now() - parsed.updatedAt > FX_CACHE_MAX_AGE_MS ||
      !parsed.rates
    ) {
      return;
    }
    for (const code of CURRENCY_ORDER) {
      if (code === 'USD') continue;
      const val = Number(parsed.rates[code]);
      if (Number.isFinite(val) && val > 0) {
        CURRENCY_RATES[code] = { ...CURRENCY_RATES[code], rate: val };
      }
    }
  } catch {
    // Ignore storage read errors
  }
}

hydrateCachedCurrencyRates();

export function applyLiveCurrencyRates(nextRates: Partial<Record<CurrencyCode, number>>): boolean {
  let changed = false;
  for (const code of CURRENCY_ORDER) {
    if (code === 'USD') {
      CURRENCY_RATES.USD.rate = 1;
      continue;
    }
    const val = Number(nextRates[code]);
    if (Number.isFinite(val) && val > 0 && CURRENCY_RATES[code].rate !== val) {
      CURRENCY_RATES[code] = { ...CURRENCY_RATES[code], rate: val };
      changed = true;
    }
  }

  if (typeof window !== 'undefined') {
    try {
      const snapshot = Object.fromEntries(
        CURRENCY_ORDER.map((code) => [code, CURRENCY_RATES[code].rate])
      );
      window.localStorage.setItem(
        FX_CACHE_KEY,
        JSON.stringify({ updatedAt: Date.now(), rates: snapshot })
      );
    } catch {
      // Ignore storage quota errors
    }
  }

  return changed;
}

function buildSeries(
  basePrice: number,
  volatility: number,
  drift: number,
  labels: string[],
  seed: number
): PricePoint[] {
  const count = labels.length;
  const points: PricePoint[] = [];
  let price = basePrice / (1 + drift);

  for (let i = 0; i < count; i++) {
    const progress = count > 1 ? i / (count - 1) : 1;
    const wave =
      Math.sin((i + seed) * 0.85) * volatility * 0.55 +
      Math.cos((i + seed * 1.7) * 1.65) * volatility * 0.35;
    const trended = (basePrice / (1 + drift)) * (1 + drift * progress);
    price = i === count - 1 ? basePrice : Math.max(basePrice * 0.1, trended * (1 + wave));
    points.push({
      label: labels[i],
      price: Number(price.toFixed(basePrice < 10 ? 4 : 2)),
    });
  }
  return points;
}

const LABELS_24H = [
  '00:00', '02:00', '04:00', '06:00', '08:00', '10:00',
  '12:00', '14:00', '16:00', '18:00', '20:00', '22:00', 'Now',
];
const LABELS_7D = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const LABELS_1M = ['W1', 'W1+', 'W2', 'W2+', 'W3', 'W3+', 'W4', 'Now'];
const LABELS_1Y = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LABELS_ALL = ['2022', '2023', '2024', '2025', '2026'];

function buildCharts(
  priceUsd: number,
  volatility: number,
  changes: Record<ChartTimeframe, number>,
  seed: number
): Record<ChartTimeframe, PricePoint[]> {
  return {
    '24H': buildSeries(priceUsd, volatility * 0.4, changes['24H'] / 100, LABELS_24H, seed),
    '7D': buildSeries(priceUsd, volatility * 0.7, changes['7D'] / 100, LABELS_7D, seed + 3),
    '1M': buildSeries(priceUsd, volatility, changes['1M'] / 100, LABELS_1M, seed + 7),
    '1Y': buildSeries(priceUsd, volatility * 1.5, changes['1Y'] / 100, LABELS_1Y, seed + 11),
    ALL: buildSeries(priceUsd, volatility * 1.8, changes.ALL / 100, LABELS_ALL, seed + 15),
  };
}

const usdtChanges: Record<ChartTimeframe, number> = {
  '24H': 0.01,
  '7D': 0.02,
  '1M': 0.03,
  '1Y': 0.05,
  ALL: 0.08,
};

const gramChanges: Record<ChartTimeframe, number> = {
  '24H': 2.45,
  '7D': 5.8,
  '1M': 11.4,
  '1Y': 34.5,
  ALL: 118.2,
};

const btcChanges: Record<ChartTimeframe, number> = {
  '24H': 1.84,
  '7D': 4.6,
  '1M': 9.8,
  '1Y': 48.4,
  ALL: 192.0,
};

const ethChanges: Record<ChartTimeframe, number> = {
  '24H': 1.32,
  '7D': 3.4,
  '1M': 7.8,
  '1Y': 28.2,
  ALL: 94.5,
};

const bnbChanges: Record<ChartTimeframe, number> = {
  '24H': 1.22,
  '7D': 3.1,
  '1M': 6.9,
  '1Y': 31.4,
  ALL: 112.0,
};

export const ASSETS: Record<AssetId, AssetConfig> = {
  usdt: {
    id: 'usdt',
    name: 'Tether',
    symbol: 'USDT',
    priceUsd: 1.0,
    change7d: usdtChanges['7D'],
    changes: usdtChanges,
    network: 'TON Network',
    networkShort: 'TON',
    high24h: 1.001,
    low24h: 0.9992,
    fee: 0.5,
    minDeposit: 1,
    arrivalText: '~15 seconds',
    address: 'UQDITr7j3CztS4lx5wC14D2WUhglllyqcgb2VjCPCvP97tGn',
    warningText: 'Send only USDT on the TON Network to this address. Sending assets via other networks may result in permanent loss.',
    decimals: 2,
    charts: buildCharts(1.0, 0.0012, usdtChanges, 1),
  },
  gram: {
    id: 'gram',
    name: 'Toncoin',
    symbol: 'GRAM',
    priceUsd: 5.42,
    change7d: gramChanges['7D'],
    changes: gramChanges,
    network: 'TON Network',
    networkShort: 'TON',
    high24h: 5.58,
    low24h: 5.21,
    fee: 0.02,
    minDeposit: 0.1,
    arrivalText: '~10 seconds',
    address: 'UQDITr7j3CztS4lx5wC14D2WUhglllyqcgb2VjCPCvP97tGn',
    warningText: 'Only send TON / GRAM over the TON Network to this deposit address.',
    decimals: 4,
    charts: buildCharts(5.42, 0.032, gramChanges, 2),
  },
  btc: {
    id: 'btc',
    name: 'Bitcoin',
    symbol: 'BTC',
    priceUsd: 96420.5,
    change7d: btcChanges['7D'],
    changes: btcChanges,
    network: 'Bitcoin Network',
    networkShort: 'BTC',
    high24h: 97850.0,
    low24h: 94180.0,
    fee: 0.00012,
    minDeposit: 0.0005,
    arrivalText: '~10–30 minutes',
    address: 'bc1qaumwawjahgm49qvfklqqwzdfuw5f8jurytaxtgx0drvlkgh8a8wqxeak02',
    warningText: 'Send only Bitcoin (BTC) to this SegWit address. Transfers require at least 2 network confirmations.',
    decimals: 6,
    charts: buildCharts(96420.5, 0.024, btcChanges, 5),
  },
  eth: {
    id: 'eth',
    name: 'Ethereum',
    symbol: 'ETH',
    priceUsd: 3340.8,
    change7d: ethChanges['7D'],
    changes: ethChanges,
    network: 'Ethereum (ERC-20)',
    networkShort: 'ERC-20',
    high24h: 3412.5,
    low24h: 3265.4,
    fee: 0.0018,
    minDeposit: 0.005,
    arrivalText: '~2–5 minutes',
    address: '0x699cc767ed0f0e493dd7d4663d9479666a203d2a',
    warningText: 'Send only Ethereum (ETH) via ERC-20 to this address. Other L2 networks are not supported here.',
    decimals: 5,
    charts: buildCharts(3340.8, 0.028, ethChanges, 9),
  },
  bnb: {
    id: 'bnb',
    name: 'BNB',
    symbol: 'BNB',
    priceUsd: 446.38,
    change7d: bnbChanges['7D'],
    changes: bnbChanges,
    network: 'BNB Smart Chain (BEP-20)',
    networkShort: 'BEP-20',
    high24h: 447.95,
    low24h: 434.5,
    fee: 0.0005,
    minDeposit: 0.01,
    arrivalText: '~1–3 minutes',
    address: '0x699cc767ed0f0e493dd7d4663d9479666a203d2a',
    warningText: 'Send only BNB on the BNB Smart Chain (BEP-20) to this address. Sending assets via other networks may result in permanent loss.',
    decimals: 5,
    charts: buildCharts(446.38, 0.025, bnbChanges, 13),
  },
};

export function formatFiat(
  usdAmount: number,
  currency: CurrencyCode,
  hideBalances = false
): string {
  if (hideBalances) return '••••';
  const { rate, symbol } = CURRENCY_RATES[currency] || CURRENCY_RATES.USD;
  const converted = usdAmount * rate;
  const absVal = Math.abs(converted);
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(absVal);
  return `${converted < 0 ? '-' : ''}${symbol}${formatted}`;
}

export function formatAssetPrice(usdPrice: number, currency: CurrencyCode): string {
  const { rate, symbol } = CURRENCY_RATES[currency] || CURRENCY_RATES.USD;
  const converted = usdPrice * rate;
  const fractionDigits = converted < 0.99 ? 3 : 2;
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(converted);
  return `${symbol}${formatted}`;
}

export function formatCryptoAmount(
  amount: number,
  assetId: AssetId,
  hideBalances = false
): string {
  if (hideBalances) return '••••';
  const asset = ASSETS[assetId];
  const maxDecimals = asset ? asset.decimals : 4;
  if (amount === 0) {
    return assetId === 'usdt' ? '0.00' : '0';
  }
  const minDecimals = assetId === 'usdt' ? 2 : 0;
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: minDecimals,
    maximumFractionDigits: maxDecimals,
  }).format(amount);
}
