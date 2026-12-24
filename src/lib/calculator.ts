import type { CalculatorConfig } from '../types/finance';

export const DEFAULT_CONFIG: CalculatorConfig = {
  empiricalFactor: 0.9465, // -5,3501% validado empiricamente vs ARQ
  empiricalBaseOficial: 1540, // Dólar Oficial de referência da calibração ($1.540 ARS)
  cardSpread: 0.0079, // 0,79% spread interbancário Visa/Mastercard + arredondamento
  customSpotUsdBrl: null,
  davidGuardEnabled: true,
  defaultBankSlug: 'uala',
  defaultPixSlug: 'banco-galicia',
};

/**
 * Fator empírico de conversão EUR -> USD na rede internacional do cartão:
 * Validado pela compra real: € 31,45 lançados pelo banco como US$ 35,68 (taxa efetiva 1,1344992).
 */
export const EMPIRICAL_EUR_TO_USD_CARD_RATE = 35.68 / 31.45;

/**
 * Arredonda para cima em 2 casas decimais (como nas faturas reais de cartão em USD:
 * ex: R$ 10,64 / 4,925975 = US$ 2,159978 -> US$ 2,16).
 */
export function roundUp2Decimals(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  // .toFixed(6) evita artefatos IEEE-754 como 2.1600000000000005 virar 2.17
  const scaled = Number((value * 100).toFixed(6));
  return Math.ceil(scaled) / 100;
}

export interface DualCardQuoteResult {
  /** Método A: Estimativa Rápida por Proporção Empírica (-5,35% ajustado pelo Dólar Oficial) */
  metodoACotacaoEstimada: number;
  metodoADescontoPct: number;
  metodoAEconomiaPorReal: number;

  /** Método B: Taxa Spot Comercial + Spread Bandeira + Dólar Oficial Bancário (por R$ 1 contínuo) */
  usdBrlComercialSpot: number;
  usdBrlBandeira: number;
  metodoBCotacaoContinua: number;
  metodoBDescontoPct: number;
  metodoBEconomiaPorReal: number;

  /** Melhor referência consolidada para posicionar o Cartão no Ranking Pix */
  cardReferenceRate: number;
  implicitUsdCriptoArq: number;
}

export function calculateDualCardQuotes(params: {
  cotacaoArq: number;
  dolarOficial: number;
  liveSpotUsdBrl: number;
  config: CalculatorConfig;
  /** Cotação ao vivo da ARQ para referência do Método A (-5,35% vs ARQ); se omitida, usa cotacaoArq */
  arqReferenceRate?: number | null;
}): DualCardQuoteResult {
  const { cotacaoArq, dolarOficial, liveSpotUsdBrl, config, arqReferenceRate } = params;

  const safeArq = Math.max(0, cotacaoArq);
  const safeArqRef =
    arqReferenceRate && arqReferenceRate > 0 ? arqReferenceRate : safeArq;
  const safeOficial = Math.max(0, dolarOficial);
  const effectiveSpot =
    config.customSpotUsdBrl && config.customSpotUsdBrl > 0
      ? config.customSpotUsdBrl
      : liveSpotUsdBrl > 0
        ? liveSpotUsdBrl
        : 5.65;

  // Método A: Proporção empírica direta (-5,35% sobre a cotação ARQ atual).
  // Como a cotação ARQ já reflete o câmbio USD/ARS vigente, não se aplica multiplicador extra de dólar oficial.
  const metodoACotacaoEstimada =
    safeArqRef > 0 ? safeArqRef * config.empiricalFactor : 0;

  const metodoAEconomiaPorReal = safeArq > 0 ? safeArq - metodoACotacaoEstimada : 0;
  const metodoADescontoPct =
    safeArq > 0 ? ((metodoACotacaoEstimada - safeArq) / safeArq) * 100 : 0;

  // Método B: USD_BRL_Bandeira = USD_BRL_Comercial_Spot * (1 - Spread_Bandeira)
  const usdBrlBandeira = effectiveSpot * (1 - config.cardSpread);
  const metodoBCotacaoContinua =
    usdBrlBandeira > 0 && safeOficial > 0 ? safeOficial / usdBrlBandeira : 0;

  const metodoBEconomiaPorReal = safeArq > 0 ? safeArq - metodoBCotacaoContinua : 0;
  const metodoBDescontoPct =
    safeArq > 0 ? ((metodoBCotacaoContinua - safeArq) / safeArq) * 100 : 0;

  const implicitUsdCriptoArq = safeArq * effectiveSpot;

  return {
    metodoACotacaoEstimada,
    metodoADescontoPct,
    metodoAEconomiaPorReal,
    usdBrlComercialSpot: effectiveSpot,
    usdBrlBandeira,
    metodoBCotacaoContinua,
    metodoBDescontoPct,
    metodoBEconomiaPorReal,
    cardReferenceRate: metodoBCotacaoContinua > 0 ? metodoBCotacaoContinua : metodoACotacaoEstimada,
    implicitUsdCriptoArq,
  };
}

