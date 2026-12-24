// Guest page proxy. Hosted Supabase Edge Functions rewrite `text/html` to
// `text/plain`, so the guest receipt page is served here as HTML instead.
// The API keeps the data and the feedback write; this function only forwards.
import type { IncomingMessage, ServerResponse } from 'node:http';

type GuestRequest = IncomingMessage & { query?: Record<string, string | string[]> };

const supabaseUrl = (process.env.VITE_SUPABASE_URL ?? process.env.SUPABASE_URL ?? '')
  .trim()
  .replace(/\/$/, '');

const readBody = (req: IncomingMessage) =>
  new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });

const send = (res: ServerResponse, status: number, body: string, contentType: string) => {
  res.statusCode = status;
  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.end(body);
};

export default async function handler(req: GuestRequest, res: ServerResponse) {
  if (!supabaseUrl) {
    send(res, 500, 'Guest page is not configured.', 'text/plain; charset=utf-8');
    return;
  }

  const raw = req.query?.path;
  const parts = (Array.isArray(raw) ? raw : raw ? [raw] : [])
    .flatMap((part) => String(part).split('/'))
    .filter(Boolean);
  const token = parts[0] ?? '';
  if (!/^[A-Za-z0-9_-]{16,160}$/.test(token)) {
    send(res, 404, 'This link is not valid.', 'text/plain; charset=utf-8');
    return;
  }

  const base = `${supabaseUrl}/functions/v1/api/guest/${encodeURIComponent(token)}`;

  if (parts[1] === 'feedback') {
    if (req.method !== 'POST') {
      send(res, 405, 'Method not allowed.', 'text/plain; charset=utf-8');
      return;
    }
    const body = await readBody(req);
    const upstream = await fetch(`${base}/feedback`, {
      method: 'POST',
      headers: { 'Content-Type': req.headers['content-type'] ?? 'application/json' },
      body,
    });
    send(
      res,
      upstream.status,
      await upstream.text(),
      'application/json; charset=utf-8',
    );
    return;
  }

  if (parts.length > 1) {
    send(res, 404, 'Not found.', 'text/plain; charset=utf-8');
    return;
  }

  const publicPath = `/api/guest/${token}`;
  const upstream = await fetch(base, {
    headers: { 'X-Guest-Public-Path': publicPath },
  });
  send(
    res,
    upstream.status,
    await upstream.text(),
    'text/html; charset=utf-8',
  );
}
