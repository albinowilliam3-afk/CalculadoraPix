import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, Check, ChevronDown, CreditCard, Delete, Plus, X } from 'lucide-react';
import { simulateRealPurchase } from '../lib/calculator';
import { formatArs, formatUsd, parseFlexibleDecimal } from '../lib/formatters';
import { EXPENSE_CATEGORIES, type ExpenseCategory, type TripExpense } from '../lib/trip';
import type { PixProviderNormalized } from '../types/finance';
import { ProviderAvatar } from './ProviderAvatar';

const QUICK_STATE_KEY = 'pesopix_quick_calc_v1';

interface QuickCalculatorProps {
  pixProviders: PixProviderNormalized[];
  activeOficialRate: number;
  activeBankName: string;
  usdBrlBandeira: number;
  selectedMethod: string; // 'card' | slug Pix
  onSelectMethod: (method: string) => void;
  onSaveExpense: (expense: Omit<TripExpense, 'id' | 'createdAt'>) => void;
}

interface MethodOption {
  key: string;
  kind: 'pix' | 'card';
  label: string;
  logo: string | null;
  url: string | null;
  /** ARS por R$ 1 (referência para listagem) */
  rate: number;
  usdPerBrl: number | null;
  hasFees: boolean;
}

interface MethodResult {
  ars: number;
  usd: number;
  effectiveRate: number;
}

function loadQuickState(): { amount: string; output: 'ARS' | 'USD' } {
  try {
    const raw = localStorage.getItem(QUICK_STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { amount?: string; output?: 'ARS' | 'USD' };
      return {
        amount: typeof parsed.amount === 'string' ? parsed.amount : '',
        output: parsed.output === 'USD' ? 'USD' : 'ARS',
      };
    }
  } catch {
    // ignore
  }
  return { amount: '', output: 'ARS' };
}

/** "1234,5" -> "1.234,5" mantendo o que o usuário digitou */
function formatTypedBrl(raw: string): string {
  if (!raw) return '0';
  const [intPart, decPart] = raw.split(',');
  const intFormatted = (intPart || '0').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return decPart !== undefined ? `${intFormatted},${decPart}` : intFormatted;
}

