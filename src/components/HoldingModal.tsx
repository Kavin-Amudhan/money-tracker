import React, { useEffect, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useApp } from '../state/AppContext';
import { api } from '../lib/api';
import { Modal } from './ui/Modal';
import type { InvestmentAssetType, InvestmentHolding } from '../shared/types';
import { formatMoney, parseRupeesToPaise } from '../shared/format';

export interface HoldingModalProps {
  isOpen: boolean;
  onClose: () => void;
  holding?: InvestmentHolding | null;
}

const ASSET_TYPES: Array<{ value: InvestmentAssetType; label: string }> = [
  { value: 'stock', label: 'Stock' },
  { value: 'mutual_fund', label: 'Mutual Fund' },
  { value: 'etf', label: 'ETF' },
];

function paiseToInputStr(paise: number): string {
  if (!Number.isFinite(paise) || paise <= 0) return '0';
  return (paise / 100).toString();
}

function parseNonNegNumber(raw: string): number {
  const cleaned = raw.replace(/[,\s]/g, '').trim();
  if (!cleaned) return 0;
  const num = Number(cleaned);
  return Number.isFinite(num) && num >= 0 ? num : Number.NaN;
}

function parseNonNegPaise(raw: string): number {
  const cleaned = raw.replace(/[₹$€£,\s]/g, '').trim();
  if (!cleaned) return 0;
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(cleaned)) return Number.NaN;
  return Math.max(0, parseRupeesToPaise(cleaned));
}

