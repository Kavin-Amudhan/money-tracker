import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Trash2 } from 'lucide-react';
import { useApp } from '../state/AppContext';
import { api } from '../lib/api';
import { Modal } from './ui/Modal';
import type { TransactionType, TransactionWithJoins } from '../shared/types';
import { parseRupeesToPaise, todayIso } from '../shared/format';

export interface TransactionModalProps {
  isOpen: boolean;
  onClose: () => void;
  transaction?: TransactionWithJoins | null;
  defaultType?: TransactionType;
}

const CREATABLE_TYPES: Array<{ value: 'expense' | 'income' | 'transfer'; label: string }> = [
  { value: 'expense', label: 'Expense' },
  { value: 'income', label: 'Income' },
  { value: 'transfer', label: 'Transfer' },
];

export const TransactionModal: React.FC<TransactionModalProps> = ({
  isOpen,
  onClose,
  transaction,
  defaultType = 'expense',
}) => {
  const { accounts, categories, settings, refreshAll, notify } = useApp();
  const symbol = settings?.currencySymbol ?? '₹';

  const activeAccounts = useMemo(
    () => accounts.filter((a) => !a.isArchived || a.id === transaction?.accountId || a.id === transaction?.toAccountId),
    [accounts, transaction]
  );

  const defaultAccountId = useMemo(() => {
    const def = activeAccounts.find((a) => a.isDefault) ?? activeAccounts[0];
    return def?.id ?? '';
  }, [activeAccounts]);

  const [type, setType] = useState<TransactionType>('expense');
  const [amountStr, setAmountStr] = useState('');
  const [adjustmentSign, setAdjustmentSign] = useState<1 | -1>(1);
  const [date, setDate] = useState(todayIso());
  const [description, setDescription] = useState('');
  const [merchant, setMerchant] = useState('');
  const [accountId, setAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const wasOpenRef = useRef(false);
  const prevTxIdRef = useRef<string | null>(null);

  const filteredCategories = useMemo(() => {
    if (type !== 'expense' && type !== 'income') return [];
    return categories.filter((c) => c.kind === type);
  }, [categories, type]);

  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      prevTxIdRef.current = null;
      return;
    }

    const currentTxId = transaction?.id ?? null;
    if (wasOpenRef.current && prevTxIdRef.current === currentTxId) {
      return;
    }
    wasOpenRef.current = true;
    prevTxIdRef.current = currentTxId;

    setError(null);
    setConfirmDelete(false);
    setSubmitting(false);

    if (transaction) {
      setType(transaction.type);
      const absPaise = Math.abs(transaction.amountPaise);
      setAmountStr((absPaise / 100).toString());
      setAdjustmentSign(transaction.amountPaise < 0 ? -1 : 1);
      setDate(transaction.date);
      setDescription(transaction.description);
      setMerchant(transaction.merchant ?? '');
      setAccountId(transaction.accountId);
      setToAccountId(transaction.toAccountId ?? '');
      setCategoryId(transaction.categoryId ?? '');
      setNotes(transaction.notes ?? '');
    } else {
      const initialType: TransactionType = defaultType === 'adjustment' ? 'expense' : defaultType;
      setType(initialType);
      setAmountStr('');
      setAdjustmentSign(1);
      setDate(todayIso());
      setDescription('');
      setMerchant('');
      setAccountId(defaultAccountId);
      const otherAccount = activeAccounts.find((a) => a.id !== defaultAccountId);
      setToAccountId(otherAccount?.id ?? '');
      const initialCats = categories.filter((c) => c.kind === (initialType === 'income' ? 'income' : 'expense'));
      setCategoryId(initialCats[0]?.id ?? '');
      setNotes('');
    }
  }, [isOpen, transaction, defaultType, defaultAccountId, activeAccounts, categories]);

  useEffect(() => {
    if (!isOpen) return;
    if (type === 'expense' || type === 'income') {
      const valid = filteredCategories.some((c) => c.id === categoryId);
      if (!valid) {
        setCategoryId(filteredCategories[0]?.id ?? '');
      }
    }
    if (type === 'transfer') {
      if (!toAccountId || toAccountId === accountId) {
        const other = activeAccounts.find((a) => a.id !== accountId);
        setToAccountId(other?.id ?? '');
      }
    }
  }, [type, accountId, toAccountId, categoryId, filteredCategories, activeAccounts, isOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    const rawAbsPaise = Math.abs(parseRupeesToPaise(amountStr));
    if (!Number.isFinite(rawAbsPaise) || rawAbsPaise <= 0) {
      setError('Enter a valid amount greater than 0.');
      return;
    }

    if (!accountId) {
      setError('Select an account.');
      return;
    }

    if (type === 'transfer') {
      if (activeAccounts.length < 2) {
        setError('You need at least two active accounts to record a transfer.');
        return;
      }
      if (!toAccountId) {
        setError('Select a destination account.');
        return;
      }
      if (toAccountId === accountId) {
        setError('Source and destination accounts must be different.');
        return;
      }
    }

    const trimmedDesc = description.trim();
    if (!trimmedDesc && type !== 'transfer') {
      setError('Enter a description.');
      return;
    }
    const finalDesc = trimmedDesc || 'Account transfer';
    const finalPaise = type === 'adjustment' ? rawAbsPaise * adjustmentSign : rawAbsPaise;

    setSubmitting(true);
    try {
      const payload = {
        type,
        amountPaise: finalPaise,
        date: date || todayIso(),
        description: finalDesc,
        merchant: type === 'expense' || type === 'income' ? merchant.trim() || null : null,
        accountId,
        toAccountId: type === 'transfer' ? toAccountId : null,
        categoryId: type === 'expense' || type === 'income' ? categoryId || null : null,
        notes: notes.trim() || null,
      };

      if (transaction) {
        await api.transactions.update({ id: transaction.id, ...payload });
        notify('Transaction updated', { type: 'success' });
      } else {
        await api.transactions.create(payload);
        notify('Transaction added', { type: 'success' });
      }

      await refreshAll();
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save transaction';
      setError(msg);
      notify(msg, { type: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!transaction || submitting) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setSubmitting(true);
    try {
      await api.transactions.delete(transaction.id);
      await refreshAll();
      notify('Transaction deleted', { type: 'success' });
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to delete transaction';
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
      title={transaction ? 'Edit Transaction' : 'New Transaction'}
      subtitle={transaction ? 'Modify entry details or remove it from the ledger' : 'Log an expense, income, or transfer'}
      size="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {type === 'adjustment' ? (
          <div className="flex items-center justify-between rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2">
            <span className="text-xs font-medium text-amber-600 dark:text-amber-400">
              Balance Reconciliation Adjustment
            </span>
            <div className="flex rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-0.5">
              <button
                type="button"
                onClick={() => setAdjustmentSign(1)}
                className={`px-2 py-0.5 text-xs font-medium rounded transition-colors ${
                  adjustmentSign === 1
                    ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400'
                    : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                + Increase
              </button>
              <button
                type="button"
                onClick={() => setAdjustmentSign(-1)}
                className={`px-2 py-0.5 text-xs font-medium rounded transition-colors ${
                  adjustmentSign === -1
                    ? 'bg-rose-500/20 text-rose-600 dark:text-rose-400'
                    : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                - Decrease
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-1 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-950 p-1">
            {CREATABLE_TYPES.map((t) => {
              const active = type === t.value;
              const activeColors =
                t.value === 'expense'
                  ? 'bg-white dark:bg-zinc-800 text-rose-600 dark:text-rose-400 shadow-sm'
                  : t.value === 'income'
                  ? 'bg-white dark:bg-zinc-800 text-emerald-600 dark:text-emerald-400 shadow-sm'
                  : 'bg-white dark:bg-zinc-800 text-sky-600 dark:text-sky-400 shadow-sm';
              return (
                <button
                  key={t.value}
                  type="button"
                  onClick={() => setType(t.value)}
                  className={`rounded-md py-1.5 text-xs font-medium transition-all ${
                    active ? activeColors : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
                  }`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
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
                autoFocus
                data-autofocus
                required
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                placeholder="0.00"
                className={`${inputClass} pl-7 tabular-nums font-medium`}
              />
            </div>
          </div>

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
        </div>

        <div>
          <label className={labelClass}>Description</label>
          <input
            type="text"
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={
              type === 'transfer'
                ? 'e.g., ATM cash withdrawal'
                : type === 'income'
                ? 'e.g., Monthly allowance'
                : 'e.g., Chai & snacks'
            }
            className={inputClass}
          />
        </div>

        {type === 'transfer' ? (
          <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
            <div>
              <label className={labelClass}>From Account</label>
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
            <div className="pb-2.5 text-zinc-400">
              <ArrowRight className="h-4 w-4" />
            </div>
            <div>
              <label className={labelClass}>To Account</label>
              <select
                value={toAccountId}
                onChange={(e) => setToAccountId(e.target.value)}
                className={inputClass}
              >
                {activeAccounts
                  .filter((a) => a.id !== accountId)
                  .map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name}
                    </option>
                  ))}
              </select>
            </div>
          </div>
        ) : (
          <div className={`grid gap-3 ${type === 'adjustment' ? 'grid-cols-1' : 'grid-cols-2'}`}>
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

            {(type === 'expense' || type === 'income') && (
              <div>
                <label className={labelClass}>Category</label>
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className={inputClass}
                >
                  <option value="">Uncategorized</option>
                  {filteredCategories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
        )}

        {(type === 'expense' || type === 'income') && (
          <div>
            <label className={labelClass}>Merchant / Source (optional)</label>
            <input
              type="text"
              value={merchant}
              onChange={(e) => setMerchant(e.target.value)}
              placeholder={type === 'income' ? 'e.g., Company, Family' : 'e.g., Swiggy, Metro'}
              className={inputClass}
            />
          </div>
        )}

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

        {error && (
          <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
            {error}
          </p>
        )}

        <div className="flex items-center justify-between pt-2 border-t border-zinc-200 dark:border-zinc-800">
          {transaction ? (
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
              disabled={submitting || (type === 'transfer' && activeAccounts.length < 2)}
              className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-xs font-medium text-white transition-colors disabled:opacity-50"
            >
              {submitting ? 'Saving...' : transaction ? 'Save Changes' : 'Save Entry'}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
};
