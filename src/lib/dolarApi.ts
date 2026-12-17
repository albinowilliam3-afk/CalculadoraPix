export interface ArgentinaDollarQuote {
  casa: 'oficial' | 'blue' | 'bolsa' | 'contadoconliqui' | 'cripto' | 'tarjeta' | string;
  nombre: string;
  compra: number;
  venta: number;
  fechaActualizacion: string;
}

const DOLAR_API_CACHE_KEY = 'pesopix_dolarapi_cache_v1';

export function loadCachedDolarApi(): ArgentinaDollarQuote[] {
  try {
    const raw = localStorage.getItem(DOLAR_API_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as ArgentinaDollarQuote[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

export async function fetchArgentinaDollars(): Promise<ArgentinaDollarQuote[]> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5500);
  try {
    const res = await fetch('https://dolarapi.com/v1/dolares', {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`DolarApi HTTP ${res.status}`);
    const data = (await res.json()) as ArgentinaDollarQuote[];
    const filtered = (data || []).filter(
      (item) =>
        item &&
        typeof item.venta === 'number' &&
        item.venta > 0 &&
        ['oficial', 'blue', 'bolsa', 'cripto', 'tarjeta'].includes(item.casa)
    );
    if (filtered.length > 0) {
      try {
        localStorage.setItem(DOLAR_API_CACHE_KEY, JSON.stringify(filtered));
      } catch {
        // ignore
      }
      return filtered;
    }
    return loadCachedDolarApi();
  } catch {
    return loadCachedDolarApi();
  } finally {
    clearTimeout(timer);
  }
}
