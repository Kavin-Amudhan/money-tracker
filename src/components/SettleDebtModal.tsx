import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { api } from '../lib/api';
import { formatMoney, parseRupeesToPaise, todayIso } from '../shared/format';
import type { DebtRecord } from '../shared/types';
import { useApp } from '../state/AppContext';
import { Modal } from './ui/Modal';

export interface PersonSettlementTarget {
  personName: string;
  openCount: number;
  owedToMePaise: number;
  iOwePaise: number;
  netPaise: number;
}

export interface SettleDebtModalProps {
  isOpen: boolean;
  onClose: () => void;
  debt?: DebtRecord | null;
  personTarget?: PersonSettlementTarget | null;
}

export const SettleDebtModal: React.FC<SettleDebtModalProps> = ({
  isOpen,
  onClose,
  debt,
  personTarget,
}) => {
  const { accounts, categories, settings, refreshAll, notify } = useApp();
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

  const isPersonMode = Boolean(!debt && personTarget);

  // Determine whether settlement money flows IN (income) or OUT (expense)
  const isInflow = debt
    ? debt.direction === 'owed_to_me'
    : (personTarget?.netPaise ?? 0) > 0;
  const isMutualZeroOffset = isPersonMode && (personTarget?.netPaise ?? 0) === 0;

  const ledgerCategoryKind = isInflow ? 'income' : 'expense';
  const filteredCategories = useMemo(
    () => categories.filter((c) => c.kind === ledgerCategoryKind),
    [categories, ledgerCategoryKind]
  );

  const [amountStr, setAmountStr] = useState('');
  const [date, setDate] = useState(todayIso());
  const [notes, setNotes] = useState('');
  const [logToLedger, setLogToLedger] = useState(true);
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const wasOpenRef = useRef(false);
  const prevTargetKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isOpen || (!debt && !personTarget)) {
      wasOpenRef.current = false;
      prevTargetKeyRef.current = null;
      return;
    }

    const targetKey = debt ? `debt:${debt.id}` : `person:${personTarget?.personName ?? ''}`;
    if (wasOpenRef.current && prevTargetKeyRef.current === targetKey) {
      return;
    }
    wasOpenRef.current = true;
    prevTargetKeyRef.current = targetKey;

    setError(null);
    setSubmitting(false);
    setDate(todayIso());
    setNotes('');
    setAccountId(defaultAccountId);

    if (debt) {
      setAmountStr((debt.remainingPaise / 100).toString());
      setLogToLedger(activeAccounts.length > 0);
    } else if (personTarget) {
      setAmountStr((Math.abs(personTarget.netPaise) / 100).toString());
      setLogToLedger(personTarget.netPaise !== 0 && activeAccounts.length > 0);
    }

    const preferredCat =
      filteredCategories.find((c) =>
        ledgerCategoryKind === 'income'
          ? c.id === 'cat_refund' || c.id === 'cat_other_income'
          : c.id === 'cat_personal_misc'
      ) ?? filteredCategories[0];
    setCategoryId(preferredCat?.id ?? '');
  }, [isOpen, debt, personTarget, defaultAccountId, activeAccounts.length, filteredCategories, ledgerCategoryKind]);

  if (!debt && !personTarget) return null;

  const parsedAmountPaise = Math.abs(parseRupeesToPaise(amountStr));
  const selectedAccount = activeAccounts.find((a) => a.id === accountId);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    if (debt) {
      if (!Number.isFinite(parsedAmountPaise) || parsedAmountPaise <= 0) {
        setError('Enter a payment amount greater than 0.');
        return;
      }
      if (parsedAmountPaise > debt.remainingPaise) {
        setError(
          `Payment cannot exceed remaining ${formatMoney(debt.remainingPaise, symbol, locale)}.`
        );
        return;
      }
      if (logToLedger && !accountId) {
        setError('Select an account to log this payment in Ledger.');
        return;
      }

      setSubmitting(true);
      try {
        const res = await api.debts.recordPayment({
          debtId: debt.id,
          amountPaise: parsedAmountPaise,
          date: date || todayIso(),
          notes: notes.trim() || null,
          logToLedger,
          accountId: logToLedger ? accountId : null,
          categoryId: logToLedger ? categoryId || null : null,
        });
        await refreshAll();
        const isFull = res.debt.status === 'settled';
        notify(
          isFull
            ? `Settled ${formatMoney(parsedAmountPaise, symbol, locale)} with ${debt.personName}`
            : `Recorded partial payment of ${formatMoney(parsedAmountPaise, symbol, locale)} (${formatMoney(res.debt.remainingPaise, symbol, locale)} left)`,
          { type: 'success' }
        );
        onClose();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to record settlement';
        setError(msg);
        notify(msg, { type: 'error' });
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (personTarget) {
      const shouldLog = !isMutualZeroOffset && logToLedger;
      if (shouldLog && !accountId) {
        setError('Select an account to log this net settlement in Ledger.');
        return;
      }

      setSubmitting(true);
      try {
        const res = await api.debts.settlePerson({
          personName: personTarget.personName,
          date: date || todayIso(),
          notes: notes.trim() || null,
          logToLedger: shouldLog,
          accountId: shouldLog ? accountId : null,
          categoryId: shouldLog ? categoryId || null : null,
        });
        await refreshAll();
        notify(
          `Settled ${res.settledCount} open ${res.settledCount === 1 ? 'IOU' : 'IOUs'} with ${personTarget.personName}`,
          { type: 'success' }
        );
        onClose();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to settle balances';
        setError(msg);
        notify(msg, { type: 'error' });
      } finally {
        setSubmitting(false);
      }
    }
  };

  const inputClass =
    'w-full rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500';
  const labelClass = 'block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1.5';

  const effectiveLedgerAmount = debt
    ? parsedAmountPaise
    : Math.abs(personTarget?.netPaise ?? 0);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={
        debt
          ? debt.direction === 'owed_to_me'
            ? `Record Repayment from ${debt.personName}`
            : `Pay Back ${debt.personName}`
          : `Settle Net with ${personTarget?.personName ?? ''}`
      }
      subtitle={
        debt
          ? debt.description
          : `Marks all ${personTarget?.openCount ?? 0} open IOUs with ${personTarget?.personName ?? ''} as settled`
      }
      size="sm"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Context Summary */}
        {debt ? (
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 p-3.5 space-y-1.5 text-xs tabular-nums">
            <div className="flex items-center justify-between">
              <span className="text-zinc-500">Original amount</span>
              <span className="font-medium text-zinc-800 dark:text-zinc-200">
                {formatMoney(debt.amountPaise, symbol, locale)}
              </span>
            </div>
            {debt.paidPaise > 0 && (
              <div className="flex items-center justify-between">
                <span className="text-zinc-500">Already paid</span>
                <span className="font-medium text-emerald-600 dark:text-emerald-400">
                  {formatMoney(debt.paidPaise, symbol, locale)}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between pt-1.5 border-t border-zinc-200 dark:border-zinc-800">
              <span className="font-medium text-zinc-700 dark:text-zinc-300">Remaining</span>
              <span
                className={`text-sm font-semibold ${
                  debt.direction === 'owed_to_me'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {formatMoney(debt.remainingPaise, symbol, locale)}
              </span>
            </div>
          </div>
        ) : personTarget ? (
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950 p-3.5 space-y-1.5 text-xs tabular-nums">
            <div className="flex items-center justify-between">
              <span className="text-zinc-500">Owed to you</span>
              <span className="font-medium text-emerald-600 dark:text-emerald-400">
                {formatMoney(personTarget.owedToMePaise, symbol, locale)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-zinc-500">You owe</span>
              <span className="font-medium text-rose-600 dark:text-rose-400">
                {formatMoney(personTarget.iOwePaise, symbol, locale)}
              </span>
            </div>
            <div className="flex items-center justify-between pt-1.5 border-t border-zinc-200 dark:border-zinc-800">
              <span className="font-medium text-zinc-700 dark:text-zinc-300">
                {personTarget.netPaise > 0
                  ? `${personTarget.personName} pays you`
                  : personTarget.netPaise < 0
                  ? `You pay ${personTarget.personName}`
                  : 'Net difference'}
              </span>
              <span
                className={`text-sm font-semibold ${
                  personTarget.netPaise >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {formatMoney(Math.abs(personTarget.netPaise), symbol, locale)}
              </span>
            </div>
          </div>
        ) : null}

        {/* Amount Input (single debt mode supports partial payments) */}
        {debt && (
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                Payment Amount ({symbol})
              </label>
              <div className="flex items-center gap-1">
                {debt.remainingPaise >= 200 && (
                  <button
                    type="button"
                    onClick={() =>
                      setAmountStr((Math.round(debt.remainingPaise / 2) / 100).toString())
                    }
                    className="rounded border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                  >
                    50%
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setAmountStr((debt.remainingPaise / 100).toString())}
                  className="rounded border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-1.5 py-0.5 text-[10px] font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  Full
                </button>
              </div>
            </div>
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
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelClass}>Date</label>
            <input
              type="date"
              required
              data-autofocus={isPersonMode ? '' : undefined}
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className={`${inputClass} tabular-nums`}
            />
          </div>
          <div>
            <label className={labelClass}>Note (optional)</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., Paid on UPI"
              className={inputClass}
            />
          </div>
        </div>

        {/* Optional Ledger Sync */}
        {isMutualZeroOffset ? (
          <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
            Balances cancel out to {formatMoney(0, symbol, locale)} — all open IOUs will be marked settled with no account transfer needed.
          </div>
        ) : activeAccounts.length > 0 ? (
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
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                  {effectiveLedgerAmount > 0 && selectedAccount
                    ? isInflow
                      ? `Credits ${formatMoney(effectiveLedgerAmount, symbol, locale)} to ${selectedAccount.name}`
                      : `Deducts ${formatMoney(effectiveLedgerAmount, symbol, locale)} from ${selectedAccount.name}`
                    : 'Creates a matching transaction in your Ledger'}
                </div>
              </div>
            </label>

            {logToLedger && (
              <div className="grid grid-cols-2 gap-2.5 pt-1 border-t border-zinc-200/80 dark:border-zinc-800">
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
            )}
          </div>
        ) : null}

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
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-xs font-medium text-white transition-colors disabled:opacity-50"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>
              {submitting
                ? 'Settling...'
                : debt
                ? parsedAmountPaise > 0 && parsedAmountPaise < debt.remainingPaise
                  ? 'Record Partial Payment'
                  : 'Mark Settled'
                : 'Settle All Open'}
            </span>
          </button>
        </div>
      </form>
    </Modal>
  );
};
