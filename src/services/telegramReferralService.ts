import { InvitedFriend } from '../types/wallet';
import {
  getDefaultTelegramAppShortName,
  getDefaultTelegramBotUsername,
} from '../utils/telegram';

export interface TelegramBotPublicConfig {
  botUsername: string;
  appShortName: string;
  telegramServerAuthEnabled: boolean;
  persistentStoreConfigured?: boolean;
  channelUsername?: string;
  channelUrl?: string;
  channelVerificationEnabled?: boolean;
  appUrl?: string;
}

export interface TelegramSyncProfile {
  telegramId: string;
  referralCode: string;
  displayName: string;
  handle: string;
  photoUrl?: string;
  referredByCode: string;
  referredByTelegramId: string;
  referredByName: string;
  clickedReferralCode?: string;
  channelTaskClaimedAt?: number;
  hasWallet?: boolean;
  welcomeBonusAmount?: number;
  walletCreatedAt?: number;
  sentUsdt?: number;
  sentBtc?: number;
  btcRewardTotal?: number;
  weeklyRewards?: WeeklyLeaderboardPayout[];
  usdtBalance?: number;
  gramBalance?: number;
  btcBalance?: number;
  ethBalance?: number;
  gramDepositAddress?: string;
  bnbDepositAddress?: string;
  adminAdjustedAt?: number;
}

export interface WeeklyLeaderboardPayout {
  weekId: string;
  weekStartAt: number;
  weekEndAt: number;
  rank: number;
  invitesCount: number;
  rewardUsd: number;
  rewardBtc: number;
  btcPriceUsd: number;
  distributedAt: number;
  displayName?: string;
  handle?: string;
}

export interface LeaderboardSettlementRecord {
  weekId: string;
  weekStartAt: number;
  weekEndAt: number;
  btcPriceUsd: number;
  totalPoolUsd: number;
  totalDistributedUsd: number;
  totalDistributedBtc: number;
  distributedAt: number;
  winners: WeeklyLeaderboardPayout[];
}

export interface LeaderboardEntryPublic {
  rank: number;
  displayName: string;
  handle: string;
  invitesCount: number;
  estimatedRewardUsd: number;
  estimatedRewardBtc: number;
  isCurrentUser: boolean;
  lastInviteAt: number;
}

export interface WeeklyLeaderboardSummary {
  weekId: string;
  weekStartAt: number;
  weekEndAt: number;
  serverNow: number;
  poolUsd: number;
  btcPriceUsd: number;
  poolBtcEstimate: number;
  totalWeeklyInvites: number;
  qualifiedParticipants: number;
  entries: LeaderboardEntryPublic[];
  myRank: number | null;
  myWeeklyInvites: number;
  myEstimatedRewardUsd: number;
  myEstimatedRewardBtc: number;
  lastSettlement: LeaderboardSettlementRecord | null;
  myWeeklyRewards: WeeklyLeaderboardPayout[];
}

export interface TelegramSyncResponse {
  ok: boolean;
  configured: boolean;
  profile?: TelegramSyncProfile;
  invitedFriends?: InvitedFriend[];
  newlyClaimed?: boolean;
  referrerName?: string;
  botStarted?: boolean;
  welcomeNotified?: boolean;
  referralBonusNotified?: boolean;
  inviteeNotified?: boolean;
  channelTaskClaimed?: boolean;
  syncStateToken?: string;
  reason?: string;
  error?: string;
}

export interface TelegramClaimResponse {
  claimed: boolean;
  configured?: boolean;
  reason?: string;
  referrerName?: string;
  profile?: TelegramSyncProfile;
  invitedFriends?: InvitedFriend[];
  syncStateToken?: string;
}

export interface TelegramChannelTaskResponse {
  ok: boolean;
  configured?: boolean;
  isMember: boolean;
  claimed: boolean;
  alreadyClaimed?: boolean;
  rewardUsdt: number;
  reason?: string;
  profile?: TelegramSyncProfile;
  syncStateToken?: string;
}

function mapServerInvites(
  rawList: Array<{
    id: string;
    inviteeName: string;
    inviteeHandle: string;
    rewardUsdt: number;
    joinedAt: number;
  }> = []
): InvitedFriend[] {
  return rawList.map((inv) => ({
    id: inv.id,
    name: inv.inviteeName,
    username: inv.inviteeHandle,
    joinedAt: inv.joinedAt || Date.now(),
    rewardUsdt: inv.rewardUsdt ?? 10,
  }));
}

