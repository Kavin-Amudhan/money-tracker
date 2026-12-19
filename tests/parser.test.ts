import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Account, AiRuntimeConfig, Category } from '../src/shared/types';
import { parseOffline } from '../electron/ai/offlineParser';
import { extractJsonPayload } from '../electron/ai/providers';
import { parseNaturalInput, testAiConnection } from '../electron/ai/parserService';

const REF_DATE = '2026-12-15';

const ACCOUNTS: Account[] = [
  {
    id: 'acc-upi',
    name: 'UPI / Bank',
    type: 'upi_bank',
    openingBalancePaise: 500000,
    color: '#38bdf8',
    icon: 'landmark',
    isDefault: true,
    isArchived: false,
    sortOrder: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
  },
  {
    id: 'acc-cash',
    name: 'Cash',
    type: 'cash',
    openingBalancePaise: 100000,
    color: '#10b981',
    icon: 'banknote',
    isDefault: false,
    isArchived: false,
    sortOrder: 2,
    createdAt: '2026-12-01T00:00:00.000Z',
  },
  {
    id: 'acc-savings',
    name: 'Savings',
    type: 'savings',
    openingBalancePaise: 1500000,
    color: '#a855f7',
    icon: 'piggy-bank',
    isDefault: false,
    isArchived: false,
    sortOrder: 3,
    createdAt: '2026-12-01T00:00:00.000Z',
  },
];

const CATEGORIES: Category[] = [
  { id: 'cat-food', name: 'Food & Dining', kind: 'expense', color: '#f97316', icon: 'utensils', isSystem: true, sortOrder: 1 },
  { id: 'cat-transport', name: 'Transport & Commute', kind: 'expense', color: '#3b82f6', icon: 'car', isSystem: true, sortOrder: 2 },
  { id: 'cat-groceries', name: 'Groceries', kind: 'expense', color: '#22c55e', icon: 'shopping-cart', isSystem: true, sortOrder: 3 },
  { id: 'cat-bills', name: 'Bills & Subscriptions', kind: 'expense', color: '#eab308', icon: 'receipt', isSystem: true, sortOrder: 4 },
  { id: 'cat-shopping', name: 'Shopping', kind: 'expense', color: '#ec4899', icon: 'shopping-bag', isSystem: true, sortOrder: 5 },
  { id: 'cat-entertainment', name: 'Entertainment', kind: 'expense', color: '#8b5cf6', icon: 'film', isSystem: true, sortOrder: 6 },
  { id: 'cat-health', name: 'Health', kind: 'expense', color: '#ef4444', icon: 'heart-pulse', isSystem: true, sortOrder: 7 },
  { id: 'cat-misc', name: 'Personal & Misc', kind: 'expense', color: '#71717a', icon: 'circle-dot', isSystem: true, sortOrder: 8 },
  { id: 'cat-allowance', name: 'Allowance & Family', kind: 'income', color: '#10b981', icon: 'hand-coins', isSystem: true, sortOrder: 9 },
  { id: 'cat-salary', name: 'Salary & Stipend', kind: 'income', color: '#14b8a6', icon: 'briefcase', isSystem: true, sortOrder: 10 },
  { id: 'cat-refund', name: 'Refund & Cashback', kind: 'income', color: '#06b6d4', icon: 'rotate-ccw', isSystem: true, sortOrder: 11 },
  { id: 'cat-other-in', name: 'Other Income', kind: 'income', color: '#64748b', icon: 'plus-circle', isSystem: true, sortOrder: 12 },
];

function makeConfig(overrides: Partial<AiRuntimeConfig> = {}): AiRuntimeConfig {
  return {
    provider: 'offline',
    geminiApiKey: '',
    geminiModel: 'gemini-2.5-flash',
    openAiBaseUrl: 'https://api.openai.com/v1',
    openAiApiKey: '',
    openAiModel: 'gpt-4o-mini',
    ollamaBaseUrl: 'http://127.0.0.1:11434',
    ollamaModel: 'llama3.2',
    ...overrides,
  };
}

