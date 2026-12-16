import type { IncomingMessage, ServerResponse } from 'node:http';
import { getSafeAppUrl } from './_lib/telegram.js';

function resolveRequestOrigin(req: IncomingMessage): string {
  const hostRaw = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim();
  const protoRaw = String(req.headers['x-forwarded-proto'] || 'https')
    .split(',')[0]
    .trim();
  const safeProto = protoRaw === 'http' ? 'http' : 'https';
  if (hostRaw && /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(hostRaw)) {
    return `${safeProto}://${hostRaw}`;
  }
  return getSafeAppUrl(req);
}

export default function handler(req: IncomingMessage, res: ServerResponse): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== 'GET') {
    res.statusCode = 405;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'Method not allowed' }));
    return;
  }

  const origin = resolveRequestOrigin(req);
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.end(
    JSON.stringify({
      url: origin,
      name: 'AI Wallet',
      iconUrl: `${origin}/ai-wallet-logo.png`,
    })
  );
}
