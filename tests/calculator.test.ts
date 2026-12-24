import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateDualCardQuotes,
  DEFAULT_CONFIG,
  EMPIRICAL_EUR_TO_USD_CARD_RATE,
  roundUp2Decimals,
  simulateRateScenario,
  simulateRealPurchase,
  simulateReverseFromArs,
} from '../src/lib/calculator.ts';
import {
  formatArs,
  formatBrl,
  formatEur,
  formatLiveGroupedInput,
  formatUsd,
  parseFlexibleDecimal,
} from '../src/lib/formatters.ts';
import {
  createDefaultTripBook,
  evaluateTripSpendingAlerts,
} from '../src/lib/trip.ts';

test('calculateDualCardQuotes computes Method A and Method B consistently without double-counting USD/ARS', () => {
  const quotes = calculateDualCardQuotes({
    cotacaoArq: 311.58,
    dolarOficial: 1646,
    liveSpotUsdBrl: 5.6487,
    config: DEFAULT_CONFIG,
  });

  assert.ok(quotes.usdBrlBandeira < 5.6487);
  assert.ok(quotes.metodoBCotacaoContinua > 0);
  assert.ok(Math.abs(quotes.metodoBCotacaoContinua - 1646 / quotes.usdBrlBandeira) < 1e-9);
  // Method A must be strictly ~5.35% below ARQ (not inflated by dolarOficial / 1540)
  assert.ok(Math.abs(quotes.metodoACotacaoEstimada - 311.58 * DEFAULT_CONFIG.empiricalFactor) < 1e-9);
  assert.ok(quotes.metodoACotacaoEstimada < 311.58);
});

test('simulateReverseFromArs converts Pesos to BRL, USD, and EUR accurately', () => {
  const dolarOficial = 1650;
  const usdBrlSpot = 5.5;
  const usdBrlBandeira = usdBrlSpot * (1 - DEFAULT_CONFIG.cardSpread);
  const cotacaoPix = 307.0;

  // Test with $ 33.000 ARS -> exactly US$ 20,00 at $ 1.650
  const result = simulateReverseFromArs({
    valorArs: 33000,
    dolarOficialBanco: dolarOficial,
    usdBrlBandeira,
    usdBrlComercialSpot: usdBrlSpot,
    cotacaoPix,
  });

  assert.equal(result.valorArs, 33000);
  assert.ok(Math.abs(result.cardUsd - 20) < 1e-9);
  assert.ok(Math.abs(result.cardBrl - 20 * usdBrlBandeira) < 1e-9);
  assert.ok(Math.abs(result.cardEur - 20 / EMPIRICAL_EUR_TO_USD_CARD_RATE) < 1e-9);

  assert.ok(Math.abs(result.pixBrl - 33000 / cotacaoPix) < 1e-9);
  assert.ok(Math.abs(result.pixUsd - result.pixBrl / usdBrlSpot) < 1e-9);
  assert.ok(Math.abs(result.pixEur - result.pixUsd / EMPIRICAL_EUR_TO_USD_CARD_RATE) < 1e-9);

  // Card rate (~302.39 ARS/BRL) is cheaper than Pix (307 ARS/BRL), so Card yields MORE BRL
  assert.equal(result.cardWins, true);
  assert.equal(result.pixWins, false);
  assert.ok(result.cardBrl > result.pixBrl);
  assert.ok(Math.abs(result.diffBrlAbs - (result.cardBrl - result.pixBrl)) < 1e-9);
});

test('simulateReverseFromArs marks Pix as winner when Pix yields more BRL', () => {
  const result = simulateReverseFromArs({
    valorArs: 30000,
    dolarOficialBanco: 1650,
    usdBrlBandeira: 5.4,
    usdBrlComercialSpot: 5.45,
    cotacaoPix: 290, // cheaper than card (~305.55), so Pix yields more BRL
  });

  assert.equal(result.pixWins, true);
  assert.equal(result.cardWins, false);
  assert.ok(result.pixBrl > result.cardBrl);
});

test('simulateReverseFromArs round-trips with calibrated Euro transaction (€ 31,45 -> US$ 35,68)', () => {
  const dolarOficial = 1650;
  const arsForCalibratedEur = 35.68 * dolarOficial;

  const result = simulateReverseFromArs({
    valorArs: arsForCalibratedEur,
    dolarOficialBanco: dolarOficial,
    usdBrlBandeira: 5.45,
    usdBrlComercialSpot: 5.5,
    cotacaoPix: 306,
  });

  assert.ok(Math.abs(result.cardUsd - 35.68) < 1e-9);
  assert.ok(Math.abs(result.cardEur - 31.45) < 1e-6);
});

