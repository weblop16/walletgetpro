import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  CHANNEL_TASK_REWARD_USDT,
  claimTelegramChannelTask,
  getBotToken,
  readJsonBody,
  sendJson,
  verifyTelegramInitData,
} from '../_lib/telegram.js';

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse
): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, claimed: false, reason: 'Method not allowed' });
    return;
  }

  const botToken = getBotToken();
  if (!botToken) {
    sendJson(res, 503, {
      ok: false,
      configured: false,
      isMember: false,
      claimed: false,
      alreadyClaimed: false,
      rewardUsdt: CHANNEL_TASK_REWARD_USDT,
      reason: 'TELEGRAM_BOT_TOKEN is not configured on the server.',
    });
    return;
  }

  const body = await readJsonBody<{
    initData?: string;
    syncStateToken?: string;
  }>(req);
  const verified = verifyTelegramInitData(body.initData || '', botToken);
  if (!verified) {
    sendJson(res, 401, {
      ok: false,
      configured: true,
      isMember: false,
      claimed: false,
      alreadyClaimed: false,
      rewardUsdt: CHANNEL_TASK_REWARD_USDT,
      reason: 'Open inside Telegram to verify your channel membership.',
    });
    return;
  }

  const result = await claimTelegramChannelTask({
    verifiedUser: verified.user,
    syncStateToken: body.syncStateToken,
    botToken,
  });

  sendJson(res, 200, result);
}
