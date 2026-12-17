import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpDown,
  ArrowUpRight,
  Check,
  ChevronDown,
  CreditCard,
  Delete,
  Filter,
  Plus,
  Share2,
  Users,
} from 'lucide-react';
import { filterRealPixProviders } from '../lib/apiService';
import { roundUp2Decimals, simulateRealPurchase } from '../lib/calculator';
import { formatArs, formatBrl, formatUsd, parseFlexibleDecimal } from '../lib/formatters';
import type { MyAppsState } from '../lib/myApps';
import {
  EXPENSE_CATEGORIES,
  type ExpenseCategory,
  type TripAccountType,
  type TripExpense,
} from '../lib/trip';
import type { PixProviderNormalized, UsdProviderQuote } from '../types/finance';
import { BottomSheet } from './BottomSheet';
import { PixDiamondIcon, ProviderAvatar } from './ProviderAvatar';

const QUICK_STATE_KEY = 'pesopix_quick_calc_v2';

interface QuickCalculatorProps {
  pixProviders: PixProviderNormalized[];
  oficialBanks: UsdProviderQuote[];
  activeOficialRate: number;
  activeBankName: string;
  selectedBankSlug: string;
  defaultPixSlug: string;
  usdBrlBandeira: number;
  spotUsdArs: number;
  selectedMethod: string; // 'card' | slug Pix
  myApps: MyAppsState;
  onToggleMyAppsEnabled: () => void;
  onToggleMyAppSlug: (slug: string) => void;
  onSelectMethod: (method: string) => void;
  onSelectBank: (bankSlug: string) => void;
  onSaveExpense: (expense: Omit<TripExpense, 'id' | 'createdAt'>) => void;
}

interface MethodOption {
  key: string;
  kind: 'pix' | 'card';
  label: string;
  logo: string | null;
  url: string | null;
  rate: number;
  usdPerBrl: number | null;
  hasFees: boolean;
}

interface MethodResult {
  brl: number;
  ars: number;
  usd: number;
  effectiveRate: number;
}

function loadQuickState(): {
  amount: string;
  output: 'ARS' | 'USD';
  direction: 'BRL_TO_ARS' | 'ARS_TO_BRL';
} {
  try {
    const raw = localStorage.getItem(QUICK_STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as {
        amount?: string;
        output?: 'ARS' | 'USD';
        direction?: 'BRL_TO_ARS' | 'ARS_TO_BRL';
      };
      return {
        amount: typeof parsed.amount === 'string' ? parsed.amount : '',
        output: parsed.output === 'USD' ? 'USD' : 'ARS',
        direction: parsed.direction === 'ARS_TO_BRL' ? 'ARS_TO_BRL' : 'BRL_TO_ARS',
      };
    }
  } catch {
    // ignore
  }
  return { amount: '', output: 'ARS', direction: 'BRL_TO_ARS' };
}

function formatTypedNumber(raw: string): string {
  if (!raw) return '0';
  const [intPart, decPart] = raw.split(',');
  const intFormatted = (intPart || '0').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return decPart !== undefined ? `${intFormatted},${decPart}` : intFormatted;
}

