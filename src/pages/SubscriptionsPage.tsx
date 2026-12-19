import React, { useMemo, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  Pause,
  Pencil,
  Play,
  Plus,
  Repeat,
  Trash2,
} from 'lucide-react';
import { useApp } from '../state/AppContext';
import { api } from '../lib/api';
import { Modal } from '../components/ui/Modal';
import type { RecurringBillWithJoins, RecurringCadence } from '../shared/types';
import { formatDateShort, formatMoney, parseRupeesToPaise, todayIso } from '../shared/format';

const CADENCE_LABELS: Record<RecurringCadence, string> = {
  weekly: 'Weekly',
  monthly: 'Monthly',
  yearly: 'Yearly',
};

function normalizedMonthlyPaise(bill: RecurringBillWithJoins): number {
  if (bill.cadence === 'weekly') return Math.round((bill.amountPaise * 52) / 12);
  if (bill.cadence === 'yearly') return Math.round(bill.amountPaise / 12);
  return bill.amountPaise;
}

function getStatusBadge(bill: RecurringBillWithJoins): { label: string; className: string } {
  if (!bill.isActive) {
    return {
      label: 'Paused',
      className:
        'border-zinc-300 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800/70 text-zinc-500 dark:text-zinc-400',
    };
  }
  if (bill.daysUntilDue < 0) {
    const overdueDays = Math.abs(bill.daysUntilDue);
    return {
      label: `Overdue ${overdueDays}d`,
      className: 'border-rose-500/30 bg-rose-500/15 text-rose-600 dark:text-rose-400',
    };
  }
  if (bill.daysUntilDue === 0) {
    return {
      label: 'Due today',
      className: 'border-amber-500/30 bg-amber-500/15 text-amber-600 dark:text-amber-400',
    };
  }
  if (bill.daysUntilDue <= 7) {
    return {
      label: `Due in ${bill.daysUntilDue}d`,
      className: 'border-amber-500/25 bg-amber-500/10 text-amber-600 dark:text-amber-400',
    };
  }
  return {
    label: `Due in ${bill.daysUntilDue}d`,
    className:
      'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400',
  };
}