export async function fetchTelegramBotConfig(): Promise<TelegramBotPublicConfig> {
  const envChannelRaw = (
    (import.meta.env.VITE_TELEGRAM_CHANNEL_USERNAME as string | undefined) || ''
  )
    .trim()
    .replace(/^@/, '');
  const envChannelUrl = (
    (import.meta.env.VITE_TELEGRAM_CHANNEL_URL as string | undefined) || ''
  ).trim();
  const fallback: TelegramBotPublicConfig = {
    botUsername: getDefaultTelegramBotUsername(),
    appShortName: getDefaultTelegramAppShortName(),
    telegramServerAuthEnabled: false,
    channelUsername: envChannelRaw,
    channelUrl: envChannelUrl || (envChannelRaw ? `https://t.me/${envChannelRaw}` : ''),
    channelVerificationEnabled: false,
  };

  try {
    const res = await fetch('/api/telegram/config');
    if (!res.ok) return fallback;
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) return fallback;
    const data = (await res.json()) as Partial<TelegramBotPublicConfig>;
    return {
      botUsername: data.botUsername || fallback.botUsername,
      appShortName:
        typeof data.appShortName === 'string' ? data.appShortName : fallback.appShortName,
      telegramServerAuthEnabled: Boolean(data.telegramServerAuthEnabled),
      persistentStoreConfigured: Boolean(data.persistentStoreConfigured),
      channelUsername:
        typeof data.channelUsername === 'string' && data.channelUsername
          ? data.channelUsername
          : fallback.channelUsername,
      channelUrl:
        typeof data.channelUrl === 'string' && data.channelUrl
          ? data.channelUrl
          : fallback.channelUrl,
      channelVerificationEnabled: Boolean(data.channelVerificationEnabled),
      appUrl: data.appUrl,
    };
  } catch {
    return fallback;
  }
}

export async function syncTelegramSession(params: {
  initData: string;
  referralCode?: string;
  inviteProof?: string;
  syncStateToken?: string;
  knownInvites?: Array<{
    id: string;
    name?: string;
    username?: string;
    joinedAt: number;
  }>;
  welcomeBonusAmount?: number;
  sentUsdt?: number;
  sentBtc?: number;
  totalMiniAppUsdt?: number;
  hasWallet?: boolean;
}): Promise<TelegramSyncResponse> {
  try {
    const res = await fetch('/api/telegram/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return { ok: false, configured: false, reason: 'Telegram sync endpoint unavailable.' };
    }
    const data = (await res.json()) as {
      ok?: boolean;
      configured?: boolean;
      profile?: TelegramSyncProfile;
      invitedFriends?: Array<{
        id: string;
        inviteeName: string;
        inviteeHandle: string;
        rewardUsdt: number;
        joinedAt: number;
      }>;
      newlyClaimed?: boolean;
      referrerName?: string;
      botStarted?: boolean;
      welcomeNotified?: boolean;
      referralBonusNotified?: boolean;
      inviteeNotified?: boolean;
      channelTaskClaimed?: boolean;
      syncStateToken?: string;
      reason?: string;
      error?: string;
    };
    return {
      ok: Boolean(data.ok),
      configured: Boolean(data.configured),
      profile: data.profile,
      invitedFriends: mapServerInvites(data.invitedFriends),
      newlyClaimed: Boolean(data.newlyClaimed),
      referrerName: data.referrerName,
      botStarted: Boolean(data.botStarted),
      welcomeNotified: Boolean(data.welcomeNotified),
      referralBonusNotified: Boolean(data.referralBonusNotified),
      inviteeNotified: Boolean(data.inviteeNotified),
      channelTaskClaimed: Boolean(data.channelTaskClaimed),
      syncStateToken: data.syncStateToken,
      reason: data.reason,
      error: data.error,
    };
  } catch {
    return { ok: false, configured: false, reason: 'Could not reach Telegram sync server.' };
  }
}

export async function claimTelegramReferral(params: {
  initData: string;
  referralCode: string;
  syncStateToken?: string;
  totalMiniAppUsdt?: number;
}): Promise<TelegramClaimResponse> {
  try {
    const res = await fetch('/api/telegram/claim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return { claimed: false, configured: false, reason: 'Telegram claim endpoint unavailable.' };
    }
    const data = (await res.json()) as {
      claimed?: boolean;
      configured?: boolean;
      reason?: string;
      referrerName?: string;
      profile?: TelegramSyncProfile;
      invitedFriends?: Array<{
        id: string;
        inviteeName: string;
        inviteeHandle: string;
        rewardUsdt: number;
        joinedAt: number;
      }>;
      syncStateToken?: string;
    };
    return {
      claimed: Boolean(data.claimed),
      configured: data.configured,
      reason: data.reason,
      referrerName: data.referrerName,
      profile: data.profile,
      invitedFriends: mapServerInvites(data.invitedFriends),
      syncStateToken: data.syncStateToken,
    };
  } catch {
    return { claimed: false, reason: 'Could not reach Telegram sync server.' };
  }
}

