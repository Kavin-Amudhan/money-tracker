import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  FileSpreadsheet,
  FileText,
  Plus,
  Settings,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useApp } from '../state/AppContext';
import { api } from '../lib/api';
import { Modal } from './ui/Modal';
import type {
  AiProviderType,
  CreateHoldingInput,
  InvestmentAssetType,
  ParsedDraftHolding,
  ScreenshotImageInput,
} from '../shared/types';
import { formatMoney, parseRupeesToPaise } from '../shared/format';

export interface ImportHoldingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialMode?: 'screenshot' | 'text';
}

interface AttachedScreenshot extends ScreenshotImageInput {
  id: string;
  sizeBytes: number;
}

interface EditableDraftRow {
  tempId: string;
  name: string;
  assetType: InvestmentAssetType;
  symbol: string;
  isin: string | null;
  qtyStr: string;
  avgBuyStr: string;
  currentPriceStr: string;
  investedStr: string;
  currentValueStr: string;
  dayChangePct: number | null;
}

const MAX_SCREENSHOTS = 5;
const ACCEPTED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

const EXAMPLE_GROWW_PASTE = `Tata Motors
10 shares · Avg. ₹720.50
₹8,450.00
+₹1,245.00 (+17.28%)

Parag Parikh Flexi Cap Fund Direct Growth
Invested ₹25,000  Current ₹31,420  +₹6,420 (+25.68%)

50 NIFTYBEES @ 245 current 268`;

const VISION_PROVIDER_LABELS: Record<AiProviderType, string> = {
  gemini: 'Gemini Vision',
  openai_compat: 'OpenAI Vision',
  ollama: 'Ollama Vision',
  offline: 'Windows OCR Offline',
};

const TEXT_PROVIDER_LABELS: Record<AiProviderType, string> = {
  gemini: 'Gemini AI',
  openai_compat: 'OpenAI-Compat',
  ollama: 'Ollama Local',
  offline: 'Offline Parser',
};

function makeLocalId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function paiseToStr(paise: number): string {
  if (!Number.isFinite(paise) || paise <= 0) return '0';
  return (paise / 100).toString();
}

function parseNonNegNum(raw: string): number {
  const cleaned = raw.replace(/[,\s]/g, '').trim();
  if (!cleaned) return 0;
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 ? n : Number.NaN;
}

function parseNonNegPaise(raw: string): number {
  const cleaned = raw.replace(/[₹$€£,\s]/g, '').trim();
  if (!cleaned) return 0;
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(cleaned)) return Number.NaN;
  return Math.max(0, parseRupeesToPaise(cleaned));
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function toEditableRow(item: ParsedDraftHolding): EditableDraftRow {
  return {
    tempId: item.tempId,
    name: item.name,
    assetType: item.assetType,
    symbol: item.symbol ?? '',
    isin: item.isin,
    qtyStr: item.quantity > 0 ? item.quantity.toString() : '0',
    avgBuyStr: paiseToStr(item.avgBuyPricePaise),
    currentPriceStr: paiseToStr(item.currentPricePaise),
    investedStr: paiseToStr(item.investedPaise),
    currentValueStr: paiseToStr(item.currentValuePaise),
    dayChangePct: item.dayChangePct ?? null,
  };
}

function makeBlankRow(): EditableDraftRow {
  return {
    tempId: makeLocalId('row'),
    name: '',
    assetType: 'stock',
    symbol: '',
    isin: null,
    qtyStr: '0',
    avgBuyStr: '0',
    currentPriceStr: '0',
    investedStr: '0',
    currentValueStr: '0',
    dayChangePct: null,
  };
}

function readImageFileAsDataUrl(file: File): Promise<AttachedScreenshot> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('Could not read image data.'));
        return;
      }
      resolve({
        id: makeLocalId('shot'),
        dataUrl: reader.result,
        mimeType: file.type || 'image/png',
        name: file.name || 'screenshot.png',
        sizeBytes: file.size,
      });
    };
    reader.onerror = () => reject(new Error(`Failed to read ${file.name || 'image'}.`));
    reader.readAsDataURL(file);
  });
}