export interface PurchaseSimulationResult {
  valorBrl: number;
  usdBrlBandeira: number;
  dolaresFatura: number;
  custoTotalCartaoArs: number;
  cotacaoEfetivaExataCartao: number;
  custoTotalArqArs: number;
  economiaPorReal: number;
  economiaTotalArs: number;
  economiaEquivalenteBrl: number;
  descontoEfetivoPct: number;
  /** Custo caso usasse Método A (para transparência) */
  custoEstimadoMetodoAArs: number;
}

export function simulateRealPurchase(params: {
  valorBrl: number;
  cotacaoArq: number;
  dolarOficialBanco: number;
  usdBrlBandeira: number;
  metodoACotacaoEstimada: number;
}): PurchaseSimulationResult {
  const { valorBrl, cotacaoArq, dolarOficialBanco, usdBrlBandeira, metodoACotacaoEstimada } = params;

  if (valorBrl <= 0 || usdBrlBandeira <= 0 || dolarOficialBanco <= 0) {
    return {
      valorBrl: Math.max(0, valorBrl),
      usdBrlBandeira,
      dolaresFatura: 0,
      custoTotalCartaoArs: 0,
      cotacaoEfetivaExataCartao: 0,
      custoTotalArqArs: Math.max(0, valorBrl * cotacaoArq),
      economiaPorReal: 0,
      economiaTotalArs: 0,
      economiaEquivalenteBrl: 0,
      descontoEfetivoPct: 0,
      custoEstimadoMetodoAArs: 0,
    };
  }

  const dolaresFatura = roundUp2Decimals(valorBrl / usdBrlBandeira);
  const custoTotalCartaoArs = dolaresFatura * dolarOficialBanco;
  const cotacaoEfetivaExataCartao = custoTotalCartaoArs / valorBrl;
  const custoTotalArqArs = valorBrl * cotacaoArq;

  const economiaPorReal = cotacaoArq > 0 ? cotacaoArq - cotacaoEfetivaExataCartao : 0;
  const economiaTotalArs = cotacaoArq > 0 ? custoTotalArqArs - custoTotalCartaoArs : 0;
  const economiaEquivalenteBrl =
    cotacaoEfetivaExataCartao > 0 ? economiaTotalArs / cotacaoEfetivaExataCartao : 0;
  const descontoEfetivoPct =
    cotacaoArq > 0 ? ((cotacaoEfetivaExataCartao - cotacaoArq) / cotacaoArq) * 100 : 0;

  return {
    valorBrl,
    usdBrlBandeira,
    dolaresFatura,
    custoTotalCartaoArs,
    cotacaoEfetivaExataCartao,
    custoTotalArqArs,
    economiaPorReal,
    economiaTotalArs,
    economiaEquivalenteBrl,
    descontoEfetivoPct,
    custoEstimadoMetodoAArs: valorBrl * metodoACotacaoEstimada,
  };
}

export interface ReverseArsSimulationResult {
  valorArs: number;
  /** Conversão no Cartão (usando Dólar Oficial do banco + taxa da bandeira) */
  cardBrl: number;
  cardUsd: number;
  cardEur: number;
  /** Conversão no Pix (usando cotação da carteira Pix + Spot comercial para referência USD/EUR) */
  pixBrl: number;
  pixUsd: number;
  pixEur: number;
  /** Comparação entre Cartão e Pix em Reais (no modo inverso, render MAIS Reais é melhor) */
  diffBrlAbs: number;
  diffPctBrl: number;
  cardWins: boolean;
  pixWins: boolean;
}