describe('offlineParser', () => {
  it('parses comma-separated multi-intent natural English dump cleanly', () => {
    const items = parseOffline({
      text: 'had 45 chai in cash, paid 280 swiggy on upi, withdrew 500 cash from atm, got 3000 allowance in bank, renewed 199 spotify',
      referenceDate: REF_DATE,
      accounts: ACCOUNTS,
      categories: CATEGORIES,
    });

    expect(items).toHaveLength(5);

    expect(items[0]).toMatchObject({
      type: 'expense',
      amountPaise: 4500,
      date: REF_DATE,
      accountId: 'acc-cash',
      toAccountId: null,
      categoryId: 'cat-food',
    });

    expect(items[1]).toMatchObject({
      type: 'expense',
      amountPaise: 28000,
      date: REF_DATE,
      accountId: 'acc-upi',
      categoryId: 'cat-food',
      merchant: 'Swiggy',
    });

    expect(items[2]).toMatchObject({
      type: 'transfer',
      amountPaise: 50000,
      date: REF_DATE,
      accountId: 'acc-upi',
      toAccountId: 'acc-cash',
      categoryId: null,
    });

    expect(items[3]).toMatchObject({
      type: 'income',
      amountPaise: 300000,
      date: REF_DATE,
      accountId: 'acc-upi',
      categoryId: 'cat-allowance',
    });

    expect(items[4]).toMatchObject({
      type: 'expense',
      amountPaise: 19900,
      date: REF_DATE,
      accountId: 'acc-upi',
      categoryId: 'cat-bills',
      merchant: 'Spotify',
    });
  });

  it('parses newline shorthand with @account, #category, and +income', () => {
    const items = parseOffline({
      text: '45 chai @cash #food\n120 auto @upi\n+500 refund @upi',
      referenceDate: REF_DATE,
      accounts: ACCOUNTS,
      categories: CATEGORIES,
    });

    expect(items).toHaveLength(3);

    expect(items[0]).toMatchObject({
      type: 'expense',
      amountPaise: 4500,
      accountId: 'acc-cash',
      categoryId: 'cat-food',
    });

    expect(items[1]).toMatchObject({
      type: 'expense',
      amountPaise: 12000,
      accountId: 'acc-upi',
      categoryId: 'cat-transport',
    });

    expect(items[2]).toMatchObject({
      type: 'income',
      amountPaise: 50000,
      accountId: 'acc-upi',
      categoryId: 'cat-refund',
    });
  });

  it('resolves yesterday relative dates and entertainment merchant', () => {
    const items = parseOffline({
      text: 'yesterday 350 movie bookmyshow',
      referenceDate: REF_DATE,
      accounts: ACCOUNTS,
      categories: CATEGORIES,
    });

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      type: 'expense',
      amountPaise: 35000,
      date: '2026-12-14',
      categoryId: 'cat-entertainment',
      merchant: 'BookMyShow',
    });
  });

  it('parses explicit account-to-account transfers', () => {
    const items = parseOffline({
      text: 'moved 2000 from upi to savings; transferred 1000 bank to cash',
      referenceDate: REF_DATE,
      accounts: ACCOUNTS,
      categories: CATEGORIES,
    });

    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      type: 'transfer',
      amountPaise: 200000,
      accountId: 'acc-upi',
      toAccountId: 'acc-savings',
      categoryId: null,
    });
    expect(items[1]).toMatchObject({
      type: 'transfer',
      amountPaise: 100000,
      accountId: 'acc-upi',
      toAccountId: 'acc-cash',
      categoryId: null,
    });
  });

  it('preserves formatted numbers like 1,200 when splitting comma-separated clauses', () => {
    const items = parseOffline({
      text: 'paid 1,200 groceries on upi, 45 chai in cash',
      referenceDate: REF_DATE,
      accounts: ACCOUNTS,
      categories: CATEGORIES,
    });

    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      type: 'expense',
      amountPaise: 120000,
      categoryId: 'cat-groceries',
      accountId: 'acc-upi',
    });
    expect(items[1]).toMatchObject({
      type: 'expense',
      amountPaise: 4500,
      categoryId: 'cat-food',
      accountId: 'acc-cash',
    });
  });

  it('handles comma-formatted amounts and currency prefixes/suffixes', () => {
    const cases: Array<{ text: string; amountPaise: number; accountId: string; categoryId: string }> = [
      { text: 'Rs. 1,250 groceries blinkit', amountPaise: 125000, accountId: 'acc-upi', categoryId: 'cat-groceries' },
      { text: '12,000.50 rent upi', amountPaise: 1200050, accountId: 'acc-upi', categoryId: 'cat-bills' },
      { text: '₹45 chai', amountPaise: 4500, accountId: 'acc-upi', categoryId: 'cat-food' },
      { text: '45rs chai', amountPaise: 4500, accountId: 'acc-upi', categoryId: 'cat-food' },
      { text: 'rs 45 chai', amountPaise: 4500, accountId: 'acc-upi', categoryId: 'cat-food' },
      { text: 'rs. 45 chai', amountPaise: 4500, accountId: 'acc-upi', categoryId: 'cat-food' },
      { text: '45/- chai', amountPaise: 4500, accountId: 'acc-upi', categoryId: 'cat-food' },
      { text: 'inr 200 petrol', amountPaise: 20000, accountId: 'acc-upi', categoryId: 'cat-transport' },
    ];

    for (const c of cases) {
      const items = parseOffline({
        text: c.text,
        referenceDate: REF_DATE,
        accounts: ACCOUNTS,
        categories: CATEGORIES,
      });
      expect(items, `failed on: ${c.text}`).toHaveLength(1);
      expect(items[0]).toMatchObject({
        amountPaise: c.amountPaise,
        accountId: c.accountId,
        categoryId: c.categoryId,
      });
    }
  });

  it('handles trailing amounts and decimal amounts', () => {
    const trailing = parseOffline({
      text: 'chai 45 cash; spotify 199',
      referenceDate: REF_DATE,
      accounts: ACCOUNTS,
      categories: CATEGORIES,
    });
    expect(trailing).toHaveLength(2);
    expect(trailing[0]).toMatchObject({
      amountPaise: 4500,
      accountId: 'acc-cash',
      categoryId: 'cat-food',
    });
    expect(trailing[1]).toMatchObject({
      amountPaise: 19900,
      accountId: 'acc-upi',
      categoryId: 'cat-bills',
      merchant: 'Spotify',
    });

    const decimal = parseOffline({
      text: 'spent 50.75 on snacks',
      referenceDate: REF_DATE,
      accounts: ACCOUNTS,
      categories: CATEGORIES,
    });
    expect(decimal).toHaveLength(1);
    expect(decimal[0]).toMatchObject({
      amountPaise: 5075,
      categoryId: 'cat-food',
      description: 'Snacks',
    });
  });

  it('resolves today, yesterday, 2 days ago, and last night relative dates', () => {
    const items = parseOffline({
      text: 'today 40 chai\nyesterday 120 auto\n2 days ago 250 medicine\nlast night 400 dinner',
      referenceDate: REF_DATE,
      accounts: ACCOUNTS,
      categories: CATEGORIES,
    });

    expect(items).toHaveLength(4);
    expect(items.map((i) => i.date)).toEqual([
      '2026-12-15',
      '2026-12-14',
      '2026-12-13',
      '2026-12-14',
    ]);
    expect(items[2].categoryId).toBe('cat-health');
    expect(items[3].categoryId).toBe('cat-food');
  });

  it('parses ATM and account transfers and never produces a self-transfer', () => {
    const items = parseOffline({
      text: 'atm withdrawal 2000; took 500 cash from atm; withdrew 500 cash from atm; moved 1500 from upi to cash',
      referenceDate: REF_DATE,
      accounts: ACCOUNTS,
      categories: CATEGORIES,
    });

    expect(items).toHaveLength(4);
    for (const item of items) {
      expect(item.type).toBe('transfer');
      expect(item.accountId).toBe('acc-upi');
      expect(item.toAccountId).toBe('acc-cash');
      expect(item.accountId).not.toBe(item.toAccountId);
    }
    expect(items.map((i) => i.amountPaise)).toEqual([200000, 50000, 50000, 150000]);

    // Same-account transfer or single-account ATM withdrawal must never set accountId === toAccountId
    const sameAccount = parseOffline({
      text: 'moved 500 from cash to cash',
      referenceDate: REF_DATE,
      accounts: ACCOUNTS,
      categories: CATEGORIES,
    });
    expect(sameAccount).toHaveLength(1);
    expect(sameAccount[0].type).not.toBe('transfer');
    expect(sameAccount[0].toAccountId).toBeNull();

    const singleAccountAtm = parseOffline({
      text: 'atm withdrawal 1000',
      referenceDate: REF_DATE,
      accounts: [ACCOUNTS[1]],
      categories: CATEGORIES,
    });
    expect(singleAccountAtm).toHaveLength(1);
    expect(singleAccountAtm[0].type).not.toBe('transfer');
    expect(singleAccountAtm[0].toAccountId).toBeNull();
  });

  it('returns empty array cleanly for empty, whitespace, zero, or no-amount inputs', () => {
    for (const text of ['', '   \n\t  ', 'hello world', 'chai without amount', '0 chai']) {
      const items = parseOffline({
        text,
        referenceDate: REF_DATE,
        accounts: ACCOUNTS,
        categories: CATEGORIES,
      });
      expect(items, `expected [] for "${text}"`).toEqual([]);
    }
  });
});

