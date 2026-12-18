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

  sendJson(res, 400, { ok: false, error: 'Unknown admin action.' });
}