export function simulateReverseFromArs(params: {
  valorArs: number;
  dolarOficialBanco: number;
  usdBrlBandeira: number;
  usdBrlComercialSpot: number;
  cotacaoPix: number;
  /** Cotação EUR/USD ao vivo (se omitida, usa fallback empírico calibrado) */
  eurToUsdRate?: number;
}): ReverseArsSimulationResult {
  const {
    valorArs,
    dolarOficialBanco,
    usdBrlBandeira,
    usdBrlComercialSpot,
    cotacaoPix,
    eurToUsdRate,
  } = params;

  const effectiveEurToUsd =
    eurToUsdRate && eurToUsdRate > 0.5 && eurToUsdRate < 2.5
      ? eurToUsdRate
      : EMPIRICAL_EUR_TO_USD_CARD_RATE;

  const safeArs = Math.max(0, valorArs);
  if (safeArs <= 0) {
    return {
      valorArs: 0,
      cardBrl: 0,
      cardUsd: 0,
      cardEur: 0,
      pixBrl: 0,
      pixUsd: 0,
      pixEur: 0,
      diffBrlAbs: 0,
      diffPctBrl: 0,
      cardWins: true,
      pixWins: true,
    };
  }

  const cardUsd = dolarOficialBanco > 0 ? safeArs / dolarOficialBanco : 0;
  const cardBrl = usdBrlBandeira > 0 ? cardUsd * usdBrlBandeira : 0;
  const cardEur = cardUsd / effectiveEurToUsd;

  const pixBrl = cotacaoPix > 0 ? safeArs / cotacaoPix : 0;
  const pixUsd = usdBrlComercialSpot > 0 ? pixBrl / usdBrlComercialSpot : 0;
  const pixEur = pixUsd / effectiveEurToUsd;

  const diffBrlAbs = Math.abs(cardBrl - pixBrl);
  const baseBrl = Math.min(cardBrl, pixBrl);
  const diffPctBrl = baseBrl > 0 ? (diffBrlAbs / baseBrl) * 100 : 0;

  return {
    valorArs: safeArs,
    cardBrl,
    cardUsd,
    cardEur,
    pixBrl,
    pixUsd,
    pixEur,
    diffBrlAbs,
    diffPctBrl,
    cardWins: cardBrl >= pixBrl,
    pixWins: pixBrl >= cardBrl,
  };
}

export interface RateScenarioParams {
  /** Valor digitado (em BRL se direction === 'BRL_TO_ARS', ou em ARS se 'ARS_TO_BRL') */
  amount: number;
  direction: 'BRL_TO_ARS' | 'ARS_TO_BRL';
  /** Cotações ao vivo (linha de base para comparação) */
  liveSpotUsdBrl: number;
  liveCardBankAsk: number;
  livePixRate: number;
  livePixModoUsdPerBrl?: number | null;
  /** Cotações simuladas (E se...) */
  simUsdBrl: number;
  simUsdArsOficial: number;
  /** Spread da bandeira Visa/Mastercard (ex: 0.0079 = 0,79%) */
  cardSpread: number;
}

export interface RateScenarioResult {
  direction: 'BRL_TO_ARS' | 'ARS_TO_BRL';
  amount: number;
  /** Variação percentual das premissas simuladas frente ao ao vivo */
  usdBrlChangePct: number;
  usdArsChangePct: number;
  /** Taxas efetivas ARS por R$ 1 */
  liveCardRate: number;
  simCardRate: number;
  cardRateDelta: number;
  cardRateDeltaPct: number;
  livePixRate: number;
  simPixRate: number;
  pixRateDelta: number;
  pixRateDeltaPct: number;
  simPixModoUsdPerBrl: number | null;
  /** Totais em BRL_TO_ARS (quanto paga em Pesos + dólares na fatura) */
  liveCardUsd: number;
  simCardUsd: number;
  liveCardArs: number;
  simCardArs: number;
  cardDeltaArs: number;
  cardDeltaArsPct: number;
  livePixArs: number;
  simPixArs: number;
  pixDeltaArs: number;
  pixDeltaArsPct: number;
  /** Totais em ARS_TO_BRL (quanto rende em Reais) */
  liveCardBrl: number;
  simCardBrl: number;
  cardDeltaBrl: number;
  cardDeltaBrlPct: number;
  livePixBrl: number;
  simPixBrl: number;
  pixDeltaBrl: number;
  pixDeltaBrlPct: number;
  /** Comparativo Cartão vs Pix dentro do cenário simulado */
  cardWinsSimulated: boolean;
  simCardVsPixDiff: number;
  simCardVsPixDiffPct: number;
}

