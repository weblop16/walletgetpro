import {
  collection,
  doc,
  getDoc,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  getRedirectResult,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  User,
} from 'firebase/auth';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../firebase';
import { AssetId, InvitedFriend } from '../types/wallet';

const PENDING_REF_KEY = 'gram_pending_referral_code_v1';

export interface CloudWalletRecord {
  userId: string;
  username: string;
  handle: string;
  referralCode: string;
  referredByCode: string;
  referredByUid: string;
  welcomeBonusAmount: number;
  usdtBalance: number;
  gramBalance: number;
  btcBalance: number;
  ethBalance: number;
  creditedInviteCount: number;
}

export function buildReferralCodeForUid(uid: string): string {
  const clean = uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 28);
  return `ref_${clean}`;
}

export function savePendingReferralCode(code: string | undefined): void {
  if (!code || !/^ref_[a-zA-Z0-9_-]{4,36}$/.test(code)) return;
  try {
    localStorage.setItem(PENDING_REF_KEY, code);
  } catch {
    // Ignore storage issues
  }
}

export function getPendingReferralCode(): string {
  try {
    return localStorage.getItem(PENDING_REF_KEY) || '';
  } catch {
    return '';
  }
}

export function clearPendingReferralCode(): void {
  try {
    localStorage.removeItem(PENDING_REF_KEY);
  } catch {
    // Ignore
  }
}

export async function consumeCloudAuthRedirect(): Promise<User | null> {
  try {
    const result = await getRedirectResult(auth);
    return result?.user ?? null;
  } catch {
    return null;
  }
}

export async function signInWithGoogleForReferrals(): Promise<User | null> {
  try {
    const result = await signInWithPopup(auth, googleProvider);
    return result.user;
  } catch (err) {
    const code = (err as { code?: string })?.code || '';
    const isEmbedded = typeof window !== 'undefined' && window.self !== window.top;
    if (
      !isEmbedded &&
      (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment')
    ) {
      await signInWithRedirect(auth, googleProvider);
      return null;
    }
    throw err;
  }
}

export async function signOutFromCloud(): Promise<void> {
  await signOut(auth);
}

export async function fetchCloudWallet(uid: string): Promise<CloudWalletRecord | null> {
  const walletRef = doc(db, 'wallets', uid);
  const walletPath = `wallets/${uid}`;
  try {
    const snap = await getDoc(walletRef);
    return snap.exists() ? (snap.data() as CloudWalletRecord) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, walletPath);
    return null;
  }
}

export async function ensureCloudWallet(params: {
  user: User;
  username: string;
  handle: string;
  telegramId?: number | null;
  welcomeBonusAmount: number;
  balances: Record<AssetId, number>;
}): Promise<{ record: CloudWalletRecord; isNew: boolean }> {
  const { user, username, handle, telegramId, welcomeBonusAmount, balances } = params;
  const uid = user.uid;
  const walletRef = doc(db, 'wallets', uid);
  const walletPath = `wallets/${uid}`;

  let snap;
  try {
    snap = await getDoc(walletRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, walletPath);
  }

  if (snap.exists()) {
    const data = snap.data() as CloudWalletRecord;
    return { record: data, isNew: false };
  }

  const tgCode =
    typeof telegramId === 'number' && Number.isSafeInteger(telegramId) && telegramId > 0
      ? `ref_tg_${telegramId}`
      : '';
  const referralCode =
    tgCode && /^ref_[a-zA-Z0-9_-]{4,36}$/.test(tgCode)
      ? tgCode
      : buildReferralCodeForUid(uid);
  const safeWelcomeBonus = Math.min(1000, Math.max(500, welcomeBonusAmount || 500));
  const safeUsdt = Math.max(0, balances.usdt ?? safeWelcomeBonus);
  const safeUsername = (username || user.displayName || 'Wallet User').slice(0, 64);
  const safeHandle = (handle || `@${uid.slice(0, 8)}`).slice(0, 64);

  const newWallet: CloudWalletRecord = {
    userId: uid,
    username: safeUsername,
    handle: safeHandle,
    referralCode,
    referredByCode: '',
    referredByUid: '',
    welcomeBonusAmount: safeWelcomeBonus,
    usdtBalance: safeUsdt,
    gramBalance: Math.max(0, balances.gram || 0),
    btcBalance: Math.max(0, balances.btc || 0),
    ethBalance: Math.max(0, balances.eth || 0),
    creditedInviteCount: 0,
  };

  const batch = writeBatch(db);
  batch.set(walletRef, {
    ...newWallet,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'referralCodes', referralCode), {
    code: referralCode,
    ownerUid: uid,
    ownerName: safeUsername,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, walletPath);
  }

  return { record: newWallet, isNew: true };
}

