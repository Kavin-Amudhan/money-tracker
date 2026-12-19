import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowLeftRight,
  Camera,
  Check,
  Pencil,
  Plus,
  RefreshCw,
  Scale,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { useApp } from '../state/AppContext';
import { api } from '../lib/api';
import { Modal } from '../components/ui/Modal';
import { AccountIcon } from '../components/ui/AccountIcon';
import { ReconcileModal } from '../components/ReconcileModal';
import { TransferModal } from '../components/TransferModal';
import { HoldingModal } from '../components/HoldingModal';
import type {
  AccountType,
  AccountWithBalance,
  InvestmentAssetType,
  InvestmentHolding,
} from '../shared/types';
import { formatMoney, parseRupeesToPaise } from '../shared/format';

const ACCOUNT_TYPE_OPTIONS: Array<{ value: AccountType; label: string; defaultIcon: string }> = [
  { value: 'upi_bank', label: 'UPI / Bank', defaultIcon: 'landmark' },
  { value: 'cash', label: 'Cash', defaultIcon: 'banknote' },
  { value: 'savings', label: 'Savings', defaultIcon: 'piggy-bank' },
  { value: 'card', label: 'Card', defaultIcon: 'credit-card' },
  { value: 'wallet', label: 'Wallet', defaultIcon: 'wallet' },
  { value: 'other', label: 'Other', defaultIcon: 'coins' },
];

const COLOR_SWATCHES = [
  '#6366f1',
  '#10b981',
  '#0ea5e9',
  '#f59e0b',
  '#f43f5e',
  '#8b5cf6',
  '#14b8a6',
  '#71717a',
];

const ICON_OPTIONS = [
  { value: 'landmark', label: 'Bank / UPI' },
  { value: 'banknote', label: 'Cash' },
  { value: 'piggy-bank', label: 'Savings' },
  { value: 'credit-card', label: 'Card' },
  { value: 'wallet', label: 'Wallet' },
  { value: 'coins', label: 'Coins' },
];

function typeLabel(type: AccountType): string {
  return ACCOUNT_TYPE_OPTIONS.find((t) => t.value === type)?.label ?? type;
}

const ASSET_BADGES: Record<InvestmentAssetType, { label: string; className: string }> = {
  stock: {
    label: 'Stock',
    className: 'border-indigo-500/25 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400',
  },
  mutual_fund: {
    label: 'MF',
    className: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  },
  etf: {
    label: 'ETF',
    className: 'border-sky-500/25 bg-sky-500/10 text-sky-600 dark:text-sky-400',
  },
};

