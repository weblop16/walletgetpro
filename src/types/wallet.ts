export type AssetId = 'usdt' | 'gram' | 'btc' | 'eth' | 'bnb';

export type CurrencyCode =
  | 'USD'
  | 'EUR'
  | 'GBP'
  | 'NGN'
  | 'RUB'
  | 'IDR'
  | 'INR'
  | 'PKR'
  | 'CAD'
  | 'PHP'
  | 'ZAR';

export type ChartTimeframe = '24H' | '7D' | '1M' | '1Y' | 'ALL';

export type MainTab = 'wallet' | 'activity' | 'earn' | 'leaderboard' | 'profile';

export type SubView =
  | { type: 'none' }
  | { type: 'asset'; assetId: AssetId }
  | { type: 'send'; assetId: AssetId }
  | { type: 'receive'; assetId: AssetId }
  | { type: 'notifications' }
  | { type: 'admin' }
  | { type: 'raffle' };

export interface PricePoint {
  label: string;
  price: number;
}

export interface AssetConfig {
  id: AssetId;
  name: string;
  symbol: string;
  priceUsd: number;
  change7d: number;
  changes: Record<ChartTimeframe, number>;
  network: string;
  networkShort: string;
  high24h: number;
  low24h: number;
  fee: number;
  minDeposit: number;
  arrivalText: string;
  address: string;
  warningText?: string;
  decimals: number;
  charts: Record<ChartTimeframe, PricePoint[]>;
}

export interface WalletTransaction {
  id: string;
  type: 'bonus' | 'send' | 'receive' | 'referral';
  title: string;
  assetId: AssetId;
  amount: number;
  fiatUsd: number;
  timestamp: number;
  address?: string;
  fee?: number;
  txHash: string;
  status: 'Confirmed' | 'Pending';
}

export interface WalletNotification {
  id: string;
  type: 'bonus' | 'receive' | 'send' | 'referral';
  title: string;
  amountText: string;
  timestamp: number;
  read: boolean;
  assetId: AssetId;
}

export interface InvitedFriend {
  id: string;
  name: string;
  username: string;
  joinedAt: number;
  rewardUsdt: number;
}

export interface WalletSettings {
  currency: CurrencyCode;
  hideBalances: boolean;
  language: string;
  theme?: 'light' | 'dark';
  faceId: boolean;
  transactionPin: boolean;
  pinCode: string;
  pushNotifications: boolean;
}

export interface WalletState {
  hasWallet: boolean;
  bonusClaimed: boolean;
  username: string;
  handle: string;
  welcomeBonusAmount: number;
  balances: Record<AssetId, number>;
  transactions: WalletTransaction[];
  notifications: WalletNotification[];
  invitedFriends: InvitedFriend[];
  welcomeSheetDismissed: boolean;
  usdtEarlyAccessUnlocked?: boolean;
  usdtEarlyAccessPaidAt?: number;
  usdtEarlyAccessTxHash?: string;
  settings: WalletSettings;
}
