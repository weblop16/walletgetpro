import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  getBotToken,
  getSafeAppUrl,
  getWeeklyLeaderboardState,
  readJsonBody,
  sendJson,
  verifyTelegramInitData,
} from '../_lib/telegram.js';

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse
): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'Method not allowed' });
    return;
  }

  const botToken = getBotToken();
  const appBase = getSafeAppUrl(req);
  let currentTgId: string | null = null;

  if (req.method === 'POST') {
    const body = await readJsonBody<{ initData?: string }>(req);
    if (body.initData && botToken) {
      const verified = verifyTelegramInitData(body.initData, botToken);
      if (verified) {
        currentTgId = String(verified.user.id);
      }
    }
  }

  const leaderboard = await getWeeklyLeaderboardState({
    currentTgId,
    botToken,
    appBase,
  });

  sendJson(res, 200, {
    ok: true,
    ...leaderboard,
  });
}
