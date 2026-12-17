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

const SIMPLE_UA_HEADERS = {
  Accept: 'application/json',
  'User-Agent': 'Mozilla/5.0',
};

async function fetchWisePair(targetCurrency) {
  const url = `https://wise.com/rates/live?source=USD&target=${targetCurrency}`;
  const res = await fetch(url, {
    cache: 'no-store',
    headers: SIMPLE_UA_HEADERS,
    signal: AbortSignal.timeout(5000),
  });

  if (!res.ok) {
    throw new Error(`Wise USD-${targetCurrency} HTTP ${res.status}`);
  }

  const json = await res.json();
  const price = Number(json?.value);
  if (!Number.isFinite(price) || price <= 0) {
    throw new Error(`Wise USD-${targetCurrency} invalid value`);
  }

  const timeMs = Number(json?.time);
  const timestamp =
    Number.isFinite(timeMs) && timeMs > 1_000_000_000
      ? String(Math.floor(timeMs / 1000))
      : String(Math.floor(Date.now() / 1000));

  return {
    bid: String(price),
    ask: String(price),
    mid: String(price),
    pctChange: '0',
    timestamp,
    source: 'wise',
  };
}

async function fetchYahooPair(symbol, host = 'query2.finance.yahoo.com') {
  const url = `https://${host}/v8/finance/chart/${symbol}?interval=1m&range=1d`;

  const res = await fetch(url, {
    cache: 'no-store',
    headers: SIMPLE_UA_HEADERS,
    signal: AbortSignal.timeout(5000),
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
  // Nível 1 (Primário): Wise Live Mid-Market (tempo real, DYNAMIC, sem cache e sem 429)
  const [wiseBrlRes, wiseArsRes] = await Promise.allSettled([
    fetchWisePair('BRL'),
    fetchWisePair('ARS'),
  ]);

  let USDBRL = wiseBrlRes.status === 'fulfilled' ? wiseBrlRes.value : null;
  let USDARS = wiseArsRes.status === 'fulfilled' ? wiseArsRes.value : null;

  // Nível 2 (Backup em tempo real): Yahoo Finance em hosts separados (query2 / query1)
  if (!USDBRL || !USDARS) {
    const yahooCalls = [];
    if (!USDBRL) {
      yahooCalls.push(
        fetchYahooPair('BRL=X', 'query2.finance.yahoo.com').then((v) => {
          USDBRL = v;
        })
      );
    }
    if (!USDARS) {
      yahooCalls.push(
        fetchYahooPair('ARS=X', 'query1.finance.yahoo.com').then((v) => {
          USDARS = v;
        })
      );
    }
    await Promise.allSettled(yahooCalls);
  }

  // Nível 3 (Fallback secundário): AwesomeAPI (usando mid-market)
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
    const provider = USDBRL?.source || USDARS?.source || 'awesomeapi';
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

  // Nível 4 (Último recurso): open.er-api.com (atualização diária)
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
