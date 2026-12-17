import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellRing,
  Calendar,
  Check,
  ChevronDown,
  Download,
  Handshake,
  Pencil,
  Plane,
  Plus,
  Share2,
  Trash2,
  TrendingDown,
  TrendingUp,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import { EMPIRICAL_EUR_TO_USD_CARD_RATE, roundUp2Decimals } from '../lib/calculator';
import {
  formatArs,
  formatBrl,
  formatLiveGroupedInput,
  formatPct,
  formatUsd,
  parseFlexibleDecimal,
} from '../lib/formatters';
import {
  BRL_ACCOUNT_PROFILES,
  buildTripWhatsAppSummary,
  computeBrlEffectiveUsdRate,
  DEFAULT_SPENDING_ALERTS,
  EXPENSE_CATEGORIES,
  expensesToCsv,
  exportTripsBackupJson,
  getBrlProfile,
  getExpenseLiveArs,
  getExpenseLiveBrl,
  parseTripsBackupJson,
  type BrlProfileId,
  type ExpenseCategory,
  type ExpenseCurrency,
  type ExpensePayer,
  type TriggeredSpendingAlert,
  type TripAccountType,
  type TripBook,
  type TripExpense,
  type TripSpendingAlerts,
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
  liveEurToUsd?: number;
  triggeredAlerts?: TriggeredSpendingAlert[];
  onSelectTrip: (tripId: string) => void;
  onCreateTrip: (name: string, days?: number | null) => void;
  onDeleteTrip: (tripId: string) => void;
  onRestoreBackup: (restored: TripsStore) => void;
  onUpdateTripBank: (bankSlug: string) => void;
  onUpdateTripBrlProfile: (profileId: BrlProfileId) => void;
  onUpdateTripMeta: (patch: { days?: number | null; participants?: [string, string] }) => void;
  onUpdateSpendingAlerts: (alerts: TripSpendingAlerts) => void;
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

function isSameLocalDay(iso: string): boolean {
  const d = new Date(iso);
  const now = new Date();
  return (
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  );
}

export const TripView: React.FC<TripViewProps> = ({
  store,
  activeTrip,
  oficialBanks,
  spotUsdBrl,
  spotUsdArs,
  usdBrlBandeira,
  liveEurToUsd,
  triggeredAlerts = [],
  onSelectTrip,
  onCreateTrip,
  onDeleteTrip,
  onRestoreBackup,
  onUpdateTripBank,
  onUpdateTripBrlProfile,
  onUpdateTripMeta,
  onUpdateSpendingAlerts,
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
  const [newTripDays, setNewTripDays] = useState('');
  const [partnerNameInput, setPartnerNameInput] = useState(
    activeTrip.participants?.[1] || 'Parceiro(a)'
  );
  const [backupFeedback, setBackupFeedback] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [isAccountConfigOpen, setIsAccountConfigOpen] = useState(false);
  const [isAlertModalOpen, setIsAlertModalOpen] = useState(false);
  const [alertLocalLimitInput, setAlertLocalLimitInput] = useState('');
  const [alertUsdLimitInput, setAlertUsdLimitInput] = useState('');
  const [isBudgetEditing, setIsBudgetEditing] = useState(false);
  const [budgetInput, setBudgetInput] = useState('');
  const [daysInput, setDaysInput] = useState(activeTrip.days ? String(activeTrip.days) : '');
  const [confirmClear, setConfirmClear] = useState(false);

  // Modal de adicionar gasto na conta ativa
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [addCurrency, setAddCurrency] = useState<ExpenseCurrency>('BRL');
  const [addAmountInput, setAddAmountInput] = useState('');
  const [addDescInput, setAddDescInput] = useState('');
  const [addCatInput, setAddCatInput] = useState<ExpenseCategory>('comida');
  const [addPaidBy, setAddPaidBy] = useState<ExpensePayer>('me');

  const eurToUsdRate =
    liveEurToUsd && liveEurToUsd > 0.5 ? liveEurToUsd : EMPIRICAL_EUR_TO_USD_CARD_RATE;

  const participants: [string, string] =
    activeTrip.participants && activeTrip.participants.length === 2
      ? activeTrip.participants
      : ['Eu', 'Parceiro(a)'];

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

  // Totais AO VIVO da Conta em Pesos (ARS) — separando fatura em dólar vs Pix/fixo
  const arsTotals = useMemo(() => {
    let liveArs = 0;
    let fixedArs = 0;
    let purchaseArs = 0;
    let totalUsdLocked = 0;
    let spentToday = 0;
    let paidByMe = 0;
    let paidByPartner = 0;
    const byCat = new Map<ExpenseCategory, number>();

    for (const e of arsExpenses) {
      const currentArs = getExpenseLiveArs(e, liveBankAsk);
      liveArs += currentArs;
      purchaseArs += e.ars;
      if (e.usdLocked && e.usdLocked > 0) {
        totalUsdLocked += e.usdLocked;
      } else {
        fixedArs += currentArs;
      }
      if (isSameLocalDay(e.createdAt)) spentToday += currentArs;
      if (e.paidBy === 'partner') paidByPartner += currentArs;
      else paidByMe += currentArs;
      byCat.set(e.category, (byCat.get(e.category) || 0) + currentArs);
    }

    return {
      liveArs,
      fixedArs,
      purchaseArs,
      deltaArs: liveArs - purchaseArs,
      totalUsdLocked,
      spentToday,
      paidByMe,
      paidByPartner,
      byCat,
    };
  }, [arsExpenses, liveBankAsk]);

  // Totais AO VIVO da Conta em Reais (BRL)
  const brlTotals = useMemo(() => {
    let liveBrl = 0;
    let fixedBrl = 0;
    let purchaseBrl = 0;
    let totalUsdLocked = 0;
    let spentToday = 0;
    let paidByMe = 0;
    let paidByPartner = 0;
    const byCat = new Map<ExpenseCategory, number>();

    for (const e of brlExpenses) {
      const currentBrl = getExpenseLiveBrl(e, liveUsdBrlEffective);
      liveBrl += currentBrl;
      purchaseBrl += e.brl;
      if (e.usdLocked && e.usdLocked > 0) {
        totalUsdLocked += e.usdLocked;
      } else {
        fixedBrl += currentBrl;
      }
      if (isSameLocalDay(e.createdAt)) spentToday += currentBrl;
      if (e.paidBy === 'partner') paidByPartner += currentBrl;
      else paidByMe += currentBrl;
      byCat.set(e.category, (byCat.get(e.category) || 0) + currentBrl);
    }

    return {
      liveBrl,
      fixedBrl,
      purchaseBrl,
      deltaBrl: liveBrl - purchaseBrl,
      totalUsdLocked,
      spentToday,
      paidByMe,
      paidByPartner,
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
  const activeSpentToday = accountTab === 'ars' ? arsTotals.spentToday : brlTotals.spentToday;
  const budgetPct =
    activeBudget && activeBudget > 0 ? Math.min(100, (activeTotal / activeBudget) * 100) : 0;
  const budgetRemaining = activeBudget && activeBudget > 0 ? activeBudget - activeTotal : null;
  const dailyBudget =
    activeBudget && activeBudget > 0 && activeTrip.days && activeTrip.days > 0
      ? activeBudget / activeTrip.days
      : null;

  // Distribuição visual por categoria
  const categoryBreakdown = useMemo(() => {
    const map = accountTab === 'ars' ? arsTotals.byCat : brlTotals.byCat;
    if (activeTotal <= 0) return [];
    return EXPENSE_CATEGORIES.map((c) => {
      const amount = map.get(c.id) || 0;
      return { ...c, amount, pct: (amount / activeTotal) * 100 };
    })
      .filter((c) => c.amount > 0)
      .sort((a, b) => b.amount - a.amount);
  }, [accountTab, activeTotal, arsTotals.byCat, brlTotals.byCat]);

  // Acerto de contas entre 2 pessoas (exibe automaticamente se houver gasto do parceiro)
  const settlement = useMemo(() => {
    const me = accountTab === 'ars' ? arsTotals.paidByMe : brlTotals.paidByMe;
    const partner = accountTab === 'ars' ? arsTotals.paidByPartner : brlTotals.paidByPartner;
    if (partner <= 0) return null;
    const diff = (me - partner) / 2;
    if (Math.abs(diff) < (accountTab === 'ars' ? 1 : 0.05)) {
      return {
        me,
        partner,
        text: `Tudo quitado entre ${participants[0]} e ${participants[1]}!`,
      };
    }
    const amt =
      accountTab === 'ars'
        ? `$ ${formatArs(Math.abs(diff), 0)}`
        : `R$ ${formatBrl(Math.abs(diff))}`;
    return {
      me,
      partner,
      text:
        diff > 0
          ? `${participants[1]} deve ${amt} para ${participants[0]}`
          : `${participants[0]} deve ${amt} para ${participants[1]}`,
    };
  }, [
    accountTab,
    arsTotals.paidByMe,
    arsTotals.paidByPartner,
    brlTotals.paidByMe,
    brlTotals.paidByPartner,
    participants,
  ]);

  const activeSpendingAlerts = activeTrip.spendingAlerts || DEFAULT_SPENDING_ALERTS;
  const activeAccountAlerts = triggeredAlerts.filter((a) => a.accountType === accountTab);
  const hasActiveAccountAlertConfig =
    accountTab === 'ars'
      ? Boolean(activeSpendingAlerts.arsLimitArs || activeSpendingAlerts.arsLimitUsd)
      : Boolean(activeSpendingAlerts.brlLimitBrl || activeSpendingAlerts.brlLimitUsd);

  const openAlertModal = () => {
    const localVal =
      accountTab === 'ars'
        ? activeSpendingAlerts.arsLimitArs
        : activeSpendingAlerts.brlLimitBrl;
    const usdVal =
      accountTab === 'ars'
        ? activeSpendingAlerts.arsLimitUsd
        : activeSpendingAlerts.brlLimitUsd;
    setAlertLocalLimitInput(
      localVal ? formatLiveGroupedInput(String(localVal).replace('.', ',')) : ''
    );
    setAlertUsdLimitInput(
      usdVal ? formatLiveGroupedInput(String(usdVal).replace('.', ',')) : ''
    );
    setIsAlertModalOpen(true);
  };

  const handleSaveSpendingAlerts = () => {
    const localNum = parseFlexibleDecimal(alertLocalLimitInput);
    const usdNum = parseFlexibleDecimal(alertUsdLimitInput);
    if (accountTab === 'ars') {
      onUpdateSpendingAlerts({
        ...activeSpendingAlerts,
        arsLimitArs: localNum > 0 ? localNum : null,
        arsLimitUsd: usdNum > 0 ? usdNum : null,
      });
    } else {
      onUpdateSpendingAlerts({
        ...activeSpendingAlerts,
        brlLimitBrl: localNum > 0 ? localNum : null,
        brlLimitUsd: usdNum > 0 ? usdNum : null,
      });
    }
    setIsAlertModalOpen(false);
  };

  const openAddModal = () => {
    setAddCurrency(accountTab === 'ars' ? 'BRL' : 'ARS');
    setAddAmountInput('');
    setAddDescInput('');
    setAddPaidBy('me');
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
        usdLocked = roundUp2Decimals(val * eurToUsdRate);
      } else {
        usdLocked = null;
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

    if (addCurrency === 'ARS') {
      usdLocked = spotUsdArs > 0 ? roundUp2Decimals(val / spotUsdArs) : null;
    } else if (addCurrency === 'USD') {
      usdLocked = roundUp2Decimals(val);
    } else if (addCurrency === 'EUR') {
      usdLocked = roundUp2Decimals(val * eurToUsdRate);
    } else {
      usdLocked = null;
    }
    const brlNow = usdLocked ? usdLocked * liveUsdBrlEffective : val;
    const arsRef = addCurrency === 'ARS' ? val : usdLocked ? usdLocked * spotUsdArs : 0;
    return { val, usdLocked, arsNow: arsRef, brlNow };
  }, [
    accountTab,
    addAmountInput,
    addCurrency,
    eurToUsdRate,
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
      paidBy: addPaidBy,
      originalCurrency: addCurrency,
      originalAmount: addPreview.val,
      usdLocked: addPreview.usdLocked,
      brl: addPreview.brlNow,
      ars: addPreview.arsNow,
      usd: addPreview.usdLocked,
      methodKind: addPreview.usdLocked ? 'card' : 'pix',
      methodLabel:
        accountTab === 'ars'
          ? addPreview.usdLocked
            ? selectedBank?.prettyName || 'Cartão USD'
            : 'Pesos fixo'
          : addPreview.usdLocked
            ? brlProfile.shortName
            : 'Reais fixo',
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
    const daysNum = Math.floor(parseFlexibleDecimal(daysInput));
    onUpdateBudget(accountTab, val > 0 ? val : null);
    onUpdateTripMeta({ days: daysNum > 0 ? daysNum : null });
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

  const handleShareWhatsApp = () => {
    const text = buildTripWhatsAppSummary({
      trip: activeTrip,
      accountTab,
      liveBankName: selectedBank?.prettyName || 'Ualá',
      liveBankAsk,
      brlProfileName: brlProfile.name,
      liveUsdBrlEffective,
      totalLive: activeTotal,
      totalUsdLocked: accountTab === 'ars' ? arsTotals.totalUsdLocked : brlTotals.totalUsdLocked,
      count: currentExpenses.length,
      settlementText: settlement?.text ?? null,
    });
    if (navigator.share) {
      navigator.share({ text }).catch(() => {
        window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
      });
    } else {
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
    }
  };

  const handleDownloadBackup = () => {
    const json = exportTripsBackupJson(store);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pesopix-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBackupFeedback('Backup baixado com sucesso!');
  };

  const handleImportBackupFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const restored = parseTripsBackupJson(String(reader.result || ''));
      if (restored) {
        onRestoreBackup(restored);
        setBackupFeedback(`Restaurado (${restored.trips.length} viagens)!`);
      } else {
        setBackupFeedback('Arquivo inválido. Use um backup .json do PesoPix.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleCreateTripSubmit = () => {
    const name = newTripName.trim();
    if (!name) return;
    const daysNum = Math.floor(parseFlexibleDecimal(newTripDays));
    onCreateTrip(name, daysNum > 0 ? daysNum : null);
    setNewTripName('');
    setNewTripDays('');
    setIsTripSwitcherOpen(false);
  };

  const categoryMeta = (cat: ExpenseCategory) =>
    EXPENSE_CATEGORIES.find((c) => c.id === cat) ||
    EXPENSE_CATEGORIES[EXPENSE_CATEGORIES.length - 1];

  const allowedCurrencies: ExpenseCurrency[] =
    accountTab === 'ars' ? ['BRL', 'USD', 'EUR', 'ARS'] : ['ARS', 'USD', 'EUR', 'BRL'];

  return (
    <section aria-label="Gastos da viagem" className="space-y-4">
      {/* Barra de Viagem Ativa (Múltiplas Viagens + Backup) */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            setPartnerNameInput(participants[1]);
            setBackupFeedback(null);
            setIsTripSwitcherOpen(true);
          }}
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

      {/* Seletor das 2 Contas Separadas */}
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

      {/* Banner de Alerta de Limite de Gastos (dispara inclusive se a cotação subir!) */}
      {activeAccountAlerts.length > 0 && (
        <div
          role="alert"
          className="space-y-1.5 rounded-[22px] border border-rose-500/40 bg-rose-500/12 p-3.5 text-xs font-bold text-rose-600 dark:text-rose-300"
        >
          {activeAccountAlerts.map((al) => {
            const fmtVal = (v: number) =>
              al.currency === 'ARS'
                ? `$ ${formatArs(v, 0)}`
                : al.currency === 'BRL'
                  ? `R$ ${formatBrl(v)}`
                  : `US$ ${formatUsd(v)}`;
            return (
              <div key={al.id} className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
                  <span>
                    <strong>Limite atingido ({al.currency}):</strong> {fmtVal(al.currentValue)} /{' '}
                    {fmtVal(al.limitValue)}
                    {al.causedByFxRise ? ' — cruzou pela alta da cotação!' : ''}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={openAlertModal}
                  className="shrink-0 rounded-lg bg-rose-600 px-2 py-1 text-[10px] font-extrabold text-white"
                >
                  Ajustar
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Card Hero da Conta Ativa */}
      {accountTab === 'ars' ? (
        <div className="neobank-virtual-card rounded-[28px] p-5">
          <div className="relative z-10 flex items-start justify-between gap-2">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-extrabold text-white">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-300 animate-pulse" />
                {arsTotals.totalUsdLocked > 0
                  ? 'Atualizado ao vivo em Pesos'
                  : 'Total em Pesos (Pix / fixo)'}
              </div>
              <p className="mt-2 text-3xl font-black tracking-tight text-white tabular-nums">
                $ {formatArs(arsTotals.liveArs)}
              </p>
              <p className="mt-0.5 text-xs font-bold text-white/85 tabular-nums">
                {arsTotals.totalUsdLocked > 0 && (
                  <>Fatura USD: US$ {formatUsd(arsTotals.totalUsdLocked)}</>
                )}
                {arsTotals.totalUsdLocked > 0 && arsTotals.fixedArs > 0 && ' • '}
                {arsTotals.fixedArs > 0 && <>Pix/fixo: $ {formatArs(arsTotals.fixedArs, 0)}</>}
                {arsTotals.totalUsdLocked === 0 && arsTotals.fixedArs === 0 && 'Nenhum gasto ainda'}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={openAlertModal}
                aria-label="Configurar alerta de limite de gastos"
                className={`flex h-9 items-center gap-1 rounded-xl px-2.5 text-[11px] font-extrabold backdrop-blur-md active:scale-95 ${
                  activeAccountAlerts.length > 0
                    ? 'bg-rose-500 text-white animate-pulse'
                    : hasActiveAccountAlertConfig
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-white/20 text-white'
                }`}
              >
                {hasActiveAccountAlertConfig ? (
                  <BellRing className="h-3.5 w-3.5" />
                ) : (
                  <Bell className="h-3.5 w-3.5" />
                )}
                <span>Alerta</span>
              </button>
              {arsExpenses.length > 0 && (
                <button
                  type="button"
                  onClick={handleShareWhatsApp}
                  aria-label="Compartilhar resumo no WhatsApp"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/20 text-white backdrop-blur-md active:scale-95"
                >
                  <Share2 className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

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
                  Cotação ao vivo para pagar fatura USD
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

          {Math.abs(arsTotals.deltaArs) >= 1 && (
            <div className="relative z-10 mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-black/20 px-3 py-1 text-[11px] font-extrabold text-white">
              {arsTotals.deltaArs <= 0 ? (
                <TrendingDown className="h-3.5 w-3.5 text-emerald-300" />
              ) : (
                <TrendingUp className="h-3.5 w-3.5 text-amber-300" />
              )}
              {arsTotals.deltaArs <= 0
                ? `Dólar caiu: $ ${formatArs(Math.abs(arsTotals.deltaArs), 0)} a menos que na compra`
                : `Dólar subiu: +$ ${formatArs(arsTotals.deltaArs, 0)} desde o dia da compra`}
            </div>
          )}

          {/* Orçamento + Meta Diária */}
          <div className="relative z-10 mt-3.5 rounded-2xl bg-black/15 p-3">
            {isBudgetEditing ? (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={budgetInput}
                    onChange={(e) => setBudgetInput(formatLiveGroupedInput(e.target.value))}
                    placeholder="Orçamento em ARS (ex: 500.000)"
                    className="min-h-[38px] flex-1 rounded-xl bg-white/95 px-3 text-xs font-bold text-slate-900 outline-none"
                  />
                  <input
                    type="text"
                    inputMode="numeric"
                    value={daysInput}
                    onChange={(e) => setDaysInput(e.target.value)}
                    placeholder="Dias"
                    className="min-h-[38px] w-16 rounded-xl bg-white/95 px-2 text-center text-xs font-bold text-slate-900 outline-none"
                  />
                </div>
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setIsBudgetEditing(false)}
                    className="rounded-xl bg-white/20 px-3 py-1.5 text-[11px] font-bold text-white"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveBudget}
                    className="rounded-xl bg-emerald-500 px-3 py-1.5 text-[11px] font-extrabold text-white"
                  >
                    Salvar
                  </button>
                </div>
              </div>
            ) : activeBudget ? (
              <div>
                <div className="flex items-center justify-between text-[11px] font-bold text-white/90">
                  <span>
                    Orçamento: $ {formatArs(activeBudget, 0)}
                    {activeTrip.days ? ` (${activeTrip.days}d)` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setBudgetInput(String(activeBudget));
                      setDaysInput(activeTrip.days ? String(activeTrip.days) : '');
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
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-[11px] font-semibold text-white/85 tabular-nums">
                  <span>
                    {budgetRemaining !== null && budgetRemaining >= 0
                      ? `Restam $ ${formatArs(budgetRemaining, 0)}`
                      : `Passou $ ${formatArs(Math.abs(budgetRemaining || 0), 0)}`}
                  </span>
                  {dailyBudget && (
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3 w-3" />
                      Meta/dia: $ {formatArs(dailyBudget, 0)} (hoje: $ {formatArs(activeSpentToday, 0)})
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setBudgetInput('');
                  setDaysInput(activeTrip.days ? String(activeTrip.days) : '');
                  setIsBudgetEditing(true);
                }}
                className="flex w-full items-center justify-between text-xs font-bold text-white/90"
              >
                <span>Definir orçamento &amp; meta diária (opcional)</span>
                <span className="rounded-lg bg-white/20 px-2 py-0.5 text-[10px]">Definir</span>
              </button>
            )}
          </div>
        </div>
      ) : (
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
                {brlTotals.totalUsdLocked > 0 && (
                  <>Equivalente USD: US$ {formatUsd(brlTotals.totalUsdLocked)}</>
                )}
                {brlTotals.totalUsdLocked > 0 && brlTotals.fixedBrl > 0 && ' • '}
                {brlTotals.fixedBrl > 0 && <>Reais fixo: R$ {formatBrl(brlTotals.fixedBrl)}</>}
                {brlTotals.totalUsdLocked === 0 && brlTotals.fixedBrl === 0 && 'Nenhum gasto ainda'}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={openAlertModal}
                aria-label="Configurar alerta de limite de gastos"
                className={`flex h-9 items-center gap-1 rounded-xl px-2.5 text-[11px] font-extrabold backdrop-blur-md active:scale-95 ${
                  activeAccountAlerts.length > 0
                    ? 'bg-rose-500 text-white animate-pulse'
                    : hasActiveAccountAlertConfig
                      ? 'bg-lime-300 text-slate-950'
                      : 'bg-white/20 text-white'
                }`}
              >
                {hasActiveAccountAlertConfig ? (
                  <BellRing className="h-3.5 w-3.5" />
                ) : (
                  <Bell className="h-3.5 w-3.5" />
                )}
                <span>Alerta</span>
              </button>
              {brlExpenses.length > 0 && (
                <button
                  type="button"
                  onClick={handleShareWhatsApp}
                  aria-label="Compartilhar resumo no WhatsApp"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/20 text-white backdrop-blur-md active:scale-95"
                >
                  <Share2 className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsAccountConfigOpen(true)}
            className="relative z-10 mt-3.5 flex w-full items-center justify-between gap-2 rounded-2xl bg-white/16 px-3 py-2.5 text-left backdrop-blur-md transition active:scale-[0.99]"
          >
            <div className="min-w-0">
              <span className="block text-[10px] font-bold text-white/80">
                {brlProfile.name} • {formatPct(brlProfile.spreadPct, 1)} spread +{' '}
                {formatPct(brlProfile.iofPct, 1)} IOF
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

          {/* Orçamento + Meta Diária em Reais */}
          <div className="relative z-10 mt-3.5 rounded-2xl bg-black/15 p-3">
            {isBudgetEditing ? (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={budgetInput}
                    onChange={(e) => setBudgetInput(formatLiveGroupedInput(e.target.value))}
                    placeholder="Orçamento em R$ (ex: 3.000)"
                    className="min-h-[38px] flex-1 rounded-xl bg-white/95 px-3 text-xs font-bold text-slate-900 outline-none"
                  />
                  <input
                    type="text"
                    inputMode="numeric"
                    value={daysInput}
                    onChange={(e) => setDaysInput(e.target.value)}
                    placeholder="Dias"
                    className="min-h-[38px] w-16 rounded-xl bg-white/95 px-2 text-center text-xs font-bold text-slate-900 outline-none"
                  />
                </div>
                <div className="flex justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setIsBudgetEditing(false)}
                    className="rounded-xl bg-white/20 px-3 py-1.5 text-[11px] font-bold text-white"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveBudget}
                    className="rounded-xl bg-lime-400 px-3 py-1.5 text-[11px] font-extrabold text-slate-950"
                  >
                    Salvar
                  </button>
                </div>
              </div>
            ) : activeBudget ? (
              <div>
                <div className="flex items-center justify-between text-[11px] font-bold text-white/90">
                  <span>
                    Orçamento: R$ {formatBrl(activeBudget)}
                    {activeTrip.days ? ` (${activeTrip.days}d)` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setBudgetInput(String(activeBudget));
                      setDaysInput(activeTrip.days ? String(activeTrip.days) : '');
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
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-[11px] font-semibold text-white/85 tabular-nums">
                  <span>
                    {budgetRemaining !== null && budgetRemaining >= 0
                      ? `Restam R$ ${formatBrl(budgetRemaining)}`
                      : `Passou R$ ${formatBrl(Math.abs(budgetRemaining || 0))}`}
                  </span>
                  {dailyBudget && (
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3 w-3" />
                      Meta/dia: R$ {formatBrl(dailyBudget)} (hoje: R$ {formatBrl(activeSpentToday)})
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setBudgetInput('');
                  setDaysInput(activeTrip.days ? String(activeTrip.days) : '');
                  setIsBudgetEditing(true);
                }}
                className="flex w-full items-center justify-between text-xs font-bold text-white/90"
              >
                <span>Definir orçamento &amp; meta diária (opcional)</span>
                <span className="rounded-lg bg-white/20 px-2 py-0.5 text-[10px]">Definir</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Card Acerto de Contas entre 2 pessoas (estilo Tricount leve) */}
      {settlement && (
        <div className="bank-surface flex items-center gap-3 rounded-[22px] p-3.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-[#5664F5]/12 text-[var(--brand-primary)]">
            <Handshake className="h-4.5 w-4.5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-black text-[var(--text-primary)]">{settlement.text}</p>
            <p className="text-[11px] text-[var(--text-muted)] tabular-nums">
              {participants[0]}:{' '}
              {accountTab === 'ars'
                ? `$ ${formatArs(settlement.me, 0)}`
                : `R$ ${formatBrl(settlement.me)}`}{' '}
              • {participants[1]}:{' '}
              {accountTab === 'ars'
                ? `$ ${formatArs(settlement.partner, 0)}`
                : `R$ ${formatBrl(settlement.partner)}`}
            </p>
          </div>
        </div>
      )}

      {/* Gráfico de distribuição por categoria */}
      {categoryBreakdown.length > 0 && (
        <div className="bank-surface rounded-[24px] p-4">
          <p className="text-xs font-extrabold text-[var(--text-secondary)]">
            Distribuição por categoria
          </p>
          <div className="mt-2.5 flex h-2.5 overflow-hidden rounded-full bg-[var(--bg-subtle)]">
            {categoryBreakdown.map((c) => (
              <div
                key={c.id}
                style={{ width: `${c.pct}%`, backgroundColor: c.color }}
                title={`${c.label}: ${formatPct(c.pct, 1)}`}
              />
            ))}
          </div>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setFilterCat('all')}
              className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                filterCat === 'all'
                  ? accountTab === 'ars'
                    ? 'bg-[#5664F5] text-white'
                    : 'bg-emerald-600 text-white'
                  : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
              }`}
            >
              Todos ({currentExpenses.length})
            </button>
            {categoryBreakdown.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setFilterCat(filterCat === c.id ? 'all' : c.id)}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                  filterCat === c.id
                    ? accountTab === 'ars'
                      ? 'bg-[#5664F5] text-white'
                      : 'bg-emerald-600 text-white'
                    : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                }`}
              >
                <span
                  aria-hidden="true"
                  style={{ backgroundColor: c.color }}
                  className="h-2 w-2 rounded-full"
                />
                {c.emoji} {c.label} {Math.round(c.pct)}%
              </button>
            ))}
          </div>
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
              Extrato ({accountTab === 'ars' ? 'Pesos' : 'Reais'})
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
              const dateStr = new Date(e.createdAt).toLocaleDateString('pt-BR', {
                day: '2-digit',
                month: '2-digit',
              });
              const liveVal =
                accountTab === 'ars'
                  ? getExpenseLiveArs(e, liveBankAsk)
                  : getExpenseLiveBrl(e, liveUsdBrlEffective);
              const origSnapshot = accountTab === 'ars' ? e.ars : e.brl;
              const delta = e.usdLocked ? liveVal - origSnapshot : 0;
              const showUsdLocked =
                Boolean(e.usdLocked && e.usdLocked > 0 && e.originalCurrency !== 'USD');
              const payerLabel = e.paidBy === 'partner' ? participants[1] : null;

              return (
                <li key={e.id} className="flex items-center justify-between gap-2.5 py-3">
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
                        {showUsdLocked && e.usdLocked ? ` • US$ ${formatUsd(e.usdLocked)}` : ''}
                        {!e.usdLocked && e.methodLabel ? ` • ${e.methodLabel}` : ''}
                        {payerLabel ? ` • ${payerLabel}` : ''} • {dateStr}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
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
                        <p className="text-[10px] font-semibold text-[var(--text-muted)]">
                          {e.usdLocked ? 'ao vivo' : 'Pix / fixo'}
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

      {/* Modal: Gerenciar viagens + Participante + Backup JSON */}
      {isTripSwitcherOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-sm"
          onClick={() => setIsTripSwitcherOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Gerenciar viagens e backup"
            onClick={(e) => e.stopPropagation()}
            className="bank-surface max-h-[85dvh] w-full max-w-lg overflow-y-auto rounded-t-[28px] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-base font-black">Minhas viagens &amp; Backup</h3>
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
                          {t.days ? ` • ${t.days} dias` : ''}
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

            {/* Criar nova viagem */}
            <div className="mt-4 border-t border-[var(--border-subtle)] pt-4">
              <label
                className="block text-xs font-bold text-[var(--text-secondary)]"
                htmlFor="new-trip-name"
              >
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
                  placeholder="Ex.: Rio Dez/26"
                  className="bank-input min-w-0 flex-1 rounded-xl px-3 py-2 text-sm outline-none"
                />
                <input
                  type="text"
                  inputMode="numeric"
                  value={newTripDays}
                  onChange={(e) => setNewTripDays(e.target.value)}
                  placeholder="Dias"
                  className="bank-input w-16 rounded-xl px-2 py-2 text-center text-sm outline-none"
                />
                <button
                  type="button"
                  onClick={handleCreateTripSubmit}
                  disabled={!newTripName.trim()}
                  className="rounded-xl bg-[#5664F5] px-3.5 text-xs font-extrabold text-white disabled:opacity-40"
                >
                  Criar
                </button>
              </div>
            </div>

            {/* Nome da 2ª pessoa para rachar gastos */}
            <div className="mt-4 border-t border-[var(--border-subtle)] pt-4">
              <label
                className="block text-xs font-bold text-[var(--text-secondary)]"
                htmlFor="partner-name-input"
              >
                Rachar gastos com (opcional)
              </label>
              <div className="mt-1.5 flex gap-2">
                <input
                  id="partner-name-input"
                  type="text"
                  maxLength={24}
                  value={partnerNameInput}
                  onChange={(e) => setPartnerNameInput(e.target.value)}
                  placeholder="Ex.: David"
                  className="bank-input flex-1 rounded-xl px-3 py-2 text-sm outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    const clean = partnerNameInput.trim() || 'Parceiro(a)';
                    onUpdateTripMeta({ participants: [participants[0], clean] });
                    setBackupFeedback(`Participante atualizado para "${clean}"`);
                  }}
                  className="rounded-xl bg-[var(--bg-subtle)] px-3.5 text-xs font-extrabold text-[var(--text-primary)]"
                >
                  Salvar
                </button>
              </div>
            </div>

            {/* Backup e Restauração JSON */}
            <div className="mt-4 border-t border-[var(--border-subtle)] pt-4">
              <p className="text-xs font-bold text-[var(--text-secondary)]">
                Backup de segurança (salve para não perder ao trocar de celular)
              </p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleDownloadBackup}
                  className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-[var(--bg-subtle)] px-3 text-xs font-extrabold text-[var(--text-primary)]"
                >
                  <Download className="h-4 w-4" /> Exportar JSON
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-[var(--bg-subtle)] px-3 text-xs font-extrabold text-[var(--text-primary)]"
                >
                  <Upload className="h-4 w-4" /> Restaurar JSON
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={handleImportBackupFile}
                  className="hidden"
                />
              </div>
              {backupFeedback && (
                <p className="mt-2 text-xs font-bold text-[var(--positive-text)]">
                  {backupFeedback}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: Configurar Banco (ARS) ou Perfil (BRL) */}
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
                    ? 'A fatura em US$ atualiza ao vivo pela venda do dólar desse banco'
                    : 'Aplica dólar comercial ao vivo + spread e IOF de 3,5% (Decreto 12.499/25)'}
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

      {/* Modal: Lançar novo gasto (com moeda + quem pagou) */}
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
            className="bank-surface max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-t-[28px] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
          >
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h3 className="text-base font-black">
                  {accountTab === 'ars'
                    ? '🇦🇷 Novo gasto (Conta em Pesos)'
                    : '🇧🇷 Novo gasto (Conta em Reais)'}
                </h3>
                <p className="text-[11px] text-[var(--text-muted)]">
                  {addCurrency === (accountTab === 'ars' ? 'ARS' : 'BRL')
                    ? `Gasto fixo direto em ${addCurrency}`
                    : 'Converte para US$ na hora e atualiza ao vivo'}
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
              onChange={(e) => setAddAmountInput(formatLiveGroupedInput(e.target.value))}
              placeholder={addCurrency === 'ARS' ? 'Ex.: 45.000' : 'Ex.: 1.500,00'}
              className="bank-input mt-1 w-full rounded-xl px-3 py-2.5 text-lg font-black outline-none"
            />

            {addPreview && (
              <div className="mt-2 rounded-xl bg-[var(--bg-subtle)] px-3 py-2 text-xs font-bold text-[var(--text-secondary)] tabular-nums">
                {addPreview.usdLocked ? (
                  <>
                    Trava{' '}
                    <strong className="text-[var(--text-primary)]">
                      US$ {formatUsd(addPreview.usdLocked)}
                    </strong>{' '}
                    na fatura → hoje dá{' '}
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

            {/* Quem pagou (rachar gastos) */}
            <div className="mt-3 flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[var(--text-secondary)]">Pago por:</span>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'me', label: participants[0] },
                    { id: 'partner', label: participants[1] },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setAddPaidBy(p.id)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-bold ${
                      addPaidBy === p.id
                        ? accountTab === 'ars'
                          ? 'bg-[#5664F5] text-white'
                          : 'bg-emerald-600 text-white'
                        : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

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

      {/* Modal: Configurar Alertas de Limite de Gastos */}
      {isAlertModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-sm"
          onClick={() => setIsAlertModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Alerta de limite de gastos"
            onClick={(e) => e.stopPropagation()}
            className="bank-surface w-full max-w-lg rounded-t-[28px] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
          >
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h3 className="text-base font-black">
                  🔔 Alerta de gastos ({accountTab === 'ars' ? 'Pesos' : 'Reais'})
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  Avisa automaticamente se você cruzar o limite — inclusive se o dólar subir sem
                  novas compras
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAlertModalOpen(false)}
                aria-label="Fechar"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <label
              className="block text-xs font-bold text-[var(--text-secondary)]"
              htmlFor="spending-alert-local"
            >
              {accountTab === 'ars'
                ? 'Avisar se o total em Pesos cruzar ($ ARS — sensível à cotação)'
                : 'Avisar se o total em Reais cruzar (R$ BRL — sensível à cotação)'}
            </label>
            <input
              id="spending-alert-local"
              type="text"
              inputMode="decimal"
              value={alertLocalLimitInput}
              onChange={(e) => setAlertLocalLimitInput(formatLiveGroupedInput(e.target.value))}
              placeholder={accountTab === 'ars' ? 'Ex.: 100.000' : 'Ex.: 1.500'}
              className="bank-input mt-1 w-full rounded-xl px-3 py-2.5 text-base font-black outline-none"
            />

            <label
              className="mt-3 block text-xs font-bold text-[var(--text-secondary)]"
              htmlFor="spending-alert-usd"
            >
              Avisar se a fatura em dólar cruzar (US$ USD)
            </label>
            <input
              id="spending-alert-usd"
              type="text"
              inputMode="decimal"
              value={alertUsdLimitInput}
              onChange={(e) => setAlertUsdLimitInput(formatLiveGroupedInput(e.target.value))}
              placeholder="Ex.: 200"
              className="bank-input mt-1 w-full rounded-xl px-3 py-2.5 text-base font-black outline-none"
            />

            <div className="mt-4 flex gap-2">
              {hasActiveAccountAlertConfig && (
                <button
                  type="button"
                  onClick={() => {
                    if (accountTab === 'ars') {
                      onUpdateSpendingAlerts({
                        ...activeSpendingAlerts,
                        arsLimitArs: null,
                        arsLimitUsd: null,
                      });
                    } else {
                      onUpdateSpendingAlerts({
                        ...activeSpendingAlerts,
                        brlLimitBrl: null,
                        brlLimitUsd: null,
                      });
                    }
                    setIsAlertModalOpen(false);
                  }}
                  className="min-h-[46px] rounded-2xl bg-[var(--bg-subtle)] px-4 text-xs font-extrabold text-rose-500"
                >
                  Desativar
                </button>
              )}
              <button
                type="button"
                onClick={handleSaveSpendingAlerts}
                className={`flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-2xl text-sm font-extrabold text-white ${
                  accountTab === 'ars' ? 'bg-[#5664F5]' : 'bg-emerald-600'
                }`}
              >
                <Check className="h-4 w-4" /> Salvar alerta
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
