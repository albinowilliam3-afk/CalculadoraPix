import React, { useState } from 'react';
import { Bell, BellRing, Check, Sparkles, X } from 'lucide-react';
import type { RateAlertsConfig } from '../lib/alerts';
import type { ArgentinaDollarQuote } from '../lib/dolarApi';
import { formatArs, formatBrl, parseFlexibleDecimal } from '../lib/formatters';

interface ArgentinaDollarsBarProps {
  quotes: ArgentinaDollarQuote[];
  activeOficialRate: number;
  alerts: RateAlertsConfig;
  bestPixArs: number;
  spotUsdBrl: number;
  onSaveAlerts: (next: RateAlertsConfig) => void;
}

const LABELS: Record<string, { title: string; tag: string; accent: string }> = {
  blue: { title: 'Dólar Blue', tag: 'Espécie', accent: 'text-sky-600 dark:text-sky-400' },
  bolsa: { title: 'Dólar MEP', tag: 'Bolsa', accent: 'text-indigo-600 dark:text-indigo-400' },
  cripto: { title: 'Dólar Cripto', tag: 'USDT', accent: 'text-purple-600 dark:text-purple-400' },
  tarjeta: { title: 'Dólar Tarjeta', tag: '+Imposto', accent: 'text-rose-600 dark:text-rose-400' },
};

