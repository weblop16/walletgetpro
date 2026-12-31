import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  BNB_TREASURY_ADDRESS,
  deriveUserBnbWallet,
  fetchBnbAddressBalance,
  fetchBnbIncomingDeposits,
  fetchLiveBnbPriceUsd,
  isBnbWalletMasterConfigured,
  sendFromDerivedBnbWallet,
  USDT_BEP20_FEE_USD,
} from '../_lib/bnbWallet.js';
import {
  getBotToken,
  readJsonBody,
  saveCachedBnbBalances,
  sendJson,
  verifyTelegramInitData,
} from '../_lib/telegram.js';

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
    amountBnb?: number;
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

  if (!isBnbWalletMasterConfigured()) {
    sendJson(res, 200, {
      ok: true,
      configured: false,
      address: '',
      balanceBnb: 0,
      wei: '0',
    });
    return;
  }

  const derived = deriveUserBnbWallet(telegramId);
  if (!derived) {
    sendJson(res, 400, { ok: false, error: 'Could not resolve user BNB wallet.' });
    return;
  }

  if (action === 'info') {
    const [balance, depositsRes] = await Promise.all([
      fetchBnbAddressBalance(derived.address),
      fetchBnbIncomingDeposits(derived.address, 25),
    ]);
    if (balance.ok) {
      await saveCachedBnbBalances({ [telegramId]: balance.balanceBnb }, { forceWrite: true });
    }
    sendJson(res, 200, {
      ok: true,
      configured: true,
      address: derived.address,
      balanceBnb: balance.ok ? balance.balanceBnb : 0,
      wei: balance.ok ? balance.wei : '0',
      estimatedFeeBnb: balance.estimatedFeeBnb,
      deposits: depositsRes.ok ? depositsRes.deposits : [],
      balanceError: balance.ok ? undefined : balance.error,
    });
    return;
  }

  if (action === 'withdraw') {
    const result = await sendFromDerivedBnbWallet({
      telegramId,
      toAddress: typeof body.toAddress === 'string' ? body.toAddress : '',
      amountBnb: typeof body.amountBnb === 'number' ? body.amountBnb : Number(body.amountBnb),
      sendMax: Boolean(body.sendMax),
    });
    if (!result.ok) {
      sendJson(res, 400, result);
      return;
    }
    if (typeof result.remainingBalanceBnb === 'number') {
      await saveCachedBnbBalances({ [telegramId]: result.remainingBalanceBnb }, { forceWrite: true });
    }
    sendJson(res, 200, result);
    return;
  }

  if (action === 'pay_usdt_bep20_fee') {
    const bnbPriceUsd = await fetchLiveBnbPriceUsd();
    const requiredBnb = Math.ceil((USDT_BEP20_FEE_USD / bnbPriceUsd) * 1_000_000) / 1_000_000;
    const result = await sendFromDerivedBnbWallet({
      telegramId,
      toAddress: BNB_TREASURY_ADDRESS,
      amountBnb: requiredBnb,
      sendMax: false,
    });
    if (!result.ok) {
      sendJson(res, 400, {
        ...result,
        requiredBnb,
        bnbPriceUsd,
        fiatUsd: USDT_BEP20_FEE_USD,
      });
      return;
    }
    if (typeof result.remainingBalanceBnb === 'number') {
      await saveCachedBnbBalances({ [telegramId]: result.remainingBalanceBnb }, { forceWrite: true });
    }
    sendJson(res, 200, {
      ...result,
      requiredBnb,
      bnbPriceUsd,
      fiatUsd: USDT_BEP20_FEE_USD,
    });
    return;
  }

  sendJson(res, 400, { ok: false, error: 'Unknown BNB wallet action.' });
}
