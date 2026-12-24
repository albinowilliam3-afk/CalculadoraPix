import React, { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  CreditCard,
  Minus,
  Plus,
  RotateCcw,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { filterRealPixProviders } from '../lib/apiService';
import { simulateRateScenario } from '../lib/calculator';
import {
  formatArs,
  formatBrl,
  formatLiveGroupedInput,
  formatPct,
  formatUsd,
  parseFlexibleDecimal,
} from '../lib/formatters';
import type { PixProviderNormalized, UsdProviderQuote } from '../types/finance';
import { PixDiamondIcon, ProviderAvatar } from './ProviderAvatar';

interface QuoteSimulatorProps {
  liveSpotUsdBrl: number;
  oficialBanks: UsdProviderQuote[];
  pixProviders: PixProviderNormalized[];
  defaultBankSlug: string;
  defaultPixSlug: string;
  cardSpread: number;
}

const BRL_PRESETS = [
  { label: 'R$ 50', value: '50' },
  { label: 'R$ 100', value: '100' },
  { label: 'R$ 250', value: '250' },
  { label: 'R$ 500', value: '500' },
  { label: 'R$ 1.000', value: '1000' },
];

const ARS_PRESETS = [
  { label: '$ 10.000', value: '10000' },
  { label: '$ 50.000', value: '50000' },
  { label: '$ 100.000', value: '100000' },
  { label: '$ 250.000', value: '250000' },
  { label: '$ 500.000', value: '500000' },
];

const USD_BRL_PCT_CHIPS = [-5, 0, 3, 5, 10];
const USD_ARS_PCT_CHIPS = [-10, -5, 0, 5, 10];

function formatDecimalInput(val: number, decimals: number): string {
  if (!Number.isFinite(val) || val <= 0) return '';
  if (decimals === 0) {
    return formatLiveGroupedInput(String(Math.round(val)), 0);
  }
  return val.toFixed(decimals).replace('.', ',');
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(Math.max(val, min), max);
}

export const QuoteSimulator: React.FC<QuoteSimulatorProps> = ({
  liveSpotUsdBrl,
  oficialBanks,
  pixProviders,
  defaultBankSlug,
  defaultPixSlug,
  cardSpread,
}) => {
  const realPixWallets = useMemo(
    () => filterRealPixProviders(pixProviders),
    [pixProviders]
  );

  const [direction, setDirection] = useState<'BRL_TO_ARS' | 'ARS_TO_BRL'>('BRL_TO_ARS');
  const [amountInput, setAmountInput] = useState<string>('100');

  const [selectedBankSlug, setSelectedBankSlug] = useState<string>(() =>
    defaultBankSlug && defaultBankSlug !== 'manual' ? defaultBankSlug : 'uala'
  );
  const [selectedPixSlug, setSelectedPixSlug] = useState<string>(
    () => defaultPixSlug || 'banco-galicia'
  );

  // Null significa "acompanhando o valor ao vivo"; string significa "simulado pelo usuário"
  const [customUsdBrlInput, setCustomUsdBrlInput] = useState<string | null>(null);
  const [customUsdArsInput, setCustomUsdArsInput] = useState<string | null>(null);

  const activeBank = useMemo(
    () =>
      oficialBanks.find((b) => b.slug === selectedBankSlug) ||
      oficialBanks.find((b) => b.slug === 'uala') ||
      oficialBanks[0] ||
      null,
    [oficialBanks, selectedBankSlug]
  );

  const activePix = useMemo(
    () =>
      realPixWallets.find((p) => p.slug === selectedPixSlug) ||
      realPixWallets.find((p) => p.slug === 'banco-galicia') ||
      realPixWallets[0] ||
      null,
    [realPixWallets, selectedPixSlug]
  );

  const safeLiveSpot = liveSpotUsdBrl > 1 ? liveSpotUsdBrl : 5.65;
  const safeLiveBankAsk = activeBank?.ask && activeBank.ask > 0 ? activeBank.ask : 1650;
  const safeLivePixRate =
    activePix?.effectiveArsPerBrl && activePix.effectiveArsPerBrl > 0
      ? activePix.effectiveArsPerBrl
      : 306.5;

  const usdBrlDisplay =
    customUsdBrlInput !== null ? customUsdBrlInput : formatDecimalInput(safeLiveSpot, 2);
  const usdArsDisplay =
    customUsdArsInput !== null
      ? customUsdArsInput
      : formatDecimalInput(safeLiveBankAsk, safeLiveBankAsk % 1 === 0 ? 0 : 2);

  const parsedSimUsdBrl = parseFlexibleDecimal(usdBrlDisplay);
  const parsedSimUsdArs = parseFlexibleDecimal(usdArsDisplay);
  const effectiveSimUsdBrl = parsedSimUsdBrl > 0.5 ? parsedSimUsdBrl : safeLiveSpot;
  const effectiveSimUsdArs = parsedSimUsdArs > 100 ? parsedSimUsdArs : safeLiveBankAsk;

  const amountNumeric = parseFlexibleDecimal(amountInput);

  const scenario = useMemo(
    () =>
      simulateRateScenario({
        amount: amountNumeric,
        direction,
        liveSpotUsdBrl: safeLiveSpot,
        liveCardBankAsk: safeLiveBankAsk,
        livePixRate: safeLivePixRate,
        livePixModoUsdPerBrl:
          activePix?.estimationBasis === 'MODO' ? activePix.usdPerBrl : null,
        simUsdBrl: effectiveSimUsdBrl,
        simUsdArsOficial: effectiveSimUsdArs,
        cardSpread,
      }),
    [
      activePix?.estimationBasis,
      activePix?.usdPerBrl,
      amountNumeric,
      cardSpread,
      direction,
      effectiveSimUsdArs,
      effectiveSimUsdBrl,
      safeLiveBankAsk,
      safeLivePixRate,
      safeLiveSpot,
    ]
  );

  const isModified =
    Math.abs(scenario.usdBrlChangePct) >= 0.05 ||
    Math.abs(scenario.usdArsChangePct) >= 0.05;

  const isReverse = direction === 'ARS_TO_BRL';

  // Limites dinâmicos dos sliders em torno do câmbio atual
  const brlMin = Math.max(1, Math.floor(safeLiveSpot * 0.8 * 20) / 20);
  const brlMax = Math.ceil(safeLiveSpot * 1.25 * 20) / 20;
  const arsMin = Math.max(200, Math.floor((safeLiveBankAsk * 0.8) / 10) * 10);
  const arsMax = Math.ceil((safeLiveBankAsk * 1.25) / 10) * 10;

  const handleResetAll = () => {
    setCustomUsdBrlInput(null);
    setCustomUsdArsInput(null);
  };

  const handleStepUsdBrl = (delta: number) => {
    const next = Math.max(0.5, Math.round((effectiveSimUsdBrl + delta) * 100) / 100);
    setCustomUsdBrlInput(formatDecimalInput(next, 2));
  };

  const handleStepUsdArs = (delta: number) => {
    const next = Math.max(100, Math.round(effectiveSimUsdArs + delta));
    setCustomUsdArsInput(formatDecimalInput(next, 0));
  };

  const handleToggleDirection = () => {
    if (!isReverse) {
      const converted = scenario.simCardArs > 0 ? Math.round(scenario.simCardArs) : 30000;
      setAmountInput(formatLiveGroupedInput(String(converted), 0));
      setDirection('ARS_TO_BRL');
    } else {
      const converted = scenario.simCardBrl > 0 ? scenario.simCardBrl : 100;
      setAmountInput(formatLiveGroupedInput(converted.toFixed(2).replace('.', ','), 2));
      setDirection('BRL_TO_ARS');
    }
  };

  const cleanBankName = (activeBank?.prettyName || 'Ualá').trim();
  const cleanPixName = (activePix?.prettyName || 'Banco Galicia')
    .replace('ARQ (DolarApp)', 'ARQ')
    .trim();

  const activePresets = isReverse ? ARS_PRESETS : BRL_PRESETS;

  // Em BRL -> ARS, pagar MENOS pesos é positivo; em ARS -> BRL, receber MAIS reais é positivo
  const cardImproved = isReverse
    ? scenario.cardDeltaBrl > 0.005
    : scenario.cardDeltaArs < -0.5;
  const cardWorsened = isReverse
    ? scenario.cardDeltaBrl < -0.005
    : scenario.cardDeltaArs > 0.5;

  const pixImproved = isReverse
    ? scenario.pixDeltaBrl > 0.005
    : scenario.pixDeltaArs < -0.5;
  const pixWorsened = isReverse
    ? scenario.pixDeltaBrl < -0.005
    : scenario.pixDeltaArs > 0.5;

  return (
    <section aria-label="Simulador de cenários de câmbio" className="space-y-3.5">
      {/* =================================================================
          BLOCO 1: VALOR, DIREÇÃO E INSTITUIÇÕES
          ================================================================= */}
      <div className="bank-surface rounded-[28px] p-4 sm:p-5 space-y-4">
        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <label
              htmlFor="sim-amount-input"
              className="text-xs font-extrabold text-[var(--text-secondary)]"
            >
              {isReverse
                ? 'Quanto em Pesos você quer simular?'
                : 'Quanto em Reais você quer simular?'}
            </label>

            <span className="inline-flex items-center gap-1 rounded-full bg-[#5664F5]/12 px-2.5 py-0.5 text-[10px] font-extrabold text-[var(--brand-primary)]">
              <Sparkles className="h-3 w-3" />
              Modo E se...
            </span>
          </div>

          <div className="bank-input flex items-center rounded-2xl px-4 py-2.5 transition">
            <span className="mr-2 select-none text-xl font-extrabold text-[var(--brand-primary)]">
              {isReverse ? '$' : 'R$'}
            </span>
            <input
              id="sim-amount-input"
              name="simAmount"
              type="text"
              inputMode="decimal"
              enterKeyHint="done"
              autoComplete="off"
              spellCheck={false}
              value={amountInput}
              onChange={(e) => setAmountInput(formatLiveGroupedInput(e.target.value))}
              placeholder="0"
              className="w-full bg-transparent text-2xl sm:text-3xl font-extrabold tracking-tight text-[var(--text-primary)] tabular-nums placeholder:text-[var(--text-muted)] focus:outline-none"
            />
            <button
              type="button"
              onClick={handleToggleDirection}
              title={
                isReverse
                  ? 'Inverter para Reais → Pesos'
                  : 'Inverter para Pesos → Reais'
              }
              aria-label="Inverter direção da simulação"
              aria-pressed={isReverse}
              className={`direction-swap-btn ml-2 inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border px-2.5 text-[11px] font-extrabold active:scale-95 ${
                isReverse
                  ? 'border-[#5664F5]/40 bg-[#5664F5]/14 text-[var(--brand-primary)]'
                  : 'bank-subtle border-[var(--border-subtle)] text-[var(--text-primary)]'
              }`}
            >
              <span>{isReverse ? 'ARS' : 'BRL'}</span>
              <ArrowLeftRight
                className={`direction-swap-icon h-3.5 w-3.5 ${
                  isReverse ? 'is-reversed' : ''
                }`}
              />
              <span className="opacity-70">{isReverse ? 'BRL' : 'ARS'}</span>
            </button>
          </div>

          {/* Atalhos rápidos de valor */}
          <div className="no-scrollbar -mx-1 mt-2 flex items-center gap-1.5 overflow-x-auto px-1 pb-0.5">
            {activePresets.map((preset) => {
              const active =
                parseFlexibleDecimal(amountInput) === parseFlexibleDecimal(preset.value);
              return (
                <button
                  key={preset.value}
                  type="button"
                  onClick={() => setAmountInput(formatLiveGroupedInput(preset.value))}
                  className={`min-h-[34px] shrink-0 rounded-xl px-3 py-1 text-xs font-bold transition active:scale-95 ${
                    active
                      ? 'bg-[#5664F5] text-white shadow-sm'
                      : 'bank-subtle text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Seletores compactos: Banco do Cartão + Carteira Pix */}
        <div className="grid grid-cols-2 gap-2 pt-1">
          <div className="min-w-0">
            <label
              htmlFor="sim-bank-select"
              className="mb-1 flex items-center gap-1 text-[10.5px] font-bold text-[var(--text-muted)]"
            >
              <CreditCard className="h-3 w-3 text-[var(--brand-primary)] shrink-0" />
              <span className="truncate">Banco do Cartão</span>
            </label>
            <select
              id="sim-bank-select"
              value={activeBank?.slug || selectedBankSlug}
              onChange={(e) => {
                setSelectedBankSlug(e.target.value);
                // Se ainda não estava customizado, acompanha automaticamente o novo banco
              }}
              className="bank-input w-full rounded-xl px-2.5 py-2 text-xs font-bold text-[var(--text-primary)] bg-[var(--bg-input)] truncate cursor-pointer"
            >
              {oficialBanks.map((b) => (
                <option key={b.slug} value={b.slug}>
                  {b.prettyName} ($ {formatArs(b.ask || 0, 0)})
                </option>
              ))}
            </select>
          </div>

          <div className="min-w-0">
            <label
              htmlFor="sim-pix-select"
              className="mb-1 flex items-center gap-1 text-[10.5px] font-bold text-[var(--text-muted)]"
            >
              <PixDiamondIcon className="h-3 w-3 text-emerald-500 shrink-0" />
              <span className="truncate">Carteira Pix</span>
            </label>
            <select
              id="sim-pix-select"
              value={activePix?.slug || selectedPixSlug}
              onChange={(e) => setSelectedPixSlug(e.target.value)}
              className="bank-input w-full rounded-xl px-2.5 py-2 text-xs font-bold text-[var(--text-primary)] bg-[var(--bg-input)] truncate cursor-pointer"
            >
              {realPixWallets.map((p) => (
                <option key={p.slug} value={p.slug}>
                  {p.prettyName} ($ {formatArs(p.effectiveArsPerBrl || 0)})
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* =================================================================
          BLOCO 2: CONTROLES DAS COTAÇÕES SIMULADAS (USD/BRL e USD/ARS)
          ================================================================= */}
      <div className="bank-surface rounded-[28px] p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-sm font-extrabold text-[var(--text-primary)]">
              Simular cotações
            </h2>
            <p className="text-[11px] text-[var(--text-muted)]">
              Altere o Real, o Peso ou ambos ao mesmo tempo
            </p>
          </div>

          <button
            type="button"
            onClick={handleResetAll}
            disabled={!isModified}
            className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-extrabold transition active:scale-95 ${
              isModified
                ? 'bg-[#5664F5] text-white shadow-sm'
                : 'bank-subtle text-[var(--text-muted)] opacity-60'
            }`}
          >
            <RotateCcw className="h-3 w-3" />
            <span>Ao vivo</span>
          </button>
        </div>

        {/* CONTROLE 1: DÓLAR NO BRASIL (USD/BRL) */}
        <div className="bank-subtle rounded-2xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <label
                htmlFor="sim-usdbrl-input"
                className="block text-xs font-extrabold text-[var(--text-primary)]"
              >
                🇧🇷 Dólar no Brasil (USD/BRL)
              </label>
              <span className="text-[10.5px] font-semibold text-[var(--text-muted)] tabular-nums">
                Agora: R$ {formatBrl(safeLiveSpot)}
              </span>
            </div>

            <span
              className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-extrabold tabular-nums ${
                Math.abs(scenario.usdBrlChangePct) < 0.05
                  ? 'bg-[var(--bg-card)] text-[var(--text-muted)]'
                  : scenario.usdBrlChangePct > 0
                    ? 'bg-emerald-500/15 text-[var(--positive-text)]'
                    : 'bg-rose-500/15 text-[var(--negative-text)]'
              }`}
            >
              {Math.abs(scenario.usdBrlChangePct) < 0.05
                ? 'Atual'
                : `${scenario.usdBrlChangePct > 0 ? '+' : ''}${formatPct(
                    scenario.usdBrlChangePct,
                    1
                  )}`}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleStepUsdBrl(-0.05)}
              aria-label="Diminuir USD/BRL em R$ 0,05"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-card)] text-[var(--text-primary)] border border-[var(--border-subtle)] active:scale-95 transition"
            >
              <Minus className="h-4 w-4" />
            </button>

            <div className="bank-input flex flex-1 items-center rounded-xl px-3 py-1.5 bg-[var(--bg-card)]">
              <span className="mr-1.5 text-sm font-extrabold text-[var(--text-muted)]">
                R$
              </span>
              <input
                id="sim-usdbrl-input"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={usdBrlDisplay}
                onChange={(e) => {
                  const raw = e.target.value.replace(/[^\d.,]/g, '');
                  setCustomUsdBrlInput(raw);
                }}
                onBlur={() => {
                  if (parsedSimUsdBrl <= 0.5) setCustomUsdBrlInput(null);
                }}
                className="w-full bg-transparent text-lg font-black text-[var(--text-primary)] tabular-nums focus:outline-none min-h-0"
                style={{ minHeight: '32px' }}
              />
            </div>

            <button
              type="button"
              onClick={() => handleStepUsdBrl(0.05)}
              aria-label="Aumentar USD/BRL em R$ 0,05"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-card)] text-[var(--text-primary)] border border-[var(--border-subtle)] active:scale-95 transition"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>

          <input
            type="range"
            aria-label="Ajustar cotação simulada USD/BRL"
            min={brlMin}
            max={brlMax}
            step={0.01}
            value={clamp(effectiveSimUsdBrl, brlMin, brlMax)}
            onChange={(e) =>
              setCustomUsdBrlInput(formatDecimalInput(Number(e.target.value), 2))
            }
            className="w-full h-2 cursor-pointer accent-[#5664F5]"
          />

          <div className="flex items-center justify-between gap-1">
            {USD_BRL_PCT_CHIPS.map((pct) => {
              const target =
                pct === 0
                  ? safeLiveSpot
                  : Math.round(safeLiveSpot * (1 + pct / 100) * 100) / 100;
              const isSelected =
                pct === 0
                  ? Math.abs(scenario.usdBrlChangePct) < 0.05
                  : Math.abs(effectiveSimUsdBrl - target) < 0.009;
              return (
                <button
                  key={pct}
                  type="button"
                  onClick={() =>
                    setCustomUsdBrlInput(
                      pct === 0 ? null : formatDecimalInput(target, 2)
                    )
                  }
                  className={`flex-1 rounded-lg py-1 text-[10.5px] font-extrabold tabular-nums transition active:scale-95 ${
                    isSelected
                      ? 'bg-[#5664F5] text-white shadow-xs'
                      : 'bg-[var(--bg-card)] text-[var(--text-secondary)]'
                  }`}
                >
                  {pct === 0 ? 'Atual' : `${pct > 0 ? '+' : ''}${pct}%`}
                </button>
              );
            })}
          </div>
        </div>

        {/* CONTROLE 2: DÓLAR OFICIAL NA ARGENTINA (USD/ARS) */}
        <div className="bank-subtle rounded-2xl p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <label
                htmlFor="sim-usdars-input"
                className="block text-xs font-extrabold text-[var(--text-primary)]"
              >
                🇦🇷 Dólar Oficial na Argentina (USD/ARS)
              </label>
              <span className="text-[10.5px] font-semibold text-[var(--text-muted)] tabular-nums">
                Agora ({cleanBankName}): $ {formatArs(safeLiveBankAsk, 0)}
              </span>
            </div>

            <span
              className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-extrabold tabular-nums ${
                Math.abs(scenario.usdArsChangePct) < 0.05
                  ? 'bg-[var(--bg-card)] text-[var(--text-muted)]'
                  : scenario.usdArsChangePct < 0
                    ? 'bg-emerald-500/15 text-[var(--positive-text)]'
                    : 'bg-rose-500/15 text-[var(--negative-text)]'
              }`}
            >
              {Math.abs(scenario.usdArsChangePct) < 0.05
                ? 'Atual'
                : `${scenario.usdArsChangePct > 0 ? '+' : ''}${formatPct(
                    scenario.usdArsChangePct,
                    1
                  )}`}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleStepUsdArs(-10)}
              aria-label="Diminuir USD/ARS em $ 10"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-card)] text-[var(--text-primary)] border border-[var(--border-subtle)] active:scale-95 transition"
            >
              <Minus className="h-4 w-4" />
            </button>

            <div className="bank-input flex flex-1 items-center rounded-xl px-3 py-1.5 bg-[var(--bg-card)]">
              <span className="mr-1.5 text-sm font-extrabold text-[var(--text-muted)]">
                $
              </span>
              <input
                id="sim-usdars-input"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                value={usdArsDisplay}
                onChange={(e) => {
                  setCustomUsdArsInput(formatLiveGroupedInput(e.target.value, 2));
                }}
                onBlur={() => {
                  if (parsedSimUsdArs <= 100) setCustomUsdArsInput(null);
                }}
                className="w-full bg-transparent text-lg font-black text-[var(--text-primary)] tabular-nums focus:outline-none min-h-0"
                style={{ minHeight: '32px' }}
              />
            </div>

            <button
              type="button"
              onClick={() => handleStepUsdArs(10)}
              aria-label="Aumentar USD/ARS em $ 10"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-card)] text-[var(--text-primary)] border border-[var(--border-subtle)] active:scale-95 transition"
            >
              <Plus className="h-4 w-4" />
            </button>
          </div>

          <input
            type="range"
            aria-label="Ajustar cotação simulada USD/ARS"
            min={arsMin}
            max={arsMax}
            step={5}
            value={clamp(effectiveSimUsdArs, arsMin, arsMax)}
            onChange={(e) =>
              setCustomUsdArsInput(formatDecimalInput(Number(e.target.value), 0))
            }
            className="w-full h-2 cursor-pointer accent-[#5664F5]"
          />

          <div className="flex items-center justify-between gap-1">
            {USD_ARS_PCT_CHIPS.map((pct) => {
              const target =
                pct === 0
                  ? safeLiveBankAsk
                  : Math.round((safeLiveBankAsk * (1 + pct / 100)) / 5) * 5;
              const isSelected =
                pct === 0
                  ? Math.abs(scenario.usdArsChangePct) < 0.05
                  : Math.abs(effectiveSimUsdArs - target) < 2;
              return (
                <button
                  key={pct}
                  type="button"
                  onClick={() =>
                    setCustomUsdArsInput(
                      pct === 0 ? null : formatDecimalInput(target, 0)
                    )
                  }
                  className={`flex-1 rounded-lg py-1 text-[10.5px] font-extrabold tabular-nums transition active:scale-95 ${
                    isSelected
                      ? 'bg-[#5664F5] text-white shadow-xs'
                      : 'bg-[var(--bg-card)] text-[var(--text-secondary)]'
                  }`}
                >
                  {pct === 0 ? 'Atual' : `${pct > 0 ? '+' : ''}${pct}%`}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* =================================================================
          BLOCO 3: RESULTADO COMPARATIVO (CARTÃO USD vs TRANSFERÊNCIA PIX)
          ================================================================= */}
      <div className="space-y-3">
        {/* CARD CARTÃO USD SIMULADO */}
        <div className="neobank-virtual-card rounded-[24px] p-4 sm:p-5">
          <div className="relative z-10 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/20">
                {activeBank?.logoUrl ? (
                  <ProviderAvatar
                    src={activeBank.logoUrl}
                    name={cleanBankName}
                    sizeClass="h-4 w-4"
                  />
                ) : (
                  <CreditCard className="h-3.5 w-3.5 text-white" />
                )}
              </span>
              <span className="truncate text-xs sm:text-[13px] font-extrabold text-white">
                Cartão • {cleanBankName}
              </span>
            </div>

            <span className="shrink-0 whitespace-nowrap rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-extrabold text-white tabular-nums">
              $ {formatArs(scenario.simCardRate)} / R$ 1
            </span>
          </div>

          <div className="relative z-10 mt-3 flex flex-wrap items-baseline justify-between gap-2 tabular-nums">
            <div className="text-3xl sm:text-[34px] font-black leading-none tracking-tight text-white">
              {isReverse
                ? `R$ ${formatBrl(scenario.simCardBrl)}`
                : `$ ${formatArs(scenario.simCardArs)}`}
              <span className="ml-1.5 text-xs font-bold uppercase text-white/80">
                {isReverse ? 'BRL' : 'ARS'}
              </span>
            </div>

            <span className="rounded-xl bg-white/18 px-2.5 py-1 text-[11px] font-extrabold text-white backdrop-blur-sm">
              US$ {formatUsd(scenario.simCardUsd)}
            </span>
          </div>

          <div className="relative z-10 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-black/20 px-3 py-2 text-[11px] border border-white/15 backdrop-blur-md tabular-nums">
            <span className="text-white/85">
              Agora:{' '}
              <strong className="text-white">
                {isReverse
                  ? `R$ ${formatBrl(scenario.liveCardBrl)}`
                  : `$ ${formatArs(scenario.liveCardArs, 0)}`}
              </strong>{' '}
              <span className="opacity-80">($ {formatArs(scenario.liveCardRate)}/R$)</span>
            </span>

            {cardImproved ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/85 px-2.5 py-0.5 font-extrabold text-white">
                {isReverse ? (
                  <TrendingUp className="h-3 w-3 shrink-0" />
                ) : (
                  <TrendingDown className="h-3 w-3 shrink-0" />
                )}
                {isReverse
                  ? `+R$ ${formatBrl(Math.abs(scenario.cardDeltaBrl))} (+${formatPct(
                      Math.abs(scenario.cardDeltaBrlPct),
                      1
                    )})`
                  : `−$ ${formatArs(Math.abs(scenario.cardDeltaArs), 0)} (−${formatPct(
                      Math.abs(scenario.cardDeltaArsPct),
                      1
                    )})`}
              </span>
            ) : cardWorsened ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/90 px-2.5 py-0.5 font-extrabold text-white">
                {isReverse ? (
                  <TrendingDown className="h-3 w-3 shrink-0" />
                ) : (
                  <TrendingUp className="h-3 w-3 shrink-0" />
                )}
                {isReverse
                  ? `−R$ ${formatBrl(Math.abs(scenario.cardDeltaBrl))} (−${formatPct(
                      Math.abs(scenario.cardDeltaBrlPct),
                      1
                    )})`
                  : `+$ ${formatArs(Math.abs(scenario.cardDeltaArs), 0)} (+${formatPct(
                      Math.abs(scenario.cardDeltaArsPct),
                      1
                    )})`}
              </span>
            ) : (
              <span className="rounded-full bg-white/15 px-2 py-0.5 font-bold text-white/90">
                Igual ao vivo
              </span>
            )}
          </div>
        </div>

        {/* CARD TRANSFERÊNCIA PIX SIMULADA */}
        <div className="neobank-pix-card rounded-[24px] p-4 sm:p-5">
          <div className="relative z-10 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/20">
                {activePix ? (
                  <ProviderAvatar
                    src={activePix.logo}
                    name={cleanPixName}
                    sizeClass="h-4 w-4"
                  />
                ) : (
                  <PixDiamondIcon className="h-3.5 w-3.5 text-white" />
                )}
              </span>
              <span className="truncate text-xs sm:text-[13px] font-extrabold text-white">
                Pix • {cleanPixName}
              </span>
              {activePix?.estimationBasis === 'MODO' && (
                <span className="shrink-0 rounded-full bg-white/20 px-1.5 py-0.5 text-[9px] font-black uppercase text-white">
                  MODO
                </span>
              )}
            </div>

            <span className="shrink-0 whitespace-nowrap rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-extrabold text-white tabular-nums">
              $ {formatArs(scenario.simPixRate)} / R$ 1
            </span>
          </div>

          <div className="relative z-10 mt-3 flex flex-wrap items-baseline justify-between gap-2 tabular-nums">
            <div className="text-3xl sm:text-[34px] font-black leading-none tracking-tight text-white">
              {isReverse
                ? `R$ ${formatBrl(scenario.simPixBrl)}`
                : `$ ${formatArs(scenario.simPixArs)}`}
              <span className="ml-1.5 text-xs font-bold uppercase text-white/80">
                {isReverse ? 'BRL' : 'ARS'}
              </span>
            </div>

            {scenario.simPixModoUsdPerBrl ? (
              <span className="rounded-xl bg-white/18 px-2.5 py-1 text-[11px] font-extrabold text-white backdrop-blur-sm">
                MODO ~US$ {formatUsd(scenario.simPixModoUsdPerBrl, 4)}/R$
              </span>
            ) : (
              <span className="rounded-xl bg-white/18 px-2.5 py-1 text-[11px] font-extrabold text-white backdrop-blur-sm">
                Spread atual
              </span>
            )}
          </div>

          <div className="relative z-10 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-black/20 px-3 py-2 text-[11px] border border-white/15 backdrop-blur-md tabular-nums">
            <span className="text-white/85">
              Agora:{' '}
              <strong className="text-white">
                {isReverse
                  ? `R$ ${formatBrl(scenario.livePixBrl)}`
                  : `$ ${formatArs(scenario.livePixArs, 0)}`}
              </strong>{' '}
              <span className="opacity-80">($ {formatArs(scenario.livePixRate)}/R$)</span>
            </span>

            {pixImproved ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/85 px-2.5 py-0.5 font-extrabold text-white">
                {isReverse ? (
                  <TrendingUp className="h-3 w-3 shrink-0" />
                ) : (
                  <TrendingDown className="h-3 w-3 shrink-0" />
                )}
                {isReverse
                  ? `+R$ ${formatBrl(Math.abs(scenario.pixDeltaBrl))} (+${formatPct(
                      Math.abs(scenario.pixDeltaBrlPct),
                      1
                    )})`
                  : `−$ ${formatArs(Math.abs(scenario.pixDeltaArs), 0)} (−${formatPct(
                      Math.abs(scenario.pixDeltaArsPct),
                      1
                    )})`}
              </span>
            ) : pixWorsened ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/90 px-2.5 py-0.5 font-extrabold text-white">
                {isReverse ? (
                  <TrendingDown className="h-3 w-3 shrink-0" />
                ) : (
                  <TrendingUp className="h-3 w-3 shrink-0" />
                )}
                {isReverse
                  ? `−R$ ${formatBrl(Math.abs(scenario.pixDeltaBrl))} (−${formatPct(
                      Math.abs(scenario.pixDeltaBrlPct),
                      1
                    )})`
                  : `+$ ${formatArs(Math.abs(scenario.pixDeltaArs), 0)} (+${formatPct(
                      Math.abs(scenario.pixDeltaArsPct),
                      1
                    )})`}
              </span>
            ) : (
              <span className="rounded-full bg-white/15 px-2 py-0.5 font-bold text-white/90">
                Igual ao vivo
              </span>
            )}
          </div>
        </div>

        {/* VEREDITO CARTÃO vs PIX NESSE CENÁRIO */}
        {amountNumeric > 0 && (
          <div className="bank-surface rounded-2xl px-4 py-3 text-xs leading-relaxed text-[var(--text-secondary)]">
            <div className="flex items-start gap-2">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-[var(--positive-text)]" />
              <p className="tabular-nums">
                Nesse cenário,{' '}
                <strong className="text-[var(--text-primary)]">
                  {scenario.cardWinsSimulated
                    ? `Cartão (${cleanBankName})`
                    : `Pix (${cleanPixName})`}
                </strong>{' '}
                {isReverse ? (
                  <>
                    rende{' '}
                    <strong className="text-[var(--positive-text)]">
                      +R$ {formatBrl(scenario.simCardVsPixDiff)} (+
                      {formatPct(scenario.simCardVsPixDiffPct, 1)})
                    </strong>{' '}
                    a mais.
                  </>
                ) : (
                  <>
                    economiza{' '}
                    <strong className="text-[var(--positive-text)]">
                      $ {formatArs(scenario.simCardVsPixDiff, 0)} ARS (−
                      {formatPct(scenario.simCardVsPixDiffPct, 1)})
                    </strong>
                    .
                  </>
                )}
              </p>
            </div>
            <p className="mt-1.5 text-[10.5px] text-[var(--text-muted)]">
              Projeção mantém o spread da bandeira ({formatPct(cardSpread * 100, 2)}) e a margem
              real observada da carteira Pix — sem alterar suas cotações ao vivo.
            </p>
          </div>
        )}
      </div>
    </section>
  );
};
