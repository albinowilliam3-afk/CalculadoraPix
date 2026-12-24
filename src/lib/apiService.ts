import type {
  LiveMarketBundle,
  PixProviderNormalized,
  PixQuotePair,
  SpotUsdArsQuote,
  SpotUsdBrlQuote,
  UsdProviderQuote,
} from '../types/finance';

const MARKET_CACHE_KEY = 'pesopix_market_cache_v8';
const MAX_QUOTE_AGE_MS = 5 * 24 * 60 * 60 * 1000; // 5 dias (suporta feriadões, descarta feeds congelados)

function isTimestampFresh(iso: string | null | undefined, nowMs: number): boolean {
  if (!iso) return true;
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return true;
  return nowMs - parsed <= MAX_QUOTE_AGE_MS;
}

function computeMedian(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

const PIX_PRETTY_NAMES: Record<string, string> = {
  arq: 'ARQ (DolarApp)',
  dolarapp: 'ARQ (DolarApp)',
  cocos: 'Cocos Pix',
  vesseo: 'Vesseo',
  wallbit: 'Wallbit',
  ripio: 'Ripio',
  ripiopix: 'Ripio',
  lemon: 'Lemon Cash',
  lemoncashpix: 'Lemon Cash',
  belo: 'Belo',
  belopix: 'Belo',
  fiwind: 'Fiwind',
  astropay: 'AstroPay',
  takenos: 'Takenos',
  peanut: 'Peanut',
  peanutpix: 'Peanut',
  'mercado-pago': 'Mercado Pago',
  mercadopago: 'Mercado Pago',
  'personal-pay': 'Personal Pay',
  personalpay: 'Personal Pay',
  'yodl-pay': 'Yodl Pay',
  p2pme: 'P2P.me',
  global66: 'Global66',
  wayni: 'Wayni',
  caipi: 'Caipi',
  satoshitango: 'Satoshi Tango',
  prex: 'Prex',
  decrypto: 'Decrypto',
  binance: 'Binance Pay',
  buepp: 'Buepp',
  saldo: 'Saldo.ar',
  'banco-credicoop': 'Banco Credicoop',
  'banco-galicia': 'Banco Galicia',
  modo: 'Banco Galicia',
  'banco-santander': 'Santander',
  'banco-nacion': 'Banco Nación',
  'banco-macro': 'Banco Macro',
  'banco-icbc': 'ICBC',
  'banco-ciudad': 'Banco Ciudad',
  'banco-patagonia': 'Banco Patagonia',
  'banco-supervielle': 'Supervielle',
  'banco-hipotecario': 'Hipotecario',
  brubank: 'Brubank Pix',
  uala: 'Ualá Pix',
  plus: 'Plus',
};

const FALLBACK_LOGOS: Record<string, string> = {
  'banco-credicoop': '/logos/credicoop.png',
  credicoop: '/logos/credicoop.png',
  'banco-galicia': '/logos/galicia.png',
  galicia: '/logos/galicia.png',
  modo: '/logos/galicia.png',
  dolarapp: 'https://images.compara.ar/arq.png',
  arq: 'https://images.compara.ar/arq.png',
  belopix: 'https://images.compara.ar/belo.png',
  ripiopix: 'https://images.compara.ar/ripio.svg',
  lemoncashpix: 'https://images.compara.ar/lemon.png',
  mercadopago: 'https://images.compara.ar/mercado-pago.png',
  personalpay: 'https://images.compara.ar/personal.png',
  peanutpix: 'https://images.compara.ar/peanut.png',
};

function withCacheBuster(url: string): string {
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}_t=${Date.now()}`;
}

function parseUnixTimestampIso(ts?: string | number | null): string {
  if (ts !== undefined && ts !== null && ts !== '') {
    const num = typeof ts === 'number' ? ts : Number.parseFloat(ts);
    if (Number.isFinite(num) && num > 1_000_000_000) {
      const ms = num > 10_000_000_000 ? num : num * 1000;
      const d = new Date(ms);
      if (!Number.isNaN(d.getTime())) {
        return d.toISOString();
      }
    }
  }
  return new Date().toISOString();
}

async function fetchJsonStrict<T>(url: string, timeoutMs = 6500): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status} on ${url}`);
    }

    const contentType = res.headers.get('content-type') || '';
    const text = await res.text();

    // Evita falso positivo caso SPA retorne index.html em vez de JSON
    if (contentType.includes('text/html') || text.trimStart().startsWith('<!doctype')) {
      throw new Error(`Received HTML instead of JSON from ${url}`);
    }

    return JSON.parse(text) as T;
  } finally {
    clearTimeout(timer);
  }
}

interface RawComparaPixEntry {
  quotes?: PixQuotePair[];
  logo?: string;
  url?: string;
  name?: string;
  isPix?: boolean;
  hasFees?: boolean;
  updatedAt?: string;
  stale?: boolean;
}

type RawComparaPixResponse = Record<string, RawComparaPixEntry>;

function isArgentineBankSlug(slug: string): boolean {
  return (
    slug.startsWith('banco-') ||
    slug === 'buepp' ||
    slug === 'brubank' ||
    slug === 'icbc'
  );
}

/**
 * Filtra apenas carteiras/apps que realmente oferecem pagamento/transferência via Pix
 * (mais Banco Galicia via MODO e Banco Credicoop). Remove:
 * - entradas que são cartão (ex: `real-cocos`, que é pagamento NFC com cartão Cocos, não Pix);
 * - bancos tradicionais argentinos que aparecem no agregador apenas como estimativa CBU.
 */
export function filterRealPixProviders(
  providers: PixProviderNormalized[]
): PixProviderNormalized[] {
  return providers.filter((p) => {
    if (p.slug === 'real-cocos' || p.slug.startsWith('real-')) {
      return false;
    }
    if (p.slug === 'banco-galicia' || p.slug === 'modo' || p.slug === 'banco-credicoop') {
      return true;
    }
    if (p.estimationBasis === 'Oficial CBU' || isArgentineBankSlug(p.slug)) {
      return false;
    }
    return true;
  });
}

