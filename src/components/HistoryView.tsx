import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Loader2,
  SlidersHorizontal,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import { formatArs, formatPct, formatUsd } from '../lib/formatters';
import {
  fetchHistoryForProviders,
  type HistoryRange,
  type HistorySymbol,
  type ProviderHistory,
} from '../lib/history';
import type { PixProviderNormalized } from '../types/finance';
import { ProviderAvatar } from './ProviderAvatar';

const LINE_COLORS = [
  '#2563EB', // Azul
  '#EA580C', // Laranja
  '#059669', // Verde
  '#D97706', // Âmbar
  '#DB2777', // Rosa
  '#7C3AED', // Violeta
  '#0891B2', // Ciano
  '#65A30D', // Lima
];

const DEFAULT_HISTORY_SLUGS = [
  'real-cocos',
  'banco-credicoop',
  'arq',
  'astropay',
  'lemon',
];

const MAX_SELECTED_PROVIDERS = 8;

interface HistoryViewProps {
  pixProviders: PixProviderNormalized[];
}

function formatAxisDate(ms: number, range: HistoryRange): string {
  const d = new Date(ms);
  if (range === '24h') {
    return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}

function formatTooltipDate(ms: number): string {
  const d = new Date(ms);
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getValueAtTimestamp(series: ProviderHistory, t: number): number | null {
  if (series.points.length === 0) return null;
  let best = series.points[0];
  let bestDist = Math.abs(best.t - t);
  for (let i = 1; i < series.points.length; i++) {
    const dist = Math.abs(series.points[i].t - t);
    if (dist < bestDist) {
      best = series.points[i];
      bestDist = dist;
    } else if (series.points[i].t > t) {
      break;
    }
  }
  return best.value;
}

export const HistoryView: React.FC<HistoryViewProps> = ({ pixProviders }) => {
  const [symbol, setSymbol] = useState<HistorySymbol>('BRLARS');
  const [range, setRange] = useState<HistoryRange>('7d');
  const [isPickerOpen, setIsPickerOpen] = useState(false);

  const availableProviders = useMemo(() => {
    const seen = new Set<string>();
    return pixProviders.filter((p) => {
      if (seen.has(p.slug)) return false;
      seen.add(p.slug);
      return true;
    });
  }, [pixProviders]);

  const [selectedSlugs, setSelectedSlugs] = useState<string[]>(() => {
    const existing = DEFAULT_HISTORY_SLUGS.filter((slug) =>
      pixProviders.some((p) => p.slug === slug)
    );
    if (existing.length >= 3) return existing;
    return pixProviders.slice(0, 5).map((p) => p.slug);
  });

  // Se os provedores carregarem depois do mount inicial (ex.: sem cache), preenche o padrão
  useEffect(() => {
    if (selectedSlugs.length === 0 && availableProviders.length > 0) {
      const existing = DEFAULT_HISTORY_SLUGS.filter((slug) =>
        availableProviders.some((p) => p.slug === slug)
      );
      setSelectedSlugs(
        existing.length >= 3
          ? existing
          : availableProviders.slice(0, 5).map((p) => p.slug)
      );
    }
  }, [availableProviders, selectedSlugs.length]);

  const [seriesList, setSeriesList] = useState<ProviderHistory[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const slugsKey = selectedSlugs.join(',');

  useEffect(() => {
    if (selectedSlugs.length === 0) {
      setSeriesList([]);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setHoverTime(null);

    fetchHistoryForProviders(selectedSlugs, symbol, range, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setSeriesList(res);
        if (res.length === 0) {
          setError('Sem dados históricos disponíveis para esses provedores nesse período.');
        }
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setError(
          err instanceof Error
            ? 'Não foi possível carregar o histórico agora.'
            : 'Erro ao carregar histórico.'
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [range, selectedSlugs, slugsKey, symbol]);

  const providerMap = useMemo(() => {
    const map = new Map<string, PixProviderNormalized>();
    for (const p of availableProviders) map.set(p.slug, p);
    return map;
  }, [availableProviders]);

  const colorBySlug = useMemo(() => {
    const map = new Map<string, string>();
    selectedSlugs.forEach((slug, i) => {
      map.set(slug, LINE_COLORS[i % LINE_COLORS.length]);
    });
    return map;
  }, [selectedSlugs]);

  // Calcula limites globais do gráfico
  const chartBounds = useMemo(() => {
    let minT = Infinity;
    let maxT = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;

    for (const s of seriesList) {
      for (const p of s.points) {
        if (p.t < minT) minT = p.t;
        if (p.t > maxT) maxT = p.t;
        if (p.value < minV) minV = p.value;
        if (p.value > maxV) maxV = p.value;
      }
    }

    if (!Number.isFinite(minT) || !Number.isFinite(minV)) {
      return null;
    }

    if (minT === maxT) {
      minT -= 3600_000;
      maxT += 3600_000;
    }
    const padV = Math.max((maxV - minV) * 0.12, symbol === 'BRLARS' ? 1.5 : 0.002);
    return {
      minT,
      maxT,
      minV: Math.max(0, minV - padV),
      maxV: maxV + padV,
    };
  }, [seriesList, symbol]);

  // Ordena provedores do mais barato (menor ARS ou menor USD por R$ 1) para o mais caro
  const sortedSeries = useMemo(() => {
    return [...seriesList].sort((a, b) => {
      const va = hoverTime !== null ? (getValueAtTimestamp(a, hoverTime) ?? a.current) : a.current;
      const vb = hoverTime !== null ? (getValueAtTimestamp(b, hoverTime) ?? b.current) : b.current;
      return va - vb;
    });
  }, [hoverTime, seriesList]);

  // Insight de viajante baseado no melhor provedor selecionado
  const travelerInsight = useMemo(() => {
    if (sortedSeries.length === 0) return null;
    const best = sortedSeries[0];
    const diffPct = best.avg > 0 ? ((best.current - best.avg) / best.avg) * 100 : 0;
    const name = providerMap.get(best.slug)?.prettyName || best.slug;
    const unitLabel = symbol === 'BRLARS' ? 'em Pesos' : 'em Dólar';
    if (diffPct <= -0.4) {
      return {
        tone: 'good' as const,
        text: `${name} custa ${formatPct(Math.abs(diffPct), 1)} menos ${unitLabel} por R$ 1 que a média de ${range}. Bom momento para pagar!`,
      };
    }
    if (diffPct >= 0.4) {
      return {
        tone: 'warn' as const,
        text: `${name} custa ${formatPct(diffPct, 1)} mais ${unitLabel} por R$ 1 que a média de ${range}. Se não for urgente, vale acompanhar.`,
      };
    }
    return {
      tone: 'neutral' as const,
      text: `${name} está estável ${unitLabel} e alinhado com a média de ${range}.`,
    };
  }, [providerMap, range, sortedSeries, symbol]);

  const W = 340;
  const H = 195;
  const PAD_L = 8;
  const PAD_R = 54;
  const PAD_T = 12;
  const PAD_B = 24;
  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;

  const xFor = (t: number) =>
    chartBounds ? PAD_L + ((t - chartBounds.minT) / (chartBounds.maxT - chartBounds.minT)) * plotW : PAD_L;
  const yFor = (v: number) =>
    chartBounds ? PAD_T + (1 - (v - chartBounds.minV) / (chartBounds.maxV - chartBounds.minV)) * plotH : PAD_T;

  const handlePointer = (clientX: number) => {
    if (!svgRef.current || !chartBounds) return;
    const rect = svgRef.current.getBoundingClientRect();
    const relX = ((clientX - rect.left) / rect.width) * W;
    const clamped = Math.min(Math.max(relX, PAD_L), PAD_L + plotW);
    const ratio = (clamped - PAD_L) / plotW;
    setHoverTime(chartBounds.minT + ratio * (chartBounds.maxT - chartBounds.minT));
  };

  const toggleProvider = (slug: string) => {
    setSelectedSlugs((prev) => {
      if (prev.includes(slug)) {
        if (prev.length <= 1) return prev;
        return prev.filter((s) => s !== slug);
      }
      if (prev.length >= MAX_SELECTED_PROVIDERS) return prev;
      return [...prev, slug];
    });
  };

  const formatRate = (val: number) =>
    symbol === 'BRLARS' ? `$ ${formatArs(val)}` : `US$ ${formatUsd(val, 4)}`;

  const yTicks = useMemo(() => {
    if (!chartBounds) return [];
    const steps = 4;
    return Array.from({ length: steps }, (_, i) => {
      const ratio = i / (steps - 1);
      return chartBounds.maxV - ratio * (chartBounds.maxV - chartBounds.minV);
    });
  }, [chartBounds]);

  const xTicks = useMemo(() => {
    if (!chartBounds) return [];
    const steps = 4;
    return Array.from({ length: steps }, (_, i) => {
      const ratio = i / (steps - 1);
      return chartBounds.minT + ratio * (chartBounds.maxT - chartBounds.minT);
    });
  }, [chartBounds]);

  return (
    <section aria-label="Histórico de cotações" className="space-y-4">
      <div className="px-1">
        <h2 className="text-xl font-black tracking-tight text-[var(--text-primary)]">
          Histórico de cotações
        </h2>
        <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
          Veja como o câmbio Pix variou em cada carteira e escolha o melhor momento para pagar.
        </p>
      </div>

      {/* Controles: Moeda (ARS | USD) e Período (24h | 7d | 30d) */}
      <div className="flex items-center justify-between gap-2">
        <div
          role="radiogroup"
          aria-label="Moeda do histórico"
          className="bank-surface grid grid-cols-2 rounded-2xl p-1 text-xs font-extrabold"
        >
          {(
            [
              { id: 'BRLARS', label: 'ARS' },
              { id: 'BRLUSD', label: 'USD' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              role="radio"
              aria-checked={symbol === opt.id}
              onClick={() => setSymbol(opt.id)}
              className={`min-h-[34px] rounded-xl px-3.5 transition ${
                symbol === opt.id
                  ? 'bg-[#5664F5] text-white shadow-sm'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div
          role="radiogroup"
          aria-label="Período do histórico"
          className="bank-surface grid grid-cols-3 rounded-2xl p-1 text-xs font-extrabold"
        >
          {(['24h', '7d', '30d'] as const).map((r) => (
            <button
              key={r}
              type="button"
              role="radio"
              aria-checked={range === r}
              onClick={() => setRange(r)}
              className={`min-h-[34px] rounded-xl px-3 transition ${
                range === r
                  ? 'bg-[var(--tab-active-bg)] text-[var(--tab-active-text)] shadow-sm'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              {r}
            </button>
          ))}
        </div>
      </div>

      {/* Insight rápido para o viajante */}
      {travelerInsight && !loading && (
        <div
          className={`flex items-center gap-2 rounded-2xl px-3.5 py-2.5 text-xs font-semibold ${
            travelerInsight.tone === 'good'
              ? 'bg-emerald-500/12 text-[var(--positive-text)]'
              : travelerInsight.tone === 'warn'
                ? 'bg-amber-500/12 text-amber-600 dark:text-amber-400'
                : 'bank-subtle text-[var(--text-secondary)]'
          }`}
        >
          {travelerInsight.tone === 'good' ? (
            <TrendingDown className="h-4 w-4 shrink-0" />
          ) : (
            <TrendingUp className="h-4 w-4 shrink-0" />
          )}
          <span>{travelerInsight.text}</span>
        </div>
      )}

      {/* Card do Gráfico */}
      <div className="bank-surface rounded-[28px] p-4">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-bold text-[var(--text-muted)]">
              {symbol === 'BRLARS' ? 'Pesos por R$ 1' : 'Dólares por R$ 1'}
            </p>
            <p className="text-xs font-extrabold text-[var(--text-primary)]">
              {hoverTime !== null
                ? formatTooltipDate(hoverTime)
                : 'Agora • deslize sobre o gráfico'}
            </p>
          </div>
          {hoverTime !== null && (
            <button
              type="button"
              onClick={() => setHoverTime(null)}
              className="rounded-lg bg-[var(--bg-subtle)] px-2 py-1 text-[10px] font-bold text-[var(--text-secondary)]"
            >
              Voltar ao atual
            </button>
          )}
        </div>

        {loading ? (
          <div className="flex h-[195px] items-center justify-center gap-2 text-xs font-bold text-[var(--text-muted)]">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--brand-primary)]" />
            Carregando histórico ({range})...
          </div>
        ) : error || !chartBounds ? (
          <div className="flex h-[195px] flex-col items-center justify-center gap-2 text-center text-xs text-[var(--text-muted)]">
            <AlertCircle className="h-5 w-5 text-amber-500" />
            <span>{error || 'Sem dados suficientes para exibir o gráfico.'}</span>
          </div>
        ) : (
          <svg
            ref={svgRef}
            viewBox={`0 0 ${W} ${H}`}
            className="h-[195px] w-full touch-none select-none overflow-visible"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              handlePointer(e.clientX);
            }}
            onPointerMove={(e) => {
              if (e.buttons > 0 || e.pointerType === 'mouse') {
                handlePointer(e.clientX);
              }
            }}
            onPointerLeave={() => setHoverTime(null)}
          >
            {/* Linhas horizontais de grade e eixo Y à direita */}
            {yTicks.map((val, idx) => {
              const y = yFor(val);
              return (
                <g key={idx}>
                  <line
                    x1={PAD_L}
                    x2={PAD_L + plotW}
                    y1={y}
                    y2={y}
                    stroke="currentColor"
                    className="text-[var(--border-subtle)]"
                    strokeDasharray="3 3"
                  />
                  <text
                    x={PAD_L + plotW + 6}
                    y={y + 3}
                    fontSize="9.5"
                    fontWeight="700"
                    fill="currentColor"
                    className="text-[var(--text-muted)]"
                  >
                    {symbol === 'BRLARS'
                      ? `$ ${Math.round(val)}`
                      : val.toFixed(3).replace('.', ',')}
                  </text>
                </g>
              );
            })}

            {/* Labels do eixo X */}
            {xTicks.map((t, idx) => (
              <text
                key={idx}
                x={xFor(t)}
                y={H - 5}
                textAnchor={idx === 0 ? 'start' : idx === xTicks.length - 1 ? 'end' : 'middle'}
                fontSize="9.5"
                fontWeight="600"
                fill="currentColor"
                className="text-[var(--text-muted)]"
              >
                {formatAxisDate(t, range)}
              </text>
            ))}

            {/* Séries (linhas por provedor) */}
            {seriesList.map((s) => {
              const color = colorBySlug.get(s.slug) || LINE_COLORS[0];
              const d = s.points
                .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${xFor(p.t).toFixed(1)},${yFor(p.value).toFixed(1)}`)
                .join(' ');
              return (
                <path
                  key={s.slug}
                  d={d}
                  fill="none"
                  stroke={color}
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              );
            })}

            {/* Crosshair interativo */}
            {hoverTime !== null && (
              <g>
                <line
                  x1={xFor(hoverTime)}
                  x2={xFor(hoverTime)}
                  y1={PAD_T}
                  y2={PAD_T + plotH}
                  stroke="currentColor"
                  className="text-[var(--text-muted)]"
                  strokeWidth="1.2"
                  strokeDasharray="2 2"
                />
                {seriesList.map((s) => {
                  const val = getValueAtTimestamp(s, hoverTime);
                  if (val === null) return null;
                  const color = colorBySlug.get(s.slug) || LINE_COLORS[0];
                  return (
                    <circle
                      key={s.slug}
                      cx={xFor(hoverTime)}
                      cy={yFor(val)}
                      r="4"
                      fill={color}
                      stroke="var(--bg-card)"
                      strokeWidth="1.8"
                    />
                  );
                })}
              </g>
            )}
          </svg>
        )}
      </div>

      {/* Lista de provedores no gráfico */}
      <div className="bank-surface rounded-[28px] p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-extrabold text-[var(--text-primary)]">
              {hoverTime !== null ? formatTooltipDate(hoverTime) : `Variação em ${range}`}
            </p>
            <p className="truncate text-[11px] text-[var(--text-muted)]">
              Menor custo por R$ 1 primeiro
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsPickerOpen(true)}
            className="inline-flex min-h-[36px] shrink-0 whitespace-nowrap items-center gap-1.5 rounded-xl bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-extrabold text-[var(--text-primary)] active:scale-95"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Provedores {selectedSlugs.length}/{availableProviders.length}
          </button>
        </div>

        <ul className="divide-y divide-[var(--border-subtle)]">
          {sortedSeries.map((s, idx) => {
            const meta = providerMap.get(s.slug);
            const name = meta?.prettyName || s.slug;
            const color = colorBySlug.get(s.slug) || LINE_COLORS[0];
            const displayVal =
              hoverTime !== null ? (getValueAtTimestamp(s, hoverTime) ?? s.current) : s.current;
            const isCheaperChange = s.changePct <= 0;

            return (
              <li key={s.slug} className="flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-1">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    style={{ backgroundColor: color }}
                    className="h-8 w-1.5 shrink-0 rounded-full"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-extrabold text-[var(--text-primary)]">
                        {name}
                      </span>
                      {idx === 0 && (
                        <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-black text-[var(--positive-text)]">
                          MELHOR
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
                      Mín {formatRate(s.min)} • Máx {formatRate(s.max)}
                    </p>
                  </div>
                </div>

                <div className="shrink-0 text-right tabular-nums">
                  <p className="text-sm font-black text-[var(--text-primary)]">
                    {formatRate(displayVal)}
                  </p>
                  <p
                    className={`text-[11px] font-bold ${
                      isCheaperChange ? 'text-[var(--positive-text)]' : 'text-[var(--negative-text)]'
                    }`}
                  >
                    {s.changePct > 0 ? '+' : ''}
                    {formatPct(s.changePct, 1)}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Bottom sheet para selecionar provedores */}
      {isPickerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-sm"
          onClick={() => setIsPickerOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Selecionar provedores para o gráfico"
            onClick={(e) => e.stopPropagation()}
            className="bank-surface max-h-[80dvh] w-full max-w-lg overflow-y-auto rounded-t-[28px] p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
          >
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h3 className="text-base font-black">Provedores no gráfico</h3>
                <p className="text-xs text-[var(--text-muted)]">
                  Selecione até {MAX_SELECTED_PROVIDERS} carteiras ({selectedSlugs.length}/{MAX_SELECTED_PROVIDERS})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsPickerOpen(false)}
                aria-label="Fechar"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <ul className="space-y-1">
              {availableProviders.map((p) => {
                const isSelected = selectedSlugs.includes(p.slug);
                const disabled = !isSelected && selectedSlugs.length >= MAX_SELECTED_PROVIDERS;
                const lineColor = isSelected ? colorBySlug.get(p.slug) : undefined;
                return (
                  <li key={p.slug}>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => toggleProvider(p.slug)}
                      className={`flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition disabled:opacity-45 ${
                        isSelected ? 'bg-[#5664F5]/12' : 'hover:bg-[var(--bg-subtle)]'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        style={{ backgroundColor: lineColor || 'transparent' }}
                        className={`h-3 w-3 shrink-0 rounded-full ${
                          lineColor ? '' : 'border border-[var(--border-subtle)]'
                        }`}
                      />
                      <ProviderAvatar src={p.logo} name={p.prettyName} sizeClass="h-7 w-7" />
                      <span className="min-w-0 flex-1 truncate text-sm font-bold">
                        {p.prettyName}
                      </span>
                      <span
                        className={`flex h-6 w-6 items-center justify-center rounded-lg border ${
                          isSelected
                            ? 'border-[#5664F5] bg-[#5664F5] text-white'
                            : 'border-[var(--border-subtle)]'
                        }`}
                      >
                        {isSelected && <Check className="h-3.5 w-3.5" />}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
};
