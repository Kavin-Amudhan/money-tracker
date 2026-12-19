import React, { useMemo, useState } from 'react';
import {
  Camera,
  ClipboardPaste,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import { useApp } from '../state/AppContext';
import { api } from '../lib/api';
import { HoldingModal } from '../components/HoldingModal';
import type { InvestmentAssetType, InvestmentHolding } from '../shared/types';
import { formatMoney } from '../shared/format';

type AssetFilter = 'all' | InvestmentAssetType;
type SortOption = 'value_desc' | 'pnl_pct_desc' | 'pnl_abs_desc' | 'invested_desc' | 'name_asc';

const ASSET_FILTER_PILLS: Array<{ id: AssetFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'stock', label: 'Stocks' },
  { id: 'mutual_fund', label: 'Mutual Funds' },
  { id: 'etf', label: 'ETFs' },
];

const ASSET_BADGE_MAP: Record<InvestmentAssetType, { label: string; className: string }> = {
  stock: {
    label: 'Stock',
    className: 'border-indigo-500/25 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400',
  },
  mutual_fund: {
    label: 'Mutual Fund',
    className: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  },
  etf: {
    label: 'ETF',
    className: 'border-sky-500/25 bg-sky-500/10 text-sky-600 dark:text-sky-400',
  },
};

function pnlPct(h: InvestmentHolding): number {
  if (h.investedPaise <= 0) return 0;
  return ((h.currentValuePaise - h.investedPaise) / h.investedPaise) * 100;
}

function formatQty(qty: number): string {
  if (!Number.isFinite(qty) || qty <= 0) return '—';
  return Number.isInteger(qty) ? qty.toString() : qty.toFixed(3).replace(/\.?0+$/, '');
}

