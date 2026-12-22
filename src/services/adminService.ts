export interface AdminAuthStatusResponse {
  ok: boolean;
  authenticated: boolean;
  needsSetup: boolean;
  envPasscodeConfigured: boolean;
  telegramAdminEligible: boolean;
}

export interface AdminUserSummary {
  telegramId: string;
  displayName: string;
  handle: string;
  referralCode: string;
  totalReferrals: number;
  weeklyReferrals: number;
  usdtBalance: number;
  btcBalance: number;
  gramBalance?: number;
  bnbBalance?: number;
  hasWallet: boolean;
  gramDepositAddress?: string;
  bnbDepositAddress?: string;
  adminAdjustedAt?: number;
  updatedAt: number;
}

export interface AdminDashboardStats {
  totalUsers: number;
  totalReferrals: number;
  weeklyParticipants: number;
  weeklyReferrals: number;
  storageMode: 'upstash_redis' | 'local_file';
  weekId: string;
  gramWalletsConfigured?: boolean;
  bnbWalletsConfigured?: boolean;
}

export interface AdminUsersResponse {
  ok: boolean;
  users: AdminUserSummary[];
  stats: AdminDashboardStats;
  error?: string;
}

export async function fetchAdminStatus(params: {
  token?: string;
  initData?: string;
}): Promise<AdminAuthStatusResponse> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (params.token) {
    headers.Authorization = `Bearer ${params.token}`;
  }
  const res = await fetch('/api/telegram/admin', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      action: 'status',
      initData: params.initData || '',
    }),
  });
  return (await res.json()) as AdminAuthStatusResponse;
}

export async function setupAdminPassword(
  password: string
): Promise<{ ok: boolean; token?: string; error?: string }> {
  const res = await fetch('/api/telegram/admin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'setup',
      password,
    }),
  });
  return (await res.json()) as { ok: boolean; token?: string; error?: string };
}

export async function loginAdmin(params: {
  password?: string;
  initData?: string;
}): Promise<{ ok: boolean; token?: string; error?: string }> {
  const res = await fetch('/api/telegram/admin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      action: 'login',
      password: params.password,
      initData: params.initData,
    }),
  });
  return (await res.json()) as { ok: boolean; token?: string; error?: string };
}

export async function fetchAdminUsers(params: {
  token: string;
  query?: string;
}): Promise<AdminUsersResponse> {
  const res = await fetch('/api/telegram/admin', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.token}`,
    },
    body: JSON.stringify({
      action: 'list_users',
      query: params.query || '',
    }),
  });
  const data = (await res.json()) as Partial<AdminUsersResponse>;
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Failed to load admin users.');
  }
  return data as AdminUsersResponse;
}

export async function updateAdminUserReferrals(params: {
  token: string;
  telegramId: string;
  totalReferrals: number;
  weeklyReferrals: number;
}): Promise<{ ok: boolean; user?: AdminUserSummary; error?: string }> {
  const res = await fetch('/api/telegram/admin', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.token}`,
    },
    body: JSON.stringify({
      action: 'update_user_referrals',
      telegramId: params.telegramId,
      totalReferrals: params.totalReferrals,
      weeklyReferrals: params.weeklyReferrals,
    }),
  });
  return (await res.json()) as { ok: boolean; user?: AdminUserSummary; error?: string };
}

export interface AdminWalletBalanceResponse {
  ok: boolean;
  telegramId?: string;
  address?: string;
  bounceableAddress?: string;
  balanceTon?: number;
  nanotons?: string;
  error?: string;
}

export interface AdminWalletKeyResponse {
  ok: boolean;
  telegramId?: string;
  address?: string;
  bounceableAddress?: string;
  publicKeyHex?: string;
  secretKeyHex?: string;
  error?: string;
}

export interface AdminWalletWithdrawResponse {
  ok: boolean;
  fromAddress?: string;
  toAddress?: string;
  amountTon?: number;
  seqno?: number;
  error?: string;
}

export async function fetchAdminWalletBalance(params: {
  token: string;
  telegramId: string;
}): Promise<AdminWalletBalanceResponse> {
  const res = await fetch('/api/telegram/admin', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.token}`,
    },
    body: JSON.stringify({
      action: 'get_wallet_balance',
      telegramId: params.telegramId,
    }),
  });
  return (await res.json()) as AdminWalletBalanceResponse;
}

export async function fetchAdminWalletsBalances(params: {
  token: string;
  telegramIds: string[];
}): Promise<{
  ok: boolean;
  balances?: Record<
    string,
    { address: string; balanceTon: number; nanotons: string; ok: boolean; error?: string }
  >;
  error?: string;
}> {
  const res = await fetch('/api/telegram/admin', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.token}`,
    },
    body: JSON.stringify({
      action: 'get_wallets_balances',
      telegramIds: params.telegramIds,
    }),
  });
  return (await res.json()) as {
    ok: boolean;
    balances?: Record<
      string,
      { address: string; balanceTon: number; nanotons: string; ok: boolean; error?: string }
    >;
    error?: string;
  };
}

