import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Cpu,
  Database,
  Download,
  FolderOpen,
  HandCoins,
  KeyRound,
  Moon,
  Pencil,
  Plus,
  Sparkles,
  Sun,
  Tag,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { useApp } from '../state/AppContext';
import { api } from '../lib/api';
import type {
  AiProviderType,
  AiTestResult,
  Category,
  CategoryKind,
  DbInfo,
  ThemeMode,
  UpdateSettingsInput,
} from '../shared/types';

const AI_PROVIDERS: Array<{
  id: AiProviderType;
  name: string;
  subtitle: string;
}> = [
  { id: 'gemini', name: 'Gemini', subtitle: 'Google AI Studio · Fast & free tier' },
  { id: 'openai_compat', name: 'OpenAI-Compatible', subtitle: 'OpenAI, OpenRouter, Groq, Together' },
  { id: 'ollama', name: 'Ollama', subtitle: '100% local LLM on your machine' },
  { id: 'offline', name: 'Offline Only', subtitle: 'Deterministic regex parser · Zero network' },
];

const CURRENCY_PRESETS: Array<{
  code: string;
  symbol: string;
  locale: string;
  label: string;
}> = [
  { code: 'INR', symbol: '₹', locale: 'en-IN', label: '₹ INR (Indian Rupee)' },
  { code: 'USD', symbol: '$', locale: 'en-US', label: '$ USD (US Dollar)' },
  { code: 'EUR', symbol: '€', locale: 'de-DE', label: '€ EUR (Euro)' },
  { code: 'GBP', symbol: '£', locale: 'en-GB', label: '£ GBP (British Pound)' },
];

