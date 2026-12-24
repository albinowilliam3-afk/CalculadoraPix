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
    url: 'https://economia.awesomeapi.com.br/json/last/USD-BRL,USD-ARS,EUR-USD',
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

/**
 * Nível 1 (Primário): TradingView Scanner FX_IDC (ICE Data Services)
 * Mesma provedora de dados interbancários (ICE) usada pelo Google Finance.
 * Roda em CloudFront (sem bloqueio Cloudflare de AWS Lambda) e retorna USD/BRL + USD/ARS em 1 único request.
 */
async function fetchTradingViewFxIdc() {
  const res = await fetch('https://scanner.tradingview.com/forex/scan', {
    method: 'POST',
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'User-Agent': 'Mozilla/5.0',
    },
    body: JSON.stringify({
      symbols: { tickers: ['FX_IDC:USDBRL', 'FX_IDC:USDARS', 'FX_IDC:EURUSD'] },
      columns: ['close', 'change', 'bid', 'ask'],
    }),
    signal: AbortSignal.timeout(5000),
  });

  if (!res.ok) {
    throw new Error(`TradingView FX_IDC HTTP ${res.status}`);
  }

  const json = await res.json();
  const rows = Array.isArray(json?.data) ? json.data : [];
  const nowSec = String(Math.floor(Date.now() / 1000));

  let USDBRL = null;
  let USDARS = null;
  let EURUSD = null;

  for (const row of rows) {
    const [close, change, bid, ask] = Array.isArray(row?.d) ? row.d : [];
    const closeNum = Number(close);
    const bidNum = Number(bid);
    const askNum = Number(ask);
    const pctNum = Number(change);

    const mid =
      Number.isFinite(closeNum) && closeNum > 0
        ? closeNum
        : Number.isFinite(bidNum) && Number.isFinite(askNum) && bidNum > 0 && askNum > 0
          ? (bidNum + askNum) / 2
          : NaN;

    if (!Number.isFinite(mid) || mid <= 0) continue;

    const quote = {
      bid: String(Number.isFinite(bidNum) && bidNum > 0 ? bidNum : mid),
      ask: String(Number.isFinite(askNum) && askNum > 0 ? askNum : mid),
      mid: String(mid),
      pctChange: Number.isFinite(pctNum) ? pctNum.toFixed(4) : '0',
      timestamp: nowSec,
      source: 'fx-idc',
    };

    if (row.s === 'FX_IDC:USDBRL' && mid > 1) {
      USDBRL = quote;
    } else if (row.s === 'FX_IDC:USDARS' && mid > 100) {
      USDARS = quote;
    } else if (row.s === 'FX_IDC:EURUSD' && mid > 0.5 && mid < 2.5) {
      EURUSD = quote;
    }
  }

  return { USDBRL, USDARS, EURUSD };
}

/**
 * Nível 2 (Backup em tempo real): Yahoo Finance Spark (1 único request para BRL=X, ARS=X e EURUSD=X)
 */
async function fetchYahooSpark() {
  const res = await fetch(
    'https://query2.finance.yahoo.com/v8/finance/spark?symbols=BRL=X,ARS=X,EURUSD=X&range=1d&interval=1m',
    {
      cache: 'no-store',
      headers: SIMPLE_UA_HEADERS,
      signal: AbortSignal.timeout(5000),
    }
  );

  if (!res.ok) {
    throw new Error(`Yahoo Spark HTTP ${res.status}`);
  }

  const json = await res.json();

  const extract = (entry, minValid, maxValid = Infinity) => {
    if (!entry || !Array.isArray(entry.close)) return null;
    // Pega o último valor numérico não-nulo do array close
    let lastPrice = NaN;
    let lastTs = 0;
    for (let i = entry.close.length - 1; i >= 0; i--) {
      const val = Number(entry.close[i]);
      if (Number.isFinite(val) && val > minValid && val < maxValid) {
        lastPrice = val;
        lastTs = Number(entry.timestamp?.[i] || 0);
        break;
      }
    }
    if (!Number.isFinite(lastPrice) || lastPrice <= minValid || lastPrice >= maxValid) return null;

    const prevClose = Number(entry.chartPreviousClose ?? entry.previousClose ?? 0);
    const pctChange =
      Number.isFinite(prevClose) && prevClose > 0
        ? ((lastPrice - prevClose) / prevClose) * 100
        : 0;
    const ts =
      Number.isFinite(lastTs) && lastTs > 1_000_000_000
        ? String(Math.floor(lastTs))
        : String(Math.floor(Date.now() / 1000));

    return {
      bid: String(lastPrice),
      ask: String(lastPrice),
      mid: String(lastPrice),
      pctChange: pctChange.toFixed(4),
      timestamp: ts,
      source: 'yahoo',
    };
  };

  return {
    USDBRL: extract(json?.['BRL=X'], 1),
    USDARS: extract(json?.['ARS=X'], 100),
    EURUSD: extract(json?.['EURUSD=X'], 0.5, 2.5),
  };
}