export const AccountsPage: React.FC = () => {
  const {
    accounts: activeFromContext,
    holdings,
    revision,
    settings,
    refreshAll,
    notify,
    openImportHoldings,
  } = useApp();
  const symbol = settings?.currencySymbol ?? '₹';
  const locale = settings?.locale ?? 'en-IN';

  const [showArchived, setShowArchived] = useState(false);
  const [allAccounts, setAllAccounts] = useState<AccountWithBalance[]>([]);
  const [refreshingPrices, setRefreshingPrices] = useState(false);
  const [holdingModalOpen, setHoldingModalOpen] = useState(false);
  const [editingHolding, setEditingHolding] = useState<InvestmentHolding | null>(null);
  const [confirmDeleteHoldingId, setConfirmDeleteHoldingId] = useState<string | null>(null);
  const [deletingHoldingId, setDeletingHoldingId] = useState<string | null>(null);

  const [reconcileTarget, setReconcileTarget] = useState<AccountWithBalance | null>(null);
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferFromId, setTransferFromId] = useState<string | undefined>(undefined);

  // Add / Edit Account Modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<AccountWithBalance | null>(null);
  const [name, setName] = useState('');
  const [type, setType] = useState<AccountType>('upi_bank');
  const [openingBalanceStr, setOpeningBalanceStr] = useState('0');
  const [color, setColor] = useState('#6366f1');
  const [icon, setIcon] = useState('landmark');
  const [isDefault, setIsDefault] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const loadAllAccounts = useCallback(async () => {
    try {
      const list = await api.accounts.list(true);
      setAllAccounts(list);
    } catch {
      // Fallback to context accounts if list(true) fails
      setAllAccounts(activeFromContext);
    }
  }, [activeFromContext]);

  useEffect(() => {
    void loadAllAccounts();
  }, [loadAllAccounts, revision]);

  const activeAccounts = useMemo(
    () => allAccounts.filter((a) => !a.isArchived),
    [allAccounts]
  );
  const archivedAccounts = useMemo(
    () => allAccounts.filter((a) => a.isArchived),
    [allAccounts]
  );

  const totalLiquidPaise = useMemo(
    () => activeAccounts.reduce((sum, a) => sum + a.currentBalancePaise, 0),
    [activeAccounts]
  );

  const portfolioSummary = useMemo(() => {
    let totalValue = 0;
    let totalInvested = 0;
    let stocksVal = 0;
    let mfVal = 0;
    let etfVal = 0;
    for (const h of holdings) {
      totalValue += h.currentValuePaise;
      totalInvested += h.investedPaise;
      if (h.assetType === 'stock') stocksVal += h.currentValuePaise;
      else if (h.assetType === 'mutual_fund') mfVal += h.currentValuePaise;
      else etfVal += h.currentValuePaise;
    }
    const pnl = totalValue - totalInvested;
    const pnlPct = totalInvested > 0 ? (pnl / totalInvested) * 100 : 0;
    const denom = totalValue > 0 ? totalValue : 1;
    const sortedHoldings = holdings
      .slice()
      .sort((a, b) => b.currentValuePaise - a.currentValuePaise);
    return {
      totalValue,
      totalInvested,
      pnl,
      pnlPct,
      stockPct: totalValue > 0 ? (stocksVal / denom) * 100 : 0,
      mfPct: totalValue > 0 ? (mfVal / denom) * 100 : 0,
      etfPct: totalValue > 0 ? (etfVal / denom) * 100 : 0,
      sortedHoldings,
    };
  }, [holdings]);

  const handleDeleteHolding = async (h: InvestmentHolding) => {
    if (deletingHoldingId) return;
    if (confirmDeleteHoldingId !== h.id) {
      setConfirmDeleteHoldingId(h.id);
      return;
    }
    setDeletingHoldingId(h.id);
    try {
      await api.investments.delete(h.id);
      setConfirmDeleteHoldingId(null);
      await refreshAll();
      notify(`Deleted "${h.name}"`, { type: 'info' });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to delete holding', { type: 'error' });
    } finally {
      setDeletingHoldingId(null);
    }
  };

  const handleRefreshPrices = async () => {
    if (refreshingPrices || holdings.length === 0) return;
    setRefreshingPrices(true);
    try {
      const res = await api.investments.refreshPrices();
      await refreshAll();
      notify(
        res.failedCount > 0
          ? `Updated ${res.updatedCount}; ${res.failedCount} failed, ${res.skippedCount} skipped`
          : `Updated ${res.updatedCount} ${res.updatedCount === 1 ? 'price' : 'prices'}`,
        { type: res.failedCount > 0 && res.updatedCount === 0 ? 'error' : 'success' }
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to refresh prices', { type: 'error' });
    } finally {
      setRefreshingPrices(false);
    }
  };

  const openCreateModal = () => {
    setEditingAccount(null);
    setName('');
    setType('upi_bank');
    setOpeningBalanceStr('0');
    setColor('#6366f1');
    setIcon('landmark');
    setIsDefault(false);
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (acc: AccountWithBalance) => {
    setEditingAccount(acc);
    setName(acc.name);
    setType(acc.type);
    setOpeningBalanceStr((acc.openingBalancePaise / 100).toString());
    setColor(acc.color || '#6366f1');
    setIcon(acc.icon || 'landmark');
    setIsDefault(acc.isDefault);
    setFormError(null);
    setFormOpen(true);
  };

  const handleTypeSelect = (nextType: AccountType) => {
    setType(nextType);
    if (!editingAccount) {
      const found = ACCOUNT_TYPE_OPTIONS.find((t) => t.value === nextType);
      if (found) setIcon(found.defaultIcon);
    }
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setFormError(null);
    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError('Account name is required.');
      return;
    }

    const cleanedBal = (openingBalanceStr.replace(/[₹$€£,\s]/g, '').trim()) || '0';
    if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(cleanedBal)) {
      setFormError('Enter a valid opening balance.');
      return;
    }
    const openingBalancePaise = parseRupeesToPaise(cleanedBal);

    setSubmitting(true);
    try {
      if (editingAccount) {
        await api.accounts.update({
          id: editingAccount.id,
          name: trimmedName,
          type,
          openingBalancePaise,
          color,
          icon,
          isDefault,
        });
        notify(`Updated "${trimmedName}"`, { type: 'success' });
      } else {
        await api.accounts.create({
          name: trimmedName,
          type,
          openingBalancePaise,
          color,
          icon,
          isDefault,
        });
        notify(`Added "${trimmedName}"`, { type: 'success' });
      }
      await refreshAll();
      await loadAllAccounts();
      setFormOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save account';
      setFormError(msg);
      notify(msg, { type: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleArchive = async (acc: AccountWithBalance) => {
    if (activeAccounts.length <= 1 && !acc.isArchived) {
      notify('You need at least one active account.', { type: 'error' });
      return;
    }
    try {
      await api.accounts.archive(acc.id);
      await refreshAll();
      await loadAllAccounts();
      notify(`Archived "${acc.name}"`, {
        type: 'info',
        actionLabel: 'Restore',
        onAction: async () => {
          await api.accounts.update({ id: acc.id, isArchived: false });
          await refreshAll();
          await loadAllAccounts();
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to archive account';
      notify(msg, { type: 'error' });
    }
  };

  const handleRestore = async (acc: AccountWithBalance) => {
    try {
      await api.accounts.update({ id: acc.id, isArchived: false });
      await refreshAll();
      await loadAllAccounts();
      notify(`Restored "${acc.name}"`, { type: 'success' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to restore account';
      notify(msg, { type: 'error' });
    }
  };

  const inputClass =
    'w-full rounded-lg border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#09090b] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500';
  const labelClass = 'block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1.5';

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            Accounts
          </h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Total across {activeAccounts.length} active{' '}
            {activeAccounts.length === 1 ? 'account' : 'accounts'}:{' '}
            <span className="font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
              {formatMoney(totalLiquidPaise, symbol, locale)}
            </span>
          </p>
        </div>

        <div className="flex items-center gap-2">
          {archivedAccounts.length > 0 && (
            <button
              type="button"
              onClick={() => setShowArchived((v) => !v)}
              className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                showArchived
                  ? 'border-indigo-500/40 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400'
                  : 'border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#111114] text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              {showArchived ? 'Hide Archived' : `Show Archived (${archivedAccounts.length})`}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setTransferFromId(undefined);
              setTransferOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#111114] hover:bg-zinc-50 dark:hover:bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-colors"
          >
            <ArrowLeftRight className="h-3.5 w-3.5 text-sky-500" />
            <span>Transfer</span>
          </button>

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3.5 py-2 text-xs font-medium text-white transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Account</span>
          </button>
        </div>
      </div>

      {/* Active Accounts Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {activeAccounts.map((acc) => (
          <div
            key={acc.id}
            className="group relative flex flex-col justify-between rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#111114] p-4 transition-colors hover:border-zinc-300 dark:hover:border-zinc-700"
          >
            <div>
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-zinc-200/70 dark:border-zinc-800"
                    style={{ backgroundColor: `${acc.color}1a`, color: acc.color }}
                  >
                    <AccountIcon type={acc.type} className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h3 className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        {acc.name}
                      </h3>
                      {acc.isDefault && (
                        <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-medium text-indigo-600 dark:text-indigo-400">
                          Default
                        </span>
                      )}
                    </div>
                    <span className="inline-block mt-0.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-1.5 py-0.5 text-[10px] font-medium text-zinc-500 dark:text-zinc-400">
                      {typeLabel(acc.type)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-4">
                <div className="text-[11px] uppercase tracking-wider text-zinc-500">
                  Current Balance
                </div>
                <div
                  className={`mt-0.5 text-2xl font-semibold tracking-tight tabular-nums ${
                    acc.currentBalancePaise < 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-zinc-900 dark:text-zinc-100'
                  }`}
                >
                  {formatMoney(acc.currentBalancePaise, symbol, locale)}
                </div>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg border border-zinc-100 dark:border-zinc-800/80 bg-zinc-50/70 dark:bg-[#09090b]/70 p-2.5">
                <div>
                  <div className="text-[10px] text-zinc-500">Month Inflow</div>
                  <div className="text-xs font-medium tabular-nums text-emerald-600 dark:text-emerald-400">
                    +{formatMoney(acc.monthInflowPaise, symbol, locale)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-zinc-500">Month Outflow</div>
                  <div className="text-xs font-medium tabular-nums text-rose-600 dark:text-rose-400">
                    -{formatMoney(acc.monthOutflowPaise, symbol, locale)}
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-1.5 pt-3 border-t border-zinc-100 dark:border-zinc-800/80">
              <button
                type="button"
                onClick={() => setReconcileTarget(acc)}
                className="inline-flex items-center gap-1 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 px-2.5 py-1 text-[11px] font-medium text-zinc-700 dark:text-zinc-300 transition-colors"
              >
                <Scale className="h-3 w-3" />
                <span>Reconcile</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setTransferFromId(acc.id);
                  setTransferOpen(true);
                }}
                className="inline-flex items-center gap-1 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 px-2.5 py-1 text-[11px] font-medium text-zinc-700 dark:text-zinc-300 transition-colors"
              >
                <ArrowLeftRight className="h-3 w-3" />
                <span>Transfer</span>
              </button>

              <button
                type="button"
                onClick={() => openEditModal(acc)}
                className="inline-flex items-center gap-1 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 px-2.5 py-1 text-[11px] font-medium text-zinc-700 dark:text-zinc-300 transition-colors"
              >
                <Pencil className="h-3 w-3" />
                <span>Edit</span>
              </button>

              <button
                type="button"
                onClick={() => handleArchive(acc)}
                className="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-zinc-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors"
                title="Archive account"
              >
                <Archive className="h-3 w-3" />
                <span>Archive</span>
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Archived Accounts Section */}
      {showArchived && archivedAccounts.length > 0 && (
        <div className="space-y-3 pt-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Archived Accounts
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {archivedAccounts.map((acc) => (
              <div
                key={acc.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-zinc-300 dark:border-zinc-800 bg-zinc-50/70 dark:bg-[#111114]/50 p-4 opacity-80"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-zinc-200/70 dark:bg-zinc-800 text-zinc-500">
                    <AccountIcon type={acc.type} className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-zinc-700 dark:text-zinc-300">
                      {acc.name}
                    </div>
                    <div className="text-xs tabular-nums text-zinc-500">
                      {formatMoney(acc.currentBalancePaise, symbol, locale)} · {typeLabel(acc.type)}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleRestore(acc)}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 px-2.5 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 transition-colors"
                >
                  <ArchiveRestore className="h-3.5 w-3.5" />
                  <span>Restore</span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Groww Portfolio Spotlight */}
      <div className="rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#111114] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-500">
              <TrendingUp className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Groww Portfolio
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                {holdings.length > 0
                  ? `${holdings.length} ${holdings.length === 1 ? 'holding' : 'holdings'} · Invested ${formatMoney(portfolioSummary.totalInvested, symbol, locale)} · Current ${formatMoney(portfolioSummary.totalValue, symbol, locale)}`
                  : 'Scan a Groww screenshot to track stocks & mutual funds alongside liquid accounts'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openImportHoldings('screenshot')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-medium text-white transition-colors"
            >
              <Camera className="h-3.5 w-3.5" />
              <span>Scan Screenshot</span>
            </button>

            <button
              type="button"
              disabled={holdings.length === 0 || refreshingPrices}
              onClick={() => void handleRefreshPrices()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 transition-colors disabled:opacity-45"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-sky-500 ${refreshingPrices ? 'animate-spin' : ''}`}
              />
              <span>{refreshingPrices ? 'Refreshing...' : 'Refresh Prices'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setEditingHolding(null);
                setHoldingModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#09090b] hover:bg-zinc-50 dark:hover:bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Holding</span>
            </button>
          </div>
        </div>

        {holdings.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-300 dark:border-zinc-800 bg-zinc-50/60 dark:bg-[#09090b]/60 p-6 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
                No Groww holdings imported yet
              </p>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Snap your Groww Holdings (Win+Shift+S) and paste with Ctrl+V to track Net Worth and live NSE/AMFI prices.
              </p>
            </div>
            <button
              type="button"
              onClick={() => openImportHoldings('screenshot')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3.5 py-2 text-xs font-medium text-white transition-colors"
            >
              <Camera className="h-3.5 w-3.5" />
              <span>Scan Groww Screenshot</span>
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {/* Asset Mix Bar + P&L Pill */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex-1 min-w-[200px] space-y-1.5">
                <div className="h-2 w-full rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden flex">
                  {portfolioSummary.stockPct > 0 && (
                    <div
                      className="h-full bg-indigo-500"
                      style={{ width: `${portfolioSummary.stockPct}%` }}
                    />
                  )}
                  {portfolioSummary.mfPct > 0 && (
                    <div
                      className="h-full bg-emerald-500"
                      style={{ width: `${portfolioSummary.mfPct}%` }}
                    />
                  )}
                  {portfolioSummary.etfPct > 0 && (
                    <div
                      className="h-full bg-sky-500"
                      style={{ width: `${portfolioSummary.etfPct}%` }}
                    />
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-3 text-[11px] tabular-nums text-zinc-500 dark:text-zinc-400">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-indigo-500" />
                    Stocks {Math.round(portfolioSummary.stockPct)}%
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-emerald-500" />
                    Mutual Funds {Math.round(portfolioSummary.mfPct)}%
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-sky-500" />
                    ETFs {Math.round(portfolioSummary.etfPct)}%
                  </span>
                </div>
              </div>

              <div className="text-right tabular-nums">
                <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                  Total Returns
                </div>
                <div
                  className={`text-sm font-semibold ${
                    portfolioSummary.pnl >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {formatMoney(portfolioSummary.pnl, symbol, locale, { signed: true })} (
                  {portfolioSummary.pnl >= 0 ? '+' : ''}
                  {portfolioSummary.pnlPct.toFixed(2)}%)
                </div>
              </div>
            </div>

            {/* All Holdings */}
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800/70 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-[#09090b]/60">
              {portfolioSummary.sortedHoldings.map((h) => {
                const badge = ASSET_BADGES[h.assetType];
                const pnl = h.currentValuePaise - h.investedPaise;
                const pct = h.investedPaise > 0 ? (pnl / h.investedPaise) * 100 : 0;
                const unitLabel = h.assetType === 'mutual_fund' ? 'units' : 'shares';
                const isConfirmingDelete = confirmDeleteHoldingId === h.id;
                return (
                  <div
                    key={h.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium text-zinc-900 dark:text-zinc-100 truncate">
                          {h.name}
                        </span>
                        <span
                          className={`inline-flex items-center rounded-full border px-1.5 py-0.5 text-[10px] font-medium ${badge.className}`}
                        >
                          {badge.label}
                        </span>
                        {h.symbol && (
                          <span className="rounded border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-500">
                            {h.symbol}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[11px] tabular-nums text-zinc-500">
                        {h.quantity > 0 ? `${h.quantity} ${unitLabel}` : 'Lump-sum'}
                        {h.currentPricePaise > 0
                          ? ` · LTP ${formatMoney(h.currentPricePaise, symbol, locale)}`
                          : ''}
                        {h.dayChangePct !== null && h.dayChangePct !== undefined && (
                          <span
                            className={`ml-1.5 font-medium ${
                              h.dayChangePct >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            ({h.dayChangePct >= 0 ? '+' : ''}
                            {h.dayChangePct.toFixed(2)}%)
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right tabular-nums">
                        <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                          {formatMoney(h.currentValuePaise, symbol, locale)}
                        </div>
                        <div
                          className={`text-[11px] font-medium ${
                            pnl >= 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {formatMoney(pnl, symbol, locale, { signed: true })} ({pct >= 0 ? '+' : ''}
                          {pct.toFixed(2)}%)
                        </div>
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingHolding(h);
                            setHoldingModalOpen(true);
                          }}
                          title={`Edit ${h.name}`}
                          aria-label={`Edit ${h.name}`}
                          className="rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 p-1.5 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteHolding(h)}
                          onBlur={() => {
                            if (isConfirmingDelete) setConfirmDeleteHoldingId(null);
                          }}
                          title={isConfirmingDelete ? 'Click again to delete' : `Delete ${h.name}`}
                          aria-label={`Delete ${h.name}`}
                          className={`inline-flex items-center gap-1 rounded-md px-1.5 py-1.5 text-[10px] font-medium transition-colors ${
                            isConfirmingDelete
                              ? 'bg-rose-600 text-white'
                              : 'border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-zinc-400 hover:text-rose-500 hover:border-rose-500/30'
                          }`}
                        >
                          <Trash2 className="h-3 w-3" />
                          {isConfirmingDelete && <span>Confirm</span>}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Add / Edit Account Modal */}
      <Modal
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingAccount ? 'Edit Account' : 'Add Account'}
        subtitle={
          editingAccount
            ? 'Update account label, opening balance, or appearance'
            : 'Track another bank account, cash wallet, or card'
        }
        size="md"
      >
        <form onSubmit={handleSaveAccount} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>Account Name</label>
              <input
                type="text"
                autoFocus
                data-autofocus
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., HDFC UPI, Wallet Cash"
                className={inputClass}
              />
            </div>

            <div>
              <label className={labelClass}>Account Type</label>
              <select
                value={type}
                onChange={(e) => handleTypeSelect(e.target.value as AccountType)}
                className={inputClass}
              >
                {ACCOUNT_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>Opening Balance ({symbol})</label>
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-zinc-500">
                  {symbol}
                </span>
                <input
                  type="number"
                  step="0.01"
                  value={openingBalanceStr}
                  onChange={(e) => setOpeningBalanceStr(e.target.value)}
                  className={`${inputClass} pl-7 tabular-nums`}
                />
              </div>
            </div>

            <div>
              <label className={labelClass}>Icon</label>
              <select
                value={icon}
                onChange={(e) => setIcon(e.target.value)}
                className={inputClass}
              >
                {ICON_OPTIONS.map((ic) => (
                  <option key={ic.value} value={ic.value}>
                    {ic.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className={labelClass}>Accent Color</label>
            <div className="flex flex-wrap items-center gap-2">
              {COLOR_SWATCHES.map((swatch) => (
                <button
                  key={swatch}
                  type="button"
                  onClick={() => setColor(swatch)}
                  className={`flex h-7 w-7 items-center justify-center rounded-full border-2 transition-transform ${
                    color === swatch
                      ? 'scale-110 border-zinc-900 dark:border-white'
                      : 'border-transparent hover:scale-105'
                  }`}
                  style={{ backgroundColor: swatch }}
                  aria-label={`Color ${swatch}`}
                >
                  {color === swatch && <Check className="h-3.5 w-3.5 text-white" />}
                </button>
              ))}
            </div>
          </div>

          <label className="flex items-center gap-2.5 cursor-pointer select-none rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 px-3 py-2.5">
            <input
              type="checkbox"
              checked={isDefault}
              onChange={(e) => setIsDefault(e.target.checked)}
              className="h-4 w-4 rounded border-zinc-300 text-indigo-600 focus:ring-indigo-500"
            />
            <div>
              <div className="text-xs font-medium text-zinc-900 dark:text-zinc-100">
                Set as default account
              </div>
              <div className="text-[11px] text-zinc-500">
                Used as the fallback account for Quick Dump and new expenses
              </div>
            </div>
          </label>

          {formError && (
            <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
              {formError}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              disabled={submitting}
              className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-xs font-medium text-white transition-colors disabled:opacity-50"
            >
              {submitting ? 'Saving...' : editingAccount ? 'Save Changes' : 'Create Account'}
            </button>
          </div>
        </form>
      </Modal>

      <ReconcileModal
        isOpen={Boolean(reconcileTarget)}
        onClose={() => setReconcileTarget(null)}
        account={reconcileTarget}
      />

      <TransferModal
        isOpen={transferOpen}
        onClose={() => setTransferOpen(false)}
        defaultFromAccountId={transferFromId}
      />

      <HoldingModal
        isOpen={holdingModalOpen}
        onClose={() => {
          setHoldingModalOpen(false);
          setEditingHolding(null);
        }}
        holding={editingHolding}
      />
    </div>
  );
};
