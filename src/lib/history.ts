export type HistorySymbol = 'BRLARS' | 'BRLUSD';
export type HistoryRange = '24h' | '7d' | '30d';

export interface HistoryPoint {
  /** Timestamp agrupado em janelas de 30 min (ms) */
  t: number;
  value: number;
}

export interface ProviderHistory {
  slug: string;
  points: HistoryPoint[];
  current: number;
  min: number;
  max: number;
  avg: number;
  first: number;
  /** Variação % entre o primeiro e o último ponto do período */
  changePct: number;
}

interface RawHistoryRow {
  provider: string;
  symbol: string;
  buy: number | null;
  timestamp: number;
}

interface RawHistoryResponse {
  success?: boolean;
  data?: RawHistoryRow[];
}

const RANGE_MS: Record<HistoryRange, number> = {
  '24h': 864e5,
  '7d': 7 * 864e5,
  '30d': 30 * 864e5,
};

/** Registros por provedor (dados chegam ~a cada 30 min) */
const LIMIT_PER_PROVIDER: Record<HistoryRange, number> = {
  '24h': 120,
  '7d': 600,
  '30d': 2000,
};

const BUCKET_MS = 30 * 60 * 1000;
const CACHE_TTL_MS = 5 * 60 * 1000;
const memoryCache = new Map<string, { at: number; data: ProviderHistory | null }>();

/** Slugs que existem com nome diferente na API de histórico */
const HISTORY_SLUG_ALIASES: Record<string, string[]> = {
  arq: ['arq', 'dolarapp'],
  belo: ['belo', 'belopix'],
  ripio: ['ripio', 'ripiopix'],
  lemon: ['lemon', 'lemoncashpix'],
  peanut: ['peanut', 'peanutpix'],
  'banco-galicia': ['banco-galicia', 'modo'],
};

async function fetchProviderSeries(
  slug: string,
  symbol: HistorySymbol,
  range: HistoryRange,
  signal?: AbortSignal
): Promise<ProviderHistory | null> {
  const cacheKey = `${symbol}|${range}|${slug}`;
  const cached = memoryCache.get(cacheKey);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return cached.data;
  }

  const to = Date.now();
  const from = to - RANGE_MS[range];
  const candidates = HISTORY_SLUG_ALIASES[slug] || [slug];

  for (const apiSlug of candidates) {
    const params = new URLSearchParams({
      symbol,
      from: String(from),
      to: String(to),
      limit: String(LIMIT_PER_PROVIDER[range]),
      provider: apiSlug,
    });

    const res = await fetch(`/api/history?${params.toString()}`, {
      headers: { Accept: 'application/json' },
      signal,
    });
    if (!res.ok) continue;

    const text = await res.text();
    if (text.trimStart().startsWith('<')) continue;
    const json = JSON.parse(text) as RawHistoryResponse;
    const rows = (json.data || []).filter(
      (r) => typeof r.buy === 'number' && r.buy > 0 && Number.isFinite(r.timestamp)
    );
    if (rows.length === 0) continue;

    // Agrupa em janelas de 30 min (mantém o último valor de cada janela)
    const buckets = new Map<number, number>();
    for (const row of rows) {
      const bucket = Math.floor(row.timestamp / BUCKET_MS) * BUCKET_MS;
      buckets.set(bucket, row.buy as number);
    }
    const points = [...buckets.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([t, value]) => ({ t, value }));

    const values = points.map((p) => p.value);
    const current = values[values.length - 1];
    const first = values[0];
    const data: ProviderHistory = {
      slug,
      points,
      current,
      first,
      min: Math.min(...values),
      max: Math.max(...values),
      avg: values.reduce((acc, v) => acc + v, 0) / values.length,
      changePct: first > 0 ? ((current - first) / first) * 100 : 0,
    };
    memoryCache.set(cacheKey, { at: Date.now(), data });
    return data;
  }

  memoryCache.set(cacheKey, { at: Date.now(), data: null });
  return null;
}

export async function fetchHistoryForProviders(
  slugs: string[],
  symbol: HistorySymbol,
  range: HistoryRange,
  signal?: AbortSignal
): Promise<ProviderHistory[]> {
  const results = await Promise.allSettled(
    slugs.map((slug) => fetchProviderSeries(slug, symbol, range, signal))
  );
  return results
    .map((r) => (r.status === 'fulfilled' ? r.value : null))
    .filter((r): r is ProviderHistory => r !== null);
}
