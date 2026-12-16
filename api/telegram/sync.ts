import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  getBotToken,
  getSafeAppUrl,
  processTelegramSessionMutation,
  readJsonBody,
  REFERRAL_REWARD_USDT,
  sendFriendJoinedNotification,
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
  const outcome = await processTelegramSessionMutation({
    verifiedUser: verified.user,
    candidateCode,
    inviteProof: body.inviteProof,
    welcomeBonusAmount: body.welcomeBonusAmount,
    botToken,
    requireExplicitClaim: false,
  });

  const appBase = getSafeAppUrl(req);

  if (outcome.shouldNotifyWelcomeBonus && outcome.welcomeBonusAmount) {
    await sendWelcomeBonusNotification({
      botToken,
      telegramId: outcome.profile.telegramId,
      amountUsdt: outcome.welcomeBonusAmount,
      appBase,
    });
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
    ok: true,
    configured: true,
    profile: outcome.profile,
    invitedFriends: outcome.invitedFriends,
    newlyClaimed: outcome.claimResult.claimed,
    referrerName: outcome.claimResult.referrerName,
  });
}
