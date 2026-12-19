import React from 'react';
import {
  CalendarClock,
  Camera,
  HandCoins,
  LayoutDashboard,
  ListOrdered,
  Moon,
  Settings,
  Sparkles,
  Sun,
  Wallet,
} from 'lucide-react';
import type { NavTab } from '../shared/types';
import { useApp } from '../state/AppContext';

const BASE_NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'ledger', label: 'Ledger', icon: ListOrdered },
  { id: 'accounts', label: 'Accounts', icon: Wallet },
  { id: 'subscriptions', label: 'Subscriptions', icon: CalendarClock },
  { id: 'debts', label: 'IOUs & Debts', icon: HandCoins },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function Sidebar() {
  const {
    activeTab,
    navigateTo,
    openQuickDump,
    openImportHoldings,
    recurring,
    debts,
    settings,
    toggleTheme,
  } = useApp();

  const isDark = (settings?.theme ?? 'dark') === 'dark';
  const debtsEnabled = settings?.enableDebts ?? true;

  const navItems = debtsEnabled
    ? BASE_NAV_ITEMS
    : BASE_NAV_ITEMS.filter((item) => item.id !== 'debts');

  const dueSoonCount = recurring.filter(
    (bill) => bill.isActive && bill.daysUntilDue <= 3
  ).length;

  const openDebts = debts.filter((d) => d.status === 'open');
  const openDebtsCount = openDebts.length;
  const hasOverdueDebt = openDebts.some(
    (d) => d.daysUntilDue !== null && d.daysUntilDue < 0
  );

  return (
    <aside className="w-[220px] shrink-0 h-screen sticky top-0 flex flex-col border-r border-zinc-200 dark:border-[#27272a] bg-zinc-50/80 dark:bg-[#111114] select-none">
      {/* Seamless titlebar drag strip */}
      <div
        className="h-8 shrink-0"
        style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
      />

      {/* Brand header */}
      <div className="px-4 pb-3 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 flex items-center justify-center shadow-sm">
            <span className="text-xs font-bold tracking-tight">₹</span>
          </div>
          <div className="leading-tight">
            <div className="text-[13px] font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
              CashTrack
            </div>
            <div className="text-[10px] text-zinc-500 dark:text-zinc-500 font-medium">
              Cash &amp; Groww
            </div>
          </div>
        </div>
      </div>

      {/* Dual quick-action buttons */}
      <div className="px-3 pb-3 space-y-1.5">
        <button
          type="button"
          onClick={() => openQuickDump('', false)}
          className="w-full flex items-center justify-between gap-2 rounded-lg border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#18181b] hover:border-zinc-300 dark:hover:border-zinc-600 px-3 py-1.5 text-xs font-medium text-zinc-800 dark:text-zinc-100 shadow-sm transition-colors group"
        >
          <span className="flex items-center gap-2">
            <Sparkles className="w-3.5 h-3.5 text-sky-500 group-hover:text-sky-400 transition-colors" />
            <span>Quick Dump</span>
          </span>
          <kbd className="rounded border border-zinc-200 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-900 px-1.5 py-0.5 text-[10px] font-mono text-zinc-500 dark:text-zinc-400">
            Ctrl+K
          </kbd>
        </button>

        <button
          type="button"
          onClick={() => openImportHoldings('screenshot')}
          className="w-full flex items-center justify-between gap-2 rounded-lg border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#18181b] hover:border-emerald-500/40 dark:hover:border-emerald-500/40 px-3 py-1.5 text-xs font-medium text-zinc-800 dark:text-zinc-100 shadow-sm transition-colors group"
        >
          <span className="flex items-center gap-2">
            <Camera className="w-3.5 h-3.5 text-emerald-500 group-hover:text-emerald-400 transition-colors" />
            <span>Scan Groww</span>
          </span>
          <kbd className="rounded border border-zinc-200 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-900 px-1.5 py-0.5 text-[10px] font-mono text-zinc-500 dark:text-zinc-400">
            Ctrl+I
          </kbd>
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 px-2.5 space-y-0.5 overflow-y-auto" aria-label="Main navigation">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive =
            activeTab === item.id ||
            (item.id === 'accounts' && activeTab === 'investments');
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigateTo(item.id)}
              className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[13px] font-medium transition-colors ${
                isActive
                  ? 'bg-zinc-200/80 dark:bg-[#18181b] text-zinc-900 dark:text-zinc-100 shadow-[inset_0_0_0_1px_rgba(0,0,0,0.06)] dark:shadow-[inset_0_0_0_1px_#27272a]'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/50 dark:hover:bg-zinc-800/40'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isActive
                      ? 'text-zinc-900 dark:text-zinc-100'
                      : 'text-zinc-400 dark:text-zinc-500'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {item.id === 'subscriptions' && dueSoonCount > 0 ? (
                <span className="inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-400 text-[10px] font-semibold tabular-nums shrink-0">
                  {dueSoonCount}
                </span>
              ) : item.id === 'debts' && openDebtsCount > 0 ? (
                <span
                  className={`inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full text-[10px] font-semibold tabular-nums shrink-0 ${
                    hasOverdueDebt
                      ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                      : 'bg-zinc-200/80 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300'
                  }`}
                >
                  {openDebtsCount}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>

      {/* Bottom theme toggle */}
      <div className="p-3 border-t border-zinc-200 dark:border-[#27272a]">
        <button
          type="button"
          onClick={() => void toggleTheme()}
          className="w-full flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-200/60 dark:hover:bg-zinc-800/50 transition-colors"
        >
          <span className="flex items-center gap-2">
            {isDark ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
            <span>{isDark ? 'Dark mode' : 'Light mode'}</span>
          </span>
          <span className="text-[10px] text-zinc-400 dark:text-zinc-500">Switch</span>
        </button>
      </div>
    </aside>
  );
}
