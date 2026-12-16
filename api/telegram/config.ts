import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  getAppShortName,
  getBotToken,
  getChannelConfig,
  getRedisConfig,
  getSafeAppUrl,
  getTelegramWebhookInfo,
  getWebhookSecret,
  resolveBotUsername,
  sendJson,
} from '../_lib/telegram.js';

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse
): Promise<void> {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  const botToken = getBotToken();
  const botUsername = await resolveBotUsername(botToken);
  const channelCfg = getChannelConfig();
  const checkWebhook = Boolean(req.url && req.url.includes('checkWebhook=1'));
  const webhookInfo = checkWebhook && botToken ? await getTelegramWebhookInfo(botToken) : undefined;

  sendJson(res, 200, {
    botUsername,
    appShortName: getAppShortName(),
    telegramServerAuthEnabled: Boolean(botToken),
    webhookSecretConfigured: Boolean(getWebhookSecret()),
    persistentStoreConfigured: Boolean(getRedisConfig()),
    channelUsername: channelCfg.channelUsername,
    channelUrl: channelCfg.channelUrl,
    channelVerificationEnabled: channelCfg.channelVerificationEnabled,
    appUrl: getSafeAppUrl(req),
    ...(webhookInfo ? { webhookInfo } : {}),
  });
}
