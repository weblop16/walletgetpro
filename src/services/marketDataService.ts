import { CURRENCY_ORDER } from '../data/assets';
import { AssetConfig, AssetId, ChartTimeframe, CurrencyCode, PricePoint } from '../types/wallet';

const KRAKEN_BASE = 'https://api.kraken.com/0/public';

const ASSET_PAIR_MAP: Record<AssetId, { queryPair: string; tickerKeys: string[] }> = {
  usdt: { queryPair: 'USDTUSD', tickerKeys: ['USDTZUSD', 'USDTUSD'] },
  gram: { queryPair: 'TONUSD', tickerKeys: ['TONUSD', 'TONZUSD'] },
  btc: { queryPair: 'XBTUSD', tickerKeys: ['XXBTZUSD', 'XBTUSD'] },
  eth: { queryPair: 'ETHUSD', tickerKeys: ['XETHZUSD', 'ETHUSD'] },
  bnb: { queryPair: 'BNBUSD', tickerKeys: ['BNBUSD', 'XBNBZUSD'] },
};

export interface LiveTickerSnapshot {
  priceUsd: number;
  high24h: number;
  low24h: number;
  change24hPct: number;
}

export interface LiveChartData {
  points: PricePoint[];
  changePct: number;
}

type KrakenOhlcCandle = [number, string, string, string, string, string, string, number];

const ohlcCache = new Map<string, { fetchedAt: number; candles: KrakenOhlcCandle[] }>();
const OHLC_CACHE_TTL_MS = 90_000;

function formatPointLabel(timestampSec: number, timeframe: ChartTimeframe): string {
  const date = new Date(timestampSec * 1000);
  if (timeframe === '24H') {
    return date.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  }
  if (timeframe === '7D') {
    const day = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const time = date.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    return `${day}, ${time}`;
  }
  if (timeframe === '1M') {
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }
  if (timeframe === '1Y') {
    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }
  return date.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

function downsampleCandles(candles: KrakenOhlcCandle[], maxPoints: number): KrakenOhlcCandle[] {
  if (candles.length <= maxPoints) return candles;
  const result: KrakenOhlcCandle[] = [];
  const step = (candles.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i++) {
    const idx = Math.min(candles.length - 1, Math.round(i * step));
    result.push(candles[idx]);
  }
  return result;
}

function getKrakenIntervalForTimeframe(timeframe: ChartTimeframe): 60 | 1440 | 10080 {
  if (timeframe === '24H' || timeframe === '7D' || timeframe === '1M') return 60;
  if (timeframe === '1Y') return 1440;
  return 10080;
}

async function fetchKrakenOhlc(
  pair: string,
  interval: 60 | 1440 | 10080
): Promise<KrakenOhlcCandle[]> {
  const cacheKey = `${pair}_${interval}`;
  const cached = ohlcCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < OHLC_CACHE_TTL_MS) {
    return cached.candles;
  }

  const response = await fetch(`${KRAKEN_BASE}/OHLC?pair=${pair}&interval=${interval}`);
  if (!response.ok) {
    throw new Error(`Market chart HTTP ${response.status}`);
  }
  const payload = (await response.json()) as {
    error?: string[];
    result?: Record<string, unknown>;
  };

  if (payload.error && payload.error.length > 0) {
    throw new Error(payload.error.join(', '));
  }

  const resultObj = payload.result || {};
  const pairKey = Object.keys(resultObj).find((k) => k !== 'last');
  const rawCandles = pairKey ? (resultObj[pairKey] as KrakenOhlcCandle[]) : [];
  if (!Array.isArray(rawCandles) || rawCandles.length === 0) {
    throw new Error('No candle data returned');
  }

  ohlcCache.set(cacheKey, { fetchedAt: Date.now(), candles: rawCandles });
  return rawCandles;
}

