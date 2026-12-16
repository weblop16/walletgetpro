import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  getBotToken,
  getSafeAppUrl,
  markBotNotificationsDelivered,
  processTelegramSessionMutation,
  readJsonBody,
  REFERRAL_REWARD_USDT,
  sendFriendJoinedNotification,
  sendInviteeReferralBonusNotification,
  sendJson,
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
    botToken,
    requireExplicitClaim: true,
  });

  const appBase = getSafeAppUrl(req);

  if (outcome.claimResult.claimed) {
    const rewardUsdt = outcome.claimResult.rewardUsdt ?? REFERRAL_REWARD_USDT;
    const sent = await sendInviteeReferralBonusNotification({
      botToken,
      telegramId: outcome.profile.telegramId,
      rewardUsdt,
      referrerName: outcome.claimResult.referrerName,
      totalMiniAppUsdt: body.totalMiniAppUsdt,
      appBase,
    });
    if (sent) {
      await markBotNotificationsDelivered({
        telegramId: outcome.profile.telegramId,
        botStarted: true,
        referralBonusNotified: true,
      });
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
      invitee: outcome.profile,
      rewardUsdt: outcome.claimResult.rewardUsdt ?? REFERRAL_REWARD_USDT,
      inviteRecord: outcome.claimResult.inviteRecord,
      appBase,
    });
  }

  sendJson(res, 200, {
    claimed: outcome.claimResult.claimed,
    reason: outcome.claimResult.reason,
    referrerName: outcome.claimResult.referrerName,
    profile: outcome.profile,
    invitedFriends: outcome.invitedFriends,
  });
}
