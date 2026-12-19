import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Camera,
  Check,
  Flame,
  HandCoins,
  Landmark,
  Plus,
  RefreshCw,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { TransactionModal } from '../components/TransactionModal';
import { api } from '../lib/api';
import { formatDateShort, formatMoney } from '../shared/format';
import type { RecurringBillWithJoins, TransactionWithJoins } from '../shared/types';
import { useApp } from '../state/AppContext';

type ChartView = '30d' | '6m';

function formatShortDayTick(dateIso: string): string {
  const parts = dateIso.split('-');
  if (parts.length !== 3) return dateIso;
  const monthIdx = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[monthIdx] ?? parts[1]} ${day}`;
}

export function OverviewPage() {
  const {
    recurring,
    holdings,
    overview,
    settings,
    loading,
    revision,
    refreshAll,
    openQuickDump,
    openImportHoldings,
    navigateTo,
    notify,
  } = useApp();

  const [inlineInput, setInlineInput] = useState('');
  const [chartView, setChartView] = useState<ChartView>('30d');
  const [recentTx, setRecentTx] = useState<TransactionWithJoins[]>([]);
  const [payingBillId, setPayingBillId] = useState<string | null>(null);
  const [refreshingPrices, setRefreshingPrices] = useState(false);
  const [txModalOpen, setTxModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<TransactionWithJoins | null>(null);

  const symbol = settings?.currencySymbol ?? '₹';
  const locale = settings?.locale ?? 'en-IN';
  const isDark = (settings?.theme ?? 'dark') === 'dark';
  const debtsEnabled = settings?.enableDebts ?? true;

  const loadRecent = useCallback(async () => {
    try {
      const items = await api.transactions.list({ limit: 6 });
      setRecentTx(items);
    } catch {
      // handled at app level if bridge fails
    }
  }, []);

  useEffect(() => {
    void loadRecent();
  }, [loadRecent, revision]);

  const handleInlineDump = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inlineInput.trim();
    if (!trimmed) {
      openQuickDump('', false);
      return;
    }
    setInlineInput('');
    openQuickDump(trimmed, true);
  };

  const upcomingBills = useMemo(() => {
    return recurring
      .filter((b) => b.isActive)
      .slice()
      .sort((a, b) => a.daysUntilDue - b.daysUntilDue)
      .slice(0, 4);
  }, [recurring]);

  const handleLogPaid = async (bill: RecurringBillWithJoins) => {
    if (payingBillId) return;
    setPayingBillId(bill.id);
    try {
      await api.recurring.logPaid({ id: bill.id });
      await refreshAll();
      notify(`Logged ${bill.name} (${formatMoney(bill.amountPaise, symbol, locale)})`, {
        type: 'success',
      });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to log bill payment', {
        type: 'error',
      });
    } finally {
      setPayingBillId(null);
    }
  };

  const handleRefreshPrices = async () => {
    if (refreshingPrices || holdings.length === 0) return;
    setRefreshingPrices(true);
    try {
      const res = await api.investments.refreshPrices();
      await refreshAll();
      notify(
        `Updated ${res.updatedCount} holding${res.updatedCount === 1 ? '' : 's'}${
          res.failedCount > 0 ? ` (${res.failedCount} failed)` : ''
        }`,
        { type: res.failedCount > 0 && res.updatedCount === 0 ? 'error' : 'success' }
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to refresh prices', {
        type: 'error',
      });
    } finally {
      setRefreshingPrices(false);
    }
  };

  const totalBalance = overview?.totalBalancePaise ?? 0;
  const netAfterBills = overview?.netAfterBillsPaise ?? 0;
  const upcomingBillsCount = overview?.upcomingBillsCount ?? 0;
  const monthSpent = overview?.monthSpentPaise ?? 0;
  const prevMonthSpent = overview?.prevMonthSpentPaise ?? 0;
  const avg7d = overview?.avgDaily7dPaise ?? 0;
  const avg30d = overview?.avgDaily30dPaise ?? 0;

  const investmentsValue = overview?.investmentsValuePaise ?? 0;
  const investmentsInvested = overview?.investmentsInvestedPaise ?? 0;
  const investmentsPnl = overview?.investmentsPnlPaise ?? 0;
  const investmentsCount = overview?.investmentsCount ?? holdings.length;
  const netWorth = overview?.netWorthPaise ?? totalBalance + investmentsValue;
  const investmentsReturnPct =
    investmentsInvested > 0
      ? (investmentsPnl / investmentsInvested) * 100
      : null;

  const debtsOwedToMe = overview?.debtsOwedToMePaise ?? 0;
  const debtsIOwe = overview?.debtsIOwePaise ?? 0;
  const debtsNet = overview?.debtsNetPaise ?? 0;
  const debtsOpenCount = overview?.debtsOpenCount ?? 0;
  const debtsPeopleCount = overview?.debtsPeopleCount ?? 0;

  const netWorthSplit = useMemo(() => {
    const posLiquid = Math.max(0, totalBalance);
    const posGroww = Math.max(0, investmentsValue);
    const sum = posLiquid + posGroww;
    if (sum <= 0) return { liquidPct: 100, growwPct: 0 };
    const liquidPct = Math.round((posLiquid / sum) * 100);
    return { liquidPct, growwPct: 100 - liquidPct };
  }, [totalBalance, investmentsValue]);

  const spentDeltaPct = useMemo(() => {
    if (prevMonthSpent <= 0) return null;
    return Math.round(((monthSpent - prevMonthSpent) / prevMonthSpent) * 100);
  }, [monthSpent, prevMonthSpent]);

  const dailyData = overview?.dailyTrend ?? [];
  const monthlyData = overview?.monthlyTrend ?? [];
  const hasChartActivity = useMemo(() => {
    const data = chartView === '30d' ? dailyData : monthlyData;
    return data.some((d) => d.spentPaise > 0 || d.incomePaise > 0);
  }, [chartView, dailyData, monthlyData]);

  const gridStroke = isDark ? '#27272a' : '#e4e4e7';
  const tickFill = '#71717a';
  const tooltipBg = isDark ? '#18181b' : '#ffffff';
  const tooltipBorder = isDark ? '#27272a' : '#e4e4e7';
  const tooltipText = isDark ? '#f4f4f5' : '#18181b';

  if (loading && !overview) {
    return (
      <div className="p-6 max-w-6xl mx-auto space-y-5">
        <div className="h-11 rounded-xl bg-zinc-200/70 dark:bg-zinc-900 animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-28 rounded-xl bg-zinc-200/70 dark:bg-zinc-900 animate-pulse"
            />
          ))}
        </div>
        <div className="h-72 rounded-xl bg-zinc-200/70 dark:bg-zinc-900 animate-pulse" />
      </div>
    );
  }

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-5">
      {/* Top Action Strip: Quick Dump + Scan Groww Screenshot + Manual Entry */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center gap-2.5">
        <form
          onSubmit={handleInlineDump}
          className="flex-1 flex items-center gap-2 rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#111114] px-3.5 py-2 shadow-sm focus-within:border-sky-500/60 focus-within:ring-2 focus-within:ring-sky-500/20 transition-all"
        >
          <Sparkles className="w-4 h-4 text-sky-500 shrink-0" />
          <input
            type="text"
            value={inlineInput}
            onChange={(e) => setInlineInput(e.target.value)}
            placeholder='Quick dump: "45 chai cash, 280 swiggy on upi, withdrew 500 atm" — press Enter'
            className="flex-1 bg-transparent text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-600 focus:outline-none"
          />
          <button
            type="submit"
            className="shrink-0 rounded-md bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 px-2.5 py-1 text-xs font-semibold hover:opacity-90 transition-opacity"
          >
            {inlineInput.trim() ? 'Parse' : 'Open'}
          </button>
        </form>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => openImportHoldings('screenshot')}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white px-3.5 py-2 text-xs font-semibold shadow-sm transition-colors"
          >
            <Camera className="w-3.5 h-3.5" />
            Scan Groww Screenshot (Ctrl+I)
          </button>

          <button
            type="button"
            onClick={() => {
              setEditingTx(null);
              setTxModalOpen(true);
            }}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#18181b] hover:bg-zinc-50 dark:hover:bg-zinc-800/70 px-3 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-200 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Manual Entry
          </button>
        </div>
      </div>

      {/* 4 Equal-Weight Hero KPI cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* 1. Total Net Worth */}
        <div className="rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#18181b] p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span>Total Net Worth</span>
            <Landmark className="w-3.5 h-3.5 text-zinc-400" />
          </div>
          <div className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-zinc-900 dark:text-zinc-100">
            {formatMoney(netWorth, symbol, locale)}
          </div>
          <div className="mt-2.5 space-y-1.5">
            <div className="h-1.5 w-full rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden flex">
              <div
                className="h-full bg-sky-500 transition-all"
                style={{ width: `${netWorthSplit.liquidPct}%` }}
              />
              <div
                className="h-full bg-emerald-500 transition-all"
                style={{ width: `${netWorthSplit.growwPct}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
              <span>{netWorthSplit.liquidPct}% Liquid</span>
              <span>{netWorthSplit.growwPct}% Groww</span>
            </div>
          </div>
        </div>

        {/* 2. Liquid Cash & UPI */}
        <div className="rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#18181b] p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span>Liquid Cash &amp; UPI</span>
            <Wallet className="w-3.5 h-3.5 text-sky-500" />
          </div>
          <div className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-zinc-900 dark:text-zinc-100">
            {formatMoney(totalBalance, symbol, locale)}
          </div>
          <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
            <span className="truncate">
              Net after {upcomingBillsCount} {upcomingBillsCount === 1 ? 'bill' : 'bills'}:{' '}
              <strong
                className={
                  netAfterBills < 0
                    ? 'font-medium text-rose-600 dark:text-rose-400'
                    : 'font-medium text-zinc-700 dark:text-zinc-300'
                }
              >
                {formatMoney(netAfterBills, symbol, locale)}
              </strong>
            </span>
          </div>
        </div>

        {/* 3. Groww Portfolio */}
        <div className="rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#18181b] p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span>Groww Portfolio</span>
            <button
              type="button"
              disabled={refreshingPrices || holdings.length === 0}
              onClick={() => void handleRefreshPrices()}
              title="Refresh live AMFI/NSE prices"
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium border border-zinc-200 dark:border-[#27272a] text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 transition-colors"
            >
              <RefreshCw
                className={`w-2.5 h-2.5 ${refreshingPrices ? 'animate-spin' : ''}`}
              />
              Refresh
            </button>
          </div>
          <div className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-zinc-900 dark:text-zinc-100">
            {formatMoney(investmentsValue, symbol, locale)}
          </div>
          <div className="mt-2 flex items-center justify-between gap-2 text-[11px] tabular-nums">
            {investmentsCount > 0 ? (
              <span
                className={`font-medium ${
                  investmentsPnl >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {formatMoney(investmentsPnl, symbol, locale, { signed: true })}
                {investmentsReturnPct !== null
                  ? ` (${investmentsReturnPct >= 0 ? '+' : ''}${investmentsReturnPct.toFixed(2)}%)`
                  : ''}
              </span>
            ) : (
              <span className="text-zinc-500 dark:text-zinc-400">
                No holdings imported yet
              </span>
            )}
            <span className="text-zinc-400 dark:text-zinc-500 shrink-0">
              {investmentsCount} {investmentsCount === 1 ? 'asset' : 'assets'}
            </span>
          </div>
        </div>

        {/* 4. Spent This Month */}
        <div className="rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#18181b] p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
            <span>Spent This Month</span>
            {spentDeltaPct !== null && spentDeltaPct > 0 ? (
              <TrendingUp className="w-3.5 h-3.5 text-rose-500" />
            ) : (
              <TrendingDown className="w-3.5 h-3.5 text-emerald-500" />
            )}
          </div>
          <div className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-zinc-900 dark:text-zinc-100">
            {formatMoney(monthSpent, symbol, locale)}
          </div>
          <div className="mt-2 flex items-center justify-between gap-2 text-[11px] tabular-nums">
            <span className="inline-flex items-center gap-1 text-zinc-500 dark:text-zinc-400">
              <Flame className="w-3 h-3 text-amber-500 shrink-0" />
              {formatMoney(avg7d, symbol, locale)}/d (30d: {formatMoney(avg30d, symbol, locale)})
            </span>
            {spentDeltaPct !== null ? (
              <span
                className={`rounded px-1.5 py-0.5 font-medium shrink-0 ${
                  spentDeltaPct > 0
                    ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                    : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {spentDeltaPct > 0 ? `+${spentDeltaPct}%` : `${spentDeltaPct}%`}
              </span>
            ) : null}
          </div>
        </div>
      </div>

      {/* Optional Compact IOUs & Debts Strip */}
      {debtsEnabled && (
        <div className="rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#18181b] px-4 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-indigo-500/25 bg-indigo-500/10 text-indigo-500">
              <HandCoins className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  IOUs &amp; Debts
                </span>
                {debtsOpenCount > 0 ? (
                  <span className="rounded-full bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 text-[10px] font-medium tabular-nums text-zinc-600 dark:text-zinc-300">
                    {debtsOpenCount} open · {debtsPeopleCount}{' '}
                    {debtsPeopleCount === 1 ? 'person' : 'people'}
                  </span>
                ) : (
                  <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                    All settled
                  </span>
                )}
              </div>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                {debtsOpenCount > 0
                  ? debtsNet > 0
                    ? `Others owe you ${formatMoney(debtsNet, symbol, locale)} net`
                    : debtsNet < 0
                    ? `You owe ${formatMoney(Math.abs(debtsNet), symbol, locale)} net`
                    : 'Your owed & owing balances cancel out'
                  : 'Track split bills, loans, and repayments separately from cash'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-5 sm:gap-6 tabular-nums">
            <div className="text-left sm:text-right">
              <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                Owed to You
              </div>
              <div className="text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                {formatMoney(debtsOwedToMe, symbol, locale)}
              </div>
            </div>

            <div className="text-left sm:text-right">
              <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                You Owe
              </div>
              <div className="text-sm font-semibold text-rose-600 dark:text-rose-400">
                {formatMoney(debtsIOwe, symbol, locale)}
              </div>
            </div>

            <div className="text-left sm:text-right">
              <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                Net
              </div>
              <div
                className={`text-sm font-semibold ${
                  debtsNet >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {debtsNet === 0
                  ? formatMoney(0, symbol, locale)
                  : formatMoney(debtsNet, symbol, locale, { signed: true })}
              </div>
            </div>

            <button
              type="button"
              onClick={() => navigateTo('debts')}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#09090b] hover:bg-zinc-100 dark:hover:bg-zinc-800 px-2.5 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 transition-colors"
            >
              <span>Manage</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Middle grid: Chart + Category Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Cashflow chart */}
        <div className="lg:col-span-2 rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#18181b] p-4 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {chartView === '30d' ? '30-Day Cashflow' : '6-Month Cashflow'}
              </h3>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Spending vs income (transfers excluded)
              </p>
            </div>
            <div className="inline-flex rounded-lg border border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#09090b] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setChartView('30d')}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                  chartView === '30d'
                    ? 'bg-white dark:bg-[#18181b] text-zinc-900 dark:text-zinc-100 shadow-sm'
                    : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
                }`}
              >
                30 Days
              </button>
              <button
                type="button"
                onClick={() => setChartView('6m')}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                  chartView === '6m'
                    ? 'bg-white dark:bg-[#18181b] text-zinc-900 dark:text-zinc-100 shadow-sm'
                    : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
                }`}
              >
                6 Months
              </button>
            </div>
          </div>

          <div className="relative h-[235px] w-full">
            {!hasChartActivity ? (
              <div className="h-full flex items-center justify-center text-xs text-zinc-500 dark:text-zinc-400">
                No income or expense activity recorded in this period yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={220}>
                {chartView === '30d' ? (
                  <AreaChart
                    data={dailyData}
                    margin={{ top: 6, right: 8, left: 0, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="ctSpentGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#f43f5e" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="#f43f5e" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="ctIncomeGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10b981" stopOpacity={0.25} />
                        <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                    <XAxis
                      dataKey="date"
                      tickFormatter={formatShortDayTick}
                      tick={{ fill: tickFill, fontSize: 11 }}
                      axisLine={{ stroke: gridStroke }}
                      tickLine={false}
                      minTickGap={24}
                    />
                    <YAxis
                      tickFormatter={(v) => formatMoney(Number(v), symbol, locale, { compact: true })}
                      tick={{ fill: tickFill, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={54}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: tooltipBg,
                        borderColor: tooltipBorder,
                        borderRadius: '0.5rem',
                        color: tooltipText,
                        fontSize: '12px',
                      }}
                      labelFormatter={(label) => formatDateShort(String(label))}
                      formatter={(value, name) => [
                        formatMoney(Number(value ?? 0), symbol, locale),
                        name === 'spentPaise' ? 'Spent' : 'Income',
                      ]}
                    />
                    <Area
                      type="monotone"
                      dataKey="incomePaise"
                      stroke="#10b981"
                      strokeWidth={1.75}
                      fillOpacity={1}
                      fill="url(#ctIncomeGrad)"
                    />
                    <Area
                      type="monotone"
                      dataKey="spentPaise"
                      stroke="#f43f5e"
                      strokeWidth={1.75}
                      fillOpacity={1}
                      fill="url(#ctSpentGrad)"
                    />
                  </AreaChart>
                ) : (
                  <BarChart
                    data={monthlyData}
                    margin={{ top: 6, right: 8, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: tickFill, fontSize: 11 }}
                      axisLine={{ stroke: gridStroke }}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={(v) => formatMoney(Number(v), symbol, locale, { compact: true })}
                      tick={{ fill: tickFill, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={54}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: tooltipBg,
                        borderColor: tooltipBorder,
                        borderRadius: '0.5rem',
                        color: tooltipText,
                        fontSize: '12px',
                      }}
                      formatter={(value, name) => [
                        formatMoney(Number(value ?? 0), symbol, locale),
                        name === 'spentPaise' ? 'Spent' : 'Income',
                      ]}
                    />
                    <Bar dataKey="incomePaise" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={26} />
                    <Bar dataKey="spentPaise" fill="#f43f5e" radius={[4, 4, 0, 0]} maxBarSize={26} />
                  </BarChart>
                )}
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Top Categories */}
        <div className="rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#18181b] p-4 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <div>
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Top Categories
              </h3>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                This month&apos;s expense share
              </p>
            </div>
          </div>

          {overview && overview.categoryBreakdown.length > 0 ? (
            <div className="space-y-3 flex-1">
              {overview.categoryBreakdown.slice(0, 6).map((cat) => (
                <div key={cat.categoryId} className="space-y-1">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="flex items-center gap-2 min-w-0 text-zinc-700 dark:text-zinc-200">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: cat.color }}
                      />
                      <span className="truncate">{cat.name}</span>
                    </span>
                    <span className="shrink-0 tabular-nums font-medium text-zinc-900 dark:text-zinc-100">
                      {formatMoney(cat.totalPaise, symbol, locale)}
                      <span className="ml-1.5 text-[11px] text-zinc-400">
                        {Math.round(cat.percentage)}%
                      </span>
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.min(100, Math.max(3, cat.percentage))}%`,
                        backgroundColor: cat.color,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-8 text-xs text-zinc-500 dark:text-zinc-400">
              No categorized expenses recorded this month yet.
            </div>
          )}
        </div>
      </div>

      {/* Bottom 2-column grid: Upcoming Bills + Recent Transactions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Upcoming Bills */}
        <div className="rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#18181b] p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Upcoming Bills
            </h3>
            <button
              type="button"
              onClick={() => navigateTo('subscriptions')}
              className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 transition-colors"
            >
              View all
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {upcomingBills.length > 0 ? (
            <div className="divide-y divide-zinc-100 dark:divide-[#27272a]">
              {upcomingBills.map((bill) => {
                const isOverdue = bill.daysUntilDue < 0;
                const isDueToday = bill.daysUntilDue === 0;
                const dueLabel = isOverdue
                  ? `${Math.abs(bill.daysUntilDue)}d overdue`
                  : isDueToday
                  ? 'Due today'
                  : `In ${bill.daysUntilDue}d`;

                return (
                  <div
                    key={bill.id}
                    className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
                          {bill.name}
                        </span>
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium tabular-nums ${
                            isOverdue
                              ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                              : isDueToday
                              ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                              : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400'
                          }`}
                        >
                          {dueLabel}
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                        {bill.accountName} · {formatDateShort(bill.nextDueDate)}
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="text-xs font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                        {formatMoney(bill.amountPaise, symbol, locale)}
                      </span>
                      <button
                        type="button"
                        disabled={payingBillId === bill.id}
                        onClick={() => void handleLogPaid(bill)}
                        className="inline-flex items-center gap-1 rounded-md border border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#09090b] hover:bg-emerald-500/10 hover:border-emerald-500/40 hover:text-emerald-600 dark:hover:text-emerald-400 px-2 py-1 text-[11px] font-medium text-zinc-700 dark:text-zinc-300 disabled:opacity-40 transition-colors"
                      >
                        <Check className="w-3 h-3" />
                        Log Paid
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="py-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
              No active recurring bills. Add subscriptions to track upcoming obligations.
            </div>
          )}
        </div>

        {/* Recent Transactions */}
        <div className="rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#18181b] p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Recent Transactions
            </h3>
            <button
              type="button"
              onClick={() => navigateTo('ledger')}
              className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 transition-colors"
            >
              View all
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {recentTx.length > 0 ? (
            <div className="divide-y divide-zinc-100 dark:divide-[#27272a]">
              {recentTx.map((tx) => {
                const isIncome = tx.type === 'income';
                const isExpense = tx.type === 'expense';
                const isTransfer = tx.type === 'transfer';

                const signedAmount = isIncome
                  ? tx.amountPaise
                  : isExpense
                  ? -tx.amountPaise
                  : tx.amountPaise;

                const amountClass = isTransfer
                  ? 'text-zinc-700 dark:text-zinc-300'
                  : signedAmount >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400';

                return (
                  <button
                    key={tx.id}
                    type="button"
                    onClick={() => {
                      setEditingTx(tx);
                      setTxModalOpen(true);
                    }}
                    className="w-full py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3 text-left hover:bg-zinc-50 dark:hover:bg-zinc-800/40 -mx-1.5 px-1.5 rounded-lg transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        {tx.categoryColor ? (
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: tx.categoryColor }}
                          />
                        ) : null}
                        <span className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
                          {tx.description}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                        <span>{formatDateShort(tx.date)}</span>
                        <span>·</span>
                        {isTransfer && tx.toAccountName ? (
                          <span className="inline-flex items-center gap-1">
                            {tx.accountName}
                            <ArrowRight className="w-2.5 h-2.5" />
                            {tx.toAccountName}
                          </span>
                        ) : (
                          <span>
                            {tx.accountName}
                            {tx.categoryName ? ` · ${tx.categoryName}` : ''}
                          </span>
                        )}
                      </div>
                    </div>

                    <span className={`shrink-0 text-xs font-semibold tabular-nums ${amountClass}`}>
                      {isTransfer
                        ? formatMoney(tx.amountPaise, symbol, locale)
                        : formatMoney(signedAmount, symbol, locale, {
                            signed: true,
                          })}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="py-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
              No transactions yet. Use Quick Dump above to log your first expense!
            </div>
          )}
        </div>
      </div>

      <TransactionModal
        isOpen={txModalOpen}
        onClose={() => {
          setTxModalOpen(false);
          setEditingTx(null);
        }}
        transaction={editingTx}
      />
    </div>
  );
}
