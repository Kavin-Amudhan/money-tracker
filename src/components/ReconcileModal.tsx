import React, { useEffect, useRef, useState } from 'react';
import { Scale } from 'lucide-react';
import { useApp } from '../state/AppContext';
import { api } from '../lib/api';
import { Modal } from './ui/Modal';
import { AccountIcon } from './ui/AccountIcon';
import type { AccountWithBalance } from '../shared/types';
import { formatMoney, parseRupeesToPaise, todayIso } from '../shared/format';

export interface ReconcileModalProps {
  isOpen: boolean;
  onClose: () => void;
  account: AccountWithBalance | null;
}

export const ReconcileModal: React.FC<ReconcileModalProps> = ({ isOpen, onClose, account }) => {
  const { settings, refreshAll, notify } = useApp();
  const symbol = settings?.currencySymbol ?? '₹';
  const locale = settings?.locale ?? 'en-IN';

  const [actualStr, setActualStr] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const wasOpenRef = useRef(false);
  const prevAccountIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isOpen || !account) {
      wasOpenRef.current = false;
      prevAccountIdRef.current = null;
      return;
    }
    if (wasOpenRef.current && prevAccountIdRef.current === account.id) {
      return;
    }
    wasOpenRef.current = true;
    prevAccountIdRef.current = account.id;
    setActualStr((account.currentBalancePaise / 100).toString());
    setNotes('');
    setError(null);
    setSubmitting(false);
  }, [isOpen, account]);

  if (!account) return null;

  const cleaned = actualStr.replace(/[₹$€£,\s]/g, '').trim();
  const isValidNumber = /^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(cleaned);
  const actualPaise = isValidNumber
    ? parseRupeesToPaise(cleaned)
    : account.currentBalancePaise;
  const diffPaise = actualPaise - account.currentBalancePaise;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (!isValidNumber) {
      setError('Enter a valid balance.');
      return;
    }
    if (diffPaise === 0) {
      notify('Balance already matches recorded balance', { type: 'info' });
      onClose();
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await api.accounts.reconcile({
        accountId: account.id,
        actualBalancePaise: actualPaise,
        date: todayIso(),
        notes: notes.trim() || undefined,
      });
      await refreshAll();
      notify(
        `Reconciled ${account.name} (${formatMoney(diffPaise, symbol, locale, { signed: true })})`,
        { type: 'success' }
      );
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to reconcile account';
      setError(msg);
      notify(msg, { type: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Reconcile Balance"
      subtitle="Match CashTrack with your actual bank or wallet balance"
      size="sm"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex items-center justify-between rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 p-3.5">
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-800"
              style={{ backgroundColor: `${account.color}18`, color: account.color }}
            >
              <AccountIcon type={account.type} className="h-4 w-4" />
            </div>
            <div>
              <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">{account.name}</div>
              <div className="text-xs text-zinc-500">Current recorded balance</div>
            </div>
          </div>
          <div className="text-sm font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
            {formatMoney(account.currentBalancePaise, symbol, locale)}
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1.5">
            Actual Current Balance ({symbol})
          </label>
          <div className="relative">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-zinc-500">
              {symbol}
            </span>
            <input
              type="number"
              step="0.01"
              autoFocus
              data-autofocus
              required
              value={actualStr}
              onChange={(e) => setActualStr(e.target.value)}
              placeholder="0.00"
              className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 pl-7 pr-3 py-2 text-sm font-medium tabular-nums text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500"
            />
          </div>
        </div>

        <div className="flex items-center justify-between rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/60 px-3.5 py-2.5">
          <div className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400">
            <Scale className="h-3.5 w-3.5" />
            <span>Adjustment difference</span>
          </div>
          {isValidNumber ? (
            <span
              className={`text-sm font-semibold tabular-nums ${
                diffPaise > 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : diffPaise < 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-zinc-500'
              }`}
            >
              {diffPaise === 0
                ? formatMoney(0, symbol, locale)
                : formatMoney(diffPaise, symbol, locale, { signed: true })}
            </span>
          ) : (
            <span className="text-xs text-zinc-400">—</span>
          )}
        </div>

        <div>
          <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1.5">
            Notes (optional)
          </label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g., Counted cash in wallet"
            className="w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500"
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
            disabled={submitting || !isValidNumber}
            className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-xs font-medium text-white transition-colors disabled:opacity-50"
          >
            {submitting
              ? 'Reconciling...'
              : diffPaise === 0
              ? 'Balances Match'
              : 'Post Adjustment'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
