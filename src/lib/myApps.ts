const MY_APPS_KEY = 'pesopix_my_apps_v1';

export interface MyAppsState {
  enabled: boolean;
  /** Slugs de carteiras Pix e bancos que o usuário possui instalados */
  slugs: string[];
}

export const DEFAULT_MY_APPS: MyAppsState = {
  enabled: false,
  slugs: ['banco-galicia', 'uala', 'banco-credicoop', 'arq'],
};

export function loadMyApps(): MyAppsState {
  try {
    const raw = localStorage.getItem(MY_APPS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<MyAppsState>;
      return {
        enabled: Boolean(parsed.enabled),
        slugs: Array.isArray(parsed.slugs) ? parsed.slugs : DEFAULT_MY_APPS.slugs,
      };
    }
  } catch {
    // ignore
  }
  return DEFAULT_MY_APPS;
}

export function saveMyApps(state: MyAppsState): void {
  try {
    localStorage.setItem(MY_APPS_KEY, JSON.stringify(state));
  } catch {
    // ignore quota errors
  }
}
