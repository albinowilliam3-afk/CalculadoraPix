import React, { useMemo, useState } from 'react';
import {
  Check,
  Download,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { formatArs, formatBrl, parseFlexibleDecimal } from '../lib/formatters';
import {
  EXPENSE_CATEGORIES,
  expensesToCsv,
  type ExpenseCategory,
  type TripExpense,
  type TripState,
} from '../lib/trip';

interface TripViewProps {
  trip: TripState;
  defaultRateArsPerBrl: number;
  defaultMethodLabel: string;
  defaultMethodKind: 'pix' | 'card';
  onAddExpense: (expense: Omit<TripExpense, 'id' | 'createdAt'>) => void;
  onDeleteExpense: (id: string) => void;
  onClearAll: () => void;
  onUpdateBudget: (budgetBrl: number | null) => void;
  onOpenQuickCalc: () => void;
}

export const TripView: React.FC<TripViewProps> = ({
  trip,
  defaultRateArsPerBrl,
  defaultMethodLabel,
  defaultMethodKind,
  onAddExpense,
  onDeleteExpense,
  onClearAll,
  onUpdateBudget,
  onOpenQuickCalc,
}) => {
  const [filterCat, setFilterCat] = useState<'all' | ExpenseCategory>('all');
  const [isBudgetEditing, setIsBudgetEditing] = useState(false);
  const [budgetInput, setBudgetInput] = useState(
    trip.budgetBrl ? String(trip.budgetBrl) : ''
  );
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [brlInput, setBrlInput] = useState('');
  const [descInput, setDescInput] = useState('');
  const [catInput, setCatInput] = useState<ExpenseCategory>('comida');
  const [confirmClear, setConfirmClear] = useState(false);

  const totals = useMemo(() => {
    let brl = 0;
    let ars = 0;
    let savedArs = 0;
    const byCat = new Map<ExpenseCategory, number>();

    for (const e of trip.expenses) {
      brl += e.brl;
      ars += e.ars;
      if (e.cardArsEquivalent !== null) {
        savedArs += e.cardArsEquivalent - e.ars;
      }
      byCat.set(e.category, (byCat.get(e.category) || 0) + e.brl);
    }

    return { brl, ars, savedArs, byCat };
  }, [trip.expenses]);

  const visibleExpenses = useMemo(() => {
    if (filterCat === 'all') return trip.expenses;
    return trip.expenses.filter((e) => e.category === filterCat);
  }, [filterCat, trip.expenses]);

  const budgetPct =
    trip.budgetBrl && trip.budgetBrl > 0
      ? Math.min(100, (totals.brl / trip.budgetBrl) * 100)
      : 0;
  const budgetRemaining =
    trip.budgetBrl && trip.budgetBrl > 0 ? trip.budgetBrl - totals.brl : null;

  const handleSaveBudget = () => {
    const val = parseFlexibleDecimal(budgetInput);
    onUpdateBudget(val > 0 ? val : null);
    setIsBudgetEditing(false);
  };

  const handleExportCsv = () => {
    if (trip.expenses.length === 0) return;
    const csv = expensesToCsv(trip.expenses);
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gastos-viagem-pesopix-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleManualAdd = () => {
    const brl = parseFlexibleDecimal(brlInput);
    if (brl <= 0) return;
    const rate = defaultRateArsPerBrl > 0 ? defaultRateArsPerBrl : 295;
    onAddExpense({
      description: descInput.trim(),
      category: catInput,
      brl,
      ars: brl * rate,
      usd: null,
      methodKind: defaultMethodKind,
      methodLabel: defaultMethodLabel,
      rate,
      cardArsEquivalent: null,
    });
    setBrlInput('');
    setDescInput('');
    setIsAddOpen(false);
  };

  const categoryMeta = (cat: ExpenseCategory) =>
    EXPENSE_CATEGORIES.find((c) => c.id === cat) || EXPENSE_CATEGORIES[EXPENSE_CATEGORIES.length - 1];

  return (
    <section aria-label="Gastos da viagem" className="space-y-4">
      {/* Card Resumo da Viagem */}
      <div className="neobank-virtual-card rounded-[28px] p-5">
        <div className="relative z-10 flex items-start justify-between gap-2">
          <div>
            <p className="text-xs font-bold text-white/80">Total gasto na viagem</p>
            <p className="mt-1 text-3xl font-black tracking-tight text-white tabular-nums">
              R$ {formatBrl(totals.brl)}
            </p>
            <p className="mt-0.5 text-sm font-bold text-white/85 tabular-nums">
              $ {formatArs(totals.ars)} ARS • {trip.expenses.length}{' '}
              {trip.expenses.length === 1 ? 'compra' : 'compras'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setIsAddOpen(true)}
            className="flex min-h-[42px] items-center gap-1.5 rounded-2xl bg-white/20 px-3.5 py-2 text-xs font-extrabold text-white backdrop-blur-md transition active:scale-95"
          >
            <Plus className="h-4 w-4" /> Adicionar
          </button>
        </div>

        {/* Economia acumulada */}
        {Math.abs(totals.savedArs) >= 1 && (
          <div className="relative z-10 mt-3 inline-flex items-center gap-1.5 rounded-full bg-white/16 px-3 py-1 text-[11px] font-extrabold text-white">
            <Sparkles className="h-3.5 w-3.5" />
            {totals.savedArs >= 0
              ? `Você economizou $ ${formatArs(totals.savedArs, 0)} ARS vs cartão`
              : `Diferença de $ ${formatArs(Math.abs(totals.savedArs), 0)} ARS vs cartão`}
          </div>
        )}

        {/* Orçamento opcional */}
        <div className="relative z-10 mt-4 rounded-2xl bg-black/15 p-3">
          {isBudgetEditing ? (
            <div className="flex items-center gap-2">
              <input
                type="text"
                inputMode="decimal"
                value={budgetInput}
                onChange={(e) => setBudgetInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSaveBudget();
                }}
                placeholder="Orçamento em R$ (ex: 3000)"
                className="min-h-[38px] flex-1 rounded-xl bg-white/90 px-3 text-xs font-bold text-slate-900 outline-none"
              />
              <button
                type="button"
                onClick={handleSaveBudget}
                aria-label="Salvar orçamento"
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500 text-white"
              >
                <Check className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setIsBudgetEditing(false)}
                aria-label="Cancelar"
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/20 text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ) : trip.budgetBrl ? (
            <div>
              <div className="flex items-center justify-between text-[11px] font-bold text-white/90">
                <span>Orçamento: R$ {formatBrl(trip.budgetBrl)}</span>
                <button
                  type="button"
                  onClick={() => {
                    setBudgetInput(String(trip.budgetBrl));
                    setIsBudgetEditing(true);
                  }}
                  className="inline-flex items-center gap-1 underline decoration-white/50 underline-offset-2"
                >
                  <Pencil className="h-3 w-3" /> Editar
                </button>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/25">
                <div
                  style={{ width: `${budgetPct}%` }}
                  className={`h-full rounded-full transition-all ${
                    budgetRemaining !== null && budgetRemaining < 0
                      ? 'bg-rose-400'
                      : budgetPct > 80
                        ? 'bg-amber-300'
                        : 'bg-emerald-300'
                  }`}
                />
              </div>
              <p className="mt-1.5 text-[11px] font-semibold text-white/85">
                {budgetRemaining !== null && budgetRemaining >= 0
                  ? `Restam R$ ${formatBrl(budgetRemaining)} (${(100 - budgetPct).toFixed(0)}%)`
                  : `Ultrapassou R$ ${formatBrl(Math.abs(budgetRemaining || 0))} do orçamento`}
              </p>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setIsBudgetEditing(true)}
              className="flex w-full items-center justify-between text-xs font-bold text-white/90"
            >
              <span>Definir orçamento da viagem (opcional)</span>
              <span className="rounded-lg bg-white/20 px-2 py-0.5 text-[10px]">Definir</span>
            </button>
          )}
        </div>
      </div>

      {/* Filtros por categoria */}
      {trip.expenses.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setFilterCat('all')}
            className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold transition ${
              filterCat === 'all'
                ? 'bg-[#5664F5] text-white'
                : 'bank-surface text-[var(--text-secondary)]'
            }`}
          >
            Todos ({trip.expenses.length})
          </button>
          {EXPENSE_CATEGORIES.map((c) => {
            const catTotal = totals.byCat.get(c.id) || 0;
            if (catTotal <= 0) return null;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setFilterCat(c.id)}
                className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold transition ${
                  filterCat === c.id
                    ? 'bg-[#5664F5] text-white'
                    : 'bank-surface text-[var(--text-secondary)]'
                }`}
              >
                {c.emoji} {c.label} • R$ {formatBrl(catTotal)}
              </button>
            );
          })}
        </div>
      )}

      {/* Lista de gastos ou estado vazio */}
      {trip.expenses.length === 0 ? (
        <div className="bank-surface flex flex-col items-center rounded-[28px] p-8 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#5664F5]/12 text-[var(--brand-primary)]">
            <Wallet className="h-6 w-6" />
          </span>
          <h3 className="mt-3 text-base font-black text-[var(--text-primary)]">
            Nenhum gasto salvo ainda
          </h3>
          <p className="mt-1 max-w-xs text-xs text-[var(--text-secondary)]">
            Calcule qualquer compra na aba Calculadora e toque em <strong>Salvar</strong> para
            acompanhar quanto já gastou na viagem em Reais e Pesos.
          </p>
          <button
            type="button"
            onClick={onOpenQuickCalc}
            className="mt-4 min-h-[44px] rounded-2xl bg-[#5664F5] px-5 text-xs font-extrabold text-white shadow-md shadow-indigo-500/25 active:scale-95"
          >
            Ir para a Calculadora
          </button>
        </div>
      ) : (
        <div className="bank-surface rounded-[28px] p-4">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-xs font-extrabold text-[var(--text-secondary)]">
              Compras registradas
            </h3>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1 rounded-xl bg-[var(--bg-subtle)] px-2.5 py-1.5 text-[11px] font-bold text-[var(--text-primary)] active:scale-95"
              >
                <Download className="h-3.5 w-3.5" /> CSV
              </button>
              {confirmClear ? (
                <button
                  type="button"
                  onClick={() => {
                    onClearAll();
                    setConfirmClear(false);
                  }}
                  className="rounded-xl bg-rose-600 px-2.5 py-1.5 text-[11px] font-bold text-white"
                >
                  Confirmar limpar
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="rounded-xl bg-[var(--bg-subtle)] px-2.5 py-1.5 text-[11px] font-bold text-rose-500"
                >
                  Limpar
                </button>
              )}
            </div>
          </div>

          <ul className="divide-y divide-[var(--border-subtle)]">
            {visibleExpenses.map((e) => {
              const cat = categoryMeta(e.category);
              const dateStr = new Date(e.createdAt).toLocaleString('pt-BR', {
                day: '2-digit',
                month: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
              });
              return (
                <li key={e.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-[var(--bg-subtle)] text-base"
                    >
                      {cat.emoji}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-extrabold text-[var(--text-primary)]">
                        {e.description || cat.label}
                      </p>
                      <p className="truncate text-[11px] text-[var(--text-muted)]">
                        {e.methodLabel} • {dateStr}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <div className="text-right tabular-nums">
                      <p className="text-sm font-black text-[var(--text-primary)]">
                        R$ {formatBrl(e.brl)}
                      </p>
                      <p className="text-[11px] font-semibold text-[var(--text-muted)]">
                        $ {formatArs(e.ars, 0)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteExpense(e.id)}
                      aria-label="Excluir gasto"
                      className="flex h-8 w-8 items-center justify-center rounded-xl text-[var(--text-muted)] hover:bg-rose-500/10 hover:text-rose-500"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Modal de adicionar gasto manual */}
      {isAddOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-sm"
          onClick={() => setIsAddOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Adicionar gasto manual"
            onClick={(e) => e.stopPropagation()}
            className="bank-surface w-full max-w-lg rounded-t-[28px] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-black">Novo gasto</h3>
              <button
                type="button"
                onClick={() => setIsAddOpen(false)}
                aria-label="Fechar"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <label className="block text-xs font-bold text-[var(--text-secondary)]" htmlFor="manual-brl">
              Valor em Reais (R$)
            </label>
            <input
              id="manual-brl"
              type="text"
              inputMode="decimal"
              value={brlInput}
              onChange={(e) => setBrlInput(e.target.value)}
              placeholder="Ex.: 85,50"
              className="bank-input mt-1 w-full rounded-xl px-3 py-2.5 text-base font-bold outline-none"
            />
            <label className="mt-3 block text-xs font-bold text-[var(--text-secondary)]" htmlFor="manual-desc">
              Descrição (opcional)
            </label>
            <input
              id="manual-desc"
              type="text"
              maxLength={60}
              value={descInput}
              onChange={(e) => setDescInput(e.target.value)}
              placeholder="Ex.: Uber aeroporto"
              className="bank-input mt-1 w-full rounded-xl px-3 py-2.5 text-sm outline-none"
            />
            <div className="mt-3 flex flex-wrap gap-1.5">
              {EXPENSE_CATEGORIES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCatInput(c.id)}
                  className={`rounded-full px-3 py-1.5 text-xs font-bold ${
                    catInput === c.id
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
              onClick={handleManualAdd}
              disabled={parseFlexibleDecimal(brlInput) <= 0}
              className="mt-4 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-[#5664F5] text-sm font-extrabold text-white disabled:opacity-40"
            >
              <Check className="h-4 w-4" /> Salvar gasto
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
