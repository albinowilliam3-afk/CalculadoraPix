import assert from 'node:assert/strict';
import test from 'node:test';
import {
  filterRealPixProviders,
  normalizeComparaDolar,
  normalizeComparaPix,
  type RawComparaDolarItem,
} from '../src/lib/apiService.ts';

const NOW_MS = Date.parse('2026-12-14T14:00:00.000Z');

test('normalizeComparaDolar filters out stale quotes like frozen Supervielle at 1575.5', () => {
  const raw: RawComparaDolarItem[] = [
    {
      slug: 'banco-supervielle',
      name: 'banco-supervielle',
      prettyName: 'Banco Supervielle',
      bid: 1520.5,
      ask: 1575.5,
      usdType: 'Oficial',
      isBank: true,
      stale: true,
      lastSeenAt: '2026-11-05T02:02:38.234Z',
    },
    {
      slug: 'banco-bica',
      name: 'banco-bica',
      prettyName: 'Banco Bica',
      bid: 1605,
      ask: 1658,
      usdType: 'Oficial',
      isBank: true,
      stale: true,
      lastSeenAt: '2026-12-10T18:44:51.963Z',
    },
    {
      slug: 'banco-nacion',
      name: 'banco-nacion',
      prettyName: 'Banco Nación',
      bid: 1605,
      ask: 1655,
      usdType: 'Oficial',
      isBank: true,
      stale: false,
      lastSeenAt: '2026-12-14T13:57:00.159Z',
    },
    {
      slug: 'uala',
      name: 'uala',
      prettyName: 'Ualá',
      bid: 1628,
      ask: 1650,
      usdType: 'Oficial',
      isBank: true,
      stale: false,
      lastSeenAt: '2026-12-14T13:57:00.159Z',
    },
    {
      slug: 'brubank-ultra',
      name: 'brubank',
      prettyName: 'Brubank',
      bid: 1605,
      ask: 1645,
      usdType: 'Oficial',
      isBank: true,
      stale: false,
      lastSeenAt: '2026-12-14T13:57:00.159Z',
    },
  ];

  const { usdProviders, oficialBanks } = normalizeComparaDolar(raw, NOW_MS);

  // Stale banks must be excluded
  assert.equal(
    oficialBanks.some((b) => b.slug === 'banco-supervielle'),
    false,
    'Stale Banco Supervielle must not appear in oficialBanks'
  );
  assert.equal(
    oficialBanks.some((b) => b.slug === 'banco-bica'),
    false,
    'Stale Banco Bica must not appear in oficialBanks'
  );

  // Banco Credicoop must be dynamically pegged to live BNA (1655), NOT frozen at 1560
  const credicoop = oficialBanks.find((b) => b.slug === 'banco-credicoop');
  assert.ok(credicoop, 'Banco Credicoop should be present');
  assert.equal(credicoop.ask, 1655);

  // Banco Galicia must be dynamically pegged 1:1 to live BNA (1655), NOT frozen at 1555
  const galicia = oficialBanks.find((b) => b.slug === 'banco-galicia');
  assert.ok(galicia, 'Banco Galicia should be present');
  assert.equal(galicia.ask, 1655);

  // Brubank Ultra should be clearly labeled
  const brubank = oficialBanks.find((b) => b.slug === 'brubank-ultra');
  assert.ok(brubank);
  assert.equal(brubank.prettyName, 'Brubank Ultra');

  // Ranking should start with Brubank Ultra (1645), not frozen quotes
  assert.equal(oficialBanks[0].slug, 'brubank-ultra');
  assert.ok(usdProviders.length >= oficialBanks.length);
});