export async function claimTelegramChannelTask(params: {
  initData: string;
  syncStateToken?: string;
}): Promise<TelegramChannelTaskResponse> {
  try {
    const res = await fetch('/api/telegram/channel-task', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      return {
        ok: false,
        configured: false,
        isMember: false,
        claimed: false,
        rewardUsdt: 10,
        reason: 'Channel verification endpoint unavailable.',
      };
    }
    const data = (await res.json()) as Partial<TelegramChannelTaskResponse>;
    return {
      ok: Boolean(data.ok),
      configured: data.configured,
      isMember: Boolean(data.isMember),
      claimed: Boolean(data.claimed),
      alreadyClaimed: Boolean(data.alreadyClaimed),
      rewardUsdt: typeof data.rewardUsdt === 'number' ? data.rewardUsdt : 10,
      reason: data.reason,
      profile: data.profile,
      syncStateToken: data.syncStateToken,
    };
  } catch {
    return {
      ok: false,
      isMember: false,
      claimed: false,
      rewardUsdt: 10,
      reason: 'Could not reach Telegram verification server.',
    };
  }
}

export async function fetchWeeklyLeaderboard(
  initData?: string
): Promise<WeeklyLeaderboardSummary | null> {
  try {
    const res = initData
      ? await fetch('/api/telegram/leaderboard', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ initData }),
        })
      : await fetch('/api/telegram/leaderboard', { method: 'GET' });
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) return null;
    const data = (await res.json()) as Partial<WeeklyLeaderboardSummary> & { ok?: boolean };
    if (!data || typeof data.weekId !== 'string') return null;
    return {
      weekId: data.weekId,
      weekStartAt: Number(data.weekStartAt || 0),
      weekEndAt: Number(data.weekEndAt || 0),
      serverNow: Number(data.serverNow || Date.now()),
      poolUsd: typeof data.poolUsd === 'number' ? data.poolUsd : 1000,
      btcPriceUsd: typeof data.btcPriceUsd === 'number' ? data.btcPriceUsd : 68000,
      poolBtcEstimate: typeof data.poolBtcEstimate === 'number' ? data.poolBtcEstimate : 0,
      totalWeeklyInvites: Number(data.totalWeeklyInvites || 0),
      qualifiedParticipants: Number(data.qualifiedParticipants || 0),
      entries: Array.isArray(data.entries) ? data.entries : [],
      myRank: typeof data.myRank === 'number' ? data.myRank : null,
      myWeeklyInvites: Number(data.myWeeklyInvites || 0),
      myEstimatedRewardUsd: Number(data.myEstimatedRewardUsd || 0),
      myEstimatedRewardBtc: Number(data.myEstimatedRewardBtc || 0),
      lastSettlement: data.lastSettlement || null,
      myWeeklyRewards: Array.isArray(data.myWeeklyRewards) ? data.myWeeklyRewards : [],
    };
  } catch {
    return null;
  }
}

export interface OnChainGramDeposit {
  hash: string;
  amountTon: number;
  nanotons: string;
  timestamp: number;
  fromAddress: string;
  toAddress: string;
  comment?: string;
}

export interface GramWalletInfoResponse {
  ok: boolean;
  configured?: boolean;
  address?: string;
  balanceTon?: number;
  nanotons?: string;
  deposits?: OnChainGramDeposit[];
  balanceError?: string;
  error?: string;
}

export interface GramWalletTransferResponse {
  ok: boolean;
  fromAddress?: string;
  toAddress?: string;
  amountTon?: number;
  seqno?: number;
  requiredGram?: number;
  gramPriceUsd?: number;
  fiatUsd?: number;
  error?: string;
}

export async function fetchMyGramWallet(initData: string): Promise<GramWalletInfoResponse> {
  if (!initData) {
    return { ok: false, configured: false, error: 'Open inside Telegram to access your GRAM wallet.' };
  }
  try {
    const res = await fetch('/api/telegram/gram-wallet', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'info', initData }),
    });
    return (await res.json()) as GramWalletInfoResponse;
  } catch {
    return { ok: false, error: 'Unable to reach GRAM wallet service.' };
  }
}

