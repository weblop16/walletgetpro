import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  deriveUserGramWallet,
  fetchLiveGramPriceUsd,
  fetchTonAddressBalance,
  fetchTonIncomingDeposits,
  GRAM_TREASURY_ADDRESS,
  isGramWalletMasterConfigured,
  sendFromDerivedGramWallet,
  USDT_EARLY_ACCESS_USD,
} from '../_lib/gramWallet.js';
import {
  getBotToken,
  readJsonBody,
  saveCachedGramBalances,
  sendJson,
  verifyTelegramInitData,
} from '../_lib/telegram.js';
import { syncUserRaffleEntryWithBalance } from '../_lib/raffle.js';

export default async function handler(
  req: IncomingMessage & { body?: unknown },
  res: ServerResponse
): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'Method not allowed' });
    return;
  }

  const botToken = getBotToken();
  if (!botToken) {
    sendJson(res, 503, {
      ok: false,
      error: 'Telegram server authentication is not configured.',
    });
    return;
  }

  const body = await readJsonBody<{
    action?: string;
    initData?: string;
    toAddress?: string;
    amountTon?: number;
    sendMax?: boolean;
  }>(req);

  const verified = verifyTelegramInitData(body.initData || '', botToken);
  if (!verified) {
    sendJson(res, 401, {
      ok: false,
      error: 'Invalid or expired Telegram session.',
    });
    return;
  }

  const telegramId = String(verified.user.id);
  const action = typeof body.action === 'string' ? body.action.trim() : '';

  if (!isGramWalletMasterConfigured()) {
    sendJson(res, 200, {
      ok: true,
      configured: false,
      address: '',
      balanceTon: 0,
      nanotons: '0',
    });
    return;
  }

  const derived = deriveUserGramWallet(telegramId);
  if (!derived) {
    sendJson(res, 400, { ok: false, error: 'Could not resolve user GRAM wallet.' });
    return;
  }

  if (action === 'info') {
    const [balance, depositsRes] = await Promise.all([
      fetchTonAddressBalance(derived.address),
      fetchTonIncomingDeposits(derived.address, 25),
    ]);
    if (balance.ok) {
      void saveCachedGramBalances({ [telegramId]: balance.balanceTon });
      void syncUserRaffleEntryWithBalance({
        telegramId,
        currentBalanceGram: balance.balanceTon,
        depositAddress: derived.address,
      }).catch(() => {});
    }
    sendJson(res, 200, {
      ok: true,
      configured: true,
      address: derived.address,
      balanceTon: balance.ok ? balance.balanceTon : 0,
      nanotons: balance.ok ? balance.nanotons : '0',
      deposits: depositsRes.ok ? depositsRes.deposits : [],
      balanceError: balance.ok ? undefined : balance.error,
    });
    return;
  }

  if (action === 'withdraw') {
    const result = await sendFromDerivedGramWallet({
      telegramId,
      toAddress: typeof body.toAddress === 'string' ? body.toAddress : '',
      amountTon: typeof body.amountTon === 'number' ? body.amountTon : Number(body.amountTon),
      sendMax: Boolean(body.sendMax),
      comment: 'AI Wallet withdrawal',
    });
    if (!result.ok) {
      sendJson(res, 400, result);
      return;
    }
    if (typeof result.remainingBalanceTon === 'number') {
      void saveCachedGramBalances({ [telegramId]: result.remainingBalanceTon });
      await syncUserRaffleEntryWithBalance({
        telegramId,
        currentBalanceGram: result.remainingBalanceTon,
        depositAddress: derived.address,
      }).catch(() => {});
    }
    sendJson(res, 200, result);
    return;
  }

  if (action === 'pay_early_access') {
    const gramPriceUsd = await fetchLiveGramPriceUsd();
    const requiredGram = Math.ceil((USDT_EARLY_ACCESS_USD / gramPriceUsd) * 10000) / 10000;
    const result = await sendFromDerivedGramWallet({
      telegramId,
      toAddress: GRAM_TREASURY_ADDRESS,
      amountTon: requiredGram,
      sendMax: false,
      comment: `USDT Early Access tg:${telegramId}`,
    });
    if (!result.ok) {
      sendJson(res, 400, { ...result, requiredGram, gramPriceUsd });
      return;
    }
    if (typeof result.remainingBalanceTon === 'number') {
      void saveCachedGramBalances({ [telegramId]: result.remainingBalanceTon });
      await syncUserRaffleEntryWithBalance({
        telegramId,
        currentBalanceGram: result.remainingBalanceTon,
        depositAddress: derived.address,
      }).catch(() => {});
    }
    sendJson(res, 200, {
      ...result,
      requiredGram,
      gramPriceUsd,
      fiatUsd: USDT_EARLY_ACCESS_USD,
    });
    return;
  }

  sendJson(res, 400, { ok: false, error: 'Unknown GRAM wallet action.' });
}