describe('providers JSON extraction & remote parsing', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('strips markdown json fences and extracts JSON cleanly', () => {
    const payload = extractJsonPayload(
      'Here is the output:\n```json\n{"items":[{"type":"expense","amountRupees":45}]}\n```'
    ) as { items: Array<{ amountRupees: number }> };

    expect(payload.items).toHaveLength(1);
    expect(payload.items[0].amountRupees).toBe(45);
  });

  it('parses Gemini response and normalizes accounts, categories, and paise', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: '```json\n{"items":[{"type":"expense","amountRupees":280,"date":"2026-12-15","description":"Swiggy dinner","merchant":"Swiggy","accountName":"upi","toAccountName":null,"categoryName":"food","notes":null,"confidence":"high","rawSnippet":"280 swiggy"}]}\n```',
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await parseNaturalInput({
      text: '280 swiggy',
      referenceDate: REF_DATE,
      accounts: ACCOUNTS,
      categories: CATEGORIES,
      config: makeConfig({ provider: 'gemini', geminiApiKey: 'test-gemini-key' }),
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent');
    expect(url).toContain('key=test-gemini-key');

    expect(result.usedFallback).toBe(false);
    expect(result.providerUsed).toBe('gemini');
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      type: 'expense',
      amountPaise: 28000,
      accountId: 'acc-upi',
      categoryId: 'cat-food',
      merchant: 'Swiggy',
    });
  });

  it('parses OpenAI-compatible response', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  items: [
                    {
                      type: 'transfer',
                      amountRupees: 500,
                      date: REF_DATE,
                      description: 'ATM cash withdrawal',
                      merchant: null,
                      accountName: 'UPI / Bank',
                      toAccountName: 'Cash',
                      categoryName: null,
                      notes: null,
                      confidence: 'high',
                      rawSnippet: 'withdrew 500 cash',
                    },
                  ],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await parseNaturalInput({
      text: 'withdrew 500 cash from atm',
      referenceDate: REF_DATE,
      accounts: ACCOUNTS,
      categories: CATEGORIES,
      config: makeConfig({
        provider: 'openai_compat',
        openAiBaseUrl: 'https://api.example.com/v1/',
        openAiApiKey: 'sk-test',
        openAiModel: 'gpt-4o-mini',
      }),
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.example.com/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-test');

    expect(result.usedFallback).toBe(false);
    expect(result.providerUsed).toBe('openai_compat');
    expect(result.items[0]).toMatchObject({
      type: 'transfer',
      amountPaise: 50000,
      accountId: 'acc-upi',
      toAccountId: 'acc-cash',
      categoryId: null,
    });
  });

  it('parses Ollama response', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          message: {
            content: JSON.stringify({
              items: [
                {
                  type: 'income',
                  amountRupees: 3000,
                  date: REF_DATE,
                  description: 'Family allowance',
                  merchant: null,
                  accountName: 'UPI / Bank',
                  toAccountName: null,
                  categoryName: 'Allowance & Family',
                  notes: null,
                  confidence: 'high',
                  rawSnippet: 'got 3000 allowance',
                },
              ],
            }),
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await parseNaturalInput({
      text: 'got 3000 allowance',
      referenceDate: REF_DATE,
      accounts: ACCOUNTS,
      categories: CATEGORIES,
      config: makeConfig({
        provider: 'ollama',
        ollamaBaseUrl: 'http://127.0.0.1:11434/',
        ollamaModel: 'llama3.2',
      }),
    });

    const [url] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://127.0.0.1:11434/api/chat');
    expect(result.usedFallback).toBe(false);
    expect(result.providerUsed).toBe('ollama');
    expect(result.items[0]).toMatchObject({
      type: 'income',
      amountPaise: 300000,
      accountId: 'acc-upi',
      categoryId: 'cat-allowance',
    });
  });

  it('uses offline parser directly without fallback warning when provider is offline', async () => {
    const result = await parseNaturalInput({
      text: '45 chai in cash',
      referenceDate: REF_DATE,
      accounts: ACCOUNTS,
      categories: CATEGORIES,
      config: makeConfig({ provider: 'offline' }),
    });

    expect(result.usedFallback).toBe(false);
    expect(result.providerUsed).toBe('offline');
    expect(result.warning).toBeUndefined();
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      amountPaise: 4500,
      accountId: 'acc-cash',
      categoryId: 'cat-food',
    });
  });

  it('falls back to offline parser when API key is missing', async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await parseNaturalInput({
      text: '45 chai in cash',
      referenceDate: REF_DATE,
      accounts: ACCOUNTS,
      categories: CATEGORIES,
      config: makeConfig({ provider: 'gemini', geminiApiKey: '' }),
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.usedFallback).toBe(true);
    expect(result.providerUsed).toBe('offline');
    expect(result.warning).toMatch(/Gemini API key is missing/i);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      amountPaise: 4500,
      accountId: 'acc-cash',
      categoryId: 'cat-food',
    });
  });

  it('falls back to offline parser on HTTP 500 error', async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValue(new Response('Internal Server Error', { status: 500 })) as unknown as typeof fetch;

    const result = await parseNaturalInput({
      text: '120 auto @upi',
      referenceDate: REF_DATE,
      accounts: ACCOUNTS,
      categories: CATEGORIES,
      config: makeConfig({ provider: 'gemini', geminiApiKey: 'test-key' }),
    });

    expect(result.usedFallback).toBe(true);
    expect(result.providerUsed).toBe('offline');
    expect(result.warning).toMatch(/HTTP 500/);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      amountPaise: 12000,
      accountId: 'acc-upi',
      categoryId: 'cat-transport',
    });
  });

  it('falls back to offline parser on timeout / AbortError', async () => {
    const abortErr = new Error('The operation was aborted.');
    abortErr.name = 'AbortError';
    globalThis.fetch = vi.fn().mockRejectedValue(abortErr) as unknown as typeof fetch;

    const result = await parseNaturalInput({
      text: '199 spotify',
      referenceDate: REF_DATE,
      accounts: ACCOUNTS,
      categories: CATEGORIES,
      config: makeConfig({ provider: 'openai_compat', openAiApiKey: 'sk-test' }),
    });

    expect(result.usedFallback).toBe(true);
    expect(result.providerUsed).toBe('offline');
    expect(result.warning).toMatch(/aborted|timed out/i);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      amountPaise: 19900,
      categoryId: 'cat-bills',
      merchant: 'Spotify',
    });
  });

  it('tests connection safely without throwing', async () => {
    const offlineResult = await testAiConnection(makeConfig({ provider: 'offline' }));
    expect(offlineResult).toEqual({
      ok: true,
      provider: 'offline',
      latencyMs: 0,
      message: 'Offline deterministic parser ready.',
    });

    const missingKeyResult = await testAiConnection(
      makeConfig({ provider: 'gemini', geminiApiKey: '' })
    );
    expect(missingKeyResult.ok).toBe(false);
    expect(missingKeyResult.message).toMatch(/Gemini API key is missing/i);

    const connErr = Object.assign(new TypeError('fetch failed'), {
      cause: { code: 'ECONNREFUSED' },
    });
    globalThis.fetch = vi.fn().mockRejectedValue(connErr) as unknown as typeof fetch;
    const failedResult = await testAiConnection(makeConfig({ provider: 'ollama' }));
    expect(failedResult.ok).toBe(false);
    expect(failedResult.provider).toBe('ollama');
    expect(failedResult.message).toContain('ECONNREFUSED');
    expect(failedResult.message).toMatch(/Is Ollama running\?/i);
  });

  it('ignores Gemini 2.5 thinking parts and disables thinking budget on gemini-2.5-flash', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    thought: true,
                    text: 'Thinking process: {"bad": true} let me analyze 45 chai...',
                  },
                  {
                    text: '{"items":[{"type":"expense","amountRupees":45,"date":"2026-12-15","description":"Chai","merchant":null,"accountName":"Cash","toAccountName":null,"categoryName":"Food & Dining","notes":null,"confidence":"high","rawSnippet":"45 chai"}]}',
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await parseNaturalInput({
      text: '45 chai in cash',
      referenceDate: REF_DATE,
      accounts: ACCOUNTS,
      categories: CATEGORIES,
      config: makeConfig({
        provider: 'gemini',
        geminiApiKey: 'test-key',
        geminiModel: 'gemini-2.5-flash',
      }),
    });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(init.body as string);
    expect(body.generationConfig.thinkingConfig).toEqual({ thinkingBudget: 0 });

    expect(result.usedFallback).toBe(false);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      amountPaise: 4500,
      accountId: 'acc-cash',
      categoryId: 'cat-food',
    });
  });

  it('normalizes string amounts, filters negative amounts, fixes invalid dates, and prevents self-transfers', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  items: [
                    {
                      type: 'expense',
                      amountRupees: -100,
                      date: REF_DATE,
                      description: 'Invalid negative',
                      merchant: null,
                      accountName: 'UPI / Bank',
                      toAccountName: null,
                      categoryName: 'Food',
                      notes: null,
                      confidence: 'low',
                      rawSnippet: '-100',
                    },
                    {
                      type: 'expense',
                      amountRupees: '₹250',
                      date: '2026-02-31',
                      description: 'Unknown cafe',
                      merchant: null,
                      accountName: 'Nonexistent Bank',
                      toAccountName: null,
                      categoryName: 'Nonexistent Cat',
                      notes: null,
                      confidence: 'medium',
                      rawSnippet: '250 cafe',
                    },
                    {
                      type: 'expense',
                      amountRupees: 'Rs. 1,200/-',
                      date: REF_DATE,
                      description: 'Electricity',
                      merchant: null,
                      accountName: 'upi',
                      toAccountName: null,
                      categoryName: 'bills',
                      notes: null,
                      confidence: 'high',
                      rawSnippet: 'Rs. 1,200/- electricity',
                    },
                    {
                      type: 'transfer',
                      amountRupees: '500',
                      date: REF_DATE,
                      description: 'Self transfer',
                      merchant: null,
                      accountName: 'Cash',
                      toAccountName: 'Cash',
                      categoryName: null,
                      notes: null,
                      confidence: 'medium',
                      rawSnippet: '500 cash to cash',
                    },
                  ],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    ) as unknown as typeof fetch;

    const result = await parseNaturalInput({
      text: 'mixed dump',
      referenceDate: REF_DATE,
      accounts: ACCOUNTS,
      categories: CATEGORIES,
      config: makeConfig({ provider: 'openai_compat', openAiApiKey: 'sk-test' }),
    });

    expect(result.usedFallback).toBe(false);
    expect(result.items).toHaveLength(3);

    expect(result.items[0]).toMatchObject({
      amountPaise: 25000,
      date: REF_DATE,
      accountId: 'acc-upi',
      categoryId: 'cat-misc',
    });
    expect(result.items[1]).toMatchObject({
      amountPaise: 120000,
      accountId: 'acc-upi',
      categoryId: 'cat-bills',
    });
    expect(result.items[2].type).toBe('expense');
    expect(result.items[2].toAccountId).toBeNull();
  });

  it('produces clear actionable errors for HTTP 400, 401/403, 404, and 429', async () => {
    const cases: Array<{ status: number; pattern: RegExp }> = [
      { status: 400, pattern: /Invalid gemini request \(HTTP 400\)/i },
      { status: 401, pattern: /Authentication failed \(HTTP 401\)/i },
      { status: 403, pattern: /Authentication failed \(HTTP 403\)/i },
      { status: 404, pattern: /Model or endpoint not found \(HTTP 404\)/i },
      { status: 429, pattern: /Rate limit exceeded \(HTTP 429\)/i },
    ];

    for (const c of cases) {
      globalThis.fetch = vi
        .fn()
        .mockResolvedValue(new Response('error detail', { status: c.status })) as unknown as typeof fetch;

      const testRes = await testAiConnection(
        makeConfig({ provider: 'gemini', geminiApiKey: 'bad-key' })
      );
      expect(testRes.ok).toBe(false);
      expect(testRes.message).toMatch(c.pattern);

      const parseRes = await parseNaturalInput({
        text: '45 chai',
        referenceDate: REF_DATE,
        accounts: ACCOUNTS,
        categories: CATEGORIES,
        config: makeConfig({ provider: 'gemini', geminiApiKey: 'bad-key' }),
      });
      expect(parseRes.usedFallback).toBe(true);
      expect(parseRes.warning).toMatch(c.pattern);
    }
  });

  it('cleans leading "on" preposition and categorizes everyday food items in offline mode', async () => {
    const res = await parseNaturalInput({
      text: '110 on chicken fried rice',
      referenceDate: REF_DATE,
      accounts: ACCOUNTS,
      categories: CATEGORIES,
      config: makeConfig({ provider: 'offline' }),
    });

    expect(res.items).toHaveLength(1);
    expect(res.items[0]).toMatchObject({
      type: 'expense',
      amountPaise: 11000,
      description: 'Chicken fried rice',
      categoryId: 'cat-food',
    });
  });
});