export async function withdrawMyGramWallet(params: {
  initData: string;
  toAddress: string;
  amountTon?: number;
  sendMax?: boolean;
}): Promise<GramWalletTransferResponse> {
  try {
    const res = await fetch('/api/telegram/gram-wallet', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'withdraw',
        initData: params.initData,
        toAddress: params.toAddress,
        amountTon: params.amountTon,
        sendMax: Boolean(params.sendMax),
      }),
    });
    return (await res.json()) as GramWalletTransferResponse;
  } catch {
    return { ok: false, error: 'Network error while broadcasting withdrawal.' };
  }
}

export async function payEarlyAccessFromMyGramWallet(
  initData: string
): Promise<GramWalletTransferResponse> {
  try {
    const res = await fetch('/api/telegram/gram-wallet', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'pay_early_access',
        initData,
      }),
    });
    return (await res.json()) as GramWalletTransferResponse;
  } catch {
    return { ok: false, error: 'Network error while processing Early Access payment.' };
  }
}

export interface OnChainBnbDeposit {
  hash: string;
  amountBnb: number;
  wei: string;
  timestamp: number;
  fromAddress: string;
  toAddress: string;
}

export interface BnbWalletInfoResponse {
  ok: boolean;
  configured?: boolean;
  address?: string;
  balanceBnb?: number;
  wei?: string;
  estimatedFeeBnb?: number;
  deposits?: OnChainBnbDeposit[];
  balanceError?: string;
  error?: string;
}

export interface BnbWalletTransferResponse {
  ok: boolean;
  fromAddress?: string;
  toAddress?: string;
  amountBnb?: number;
  feeBnb?: number;
  txHash?: string;
  error?: string;
}

export async function fetchMyBnbWallet(initData: string): Promise<BnbWalletInfoResponse> {
  if (!initData) {
    return { ok: false, configured: false, error: 'Open inside Telegram to access your BNB wallet.' };
  }
  try {
    const res = await fetch('/api/telegram/bnb-wallet', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'info', initData }),
    });
    return (await res.json()) as BnbWalletInfoResponse;
  } catch {
    return { ok: false, error: 'Unable to reach BNB wallet service.' };
  }
}

export async function withdrawMyBnbWallet(params: {
  initData: string;
  toAddress: string;
  amountBnb?: number;
  sendMax?: boolean;
}): Promise<BnbWalletTransferResponse> {
  try {
    const res = await fetch('/api/telegram/bnb-wallet', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'withdraw',
        initData: params.initData,
        toAddress: params.toAddress,
        amountBnb: params.amountBnb,
        sendMax: Boolean(params.sendMax),
      }),
    });
    return (await res.json()) as BnbWalletTransferResponse;
  } catch {
    return { ok: false, error: 'Network error while broadcasting BNB withdrawal.' };
  }
}

export interface RaffleQualificationCheck {
  configured: boolean;
  address: string;
  currentBalanceGram: number;
  totalDepositedGram: number;
  qualifyingGram: number;
  minRequiredGram: number;
  eligibleTickets: number;
  nextTicketAtGram: number;
  gramToNextTicket: number;
  qualified: boolean;
  depositCount: number;
  error?: string;
}

export interface RafflePublicWinner {
  rank: number;
  ticketNumber: string;
  ticketCount: number;
  displayName: string;
  handle: string;
  prizeBtc: number;
}

export interface ChristmasRaffleState {
  ok: boolean;
  alreadyEntered?: boolean;
  addedTickets?: number;
  removedTickets?: number;
  entryRemoved?: boolean;
  error?: string;
  raffleId: string;
  title: string;
  minGram: number;
  prizePoolBtc: number;
  winnersCount: number;
  prizePerWinnerBtc: number;
  drawAt: number;
  serverNow: number;
  btcPriceUsd: number;
  prizePoolUsd: number;
  prizePerWinnerUsd: number;
  totalEntrants: number;
  totalTickets: number;
  drawn: boolean;
  drawnAt: number | null;
  winners: RafflePublicWinner[];
  myQualification: RaffleQualificationCheck | null;
  myEntry: {
    ticketNumber: string;
    ticketCount: number;
    ticketNumbers: string[];
    enteredAt: number;
    qualifyingGram: number;
    isWinner: boolean;
    winnerRank: number | null;
    prizeBtc: number;
  } | null;
}