/**
 * Nível 3 (Backup em tempo real): Wise Live Mid-Market
 */
async function fetchWisePair(sourceCurrency, targetCurrency) {
  const url = `https://wise.com/rates/live?source=${sourceCurrency}&target=${targetCurrency}`;
  const res = await fetch(url, {
    cache: 'no-store',
    headers: SIMPLE_UA_HEADERS,
    signal: AbortSignal.timeout(4500),
  });

  if (!res.ok) {
    throw new Error(`Wise ${sourceCurrency}-${targetCurrency} HTTP ${res.status}`);
  }

  const json = await res.json();
  const price = Number(json?.value);
  if (!Number.isFinite(price) || price <= 0) {
    throw new Error(`Wise ${sourceCurrency}-${targetCurrency} invalid value`);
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

async function handleSpotUsdBrlArs() {
  let USDBRL = null;
  let USDARS = null;
  let EURUSD = null;

  // Nível 1: TradingView FX_IDC (ICE Data Services — mesma fonte do Google Finance)
  try {
    const tv = await fetchTradingViewFxIdc();
    USDBRL = tv.USDBRL;
    USDARS = tv.USDARS;
    EURUSD = tv.EURUSD;
  } catch {
    // Segue para Nível 2
  }

  // Nível 2: Yahoo Finance Spark (1 request para BRL=X, ARS=X e EURUSD=X)
  if (!USDBRL || !USDARS || !EURUSD) {
    try {
      const yh = await fetchYahooSpark();
      if (!USDBRL && yh.USDBRL) USDBRL = yh.USDBRL;
      if (!USDARS && yh.USDARS) USDARS = yh.USDARS;
      if (!EURUSD && yh.EURUSD) EURUSD = yh.EURUSD;
    } catch {
      // Segue para Nível 3
    }
  }

  // Nível 3: Wise Live Mid-Market
  if (!USDBRL || !USDARS || !EURUSD) {
    const calls = [];
    if (!USDBRL) {
      calls.push(
        fetchWisePair('USD', 'BRL').then((v) => {
          USDBRL = v;
        })
      );
    }
    if (!USDARS) {
      calls.push(
        fetchWisePair('USD', 'ARS').then((v) => {
          USDARS = v;
        })
      );
    }
    if (!EURUSD) {
      calls.push(
        fetchWisePair('EUR', 'USD').then((v) => {
          EURUSD = v;
        })
      );
    }
    await Promise.allSettled(calls);
  }

  // Nível 4: AwesomeAPI (fallback secundário caso todas as fontes real-time falhem)
  if (!USDBRL || !USDARS || !EURUSD) {
    try {
      const awRes = await fetch(SOURCES.usdbrl.url, {
        cache: 'no-store',
        headers: SOURCES.usdbrl.headers,
        signal: AbortSignal.timeout(5000),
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
        if (!EURUSD && awData?.EURUSD?.bid) {
          const bid = Number.parseFloat(awData.EURUSD.bid);
          const ask = Number.parseFloat(awData.EURUSD.ask || awData.EURUSD.bid);
          const mid = Number.isFinite(ask) ? (bid + ask) / 2 : bid;
          if (Number.isFinite(mid) && mid > 0.5 && mid < 2.5) {
            EURUSD = {
              bid: String(bid),
              ask: String(Number.isFinite(ask) ? ask : bid),
              mid: String(mid),
              pctChange: awData.EURUSD.pctChange || '0',
              timestamp: awData.EURUSD.timestamp || String(Math.floor(Date.now() / 1000)),
              source: 'awesomeapi',
            };
          }
        }
      }
    } catch {
      // Segue para último recurso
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
        ...(EURUSD ? { EURUSD } : {}),
      }),
    };
  }

  // Nível 5 (Último recurso): open.er-api.com (atualização diária)
  try {
    const fbRes = await fetch(SOURCES.usdbrl.fallbackUrl, {
      cache: 'no-store',
      headers: SOURCES.usdbrl.headers,
      signal: AbortSignal.timeout(5500),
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