export const ImportHoldingsModal: React.FC<ImportHoldingsModalProps> = ({
  isOpen,
  onClose,
  initialMode = 'screenshot',
}) => {
  const { settings, refreshAll, notify, navigateTo } = useApp();
  const symbolChar = settings?.currencySymbol ?? '₹';
  const locale = settings?.locale ?? 'en-IN';
  const activeProvider = settings?.aiProvider ?? 'offline';

  const [step, setStep] = useState<'paste' | 'preview'>('paste');
  const [inputMode, setInputMode] = useState<'screenshot' | 'text'>(initialMode);
  const [screenshots, setScreenshots] = useState<AttachedScreenshot[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [rawText, setRawText] = useState('');

  const [rows, setRows] = useState<EditableDraftRow[]>([]);
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  const [providerUsed, setProviderUsed] = useState<AiProviderType>('offline');
  const [usedFallback, setUsedFallback] = useState(false);
  const [warning, setWarning] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const wasOpenRef = useRef(false);
  const screenshotInputRef = useRef<HTMLInputElement | null>(null);
  const csvInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;

    setStep('paste');
    setInputMode(initialMode);
    setScreenshots([]);
    setIsDragging(false);
    setRawText('');
    setRows([]);
    setMode('merge');
    setProviderUsed(activeProvider);
    setUsedFallback(false);
    setWarning(null);
    setParsing(false);
    setImporting(false);
    setError(null);
  }, [isOpen, initialMode, activeProvider]);

  const appendImageFiles = useCallback(async (files: File[]) => {
    const valid = files.filter((f) => f.type.startsWith('image/') && (ACCEPTED_IMAGE_TYPES.has(f.type) || f.type === 'image/png'));
    if (valid.length === 0) {
      setError('Please attach PNG, JPG, or WebP screenshots.');
      return;
    }
    setError(null);
    try {
      const loaded = await Promise.all(valid.slice(0, MAX_SCREENSHOTS).map(readImageFileAsDataUrl));
      setScreenshots((prev) => {
        const combined = [...prev, ...loaded];
        if (combined.length > MAX_SCREENSHOTS) {
          setWarning(`Attached the first ${MAX_SCREENSHOTS} screenshots (maximum per scan).`);
        }
        return combined.slice(0, MAX_SCREENSHOTS);
      });
      setInputMode('screenshot');
      setStep('paste');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load pasted screenshot.');
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;

    const handlePaste = (e: ClipboardEvent) => {
      const imageFiles: File[] = [];
      const items = e.clipboardData?.items;
      if (items && items.length > 0) {
        for (let i = 0; i < items.length; i += 1) {
          const item = items[i];
          if (item.type && item.type.startsWith('image/')) {
            const file = item.getAsFile();
            if (file) imageFiles.push(file);
          }
        }
      } else if (e.clipboardData?.files && e.clipboardData.files.length > 0) {
        for (let i = 0; i < e.clipboardData.files.length; i += 1) {
          const file = e.clipboardData.files[i];
          if (file.type.startsWith('image/')) imageFiles.push(file);
        }
      }

      if (imageFiles.length > 0) {
        e.preventDefault();
        void appendImageFiles(imageFiles);
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [isOpen, appendImageFiles]);

  const handleScreenshotBrowse = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    if (files.length > 0) {
      void appendImageFiles(files);
    }
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const files = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : [];
    if (files.length > 0) {
      void appendImageFiles(files);
    }
  };

  const handleCsvFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRawText(reader.result);
        setError(null);
      }
    };
    reader.onerror = () => {
      setError('Failed to read the selected CSV/text file.');
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleExtractScreenshots = async () => {
    if (parsing || importing) return;
    if (screenshots.length === 0) {
      setError('Paste (Ctrl+V) or drop a Groww screenshot first.');
      return;
    }

    setParsing(true);
    setError(null);
    setWarning(null);
    try {
      const payload: ScreenshotImageInput[] = screenshots.map((s) => ({
        dataUrl: s.dataUrl,
        mimeType: s.mimeType,
        name: s.name,
      }));
      const result = await api.investments.parseScreenshot(payload);
      setProviderUsed(result.providerUsed);
      setUsedFallback(result.usedFallback);
      setWarning(result.warning ?? null);

      if (result.items.length === 0) {
        setError(
          result.warning ||
            'No holdings could be extracted from that screenshot. Add a Gemini API key in AI Settings or try Text / CSV Paste.'
        );
        return;
      }

      setRows(result.items.map(toEditableRow));
      setStep('preview');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to scan Groww screenshot';
      setError(msg);
    } finally {
      setParsing(false);
    }
  };

  const handleParseText = async () => {
    if (parsing || importing) return;
    const trimmed = rawText.trim();
    if (!trimmed) {
      setError('Paste your Groww holdings text or upload a CSV file first.');
      return;
    }

    setParsing(true);
    setError(null);
    setWarning(null);
    try {
      const result = await api.investments.parsePaste(trimmed);
      setProviderUsed(result.providerUsed);
      setUsedFallback(result.usedFallback);
      setWarning(result.warning ?? null);

      if (result.items.length === 0) {
        setError(
          'Could not detect any holdings from that paste. Check the format or add rows manually.'
        );
        return;
      }

      setRows(result.items.map(toEditableRow));
      setStep('preview');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to parse holdings paste';
      setError(msg);
    } finally {
      setParsing(false);
    }
  };

  const updateRowField = (tempId: string, patch: Partial<EditableDraftRow>) => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.tempId !== tempId) return row;
        const next: EditableDraftRow = { ...row, ...patch };

        const qtyChanged = 'qtyStr' in patch;
        const avgChanged = 'avgBuyStr' in patch;
        const curChanged = 'currentPriceStr' in patch;

        if (qtyChanged || avgChanged || curChanged) {
          const qty = parseNonNegNum(next.qtyStr);
          if (Number.isFinite(qty) && qty > 0) {
            if (qtyChanged || avgChanged) {
              const avgPaise = parseNonNegPaise(next.avgBuyStr);
              if (Number.isFinite(avgPaise) && avgPaise > 0) {
                next.investedStr = paiseToStr(Math.round(qty * avgPaise));
              }
            }
            if (qtyChanged || curChanged) {
              const curPaise = parseNonNegPaise(next.currentPriceStr);
              if (Number.isFinite(curPaise) && curPaise > 0) {
                next.currentValueStr = paiseToStr(Math.round(qty * curPaise));
              }
            }
          }
        }

        return next;
      })
    );
  };

  const removeRow = (tempId: string) => {
    setRows((prev) => prev.filter((r) => r.tempId !== tempId));
  };

  const totals = useMemo(() => {
    let invested = 0;
    let current = 0;
    for (const r of rows) {
      const inv = parseNonNegPaise(r.investedStr);
      const cur = parseNonNegPaise(r.currentValueStr);
      if (Number.isFinite(inv)) invested += inv;
      if (Number.isFinite(cur)) current += cur;
    }
    return { invested, current, pnl: current - invested };
  }, [rows]);

  const handleImport = async () => {
    if (importing || parsing) return;
    if (rows.length === 0) {
      setError('Add at least one holding to import.');
      return;
    }

    const items: CreateHoldingInput[] = [];
    for (const r of rows) {
      const trimmedName = r.name.trim();
      if (!trimmedName) {
        setError('Every holding must have a name.');
        return;
      }

      const quantity = parseNonNegNum(r.qtyStr);
      const avgBuyPricePaise = parseNonNegPaise(r.avgBuyStr);
      const currentPricePaise = parseNonNegPaise(r.currentPriceStr);
      const investedPaise = parseNonNegPaise(r.investedStr);
      const currentValuePaise = parseNonNegPaise(r.currentValueStr);

      if (
        !Number.isFinite(quantity) ||
        !Number.isFinite(avgBuyPricePaise) ||
        !Number.isFinite(currentPricePaise) ||
        !Number.isFinite(investedPaise) ||
        !Number.isFinite(currentValuePaise)
      ) {
        setError(`Invalid numeric value in "${trimmedName}".`);
        return;
      }

      items.push({
        name: trimmedName,
        assetType: r.assetType,
        symbol: r.symbol.trim() || null,
        isin: r.isin,
        quantity,
        avgBuyPricePaise,
        currentPricePaise,
        investedPaise,
        currentValuePaise,
        dayChangePct: r.dayChangePct,
      });
    }

    setImporting(true);
    setError(null);
    try {
      const saved = await api.investments.importBatch({ mode, items });
      await refreshAll();
      notify(
        `${mode === 'replace' ? 'Replaced portfolio with' : 'Imported'} ${saved.length} ${
          saved.length === 1 ? 'holding' : 'holdings'
        }`,
        { type: 'success' }
      );
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to import holdings';
      setError(msg);
      notify(msg, { type: 'error' });
    } finally {
      setImporting(false);
    }
  };

  const openAiSettings = () => {
    onClose();
    navigateTo('settings');
  };

  const cellInputClass =
    'w-full rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090b] px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500';

  const needsApiKeyHint =
    (usedFallback || Boolean(error)) &&
    (activeProvider === 'offline' ||
      (activeProvider === 'gemini' && !settings?.hasGeminiKey) ||
      (activeProvider === 'openai_compat' && !settings?.hasOpenAiKey));

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Import Groww Portfolio"
      subtitle="Scan Groww screenshots with Vision AI (Win+Shift+S -> Ctrl+V) or paste text / CSV"
      size="xl"
    >
      {step === 'paste' ? (
        <div
          className="space-y-4"
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
              e.preventDefault();
              if (inputMode === 'screenshot') void handleExtractScreenshots();
              else void handleParseText();
            }
          }}
        >
          {/* Mode Tabs & Provider Pill */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-950 p-1">
              <button
                type="button"
                onClick={() => {
                  setInputMode('screenshot');
                  setError(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all ${
                  inputMode === 'screenshot'
                    ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-sm'
                    : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                <Camera className="h-3.5 w-3.5 text-emerald-500" />
                <span>Screenshot Scan</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setInputMode('text');
                  setError(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all ${
                  inputMode === 'text'
                    ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-sm'
                    : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                <FileText className="h-3.5 w-3.5 text-indigo-500" />
                <span>Text / CSV Paste</span>
              </button>
            </div>

            <div className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
              <Sparkles className="h-3 w-3 text-emerald-500" />
              <span>
                {inputMode === 'screenshot'
                  ? VISION_PROVIDER_LABELS[activeProvider]
                  : TEXT_PROVIDER_LABELS[activeProvider]}
              </span>
            </div>
          </div>

          {inputMode === 'screenshot' ? (
            <div className="space-y-3">
              {/* Dropzone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                className={`rounded-xl border-2 border-dashed p-7 text-center transition-colors ${
                  isDragging
                    ? 'border-emerald-500 bg-emerald-500/10'
                    : 'border-zinc-300 dark:border-zinc-800 bg-zinc-50/60 dark:bg-[#09090b]/80 hover:border-zinc-400 dark:hover:border-zinc-700'
                }`}
              >
                <input
                  ref={screenshotInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  multiple
                  onChange={handleScreenshotBrowse}
                  className="hidden"
                />

                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-500">
                  <Camera className="h-5 w-5" />
                </div>

                <div className="mt-3 space-y-1">
                  <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                    Snap Groww Holdings (<kbd className="rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-1.5 py-0.5 text-[11px] font-mono">Win+Shift+S</kbd>) and press{' '}
                    <kbd className="rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-1.5 py-0.5 text-[11px] font-mono">Ctrl+V</kbd>
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Or drag &amp; drop up to {MAX_SCREENSHOTS} PNG/JPG/WebP screenshots of your Groww Stocks &amp; Mutual Funds
                  </p>
                </div>

                <div className="mt-4 flex justify-center">
                  <button
                    type="button"
                    data-autofocus
                    onClick={() => screenshotInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 px-3.5 py-1.5 text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-colors"
                  >
                    <Upload className="h-3.5 w-3.5 text-emerald-500" />
                    <span>Browse Screenshot</span>
                  </button>
                </div>
              </div>

              {/* Attached Thumbnails */}
              {screenshots.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {screenshots.map((shot) => (
                    <div
                      key={shot.id}
                      className="group relative flex items-center gap-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-2"
                    >
                      <img
                        src={shot.dataUrl}
                        alt={shot.name ?? 'Groww screenshot'}
                        className="h-14 w-20 shrink-0 rounded-lg object-cover border border-zinc-200 dark:border-zinc-800 bg-zinc-950"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-medium text-zinc-900 dark:text-zinc-100">
                          {shot.name ?? 'screenshot.png'}
                        </div>
                        <div className="text-[11px] tabular-nums text-zinc-500">
                          {formatFileSize(shot.sizeBytes) || shot.mimeType}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setScreenshots((prev) => prev.filter((item) => item.id !== shot.id))
                        }
                        title="Remove screenshot"
                        aria-label={`Remove ${shot.name ?? 'screenshot'}`}
                        className="rounded-md p-1 text-zinc-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setRawText(EXAMPLE_GROWW_PASTE);
                    setError(null);
                  }}
                  className="rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 px-2.5 py-1 text-[11px] font-medium text-zinc-700 dark:text-zinc-300 transition-colors"
                >
                  Load Example Groww Paste
                </button>

                <input
                  ref={csvInputRef}
                  type="file"
                  accept=".csv,.tsv,.txt"
                  onChange={handleCsvFileUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => csvInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 px-2.5 py-1 text-[11px] font-medium text-zinc-700 dark:text-zinc-300 transition-colors"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-500" />
                  <span>Upload .csv file</span>
                </button>
              </div>

              <textarea
                autoFocus
                data-autofocus
                rows={8}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder={`Paste Groww Stocks / Mutual Funds / CSV here...\n\nExample:\nTata Motors\n10 shares · Avg. ₹720.50\n₹8,450.00\n\nParag Parikh Flexi Cap Fund Direct Growth\nInvested ₹25,000  Current ₹31,420`}
                className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#09090b] p-3.5 text-xs font-mono leading-relaxed text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500"
              />
            </div>
          )}

          {warning && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{warning}</span>
              </div>
              {needsApiKeyHint && (
                <button
                  type="button"
                  onClick={openAiSettings}
                  className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-medium hover:bg-amber-500/25"
                >
                  <Settings className="h-3 w-3" />
                  <span>Open AI Settings</span>
                </button>
              )}
            </div>
          )}

          {error && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
              <span>{error}</span>
              {needsApiKeyHint && (
                <button
                  type="button"
                  onClick={openAiSettings}
                  className="inline-flex items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/15 px-2.5 py-1 text-[11px] font-medium hover:bg-rose-500/25"
                >
                  <Settings className="h-3 w-3" />
                  <span>Open AI Settings</span>
                </button>
              )}
            </div>
          )}

          <div className="flex items-center justify-between pt-2 border-t border-zinc-200 dark:border-zinc-800">
            <span className="text-[11px] text-zinc-500">
              {inputMode === 'screenshot'
                ? 'Vision AI extracts company, shares, avg buy, LTP, 1D%, and P&L'
                : 'Supports Groww web cards, MF snapshots, Excel/CSV tables, or shorthand'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={parsing}
                className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800"
              >
                Cancel
              </button>
              {inputMode === 'screenshot' ? (
                <button
                  type="button"
                  onClick={() => void handleExtractScreenshots()}
                  disabled={parsing || screenshots.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-xs font-medium text-white transition-colors disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{parsing ? 'Scanning...' : 'Extract Holdings (Ctrl+Enter)'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleParseText()}
                  disabled={parsing || !rawText.trim()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-xs font-medium text-white transition-colors disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{parsing ? 'Parsing...' : 'Parse Holdings (Ctrl+Enter)'}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div
          className="space-y-4"
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
              e.preventDefault();
              void handleImport();
            }
          }}
        >
          {/* Header status & import mode */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setStep('paste');
                  setError(null);
                }}
                className="inline-flex items-center gap-1 rounded-md border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-2.5 py-1 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Back</span>
              </button>

              <span className="inline-flex items-center gap-1 rounded-full border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
                {inputMode === 'screenshot'
                  ? VISION_PROVIDER_LABELS[providerUsed]
                  : TEXT_PROVIDER_LABELS[providerUsed]}{' '}
                · {rows.length} {rows.length === 1 ? 'holding' : 'holdings'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-100 dark:bg-zinc-950 p-1">
              <button
                type="button"
                onClick={() => setMode('merge')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  mode === 'merge'
                    ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 shadow-sm'
                    : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                }`}
              >
                Merge &amp; Update Existing
              </button>
              <button
                type="button"
                onClick={() => setMode('replace')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  mode === 'replace'
                    ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300 shadow-sm'
                    : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                }`}
              >
                Replace All Holdings
              </button>
            </div>
          </div>

          {mode === 'replace' && (
            <div className="flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>Replaces your entire current Groww snapshot with these {rows.length} rows.</span>
            </div>
          )}

          {(usedFallback || warning) && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{warning || 'Used offline parser fallback. Review rows before importing.'}</span>
              </div>
              {needsApiKeyHint && (
                <button
                  type="button"
                  onClick={openAiSettings}
                  className="inline-flex items-center gap-1 rounded-md border border-amber-500/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-medium hover:bg-amber-500/25"
                >
                  <Settings className="h-3 w-3" />
                  <span>Open AI Settings</span>
                </button>
              )}
            </div>
          )}

          {/* Editable Rows */}
          <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
            {rows.map((row) => (
              <div
                key={row.tempId}
                className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 p-3 space-y-2.5"
              >
                <div className="grid grid-cols-12 gap-2 items-center">
                  <div className="col-span-12 sm:col-span-5">
                    <div className="flex items-center justify-between mb-0.5">
                      <label className="block text-[10px] text-zinc-500">Holding Name</label>
                      {row.dayChangePct !== null && (
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-medium tabular-nums ${
                            row.dayChangePct >= 0
                              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                              : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          1D {row.dayChangePct >= 0 ? '+' : ''}
                          {row.dayChangePct.toFixed(2)}%
                        </span>
                      )}
                    </div>
                    <input
                      type="text"
                      value={row.name}
                      onChange={(e) => updateRowField(row.tempId, { name: e.target.value })}
                      placeholder="Holding name"
                      className={cellInputClass}
                    />
                  </div>

                  <div className="col-span-5 sm:col-span-3">
                    <label className="block text-[10px] text-zinc-500 mb-0.5">Asset Type</label>
                    <select
                      value={row.assetType}
                      onChange={(e) =>
                        updateRowField(row.tempId, {
                          assetType: e.target.value as InvestmentAssetType,
                        })
                      }
                      className={cellInputClass}
                    >
                      <option value="stock">Stock</option>
                      <option value="mutual_fund">Mutual Fund</option>
                      <option value="etf">ETF</option>
                    </select>
                  </div>

                  <div className="col-span-5 sm:col-span-3">
                    <label className="block text-[10px] text-zinc-500 mb-0.5">
                      Ticker / AMFI Code
                    </label>
                    <input
                      type="text"
                      value={row.symbol}
                      onChange={(e) => updateRowField(row.tempId, { symbol: e.target.value })}
                      placeholder="Auto-detect"
                      className={cellInputClass}
                    />
                  </div>

                  <div className="col-span-2 sm:col-span-1 flex justify-end pt-4">
                    <button
                      type="button"
                      onClick={() => removeRow(row.tempId)}
                      title="Remove row"
                      aria-label={`Remove ${row.name || 'row'}`}
                      className="rounded-md p-1.5 text-zinc-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  <div>
                    <label className="block text-[10px] text-zinc-500 mb-0.5">Qty / Units</label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={row.qtyStr}
                      onChange={(e) => updateRowField(row.tempId, { qtyStr: e.target.value })}
                      className={`${cellInputClass} tabular-nums`}
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-zinc-500 mb-0.5">
                      Avg Buy ({symbolChar})
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={row.avgBuyStr}
                      onChange={(e) => updateRowField(row.tempId, { avgBuyStr: e.target.value })}
                      className={`${cellInputClass} tabular-nums`}
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-zinc-500 mb-0.5">
                      Price / NAV ({symbolChar})
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={row.currentPriceStr}
                      onChange={(e) =>
                        updateRowField(row.tempId, { currentPriceStr: e.target.value })
                      }
                      className={`${cellInputClass} tabular-nums`}
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-zinc-500 mb-0.5">
                      Invested ({symbolChar})
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={row.investedStr}
                      onChange={(e) => updateRowField(row.tempId, { investedStr: e.target.value })}
                      className={`${cellInputClass} tabular-nums font-medium`}
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-zinc-500 mb-0.5">
                      Current ({symbolChar})
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={row.currentValueStr}
                      onChange={(e) =>
                        updateRowField(row.tempId, { currentValueStr: e.target.value })
                      }
                      className={`${cellInputClass} tabular-nums font-medium`}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setRows((prev) => [...prev, makeBlankRow()])}
            className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-zinc-300 dark:border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200 hover:border-zinc-400 dark:hover:border-zinc-600 transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add Row</span>
          </button>

          {error && (
            <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">
              {error}
            </p>
          )}

          {/* Footer Totals + Submit */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-zinc-200 dark:border-zinc-800">
            <div className="flex flex-wrap items-center gap-4 text-xs tabular-nums">
              <div>
                <span className="text-zinc-500">Invested: </span>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  {formatMoney(totals.invested, symbolChar, locale)}
                </span>
              </div>
              <div>
                <span className="text-zinc-500">Current: </span>
                <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                  {formatMoney(totals.current, symbolChar, locale)}
                </span>
              </div>
              <div>
                <span className="text-zinc-500">Net P&amp;L: </span>
                <span
                  className={`font-semibold ${
                    totals.pnl >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {formatMoney(totals.pnl, symbolChar, locale, { signed: true })}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={importing}
                className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleImport()}
                disabled={importing || rows.length === 0}
                className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-xs font-medium text-white transition-colors disabled:opacity-50"
              >
                {importing
                  ? 'Importing...'
                  : `Import ${rows.length} ${rows.length === 1 ? 'Holding' : 'Holdings'}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
};