export function normalizeComparaPix(
  raw: RawComparaPixResponse,
  usdProviders: UsdProviderQuote[],
  defaultOficialAsk: number,
  defaultCriptoAsk: number,
  nowMs = Date.now()
): {
  providers: PixProviderNormalized[];
  arqLiveRate: number | null;
  arqUsdPerBrl: number | null;
} {
  const usdAskBySlug = new Map<string, number>();
  for (const u of usdProviders) {
    if (u.ask && u.ask > 0 && !u.stale) {
      usdAskBySlug.set(u.slug, u.ask);
    }
  }

  let arqLiveRate: number | null = null;
  let arqUsdPerBrl: number | null = null;

  // Primeiro passo: localizar ARQ para também ter referência cripto implícita caso necessário
  const arqRaw = raw.arq || raw.dolarapp;
  if (arqRaw?.quotes && !arqRaw.stale && isTimestampFresh(arqRaw.updatedAt, nowMs)) {
    const brlArs = arqRaw.quotes.find((q) => q.symbol === 'BRLARS');
    const brlUsd = arqRaw.quotes.find((q) => q.symbol === 'BRLUSD' || q.symbol === 'BRLUSDT');
    if (brlArs?.buy && brlArs.buy > 0) arqLiveRate = brlArs.buy;
    if (brlUsd?.buy && brlUsd.buy > 0) arqUsdPerBrl = brlUsd.buy;
  }

  const inferredCriptoUsd =
    arqLiveRate && arqUsdPerBrl && arqUsdPerBrl > 0
      ? arqLiveRate / arqUsdPerBrl
      : defaultCriptoAsk;

  const validEntries = Object.entries(raw).filter(
    ([, entry]) => entry && entry.isPix !== false && Array.isArray(entry.quotes)
  );
  const freshEntries = validEntries.filter(
    ([, entry]) => !entry.stale && isTimestampFresh(entry.updatedAt, nowMs)
  );
  const entriesToUse = freshEntries.length > 0 ? freshEntries : validEntries;

  const providers: PixProviderNormalized[] = [];

  for (const [slug, entry] of entriesToUse) {
    if (!entry || entry.isPix === false || !Array.isArray(entry.quotes)) {
      continue;
    }

    const arsPair = entry.quotes.find((q) => q.symbol === 'BRLARS' && q.buy > 0);
    const usdPair = entry.quotes.find(
      (q) => (q.symbol === 'BRLUSD' || q.symbol === 'BRLUSDT') && q.buy > 0
    );

    const arsPerBrlDirect = arsPair ? arsPair.buy : null;
    const usdPerBrl = usdPair ? usdPair.buy : null;
    const usdSymbol = usdPair
      ? (usdPair.symbol as 'BRLUSD' | 'BRLUSDT')
      : null;

    let effectiveArsPerBrl = arsPerBrlDirect;
    let isEstimatedArs = false;
    let estimationBasis: 'Oficial CBU' | 'Cripto/CCL' | 'MODO' | undefined;

    if (effectiveArsPerBrl === null && usdPerBrl !== null) {
      isEstimatedArs = true;
      if (slug === 'banco-galicia' || slug === 'modo') {
        // Via plataforma MODO no App Galicia:
        // 1) MODO converte BRL -> USD usando a taxa BRLUSD ao vivo da rede MODO (ex: ~0.1851)
        // 2) Ao pagar com Pesos, o Galicia converte esses USD internamente pelo Dólar Oficial venda do banco
        const galiciaAsk = usdAskBySlug.get('banco-galicia') || defaultOficialAsk;
        effectiveArsPerBrl = Math.round(usdPerBrl * galiciaAsk * 1000) / 1000;
        estimationBasis = 'MODO';
      } else if (isArgentineBankSlug(slug)) {
        const bankSpecificAsk = usdAskBySlug.get(slug) || defaultOficialAsk;
        effectiveArsPerBrl = usdPerBrl * bankSpecificAsk;
        estimationBasis = 'Oficial CBU';
      } else {
        const providerUsdAsk = usdAskBySlug.get(slug) || inferredCriptoUsd;
        effectiveArsPerBrl = usdPerBrl * providerUsdAsk;
        estimationBasis = 'Cripto/CCL';
      }
    }

    if (effectiveArsPerBrl === null || effectiveArsPerBrl <= 0) {
      continue;
    }

    providers.push({
      slug: slug === 'dolarapp' ? 'arq' : slug,
      prettyName:
        PIX_PRETTY_NAMES[slug] ||
        entry.name ||
        slug.replace(/-/g, ' ').replace(/\b\w/g, (l) => l.toUpperCase()),
      arsPerBrlDirect,
      usdPerBrl,
      usdSymbol,
      effectiveArsPerBrl,
      isEstimatedArs,
      estimationBasis,
      logo:
        FALLBACK_LOGOS[slug] ||
        entry.logo ||
        `https://images.compara.ar/${slug}.png`,
      url: entry.url || 'https://comparapix.ar',
      isPix: true,
      hasFees: Boolean(entry.hasFees),
      updatedAt: entry.updatedAt || null,
      stale: Boolean(entry.stale),
    });
  }

  providers.sort(
    (a, b) => (a.effectiveArsPerBrl ?? Infinity) - (b.effectiveArsPerBrl ?? Infinity)
  );

  return { providers, arqLiveRate, arqUsdPerBrl };
}

interface RawCriptoYaQuote {
  ask?: number;
  bid?: number;
  time?: number;
}

type RawCriptoYaResponse = Record<string, Record<string, RawCriptoYaQuote | string>>;

