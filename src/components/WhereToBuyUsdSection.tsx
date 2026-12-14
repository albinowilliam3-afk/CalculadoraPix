import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Award,
  Building2,
  Check,
  ChevronDown,
  Clock,
  CreditCard,
  DollarSign,
} from 'lucide-react';
import { formatArs } from '../lib/formatters';
import type { UsdProviderQuote } from '../types/finance';
import { ProviderAvatar } from './ProviderAvatar';

interface WhereToBuyUsdSectionProps {
  oficialBanks: UsdProviderQuote[];
  selectedBankSlug: string | 'manual';
  onSelectBankForCard: (slug: string, bankName: string, ask: number) => void;
}

type BuyFilter = 'all' | '24x7' | 'banks';

export const WhereToBuyUsdSection: React.FC<WhereToBuyUsdSectionProps> = ({
  oficialBanks,
  selectedBankSlug,
  onSelectBankForCard,
}) => {
  const [filter, setFilter] = useState<BuyFilter>('all');
  const [showAll, setShowAll] = useState(false);

  const sortedOficial = useMemo(
    () =>
      [...oficialBanks]
        .filter((b) => typeof b.ask === 'number' && b.ask > 0)
        .sort((a, b) => (a.ask ?? Infinity) - (b.ask ?? Infinity)),
    [oficialBanks]
  );

  const filteredList = useMemo(() => {
    if (filter === '24x7') return sortedOficial.filter((b) => b.is24x7);
    if (filter === 'banks') return sortedOficial.filter((b) => b.isBank);
    return sortedOficial;
  }, [filter, sortedOficial]);

  const count24x7 = useMemo(
    () => sortedOficial.filter((b) => b.is24x7).length,
    [sortedOficial]
  );

  const bestOption = filteredList[0] ?? null;
  const highestAsk =
    sortedOficial.length > 1
      ? sortedOficial[sortedOficial.length - 1].ask ?? 0
      : 0;
  const savingsPer100Usd =
    bestOption?.ask && highestAsk > bestOption.ask
      ? (highestAsk - bestOption.ask) * 100
      : 0;

  const restList = filteredList.slice(1);
  const visibleRest = showAll ? restList : restList.slice(0, 4);

  if (!bestOption) return null;

  const bestAsk = bestOption.ask ?? 0;
  const isBestSelected = selectedBankSlug === bestOption.slug;

  return (
    <section
      id="onde-comprar-dolar"
      aria-label="Onde comprar Dólar Oficial"
      className="bank-surface rounded-[28px] p-5"
    >
      {/* Cabeçalho */}
      <div className="flex flex-wrap items-start justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
            <DollarSign className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-extrabold tracking-tight text-[var(--text-primary)]">
              Onde comprar Dólar Oficial
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              Melhores cotações ao vivo entre {sortedOficial.length} bancos e corretoras
            </p>
          </div>
        </div>

        {/* Filtros rápidos */}
        <div
          role="group"
          aria-label="Filtrar onde comprar dólar oficial"
          className="bank-subtle inline-flex items-center gap-0.5 rounded-xl p-0.5"
        >
          {(
            [
              { id: 'all', label: 'Melhores' },
              { id: '24x7', label: `24/7 (${count24x7})` },
              { id: 'banks', label: 'Bancos CBU' },
            ] as const
          ).map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => {
                setFilter(chip.id);
                setShowAll(false);
              }}
              aria-pressed={filter === chip.id}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                filter === chip.id
                  ? 'bg-[var(--bg-card)] text-[var(--text-primary)] shadow-sm'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

      {/* Destaque #1 — Melhor cotação agora */}
      <div className="mt-4 rounded-2xl border border-emerald-500/30 bg-emerald-500/[0.08] p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--bg-card)] shadow-sm">
              <ProviderAvatar
                src={bestOption.logoUrl}
                name={bestOption.prettyName}
                sizeClass="h-7 w-7"
              />
              <span className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-emerald-600 text-[10px] font-extrabold text-white shadow">
                #1
              </span>
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-white">
                  <Award className="h-2.5 w-2.5" />
                  Melhor preço
                </span>
                {bestOption.is24x7 && (
                  <span className="inline-flex items-center gap-0.5 rounded-md bg-[var(--bg-card)] px-1.5 py-0.5 text-[9px] font-bold text-[var(--text-secondary)]">
                    <Clock className="h-2.5 w-2.5 text-[var(--brand-primary)]" />
                    24/7
                  </span>
                )}
                {bestOption.isBank && (
                  <span className="inline-flex items-center gap-0.5 rounded-md bg-[var(--bg-card)] px-1.5 py-0.5 text-[9px] font-bold text-[var(--text-secondary)]">
                    <Building2 className="h-2.5 w-2.5" />
                    CBU
                  </span>
                )}
              </div>

              <h3 className="mt-1 truncate text-sm sm:text-base font-extrabold text-[var(--text-primary)]">
                {bestOption.prettyName}
              </h3>

              {savingsPer100Usd > 0 && (
                <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  Economize até $ {formatArs(savingsPer100Usd, 0)} a cada US$ 100
                </p>
              )}
            </div>
          </div>

          <div className="text-right shrink-0 tabular-nums">
            <div className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
              Para comprar
            </div>
            <div className="text-xl sm:text-2xl font-extrabold text-[var(--text-primary)] leading-tight">
              $ {formatArs(bestAsk, bestAsk % 1 === 0 ? 0 : 2)}
            </div>
            {bestOption.bid && (
              <div className="text-[10px] font-semibold text-[var(--text-muted)]">
                Venda: ${formatArs(bestOption.bid, 0)}
              </div>
            )}
          </div>
        </div>

        {/* Botões de ação rápida do #1 */}
        <div className="mt-3.5 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() =>
              onSelectBankForCard(bestOption.slug, bestOption.prettyName, bestAsk)
            }
            className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold transition active:scale-95 ${
              isBestSelected
                ? 'bg-[#5664F5] text-white shadow-sm'
                : 'bg-[var(--bg-card)] text-[var(--text-primary)] border border-[var(--border-subtle)] hover:opacity-95'
            }`}
          >
            {isBestSelected ? (
              <>
                <Check className="h-3.5 w-3.5 stroke-[3]" />
                <span>Em uso no Cartão</span>
              </>
            ) : (
              <>
                <CreditCard className="h-3.5 w-3.5 text-[var(--brand-primary)]" />
                <span>Usar no Cartão</span>
              </>
            )}
          </button>

          <a
            href={bestOption.url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-extrabold text-white shadow-sm shadow-emerald-600/20 hover:bg-emerald-700 active:scale-95 transition"
          >
            <span>Ir comprar</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>

      {/* Lista #2 em diante */}
      {visibleRest.length > 0 && (
        <div className="mt-3 space-y-1.5">
          {visibleRest.map((bank, idx) => {
            const rank = idx + 2;
            const askPrice = bank.ask ?? 0;
            const diffFromBest = askPrice - bestAsk;
            const isSelected = selectedBankSlug === bank.slug;

            return (
              <div
                key={bank.slug}
                className={`flex items-center justify-between gap-2.5 rounded-2xl border p-2.5 transition ${
                  isSelected
                    ? 'bg-[#5664F5]/[0.09] border-[#5664F5]/40'
                    : 'bank-subtle border-transparent'
                }`}
              >
                <button
                  type="button"
                  onClick={() =>
                    onSelectBankForCard(bank.slug, bank.prettyName, askPrice)
                  }
                  className="flex flex-1 items-center gap-2.5 min-w-0 text-left active:scale-[0.99] transition"
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--bg-card)] text-[10px] font-extrabold text-[var(--text-muted)] tabular-nums">
                    #{rank}
                  </span>

                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--bg-card)]">
                    <ProviderAvatar
                      src={bank.logoUrl}
                      name={bank.prettyName}
                      sizeClass="h-5 w-5"
                    />
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="truncate text-xs sm:text-sm font-bold text-[var(--text-primary)]">
                        {bank.prettyName}
                      </span>
                      {bank.is24x7 && (
                        <span className="inline-flex items-center gap-0.5 rounded-md bg-[var(--bg-card)] px-1.5 py-0.5 text-[9px] font-semibold text-[var(--text-secondary)]">
                          <Clock className="h-2.5 w-2.5 text-[var(--brand-primary)]" />
                          24/7
                        </span>
                      )}
                      {bank.isBank && (
                        <span className="hidden sm:inline-flex items-center gap-0.5 rounded-md bg-[var(--bg-card)] px-1.5 py-0.5 text-[9px] font-semibold text-[var(--text-muted)]">
                          CBU
                        </span>
                      )}
                    </div>

                    <div className="text-[10px] font-semibold text-[var(--text-muted)] tabular-nums">
                      {diffFromBest <= 0.01
                        ? 'Mesmo preço do #1'
                        : `+$${formatArs(diffFromBest, diffFromBest % 1 === 0 ? 0 : 2)} por US$ 1`}
                      {isSelected ? ' • Em uso' : ''}
                    </div>
                  </div>
                </button>

                <div className="flex items-center gap-2 shrink-0">
                  <div className="text-right tabular-nums">
                    <div className="text-sm font-extrabold text-[var(--text-primary)]">
                      $ {formatArs(askPrice, askPrice % 1 === 0 ? 0 : 2)}
                    </div>
                  </div>

                  <a
                    href={bank.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Comprar dólar em ${bank.prettyName}`}
                    title={`Abrir ${bank.prettyName}`}
                    className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--bg-card)] text-[var(--text-secondary)] hover:text-emerald-600 dark:hover:text-emerald-400 border border-[var(--border-subtle)] transition"
                  >
                    <ArrowUpRight className="h-4 w-4" />
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Botão expandir / recolher todos */}
      {restList.length > 4 && (
        <button
          type="button"
          onClick={() => setShowAll((prev) => !prev)}
          aria-expanded={showAll}
          className="bank-subtle mt-3 flex w-full min-h-[38px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition"
        >
          <span>
            {showAll
              ? 'Mostrar apenas os 5 melhores'
              : `Ver todos os ${filteredList.length} lugares para comprar`}
          </span>
          <ChevronDown
            className={`h-4 w-4 transition-transform ${showAll ? 'rotate-180' : ''}`}
          />
        </button>
      )}

      <p className="mt-3 text-[11px] leading-relaxed text-[var(--text-muted)]">
        💡 <strong>Dica:</strong> compre o Dólar Oficial no banco ou app mais barato e transfira via <strong>CBU/Alias em USD</strong> para quitar a fatura do cartão sem pagar os 30% de imposto.
      </p>
    </section>
  );
};
