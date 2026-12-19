import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, ArrowRight } from 'lucide-react';
import { useApp } from '../state/AppContext';
import { api } from '../lib/api';
import { Modal } from './ui/Modal';
import { formatMoney, parseRupeesToPaise, todayIso } from '../shared/format';

export interface TransferModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultFromAccountId?: string;
}

export const TransferModal: React.FC<TransferModalProps> = ({
  isOpen,
  onClose,
  defaultFromAccountId,
}) => {
  const { accounts, settings, refreshAll, notify } = useApp();
  const symbol = settings?.currencySymbol ?? '₹';
  const locale = settings?.locale ?? 'en-IN';

  const activeAccounts = useMemo(() => accounts.filter((a) => !a.isArchived), [accounts]);

  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [amountStr, setAmountStr] = useState('');
  const [date, setDate] = useState(todayIso());
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;

    setError(null);
    setSubmitting(false);
    setAmountStr('');
    setDate(todayIso());
    setDescription('');

    const fallbackFrom =
      (defaultFromAccountId && activeAccounts.some((a) => a.id === defaultFromAccountId)
        ? defaultFromAccountId
        : activeAccounts.find((a) => a.isDefault)?.id ?? activeAccounts[0]?.id) ?? '';
    const fallbackTo = activeAccounts.find((a) => a.id !== fallbackFrom)?.id ?? '';

    setFromId(fallbackFrom);
    setToId(fallbackTo);
  }, [isOpen, defaultFromAccountId, activeAccounts]);

  const fromAccount = activeAccounts.find((a) => a.id === fromId);
  const toAccount = activeAccounts.find((a) => a.id === toId);

  const handleSwap = () => {
    if (!fromId || !toId) return;
    setFromId(toId);
    setToId(fromId);
  };

  const handleFromChange = (newFromId: string) => {
    setFromId(newFromId);
    if (newFromId === toId) {
      const other = activeAccounts.find((a) => a.id !== newFromId);
      setToId(other?.id ?? '');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    const amountPaise = Math.abs(parseRupeesToPaise(amountStr));
    if (!Number.isFinite(amountPaise) || amountPaise <= 0) {
      setError('Enter an amount greater than 0.');
      return;
    }
    if (!fromId || !toId) {
      setError('Select both source and destination accounts.');
      return;
    }
    if (fromId === toId) {
      setError('Source and destination accounts must be different.');
      return;
    }

    const defaultDesc =
      fromAccount && toAccount
        ? `Transfer: ${fromAccount.name} → ${toAccount.name}`
        : 'Account transfer';

    setSubmitting(true);
    try {
      await api.transactions.create({
        type: 'transfer',
        amountPaise,
        date: date || todayIso(),
        description: description.trim() || defaultDesc,
        accountId: fromId,
        toAccountId: toId,
      });
      await refreshAll();
      notify(
        `Transferred ${formatMoney(amountPaise, symbol, locale)} to ${toAccount?.name ?? 'account'}`,
        { type: 'success' }
      );
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create transfer';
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
      title="Transfer Funds"
      subtitle="Move money between your accounts (e.g., ATM withdrawal)"
      size="sm"
    >
      {activeAccounts.length < 2 ? (
        <div className="space-y-4 py-2">
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            You need at least two active accounts to record a transfer.
          </p>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-zinc-900 dark:bg-zinc-100 px-3.5 py-2 text-xs font-medium text-white dark:text-zinc-900"
            >
              Close
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
            <div>
              <label className={labelClass}>From</label>
              <select
                value={fromId}
                onChange={(e) => handleFromChange(e.target.value)}
                className={inputClass}
              >
                {activeAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))}
              </select>
              {fromAccount && (
                <p className="mt-1 text-[11px] tabular-nums text-zinc-500">
                  Bal: {formatMoney(fromAccount.currentBalancePaise, symbol, locale)}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={handleSwap}
              title="Swap accounts"
              className="mb-6 flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
            </button>

            <div>
              <label className={labelClass}>To</label>
              <select
                value={toId}
                onChange={(e) => setToId(e.target.value)}
                className={inputClass}
              >
                {activeAccounts
                  .filter((a) => a.id !== fromId)
                  .map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name}
                    </option>
                  ))}
              </select>
              {toAccount && (
                <p className="mt-1 text-[11px] tabular-nums text-zinc-500">
                  Bal: {formatMoney(toAccount.currentBalancePaise, symbol, locale)}
                </p>
              )}
            </div>
          </div>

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
            <label className={labelClass}>Note / Description (optional)</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={
                fromAccount && toAccount
                  ? `e.g., ATM withdrawal (${fromAccount.name} → ${toAccount.name})`
                  : 'e.g., ATM withdrawal'
              }
              className={inputClass}
            />
          </div>

          {error && (
            <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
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
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 px-4 py-2 text-xs font-medium text-white transition-colors disabled:opacity-50"
            >
              <span>{submitting ? 'Transferring...' : 'Move Funds'}</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
};