function normalizeCriptoYaFallback(
  raw: RawCriptoYaResponse,
  defaultOficialAsk: number,
  defaultCriptoAsk: number
): {
  providers: PixProviderNormalized[];
  arqLiveRate: number | null;
  arqUsdPerBrl: number | null;
} {
  const nowSec = Date.now() / 1000;
  const maxAgeSec = 60 * 60 * 24 * 5; // Ignora cotações mortas há > 5 dias (ex: pluscrypto antigo)

  let arqLiveRate: number | null = null;
  let arqUsdPerBrl: number | null = null;
  const providers: PixProviderNormalized[] = [];

  for (const [rawSlug, pairs] of Object.entries(raw)) {
    if (!pairs || typeof pairs !== 'object') continue;

    const brlArsObj =
      typeof pairs['BRL-ARS'] === 'object' ? (pairs['BRL-ARS'] as RawCriptoYaQuote) : null;
    const usdBrlObj =
      typeof pairs['USD-BRL'] === 'object'
        ? (pairs['USD-BRL'] as RawCriptoYaQuote)
        : typeof pairs['USDT-BRL'] === 'object'
          ? (pairs['USDT-BRL'] as RawCriptoYaQuote)
          : null;

    const sampleTime = brlArsObj?.time || usdBrlObj?.time || nowSec;
    if (nowSec - sampleTime > maxAgeSec) continue;

    const arsPerBrlDirect = brlArsObj?.ask && brlArsObj.ask > 0 ? brlArsObj.ask : null;
    // Em CriptoYa, USD-BRL vem como ~5.36 BRL por 1 USD -> invertemos para USD por 1 BRL
    const usdPerBrl =
      usdBrlObj?.bid && usdBrlObj.bid > 0 ? 1 / usdBrlObj.bid : null;

    const canonicalSlug =
      rawSlug === 'dolarapp'
        ? 'arq'
        : rawSlug === 'belopix'
          ? 'belo'
          : rawSlug === 'ripiopix'
            ? 'ripio'
            : rawSlug === 'lemoncashpix'
              ? 'lemon'
              : rawSlug === 'peanutpix'
                ? 'peanut'
                : rawSlug;

    if (canonicalSlug === 'arq') {
      arqLiveRate = arsPerBrlDirect;
      arqUsdPerBrl = usdPerBrl;
    }

    let effectiveArsPerBrl = arsPerBrlDirect;
    let isEstimatedArs = false;
    let estimationBasis: 'Oficial CBU' | 'Cripto/CCL' | 'MODO' | undefined;

    if (effectiveArsPerBrl === null && usdPerBrl !== null) {
      isEstimatedArs = true;
      if (isArgentineBankSlug(canonicalSlug)) {
        effectiveArsPerBrl = usdPerBrl * defaultOficialAsk;
        estimationBasis = 'Oficial CBU';
      } else {
        effectiveArsPerBrl = usdPerBrl * defaultCriptoAsk;
        estimationBasis = 'Cripto/CCL';
      }
    }

    if (!effectiveArsPerBrl || effectiveArsPerBrl <= 0) continue;

    providers.push({
      slug: canonicalSlug,
      prettyName:
        PIX_PRETTY_NAMES[rawSlug] ||
        PIX_PRETTY_NAMES[canonicalSlug] ||
        canonicalSlug.toUpperCase(),
      arsPerBrlDirect,
      usdPerBrl,
      usdSymbol: pairs['USDT-BRL'] ? 'BRLUSDT' : usdPerBrl ? 'BRLUSD' : null,
      effectiveArsPerBrl,
      isEstimatedArs,
      estimationBasis,
      logo:
        FALLBACK_LOGOS[rawSlug] ||
        FALLBACK_LOGOS[canonicalSlug] ||
        `https://images.compara.ar/${canonicalSlug}.png`,
      url: 'https://comparapix.ar',
      isPix: true,
      hasFees: canonicalSlug === 'lemon',
      updatedAt: new Date(sampleTime * 1000).toISOString(),
      stale: false,
    });
  }

  providers.sort(
    (a, b) => (a.effectiveArsPerBrl ?? Infinity) - (b.effectiveArsPerBrl ?? Infinity)
  );

  return { providers, arqLiveRate, arqUsdPerBrl };
}

export interface RawComparaDolarItem {
  slug: string;
  name: string;
  bid: number | null;
  ask: number | null;
  logoUrl?: string;
  is24x7?: boolean;
  url?: string;
  prettyName?: string;
  pct_variation?: number | null;
  isBank?: boolean;
  usdType?: string;
  lastSeenAt?: string | null;
  stale?: boolean;
}

export function normalizeComparaDolar(
  rawList: RawComparaDolarItem[],
  nowMs = Date.now()
): {
  usdProviders: UsdProviderQuote[];
  oficialBanks: UsdProviderQuote[];
} {
  const validItems = (rawList || []).filter(
    (item) => item && typeof item.ask === 'number' && item.ask > 0
  );

  // Filtra cotações congeladas (stale: true ou sem atualização há mais de 5 dias, ex: Supervielle preso em $1.575,50)
  const freshItems = validItems.filter(
    (item) => !item.stale && isTimestampFresh(item.lastSeenAt, nowMs)
  );

  const hasFreshOficial = freshItems.some(
    (item) => (item.usdType || 'Oficial').toLowerCase() === 'oficial'
  );
  let filteredItems = hasFreshOficial ? freshItems : validItems;

  // Proteção adicional contra cotações congeladas que não vieram marcadas como `stale: true`:
  // remove bancos oficiais cujo `ask` esteja fora de [-10%, +20%] em relação à mediana dos bancos oficiais.
  const oficialAsks = filteredItems
    .filter((item) => (item.usdType || 'Oficial').toLowerCase() === 'oficial')
    .map((item) => item.ask as number);
  const oficialMedian = oficialAsks.length >= 3 ? computeMedian(oficialAsks) : null;

  if (oficialMedian && oficialMedian > 0) {
    filteredItems = filteredItems.filter((item) => {
      if ((item.usdType || 'Oficial').toLowerCase() !== 'oficial') return true;
      const ratio = (item.ask as number) / oficialMedian;
      return ratio >= 0.9 && ratio <= 1.2;
    });
  }

  const usdProviders: UsdProviderQuote[] = filteredItems
    .map((item) => ({
      slug: item.slug,
      name: item.name,
      prettyName:
        item.slug === 'brubank-ultra'
          ? 'Brubank Ultra'
          : item.prettyName || item.name,
      bid: typeof item.bid === 'number' ? item.bid : null,
      ask: item.ask,
      logoUrl:
        item.logoUrl ||
        `https://api.argentinadatos.com/static/logos/${item.slug}.png`,
      is24x7: Boolean(item.is24x7),
      url: item.url || 'https://comparadolar.ar',
      pctVariation: typeof item.pct_variation === 'number' ? item.pct_variation : null,
      isBank: Boolean(item.isBank),
      usdType: item.usdType || 'Oficial',
      lastSeenAt: item.lastSeenAt || null,
      stale: Boolean(item.stale),
    }))
    .sort((a, b) => (a.ask ?? Infinity) - (b.ask ?? Infinity));

  // Cotações dinâmicas do Banco Galicia e Banco Credicoop atreladas 1:1 ao Banco Nación (BNA)
  // caso o agregador não os retorne diretamente (bancos privados sem API aberta de dólar oficial).
  const bnaProvider = usdProviders.find((p) => p.slug === 'banco-nacion');
  const liveOficialMedian = computeMedian(
    usdProviders
      .filter((p) => p.usdType.toLowerCase() === 'oficial' && p.ask && p.ask > 0)
      .map((p) => p.ask as number)
  );
  const bnaAsk = bnaProvider?.ask || liveOficialMedian || 1655;
  const bnaBid = bnaProvider?.bid || Math.round(bnaAsk * 0.97);
  const galiciaAsk = bnaAsk;
  const galiciaBid = bnaBid;
  const credicoopAsk = bnaAsk;
  const credicoopBid = bnaBid;
  const refLastSeenAt = bnaProvider?.lastSeenAt || new Date(nowMs).toISOString();

  // Assegura que o Banco Credicoop e Banco Galicia estejam presentes na cotação oficial com valor atualizado
  if (!usdProviders.some((p) => p.slug === 'banco-credicoop')) {
    usdProviders.push({
      slug: 'banco-credicoop',
      name: 'banco-credicoop',
      prettyName: 'Banco Credicoop',
      bid: credicoopBid,
      ask: credicoopAsk,
      logoUrl: '/logos/credicoop.png',
      is24x7: false,
      url: 'https://www.bancocredicoop.coop/',
      pctVariation: bnaProvider?.pctVariation ?? 0,
      isBank: true,
      usdType: 'Oficial',
      lastSeenAt: refLastSeenAt,
      stale: false,
    });
  }

  if (!usdProviders.some((p) => p.slug === 'banco-galicia')) {
    usdProviders.push({
      slug: 'banco-galicia',
      name: 'banco-galicia',
      prettyName: 'Banco Galicia',
      bid: galiciaBid,
      ask: galiciaAsk,
      logoUrl: '/logos/galicia.png',
      is24x7: false,
      url: 'https://www.galicia.ar/',
      pctVariation: bnaProvider?.pctVariation ?? 0,
      isBank: true,
      usdType: 'Oficial',
      lastSeenAt: refLastSeenAt,
      stale: false,
    });
  }
  usdProviders.sort((a, b) => (a.ask ?? Infinity) - (b.ask ?? Infinity));

  const oficialBanks = usdProviders.filter(
    (p) => p.usdType.toLowerCase() === 'oficial' && p.ask && p.ask > 0
  );

  return { usdProviders, oficialBanks };
}