test('normalizeComparaDolar drops old lastSeenAt and extreme frozen outliers even if stale=false', () => {
  const raw: RawComparaDolarItem[] = [
    {
      slug: 'old-bank',
      name: 'old-bank',
      prettyName: 'Old Bank',
      bid: 1500,
      ask: 1550,
      usdType: 'Oficial',
      stale: false,
      lastSeenAt: '2026-11-01T10:00:00.000Z', // > 5 days old
    },
    {
      slug: 'outlier-bank',
      name: 'outlier-bank',
      prettyName: 'Outlier Bank',
      bid: 1350,
      ask: 1400, // > 10% below median 1655
      usdType: 'Oficial',
      stale: false,
      lastSeenAt: '2026-12-14T13:55:00.000Z',
    },
    {
      slug: 'banco-nacion',
      name: 'banco-nacion',
      prettyName: 'Banco Nación',
      bid: 1605,
      ask: 1655,
      usdType: 'Oficial',
      stale: false,
      lastSeenAt: '2026-12-14T13:55:00.000Z',
    },
    {
      slug: 'uala',
      name: 'uala',
      prettyName: 'Ualá',
      bid: 1628,
      ask: 1650,
      usdType: 'Oficial',
      stale: false,
      lastSeenAt: '2026-12-14T13:55:00.000Z',
    },
    {
      slug: 'icbc',
      name: 'icbc',
      prettyName: 'ICBC',
      bid: 1595,
      ask: 1655,
      usdType: 'Oficial',
      stale: false,
      lastSeenAt: '2026-12-14T13:55:00.000Z',
    },
  ];

  const { oficialBanks } = normalizeComparaDolar(raw, NOW_MS);
  assert.equal(oficialBanks.some((b) => b.slug === 'old-bank'), false);
  assert.equal(oficialBanks.some((b) => b.slug === 'outlier-bank'), false);
  assert.equal(oficialBanks.some((b) => b.slug === 'banco-nacion'), true);
});

test('normalizeComparaPix excludes stale entries and uses live official ask for banks', () => {
  const { usdProviders } = normalizeComparaDolar(
    [
      {
        slug: 'banco-nacion',
        name: 'banco-nacion',
        prettyName: 'Banco Nación',
        bid: 1605,
        ask: 1655,
        usdType: 'Oficial',
        stale: false,
        lastSeenAt: '2026-12-14T13:55:00.000Z',
      },
    ],
    NOW_MS
  );

  const parsed = normalizeComparaPix(
    {
      arq: {
        isPix: true,
        stale: false,
        updatedAt: '2026-12-14T13:59:00.000Z',
        quotes: [
          { symbol: 'BRLARS', buy: 306.89 },
          { symbol: 'BRLUSD', buy: 0.174 },
        ],
      },
      'stale-wallet': {
        isPix: true,
        stale: true,
        updatedAt: '2026-11-01T10:00:00.000Z',
        quotes: [{ symbol: 'BRLARS', buy: 250.0 }],
      },
      'banco-galicia': {
        isPix: true,
        stale: false,
        updatedAt: '2026-12-14T13:59:00.000Z',
        quotes: [{ symbol: 'BRLUSD', buy: 0.1785 }],
      },
    },
    usdProviders,
    1645,
    1700,
    NOW_MS
  );

  assert.equal(parsed.providers.some((p) => p.slug === 'stale-wallet'), false);
  assert.equal(parsed.arqLiveRate, 306.89);

  const galiciaPix = parsed.providers.find((p) => p.slug === 'banco-galicia');
  assert.ok(galiciaPix && galiciaPix.effectiveArsPerBrl);
  // 0.1785 * 1655 = 295.4175 (uses live pegged Galicia ask 1:1 with BNA)
  assert.ok(Math.abs(galiciaPix.effectiveArsPerBrl - 295.4175) < 0.001);
  assert.equal(galiciaPix.estimationBasis, 'MODO');
});

