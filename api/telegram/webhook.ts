import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  buildStartBotMessage,
  callTelegramBotApi,
  getBotToken,
  getSafeAppUrl,
  getWebhookSecret,
  readJsonBody,
  recordBotStartReferral,
  REFERRAL_CODE_REGEX,
  sendJson,
} from '../_lib/telegram.js';

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse
): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false });
    return;
  }

  const webhookSecret = getWebhookSecret();
  if (webhookSecret) {
    const provided = String(req.headers['x-telegram-bot-api-secret-token'] || '');
    const a = Buffer.from(provided, 'utf8');
    const b = Buffer.from(webhookSecret, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      console.warn('Telegram webhook rejected (401): missing or mismatched secret token header.');
      sendJson(res, 401, { ok: false });
      return;
    }
  }

  const botToken = getBotToken();
  const update = await readJsonBody<{
    message?: {
      chat?: { id?: number };
      from?: { id?: number; first_name?: string; last_name?: string; username?: string };
      text?: string;
    };
  }>(req);

  const msg = update.message;
  if (botToken && msg?.chat?.id && typeof msg.text === 'string') {
    const text = msg.text.trim();
    if (/^\/start(?:@\S+)?(?:\s|$)/i.test(text)) {
      const payload = text.replace(/^\/start(?:@\S+)?\s*/i, '').trim();
      const validRef = REFERRAL_CODE_REGEX.test(payload) ? payload : '';

      if (validRef && msg.from?.id) {
        await recordBotStartReferral({
          telegramId: msg.from.id,
          firstName: msg.from.first_name,
          lastName: msg.from.last_name,
          username: msg.from.username,
          referralCode: validRef,
        });
      }

      const appBase = getSafeAppUrl(req);
      const webAppUrl = validRef
        ? `${appBase}/?startapp=${encodeURIComponent(validRef)}`
        : appBase;

      const messagePayload: Record<string, unknown> = {
        chat_id: msg.chat.id,
        text: buildStartBotMessage(),
        parse_mode: 'HTML',
      };
      if (webAppUrl.startsWith('https://')) {
        messagePayload.reply_markup = {
          inline_keyboard: [
            [
              {
                text: '💎 Open Wallet',
                web_app: { url: webAppUrl },
              },
            ],
          ],
        };
      }

      await callTelegramBotApi(botToken, 'sendMessage', messagePayload);
    }
  }

  sendJson(res, 200, { ok: true });
}