/**
 * Simulador "E se...": projeta Cartão USD e Transferência Pix para qualquer cenário
 * de Dólar no Brasil (USD/BRL) e/ou Dólar Oficial na Argentina (USD/ARS), preservando
 * o spread configurado da bandeira e a margem/spread real observada da carteira Pix.
 */
export function simulateRateScenario(params: RateScenarioParams): RateScenarioResult {
  const {
    amount,
    direction,
    liveSpotUsdBrl,
    liveCardBankAsk,
    livePixRate,
    livePixModoUsdPerBrl,
    simUsdBrl,
    simUsdArsOficial,
    cardSpread,
  } = params;

  const safeAmount = Math.max(0, Number.isFinite(amount) ? amount : 0);
  const safeLiveSpot = liveSpotUsdBrl > 0 ? liveSpotUsdBrl : 5.65;
  const safeLiveAsk = liveCardBankAsk > 0 ? liveCardBankAsk : 1650;
  const safeLivePix = livePixRate > 0 ? livePixRate : 306.5;
  const safeSimUsdBrl = simUsdBrl > 0 ? simUsdBrl : safeLiveSpot;
  const safeSimUsdArs = simUsdArsOficial > 0 ? simUsdArsOficial : safeLiveAsk;
  const safeSpread = Math.min(Math.max(cardSpread, 0), 0.25);

  const brlRatio = safeLiveSpot / safeSimUsdBrl;
  const arsRatio = safeSimUsdArs / safeLiveAsk;

  const usdBrlChangePct = ((safeSimUsdBrl - safeLiveSpot) / safeLiveSpot) * 100;
  const usdArsChangePct = ((safeSimUsdArs - safeLiveAsk) / safeLiveAsk) * 100;

  const liveCardUsdBrl = safeLiveSpot * (1 - safeSpread);
  const simCardUsdBrl = safeSimUsdBrl * (1 - safeSpread);

  const liveCardRate = liveCardUsdBrl > 0 ? safeLiveAsk / liveCardUsdBrl : 0;
  const simCardRate = simCardUsdBrl > 0 ? safeSimUsdArs / simCardUsdBrl : 0;
  const cardRateDelta = simCardRate - liveCardRate;
  const cardRateDeltaPct = liveCardRate > 0 ? (cardRateDelta / liveCardRate) * 100 : 0;

  const simPixRate = safeLivePix * brlRatio * arsRatio;
  const pixRateDelta = simPixRate - safeLivePix;
  const pixRateDeltaPct = safeLivePix > 0 ? (pixRateDelta / safeLivePix) * 100 : 0;

  const simPixModoUsdPerBrl =
    livePixModoUsdPerBrl && livePixModoUsdPerBrl > 0
      ? livePixModoUsdPerBrl * brlRatio
      : null;

  // Modo BRL -> ARS
  const liveCardUsd =
    direction === 'BRL_TO_ARS'
      ? roundUp2Decimals(liveCardUsdBrl > 0 ? safeAmount / liveCardUsdBrl : 0)
      : safeLiveAsk > 0
        ? safeAmount / safeLiveAsk
        : 0;
  const simCardUsd =
    direction === 'BRL_TO_ARS'
      ? roundUp2Decimals(simCardUsdBrl > 0 ? safeAmount / simCardUsdBrl : 0)
      : safeSimUsdArs > 0
        ? safeAmount / safeSimUsdArs
        : 0;

  const liveCardArs =
    direction === 'BRL_TO_ARS' ? liveCardUsd * safeLiveAsk : safeAmount;
  const simCardArs =
    direction === 'BRL_TO_ARS' ? simCardUsd * safeSimUsdArs : safeAmount;
  const cardDeltaArs = simCardArs - liveCardArs;
  const cardDeltaArsPct = liveCardArs > 0 ? (cardDeltaArs / liveCardArs) * 100 : 0;

  const livePixArs =
    direction === 'BRL_TO_ARS' ? safeAmount * safeLivePix : safeAmount;
  const simPixArs =
    direction === 'BRL_TO_ARS' ? safeAmount * simPixRate : safeAmount;
  const pixDeltaArs = simPixArs - livePixArs;
  const pixDeltaArsPct = livePixArs > 0 ? (pixDeltaArs / livePixArs) * 100 : 0;

  // Modo ARS -> BRL
  const liveCardBrl =
    direction === 'ARS_TO_BRL' ? liveCardUsd * liveCardUsdBrl : safeAmount;
  const simCardBrl =
    direction === 'ARS_TO_BRL' ? simCardUsd * simCardUsdBrl : safeAmount;
  const cardDeltaBrl = simCardBrl - liveCardBrl;
  const cardDeltaBrlPct = liveCardBrl > 0 ? (cardDeltaBrl / liveCardBrl) * 100 : 0;

  const livePixBrl =
    direction === 'ARS_TO_BRL'
      ? safeLivePix > 0
        ? safeAmount / safeLivePix
        : 0
      : safeAmount;
  const simPixBrl =
    direction === 'ARS_TO_BRL'
      ? simPixRate > 0
        ? safeAmount / simPixRate
        : 0
      : safeAmount;
  const pixDeltaBrl = simPixBrl - livePixBrl;
  const pixDeltaBrlPct = livePixBrl > 0 ? (pixDeltaBrl / livePixBrl) * 100 : 0;

  // Vencedor no cenário simulado
  let cardWinsSimulated = true;
  let simCardVsPixDiff = 0;
  let simCardVsPixDiffPct = 0;

  if (direction === 'BRL_TO_ARS') {
    cardWinsSimulated = simCardArs <= simPixArs;
    simCardVsPixDiff = Math.abs(simCardArs - simPixArs);
    const minVal = Math.min(simCardArs, simPixArs);
    simCardVsPixDiffPct = minVal > 0 ? (simCardVsPixDiff / minVal) * 100 : 0;
  } else {
    cardWinsSimulated = simCardBrl >= simPixBrl;
    simCardVsPixDiff = Math.abs(simCardBrl - simPixBrl);
    const minVal = Math.min(simCardBrl, simPixBrl);
    simCardVsPixDiffPct = minVal > 0 ? (simCardVsPixDiff / minVal) * 100 : 0;
  }

  return {
    direction,
    amount: safeAmount,
    usdBrlChangePct,
    usdArsChangePct,
    liveCardRate,
    simCardRate,
    cardRateDelta,
    cardRateDeltaPct,
    livePixRate: safeLivePix,
    simPixRate,
    pixRateDelta,
    pixRateDeltaPct,
    simPixModoUsdPerBrl,
    liveCardUsd,
    simCardUsd,
    liveCardArs,
    simCardArs,
    cardDeltaArs,
    cardDeltaArsPct,
    livePixArs,
    simPixArs,
    pixDeltaArs,
    pixDeltaArsPct,
    liveCardBrl,
    simCardBrl,
    cardDeltaBrl,
    cardDeltaBrlPct,
    livePixBrl,
    simPixBrl,
    pixDeltaBrl,
    pixDeltaBrlPct,
    cardWinsSimulated,
    simCardVsPixDiff,
    simCardVsPixDiffPct,
  };
}

