import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  HandCoins,
  List,
  Pencil,
  Plus,
  RotateCcw,
  Scale,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { DebtModal } from '../components/DebtModal';
import {
  SettleDebtModal,
  type PersonSettlementTarget,
} from '../components/SettleDebtModal';
import { api } from '../lib/api';
import { formatDateShort, formatMoney } from '../shared/format';
import type { DebtDirection, DebtRecord } from '../shared/types';
import { useApp } from '../state/AppContext';

type ViewMode = 'people' | 'entries';
type StatusFilter = 'open' | 'settled' | 'all';
type DirectionFilter = 'all' | DebtDirection;

interface PersonGroup {
  key: string;
  personName: string;
  items: DebtRecord[];
  openCount: number;
  owedToMePaise: number;
  iOwePaise: number;
  netPaise: number;
}

function getDueBadge(debt: DebtRecord): { label: string; className: string } | null {
  if (debt.status === 'settled' || debt.daysUntilDue === null) return null;
  if (debt.daysUntilDue < 0) {
    return {
      label: `Overdue ${Math.abs(debt.daysUntilDue)}d`,
      className: 'border-rose-500/30 bg-rose-500/15 text-rose-600 dark:text-rose-400',
    };
  }
  if (debt.daysUntilDue === 0) {
    return {
      label: 'Due today',
      className: 'border-amber-500/30 bg-amber-500/15 text-amber-600 dark:text-amber-400',
    };
  }
  if (debt.daysUntilDue <= 7) {
    return {
      label: `Due in ${debt.daysUntilDue}d`,
      className: 'border-amber-500/25 bg-amber-500/10 text-amber-600 dark:text-amber-400',
    };
  }
  return {
    label: `Due ${formatDateShort(debt.dueDate ?? '')}`,
    className:
      'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-500 dark:text-zinc-400',
  };
}