test('normalizeComparaPix uses live MODO BRLUSD for Banco Galicia even inside 0.185-0.195 range', () => {
  const { usdProviders } = normalizeComparaDolar(
    [
      {
        slug: 'banco-nacion',
        name: 'banco-nacion',
        prettyName: 'Banco Nación',
        bid: 1605,
        ask: 1655,
        usdType: 'Oficial',
        stale: false,
        lastSeenAt: '2026-12-14T13:55:00.000Z',
      },
    ],
    NOW_MS
  );

  const parsed = normalizeComparaPix(
    {
      'banco-galicia': {
        isPix: true,
        stale: false,
        updatedAt: '2026-12-14T13:59:00.000Z',
        quotes: [{ symbol: 'BRLUSD', buy: 0.1852 }],
      },
    },
    usdProviders,
    1645,
    1750,
    NOW_MS
  );

  const galiciaPix = parsed.providers.find((p) => p.slug === 'banco-galicia');
  assert.ok(galiciaPix && galiciaPix.effectiveArsPerBrl);
  // Must NOT clamp 0.1852 to legacy 0.1902797 (which produced ~313.90)
  // 0.1852 * 1655 = 306.506
  assert.equal(galiciaPix.effectiveArsPerBrl, 306.506);
  assert.equal(galiciaPix.estimationBasis, 'MODO');
});

test('filterRealPixProviders excludes Argentine banks without real Pix (Macro, Santander, etc.)', () => {
  const { usdProviders } = normalizeComparaDolar(
    [
      {
        slug: 'banco-nacion',
        name: 'banco-nacion',
        prettyName: 'Banco Nación',
        bid: 1605,
        ask: 1655,
        usdType: 'Oficial',
        stale: false,
        lastSeenAt: '2026-12-14T13:55:00.000Z',
      },
    ],
    NOW_MS
  );

  const parsed = normalizeComparaPix(
    {
      arq: {
        isPix: true,
        stale: false,
        updatedAt: '2026-12-14T13:59:00.000Z',
        quotes: [{ symbol: 'BRLARS', buy: 306.89 }],
      },
      'banco-galicia': {
        isPix: true,
        stale: false,
        updatedAt: '2026-12-14T13:59:00.000Z',
        quotes: [{ symbol: 'BRLUSD', buy: 0.1785 }],
      },
      'banco-credicoop': {
        isPix: true,
        stale: false,
        updatedAt: '2026-12-14T13:59:00.000Z',
        quotes: [{ symbol: 'BRLARS', buy: 298.5 }],
      },
      'banco-macro': {
        isPix: true,
        stale: false,
        updatedAt: '2026-12-14T13:59:00.000Z',
        quotes: [{ symbol: 'BRLUSD', buy: 0.1782 }],
      },
      'banco-santander': {
        isPix: true,
        stale: false,
        updatedAt: '2026-12-14T13:59:00.000Z',
        quotes: [{ symbol: 'BRLUSD', buy: 0.1782 }],
      },
      'real-cocos': {
        isPix: true,
        stale: false,
        updatedAt: '2026-12-14T13:59:00.000Z',
        quotes: [{ symbol: 'BRLARS', buy: 294.77 }],
      },
      cocos: {
        isPix: true,
        stale: false,
        updatedAt: '2026-12-14T13:59:00.000Z',
        quotes: [{ symbol: 'BRLARS', buy: 312.12 }],
      },
      buepp: {
        isPix: true,
        stale: false,
        updatedAt: '2026-12-14T13:59:00.000Z',
        quotes: [{ symbol: 'BRLUSD', buy: 0.1782 }],
      },
    },
    usdProviders,
    1645,
    1700,
    NOW_MS
  );

  const realPix = filterRealPixProviders(parsed.providers);
  assert.equal(realPix.some((p) => p.slug === 'real-cocos'), false);
  assert.equal(realPix.some((p) => p.slug === 'cocos'), true);
  assert.equal(realPix.some((p) => p.slug === 'banco-macro'), false);
  assert.equal(realPix.some((p) => p.slug === 'banco-santander'), false);
  assert.equal(realPix.some((p) => p.slug === 'buepp'), false);
  assert.equal(realPix.some((p) => p.slug === 'banco-galicia'), true);
  assert.equal(realPix.some((p) => p.slug === 'banco-credicoop'), true);
  assert.equal(realPix.some((p) => p.slug === 'arq'), true);
});
