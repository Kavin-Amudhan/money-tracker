import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { api } from '../lib/api';
import type {
  AccountWithBalance,
  AppSettings,
  Category,
  DebtRecord,
  InvestmentHolding,
  NavTab,
  OverviewStats,
  RecurringBillWithJoins,
} from '../shared/types';

export type ToastType = 'success' | 'error' | 'info';
export type ImportHoldingsMode = 'screenshot' | 'text';

export interface NotifyOptions {
  type?: ToastType;
  actionLabel?: string;
  onAction?: () => void | Promise<void>;
  durationMs?: number;
}

export interface ToastItem {
  id: string;
  message: string;
  type: ToastType;
  actionLabel?: string;
  onAction?: () => void | Promise<void>;
}

export interface QuickDumpLaunchState {
  isOpen: boolean;
  initialText: string;
  autoParse: boolean;
}

export interface ImportHoldingsLaunchState {
  isOpen: boolean;
  initialMode: ImportHoldingsMode;
}

export interface AppContextValue {
  accounts: AccountWithBalance[];
  categories: Category[];
  recurring: RecurringBillWithJoins[];
  holdings: InvestmentHolding[];
  debts: DebtRecord[];
  overview: OverviewStats | null;
  settings: AppSettings | null;
  loading: boolean;
  revision: number;
  activeTab: NavTab;
  quickDump: QuickDumpLaunchState;
  importHoldings: ImportHoldingsLaunchState;
  toasts: ToastItem[];
  refreshAll: () => Promise<void>;
  navigateTo: (tab: NavTab) => void;
  openQuickDump: (initialText?: string, autoParse?: boolean) => void;
  closeQuickDump: () => void;
  openImportHoldings: (initialMode?: ImportHoldingsMode) => void;
  closeImportHoldings: () => void;
  notify: (message: string, opts?: NotifyOptions) => void;
  dismissToast: (id: string) => void;
  toggleTheme: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [accounts, setAccounts] = useState<AccountWithBalance[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [recurring, setRecurring] = useState<RecurringBillWithJoins[]>([]);
  const [holdings, setHoldings] = useState<InvestmentHolding[]>([]);
  const [debts, setDebts] = useState<DebtRecord[]>([]);
  const [overview, setOverview] = useState<OverviewStats | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [revision, setRevision] = useState<number>(0);
  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [quickDump, setQuickDump] = useState<QuickDumpLaunchState>({
    isOpen: false,
    initialText: '',
    autoParse: false,
  });
  const [importHoldings, setImportHoldings] = useState<ImportHoldingsLaunchState>({
    isOpen: false,
    initialMode: 'screenshot',
  });
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const toastTimersRef = useRef<Map<string, number>>(new Map());
  const mountedRef = useRef(true);
  const refreshSeqRef = useRef(0);
  const themeSeqRef = useRef(0);
  const settingsRef = useRef<AppSettings | null>(null);
  settingsRef.current = settings;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      toastTimersRef.current.forEach((timerId) => window.clearTimeout(timerId));
      toastTimersRef.current.clear();
    };
  }, []);

  const dismissToast = useCallback((id: string) => {
    const timerId = toastTimersRef.current.get(id);
    if (timerId !== undefined) {
      window.clearTimeout(timerId);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (message: string, opts?: NotifyOptions) => {
      const id =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const type: ToastType = opts?.type ?? 'info';
      const durationMs =
        opts?.durationMs ?? (opts?.actionLabel ? 6500 : type === 'error' ? 5500 : 4000);

      const item: ToastItem = {
        id,
        message,
        type,
        actionLabel: opts?.actionLabel,
        onAction: opts?.onAction,
      };

      setToasts((prev) => [...prev.slice(-4), item]);

      const timerId = window.setTimeout(() => {
        dismissToast(id);
      }, durationMs);
      toastTimersRef.current.set(id, timerId);
    },
    [dismissToast]
  );

  const refreshAll = useCallback(async () => {
    const seq = ++refreshSeqRef.current;
    try {
      const [accts, cats, rec, holds, debtRows, ov, sett] = await Promise.all([
        api.accounts.list(false),
        api.categories.list(),
        api.recurring.list(),
        api.investments.list(),
        api.debts.list(),
        api.analytics.getOverview(),
        api.settings.get(),
      ]);
      if (!mountedRef.current || seq !== refreshSeqRef.current) return;
      setAccounts(accts);
      setCategories(cats);
      setRecurring(rec);
      setHoldings(holds);
      setDebts(debtRows);
      setOverview(ov);
      setSettings(sett);
      setRevision((r) => r + 1);
    } catch (err) {
      if (!mountedRef.current || seq !== refreshSeqRef.current) return;
      const msg = err instanceof Error ? err.message : 'Failed to load CashTrack data';
      notify(msg, { type: 'error' });
    } finally {
      if (mountedRef.current && seq === refreshSeqRef.current) {
        setLoading(false);
      }
    }
  }, [notify]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    const isDark = (settings?.theme ?? 'dark') === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
  }, [settings?.theme]);

  useEffect(() => {
    if (settings && !settings.enableDebts && activeTab === 'debts') {
      setActiveTab('overview');
    }
  }, [settings, activeTab]);

  const navigateTo = useCallback((tab: NavTab) => {
    setActiveTab(tab);
  }, []);

  const openQuickDump = useCallback((initialText = '', autoParse = false) => {
    setQuickDump({
      isOpen: true,
      initialText,
      autoParse,
    });
  }, []);

  const closeQuickDump = useCallback(() => {
    setQuickDump((prev) => ({
      ...prev,
      isOpen: false,
      initialText: '',
      autoParse: false,
    }));
  }, []);

  const openImportHoldings = useCallback((initialMode: ImportHoldingsMode = 'screenshot') => {
    setImportHoldings({
      isOpen: true,
      initialMode,
    });
  }, []);

  const closeImportHoldings = useCallback(() => {
    setImportHoldings((prev) => ({
      ...prev,
      isOpen: false,
    }));
  }, []);

  const toggleTheme = useCallback(async () => {
    const seq = ++themeSeqRef.current;
    const prevTheme = settingsRef.current?.theme ?? 'dark';
    const nextTheme = prevTheme === 'dark' ? 'light' : 'dark';
    setSettings((prev) => (prev ? { ...prev, theme: nextTheme } : prev));
    try {
      const updated = await api.settings.update({ theme: nextTheme });
      if (mountedRef.current && seq === themeSeqRef.current) {
        setSettings(updated);
      }
    } catch (err) {
      if (mountedRef.current && seq === themeSeqRef.current) {
        setSettings((prev) => (prev ? { ...prev, theme: prevTheme } : prev));
      }
      const msg = err instanceof Error ? err.message : 'Failed to update theme';
      notify(msg, { type: 'error' });
    }
  }, [notify]);

  const value = useMemo<AppContextValue>(
    () => ({
      accounts,
      categories,
      recurring,
      holdings,
      debts,
      overview,
      settings,
      loading,
      revision,
      activeTab,
      quickDump,
      importHoldings,
      toasts,
      refreshAll,
      navigateTo,
      openQuickDump,
      closeQuickDump,
      openImportHoldings,
      closeImportHoldings,
      notify,
      dismissToast,
      toggleTheme,
    }),
    [
      accounts,
      categories,
      recurring,
      holdings,
      debts,
      overview,
      settings,
      loading,
      revision,
      activeTab,
      quickDump,
      importHoldings,
      toasts,
      refreshAll,
      navigateTo,
      openQuickDump,
      closeQuickDump,
      openImportHoldings,
      closeImportHoldings,
      notify,
      dismissToast,
      toggleTheme,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside an AppProvider');
  }
  return ctx;
}
