/**
 * Proxy do histórico de cotações Pix (ComparaPix `/api/history/sql`).
 * A API original só libera CORS para comparapix.ar, por isso passamos pelo Netlify.
 * Repassa apenas parâmetros conhecidos (whitelist) para evitar abuso.
 */
const UPSTREAM = 'https://api.comparapix.ar/api/history/sql';
const ALLOWED_SYMBOLS = new Set(['BRLARS', 'BRLUSD', 'BRLUSDT']);
const MAX_LIMIT = 5000;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept',
};

function json(statusCode, body, extraHeaders = {}) {
  return {
    statusCode,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json; charset=utf-8',
      ...extraHeaders,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  };
}

export const handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: CORS_HEADERS, body: '' };
  }

  const q = event.queryStringParameters || {};
  const symbol = String(q.symbol || 'BRLARS').toUpperCase();
  if (!ALLOWED_SYMBOLS.has(symbol)) {
    return json(400, { error: 'Invalid symbol' });
  }

  const now = Date.now();
  const to = Number.parseInt(q.to, 10) || now;
  const from = Number.parseInt(q.from, 10) || now - 7 * 864e5;
  const limit = Math.min(Math.max(Number.parseInt(q.limit, 10) || 1000, 1), MAX_LIMIT);
  const provider = typeof q.provider === 'string' && /^[a-z0-9-]{1,40}$/.test(q.provider)
    ? q.provider
    : null;

  const url = new URL(UPSTREAM);
  url.searchParams.set('symbol', symbol);
  url.searchParams.set('from', String(from));
  url.searchParams.set('to', String(to));
  url.searchParams.set('limit', String(limit));
  url.searchParams.set('orderDir', 'DESC');
  if (provider) url.searchParams.set('provider', provider);

  try {
    const res = await fetch(url.toString(), {
      headers: {
        Accept: 'application/json',
        Origin: 'https://comparapix.ar',
        Referer: 'https://comparapix.ar/historico/',
        'User-Agent': 'PesoPix-Calculadora/1.0',
      },
      signal: AbortSignal.timeout(9000),
    });

    if (!res.ok) {
      return json(502, { error: `Upstream history HTTP ${res.status}` });
    }

    const body = await res.text();
    // Histórico muda a cada ~30 min: cache curto no CDN é seguro e alivia a API de origem
    return json(200, body, { 'Cache-Control': 'public, max-age=120' });
  } catch (err) {
    return json(502, {
      error: 'Failed to reach upstream history service',
      details: err instanceof Error ? err.message : String(err),
    });
  }
};