const CATEGORY_COLORS = [
  '#f43f5e',
  '#f97316',
  '#eab308',
  '#10b981',
  '#14b8a6',
  '#0ea5e9',
  '#6366f1',
  '#a855f7',
  '#ec4899',
  '#71717a',
];

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const SettingsPage: React.FC = () => {
  const { settings, categories, revision, refreshAll, notify, toggleTheme } = useApp();

  // AI settings form state
  const [aiProvider, setAiProvider] = useState<AiProviderType>('gemini');
  const [geminiModel, setGeminiModel] = useState('gemini-3.5-flash-lite');
  const [geminiApiKey, setGeminiApiKey] = useState('');
  const [openAiBaseUrl, setOpenAiBaseUrl] = useState('https://api.openai.com/v1');
  const [openAiModel, setOpenAiModel] = useState('gpt-4o-mini');
  const [openAiApiKey, setOpenAiApiKey] = useState('');
  const [ollamaBaseUrl, setOllamaBaseUrl] = useState('http://127.0.0.1:11434');
  const [ollamaModel, setOllamaModel] = useState('llama3.2');
  const [savingAi, setSavingAi] = useState(false);
  const [testingAi, setTestingAi] = useState(false);
  const [testResult, setTestResult] = useState<AiTestResult | null>(null);

  // Category state
  const [newCatKind, setNewCatKind] = useState<CategoryKind>('expense');
  const [newCatName, setNewCatName] = useState('');
  const [newCatColor, setNewCatColor] = useState('#6366f1');
  const [savingCat, setSavingCat] = useState(false);
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editCatName, setEditCatName] = useState('');
  const [editCatColor, setEditCatColor] = useState('#6366f1');

  // Data & Backup state
  const [dbInfo, setDbInfo] = useState<DbInfo | null>(null);
  const [busyDataAction, setBusyDataAction] = useState<string | null>(null);
  const [confirmResetStep, setConfirmResetStep] = useState(false);
  const [togglingDebts, setTogglingDebts] = useState(false);

  const initializedAiRef = useRef(false);

  useEffect(() => {
    if (!settings || initializedAiRef.current) return;
    initializedAiRef.current = true;
    setAiProvider(settings.aiProvider);
    setGeminiModel(settings.geminiModel);
    setOpenAiBaseUrl(settings.openAiBaseUrl);
    setOpenAiModel(settings.openAiModel);
    setOllamaBaseUrl(settings.ollamaBaseUrl);
    setOllamaModel(settings.ollamaModel);
  }, [settings]);

  const loadDbInfo = useCallback(async () => {
    try {
      const info = await api.data.getDbInfo();
      setDbInfo(info);
    } catch {
      // ignore on non-electron preview
    }
  }, []);

  useEffect(() => {
    void loadDbInfo();
  }, [loadDbInfo, revision]);

  const expenseCategories = useMemo(
    () => categories.filter((c) => c.kind === 'expense'),
    [categories]
  );
  const incomeCategories = useMemo(
    () => categories.filter((c) => c.kind === 'income'),
    [categories]
  );

  const buildAiUpdatePayload = (): UpdateSettingsInput => {
    const payload: UpdateSettingsInput = {
      aiProvider,
      geminiModel: geminiModel.trim() || 'gemini-3.5-flash-lite',
      openAiBaseUrl: openAiBaseUrl.trim() || 'https://api.openai.com/v1',
      openAiModel: openAiModel.trim() || 'gpt-4o-mini',
      ollamaBaseUrl: ollamaBaseUrl.trim() || 'http://127.0.0.1:11434',
      ollamaModel: ollamaModel.trim() || 'llama3.2',
    };
    if (geminiApiKey.trim()) payload.geminiApiKey = geminiApiKey.trim();
    if (openAiApiKey.trim()) payload.openAiApiKey = openAiApiKey.trim();
    return payload;
  };

  const handleSaveAiSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingAi) return;
    setSavingAi(true);
    try {
      const updated = await api.settings.update(buildAiUpdatePayload());
      setGeminiModel(updated.geminiModel);
      setOpenAiBaseUrl(updated.openAiBaseUrl);
      setOpenAiModel(updated.openAiModel);
      setOllamaBaseUrl(updated.ollamaBaseUrl);
      setOllamaModel(updated.ollamaModel);
      setGeminiApiKey('');
      setOpenAiApiKey('');
      await refreshAll();
      notify('AI parser settings saved', { type: 'success' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save AI settings';
      notify(msg, { type: 'error' });
    } finally {
      setSavingAi(false);
    }
  };

  const handleClearKey = async (which: 'gemini' | 'openai') => {
    if (savingAi) return;
    setSavingAi(true);
    try {
      if (which === 'gemini') {
        await api.settings.update({ geminiApiKey: '' });
        setGeminiApiKey('');
      } else {
        await api.settings.update({ openAiApiKey: '' });
        setOpenAiApiKey('');
      }
      await refreshAll();
      notify('API key cleared', { type: 'info' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to clear API key';
      notify(msg, { type: 'error' });
    } finally {
      setSavingAi(false);
    }
  };

  const handleTestConnection = async () => {
    if (testingAi) return;
    setTestingAi(true);
    setTestResult(null);
    try {
      const result = await api.ai.testConnection(buildAiUpdatePayload());
      setTestResult(result);
    } catch (err) {
      setTestResult({
        ok: false,
        provider: aiProvider,
        latencyMs: 0,
        message: err instanceof Error ? err.message : 'Connection test failed',
      });
    } finally {
      setTestingAi(false);
    }
  };

  const handleThemeSelect = async (mode: ThemeMode) => {
    if (settings?.theme === mode) return;
    await toggleTheme();
  };

  const handleToggleDebts = async () => {
    if (togglingDebts) return;
    const nextValue = !(settings?.enableDebts ?? true);
    setTogglingDebts(true);
    try {
      await api.settings.update({ enableDebts: nextValue });
      await refreshAll();
      notify(
        nextValue
          ? 'IOUs & Debts tracker enabled'
          : 'IOUs & Debts tracker hidden (saved records are preserved)',
        { type: 'info' }
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update feature setting';
      notify(msg, { type: 'error' });
    } finally {
      setTogglingDebts(false);
    }
  };

  const handleCurrencyChange = async (code: string) => {
    const preset = CURRENCY_PRESETS.find((p) => p.code === code);
    if (!preset) return;
    try {
      await api.settings.update({
        currencyCode: preset.code,
        currencySymbol: preset.symbol,
        locale: preset.locale,
      });
      await refreshAll();
      notify(`Currency set to ${preset.code} (${preset.symbol})`, { type: 'success' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update currency';
      notify(msg, { type: 'error' });
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingCat) return;
    const trimmed = newCatName.trim();
    if (!trimmed) return;
    setSavingCat(true);
    try {
      await api.categories.create({
        name: trimmed,
        kind: newCatKind,
        color: newCatColor,
        icon: 'tag',
      });
      setNewCatName('');
      await refreshAll();
      notify(`Added category "${trimmed}"`, { type: 'success' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create category';
      notify(msg, { type: 'error' });
    } finally {
      setSavingCat(false);
    }
  };

  const startEditCategory = (cat: Category) => {
    setEditingCatId(cat.id);
    setEditCatName(cat.name);
    setEditCatColor(cat.color);
  };

  const handleSaveCategoryEdit = async (cat: Category) => {
    const trimmed = editCatName.trim();
    if (!trimmed) return;
    try {
      await api.categories.update({
        id: cat.id,
        name: trimmed,
        color: editCatColor,
      });
      setEditingCatId(null);
      await refreshAll();
      notify(`Updated category "${trimmed}"`, { type: 'success' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to update category';
      notify(msg, { type: 'error' });
    }
  };

  const handleDeleteCategory = async (cat: Category) => {
    if (cat.isSystem) return;
    try {
      await api.categories.delete(cat.id);
      await refreshAll();
      notify(`Deleted category "${cat.name}"`, { type: 'info' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to delete category';
      notify(msg, { type: 'error' });
    }
  };

  const runDataAction = async (
    key: string,
    fn: () => Promise<{ canceled?: boolean; message: string }>,
    shouldRefresh = false
  ) => {
    setBusyDataAction(key);
    try {
      const res = await fn();
      if (!res.canceled) {
        notify(res.message, { type: 'success' });
      }
      if (shouldRefresh && !res.canceled) {
        await refreshAll();
        await loadDbInfo();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Data operation failed';
      notify(msg, { type: 'error' });
    } finally {
      setBusyDataAction(null);
    }
  };

  const handleResetAllData = async () => {
    if (!confirmResetStep) {
      setConfirmResetStep(true);
      return;
    }
    setConfirmResetStep(false);
    await runDataAction('reset', () => api.data.clearAllData(), true);
  };

  const inputClass =
    'w-full rounded-lg border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#09090b] px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 focus:border-indigo-500';
  const labelClass = 'block text-xs font-medium text-zinc-600 dark:text-zinc-400 mb-1.5';
  const sectionClass =
    'rounded-xl border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-[#111114] p-5 space-y-4';

  const renderCategoryList = (list: Category[], title: string) => (
    <div className="space-y-2">
      <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
        {title} ({list.length})
      </div>
      <div className="flex flex-wrap gap-2">
        {list.map((cat) => {
          const isEditing = editingCatId === cat.id;
          if (isEditing) {
            return (
              <div
                key={cat.id}
                className="flex flex-wrap items-center gap-2 rounded-lg border border-indigo-500/40 bg-zinc-50 dark:bg-[#09090b] px-2.5 py-1.5"
              >
                <div className="flex items-center gap-1">
                  {CATEGORY_COLORS.slice(0, 6).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setEditCatColor(c)}
                      className={`h-4 w-4 rounded-full border ${
                        editCatColor === c ? 'border-zinc-900 dark:border-white scale-110' : 'border-transparent'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
                <input
                  type="text"
                  value={editCatName}
                  onChange={(e) => setEditCatName(e.target.value)}
                  className="w-36 rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 py-0.5 text-xs text-zinc-900 dark:text-zinc-100"
                />
                <button
                  type="button"
                  onClick={() => handleSaveCategoryEdit(cat)}
                  className="rounded bg-indigo-600 px-2 py-0.5 text-[11px] font-medium text-white"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => setEditingCatId(null)}
                  className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          }

          return (
            <div
              key={cat.id}
              className="group inline-flex items-center gap-2 rounded-lg border border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#09090b] px-2.5 py-1.5 text-xs text-zinc-800 dark:text-zinc-200"
            >
              <span
                className="h-2.5 w-2.5 rounded-full shrink-0"
                style={{ backgroundColor: cat.color }}
              />
              <span>{cat.name}</span>
              <button
                type="button"
                onClick={() => startEditCategory(cat)}
                title="Edit category"
                className="text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-100 transition-colors"
              >
                <Pencil className="h-3 w-3" />
              </button>
              {!cat.isSystem && (
                <button
                  type="button"
                  onClick={() => handleDeleteCategory(cat)}
                  title="Delete category"
                  className="text-zinc-400 hover:text-rose-500 transition-colors"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
          Settings
        </h1>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Configure AI natural-language parsing, appearance, categories, and local backups
        </p>
      </div>

      {/* 1. AI Parser */}
      <form onSubmit={handleSaveAiSettings} className={sectionClass}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-indigo-500" />
            <div>
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                AI Quick Dump Parser
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                API keys are encrypted locally via OS secure storage and never sent anywhere except your chosen provider
              </p>
            </div>
          </div>
        </div>

        {/* Provider Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {AI_PROVIDERS.map((p) => {
            const active = aiProvider === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setAiProvider(p.id);
                  setTestResult(null);
                }}
                className={`text-left rounded-xl border p-3 transition-all ${
                  active
                    ? 'border-indigo-500 bg-indigo-500/10 ring-1 ring-indigo-500/30'
                    : 'border-zinc-200 dark:border-[#27272a] bg-zinc-50/70 dark:bg-[#09090b] hover:border-zinc-300 dark:hover:border-zinc-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    {p.name}
                  </span>
                  {active && <Check className="h-3.5 w-3.5 text-indigo-500" />}
                </div>
                <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">{p.subtitle}</p>
              </button>
            );
          })}
        </div>

        {/* Provider Config Fields */}
        {aiProvider === 'gemini' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div>
              <label className={labelClass}>Gemini Model</label>
              <input
                type="text"
                value={geminiModel}
                onChange={(e) => setGeminiModel(e.target.value)}
                placeholder="gemini-3.5-flash-lite"
                className={inputClass}
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  Gemini API Key
                </label>
                {settings?.hasGeminiKey && (
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                      Saved ✓
                    </span>
                    <button
                      type="button"
                      onClick={() => handleClearKey('gemini')}
                      className="text-[11px] text-rose-500 hover:underline"
                    >
                      Clear Key
                    </button>
                  </div>
                )}
              </div>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400" />
                <input
                  type="password"
                  value={geminiApiKey}
                  onChange={(e) => setGeminiApiKey(e.target.value)}
                  placeholder={settings?.hasGeminiKey ? '•••••••• (enter new key to replace)' : 'AIza...'}
                  className={`${inputClass} pl-8`}
                />
              </div>
            </div>
          </div>
        )}

        {aiProvider === 'openai_compat' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <div>
              <label className={labelClass}>Base URL</label>
              <input
                type="text"
                value={openAiBaseUrl}
                onChange={(e) => setOpenAiBaseUrl(e.target.value)}
                placeholder="https://api.openai.com/v1"
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Model</label>
              <input
                type="text"
                value={openAiModel}
                onChange={(e) => setOpenAiModel(e.target.value)}
                placeholder="gpt-4o-mini"
                className={inputClass}
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-medium text-zinc-600 dark:text-zinc-400">
                  API Key
                </label>
                {settings?.hasOpenAiKey && (
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                      Saved ✓
                    </span>
                    <button
                      type="button"
                      onClick={() => handleClearKey('openai')}
                      className="text-[11px] text-rose-500 hover:underline"
                    >
                      Clear Key
                    </button>
                  </div>
                )}
              </div>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400" />
                <input
                  type="password"
                  value={openAiApiKey}
                  onChange={(e) => setOpenAiApiKey(e.target.value)}
                  placeholder={settings?.hasOpenAiKey ? '•••••••• (saved)' : 'sk-...'}
                  className={`${inputClass} pl-8`}
                />
              </div>
            </div>
          </div>
        )}

        {aiProvider === 'ollama' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <div>
              <label className={labelClass}>Ollama Base URL</label>
              <input
                type="text"
                value={ollamaBaseUrl}
                onChange={(e) => setOllamaBaseUrl(e.target.value)}
                placeholder="http://127.0.0.1:11434"
                className={inputClass}
              />
            </div>
            <div>
              <label className={labelClass}>Model Name</label>
              <input
                type="text"
                value={ollamaModel}
                onChange={(e) => setOllamaModel(e.target.value)}
                placeholder="llama3.2"
                className={inputClass}
              />
            </div>
          </div>
        )}

        {aiProvider === 'offline' && (
          <div className="flex items-center gap-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#09090b] px-3.5 py-2.5 text-xs text-zinc-600 dark:text-zinc-400">
            <Cpu className="h-4 w-4 text-zinc-400 shrink-0" />
            <span>
              Offline mode uses CashTrack&apos;s deterministic local parser for multi-item Indian expense dumps (e.g., chai, UPI, cash, ATM transfers) with zero internet calls.
            </span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-100 dark:border-zinc-800/80">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleTestConnection}
              disabled={testingAi || savingAi}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 px-3 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-200 transition-colors disabled:opacity-50"
            >
              <Activity className="h-3.5 w-3.5 text-sky-500" />
              <span>{testingAi ? 'Testing...' : 'Test Connection'}</span>
            </button>

            {testResult && (
              <div
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs ${
                  testResult.ok
                    ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                    : 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                }`}
              >
                {testResult.ok ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <XCircle className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>{testResult.message}</span>
                {testResult.latencyMs > 0 && (
                  <span className="tabular-nums opacity-75">({testResult.latencyMs}ms)</span>
                )}
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={savingAi}
            className="rounded-lg bg-indigo-600 hover:bg-indigo-500 px-4 py-2 text-xs font-medium text-white transition-colors disabled:opacity-50"
          >
            {savingAi ? 'Saving...' : 'Save AI Settings'}
          </button>
        </div>
      </form>

      {/* 2. Appearance & Currency */}
      <div className={sectionClass}>
        <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          Appearance &amp; Currency
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className={labelClass}>Theme</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleThemeSelect('dark')}
                className={`flex items-center justify-center gap-2 rounded-lg border py-2 text-xs font-medium transition-colors ${
                  (settings?.theme ?? 'dark') === 'dark'
                    ? 'border-indigo-500 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400'
                    : 'border-zinc-200 dark:border-[#27272a] text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-900'
                }`}
              >
                <Moon className="h-3.5 w-3.5" />
                <span>Obsidian Dark</span>
              </button>
              <button
                type="button"
                onClick={() => handleThemeSelect('light')}
                className={`flex items-center justify-center gap-2 rounded-lg border py-2 text-xs font-medium transition-colors ${
                  settings?.theme === 'light'
                    ? 'border-indigo-500 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400'
                    : 'border-zinc-200 dark:border-[#27272a] text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-900'
                }`}
              >
                <Sun className="h-3.5 w-3.5" />
                <span>Crisp Light</span>
              </button>
            </div>
          </div>

          <div>
            <label className={labelClass}>Display Currency</label>
            <select
              value={settings?.currencyCode ?? 'INR'}
              onChange={(e) => handleCurrencyChange(e.target.value)}
              className={inputClass}
            >
              {CURRENCY_PRESETS.map((preset) => (
                <option key={preset.code} value={preset.code}>
                  {preset.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* 2.5 Features */}
      <div className={sectionClass}>
        <div className="flex items-center gap-2">
          <HandCoins className="h-4 w-4 text-indigo-500" />
          <div>
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Features</h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Enable or hide optional modules to keep your workspace focused
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 rounded-lg border border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#09090b] px-4 py-3">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              IOUs &amp; Debts Tracker
            </div>
            <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
              Track money others owe you and money you owe others, with per-person netting and optional Ledger sync. Hiding preserves all saved records.
            </p>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={settings?.enableDebts ?? true}
            aria-label="Toggle IOUs & Debts Tracker"
            disabled={togglingDebts}
            onClick={() => void handleToggleDebts()}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-indigo-500/40 disabled:opacity-50 ${
              (settings?.enableDebts ?? true)
                ? 'bg-emerald-500'
                : 'bg-zinc-300 dark:bg-zinc-700'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                (settings?.enableDebts ?? true) ? 'translate-x-5' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>
      </div>

      {/* 3. Categories */}
      <div className={sectionClass}>
        <div className="flex items-center gap-2">
          <Tag className="h-4 w-4 text-emerald-500" />
          <div>
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Categories</h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Customize spending and income categories used in Quick Dump and analytics
            </p>
          </div>
        </div>

        {/* Add Category Inline Form */}
        <form
          onSubmit={handleAddCategory}
          className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#09090b] p-2.5"
        >
          <select
            value={newCatKind}
            onChange={(e) => setNewCatKind(e.target.value as CategoryKind)}
            className="rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-800 dark:text-zinc-200"
          >
            <option value="expense">Expense</option>
            <option value="income">Income</option>
          </select>

          <input
            type="text"
            value={newCatName}
            onChange={(e) => setNewCatName(e.target.value)}
            placeholder="New category name (e.g., Books & Courses)"
            className="flex-1 min-w-[180px] rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400"
          />

          <div className="flex items-center gap-1 px-1">
            {CATEGORY_COLORS.slice(0, 7).map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setNewCatColor(c)}
                className={`h-4 w-4 rounded-full border transition-transform ${
                  newCatColor === c
                    ? 'scale-110 border-zinc-900 dark:border-white'
                    : 'border-transparent'
                }`}
                style={{ backgroundColor: c }}
                aria-label={`Category color ${c}`}
              />
            ))}
          </div>

          <button
            type="submit"
            disabled={savingCat || !newCatName.trim()}
            className="inline-flex items-center gap-1 rounded-md bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Add</span>
          </button>
        </form>

        <div className="space-y-4">
          {renderCategoryList(expenseCategories, 'Expense Categories')}
          {renderCategoryList(incomeCategories, 'Income Categories')}
        </div>
      </div>

      {/* 4. Data & Backup */}
      <div className={sectionClass}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Database className="h-4 w-4 text-sky-500" />
            <div>
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Local Database &amp; Backups
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                100% local SQLite storage — export JSON backups or CSV spreadsheets anytime
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => runDataAction('openFolder', () => api.data.openDbFolder())}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-200 transition-colors"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span>Open Folder</span>
          </button>
        </div>

        {dbInfo && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-lg border border-zinc-200 dark:border-[#27272a] bg-zinc-50 dark:bg-[#09090b] p-3">
            <div className="col-span-2 sm:col-span-4">
              <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                SQLite File Path
              </div>
              <div className="mt-0.5 truncate font-mono text-xs text-zinc-700 dark:text-zinc-300">
                {dbInfo.dbPath}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-zinc-500">Database Size</div>
              <div className="text-xs font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                {formatBytes(dbInfo.sizeBytes)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-zinc-500">Transactions</div>
              <div className="text-xs font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                {dbInfo.transactionCount}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-zinc-500">Accounts</div>
              <div className="text-xs font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                {dbInfo.accountCount}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-zinc-500">IOUs &amp; Debts</div>
              <div className="text-xs font-semibold tabular-nums text-zinc-900 dark:text-zinc-100">
                {dbInfo.debtCount}
              </div>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={busyDataAction !== null}
            onClick={() => runDataAction('exportJson', () => api.data.exportJson())}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 px-3 py-2 text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-colors disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5 text-indigo-500" />
            <span>Export JSON Backup</span>
          </button>

          <button
            type="button"
            disabled={busyDataAction !== null}
            onClick={() => runDataAction('importJson', () => api.data.importJson(), true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 px-3 py-2 text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-colors disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5 text-emerald-500" />
            <span>Import JSON Backup</span>
          </button>

          <button
            type="button"
            disabled={busyDataAction !== null}
            onClick={() => runDataAction('exportCsv', () => api.data.exportCsv())}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 px-3 py-2 text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-colors disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5 text-sky-500" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            disabled={busyDataAction !== null}
            onClick={() => runDataAction('sample', () => api.data.loadSampleData(), true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 dark:border-[#27272a] bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 px-3 py-2 text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-colors disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5 text-amber-500" />
            <span>Load Sample Data</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-zinc-100 dark:border-zinc-800/80">
          <div className="flex items-center gap-2 text-xs text-zinc-500">
            <AlertTriangle className="h-4 w-4 text-rose-500 shrink-0" />
            <span>Resetting wipes all transactions, accounts, and recurring bills back to defaults.</span>
          </div>

          <div className="flex items-center gap-2">
            {confirmResetStep && (
              <button
                type="button"
                onClick={() => setConfirmResetStep(false)}
                className="rounded-lg border border-zinc-200 dark:border-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-400"
              >
                Cancel
              </button>
            )}
            <button
              type="button"
              disabled={busyDataAction !== null}
              onClick={handleResetAllData}
              className={`rounded-lg px-3.5 py-2 text-xs font-medium transition-colors disabled:opacity-50 ${
                confirmResetStep
                  ? 'bg-rose-600 hover:bg-rose-500 text-white'
                  : 'border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400'
              }`}
            >
              {confirmResetStep ? 'Click Again to Wipe Everything' : 'Reset All Data'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