test('simulateReverseFromArs respects live eurToUsdRate when provided', () => {
  const result = simulateReverseFromArs({
    valorArs: 1650 * 106.94,
    dolarOficialBanco: 1650,
    usdBrlBandeira: 5.6,
    usdBrlComercialSpot: 5.65,
    cotacaoPix: 306.5,
    eurToUsdRate: 1.0694,
  });

  assert.ok(Math.abs(result.cardUsd - 106.94) < 1e-9);
  assert.ok(Math.abs(result.cardEur - 100) < 1e-6);
});

test('simulateReverseFromArs handles zero or negative input safely', () => {
  const zero = simulateReverseFromArs({
    valorArs: 0,
    dolarOficialBanco: 1650,
    usdBrlBandeira: 5.45,
    usdBrlComercialSpot: 5.5,
    cotacaoPix: 306,
  });
  assert.equal(zero.cardBrl, 0);
  assert.equal(zero.cardUsd, 0);
  assert.equal(zero.cardEur, 0);
  assert.equal(zero.pixBrl, 0);
  assert.equal(zero.diffBrlAbs, 0);
});

test('simulateRealPurchase rounds USD up to 2 decimals and calculates savings', () => {
  const sim = simulateRealPurchase({
    valorBrl: 100,
    cotacaoArq: 310,
    dolarOficialBanco: 1650,
    usdBrlBandeira: 5.45,
    metodoACotacaoEstimada: 300,
  });
  assert.equal(sim.dolaresFatura, roundUp2Decimals(100 / 5.45));
  assert.equal(sim.custoTotalCartaoArs, sim.dolaresFatura * 1650);
  assert.equal(sim.custoTotalArqArs, 31000);
});

test('formatters and parseFlexibleDecimal handle Brazilian/Argentine formats', () => {
  assert.equal(parseFlexibleDecimal('30000'), 30000);
  assert.equal(parseFlexibleDecimal('30.000,50'), 30000.5);
  assert.equal(parseFlexibleDecimal('31,45'), 31.45);
  assert.equal(parseFlexibleDecimal('100.25'), 100.25);
  assert.ok(formatArs(30000, 0).includes('30'));
  assert.ok(formatBrl(100.5).includes('100,50'));
  assert.ok(formatEur(31.45).includes('31,45'));
  assert.ok(formatUsd(20).includes('20.00'));

  // Agrupamento automático de milhar ao digitar (1000 -> 1.000, 10000 -> 10.000)
  assert.equal(formatLiveGroupedInput('1000'), '1.000');
  assert.equal(formatLiveGroupedInput('10000'), '10.000');
  assert.equal(formatLiveGroupedInput('100000'), '100.000');
  assert.equal(formatLiveGroupedInput('10000,5'), '10.000,5');
  assert.equal(formatLiveGroupedInput('10000,50'), '10.000,50');
  assert.equal(formatLiveGroupedInput('1.000,'), '1.000,');
  assert.equal(formatLiveGroupedInput(',5'), '0,5');
  assert.equal(parseFlexibleDecimal('1.000'), 1000);
  assert.equal(parseFlexibleDecimal('10.000'), 10000);
  assert.equal(parseFlexibleDecimal('100.000'), 100000);
  assert.equal(parseFlexibleDecimal('1.250.000'), 1250000);
  assert.equal(parseFlexibleDecimal('10.000,50'), 10000.5);
});

test('evaluateTripSpendingAlerts triggers when FX rise pushes ARS total above limit without new purchases', () => {
  const trip = createDefaultTripBook('Teste Alerta');
  trip.spendingAlerts = {
    arsLimitArs: 100000,
    arsLimitUsd: 100,
    brlLimitBrl: null,
    brlLimitUsd: null,
  };
  // Comprou US$ 60 quando dólar estava a $ 1.600 = $ 96.000 (abaixo do limite de 100k)
  trip.expenses.push({
    id: 'e1',
    createdAt: new Date().toISOString(),
    description: 'Jantar',
    category: 'comida',
    accountType: 'ars',
    originalCurrency: 'USD',
    originalAmount: 60,
    usdLocked: 60,
    brl: 340,
    ars: 96000,
    usd: 60,
    methodKind: 'card',
    methodLabel: 'Ualá',
    rate: 282,
    cardArsEquivalent: null,
  });

  // Com dólar a $ 1.600 -> $ 96.000 (ainda não dispara)
  assert.equal(evaluateTripSpendingAlerts(trip, 1600, 6.0).length, 0);

  // Dólar sobe para $ 1.850 -> US$ 60 vira $ 111.000 -> alerta dispara por alta da cotação!
  const fired = evaluateTripSpendingAlerts(trip, 1850, 6.0);
  assert.equal(fired.length, 1);
  assert.equal(fired[0].id, 'ars-ars');
  assert.equal(fired[0].currentValue, 111000);
  assert.equal(fired[0].causedByFxRise, true);
});