async function fetchUsdProviders(): Promise<{
  usdProviders: UsdProviderQuote[];
  oficialBanks: UsdProviderQuote[];
  source: 'comparadolar' | 'comparadolar-proxy';
}> {
  let rawList: RawComparaDolarItem[] | null = null;
  let source: 'comparadolar' | 'comparadolar-proxy' = 'comparadolar';

  // ComparaDólar tem CORS aberto (`access-control-allow-origin: *`) — tentamos direto primeiro para menor latência!
  try {
    rawList = await fetchJsonStrict<RawComparaDolarItem[]>(
      'https://api.comparadolar.ar/usd',
      6000
    );
  } catch {
    rawList = await fetchJsonStrict<RawComparaDolarItem[]>(
      withCacheBuster('/api/comparadolar'),
      6500
    );
    source = 'comparadolar-proxy';
  }

  const { usdProviders, oficialBanks } = normalizeComparaDolar(rawList || []);
  return { usdProviders, oficialBanks, source };
}

async function fetchSpotRates(): Promise<{
  spotUsdBrl: SpotUsdBrlQuote | null;
  spotUsdArs: SpotUsdArsQuote | null;
  spotEurUsd: SpotUsdBrlQuote | null;
}> {
  let spotUsdBrl: SpotUsdBrlQuote | null = null;
  let spotUsdArs: SpotUsdArsQuote | null = null;
  let spotEurUsd: SpotUsdBrlQuote | null = null;

  type LiveSpotSource = 'fx-idc' | 'wise' | 'yahoo' | 'awesomeapi';

  interface RawSpotPair {
    bid?: string;
    ask?: string;
    mid?: string;
    pctChange?: string;
    timestamp?: string | number;
    source?: LiveSpotSource;
  }

  const parsePair = (
    pair: RawSpotPair | undefined,
    minValid: number,
    defaultSource: LiveSpotSource
  ): SpotUsdBrlQuote | null => {
    if (!pair) return null;
    const midParsed = pair.mid ? Number.parseFloat(pair.mid) : NaN;
    const bidParsed = pair.bid ? Number.parseFloat(pair.bid) : NaN;
    const askParsed = pair.ask ? Number.parseFloat(pair.ask) : NaN;

    let displayRate = NaN;
    if (Number.isFinite(midParsed) && midParsed > minValid) {
      displayRate = midParsed;
    } else if (
      Number.isFinite(bidParsed) &&
      Number.isFinite(askParsed) &&
      bidParsed > minValid &&
      askParsed > minValid
    ) {
      // Mid-market (média bid/ask) alinha com o valor exibido no Google Finance
      displayRate = (bidParsed + askParsed) / 2;
    } else if (Number.isFinite(bidParsed) && bidParsed > minValid) {
      displayRate = bidParsed;
    }

    if (!Number.isFinite(displayRate) || displayRate <= minValid) {
      return null;
    }

    const pctChange = Number.parseFloat(pair.pctChange || '0');
    return {
      bid: displayRate,
      ask: Number.isFinite(askParsed) && askParsed > minValid ? askParsed : displayRate,
      pctChange: Number.isFinite(pctChange) ? pctChange : 0,
      updatedAt: parseUnixTimestampIso(pair.timestamp),
      source: pair.source || defaultSource,
    };
  };

  // Tentativa 1 (Prioritária): Proxy serverless /api/usdbrl
  // Busca FX_IDC (ICE Data Services — mesma fonte do Google Finance), Yahoo Spark e Wise em tempo real
  try {
    const data = await fetchJsonStrict<{
      provider?: LiveSpotSource;
      USDBRL?: RawSpotPair;
      USDARS?: RawSpotPair;
      EURUSD?: RawSpotPair;
      rates?: { BRL?: number; ARS?: number; EUR?: number };
      time_last_update_unix?: number;
    }>(withCacheBuster('/api/usdbrl'), 6000);

    const defaultSource: LiveSpotSource =
      data.provider === 'fx-idc'
        ? 'fx-idc'
        : data.provider === 'wise'
          ? 'wise'
          : data.provider === 'yahoo'
            ? 'yahoo'
            : 'awesomeapi';

    if (data.USDBRL && !spotUsdBrl) {
      spotUsdBrl = parsePair(data.USDBRL, 1, defaultSource);
    }

    if (data.USDARS && !spotUsdArs) {
      spotUsdArs = parsePair(data.USDARS, 100, defaultSource);
    }

    if (data.EURUSD && !spotEurUsd) {
      spotEurUsd = parsePair(data.EURUSD, 0.5, defaultSource);
    }

    if (data.rates?.BRL && !spotUsdBrl && data.rates.BRL > 1) {
      spotUsdBrl = {
        bid: data.rates.BRL,
        ask: data.rates.BRL,
        pctChange: 0,
        updatedAt: parseUnixTimestampIso(data.time_last_update_unix),
        source: 'er-api',
      };
    }

    if (data.rates?.ARS && !spotUsdArs && data.rates.ARS > 100) {
      spotUsdArs = {
        bid: data.rates.ARS,
        ask: data.rates.ARS,
        pctChange: 0,
        updatedAt: parseUnixTimestampIso(data.time_last_update_unix),
        source: 'er-api',
      };
    }

    if (data.rates?.EUR && !spotEurUsd && data.rates.EUR > 0.4 && data.rates.EUR < 2) {
      const eurUsd = 1 / data.rates.EUR;
      spotEurUsd = {
        bid: eurUsd,
        ask: eurUsd,
        pctChange: 0,
        updatedAt: parseUnixTimestampIso(data.time_last_update_unix),
        source: 'er-api',
      };
    }

    if (spotUsdBrl && spotUsdArs && spotEurUsd) {
      return { spotUsdBrl, spotUsdArs, spotEurUsd };
    }
  } catch {
    // Segue para tentativa 2
  }

  // Tentativa 2: AwesomeAPI direto (CORS aberto) usando média bid/ask
  try {
    const data = await fetchJsonStrict<{
      USDBRL?: RawSpotPair;
      USDARS?: RawSpotPair;
      EURUSD?: RawSpotPair;
    }>('https://economia.awesomeapi.com.br/json/last/USD-BRL,USD-ARS,EUR-USD', 5500);

    if (data.USDBRL && !spotUsdBrl) {
      spotUsdBrl = parsePair(data.USDBRL, 1, 'awesomeapi');
    }

    if (data.USDARS && !spotUsdArs) {
      spotUsdArs = parsePair(data.USDARS, 100, 'awesomeapi');
    }

    if (data.EURUSD && !spotEurUsd) {
      spotEurUsd = parsePair(data.EURUSD, 0.5, 'awesomeapi');
    }

    if (spotUsdBrl && spotUsdArs && spotEurUsd) {
      return { spotUsdBrl, spotUsdArs, spotEurUsd };
    }
  } catch {
    // Segue para tentativa 3
  }

  // Tentativa 3 (Último recurso): Open ExchangeRate API pública (atualização diária)
  try {
    const er = await fetchJsonStrict<{
      rates?: { BRL?: number; ARS?: number; EUR?: number };
      time_last_update_unix?: number;
    }>('https://open.er-api.com/v6/latest/USD', 5500);
    if (er.rates?.BRL && !spotUsdBrl && er.rates.BRL > 1) {
      spotUsdBrl = {
        bid: er.rates.BRL,
        ask: er.rates.BRL,
        pctChange: 0,
        updatedAt: parseUnixTimestampIso(er.time_last_update_unix),
        source: 'er-api',
      };
    }
    if (er.rates?.ARS && !spotUsdArs && er.rates.ARS > 100) {
      spotUsdArs = {
        bid: er.rates.ARS,
        ask: er.rates.ARS,
        pctChange: 0,
        updatedAt: parseUnixTimestampIso(er.time_last_update_unix),
        source: 'er-api',
      };
    }
    if (er.rates?.EUR && !spotEurUsd && er.rates.EUR > 0.4 && er.rates.EUR < 2) {
      const eurUsd = 1 / er.rates.EUR;
      spotEurUsd = {
        bid: eurUsd,
        ask: eurUsd,
        pctChange: 0,
        updatedAt: parseUnixTimestampIso(er.time_last_update_unix),
        source: 'er-api',
      };
    }
  } catch {
    // Será preenchido pelos fallbacks
  }

  return { spotUsdBrl, spotUsdArs, spotEurUsd };
}

