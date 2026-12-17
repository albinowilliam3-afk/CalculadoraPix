import React, { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  Download,
  Pencil,
  Plane,
  Plus,
  Trash2,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { EMPIRICAL_EUR_TO_USD_CARD_RATE, roundUp2Decimals } from '../lib/calculator';
import { formatArs, formatBrl, formatUsd, parseFlexibleDecimal } from '../lib/formatters';
import {
  BRL_ACCOUNT_PROFILES,
  computeBrlEffectiveUsdRate,
  EXPENSE_CATEGORIES,
  expensesToCsv,
  getBrlProfile,
  getExpenseLiveArs,
  getExpenseLiveBrl,
  type BrlProfileId,
  type ExpenseCategory,
  type ExpenseCurrency,
  type TripAccountType,
  type TripBook,
  type TripExpense,
  type TripsStore,
} from '../lib/trip';
import type { UsdProviderQuote } from '../types/finance';
import { ProviderAvatar } from './ProviderAvatar';

interface TripViewProps {
  store: TripsStore;
  activeTrip: TripBook;
  oficialBanks: UsdProviderQuote[];
  spotUsdBrl: number;
  spotUsdArs: number;
  usdBrlBandeira: number;
  onSelectTrip: (tripId: string) => void;
  onCreateTrip: (name: string) => void;
  onDeleteTrip: (tripId: string) => void;
  onUpdateTripBank: (bankSlug: string) => void;
  onUpdateTripBrlProfile: (profileId: BrlProfileId) => void;
  onAddExpense: (expense: Omit<TripExpense, 'id' | 'createdAt'>) => void;
  onDeleteExpense: (id: string) => void;
  onClearAccountExpenses: (accountType: TripAccountType) => void;
  onUpdateBudget: (accountType: TripAccountType, amount: number | null) => void;
  onOpenQuickCalc: () => void;
}

function formatOriginalAmount(amount: number, currency: ExpenseCurrency): string {
  if (currency === 'BRL') return `R$ ${formatBrl(amount)}`;
  if (currency === 'USD') return `US$ ${formatUsd(amount)}`;
  if (currency === 'EUR') return `€ ${formatBrl(amount)}`;
  return `$ ${formatArs(amount, 0)} ARS`;
}

export const TripView: React.FC<TripViewProps> = ({
  store,
  activeTrip,
  oficialBanks,
  spotUsdBrl,
  spotUsdArs,
  usdBrlBandeira,
  onSelectTrip,
  onCreateTrip,
  onDeleteTrip,
  onUpdateTripBank,
  onUpdateTripBrlProfile,
  onAddExpense,
  onDeleteExpense,
  onClearAccountExpenses,
  onUpdateBudget,
  onOpenQuickCalc,
}) => {
  const [accountTab, setAccountTab] = useState<TripAccountType>('ars');
  const [filterCat, setFilterCat] = useState<'all' | ExpenseCategory>('all');
  const [isTripSwitcherOpen, setIsTripSwitcherOpen] = useState(false);
  const [newTripName, setNewTripName] = useState('');
  const [isAccountConfigOpen, setIsAccountConfigOpen] = useState(false);
  const [isBudgetEditing, setIsBudgetEditing] = useState(false);
  const [budgetInput, setBudgetInput] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);

  // Modal de adicionar gasto na conta ativa
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [addCurrency, setAddCurrency] = useState<ExpenseCurrency>('BRL');
  const [addAmountInput, setAddAmountInput] = useState('');
  const [addDescInput, setAddDescInput] = useState('');
  const [addCatInput, setAddCatInput] = useState<ExpenseCategory>('comida');

  const selectedBank = useMemo(() => {
    return (
      oficialBanks.find((b) => b.slug === activeTrip.arsBankSlug) ||
      oficialBanks.find((b) => b.slug === 'uala') ||
      oficialBanks[0] ||
      null
    );
  }, [activeTrip.arsBankSlug, oficialBanks]);

  const liveBankAsk = selectedBank?.ask || 1645;
  const brlProfile = getBrlProfile(activeTrip.brlProfileId);
  const liveUsdBrlEffective = computeBrlEffectiveUsdRate(spotUsdBrl, activeTrip.brlProfileId);

  const arsExpenses = useMemo(
    () => activeTrip.expenses.filter((e) => e.accountType === 'ars'),
    [activeTrip.expenses]
  );
  const brlExpenses = useMemo(
    () => activeTrip.expenses.filter((e) => e.accountType === 'brl'),
    [activeTrip.expenses]
  );

  // Totais AO VIVO da Conta em Pesos (ARS)
  const arsTotals = useMemo(() => {
    let liveArs = 0;
    let purchaseArs = 0;
    let totalUsdLocked = 0;
    let totalBrlOriginal = 0;
    const byCat = new Map<ExpenseCategory, number>();

    for (const e of arsExpenses) {
      const currentArs = getExpenseLiveArs(e, liveBankAsk);
      liveArs += currentArs;
      purchaseArs += e.ars;
      if (e.usdLocked && e.usdLocked > 0) totalUsdLocked += e.usdLocked;
      totalBrlOriginal += e.brl;
      byCat.set(e.category, (byCat.get(e.category) || 0) + currentArs);
    }

    return {
      liveArs,
      purchaseArs,
      deltaArs: liveArs - purchaseArs,
      totalUsdLocked,
      totalBrlOriginal,
      byCat,
    };
  }, [arsExpenses, liveBankAsk]);

  // Totais AO VIVO da Conta em Reais (BRL)
  const brlTotals = useMemo(() => {
    let liveBrl = 0;
    let purchaseBrl = 0;
    let totalUsdLocked = 0;
    const byCat = new Map<ExpenseCategory, number>();

    for (const e of brlExpenses) {
      const currentBrl = getExpenseLiveBrl(e, liveUsdBrlEffective);
      liveBrl += currentBrl;
      purchaseBrl += e.brl;
      if (e.usdLocked && e.usdLocked > 0) totalUsdLocked += e.usdLocked;
      byCat.set(e.category, (byCat.get(e.category) || 0) + currentBrl);
    }

    return {
      liveBrl,
      purchaseBrl,
      deltaBrl: liveBrl - purchaseBrl,
      totalUsdLocked,
      byCat,
    };
  }, [brlExpenses, liveUsdBrlEffective]);

  const currentExpenses = accountTab === 'ars' ? arsExpenses : brlExpenses;
  const visibleExpenses = useMemo(() => {
    if (filterCat === 'all') return currentExpenses;
    return currentExpenses.filter((e) => e.category === filterCat);
  }, [currentExpenses, filterCat]);

  const activeBudget = accountTab === 'ars' ? activeTrip.budgetArs : activeTrip.budgetBrl;
  const activeTotal = accountTab === 'ars' ? arsTotals.liveArs : brlTotals.liveBrl;
  const budgetPct = activeBudget && activeBudget > 0 ? Math.min(100, (activeTotal / activeBudget) * 100) : 0;
  const budgetRemaining = activeBudget && activeBudget > 0 ? activeBudget - activeTotal : null;

  const openAddModal = () => {
    setAddCurrency(accountTab === 'ars' ? 'BRL' : 'ARS');
    setAddAmountInput('');
    setAddDescInput('');
    setIsAddOpen(true);
  };

  // Preview em tempo real do modal de novo gasto
  const addPreview = useMemo(() => {
    const val = parseFlexibleDecimal(addAmountInput);
    if (val <= 0) return null;

    let usdLocked: number | null = null;
    if (accountTab === 'ars') {
      if (addCurrency === 'BRL') {
        usdLocked = usdBrlBandeira > 0 ? roundUp2Decimals(val / usdBrlBandeira) : null;
      } else if (addCurrency === 'USD') {
        usdLocked = roundUp2Decimals(val);
      } else if (addCurrency === 'EUR') {
        usdLocked = roundUp2Decimals(val * EMPIRICAL_EUR_TO_USD_CARD_RATE);
      } else {
        usdLocked = null; // Já em ARS fixo
      }
      const arsNow = usdLocked ? usdLocked * liveBankAsk : val;
      const brlRef =
        addCurrency === 'BRL'
          ? val
          : usdLocked
            ? usdLocked * spotUsdBrl
            : liveBankAsk > 0
              ? (val / liveBankAsk) * spotUsdBrl
              : 0;
      return { val, usdLocked, arsNow, brlNow: brlRef };
    }

    // Conta em Reais (BRL)
    if (addCurrency === 'ARS') {
      usdLocked = spotUsdArs > 0 ? roundUp2Decimals(val / spotUsdArs) : null;
    } else if (addCurrency === 'USD') {
      usdLocked = roundUp2Decimals(val);
    } else if (addCurrency === 'EUR') {
      usdLocked = roundUp2Decimals(val * EMPIRICAL_EUR_TO_USD_CARD_RATE);
    } else {
      usdLocked = null; // Já em BRL fixo
    }
    const brlNow = usdLocked ? usdLocked * liveUsdBrlEffective : val;
    const arsRef = addCurrency === 'ARS' ? val : usdLocked ? usdLocked * spotUsdArs : 0;
    return { val, usdLocked, arsNow: arsRef, brlNow };
  }, [
    accountTab,
    addAmountInput,
    addCurrency,
    liveBankAsk,
    liveUsdBrlEffective,
    spotUsdArs,
    spotUsdBrl,
    usdBrlBandeira,
  ]);

  const handleConfirmAdd = () => {
    if (!addPreview) return;
    onAddExpense({
      description: addDescInput.trim(),
      category: addCatInput,
      accountType: accountTab,
      originalCurrency: addCurrency,
      originalAmount: addPreview.val,
      usdLocked: addPreview.usdLocked,
      brl: addPreview.brlNow,
      ars: addPreview.arsNow,
      usd: addPreview.usdLocked,
      methodKind: 'card',
      methodLabel:
        accountTab === 'ars'
          ? selectedBank?.prettyName || 'Conta Pesos'
          : brlProfile.shortName,
      rate:
        addPreview.brlNow > 0 && addPreview.arsNow > 0
          ? addPreview.arsNow / addPreview.brlNow
          : 0,
      cardArsEquivalent: null,
    });
    setIsAddOpen(false);
    setAddAmountInput('');
    setAddDescInput('');
  };

  const handleSaveBudget = () => {
    const val = parseFlexibleDecimal(budgetInput);
    onUpdateBudget(accountTab, val > 0 ? val : null);
    setIsBudgetEditing(false);
  };

  const handleExportCsv = () => {
    if (activeTrip.expenses.length === 0) return;
    const csv = expensesToCsv(activeTrip.expenses, liveBankAsk, liveUsdBrlEffective);
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `gastos-${activeTrip.name.toLowerCase().replace(/\s+/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCreateTripSubmit = () => {
    const name = newTripName.trim();
    if (!name) return;
    onCreateTrip(name);
    setNewTripName('');
    setIsTripSwitcherOpen(false);
  };

  const categoryMeta = (cat: ExpenseCategory) =>
    EXPENSE_CATEGORIES.find((c) => c.id === cat) ||
    EXPENSE_CATEGORIES[EXPENSE_CATEGORIES.length - 1];

  const allowedCurrencies: ExpenseCurrency[] =
    accountTab === 'ars' ? ['BRL', 'USD', 'EUR', 'ARS'] : ['ARS', 'USD', 'EUR', 'BRL'];

  return (
    <section aria-label="Gastos da viagem" className="space-y-4">
      {/* Barra de Viagem Ativa (Múltiplas Viagens) */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setIsTripSwitcherOpen(true)}
          className="bank-surface flex min-h-[42px] min-w-0 items-center gap-2 rounded-2xl px-3.5 py-2 text-left transition active:scale-[0.98]"
        >
          <Plane className="h-4 w-4 shrink-0 text-[var(--brand-primary)]" />
          <span className="truncate text-sm font-black text-[var(--text-primary)]">
            {activeTrip.name}
          </span>
          <ChevronDown className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
        </button>

        <button
          type="button"
          onClick={openAddModal}
          className={`flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-2xl px-3.5 py-2 text-xs font-extrabold text-white shadow-md transition active:scale-95 ${
            accountTab === 'ars'
              ? 'bg-[#5664F5] shadow-indigo-500/25'
              : 'bg-emerald-600 shadow-emerald-600/25'
          }`}
        >
          <Plus className="h-4 w-4" /> Lançar gasto
        </button>
      </div>

      {/* Seletor das 2 Contas Separadas: Pagar em Pesos vs Pagar em Reais */}
      <div
        role="tablist"
        aria-label="Selecionar conta da viagem"
        className="bank-surface grid grid-cols-2 gap-1.5 rounded-2xl p-1.5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={accountTab === 'ars'}
          onClick={() => {
            setAccountTab('ars');
            setFilterCat('all');
            setIsBudgetEditing(false);
            setConfirmClear(false);
          }}
          className={`flex min-h-[46px] flex-col items-center justify-center rounded-xl px-2 py-1.5 text-center transition ${
            accountTab === 'ars'
              ? 'bg-[#5664F5] text-white shadow-md shadow-indigo-500/25'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
          }`}
        >
          <span className="text-xs font-black">🇦🇷 Conta em Pesos</span>
          <span
            className={`text-[10px] font-bold tabular-nums ${
              accountTab === 'ars' ? 'text-white/85' : 'text-[var(--text-muted)]'
            }`}
          >
            $ {formatArs(arsTotals.liveArs, 0)} ({arsExpenses.length})
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={accountTab === 'brl'}
          onClick={() => {
            setAccountTab('brl');
            setFilterCat('all');
            setIsBudgetEditing(false);
            setConfirmClear(false);
          }}
          className={`flex min-h-[46px] flex-col items-center justify-center rounded-xl px-2 py-1.5 text-center transition ${
            accountTab === 'brl'
              ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/25'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
          }`}
        >
          <span className="text-xs font-black">🇧🇷 Conta em Reais</span>
          <span
            className={`text-[10px] font-bold tabular-nums ${
              accountTab === 'brl' ? 'text-white/85' : 'text-[var(--text-muted)]'
            }`}
          >
            R$ {formatBrl(brlTotals.liveBrl)} ({brlExpenses.length})
          </span>
        </button>
      </div>

      {/* Card Hero da Conta Ativa (Visual diferenciado por moeda) */}
      {accountTab === 'ars' ? (
        <div className="neobank-virtual-card rounded-[28px] p-5">
          <div className="relative z-10 flex items-start justify-between gap-2">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-extrabold text-white">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-300 animate-pulse" />
                Atualizado ao vivo em Pesos
              </div>
              <p className="mt-2 text-3xl font-black tracking-tight text-white tabular-nums">
                $ {formatArs(arsTotals.liveArs)}
              </p>
              <p className="mt-0.5 text-xs font-bold text-white/85 tabular-nums">
                Fatura em dólar: US$ {formatUsd(arsTotals.totalUsdLocked)} • {arsExpenses.length}{' '}
                {arsExpenses.length === 1 ? 'gasto' : 'gastos'}
              </p>
            </div>
          </div>

          {/* Banco argentino escolhido para pagar a conta */}
          <button
            type="button"
            onClick={() => setIsAccountConfigOpen(true)}
            className="relative z-10 mt-3.5 flex w-full items-center justify-between gap-2 rounded-2xl bg-white/16 px-3 py-2.5 text-left backdrop-blur-md transition active:scale-[0.99]"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              {selectedBank && (
                <ProviderAvatar
                  src={selectedBank.logoUrl}
                  name={selectedBank.prettyName}
                  sizeClass="h-7 w-7 bg-white p-0.5"
                />
              )}
              <div className="min-w-0">
                <span className="block text-[10px] font-bold text-white/75">
                  Cotação ao vivo para pagar
                </span>
                <span className="block truncate text-xs font-black text-white">
                  {selectedBank?.prettyName || 'Ualá'} • US$ 1 = $ {formatArs(liveBankAsk, 2)}
                </span>
              </div>
            </div>
            <span className="shrink-0 rounded-xl bg-white/20 px-2.5 py-1 text-[10px] font-extrabold text-white">
              Trocar
            </span>
          </button>

          {/* Variação desde o momento da compra */}
          {Math.abs(arsTotals.deltaArs) >= 1 && (
            <div className="relative z-10 mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-black/20 px-3 py-1 text-[11px] font-extrabold text-white">
              {arsTotals.deltaArs <= 0 ? (
                <TrendingDown className="h-3.5 w-3.5 text-emerald-300" />
              ) : (
                <TrendingUp className="h-3.5 w-3.5 text-amber-300" />
              )}
              {arsTotals.deltaArs <= 0
                ? `Dólar caiu: você paga $ ${formatArs(Math.abs(arsTotals.deltaArs), 0)} a menos que na compra`
                : `Dólar subiu: +$ ${formatArs(arsTotals.deltaArs, 0)} em relação ao dia da compra`}
            </div>
          )}

          {/* Orçamento opcional da Conta em Pesos */}
          <div className="relative z-10 mt-3.5 rounded-2xl bg-black/15 p-3">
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
                  placeholder="Orçamento em ARS (ex: 500000)"
                  className="min-h-[38px] flex-1 rounded-xl bg-white/95 px-3 text-xs font-bold text-slate-900 outline-none"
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
            ) : activeBudget ? (
              <div>
                <div className="flex items-center justify-between text-[11px] font-bold text-white/90">
                  <span>Orçamento: $ {formatArs(activeBudget, 0)}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setBudgetInput(String(activeBudget));
                      setIsBudgetEditing(true);
                    }}
                    className="inline-flex items-center gap-1 underline decoration-white/50 underline-offset-2"
                  >
                    <Pencil className="h-3 w-3" /> Editar
                  </button>
                </div>
                <div
                  role="progressbar"
                  aria-valuenow={Math.round(budgetPct)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Progresso do orçamento em Pesos"
                  className="mt-2 h-2 overflow-hidden rounded-full bg-white/25"
                >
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
                    ? `Restam $ ${formatArs(budgetRemaining, 0)} (${(100 - budgetPct).toFixed(0)}%)`
                    : `Ultrapassou $ ${formatArs(Math.abs(budgetRemaining || 0), 0)} do orçamento`}
                </p>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setBudgetInput('');
                  setIsBudgetEditing(true);
                }}
                className="flex w-full items-center justify-between text-xs font-bold text-white/90"
              >
                <span>Definir orçamento em Pesos (opcional)</span>
                <span className="rounded-lg bg-white/20 px-2 py-0.5 text-[10px]">Definir</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        /* Card Hero da Conta em Reais (BRL) — Visual Verde/Teal Conta Global */
        <div
          style={{
            background: 'linear-gradient(135deg, #059669 0%, #0D9488 55%, #0F766E 100%)',
            boxShadow: '0 18px 38px -12px rgba(5, 150, 105, 0.42)',
          }}
          className="relative overflow-hidden rounded-[28px] p-5 text-white"
        >
          <div className="relative z-10 flex items-start justify-between gap-2">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-extrabold text-white">
                <span className="h-1.5 w-1.5 rounded-full bg-lime-300 animate-pulse" />
                Atualizado ao vivo em Reais
              </div>
              <p className="mt-2 text-3xl font-black tracking-tight text-white tabular-nums">
                R$ {formatBrl(brlTotals.liveBrl)}
              </p>
              <p className="mt-0.5 text-xs font-bold text-white/85 tabular-nums">
                Equivalente em dólar: US$ {formatUsd(brlTotals.totalUsdLocked)} •{' '}
                {brlExpenses.length} {brlExpenses.length === 1 ? 'gasto' : 'gastos'}
              </p>
            </div>
          </div>

          {/* Perfil brasileiro escolhido (Nomad / Wise / Cartão BR) */}
          <button
            type="button"
            onClick={() => setIsAccountConfigOpen(true)}
            className="relative z-10 mt-3.5 flex w-full items-center justify-between gap-2 rounded-2xl bg-white/16 px-3 py-2.5 text-left backdrop-blur-md transition active:scale-[0.99]"
          >
            <div className="min-w-0">
              <span className="block text-[10px] font-bold text-white/80">
                {brlProfile.name} • {brlProfile.spreadPct}% spread + {brlProfile.iofPct}% IOF
              </span>
              <span className="block truncate text-xs font-black text-white tabular-nums">
                US$ 1 efetivo = R$ {formatBrl(liveUsdBrlEffective)} (comercial R${' '}
                {formatBrl(spotUsdBrl)})
              </span>
            </div>
            <span className="shrink-0 rounded-xl bg-white/20 px-2.5 py-1 text-[10px] font-extrabold text-white">
              Trocar
            </span>
          </button>

          {/* Variação desde a compra */}
          {Math.abs(brlTotals.deltaBrl) >= 0.05 && (
            <div className="relative z-10 mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-black/20 px-3 py-1 text-[11px] font-extrabold text-white">
              {brlTotals.deltaBrl <= 0 ? (
                <TrendingDown className="h-3.5 w-3.5 text-lime-300" />
              ) : (
                <TrendingUp className="h-3.5 w-3.5 text-amber-300" />
              )}
              {brlTotals.deltaBrl <= 0
                ? `Dólar caiu: R$ ${formatBrl(Math.abs(brlTotals.deltaBrl))} a menos que na compra`
                : `Dólar subiu: +R$ ${formatBrl(brlTotals.deltaBrl)} desde o dia da compra`}
            </div>
          )}

          {/* Orçamento opcional da Conta em Reais */}
          <div className="relative z-10 mt-3.5 rounded-2xl bg-black/15 p-3">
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
                  className="min-h-[38px] flex-1 rounded-xl bg-white/95 px-3 text-xs font-bold text-slate-900 outline-none"
                />
                <button
                  type="button"
                  onClick={handleSaveBudget}
                  aria-label="Salvar orçamento"
                  className="flex h-9 w-9 items-center justify-center rounded-xl bg-lime-500 text-slate-950"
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
            ) : activeBudget ? (
              <div>
                <div className="flex items-center justify-between text-[11px] font-bold text-white/90">
                  <span>Orçamento: R$ {formatBrl(activeBudget)}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setBudgetInput(String(activeBudget));
                      setIsBudgetEditing(true);
                    }}
                    className="inline-flex items-center gap-1 underline decoration-white/50 underline-offset-2"
                  >
                    <Pencil className="h-3 w-3" /> Editar
                  </button>
                </div>
                <div
                  role="progressbar"
                  aria-valuenow={Math.round(budgetPct)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Progresso do orçamento em Reais"
                  className="mt-2 h-2 overflow-hidden rounded-full bg-white/25"
                >
                  <div
                    style={{ width: `${budgetPct}%` }}
                    className={`h-full rounded-full transition-all ${
                      budgetRemaining !== null && budgetRemaining < 0
                        ? 'bg-rose-400'
                        : budgetPct > 80
                          ? 'bg-amber-300'
                          : 'bg-lime-300'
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
                onClick={() => {
                  setBudgetInput('');
                  setIsBudgetEditing(true);
                }}
                className="flex w-full items-center justify-between text-xs font-bold text-white/90"
              >
                <span>Definir orçamento em Reais (opcional)</span>
                <span className="rounded-lg bg-white/20 px-2 py-0.5 text-[10px]">Definir</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Filtros por categoria */}
      {currentExpenses.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setFilterCat('all')}
            className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold transition ${
              filterCat === 'all'
                ? accountTab === 'ars'
                  ? 'bg-[#5664F5] text-white'
                  : 'bg-emerald-600 text-white'
                : 'bank-surface text-[var(--text-secondary)]'
            }`}
          >
            Todos ({currentExpenses.length})
          </button>
          {EXPENSE_CATEGORIES.map((c) => {
            const catTotal =
              accountTab === 'ars'
                ? arsTotals.byCat.get(c.id) || 0
                : brlTotals.byCat.get(c.id) || 0;
            if (catTotal <= 0) return null;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setFilterCat(c.id)}
                className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold transition ${
                  filterCat === c.id
                    ? accountTab === 'ars'
                      ? 'bg-[#5664F5] text-white'
                      : 'bg-emerald-600 text-white'
                    : 'bank-surface text-[var(--text-secondary)]'
                }`}
              >
                {c.emoji} {c.label} •{' '}
                {accountTab === 'ars' ? `$ ${formatArs(catTotal, 0)}` : `R$ ${formatBrl(catTotal)}`}
              </button>
            );
          })}
        </div>
      )}

      {/* Lista de gastos ou estado vazio */}
      {currentExpenses.length === 0 ? (
        <div className="bank-surface flex flex-col items-center rounded-[28px] p-7 text-center">
          <span
            className={`flex h-12 w-12 items-center justify-center rounded-2xl ${
              accountTab === 'ars'
                ? 'bg-[#5664F5]/12 text-[var(--brand-primary)]'
                : 'bg-emerald-500/12 text-[var(--positive-text)]'
            }`}
          >
            <Wallet className="h-6 w-6" />
          </span>
          <h3 className="mt-3 text-base font-black text-[var(--text-primary)]">
            {accountTab === 'ars'
              ? 'Nenhum gasto na Conta em Pesos'
              : 'Nenhum gasto na Conta em Reais'}
          </h3>
          <p className="mt-1 max-w-xs text-xs text-[var(--text-secondary)]">
            {accountTab === 'ars'
              ? 'Lance compras em Reais, Dólares ou Euros. O valor em US$ fica travado e o total em Pesos atualiza em tempo real pela cotação do seu banco.'
              : 'Lance compras em Pesos, Dólares ou Euros. O total em Reais atualiza em tempo real pelo dólar comercial + taxas da Nomad, Wise ou Cartão BR.'}
          </p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={openAddModal}
              className={`min-h-[44px] rounded-2xl px-4 text-xs font-extrabold text-white shadow-md active:scale-95 ${
                accountTab === 'ars' ? 'bg-[#5664F5]' : 'bg-emerald-600'
              }`}
            >
              + Lançar primeiro gasto
            </button>
            <button
              type="button"
              onClick={onOpenQuickCalc}
              className="min-h-[44px] rounded-2xl bg-[var(--bg-subtle)] px-4 text-xs font-extrabold text-[var(--text-primary)] active:scale-95"
            >
              Usar Calculadora
            </button>
          </div>
        </div>
      ) : (
        <div className="bank-surface rounded-[28px] p-4">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-xs font-extrabold text-[var(--text-secondary)]">
              Extrato da conta ({accountTab === 'ars' ? 'Pesos' : 'Reais'})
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
                    onClearAccountExpenses(accountTab);
                    setConfirmClear(false);
                  }}
                  className="rounded-xl bg-rose-600 px-2.5 py-1.5 text-[11px] font-bold text-white"
                >
                  Confirmar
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
              const liveVal =
                accountTab === 'ars'
                  ? getExpenseLiveArs(e, liveBankAsk)
                  : getExpenseLiveBrl(e, liveUsdBrlEffective);
              const origSnapshot = accountTab === 'ars' ? e.ars : e.brl;
              const delta = e.usdLocked ? liveVal - origSnapshot : 0;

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
                      <p className="truncate text-[11px] text-[var(--text-muted)] tabular-nums">
                        {formatOriginalAmount(e.originalAmount, e.originalCurrency)}
                        {e.usdLocked ? ` • US$ ${formatUsd(e.usdLocked)}` : ''} • {dateStr}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <div className="text-right tabular-nums">
                      <p className="text-sm font-black text-[var(--text-primary)]">
                        {accountTab === 'ars'
                          ? `$ ${formatArs(liveVal, 0)}`
                          : `R$ ${formatBrl(liveVal)}`}
                      </p>
                      {Math.abs(delta) >= (accountTab === 'ars' ? 1 : 0.05) ? (
                        <p
                          className={`text-[10.5px] font-bold ${
                            delta <= 0
                              ? 'text-[var(--positive-text)]'
                              : 'text-[var(--negative-text)]'
                          }`}
                        >
                          {delta > 0 ? '+' : ''}
                          {accountTab === 'ars'
                            ? `$ ${formatArs(delta, 0)}`
                            : `R$ ${formatBrl(delta)}`}
                        </p>
                      ) : (
                        <p className="text-[10.5px] font-semibold text-[var(--text-muted)]">
                          {e.usdLocked ? 'ao vivo' : 'fixo'}
                        </p>
                      )}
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

      {/* Modal: Trocar ou criar viagem */}
      {isTripSwitcherOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-sm"
          onClick={() => setIsTripSwitcherOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Gerenciar viagens"
            onClick={(e) => e.stopPropagation()}
            className="bank-surface max-h-[80dvh] w-full max-w-lg overflow-y-auto rounded-t-[28px] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-black">Minhas viagens</h3>
              <button
                type="button"
                onClick={() => setIsTripSwitcherOpen(false)}
                aria-label="Fechar"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <ul className="space-y-1.5">
              {store.trips.map((t) => {
                const isAct = t.id === activeTrip.id;
                return (
                  <li key={t.id} className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectTrip(t.id);
                        setIsTripSwitcherOpen(false);
                      }}
                      className={`flex flex-1 items-center justify-between rounded-2xl px-3.5 py-3 text-left ${
                        isAct
                          ? 'bg-[#5664F5]/12 ring-1 ring-[var(--border-strong)]'
                          : 'bg-[var(--bg-subtle)]'
                      }`}
                    >
                      <div>
                        <span className="block text-sm font-extrabold">{t.name}</span>
                        <span className="block text-[11px] text-[var(--text-muted)]">
                          {t.expenses.length} {t.expenses.length === 1 ? 'gasto' : 'gastos'}
                        </span>
                      </div>
                      {isAct && <Check className="h-4 w-4 text-[var(--brand-primary)]" />}
                    </button>
                    {store.trips.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onDeleteTrip(t.id)}
                        aria-label={`Excluir viagem ${t.name}`}
                        className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--bg-subtle)] text-rose-500"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>

            <div className="mt-4 border-t border-[var(--border-subtle)] pt-4">
              <label className="block text-xs font-bold text-[var(--text-secondary)]" htmlFor="new-trip-name">
                Criar nova viagem
              </label>
              <div className="mt-1.5 flex gap-2">
                <input
                  id="new-trip-name"
                  type="text"
                  maxLength={40}
                  value={newTripName}
                  onChange={(e) => setNewTripName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleCreateTripSubmit();
                  }}
                  placeholder="Ex.: Rio Dez/26 ou Bariloche"
                  className="bank-input flex-1 rounded-xl px-3 py-2.5 text-sm outline-none"
                />
                <button
                  type="button"
                  onClick={handleCreateTripSubmit}
                  disabled={!newTripName.trim()}
                  className="rounded-xl bg-[#5664F5] px-4 text-xs font-extrabold text-white disabled:opacity-40"
                >
                  Criar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Configurar Banco (ARS) ou Perfil de Câmbio (BRL) */}
      {isAccountConfigOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-sm"
          onClick={() => setIsAccountConfigOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Configurar cotação da conta"
            onClick={(e) => e.stopPropagation()}
            className="bank-surface max-h-[80dvh] w-full max-w-lg overflow-y-auto rounded-t-[28px] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
          >
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h3 className="text-base font-black">
                  {accountTab === 'ars'
                    ? 'Qual banco você usa para pagar em Pesos?'
                    : 'Qual conta/cartão você usa em Reais?'}
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  {accountTab === 'ars'
                    ? 'A fatura em US$ será atualizada ao vivo pela venda do dólar desse banco'
                    : 'Aplica o dólar comercial ao vivo + spread e IOF de 3,5% (Decreto 12.499/25)'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAccountConfigOpen(false)}
                aria-label="Fechar"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {accountTab === 'ars' ? (
              <ul className="space-y-1.5">
                {oficialBanks.map((b) => {
                  const isSel = b.slug === selectedBank?.slug;
                  return (
                    <li key={b.slug}>
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateTripBank(b.slug);
                          setIsAccountConfigOpen(false);
                        }}
                        className={`flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left ${
                          isSel
                            ? 'bg-[#5664F5]/12 ring-1 ring-[var(--border-strong)]'
                            : 'hover:bg-[var(--bg-subtle)]'
                        }`}
                      >
                        <ProviderAvatar src={b.logoUrl} name={b.prettyName} sizeClass="h-8 w-8" />
                        <span className="min-w-0 flex-1 truncate text-sm font-bold">
                          {b.prettyName}
                        </span>
                        <span className="text-sm font-black tabular-nums">
                          $ {formatArs(b.ask || 0, 2)}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <ul className="space-y-2">
                {BRL_ACCOUNT_PROFILES.map((p) => {
                  const isSel = p.id === activeTrip.brlProfileId;
                  const rate = computeBrlEffectiveUsdRate(spotUsdBrl, p.id);
                  return (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateTripBrlProfile(p.id);
                          setIsAccountConfigOpen(false);
                        }}
                        className={`flex w-full items-center justify-between gap-3 rounded-2xl px-3.5 py-3 text-left ${
                          isSel
                            ? 'bg-emerald-500/12 ring-1 ring-emerald-500/40'
                            : 'hover:bg-[var(--bg-subtle)]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm font-extrabold">{p.name}</span>
                            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[9.5px] font-black text-[var(--positive-text)]">
                              {p.badge}
                            </span>
                          </div>
                          <span className="block text-[11px] text-[var(--text-muted)]">
                            {p.description}
                          </span>
                        </div>
                        <span className="shrink-0 text-right text-sm font-black tabular-nums">
                          R$ {formatBrl(rate)}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* Modal: Lançar novo gasto (em BRL, USD, EUR ou ARS) */}
      {isAddOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-sm"
          onClick={() => setIsAddOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Lançar novo gasto"
            onClick={(e) => e.stopPropagation()}
            className="bank-surface w-full max-w-lg rounded-t-[28px] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
          >
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h3 className="text-base font-black">
                  {accountTab === 'ars'
                    ? '🇦🇷 Novo gasto (Conta em Pesos)'
                    : '🇧🇷 Novo gasto (Conta em Reais)'}
                </h3>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Escolha a moeda da compra — convertemos para US$ na hora
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAddOpen(false)}
                aria-label="Fechar"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Seletor de Moeda da Compra */}
            <div className="grid grid-cols-4 gap-1.5">
              {allowedCurrencies.map((cur) => (
                <button
                  key={cur}
                  type="button"
                  onClick={() => setAddCurrency(cur)}
                  className={`min-h-[38px] rounded-xl text-xs font-extrabold transition ${
                    addCurrency === cur
                      ? accountTab === 'ars'
                        ? 'bg-[#5664F5] text-white'
                        : 'bg-emerald-600 text-white'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                  }`}
                >
                  {cur === 'BRL'
                    ? '🇧🇷 R$'
                    : cur === 'USD'
                      ? '🇺🇸 US$'
                      : cur === 'EUR'
                        ? '🇪🇺 €'
                        : '🇦🇷 ARS'}
                </button>
              ))}
            </div>

            <label
              className="mt-3 block text-xs font-bold text-[var(--text-secondary)]"
              htmlFor="trip-add-amount"
            >
              Valor em {addCurrency}
            </label>
            <input
              id="trip-add-amount"
              type="text"
              inputMode="decimal"
              value={addAmountInput}
              onChange={(e) => setAddAmountInput(e.target.value)}
              placeholder={addCurrency === 'ARS' ? 'Ex.: 45000' : 'Ex.: 150,00'}
              className="bank-input mt-1 w-full rounded-xl px-3 py-2.5 text-lg font-black outline-none"
            />

            {/* Preview de conversão ao vivo */}
            {addPreview && (
              <div className="mt-2 rounded-xl bg-[var(--bg-subtle)] px-3 py-2 text-xs font-bold text-[var(--text-secondary)] tabular-nums">
                {addPreview.usdLocked ? (
                  <>
                    Trava <strong className="text-[var(--text-primary)]">US$ {formatUsd(addPreview.usdLocked)}</strong> na fatura → hoje dá{' '}
                    <strong className="text-[var(--text-primary)]">
                      {accountTab === 'ars'
                        ? `$ ${formatArs(addPreview.arsNow)}`
                        : `R$ ${formatBrl(addPreview.brlNow)}`}
                    </strong>
                  </>
                ) : (
                  <>
                    Gasto fixo em {addCurrency}:{' '}
                    <strong className="text-[var(--text-primary)]">
                      {formatOriginalAmount(addPreview.val, addCurrency)}
                    </strong>
                  </>
                )}
              </div>
            )}

            <label
              className="mt-3 block text-xs font-bold text-[var(--text-secondary)]"
              htmlFor="trip-add-desc"
            >
              Descrição (opcional)
            </label>
            <input
              id="trip-add-desc"
              type="text"
              maxLength={60}
              value={addDescInput}
              onChange={(e) => setAddDescInput(e.target.value)}
              placeholder="Ex.: Jantar, Uber, Hotel..."
              className="bank-input mt-1 w-full rounded-xl px-3 py-2.5 text-sm outline-none"
            />

            <div className="mt-3 flex flex-wrap gap-1.5">
              {EXPENSE_CATEGORIES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setAddCatInput(c.id)}
                  className={`rounded-full px-3 py-1.5 text-xs font-bold ${
                    addCatInput === c.id
                      ? accountTab === 'ars'
                        ? 'bg-[#5664F5] text-white'
                        : 'bg-emerald-600 text-white'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                  }`}
                >
                  {c.emoji} {c.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleConfirmAdd}
              disabled={!addPreview}
              className={`mt-4 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl text-sm font-extrabold text-white disabled:opacity-40 ${
                accountTab === 'ars' ? 'bg-[#5664F5]' : 'bg-emerald-600'
              }`}
            >
              <Check className="h-4 w-4" /> Salvar na conta
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
