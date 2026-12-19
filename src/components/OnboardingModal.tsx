import React, { useState } from 'react';
import { Banknote, Database, KeyRound, Landmark, Sparkles } from 'lucide-react';
import { api } from '../lib/api';
import { parseRupeesToPaise } from '../shared/format';
import type { AiProviderType } from '../shared/types';
import { useApp } from '../state/AppContext';
import { Modal } from './ui/Modal';

export function OnboardingModal() {
  const { settings, refreshAll, notify } = useApp();
  const [dismissed, setDismissed] = useState(false);

  const [upiBalance, setUpiBalance] = useState('0');
  const [cashBalance, setCashBalance] = useState('0');
  const [aiMode, setAiMode] = useState<AiProviderType>('gemini');
  const [geminiApiKey, setGeminiApiKey] = useState('');
  const [loadSampleData, setLoadSampleData] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isOpen = Boolean(settings && !settings.onboardingCompleted && !dismissed);
  const symbol = settings?.currencySymbol ?? '₹';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const upiPaise = upiBalance.trim() === '' ? 0 : parseRupeesToPaise(upiBalance);
    const cashPaise = cashBalance.trim() === '' ? 0 : parseRupeesToPaise(cashBalance);

    if (upiPaise < 0 || cashPaise < 0) {
      setError('Starting balances cannot be negative.');
      return;
    }

    setError(null);
    const trimmedKey = geminiApiKey.trim();
    const resolvedProvider: AiProviderType =
      aiMode === 'gemini' && trimmedKey.length === 0 ? 'offline' : aiMode;

    setSubmitting(true);
    try {
      await api.settings.completeOnboarding({
        upiBalancePaise: upiPaise,
        cashBalancePaise: cashPaise,
        geminiApiKey: trimmedKey || undefined,
        aiProvider: resolvedProvider,
        loadSampleData,
      });
      await refreshAll();
      notify(
        loadSampleData
          ? 'CashTrack is ready with sample transactions & Groww holdings.'
          : 'CashTrack workspace initialized.',
        { type: 'success' }
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to complete setup';
      setError(msg);
      notify(msg, { type: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSkip = async () => {
    if (submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await api.settings.completeOnboarding({
        upiBalancePaise: 0,
        cashBalancePaise: 0,
        aiProvider: 'offline',
        loadSampleData: false,
      });
      await refreshAll();
    } catch {
      setDismissed(true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => setDismissed(true)}
      title="Welcome to CashTrack"
      subtitle="Track your daily cash & UPI spends alongside your Groww portfolio."
      size="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error ? (
          <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-400">
            {error}
          </div>
        ) : null}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block space-y-1.5">
            <span className="flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300">
              <Landmark className="w-3.5 h-3.5 text-sky-500" />
              UPI / Bank Balance ({symbol})
            </span>
            <input
              type="number"
              step="0.01"
              min="0"
              data-autofocus
              value={upiBalance}
              onChange={(e) => setUpiBalance(e.target.value)}
              placeholder="0"
              className="w-full rounded-lg border border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#09090b] px-3 py-2 text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-sky-500/40 focus:border-sky-500"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300">
              <Banknote className="w-3.5 h-3.5 text-emerald-500" />
              Cash in Hand ({symbol})
            </span>
            <input
              type="number"
              step="0.01"
              min="0"
              value={cashBalance}
              onChange={(e) => setCashBalance(e.target.value)}
              placeholder="0"
              className="w-full rounded-lg border border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#09090b] px-3 py-2 text-sm tabular-nums text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-sky-500/40 focus:border-sky-500"
            />
          </label>
        </div>

        <div className="space-y-2 pt-1">
          <div className="text-xs font-medium text-zinc-700 dark:text-zinc-300 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-sky-500" />
            AI Quick Dump &amp; Groww Screenshot Scanner
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setAiMode('gemini')}
              className={`rounded-lg border p-2.5 text-left transition-colors ${
                aiMode === 'gemini'
                  ? 'border-sky-500/60 bg-sky-500/10 text-zinc-900 dark:text-zinc-100'
                  : 'border-zinc-200 dark:border-[#27272a] bg-zinc-50/50 dark:bg-[#09090b] text-zinc-600 dark:text-zinc-400 hover:border-zinc-300 dark:hover:border-zinc-700'
              }`}
            >
              <div className="text-xs font-semibold">Gemini AI (Vision + Text)</div>
              <div className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                Powers Quick Dump &amp; Groww screenshot scanning
              </div>
            </button>

            <button
              type="button"
              onClick={() => setAiMode('offline')}
              className={`rounded-lg border p-2.5 text-left transition-colors ${
                aiMode === 'offline'
                  ? 'border-sky-500/60 bg-sky-500/10 text-zinc-900 dark:text-zinc-100'
                  : 'border-zinc-200 dark:border-[#27272a] bg-zinc-50/50 dark:bg-[#09090b] text-zinc-600 dark:text-zinc-400 hover:border-zinc-300 dark:hover:border-zinc-700'
              }`}
            >
              <div className="text-xs font-semibold">Offline Only</div>
              <div className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                Local text/CSV parser &amp; Windows OCR, zero API key
              </div>
            </button>
          </div>

          {aiMode === 'gemini' ? (
            <label className="block space-y-1 pt-1">
              <span className="flex items-center gap-1.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                <KeyRound className="w-3 h-3" />
                Gemini API Key (optional — powers both Quick Dump &amp; Groww Vision)
              </span>
              <input
                type="password"
                value={geminiApiKey}
                onChange={(e) => setGeminiApiKey(e.target.value)}
                placeholder="AIza..."
                className="w-full rounded-lg border border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#09090b] px-3 py-2 text-xs font-mono text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-sky-500/40 focus:border-sky-500"
              />
            </label>
          ) : null}
        </div>

        <label className="flex items-start gap-2.5 rounded-lg border border-zinc-200 dark:border-[#27272a] bg-zinc-50/70 dark:bg-[#09090b] p-3 cursor-pointer">
          <input
            type="checkbox"
            checked={loadSampleData}
            onChange={(e) => setLoadSampleData(e.target.checked)}
            className="mt-0.5 rounded border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sky-500 focus:ring-sky-500/40"
          />
          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-800 dark:text-zinc-200">
              <Database className="w-3.5 h-3.5 text-zinc-400" />
              Load 30 days of sample cash &amp; Groww data
            </div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Pre-populates everyday transactions, recurring bills, and sample Groww stock/mutual fund holdings so you can explore right away.
            </p>
          </div>
        </label>

        <div className="flex items-center justify-between pt-2 border-t border-zinc-200 dark:border-[#27272a]">
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleSkip()}
            className="rounded-lg px-3 py-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 transition-colors"
          >
            Skip for now
          </button>

          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 px-4 py-2 text-xs font-semibold hover:opacity-90 disabled:opacity-50 transition-opacity"
          >
            {submitting ? 'Setting up…' : 'Start Tracking'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
