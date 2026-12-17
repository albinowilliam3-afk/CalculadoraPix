export type ExpenseCategory =
  | 'comida'
  | 'transporte'
  | 'compras'
  | 'hospedagem'
  | 'passeio'
  | 'outros';

export const EXPENSE_CATEGORIES: Array<{
  id: ExpenseCategory;
  label: string;
  emoji: string;
  color: string;
}> = [
  { id: 'comida', label: 'Comida', emoji: '🍽️', color: '#F97316' },
  { id: 'transporte', label: 'Transporte', emoji: '🚕', color: '#0EA5E9' },
  { id: 'compras', label: 'Compras', emoji: '🛍️', color: '#8B5CF6' },
  { id: 'hospedagem', label: 'Hospedagem', emoji: '🏨', color: '#10B981' },
  { id: 'passeio', label: 'Passeio', emoji: '🎟️', color: '#EC4899' },
  { id: 'outros', label: 'Outros', emoji: '🧾', color: '#64748B' },
];

export type TripAccountType = 'ars' | 'brl';
export type ExpenseCurrency = 'BRL' | 'USD' | 'EUR' | 'ARS';

export type BrlProfileId = 'wise' | 'nomad' | 'br-card-zero' | 'br-card' | 'comercial';

export interface BrlAccountProfile {
  id: BrlProfileId;
  name: string;
  shortName: string;
  badge: string;
  spreadPct: number;
  iofPct: number;
  description: string;
}

/**
 * Perfis reais de câmbio para quem paga em Reais (Decreto nº 12.499/2025: IOF unificado em 3,5%).
 */
export const BRL_ACCOUNT_PROFILES: BrlAccountProfile[] = [
  {
    id: 'wise',
    name: 'Wise',
    shortName: 'Wise',
    badge: 'Menor spread',
    spreadPct: 1.1,
    iofPct: 3.5,
    description: 'Dólar comercial + ~1,1% spread + 3,5% IOF',
  },
  {
    id: 'nomad',
    name: 'Nomad / Inter / C6',
    shortName: 'Nomad',
    badge: 'Conta Global',
    spreadPct: 2.0,
    iofPct: 3.5,
    description: 'Dólar comercial + ~2,0% spread + 3,5% IOF',
  },
  {
    id: 'br-card-zero',
    name: 'Cartão BR Spread 0%',
    shortName: 'Spread 0%',
    badge: 'BTG / Coop',
    spreadPct: 0.0,
    iofPct: 3.5,
    description: 'Dólar PTAX/comercial + 0% spread + 3,5% IOF',
  },
  {
    id: 'br-card',
    name: 'Cartão BR Tradicional',
    shortName: 'Cartão BR',
    badge: '4% + IOF',
    spreadPct: 4.0,
    iofPct: 3.5,
    description: 'Dólar comercial + ~4,0% spread + 3,5% IOF',
  },
  {
    id: 'comercial',
    name: 'Dólar Comercial Puro',
    shortName: 'Comercial',
    badge: 'Sem taxas',
    spreadPct: 0.0,
    iofPct: 0.0,
    description: 'Cotação comercial direta sem spread ou IOF',
  },
];

export function getBrlProfile(id: BrlProfileId): BrlAccountProfile {
  return BRL_ACCOUNT_PROFILES.find((p) => p.id === id) || BRL_ACCOUNT_PROFILES[1];
}

export function computeBrlEffectiveUsdRate(
  spotUsdBrl: number,
  profileId: BrlProfileId
): number {
  const safeSpot = spotUsdBrl > 0 ? spotUsdBrl : 5.7;
  const profile = getBrlProfile(profileId);
  return safeSpot * (1 + profile.spreadPct / 100) * (1 + profile.iofPct / 100);
}

export type ExpensePayer = 'me' | 'partner';

