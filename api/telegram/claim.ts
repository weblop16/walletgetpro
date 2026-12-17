import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  acquireNotifyLock,
  getBotToken,
  getSafeAppUrl,
  markBotNotificationsDelivered,
  processTelegramSessionMutation,
  readJsonBody,
  REFERRAL_REWARD_USDT,
  releaseNotifyLock,
  sendFriendJoinedNotification,
  sendInviteeReferralBonusNotification,
  sendJson,
  signSyncStateToken,
  verifyTelegramInitData,
} from '../_lib/telegram.js';

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse
): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { claimed: false, reason: 'Method not allowed' });
    return;
  }

  const botToken = getBotToken();
  if (!botToken) {
    sendJson(res, 503, {
      claimed: false,
      configured: false,
      reason: 'TELEGRAM_BOT_TOKEN is not configured on the server.',
    });
    return;
  }

  const body = await readJsonBody<{
    initData?: string;
    referralCode?: string;
    syncStateToken?: string;
    totalMiniAppUsdt?: number;
  }>(req);
  const verified = verifyTelegramInitData(body.initData || '', botToken);
  if (!verified) {
    sendJson(res, 401, {
      claimed: false,
      reason: 'Invalid or expired Telegram session signature.',
    });
    return;
  }

  const candidateCode = (body.referralCode || '').trim();
  const outcome = await processTelegramSessionMutation({
    verifiedUser: verified.user,
    candidateCode,
    syncStateToken: body.syncStateToken,
    botToken,
    requireExplicitClaim: true,
  });

  const appBase = getSafeAppUrl(req);
  let latestProfile = outcome.profile;

  if (outcome.claimResult.claimed && !latestProfile.inviteeNotifiedAt) {
    const locked = await acquireNotifyLock(latestProfile.telegramId);
    if (locked) {
      let sent = false;
      try {
        const rewardUsdt = outcome.claimResult.rewardUsdt ?? REFERRAL_REWARD_USDT;
        sent = await sendInviteeReferralBonusNotification({
          botToken,
          telegramId: latestProfile.telegramId,
          rewardUsdt,
          referrerName: outcome.claimResult.referrerName,
          totalMiniAppUsdt: body.totalMiniAppUsdt,
          appBase,
        });
        if (sent) {
          const updatedProfile = await markBotNotificationsDelivered({
            telegramId: latestProfile.telegramId,
            botStarted: true,
            referralBonusNotified: true,
            inviteeNotified: true,
          });
          if (updatedProfile) {
            latestProfile = updatedProfile;
          }
        }
      } finally {
        if (!sent) {
          await releaseNotifyLock(latestProfile.telegramId);
        }
      }
    }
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
    claimed: outcome.claimResult.claimed,
    reason: outcome.claimResult.reason,
    referrerName: outcome.claimResult.referrerName,
    profile: latestProfile,
    invitedFriends: outcome.invitedFriends,
    syncStateToken: signSyncStateToken(latestProfile, botToken, outcome.invitedFriends),
  });
}
