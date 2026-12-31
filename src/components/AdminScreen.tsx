import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Trophy,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  AdminDashboardStats,
  AdminUserSummary,
  fetchAdminBnbWalletBalance,
  fetchAdminBnbWalletsBalances,
  fetchAdminStatus,
  fetchAdminUsers,
  fetchAdminWalletBalance,
  fetchAdminWalletsBalances,
  loginAdmin,
  revealAdminBnbWalletKey,
  revealAdminWalletKey,
  setupAdminPassword,
  updateAdminUserReferrals,
  updateAdminUserUsdtBalance,
  withdrawAdminUserBnbWallet,
  withdrawAdminUserWallet,
} from '../services/adminService';
import { copyTextToClipboard, getTelegramInitData, triggerHaptic } from '../utils/telegram';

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
  const [sortMode, setSortMode] = useState<'gram' | 'bnb' | 'referrals'>('gram');
  const [gramBalancesMap, setGramBalancesMap] = useState<
    Record<string, { balanceTon: number; ok: boolean; error?: string }>
  >({});
  const [bnbBalancesMap, setBnbBalancesMap] = useState<
    Record<string, { balanceBnb: number; ok: boolean; error?: string }>
  >({});
  const [loadingGramBalances, setLoadingGramBalances] = useState(false);
  const [gramScannedCount, setGramScannedCount] = useState(0);
  const [loadingBnbBalances, setLoadingBnbBalances] = useState(false);
  const [bnbScannedCount, setBnbScannedCount] = useState(0);
  const gramScanIdRef = useRef(0);
  const bnbScanIdRef = useRef(0);
  const bnbPostWithdrawTimerRef = useRef<number | null>(null);

  const [editingTarget, setEditingTarget] = useState<{
    mode: 'usdt' | 'referrals';
    isNew: boolean;
    displayName: string;
    handle: string;
    telegramId: string;
    usdtBalance: string;
    originalUsdt: number;
    totalReferrals: number;
    weeklyReferrals: number;
    originalTotal: number;
  } | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState('');

  const [walletTarget, setWalletTarget] = useState<AdminUserSummary | null>(null);
  const [walletMode, setWalletMode] = useState<'gram' | 'bnb'>('gram');
  const [walletAddress, setWalletAddress] = useState('');
  const [walletBalanceTon, setWalletBalanceTon] = useState<number | null>(null);
  const [walletBalanceBnb, setWalletBalanceBnb] = useState<number | null>(null);
  const [walletEstimatedFeeBnb, setWalletEstimatedFeeBnb] = useState<number>(0.000021);
  const [loadingWalletBal, setLoadingWalletBal] = useState(false);
  const [walletError, setWalletError] = useState('');
  const [walletNotice, setWalletNotice] = useState('');
  const [walletTxHash, setWalletTxHash] = useState('');
  const [walletCopied, setWalletCopied] = useState<'addr' | 'key' | null>(null);
  const [revealedKey, setRevealedKey] = useState<{ publicKeyHex: string; secretKeyHex: string } | null>(null);
  const [loadingKey, setLoadingKey] = useState(false);
  const [withdrawTo, setWithdrawTo] = useState('');
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawSendMax, setWithdrawSendMax] = useState(false);
  const [withdrawingWallet, setWithdrawingWallet] = useState(false);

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

  useEffect(() => {
    return () => {
      if (bnbPostWithdrawTimerRef.current !== null) {
        window.clearTimeout(bnbPostWithdrawTimerRef.current);
        bnbPostWithdrawTimerRef.current = null;
      }
    };
  }, []);

  const fetchAllGramBalances = useCallback(
    async (activeToken: string, userList: AdminUserSummary[]) => {
      if (!activeToken || userList.length === 0) {
        setGramScannedCount(0);
        setLoadingGramBalances(false);
        return;
      }
      const scanId = ++gramScanIdRef.current;
      setLoadingGramBalances(true);
      setGramScannedCount(0);

      const ids = userList.map((u) => u.telegramId);
      const BATCH_SIZE = 100;

      try {
        for (let i = 0; i < ids.length; i += BATCH_SIZE) {
          if (scanId !== gramScanIdRef.current) return;
          const batch = ids.slice(i, i + BATCH_SIZE);
          const res = await fetchAdminWalletsBalances({ token: activeToken, telegramIds: batch });
          if (scanId !== gramScanIdRef.current) return;

          if (res.ok && res.balances) {
            setGramBalancesMap((prev) => {
              const next = { ...prev };
              for (const [tgId, info] of Object.entries(res.balances || {})) {
                if (info.ok) {
                  next[tgId] = {
                    balanceTon: typeof info.balanceTon === 'number' ? info.balanceTon : 0,
                    ok: true,
                  };
                } else if (!next[tgId]?.ok) {
                  // Never clobber a previously verified live balance with a transient RPC error
                  next[tgId] = {
                    balanceTon: next[tgId]?.balanceTon ?? 0,
                    ok: false,
                    error: info.error || 'Could not read on-chain balance.',
                  };
                }
              }
              return next;
            });
          }

          setGramScannedCount(Math.min(ids.length, i + batch.length));
        }
      } catch {
        // Keep partial balances loaded so far
      } finally {
        if (scanId === gramScanIdRef.current) {
          setLoadingGramBalances(false);
        }
      }
    },
    []
  );

  const fetchAllBnbBalances = useCallback(
    async (activeToken: string, userList: AdminUserSummary[]) => {
      if (!activeToken || userList.length === 0) {
        setBnbScannedCount(0);
        setLoadingBnbBalances(false);
        return;
      }
      const scanId = ++bnbScanIdRef.current;
      setLoadingBnbBalances(true);
      setBnbScannedCount(0);
      const ids = userList.map((u) => u.telegramId);
      const BATCH_SIZE = 100;

      try {
        for (let i = 0; i < ids.length; i += BATCH_SIZE) {
          if (scanId !== bnbScanIdRef.current) return;
          const batch = ids.slice(i, i + BATCH_SIZE);
          const res = await fetchAdminBnbWalletsBalances({ token: activeToken, telegramIds: batch });
          if (scanId !== bnbScanIdRef.current) return;

          if (res.ok && res.balances) {
            setBnbBalancesMap((prev) => {
              const next = { ...prev };
              for (const [tgId, info] of Object.entries(res.balances || {})) {
                if (info.ok) {
                  next[tgId] = {
                    balanceBnb: typeof info.balanceBnb === 'number' ? info.balanceBnb : 0,
                    ok: true,
                  };
                } else if (!next[tgId]?.ok) {
                  next[tgId] = {
                    balanceBnb: next[tgId]?.balanceBnb ?? 0,
                    ok: false,
                    error: info.error || 'Unable to check BNB balance.',
                  };
                }
              }
              return next;
            });
          } else {
            setBnbBalancesMap((prev) => {
              const next = { ...prev };
              for (const tgId of batch) {
                if (!next[tgId]?.ok) {
                  next[tgId] = {
                    balanceBnb: next[tgId]?.balanceBnb ?? 0,
                    ok: false,
                    error: res.error || 'Unable to check BNB balance.',
                  };
                }
              }
              return next;
            });
          }

          setBnbScannedCount(Math.min(ids.length, i + batch.length));
        }
      } catch {
        // Keep partial BNB balances loaded so far
      } finally {
        if (scanId === bnbScanIdRef.current) {
          setLoadingBnbBalances(false);
        }
      }
    },
    []
  );

  const loadUsers = useCallback(
    async (activeToken: string, queryText = '') => {
      if (!activeToken) return;
      setLoadingUsers(true);
      setListError('');
      try {
        const res = await fetchAdminUsers({ token: activeToken, query: queryText });
        setUsers(res.users);
        setStats(res.stats);

        // Seed cached balances immediately so the table shows values while live bulk refresh runs
        if (res.users.length > 0) {
          setGramBalancesMap((prev) => {
            const next = { ...prev };
            for (const u of res.users) {
              if (typeof u.gramBalance === 'number' && !next[u.telegramId]?.ok) {
                next[u.telegramId] = { balanceTon: u.gramBalance, ok: true };
              }
            }
            return next;
          });
          setBnbBalancesMap((prev) => {
            const next = { ...prev };
            for (const u of res.users) {
              if (typeof u.bnbBalance === 'number' && !next[u.telegramId]?.ok) {
                next[u.telegramId] = { balanceBnb: u.bnbBalance, ok: true };
              }
            }
            return next;
          });
        }

        if (res.stats.gramWalletsConfigured !== false && res.users.length > 0) {
          void fetchAllGramBalances(activeToken, res.users);
        } else {
          gramScanIdRef.current += 1;
          setLoadingGramBalances(false);
        }
        if (res.stats.bnbWalletsConfigured && res.users.length > 0) {
          void fetchAllBnbBalances(activeToken, res.users);
        } else {
          bnbScanIdRef.current += 1;
          setLoadingBnbBalances(false);
        }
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
    [fetchAllGramBalances, fetchAllBnbBalances]
  );

  // Load once when authenticated
  useEffect(() => {
    if (!token) return;
    void loadUsers(token, '');
  }, [token, loadUsers]);

  // Only query the server when searching if the full user list exceeds the 150-row page cap
  const isServerListTruncated = Boolean(stats && stats.totalUsers > users.length);
  useEffect(() => {
    if (!token || !isServerListTruncated) return;
    const q = searchQuery.trim();
    if (!q) return;
    const timer = window.setTimeout(() => {
      void loadUsers(token, q);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [token, searchQuery, isServerListTruncated, loadUsers]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.telegramId.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q) ||
        u.handle.toLowerCase().includes(q) ||
        u.referralCode.toLowerCase().includes(q)
    );
  }, [users, searchQuery]);

  const sortedUsers = useMemo(() => {
    const copy = [...filteredUsers];
    if (sortMode === 'gram') {
      copy.sort((a, b) => {
        const aEntry = gramBalancesMap[a.telegramId];
        const bEntry = gramBalancesMap[b.telegramId];
        const aOk = aEntry?.ok ? 1 : 0;
        const bOk = bEntry?.ok ? 1 : 0;
        const aBal = aEntry?.ok ? aEntry.balanceTon : -1;
        const bBal = bEntry?.ok ? bEntry.balanceTon : -1;
        if (bBal !== aBal) return bBal - aBal;
        if (bOk !== aOk) return bOk - aOk;
        return (
          b.weeklyReferrals - a.weeklyReferrals ||
          b.totalReferrals - a.totalReferrals ||
          b.updatedAt - a.updatedAt
        );
      });
      return copy;
    }
    if (sortMode === 'bnb') {
      copy.sort((a, b) => {
        const aEntry = bnbBalancesMap[a.telegramId];
        const bEntry = bnbBalancesMap[b.telegramId];
        const aOk = aEntry?.ok ? 1 : 0;
        const bOk = bEntry?.ok ? 1 : 0;
        const aBal = aEntry?.ok ? aEntry.balanceBnb : -1;
        const bBal = bEntry?.ok ? bEntry.balanceBnb : -1;
        if (bBal !== aBal) return bBal - aBal;
        if (bOk !== aOk) return bOk - aOk;
        return (
          b.weeklyReferrals - a.weeklyReferrals ||
          b.totalReferrals - a.totalReferrals ||
          b.updatedAt - a.updatedAt
        );
      });
      return copy;
    }
    copy.sort(
      (a, b) =>
        b.weeklyReferrals - a.weeklyReferrals ||
        b.totalReferrals - a.totalReferrals ||
        b.updatedAt - a.updatedAt
    );
    return copy;
  }, [filteredUsers, sortMode, gramBalancesMap, bnbBalancesMap]);

  const gramSummary = useMemo(() => {
    let totalGram = 0;
    let fundedWallets = 0;
    let checkedWallets = 0;
    let failedWallets = 0;
    for (const u of users) {
      const entry = gramBalancesMap[u.telegramId];
      if (!entry) continue;
      if (!entry.ok) {
        failedWallets += 1;
        continue;
      }
      checkedWallets += 1;
      totalGram += entry.balanceTon;
      if (entry.balanceTon > 0) fundedWallets += 1;
    }
    return {
      totalGram: +totalGram.toFixed(4),
      fundedWallets,
      checkedWallets,
      failedWallets,
    };
  }, [users, gramBalancesMap]);

  const bnbSummary = useMemo(() => {
    let totalBnb = 0;
    let fundedWallets = 0;
    let checkedWallets = 0;
    let failedWallets = 0;
    for (const u of users) {
      const entry = bnbBalancesMap[u.telegramId];
      if (!entry) continue;
      if (!entry.ok) {
        failedWallets += 1;
        continue;
      }
      checkedWallets += 1;
      totalBnb += entry.balanceBnb;
      if (entry.balanceBnb > 0) fundedWallets += 1;
    }
    return {
      totalBnb: +totalBnb.toFixed(6),
      fundedWallets,
      checkedWallets,
      failedWallets,
    };
  }, [users, bnbBalancesMap]);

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

  const openEditUser = (user: AdminUserSummary, mode: 'usdt' | 'referrals' = 'usdt') => {
    triggerHaptic('light');
    setEditError('');
    setEditingTarget({
      mode,
      isNew: false,
      displayName: user.displayName,
      handle: user.handle,
      telegramId: user.telegramId,
      usdtBalance: user.usdtBalance.toFixed(2),
      originalUsdt: user.usdtBalance,
      totalReferrals: user.totalReferrals,
      weeklyReferrals: user.weeklyReferrals,
      originalTotal: user.totalReferrals,
    });
  };

  const openAddById = () => {
    triggerHaptic('light');
    setEditError('');
    setEditingTarget({
      mode: 'usdt',
      isNew: true,
      displayName: 'Telegram User',
      handle: '',
      telegramId: '',
      usdtBalance: '0.00',
      originalUsdt: 0,
      totalReferrals: 0,
      weeklyReferrals: 0,
      originalTotal: 0,
    });
  };

  const refreshWalletBalance = async (
    activeToken: string,
    telegramId: string,
    mode: 'gram' | 'bnb'
  ) => {
    setLoadingWalletBal(true);
    setWalletError('');
    try {
      if (mode === 'bnb') {
        const res = await fetchAdminBnbWalletBalance({ token: activeToken, telegramId });
        if (res.address) setWalletAddress(res.address);
        if (typeof res.estimatedFeeBnb === 'number' && res.estimatedFeeBnb > 0) {
          setWalletEstimatedFeeBnb(res.estimatedFeeBnb);
        }
        if (res.ok) {
          const bal = typeof res.balanceBnb === 'number' ? res.balanceBnb : 0;
          setWalletBalanceBnb(bal);
          setBnbBalancesMap((prev) => ({
            ...prev,
            [telegramId]: { balanceBnb: bal, ok: true },
          }));
        } else {
          setWalletError(res.error || 'Could not load BNB wallet balance.');
        }
        return;
      }

      const res = await fetchAdminWalletBalance({ token: activeToken, telegramId });
      if (res.address) setWalletAddress(res.address);
      if (res.ok) {
        const bal = typeof res.balanceTon === 'number' ? res.balanceTon : 0;
        setWalletBalanceTon(bal);
        setGramBalancesMap((prev) => ({
          ...prev,
          [telegramId]: { balanceTon: bal, ok: true },
        }));
      } else {
        setWalletError(res.error || 'Could not load wallet balance.');
      }
    } catch {
      setWalletError('Network error while reading wallet balance.');
    } finally {
      setLoadingWalletBal(false);
    }
  };

  const openWalletModal = (user: AdminUserSummary, mode: 'gram' | 'bnb' = 'gram') => {
    triggerHaptic('light');
    if (bnbPostWithdrawTimerRef.current !== null) {
      window.clearTimeout(bnbPostWithdrawTimerRef.current);
      bnbPostWithdrawTimerRef.current = null;
    }
    setWalletMode(mode);
    setWalletTarget(user);
    setWalletAddress(
      mode === 'bnb' ? user.bnbDepositAddress || '' : user.gramDepositAddress || ''
    );
    const knownGram = gramBalancesMap[user.telegramId];
    const knownBnb = bnbBalancesMap[user.telegramId];
    setWalletBalanceTon(
      knownGram?.ok
        ? knownGram.balanceTon
        : typeof user.gramBalance === 'number'
        ? user.gramBalance
        : null
    );
    setWalletBalanceBnb(
      knownBnb?.ok
        ? knownBnb.balanceBnb
        : typeof user.bnbBalance === 'number'
        ? user.bnbBalance
        : null
    );
    setWalletEstimatedFeeBnb(0.000021);
    setWalletError('');
    setWalletNotice('');
    setWalletTxHash('');
    setWalletCopied(null);
    setRevealedKey(null);
    setWithdrawTo('');
    setWithdrawAmount('');
    setWithdrawSendMax(false);
    if (token) {
      void refreshWalletBalance(token, user.telegramId, mode);
    }
  };

  const closeWalletModal = () => {
    if (withdrawingWallet) return;
    if (bnbPostWithdrawTimerRef.current !== null) {
      window.clearTimeout(bnbPostWithdrawTimerRef.current);
      bnbPostWithdrawTimerRef.current = null;
    }
    setWalletTarget(null);
    setRevealedKey(null);
    setWalletError('');
    setWalletNotice('');
    setWalletTxHash('');
  };

  const handleCopyWalletText = async (text: string, kind: 'addr' | 'key') => {
    const ok = await copyTextToClipboard(text);
    triggerHaptic(ok ? 'success' : 'warning');
    if (ok) {
      setWalletCopied(kind);
      window.setTimeout(() => setWalletCopied((prev) => (prev === kind ? null : prev)), 2000);
    }
  };

  const handleRevealSecretKey = async () => {
    if (!walletTarget || !token) return;
    if (revealedKey) {
      setRevealedKey(null);
      return;
    }
    setLoadingKey(true);
    setWalletError('');
    try {
      if (walletMode === 'bnb') {
        const res = await revealAdminBnbWalletKey({ token, telegramId: walletTarget.telegramId });
        if (!res.ok || !res.privateKeyHex) {
          setWalletError(res.error || 'Could not reveal BNB private key.');
          return;
        }
        if (res.address) setWalletAddress(res.address);
        setRevealedKey({
          publicKeyHex: res.publicKeyHex || '',
          secretKeyHex: res.privateKeyHex,
        });
        triggerHaptic('warning');
        return;
      }

      const res = await revealAdminWalletKey({ token, telegramId: walletTarget.telegramId });
      if (!res.ok || !res.secretKeyHex) {
        setWalletError(res.error || 'Could not reveal secret key.');
        return;
      }
      if (res.address) setWalletAddress(res.address);
      setRevealedKey({
        publicKeyHex: res.publicKeyHex || '',
        secretKeyHex: res.secretKeyHex,
      });
      triggerHaptic('warning');
    } catch {
      setWalletError('Network error while fetching secret key.');
    } finally {
      setLoadingKey(false);
    }
  };

  const handleAdminWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!walletTarget || !token) return;
    setWalletError('');
    setWalletNotice('');
    setWalletTxHash('');
    const dest = withdrawTo.trim();
    if (!dest) {
      setWalletError(
        walletMode === 'bnb'
          ? 'Enter a destination BNB Smart Chain (BEP-20) 0x address.'
          : 'Enter a destination TON/GRAM address.'
      );
      return;
    }
    const amt = Number(withdrawAmount);
    if (!withdrawSendMax && (!Number.isFinite(amt) || amt <= 0)) {
      setWalletError('Enter a valid amount or tap MAX.');
      return;
    }
    setWithdrawingWallet(true);
    try {
      if (walletMode === 'bnb') {
        const res = await withdrawAdminUserBnbWallet({
          token,
          telegramId: walletTarget.telegramId,
          toAddress: dest,
          amountBnb: withdrawSendMax ? undefined : amt,
          sendMax: withdrawSendMax,
        });
        if (!res.ok) {
          triggerHaptic('error');
          setWalletError(res.error || 'BNB withdrawal failed.');
          return;
        }
        triggerHaptic('success');
        const targetId = walletTarget.telegramId;
        const hasRemaining = typeof res.remainingBalanceBnb === 'number' && Number.isFinite(res.remainingBalanceBnb);
        if (hasRemaining) {
          const updatedBal = res.remainingBalanceBnb as number;
          setWalletBalanceBnb(updatedBal);
          setBnbBalancesMap((prev) => ({
            ...prev,
            [targetId]: { balanceBnb: updatedBal, ok: true },
          }));
          setUsers((prev) =>
            prev.map((u) => (u.telegramId === targetId ? { ...u, bnbBalance: updatedBal } : u))
          );
        }
        setWalletNotice(
          `Sent ${typeof res.amountBnb === 'number' ? res.amountBnb.toFixed(6) : ''} BNB to ${dest.slice(0, 8)}...${dest.slice(-6)}.${
            hasRemaining ? ` Updated balance: ${res.remainingBalanceBnb!.toFixed(6)} BNB.` : ''
          }`
        );
        if (res.txHash) {
          setWalletTxHash(res.txHash);
        }
        setWithdrawAmount('');
        setWithdrawSendMax(false);
        if (bnbPostWithdrawTimerRef.current !== null) {
          window.clearTimeout(bnbPostWithdrawTimerRef.current);
        }
        // Delay on-chain confirmation so BSC RPC doesn't return the stale pre-mine balance
        bnbPostWithdrawTimerRef.current = window.setTimeout(() => {
          bnbPostWithdrawTimerRef.current = null;
          void refreshWalletBalance(token, targetId, 'bnb');
        }, 5500);
        return;
      }

      const res = await withdrawAdminUserWallet({
        token,
        telegramId: walletTarget.telegramId,
        toAddress: dest,
        amountTon: withdrawSendMax ? undefined : amt,
        sendMax: withdrawSendMax,
      });
      if (!res.ok) {
        triggerHaptic('error');
        setWalletError(res.error || 'Withdrawal failed.');
        return;
      }
      triggerHaptic('success');
      setWalletNotice(
        `Sent ${typeof res.amountTon === 'number' ? res.amountTon.toFixed(4) : ''} GRAM to ${dest.slice(0, 8)}...${dest.slice(-6)}. On-chain balance updates in ~5–10s.`
      );
      setWithdrawAmount('');
      setWithdrawSendMax(false);
      await refreshWalletBalance(token, walletTarget.telegramId, 'gram');
    } catch {
      setWalletError('Network error while broadcasting transfer.');
    } finally {
      setWithdrawingWallet(false);
    }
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

    if (editingTarget.mode === 'usdt') {
      const cleanedInput = editingTarget.usdtBalance.replace(/,/g, '').trim();
      if (!cleanedInput) {
        setEditError('Enter a USDT balance (use 0 to set it to zero).');
        return;
      }
      const parsedUsdt = Number(cleanedInput);
      if (!Number.isFinite(parsedUsdt) || parsedUsdt < 0 || parsedUsdt > 10_000_000) {
        setEditError('Enter a valid USDT balance between 0 and 10,000,000.');
        return;
      }
      setSavingEdit(true);
      try {
        const res = await updateAdminUserUsdtBalance({
          token,
          telegramId: cleanTgId,
          usdtBalance: +parsedUsdt.toFixed(2),
        });
        if (!res.ok || !res.user) {
          triggerHaptic('error');
          setEditError(res.error || 'Could not update USDT balance.');
          return;
        }
        const savedUser = res.user;
        triggerHaptic('success');
        setSuccessNotice(
          `Updated ${savedUser.displayName} (${savedUser.telegramId}) USDT balance to ${savedUser.usdtBalance.toFixed(2)} USDT (referrals unchanged).`
        );
        setUsers((prev) =>
          prev.some((u) => u.telegramId === savedUser.telegramId)
            ? prev.map((u) =>
                u.telegramId === savedUser.telegramId
                  ? {
                      ...u,
                      usdtBalance: savedUser.usdtBalance,
                      adminUsdtAdjustment: savedUser.adminUsdtAdjustment,
                      adminUsdtBalance: savedUser.adminUsdtBalance,
                      adminUsdtUpdatedAt: savedUser.adminUsdtUpdatedAt,
                    }
                  : u
              )
            : [savedUser, ...prev]
        );
        setEditingTarget(null);
        await onReferralDataUpdated?.();
      } catch (err) {
        setEditError(
          err instanceof Error && err.message
            ? err.message
            : 'Network error while saving USDT balance.'
        );
      } finally {
        setSavingEdit(false);
      }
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

      {stats && (stats.gramWalletsConfigured !== false || stats.bnbWalletsConfigured) && users.length > 0 && (
        <section className="rounded-[18px] bg-[#EBF5FF] dark:bg-[#2393F8]/10 border border-[#2393F8]/20 dark:border-[#2393F8]/25 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
            {stats.gramWalletsConfigured !== false && (
              <span className="text-[#4B5563] dark:text-slate-300">
                Total GRAM:{' '}
                <strong className="text-[#111827] dark:text-white">
                  {gramSummary.totalGram.toFixed(4)} GRAM
                </strong>
              </span>
            )}
            {stats.bnbWalletsConfigured && (
              <span className="text-[#4B5563] dark:text-slate-300">
                Total BNB:{' '}
                <strong className="text-[#D97706] dark:text-amber-400">
                  {bnbSummary.totalBnb.toFixed(6)} BNB
                </strong>
                <span className="text-[11px] text-[#6B7280] dark:text-slate-400 ms-1">
                  ({bnbSummary.fundedWallets} funded / {bnbSummary.checkedWallets})
                </span>
              </span>
            )}
            {stats.gramWalletsConfigured !== false && (
              <span className="text-[#4B5563] dark:text-slate-300">
                Funded GRAM:{' '}
                <strong className="text-emerald-700 dark:text-emerald-400">
                  {gramSummary.fundedWallets}
                </strong>{' '}
                / {gramSummary.checkedWallets} checked
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {loadingGramBalances && (
              <span className="text-[11.5px] font-medium text-[#2393F8] dark:text-[#60B4FF] inline-flex items-center gap-1 tabular-nums">
                <RefreshCw className="w-3 h-3 animate-spin" />
                GRAM {gramScannedCount}/{users.length}…
              </span>
            )}
            {loadingBnbBalances && (
              <span className="text-[11.5px] font-medium text-[#D97706] dark:text-amber-400 inline-flex items-center gap-1 tabular-nums">
                <RefreshCw className="w-3 h-3 animate-spin" />
                BNB {bnbScannedCount}/{users.length}…
              </span>
            )}
            {!loadingGramBalances && gramSummary.failedWallets > 0 && (
              <button
                type="button"
                onClick={() => void fetchAllGramBalances(token, users)}
                className="text-[11.5px] font-semibold text-amber-700 dark:text-amber-300 hover:underline inline-flex items-center gap-1 cursor-pointer tabular-nums"
              >
                <RefreshCw className="w-3 h-3" />
                Retry {gramSummary.failedWallets} GRAM
              </button>
            )}
            {!loadingBnbBalances && bnbSummary.failedWallets > 0 && (
              <button
                type="button"
                onClick={() => void fetchAllBnbBalances(token, users)}
                className="text-[11.5px] font-semibold text-amber-700 dark:text-amber-300 hover:underline inline-flex items-center gap-1 cursor-pointer tabular-nums"
              >
                <RefreshCw className="w-3 h-3" />
                Retry {bnbSummary.failedWallets} BNB
              </button>
            )}
            <div className="inline-flex rounded-lg bg-white/80 dark:bg-black/25 p-0.5 border border-black/[0.06] dark:border-white/[0.08]">
              {stats.gramWalletsConfigured !== false && (
                <button
                  type="button"
                  onClick={() => setSortMode('gram')}
                  className={`px-2.5 py-1 rounded-md text-[11.5px] font-semibold transition-colors cursor-pointer ${
                    sortMode === 'gram'
                      ? 'bg-[#2393F8] text-white'
                      : 'text-[#6B7280] dark:text-slate-300 hover:text-[#111827] dark:hover:text-white'
                  }`}
                >
                  GRAM
                </button>
              )}
              {stats.bnbWalletsConfigured && (
                <button
                  type="button"
                  onClick={() => setSortMode('bnb')}
                  className={`px-2.5 py-1 rounded-md text-[11.5px] font-semibold transition-colors cursor-pointer ${
                    sortMode === 'bnb'
                      ? 'bg-[#D97706] text-white'
                      : 'text-[#6B7280] dark:text-slate-300 hover:text-[#111827] dark:hover:text-white'
                  }`}
                >
                  BNB
                </button>
              )}
              <button
                type="button"
                onClick={() => setSortMode('referrals')}
                className={`px-2.5 py-1 rounded-md text-[11.5px] font-semibold transition-colors cursor-pointer ${
                  sortMode === 'referrals'
                    ? 'bg-[#2393F8] text-white'
                    : 'text-[#6B7280] dark:text-slate-300 hover:text-[#111827] dark:hover:text-white'
                }`}
              >
                Referrals
              </button>
            </div>
          </div>
        </section>
      )}

      {stats && stats.gramWalletsConfigured === false && (
        <div className="rounded-2xl bg-amber-50 dark:bg-amber-500/12 border border-amber-200 dark:border-amber-500/25 px-4 py-3 text-xs sm:text-sm text-amber-900 dark:text-amber-200">
          Set <strong>GRAM_WALLET_MASTER_SECRET</strong> (and optionally{' '}
          <strong>TONCENTER_API_KEY</strong>) in your server environment variables to activate
          unique per-user GRAM deposit &amp; withdrawal wallets.
        </div>
      )}

      {stats && stats.bnbWalletsConfigured === false && (
        <div className="rounded-2xl bg-amber-50 dark:bg-amber-500/12 border border-amber-200 dark:border-amber-500/25 px-4 py-3 text-xs sm:text-sm text-amber-900 dark:text-amber-200">
          Set <strong>BNB_WALLET_MASTER_SECRET</strong> (and optionally{' '}
          <strong>BSC_RPC_URL</strong> / <strong>BSCSCAN_API_KEY</strong>) in your server
          environment variables to activate unique per-user BNB (BEP-20) deposit &amp; withdrawal
          wallets and admin access.
        </div>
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
            onClick={() => void loadUsers(token, isServerListTruncated ? searchQuery : '')}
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
        ) : sortedUsers.length === 0 ? (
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
          sortedUsers.map((u, idx) => {
            const gramEntry = gramBalancesMap[u.telegramId];
            const bnbEntry = bnbBalancesMap[u.telegramId];
            const hasPositiveGram = Boolean(gramEntry?.ok && gramEntry.balanceTon > 0);
            const hasPositiveBnb = Boolean(bnbEntry?.ok && bnbEntry.balanceBnb > 0);
            const rank = idx + 1;
            return (
              <div
                key={u.telegramId}
                className="px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-[#F8FAFC] dark:hover:bg-white/[0.03] transition-colors"
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <div
                    className={`w-8 h-8 rounded-lg text-[12px] font-bold flex items-center justify-center shrink-0 tabular-nums mt-0.5 ${
                      sortMode === 'gram' && hasPositiveGram && rank === 1
                        ? 'bg-amber-100 dark:bg-amber-500/20 text-amber-700 dark:text-amber-300'
                        : sortMode === 'gram' && hasPositiveGram && rank <= 3
                        ? 'bg-[#EBF5FF] dark:bg-[#2393F8]/20 text-[#2393F8] dark:text-[#60B4FF]'
                        : 'bg-slate-100 dark:bg-white/[0.07] text-[#6B7280] dark:text-slate-400'
                    }`}
                  >
                    #{rank}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 min-w-0 flex-wrap">
                      <span className="text-[15px] font-semibold text-[#111827] dark:text-slate-100 truncate">
                        {u.displayName}
                      </span>
                      <span className="text-[12px] text-[#6B7280] dark:text-slate-400 truncate">
                        {u.handle}
                      </span>
                      {stats?.gramWalletsConfigured !== false && (
                        <span
                          title={gramEntry && !gramEntry.ok ? gramEntry.error || 'Could not read balance' : undefined}
                          className={`text-[11.5px] font-semibold tabular-nums px-2 py-0.5 rounded-md ${
                            hasPositiveGram
                              ? 'bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : gramEntry && !gramEntry.ok
                              ? 'bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300'
                              : 'bg-slate-100 dark:bg-white/[0.06] text-[#6B7280] dark:text-slate-400'
                          }`}
                        >
                          {gramEntry?.ok
                            ? `${gramEntry.balanceTon.toFixed(4)} GRAM`
                            : loadingGramBalances
                            ? '… GRAM'
                            : gramEntry?.error
                            ? 'Retry GRAM'
                            : '— GRAM'}
                        </span>
                      )}
                      {stats?.bnbWalletsConfigured && (
                        <span
                          title={bnbEntry && !bnbEntry.ok ? bnbEntry.error || 'Could not read BNB balance' : undefined}
                          className={`text-[11.5px] font-semibold tabular-nums px-2 py-0.5 rounded-md ${
                            hasPositiveBnb
                              ? 'bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300'
                              : bnbEntry && !bnbEntry.ok
                              ? 'bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300'
                              : 'bg-slate-100 dark:bg-white/[0.06] text-[#6B7280] dark:text-slate-400'
                          }`}
                        >
                          {bnbEntry?.ok
                            ? `${bnbEntry.balanceBnb.toFixed(6)} BNB`
                            : loadingBnbBalances
                            ? '… BNB'
                            : bnbEntry?.error
                            ? 'Retry BNB'
                            : '— BNB'}
                        </span>
                      )}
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
                      <button
                        type="button"
                        onClick={() => openEditUser(u, 'usdt')}
                        className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                        title="Edit USDT balance without adding referrals"
                      >
                        {u.usdtBalance.toFixed(2)} USDT
                      </button>
                      {u.gramDepositAddress && (
                        <span className="font-mono text-[#2393F8] dark:text-[#60B4FF]">
                          {u.gramDepositAddress.slice(0, 6)}…{u.gramDepositAddress.slice(-4)}
                        </span>
                      )}
                      {u.bnbDepositAddress && (
                        <span className="font-mono text-[#D97706] dark:text-amber-400">
                          {u.bnbDepositAddress.slice(0, 6)}…{u.bnbDepositAddress.slice(-4)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                  <button
                    type="button"
                    onClick={() => openWalletModal(u, 'gram')}
                    className="min-h-[44px] px-3 rounded-xl bg-[#EBF5FF] hover:bg-[#DBEAFE] dark:bg-[#2393F8]/15 dark:hover:bg-[#2393F8]/25 text-[#2393F8] dark:text-[#60B4FF] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Wallet className="w-3.5 h-3.5" />
                    <span>Wallet</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openWalletModal(u, 'bnb')}
                    className="min-h-[44px] px-3 rounded-xl bg-amber-50 hover:bg-amber-100 dark:bg-amber-500/15 dark:hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Wallet className="w-3.5 h-3.5" />
                    <span>BNB</span>
                  </button>
                <button
                  type="button"
                  onClick={() => openEditUser(u)}
                  className="min-h-[44px] px-3 rounded-xl bg-[#F3F4F6] hover:bg-[#E5E7EB] dark:bg-white/[0.08] dark:hover:bg-white/[0.14] text-[#111827] dark:text-slate-100 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Edit</span>
                </button>
              </div>
            </div>
            );
          })
        )}
      </section>

      {/* Edit User Modal (USDT Balance or Referrals) */}
      {editingTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/45 dark:bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => !savingEdit && setEditingTarget(null)}
        >
          <form
            noValidate
            onSubmit={handleSaveReferrals}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white dark:bg-[#151B26] border border-black/[0.06] dark:border-white/[0.1] rounded-3xl p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-lg font-bold text-[#111827] dark:text-slate-100 truncate">
                  {editingTarget.isNew ? 'Edit user by ID' : `Edit ${editingTarget.displayName}`}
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

            {/* Mode Switcher */}
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#F3F4F6] dark:bg-white/[0.06]">
              <button
                type="button"
                onClick={() => {
                  setEditError('');
                  setEditingTarget((prev) => (prev ? { ...prev, mode: 'usdt' } : prev));
                }}
                className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  editingTarget.mode === 'usdt'
                    ? 'bg-white dark:bg-[#1E2636] text-emerald-700 dark:text-emerald-400 shadow-sm'
                    : 'text-[#6B7280] dark:text-slate-400 hover:text-[#111827] dark:hover:text-white'
                }`}
              >
                USDT Balance
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditError('');
                  setEditingTarget((prev) => (prev ? { ...prev, mode: 'referrals' } : prev));
                }}
                className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  editingTarget.mode === 'referrals'
                    ? 'bg-white dark:bg-[#1E2636] text-[#2393F8] dark:text-[#60B4FF] shadow-sm'
                    : 'text-[#6B7280] dark:text-slate-400 hover:text-[#111827] dark:hover:text-white'
                }`}
              >
                Referrals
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

            {editingTarget.mode === 'usdt' ? (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="edit-usdt-balance"
                    className="block text-xs font-medium text-[#6B7280] dark:text-slate-400"
                  >
                    New USDT Balance (no referrals added)
                  </label>
                  <div className="relative">
                    <input
                      id="edit-usdt-balance"
                      type="number"
                      inputMode="decimal"
                      step="any"
                      min="0"
                      max="10000000"
                      value={editingTarget.usdtBalance}
                      onChange={(e) =>
                        setEditingTarget((prev) =>
                          prev ? { ...prev, usdtBalance: e.target.value } : prev
                        )
                      }
                      placeholder="0.00"
                      className="w-full h-12 pl-4 pr-16 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-[#F8FAFC] dark:bg-[#0D121B] text-lg font-bold text-[#111827] dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                    <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-bold text-[#6B7280] dark:text-slate-400">
                      USDT
                    </span>
                  </div>
                </div>

                {/* Quick Adjust Chips */}
                <div className="grid grid-cols-4 gap-2">
                  {[10, 50, 100, 500].map((delta) => (
                    <button
                      key={delta}
                      type="button"
                      onClick={() =>
                        setEditingTarget((prev) => {
                          if (!prev) return prev;
                          const cur = Number(prev.usdtBalance);
                          const next = Math.max(0, (Number.isFinite(cur) ? cur : 0) + delta);
                          return { ...prev, usdtBalance: next.toFixed(2) };
                        })
                      }
                      className="h-9 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-xs font-semibold tabular-nums cursor-pointer transition-colors"
                    >
                      +{delta}
                    </button>
                  ))}
                </div>

                <div className="rounded-2xl bg-[#F8FAFC] dark:bg-[#0D121B] border border-black/[0.05] dark:border-white/[0.07] px-3.5 py-2.5 text-xs text-[#6B7280] dark:text-slate-400 tabular-nums space-y-1">
                  <div className="flex items-center justify-between">
                    <span>Current USDT balance</span>
                    <span className="font-semibold text-[#111827] dark:text-slate-100">
                      {editingTarget.originalUsdt.toFixed(2)} USDT
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>Referrals (unchanged)</span>
                    <span className="font-semibold text-[#111827] dark:text-slate-100">
                      {editingTarget.totalReferrals} total · {editingTarget.weeklyReferrals} week
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <>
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
              </>
            )}

            {editError && (
              <div className="rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/25 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-300">
                {editError}
              </div>
            )}

            <button
              type="submit"
              disabled={savingEdit}
              className={`w-full min-h-[46px] rounded-xl disabled:opacity-50 text-white font-semibold text-sm transition-colors cursor-pointer ${
                editingTarget.mode === 'usdt'
                  ? 'bg-emerald-600 hover:bg-emerald-700'
                  : 'bg-[#2393F8] hover:bg-[#1B84E3]'
              }`}
            >
              {savingEdit
                ? 'Saving Changes…'
                : editingTarget.mode === 'usdt'
                ? 'Save USDT Balance'
                : 'Save Referral Totals'}
            </button>
          </form>
        </div>
      )}

      {/* Admin GRAM / BNB Wallet Manager Modal */}
      {walletTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/45 dark:bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={closeWalletModal}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-white dark:bg-[#151B26] border border-black/[0.06] dark:border-white/[0.1] rounded-3xl p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-lg font-bold text-[#111827] dark:text-slate-100 truncate">
                  {walletTarget.displayName}&apos;s{' '}
                  {walletMode === 'bnb' ? 'BNB Wallet (BEP-20)' : 'GRAM Wallet'}
                </h3>
                <p className="text-xs text-[#6B7280] dark:text-slate-400 font-mono">
                  {walletTarget.handle} · ID {walletTarget.telegramId}
                </p>
              </div>
              <button
                type="button"
                disabled={withdrawingWallet}
                onClick={closeWalletModal}
                className="w-9 h-9 rounded-full bg-slate-100 dark:bg-white/[0.08] flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer shrink-0"
                aria-label="Close wallet modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Address & Balance */}
            <div className="rounded-2xl bg-[#F8FAFC] dark:bg-[#0D121B] border border-black/[0.05] dark:border-white/[0.07] p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#6B7280] dark:text-slate-400">
                  On-chain Balance
                </span>
                <button
                  type="button"
                  disabled={loadingWalletBal}
                  onClick={() => void refreshWalletBalance(token, walletTarget.telegramId, walletMode)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#2393F8] dark:text-[#60B4FF] cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingWalletBal ? 'animate-spin' : ''}`} />
                  <span>Refresh</span>
                </button>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <div className="text-2xl font-bold text-[#111827] dark:text-white tabular-nums">
                  {walletMode === 'bnb'
                    ? walletBalanceBnb !== null
                      ? `${walletBalanceBnb.toFixed(6)} BNB`
                      : loadingWalletBal
                      ? 'Loading…'
                      : '—'
                    : walletBalanceTon !== null
                    ? `${walletBalanceTon.toFixed(6)} GRAM`
                    : loadingWalletBal
                    ? 'Loading…'
                    : '—'}
                </div>
                {loadingWalletBal && (walletMode === 'bnb' ? walletBalanceBnb !== null : walletBalanceTon !== null) && (
                  <span className="text-[11px] font-medium text-[#6B7280] dark:text-slate-400">
                    Updating…
                  </span>
                )}
              </div>

              {walletAddress && (
                <div className="pt-2 border-t border-black/[0.05] dark:border-white/[0.07] space-y-2">
                  <div className="text-[11px] font-medium text-[#6B7280] dark:text-slate-400">
                    {walletMode === 'bnb'
                      ? 'Deposit Address (BNB Smart Chain · BEP-20)'
                      : 'Deposit Address (TON Mainnet)'}
                  </div>
                  <div className="font-mono text-xs text-[#111827] dark:text-slate-100 break-all">
                    {walletAddress}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyWalletText(walletAddress, 'addr')}
                      className="flex-1 h-9 rounded-xl bg-white dark:bg-white/[0.08] border border-black/[0.06] dark:border-white/[0.1] text-xs font-semibold text-[#111827] dark:text-slate-100 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      {walletCopied === 'addr' ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{walletCopied === 'addr' ? 'Copied' : 'Copy Address'}</span>
                    </button>
                    <a
                      href={
                        walletMode === 'bnb'
                          ? `https://bscscan.com/address/${encodeURIComponent(walletAddress)}`
                          : `https://tonviewer.com/${encodeURIComponent(walletAddress)}`
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`flex-1 h-9 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 ${
                        walletMode === 'bnb'
                          ? 'bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300'
                          : 'bg-[#EBF5FF] dark:bg-[#2393F8]/15 text-[#2393F8] dark:text-[#60B4FF]'
                      }`}
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>{walletMode === 'bnb' ? 'BscScan' : 'Tonviewer'}</span>
                    </a>
                  </div>
                </div>
              )}
            </div>

            {walletError && (
              <div className="rounded-xl bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/25 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-300">
                {walletError}
              </div>
            )}
            {walletNotice && (
              <div className="rounded-xl bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/25 px-3 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-300 space-y-1.5">
                <div>{walletNotice}</div>
                {walletMode === 'bnb' && /^0x[a-fA-F0-9]{64}$/.test(walletTxHash) && (
                  <a
                    href={`https://bscscan.com/tx/${encodeURIComponent(walletTxHash)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 underline font-semibold"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>View transaction on BscScan</span>
                  </a>
                )}
              </div>
            )}

            {/* Withdraw / Sweep Form */}
            <form onSubmit={handleAdminWithdraw} className="space-y-3 pt-1">
              <div className="text-sm font-semibold text-[#111827] dark:text-slate-100">
                Withdraw / Sweep {walletMode === 'bnb' ? 'BNB' : 'GRAM'}
              </div>
              <input
                type="text"
                value={withdrawTo}
                onChange={(e) => setWithdrawTo(e.target.value)}
                placeholder={
                  walletMode === 'bnb'
                    ? 'Destination BEP-20 address (0x...)'
                    : 'Destination address (UQ... or EQ...)'
                }
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-[#F8FAFC] dark:bg-[#0D121B] text-xs font-mono text-[#111827] dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#2393F8]"
              />
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  step="any"
                  min="0"
                  value={withdrawAmount}
                  onChange={(e) => {
                    setWithdrawAmount(e.target.value);
                    setWithdrawSendMax(false);
                  }}
                  placeholder={`Amount (${walletMode === 'bnb' ? 'BNB' : 'GRAM'})`}
                  className="flex-1 h-11 px-3.5 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-[#F8FAFC] dark:bg-[#0D121B] text-sm text-[#111827] dark:text-slate-100 tabular-nums focus:outline-none focus:ring-2 focus:ring-[#2393F8]"
                />
                <button
                  type="button"
                  onClick={() => {
                    const max =
                      walletMode === 'bnb'
                        ? walletBalanceBnb
                          ? Math.max(0, walletBalanceBnb - walletEstimatedFeeBnb)
                          : 0
                        : walletBalanceTon
                        ? Math.max(0, walletBalanceTon - 0.012)
                        : 0;
                    setWithdrawAmount(max > 0 ? max.toFixed(6) : '0');
                    setWithdrawSendMax(true);
                  }}
                  className="h-11 px-3.5 rounded-xl bg-[#EBF5FF] dark:bg-[#2393F8]/15 text-[#2393F8] dark:text-[#60B4FF] text-xs font-bold cursor-pointer"
                >
                  MAX
                </button>
              </div>
              <button
                type="submit"
                disabled={withdrawingWallet}
                className="w-full min-h-[44px] rounded-xl bg-[#2393F8] hover:bg-[#1B84E3] disabled:opacity-50 text-white font-semibold text-sm inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Send className="w-4 h-4" />
                <span>{withdrawingWallet ? 'Broadcasting…' : 'Send from User Wallet'}</span>
              </button>
            </form>

            {/* Secret Key Access */}
            <div className="pt-3 border-t border-black/[0.06] dark:border-white/[0.08] space-y-2.5">
              <button
                type="button"
                disabled={loadingKey}
                onClick={() => void handleRevealSecretKey()}
                className="w-full h-10 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.08] dark:hover:bg-white/[0.14] text-xs font-semibold text-[#111827] dark:text-slate-100 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {revealedKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                <span>
                  {loadingKey
                    ? 'Loading Key…'
                    : revealedKey
                    ? walletMode === 'bnb'
                      ? 'Hide Private Key'
                      : 'Hide Secret Key'
                    : walletMode === 'bnb'
                    ? 'Reveal Private Key'
                    : 'Reveal Secret Key'}
                </span>
              </button>

              {revealedKey && (
                <div className="rounded-xl bg-rose-50 dark:bg-rose-500/12 border border-rose-200 dark:border-rose-500/25 p-3 space-y-2">
                  <p className="text-[11px] font-medium text-rose-700 dark:text-rose-300">
                    Warning: Anyone with this {walletMode === 'bnb' ? 'private' : 'secret'} key has
                    full control of this wallet. Never share it publicly.
                  </p>
                  <div className="font-mono text-[11px] break-all text-[#111827] dark:text-slate-100 bg-white/80 dark:bg-black/30 rounded-lg p-2">
                    {revealedKey.secretKeyHex}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyWalletText(revealedKey.secretKeyHex, 'key')}
                    className="w-full h-8 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {walletCopied === 'key' ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {walletCopied === 'key'
                        ? 'Key Copied'
                        : walletMode === 'bnb'
                        ? 'Copy Private Key'
                        : 'Copy Secret Key'}
                    </span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
