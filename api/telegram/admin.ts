import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  adminUpdateUserReferrals,
  claimInitialAdminPassword,
  getAdminAuthStatus,
  getBotToken,
  listAdminUsers,
  loginAdminSession,
  readJsonBody,
  sendJson,
  verifyAdminSessionToken,
} from '../_lib/telegram.js';
import {
  deriveUserGramWallet,
  fetchTonAddressBalance,
  isValidTelegramId,
  sendFromDerivedGramWallet,
} from '../_lib/gramWallet.js';
import {
  deriveUserBnbWallet,
  fetchBnbAddressBalance,
  sendFromDerivedBnbWallet,
} from '../_lib/bnbWallet.js';
import {
  drawChristmasRaffleWinners,
  getAdminRaffleSummary,
} from '../_lib/raffle.js';

export default async function handler(
  req: IncomingMessage & { body?: unknown; url?: string },
  res: ServerResponse
): Promise<void> {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'GET') {
    const authHeader =
      typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined;
    const status = await getAdminAuthStatus({ authHeader });
    sendJson(res, 200, { ok: true, ...status });
    return;
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, { ok: false, error: 'Method not allowed' });
    return;
  }

  const body = await readJsonBody<{
    action?: string;
    password?: string;
    initData?: string;
    query?: string;
    telegramId?: string;
    telegramIds?: string[];
    toAddress?: string;
    amountTon?: number;
    amountBnb?: number;
    sendMax?: boolean;
    totalReferrals?: number;
    weeklyReferrals?: number;
  }>(req);

  const action = typeof body.action === 'string' ? body.action.trim() : '';

  if (action === 'status') {
    const authHeader =
      typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined;
    const status = await getAdminAuthStatus({
      authHeader,
      initData: typeof body.initData === 'string' ? body.initData : undefined,
    });
    sendJson(res, 200, { ok: true, ...status });
    return;
  }

  if (action === 'setup') {
    const result = await claimInitialAdminPassword(
      typeof body.password === 'string' ? body.password : ''
    );
    if (!result.ok) {
      sendJson(res, 400, result);
      return;
    }
    sendJson(res, 200, result);
    return;
  }

  if (action === 'login') {
    const result = await loginAdminSession({
      password: typeof body.password === 'string' ? body.password : undefined,
      initData: typeof body.initData === 'string' ? body.initData : undefined,
    });
    if (!result.ok) {
      sendJson(res, 401, result);
      return;
    }
    sendJson(res, 200, result);
    return;
  }

  const authHeader =
    typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined;
  const session = verifyAdminSessionToken(authHeader);
  if (!session) {
    sendJson(res, 401, { ok: false, error: 'Admin authentication required.' });
    return;
  }

  if (action === 'list_users') {
    const data = await listAdminUsers(typeof body.query === 'string' ? body.query : '');
    sendJson(res, 200, { ok: true, ...data });
    return;
  }

  if (action === 'update_user_referrals') {
    const result = await adminUpdateUserReferrals({
      telegramId: typeof body.telegramId === 'string' ? body.telegramId : '',
      totalReferrals:
        typeof body.totalReferrals === 'number' ? body.totalReferrals : Number(body.totalReferrals),
      weeklyReferrals:
        body.weeklyReferrals === undefined
          ? undefined
          : typeof body.weeklyReferrals === 'number'
            ? body.weeklyReferrals
            : Number(body.weeklyReferrals),
      botToken: getBotToken(),
    });
    if (!result.ok) {
      sendJson(res, 400, result);
      return;
    }
    sendJson(res, 200, result);
    return;
  }

  if (action === 'get_wallet_balance') {
    const telegramId = typeof body.telegramId === 'string' ? body.telegramId.trim() : '';
    if (!isValidTelegramId(telegramId)) {
      sendJson(res, 400, { ok: false, error: 'Invalid Telegram user ID.' });
      return;
    }
    const derived = deriveUserGramWallet(telegramId);
    if (!derived) {
      sendJson(res, 400, {
        ok: false,
        error: 'GRAM_WALLET_MASTER_SECRET is not configured on the server.',
      });
      return;
    }
    const balance = await fetchTonAddressBalance(derived.address);
    sendJson(res, 200, {
      ok: balance.ok,
      telegramId,
      address: derived.address,
      bounceableAddress: derived.bounceableAddress,
      balanceTon: balance.ok ? balance.balanceTon : 0,
      nanotons: balance.ok ? balance.nanotons : '0',
      error: balance.ok ? undefined : balance.error,
    });
    return;
  }

  if (action === 'get_wallets_balances') {
    const rawIds = Array.isArray(body.telegramIds) ? body.telegramIds : [];
    const safeIds = Array.from(
      new Set(
        rawIds
          .map((id) => (typeof id === 'string' ? id.trim() : ''))
          .filter((id) => isValidTelegramId(id))
      )
    ).slice(0, 20);

    const results: Record<
      string,
      { address: string; balanceTon: number; nanotons: string; ok: boolean; error?: string }
    > = {};

    await Promise.all(
      safeIds.map(async (tgId) => {
        const derived = deriveUserGramWallet(tgId);
        if (!derived) {
          results[tgId] = {
            address: '',
            balanceTon: 0,
            nanotons: '0',
            ok: false,
            error: 'Master wallet secret not configured.',
          };
          return;
        }
        const bal = await fetchTonAddressBalance(derived.address);
        results[tgId] = {
          address: derived.address,
          balanceTon: bal.ok ? bal.balanceTon : 0,
          nanotons: bal.ok ? bal.nanotons : '0',
          ok: bal.ok,
          error: bal.ok ? undefined : bal.error,
        };
      })
    );

    sendJson(res, 200, { ok: true, balances: results });
    return;
  }

  if (action === 'reveal_wallet_key') {
    const telegramId = typeof body.telegramId === 'string' ? body.telegramId.trim() : '';
    if (!isValidTelegramId(telegramId)) {
      sendJson(res, 400, { ok: false, error: 'Invalid Telegram user ID.' });
      return;
    }
    const derived = deriveUserGramWallet(telegramId);
    if (!derived) {
      sendJson(res, 400, {
        ok: false,
        error: 'GRAM_WALLET_MASTER_SECRET is not configured on the server.',
      });
      return;
    }
    sendJson(res, 200, {
      ok: true,
      telegramId,
      address: derived.address,
      bounceableAddress: derived.bounceableAddress,
      publicKeyHex: derived.publicKeyHex,
      secretKeyHex: derived.secretKeyHex,
    });
    return;
  }

  if (action === 'withdraw_user_wallet') {
    const telegramId = typeof body.telegramId === 'string' ? body.telegramId.trim() : '';
    if (!isValidTelegramId(telegramId)) {
      sendJson(res, 400, { ok: false, error: 'Invalid Telegram user ID.' });
      return;
    }
    const result = await sendFromDerivedGramWallet({
      telegramId,
      toAddress: typeof body.toAddress === 'string' ? body.toAddress : '',
      amountTon: typeof body.amountTon === 'number' ? body.amountTon : Number(body.amountTon),
      sendMax: Boolean(body.sendMax),
      comment: `Admin transfer tg:${telegramId}`,
    });
    if (!result.ok) {
      sendJson(res, 400, result);
      return;
    }
    sendJson(res, 200, result);
    return;
  }

  if (action === 'get_bnb_wallet_balance') {
    const telegramId = typeof body.telegramId === 'string' ? body.telegramId.trim() : '';
    if (!isValidTelegramId(telegramId)) {
      sendJson(res, 400, { ok: false, error: 'Invalid Telegram user ID.' });
      return;
    }
    const derived = deriveUserBnbWallet(telegramId);
    if (!derived) {
      sendJson(res, 400, {
        ok: false,
        error: 'BNB_WALLET_MASTER_SECRET is not configured on the server.',
      });
      return;
    }
    const balance = await fetchBnbAddressBalance(derived.address);
    sendJson(res, 200, {
      ok: balance.ok,
      telegramId,
      address: derived.address,
      balanceBnb: balance.ok ? balance.balanceBnb : 0,
      wei: balance.ok ? balance.wei : '0',
      estimatedFeeBnb: balance.estimatedFeeBnb,
      error: balance.ok ? undefined : balance.error,
    });
    return;
  }

  if (action === 'get_bnb_wallets_balances') {
    const rawIds = Array.isArray(body.telegramIds) ? body.telegramIds : [];
    const safeIds = Array.from(
      new Set(
        rawIds
          .map((id) => (typeof id === 'string' ? id.trim() : ''))
          .filter((id) => isValidTelegramId(id))
      )
    ).slice(0, 20);

    const results: Record<
      string,
      { address: string; balanceBnb: number; wei: string; ok: boolean; error?: string }
    > = {};

    await Promise.all(
      safeIds.map(async (tgId) => {
        const derived = deriveUserBnbWallet(tgId);
        if (!derived) {
          results[tgId] = {
            address: '',
            balanceBnb: 0,
            wei: '0',
            ok: false,
            error: 'BNB master wallet secret not configured.',
          };
          return;
        }
        const bal = await fetchBnbAddressBalance(derived.address);
        results[tgId] = {
          address: derived.address,
          balanceBnb: bal.ok ? bal.balanceBnb : 0,
          wei: bal.ok ? bal.wei : '0',
          ok: bal.ok,
          error: bal.ok ? undefined : bal.error,
        };
      })
    );

    sendJson(res, 200, { ok: true, balances: results });
    return;
  }

  if (action === 'reveal_bnb_wallet_key') {
    const telegramId = typeof body.telegramId === 'string' ? body.telegramId.trim() : '';
    if (!isValidTelegramId(telegramId)) {
      sendJson(res, 400, { ok: false, error: 'Invalid Telegram user ID.' });
      return;
    }
    const derived = deriveUserBnbWallet(telegramId);
    if (!derived) {
      sendJson(res, 400, {
        ok: false,
        error: 'BNB_WALLET_MASTER_SECRET is not configured on the server.',
      });
      return;
    }
    sendJson(res, 200, {
      ok: true,
      telegramId,
      address: derived.address,
      publicKeyHex: derived.publicKeyHex,
      privateKeyHex: derived.privateKeyHex,
    });
    return;
  }

  if (action === 'withdraw_user_bnb_wallet') {
    const telegramId = typeof body.telegramId === 'string' ? body.telegramId.trim() : '';
    if (!isValidTelegramId(telegramId)) {
      sendJson(res, 400, { ok: false, error: 'Invalid Telegram user ID.' });
      return;
    }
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
    sendJson(res, 200, result);
    return;
  }

  if (action === 'get_raffle_summary') {
    const summary = await getAdminRaffleSummary();
    sendJson(res, 200, { ok: true, ...summary });
    return;
  }

  if (action === 'draw_raffle') {
    const result = await drawChristmasRaffleWinners();
    if (!result.ok) {
      sendJson(res, 400, result);
      return;
    }
    const summary = await getAdminRaffleSummary();
    sendJson(res, 200, {
      ok: true,
      alreadyDrawn: Boolean(result.alreadyDrawn),
      ...summary,
    });
    return;
  }

  sendJson(res, 400, { ok: false, error: 'Unknown admin action.' });
}