function formatSyncTimestamp(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleString('en-IN', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const InvestmentsPage: React.FC = () => {
  const { holdings, settings, refreshAll, notify, openImportHoldings } = useApp();
  const symbolChar = settings?.currencySymbol ?? '₹';
  const locale = settings?.locale ?? 'en-IN';

  const [assetFilter, setAssetFilter] = useState<AssetFilter>('all');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('value_desc');

  const [holdingModalOpen, setHoldingModalOpen] = useState(false);
  const [editingHolding, setEditingHolding] = useState<InvestmentHolding | null>(null);

  const [refreshingAll, setRefreshingAll] = useState(false);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const kpis = useMemo(() => {
    let totalValue = 0;
    let totalInvested = 0;
    let stocksVal = 0;
    let mfVal = 0;
    let etfVal = 0;
    let dayReturnPaise = 0;
    let dayPrevValuePaise = 0;
    let hasDayChange = false;
    let latestUpdatedAt: string | null = null;

    for (const h of holdings) {
      totalValue += h.currentValuePaise;
      totalInvested += h.investedPaise;
      if (h.assetType === 'stock') stocksVal += h.currentValuePaise;
      else if (h.assetType === 'mutual_fund') mfVal += h.currentValuePaise;
      else etfVal += h.currentValuePaise;

      if (h.dayChangePct !== null && h.dayChangePct !== undefined && h.currentValuePaise > 0) {
        const divisor = 1 + h.dayChangePct / 100;
        if (divisor > 0) {
          hasDayChange = true;
          const prev = h.currentValuePaise / divisor;
          dayPrevValuePaise += prev;
          dayReturnPaise += h.currentValuePaise - prev;
        }
      }

      if (h.priceUpdatedAt && (!latestUpdatedAt || h.priceUpdatedAt > latestUpdatedAt)) {
        latestUpdatedAt = h.priceUpdatedAt;
      }
    }

    const totalPnl = totalValue - totalInvested;
    const totalPnlPct = totalInvested > 0 ? (totalPnl / totalInvested) * 100 : 0;
    const roundedDayReturnPaise = Math.round(dayReturnPaise);
    const dayReturnPct = dayPrevValuePaise > 0 ? (dayReturnPaise / dayPrevValuePaise) * 100 : 0;

    const denom = totalValue > 0 ? totalValue : 1;
    const stockPct = totalValue > 0 ? (stocksVal / denom) * 100 : 0;
    const mfPct = totalValue > 0 ? (mfVal / denom) * 100 : 0;
    const etfPct = totalValue > 0 ? (etfVal / denom) * 100 : 0;

    return {
      totalValue,
      totalInvested,
      totalPnl,
      totalPnlPct,
      hasDayChange,
      dayReturnPaise: roundedDayReturnPaise,
      dayReturnPct,
      stockPct,
      mfPct,
      etfPct,
      latestSyncLabel: formatSyncTimestamp(latestUpdatedAt),
    };
  }, [holdings]);

  const filteredHoldings = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = holdings.filter((h) => {
      if (assetFilter !== 'all' && h.assetType !== assetFilter) return false;
      if (q) {
        const hay = `${h.name} ${h.symbol ?? ''} ${h.isin ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return list.slice().sort((a, b) => {
      switch (sortBy) {
        case 'value_desc':
          return b.currentValuePaise - a.currentValuePaise;
        case 'pnl_pct_desc':
          return pnlPct(b) - pnlPct(a);
        case 'pnl_abs_desc':
          return b.currentValuePaise - b.investedPaise - (a.currentValuePaise - a.investedPaise);
        case 'invested_desc':
          return b.investedPaise - a.investedPaise;
        case 'name_asc':
          return a.name.localeCompare(b.name);
      }
    });
  }, [holdings, assetFilter, search, sortBy]);

  const handleRefreshAll = async () => {
    if (refreshingAll || holdings.length === 0) return;
    setRefreshingAll(true);
    try {
      const res = await api.investments.refreshPrices();
      await refreshAll();
      if (res.failedCount > 0) {
        notify(
          `Updated ${res.updatedCount} ${res.updatedCount === 1 ? 'holding' : 'holdings'}; ${res.failedCount} failed, ${res.skippedCount} skipped`,
          { type: res.updatedCount > 0 ? 'info' : 'error' }
        );
      } else {
        notify(
          `Updated ${res.updatedCount} ${res.updatedCount === 1 ? 'price' : 'prices'}${
            res.skippedCount > 0 ? ` (${res.skippedCount} skipped)` : ''
          }`,
          { type: 'success' }
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to refresh prices';
      notify(msg, { type: 'error' });
    } finally {
      setRefreshingAll(false);
    }
  };

  const handleRefreshOne = async (h: InvestmentHolding) => {
    if (refreshingId || refreshingAll) return;
    setRefreshingId(h.id);
    try {
      const res = await api.investments.refreshPrices([h.id]);
      await refreshAll();
      const item = res.results[0];
      if (item && item.ok) {
        notify(`Refreshed ${h.name}: ${item.message}`, { type: 'success' });
      } else {
        notify(item?.message ?? `Could not refresh ${h.name}`, { type: 'error' });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to refresh holding price';
      notify(msg, { type: 'error' });
    } finally {
      setRefreshingId(null);
    }
  };

  const handleDelete = async (h: InvestmentHolding) => {
    if (deletingId) return;
    if (confirmDeleteId !== h.id) {
      setConfirmDeleteId(h.id);
      return;
    }
    setDeletingId(h.id);
    try {
      await api.investments.delete(h.id);
      setConfirmDeleteId(null);
      await refreshAll();
      notify(`Deleted "${h.name}"`, { type: 'info' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to delete holding';
      notify(msg, { type: 'error' });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            Groww Portfolio
          </h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
            {holdings.length} {holdings.length === 1 ? 'holding' : 'holdings'}
            {kpis.latestSyncLabel ? ` · Last price sync: ${kpis.latestSyncLabel}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openImportHoldings('screenshot')}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3.5 py-2 text-xs font-medium text-white transition-colors"
          >
            <Camera className="h-3.5 w-3.5" />
            <span>Scan Screenshot</span>
            <kbd className="hidden sm:inline-block rounded border border-emerald-400/40 bg-emerald-700/60 px-1.5 py-0.5 text-[10px] font-mono text-emerald-100">
              Ctrl+I
            </kbd>
          </button>

          <button
            type="button"
            disabled={holdings.length === 0 || refreshingAll}
            onClick={() => void handleRefreshAll()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#111114] hover:bg-zinc-50 dark:hover:bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-colors disabled:opacity-45"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-sky-500 ${refreshingAll ? 'animate-spin' : ''}`} />
            <span>{refreshingAll ? 'Refreshing...' : 'Refresh Live Prices'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setEditingHolding(null);
              setHoldingModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#111114] hover:bg-zinc-50 dark:hover:bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Holding</span>
          </button>
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#111114] p-4">
          <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Current Value</div>
          <div className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-zinc-900 dark:text-zinc-100">
            {formatMoney(kpis.totalValue, symbolChar, locale)}
          </div>
          <p className="mt-1 text-[11px] text-zinc-500 tabular-nums">
            {holdings.length} {holdings.length === 1 ? 'holding' : 'holdings'} tracked
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#111114] p-4">
          <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Invested Value</div>
          <div className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-zinc-900 dark:text-zinc-100">
            {formatMoney(kpis.totalInvested, symbolChar, locale)}
          </div>
          <p className="mt-1 text-[11px] text-zinc-500 tabular-nums">
            Total cost basis
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#111114] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Total Returns</span>
            {kpis.totalPnl >= 0 ? (
              <TrendingUp className="h-3.5 w-3.5 text-emerald-500" />
            ) : (
              <TrendingDown className="h-3.5 w-3.5 text-rose-500" />
            )}
          </div>
          <div
            className={`mt-2 text-2xl font-semibold tracking-tight tabular-nums ${
              kpis.totalPnl >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {formatMoney(kpis.totalPnl, symbolChar, locale, { signed: true })}
          </div>
          <p
            className={`mt-1 text-[11px] font-medium tabular-nums ${
              kpis.totalPnl >= 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-rose-600 dark:text-rose-400'
            }`}
          >
            {kpis.totalPnl >= 0 ? '+' : ''}
            {kpis.totalPnlPct.toFixed(2)}% overall
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#111114] p-4 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                1D Returns &amp; Mix
              </span>
            </div>
            {kpis.hasDayChange ? (
              <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
                <span
                  className={`text-lg font-semibold ${
                    kpis.dayReturnPaise >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {formatMoney(kpis.dayReturnPaise, symbolChar, locale, { signed: true })}
                </span>
                <span
                  className={`text-[11px] font-medium ${
                    kpis.dayReturnPct >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  ({kpis.dayReturnPct >= 0 ? '+' : ''}
                  {kpis.dayReturnPct.toFixed(2)}%)
                </span>
              </div>
            ) : (
              <div className="mt-1.5 text-xs text-zinc-500">Refresh prices for 1D change</div>
            )}
          </div>

          <div className="mt-2.5 space-y-1.5">
            <div className="h-2 w-full rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden flex">
              {kpis.stockPct > 0 && (
                <div
                  className="h-full bg-indigo-500"
                  style={{ width: `${kpis.stockPct}%` }}
                  title={`Stocks ${Math.round(kpis.stockPct)}%`}
                />
              )}
              {kpis.mfPct > 0 && (
                <div
                  className="h-full bg-emerald-500"
                  style={{ width: `${kpis.mfPct}%` }}
                  title={`Mutual Funds ${Math.round(kpis.mfPct)}%`}
                />
              )}
              {kpis.etfPct > 0 && (
                <div
                  className="h-full bg-sky-500"
                  style={{ width: `${kpis.etfPct}%` }}
                  title={`ETFs ${Math.round(kpis.etfPct)}%`}
                />
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-2.5 text-[10px] tabular-nums text-zinc-500 dark:text-zinc-400">
              <span className="inline-flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full bg-indigo-500" />
                Stocks {Math.round(kpis.stockPct)}%
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                MF {Math.round(kpis.mfPct)}%
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full bg-sky-500" />
                ETF {Math.round(kpis.etfPct)}%
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Empty State or Filter + Table */}
      {holdings.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-300 dark:border-zinc-800 bg-white/60 dark:bg-[#111114]/70 p-10 text-center space-y-3">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-500">
            <Camera className="h-6 w-6" />
          </div>
          <div className="space-y-1 max-w-lg mx-auto">
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Snap your Groww holdings (<kbd className="rounded border border-zinc-300 dark:border-zinc-700 px-1.5 py-0.5 text-[10px] font-mono">Win+Shift+S</kbd>) and press{' '}
              <kbd className="rounded border border-zinc-300 dark:border-zinc-700 px-1.5 py-0.5 text-[10px] font-mono">Ctrl+V</kbd>
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Drop screenshots of your Groww Stocks or Mutual Funds, paste text/CSV, and refresh live NSE &amp; AMFI prices in 1 click.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => openImportHoldings('screenshot')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-xs font-medium text-white transition-colors"
            >
              <Camera className="h-3.5 w-3.5" />
              <span>Scan Groww Screenshot</span>
            </button>
            <button
              type="button"
              onClick={() => openImportHoldings('text')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 px-4 py-2 text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-colors"
            >
              <ClipboardPaste className="h-3.5 w-3.5 text-indigo-500" />
              <span>Paste Text / CSV</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingHolding(null);
                setHoldingModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 px-4 py-2 text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add Manually</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Filter & Sort Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#111114] p-3">
            <div className="flex flex-wrap items-center gap-1">
              {ASSET_FILTER_PILLS.map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setAssetFilter(pill.id)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    assetFilter === pill.id
                      ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900'
                      : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/70'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => openImportHoldings('text')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#09090b] hover:bg-zinc-100 dark:hover:bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 transition-colors"
              >
                <ClipboardPaste className="h-3.5 w-3.5 text-indigo-500" />
                <span>Paste Text / CSV</span>
              </button>

              <div className="relative min-w-[200px]">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search holding or symbol..."
                  className="w-full rounded-lg border border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#09090b] pl-8 pr-7 py-1.5 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                aria-label="Sort holdings"
                className="rounded-lg border border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#09090b] px-2.5 py-1.5 text-xs text-zinc-800 dark:text-zinc-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
              >
                <option value="value_desc">Value: High → Low</option>
                <option value="pnl_pct_desc">Returns %: High → Low</option>
                <option value="pnl_abs_desc">Returns ₹: High → Low</option>
                <option value="invested_desc">Invested: High → Low</option>
                <option value="name_asc">Name: A–Z</option>
              </select>
            </div>
          </div>

          {/* Groww-Style Holdings Table */}
          {filteredHoldings.length === 0 ? (
            <div className="rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#111114] p-8 text-center text-xs text-zinc-500">
              No holdings match your filter.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#111114]">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-zinc-100 dark:border-zinc-800/80 bg-zinc-50/80 dark:bg-[#18181b]/70 text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                    <th className="px-4 py-2.5">Holding</th>
                    <th className="px-3 py-2.5 text-right">Market Price (1D%)</th>
                    <th className="px-3 py-2.5 text-right">Returns (%)</th>
                    <th className="px-3 py-2.5 text-right">Current (Invested)</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70 text-xs">
                  {filteredHoldings.map((h) => {
                    const badge = ASSET_BADGE_MAP[h.assetType];
                    const pnl = h.currentValuePaise - h.investedPaise;
                    const pct = pnlPct(h);
                    const isPositive = pnl >= 0;
                    const isConfirmingDelete = confirmDeleteId === h.id;
                    const unitLabel = h.assetType === 'mutual_fund' ? 'units' : 'shares';

                    return (
                      <tr
                        key={h.id}
                        className="hover:bg-zinc-50/70 dark:hover:bg-zinc-900/50 transition-colors"
                      >
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                              {h.name}
                            </span>
                            <span
                              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium ${badge.className}`}
                            >
                              {badge.label}
                            </span>
                            {h.symbol && (
                              <span className="rounded border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
                                {h.symbol}
                              </span>
                            )}
                          </div>
                          <div className="mt-1 text-[11px] tabular-nums text-zinc-500 dark:text-zinc-400">
                            {h.quantity > 0 ? (
                              <>
                                {formatQty(h.quantity)} {unitLabel}
                                {h.avgBuyPricePaise > 0
                                  ? ` · Avg ${formatMoney(h.avgBuyPricePaise, symbolChar, locale)}`
                                  : ''}
                              </>
                            ) : (
                              'Lump-sum tracked'
                            )}
                          </div>
                        </td>

                        <td className="px-3 py-3 text-right tabular-nums">
                          <div className="font-medium text-zinc-900 dark:text-zinc-100">
                            {h.currentPricePaise > 0
                              ? formatMoney(h.currentPricePaise, symbolChar, locale)
                              : '—'}
                          </div>
                          {h.dayChangePct !== null && h.dayChangePct !== undefined && (
                            <div
                              className={`mt-0.5 text-[11px] font-medium tabular-nums ${
                                h.dayChangePct >= 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {h.dayChangePct >= 0 ? '+' : ''}
                              {h.dayChangePct.toFixed(2)}%
                            </div>
                          )}
                        </td>

                        <td className="px-3 py-3 text-right tabular-nums">
                          <div
                            className={`font-semibold ${
                              isPositive
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {formatMoney(pnl, symbolChar, locale, { signed: true })}
                          </div>
                          <div
                            className={`mt-0.5 text-[11px] ${
                              isPositive
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {isPositive ? '+' : ''}
                            {pct.toFixed(2)}%
                          </div>
                        </td>

                        <td className="px-3 py-3 text-right tabular-nums">
                          <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                            {formatMoney(h.currentValuePaise, symbolChar, locale)}
                          </div>
                          <div className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                            {formatMoney(h.investedPaise, symbolChar, locale)}
                          </div>
                        </td>

                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              disabled={refreshingAll || refreshingId === h.id}
                              onClick={() => void handleRefreshOne(h)}
                              title="Refresh live price"
                              aria-label={`Refresh ${h.name}`}
                              className="rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 p-1.5 text-zinc-600 dark:text-zinc-300 disabled:opacity-40 transition-colors"
                            >
                              <RefreshCw
                                className={`h-3.5 w-3.5 ${
                                  refreshingId === h.id ? 'animate-spin text-sky-500' : ''
                                }`}
                              />
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setEditingHolding(h);
                                setHoldingModalOpen(true);
                              }}
                              title="Edit holding"
                              aria-label={`Edit ${h.name}`}
                              className="rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 p-1.5 text-zinc-600 dark:text-zinc-300 transition-colors"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={() => void handleDelete(h)}
                              onBlur={() => {
                                if (isConfirmingDelete) setConfirmDeleteId(null);
                              }}
                              title={isConfirmingDelete ? 'Click again to delete' : 'Delete holding'}
                              aria-label={`Delete ${h.name}`}
                              className={`inline-flex items-center gap-1 rounded-md px-1.5 py-1.5 text-[11px] font-medium transition-colors ${
                                isConfirmingDelete
                                  ? 'bg-rose-600 text-white'
                                  : 'border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-400 hover:text-rose-500 hover:border-rose-500/30'
                              }`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              {isConfirmingDelete && <span>Confirm</span>}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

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
