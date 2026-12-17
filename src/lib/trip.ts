export type ExpenseCategory =
  | 'comida'
  | 'transporte'
  | 'compras'
  | 'hospedagem'
  | 'passeio'
  | 'outros';

export const EXPENSE_CATEGORIES: Array<{ id: ExpenseCategory; label: string; emoji: string }> = [
  { id: 'comida', label: 'Comida', emoji: '🍽️' },
  { id: 'transporte', label: 'Transporte', emoji: '🚕' },
  { id: 'compras', label: 'Compras', emoji: '🛍️' },
  { id: 'hospedagem', label: 'Hospedagem', emoji: '🏨' },
  { id: 'passeio', label: 'Passeio', emoji: '🎟️' },
  { id: 'outros', label: 'Outros', emoji: '🧾' },
];

export interface TripExpense {
  id: string;
  createdAt: string;
  description: string;
  category: ExpenseCategory;
  brl: number;
  ars: number;
  usd: number | null;
  methodKind: 'pix' | 'card';
  methodLabel: string;
  /** ARS por R$ 1 efetivamente usado */
  rate: number;
  /** Quanto custaria no cartão (ARS) no mesmo momento — para calcular economia */
  cardArsEquivalent: number | null;
}

export interface TripState {
  expenses: TripExpense[];
  /** Orçamento opcional da viagem em R$ */
  budgetBrl: number | null;
}

const TRIP_KEY = 'pesopix_trip_v1';

export function loadTrip(): TripState {
  try {
    const raw = localStorage.getItem(TRIP_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<TripState>;
      return {
        expenses: Array.isArray(parsed.expenses) ? parsed.expenses : [],
        budgetBrl:
          typeof parsed.budgetBrl === 'number' && parsed.budgetBrl > 0 ? parsed.budgetBrl : null,
      };
    }
  } catch {
    // ignore
  }
  return { expenses: [], budgetBrl: null };
}

export function saveTrip(state: TripState): void {
  try {
    localStorage.setItem(TRIP_KEY, JSON.stringify(state));
  } catch {
    // ignore quota errors
  }
}

export function newExpenseId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function expensesToCsv(expenses: TripExpense[]): string {
  const header = [
    'Data',
    'Descrição',
    'Categoria',
    'Método',
    'Valor R$',
    'Valor ARS',
    'Cotação ARS/R$',
    'Economia vs Cartão (ARS)',
  ];
  const escape = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const rows = expenses.map((e) => [
    new Date(e.createdAt).toLocaleString('pt-BR'),
    escape(e.description || ''),
    e.category,
    escape(e.methodLabel),
    e.brl.toFixed(2).replace('.', ','),
    e.ars.toFixed(2).replace('.', ','),
    e.rate.toFixed(3).replace('.', ','),
    e.cardArsEquivalent !== null
      ? (e.cardArsEquivalent - e.ars).toFixed(2).replace('.', ',')
      : '',
  ]);
  return [header.join(';'), ...rows.map((r) => r.join(';'))].join('\n');
}