export async function claimReferralCode(params: {
  user: User;
  referralCode: string;
  inviteeName: string;
  inviteeHandle: string;
}): Promise<{ claimed: boolean; reason?: string; referrerName?: string }> {
  const { user, referralCode, inviteeName, inviteeHandle } = params;
  const cleanCode = referralCode.trim();
  if (!/^ref_[a-zA-Z0-9_-]{4,36}$/.test(cleanCode)) {
    return { claimed: false, reason: 'Invalid referral code format.' };
  }

  const uid = user.uid;
  const walletRef = doc(db, 'wallets', uid);
  const walletPath = `wallets/${uid}`;

  let walletSnap;
  try {
    walletSnap = await getDoc(walletRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, walletPath);
  }

  if (!walletSnap.exists()) {
    return { claimed: false, reason: 'Create and sync your wallet first.' };
  }

  const myWallet = walletSnap.data() as CloudWalletRecord;
  if (myWallet.referredByUid) {
    clearPendingReferralCode();
    return { claimed: false, reason: 'Referral bonus already claimed for this account.' };
  }
  if (myWallet.referralCode === cleanCode) {
    clearPendingReferralCode();
    return { claimed: false, reason: 'You cannot use your own referral code.' };
  }

  const codePath = `referralCodes/${cleanCode}`;
  let codeSnap;
  try {
    codeSnap = await getDoc(doc(db, 'referralCodes', cleanCode));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, codePath);
  }

  if (!codeSnap.exists()) {
    return { claimed: false, reason: 'Referral code not found.' };
  }

  const codeData = codeSnap.data() as {
    code: string;
    ownerUid: string;
    ownerName: string;
  };
  if (codeData.ownerUid === uid) {
    clearPendingReferralCode();
    return { claimed: false, reason: 'You cannot refer yourself.' };
  }

  const batch = writeBatch(db);
  batch.update(walletRef, {
    referredByCode: cleanCode,
    referredByUid: codeData.ownerUid,
    usdtBalance: increment(10),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'wallets', codeData.ownerUid, 'invites', uid), {
    referrerUid: codeData.ownerUid,
    inviteeUid: uid,
    inviteeName: (inviteeName || user.displayName || 'Friend').slice(0, 64),
    inviteeHandle: (inviteeHandle || `@${uid.slice(0, 8)}`).slice(0, 64),
    referralCode: cleanCode,
    rewardUsdt: 10,
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `wallets/${codeData.ownerUid}/invites/${uid}`);
  }

  clearPendingReferralCode();
  return { claimed: true, referrerName: codeData.ownerName };
}

export async function syncCloudBalances(
  uid: string,
  balances: Record<AssetId, number>,
  creditedInviteCount?: number
): Promise<void> {
  const walletPath = `wallets/${uid}`;
  const payload: Record<string, unknown> = {
    usdtBalance: Math.max(0, +balances.usdt.toFixed(6)),
    gramBalance: Math.max(0, +balances.gram.toFixed(6)),
    btcBalance: Math.max(0, +balances.btc.toFixed(8)),
    ethBalance: Math.max(0, +balances.eth.toFixed(8)),
    updatedAt: serverTimestamp(),
  };
  if (typeof creditedInviteCount === 'number') {
    payload.creditedInviteCount = Math.min(100000, Math.max(0, creditedInviteCount));
  }
  try {
    await updateDoc(doc(db, 'wallets', uid), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, walletPath);
  }
}

export async function syncCloudProfile(
  uid: string,
  username: string,
  handle: string
): Promise<void> {
  const walletPath = `wallets/${uid}`;
  const cleanName = username.trim().slice(0, 64);
  const cleanHandle = handle.trim().slice(0, 64);
  if (!cleanName || !cleanHandle) return;
  try {
    await updateDoc(doc(db, 'wallets', uid), {
      username: cleanName,
      handle: cleanHandle,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, walletPath);
  }
}

export function subscribeToInvites(
  uid: string,
  onUpdate: (invites: InvitedFriend[]) => void
): () => void {
  const invitesPath = `wallets/${uid}/invites`;
  const q = query(
    collection(db, 'wallets', uid, 'invites'),
    orderBy('createdAt', 'desc'),
    limit(200)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const list: InvitedFriend[] = snapshot.docs.map((d) => {
        const data = d.data() as {
          inviteeName: string;
          inviteeHandle: string;
          rewardUsdt: number;
          createdAt?: { toMillis?: () => number };
        };
        return {
          id: d.id,
          name: data.inviteeName,
          username: data.inviteeHandle,
          joinedAt: data.createdAt?.toMillis ? data.createdAt.toMillis() : Date.now(),
          rewardUsdt: data.rewardUsdt ?? 10,
        };
      });
      onUpdate(list);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, invitesPath);
    }
  );
}
