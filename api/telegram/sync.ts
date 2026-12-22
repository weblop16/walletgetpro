import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  acquireNotifyLock,
  getBotToken,
  getSafeAppUrl,
  type KnownInviteInput,
  markBotNotificationsDelivered,
  processTelegramSessionMutation,
  readJsonBody,
  REFERRAL_REWARD_USDT,
  releaseNotifyLock,
  sendFriendJoinedNotification,
  sendInviteeReferralBonusNotification,
  sendJson,
  sendWelcomeBonusNotification,
  signSyncStateToken,
  verifyTelegramInitData,
} from '../_lib/telegram.js';
import { getUserGramDepositAddress } from '../_lib/gramWallet.js';
import { getUserBnbDepositAddress } from '../_lib/bnbWallet.js';

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse
): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'Method not allowed' });
    return;
  }

  const botToken = getBotToken();
  if (!botToken) {
    sendJson(res, 200, {
      ok: false,
      configured: false,
      reason: 'TELEGRAM_BOT_TOKEN is not configured on the server.',
    });
    return;
  }

  const body = await readJsonBody<{
    initData?: string;
    referralCode?: string;
    inviteProof?: string;
    syncStateToken?: string;
    knownInvites?: KnownInviteInput[];
    welcomeBonusAmount?: number;
    sentUsdt?: number;
    sentBtc?: number;
    totalMiniAppUsdt?: number;
    hasWallet?: boolean;
  }>(req);
  const verified = verifyTelegramInitData(body.initData || '', botToken);
  if (!verified) {
    sendJson(res, 401, {
      ok: false,
      configured: true,
      error: 'Invalid or expired Telegram initData signature.',
    });
    return;
  }

  const candidateCode = (verified.startParam || body.referralCode || '').trim();
  const hasWallet = body.hasWallet !== false;
  const safeTotalUsdt =
    typeof body.totalMiniAppUsdt === 'number' &&
    Number.isFinite(body.totalMiniAppUsdt) &&
    body.totalMiniAppUsdt > 0 &&
    body.totalMiniAppUsdt <= 1000000
      ? +body.totalMiniAppUsdt.toFixed(2)
      : undefined;

  const outcome = await processTelegramSessionMutation({
    verifiedUser: verified.user,
    candidateCode,
    inviteProof: body.inviteProof,
    syncStateToken: body.syncStateToken,
    knownInvites: body.knownInvites,
    welcomeBonusAmount: body.welcomeBonusAmount,
    sentUsdt: body.sentUsdt,
    sentBtc: body.sentBtc,
    hasWallet,
    botToken,
    requireExplicitClaim: false,
  });

  const appBase = getSafeAppUrl(req);
  let latestProfile = outcome.profile;
  let botStartedDelivered = Boolean(latestProfile.botStartedAt);
  let welcomeDelivered = Boolean(latestProfile.welcomeNotifiedAt);
  let referralBonusDelivered = Boolean(latestProfile.referralBonusNotifiedAt);
  let inviteeNotifiedDelivered = Boolean(latestProfile.inviteeNotifiedAt);

  const isInvitee = Boolean(
    outcome.claimResult.claimed ||
      latestProfile.referredByTelegramId ||
      latestProfile.referredByCode
  );
  const needsWelcome = Boolean(outcome.shouldNotifyWelcomeBonus && outcome.welcomeBonusAmount);
  const needsReferral = Boolean(
    !needsWelcome && outcome.shouldNotifyReferralBonus && outcome.referralBonusAmount
  );

  if (needsWelcome || needsReferral) {
    const locked = await acquireNotifyLock(latestProfile.telegramId);
    if (locked) {
      let sent = false;
      try {
        if (needsWelcome && outcome.welcomeBonusAmount) {
          sent = await sendWelcomeBonusNotification({
            botToken,
            telegramId: latestProfile.telegramId,
            amountUsdt: outcome.welcomeBonusAmount,
            referralBonusUsdt: outcome.referralBonusAmount ?? 0,
            referrerName: outcome.claimResult.referrerName || latestProfile.referredByName,
            totalMiniAppUsdt: safeTotalUsdt,
            appBase,
          });
          if (sent) {
            welcomeDelivered = true;
            botStartedDelivered = true;
            if ((outcome.referralBonusAmount ?? 0) > 0 || isInvitee) {
              referralBonusDelivered = true;
              inviteeNotifiedDelivered = true;
            }
          }
        } else if (needsReferral && outcome.referralBonusAmount) {
          sent = await sendInviteeReferralBonusNotification({
            botToken,
            telegramId: latestProfile.telegramId,
            rewardUsdt: outcome.referralBonusAmount,
            referrerName: outcome.claimResult.referrerName || latestProfile.referredByName,
            totalMiniAppUsdt: safeTotalUsdt,
            appBase,
          });
          if (sent) {
            referralBonusDelivered = true;
            inviteeNotifiedDelivered = true;
            botStartedDelivered = true;
          }
        }
      } finally {
        if (!sent) {
          await releaseNotifyLock(latestProfile.telegramId);
        }
      }
    }
  }

  const updatedProfile = await markBotNotificationsDelivered({
    telegramId: latestProfile.telegramId,
    botStarted: botStartedDelivered && !latestProfile.botStartedAt,
    welcomeNotified: welcomeDelivered && !latestProfile.welcomeNotifiedAt,
    referralBonusNotified: referralBonusDelivered && !latestProfile.referralBonusNotifiedAt,
    inviteeNotified: inviteeNotifiedDelivered && !latestProfile.inviteeNotifiedAt,
  });
  if (updatedProfile) {
    latestProfile = updatedProfile;
  }

  if (
    outcome.claimResult.claimed &&
    outcome.claimResult.shouldNotifyReferrer &&
    outcome.claimResult.referrerTelegramId
  ) {
    await sendFriendJoinedNotification({
      botToken,
      referrerTelegramId: outcome.claimResult.referrerTelegramId,
      invitee: latestProfile,
      rewardUsdt: outcome.claimResult.rewardUsdt ?? REFERRAL_REWARD_USDT,
      inviteRecord: outcome.claimResult.inviteRecord,
      appBase,
    });
  }

  sendJson(res, 200, {
    ok: true,
    configured: true,
    profile: {
      ...latestProfile,
      gramDepositAddress: getUserGramDepositAddress(latestProfile.telegramId),
      bnbDepositAddress: getUserBnbDepositAddress(latestProfile.telegramId),
    },
    invitedFriends: outcome.invitedFriends,
    newlyClaimed: outcome.claimResult.claimed,
    referrerName: outcome.claimResult.referrerName,
    botStarted: botStartedDelivered,
    welcomeNotified: welcomeDelivered,
    referralBonusNotified: referralBonusDelivered,
    inviteeNotified: inviteeNotifiedDelivered,
    channelTaskClaimed: Boolean(latestProfile.channelTaskClaimedAt),
    syncStateToken: signSyncStateToken(latestProfile, botToken, outcome.invitedFriends),
  });
}
