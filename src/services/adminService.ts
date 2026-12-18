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
  hasWallet: boolean;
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