export const HoldingModal: React.FC<HoldingModalProps> = ({ isOpen, onClose, holding }) => {
  const { settings, refreshAll, notify } = useApp();
  const symbolChar = settings?.currencySymbol ?? '₹';
  const locale = settings?.locale ?? 'en-IN';

  const [name, setName] = useState('');
  const [assetType, setAssetType] = useState<InvestmentAssetType>('stock');
  const [symbol, setSymbol] = useState('');
  const [isin, setIsin] = useState('');
  const [qtyStr, setQtyStr] = useState('0');
  const [avgBuyStr, setAvgBuyStr] = useState('0');
  const [currentPriceStr, setCurrentPriceStr] = useState('0');
  const [investedStr, setInvestedStr] = useState('0');
  const [currentValueStr, setCurrentValueStr] = useState('0');
  const [notes, setNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const wasOpenRef = useRef(false);
  const prevHoldingIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      prevHoldingIdRef.current = null;
      return;
    }

    const nextId = holding?.id ?? null;
    if (wasOpenRef.current && prevHoldingIdRef.current === nextId) {
      return;
    }
    wasOpenRef.current = true;
    prevHoldingIdRef.current = nextId;

    setError(null);
    setConfirmDelete(false);
    setSubmitting(false);

    if (holding) {
      setName(holding.name);
      setAssetType(holding.assetType);
      setSymbol(holding.symbol ?? '');
      setIsin(holding.isin ?? '');
      setQtyStr(holding.quantity > 0 ? holding.quantity.toString() : '0');
      setAvgBuyStr(paiseToInputStr(holding.avgBuyPricePaise));
      setCurrentPriceStr(paiseToInputStr(holding.currentPricePaise));
      setInvestedStr(paiseToInputStr(holding.investedPaise));
      setCurrentValueStr(paiseToInputStr(holding.currentValuePaise));
      setNotes(holding.notes ?? '');
    } else {
      setName('');
      setAssetType('stock');
      setSymbol('');
      setIsin('');
      setQtyStr('');
      setAvgBuyStr('');
      setCurrentPriceStr('');
      setInvestedStr('');
      setCurrentValueStr('');
      setNotes('');
    }
  }, [isOpen, holding]);

  const handleQtyChange = (val: string) => {
    setQtyStr(val);
    const qty = parseNonNegNumber(val);
    if (!Number.isFinite(qty) || qty <= 0) return;

    const avgPaise = parseNonNegPaise(avgBuyStr);
    if (Number.isFinite(avgPaise) && avgPaise > 0) {
      setInvestedStr(paiseToInputStr(Math.round(qty * avgPaise)));
    }
    const curPaise = parseNonNegPaise(currentPriceStr);
    if (Number.isFinite(curPaise) && curPaise > 0) {
      setCurrentValueStr(paiseToInputStr(Math.round(qty * curPaise)));
    }
  };

  const handleAvgBuyChange = (val: string) => {
    setAvgBuyStr(val);
    const qty = parseNonNegNumber(qtyStr);
    const avgPaise = parseNonNegPaise(val);
    if (Number.isFinite(qty) && qty > 0 && Number.isFinite(avgPaise) && avgPaise >= 0) {
      setInvestedStr(paiseToInputStr(Math.round(qty * avgPaise)));
    }
  };

  const handleCurrentPriceChange = (val: string) => {
    setCurrentPriceStr(val);
    const qty = parseNonNegNumber(qtyStr);
    const curPaise = parseNonNegPaise(val);
    if (Number.isFinite(qty) && qty > 0 && Number.isFinite(curPaise) && curPaise >= 0) {
      setCurrentValueStr(paiseToInputStr(Math.round(qty * curPaise)));
    }
  };

  const investedPreviewPaise = parseNonNegPaise(investedStr);
  const currentPreviewPaise = parseNonNegPaise(currentValueStr);
  const pnlPreviewPaise =
    Number.isFinite(investedPreviewPaise) && Number.isFinite(currentPreviewPaise)
      ? currentPreviewPaise - investedPreviewPaise
      : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError(null);

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Holding name is required.');
      return;
    }

    const quantity = parseNonNegNumber(qtyStr);
    const avgBuyPricePaise = parseNonNegPaise(avgBuyStr);
    const currentPricePaise = parseNonNegPaise(currentPriceStr);
    const investedPaise = parseNonNegPaise(investedStr);
    const currentValuePaise = parseNonNegPaise(currentValueStr);

    if (
      !Number.isFinite(quantity) ||
      !Number.isFinite(avgBuyPricePaise) ||
      !Number.isFinite(currentPricePaise) ||
      !Number.isFinite(investedPaise) ||
      !Number.isFinite(currentValuePaise)
    ) {
      setError('All numeric fields must be valid non-negative numbers.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        name: trimmedName,
        assetType,
        symbol: symbol.trim() || null,
        isin: isin.trim().toUpperCase() || null,
        quantity,
        avgBuyPricePaise,
        currentPricePaise,
        investedPaise,
        currentValuePaise,
        dayChangePct: holding?.dayChangePct ?? null,
        notes: notes.trim() || null,
      };

      if (holding) {
        await api.investments.update({ id: holding.id, ...payload });
        notify(`Updated "${trimmedName}"`, { type: 'success' });
      } else {
        await api.investments.create(payload);
        notify(`Added "${trimmedName}"`, { type: 'success' });
      }

      await refreshAll();
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save holding';
      setError(msg);
      notify(msg, { type: 'error' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!holding || submitting) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setSubmitting(true);
    try {
      await api.investments.delete(holding.id);
      await refreshAll();
      notify(`Deleted "${holding.name}"`, { type: 'info' });
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to delete holding';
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
      title={holding ? 'Edit Holding' : 'Add Holding'}
      subtitle={
        holding
          ? 'Update units, price, or ticker/AMFI code'
          : 'Add a Groww stock, mutual fund, or ETF manually'
      }
      size="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-3 gap-1 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-950 p-1">
          {ASSET_TYPES.map((t) => {
            const active = assetType === t.value;
            return (
              <button
                key={t.value}
                type="button"
                onClick={() => setAssetType(t.value)}
                className={`rounded-md py-1.5 text-xs font-medium transition-all ${
                  active
                    ? 'bg-white dark:bg-zinc-800 text-indigo-600 dark:text-indigo-400 shadow-sm'
                    : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        <div>
          <label className={labelClass}>Holding Name</label>
          <input
            type="text"
            autoFocus
            data-autofocus
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={
              assetType === 'mutual_fund'
                ? 'e.g., Parag Parikh Flexi Cap Fund Direct Growth'
                : assetType === 'etf'
                ? 'e.g., Nippon India Nifty 50 BeES'
                : 'e.g., Tata Motors'
            }
            className={inputClass}
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelClass}>
              {assetType === 'mutual_fund' ? 'AMFI Scheme Code (optional)' : 'Ticker Symbol (optional)'}
            </label>
            <input
              type="text"
              value={symbol}
              onChange={(e) => setSymbol(e.target.value)}
              placeholder={assetType === 'mutual_fund' ? 'e.g., 122639' : 'e.g., TATAMOTORS.NS'}
              className={inputClass}
            />
            <p className="mt-1 text-[10px] text-zinc-500">
              Leave blank to auto-detect on Refresh
            </p>
          </div>

          <div>
            <label className={labelClass}>ISIN (optional)</label>
            <input
              type="text"
              value={isin}
              onChange={(e) => setIsin(e.target.value)}
              placeholder="e.g., INE155A01022"
              className={`${inputClass} uppercase`}
            />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className={labelClass}>Qty / Units</label>
            <input
              type="number"
              step="any"
              min="0"
              value={qtyStr}
              onChange={(e) => handleQtyChange(e.target.value)}
              placeholder="0"
              className={`${inputClass} tabular-nums`}
            />
          </div>

          <div>
            <label className={labelClass}>Avg Buy ({symbolChar})</label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={avgBuyStr}
              onChange={(e) => handleAvgBuyChange(e.target.value)}
              placeholder="0.00"
              className={`${inputClass} tabular-nums`}
            />
          </div>

          <div>
            <label className={labelClass}>
              {assetType === 'mutual_fund' ? `NAV (${symbolChar})` : `LTP (${symbolChar})`}
            </label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={currentPriceStr}
              onChange={(e) => handleCurrentPriceChange(e.target.value)}
              placeholder="0.00"
              className={`${inputClass} tabular-nums`}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelClass}>Invested ({symbolChar})</label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={investedStr}
              onChange={(e) => setInvestedStr(e.target.value)}
              placeholder="0.00"
              className={`${inputClass} tabular-nums font-medium`}
            />
          </div>

          <div>
            <label className={labelClass}>Current Value ({symbolChar})</label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={currentValueStr}
              onChange={(e) => setCurrentValueStr(e.target.value)}
              placeholder="0.00"
              className={`${inputClass} tabular-nums font-medium`}
            />
          </div>
        </div>

        {(Number.isFinite(investedPreviewPaise) && investedPreviewPaise > 0) ||
        (Number.isFinite(currentPreviewPaise) && currentPreviewPaise > 0) ? (
          <div className="flex items-center justify-between rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/60 px-3 py-2 text-xs">
            <span className="text-zinc-500">Unrealized P&amp;L</span>
            <span
              className={`font-semibold tabular-nums ${
                pnlPreviewPaise >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {formatMoney(pnlPreviewPaise, symbolChar, locale, { signed: true })}
            </span>
          </div>
        ) : null}

        <div>
          <label className={labelClass}>Notes (optional)</label>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g., Long-term core SIP"
            className={inputClass}
          />
        </div>

        {error && (
          <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
            {error}
          </p>
        )}

        <div className="flex items-center justify-between pt-2 border-t border-zinc-200 dark:border-zinc-800">
          {holding ? (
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
              {submitting ? 'Saving...' : holding ? 'Save Changes' : 'Save Holding'}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
};
