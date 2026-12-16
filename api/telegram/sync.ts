import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  getBotToken,
  getSafeAppUrl,
  markBotNotificationsDelivered,
  processTelegramSessionMutation,
  readJsonBody,
  REFERRAL_REWARD_USDT,
  sendBotStartNotification,
  sendFriendJoinedNotification,
  sendInviteeReferralBonusNotification,
  sendJson,
  sendWelcomeBonusNotification,
  verifyTelegramInitData,
} from '../_lib/telegram.js';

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
    welcomeBonusAmount?: number;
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
    welcomeBonusAmount: body.welcomeBonusAmount,
    hasWallet,
    botToken,
    requireExplicitClaim: false,
  });

  const appBase = getSafeAppUrl(req);
  let botStartedDelivered = Boolean(outcome.profile.botStartedAt);
  let welcomeDelivered = Boolean(outcome.profile.welcomeNotifiedAt);
  let referralBonusDelivered = Boolean(outcome.profile.referralBonusNotifiedAt);

  if (outcome.shouldNotifyBotStart) {
    const sent = await sendBotStartNotification({
      botToken,
      telegramId: outcome.profile.telegramId,
      appBase,
      pendingReferralCode: outcome.pendingReferralCode,
    });
    if (sent) {
      botStartedDelivered = true;
    }
  }

  if (outcome.shouldNotifyWelcomeBonus && outcome.welcomeBonusAmount) {
    const sent = await sendWelcomeBonusNotification({
      botToken,
      telegramId: outcome.profile.telegramId,
      amountUsdt: outcome.welcomeBonusAmount,
      referralBonusUsdt: outcome.referralBonusAmount ?? 0,
      referrerName: outcome.claimResult.referrerName || outcome.profile.referredByName,
      totalMiniAppUsdt: safeTotalUsdt,
      appBase,
    });
    if (sent) {
      welcomeDelivered = true;
      botStartedDelivered = true;
      if ((outcome.referralBonusAmount ?? 0) > 0) {
        referralBonusDelivered = true;
      }
    }
  } else if (outcome.shouldNotifyReferralBonus && outcome.referralBonusAmount) {
    const sent = await sendInviteeReferralBonusNotification({
      botToken,
      telegramId: outcome.profile.telegramId,
      rewardUsdt: outcome.referralBonusAmount,
      referrerName: outcome.claimResult.referrerName || outcome.profile.referredByName,
      totalMiniAppUsdt: safeTotalUsdt,
      appBase,
    });
    if (sent) {
      referralBonusDelivered = true;
      botStartedDelivered = true;
    }
  }

  await markBotNotificationsDelivered({
    telegramId: outcome.profile.telegramId,
    botStarted: botStartedDelivered && !outcome.profile.botStartedAt,
    welcomeNotified: welcomeDelivered && !outcome.profile.welcomeNotifiedAt,
    referralBonusNotified: referralBonusDelivered && !outcome.profile.referralBonusNotifiedAt,
  });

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
    ok: true,
    configured: true,
    profile: outcome.profile,
    invitedFriends: outcome.invitedFriends,
    newlyClaimed: outcome.claimResult.claimed,
    referrerName: outcome.claimResult.referrerName,
    botStarted: botStartedDelivered,
    welcomeNotified: welcomeDelivered,
    referralBonusNotified: referralBonusDelivered,
  });
}