async function fetchCoinGeckoFallback(): Promise<Partial<Record<AssetId, LiveTickerSnapshot>>> {
  const response = await fetch(
    'https://api.coingecko.com/api/v3/simple/price?ids=tether,the-open-network,bitcoin,ethereum,binancecoin&vs_currencies=usd&include_24hr_change=true',
    { cache: 'no-store' }
  );
  if (!response.ok) {
    throw new Error(`CoinGecko HTTP ${response.status}`);
  }
  const payload = (await response.json()) as Record<
    string,
    { usd?: number; usd_24h_change?: number }
  >;

  const mapping: Record<AssetId, string> = {
    usdt: 'tether',
    gram: 'the-open-network',
    btc: 'bitcoin',
    eth: 'ethereum',
    bnb: 'binancecoin',
  };

  const updates: Partial<Record<AssetId, LiveTickerSnapshot>> = {};
  (Object.keys(mapping) as AssetId[]).forEach((assetId) => {
    const entry = payload[mapping[assetId]];
    const priceUsd = Number(entry?.usd);
    if (!Number.isFinite(priceUsd) || priceUsd <= 0) return;
    const rawPct = Number(entry?.usd_24h_change);
    const change24hPct = Number.isFinite(rawPct) ? +rawPct.toFixed(2) : 0;
    updates[assetId] = {
      priceUsd,
      high24h: priceUsd,
      low24h: priceUsd,
      change24hPct,
    };
  });
  return updates;
}

export async function fetchLiveTickers(): Promise<Partial<Record<AssetId, LiveTickerSnapshot>>> {
  const updates: Partial<Record<AssetId, LiveTickerSnapshot>> = {};

  try {
    const pairs = Object.values(ASSET_PAIR_MAP)
      .map((entry) => entry.queryPair)
      .join(',');

    const response = await fetch(`${KRAKEN_BASE}/Ticker?pair=${pairs}`, { cache: 'no-store' });
    if (response.ok) {
      const payload = (await response.json()) as {
        error?: string[];
        result?: Record<
          string,
          {
            c?: [string, string];
            h?: [string, string];
            l?: [string, string];
            o?: string;
          }
        >;
      };

      if (!payload.error?.length && payload.result) {
        const result = payload.result;
        (Object.keys(ASSET_PAIR_MAP) as AssetId[]).forEach((assetId) => {
          const { tickerKeys } = ASSET_PAIR_MAP[assetId];
          const matchedKey = tickerKeys.find((key) => result[key]);
          const entry = matchedKey ? result[matchedKey] : undefined;
          if (!entry) return;

          const priceUsd = Number(entry.c?.[0]);
          const high24h = Number(entry.h?.[1]);
          const low24h = Number(entry.l?.[1]);
          const openUsd = Number(entry.o);

          if (!Number.isFinite(priceUsd) || priceUsd <= 0) return;

          const change24hPct =
            Number.isFinite(openUsd) && openUsd > 0
              ? +(((priceUsd - openUsd) / openUsd) * 100).toFixed(2)
              : 0;

          updates[assetId] = {
            priceUsd,
            high24h: Number.isFinite(high24h) && high24h > 0 ? high24h : priceUsd,
            low24h: Number.isFinite(low24h) && low24h > 0 ? low24h : priceUsd,
            change24hPct,
          };
        });
      }
    }
  } catch {
    // Fall through to CoinGecko fallback if Kraken fails
  }

  const missingIds = (Object.keys(ASSET_PAIR_MAP) as AssetId[]).filter((id) => !updates[id]);
  if (missingIds.length > 0) {
    try {
      const fallback = await fetchCoinGeckoFallback();
      missingIds.forEach((id) => {
        if (fallback[id]) updates[id] = fallback[id];
      });
    } catch {
      // Ignore fallback error if offline
    }
  }

  return updates;
}

