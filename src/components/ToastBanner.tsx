import React from 'react';
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Plane,
  RefreshCw,
  Sparkles,
  WifiOff,
  X,
} from 'lucide-react';

export type ToastTone = 'refresh' | 'success' | 'offline' | 'alert' | 'danger' | 'trip' | 'info';

export interface ToastPayload {
  message: string;
  tone?: ToastTone;
}

interface ToastBannerProps {
  toast: ToastPayload | null;
  onDismiss: () => void;
}

const TONE_CONFIG: Record<
  ToastTone,
  {
    Icon: React.ComponentType<{ className?: string }>;
    badgeClass: string;
    ringClass: string;
  }
> = {
  refresh: {
    Icon: RefreshCw,
    badgeClass: 'bg-emerald-500/15 text-emerald-500',
    ringClass: 'border-emerald-500/25',
  },
  success: {
    Icon: CheckCircle2,
    badgeClass: 'bg-emerald-500/15 text-emerald-500',
    ringClass: 'border-emerald-500/25',
  },
  offline: {
    Icon: WifiOff,
    badgeClass: 'bg-amber-500/15 text-amber-500',
    ringClass: 'border-amber-500/30',
  },
  alert: {
    Icon: BellRing,
    badgeClass: 'bg-[#5664F5]/15 text-[var(--brand-primary)]',
    ringClass: 'border-[#5664F5]/25',
  },
  danger: {
    Icon: AlertTriangle,
    badgeClass: 'bg-rose-500/15 text-rose-500',
    ringClass: 'border-rose-500/35',
  },
  trip: {
    Icon: Plane,
    badgeClass: 'bg-[#5664F5]/15 text-[var(--brand-primary)]',
    ringClass: 'border-[#5664F5]/25',
  },
  info: {
    Icon: Sparkles,
    badgeClass: 'bg-[#5664F5]/15 text-[var(--brand-primary)]',
    ringClass: 'border-[var(--border-subtle)]',
  },
};

export const ToastBanner: React.FC<ToastBannerProps> = ({ toast, onDismiss }) => {
  if (!toast) return null;
  const tone = toast.tone || 'info';
  const { Icon, badgeClass, ringClass } = TONE_CONFIG[tone];

  return (
    <div
      role="status"
      aria-live="polite"
      style={{ backgroundColor: 'var(--bg-card)' }}
      className={`fixed bottom-[84px] left-1/2 z-50 flex w-[92%] max-w-md -translate-x-1/2 items-center gap-2.5 rounded-2xl border px-3.5 py-2.5 shadow-[0_14px_34px_-10px_rgba(15,23,42,0.28)] backdrop-blur-2xl animate-[toastSlideUp_0.22s_cubic-bezier(0.16,1,0.3,1)] ${ringClass}`}
    >
      <span
        aria-hidden="true"
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${badgeClass}`}
      >
        <Icon className="h-4 w-4" />
      </span>
      <p className="min-w-0 flex-1 text-xs font-bold leading-snug text-[var(--text-primary)]">
        {toast.message}
      </p>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Fechar notificação"
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] transition hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] active:scale-95"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
};
