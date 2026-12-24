import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { ArrowLeftRight, DollarSign, Plus, Radio, Sparkles } from 'lucide-react';
import { APP_TABS, BottomNav, type AppTab } from './components/BottomNav';
import { ArgentinaDollarsBar } from './components/ArgentinaDollarsBar';
import { DavidWarningModal } from './components/DavidWarningModal';
import { HistoryView } from './components/HistoryView';
import { InstallAppDialog } from './components/InstallAppDialog';
import { LiveHeader } from './components/LiveHeader';
import { QuickCalculator } from './components/QuickCalculator';
import { QuoteSimulator } from './components/QuoteSimulator';
import { RankingTabs } from './components/RankingTabs';
import { SettingsDialog } from './components/SettingsDialog';
import { SmartConverterHero } from './components/SmartConverterHero';
import { ToastBanner, type ToastPayload, type ToastTone } from './components/ToastBanner';
import { TripView } from './components/TripView';
import { WhereToBuyUsdSection } from './components/WhereToBuyUsdSection';
import {
  CALIBRATED_FALLBACK_BUNDLE,
  fetchLiveMarketBundle,
  filterRealPixProviders,
  loadCachedMarketBundle,
} from './lib/apiService';
import {
  calculateDualCardQuotes,
  DEFAULT_CONFIG,
  EMPIRICAL_EUR_TO_USD_CARD_RATE,
  getDavidSpendingFeedback,
  roundUp2Decimals,
  simulateRealPurchase,
  simulateReverseFromArs,
} from './lib/calculator';
import {
  formatArs,
  formatBrl,
  formatLiveGroupedInput,
  formatUsd,
  parseFlexibleDecimal,
} from './lib/formatters';
import {
  applyThemeMeta,
  computeNextToggledPreference,
  getStoredThemePreference,
  getSystemTheme,
  persistThemePreference,
  resolveTheme,
  type ResolvedTheme,
  type ThemePreference,
} from './lib/theme';
import { loadRateAlerts, saveRateAlerts, type RateAlertsConfig } from './lib/alerts';
import {
  fetchArgentinaDollars,
  loadCachedDolarApi,
  type ArgentinaDollarQuote,
} from './lib/dolarApi';
import { loadMyApps, saveMyApps, type MyAppsState } from './lib/myApps';
import {
  computeBrlEffectiveUsdRate,
  createDefaultTripBook,
  evaluateTripSpendingAlerts,
  loadTripsStore,
  newExpenseId,
  saveTripsStore,
  type BrlProfileId,
  type TripAccountType,
  type TripExpense,
  type TripSpendingAlerts,
  type TripsStore,
} from './lib/trip';
import type {
  CalculatorConfig,
  InputCurrencyMode,
  LiveMarketBundle,
  PaymentMode,
  PersistedUserState,
} from './types/finance';

const USER_STATE_KEY = 'pesopix_user_state_v3';
const ACTIVE_TAB_KEY = 'pesopix_active_tab_v1';
const QUICK_METHOD_KEY = 'pesopix_quick_method_v1';
const LIVE_POLL_INTERVAL_MS = 30_000;
const HIGH_SPEND_MODAL_THRESHOLD_BRL = 400;