export const DebtsPage: React.FC = () => {
  const { debts, settings, refreshAll, notify } = useApp();
  const symbol = settings?.currencySymbol ?? '₹';
  const locale = settings?.locale ?? 'en-IN';

  const [viewMode, setViewMode] = useState<ViewMode>('people');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('open');
  const [directionFilter, setDirectionFilter] = useState<DirectionFilter>('all');
  const [search, setSearch] = useState('');

  // Modal states
  const [debtModalOpen, setDebtModalOpen] = useState(false);
  const [editingDebt, setEditingDebt] = useState<DebtRecord | null>(null);
  const [prefillPerson, setPrefillPerson] = useState('');
  const [prefillDirection, setPrefillDirection] = useState<DebtDirection>('owed_to_me');

  const [settleDebtTarget, setSettleDebtTarget] = useState<DebtRecord | null>(null);
  const [settlePersonTarget, setSettlePersonTarget] = useState<PersonSettlementTarget | null>(null);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const existingPeople = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of debts) {
      const key = d.personName.trim().toLowerCase();
      if (!map.has(key)) map.set(key, d.personName);
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [debts]);

  const kpis = useMemo(() => {
    let owedToMe = 0;
    let iOwe = 0;
    let owedToMeCount = 0;
    let iOweCount = 0;
    const owedPeople = new Set<string>();
    const owingPeople = new Set<string>();

    for (const d of debts) {
      if (d.status !== 'open') continue;
      const key = d.personName.trim().toLowerCase();
      if (d.direction === 'owed_to_me') {
        owedToMe += d.remainingPaise;
        owedToMeCount += 1;
        owedPeople.add(key);
      } else {
        iOwe += d.remainingPaise;
        iOweCount += 1;
        owingPeople.add(key);
      }
    }

    return {
      owedToMe,
      iOwe,
      net: owedToMe - iOwe,
      owedToMeCount,
      iOweCount,
      owedPeopleCount: owedPeople.size,
      owingPeopleCount: owingPeople.size,
      openCount: owedToMeCount + iOweCount,
    };
  }, [debts]);

  const filteredDebts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return debts.filter((d) => {
      if (statusFilter !== 'all' && d.status !== statusFilter) return false;
      if (directionFilter !== 'all' && d.direction !== directionFilter) return false;
      if (q) {
        const hay = `${d.personName} ${d.description} ${d.notes ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [debts, statusFilter, directionFilter, search]);

  // Compute per-person totals from ALL open debts for accurate net settlement even when filtering
  const openTotalsByPerson = useMemo(() => {
    const map = new Map<
      string,
      { personName: string; openCount: number; owedToMePaise: number; iOwePaise: number; netPaise: number }
    >();
    for (const d of debts) {
      if (d.status !== 'open') continue;
      const key = d.personName.trim().toLowerCase();
      let entry = map.get(key);
      if (!entry) {
        entry = {
          personName: d.personName,
          openCount: 0,
          owedToMePaise: 0,
          iOwePaise: 0,
          netPaise: 0,
        };
        map.set(key, entry);
      }
      entry.openCount += 1;
      if (d.direction === 'owed_to_me') entry.owedToMePaise += d.remainingPaise;
      else entry.iOwePaise += d.remainingPaise;
      entry.netPaise = entry.owedToMePaise - entry.iOwePaise;
    }
    return map;
  }, [debts]);

  const personGroups = useMemo<PersonGroup[]>(() => {
    const map = new Map<string, PersonGroup>();
    for (const d of filteredDebts) {
      const key = d.personName.trim().toLowerCase();
      let group = map.get(key);
      if (!group) {
        const openTotals = openTotalsByPerson.get(key);
        group = {
          key,
          personName: openTotals?.personName ?? d.personName,
          items: [],
          openCount: openTotals?.openCount ?? 0,
          owedToMePaise: openTotals?.owedToMePaise ?? 0,
          iOwePaise: openTotals?.iOwePaise ?? 0,
          netPaise: openTotals?.netPaise ?? 0,
        };
        map.set(key, group);
      }
      group.items.push(d);
    }

    return Array.from(map.values()).sort((a, b) => {
      const aHasOpen = a.openCount > 0 ? 1 : 0;
      const bHasOpen = b.openCount > 0 ? 1 : 0;
      if (aHasOpen !== bHasOpen) return bHasOpen - aHasOpen;
      const diff = Math.abs(b.netPaise) - Math.abs(a.netPaise);
      if (diff !== 0) return diff;
      return a.personName.localeCompare(b.personName);
    });
  }, [filteredDebts, openTotalsByPerson]);

  const openCreateModal = (person = '', direction: DebtDirection = 'owed_to_me') => {
    setEditingDebt(null);
    setPrefillPerson(person);
    setPrefillDirection(direction);
    setDebtModalOpen(true);
  };

  const openEditModal = (debt: DebtRecord) => {
    setEditingDebt(debt);
    setDebtModalOpen(true);
  };

  const handleDeleteDebt = async (debt: DebtRecord) => {
    if (busyId) return;
    if (confirmDeleteId !== debt.id) {
      setConfirmDeleteId(debt.id);
      return;
    }
    setBusyId(debt.id);
    try {
      await api.debts.delete(debt.id);
      setConfirmDeleteId(null);
      await refreshAll();
      notify(`Deleted IOU with ${debt.personName}`, { type: 'info' });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to delete IOU', { type: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  const handleReopenDebt = async (debt: DebtRecord) => {
    if (busyId) return;
    setBusyId(debt.id);
    try {
      await api.debts.reopen(debt.id);
      await refreshAll();
      notify(`Reopened "${debt.description}"`, { type: 'info' });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to reopen IOU', { type: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  const handleDeletePayment = async (paymentId: string) => {
    if (busyId) return;
    setBusyId(paymentId);
    try {
      await api.debts.deletePayment(paymentId);
      await refreshAll();
      notify('Removed payment record', { type: 'info' });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to remove payment', { type: 'error' });
    } finally {
      setBusyId(null);
    }
  };

  const renderDebtRow = (debt: DebtRecord, showPersonBadge: boolean) => {
    const isOwedToMe = debt.direction === 'owed_to_me';
    const isSettled = debt.status === 'settled';
    const dueBadge = getDueBadge(debt);
    const isConfirming = confirmDeleteId === debt.id;
    const paidPct =
      debt.amountPaise > 0
        ? Math.min(100, Math.round((debt.paidPaise / debt.amountPaise) * 100))
        : 0;

    return (
      <div
        key={debt.id}
        className={`px-4 py-3 transition-colors space-y-2 ${
          isSettled ? 'opacity-70' : 'hover:bg-zinc-50/70 dark:hover:bg-zinc-900/40'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              {showPersonBadge && (
                <span className="inline-flex items-center rounded-md border border-zinc-200 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 text-[11px] font-semibold text-zinc-800 dark:text-zinc-200">
                  {debt.personName}
                </span>
              )}

              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                  isOwedToMe
                    ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                    : 'border-rose-500/25 bg-rose-500/10 text-rose-600 dark:text-rose-400'
                }`}
              >
                {isOwedToMe ? (
                  <>
                    <ArrowDownLeft className="h-2.5 w-2.5" />
                    Owed to me
                  </>
                ) : (
                  <>
                    <ArrowUpRight className="h-2.5 w-2.5" />
                    I owe
                  </>
                )}
              </span>

              <span
                className={`text-sm font-medium ${
                  isSettled
                    ? 'line-through text-zinc-500 dark:text-zinc-400'
                    : 'text-zinc-900 dark:text-zinc-100'
                }`}
              >
                {debt.description}
              </span>

              {isSettled && (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="h-2.5 w-2.5" />
                  Settled
                </span>
              )}

              {dueBadge && (
                <span
                  className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium tabular-nums ${dueBadge.className}`}
                >
                  {dueBadge.label}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
              <span className="tabular-nums">{formatDateShort(debt.date)}</span>
              {debt.accountName && (
                <>
                  <span>·</span>
                  <span>Logged in {debt.accountName}</span>
                </>
              )}
              {debt.notes && (
                <>
                  <span>·</span>
                  <span className="truncate max-w-[320px]">{debt.notes}</span>
                </>
              )}
            </div>

            {/* Partial Payment Progress */}
            {!isSettled && debt.paidPaise > 0 && (
              <div className="pt-1 max-w-xs space-y-1">
                <div className="flex items-center justify-between text-[10px] tabular-nums text-zinc-500 dark:text-zinc-400">
                  <span>
                    Paid {formatMoney(debt.paidPaise, symbol, locale)} of{' '}
                    {formatMoney(debt.amountPaise, symbol, locale)}
                  </span>
                  <span>{paidPct}%</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      isOwedToMe ? 'bg-emerald-500' : 'bg-rose-500'
                    }`}
                    style={{ width: `${paidPct}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="text-right tabular-nums">
              <div
                className={`text-sm font-semibold ${
                  isSettled
                    ? 'text-zinc-500 dark:text-zinc-400'
                    : isOwedToMe
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {formatMoney(isSettled ? debt.amountPaise : debt.remainingPaise, symbol, locale)}
              </div>
              {!isSettled && debt.paidPaise > 0 && (
                <div className="text-[10px] text-zinc-500">remaining</div>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {!isSettled ? (
                <button
                  type="button"
                  onClick={() => {
                    setSettlePersonTarget(null);
                    setSettleDebtTarget(debt);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-600/15 hover:bg-emerald-600/25 border border-emerald-500/30 px-2.5 py-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400 transition-colors"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{isOwedToMe ? 'Receive' : 'Pay Back'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busyId === debt.id}
                  onClick={() => void handleReopenDebt(debt)}
                  title="Reopen IOU"
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 px-2 py-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-300 transition-colors"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Reopen</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => openEditModal(debt)}
                title={`Edit ${debt.description}`}
                aria-label={`Edit ${debt.description}`}
                className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 p-1.5 text-zinc-600 dark:text-zinc-300 transition-colors"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                disabled={busyId === debt.id}
                onClick={() => void handleDeleteDebt(debt)}
                onBlur={() => {
                  if (isConfirming) setConfirmDeleteId(null);
                }}
                title={isConfirming ? 'Click again to delete' : 'Delete IOU'}
                aria-label={`Delete ${debt.description}`}
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors ${
                  isConfirming
                    ? 'bg-rose-600 text-white'
                    : 'border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-400 hover:text-rose-500 hover:border-rose-500/30'
                }`}
              >
                <Trash2 className="h-3.5 w-3.5" />
                {isConfirming && <span>Confirm</span>}
              </button>
            </div>
          </div>
        </div>

        {/* Payment history chips */}
        {debt.payments.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[10px] font-medium uppercase tracking-wider text-zinc-400">
              Payments:
            </span>
            {debt.payments.map((pay) => (
              <span
                key={pay.id}
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090b] px-2 py-0.5 text-[11px] tabular-nums text-zinc-600 dark:text-zinc-300"
              >
                <span className="font-medium">
                  {formatMoney(pay.amountPaise, symbol, locale)}
                </span>
                <span className="text-zinc-400">· {formatDateShort(pay.date)}</span>
                {pay.accountName && (
                  <span className="text-zinc-400">({pay.accountName})</span>
                )}
                <button
                  type="button"
                  disabled={busyId === pay.id}
                  onClick={() => void handleDeletePayment(pay.id)}
                  title="Remove this payment"
                  aria-label="Remove payment"
                  className="text-zinc-400 hover:text-rose-500 transition-colors"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            IOUs &amp; Debts
          </h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Keep track of what others owe you and what you owe others, with partial settlements and optional Ledger sync
          </p>
        </div>

        <button
          type="button"
          onClick={() => openCreateModal('', 'owed_to_me')}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3.5 py-2 text-xs font-medium text-white transition-colors"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Add IOU</span>
        </button>
      </div>

      {/* 3 Hero KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#111114] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Owed to You
            </span>
            <ArrowDownLeft className="h-4 w-4 text-emerald-500" />
          </div>
          <div className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-emerald-600 dark:text-emerald-400">
            {formatMoney(kpis.owedToMe, symbol, locale)}
          </div>
          <p className="mt-1 text-[11px] tabular-nums text-zinc-500">
            {kpis.owedToMeCount} open {kpis.owedToMeCount === 1 ? 'entry' : 'entries'} across{' '}
            {kpis.owedPeopleCount} {kpis.owedPeopleCount === 1 ? 'person' : 'people'}
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#111114] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              You Owe
            </span>
            <ArrowUpRight className="h-4 w-4 text-rose-500" />
          </div>
          <div className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-rose-600 dark:text-rose-400">
            {formatMoney(kpis.iOwe, symbol, locale)}
          </div>
          <p className="mt-1 text-[11px] tabular-nums text-zinc-500">
            {kpis.iOweCount} open {kpis.iOweCount === 1 ? 'entry' : 'entries'} across{' '}
            {kpis.owingPeopleCount} {kpis.owingPeopleCount === 1 ? 'person' : 'people'}
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#111114] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Net Position
            </span>
            <Scale className="h-4 w-4 text-indigo-500" />
          </div>
          <div
            className={`mt-2 text-2xl font-semibold tracking-tight tabular-nums ${
              kpis.net > 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : kpis.net < 0
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-zinc-900 dark:text-zinc-100'
            }`}
          >
            {kpis.net === 0
              ? formatMoney(0, symbol, locale)
              : formatMoney(kpis.net, symbol, locale, { signed: true })}
          </div>
          <p className="mt-1 text-[11px] text-zinc-500">
            {kpis.openCount === 0
              ? 'All settled up'
              : kpis.net > 0
              ? 'Net receivable from others'
              : kpis.net < 0
              ? 'Net payable to others'
              : 'Receivables & payables match'}
          </p>
        </div>
      </div>

      {/* Filter & View Bar */}
      <div className="rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#111114] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Search */}
          <div className="relative flex-1 min-w-[220px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search person, description, or notes..."
              className="w-full rounded-lg border border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#09090b] pl-8 pr-8 py-1.5 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* View Mode Toggle */}
          <div className="inline-flex rounded-lg border border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#09090b] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('people')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-colors ${
                viewMode === 'people'
                  ? 'bg-white dark:bg-[#18181b] text-zinc-900 dark:text-zinc-100 shadow-sm'
                  : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              <span>By Person</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('entries')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-colors ${
                viewMode === 'entries'
                  ? 'bg-white dark:bg-[#18181b] text-zinc-900 dark:text-zinc-100 shadow-sm'
                  : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
              }`}
            >
              <List className="h-3.5 w-3.5" />
              <span>All Entries</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800/70">
          {/* Status Pills */}
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: 'open', label: 'Open' },
                { id: 'settled', label: 'Settled' },
                { id: 'all', label: 'All' },
              ] as Array<{ id: StatusFilter; label: string }>
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStatusFilter(s.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  statusFilter === s.id
                    ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900'
                    : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/70'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          {/* Direction Pills */}
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: 'all', label: 'All Directions' },
                { id: 'owed_to_me', label: 'Owed to Me' },
                { id: 'i_owe', label: 'I Owe' },
              ] as Array<{ id: DirectionFilter; label: string }>
            ).map((dir) => (
              <button
                key={dir.id}
                type="button"
                onClick={() => setDirectionFilter(dir.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  directionFilter === dir.id
                    ? 'bg-indigo-600/15 text-indigo-600 dark:text-indigo-400 border border-indigo-500/30'
                    : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800/60 border border-transparent'
                }`}
              >
                {dir.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Content */}
      {debts.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-300 dark:border-zinc-800 bg-white/50 dark:bg-[#111114]/60 p-10 text-center space-y-3">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-indigo-500/25 bg-indigo-500/10 text-indigo-500">
            <HandCoins className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200">
              No IOUs recorded yet
            </p>
            <p className="text-xs text-zinc-500 max-w-md mx-auto">
              Track split dinners, lent cash, or shared bills with friends. Balances automatically net out per person.
            </p>
          </div>
          <div className="flex items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => openCreateModal('', 'owed_to_me')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3.5 py-2 text-xs font-medium text-white transition-colors"
            >
              <ArrowDownLeft className="h-3.5 w-3.5" />
              <span>Someone Owes Me</span>
            </button>
            <button
              type="button"
              onClick={() => openCreateModal('', 'i_owe')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 px-3.5 py-2 text-xs font-medium text-white transition-colors"
            >
              <ArrowUpRight className="h-3.5 w-3.5" />
              <span>I Owe Someone</span>
            </button>
          </div>
        </div>
      ) : filteredDebts.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-300 dark:border-zinc-800 bg-white/50 dark:bg-[#111114]/60 p-8 text-center space-y-2.5">
          <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200">
            No IOUs match these filters
          </p>
          <p className="text-xs text-zinc-500">
            {statusFilter === 'open'
              ? 'Everything is settled! Switch to Settled or All to view past history.'
              : 'Try clearing your search or switching filters.'}
          </p>
          <button
            type="button"
            onClick={() => {
              setStatusFilter('all');
              setDirectionFilter('all');
              setSearch('');
            }}
            className="rounded-lg border border-zinc-200 dark:border-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            Show All IOUs
          </button>
        </div>
      ) : viewMode === 'people' ? (
        <div className="space-y-4">
          {personGroups.map((group) => {
            const initial = group.personName.trim().charAt(0).toUpperCase() || '?';
            const avatarColor =
              group.openCount === 0
                ? 'bg-zinc-200 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400'
                : group.netPaise > 0
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                : group.netPaise < 0
                ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30'
                : 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-500/30';

            const netLabel =
              group.openCount === 0
                ? 'All settled'
                : group.netPaise > 0
                ? `Owes you ${formatMoney(group.netPaise, symbol, locale)}`
                : group.netPaise < 0
                ? `You owe ${formatMoney(Math.abs(group.netPaise), symbol, locale)}`
                : 'Net ₹0 (even)';

            return (
              <div
                key={group.key}
                className="overflow-hidden rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#111114]"
              >
                {/* Person Card Header */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 dark:border-zinc-800/80 bg-zinc-50/80 dark:bg-[#18181b]/70 px-4 py-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${avatarColor}`}
                    >
                      {initial}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                          {group.personName}
                        </h3>
                        <span
                          className={`text-xs font-semibold tabular-nums ${
                            group.openCount === 0
                              ? 'text-zinc-500'
                              : group.netPaise > 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : group.netPaise < 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-zinc-500'
                          }`}
                        >
                          {netLabel}
                        </span>
                      </div>
                      {group.owedToMePaise > 0 && group.iOwePaise > 0 ? (
                        <p className="text-[11px] tabular-nums text-zinc-500 dark:text-zinc-400">
                          Owed to you {formatMoney(group.owedToMePaise, symbol, locale)} · You owe{' '}
                          {formatMoney(group.iOwePaise, symbol, locale)}
                        </p>
                      ) : (
                        <p className="text-[11px] tabular-nums text-zinc-500 dark:text-zinc-400">
                          {group.items.length} {group.items.length === 1 ? 'entry' : 'entries'} shown
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openCreateModal(group.personName, 'owed_to_me')}
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 px-2.5 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 transition-colors"
                    >
                      <Plus className="h-3 w-3" />
                      <span>Add</span>
                    </button>

                    {group.openCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setSettleDebtTarget(null);
                          setSettlePersonTarget({
                            personName: group.personName,
                            openCount: group.openCount,
                            owedToMePaise: group.owedToMePaise,
                            iOwePaise: group.iOwePaise,
                            netPaise: group.netPaise,
                          });
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-2.5 py-1.5 text-xs font-medium text-white transition-colors"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>Settle Net</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Person's Debts */}
                <div className="divide-y divide-zinc-100 dark:divide-zinc-800/60">
                  {group.items.map((debt) => renderDebtRow(debt, false))}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#111114] divide-y divide-zinc-100 dark:divide-zinc-800/60">
          {filteredDebts.map((debt) => renderDebtRow(debt, true))}
        </div>
      )}

      <DebtModal
        isOpen={debtModalOpen}
        onClose={() => {
          setDebtModalOpen(false);
          setEditingDebt(null);
        }}
        debt={editingDebt}
        defaultPersonName={prefillPerson}
        defaultDirection={prefillDirection}
        existingPeople={existingPeople}
      />

      <SettleDebtModal
        isOpen={Boolean(settleDebtTarget || settlePersonTarget)}
        onClose={() => {
          setSettleDebtTarget(null);
          setSettlePersonTarget(null);
        }}
        debt={settleDebtTarget}
        personTarget={settlePersonTarget}
      />
    </div>
  );
};