export const QuickCalculator: React.FC<QuickCalculatorProps> = ({
  pixProviders,
  oficialBanks,
  activeOficialRate,
  activeBankName,
  selectedBankSlug,
  defaultPixSlug,
  usdBrlBandeira,
  spotUsdArs,
  selectedMethod,
  myApps,
  onToggleMyAppsEnabled,
  onToggleMyAppSlug,
  onSelectMethod,
  onSelectBank,
  onSaveExpense,
}) => {
  const [initial] = useState(loadQuickState);
  const [amountRaw, setAmountRaw] = useState<string>(initial.amount);
  const [output, setOutput] = useState<'ARS' | 'USD'>(initial.output);
  const [direction, setDirection] = useState<'BRL_TO_ARS' | 'ARS_TO_BRL'>(initial.direction);
  const [splitPeople, setSplitPeople] = useState<number>(1);
  const [isSplitOpen, setIsSplitOpen] = useState<boolean>(false);
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const [pickerTab, setPickerTab] = useState<'pix' | 'card'>(
    selectedMethod === 'card' ? 'card' : 'pix'
  );
  const [isEditMyApps, setIsEditMyApps] = useState(false);
  const [isSaveOpen, setIsSaveOpen] = useState(false);
  const [saveDescription, setSaveDescription] = useState('');
  const [saveCategory, setSaveCategory] = useState<ExpenseCategory>('comida');
  const [saveAccountType, setSaveAccountType] = useState<TripAccountType>('ars');
  const [savedFlash, setSavedFlash] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(
        QUICK_STATE_KEY,
        JSON.stringify({ amount: amountRaw, output, direction })
      );
    } catch {
      // ignore
    }
  }, [amountRaw, direction, output]);

  const inputNumeric = parseFlexibleDecimal(amountRaw);
  const isReverse = direction === 'ARS_TO_BRL';

  // APENAS carteiras Pix reais (sem Banco Macro, Santander, Patagonia etc.)
  const realPixWallets = useMemo(() => filterRealPixProviders(pixProviders), [pixProviders]);

  const cardRateRef =
    usdBrlBandeira > 0 && activeOficialRate > 0 ? activeOficialRate / usdBrlBandeira : 0;

  const pixOptions: MethodOption[] = useMemo(() => {
    return realPixWallets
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
  }, [realPixWallets]);

  const activeBankOption = useMemo(
    () => oficialBanks.find((b) => b.slug === selectedBankSlug) || null,
    [oficialBanks, selectedBankSlug]
  );

  const cardOption: MethodOption = useMemo(
    () => ({
      key: 'card',
      kind: 'card',
      label: `Cartão • ${activeBankName}`,
      logo: activeBankOption?.logoUrl || null,
      url: null,
      rate: cardRateRef,
      usdPerBrl: null,
      hasFees: false,
    }),
    [activeBankName, activeBankOption?.logoUrl, cardRateRef]
  );

  const allOptions = useMemo(() => [...pixOptions, cardOption], [cardOption, pixOptions]);

  const visiblePixOptions = useMemo(() => {
    if (!myApps.enabled || myApps.slugs.length === 0) return pixOptions;
    const allowed = new Set(myApps.slugs);
    const filtered = pixOptions.filter((o) => allowed.has(o.key));
    return filtered.length > 0 ? filtered : pixOptions;
  }, [myApps.enabled, myApps.slugs, pixOptions]);

  const visibleBanks = useMemo(() => {
    if (!myApps.enabled || myApps.slugs.length === 0) return oficialBanks;
    const allowed = new Set(myApps.slugs);
    const filtered = oficialBanks.filter((b) => allowed.has(b.slug));
    return filtered.length > 0 ? filtered : oficialBanks;
  }, [myApps.enabled, myApps.slugs, oficialBanks]);

  const computeFor = useCallback(
    (opt: MethodOption, amount: number, bankAskOverride?: number): MethodResult => {
      const bankAsk = bankAskOverride ?? activeOficialRate;
      const optRate =
        opt.kind === 'card' && usdBrlBandeira > 0 && bankAsk > 0
          ? bankAsk / usdBrlBandeira
          : opt.rate;

      if (amount <= 0) return { brl: 0, ars: 0, usd: 0, effectiveRate: optRate };

      if (!isReverse) {
        if (opt.kind === 'card') {
          const sim = simulateRealPurchase({
            valorBrl: amount,
            cotacaoArq: 0,
            dolarOficialBanco: bankAsk,
            usdBrlBandeira,
            metodoACotacaoEstimada: 0,
          });
          return {
            brl: amount,
            ars: sim.custoTotalCartaoArs,
            usd: sim.dolaresFatura,
            effectiveRate: sim.cotacaoEfetivaExataCartao || optRate,
          };
        }
        const ars = amount * opt.rate;
        const usd =
          opt.usdPerBrl && opt.usdPerBrl > 0
            ? amount * opt.usdPerBrl
            : bankAsk > 0
              ? ars / bankAsk
              : 0;
        return { brl: amount, ars, usd, effectiveRate: opt.rate };
      }

      if (opt.kind === 'card') {
        const usd = bankAsk > 0 ? amount / bankAsk : 0;
        const brl = usd * usdBrlBandeira;
        return { brl, ars: amount, usd, effectiveRate: optRate };
      }
      const brl = opt.rate > 0 ? amount / opt.rate : 0;
      const usd =
        opt.usdPerBrl && opt.usdPerBrl > 0
          ? brl * opt.usdPerBrl
          : spotUsdArs > 0
            ? amount / spotUsdArs
            : 0;
      return { brl, ars: amount, usd, effectiveRate: opt.rate };
    },
    [activeOficialRate, isReverse, spotUsdArs, usdBrlBandeira]
  );

  const rankedPix = useMemo(() => {
    const base = inputNumeric > 0 ? inputNumeric : isReverse ? 30000 : 100;
    return visiblePixOptions
      .map((opt) => ({ opt, result: computeFor(opt, base) }))
      .filter((r) => (isReverse ? r.result.brl > 0 : r.result.ars > 0))
      .sort((a, b) => (isReverse ? b.result.brl - a.result.brl : a.result.ars - b.result.ars));
  }, [computeFor, inputNumeric, isReverse, visiblePixOptions]);

  const rankedCardBanks = useMemo(() => {
    const base = inputNumeric > 0 ? inputNumeric : isReverse ? 30000 : 100;
    return visibleBanks
      .filter((b) => b.ask && b.ask > 0)
      .map((bank) => ({
        bank,
        result: computeFor(cardOption, base, bank.ask as number),
      }))
      .sort((a, b) => (isReverse ? b.result.brl - a.result.brl : a.result.ars - b.result.ars));
  }, [cardOption, computeFor, inputNumeric, isReverse, visibleBanks]);

  const selected =
    selectedMethod === 'card'
      ? cardOption
      : allOptions.find((o) => o.key === selectedMethod) ||
        allOptions.find((o) => o.key === defaultPixSlug) ||
        allOptions.find((o) => o.key === 'banco-galicia') ||
        allOptions[0];

  const selectedResult = selected ? computeFor(selected, inputNumeric) : null;
  const cardResult = computeFor(cardOption, inputNumeric);
  const bestPix = rankedPix[0];
  const bestPixResultForAmount = bestPix ? computeFor(bestPix.opt, inputNumeric) : null;

  // Compara sempre dentro do modo atual OU Pix vs Cartão claramente
  const comparisonMessage = useMemo(() => {
    if (inputNumeric <= 0 || !selected || !selectedResult) return null;

    if (selected.kind === 'pix') {
      // Compara o Pix escolhido com o Cartão USD
      if (!isReverse && cardResult.ars > 0) {
        const diff = selectedResult.ars - cardResult.ars;
        if (diff > 10) {
          return {
            tone: 'tip' as const,
            text: `No Cartão (${activeBankName}) pagaria $ ${formatArs(diff, 0)} a menos — trocar`,
            action: () => onSelectMethod('card'),
          };
        }
        if (diff < -10) {
          return {
            tone: 'good' as const,
            text: `Pix economiza $ ${formatArs(Math.abs(diff), 0)} vs Cartão (${activeBankName})`,
            action: null,
          };
        }
      }
      if (isReverse && cardResult.brl > 0) {
        const diffBrl = cardResult.brl - selectedResult.brl;
        if (diffBrl > 0.2) {
          return {
            tone: 'tip' as const,
            text: `No Cartão (${activeBankName}) rende R$ ${formatBrl(diffBrl)} a mais — trocar`,
            action: () => onSelectMethod('card'),
          };
        }
      }
      return {
        tone: 'good' as const,
        text: 'Transferência Pix • débito imediato em Pesos',
        action: null,
      };
    }

    // Modo Cartão USD: compara com o melhor Pix disponível
    if (bestPix && bestPixResultForAmount) {
      if (!isReverse) {
        const diff = selectedResult.ars - bestPixResultForAmount.ars;
        if (diff > 10) {
          return {
            tone: 'tip' as const,
            text: `No Pix (${bestPix.opt.label}) pagaria $ ${formatArs(diff, 0)} a menos — trocar`,
            action: () => onSelectMethod(bestPix.opt.key),
          };
        }
        if (diff < -10) {
          return {
            tone: 'good' as const,
            text: `Cartão economiza $ ${formatArs(Math.abs(diff), 0)} vs Pix (${bestPix.opt.label})`,
            action: null,
          };
        }
      }
    }
    return {
      tone: 'good' as const,
      text: `Fatura em dólar paga via ${activeBankName}`,
      action: null,
    };
  }, [
    activeBankName,
    bestPix,
    bestPixResultForAmount,
    cardResult.ars,
    cardResult.brl,
    inputNumeric,
    isReverse,
    onSelectMethod,
    selected,
    selectedResult,
  ]);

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
      if ((intPart || '').length >= 8) return prev;
      if (prev === '0') return key;
      return `${prev}${key}`;
    });
  }, []);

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

  const handleToggleDirection = () => {
    setDirection((prev) => (prev === 'BRL_TO_ARS' ? 'ARS_TO_BRL' : 'BRL_TO_ARS'));
    setAmountRaw('');
  };

  const handleOpenSave = () => {
    if (inputNumeric <= 0) return;
    setSaveAccountType(isReverse ? 'brl' : 'ars');
    setIsSaveOpen(true);
  };

  const handleConfirmSave = () => {
    if (!selected || !selectedResult || inputNumeric <= 0) return;
    const divisor = splitPeople > 1 ? splitPeople : 1;
    const brlFinal = selectedResult.brl / divisor;
    const arsFinal = selectedResult.ars / divisor;
    const usdFinal = selectedResult.usd / divisor;

    const usdLocked =
      saveAccountType === 'brl'
        ? roundUp2Decimals(
            isReverse
              ? spotUsdArs > 0
                ? arsFinal / spotUsdArs
                : usdFinal
              : usdFinal
          )
        : selected.kind === 'card'
          ? roundUp2Decimals(usdFinal)
          : null;

    const descBase = saveDescription.trim();
    const descWithSplit =
      splitPeople > 1
        ? descBase
          ? `${descBase} (÷${splitPeople})`
          : `Conta dividida (÷${splitPeople})`
        : descBase;

    onSaveExpense({
      description: descWithSplit,
      category: saveCategory,
      accountType: saveAccountType,
      originalCurrency: isReverse ? 'ARS' : 'BRL',
      originalAmount: isReverse ? arsFinal : brlFinal,
      usdLocked,
      brl: brlFinal,
      ars: arsFinal,
      usd: usdFinal || null,
      methodKind: selected.kind,
      methodLabel: selected.label,
      rate: selectedResult.effectiveRate,
      cardArsEquivalent: cardResult.ars > 0 ? cardResult.ars / divisor : null,
    });
    setIsSaveOpen(false);
    setSaveDescription('');
    setSavedFlash(true);
    window.setTimeout(() => setSavedFlash(false), 1800);
  };

  const outputDisplay = (() => {
    if (!selectedResult || inputNumeric <= 0) {
      if (isReverse) return output === 'USD' ? 'US$ 0.00' : 'R$ 0,00';
      return output === 'USD' ? 'US$ 0.00' : '$ 0,00';
    }
    if (isReverse) {
      return output === 'USD'
        ? `US$ ${formatUsd(selectedResult.usd)}`
        : `R$ ${formatBrl(selectedResult.brl)}`;
    }
    return output === 'USD'
      ? `US$ ${formatUsd(selectedResult.usd)}`
      : `$ ${formatArs(selectedResult.ars)}`;
  })();

  const perPersonDisplay = (() => {
    if (splitPeople <= 1 || !selectedResult || inputNumeric <= 0) return null;
    if (isReverse) {
      return {
        input: `$ ${formatArs(selectedResult.ars / splitPeople, 0)}`,
        output:
          output === 'USD'
            ? `US$ ${formatUsd(selectedResult.usd / splitPeople)}`
            : `R$ ${formatBrl(selectedResult.brl / splitPeople)}`,
      };
    }
    return {
      input: `R$ ${formatBrl(selectedResult.brl / splitPeople)}`,
      output:
        output === 'USD'
          ? `US$ ${formatUsd(selectedResult.usd / splitPeople)}`
          : `$ ${formatArs(selectedResult.ars / splitPeople)}`,
    };
  })();

  const handleShareWhatsApp = () => {
    if (!selected || !selectedResult || inputNumeric <= 0) return;
    const totalLine = isReverse
      ? `$ ${formatArs(selectedResult.ars, 0)} ARS = R$ ${formatBrl(selectedResult.brl)}`
      : `R$ ${formatBrl(selectedResult.brl)} = $ ${formatArs(selectedResult.ars)} ARS`;
    const lines = [`💱 *PesoPix* (${selected.label})`, totalLine];
    if (splitPeople > 1 && perPersonDisplay) {
      lines.push(
        `👥 *Dividido por ${splitPeople}:* ${perPersonDisplay.input} (${perPersonDisplay.output}) cada`
      );
    }
    const text = lines.join('\n');
    if (navigator.share) {
      navigator.share({ text }).catch(() => {
        window.open(
          `https://wa.me/?text=${encodeURIComponent(text)}`,
          '_blank',
          'noopener,noreferrer'
        );
      });
    } else {
      window.open(
        `https://wa.me/?text=${encodeURIComponent(text)}`,
        '_blank',
        'noopener,noreferrer'
      );
    }
  };

  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', ',', '0', 'back'];

  return (
    <section aria-label="Calculadora rápida" className="flex flex-col gap-2.5">
      {/* Switcher claro: Transferência Pix vs Cartão USD */}
      <div
        role="tablist"
        aria-label="Modo de pagamento"
        className="bank-surface grid grid-cols-2 gap-1 rounded-full p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={selected?.kind === 'pix'}
          onClick={() => {
            if (selected?.kind === 'card') {
              onSelectMethod(defaultPixSlug || 'banco-galicia');
            }
          }}
          className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-full px-3 text-xs font-extrabold transition ${
            selected?.kind === 'pix'
              ? 'bg-emerald-600 text-white shadow-sm'
              : 'text-[var(--text-secondary)]'
          }`}
        >
          <PixDiamondIcon className="h-3.5 w-3.5" />
          Transferência Pix
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={selected?.kind === 'card'}
          onClick={() => onSelectMethod('card')}
          className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-full px-3 text-xs font-extrabold transition ${
            selected?.kind === 'card'
              ? 'bg-[#5664F5] text-white shadow-sm'
              : 'text-[var(--text-secondary)]'
          }`}
        >
          <CreditCard className="h-3.5 w-3.5" />
          Cartão USD
        </button>
      </div>

      <div className="bank-surface rounded-[30px] p-4">
        {/* Linha superior: Você paga + Dividir + Moeda ⇅ */}
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-bold text-[var(--text-secondary)]">
            {isReverse ? 'Preço em Pesos' : 'Você paga'}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setIsSplitOpen((s) => !s)}
              aria-pressed={splitPeople > 1}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-extrabold transition active:scale-95 ${
                splitPeople > 1
                  ? 'bg-[#5664F5] text-white'
                  : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
              }`}
            >
              <Users className="h-3 w-3" />
              {splitPeople > 1 ? `÷ ${splitPeople}` : 'Dividir'}
            </button>
            <button
              type="button"
              onClick={handleToggleDirection}
              title="Inverter entre Reais e Pesos"
              className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-subtle)] px-2.5 py-1 text-xs font-extrabold text-[var(--text-primary)] transition active:scale-95"
            >
              <span aria-hidden="true">{isReverse ? '🇦🇷' : '🇧🇷'}</span>
              {isReverse ? 'ARS' : 'BRL'}
              <ArrowUpDown className="h-3 w-3 text-[var(--brand-primary)]" />
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => amountRaw && pressKey('clear')}
          aria-label="Valor digitado (toque para limpar)"
          className="mt-1 block w-full text-left"
        >
          <span
            className={`block truncate text-[36px] font-black leading-tight tracking-tight tabular-nums ${
              amountRaw ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
            }`}
          >
            {isReverse ? '$' : 'R$'} {formatTypedNumber(amountRaw)}
          </span>
        </button>

        {isSplitOpen && (
          <div className="mt-2 flex items-center justify-between gap-1.5 rounded-2xl bg-[var(--bg-subtle)] p-2">
            <span className="pl-1 text-[11px] font-bold text-[var(--text-secondary)]">
              Dividir entre:
            </span>
            <div className="flex items-center gap-1">
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setSplitPeople(n)}
                  className={`h-8 w-8 rounded-full text-xs font-black transition ${
                    splitPeople === n
                      ? 'bg-[#5664F5] text-white shadow-sm'
                      : 'bg-[var(--bg-card)] text-[var(--text-primary)]'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="my-2.5 h-px bg-[var(--border-subtle)]" />

        {/* Resultado convertido */}
        <div className="flex items-center justify-between">
          <span className="text-sm font-bold text-[var(--text-secondary)]">
            {isReverse ? 'Equivale a' : 'Custa'}
          </span>
          <div
            role="radiogroup"
            aria-label="Moeda do resultado"
            className="grid grid-cols-2 rounded-full bg-[var(--bg-subtle)] p-0.5 text-xs font-extrabold"
          >
            {(
              isReverse
                ? ([
                    { id: 'ARS', label: 'BRL' },
                    { id: 'USD', label: 'USD' },
                  ] as const)
                : ([
                    { id: 'ARS', label: 'ARS' },
                    { id: 'USD', label: 'USD' },
                  ] as const)
            ).map((cur) => (
              <button
                key={cur.id}
                type="button"
                role="radio"
                aria-checked={output === cur.id}
                onClick={() => setOutput(cur.id)}
                className={`rounded-full px-3.5 py-1.5 transition ${
                  output === cur.id
                    ? 'bg-[var(--bg-card)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-muted)]'
                }`}
              >
                {cur.label}
              </button>
            ))}
          </div>
        </div>
        <p
          aria-live="polite"
          className={`mt-1 truncate text-[34px] font-black leading-tight tracking-tight tabular-nums ${
            inputNumeric > 0 ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
          }`}
        >
          {outputDisplay}
        </p>

        {perPersonDisplay && (
          <div className="mt-2 flex items-center justify-between rounded-2xl bg-[#5664F5]/10 px-3 py-2 text-xs font-extrabold text-[var(--brand-primary)] tabular-nums">
            <span>Por pessoa (÷ {splitPeople})</span>
            <span>
              {perPersonDisplay.input} • {perPersonDisplay.output}
            </span>
          </div>
        )}

        {/* Comparação curta */}
        <div className="mt-1.5 min-h-[20px] text-xs font-semibold">
          {inputNumeric <= 0 ? (
            <span className="text-[var(--text-muted)]">
              {isReverse
                ? 'Digite o valor em pesos para ver em reais'
                : 'Digite quanto vai pagar em reais'}
            </span>
          ) : comparisonMessage?.action ? (
            <button
              type="button"
              onClick={comparisonMessage.action}
              className="text-left text-amber-600 dark:text-amber-400 underline decoration-dotted underline-offset-2"
            >
              {comparisonMessage.text}
            </button>
          ) : comparisonMessage ? (
            <span className="inline-flex items-center gap-1 text-[var(--positive-text)]">
              <Check className="h-3.5 w-3.5" />
              {comparisonMessage.text}
            </span>
          ) : null}
        </div>

        {/* Método selecionado + botão Salvar */}
        <div className="mt-3 flex items-stretch gap-2">
          <button
            type="button"
            onClick={() => {
              setPickerTab(selected?.kind === 'card' ? 'card' : 'pix');
              setIsEditMyApps(false);
              setIsPickerOpen(true);
            }}
            className="flex min-h-[56px] flex-1 items-center gap-3 rounded-2xl bg-[var(--bg-subtle)] px-3 py-2 text-left transition active:scale-[0.98]"
          >
            {selected?.kind === 'card' ? (
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#5664F5] text-white">
                <CreditCard className="h-4.5 w-4.5" />
              </span>
            ) : (
              <ProviderAvatar
                src={selected?.logo || ''}
                name={selected?.label || 'Pix'}
                sizeClass="h-9 w-9"
              />
            )}
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5">
                <span className="truncate text-sm font-extrabold text-[var(--text-primary)]">
                  {selected?.label}
                </span>
                <span
                  className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-black ${
                    selected?.kind === 'card'
                      ? 'bg-[#5664F5]/15 text-[var(--brand-primary)]'
                      : 'bg-emerald-500/15 text-[var(--positive-text)]'
                  }`}
                >
                  {selected?.kind === 'card' ? 'Cartão' : 'Pix'}
                </span>
              </span>
              <span className="block truncate text-xs font-semibold text-[var(--text-muted)]">
                R$ 1 = $ {formatArs(selectedResult?.effectiveRate || selected?.rate || 0)}
                {selected?.kind === 'card' ? ` • USD $ ${formatArs(activeOficialRate, 0)}` : ''}
                {selected?.hasFees ? ' • +taxas' : ''}
              </span>
            </span>
            <ChevronDown className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
          </button>

          <button
            type="button"
            onClick={handleOpenSave}
            disabled={inputNumeric <= 0}
            aria-label="Salvar este gasto na viagem"
            className={`flex min-h-[56px] w-[82px] flex-col items-center justify-center gap-0.5 rounded-2xl text-xs font-extrabold transition active:scale-95 disabled:opacity-40 ${
              savedFlash
                ? 'bg-emerald-500 text-white'
                : 'bg-[#5664F5] text-white shadow-md shadow-indigo-500/25'
            }`}
          >
            {savedFlash ? <Check className="h-5 w-5" /> : <Plus className="h-5 w-5" />}
            {savedFlash ? 'Salvo!' : 'Salvar'}
          </button>
        </div>

        {(selected?.kind === 'pix' && selected.url) || inputNumeric > 0 ? (
          <div className="mt-2 flex items-center justify-between gap-2">
            {selected?.kind === 'pix' && selected.url ? (
              <a
                href={selected.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-bold text-[var(--brand-primary)]"
              >
                Abrir {selected.label} <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
            ) : (
              <span />
            )}
            {inputNumeric > 0 && (
              <button
                type="button"
                onClick={handleShareWhatsApp}
                className="inline-flex items-center gap-1 text-xs font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <Share2 className="h-3.5 w-3.5" />
                {splitPeople > 1 ? 'Enviar divisão' : 'Compartilhar'}
              </button>
            )}
          </div>
        ) : null}
      </div>

      {/* Teclado numérico */}
      <div
        className="bank-surface grid grid-cols-3 gap-1 rounded-[30px] p-2"
        role="group"
        aria-label="Teclado numérico"
      >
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
            className="flex h-12 items-center justify-center rounded-2xl text-2xl font-bold text-[var(--text-primary)] transition hover:bg-[var(--bg-subtle)] active:scale-95 active:bg-[var(--bg-subtle)]"
          >
            {k === 'back' ? <Delete className="h-6 w-6" /> : k}
          </button>
        ))}
      </div>

      {/* BottomSheet: Escolher carteira Pix OU banco do Cartão USD (100% separados!) */}
      <BottomSheet
        isOpen={isPickerOpen}
        onClose={() => setIsPickerOpen(false)}
        title={isEditMyApps ? 'Meus apps instalados' : 'Como você vai pagar?'}
        subtitle={
          isEditMyApps
            ? 'Marque as carteiras Pix e bancos que você realmente usa'
            : pickerTab === 'pix'
              ? 'Apenas aplicativos que fazem Transferência Pix real'
              : 'Escolha em qual banco compra o Dólar Oficial para pagar a fatura'
        }
      >
        {/* Abas separadas Pix vs Cartão USD */}
        <div className="mb-3 grid grid-cols-2 gap-1 rounded-full bg-[var(--bg-subtle)] p-1">
          <button
            type="button"
            onClick={() => setPickerTab('pix')}
            className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-full text-xs font-extrabold transition ${
              pickerTab === 'pix'
                ? 'bg-emerald-600 text-white shadow-sm'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <PixDiamondIcon className="h-3.5 w-3.5" />
            Apps Pix ({rankedPix.length})
          </button>
          <button
            type="button"
            onClick={() => setPickerTab('card')}
            className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-full text-xs font-extrabold transition ${
              pickerTab === 'card'
                ? 'bg-[#5664F5] text-white shadow-sm'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <CreditCard className="h-3.5 w-3.5" />
            Cartão USD ({rankedCardBanks.length})
          </button>
        </div>

        {/* Barra de filtro Meus Apps */}
        <div className="mb-3 flex items-center justify-between gap-2">
          {!isEditMyApps ? (
            <button
              type="button"
              onClick={onToggleMyAppsEnabled}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-extrabold transition ${
                myApps.enabled
                  ? 'bg-[#5664F5] text-white'
                  : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
              }`}
            >
              <Filter className="h-3.5 w-3.5" />
              Só meus apps ({myApps.slugs.length})
            </button>
          ) : (
            <span className="text-xs font-bold text-[var(--text-muted)]">
              {myApps.slugs.length} selecionados
            </span>
          )}
          <button
            type="button"
            onClick={() => setIsEditMyApps((v) => !v)}
            className="text-xs font-extrabold text-[var(--brand-primary)] underline underline-offset-2"
          >
            {isEditMyApps ? 'Concluir seleção' : 'Editar meus apps'}
          </button>
        </div>

        {pickerTab === 'pix' ? (
          isEditMyApps ? (
            <ul className="space-y-1.5">
              {pixOptions.map((opt) => {
                const checked = myApps.slugs.includes(opt.key);
                return (
                  <li key={opt.key}>
                    <button
                      type="button"
                      onClick={() => onToggleMyAppSlug(opt.key)}
                      className={`flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left ${
                        checked ? 'bg-emerald-500/12' : 'hover:bg-[var(--bg-subtle)]'
                      }`}
                    >
                      <ProviderAvatar src={opt.logo || ''} name={opt.label} sizeClass="h-8 w-8" />
                      <span className="min-w-0 flex-1 truncate text-sm font-bold">{opt.label}</span>
                      <span
                        className={`flex h-6 w-6 items-center justify-center rounded-lg border ${
                          checked
                            ? 'border-emerald-600 bg-emerald-600 text-white'
                            : 'border-[var(--border-subtle)]'
                        }`}
                      >
                        {checked && <Check className="h-3.5 w-3.5" />}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <ul className="space-y-1.5">
              {rankedPix.map(({ opt, result }, idx) => {
                const isSel = selected?.kind === 'pix' && opt.key === selected.key;
                return (
                  <li key={opt.key}>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectMethod(opt.key);
                        setIsPickerOpen(false);
                      }}
                      className={`flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition active:scale-[0.99] ${
                        isSel
                          ? 'bg-emerald-500/12 ring-1 ring-emerald-500/40'
                          : 'hover:bg-[var(--bg-subtle)]'
                      }`}
                    >
                      <span className="w-5 text-center text-xs font-black text-[var(--text-muted)]">
                        {idx + 1}
                      </span>
                      <ProviderAvatar src={opt.logo || ''} name={opt.label} sizeClass="h-8 w-8" />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-bold">{opt.label}</span>
                          {idx === 0 && (
                            <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-black text-[var(--positive-text)]">
                              MELHOR PIX
                            </span>
                          )}
                        </span>
                        <span className="block text-[11px] text-[var(--text-muted)]">
                          R$ 1 = $ {formatArs(result.effectiveRate)}
                          {opt.hasFees ? ' • com taxas' : ''}
                        </span>
                      </span>
                      <span className="text-right text-sm font-black tabular-nums">
                        {isReverse ? `R$ ${formatBrl(result.brl)}` : `$ ${formatArs(result.ars, 0)}`}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )
        ) : isEditMyApps ? (
          <ul className="space-y-1.5">
            {oficialBanks.map((bank) => {
              const checked = myApps.slugs.includes(bank.slug);
              return (
                <li key={bank.slug}>
                  <button
                    type="button"
                    onClick={() => onToggleMyAppSlug(bank.slug)}
                    className={`flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left ${
                      checked ? 'bg-[#5664F5]/12' : 'hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    <ProviderAvatar src={bank.logoUrl} name={bank.prettyName} sizeClass="h-8 w-8" />
                    <span className="min-w-0 flex-1 truncate text-sm font-bold">
                      {bank.prettyName}
                    </span>
                    <span
                      className={`flex h-6 w-6 items-center justify-center rounded-lg border ${
                        checked
                          ? 'border-[#5664F5] bg-[#5664F5] text-white'
                          : 'border-[var(--border-subtle)]'
                      }`}
                    >
                      {checked && <Check className="h-3.5 w-3.5" />}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <ul className="space-y-1.5">
            {rankedCardBanks.map(({ bank, result }, idx) => {
              const isSel = selected?.kind === 'card' && bank.slug === selectedBankSlug;
              return (
                <li key={bank.slug}>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectBank(bank.slug);
                      onSelectMethod('card');
                      setIsPickerOpen(false);
                    }}
                    className={`flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition active:scale-[0.99] ${
                      isSel
                        ? 'bg-[#5664F5]/12 ring-1 ring-[var(--border-strong)]'
                        : 'hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    <span className="w-5 text-center text-xs font-black text-[var(--text-muted)]">
                      {idx + 1}
                    </span>
                    <ProviderAvatar src={bank.logoUrl} name={bank.prettyName} sizeClass="h-8 w-8" />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-bold">{bank.prettyName}</span>
                        {idx === 0 && (
                          <span className="rounded-full bg-[#5664F5]/15 px-1.5 py-0.5 text-[9px] font-black text-[var(--brand-primary)]">
                            MELHOR USD
                          </span>
                        )}
                      </span>
                      <span className="block text-[11px] text-[var(--text-muted)] tabular-nums">
                        Dólar $ {formatArs(bank.ask || 0, 2)} • Efetiva $ {formatArs(result.effectiveRate)}/R$
                      </span>
                    </span>
                    <span className="text-right text-sm font-black tabular-nums">
                      {isReverse ? `R$ ${formatBrl(result.brl)}` : `$ ${formatArs(result.ars, 0)}`}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </BottomSheet>

      {/* BottomSheet: Salvar gasto */}
      <BottomSheet
        isOpen={isSaveOpen && Boolean(selectedResult)}
        onClose={() => setIsSaveOpen(false)}
        title="Salvar gasto da viagem"
        subtitle={
          selectedResult
            ? `R$ ${formatBrl(selectedResult.brl / (splitPeople > 1 ? splitPeople : 1))} • $ ${formatArs(selectedResult.ars / (splitPeople > 1 ? splitPeople : 1))}${splitPeople > 1 ? ` (sua parte ÷${splitPeople})` : ''}`
            : undefined
        }
      >
        <p className="text-xs font-bold text-[var(--text-secondary)]">Em qual conta lançar?</p>
        <div className="mt-1.5 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setSaveAccountType('ars')}
            className={`rounded-2xl border p-3 text-left transition ${
              saveAccountType === 'ars'
                ? 'border-[#5664F5] bg-[#5664F5]/12 text-[var(--text-primary)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
            }`}
          >
            <span className="block text-xs font-black">🇦🇷 Pagar em Pesos</span>
            <span className="block text-[10px] opacity-80">
              {selected?.kind === 'pix'
                ? `Pix via ${selected.label} (valor fixo)`
                : 'Atualiza pelo dólar do banco'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setSaveAccountType('brl')}
            className={`rounded-2xl border p-3 text-left transition ${
              saveAccountType === 'brl'
                ? 'border-emerald-500 bg-emerald-500/12 text-[var(--text-primary)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]'
            }`}
          >
            <span className="block text-xs font-black">🇧🇷 Pagar em Reais</span>
            <span className="block text-[10px] opacity-80">Atualiza pelo dólar + IOF</span>
          </button>
        </div>

        <label
          className="mt-3 block text-xs font-bold text-[var(--text-secondary)]"
          htmlFor="expense-desc"
        >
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
          className="bank-input mt-1 w-full rounded-2xl px-3.5 py-2.5 text-sm outline-none"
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
      </BottomSheet>
    </section>
  );
};