export const ArgentinaDollarsBar: React.FC<ArgentinaDollarsBarProps> = ({
  quotes,
  activeOficialRate,
  alerts,
  bestPixArs,
  spotUsdBrl,
  onSaveAlerts,
}) => {
  const [isAlertOpen, setIsAlertOpen] = useState(false);
  const [pixTargetInput, setPixTargetInput] = useState(
    alerts.targetPixArs ? String(alerts.targetPixArs).replace('.', ',') : ''
  );
  const [usdTargetInput, setUsdTargetInput] = useState(
    alerts.targetUsdBrl ? String(alerts.targetUsdBrl).replace('.', ',') : ''
  );

  const ordered = ['blue', 'bolsa', 'cripto', 'tarjeta']
    .map((casa) => quotes.find((q) => q.casa === casa))
    .filter((q): q is ArgentinaDollarQuote => Boolean(q));

  const tarjeta = quotes.find((q) => q.casa === 'tarjeta');
  const savingsVsTarjetaPct =
    tarjeta && tarjeta.venta > activeOficialRate && activeOficialRate > 0
      ? ((tarjeta.venta - activeOficialRate) / tarjeta.venta) * 100
      : null;

  const hasActiveAlert = Boolean(alerts.targetPixArs || alerts.targetUsdBrl);
  const pixAlertHit = Boolean(alerts.targetPixArs && bestPixArs > 0 && bestPixArs <= alerts.targetPixArs);
  const usdAlertHit = Boolean(alerts.targetUsdBrl && spotUsdBrl > 0 && spotUsdBrl <= alerts.targetUsdBrl);

  const handleOpenAlert = () => {
    setPixTargetInput(alerts.targetPixArs ? String(alerts.targetPixArs).replace('.', ',') : '');
    setUsdTargetInput(alerts.targetUsdBrl ? String(alerts.targetUsdBrl).replace('.', ',') : '');
    setIsAlertOpen(true);
  };

  const handleSave = () => {
    const p = parseFlexibleDecimal(pixTargetInput);
    const u = parseFlexibleDecimal(usdTargetInput);
    onSaveAlerts({
      targetPixArs: p > 0 ? p : null,
      targetUsdBrl: u > 0 ? u : null,
    });
    setIsAlertOpen(false);
  };

  return (
    <section aria-label="Dólares de referência na Argentina e alertas" className="space-y-2.5">
      {/* Banner de Meta Atingida */}
      {(pixAlertHit || usdAlertHit) && (
        <div className="flex items-center justify-between gap-2 rounded-2xl bg-emerald-500/15 px-3.5 py-2.5 text-xs font-extrabold text-[var(--positive-text)] border border-emerald-500/30">
          <div className="flex items-center gap-2">
            <BellRing className="h-4 w-4 shrink-0 animate-bounce" />
            <span>
              {pixAlertHit && `Meta Pix atingida! Melhor Pix em $ ${formatArs(bestPixArs)}`}
              {pixAlertHit && usdAlertHit ? ' • ' : ''}
              {usdAlertHit && `Meta Dólar atingida! USD/BRL em R$ ${formatBrl(spotUsdBrl)}`}
            </span>
          </div>
          <button
            type="button"
            onClick={handleOpenAlert}
            className="shrink-0 rounded-lg bg-emerald-600 px-2 py-1 text-[10px] text-white"
          >
            Editar
          </button>
        </div>
      )}

      {/* Card compacto Dólar Blue / MEP / Cripto / Tarjeta via DolarApi.com */}
      {ordered.length > 0 && (
        <div className="bank-surface rounded-[24px] p-3.5">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-extrabold text-[var(--text-primary)]">
                Referência Argentina (DolarApi)
              </h3>
              {savingsVsTarjetaPct && (
                <p className="inline-flex items-center gap-1 text-[10.5px] font-bold text-[var(--positive-text)]">
                  <Sparkles className="h-3 w-3" />
                  Pagando em USD você evita {savingsVsTarjetaPct.toFixed(0).replace('.', ',')}% do Dólar Tarjeta
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={handleOpenAlert}
              className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-extrabold transition active:scale-95 ${
                hasActiveAlert
                  ? 'bg-[#5664F5] text-white'
                  : 'bg-[var(--bg-subtle)] text-[var(--text-primary)]'
              }`}
            >
              <Bell className="h-3.5 w-3.5" />
              {hasActiveAlert ? 'Meta ativa' : 'Criar meta'}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {ordered.map((q) => {
              const meta = LABELS[q.casa] || {
                title: q.nombre,
                tag: '',
                accent: 'text-[var(--text-primary)]',
              };
              return (
                <div
                  key={q.casa}
                  className="rounded-2xl bg-[var(--bg-subtle)] px-3 py-2 tabular-nums"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className={`text-[11px] font-extrabold ${meta.accent}`}>
                      {meta.title}
                    </span>
                    <span className="text-[9.5px] font-bold text-[var(--text-muted)]">
                      {meta.tag}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-baseline justify-between">
                    <span className="text-sm font-black text-[var(--text-primary)]">
                      $ {formatArs(q.venta, q.venta % 1 === 0 ? 0 : 2)}
                    </span>
                    {q.compra > 0 && q.casa !== 'tarjeta' && (
                      <span className="text-[10px] font-semibold text-[var(--text-muted)]">
                        C: $ {formatArs(q.compra, 0)}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Modal de Meta de Câmbio */}
      {isAlertOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-sm"
          onClick={() => setIsAlertOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Configurar metas de cotação"
            onClick={(e) => e.stopPropagation()}
            className="bank-surface w-full max-w-lg rounded-t-[28px] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
          >
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h3 className="text-base font-black">Meta de Câmbio (Alerta)</h3>
                <p className="text-xs text-[var(--text-muted)]">
                  Avise automaticamente quando a cotação cair abaixo do valor desejado
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAlertOpen(false)}
                aria-label="Fechar"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--bg-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <label
              className="block text-xs font-bold text-[var(--text-secondary)]"
              htmlFor="alert-pix-ars"
            >
              Avisar se melhor Pix ficar abaixo de ($ ARS por R$ 1)
            </label>
            <input
              id="alert-pix-ars"
              type="text"
              inputMode="decimal"
              value={pixTargetInput}
              onChange={(e) => setPixTargetInput(e.target.value)}
              placeholder={`Atual: ${formatArs(bestPixArs)}`}
              className="bank-input mt-1 w-full rounded-xl px-3 py-2.5 text-sm font-bold outline-none"
            />

            <label
              className="mt-3 block text-xs font-bold text-[var(--text-secondary)]"
              htmlFor="alert-usd-brl"
            >
              Avisar se Dólar comercial (USD/BRL) ficar abaixo de (R$)
            </label>
            <input
              id="alert-usd-brl"
              type="text"
              inputMode="decimal"
              value={usdTargetInput}
              onChange={(e) => setUsdTargetInput(e.target.value)}
              placeholder={`Atual: ${formatBrl(spotUsdBrl)}`}
              className="bank-input mt-1 w-full rounded-xl px-3 py-2.5 text-sm font-bold outline-none"
            />

            <div className="mt-4 flex gap-2">
              {hasActiveAlert && (
                <button
                  type="button"
                  onClick={() => {
                    onSaveAlerts({ targetPixArs: null, targetUsdBrl: null });
                    setIsAlertOpen(false);
                  }}
                  className="min-h-[46px] rounded-2xl bg-[var(--bg-subtle)] px-4 text-xs font-extrabold text-rose-500"
                >
                  Desativar
                </button>
              )}
              <button
                type="button"
                onClick={handleSave}
                className="flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-2xl bg-[#5664F5] text-sm font-extrabold text-white"
              >
                <Check className="h-4 w-4" /> Salvar metas
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
