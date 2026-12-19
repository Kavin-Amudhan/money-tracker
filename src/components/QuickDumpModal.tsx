import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatMoney, parseRupeesToPaise, todayIso } from '../shared/format';
import type {
  AiProviderType,
  CreateTransactionInput,
  ParsedDraftTransaction,
} from '../shared/types';
import { useApp } from '../state/AppContext';
import { Modal } from './ui/Modal';

interface QuickDumpModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialText?: string;
  autoParse?: boolean;
}

interface EditableDraft extends ParsedDraftTransaction {
  amountText: string;
}

const EXAMPLE_DUMP =
  'had 45 chai in cash, paid 280 swiggy on upi, withdrew 500 cash from atm, got 3000 allowance in bank';

const PROVIDER_LABELS: Record<AiProviderType, string> = {
  gemini: 'Gemini',
  openai_compat: 'OpenAI',
  ollama: 'Ollama',
  offline: 'Offline',
};

function paiseToEditableText(paise: number): string {
  if (!paise) return '';
  const rupees = paise / 100;
  return Number.isInteger(rupees) ? String(rupees) : rupees.toFixed(2).replace(/\.?0+$/, '');
}

export function QuickDumpModal({
  isOpen,
  onClose,
  initialText = '',
  autoParse = false,
}: QuickDumpModalProps) {
  const { accounts, categories, settings, refreshAll, notify } = useApp();

  const [rawText, setRawText] = useState('');
  const [drafts, setDrafts] = useState<EditableDraft[]>([]);
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [parseWarning, setParseWarning] = useState<string | null>(null);
  const [usedFallback, setUsedFallback] = useState(false);
  const [providerUsed, setProviderUsed] = useState<AiProviderType | null>(null);
  const [error, setError] = useState<string | null>(null);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const wasOpenRef = useRef(false);

  const symbol = settings?.currencySymbol ?? '₹';
  const locale = settings?.locale ?? 'en-IN';
  const configuredProvider: AiProviderType = settings?.aiProvider ?? 'offline';

  const activeAccounts = useMemo(
    () => accounts.filter((a) => !a.isArchived),
    [accounts]
  );

  const defaultAccountId = useMemo(
    () =>
      activeAccounts.find((a) => a.isDefault)?.id ?? activeAccounts[0]?.id ?? '',
    [activeAccounts]
  );

  const defaultTransferToId = useMemo(
    () =>
      activeAccounts.find((a) => a.id !== defaultAccountId)?.id ??
      defaultAccountId,
    [activeAccounts, defaultAccountId]
  );

  const expenseCategories = useMemo(
    () => categories.filter((c) => c.kind === 'expense'),
    [categories]
  );

  const incomeCategories = useMemo(
    () => categories.filter((c) => c.kind === 'income'),
    [categories]
  );

  const runParse = useCallback(
    async (inputText: string) => {
      const trimmed = inputText.trim();
      if (!trimmed) {
        setError('Enter one or more transactions in plain English first.');
        return;
      }

      setParsing(true);
      setError(null);
      try {
        const result = await api.ai.parse(trimmed, todayIso());
        const mapped: EditableDraft[] = result.items.map((item) => ({
          ...item,
          amountText: paiseToEditableText(item.amountPaise),
        }));
        setDrafts(mapped);
        setUsedFallback(result.usedFallback);
        setProviderUsed(result.providerUsed);
        setParseWarning(result.warning ?? null);
        if (mapped.length === 0) {
          setError(
            'Could not detect any transactions. Try including amounts like "45 chai in cash" or add a row manually.'
          );
        }
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Failed to parse input text'
        );
      } finally {
        setParsing(false);
      }
    },
    []
  );

  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = isOpen;

    if (!isOpen || wasOpen) return;

    setRawText(initialText);
    setDrafts([]);
    setParseWarning(null);
    setUsedFallback(false);
    setProviderUsed(null);
    setError(null);
    setParsing(false);
    setSaving(false);

    if (autoParse && initialText.trim()) {
      void runParse(initialText);
    }
  }, [isOpen, initialText, autoParse, runParse]);

  const addEmptyRow = () => {
    const tempId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `draft-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

    setDrafts((prev) => [
      ...prev,
      {
        tempId,
        type: 'expense',
        amountPaise: 0,
        amountText: '',
        date: todayIso(),
        description: '',
        merchant: null,
        accountId: defaultAccountId,
        toAccountId: null,
        categoryId: expenseCategories[0]?.id ?? null,
        notes: null,
        confidence: 'high',
        rawSnippet: '',
      },
    ]);
  };

  const updateDraft = (tempId: string, patch: Partial<EditableDraft>) => {
    setDrafts((prev) =>
      prev.map((row) => (row.tempId === tempId ? { ...row, ...patch } : row))
    );
  };

  const handleTypeChange = (
    row: EditableDraft,
    nextType: 'expense' | 'income' | 'transfer'
  ) => {
    if (nextType === 'transfer') {
      const targetId =
        row.toAccountId && row.toAccountId !== row.accountId
          ? row.toAccountId
          : activeAccounts.find((a) => a.id !== row.accountId)?.id ??
            defaultTransferToId;
      updateDraft(row.tempId, {
        type: nextType,
        toAccountId: targetId,
        categoryId: null,
      });
      return;
    }

    const pool = nextType === 'income' ? incomeCategories : expenseCategories;
    const keepCat = pool.some((c) => c.id === row.categoryId)
      ? row.categoryId
      : pool[0]?.id ?? null;

    updateDraft(row.tempId, {
      type: nextType,
      toAccountId: null,
      categoryId: keepCat,
    });
  };

  const removeDraft = (tempId: string) => {
    setDrafts((prev) => prev.filter((row) => row.tempId !== tempId));
  };

  const accountDeltas = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of drafts) {
      if (row.amountPaise <= 0 || !row.accountId) continue;
      if (row.type === 'expense') {
        map.set(row.accountId, (map.get(row.accountId) ?? 0) - row.amountPaise);
      } else if (row.type === 'income') {
        map.set(row.accountId, (map.get(row.accountId) ?? 0) + row.amountPaise);
      } else if (row.type === 'transfer') {
        map.set(row.accountId, (map.get(row.accountId) ?? 0) - row.amountPaise);
        if (row.toAccountId && row.toAccountId !== row.accountId) {
          map.set(
            row.toAccountId,
            (map.get(row.toAccountId) ?? 0) + row.amountPaise
          );
        }
      }
    }
    return activeAccounts
      .map((acc) => {
        const delta = map.get(acc.id) ?? 0;
        return {
          account: acc,
          delta,
          projected: acc.currentBalancePaise + delta,
        };
      })
      .filter((entry) => entry.delta !== 0);
  }, [drafts, activeAccounts]);

  const handleCommit = useCallback(async () => {
    if (saving || parsing || drafts.length === 0) return;

    for (let i = 0; i < drafts.length; i++) {
      const row = drafts[i];
      if (!Number.isFinite(row.amountPaise) || row.amountPaise <= 0) {
        setError(`Row ${i + 1}: enter an amount greater than 0.`);
        return;
      }
      if (!row.description.trim()) {
        setError(`Row ${i + 1}: enter a short description.`);
        return;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date)) {
        setError(`Row ${i + 1}: select a valid date.`);
        return;
      }
      if (!row.accountId) {
        setError(`Row ${i + 1}: select an account.`);
        return;
      }
      if (row.type === 'transfer') {
        if (!row.toAccountId) {
          setError(`Row ${i + 1}: select a destination account for transfer.`);
          return;
        }
        if (row.toAccountId === row.accountId) {
          setError(
            `Row ${i + 1}: source and destination accounts must be different.`
          );
          return;
        }
      }
    }

    const inputs: CreateTransactionInput[] = drafts.map((row) => ({
      type: row.type,
      amountPaise: row.amountPaise,
      date: row.date || todayIso(),
      description: row.description.trim(),
      merchant: row.merchant,
      accountId: row.accountId,
      toAccountId: row.type === 'transfer' ? row.toAccountId : null,
      categoryId: row.type === 'transfer' ? null : row.categoryId,
      notes: row.notes,
      rawInput: row.rawSnippet || rawText.trim() || null,
    }));

    setSaving(true);
    setError(null);
    try {
      const created = await api.transactions.createBatch(inputs);
      await refreshAll();
      onClose();
      notify(
        `Saved ${created.length} ${created.length === 1 ? 'entry' : 'entries'}`,
        {
          type: 'success',
          actionLabel: 'Undo',
          onAction: async () => {
            try {
              await api.transactions.deleteBatch(created.map((t) => t.id));
              await refreshAll();
              notify('Reverted saved entries', { type: 'info' });
            } catch (undoErr) {
              notify(
                undoErr instanceof Error
                  ? undoErr.message
                  : 'Failed to undo entries',
                { type: 'error' }
              );
            }
          },
        }
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to save transactions'
      );
    } finally {
      setSaving(false);
    }
  }, [drafts, notify, onClose, parsing, rawText, refreshAll, saving]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        if (parsing || saving) return;
        const isTextareaFocused = document.activeElement === textareaRef.current;
        if (drafts.length === 0 || isTextareaFocused) {
          void runParse(rawText);
          return;
        }
        void handleCommit();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drafts.length, handleCommit, isOpen, parsing, rawText, runParse, saving]);

  const badgeProvider = providerUsed ?? configuredProvider;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Quick Dump"
      subtitle="Type or paste expenses, income, and ATM transfers in plain English."
      size="xl"
    >
      <div className="space-y-4">
        {/* Input area */}
        <div className="rounded-xl border border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#09090b] p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#18181b] px-2.5 py-0.5 text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
              <Sparkles className="w-3 h-3 text-sky-500" />
              Parser: {PROVIDER_LABELS[badgeProvider]}
            </span>

            <button
              type="button"
              onClick={() => setRawText(EXAMPLE_DUMP)}
              className="text-[11px] text-sky-600 dark:text-sky-400 hover:underline truncate max-w-[360px]"
              title={EXAMPLE_DUMP}
            >
              Try example dump
            </button>
          </div>

          <textarea
            ref={textareaRef}
            data-autofocus
            rows={3}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder='e.g. "had 45 chai in cash, paid 280 swiggy on upi, withdrew 500 cash from atm, got 3000 allowance in bank"'
            className="w-full resize-none bg-transparent text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-600 focus:outline-none leading-relaxed"
          />

          <div className="flex items-center justify-between gap-2 pt-1 border-t border-zinc-200/80 dark:border-[#27272a]">
            <span className="text-[11px] text-zinc-500 dark:text-zinc-500">
              Supports multi-line notes, <code className="font-mono">@upi</code>,{' '}
              <code className="font-mono">#food</code>, <code className="font-mono">yesterday</code>
            </span>

            <button
              type="button"
              disabled={parsing || !rawText.trim()}
              onClick={() => void runParse(rawText)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 px-3 py-1.5 text-xs font-semibold hover:opacity-90 disabled:opacity-40 transition-opacity"
            >
              {parsing ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Parsing…
                </>
              ) : (
                <>
                  {drafts.length > 0 ? 'Re-parse' : 'Parse'}
                  <kbd className="rounded bg-white/15 dark:bg-black/10 px-1 py-0.5 text-[10px] font-mono">
                    Ctrl+Enter
                  </kbd>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Fallback or validation banners */}
        {(usedFallback || parseWarning) && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              {parseWarning ||
                'Used offline deterministic parser fallback. Review fields before saving.'}
            </span>
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-400">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Projected account deltas */}
        {accountDeltas.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
              Projected impact:
            </span>
            {accountDeltas.map(({ account, delta, projected }) => (
              <div
                key={account.id}
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#18181b] px-2.5 py-1 text-[11px] tabular-nums"
              >
                <span className="font-medium text-zinc-700 dark:text-zinc-300">
                  {account.name}
                </span>
                <span
                  className={
                    delta >= 0
                      ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                      : 'font-semibold text-rose-600 dark:text-rose-400'
                  }
                >
                  {formatMoney(delta, symbol, locale, { signed: true })}
                </span>
                <ArrowRight className="w-3 h-3 text-zinc-400" />
                <span className="text-zinc-500 dark:text-zinc-400">
                  {formatMoney(projected, symbol, locale)}
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Preview rows */}
        {drafts.length > 0 ? (
          <div className="space-y-2.5">
            {drafts.map((row, idx) => {
              const categoryOptions =
                row.type === 'income' ? incomeCategories : expenseCategories;

              return (
                <div
                  key={row.tempId}
                  className="rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#18181b] p-3 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-mono text-zinc-400 w-5">
                      #{idx + 1}
                    </span>

                    <select
                      aria-label={`Row ${idx + 1} type`}
                      value={row.type}
                      onChange={(e) =>
                        handleTypeChange(
                          row,
                          e.target.value as 'expense' | 'income' | 'transfer'
                        )
                      }
                      className="rounded-md border border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#09090b] px-2 py-1 text-xs font-medium text-zinc-800 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
                    >
                      <option value="expense">Expense</option>
                      <option value="income">Income</option>
                      <option value="transfer">Transfer</option>
                    </select>

                    <div className="relative w-28">
                      <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-zinc-400">
                        {symbol}
                      </span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        aria-label={`Row ${idx + 1} amount`}
                        value={row.amountText}
                        onChange={(e) =>
                          updateDraft(row.tempId, {
                            amountText: e.target.value,
                            amountPaise: parseRupeesToPaise(e.target.value),
                          })
                        }
                        placeholder="0"
                        className="w-full rounded-md border border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#09090b] pl-6 pr-2 py-1 text-xs font-semibold tabular-nums text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
                      />
                    </div>

                    <input
                      type="text"
                      aria-label={`Row ${idx + 1} description`}
                      value={row.description}
                      onChange={(e) =>
                        updateDraft(row.tempId, { description: e.target.value })
                      }
                      placeholder="Description"
                      className="flex-1 min-w-[160px] rounded-md border border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#09090b] px-2.5 py-1 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-sky-500"
                    />

                    <input
                      type="date"
                      aria-label={`Row ${idx + 1} date`}
                      value={row.date}
                      onChange={(e) =>
                        updateDraft(row.tempId, { date: e.target.value })
                      }
                      className="rounded-md border border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#09090b] px-2 py-1 text-xs tabular-nums text-zinc-800 dark:text-zinc-200 focus:outline-none focus:ring-1 focus:ring-sky-500"
                    />

                    <button
                      type="button"
                      onClick={() => removeDraft(row.tempId)}
                      aria-label={`Remove row ${idx + 1}`}
                      className="rounded-md p-1 text-zinc-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pl-7">
                    <select
                      aria-label={`Row ${idx + 1} account`}
                      value={row.accountId}
                      onChange={(e) =>
                        updateDraft(row.tempId, { accountId: e.target.value })
                      }
                      className="rounded-md border border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#09090b] px-2 py-1 text-xs text-zinc-700 dark:text-zinc-200 focus:outline-none focus:ring-1 focus:ring-sky-500"
                    >
                      {activeAccounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {row.type === 'transfer' ? `From: ${acc.name}` : acc.name}
                        </option>
                      ))}
                    </select>

                    {row.type === 'transfer' ? (
                      <>
                        <ArrowRight className="w-3.5 h-3.5 text-zinc-400" />
                        <select
                          aria-label={`Row ${idx + 1} destination account`}
                          value={row.toAccountId ?? ''}
                          onChange={(e) =>
                            updateDraft(row.tempId, {
                              toAccountId: e.target.value,
                            })
                          }
                          className="rounded-md border border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#09090b] px-2 py-1 text-xs text-zinc-700 dark:text-zinc-200 focus:outline-none focus:ring-1 focus:ring-sky-500"
                        >
                          {activeAccounts.map((acc) => (
                            <option key={acc.id} value={acc.id}>
                              To: {acc.name}
                            </option>
                          ))}
                        </select>
                      </>
                    ) : (
                      <select
                        aria-label={`Row ${idx + 1} category`}
                        value={row.categoryId ?? ''}
                        onChange={(e) =>
                          updateDraft(row.tempId, {
                            categoryId: e.target.value || null,
                          })
                        }
                        className="rounded-md border border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#09090b] px-2 py-1 text-xs text-zinc-700 dark:text-zinc-200 focus:outline-none focus:ring-1 focus:ring-sky-500"
                      >
                        {categoryOptions.map((cat) => (
                          <option key={cat.id} value={cat.id}>
                            {cat.name}
                          </option>
                        ))}
                      </select>
                    )}

                    {row.confidence !== 'high' && (
                      <span className="ml-auto rounded px-1.5 py-0.5 text-[10px] font-medium bg-amber-500/10 text-amber-600 dark:text-amber-400">
                        {row.confidence} confidence
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}

        {/* Footer actions */}
        <div className="flex items-center justify-between gap-3 pt-2 border-t border-zinc-200 dark:border-[#27272a]">
          <button
            type="button"
            onClick={addEmptyRow}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#18181b] hover:bg-zinc-50 dark:hover:bg-zinc-800/70 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Row
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg px-3 py-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving || parsing || drafts.length === 0}
              onClick={() => void handleCommit()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white px-4 py-1.5 text-xs font-semibold disabled:opacity-40 transition-colors"
            >
              {saving ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Saving…
                </>
              ) : (
                <>
                  Save {drafts.length} {drafts.length === 1 ? 'Entry' : 'Entries'} · Ctrl+Enter
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