export const QuickCalculator: React.FC<QuickCalculatorProps> = ({
  pixProviders,
  activeOficialRate,
  activeBankName,
  usdBrlBandeira,
  selectedMethod,
  onSelectMethod,
  onSaveExpense,
}) => {
  const [initial] = useState(loadQuickState);
  const [amountRaw, setAmountRaw] = useState<string>(initial.amount);
  const [output, setOutput] = useState<'ARS' | 'USD'>(initial.output);
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [isSaveOpen, setIsSaveOpen] = useState(false);
  const [saveDescription, setSaveDescription] = useState('');
  const [saveCategory, setSaveCategory] = useState<ExpenseCategory>('comida');
  const [savedFlash, setSavedFlash] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(QUICK_STATE_KEY, JSON.stringify({ amount: amountRaw, output }));
    } catch {
      // ignore
    }
  }, [amountRaw, output]);

  const amountBrl = parseFlexibleDecimal(amountRaw);

  const cardRateRef =
    usdBrlBandeira > 0 && activeOficialRate > 0 ? activeOficialRate / usdBrlBandeira : 0;

  const options: MethodOption[] = useMemo(() => {
    const pixOpts: MethodOption[] = pixProviders
      .filter((p) => p.effectiveArsPerBrl && p.effectiveArsPerBrl > 0)
      .map((p) => ({
        key: p.slug,
        kind: 'pix' as const,
        label: p.prettyName,
        logo: p.logo,
        url: p.url || null,
        rate: p.effectiveArsPerBrl as number,
        usdPerBrl: p.usdPerBrl,
        hasFees: p.hasFees,
      }));
    const cardOpt: MethodOption = {
      key: 'card',
      kind: 'card',
      label: `Cartão • ${activeBankName}`,
      logo: null,
      url: null,
      rate: cardRateRef,
      usdPerBrl: null,
      hasFees: false,
    };
    return [...pixOpts, cardOpt];
  }, [activeBankName, cardRateRef, pixProviders]);

  const computeFor = useCallback(
    (opt: MethodOption, brl: number): MethodResult => {
      if (brl <= 0) return { ars: 0, usd: 0, effectiveRate: opt.rate };
      if (opt.kind === 'card') {
        const sim = simulateRealPurchase({
          valorBrl: brl,
          cotacaoArq: 0,
          dolarOficialBanco: activeOficialRate,
          usdBrlBandeira,
          metodoACotacaoEstimada: 0,
        });
        return {
          ars: sim.custoTotalCartaoArs,
          usd: sim.dolaresFatura,
          effectiveRate: sim.cotacaoEfetivaExataCartao || opt.rate,
        };
      }
      const ars = brl * opt.rate;
      const usd =
        opt.usdPerBrl && opt.usdPerBrl > 0
          ? brl * opt.usdPerBrl
          : activeOficialRate > 0
            ? ars / activeOficialRate
            : 0;
      return { ars, usd, effectiveRate: opt.rate };
    },
    [activeOficialRate, usdBrlBandeira]
  );

  const ranked = useMemo(() => {
    const base = amountBrl > 0 ? amountBrl : 100;
    return options
      .map((opt) => ({ opt, result: computeFor(opt, base) }))
      .filter((r) => r.result.ars > 0)
      .sort((a, b) => a.result.ars - b.result.ars);
  }, [amountBrl, computeFor, options]);

  const selected =
    options.find((o) => o.key === selectedMethod) ||
    options.find((o) => o.key === 'banco-galicia') ||
    options[0];

  const selectedResult = selected ? computeFor(selected, amountBrl) : null;
  const best = ranked[0];
  const bestResultForAmount = best ? computeFor(best.opt, amountBrl) : null;
  const cardOption = options.find((o) => o.key === 'card');
  const cardResult = cardOption ? computeFor(cardOption, amountBrl) : null;

  const isSelectedBest = best && selected && best.opt.key === selected.key;
  const diffVsBest =
    selectedResult && bestResultForAmount ? selectedResult.ars - bestResultForAmount.ars : 0;

  const pressKey = useCallback((key: string) => {
    setAmountRaw((prev) => {
      if (key === 'back') return prev.slice(0, -1);
      if (key === 'clear') return '';
      if (key === ',') {
        if (prev.includes(',')) return prev;
        return prev === '' ? '0,' : `${prev},`;
      }
      if (!/^\d$/.test(key)) return prev;
      const [intPart, decPart] = prev.split(',');
      if (decPart !== undefined) {
        if (decPart.length >= 2) return prev;
        return `${prev}${key}`;
      }
      if ((intPart || '').length >= 7) return prev;
      if (prev === '0') return key;
      return `${prev}${key}`;
    });
  }, []);

  // Suporte a teclado físico (desktop / tablets com teclado)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isPickerOpen || isSaveOpen) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (/^\d$/.test(e.key)) pressKey(e.key);
      else if (e.key === ',' || e.key === '.') pressKey(',');
      else if (e.key === 'Backspace') pressKey('back');
      else if (e.key === 'Escape') pressKey('clear');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isPickerOpen, isSaveOpen, pressKey]);

  const handleConfirmSave = () => {
    if (!selected || !selectedResult || amountBrl <= 0) return;
    onSaveExpense({
      description: saveDescription.trim(),
      category: saveCategory,
      brl: amountBrl,
      ars: selectedResult.ars,
      usd: selectedResult.usd || null,
      methodKind: selected.kind,
      methodLabel: selected.label,
      rate: selectedResult.effectiveRate,
      cardArsEquivalent: cardResult && cardResult.ars > 0 ? cardResult.ars : null,
    });
    setIsSaveOpen(false);
    setSaveDescription('');
    setSavedFlash(true);
    window.setTimeout(() => setSavedFlash(false), 1800);
  };

  const outputValue =
    selectedResult && amountBrl > 0
      ? output === 'ARS'
        ? `$ ${formatArs(selectedResult.ars)}`
        : `US$ ${formatUsd(selectedResult.usd)}`
      : output === 'ARS'
        ? '$ 0,00'
        : 'US$ 0.00';

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', ',', '0', 'back'];

  return (
    <section aria-label="Calculadora rápida" className="flex flex-col gap-3">
      <div className="bank-surface rounded-[28px] p-5">
        {/* Você paga em Reais */}
        <div className="flex items-center justify-between">
          <span className="text-sm font-bold text-[var(--text-secondary)]">Você paga</span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-extrabold">
            <span aria-hidden="true">🇧🇷</span> BRL
          </span>
        </div>
        <button
          type="button"
          onClick={() => amountRaw && pressKey('clear')}
          aria-label="Valor em reais (toque para limpar)"
          className="mt-1 block w-full text-left"
        >
          <span
            className={`block truncate text-[44px] font-black leading-tight tracking-tight tabular-nums ${
              amountRaw ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
            }`}
          >
            R$ {formatTypedBrl(amountRaw)}
          </span>
        </button>

        <div className="my-3 h-px bg-[var(--border-subtle)]" />

        {/* Custo em Pesos / Dólar */}
        <div className="flex items-center justify-between">
          <span className="text-sm font-bold text-[var(--text-secondary)]">Custa</span>
          <div
            role="radiogroup"
            aria-label="Moeda do resultado"
            className="grid grid-cols-2 rounded-full bg-[var(--bg-subtle)] p-0.5 text-xs font-extrabold"
          >
            {(['ARS', 'USD'] as const).map((cur) => (
              <button
                key={cur}
                type="button"
                role="radio"
                aria-checked={output === cur}
                onClick={() => setOutput(cur)}
                className={`rounded-full px-3.5 py-1.5 transition ${
                  output === cur
                    ? 'bg-[var(--bg-card)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-muted)]'
                }`}
              >
                {cur}
              </button>
            ))}
          </div>
        </div>
        <p
          aria-live="polite"
          className={`mt-1 truncate text-[40px] font-black leading-tight tracking-tight tabular-nums ${
            amountBrl > 0 ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
          }`}
        >
          {outputValue}
        </p>

        {/* Comparação curta */}
        <div className="mt-1 min-h-[20px] text-xs font-semibold">
          {amountBrl <= 0 ? (
            <span className="text-[var(--text-muted)]">Digite quanto vai pagar em reais</span>
          ) : isSelectedBest ? (
            <span className="inline-flex items-center gap-1 text-[var(--positive-text)]">
              <Check className="h-3.5 w-3.5" /> Melhor opção agora
              {selected?.kind === 'pix' && cardResult && cardResult.ars > selectedResult!.ars && (
                <> • economiza $ {formatArs(cardResult.ars - selectedResult!.ars, 0)} vs cartão</>
              )}
            </span>
          ) : best && diffVsBest > 0 ? (
            <button
              type="button"
              onClick={() => onSelectMethod(best.opt.key)}
              className="text-left text-amber-600 dark:text-amber-400 underline decoration-dotted underline-offset-2"
            >
              Com {best.opt.label} pagaria $ {formatArs(diffVsBest, 0)} a menos — trocar
            </button>
          ) : null}
        </div>

        {/* Método selecionado + ações */}
        <div className="mt-3 flex items-stretch gap-2">
          <button
            type="button"
            onClick={() => setIsPickerOpen(true)}
            className="flex min-h-[56px] flex-1 items-center gap-3 rounded-2xl bg-[var(--bg-subtle)] px-3 py-2 text-left transition active:scale-[0.98]"
          >
            {selected?.kind === 'card' ? (
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#5664F5] text-white">
                <CreditCard className="h-4.5 w-4.5" />
              </span>
            ) : (
              <ProviderAvatar src={selected?.logo || ''} name={selected?.label || 'Pix'} sizeClass="h-9 w-9" />
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-extrabold text-[var(--text-primary)]">
                {selected?.label}
              </span>
              <span className="block truncate text-xs font-semibold text-[var(--text-muted)]">
                R$ 1 = $ {formatArs(selectedResult?.effectiveRate || selected?.rate || 0)}
                {selected?.hasFees ? ' • com taxas' : ''}
              </span>
            </span>
            <ChevronDown className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
          </button>

          <button
            type="button"
            onClick={() => setIsSaveOpen(true)}
            disabled={amountBrl <= 0}
            aria-label="Salvar este gasto na viagem"
            className={`flex min-h-[56px] w-[84px] flex-col items-center justify-center gap-0.5 rounded-2xl text-xs font-extrabold transition active:scale-95 disabled:opacity-40 ${
              savedFlash ? 'bg-emerald-500 text-white' : 'bg-[#5664F5] text-white shadow-md shadow-indigo-500/25'
            }`}
          >
            {savedFlash ? <Check className="h-5 w-5" /> : <Plus className="h-5 w-5" />}
            {savedFlash ? 'Salvo!' : 'Salvar'}
          </button>
        </div>

        {selected?.kind === 'pix' && selected.url && (
          <a
            href={selected.url}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 inline-flex items-center gap-1 text-xs font-bold text-[var(--brand-primary)]"
          >
            Abrir {selected.label} para pagar <ArrowUpRight className="h-3.5 w-3.5" />
          </a>
        )}
      </div>

      {/* Teclado numérico */}
      <div className="bank-surface grid grid-cols-3 gap-1 rounded-[28px] p-2" role="group" aria-label="Teclado numérico">
        {keys.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => pressKey(k)}
            onContextMenu={(e) => {
              if (k === 'back') {
                e.preventDefault();
                pressKey('clear');
              }
            }}
            aria-label={k === 'back' ? 'Apagar (segure para limpar)' : k === ',' ? 'Vírgula' : k}
            className="flex h-14 items-center justify-center rounded-2xl text-2xl font-bold text-[var(--text-primary)] transition hover:bg-[var(--bg-subtle)] active:scale-95 active:bg-[var(--bg-subtle)]"
          >
            {k === 'back' ? <Delete className="h-6 w-6" /> : k}
          </button>
        ))}
      </div>

      {/* Seletor de método (bottom sheet) */}
      {isPickerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-sm"
          onClick={() => setIsPickerOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Escolher forma de pagamento"
            onClick={(e) => e.stopPropagation()}
            className="bank-surface max-h-[80dvh] w-full max-w-lg overflow-y-auto rounded-t-[28px] p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
          >
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h2 className="text-base font-black">Como você vai pagar?</h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Ordenado pelo menor custo para R$ {formatTypedBrl(amountRaw || '100')}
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
            <ul className="space-y-1.5">
              {ranked.map(({ opt, result }, idx) => {
                const isSel = opt.key === selected?.key;
                return (
                  <li key={opt.key}>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectMethod(opt.key);
                        setIsPickerOpen(false);
                      }}
                      className={`flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition active:scale-[0.99] ${
                        isSel ? 'bg-[#5664F5]/12 ring-1 ring-[var(--border-strong)]' : 'hover:bg-[var(--bg-subtle)]'
                      }`}
                    >
                      <span className="w-5 text-center text-xs font-black text-[var(--text-muted)]">{idx + 1}</span>
                      {opt.kind === 'card' ? (
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#5664F5] text-white">
                          <CreditCard className="h-4 w-4" />
                        </span>
                      ) : (
                        <ProviderAvatar src={opt.logo || ''} name={opt.label} sizeClass="h-8 w-8" />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-bold">{opt.label}</span>
                          {idx === 0 && (
                            <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-black text-[var(--positive-text)]">
                              MELHOR
                            </span>
                          )}
                        </span>
                        <span className="block text-[11px] text-[var(--text-muted)]">
                          R$ 1 = $ {formatArs(result.effectiveRate)}
                          {opt.hasFees ? ' • com taxas' : ''}
                        </span>
                      </span>
                      <span className="text-right text-sm font-black tabular-nums">
                        $ {formatArs(result.ars, 0)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}

      {/* Salvar gasto (bottom sheet) */}
      {isSaveOpen && selectedResult && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-sm"
          onClick={() => setIsSaveOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Salvar gasto"
            onClick={(e) => e.stopPropagation()}
            className="bank-surface w-full max-w-lg rounded-t-[28px] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
          >
            <div className="mb-3 flex items-start justify-between">
              <div>
                <h2 className="text-base font-black">Salvar gasto da viagem</h2>
                <p className="text-xs text-[var(--text-muted)]">
                  R$ {formatTypedBrl(amountRaw)} • $ {formatArs(selectedResult.ars)} • {selected?.label}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsSaveOpen(false)}
                aria-label="Fechar"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <label className="block text-xs font-bold text-[var(--text-secondary)]" htmlFor="expense-desc">
              Descrição (opcional)
            </label>
            <input
              id="expense-desc"
              type="text"
              autoComplete="off"
              maxLength={60}
              value={saveDescription}
              onChange={(e) => setSaveDescription(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleConfirmSave();
              }}
              placeholder="Ex.: Almoço em Copacabana"
              className="bank-input mt-1 w-full rounded-xl px-3 py-2.5 text-sm outline-none"
            />
            <div className="mt-3 flex flex-wrap gap-1.5">
              {EXPENSE_CATEGORIES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSaveCategory(c.id)}
                  aria-pressed={saveCategory === c.id}
                  className={`rounded-full px-3 py-1.5 text-xs font-bold transition ${
                    saveCategory === c.id
                      ? 'bg-[#5664F5] text-white'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                  }`}
                >
                  {c.emoji} {c.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleConfirmSave}
              className="mt-4 flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl bg-[#5664F5] text-sm font-extrabold text-white shadow-md shadow-indigo-500/25 active:scale-[0.98]"
            >
              <Check className="h-4 w-4" /> Salvar gasto
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
