import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { formatMoney, parseRupeesToPaise, todayIso } from '../shared/format';
import type { DebtDirection, DebtRecord } from '../shared/types';
import { useApp } from '../state/AppContext';
import { Modal } from './ui/Modal';

export interface DebtModalProps {
  isOpen: boolean;
  onClose: () => void;
  debt?: DebtRecord | null;
  defaultPersonName?: string;
  defaultDirection?: DebtDirection;
  existingPeople?: string[];
}

export const DebtModal: React.FC<DebtModalProps> = ({
  isOpen,
  onClose,
  debt,
  defaultPersonName = '',
  defaultDirection = 'owed_to_me',
  existingPeople = [],
}) => {
  const { accounts, categories, settings, refreshAll, notify } = useApp();
  const peopleListId = useId();
  const symbol = settings?.currencySymbol ?? '₹';
  const locale = settings?.locale ?? 'en-IN';

  const activeAccounts = useMemo(
    () => accounts.filter((a) => !a.isArchived),
    [accounts]
  );

  const defaultAccountId = useMemo(() => {
    const def = activeAccounts.find((a) => a.isDefault) ?? activeAccounts[0];
    return def?.id ?? '';
  }, [activeAccounts]);

  const [direction, setDirection] = useState<DebtDirection>('owed_to_me');
  const [personName, setPersonName] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [date, setDate] = useState(todayIso());
  const [dueDate, setDueDate] = useState('');
  const [description, setDescription] = useState('');
  const [notes, setNotes] = useState('');

  // Optional Ledger sync (create only)
  const [logToLedger, setLogToLedger] = useState(false);
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const wasOpenRef = useRef(false);
  const prevDebtIdRef = useRef<string | null>(null);

  const ledgerCategoryKind = direction === 'owed_to_me' ? 'expense' : 'income';
  const filteredCategories = useMemo(
    () => categories.filter((c) => c.kind === ledgerCategoryKind),
    [categories, ledgerCategoryKind]
  );

  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      prevDebtIdRef.current = null;
      return;
    }

    const nextId = debt?.id ?? null;
    if (wasOpenRef.current && prevDebtIdRef.current === nextId) {
      return;
    }
    wasOpenRef.current = true;
    prevDebtIdRef.current = nextId;

    setError(null);
    setConfirmDelete(false);
    setSubmitting(false);

    if (debt) {
      setDirection(debt.direction);
      setPersonName(debt.personName);
      setAmountStr((debt.amountPaise / 100).toString());
      setDate(debt.date);
      setDueDate(debt.dueDate ?? '');
      setDescription(debt.description);
      setNotes(debt.notes ?? '');
      setLogToLedger(false);
      setAccountId(defaultAccountId);
      setCategoryId('');
    } else {
      setDirection(defaultDirection);
      setPersonName(defaultPersonName);
      setAmountStr('');
      setDate(todayIso());
      setDueDate('');
      setDescription('');
      setNotes('');
      setLogToLedger(false);
      setAccountId(defaultAccountId);
      const initialKind = defaultDirection === 'owed_to_me' ? 'expense' : 'income';
      const preferredCat =
        categories.find(
          (c) =>
            c.kind === initialKind &&
            (initialKind === 'expense'
              ? c.id === 'cat_personal_misc'
              : c.id === 'cat_other_income')
        ) ?? categories.find((c) => c.kind === initialKind);
      setCategoryId(preferredCat?.id ?? '');
    }
  }, [isOpen, debt, defaultPersonName, defaultDirection, defaultAccountId, categories]);

  useEffect(() => {
    if (!isOpen || debt) return;
    if (!filteredCategories.some((c) => c.id === categoryId)) {
      const preferred =
        filteredCategories.find((c) =>
          ledgerCategoryKind === 'expense'
            ? c.id === 'cat_personal_misc'
            : c.id === 'cat_other_income'
        ) ?? filteredCategories[0];
      setCategoryId(preferred?.id ?? '');
    }
  }, [isOpen, debt, filteredCategories, categoryId, ledgerCategoryKind]);

  const parsedAmountPaise = Math.abs(parseRupeesToPaise(amountStr));
  const selectedAccount = activeAccounts.find((a) => a.id === accountId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    const trimmedPerson = personName.trim();
    if (!trimmedPerson) {
      setError('Enter the person\'s name.');
      return;
    }

    if (!Number.isFinite(parsedAmountPaise) || parsedAmountPaise <= 0) {
      setError('Enter a valid amount greater than 0.');
      return;
    }

    if (debt && parsedAmountPaise < debt.paidPaise) {
      setError(
        `Amount cannot be less than the already settled ${formatMoney(debt.paidPaise, symbol, locale)}.`
      );
      return;
    }

    const trimmedDesc = description.trim();
    if (!trimmedDesc) {
      setError('Enter a short description.');
      return;
    }

    if (!debt && logToLedger && !accountId) {
      setError('Select an account to log this in your Ledger.');
      return;
    }

    setSubmitting(true);
    try {
      if (debt) {
        await api.debts.update({
          id: debt.id,
          personName: trimmedPerson,
          direction,
          amountPaise: parsedAmountPaise,
          date: date || todayIso(),
          dueDate: dueDate.trim() || null,
          description: trimmedDesc,
          notes: notes.trim() || null,
        });
        notify(`Updated IOU with ${trimmedPerson}`, { type: 'success' });
      } else {
        await api.debts.create({
          personName: trimmedPerson,
          direction,
          amountPaise: parsedAmountPaise,
          date: date || todayIso(),
          dueDate: dueDate.trim() || null,
          description: trimmedDesc,
          notes: notes.trim() || null,
          logToLedger,
          accountId: logToLedger ? accountId : null,
          categoryId: logToLedger ? categoryId || null : null,
        });
        notify(
          logToLedger
            ? `Added IOU with ${trimmedPerson} & logged to Ledger`
            : `Added IOU with ${trimmedPerson}`,
          { type: 'success' }
        );
      }

      await refreshAll();
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save IOU';
      setError(msg);
      notify(msg, { type: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!debt || submitting) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setSubmitting(true);
    try {
      await api.debts.delete(debt.id);
      await refreshAll();
      notify(`Deleted IOU with ${debt.personName}`, { type: 'info' });
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to delete IOU';
      setError(msg);
      notify(msg, { type: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const inputClass =
    'w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500';
  const labelClass = 'block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1.5';

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={debt ? 'Edit IOU' : 'Add IOU'}
      subtitle={
        debt
          ? 'Update details for this IOU record'
          : 'Record money someone owes you or money you owe someone'
      }
      size="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Direction Toggle */}
        <div className="grid grid-cols-2 gap-1 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-950 p-1">
          <button
            type="button"
            onClick={() => setDirection('owed_to_me')}
            className={`rounded-md py-1.5 text-xs font-medium transition-all ${
              direction === 'owed_to_me'
                ? 'bg-white dark:bg-zinc-800 text-emerald-600 dark:text-emerald-400 shadow-sm'
                : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
            }`}
          >
            Someone Owes Me
          </button>
          <button
            type="button"
            onClick={() => setDirection('i_owe')}
            className={`rounded-md py-1.5 text-xs font-medium transition-all ${
              direction === 'i_owe'
                ? 'bg-white dark:bg-zinc-800 text-rose-600 dark:text-rose-400 shadow-sm'
                : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
            }`}
          >
            I Owe Someone
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={labelClass}>Person</label>
            <input
              type="text"
              autoFocus
              data-autofocus
              required
              list={peopleListId}
              value={personName}
              onChange={(e) => setPersonName(e.target.value)}
              placeholder="e.g., Aarav, Priya"
              className={inputClass}
            />
            {existingPeople.length > 0 && (
              <datalist id={peopleListId}>
                {existingPeople.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
            )}
          </div>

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
                className={`${inputClass} pl-7 tabular-nums font-medium`}
              />
            </div>
          </div>
        </div>

        <div>
          <label className={labelClass}>What is it for?</label>
          <input
            type="text"
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={
              direction === 'owed_to_me'
                ? 'e.g., Dinner split, Lent cash for metro'
                : 'e.g., Movie tickets, Cab share'
            }
            className={inputClass}
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelClass}>Date</label>
            <input
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className={`${inputClass} tabular-nums`}
            />
          </div>

          <div>
            <label className={labelClass}>Due Date (optional)</label>
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className={`${inputClass} tabular-nums`}
            />
          </div>
        </div>

        <div>
          <label className={labelClass}>Notes (optional)</label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Any extra context..."
            className={inputClass}
          />
        </div>

        {/* Optional Ledger Sync (on create) */}
        {!debt && activeAccounts.length > 0 && (
          <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 p-3 space-y-3">
            <label className="flex items-start gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={logToLedger}
                onChange={(e) => setLogToLedger(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-zinc-300 text-indigo-600 focus:ring-indigo-500"
              />
              <div>
                <div className="text-xs font-medium text-zinc-900 dark:text-zinc-100">
                  Also update account balance &amp; log in Ledger
                </div>
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  {direction === 'owed_to_me'
                    ? 'Deducts this amount from the selected account as cash/UPI lent out.'
                    : 'Adds this amount to the selected account as funds borrowed in. Leave unchecked for split bills where no cash entered your account.'}
                </div>
              </div>
            </label>

            {logToLedger && (
              <div className="space-y-2.5 pt-1 border-t border-zinc-200/80 dark:border-zinc-800">
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className={labelClass}>Account</label>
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
                      {filteredCategories.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {parsedAmountPaise > 0 && selectedAccount && (
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                    {direction === 'owed_to_me'
                      ? `Will deduct ${formatMoney(parsedAmountPaise, symbol, locale)} from ${selectedAccount.name}`
                      : `Will credit ${formatMoney(parsedAmountPaise, symbol, locale)} to ${selectedAccount.name}`}
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {error && (
          <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
            {error}
          </p>
        )}

        <div className="flex items-center justify-between pt-2 border-t border-zinc-200 dark:border-zinc-800">
          {debt ? (
            <button
              type="button"
              onClick={handleDelete}
              disabled={submitting}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                confirmDelete
                  ? 'bg-rose-600 text-white hover:bg-rose-500'
                  : 'border border-rose-500/30 bg-rose-500/10 text-rose-500 hover:bg-rose-500/20'
              }`}
            >
              <Trash2 className="h-3.5 w-3.5" />
              {confirmDelete ? 'Confirm Delete' : 'Delete'}
            </button>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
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
              {submitting ? 'Saving...' : debt ? 'Save Changes' : 'Save IOU'}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
};
