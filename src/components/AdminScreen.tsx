import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  LogOut,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trophy,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  AdminDashboardStats,
  AdminUserSummary,
  fetchAdminStatus,
  fetchAdminUsers,
  loginAdmin,
  setupAdminPassword,
  updateAdminUserReferrals,
} from '../services/adminService';
import { getTelegramInitData, triggerHaptic } from '../utils/telegram';

interface AdminScreenProps {
  showBackButton?: boolean;
  onBack: () => void;
  onReferralDataUpdated?: () => Promise<void> | void;
}

export const AdminScreen: React.FC<AdminScreenProps> = ({
  showBackButton = true,
  onBack,
  onReferralDataUpdated,
}) => {
  const [token, setToken] = useState('');
  const [checkingStatus, setCheckingStatus] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [telegramEligible, setTelegramEligible] = useState(false);

  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [stats, setStats] = useState<AdminDashboardStats | null>(null);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [listError, setListError] = useState('');
  const [successNotice, setSuccessNotice] = useState('');

  const [editingTarget, setEditingTarget] = useState<{
    isNew: boolean;
    displayName: string;
    handle: string;
    telegramId: string;
    totalReferrals: number;
    weeklyReferrals: number;
    originalTotal: number;
  } | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState('');

  const checkStatus = useCallback(async (currentToken?: string) => {
    setCheckingStatus(true);
    try {
      const status = await fetchAdminStatus({
        token: currentToken,
        initData: getTelegramInitData(),
      });
      setNeedsSetup(Boolean(status.needsSetup));
      setTelegramEligible(Boolean(status.telegramAdminEligible));
      if (!status.authenticated && currentToken) {
        setToken('');
      }
    } catch {
      setAuthError('Unable to reach the admin endpoint.');
    } finally {
      setCheckingStatus(false);
    }
  }, []);

  useEffect(() => {
    void checkStatus();
  }, [checkStatus]);

  const loadUsers = useCallback(
    async (activeToken: string, queryText: string) => {
      if (!activeToken) return;
      setLoadingUsers(true);
      setListError('');
      try {
        const res = await fetchAdminUsers({ token: activeToken, query: queryText });
        setUsers(res.users);
        setStats(res.stats);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to load users.';
        if (/auth/i.test(msg)) {
          setToken('');
          setAuthError('Your admin session expired. Please sign in again.');
        } else {
          setListError(msg);
        }
      } finally {
        setLoadingUsers(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!token) return;
    const timer = window.setTimeout(() => {
      void loadUsers(token, searchQuery);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [token, searchQuery, loadUsers]);

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    const pwd = passwordInput.trim();
    if (pwd.length < 6) {
      setAuthError('Password must be at least 6 characters.');
      return;
    }
    if (pwd !== confirmPasswordInput.trim()) {
      setAuthError('Passwords do not match.');
      return;
    }
    setAuthSubmitting(true);
    try {
      const res = await setupAdminPassword(pwd);
      if (!res.ok || !res.token) {
        setAuthError(res.error || 'Could not claim admin password.');
        await checkStatus();
        return;
      }
      triggerHaptic('success');
      setPasswordInput('');
      setConfirmPasswordInput('');
      setNeedsSetup(false);
      setToken(res.token);
    } catch {
      setAuthError('Failed to save admin password.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    if (!passwordInput.trim()) {
      setAuthError('Enter your admin password.');
      return;
    }
    setAuthSubmitting(true);
    try {
      const res = await loginAdmin({ password: passwordInput.trim() });
      if (!res.ok || !res.token) {
        triggerHaptic('error');
        setAuthError(res.error || 'Invalid admin password.');
        return;
      }
      triggerHaptic('success');
      setPasswordInput('');
      setToken(res.token);
    } catch {
      setAuthError('Sign in failed. Please try again.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleTelegramQuickLogin = async () => {
    setAuthError('');
    setAuthSubmitting(true);
    try {
      const res = await loginAdmin({ initData: getTelegramInitData() });
      if (!res.ok || !res.token) {
        setAuthError(res.error || 'Telegram admin sign-in unavailable.');
        return;
      }
      triggerHaptic('success');
      setToken(res.token);
    } catch {
      setAuthError('Telegram admin sign-in failed.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const openEditUser = (user: AdminUserSummary) => {
    triggerHaptic('light');
    setEditError('');
    setEditingTarget({
      isNew: false,
      displayName: user.displayName,
      handle: user.handle,
      telegramId: user.telegramId,
      totalReferrals: user.totalReferrals,
      weeklyReferrals: user.weeklyReferrals,
      originalTotal: user.totalReferrals,
    });
  };

  const openAddById = () => {
    triggerHaptic('light');
    setEditError('');
    setEditingTarget({
      isNew: true,
      displayName: 'Telegram User',
      handle: '',
      telegramId: '',
      totalReferrals: 1,
      weeklyReferrals: 1,
      originalTotal: 0,
    });
  };

  const handleSaveReferrals = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTarget || !token) return;
    setEditError('');

    const cleanTgId = editingTarget.telegramId.trim();
    if (!/^\d{4,16}$/.test(cleanTgId)) {
      setEditError('Enter a valid numeric Telegram ID (4–16 digits).');
      return;
    }

    const total = Math.max(0, Math.min(10000, Math.round(editingTarget.totalReferrals)));
    const weekly = Math.max(0, Math.min(total, Math.round(editingTarget.weeklyReferrals)));

    setSavingEdit(true);
    try {
      const res = await updateAdminUserReferrals({
        token,
        telegramId: cleanTgId,
        totalReferrals: total,
        weeklyReferrals: weekly,
      });
      if (!res.ok || !res.user) {
        triggerHaptic('error');
        setEditError(res.error || 'Could not update referral counts.');
        return;
      }

      triggerHaptic('success');
      setSuccessNotice(
        `Updated ${res.user.displayName} (${res.user.telegramId}) to ${res.user.totalReferrals} total · ${res.user.weeklyReferrals} this week.`
      );
      setEditingTarget(null);
      await loadUsers(token, searchQuery);
      await onReferralDataUpdated?.();
    } catch {
      setEditError('Network error while saving changes.');
    } finally {
      setSavingEdit(false);
    }
  };

  const renderHeader = () => (
    <div className="flex items-center justify-between gap-2">
      <div className="flex items-center gap-2.5 min-w-0">
        {showBackButton && (
          <button
            type="button"
            onClick={onBack}
            className="min-h-[44px] min-w-[44px] px-3 rounded-full bg-white dark:bg-[#151B26] hover:bg-slate-50 dark:hover:bg-[#1C2434] border border-black/[0.06] dark:border-white/[0.08] text-[#111827] dark:text-slate-100 inline-flex items-center justify-center gap-1.5 text-sm font-medium transition-colors cursor-pointer shrink-0"
            aria-label="Back to Profile"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
        )}
        <div className="min-w-0">
          <h1 className="font-display text-[19px] sm:text-[21px] font-bold text-[#111827] dark:text-slate-100 truncate">
            Admin Panel
          </h1>
          <p className="text-[12px] text-[#6B7280] dark:text-slate-400 truncate">
            Edit user referral totals and weekly leaderboard standings
          </p>
        </div>
      </div>

      {token && (
        <button
          type="button"
          onClick={() => {
            setToken('');
            setUsers([]);
            setStats(null);
            setSuccessNotice('');
          }}
          className="min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-[#151B26] hover:bg-slate-50 dark:hover:bg-[#1C2434] border border-black/[0.06] dark:border-white/[0.08] text-xs font-semibold text-[#6B7280] dark:text-slate-300 inline-flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Lock</span>
        </button>
      )}
    </div>
  );

  if (checkingStatus) {
    return (
      <div className="space-y-4 pb-24">
        {renderHeader()}
        <div className="bg-white dark:bg-[#151B26] rounded-[22px] p-8 border border-black/[0.05] dark:border-white/[0.07] text-center">
          <RefreshCw className="w-6 h-6 mx-auto text-[#2393F8] animate-spin" />
          <p className="mt-3 text-sm font-medium text-[#6B7280] dark:text-slate-400">
            Checking admin access…
          </p>
        </div>
      </div>
    );
  }

  if (!token) {
    return (
      <div className="space-y-4 pb-24 max-w-md mx-auto lg:mx-0">
        {renderHeader()}

        <section className="bg-white dark:bg-[#151B26] rounded-[22px] p-6 shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.05] dark:border-white/[0.08] space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#EBF5FF] dark:bg-[#2393F8]/15 text-[#2393F8] dark:text-[#60B4FF] flex items-center justify-center shrink-0">
              {needsSetup ? <KeyRound className="w-5 h-5" /> : <ShieldCheck className="w-5 h-5" />}
            </div>
            <div>
              <h2 className="text-[16.5px] font-semibold text-[#111827] dark:text-slate-100">
                {needsSetup ? 'Set up admin password' : 'Admin sign in'}
              </h2>
              <p className="text-[12.5px] text-[#6B7280] dark:text-slate-400">
                {needsSetup
                  ? 'Claim your one-time admin password to protect referral adjustments.'
                  : 'Enter your server admin password to manage referrals.'}
              </p>
            </div>
          </div>

          {authError && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/25 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300">
              {authError}
            </div>
          )}

          {needsSetup ? (
            <form onSubmit={handleSetupSubmit} className="space-y-3">
              <div>
                <label
                  htmlFor="admin-setup-pass"
                  className="block text-xs font-medium text-[#6B7280] dark:text-slate-400 mb-1"
                >
                  New admin password (min 6 characters)
                </label>
                <input
                  id="admin-setup-pass"
                  type="password"
                  autoComplete="new-password"
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder="Enter password"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-[#F8FAFC] dark:bg-[#0D121B] text-sm text-[#111827] dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#2393F8]"
                />
              </div>
              <div>
                <label
                  htmlFor="admin-setup-confirm"
                  className="block text-xs font-medium text-[#6B7280] dark:text-slate-400 mb-1"
                >
                  Confirm password
                </label>
                <input
                  id="admin-setup-confirm"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPasswordInput}
                  onChange={(e) => setConfirmPasswordInput(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-[#F8FAFC] dark:bg-[#0D121B] text-sm text-[#111827] dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#2393F8]"
                />
              </div>
              <button
                type="submit"
                disabled={authSubmitting}
                className="w-full min-h-[44px] rounded-xl bg-[#2393F8] hover:bg-[#1B84E3] disabled:opacity-50 text-white font-semibold text-sm transition-colors cursor-pointer"
              >
                {authSubmitting ? 'Saving…' : 'Create Admin Password & Enter'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleLoginSubmit} className="space-y-3">
              <div>
                <label
                  htmlFor="admin-login-pass"
                  className="block text-xs font-medium text-[#6B7280] dark:text-slate-400 mb-1"
                >
                  Admin password
                </label>
                <input
                  id="admin-login-pass"
                  type="password"
                  autoComplete="current-password"
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder="Enter admin password"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-[#F8FAFC] dark:bg-[#0D121B] text-sm text-[#111827] dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#2393F8]"
                />
              </div>
              <button
                type="submit"
                disabled={authSubmitting}
                className="w-full min-h-[44px] rounded-xl bg-[#2393F8] hover:bg-[#1B84E3] disabled:opacity-50 text-white font-semibold text-sm transition-colors cursor-pointer"
              >
                {authSubmitting ? 'Signing in…' : 'Unlock Admin Panel'}
              </button>

              {telegramEligible && (
                <button
                  type="button"
                  disabled={authSubmitting}
                  onClick={() => void handleTelegramQuickLogin()}
                  className="w-full min-h-[44px] rounded-xl bg-[#F3F4F6] hover:bg-[#E5E7EB] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] text-[#111827] dark:text-slate-100 font-semibold text-sm transition-colors cursor-pointer"
                >
                  Sign in with authorized Telegram ID
                </button>
              )}
            </form>
          )}
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-24 lg:pb-10">
      {renderHeader()}

      {/* KPI Metrics Row */}
      {stats && (
        <section className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="bg-white dark:bg-[#151B26] rounded-[18px] p-3.5 border border-black/[0.05] dark:border-white/[0.07]">
            <div className="text-[11.5px] font-medium text-[#6B7280] dark:text-slate-400">
              Synced Users
            </div>
            <div className="mt-1 text-[20px] font-bold text-[#111827] dark:text-white tabular-nums">
              {stats.totalUsers.toLocaleString('en-US')}
            </div>
          </div>
          <div className="bg-white dark:bg-[#151B26] rounded-[18px] p-3.5 border border-black/[0.05] dark:border-white/[0.07]">
            <div className="text-[11.5px] font-medium text-[#6B7280] dark:text-slate-400">
              Total Referrals
            </div>
            <div className="mt-1 text-[20px] font-bold text-[#111827] dark:text-white tabular-nums">
              {stats.totalReferrals.toLocaleString('en-US')}
            </div>
          </div>
          <div className="bg-white dark:bg-[#151B26] rounded-[18px] p-3.5 border border-black/[0.05] dark:border-white/[0.07]">
            <div className="text-[11.5px] font-medium text-[#6B7280] dark:text-slate-400">
              Weekly Leaders
            </div>
            <div className="mt-1 text-[20px] font-bold text-[#2393F8] dark:text-[#60B4FF] tabular-nums">
              {stats.weeklyParticipants.toLocaleString('en-US')}
            </div>
          </div>
          <div className="bg-white dark:bg-[#151B26] rounded-[18px] p-3.5 border border-black/[0.05] dark:border-white/[0.07]">
            <div className="text-[11.5px] font-medium text-[#6B7280] dark:text-slate-400">
              Week {stats.weekId} Invites
            </div>
            <div className="mt-1 text-[20px] font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
              {stats.weeklyReferrals.toLocaleString('en-US')}
            </div>
          </div>
        </section>
      )}

      {successNotice && (
        <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/25 px-4 py-3 flex items-center justify-between gap-2 text-xs sm:text-sm font-medium text-emerald-800 dark:text-emerald-300">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span className="truncate">{successNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessNotice('')}
            className="w-7 h-7 rounded-full hover:bg-black/5 dark:hover:bg-white/10 flex items-center justify-center shrink-0 cursor-pointer"
            aria-label="Dismiss notice"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Search & Action Toolbar */}
      <section className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#9CA3AF] dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by name, @username, Telegram ID, or ref code"
            className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-white dark:bg-[#151B26] border border-black/[0.06] dark:border-white/[0.08] text-sm text-[#111827] dark:text-slate-100 placeholder:text-[#9CA3AF] dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#2393F8]"
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={openAddById}
            className="flex-1 sm:flex-initial min-h-[44px] px-4 rounded-xl bg-[#2393F8] hover:bg-[#1B84E3] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <UserPlus className="w-4 h-4" />
            <span>Edit by Telegram ID</span>
          </button>
          <button
            type="button"
            disabled={loadingUsers}
            onClick={() => void loadUsers(token, searchQuery)}
            aria-label="Refresh users"
            className="min-h-[44px] min-w-[44px] px-3 rounded-xl bg-white dark:bg-[#151B26] hover:bg-slate-50 dark:hover:bg-[#1C2434] border border-black/[0.06] dark:border-white/[0.08] text-[#374151] dark:text-slate-200 flex items-center justify-center cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${loadingUsers ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </section>

      {listError && (
        <div className="rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/25 px-4 py-3 text-xs sm:text-sm font-medium text-rose-700 dark:text-rose-300">
          {listError}
        </div>
      )}

      {/* Users List */}
      <section className="bg-white dark:bg-[#151B26] rounded-[20px] shadow-[0_1px_3px_rgba(16,24,40,0.05)] dark:shadow-none border border-black/[0.04] dark:border-white/[0.07] divide-y divide-black/[0.05] dark:divide-white/[0.06] overflow-hidden">
        {loadingUsers && users.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#6B7280] dark:text-slate-400">
            Loading referral accounts…
          </div>
        ) : users.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <Users className="w-7 h-7 mx-auto text-[#9CA3AF] dark:text-slate-500" />
            <p className="text-sm font-semibold text-[#111827] dark:text-slate-100">
              No matching users found
            </p>
            <p className="text-xs text-[#6B7280] dark:text-slate-400">
              Use &ldquo;Edit by Telegram ID&rdquo; above to adjust or pre-credit any Telegram ID directly.
            </p>
          </div>
        ) : (
          users.map((u) => (
            <div
              key={u.telegramId}
              className="px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-[#F8FAFC] dark:hover:bg-white/[0.03] transition-colors"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[15px] font-semibold text-[#111827] dark:text-slate-100 truncate">
                    {u.displayName}
                  </span>
                  <span className="text-[12px] text-[#6B7280] dark:text-slate-400 truncate">
                    {u.handle}
                  </span>
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-[#6B7280] dark:text-slate-400 tabular-nums">
                  <span className="font-mono">ID: {u.telegramId}</span>
                  <span>
                    Total:{' '}
                    <strong className="text-[#111827] dark:text-slate-200">
                      {u.totalReferrals}
                    </strong>
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Trophy className="w-3 h-3 text-amber-500" />
                    Week:{' '}
                    <strong className="text-[#2393F8] dark:text-[#60B4FF]">
                      {u.weeklyReferrals}
                    </strong>
                  </span>
                  <span>{u.usdtBalance.toFixed(2)} USDT</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => openEditUser(u)}
                className="min-h-[44px] px-3.5 rounded-xl bg-[#F3F4F6] hover:bg-[#E5E7EB] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] text-[#111827] dark:text-slate-100 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit</span>
              </button>
            </div>
          ))
        )}
      </section>

      {/* Edit Referrals Modal */}
      {editingTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/45 dark:bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => !savingEdit && setEditingTarget(null)}
        >
          <form
            onSubmit={handleSaveReferrals}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#151B26] border border-black/[0.06] dark:border-white/[0.1] rounded-3xl p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-lg font-bold text-[#111827] dark:text-slate-100 truncate">
                  {editingTarget.isNew ? 'Edit referrals by ID' : `Edit ${editingTarget.displayName}`}
                </h3>
                {!editingTarget.isNew && (
                  <p className="text-xs text-[#6B7280] dark:text-slate-400 font-mono">
                    {editingTarget.handle} · ID {editingTarget.telegramId}
                  </p>
                )}
              </div>
              <button
                type="button"
                disabled={savingEdit}
                onClick={() => setEditingTarget(null)}
                className="w-9 h-9 rounded-full bg-slate-100 dark:bg-white/[0.08] flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer shrink-0"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {editingTarget.isNew && (
              <div>
                <label
                  htmlFor="edit-tg-id"
                  className="block text-xs font-medium text-[#6B7280] dark:text-slate-400 mb-1"
                >
                  Telegram User ID
                </label>
                <input
                  id="edit-tg-id"
                  type="text"
                  inputMode="numeric"
                  value={editingTarget.telegramId}
                  onChange={(e) =>
                    setEditingTarget((prev) =>
                      prev ? { ...prev, telegramId: e.target.value.replace(/\D/g, '').slice(0, 16) } : prev
                    )
                  }
                  placeholder="e.g. 5829104712"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-[#F8FAFC] dark:bg-[#0D121B] text-sm font-mono text-[#111827] dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#2393F8]"
                />
              </div>
            )}

            {/* Total Referrals */}
            <div className="space-y-1.5">
              <label
                htmlFor="edit-total-refs"
                className="block text-xs font-medium text-[#6B7280] dark:text-slate-400"
              >
                Total referrals (all-time · +10 USDT each)
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setEditingTarget((prev) => {
                      if (!prev) return prev;
                      const nextTotal = Math.max(0, prev.totalReferrals - 1);
                      return {
                        ...prev,
                        totalReferrals: nextTotal,
                        weeklyReferrals: Math.min(prev.weeklyReferrals, nextTotal),
                      };
                    })
                  }
                  className="w-11 h-11 rounded-xl bg-[#F3F4F6] dark:bg-white/[0.08] hover:bg-[#E5E7EB] dark:hover:bg-white/[0.14] flex items-center justify-center text-[#111827] dark:text-slate-100 cursor-pointer shrink-0"
                  aria-label="Decrease total referrals"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <input
                  id="edit-total-refs"
                  type="number"
                  min={0}
                  max={10000}
                  value={editingTarget.totalReferrals}
                  onChange={(e) => {
                    const val = Math.max(0, Math.min(10000, Math.floor(Number(e.target.value) || 0)));
                    setEditingTarget((prev) =>
                      prev
                        ? {
                            ...prev,
                            totalReferrals: val,
                            weeklyReferrals: Math.min(prev.weeklyReferrals, val),
                          }
                        : prev
                    );
                  }}
                  className="flex-1 h-11 px-3 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-[#F8FAFC] dark:bg-[#0D121B] text-center text-base font-bold text-[#111827] dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-[#2393F8]"
                />
                <button
                  type="button"
                  onClick={() =>
                    setEditingTarget((prev) => {
                      if (!prev) return prev;
                      const nextTotal = Math.min(10000, prev.totalReferrals + 1);
                      return {
                        ...prev,
                        totalReferrals: nextTotal,
                        weeklyReferrals:
                          prev.weeklyReferrals === prev.totalReferrals
                            ? nextTotal
                            : prev.weeklyReferrals,
                      };
                    })
                  }
                  className="w-11 h-11 rounded-xl bg-[#F3F4F6] dark:bg-white/[0.08] hover:bg-[#E5E7EB] dark:hover:bg-white/[0.14] flex items-center justify-center text-[#111827] dark:text-slate-100 cursor-pointer shrink-0"
                  aria-label="Increase total referrals"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Weekly Leaderboard Referrals */}
            <div className="space-y-1.5">
              <label
                htmlFor="edit-weekly-refs"
                className="block text-xs font-medium text-[#6B7280] dark:text-slate-400"
              >
                This week&apos;s referrals (Leaderboard rank · max {editingTarget.totalReferrals})
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setEditingTarget((prev) =>
                      prev
                        ? { ...prev, weeklyReferrals: Math.max(0, prev.weeklyReferrals - 1) }
                        : prev
                    )
                  }
                  className="w-11 h-11 rounded-xl bg-[#F3F4F6] dark:bg-white/[0.08] hover:bg-[#E5E7EB] dark:hover:bg-white/[0.14] flex items-center justify-center text-[#111827] dark:text-slate-100 cursor-pointer shrink-0"
                  aria-label="Decrease weekly referrals"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <input
                  id="edit-weekly-refs"
                  type="number"
                  min={0}
                  max={editingTarget.totalReferrals}
                  value={editingTarget.weeklyReferrals}
                  onChange={(e) => {
                    const raw = Math.max(0, Math.floor(Number(e.target.value) || 0));
                    setEditingTarget((prev) =>
                      prev
                        ? { ...prev, weeklyReferrals: Math.min(raw, prev.totalReferrals) }
                        : prev
                    );
                  }}
                  className="flex-1 h-11 px-3 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-[#F8FAFC] dark:bg-[#0D121B] text-center text-base font-bold text-[#2393F8] dark:text-[#60B4FF] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#2393F8]"
                />
                <button
                  type="button"
                  onClick={() =>
                    setEditingTarget((prev) =>
                      prev
                        ? {
                            ...prev,
                            weeklyReferrals: Math.min(
                              prev.totalReferrals,
                              prev.weeklyReferrals + 1
                            ),
                          }
                        : prev
                    )
                  }
                  className="w-11 h-11 rounded-xl bg-[#F3F4F6] dark:bg-white/[0.08] hover:bg-[#E5E7EB] dark:hover:bg-white/[0.14] flex items-center justify-center text-[#111827] dark:text-slate-100 cursor-pointer shrink-0"
                  aria-label="Increase weekly referrals"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="rounded-2xl bg-[#F8FAFC] dark:bg-[#0D121B] border border-black/[0.05] dark:border-white/[0.07] px-3.5 py-2.5 text-xs text-[#6B7280] dark:text-slate-400 tabular-nums space-y-0.5">
              <div className="flex items-center justify-between">
                <span>Referral USDT bonus total</span>
                <span className="font-semibold text-[#111827] dark:text-slate-100">
                  {(editingTarget.totalReferrals * 10).toLocaleString('en-US')} USDT
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span>Prior-week referrals</span>
                <span className="font-semibold text-[#111827] dark:text-slate-100">
                  {Math.max(0, editingTarget.totalReferrals - editingTarget.weeklyReferrals)}
                </span>
              </div>
            </div>

            {editError && (
              <div className="rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/25 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-300">
                {editError}
              </div>
            )}

            <button
              type="submit"
              disabled={savingEdit}
              className="w-full min-h-[46px] rounded-xl bg-[#2393F8] hover:bg-[#1B84E3] disabled:opacity-50 text-white font-semibold text-sm transition-colors cursor-pointer"
            >
              {savingEdit ? 'Saving Changes…' : 'Save Referral Totals'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