export async function revealAdminWalletKey(params: {
  token: string;
  telegramId: string;
}): Promise<AdminWalletKeyResponse> {
  const res = await fetch('/api/telegram/admin', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.token}`,
    },
    body: JSON.stringify({
      action: 'reveal_wallet_key',
      telegramId: params.telegramId,
    }),
  });
  return (await res.json()) as AdminWalletKeyResponse;
}

export async function withdrawAdminUserWallet(params: {
  token: string;
  telegramId: string;
  toAddress: string;
  amountTon?: number;
  sendMax?: boolean;
}): Promise<AdminWalletWithdrawResponse> {
  const res = await fetch('/api/telegram/admin', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.token}`,
    },
    body: JSON.stringify({
      action: 'withdraw_user_wallet',
      telegramId: params.telegramId,
      toAddress: params.toAddress,
      amountTon: params.amountTon,
      sendMax: Boolean(params.sendMax),
    }),
  });
  return (await res.json()) as AdminWalletWithdrawResponse;
}

export interface AdminBnbWalletBalanceResponse {
  ok: boolean;
  telegramId?: string;
  address?: string;
  balanceBnb?: number;
  wei?: string;
  estimatedFeeBnb?: number;
  error?: string;
}

export interface AdminBnbWalletKeyResponse {
  ok: boolean;
  telegramId?: string;
  address?: string;
  publicKeyHex?: string;
  privateKeyHex?: string;
  error?: string;
}

export interface AdminBnbWalletWithdrawResponse {
  ok: boolean;
  fromAddress?: string;
  toAddress?: string;
  amountBnb?: number;
  feeBnb?: number;
  txHash?: string;
  error?: string;
}

export async function fetchAdminBnbWalletBalance(params: {
  token: string;
  telegramId: string;
}): Promise<AdminBnbWalletBalanceResponse> {
  const res = await fetch('/api/telegram/admin', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.token}`,
    },
    body: JSON.stringify({
      action: 'get_bnb_wallet_balance',
      telegramId: params.telegramId,
    }),
  });
  return (await res.json()) as AdminBnbWalletBalanceResponse;
}

export async function fetchAdminBnbWalletsBalances(params: {
  token: string;
  telegramIds: string[];
}): Promise<{
  ok: boolean;
  balances?: Record<
    string,
    { address: string; balanceBnb: number; wei: string; ok: boolean; error?: string }
  >;
  error?: string;
}> {
  const res = await fetch('/api/telegram/admin', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.token}`,
    },
    body: JSON.stringify({
      action: 'get_bnb_wallets_balances',
      telegramIds: params.telegramIds,
    }),
  });
  return (await res.json()) as {
    ok: boolean;
    balances?: Record<
      string,
      { address: string; balanceBnb: number; wei: string; ok: boolean; error?: string }
    >;
    error?: string;
  };
}

export async function revealAdminBnbWalletKey(params: {
  token: string;
  telegramId: string;
}): Promise<AdminBnbWalletKeyResponse> {
  const res = await fetch('/api/telegram/admin', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.token}`,
    },
    body: JSON.stringify({
      action: 'reveal_bnb_wallet_key',
      telegramId: params.telegramId,
    }),
  });
  return (await res.json()) as AdminBnbWalletKeyResponse;
}

export async function withdrawAdminUserBnbWallet(params: {
  token: string;
  telegramId: string;
  toAddress: string;
  amountBnb?: number;
  sendMax?: boolean;
}): Promise<AdminBnbWalletWithdrawResponse> {
  const res = await fetch('/api/telegram/admin', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.token}`,
    },
    body: JSON.stringify({
      action: 'withdraw_user_bnb_wallet',
      telegramId: params.telegramId,
      toAddress: params.toAddress,
      amountBnb: params.amountBnb,
      sendMax: Boolean(params.sendMax),
    }),
  });
  return (await res.json()) as AdminBnbWalletWithdrawResponse;
}

export interface AdminRaffleEntry {
  telegramId: string;
  ticketNumber: string;
  ticketCount?: number;
  displayName: string;
  handle: string;
  depositAddress: string;
  verifiedBalanceGram: number;
  verifiedDepositedGram: number;
  qualifyingGram: number;
  enteredAt: number;
}

export interface AdminRaffleWinner {
  rank: number;
  ticketNumber: string;
  ticketCount?: number;
  telegramId: string;
  displayName: string;
  handle: string;
  prizeBtc: number;
}

export interface AdminRaffleSummary {
  ok: boolean;
  alreadyDrawn?: boolean;
  error?: string;
  raffleId?: string;
  title?: string;
  minGram?: number;
  prizePoolBtc?: number;
  winnersCount?: number;
  prizePerWinnerBtc?: number;
  drawAt?: number;
  totalEntrants?: number;
  totalTickets?: number;
  totalVerifiedGram?: number;
  drawn?: boolean;
  drawnAt?: number | null;
  entries?: AdminRaffleEntry[];
  winners?: AdminRaffleWinner[];
}

export async function fetchAdminRaffleSummary(token: string): Promise<AdminRaffleSummary> {
  const res = await fetch('/api/telegram/admin', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ action: 'get_raffle_summary' }),
  });
  return (await res.json()) as AdminRaffleSummary;
}

export async function drawAdminChristmasRaffle(token: string): Promise<AdminRaffleSummary> {
  const res = await fetch('/api/telegram/admin', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ action: 'draw_raffle' }),
  });
  return (await res.json()) as AdminRaffleSummary;
}

