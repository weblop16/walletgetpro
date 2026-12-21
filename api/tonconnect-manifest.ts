import type { IncomingMessage, ServerResponse } from 'node:http';
import { getSafeAppUrl } from './_lib/telegram.js';

export default function handler(req: IncomingMessage, res: ServerResponse): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.statusCode = 405;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'Method not allowed' }));
    return;
  }

  const origin = getSafeAppUrl(req);
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300');
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  res.end(
    JSON.stringify({
      url: origin,
      name: 'AI Wallet',
      iconUrl: `${origin}/ai-wallet-logo.png`,
    })
  );
}
