import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  enterChristmasRaffle,
  getChristmasRaffleState,
} from '../_lib/raffle.js';
import {
  getBotToken,
  readJsonBody,
  sendJson,
  verifyTelegramInitData,
} from '../_lib/telegram.js';

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse
): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'GET') {
    const state = await getChristmasRaffleState();
    sendJson(res, 200, { ok: true, ...state });
    return;
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'Method not allowed' });
    return;
  }

  const body = await readJsonBody<{
    action?: string;
    initData?: string;
  }>(req);

  const action = typeof body.action === 'string' ? body.action.trim() : 'status';
  const initData = typeof body.initData === 'string' ? body.initData : '';
  const botToken = getBotToken();
  const verified = initData && botToken ? verifyTelegramInitData(initData, botToken) : null;

  if (action === 'enter') {
    if (!botToken) {
      sendJson(res, 503, {
        ok: false,
        error: 'Telegram server authentication is not configured.',
      });
      return;
    }
    if (!verified) {
      sendJson(res, 401, {
        ok: false,
        error: 'Open inside Telegram to verify your personal GRAM deposit and enter the raffle.',
      });
      return;
    }

    const result = await enterChristmasRaffle({
      telegramId: String(verified.user.id),
      displayName: verified.user.displayName,
      handle: verified.user.handle,
    });

    if (!result.ok) {
      sendJson(res, 400, {
        ok: false,
        error: result.error,
        removedTickets: result.removedTickets ?? 0,
        entryRemoved: Boolean(result.entryRemoved),
        ...result.state,
      });
      return;
    }

    sendJson(res, 200, {
      ok: true,
      alreadyEntered: Boolean(result.alreadyEntered),
      addedTickets: result.addedTickets ?? 0,
      removedTickets: result.removedTickets ?? 0,
      entryRemoved: Boolean(result.entryRemoved),
      ...result.state,
    });
    return;
  }

  const state = await getChristmasRaffleState({
    telegramId: verified ? String(verified.user.id) : undefined,
  });
  sendJson(res, 200, { ok: true, ...state });
}