async function fetchPixProvidersWithFallbacks(
  usdProviders: UsdProviderQuote[],
  defaultOficialAsk: number,
  defaultCriptoAsk: number,
  liveSpotUsdBrl?: number | null
): Promise<{
  providers: PixProviderNormalized[];
  arqLiveRate: number | null;
  arqUsdPerBrl: number | null;
  source: 'comparapix-direct' | 'comparapix-proxy' | 'comparapix-cors' | 'criptoya';
}> {
  let result: {
    providers: PixProviderNormalized[];
    arqLiveRate: number | null;
    arqUsdPerBrl: number | null;
    source: 'comparapix-direct' | 'comparapix-proxy' | 'comparapix-cors' | 'criptoya';
  } | null = null;

  // Camada 1 (Prioritária): Rota Proxy (Netlify Function `/api/comparapix` ou Vite Dev/Preview Proxy)
  // Evita erro de CORS no browser (api.comparapix.ar só permite Origin comparapix.ar)
  try {
    const raw = await fetchJsonStrict<RawComparaPixResponse>(
      withCacheBuster('/api/comparapix'),
      6000
    );
    const parsed = normalizeComparaPix(raw, usdProviders, defaultOficialAsk, defaultCriptoAsk);
    if (parsed.providers.length > 0) {
      result = { ...parsed, source: 'comparapix-proxy' };
    }
  } catch {
    // Segue para Camada 2
  }

  // Camada 2: Tentativa Direta na API ComparaPix (fallback caso sem proxy)
  if (!result) {
    try {
      const raw = await fetchJsonStrict<RawComparaPixResponse>(
        'https://api.comparapix.ar/quotes',
        5500
      );
      const parsed = normalizeComparaPix(raw, usdProviders, defaultOficialAsk, defaultCriptoAsk);
      if (parsed.providers.length > 0) {
        result = { ...parsed, source: 'comparapix-direct' };
      }
    } catch {
      // Segue para Camada 3
    }
  }

  // Camada 3: CORS Proxies públicos caso o site rode em host estático
  if (!result) {
    const corsProxies = [
      `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent('https://api.comparapix.ar/quotes')}`,
      `https://api.allorigins.win/raw?url=${encodeURIComponent('https://api.comparapix.ar/quotes')}`,
    ];

    for (const proxyUrl of corsProxies) {
      try {
        const raw = await fetchJsonStrict<RawComparaPixResponse>(proxyUrl, 5500);
        const parsed = normalizeComparaPix(raw, usdProviders, defaultOficialAsk, defaultCriptoAsk);
        if (parsed.providers.length > 0) {
          result = { ...parsed, source: 'comparapix-cors' };
          break;
        }
      } catch {
        // Tenta próximo proxy
      }
    }
  }

  // Camada 4: CriptoYa Pix API (fallback de emergência para carteiras cripto)
  if (!result) {
    const criptoYaRaw = await fetchJsonStrict<RawCriptoYaResponse>(
      'https://criptoya.com/api/pix',
      6500
    );
    const parsedFallback = normalizeCriptoYaFallback(
      criptoYaRaw,
      defaultOficialAsk,
      defaultCriptoAsk
    );
    if (parsedFallback.providers.length === 0) {
      throw new Error('All Pix APIs returned empty provider list');
    }
    result = { ...parsedFallback, source: 'criptoya' };
  }

  // GARANTIA VITAL: Banco Galicia (MODO) e Banco Credicoop NUNCA somem do app, qualquer que seja a fonte!
  const finalProviders = [...result.providers];
  const galiciaItem = usdProviders.find((p) => p.slug === 'banco-galicia');
  const bnaItem = usdProviders.find((p) => p.slug === 'banco-nacion');
  const galiciaAsk = galiciaItem?.ask || bnaItem?.ask || defaultOficialAsk;

  // Taxa BRL->USD da rede MODO compartilhada pelos bancos argentinos (se disponível em outro banco MODO no mesmo payload;
  // senão estima dinamicamente a partir do Spot USD/BRL + spread típico eFX da rede MODO ~4,55%).
  const peerModoProvider = finalProviders.find(
    (p) =>
      p.usdPerBrl &&
      p.usdPerBrl > 0 &&
      (p.slug === 'banco-credicoop' ||
        p.slug === 'banco-nacion' ||
        p.slug === 'banco-santander' ||
        p.slug === 'banco-macro' ||
        p.slug === 'banco-ciudad' ||
        p.slug === 'banco-hipotecario')
  );
  const dynamicModoUsdPerBrl =
    peerModoProvider?.usdPerBrl ??
    (liveSpotUsdBrl && liveSpotUsdBrl > 1
      ? Math.round((1 / liveSpotUsdBrl) * 1.0455 * 10000) / 10000
      : 0.1851);

  if (!finalProviders.some((p) => p.slug === 'banco-galicia')) {
    const galiciaPixRate = Math.round(dynamicModoUsdPerBrl * galiciaAsk * 1000) / 1000;
    finalProviders.push({
      slug: 'banco-galicia',
      prettyName: 'Banco Galicia',
      arsPerBrlDirect: null,
      usdPerBrl: dynamicModoUsdPerBrl,
      usdSymbol: 'BRLUSD',
      effectiveArsPerBrl: galiciaPixRate,
      isEstimatedArs: true,
      estimationBasis: 'MODO',
      logo: '/logos/galicia.png',
      url: 'https://www.galicia.ar/',
      isPix: true,
      hasFees: false,
      updatedAt: new Date().toISOString(),
      stale: false,
    });
  }

  if (!finalProviders.some((p) => p.slug === 'banco-credicoop')) {
    const credicoopItem = usdProviders.find((p) => p.slug === 'banco-credicoop');
    const credicoopAsk = credicoopItem?.ask || bnaItem?.ask || defaultOficialAsk;
    const credicoopPixRate = Math.round(dynamicModoUsdPerBrl * credicoopAsk * 100) / 100;
    finalProviders.push({
      slug: 'banco-credicoop',
      prettyName: 'Banco Credicoop',
      arsPerBrlDirect: null,
      usdPerBrl: dynamicModoUsdPerBrl,
      usdSymbol: 'BRLUSD',
      effectiveArsPerBrl: credicoopPixRate,
      isEstimatedArs: true,
      estimationBasis: 'MODO',
      logo: '/logos/credicoop.png',
      url: 'https://www.bancocredicoop.coop/',
      isPix: true,
      hasFees: false,
      updatedAt: new Date().toISOString(),
      stale: false,
    });
  }

  finalProviders.sort(
    (a, b) => (a.effectiveArsPerBrl ?? Infinity) - (b.effectiveArsPerBrl ?? Infinity)
  );

  return {
    ...result,
    providers: finalProviders,
  };
}