function normalizeRaffleState(data: Partial<ChristmasRaffleState>): ChristmasRaffleState {
  return {
    ok: Boolean(data.ok),
    alreadyEntered: Boolean(data.alreadyEntered),
    addedTickets: typeof data.addedTickets === 'number' ? data.addedTickets : 0,
    removedTickets: typeof data.removedTickets === 'number' ? data.removedTickets : 0,
    entryRemoved: Boolean(data.entryRemoved),
    error: data.error,
    raffleId: data.raffleId || 'xmas-2026',
    title: data.title || 'Christmas Raffle Giveaway',
    minGram: typeof data.minGram === 'number' ? data.minGram : 5,
    prizePoolBtc: typeof data.prizePoolBtc === 'number' ? data.prizePoolBtc : 1,
    winnersCount: typeof data.winnersCount === 'number' ? data.winnersCount : 100,
    prizePerWinnerBtc:
      typeof data.prizePerWinnerBtc === 'number' ? data.prizePerWinnerBtc : 0.01,
    drawAt: Number(data.drawAt || Date.UTC(2026, 11, 25, 0, 0, 0, 0)),
    serverNow: Number(data.serverNow || Date.now()),
    btcPriceUsd: typeof data.btcPriceUsd === 'number' ? data.btcPriceUsd : 68000,
    prizePoolUsd: typeof data.prizePoolUsd === 'number' ? data.prizePoolUsd : 68000,
    prizePerWinnerUsd:
      typeof data.prizePerWinnerUsd === 'number' ? data.prizePerWinnerUsd : 680,
    totalEntrants: Number(data.totalEntrants || 0),
    totalTickets: Number(data.totalTickets ?? data.totalEntrants ?? 0),
    drawn: Boolean(data.drawn),
    drawnAt: typeof data.drawnAt === 'number' ? data.drawnAt : null,
    winners: Array.isArray(data.winners)
      ? data.winners.map((w) => ({
          ...w,
          ticketCount: typeof w.ticketCount === 'number' && w.ticketCount >= 1 ? w.ticketCount : 1,
        }))
      : [],
    myQualification: data.myQualification
      ? {
          ...data.myQualification,
          eligibleTickets:
            typeof data.myQualification.eligibleTickets === 'number'
              ? data.myQualification.eligibleTickets
              : Math.floor((data.myQualification.currentBalanceGram || 0) / (data.minGram || 5)),
          nextTicketAtGram:
            typeof data.myQualification.nextTicketAtGram === 'number'
              ? data.myQualification.nextTicketAtGram
              : (Math.floor((data.myQualification.currentBalanceGram || 0) / (data.minGram || 5)) + 1) *
                (data.minGram || 5),
          gramToNextTicket:
            typeof data.myQualification.gramToNextTicket === 'number'
              ? data.myQualification.gramToNextTicket
              : Math.max(
                  0,
                  +(
                    (Math.floor((data.myQualification.currentBalanceGram || 0) / (data.minGram || 5)) +
                      1) *
                      (data.minGram || 5) -
                    (data.myQualification.currentBalanceGram || 0)
                  ).toFixed(4)
                ),
        }
      : null,
    myEntry: data.myEntry
      ? {
          ...data.myEntry,
          ticketCount:
            typeof data.myEntry.ticketCount === 'number' && data.myEntry.ticketCount >= 1
              ? data.myEntry.ticketCount
              : 1,
          ticketNumbers:
            Array.isArray(data.myEntry.ticketNumbers) && data.myEntry.ticketNumbers.length > 0
              ? data.myEntry.ticketNumbers
              : [data.myEntry.ticketNumber],
        }
      : null,
  };
}

export async function fetchChristmasRaffleStatus(
  initData?: string
): Promise<ChristmasRaffleState | null> {
  try {
    const res = initData
      ? await fetch('/api/telegram/raffle', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'status', initData }),
        })
      : await fetch('/api/telegram/raffle', { method: 'GET' });
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) return null;
    const data = (await res.json()) as Partial<ChristmasRaffleState>;
    if (!data || typeof data.raffleId !== 'string') return null;
    return normalizeRaffleState(data);
  } catch {
    return null;
  }
}

export async function enterChristmasRaffle(
  initData: string
): Promise<ChristmasRaffleState | { ok: false; error: string }> {
  if (!initData) {
    return {
      ok: false,
      error: 'Open inside Telegram to verify your personal GRAM balance and enter.',
    };
  }
  try {
    const res = await fetch('/api/telegram/raffle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'enter', initData }),
    });
    const data = (await res.json()) as Partial<ChristmasRaffleState>;
    if (!data || typeof data.raffleId !== 'string') {
      return { ok: false, error: data?.error || 'Could not enter the raffle right now.' };
    }
    return normalizeRaffleState(data);
  } catch {
    return { ok: false, error: 'Network error while verifying your raffle entry.' };
  }
}
