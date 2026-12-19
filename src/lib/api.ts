import type { CashTrackApi } from '../shared/ipc';

function getBridge(): CashTrackApi {
  if (typeof window === 'undefined' || !window.cashtrack) {
    throw new Error(
      'CashTrack preload bridge (window.cashtrack) is missing. Launch the application via Electron to access local database and AI IPC APIs.'
    );
  }
  return window.cashtrack;
}

function createNamespaceProxy<K extends keyof CashTrackApi>(namespace: K): CashTrackApi[K] {
  return new Proxy({} as CashTrackApi[K], {
    get(_target, prop: string | symbol) {
      const bridge = getBridge();
      const group = bridge[namespace] as Record<string | symbol, unknown>;
      const value = group[prop];
      if (typeof value === 'function') {
        return (...args: unknown[]) => (value as (...a: unknown[]) => unknown).apply(group, args);
      }
      return value;
    },
  });
}

export const api: CashTrackApi = {
  accounts: createNamespaceProxy('accounts'),
  categories: createNamespaceProxy('categories'),
  transactions: createNamespaceProxy('transactions'),
  recurring: createNamespaceProxy('recurring'),
  investments: createNamespaceProxy('investments'),
  debts: createNamespaceProxy('debts'),
  analytics: createNamespaceProxy('analytics'),
  ai: createNamespaceProxy('ai'),
  settings: createNamespaceProxy('settings'),
  data: createNamespaceProxy('data'),
};