export async function fetchLiveCurrencyRates(): Promise<Partial<Record<CurrencyCode, number>>> {
  const rates: Partial<Record<CurrencyCode, number>> = { USD: 1 };

  // Primary: Coinbase live exchange rates (CORS-enabled, real-time)
  try {
    const response = await fetch('https://api.coinbase.com/v2/exchange-rates?currency=USD', {
      cache: 'no-store',
    });
    if (response.ok) {
      const payload = (await response.json()) as {
        data?: { rates?: Record<string, string> };
      };
      const rawRates = payload.data?.rates;
      if (rawRates) {
        for (const code of CURRENCY_ORDER) {
          if (code === 'USD') continue;
          const val = Number(rawRates[code]);
          if (Number.isFinite(val) && val > 0) {
            rates[code] = val;
          }
        }
      }
    }
  } catch {
    // Fall through to secondary FX feed
  }

  // Fallback for any missing currency codes via jsDelivr currency-api
  const missingCodes = CURRENCY_ORDER.filter((code) => code !== 'USD' && !rates[code]);
  if (missingCodes.length > 0) {
    try {
      const response = await fetch(
        'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json',
        { cache: 'no-store' }
      );
      if (response.ok) {
        const payload = (await response.json()) as {
          usd?: Record<string, number>;
        };
        const usdMap = payload.usd;
        if (usdMap) {
          for (const code of missingCodes) {
            const val = Number(usdMap[code.toLowerCase()]);
            if (Number.isFinite(val) && val > 0) {
              rates[code] = val;
            }
          }
        }
      }
    } catch {
      // Keep cached/default rates if offline
    }
  }

  return rates;
}

export async function fetchLiveAssetChart(
  assetId: AssetId,
  timeframe: ChartTimeframe,
  livePriceOverride?: number
): Promise<LiveChartData> {
  const pair = ASSET_PAIR_MAP[assetId].queryPair;
  const interval = getKrakenIntervalForTimeframe(timeframe);
  const allCandles = await fetchKrakenOhlc(pair, interval);

  let slice: KrakenOhlcCandle[];
  if (timeframe === '24H') {
    slice = allCandles.slice(-25);
  } else if (timeframe === '7D') {
    slice = downsampleCandles(allCandles.slice(-168), 84);
  } else if (timeframe === '1M') {
    slice = downsampleCandles(allCandles, 72);
  } else if (timeframe === '1Y') {
    slice = downsampleCandles(allCandles.slice(-365), 74);
  } else {
    slice = downsampleCandles(allCandles, 84);
  }

  const points: PricePoint[] = slice
    .map((candle) => {
      const ts = Number(candle[0]);
      const close = Number(candle[4]);
      return {
        label: formatPointLabel(ts, timeframe),
        price: close,
      };
    })
    .filter((pt) => Number.isFinite(pt.price) && pt.price > 0);

  if (points.length >= 2 && Number.isFinite(livePriceOverride) && (livePriceOverride ?? 0) > 0) {
    points[points.length - 1] = {
      ...points[points.length - 1],
      price: livePriceOverride as number,
    };
  }

  const first = points[0]?.price ?? 0;
  const last = points[points.length - 1]?.price ?? 0;
  const changePct = first > 0 ? +(((last - first) / first) * 100).toFixed(2) : 0;

  return { points, changePct };
}

export function mergeLiveTickersIntoAssets(
  current: Record<AssetId, AssetConfig>,
  tickers: Partial<Record<AssetId, LiveTickerSnapshot>>
): Record<AssetId, AssetConfig> {
  const next = { ...current };
  (Object.keys(tickers) as AssetId[]).forEach((id) => {
    const snap = tickers[id];
    if (!snap) return;
    const prevAsset = current[id];
    const updatedCharts = { ...prevAsset.charts };
    (['24H', '7D', '1M', '1Y', 'ALL'] as ChartTimeframe[]).forEach((tf) => {
      const series = prevAsset.charts[tf];
      if (series.length > 0) {
        const cloned = [...series];
        cloned[cloned.length - 1] = {
          ...cloned[cloned.length - 1],
          price: snap.priceUsd,
        };
        updatedCharts[tf] = cloned;
      }
    });

    next[id] = {
      ...prevAsset,
      priceUsd: snap.priceUsd,
      high24h: snap.high24h,
      low24h: snap.low24h,
      changes: {
        ...prevAsset.changes,
        '24H': snap.change24hPct,
      },
      charts: updatedCharts,
    };
  });
  return next;
}