test('simulateRateScenario matches live baseline exactly when inputs are unchanged', () => {
  const res = simulateRateScenario({
    amount: 100,
    direction: 'BRL_TO_ARS',
    liveSpotUsdBrl: 5.65,
    liveCardBankAsk: 1645,
    livePixRate: 306.506,
    livePixModoUsdPerBrl: 0.1852,
    simUsdBrl: 5.65,
    simUsdArsOficial: 1645,
    cardSpread: DEFAULT_CONFIG.cardSpread,
  });

  assert.equal(res.cardRateDelta, 0);
  assert.equal(res.pixRateDelta, 0);
  assert.equal(res.cardDeltaArs, 0);
  assert.equal(res.pixDeltaArs, 0);
  assert.equal(res.simPixModoUsdPerBrl, 0.1852);
});

test('simulateRateScenario lowers ARS cost when USD/BRL rises to 5.80 and/or USD/ARS drops to 1600', () => {
  // Scenario 1: USD/BRL -> 5.80 only
  const brlUp = simulateRateScenario({
    amount: 100,
    direction: 'BRL_TO_ARS',
    liveSpotUsdBrl: 5.6487,
    liveCardBankAsk: 1645,
    livePixRate: 306.506,
    livePixModoUsdPerBrl: 0.1852,
    simUsdBrl: 5.8,
    simUsdArsOficial: 1645,
    cardSpread: DEFAULT_CONFIG.cardSpread,
  });

  assert.ok(brlUp.simCardRate < brlUp.liveCardRate);
  assert.ok(brlUp.simPixRate < brlUp.livePixRate);
  assert.ok(Math.abs(brlUp.simCardRate - 1645 / (5.8 * (1 - DEFAULT_CONFIG.cardSpread))) < 1e-9);
  assert.ok(brlUp.cardDeltaArs < 0);
  assert.ok(brlUp.pixDeltaArs < 0);
  assert.ok(brlUp.simPixModoUsdPerBrl !== null && brlUp.simPixModoUsdPerBrl < 0.1852);

  // Scenario 2: Both USD/BRL -> 5.80 and USD/ARS -> 1600
  const both = simulateRateScenario({
    amount: 100,
    direction: 'BRL_TO_ARS',
    liveSpotUsdBrl: 5.6487,
    liveCardBankAsk: 1645,
    livePixRate: 306.506,
    livePixModoUsdPerBrl: 0.1852,
    simUsdBrl: 5.8,
    simUsdArsOficial: 1600,
    cardSpread: DEFAULT_CONFIG.cardSpread,
  });

  assert.ok(both.simCardRate < brlUp.simCardRate);
  assert.ok(both.simPixRate < brlUp.simPixRate);
  assert.ok(Math.abs(both.simCardRate - 1600 / (5.8 * (1 - DEFAULT_CONFIG.cardSpread))) < 1e-9);
});

test('simulateRateScenario works in reverse (ARS -> BRL) yielding more BRL when rates improve', () => {
  const rev = simulateRateScenario({
    amount: 30000,
    direction: 'ARS_TO_BRL',
    liveSpotUsdBrl: 5.65,
    liveCardBankAsk: 1645,
    livePixRate: 306.5,
    simUsdBrl: 5.8,
    simUsdArsOficial: 1600,
    cardSpread: DEFAULT_CONFIG.cardSpread,
  });

  assert.ok(rev.simCardBrl > rev.liveCardBrl);
  assert.ok(rev.simPixBrl > rev.livePixBrl);
  assert.ok(rev.cardDeltaBrl > 0);
  assert.ok(rev.pixDeltaBrl > 0);
  assert.equal(rev.cardWinsSimulated, true);
});