export interface DavidSpendingFeedback {
  level: 'benchmark' | 'calm' | 'watch' | 'warning' | 'critical';
  badge: string;
  detail: string;
}

const CALM_PHRASES: Array<{ badge: string; detail: string }> = [
  {
    badge: '👀 Humm, estou de olho hein, David...',
    detail: 'Por enquanto tá comportado. Continua assim que ninguém briga na fatura!',
  },
  {
    badge: '👏 Aí sim, David! Gastando direitinho',
    detail: 'Valorzinho honesto, nem doeu no bolso. Pode aproximar o cartão em paz!',
  },
  {
    badge: '🤨 Só isso mesmo ou é só o aquecimento, David?',
    detail: 'Te conhecendo, começa nos R$ 25 e daqui a 10 minutos quer levar a loja toda...',
  },
  {
    badge: '😌 Passou no meu teste, viu David?',
    detail: 'Gastando com consciência assim eu nem falo nada, só orgulho!',
  },
  {
    badge: '👀 Tô só observando daqui, hein...',
    detail: 'Valor tranquilo, mas já tô vigiando a próxima maquininha!',
  },
];

const WATCH_PHRASES: Array<{ badge: string; detail: string }> = [
  {
    badge: '🤨 Vai gastar em quê isso aí, David?',
    detail: 'Espero muito que seja algo útil (ou comida boa pra nós dois)!',
  },
  {
    badge: '☝️ Se controla hein, David!',
    detail: 'Economizar no câmbio oficial é ótimo, mas não significa que saiu de graça!',
  },
  {
    badge: '👀 Humm, estou de olho nessa empolgação...',
    detail: 'Já começou a se soltar nas comprinhas, né? Segura essa mão aberta aí!',
  },
  {
    badge: '😅 Ó o dedinho coçando pra passar o cartão...',
    detail: 'Pensa direitinho antes de aproximar na maquininha, hein David!',
  },
  {
    badge: '🧐 Humm... precisa mesmo disso agora, David?',
    detail: 'Lembra que a viagem não acaba hoje e os dólares vêm todos na fatura!',
  },
];