export interface TripExpense {
  id: string;
  createdAt: string;
  description: string;
  category: ExpenseCategory;
  /** Em qual conta entra: 'ars' (a pagar em Pesos) ou 'brl' (a pagar em Reais) */
  accountType: TripAccountType;
  /** Quem pagou o gasto (para acerto entre 2 pessoas / casal / amigo) */
  paidBy?: ExpensePayer;
  /** Moeda em que o gasto foi digitado */
  originalCurrency: ExpenseCurrency;
  /** Valor digitado na moeda original */
  originalAmount: number;
  /**
   * Valor em US$ travado no momento da compra (base para atualização em tempo real).
   * Se null ou 0, o gasto é fixo na moeda da conta (ex: Pix já debitado ou gasto em moeda local).
   */
  usdLocked: number | null;
  /** Snapshot no momento da compra (para mostrar se o câmbio subiu ou caiu desde então) */
  brl: number;
  ars: number;
  usd: number | null;
  methodKind: 'pix' | 'card';
  methodLabel: string;
  /** ARS por R$ 1 efetivamente usado no momento da compra */
  rate: number;
  /** Quanto custaria no cartão (ARS) no mesmo momento — para calcular economia */
  cardArsEquivalent: number | null;
}

export interface TripSpendingAlerts {
  /** Limite na Conta em Pesos em ARS (atualiza ao vivo conforme a cotação do banco sobe/desce) */
  arsLimitArs: number | null;
  /** Limite na Conta em Pesos em US$ (fatura em dólar) */
  arsLimitUsd: number | null;
  /** Limite na Conta em Reais em BRL (atualiza ao vivo conforme o dólar + IOF sobe/desce) */
  brlLimitBrl: number | null;
  /** Limite na Conta em Reais em US$ (equivalente em dólar) */
  brlLimitUsd: number | null;
}

export const DEFAULT_SPENDING_ALERTS: TripSpendingAlerts = {
  arsLimitArs: null,
  arsLimitUsd: null,
  brlLimitBrl: null,
  brlLimitUsd: null,
};

export interface TriggeredSpendingAlert {
  id: 'ars-ars' | 'ars-usd' | 'brl-brl' | 'brl-usd';
  accountType: TripAccountType;
  currency: 'ARS' | 'BRL' | 'USD';
  currentValue: number;
  limitValue: number;
  /** Se o estouro aconteceu mesmo sem novos gastos (por causa da alta do dólar desde a compra) */
  causedByFxRise: boolean;
}

export interface TripBook {
  id: string;
  name: string;
  createdAt: string;
  /** Banco argentino usado para liquidar a conta em Pesos (ex: 'uala', 'banco-galicia') */
  arsBankSlug: string;
  /** Perfil usado para liquidar a conta em Reais (ex: 'nomad', 'wise', 'br-card') */
  brlProfileId: BrlProfileId;
  budgetArs: number | null;
  budgetBrl: number | null;
  /** Alertas automáticos de limite de gasto (em moeda da conta ou em dólar) */
  spendingAlerts?: TripSpendingAlerts;
  /** Quantidade opcional de dias da viagem para calcular meta diária */
  days: number | null;
  /** Nomes das 2 pessoas para rachar gastos (ex: ['Eu', 'David']) */
  participants: [string, string];
  expenses: TripExpense[];
}

export interface TripsStore {
  activeTripId: string;
  trips: TripBook[];
}

const TRIPS_STORE_KEY = 'pesopix_trips_v2';
const LEGACY_TRIP_KEY = 'pesopix_trip_v1';

