import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../state/AppContext';
import { api } from '../lib/api';
import { TransactionModal } from '../components/TransactionModal';
import type {
  TransactionFilter,
  TransactionType,
  TransactionWithJoins,
} from '../shared/types';
import {
  addDaysIso,
  formatDateShort,
  formatMoney,
  todayIso,
} from '../shared/format';

export interface LedgerPageProps {
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
}

type DatePreset = 'this_month' | 'last_month' | 'last_30d' | 'all';

const DATE_PRESETS: Array<{ id: DatePreset; label: string }> = [
  { id: 'this_month', label: 'This Month' },
  { id: 'last_month', label: 'Last Month' },
  { id: 'last_30d', label: 'Last 30d' },
  { id: 'all', label: 'All Time' },
];

const TYPE_FILTERS: Array<{ id: TransactionType | 'all'; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'expense', label: 'Expense' },
  { id: 'income', label: 'Income' },
  { id: 'transfer', label: 'Transfer' },
  { id: 'adjustment', label: 'Adjustment' },
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function getPresetRange(preset: DatePreset): { startDate?: string; endDate?: string } {
  const today = todayIso();
  const [yStr, mStr] = today.split('-');
  const year = Number(yStr);
  const month = Number(mStr);

  if (preset === 'this_month') {
    const lastDay = new Date(year, month, 0).getDate();
    return {
      startDate: `${yStr}-${mStr}-01`,
      endDate: `${yStr}-${mStr}-${pad2(lastDay)}`,
    };
  }
  if (preset === 'last_month') {
    const prevDate = new Date(year, month - 2, 1);
    const py = prevDate.getFullYear();
    const pm = prevDate.getMonth() + 1;
    const lastDay = new Date(py, pm, 0).getDate();
    return {
      startDate: `${py}-${pad2(pm)}-01`,
      endDate: `${py}-${pad2(pm)}-${pad2(lastDay)}`,
    };
  }
  if (preset === 'last_30d') {
    return {
      startDate: addDaysIso(today, -29),
      endDate: today,
    };
  }
  return {};
}