export function loadCachedMarketBundle(): LiveMarketBundle | null {
  try {
    const raw = localStorage.getItem(MARKET_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LiveMarketBundle;
    if (!parsed || !Array.isArray(parsed.pixProviders)) return null;
    return { ...parsed, isFromCache: true };
  } catch {
    return null;
  }
}

function saveCachedMarketBundle(bundle: LiveMarketBundle): void {
  try {
    localStorage.setItem(MARKET_CACHE_KEY, JSON.stringify(bundle));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Fallback inicial calibrado caso o celular abra pela 1ª vez totalmente sem rede (modo avião).
 */
export const CALIBRATED_FALLBACK_BUNDLE: LiveMarketBundle = {
  arqLiveRate: 311.58,
  arqUsdPerBrl: 0.1776,
  pixProviders: [
    {
      slug: 'banco-galicia',
      prettyName: 'Banco Galicia',
      arsPerBrlDirect: null,
      usdPerBrl: 0.1851,
      usdSymbol: 'BRLUSD',
      effectiveArsPerBrl: 306.341,
      isEstimatedArs: true,
      estimationBasis: 'MODO',
      logo: '/logos/galicia.png',
      url: 'https://www.galicia.ar/',
      isPix: true,
      hasFees: false,
      updatedAt: null,
      stale: false,
    },
    {
      slug: 'banco-credicoop',
      prettyName: 'Banco Credicoop',
      arsPerBrlDirect: 310.8,
      usdPerBrl: 0.185,
      usdSymbol: 'BRLUSD',
      effectiveArsPerBrl: 310.8,
      isEstimatedArs: false,
      logo: '/logos/credicoop.png',
      url: 'https://www.bancocredicoop.coop/',
      isPix: true,
      hasFees: false,
      updatedAt: null,
      stale: false,
    },
    {
      slug: 'arq',
      prettyName: 'ARQ (DolarApp)',
      arsPerBrlDirect: 311.58,
      usdPerBrl: 0.1776,
      usdSymbol: 'BRLUSD',
      effectiveArsPerBrl: 311.58,
      isEstimatedArs: false,
      logo: 'https://images.compara.ar/arq.png',
      url: 'https://comparapix.ar',
      isPix: true,
      hasFees: false,
      updatedAt: null,
      stale: false,
    },
    {
      slug: 'ripio',
      prettyName: 'Ripio',
      arsPerBrlDirect: 311.88,
      usdPerBrl: 0.178,
      usdSymbol: 'BRLUSDT',
      effectiveArsPerBrl: 311.88,
      isEstimatedArs: false,
      logo: 'https://images.compara.ar/ripio.svg',
      url: 'https://comparapix.ar',
      isPix: true,
      hasFees: false,
      updatedAt: null,
      stale: false,
    },
    {
      slug: 'cocos',
      prettyName: 'Cocos Pix',
      arsPerBrlDirect: 312.12,
      usdPerBrl: 0.1899,
      usdSymbol: 'BRLUSD',
      effectiveArsPerBrl: 312.12,
      isEstimatedArs: false,
      logo: 'https://images.compara.ar/cocos.png',
      url: 'https://comparapix.ar',
      isPix: true,
      hasFees: false,
      updatedAt: null,
      stale: false,
    },
    {
      slug: 'vesseo',
      prettyName: 'Vesseo',
      arsPerBrlDirect: 314.4,
      usdPerBrl: 0.1787,
      usdSymbol: 'BRLUSDT',
      effectiveArsPerBrl: 314.4,
      isEstimatedArs: false,
      logo: 'https://images.compara.ar/vesseo.svg',
      url: 'https://comparapix.ar',
      isPix: true,
      hasFees: false,
      updatedAt: null,
      stale: false,
    },
    {
      slug: 'astropay',
      prettyName: 'AstroPay',
      arsPerBrlDirect: 314.55,
      usdPerBrl: 0.1813,
      usdSymbol: 'BRLUSD',
      effectiveArsPerBrl: 314.55,
      isEstimatedArs: false,
      logo: 'https://images.compara.ar/astropay.png',
      url: 'https://comparapix.ar',
      isPix: true,
      hasFees: false,
      updatedAt: null,
      stale: false,
    },
    {
      slug: 'fiwind',
      prettyName: 'Fiwind',
      arsPerBrlDirect: 317.3,
      usdPerBrl: 0.1811,
      usdSymbol: 'BRLUSDT',
      effectiveArsPerBrl: 317.3,
      isEstimatedArs: false,
      logo: 'https://images.compara.ar/fiwind.png',
      url: 'https://comparapix.ar',
      isPix: true,
      hasFees: false,
      updatedAt: null,
      stale: false,
    },
    {
      slug: 'belo',
      prettyName: 'Belo',
      arsPerBrlDirect: 317.5,
      usdPerBrl: 0.1808,
      usdSymbol: 'BRLUSDT',
      effectiveArsPerBrl: 317.5,
      isEstimatedArs: false,
      logo: 'https://images.compara.ar/belo.png',
      url: 'https://comparapix.ar',
      isPix: true,
      hasFees: false,
      updatedAt: null,
      stale: false,
    },
    {
      slug: 'lemon',
      prettyName: 'Lemon Cash',
      arsPerBrlDirect: 323.48,
      usdPerBrl: 0.1824,
      usdSymbol: 'BRLUSD',
      effectiveArsPerBrl: 323.48,
      isEstimatedArs: false,
      logo: 'https://images.compara.ar/lemon.png',
      url: 'https://comparapix.ar',
      isPix: true,
      hasFees: true,
      updatedAt: null,
      stale: false,
    },
  ],
  usdProviders: [
    {
      slug: 'brubank-ultra',
      name: 'brubank-ultra',
      prettyName: 'Brubank Ultra',
      bid: 1615,
      ask: 1640,
      logoUrl: 'https://api.argentinadatos.com/static/logos/brubank.png',
      is24x7: true,
      url: 'https://comparadolar.ar',
      pctVariation: 0,
      isBank: true,
      usdType: 'Oficial',
      lastSeenAt: null,
      stale: false,
    },
    {
      slug: 'cocos-bank',
      name: 'cocos-bank',
      prettyName: 'Cocos Bank',
      bid: 1628,
      ask: 1645,
      logoUrl: 'https://api.argentinadatos.com/static/logos/cocos.png',
      is24x7: true,
      url: 'https://comparadolar.ar',
      pctVariation: 0,
      isBank: true,
      usdType: 'Oficial',
      lastSeenAt: null,
      stale: false,
    },
    {
      slug: 'uala',
      name: 'uala',
      prettyName: 'Ualá',
      bid: 1625,
      ask: 1646,
      logoUrl: 'https://api.argentinadatos.com/static/logos/uala.png',
      is24x7: true,
      url: 'https://comparadolar.ar',
      pctVariation: 0,
      isBank: true,
      usdType: 'Oficial',
      lastSeenAt: null,
      stale: false,
    },
    {
      slug: 'reba',
      name: 'reba',
      prettyName: 'Reba',
      bid: 1600,
      ask: 1650,
      logoUrl: 'https://api.argentinadatos.com/static/logos/reba.png',
      is24x7: true,
      url: 'https://comparadolar.ar',
      pctVariation: 0,
      isBank: false,
      usdType: 'Oficial',
      lastSeenAt: null,
      stale: false,
    },
    {
      slug: 'banco-nacion',
      name: 'banco-nacion',
      prettyName: 'Banco Nación',
      bid: 1605,
      ask: 1655,
      logoUrl: 'https://api.argentinadatos.com/static/logos/banco-nacion.png',
      is24x7: false,
      url: 'https://comparadolar.ar',
      pctVariation: 0,
      isBank: true,
      usdType: 'Oficial',
      lastSeenAt: null,
      stale: false,
    },
    {
      slug: 'banco-credicoop',
      name: 'banco-credicoop',
      prettyName: 'Banco Credicoop',
      bid: 1605,
      ask: 1655,
      logoUrl: '/logos/credicoop.png',
      is24x7: false,
      url: 'https://www.bancocredicoop.coop/',
      pctVariation: 0,
      isBank: true,
      usdType: 'Oficial',
      lastSeenAt: null,
      stale: false,
    },
    {
      slug: 'banco-galicia',
      name: 'banco-galicia',
      prettyName: 'Banco Galicia',
      bid: 1605,
      ask: 1655,
      logoUrl: '/logos/galicia.png',
      is24x7: false,
      url: 'https://www.galicia.ar/',
      pctVariation: 0,
      isBank: true,
      usdType: 'Oficial',
      lastSeenAt: null,
      stale: false,
    },
  ],
  oficialBanks: [
    {
      slug: 'brubank-ultra',
      name: 'brubank-ultra',
      prettyName: 'Brubank Ultra',
      bid: 1615,
      ask: 1640,
      logoUrl: 'https://api.argentinadatos.com/static/logos/brubank.png',
      is24x7: true,
      url: 'https://comparadolar.ar',
      pctVariation: 0,
      isBank: true,
      usdType: 'Oficial',
      lastSeenAt: null,
      stale: false,
    },
    {
      slug: 'cocos-bank',
      name: 'cocos-bank',
      prettyName: 'Cocos Bank',
      bid: 1628,
      ask: 1645,
      logoUrl: 'https://api.argentinadatos.com/static/logos/cocos.png',
      is24x7: true,
      url: 'https://comparadolar.ar',
      pctVariation: 0,
      isBank: true,
      usdType: 'Oficial',
      lastSeenAt: null,
      stale: false,
    },
    {
      slug: 'uala',
      name: 'uala',
      prettyName: 'Ualá',
      bid: 1625,
      ask: 1646,
      logoUrl: 'https://api.argentinadatos.com/static/logos/uala.png',
      is24x7: true,
      url: 'https://comparadolar.ar',
      pctVariation: 0,
      isBank: true,
      usdType: 'Oficial',
      lastSeenAt: null,
      stale: false,
    },
    {
      slug: 'reba',
      name: 'reba',
      prettyName: 'Reba',
      bid: 1600,
      ask: 1650,
      logoUrl: 'https://api.argentinadatos.com/static/logos/reba.png',
      is24x7: true,
      url: 'https://comparadolar.ar',
      pctVariation: 0,
      isBank: false,
      usdType: 'Oficial',
      lastSeenAt: null,
      stale: false,
    },
    {
      slug: 'banco-galicia',
      name: 'banco-galicia',
      prettyName: 'Banco Galicia',
      bid: 1605,
      ask: 1655,
      logoUrl: '/logos/galicia.png',
      is24x7: false,
      url: 'https://www.galicia.ar/',
      pctVariation: 0,
      isBank: true,
      usdType: 'Oficial',
      lastSeenAt: null,
      stale: false,
    },
    {
      slug: 'banco-credicoop',
      name: 'banco-credicoop',
      prettyName: 'Banco Credicoop',
      bid: 1605,
      ask: 1655,
      logoUrl: '/logos/credicoop.png',
      is24x7: false,
      url: 'https://www.bancocredicoop.coop/',
      pctVariation: 0,
      isBank: true,
      usdType: 'Oficial',
      lastSeenAt: null,
      stale: false,
    },
  ],
  spotUsdBrl: {
    bid: 5.65,
    ask: 5.65,
    pctChange: 0,
    updatedAt: new Date().toISOString(),
    source: 'fallback',
  },
  spotUsdArs: {
    bid: 1628,
    ask: 1628,
    pctChange: 0,
    updatedAt: new Date().toISOString(),
    source: 'fallback',
  },
  spotEurUsd: {
    bid: 1.0694,
    ask: 1.0694,
    pctChange: 0,
    updatedAt: new Date().toISOString(),
    source: 'fallback',
  },
  fetchedAt: new Date().toISOString(),
  pixSource: 'cache',
  usdSource: 'cache',
  isFromCache: true,
};

export async function fetchLiveMarketBundle(): Promise<LiveMarketBundle> {
  const cached = loadCachedMarketBundle();

  // Dispara ComparaDólar e Cotações Spot (USD/BRL e USD/ARS) em paralelo
  const [usdResult, spotResult] = await Promise.allSettled([
    fetchUsdProviders(),
    fetchSpotRates(),
  ]);

  const usdData =
    usdResult.status === 'fulfilled'
      ? usdResult.value
      : {
          usdProviders: cached?.usdProviders ?? CALIBRATED_FALLBACK_BUNDLE.usdProviders,
          oficialBanks: cached?.oficialBanks ?? CALIBRATED_FALLBACK_BUNDLE.oficialBanks,
          source: 'cache' as const,
        };

  const bestOficialAsk = usdData.oficialBanks[0]?.ask ?? 1547;
  const criptoCandidates = usdData.usdProviders.filter(
    (p) => (p.usdType === 'Cripto' || p.usdType === 'CCL') && p.ask && p.ask > 0
  );
  const avgCriptoAsk =
    criptoCandidates.length > 0
      ? criptoCandidates.reduce((acc, item) => acc + (item.ask || 0), 0) /
        criptoCandidates.length
      : 1645;

  let pixProviders = cached?.pixProviders ?? CALIBRATED_FALLBACK_BUNDLE.pixProviders;
  let arqLiveRate = cached?.arqLiveRate ?? CALIBRATED_FALLBACK_BUNDLE.arqLiveRate;
  let arqUsdPerBrl = cached?.arqUsdPerBrl ?? CALIBRATED_FALLBACK_BUNDLE.arqUsdPerBrl;
  let pixSource: LiveMarketBundle['pixSource'] = 'cache';

  const liveSpotUsdBrlForFallback =
    spotResult.status === 'fulfilled' && spotResult.value.spotUsdBrl
      ? spotResult.value.spotUsdBrl.bid
      : cached?.spotUsdBrl?.bid ?? null;

  try {
    const pixData = await fetchPixProvidersWithFallbacks(
      usdData.usdProviders,
      bestOficialAsk,
      avgCriptoAsk,
      liveSpotUsdBrlForFallback
    );
    pixProviders = pixData.providers;
    arqLiveRate = pixData.arqLiveRate ?? arqLiveRate;
    arqUsdPerBrl = pixData.arqUsdPerBrl ?? arqUsdPerBrl;
    pixSource = pixData.source;
  } catch {
    // Mantém dados do cache se todas as 3 camadas Pix falharem (offline total)
  }

  let spotUsdBrl: SpotUsdBrlQuote;
  let spotUsdArs: SpotUsdArsQuote;

  if (spotResult.status === 'fulfilled' && spotResult.value.spotUsdBrl) {
    spotUsdBrl = spotResult.value.spotUsdBrl;
  } else if (arqUsdPerBrl && arqUsdPerBrl > 0) {
    // Inferência inteligente a partir da relação USD/BRL do próprio ARQ + spread típico (~0,5%)
    const inferredBid = (1 / arqUsdPerBrl) * 1.005;
    spotUsdBrl = {
      bid: inferredBid,
      ask: inferredBid,
      pctChange: 0,
      updatedAt: new Date().toISOString(),
      source: 'inferred',
    };
  } else {
    spotUsdBrl = cached?.spotUsdBrl ?? CALIBRATED_FALLBACK_BUNDLE.spotUsdBrl;
  }

  if (spotResult.status === 'fulfilled' && spotResult.value.spotUsdArs) {
    spotUsdArs = spotResult.value.spotUsdArs;
  } else {
    spotUsdArs = cached?.spotUsdArs ?? CALIBRATED_FALLBACK_BUNDLE.spotUsdArs;
  }

  const spotEurUsd =
    spotResult.status === 'fulfilled' && spotResult.value.spotEurUsd
      ? spotResult.value.spotEurUsd
      : cached?.spotEurUsd ?? null;

  const isAllCache = pixSource === 'cache' && usdData.source === 'cache';
  if (isAllCache && !cached) {
    throw new Error('Offline sem cache prévio');
  }

  const bundle: LiveMarketBundle = {
    pixProviders,
    arqLiveRate,
    arqUsdPerBrl,
    usdProviders: usdData.usdProviders,
    oficialBanks: usdData.oficialBanks,
    spotUsdBrl,
    spotUsdArs,
    spotEurUsd,
    fetchedAt: new Date().toISOString(),
    pixSource,
    usdSource: usdData.source,
    isFromCache: isAllCache,
  };

  if (!isAllCache) {
    saveCachedMarketBundle(bundle);
  }

  return bundle;
}