function resolveInitialTab(): AppTab {
  if (typeof window !== 'undefined') {
    const hash = window.location.hash.replace(/^#/, '').toLowerCase();
    if (hash === 'ranking' || hash === 'cotacoes') return 'quotes';
    if (hash === 'calculadora') return 'quick';
    if (hash === 'simulador' || hash === 'completa') return 'full';
    if (hash === 'historico') return 'history';
    if (hash === 'gastos') return 'trip';
    try {
      const saved = localStorage.getItem(ACTIVE_TAB_KEY) as AppTab | null;
      if (saved && APP_TABS.some((t) => t.id === saved)) return saved;
    } catch {
      // ignore
    }
  }
  return 'quick';
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function resolveDefaultBankSlug(bundle: LiveMarketBundle): string {
  if (bundle.usdProviders.some((b) => b.slug === 'uala')) {
    return 'uala';
  }
  return bundle.oficialBanks[0]?.slug || 'uala';
}

function loadInitialUserState(initialBundle: LiveMarketBundle): PersistedUserState {
  const defaultBank = resolveDefaultBankSlug(initialBundle);
  const galiciaRate =
    initialBundle.pixProviders.find((p) => p.slug === 'banco-galicia')
      ?.effectiveArsPerBrl ?? 306.34;

  try {
    const raw = localStorage.getItem(USER_STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedUserState>;
      const config: CalculatorConfig = {
        ...DEFAULT_CONFIG,
        ...(parsed.config || {}),
      };

      if (config.customSpotUsdBrl === 4.9652) {
        config.customSpotUsdBrl = null;
      }

      const isLegacyDefaultPix =
        !parsed.selectedPixSlug ||
        parsed.selectedPixSlug === 'arq' ||
        parsed.selectedPixSlug === 'banco-credicoop' ||
        parsed.selectedPixSlug === 'real-cocos';

      const resolvedPixSlug = isLegacyDefaultPix
        ? config.defaultPixSlug || 'banco-galicia'
        : parsed.selectedPixSlug;

      const isLegacyBenchmark = parsed.purchaseBrlInput === '10,64';
      const purchaseBrl = isLegacyBenchmark
        ? '100'
        : parsed.purchaseBrlInput || '100';
      const isArqManual = isLegacyBenchmark
        ? false
        : Boolean(parsed.isArqManual);
      const bankSlug =
        parsed.selectedBankSlug === 'manual' && isLegacyBenchmark
          ? config.defaultBankSlug || defaultBank
          : parsed.selectedBankSlug || config.defaultBankSlug || defaultBank;

      const rawCurrency = parsed.inputCurrency as string | undefined;
      const paymentMode = parsed.paymentMode || 'card';
      const validCurrencies: InputCurrencyMode[] = ['BRL', 'USD', 'EUR'];
      let inputCurrency: InputCurrencyMode =
        rawCurrency && validCurrencies.includes(rawCurrency as InputCurrencyMode)
          ? (rawCurrency as InputCurrencyMode)
          : 'BRL';
      if (paymentMode === 'pix' && inputCurrency !== 'BRL') {
        inputCurrency = 'BRL';
      }

      const converterDirection: 'BRL_TO_ARS' | 'ARS_TO_BRL' =
        rawCurrency === 'ARS' || parsed.converterDirection === 'ARS_TO_BRL'
          ? 'ARS_TO_BRL'
          : 'BRL_TO_ARS';

      return {
        arqRateInput:
          resolvedPixSlug === 'banco-galicia'
            ? formatArs(galiciaRate)
            : parsed.arqRateInput || formatArs(initialBundle.arqLiveRate ?? 308),
        isArqManual,
        selectedBankSlug: bankSlug,
        selectedPixSlug: resolvedPixSlug,
        paymentMode,
        inputCurrency,
        manualOficialInput: parsed.manualOficialInput || '1650',
        purchaseBrlInput: formatLiveGroupedInput(purchaseBrl),
        usdAmountInput: formatLiveGroupedInput(parsed.usdAmountInput ?? '20'),
        eurAmountInput: formatLiveGroupedInput(parsed.eurAmountInput ?? '31,45'),
        arsBudgetInput: formatLiveGroupedInput(parsed.arsBudgetInput ?? '30.000'),
        converterDirection,
        config,
      };
    }
  } catch {
    // Ignore storage read error
  }

  return {
    arqRateInput: formatArs(galiciaRate),
    isArqManual: false,
    selectedBankSlug: DEFAULT_CONFIG.defaultBankSlug || defaultBank,
    selectedPixSlug: DEFAULT_CONFIG.defaultPixSlug || 'banco-galicia',
    paymentMode: 'card',
    inputCurrency: 'BRL',
    manualOficialInput: '1650',
    purchaseBrlInput: '100',
    usdAmountInput: '20',
    eurAmountInput: '31,45',
    arsBudgetInput: '30.000',
    converterDirection: 'BRL_TO_ARS',
    config: DEFAULT_CONFIG,
  };
}

export const App: React.FC = () => {
  const [market, setMarket] = useState<LiveMarketBundle>(
    () => loadCachedMarketBundle() ?? CALIBRATED_FALLBACK_BUNDLE
  );

  const [userState, setUserState] = useState<PersistedUserState>(() =>
    loadInitialUserState(loadCachedMarketBundle() ?? CALIBRATED_FALLBACK_BUNDLE)
  );

  const [themePref, setThemePref] = useState<ThemePreference>(() =>
    getStoredThemePreference()
  );
  const [systemTheme, setSystemTheme] = useState<ResolvedTheme>(() =>
    getSystemTheme()
  );

  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const isRefreshingRef = useRef<boolean>(false);
  const [activeTab, setActiveTab] = useState<AppTab>(resolveInitialTab);
  const [quotesSubView, setQuotesSubView] = useState<'ranking' | 'buy-usd'>('ranking');
  const [fullSubView, setFullSubView] = useState<'live' | 'simulator'>('live');
  const [quickMethod, setQuickMethod] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(QUICK_METHOD_KEY);
      if (saved && saved !== 'real-cocos' && !saved.startsWith('real-')) return saved;
    } catch {
      // ignore
    }
    return userState.config.defaultPixSlug || 'banco-galicia';
  });
  const [myApps, setMyApps] = useState<MyAppsState>(loadMyApps);
  const [tripsStore, setTripsStore] = useState<TripsStore>(loadTripsStore);
  const [dolarApiQuotes, setDolarApiQuotes] = useState<ArgentinaDollarQuote[]>(loadCachedDolarApi);
  const [rateAlerts, setRateAlerts] = useState<RateAlertsConfig>(loadRateAlerts);
  const activeTrip = useMemo(
    () =>
      tripsStore.trips.find((t) => t.id === tripsStore.activeTripId) ||
      tripsStore.trips[0],
    [tripsStore]
  );
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [isInstallOpen, setIsInstallOpen] = useState<boolean>(false);
  const [isDavidModalOpen, setIsDavidModalOpen] = useState<boolean>(false);
  const [davidModalVariant, setDavidModalVariant] = useState<number>(0);
  const [inlinePhraseSeed, setInlinePhraseSeed] = useState<number>(0);
  const lastAlertedAmountRef = useRef<number | null>(
    parseFlexibleDecimal(userState.purchaseBrlInput) >= HIGH_SPEND_MODAL_THRESHOLD_BRL
      ? parseFlexibleDecimal(userState.purchaseBrlInput)
      : null
  );
  const [toast, setToast] = useState<ToastPayload | null>(null);
  const [deferredInstallPrompt, setDeferredInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState<boolean>(false);
  const [, setTickClock] = useState<number>(0);

  const resolvedTheme = useMemo(
    () => resolveTheme(themePref, systemTheme),
    [systemTheme, themePref]
  );

  useEffect(() => {
    applyThemeMeta(themePref, systemTheme);
  }, [themePref, systemTheme]);

  useEffect(() => {
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const handleMediaChange = (e: MediaQueryListEvent) => {
      setSystemTheme(e.matches ? 'dark' : 'light');
    };
    const handleStorage = (e: StorageEvent) => {
      if (e.key === 'color-scheme') {
        setThemePref(getStoredThemePreference());
      }
    };

    mql.addEventListener('change', handleMediaChange);
    window.addEventListener('storage', handleStorage);
    return () => {
      mql.removeEventListener('change', handleMediaChange);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const showToast = useCallback((message: string, tone: ToastTone = 'info') => {
    setToast({ message, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(t);
  }, [toast]);

  const handleToggleHeaderTheme = () => {
    const nextPref = computeNextToggledPreference(themePref, systemTheme);
    persistThemePreference(nextPref);
    setThemePref(nextPref);
  };

  const handleExplicitThemeChange = (nextPref: ThemePreference) => {
    persistThemePreference(nextPref);
    setThemePref(nextPref);
  };

  useEffect(() => {
    try {
      localStorage.setItem(USER_STATE_KEY, JSON.stringify(userState));
    } catch {
      // Ignore quota errors
    }
  }, [userState]);

  useEffect(() => {
    const checkStandalone = () => {
      const standalone =
        window.matchMedia('(display-mode: standalone)').matches ||
        (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
      setIsStandalone(standalone);
    };
    checkStandalone();

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredInstallPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setDeferredInstallPrompt(null);
      setIsStandalone(true);
      showToast('Aplicativo instalado na tela inicial', 'success');
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    window.addEventListener('appinstalled', handleAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, [showToast]);

  // Atualiza o rótulo relativo ("agora", "há 1 min") no cabeçalho
  useEffect(() => {
    const id = window.setInterval(() => setTickClock((n) => n + 1), 15_000);
    return () => window.clearInterval(id);
  }, []);

  const refreshQuotes = useCallback(
    async (silent = false) => {
      if (isRefreshingRef.current) {
        return;
      }
      isRefreshingRef.current = true;
      setIsRefreshing(true);
      try {
        const [fresh, arDollars] = await Promise.all([
          fetchLiveMarketBundle(),
          fetchArgentinaDollars(),
        ]);
        setMarket(fresh);
        if (arDollars.length > 0) {
          setDolarApiQuotes(arDollars);
        }

        setUserState((prev) => {
          let nextArqInput = prev.arqRateInput;
          const activePixSlug = prev.selectedPixSlug || 'banco-galicia';
          const matchedPix = fresh.pixProviders.find((p) => p.slug === activePixSlug);

          if (!prev.isArqManual) {
            if (matchedPix?.effectiveArsPerBrl && matchedPix.effectiveArsPerBrl > 0) {
              nextArqInput = formatArs(matchedPix.effectiveArsPerBrl);
            } else if (fresh.arqLiveRate && fresh.arqLiveRate > 0) {
              nextArqInput = formatArs(fresh.arqLiveRate);
            }
          }

          let nextBankSlug = prev.selectedBankSlug;
          if (
            nextBankSlug !== 'manual' &&
            fresh.usdProviders.length > 0 &&
            !fresh.usdProviders.some((b) => b.slug === nextBankSlug)
          ) {
            nextBankSlug = resolveDefaultBankSlug(fresh);
          }

          return {
            ...prev,
            arqRateInput: nextArqInput,
            selectedBankSlug: nextBankSlug,
          };
        });

        if (!silent) {
          showToast('Cotações atualizadas em tempo real', 'refresh');
        }
      } catch {
        if (!silent) {
          showToast('Sem conexão — usando último cache salvo no celular', 'offline');
        }
      } finally {
        isRefreshingRef.current = false;
        setIsRefreshing(false);
      }
    },
    [showToast]
  );

  // Polling automático a cada 30s quando visível + ao abrir/recarregar/focar/voltar online
  useEffect(() => {
    void refreshQuotes(true);

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void refreshQuotes(true);
      }
    };

    const handleFocusOrOnline = () => {
      if (document.visibilityState === 'visible') {
        void refreshQuotes(true);
      }
    };

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshQuotes(true);
      }
    }, LIVE_POLL_INTERVAL_MS);

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocusOrOnline);
    window.addEventListener('online', handleFocusOrOnline);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocusOrOnline);
      window.removeEventListener('online', handleFocusOrOnline);
      window.clearInterval(interval);
    };
  }, [refreshQuotes]);

  const paymentMode: PaymentMode = userState.paymentMode || 'card';
  const inputCurrency: InputCurrencyMode = userState.inputCurrency || 'BRL';
  const converterDirection: 'BRL_TO_ARS' | 'ARS_TO_BRL' =
    userState.converterDirection === 'ARS_TO_BRL' ? 'ARS_TO_BRL' : 'BRL_TO_ARS';
  const isReverseMode = converterDirection === 'ARS_TO_BRL';
  const selectedPixSlug = userState.selectedPixSlug || 'banco-galicia';

  const { activeOficialRate, activeBankName } = useMemo(() => {
    if (userState.selectedBankSlug === 'manual') {
      const manualVal = parseFlexibleDecimal(userState.manualOficialInput);
      return {
        activeOficialRate: manualVal > 0 ? manualVal : 1650,
        activeBankName: 'Manual',
      };
    }

    const found =
      market.usdProviders.find((b) => b.slug === userState.selectedBankSlug) ||
      market.usdProviders.find((b) => b.slug === 'uala') ||
      market.oficialBanks[0];

    if (found && found.ask && found.ask > 0) {
      return {
        activeOficialRate: found.ask,
        activeBankName: found.prettyName,
      };
    }

    return {
      activeOficialRate: 1650,
      activeBankName: 'Ualá',
    };
  }, [
    market.oficialBanks,
    market.usdProviders,
    userState.manualOficialInput,
    userState.selectedBankSlug,
  ]);

  const cotacaoArqNumeric = useMemo(
    () => parseFlexibleDecimal(userState.arqRateInput),
    [userState.arqRateInput]
  );

  const { activePixProvider, activePixRate, activePixName } = useMemo(() => {
    const realPix = filterRealPixProviders(market.pixProviders);
    const foundPix =
      realPix.find((p) => p.slug === selectedPixSlug) ||
      realPix.find((p) => p.slug === 'banco-galicia') ||
      realPix[0] ||
      null;

    if (userState.isArqManual) {
      return {
        activePixProvider: foundPix,
        activePixRate:
          cotacaoArqNumeric > 0
            ? cotacaoArqNumeric
            : (foundPix?.effectiveArsPerBrl ?? 306.34),
        activePixName: foundPix ? foundPix.prettyName : 'Pix',
      };
    }

    if (foundPix && foundPix.effectiveArsPerBrl && foundPix.effectiveArsPerBrl > 0) {
      return {
        activePixProvider: foundPix,
        activePixRate: foundPix.effectiveArsPerBrl,
        activePixName: foundPix.prettyName,
      };
    }

    const defaultGalicia = realPix.find((p) => p.slug === 'banco-galicia');
    return {
      activePixProvider: defaultGalicia || null,
      activePixRate: defaultGalicia?.effectiveArsPerBrl ?? 306.34,
      activePixName: defaultGalicia?.prettyName ?? 'Banco Galicia',
    };
  }, [
    cotacaoArqNumeric,
    market.pixProviders,
    selectedPixSlug,
    userState.isArqManual,
  ]);

  const valorBrlNumeric = useMemo(
    () => parseFlexibleDecimal(userState.purchaseBrlInput),
    [userState.purchaseBrlInput]
  );

  const valorUsdNumeric = useMemo(
    () => parseFlexibleDecimal(userState.usdAmountInput || '0'),
    [userState.usdAmountInput]
  );

  const valorEurNumeric = useMemo(
    () => parseFlexibleDecimal(userState.eurAmountInput || '0'),
    [userState.eurAmountInput]
  );

  const valorArsNumeric = useMemo(
    () => parseFlexibleDecimal(userState.arsBudgetInput || '0'),
    [userState.arsBudgetInput]
  );

  const liveEurToUsd =
    market.spotEurUsd?.bid && market.spotEurUsd.bid > 0.5
      ? market.spotEurUsd.bid
      : EMPIRICAL_EUR_TO_USD_CARD_RATE;

  const dualQuotes = useMemo(
    () =>
      calculateDualCardQuotes({
        cotacaoArq: activePixRate,
        dolarOficial: activeOficialRate,
        liveSpotUsdBrl: market.spotUsdBrl.bid,
        config: userState.config,
        arqReferenceRate: market.arqLiveRate,
      }),
    [
      activeOficialRate,
      activePixRate,
      market.arqLiveRate,
      market.spotUsdBrl.bid,
      userState.config,
    ]
  );

  const simulation = useMemo(
    () =>
      simulateRealPurchase({
        valorBrl: valorBrlNumeric,
        cotacaoArq: activePixRate,
        dolarOficialBanco: activeOficialRate,
        usdBrlBandeira: dualQuotes.usdBrlBandeira,
        metodoACotacaoEstimada: dualQuotes.metodoACotacaoEstimada,
      }),
    [
      activeOficialRate,
      activePixRate,
      dualQuotes.metodoACotacaoEstimada,
      dualQuotes.usdBrlBandeira,
      valorBrlNumeric,
    ]
  );

  const reverseSimulation = useMemo(
    () =>
      simulateReverseFromArs({
        valorArs: valorArsNumeric,
        dolarOficialBanco: activeOficialRate,
        usdBrlBandeira: dualQuotes.usdBrlBandeira,
        usdBrlComercialSpot: dualQuotes.usdBrlComercialSpot,
        cotacaoPix: activePixRate,
        eurToUsdRate: liveEurToUsd,
      }),
    [
      activeOficialRate,
      activePixRate,
      dualQuotes.usdBrlBandeira,
      dualQuotes.usdBrlComercialSpot,
      liveEurToUsd,
      valorArsNumeric,
    ]
  );

  const effectiveBrlForAlerts = useMemo(() => {
    if (isReverseMode) {
      return paymentMode === 'pix'
        ? reverseSimulation.pixBrl
        : reverseSimulation.cardBrl;
    }
    if (inputCurrency === 'USD') {
      return valorUsdNumeric * dualQuotes.usdBrlComercialSpot;
    }
    if (inputCurrency === 'EUR') {
      return valorEurNumeric * liveEurToUsd * dualQuotes.usdBrlComercialSpot;
    }
    return valorBrlNumeric;
  }, [
    dualQuotes.usdBrlComercialSpot,
    inputCurrency,
    isReverseMode,
    liveEurToUsd,
    paymentMode,
    reverseSimulation.cardBrl,
    reverseSimulation.pixBrl,
    valorBrlNumeric,
    valorEurNumeric,
    valorUsdNumeric,
  ]);

  const modalDolaresFatura = useMemo(() => {
    if (isReverseMode) {
      return roundUp2Decimals(reverseSimulation.cardUsd);
    }
    if (inputCurrency === 'USD') {
      return roundUp2Decimals(valorUsdNumeric);
    }
    if (inputCurrency === 'EUR') {
      return roundUp2Decimals(valorEurNumeric * liveEurToUsd);
    }
    return simulation.dolaresFatura;
  }, [
    inputCurrency,
    isReverseMode,
    liveEurToUsd,
    reverseSimulation.cardUsd,
    simulation.dolaresFatura,
    valorEurNumeric,
    valorUsdNumeric,
  ]);

  const modalTotalArs = useMemo(() => {
    if (isReverseMode) {
      return valorArsNumeric;
    }
    if (paymentMode === 'pix') {
      return effectiveBrlForAlerts * activePixRate;
    }
    if (inputCurrency === 'USD' || inputCurrency === 'EUR') {
      return modalDolaresFatura * activeOficialRate;
    }
    return simulation.custoTotalCartaoArs;
  }, [
    activeOficialRate,
    activePixRate,
    effectiveBrlForAlerts,
    inputCurrency,
    isReverseMode,
    modalDolaresFatura,
    paymentMode,
    simulation.custoTotalCartaoArs,
    valorArsNumeric,
  ]);

  const effectiveSavingsArs = useMemo(() => {
    if (inputCurrency === 'USD' || inputCurrency === 'EUR') {
      return effectiveBrlForAlerts * activePixRate - modalDolaresFatura * activeOficialRate;
    }
    return simulation.economiaTotalArs;
  }, [
    activeOficialRate,
    activePixRate,
    effectiveBrlForAlerts,
    inputCurrency,
    modalDolaresFatura,
    simulation.economiaTotalArs,
  ]);

  const davidFeedback = useMemo(
    () =>
      getDavidSpendingFeedback(
        effectiveBrlForAlerts,
        effectiveSavingsArs,
        userState.config.davidGuardEnabled,
        inlinePhraseSeed
      ),
    [
      effectiveBrlForAlerts,
      effectiveSavingsArs,
      inlinePhraseSeed,
      userState.config.davidGuardEnabled,
    ]
  );

  // Dispara automaticamente o pop-up moderno 3D quando o gasto passa de R$ 400
  useEffect(() => {
    if (!userState.config.davidGuardEnabled) {
      return;
    }

    if (effectiveBrlForAlerts < HIGH_SPEND_MODAL_THRESHOLD_BRL) {
      lastAlertedAmountRef.current = null;
      return;
    }

    const roundedKey = Math.round(effectiveBrlForAlerts * 100) / 100;
    if (lastAlertedAmountRef.current === roundedKey) {
      return;
    }

    const timer = window.setTimeout(() => {
      lastAlertedAmountRef.current = roundedKey;
      setDavidModalVariant((v) => v + 1);
      setIsDavidModalOpen(true);
    }, 480);

    return () => window.clearTimeout(timer);
  }, [
    effectiveBrlForAlerts,
    inputCurrency,
    userState.config.davidGuardEnabled,
  ]);

  const pixSourceLabel = useMemo(() => {
    if (
      market.pixSource === 'comparapix-direct' ||
      market.pixSource === 'comparapix-proxy' ||
      market.pixSource === 'comparapix-cors'
    ) {
      return 'ComparaPix + ComparaDólar';
    }
    if (market.pixSource === 'criptoya') {
      return 'CriptoYa + ComparaDólar';
    }
    return 'Cache Local';
  }, [market.pixSource]);

  const handleTriggerNativeInstall = async () => {
    if (!deferredInstallPrompt) return;
    await deferredInstallPrompt.prompt();
    const choice = await deferredInstallPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setDeferredInstallPrompt(null);
    }
  };

  const handleRestoreLiveDefaults = () => {
    const liveArq = market.arqLiveRate ?? 308;
    const defaultBank = resolveDefaultBankSlug(market);
    setUserState((prev) => ({
      ...prev,
      paymentMode: 'card',
      inputCurrency: 'BRL',
      converterDirection: 'BRL_TO_ARS',
      arqRateInput: formatArs(liveArq),
      isArqManual: false,
      selectedBankSlug: DEFAULT_CONFIG.defaultBankSlug || defaultBank,
      selectedPixSlug: DEFAULT_CONFIG.defaultPixSlug || 'banco-galicia',
      purchaseBrlInput: '100',
      usdAmountInput: '20',
      eurAmountInput: '31,45',
      arsBudgetInput: '30.000',
      config: {
        ...DEFAULT_CONFIG,
        davidGuardEnabled: prev.config.davidGuardEnabled,
      },
    }));
    showToast('Padrões de fábrica restaurados com sucesso', 'success');
  };

  const handleSecretTripleTap = () => {
    setUserState((prev) => {
      const nextEnabled = !prev.config.davidGuardEnabled;
      showToast(
        nextEnabled
          ? 'Modo "De olho no David" ativado — controle os gastos!'
          : 'Modo livre — alerta de gastos altos desativado',
        nextEnabled ? 'alert' : 'info'
      );
      return {
        ...prev,
        config: {
          ...prev.config,
          davidGuardEnabled: nextEnabled,
        },
      };
    });
  };

  const handlePurchaseBrlChange = (val: string, isInstantPreset = false) => {
    const formatted = formatLiveGroupedInput(val);
    setUserState((prev) => ({
      ...prev,
      purchaseBrlInput: formatted,
    }));

    const numeric = parseFlexibleDecimal(formatted);
    if (
      isInstantPreset &&
      userState.config.davidGuardEnabled &&
      numeric >= HIGH_SPEND_MODAL_THRESHOLD_BRL
    ) {
      lastAlertedAmountRef.current = Math.round(numeric * 100) / 100;
      setDavidModalVariant((v) => v + 1);
      setIsDavidModalOpen(true);
    }
  };

  const handleUsdAmountChange = (val: string, isInstantPreset = false) => {
    const formatted = formatLiveGroupedInput(val);
    setUserState((prev) => ({
      ...prev,
      usdAmountInput: formatted,
    }));

    const numericUsd = parseFlexibleDecimal(formatted);
    const equivBrl = numericUsd * dualQuotes.usdBrlComercialSpot;
    if (
      isInstantPreset &&
      userState.config.davidGuardEnabled &&
      equivBrl >= HIGH_SPEND_MODAL_THRESHOLD_BRL
    ) {
      lastAlertedAmountRef.current = Math.round(equivBrl * 100) / 100;
      setDavidModalVariant((v) => v + 1);
      setIsDavidModalOpen(true);
    }
  };

  const handleEurAmountChange = (val: string, isInstantPreset = false) => {
    const formatted = formatLiveGroupedInput(val);
    setUserState((prev) => ({
      ...prev,
      eurAmountInput: formatted,
    }));

    const numericEur = parseFlexibleDecimal(formatted);
    const equivBrl = numericEur * liveEurToUsd * dualQuotes.usdBrlComercialSpot;
    if (
      isInstantPreset &&
      userState.config.davidGuardEnabled &&
      equivBrl >= HIGH_SPEND_MODAL_THRESHOLD_BRL
    ) {
      lastAlertedAmountRef.current = Math.round(equivBrl * 100) / 100;
      setDavidModalVariant((v) => v + 1);
      setIsDavidModalOpen(true);
    }
  };

  const handleArsBudgetChange = (val: string, isInstantPreset = false) => {
    const formatted = formatLiveGroupedInput(val);
    setUserState((prev) => ({
      ...prev,
      arsBudgetInput: formatted,
    }));

    const numericArs = parseFlexibleDecimal(formatted);
    const rate =
      paymentMode === 'pix' ? activePixRate : dualQuotes.metodoBCotacaoContinua;
    const equivBrl = rate > 0 ? numericArs / rate : 0;
    if (
      isInstantPreset &&
      userState.config.davidGuardEnabled &&
      equivBrl >= HIGH_SPEND_MODAL_THRESHOLD_BRL
    ) {
      lastAlertedAmountRef.current = Math.round(equivBrl * 100) / 100;
      setDavidModalVariant((v) => v + 1);
      setIsDavidModalOpen(true);
    }
  };

  const switchTab = useCallback(
    (nextTab: AppTab) => {
      if (nextTab === activeTab) return;
      try {
        localStorage.setItem(ACTIVE_TAB_KEY, nextTab);
      } catch {
        // ignore
      }
      const tabMeta = APP_TABS.find((t) => t.id === nextTab);
      if (tabMeta && typeof window !== 'undefined') {
        window.history.replaceState(null, '', `#${tabMeta.hash}`);
      }
      const apply = () => {
        setActiveTab(nextTab);
        window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      };
      const docWithVT = document as Document & {
        startViewTransition?: (cb: () => void) => { finished: Promise<void> };
      };
      if (!docWithVT.startViewTransition) {
        apply();
        return;
      }
      docWithVT.startViewTransition(() => {
        flushSync(apply);
      });
    },
    [activeTab]
  );

  const handleSelectQuickMethod = useCallback((method: string) => {
    setQuickMethod(method);
    try {
      localStorage.setItem(QUICK_METHOD_KEY, method);
    } catch {
      // ignore
    }
  }, []);

  const handleToggleMyAppsEnabled = useCallback(() => {
    setMyApps((prev) => {
      const next = { ...prev, enabled: !prev.enabled };
      saveMyApps(next);
      return next;
    });
  }, []);

  const handleToggleMyAppSlug = useCallback((slug: string) => {
    setMyApps((prev) => {
      const exists = prev.slugs.includes(slug);
      const slugs = exists
        ? prev.slugs.filter((s) => s !== slug)
        : [...prev.slugs, slug];
      const next = { ...prev, slugs };
      saveMyApps(next);
      return next;
    });
  }, []);

  const updateActiveTrip = useCallback(
    (updater: (trip: TripsStore['trips'][number]) => TripsStore['trips'][number]) => {
      setTripsStore((prev) => {
        const next: TripsStore = {
          ...prev,
          trips: prev.trips.map((t) => (t.id === prev.activeTripId ? updater(t) : t)),
        };
        saveTripsStore(next);
        return next;
      });
    },
    []
  );

  const handleSelectTrip = useCallback((tripId: string) => {
    setTripsStore((prev) => {
      const next: TripsStore = { ...prev, activeTripId: tripId };
      saveTripsStore(next);
      return next;
    });
  }, []);

  const handleCreateTrip = useCallback(
    (name: string, days: number | null = null) => {
      const created = createDefaultTripBook(
        name,
        userState.config.defaultBankSlug || 'uala',
        'nomad'
      );
      created.days = days;
      setTripsStore((prev) => {
        const next: TripsStore = {
          activeTripId: created.id,
          trips: [created, ...prev.trips],
        };
        saveTripsStore(next);
        return next;
      });
      showToast(`Viagem "${name}" criada`, 'trip');
    },
    [showToast, userState.config.defaultBankSlug]
  );

  const handleRestoreBackup = useCallback(
    (restored: TripsStore) => {
      saveTripsStore(restored);
      setTripsStore(restored);
      showToast('Backup restaurado com sucesso', 'success');
    },
    [showToast]
  );

  const handleUpdateTripMeta = useCallback(
    (patch: { days?: number | null; participants?: [string, string] }) => {
      updateActiveTrip((t) => ({
        ...t,
        ...(patch.days !== undefined ? { days: patch.days } : {}),
        ...(patch.participants !== undefined ? { participants: patch.participants } : {}),
      }));
    },
    [updateActiveTrip]
  );

  const handleSaveRateAlerts = useCallback(
    (next: RateAlertsConfig) => {
      setRateAlerts(next);
      saveRateAlerts(next);
      if (next.targetPixArs || next.targetUsdBrl) {
        showToast('Meta de câmbio ativada', 'alert');
      } else {
        showToast('Metas de câmbio desativadas', 'info');
      }
    },
    [showToast]
  );

  const handleDeleteTrip = useCallback((tripId: string) => {
    setTripsStore((prev) => {
      if (prev.trips.length <= 1) return prev;
      const remaining = prev.trips.filter((t) => t.id !== tripId);
      const next: TripsStore = {
        activeTripId:
          prev.activeTripId === tripId ? remaining[0].id : prev.activeTripId,
        trips: remaining,
      };
      saveTripsStore(next);
      return next;
    });
  }, []);

  const handleSaveExpense = useCallback(
    (expense: Omit<TripExpense, 'id' | 'createdAt'>) => {
      updateActiveTrip((t) => ({
        ...t,
        expenses: [
          { ...expense, id: newExpenseId(), createdAt: new Date().toISOString() },
          ...t.expenses,
        ],
      }));
      showToast(
        expense.accountType === 'brl'
          ? 'Gasto salvo na Conta em Reais'
          : 'Gasto salvo na Conta em Pesos',
        'success'
      );
    },
    [showToast, updateActiveTrip]
  );

  const handleDeleteExpense = useCallback(
    (id: string) => {
      updateActiveTrip((t) => ({
        ...t,
        expenses: t.expenses.filter((e) => e.id !== id),
      }));
    },
    [updateActiveTrip]
  );

  const handleClearAccountExpenses = useCallback(
    (accountType: TripAccountType) => {
      updateActiveTrip((t) => ({
        ...t,
        expenses: t.expenses.filter((e) => e.accountType !== accountType),
      }));
      showToast(
        accountType === 'ars'
          ? 'Extrato da Conta em Pesos limpo.'
          : 'Extrato da Conta em Reais limpo.'
      );
    },
    [showToast, updateActiveTrip]
  );

  const handleUpdateBudget = useCallback(
    (accountType: TripAccountType, amount: number | null) => {
      updateActiveTrip((t) =>
        accountType === 'ars' ? { ...t, budgetArs: amount } : { ...t, budgetBrl: amount }
      );
    },
    [updateActiveTrip]
  );

  const handleUpdateTripBank = useCallback(
    (bankSlug: string) => {
      updateActiveTrip((t) => ({ ...t, arsBankSlug: bankSlug }));
    },
    [updateActiveTrip]
  );

  const handleUpdateTripBrlProfile = useCallback(
    (profileId: BrlProfileId) => {
      updateActiveTrip((t) => ({ ...t, brlProfileId: profileId }));
    },
    [updateActiveTrip]
  );

  const handleUpdateSpendingAlerts = useCallback(
    (spendingAlerts: TripSpendingAlerts) => {
      updateActiveTrip((t) => ({ ...t, spendingAlerts }));
      const hasAny = Boolean(
        spendingAlerts.arsLimitArs ||
          spendingAlerts.arsLimitUsd ||
          spendingAlerts.brlLimitBrl ||
          spendingAlerts.brlLimitUsd
      );
      showToast(
        hasAny ? 'Alerta de limite de gastos salvo' : 'Alertas de gastos desativados',
        hasAny ? 'alert' : 'info'
      );
    },
    [showToast, updateActiveTrip]
  );

  const triggeredSpendingAlerts = useMemo(() => {
    if (!activeTrip) return [];
    const bankForTrip =
      market.oficialBanks.find((b) => b.slug === activeTrip.arsBankSlug) ||
      market.oficialBanks.find((b) => b.slug === 'uala') ||
      market.oficialBanks[0];
    const tripBankAsk = bankForTrip?.ask || activeOficialRate || 1645;
    const tripBrlEffective = computeBrlEffectiveUsdRate(
      market.spotUsdBrl.bid,
      activeTrip.brlProfileId
    );
    return evaluateTripSpendingAlerts(activeTrip, tripBankAsk, tripBrlEffective);
  }, [activeOficialRate, activeTrip, market.oficialBanks, market.spotUsdBrl.bid]);

  const notifiedSpendingAlertIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const activeIds = new Set(triggeredSpendingAlerts.map((a) => `${a.id}:${a.limitValue}`));
    // Limpa notificações antigas caso o valor volte abaixo do limite ou o limite mude
    for (const prevKey of [...notifiedSpendingAlertIdsRef.current]) {
      if (!activeIds.has(prevKey)) {
        notifiedSpendingAlertIdsRef.current.delete(prevKey);
      }
    }
    for (const al of triggeredSpendingAlerts) {
      const key = `${al.id}:${al.limitValue}`;
      if (!notifiedSpendingAlertIdsRef.current.has(key)) {
        notifiedSpendingAlertIdsRef.current.add(key);
        const curStr =
          al.currency === 'ARS'
            ? `$ ${formatArs(al.currentValue, 0)}`
            : al.currency === 'BRL'
              ? `R$ ${formatBrl(al.currentValue)}`
              : `US$ ${formatUsd(al.currentValue)}`;
        const limStr =
          al.currency === 'ARS'
            ? `$ ${formatArs(al.limitValue, 0)}`
            : al.currency === 'BRL'
              ? `R$ ${formatBrl(al.limitValue)}`
              : `US$ ${formatUsd(al.limitValue)}`;
        showToast(
          `Limite de gastos (${al.currency}) atingido: ${curStr} / ${limStr}${
            al.causedByFxRise ? ' (alta da cotação)' : ''
          }`,
          'danger'
        );
        break;
      }
    }
  }, [showToast, triggeredSpendingAlerts]);

  const activeTabLabel =
    APP_TABS.find((t) => t.id === activeTab)?.label || 'Calculadora';
  const realPixList = useMemo(
    () => filterRealPixProviders(market.pixProviders),
    [market.pixProviders]
  );
  const bestPixArs = realPixList[0]?.effectiveArsPerBrl ?? activePixRate;

  return (
    <div className="min-h-dvh flex flex-col">
      <LiveHeader
        fetchedAt={market.fetchedAt}
        isRefreshing={isRefreshing}
        isFromCache={market.isFromCache}
        pixSourceLabel={pixSourceLabel}
        canInstallPwa={Boolean(deferredInstallPrompt)}
        isStandalone={isStandalone}
        davidGuardEnabled={userState.config.davidGuardEnabled}
        resolvedTheme={resolvedTheme}
        activeTabLabel={activeTabLabel}
        spotUsdBrl={market.spotUsdBrl}
        spotUsdArs={market.spotUsdArs}
        onToggleTheme={handleToggleHeaderTheme}
        onRefresh={() => void refreshQuotes(false)}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onOpenInstall={() => setIsInstallOpen(true)}
        onSecretLogoTripleTap={handleSecretTripleTap}
      />

      <ToastBanner toast={toast} onDismiss={() => setToast(null)} />

      <main className="mx-auto w-full max-w-lg flex-1 space-y-4 px-4 py-4 pb-28">
        {activeTab === 'quick' && (
          <QuickCalculator
            pixProviders={market.pixProviders}
            oficialBanks={market.oficialBanks}
            activeOficialRate={activeOficialRate}
            activeBankName={activeBankName}
            selectedBankSlug={userState.selectedBankSlug}
            defaultPixSlug={userState.config.defaultPixSlug || 'banco-galicia'}
            usdBrlBandeira={dualQuotes.usdBrlBandeira}
            spotUsdArs={market.spotUsdArs.bid}
            selectedMethod={quickMethod}
            myApps={myApps}
            onToggleMyAppsEnabled={handleToggleMyAppsEnabled}
            onToggleMyAppSlug={handleToggleMyAppSlug}
            onSelectMethod={handleSelectQuickMethod}
            onSelectBank={(slug) =>
              setUserState((prev) => ({
                ...prev,
                selectedBankSlug: slug,
              }))
            }
            onSaveExpense={handleSaveExpense}
          />
        )}

        {activeTab === 'quotes' && (
          <>
            <div
              role="tablist"
              aria-label="Tipo de cotação"
              className="bank-surface grid grid-cols-2 gap-1.5 rounded-2xl p-1.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={quotesSubView === 'ranking'}
                onClick={() => setQuotesSubView('ranking')}
                className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold transition active:scale-[0.98] ${
                  quotesSubView === 'ranking'
                    ? 'bg-[#5664F5] text-white shadow-md shadow-indigo-500/25'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                <ArrowLeftRight className="h-4 w-4 shrink-0" />
                <span className="truncate">Pix &amp; Dólar</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={quotesSubView === 'buy-usd'}
                onClick={() => setQuotesSubView('buy-usd')}
                className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold transition active:scale-[0.98] ${
                  quotesSubView === 'buy-usd'
                    ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/25'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                <DollarSign className="h-4 w-4 shrink-0" />
                <span className="truncate">Comprar Dólar</span>
              </button>
            </div>

            <ArgentinaDollarsBar
              quotes={dolarApiQuotes}
              activeOficialRate={activeOficialRate}
              alerts={rateAlerts}
              bestPixArs={bestPixArs}
              spotUsdBrl={market.spotUsdBrl.bid}
              onSaveAlerts={handleSaveRateAlerts}
            />

            {quotesSubView === 'ranking' ? (
              <RankingTabs
                pixProviders={market.pixProviders}
                usdProviders={market.usdProviders}
                cardReferenceRate={dualQuotes.cardReferenceRate}
                activeBankName={activeBankName}
                activeOficialRate={activeOficialRate}
                selectedBankSlug={userState.selectedBankSlug}
                selectedPixSlug={selectedPixSlug}
                myApps={myApps}
                onToggleMyApps={handleToggleMyAppsEnabled}
                onSelectPixRateForHero={(slug, rate, providerName) => {
                  setUserState((prev) => ({
                    ...prev,
                    paymentMode: 'pix',
                    selectedPixSlug: slug,
                    arqRateInput: formatArs(rate),
                    isArqManual: false,
                  }));
                  handleSelectQuickMethod(slug);
                  switchTab('quick');
                  showToast(`Calculadora atualizada: ${providerName} ($${formatArs(rate)})`);
                }}
                onSelectOficialBank={(slug, bankName, ask) => {
                  setUserState((prev) => ({
                    ...prev,
                    paymentMode: 'card',
                    selectedBankSlug: slug,
                  }));
                  handleSelectQuickMethod('card');
                  switchTab('quick');
                  showToast(
                    `Cartão atualizado: dólar ${bankName} ($${formatArs(ask, ask % 1 === 0 ? 0 : 2)})`
                  );
                }}
              />
            ) : (
              <WhereToBuyUsdSection
                oficialBanks={market.oficialBanks}
                selectedBankSlug={userState.selectedBankSlug}
                onSelectBankForCard={(slug, bankName, ask) => {
                  setUserState((prev) => ({
                    ...prev,
                    paymentMode: 'card',
                    selectedBankSlug: slug,
                  }));
                  handleSelectQuickMethod('card');
                  switchTab('quick');
                  showToast(
                    `Cartão atualizado: dólar ${bankName} ($${formatArs(ask, ask % 1 === 0 ? 0 : 2)})`
                  );
                }}
              />
            )}
          </>
        )}

        {activeTab === 'full' && (
          <>
            <div
              role="tablist"
              aria-label="Modo da calculadora completa"
              className="bank-surface grid grid-cols-2 gap-1.5 rounded-2xl p-1.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={fullSubView === 'live'}
                onClick={() => setFullSubView('live')}
                className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold transition active:scale-[0.98] ${
                  fullSubView === 'live'
                    ? 'bg-[#5664F5] text-white shadow-md shadow-indigo-500/25'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                <Radio className="h-4 w-4 shrink-0" />
                <span className="truncate">Ao vivo</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={fullSubView === 'simulator'}
                onClick={() => setFullSubView('simulator')}
                className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold transition active:scale-[0.98] ${
                  fullSubView === 'simulator'
                    ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/25'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                <Sparkles className="h-4 w-4 shrink-0" />
                <span className="truncate">Simular câmbio</span>
              </button>
            </div>

            {fullSubView === 'simulator' ? (
              <QuoteSimulator
                liveSpotUsdBrl={dualQuotes.usdBrlComercialSpot}
                oficialBanks={market.oficialBanks}
                pixProviders={market.pixProviders}
                defaultBankSlug={userState.selectedBankSlug}
                defaultPixSlug={selectedPixSlug}
                cardSpread={userState.config.cardSpread}
              />
            ) : (
              <>
                <SmartConverterHero
              paymentMode={paymentMode}
              inputCurrency={inputCurrency}
              converterDirection={converterDirection}
              purchaseBrlInput={userState.purchaseBrlInput}
              usdAmountInput={userState.usdAmountInput ?? ''}
              eurAmountInput={userState.eurAmountInput ?? ''}
              arsBudgetInput={userState.arsBudgetInput ?? ''}
              arqRateInput={userState.arqRateInput}
              isArqManual={userState.isArqManual}
              cotacaoArqNumeric={cotacaoArqNumeric}
              oficialBanks={market.oficialBanks}
              pixProviders={market.pixProviders}
              selectedBankSlug={userState.selectedBankSlug}
              selectedPixSlug={selectedPixSlug}
              manualOficialInput={userState.manualOficialInput}
              activeOficialRate={activeOficialRate}
              activeBankName={activeBankName}
              activePixProvider={activePixProvider}
              activePixRate={activePixRate}
              activePixName={activePixName}
              cardSpreadPct={userState.config.cardSpread * 100}
              liveEurToUsd={liveEurToUsd}
              quotes={dualQuotes}
              simulation={simulation}
              reverseSimulation={reverseSimulation}
              davidFeedback={davidFeedback}
              onChangePaymentMode={(mode) =>
                setUserState((prev) => ({
                  ...prev,
                  paymentMode: mode,
                  inputCurrency: mode === 'pix' ? 'BRL' : prev.inputCurrency,
                }))
              }
              onChangeInputCurrency={(currency) =>
                setUserState((prev) => ({
                  ...prev,
                  inputCurrency: currency,
                }))
              }
              onChangeConverterDirection={(dir) =>
                setUserState((prev) => ({
                  ...prev,
                  converterDirection: dir,
                }))
              }
              onPurchaseBrlChange={handlePurchaseBrlChange}
              onUsdAmountChange={handleUsdAmountChange}
              onEurAmountChange={handleEurAmountChange}
              onArsBudgetChange={handleArsBudgetChange}
              onArqInputChange={(val) =>
                setUserState((prev) => ({
                  ...prev,
                  arqRateInput: val,
                  isArqManual: true,
                }))
              }
              onResetArqToLive={() => {
                const galiciaProvider =
                  market.pixProviders.find((p) => p.slug === 'banco-galicia') ||
                  market.pixProviders[0];
                const liveRate = galiciaProvider?.effectiveArsPerBrl ?? 306.34;
                if (!liveRate) return;
                setUserState((prev) => ({
                  ...prev,
                  selectedPixSlug: 'banco-galicia',
                  arqRateInput: formatArs(liveRate),
                  isArqManual: false,
                }));
                showToast(`Cotação Banco Galicia ao vivo restaurada: $${formatArs(liveRate)}`);
              }}
              onSelectBank={(slug) =>
                setUserState((prev) => ({
                  ...prev,
                  selectedBankSlug: slug,
                }))
              }
              onSelectPixProvider={(slug) => {
                const chosen = market.pixProviders.find((p) => p.slug === slug);
                setUserState((prev) => ({
                  ...prev,
                  selectedPixSlug: slug,
                  arqRateInput:
                    chosen?.effectiveArsPerBrl && chosen.effectiveArsPerBrl > 0
                      ? formatArs(chosen.effectiveArsPerBrl)
                      : prev.arqRateInput,
                  isArqManual: false,
                }));
              }}
              onManualOficialChange={(val) =>
                setUserState((prev) => ({
                  ...prev,
                  selectedBankSlug: 'manual',
                  manualOficialInput: val,
                }))
              }
              onCycleInlinePhrase={() => setInlinePhraseSeed((s) => s + 1)}
              onOpenHighSpendModal={() => {
                setDavidModalVariant((v) => v + 1);
                setIsDavidModalOpen(true);
              }}
            />

            {/* Atalho para salvar a simulação atual nos Gastos da viagem */}
            {effectiveBrlForAlerts > 0 && modalTotalArs > 0 && (
              <button
                type="button"
                onClick={() =>
                  handleSaveExpense({
                    description: '',
                    category: 'compras',
                    accountType: isReverseMode ? 'brl' : 'ars',
                    originalCurrency: isReverseMode
                      ? 'ARS'
                      : inputCurrency === 'USD'
                        ? 'USD'
                        : inputCurrency === 'EUR'
                          ? 'EUR'
                          : 'BRL',
                    originalAmount: isReverseMode
                      ? valorArsNumeric
                      : inputCurrency === 'USD'
                        ? valorUsdNumeric
                        : inputCurrency === 'EUR'
                          ? valorEurNumeric
                          : valorBrlNumeric,
                    usdLocked:
                      paymentMode === 'card' || isReverseMode
                        ? modalDolaresFatura || null
                        : null,
                    brl: effectiveBrlForAlerts,
                    ars: modalTotalArs,
                    usd: modalDolaresFatura || null,
                    methodKind: paymentMode,
                    methodLabel:
                      paymentMode === 'pix' ? activePixName : `Cartão • ${activeBankName}`,
                    rate:
                      effectiveBrlForAlerts > 0
                        ? modalTotalArs / effectiveBrlForAlerts
                        : activePixRate,
                    cardArsEquivalent:
                      paymentMode === 'pix' ? simulation.custoTotalCartaoArs || null : modalTotalArs,
                  })
                }
                className="bank-surface flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-extrabold text-[var(--brand-primary)] transition active:scale-[0.99]"
              >
                <Plus className="h-4 w-4" />
                Salvar esta compra nos Gastos da viagem
              </button>
            )}
              </>
            )}
          </>
        )}

        {activeTab === 'history' && <HistoryView pixProviders={market.pixProviders} />}

        {activeTab === 'trip' && activeTrip && (
          <TripView
            store={tripsStore}
            activeTrip={activeTrip}
            oficialBanks={market.oficialBanks}
            spotUsdBrl={market.spotUsdBrl.bid}
            spotUsdArs={market.spotUsdArs.bid}
            usdBrlBandeira={dualQuotes.usdBrlBandeira}
            liveEurToUsd={liveEurToUsd}
            triggeredAlerts={triggeredSpendingAlerts}
            onSelectTrip={handleSelectTrip}
            onCreateTrip={handleCreateTrip}
            onDeleteTrip={handleDeleteTrip}
            onRestoreBackup={handleRestoreBackup}
            onUpdateTripBank={handleUpdateTripBank}
            onUpdateTripBrlProfile={handleUpdateTripBrlProfile}
            onUpdateTripMeta={handleUpdateTripMeta}
            onUpdateSpendingAlerts={handleUpdateSpendingAlerts}
            onAddExpense={handleSaveExpense}
            onDeleteExpense={handleDeleteExpense}
            onClearAccountExpenses={handleClearAccountExpenses}
            onUpdateBudget={handleUpdateBudget}
            onOpenQuickCalc={() => switchTab('quick')}
          />
        )}

        <footer className="pt-2 pb-2 text-center text-[11px] text-[var(--text-muted)] space-y-1">
          <p>
            Cotações atualizadas automaticamente a cada 30s via{' '}
            <a
              href="https://comparapix.ar"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-[var(--text-secondary)] underline decoration-[var(--border-subtle)] underline-offset-2"
            >
              ComparaPix.ar
            </a>{' '}
            &amp;{' '}
            <a
              href="https://comparadolar.ar"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-[var(--text-secondary)] underline decoration-[var(--border-subtle)] underline-offset-2"
            >
              ComparaDólar.ar
            </a>
          </p>
          <p className="text-[10px] opacity-80">
            PesoPix • Calculadora Pix, Pesos &amp; Cartão (sempre de olho no David 👀)
          </p>
        </footer>
      </main>

      <BottomNav
        active={activeTab}
        tripCount={activeTrip?.expenses.length ?? 0}
        hasSpendingAlert={triggeredSpendingAlerts.length > 0}
        onChange={switchTab}
      />

      <DavidWarningModal
        isOpen={isDavidModalOpen}
        valorBrl={effectiveBrlForAlerts}
        custoTotalArs={modalTotalArs}
        dolaresFatura={modalDolaresFatura}
        variantIndex={davidModalVariant}
        onAccept={() => setIsDavidModalOpen(false)}
        onLowerToSafeAmount={() => {
          lastAlertedAmountRef.current = null;
          setIsDavidModalOpen(false);
          setUserState((prev) => {
            if (prev.converterDirection === 'ARS_TO_BRL') {
              return { ...prev, arsBudgetInput: '30.000' };
            }
            const curr = prev.inputCurrency || 'BRL';
            if (curr === 'USD') return { ...prev, usdAmountInput: '20' };
            if (curr === 'EUR') return { ...prev, eurAmountInput: '20' };
            return { ...prev, purchaseBrlInput: '100' };
          });
          showToast(
            isReverseMode
              ? 'Valor reduzido para $ 30.000 ARS'
              : inputCurrency === 'USD'
                ? 'Valor reduzido para US$ 20'
                : inputCurrency === 'EUR'
                  ? 'Valor reduzido para € 20'
                  : 'Valor reduzido para R$ 100',
            'success'
          );
        }}
        onNextVariant={() => setDavidModalVariant((v) => v + 1)}
      />

      <SettingsDialog
        isOpen={isSettingsOpen}
        config={userState.config}
        liveSpotUsdBrl={market.spotUsdBrl.bid}
        themePreference={themePref}
        systemTheme={systemTheme}
        oficialBanks={market.oficialBanks}
        pixProviders={market.pixProviders}
        onChangeThemePreference={handleExplicitThemeChange}
        onClose={() => setIsSettingsOpen(false)}
        onUpdateConfig={(next: CalculatorConfig) => {
          const targetPixSlug = next.defaultPixSlug || 'banco-galicia';
          const matchedPix = market.pixProviders.find((p) => p.slug === targetPixSlug);
          setUserState((prev) => ({
            ...prev,
            config: next,
            selectedBankSlug: next.defaultBankSlug || prev.selectedBankSlug,
            selectedPixSlug: targetPixSlug,
            arqRateInput:
              matchedPix?.effectiveArsPerBrl && matchedPix.effectiveArsPerBrl > 0
                ? formatArs(matchedPix.effectiveArsPerBrl)
                : prev.arqRateInput,
            isArqManual: false,
          }));
          if (quickMethod !== 'card') {
            handleSelectQuickMethod(targetPixSlug);
          }
        }}
        onRestoreLiveDefaults={handleRestoreLiveDefaults}
      />

      <InstallAppDialog
        isOpen={isInstallOpen}
        canTriggerNativeInstall={Boolean(deferredInstallPrompt)}
        onTriggerNativeInstall={handleTriggerNativeInstall}
        onClose={() => setIsInstallOpen(false)}
      />
    </div>
  );
};

export default App;