export const LedgerPage: React.FC<LedgerPageProps> = ({ searchInputRef }) => {
  const { accounts, categories, revision, settings, refreshAll, notify, openQuickDump } = useApp();
  const symbol = settings?.currencySymbol ?? '₹';
  const locale = settings?.locale ?? 'en-IN';

  const [search, setSearch] = useState('');
  const [datePreset, setDatePreset] = useState<DatePreset>('this_month');
  const [typeFilter, setTypeFilter] = useState<TransactionType | 'all'>('all');
  const [accountFilter, setAccountFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');

  const [transactions, setTransactions] = useState<TransactionWithJoins[]>([]);
  const [fetching, setFetching] = useState(true);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<TransactionWithJoins | null>(null);

  const loadTransactions = useCallback(async () => {
    setFetching(true);
    try {
      const range = getPresetRange(datePreset);
      const filter: TransactionFilter = {
        search: search.trim() || undefined,
        type: typeFilter,
        accountId: accountFilter || undefined,
        categoryId: categoryFilter || undefined,
        startDate: range.startDate,
        endDate: range.endDate,
        limit: 500,
      };
      const rows = await api.transactions.list(filter);
      setTransactions(rows);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load transactions';
      notify(msg, { type: 'error' });
    } finally {
      setFetching(false);
    }
  }, [search, datePreset, typeFilter, accountFilter, categoryFilter, notify]);

  useEffect(() => {
    void loadTransactions();
  }, [loadTransactions, revision]);

  const summary = useMemo(() => {
    let outflow = 0;
    let inflow = 0;
    for (const tx of transactions) {
      if (tx.type === 'expense') outflow += tx.amountPaise;
      else if (tx.type === 'income') inflow += tx.amountPaise;
    }
    return { outflow, inflow, net: inflow - outflow };
  }, [transactions]);

  const groupedByDate = useMemo(() => {
    const map = new Map<string, { date: string; items: TransactionWithJoins[]; spentPaise: number }>();
    for (const tx of transactions) {
      let group = map.get(tx.date);
      if (!group) {
        group = { date: tx.date, items: [], spentPaise: 0 };
        map.set(tx.date, group);
      }
      group.items.push(tx);
      if (tx.type === 'expense') {
        group.spentPaise += tx.amountPaise;
      }
    }
    return Array.from(map.values()).sort((a, b) => b.date.localeCompare(a.date));
  }, [transactions]);

  const handleOpenCreate = () => {
    setEditingTx(null);
    setModalOpen(true);
  };

  const handleOpenEdit = (tx: TransactionWithJoins) => {
    setEditingTx(tx);
    setModalOpen(true);
  };

  const handleQuickDelete = async (e: React.MouseEvent, tx: TransactionWithJoins) => {
    e.stopPropagation();
    if (deletingId === tx.id) return;
    setDeletingId(tx.id);
    let undone = false;
    try {
      await api.transactions.delete(tx.id);
      await Promise.all([loadTransactions(), refreshAll()]);
      notify(`Deleted "${tx.description}"`, {
        type: 'info',
        actionLabel: 'Undo',
        onAction: async () => {
          if (undone) return;
          undone = true;
          await api.transactions.create({
            type: tx.type,
            amountPaise: tx.amountPaise,
            date: tx.date,
            description: tx.description,
            merchant: tx.merchant,
            accountId: tx.accountId,
            toAccountId: tx.toAccountId,
            categoryId: tx.categoryId,
            recurringId: tx.recurringId,
            notes: tx.notes,
            rawInput: tx.rawInput,
          });
          await Promise.all([loadTransactions(), refreshAll()]);
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to delete transaction';
      notify(msg, { type: 'error' });
    } finally {
      setDeletingId((prev) => (prev === tx.id ? null : prev));
    }
  };

  const hasActiveFilters =
    search.trim() !== '' ||
    datePreset !== 'this_month' ||
    typeFilter !== 'all' ||
    accountFilter !== '' ||
    categoryFilter !== '';

  const clearFilters = () => {
    setSearch('');
    setDatePreset('this_month');
    setTypeFilter('all');
    setAccountFilter('');
    setCategoryFilter('');
  };

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            Ledger
          </h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Search, filter, and edit every expense, income, transfer, and adjustment
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => openQuickDump('', false)}
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#111114] hover:bg-zinc-50 dark:hover:bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-colors"
          >
            <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
            <span>Quick Dump</span>
            <kbd className="hidden sm:inline-block rounded border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 px-1.5 py-0.5 text-[10px] font-mono text-zinc-500">
              Ctrl+K
            </kbd>
          </button>

          <button
            type="button"
            onClick={handleOpenCreate}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3.5 py-2 text-xs font-medium text-white transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Manual Entry</span>
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#111114] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Search Input */}
          <div className="relative flex-1 min-w-[220px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400" />
            <input
              ref={searchInputRef as React.Ref<HTMLInputElement>}
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search description, merchant, or notes..."
              className="w-full rounded-lg border border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#09090b] pl-8 pr-10 py-1.5 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500"
            />
            {search ? (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : (
              <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-1.5 py-0.5 text-[10px] font-mono text-zinc-400">
                /
              </kbd>
            )}
          </div>

          {/* Account Filter */}
          <select
            value={accountFilter}
            onChange={(e) => setAccountFilter(e.target.value)}
            aria-label="Filter by account"
            className="rounded-lg border border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#09090b] px-2.5 py-1.5 text-xs text-zinc-800 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
          >
            <option value="">All Accounts</option>
            {accounts.map((acc) => (
              <option key={acc.id} value={acc.id}>
                {acc.name}
                {acc.isArchived ? ' (Archived)' : ''}
              </option>
            ))}
          </select>

          {/* Category Filter */}
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter by category"
            className="rounded-lg border border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#09090b] px-2.5 py-1.5 text-xs text-zinc-800 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
          >
            <option value="">All Categories</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200 px-2 py-1"
            >
              Reset
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-zinc-100 dark:border-zinc-800/70">
          {/* Date Presets */}
          <div className="flex flex-wrap items-center gap-1">
            {DATE_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setDatePreset(p.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  datePreset === p.id
                    ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900'
                    : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/70'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* Type Pills */}
          <div className="flex flex-wrap items-center gap-1">
            {TYPE_FILTERS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTypeFilter(t.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  typeFilter === t.id
                    ? 'bg-indigo-600/15 text-indigo-600 dark:text-indigo-400 border border-indigo-500/30'
                    : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800/60 border border-transparent'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Summary Bar */}
      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#111114] px-4 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
            Outflow
          </div>
          <div className="mt-1 text-base font-semibold tabular-nums text-rose-600 dark:text-rose-400">
            {formatMoney(summary.outflow, symbol, locale)}
          </div>
        </div>
        <div className="rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#111114] px-4 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
            Inflow
          </div>
          <div className="mt-1 text-base font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
            {formatMoney(summary.inflow, symbol, locale)}
          </div>
        </div>
        <div className="rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#111114] px-4 py-3">
          <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
            Net ({transactions.length} {transactions.length === 1 ? 'entry' : 'entries'})
          </div>
          <div
            className={`mt-1 text-base font-semibold tabular-nums ${
              summary.net >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {formatMoney(summary.net, symbol, locale, { signed: true })}
          </div>
        </div>
      </div>

      {/* Date-grouped Transaction List */}
      {fetching && transactions.length === 0 ? (
        <div className="rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#111114] p-8 text-center text-xs text-zinc-500">
          Loading ledger...
        </div>
      ) : groupedByDate.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-300 dark:border-zinc-800 bg-white/50 dark:bg-[#111114]/60 p-10 text-center space-y-3">
          <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200">
            No transactions match these filters
          </p>
          <p className="text-xs text-zinc-500">
            Try switching to All Time, clearing your search, or logging a new entry.
          </p>
          <div className="flex items-center justify-center gap-2 pt-1">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="rounded-lg border border-zinc-200 dark:border-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                Reset Filters
              </button>
            )}
            <button
              type="button"
              onClick={handleOpenCreate}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-xs font-medium text-white"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Manual Entry</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {groupedByDate.map((group) => (
            <div
              key={group.date}
              className="overflow-hidden rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#111114]"
            >
              <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800/80 bg-zinc-50/80 dark:bg-[#18181b]/70 px-4 py-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                    {formatDateShort(group.date)}
                  </span>
                  <span className="text-[11px] tabular-nums text-zinc-400">{group.date}</span>
                </div>
                {group.spentPaise > 0 && (
                  <span className="text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                    Spent:{' '}
                    <span className="font-medium text-zinc-700 dark:text-zinc-300">
                      {formatMoney(group.spentPaise, symbol, locale)}
                    </span>
                  </span>
                )}
              </div>

              <div className="divide-y divide-zinc-100 dark:divide-zinc-800/60">
                {group.items.map((tx) => {
                  const isExpense = tx.type === 'expense';
                  const isIncome = tx.type === 'income';
                  const isTransfer = tx.type === 'transfer';
                  const isAdjustment = tx.type === 'adjustment';

                  const amountDisplay = isExpense
                    ? `-${formatMoney(tx.amountPaise, symbol, locale)}`
                    : isIncome
                    ? `+${formatMoney(tx.amountPaise, symbol, locale)}`
                    : isAdjustment
                    ? formatMoney(tx.amountPaise, symbol, locale, { signed: true })
                    : formatMoney(tx.amountPaise, symbol, locale);

                  const amountColor = isExpense
                    ? 'text-rose-600 dark:text-rose-400'
                    : isIncome
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : isTransfer
                    ? 'text-sky-600 dark:text-sky-400'
                    : 'text-amber-600 dark:text-amber-400';

                  return (
                    <div
                      key={tx.id}
                      onClick={() => handleOpenEdit(tx)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleOpenEdit(tx);
                        }
                      }}
                      className="group flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-zinc-50 dark:hover:bg-zinc-900/60 cursor-pointer transition-colors"
                    >
                      <div className="min-w-0 flex-1 flex items-center gap-3">
                        {/* Category or Type Pill */}
                        {isTransfer ? (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-sky-500/25 bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-medium text-sky-600 dark:text-sky-400">
                            Transfer
                          </span>
                        ) : isAdjustment ? (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-500/25 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-600 dark:text-amber-400">
                            Reconcile
                          </span>
                        ) : (
                          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-2.5 py-0.5 text-[11px] font-medium text-zinc-700 dark:text-zinc-300">
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: tx.categoryColor ?? '#71717a' }}
                            />
                            <span className="max-w-[120px] truncate">
                              {tx.categoryName ?? 'Uncategorized'}
                            </span>
                          </span>
                        )}

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">
                              {tx.description}
                            </span>
                            {tx.merchant && (
                              <span className="hidden sm:inline truncate text-xs text-zinc-400 dark:text-zinc-500">
                                · {tx.merchant}
                              </span>
                            )}
                          </div>
                          {tx.notes && (
                            <p className="truncate text-[11px] text-zinc-500">{tx.notes}</p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        {/* Account / Transfer Arrow */}
                        <div className="hidden md:flex items-center gap-1 text-xs text-zinc-500 dark:text-zinc-400">
                          <span>{tx.accountName}</span>
                          {isTransfer && tx.toAccountName && (
                            <>
                              <ArrowRight className="h-3 w-3 text-zinc-400" />
                              <span>{tx.toAccountName}</span>
                            </>
                          )}
                        </div>

                        <div className={`text-sm font-semibold tabular-nums text-right min-w-[90px] ${amountColor}`}>
                          {amountDisplay}
                        </div>

                        <button
                          type="button"
                          onClick={(e) => handleQuickDelete(e, tx)}
                          title="Delete transaction"
                          aria-label={`Delete ${tx.description}`}
                          className="opacity-0 group-hover:opacity-100 focus:opacity-100 rounded-md p-1.5 text-zinc-400 hover:text-rose-500 hover:bg-rose-500/10 transition-all"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      <TransactionModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        transaction={editingTx}
      />
    </div>
  );
};
