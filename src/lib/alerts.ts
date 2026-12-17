const ALERTS_KEY = 'pesopix_rate_alerts_v1';

export interface RateAlertsConfig {
  /** Dispara alerta quando o melhor Pix (ou selecionado) ficar <= este valor em ARS por R$ 1 */
  targetPixArs: number | null;
  /** Dispara alerta quando o USD/BRL comercial ficar <= este valor em R$ */
  targetUsdBrl: number | null;
}

export function loadRateAlerts(): RateAlertsConfig {
  try {
    const raw = localStorage.getItem(ALERTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<RateAlertsConfig>;
      return {
        targetPixArs:
          typeof parsed.targetPixArs === 'number' && parsed.targetPixArs > 0
            ? parsed.targetPixArs
            : null,
        targetUsdBrl:
          typeof parsed.targetUsdBrl === 'number' && parsed.targetUsdBrl > 0
            ? parsed.targetUsdBrl
            : null,
      };
    }
  } catch {
    // ignore
  }
  return { targetPixArs: null, targetUsdBrl: null };
}

export function saveRateAlerts(config: RateAlertsConfig): void {
  try {
    localStorage.setItem(ALERTS_KEY, JSON.stringify(config));
  } catch {
    // ignore
  }
}
