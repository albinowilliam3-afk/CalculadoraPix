import React from 'react';
import { Calculator, Home, LineChart, SlidersHorizontal, Wallet } from 'lucide-react';

export type AppTab = 'quotes' | 'quick' | 'full' | 'history' | 'trip';

export const APP_TABS: Array<{
  id: AppTab;
  label: string;
  hash: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'quotes', label: 'Cotações', hash: 'cotacoes', Icon: Home },
  { id: 'quick', label: 'Calculadora', hash: 'calculadora', Icon: Calculator },
  { id: 'full', label: 'Completa', hash: 'completa', Icon: SlidersHorizontal },
  { id: 'history', label: 'Histórico', hash: 'historico', Icon: LineChart },
  { id: 'trip', label: 'Gastos', hash: 'gastos', Icon: Wallet },
];

interface BottomNavProps {
  active: AppTab;
  tripCount: number;
  hasSpendingAlert?: boolean;
  onChange: (tab: AppTab) => void;
}

export const BottomNav: React.FC<BottomNavProps> = ({
  active,
  tripCount,
  hasSpendingAlert = false,
  onChange,
}) => (
  <nav
    aria-label="Navegação principal"
    style={{ backgroundColor: 'var(--bg-header)' }}
    className="fixed inset-x-0 bottom-0 z-40 rounded-t-[26px] border-t border-[var(--border-subtle)] shadow-[0_-8px_28px_-12px_rgba(15,23,42,0.12)] backdrop-blur-2xl pb-[env(safe-area-inset-bottom)]"
  >
    <ul className="mx-auto grid max-w-lg grid-cols-5 gap-1 px-2 py-2">
      {APP_TABS.map(({ id, label, Icon }) => {
        const isActive = id === active;
        return (
          <li key={id}>
            <button
              type="button"
              onClick={() => onChange(id)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative flex w-full min-h-[54px] flex-col items-center justify-center gap-0.5 rounded-2xl px-1 text-[10.5px] font-bold transition active:scale-95 ${
                isActive
                  ? 'bg-[#5664F5]/14 text-[var(--brand-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <span className="relative">
                <Icon className={`h-5 w-5 ${isActive ? 'stroke-[2.4]' : ''}`} />
                {id === 'trip' && (hasSpendingAlert || tripCount > 0) && (
                  <span
                    className={`absolute -right-2.5 -top-1.5 min-w-[16px] rounded-full px-1 text-center text-[9px] font-black leading-4 text-white ${
                      hasSpendingAlert ? 'bg-rose-500 animate-pulse' : 'bg-emerald-500'
                    }`}
                  >
                    {hasSpendingAlert ? '!' : tripCount > 99 ? '99+' : tripCount}
                  </span>
                )}
              </span>
              <span className="truncate">{label}</span>
            </button>
          </li>
        );
      })}
    </ul>
  </nav>
);