export const SubscriptionsPage: React.FC = () => {
  const { recurring, accounts, categories, settings, refreshAll, notify } = useApp();
  const symbol = settings?.currencySymbol ?? '₹';
  const locale = settings?.locale ?? 'en-IN';

  const activeAccounts = useMemo(() => accounts.filter((a) => !a.isArchived), [accounts]);
  const expenseCategories = useMemo(
    () => categories.filter((c) => c.kind === 'expense'),
    [categories]
  );

  const [payingId, setPayingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Add / Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingBill, setEditingBill] = useState<RecurringBillWithJoins | null>(null);
  const [name, setName] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [cadence, setCadence] = useState<RecurringCadence>('monthly');
  const [nextDueDate, setNextDueDate] = useState(todayIso());
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const sortedBills = useMemo(() => {
    return [...recurring].sort((a, b) => {
      if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
      return a.daysUntilDue - b.daysUntilDue;
    });
  }, [recurring]);

  const kpis = useMemo(() => {
    let monthlyTotal = 0;
    let due30dTotal = 0;
    let due30dCount = 0;
    let activeCount = 0;

    for (const bill of recurring) {
      if (!bill.isActive) continue;
      activeCount += 1;
      monthlyTotal += normalizedMonthlyPaise(bill);
      if (bill.daysUntilDue <= 30) {
        due30dTotal += bill.amountPaise;
        due30dCount += 1;
      }
    }
    return { monthlyTotal, due30dTotal, due30dCount, activeCount };
  }, [recurring]);

  const openCreateModal = () => {
    setEditingBill(null);
    setName('');
    setAmountStr('');
    setCadence('monthly');
    setNextDueDate(todayIso());
    const defAcc = activeAccounts.find((a) => a.isDefault) ?? activeAccounts[0];
    setAccountId(defAcc?.id ?? '');
    const billsCat =
      expenseCategories.find((c) => c.name.toLowerCase().includes('bill')) ?? expenseCategories[0];
    setCategoryId(billsCat?.id ?? '');
    setNotes('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (bill: RecurringBillWithJoins) => {
    setEditingBill(bill);
    setName(bill.name);
    setAmountStr((bill.amountPaise / 100).toString());
    setCadence(bill.cadence);
    setNextDueDate(bill.nextDueDate);
    setAccountId(bill.accountId);
    setCategoryId(bill.categoryId);
    setNotes(bill.notes ?? '');
    setFormError(null);
    setModalOpen(true);
  };

  const handleSaveBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setFormError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError('Bill name is required.');
      return;
    }

    const amountPaise = Math.abs(parseRupeesToPaise(amountStr));
    if (!Number.isFinite(amountPaise) || amountPaise <= 0) {
      setFormError('Enter an amount greater than 0.');
      return;
    }

    if (activeAccounts.length === 0 || expenseCategories.length === 0) {
      setFormError('Create an active account and expense category first.');
      return;
    }

    if (!accountId || !categoryId) {
      setFormError('Select both an account and a category.');
      return;
    }

    setSubmitting(true);
    try {
      if (editingBill) {
        await api.recurring.update({
          id: editingBill.id,
          name: trimmedName,
          amountPaise,
          cadence,
          nextDueDate: nextDueDate || todayIso(),
          accountId,
          categoryId,
          notes: notes.trim() || null,
        });
        notify(`Updated "${trimmedName}"`, { type: 'success' });
      } else {
        await api.recurring.create({
          name: trimmedName,
          amountPaise,
          cadence,
          nextDueDate: nextDueDate || todayIso(),
          accountId,
          categoryId,
          notes: notes.trim() || null,
        });
        notify(`Added "${trimmedName}"`, { type: 'success' });
      }
      await refreshAll();
      setModalOpen(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save recurring bill';
      setFormError(msg);
      notify(msg, { type: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogPaid = async (bill: RecurringBillWithJoins) => {
    if (payingId) return;
    setPayingId(bill.id);
    try {
      await api.recurring.logPaid({ id: bill.id });
      await refreshAll();
      notify(`Logged payment for ${bill.name}`, { type: 'success' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to log payment';
      notify(msg, { type: 'error' });
    } finally {
      setPayingId(null);
    }
  };

  const handleToggleActive = async (bill: RecurringBillWithJoins) => {
    try {
      await api.recurring.update({ id: bill.id, isActive: !bill.isActive });
      await refreshAll();
      notify(bill.isActive ? `Paused "${bill.name}"` : `Resumed "${bill.name}"`, {
        type: 'info',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update status';
      notify(msg, { type: 'error' });
    }
  };

  const handleDelete = async (bill: RecurringBillWithJoins) => {
    if (confirmDeleteId !== bill.id) {
      setConfirmDeleteId(bill.id);
      return;
    }
    try {
      await api.recurring.delete(bill.id);
      setConfirmDeleteId(null);
      await refreshAll();
      notify(`Deleted "${bill.name}"`, { type: 'success' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to delete bill';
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
            Subscriptions &amp; Bills
          </h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Track recurring expenses and log payments in one click
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3.5 py-2 text-xs font-medium text-white transition-colors"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Add Recurring Bill</span>
        </button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#111114] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Normalized Monthly Cost
            </span>
            <Repeat className="h-4 w-4 text-indigo-500" />
          </div>
          <div className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-zinc-900 dark:text-zinc-100">
            {formatMoney(kpis.monthlyTotal, symbol, locale)}
            <span className="ml-1 text-xs font-normal text-zinc-500">/ mo</span>
          </div>
          <p className="mt-1 text-[11px] tabular-nums text-zinc-500">
            Across {kpis.activeCount} active recurring {kpis.activeCount === 1 ? 'bill' : 'bills'}
          </p>
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#111114] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Due Next 30 Days
            </span>
            <CalendarClock className="h-4 w-4 text-amber-500" />
          </div>
          <div className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-zinc-900 dark:text-zinc-100">
            {formatMoney(kpis.due30dTotal, symbol, locale)}
          </div>
          <p className="mt-1 text-[11px] tabular-nums text-zinc-500">
            {kpis.due30dCount} {kpis.due30dCount === 1 ? 'bill' : 'bills'} due or overdue within 30 days
          </p>
        </div>
      </div>

      {/* Recurring Bills List */}
      {sortedBills.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-300 dark:border-zinc-800 bg-white/50 dark:bg-[#111114]/60 p-10 text-center space-y-3">
          <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200">
            No recurring bills yet
          </p>
          <p className="text-xs text-zinc-500">
            Add rent, mobile recharge, Wi-Fi, Spotify, or gym memberships to track upcoming cash outflow.
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3.5 py-2 text-xs font-medium text-white"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Recurring Bill</span>
          </button>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#111114] divide-y divide-zinc-100 dark:divide-zinc-800/70">
          {sortedBills.map((bill) => {
            const badge = getStatusBadge(bill);
            const isConfirmingDelete = confirmDeleteId === bill.id;
            return (
              <div
                key={bill.id}
                className={`flex flex-wrap items-center justify-between gap-4 px-4 py-3.5 transition-colors ${
                  bill.isActive ? 'hover:bg-zinc-50 dark:hover:bg-zinc-900/50' : 'opacity-65'
                }`}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      {bill.name}
                    </span>
                    <span
                      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium tabular-nums ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-2 py-0.5 text-[11px] text-zinc-600 dark:text-zinc-300">
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: bill.categoryColor }}
                      />
                      {bill.categoryName}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500 dark:text-zinc-400">
                    <span>{CADENCE_LABELS[bill.cadence]}</span>
                    <span>·</span>
                    <span>
                      Next due:{' '}
                      <span className="tabular-nums text-zinc-700 dark:text-zinc-300">
                        {formatDateShort(bill.nextDueDate)} ({bill.nextDueDate})
                      </span>
                    </span>
                    <span>·</span>
                    <span>{bill.accountName}</span>
                    {bill.lastPaidDate && (
                      <>
                        <span>·</span>
                        <span className="tabular-nums">Last paid: {bill.lastPaidDate}</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <div className="text-right">
                    <div className="text-sm font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                      {formatMoney(bill.amountPaise, symbol, locale)}
                    </div>
                    {bill.cadence !== 'monthly' && (
                      <div className="text-[11px] tabular-nums text-zinc-500">
                        ~{formatMoney(normalizedMonthlyPaise(bill), symbol, locale)}/mo
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={!bill.isActive || payingId === bill.id}
                      onClick={() => handleLogPaid(bill)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600/15 hover:bg-emerald-600/25 border border-emerald-500/30 px-2.5 py-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400 transition-colors disabled:opacity-40"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>{payingId === bill.id ? 'Logging...' : 'Log Paid'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => openEditModal(bill)}
                      title="Edit bill"
                      className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 p-1.5 text-zinc-600 dark:text-zinc-300 transition-colors"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleToggleActive(bill)}
                      title={bill.isActive ? 'Pause bill' : 'Resume bill'}
                      className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 p-1.5 text-zinc-600 dark:text-zinc-300 transition-colors"
                    >
                      {bill.isActive ? (
                        <Pause className="h-3.5 w-3.5" />
                      ) : (
                        <Play className="h-3.5 w-3.5 text-emerald-500" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDelete(bill)}
                      onBlur={() => {
                        if (isConfirmingDelete) setConfirmDeleteId(null);
                      }}
                      title={isConfirmingDelete ? 'Click again to delete' : 'Delete bill'}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition-colors ${
                        isConfirmingDelete
                          ? 'bg-rose-600 text-white'
                          : 'border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-400 hover:text-rose-500 hover:border-rose-500/30'
                      }`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {isConfirmingDelete && <span>Confirm</span>}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Recurring Bill Modal */}
      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingBill ? 'Edit Recurring Bill' : 'Add Recurring Bill'}
        subtitle="CashTrack reminds you before due dates and lets you log payments in 1 click"
        size="md"
      >
        <form onSubmit={handleSaveBill} className="space-y-4">
          <div>
            <label className={labelClass}>Bill / Subscription Name</label>
            <input
              type="text"
              autoFocus
              data-autofocus
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Spotify Premium, Hostel Wi-Fi, Jio Recharge"
              className={inputClass}
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className={labelClass}>Amount ({symbol})</label>
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-zinc-500">
                  {symbol}
                </span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={amountStr}
                  onChange={(e) => setAmountStr(e.target.value)}
                  placeholder="0.00"
                  className={`${inputClass} pl-7 tabular-nums`}
                />
              </div>
            </div>

            <div>
              <label className={labelClass}>Cadence</label>
              <select
                value={cadence}
                onChange={(e) => setCadence(e.target.value as RecurringCadence)}
                className={inputClass}
              >
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </select>
            </div>

            <div>
              <label className={labelClass}>Next Due Date</label>
              <input
                type="date"
                required
                value={nextDueDate}
                onChange={(e) => setNextDueDate(e.target.value)}
                className={`${inputClass} tabular-nums`}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>Pay From Account</label>
              <select
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className={inputClass}
              >
                {activeAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className={labelClass}>Category</label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className={inputClass}
              >
                {expenseCategories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className={labelClass}>Notes (optional)</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., Auto-debit on UPI"
              className={inputClass}
            />
          </div>

          {formError && (
            <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
              {formError}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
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
              {submitting ? 'Saving...' : editingBill ? 'Save Changes' : 'Add Bill'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