export function newTripId(): string {
  return `trip-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function newExpenseId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function createDefaultTripBook(
  name = 'Minha Viagem',
  arsBankSlug = 'uala',
  brlProfileId: BrlProfileId = 'nomad'
): TripBook {
  return {
    id: newTripId(),
    name,
    createdAt: new Date().toISOString(),
    arsBankSlug,
    brlProfileId,
    budgetArs: null,
    budgetBrl: null,
    spendingAlerts: { ...DEFAULT_SPENDING_ALERTS },
    days: null,
    participants: ['Eu', 'Parceiro(a)'],
    expenses: [],
  };
}

interface LegacyExpense {
  id: string;
  createdAt: string;
  description: string;
  category: ExpenseCategory;
  brl: number;
  ars: number;
  usd: number | null;
  methodKind: 'pix' | 'card';
  methodLabel: string;
  rate: number;
  cardArsEquivalent: number | null;
}

function normalizeExpense(raw: Partial<TripExpense> & LegacyExpense): TripExpense {
  const accountType: TripAccountType = raw.accountType === 'brl' ? 'brl' : 'ars';
  const originalCurrency: ExpenseCurrency =
    raw.originalCurrency || (accountType === 'brl' ? 'ARS' : 'BRL');
  const originalAmount =
    typeof raw.originalAmount === 'number' && raw.originalAmount > 0
      ? raw.originalAmount
      : originalCurrency === 'ARS'
        ? raw.ars
        : originalCurrency === 'USD'
          ? raw.usd || 0
          : raw.brl;

  // Para compras no cartão migradas da v1, preserva o usd como usdLocked para atualizar em tempo real
  const usdLocked =
    raw.usdLocked !== undefined
      ? raw.usdLocked
      : raw.methodKind === 'card' && raw.usd && raw.usd > 0
        ? raw.usd
        : null;

  return {
    id: raw.id || newExpenseId(),
    createdAt: raw.createdAt || new Date().toISOString(),
    description: raw.description || '',
    category: raw.category || 'outros',
    accountType,
    paidBy: raw.paidBy === 'partner' ? 'partner' : 'me',
    originalCurrency,
    originalAmount,
    usdLocked,
    brl: raw.brl || 0,
    ars: raw.ars || 0,
    usd: raw.usd ?? null,
    methodKind: raw.methodKind || 'card',
    methodLabel: raw.methodLabel || 'Cartão',
    rate: raw.rate || 0,
    cardArsEquivalent: raw.cardArsEquivalent ?? null,
  };
}

export function loadTripsStore(): TripsStore {
  try {
    const rawV2 = localStorage.getItem(TRIPS_STORE_KEY);
    if (rawV2) {
      const parsed = JSON.parse(rawV2) as Partial<TripsStore>;
      if (Array.isArray(parsed.trips) && parsed.trips.length > 0) {
        const trips = parsed.trips.map((t) => ({
          ...createDefaultTripBook(t.name || 'Minha Viagem', t.arsBankSlug || 'uala', t.brlProfileId || 'nomad'),
          ...t,
          expenses: Array.isArray(t.expenses)
            ? t.expenses.map((e) => normalizeExpense(e as Partial<TripExpense> & LegacyExpense))
            : [],
        }));
        const activeTripId = trips.some((t) => t.id === parsed.activeTripId)
          ? (parsed.activeTripId as string)
          : trips[0].id;
        return { activeTripId, trips };
      }
    }

    // Migração transparente da v1 (pesopix_trip_v1)
    const rawLegacy = localStorage.getItem(LEGACY_TRIP_KEY);
    if (rawLegacy) {
      const legacy = JSON.parse(rawLegacy) as {
        expenses?: LegacyExpense[];
        budgetBrl?: number | null;
      };
      const migrated = createDefaultTripBook('Minha Viagem');
      migrated.budgetBrl =
        typeof legacy.budgetBrl === 'number' && legacy.budgetBrl > 0 ? legacy.budgetBrl : null;
      migrated.expenses = Array.isArray(legacy.expenses)
        ? legacy.expenses.map((e) => normalizeExpense(e))
        : [];
      const store: TripsStore = { activeTripId: migrated.id, trips: [migrated] };
      saveTripsStore(store);
      return store;
    }
  } catch {
    // ignore
  }

  const initial = createDefaultTripBook('Minha Viagem');
  return { activeTripId: initial.id, trips: [initial] };
}

export function saveTripsStore(store: TripsStore): void {
  try {
    localStorage.setItem(TRIPS_STORE_KEY, JSON.stringify(store));
  } catch {
    // ignore quota errors
  }
}

export function getExpenseLiveArs(expense: TripExpense, liveBankAsk: number): number {
  if (expense.usdLocked && expense.usdLocked > 0 && liveBankAsk > 0) {
    return expense.usdLocked * liveBankAsk;
  }
  return expense.ars;
}

export function getExpenseLiveBrl(
  expense: TripExpense,
  liveUsdBrlEffective: number
): number {
  if (expense.usdLocked && expense.usdLocked > 0 && liveUsdBrlEffective > 0) {
    return expense.usdLocked * liveUsdBrlEffective;
  }
  return expense.brl;
}

/**
 * Avalia em tempo real se algum limite de gasto (em ARS, BRL ou USD) foi cruzado.
 * Como os totais em ARS e BRL usam a cotação ao vivo, o alerta dispara automaticamente
 * se o dólar subir e empurrar a conta acima do teto, mesmo sem registrar novas compras.
 */
export function evaluateTripSpendingAlerts(
  trip: TripBook,
  liveBankAsk: number,
  liveUsdBrlEffective: number
): TriggeredSpendingAlert[] {
  const alerts = trip.spendingAlerts;
  if (!alerts) return [];

  let liveArs = 0;
  let purchaseArs = 0;
  let arsUsd = 0;
  let liveBrl = 0;
  let purchaseBrl = 0;
  let brlUsd = 0;

  for (const e of trip.expenses) {
    if (e.accountType === 'ars') {
      liveArs += getExpenseLiveArs(e, liveBankAsk);
      purchaseArs += e.ars;
      if (e.usdLocked && e.usdLocked > 0) arsUsd += e.usdLocked;
    } else {
      liveBrl += getExpenseLiveBrl(e, liveUsdBrlEffective);
      purchaseBrl += e.brl;
      if (e.usdLocked && e.usdLocked > 0) brlUsd += e.usdLocked;
    }
  }

  const triggered: TriggeredSpendingAlert[] = [];

  if (alerts.arsLimitArs && alerts.arsLimitArs > 0 && liveArs >= alerts.arsLimitArs) {
    triggered.push({
      id: 'ars-ars',
      accountType: 'ars',
      currency: 'ARS',
      currentValue: liveArs,
      limitValue: alerts.arsLimitArs,
      causedByFxRise: purchaseArs < alerts.arsLimitArs && liveArs >= alerts.arsLimitArs,
    });
  }

  if (alerts.arsLimitUsd && alerts.arsLimitUsd > 0 && arsUsd >= alerts.arsLimitUsd) {
    triggered.push({
      id: 'ars-usd',
      accountType: 'ars',
      currency: 'USD',
      currentValue: arsUsd,
      limitValue: alerts.arsLimitUsd,
      causedByFxRise: false,
    });
  }

  if (alerts.brlLimitBrl && alerts.brlLimitBrl > 0 && liveBrl >= alerts.brlLimitBrl) {
    triggered.push({
      id: 'brl-brl',
      accountType: 'brl',
      currency: 'BRL',
      currentValue: liveBrl,
      limitValue: alerts.brlLimitBrl,
      causedByFxRise: purchaseBrl < alerts.brlLimitBrl && liveBrl >= alerts.brlLimitBrl,
    });
  }

  if (alerts.brlLimitUsd && alerts.brlLimitUsd > 0 && brlUsd >= alerts.brlLimitUsd) {
    triggered.push({
      id: 'brl-usd',
      accountType: 'brl',
      currency: 'USD',
      currentValue: brlUsd,
      limitValue: alerts.brlLimitUsd,
      causedByFxRise: false,
    });
  }

  return triggered;
}

export function exportTripsBackupJson(store: TripsStore): string {
  return JSON.stringify(
    {
      app: 'PesoPix',
      version: 2,
      exportedAt: new Date().toISOString(),
      store,
    },
    null,
    2
  );
}

export function parseTripsBackupJson(rawText: string): TripsStore | null {
  try {
    const parsed = JSON.parse(rawText) as {
      store?: Partial<TripsStore>;
      trips?: TripBook[];
      activeTripId?: string;
    };
    const candidate = parsed.store || parsed;
    if (!Array.isArray(candidate.trips) || candidate.trips.length === 0) return null;
    const trips: TripBook[] = candidate.trips.map((t) => ({
      ...createDefaultTripBook(
        t.name || 'Viagem Restaurada',
        t.arsBankSlug || 'uala',
        t.brlProfileId || 'nomad'
      ),
      ...t,
      participants:
        Array.isArray(t.participants) && t.participants.length === 2
          ? [String(t.participants[0] || 'Eu'), String(t.participants[1] || 'Parceiro(a)')]
          : ['Eu', 'Parceiro(a)'],
      days: typeof t.days === 'number' && t.days > 0 ? Math.floor(t.days) : null,
      expenses: Array.isArray(t.expenses)
        ? t.expenses.map((e) => normalizeExpense(e as Partial<TripExpense> & LegacyExpense))
        : [],
    }));
    const activeTripId = trips.some((t) => t.id === candidate.activeTripId)
      ? (candidate.activeTripId as string)
      : trips[0].id;
    return { activeTripId, trips };
  } catch {
    return null;
  }
}

export function buildTripWhatsAppSummary(params: {
  trip: TripBook;
  accountTab: TripAccountType;
  liveBankName: string;
  liveBankAsk: number;
  brlProfileName: string;
  liveUsdBrlEffective: number;
  totalLive: number;
  totalUsdLocked: number;
  count: number;
  settlementText?: string | null;
}): string {
  const {
    trip,
    accountTab,
    liveBankName,
    liveBankAsk,
    brlProfileName,
    liveUsdBrlEffective,
    totalLive,
    totalUsdLocked,
    count,
    settlementText,
  } = params;

  const fmtArs = (n: number) =>
    new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
  const fmtBrl = (n: number) =>
    new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);

  const lines: string[] = [
    `✈️ *${trip.name}* — Resumo PesoPix`,
    accountTab === 'ars'
      ? `🇦🇷 *Conta em Pesos:* $ ${fmtArs(totalLive)} ARS (${count} ${count === 1 ? 'gasto' : 'gastos'})`
      : `🇧🇷 *Conta em Reais:* R$ ${fmtBrl(totalLive)} (${count} ${count === 1 ? 'gasto' : 'gastos'})`,
  ];

  if (totalUsdLocked > 0) {
    lines.push(`💵 Fatura em dólar: US$ ${totalUsdLocked.toFixed(2)}`);
  }

  lines.push(
    accountTab === 'ars'
      ? `🏦 Cotação ${liveBankName}: US$ 1 = $ ${fmtArs(liveBankAsk)}`
      : `💳 Perfil ${brlProfileName}: US$ 1 = R$ ${fmtBrl(liveUsdBrlEffective)}`
  );

  if (settlementText) {
    lines.push(`🤝 Acerto: ${settlementText}`);
  }

  return lines.join('\n');
}

export function expensesToCsv(
  expenses: TripExpense[],
  liveBankAsk: number,
  liveUsdBrlEffective: number
): string {
  const header = [
    'Data',
    'Conta',
    'Descrição',
    'Categoria',
    'Moeda Original',
    'Valor Original',
    'US$ Fatura',
    'Valor Atual (ARS)',
    'Valor Atual (BRL)',
    'Método',
  ];
  const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const rows = expenses.map((e) => {
    const liveArs = e.accountType === 'ars' ? getExpenseLiveArs(e, liveBankAsk) : e.ars;
    const liveBrl = e.accountType === 'brl' ? getExpenseLiveBrl(e, liveUsdBrlEffective) : e.brl;
    return [
      new Date(e.createdAt).toLocaleString('pt-BR'),
      e.accountType === 'ars' ? 'Conta em Pesos' : 'Conta em Reais',
      escape(e.description || ''),
      e.category,
      e.originalCurrency,
      e.originalAmount.toFixed(2).replace('.', ','),
      e.usdLocked ? e.usdLocked.toFixed(2).replace('.', ',') : '',
      liveArs.toFixed(2).replace('.', ','),
      liveBrl.toFixed(2).replace('.', ','),
      escape(e.methodLabel),
    ];
  });
  return [header.join(';'), ...rows.map((r) => r.join(';'))].join('\n');
}
