const SOURCES = {
  comparapix: {
    url: 'https://api.comparapix.ar/quotes',
    fallbackUrl: 'https://criptoya.com/api/pix',
    headers: {
      Accept: 'application/json',
      Origin: 'https://comparapix.ar',
      Referer: 'https://comparapix.ar/',
      'User-Agent': 'PesoPix-Calculadora/1.0',
    },
  },
  comparadolar: {
    url: 'https://api.comparadolar.ar/usd',
    headers: {
      Accept: 'application/json',
      'User-Agent': 'PesoPix-Calculadora/1.0',
    },
  },
  usdbrl: {
    url: 'https://economia.awesomeapi.com.br/json/last/USD-BRL,USD-ARS',
    fallbackUrl: 'https://open.er-api.com/v6/latest/USD',
    headers: {
      Accept: 'application/json',
      'User-Agent': 'PesoPix-Calculadora/1.0',
    },
  },
};

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept',
};

const NO_CACHE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
  'CDN-Cache-Control': 'no-store',
  'Netlify-CDN-Cache-Control': 'no-store',
  Pragma: 'no-cache',
};

const YAHOO_HEADERS = {
  Accept: 'application/json',
  'User-Agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
};

async function fetchYahooPair(symbol) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?interval=1m&range=1d`;

  const res = await fetch(url, {
    cache: 'no-store',
    headers: YAHOO_HEADERS,
    signal: AbortSignal.timeout(5500),
  });

  if (!res.ok) {
    throw new Error(`Yahoo ${symbol} HTTP ${res.status}`);
  }

  const json = await res.json();
  const meta = json?.chart?.result?.[0]?.meta;
  const price = Number(meta?.regularMarketPrice);

  if (!Number.isFinite(price) || price <= 0) {
    throw new Error(`Yahoo ${symbol} invalid price`);
  }

  const prevClose = Number(meta?.chartPreviousClose ?? meta?.previousClose ?? 0);
  const pctChange =
    Number.isFinite(prevClose) && prevClose > 0
      ? ((price - prevClose) / prevClose) * 100
      : 0;
  const marketTimeSec = Number(meta?.regularMarketTime);
  const timestamp =
    Number.isFinite(marketTimeSec) && marketTimeSec > 0
      ? String(Math.floor(marketTimeSec))
      : String(Math.floor(Date.now() / 1000));

  return {
    bid: String(price),
    ask: String(price),
    mid: String(price),
    pctChange: pctChange.toFixed(4),
    timestamp,
    source: 'yahoo',
  };
}

async function handleSpotUsdBrlArs() {
  const [brlRes, arsRes] = await Promise.allSettled([
    fetchYahooPair('BRL=X'),
    fetchYahooPair('ARS=X'),
  ]);

  let USDBRL = brlRes.status === 'fulfilled' ? brlRes.value : null;
  let USDARS = arsRes.status === 'fulfilled' ? arsRes.value : null;

  // Se algum par falhou no Yahoo Finance, completa com AwesomeAPI (usando mid-market)
  if (!USDBRL || !USDARS) {
    try {
      const awRes = await fetch(SOURCES.usdbrl.url, {
        cache: 'no-store',
        headers: SOURCES.usdbrl.headers,
        signal: AbortSignal.timeout(5500),
      });
      if (awRes.ok) {
        const awData = await awRes.json();
        if (!USDBRL && awData?.USDBRL?.bid) {
          const bid = Number.parseFloat(awData.USDBRL.bid);
          const ask = Number.parseFloat(awData.USDBRL.ask || awData.USDBRL.bid);
          const mid = Number.isFinite(ask) ? (bid + ask) / 2 : bid;
          USDBRL = {
            bid: String(bid),
            ask: String(Number.isFinite(ask) ? ask : bid),
            mid: String(mid),
            pctChange: awData.USDBRL.pctChange || '0',
            timestamp: awData.USDBRL.timestamp || String(Math.floor(Date.now() / 1000)),
            source: 'awesomeapi',
          };
        }
        if (!USDARS && awData?.USDARS?.bid) {
          const bid = Number.parseFloat(awData.USDARS.bid);
          const ask = Number.parseFloat(awData.USDARS.ask || awData.USDARS.bid);
          const mid = Number.isFinite(ask) ? (bid + ask) / 2 : bid;
          USDARS = {
            bid: String(bid),
            ask: String(Number.isFinite(ask) ? ask : bid),
            mid: String(mid),
            pctChange: awData.USDARS.pctChange || '0',
            timestamp: awData.USDARS.timestamp || String(Math.floor(Date.now() / 1000)),
            source: 'awesomeapi',
          };
        }
      }
    } catch {
      // Segue para fallback de emergência se necessário
    }
  }

  if (USDBRL || USDARS) {
    const provider =
      USDBRL?.source === 'yahoo' || USDARS?.source === 'yahoo'
        ? 'yahoo'
        : 'awesomeapi';
    return {
      statusCode: 200,
      headers: {
        ...CORS_HEADERS,
        ...NO_CACHE_HEADERS,
        'Content-Type': 'application/json; charset=utf-8',
        'X-Upstream-Source': `usdbrl-${provider}`,
      },
      body: JSON.stringify({
        provider,
        ...(USDBRL ? { USDBRL } : {}),
        ...(USDARS ? { USDARS } : {}),
      }),
    };
  }

  // Último recurso: open.er-api.com (atualização diária)
  try {
    const fbRes = await fetch(SOURCES.usdbrl.fallbackUrl, {
      cache: 'no-store',
      headers: SOURCES.usdbrl.headers,
      signal: AbortSignal.timeout(6000),
    });
    if (fbRes.ok) {
      const fbBody = await fbRes.text();
      return {
        statusCode: 200,
        headers: {
          ...CORS_HEADERS,
          ...NO_CACHE_HEADERS,
          'Content-Type': 'application/json; charset=utf-8',
          'X-Upstream-Source': 'usdbrl-er-api',
        },
        body: fbBody,
      };
    }
  } catch {
    // Retorna 502 abaixo
  }

  return {
    statusCode: 502,
    headers: { ...CORS_HEADERS, ...NO_CACHE_HEADERS, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      error: 'Failed to reach upstream spot FX services',
    }),
  };
}

export const handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') {
    return {
      statusCode: 204,
      headers: CORS_HEADERS,
      body: '',
    };
  }

  const sourceKey = event.queryStringParameters?.source || 'comparapix';

  if (sourceKey === 'usdbrl') {
    return handleSpotUsdBrlArs();
  }

  const target = SOURCES[sourceKey];

  if (!target) {
    return {
      statusCode: 400,
      headers: { ...CORS_HEADERS, ...NO_CACHE_HEADERS, 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: 'Invalid source parameter' }),
    };
  }

  try {
    const res = await fetch(target.url, {
      cache: 'no-store',
      headers: target.headers,
      signal: AbortSignal.timeout(7000),
    });

    if (!res.ok) {
      throw new Error(`Upstream ${sourceKey} HTTP ${res.status}`);
    }

    const bodyText = await res.text();
    return {
      statusCode: 200,
      headers: {
        ...CORS_HEADERS,
        ...NO_CACHE_HEADERS,
        'Content-Type': 'application/json; charset=utf-8',
        'X-Upstream-Source': sourceKey,
      },
      body: bodyText,
    };
  } catch (primaryErr) {
    if (target.fallbackUrl) {
      try {
        const fbRes = await fetch(target.fallbackUrl, {
          cache: 'no-store',
          headers: target.headers,
          signal: AbortSignal.timeout(7000),
        });
        if (fbRes.ok) {
          const fbBody = await fbRes.text();
          return {
            statusCode: 200,
            headers: {
              ...CORS_HEADERS,
              ...NO_CACHE_HEADERS,
              'Content-Type': 'application/json; charset=utf-8',
              'X-Upstream-Source': `${sourceKey}-fallback`,
            },
            body: fbBody,
          };
        }
      } catch {
        // Ignore fallback error and return primary 502 below
      }
    }

    return {
      statusCode: 502,
      headers: { ...CORS_HEADERS, ...NO_CACHE_HEADERS, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        error: 'Failed to reach upstream quote service',
        details: primaryErr instanceof Error ? primaryErr.message : String(primaryErr),
      }),
    };
  }
};