const WARNING_PHRASES: Array<{ badge: string; detail: string }> = [
  {
    badge: '😳 Tudo isso, David?! Vai gastar em quê?',
    detail: 'Me explica essa compra aí direito antes de encostar o cartão na maquininha!',
  },
  {
    badge: '😤 Se controla hein!! Tá achando que tá rico?',
    detail: 'Olha o tanto de Pesos ali em cima... respira fundo 10 segundos e pensa duas vezes!',
  },
  {
    badge: '👀 Humm, lá vem o David inventando moda...',
    detail: 'Se for presente pra mim tá liberado. Se for capricho aleatório, guarda esse cartão!',
  },
  {
    badge: '🫠 David do céu, segura essa mão aberta!',
    detail: 'Daqui a pouco vai querer comprar até a maquininha do vendedor. Juízo hein!',
  },
  {
    badge: '🤨 Tem certeza absoluta disso, David?',
    detail: 'Depois quando fecha a fatura em dólar faz aquela cara de "ué, nem gastei nada"!',
  },
];

const CRITICAL_PHRASES: Array<{ badge: string; detail: string }> = [
  {
    badge: '🚨 Olha a loucura, lá vai torrar o dinheiro!',
    detail: 'Não falo nada com você, David... olha o tamanho desse estrago em Pesos!',
  },
  {
    badge: '💸 Você vai ficar pobre desse jeito, David!!',
    detail: 'Pelo amor de Deus, se controla homem!! Olha quanto vai dar na fatura!',
  },
  {
    badge: '😶 Não falo nada com você...',
    detail: 'Tô literalmente em silêncio olhando você simular uma compra desse tamanho.',
  },
  {
    badge: '😱 Tudo isso, David?! Comprou a loja inteira?!',
    detail: 'Lá vai torrar o dinheiro todo numa passada só de cartão... respira!!',
  },
];

function pickPhrase(
  pool: Array<{ badge: string; detail: string }>,
  valorBrl: number,
  seed: number
): { badge: string; detail: string } {
  const idx = Math.abs(Math.floor(valorBrl) + seed) % pool.length;
  return pool[idx];
}

/**
 * Recados bem-humorados em 1ª pessoa falando direto com o David conforme o valor em Reais.
 */
export function getDavidSpendingFeedback(
  valorBrl: number,
  _economiaTotalArs: number,
  enabled: boolean,
  phraseSeed = 0
): DavidSpendingFeedback | null {
  if (!enabled || valorBrl <= 0) return null;

  // Easter egg especial da transação real de calibração R$ 10,64!
  if (Math.abs(valorBrl - 10.64) < 0.005) {
    return {
      level: 'benchmark',
      badge: '🎯 R$ 10,64 — A compra real do teste!',
      detail:
        'A transação original que cravou os US$ 2,16 na fatura. Nessa aqui eu não falo nada, David!',
    };
  }

  if (valorBrl < 80) {
    const picked = pickPhrase(CALM_PHRASES, valorBrl, phraseSeed);
    return {
      level: 'calm',
      badge: picked.badge,
      detail: picked.detail,
    };
  }

  if (valorBrl < 200) {
    const picked = pickPhrase(WATCH_PHRASES, valorBrl, phraseSeed);
    return {
      level: 'watch',
      badge: picked.badge,
      detail: picked.detail,
    };
  }

  if (valorBrl < 400) {
    const picked = pickPhrase(WARNING_PHRASES, valorBrl, phraseSeed);
    return {
      level: 'warning',
      badge: picked.badge,
      detail: picked.detail,
    };
  }

  const picked = pickPhrase(CRITICAL_PHRASES, valorBrl, phraseSeed);
  return {
    level: 'critical',
    badge: picked.badge,
    detail: picked.detail,
  };
}
