import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import { AppProvider, useApp } from '../src/state/AppContext';
import { SubscriptionsPage } from '../src/pages/SubscriptionsPage';
import { AccountsPage } from '../src/pages/AccountsPage';
import { LedgerPage } from '../src/pages/LedgerPage';
import { SettingsPage } from '../src/pages/SettingsPage';
import { InvestmentsPage } from '../src/pages/InvestmentsPage';
import { DebtsPage } from '../src/pages/DebtsPage';
import { ImportHoldingsModal } from '../src/components/ImportHoldingsModal';
import type { CashTrackApi } from '../src/shared/ipc';
import type {
  AccountWithBalance,
  AppSettings,
  Category,
  CreateHoldingInput,
  DbInfo,
  DebtRecord,
  ImportHoldingsInput,
  InvestmentHolding,
  OverviewStats,
  RecurringBillWithJoins,
  TransactionWithJoins,
} from '../src/shared/types';
import { todayIso } from '../src/shared/format';

function createMockData() {
  const today = todayIso();

  const accounts: AccountWithBalance[] = [
    {
      id: 'acc-upi',
      name: 'UPI / Bank',
      type: 'upi_bank',
      openingBalancePaise: 500000,
      color: '#6366f1',
      icon: 'landmark',
      isDefault: true,
      isArchived: false,
      sortOrder: 0,
      createdAt: today,
      currentBalancePaise: 450000,
      monthInflowPaise: 300000,
      monthOutflowPaise: 50000,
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
      sortOrder: 1,
      createdAt: today,
      currentBalancePaise: 85000,
      monthInflowPaise: 0,
      monthOutflowPaise: 15000,
    },
  ];

  const categories: Category[] = [
    {
      id: 'cat-food',
      name: 'Food & Dining',
      kind: 'expense',
      color: '#f43f5e',
      icon: 'utensils',
      isSystem: true,
      sortOrder: 0,
    },
    {
      id: 'cat-bills',
      name: 'Bills & Subscriptions',
      kind: 'expense',
      color: '#6366f1',
      icon: 'receipt',
      isSystem: true,
      sortOrder: 1,
    },
    {
      id: 'cat-income',
      name: 'Allowance & Family',
      kind: 'income',
      color: '#10b981',
      icon: 'wallet',
      isSystem: true,
      sortOrder: 0,
    },
  ];

  const recurring: RecurringBillWithJoins[] = [
    {
      id: 'rec-1',
      name: 'Spotify Premium',
      amountPaise: 11900,
      cadence: 'monthly',
      nextDueDate: today,
      accountId: 'acc-upi',
      categoryId: 'cat-bills',
      notes: null,
      isActive: true,
      lastPaidDate: null,
      createdAt: today,
      accountName: 'UPI / Bank',
      categoryName: 'Bills & Subscriptions',
      categoryColor: '#6366f1',
      daysUntilDue: 0,
    },
  ];

  const transactions: TransactionWithJoins[] = [
    {
      id: 'tx-1',
      type: 'expense',
      amountPaise: 28000,
      date: today,
      description: 'Swiggy lunch',
      merchant: 'Swiggy',
      accountId: 'acc-upi',
      toAccountId: null,
      categoryId: 'cat-food',
      recurringId: null,
      notes: null,
      rawInput: null,
      createdAt: today,
      updatedAt: today,
      accountName: 'UPI / Bank',
      toAccountName: null,
      categoryName: 'Food & Dining',
      categoryColor: '#f43f5e',
      categoryIcon: 'utensils',
    },
  ];

  const settings: AppSettings = {
    currencyCode: 'INR',
    currencySymbol: '₹',
    locale: 'en-IN',
    theme: 'dark',
    aiProvider: 'gemini',
    geminiModel: 'gemini-3.5-flash-lite',
    hasGeminiKey: true,
    openAiBaseUrl: 'https://api.openai.com/v1',
    openAiModel: 'gpt-4o-mini',
    hasOpenAiKey: false,
    ollamaBaseUrl: 'http://127.0.0.1:11434',
    ollamaModel: 'llama3.2',
    onboardingCompleted: true,
    enableDebts: true,
  };

  const overview: OverviewStats = {
    totalBalancePaise: 535000,
    upcomingBills30dPaise: 11900,
    upcomingBillsCount: 1,
    netAfterBillsPaise: 523100,
    monthSpentPaise: 28000,
    prevMonthSpentPaise: 20000,
    monthIncomePaise: 300000,
    avgDaily7dPaise: 4000,
    avgDaily30dPaise: 933,
    dailyTrend: [],
    monthlyTrend: [],
    categoryBreakdown: [],
    investmentsValuePaise: 845000,
    investmentsInvestedPaise: 720500,
    investmentsPnlPaise: 124500,
    investmentsCount: 1,
    netWorthPaise: 1380000,
    debtsOwedToMePaise: 45000,
    debtsIOwePaise: 15000,
    debtsNetPaise: 30000,
    debtsOpenCount: 2,
    debtsPeopleCount: 1,
  };

  const debts: DebtRecord[] = [
    {
      id: 'dbt-1',
      personName: 'Aarav',
      direction: 'owed_to_me',
      amountPaise: 45000,
      paidPaise: 0,
      remainingPaise: 45000,
      date: today,
      dueDate: null,
      daysUntilDue: null,
      description: 'Swiggy biryani split',
      notes: null,
      status: 'open',
      accountId: null,
      accountName: null,
      transactionId: null,
      settledAt: null,
      createdAt: today,
      updatedAt: today,
      payments: [],
    },
    {
      id: 'dbt-2',
      personName: 'Aarav',
      direction: 'i_owe',
      amountPaise: 15000,
      paidPaise: 0,
      remainingPaise: 15000,
      date: today,
      dueDate: null,
      daysUntilDue: null,
      description: 'Auto share',
      notes: null,
      status: 'open',
      accountId: null,
      accountName: null,
      transactionId: null,
      settledAt: null,
      createdAt: today,
      updatedAt: today,
      payments: [],
    },
  ];

  const holdings: InvestmentHolding[] = [
    {
      id: 'hold-1',
      name: 'Tata Motors',
      assetType: 'stock',
      symbol: 'TATAMOTORS.NS',
      isin: 'INE155A01022',
      quantity: 10,
      avgBuyPricePaise: 72050,
      currentPricePaise: 84500,
      investedPaise: 720500,
      currentValuePaise: 845000,
      dayChangePct: 1.45,
      priceUpdatedAt: today,
      source: 'groww',
      notes: null,
      createdAt: today,
      updatedAt: today,
    },
  ];

  const dbInfo: DbInfo = {
    dbPath: 'C:\\Users\\Test\\AppData\\Roaming\\CashTrack\\cashtrack.db',
    sizeBytes: 69632,
    transactionCount: 1,
    accountCount: 2,
    holdingCount: 1,
    debtCount: 2,
  };

  return { accounts, categories, recurring, transactions, settings, overview, holdings, debts, dbInfo };
}

function installMockApi() {
  const data = createMockData();

  const mockApi: CashTrackApi = {
    accounts: {
      list: vi.fn(async (includeArchived?: boolean) =>
        includeArchived ? data.accounts : data.accounts.filter((a) => !a.isArchived)
      ),
      create: vi.fn(async (input) => ({
        ...data.accounts[0],
        id: 'acc-new',
        name: input.name,
        type: input.type,
        openingBalancePaise: input.openingBalancePaise,
        currentBalancePaise: input.openingBalancePaise,
        color: input.color,
        icon: input.icon,
        isDefault: Boolean(input.isDefault),
      })),
      update: vi.fn(async (input) => ({ ...data.accounts[0], ...input })),
      archive: vi.fn(async () => undefined),
      reconcile: vi.fn(async () => data.transactions[0]),
    },
    categories: {
      list: vi.fn(async () => data.categories),
      create: vi.fn(async (input) => ({
        id: 'cat-new',
        name: input.name,
        kind: input.kind,
        color: input.color,
        icon: input.icon,
        isSystem: false,
        sortOrder: 99,
      })),
      update: vi.fn(async (input) => ({ ...data.categories[0], ...input })),
      delete: vi.fn(async () => undefined),
    },
    transactions: {
      list: vi.fn(async (filter) => {
        if (filter?.search) {
          const q = filter.search.toLowerCase();
          return data.transactions.filter((t) => t.description.toLowerCase().includes(q));
        }
        return data.transactions;
      }),
      create: vi.fn(async (input) => ({
        ...data.transactions[0],
        id: 'tx-new',
        ...input,
        merchant: input.merchant ?? null,
        toAccountId: input.toAccountId ?? null,
        categoryId: input.categoryId ?? null,
        recurringId: input.recurringId ?? null,
        notes: input.notes ?? null,
        rawInput: input.rawInput ?? null,
      })),
      createBatch: vi.fn(async () => data.transactions),
      update: vi.fn(async (input) => ({ ...data.transactions[0], ...input })),
      delete: vi.fn(async () => undefined),
      deleteBatch: vi.fn(async () => undefined),
    },
    recurring: {
      list: vi.fn(async () => data.recurring),
      create: vi.fn(async (input) => ({
        ...data.recurring[0],
        id: 'rec-new',
        name: input.name,
        amountPaise: input.amountPaise,
        cadence: input.cadence,
        nextDueDate: input.nextDueDate,
        accountId: input.accountId,
        categoryId: input.categoryId,
        notes: input.notes ?? null,
      })),
      update: vi.fn(async (input) => ({ ...data.recurring[0], ...input })),
      delete: vi.fn(async () => undefined),
      logPaid: vi.fn(async () => ({
        bill: data.recurring[0],
        transaction: data.transactions[0],
      })),
    },
    analytics: {
      getOverview: vi.fn(async () => data.overview),
    },
    ai: {
      parse: vi.fn(async () => ({
        items: [],
        providerUsed: 'offline' as const,
        usedFallback: false,
      })),
      testConnection: vi.fn(async () => ({
        ok: true,
        provider: 'gemini' as const,
        latencyMs: 42,
        message: 'Connected to Gemini',
      })),
    },
    settings: {
      get: vi.fn(async () => data.settings),
      update: vi.fn(async (input) => ({ ...data.settings, ...input })),
      completeOnboarding: vi.fn(async () => ({ ...data.settings, onboardingCompleted: true })),
    },
    data: {
      exportJson: vi.fn(async () => ({ message: 'Exported' })),
      importJson: vi.fn(async () => ({ message: 'Imported' })),
      exportCsv: vi.fn(async () => ({ message: 'Exported CSV' })),
      loadSampleData: vi.fn(async () => ({ message: 'Loaded sample data' })),
      clearAllData: vi.fn(async () => ({ message: 'Cleared' })),
      getDbInfo: vi.fn(async () => data.dbInfo),
      openDbFolder: vi.fn(async () => ({ message: 'Opened folder' })),
    },
    investments: {
      list: vi.fn(async () => data.holdings),
      create: vi.fn(async (input) => ({
        ...data.holdings[0],
        id: 'hold-new',
        name: input.name,
        assetType: input.assetType,
        symbol: input.symbol ?? null,
        isin: input.isin ?? null,
        quantity: input.quantity,
        avgBuyPricePaise: input.avgBuyPricePaise,
        currentPricePaise: input.currentPricePaise,
        investedPaise: input.investedPaise,
        currentValuePaise: input.currentValuePaise,
        notes: input.notes ?? null,
      })),
      update: vi.fn(async (input) => ({ ...data.holdings[0], ...input })),
      delete: vi.fn(async () => undefined),
      importBatch: vi.fn(async (input: ImportHoldingsInput) =>
        input.items.map((item: CreateHoldingInput, idx: number) => ({
          ...data.holdings[0],
          id: `hold-imp-${idx}`,
          name: item.name,
          assetType: item.assetType,
          symbol: item.symbol ?? null,
          isin: item.isin ?? null,
          quantity: item.quantity,
          avgBuyPricePaise: item.avgBuyPricePaise,
          currentPricePaise: item.currentPricePaise,
          investedPaise: item.investedPaise,
          currentValuePaise: item.currentValuePaise,
        }))
      ),
      parsePaste: vi.fn(async () => ({
        items: [
          {
            tempId: 'draft-1',
            name: 'Parag Parikh Flexi Cap',
            assetType: 'mutual_fund' as const,
            symbol: '122639',
            isin: null,
            quantity: 100,
            avgBuyPricePaise: 7000,
            currentPricePaise: 8500,
            investedPaise: 700000,
            currentValuePaise: 850000,
            confidence: 'high' as const,
            rawSnippet: 'Parag Parikh Flexi Cap',
          },
        ],
        providerUsed: 'offline' as const,
        usedFallback: false,
      })),
      parseScreenshot: vi.fn(async () => ({
        items: [
          {
            tempId: 'shot-1',
            name: 'HDFC Life Insurance',
            assetType: 'stock' as const,
            symbol: 'HDFCLIFE.NS',
            isin: null,
            quantity: 50,
            avgBuyPricePaise: 60000,
            currentPricePaise: 60930,
            investedPaise: 3000000,
            currentValuePaise: 3046500,
            dayChangePct: 1.18,
            confidence: 'high' as const,
            rawSnippet: 'HDFC Life Insurance 50 shares',
          },
          {
            tempId: 'shot-2',
            name: 'HCL Technologies',
            assetType: 'stock' as const,
            symbol: 'HCLTECH.NS',
            isin: null,
            quantity: 20,
            avgBuyPricePaise: 127900,
            currentPricePaise: 152880,
            investedPaise: 2558000,
            currentValuePaise: 3057600,
            dayChangePct: 0.51,
            confidence: 'high' as const,
            rawSnippet: 'HCL Technologies 20 shares',
          },
        ],
        providerUsed: 'gemini' as const,
        usedFallback: false,
      })),
      refreshPrices: vi.fn(async () => ({
        updatedCount: 1,
        failedCount: 0,
        skippedCount: 0,
        results: [
          {
            id: 'hold-1',
            name: 'Tata Motors',
            ok: true,
            symbol: 'TATAMOTORS.NS',
            pricePaise: 86000,
            dayChangePct: 1.78,
            message: '₹860',
          },
        ],
      })),
    },
    debts: {
      list: vi.fn(async () => data.debts),
      create: vi.fn(async (input) => ({
        debt: {
          ...data.debts[0],
          id: 'dbt-new',
          personName: input.personName,
          direction: input.direction,
          amountPaise: input.amountPaise,
          remainingPaise: input.amountPaise,
          date: input.date,
          dueDate: input.dueDate ?? null,
          description: input.description,
          notes: input.notes ?? null,
        },
        transaction: input.logToLedger ? data.transactions[0] : null,
      })),
      update: vi.fn(async (input) => ({ ...data.debts[0], ...input })),
      delete: vi.fn(async () => undefined),
      recordPayment: vi.fn(async (input) => ({
        debt: {
          ...data.debts[0],
          paidPaise: input.amountPaise,
          remainingPaise: Math.max(0, data.debts[0].amountPaise - input.amountPaise),
          status: input.amountPaise >= data.debts[0].amountPaise ? ('settled' as const) : ('open' as const),
        },
        payment: {
          id: 'dpay-new',
          debtId: input.debtId,
          amountPaise: input.amountPaise,
          date: input.date ?? todayIso(),
          accountId: input.accountId ?? null,
          accountName: input.accountId ? 'UPI / Bank' : null,
          transactionId: input.logToLedger ? 'tx-new' : null,
          notes: input.notes ?? null,
          createdAt: todayIso(),
        },
        transaction: input.logToLedger ? data.transactions[0] : null,
      })),
      deletePayment: vi.fn(async () => data.debts[0]),
      reopen: vi.fn(async () => data.debts[0]),
      settlePerson: vi.fn(async () => ({
        settledCount: 2,
        netAmountPaise: 30000,
        transaction: data.transactions[0],
      })),
    },
  };

  Object.defineProperty(window, 'cashtrack', {
    value: mockApi,
    writable: true,
    configurable: true,
  });

  return mockApi;
}

describe('CashTrack ui-views regression suite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('keeps continuous typing focus in Add Recurring Bill modal and submits cleanly', async () => {
    const mockApi = installMockApi();
    const user = userEvent.setup();

    render(
      <AppProvider>
        <SubscriptionsPage />
      </AppProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('Spotify Premium')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /^Add Recurring Bill$/i }));
    expect(screen.queryByRole('button', { name: /\+ Add/i })).not.toBeInTheDocument();

    const nameInput = await screen.findByPlaceholderText(/Spotify Premium/i);
    // Let Modal initial focus timer fire
    await new Promise((r) => setTimeout(r, 25));
    expect(document.activeElement).toBe(nameInput);

    await user.type(nameInput, 'Google One');
    expect(nameInput).toHaveValue('Google One');
    expect(document.activeElement).toBe(nameInput);

    const amountInput = screen.getByPlaceholderText('0.00');
    await user.click(amountInput);
    await user.type(amountInput, '130');
    expect(amountInput).toHaveValue(130);
    expect(document.activeElement).toBe(amountInput);

    const notesInput = screen.getByPlaceholderText(/Auto-debit on UPI/i);
    await user.click(notesInput);
    await user.type(notesInput, 'Cloud storage');
    expect(notesInput).toHaveValue('Cloud storage');
    expect(document.activeElement).toBe(notesInput);

    await user.click(screen.getByRole('button', { name: /^Add Bill$/i }));

    await waitFor(() => {
      expect(mockApi.recurring.create).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Google One',
          amountPaise: 13000,
          cadence: 'monthly',
          notes: 'Cloud storage',
        })
      );
    });
  });

  it('supports continuous typing in AccountsPage Add Account, ReconcileModal, and TransferModal', async () => {
    const mockApi = installMockApi();
    const user = userEvent.setup();

    render(
      <AppProvider>
        <AccountsPage />
      </AppProvider>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'UPI / Bank' })).toBeInTheDocument();
    });

    // Verify Groww Portfolio Spotlight on AccountsPage (no Open Portfolio button, has Add Holding + Edit/Delete)
    expect(screen.getByText('Groww Portfolio')).toBeInTheDocument();
    expect(screen.getByText('Tata Motors')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Open Portfolio/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Add Holding$/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Edit Tata Motors/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Delete Tata Motors/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /\+ Add/i })).not.toBeInTheDocument();

    // 1. Add Account modal
    await user.click(screen.getByRole('button', { name: /^Add Account$/i }));
    const accNameInput = await screen.findByPlaceholderText(/HDFC UPI/i);
    await new Promise((r) => setTimeout(r, 25));
    expect(document.activeElement).toBe(accNameInput);

    await user.type(accNameInput, 'HDFC Savings');
    expect(accNameInput).toHaveValue('HDFC Savings');
    expect(document.activeElement).toBe(accNameInput);

    const openBalInput = screen.getByDisplayValue('0');
    await user.clear(openBalInput);
    await user.type(openBalInput, '15000');
    expect(openBalInput).toHaveValue(15000);
    expect(document.activeElement).toBe(openBalInput);

    await user.click(screen.getByRole('button', { name: /^Create Account$/i }));
    await waitFor(() => {
      expect(mockApi.accounts.create).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'HDFC Savings',
          openingBalancePaise: 1500000,
        })
      );
    });

    // 2. ReconcileModal
    const reconcileBtns = screen.getAllByRole('button', { name: /^Reconcile$/i });
    await user.click(reconcileBtns[0]);

    const actualInput = await screen.findByPlaceholderText('0.00');
    await new Promise((r) => setTimeout(r, 25));
    expect(document.activeElement).toBe(actualInput);

    await user.clear(actualInput);
    await user.type(actualInput, '4400.50');
    expect(actualInput).toHaveValue(4400.5);
    expect(document.activeElement).toBe(actualInput);

    const recNotes = screen.getByPlaceholderText(/Counted cash in wallet/i);
    await user.click(recNotes);
    await user.type(recNotes, 'Bank check');
    expect(recNotes).toHaveValue('Bank check');

    await user.click(screen.getByRole('button', { name: /^Post Adjustment$/i }));
    await waitFor(() => {
      expect(mockApi.accounts.reconcile).toHaveBeenCalledWith(
        expect.objectContaining({
          accountId: 'acc-upi',
          actualBalancePaise: 440050,
          notes: 'Bank check',
        })
      );
    });

    // 3. TransferModal
    await user.click(screen.getAllByRole('button', { name: /^Transfer$/i })[0]);
    const transferAmt = await screen.findByPlaceholderText('0.00');
    await new Promise((r) => setTimeout(r, 25));
    expect(document.activeElement).toBe(transferAmt);

    await user.type(transferAmt, '500');
    expect(transferAmt).toHaveValue(500);
    expect(document.activeElement).toBe(transferAmt);

    const transferDesc = screen.getByPlaceholderText(/ATM withdrawal/i);
    await user.click(transferDesc);
    await user.type(transferDesc, 'ATM cash');
    expect(transferDesc).toHaveValue('ATM cash');

    await user.click(screen.getByRole('button', { name: /Move Funds/i }));
    await waitFor(() => {
      expect(mockApi.transactions.create).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'transfer',
          amountPaise: 50000,
          description: 'ATM cash',
          accountId: 'acc-upi',
          toAccountId: 'acc-cash',
        })
      );
    });
  });

  it('keeps continuous typing focus in LedgerPage search and TransactionModal edit', async () => {
    const mockApi = installMockApi();
    const user = userEvent.setup();

    render(
      <AppProvider>
        <LedgerPage />
      </AppProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('Swiggy lunch')).toBeInTheDocument();
    });

    const searchInput = screen.getByPlaceholderText(/Search description, merchant, or notes/i);
    await user.click(searchInput);
    await user.type(searchInput, 'swiggy');
    expect(searchInput).toHaveValue('swiggy');
    expect(document.activeElement).toBe(searchInput);

    await waitFor(() => {
      expect(mockApi.transactions.list).toHaveBeenCalledWith(
        expect.objectContaining({ search: 'swiggy' })
      );
    });

    // Click row to open TransactionModal
    await user.click(screen.getByText('Swiggy lunch'));

    const amountInput = await screen.findByPlaceholderText('0.00');
    await new Promise((r) => setTimeout(r, 25));
    expect(document.activeElement).toBe(amountInput);

    await user.clear(amountInput);
    await user.type(amountInput, '320');
    expect(amountInput).toHaveValue(320);

    const descInput = screen.getByDisplayValue('Swiggy lunch');
    await user.click(descInput);
    await user.clear(descInput);
    await user.type(descInput, 'Swiggy dinner');
    expect(descInput).toHaveValue('Swiggy dinner');
    expect(document.activeElement).toBe(descInput);

    await user.click(screen.getByRole('button', { name: /^Save Changes$/i }));
    await waitFor(() => {
      expect(mockApi.transactions.update).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'tx-1',
          amountPaise: 32000,
          description: 'Swiggy dinner',
        })
      );
    });
  });

  it('keeps continuous typing in SettingsPage AI inputs, passes override on test, and adds category', async () => {
    const mockApi = installMockApi();
    const user = userEvent.setup();

    render(
      <AppProvider>
        <SettingsPage />
      </AppProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('AI Quick Dump Parser')).toBeInTheDocument();
    });

    const modelInput = screen.getByPlaceholderText('gemini-3.5-flash-lite');
    await user.clear(modelInput);
    await user.type(modelInput, 'gemini-2.5-pro');
    expect(modelInput).toHaveValue('gemini-2.5-pro');
    expect(document.activeElement).toBe(modelInput);

    const keyInput = screen.getByPlaceholderText(/enter new key to replace/i);
    await user.click(keyInput);
    await user.type(keyInput, 'AIzaTestKey123');
    expect(keyInput).toHaveValue('AIzaTestKey123');

    await user.click(screen.getByRole('button', { name: /Test Connection/i }));
    await waitFor(() => {
      expect(mockApi.ai.testConnection).toHaveBeenCalledWith(
        expect.objectContaining({
          aiProvider: 'gemini',
          geminiModel: 'gemini-2.5-pro',
          geminiApiKey: 'AIzaTestKey123',
        })
      );
    });

    // Add custom category
    const catInput = screen.getByPlaceholderText(/New category name/i);
    await user.click(catInput);
    await user.type(catInput, 'Books & Courses');
    expect(catInput).toHaveValue('Books & Courses');
    expect(document.activeElement).toBe(catInput);

    await user.click(screen.getByRole('button', { name: /^Add$/i }));
    await waitFor(() => {
      expect(mockApi.categories.create).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Books & Courses',
          kind: 'expense',
        })
      );
    });
  });

  it('scans Groww screenshot in ImportHoldingsModal, keeps preview focus, and preserves dayChangePct on import', async () => {
    const mockApi = installMockApi();
    const user = userEvent.setup();

    function InvestmentsWithGlobalImport() {
      const { importHoldings, closeImportHoldings } = useApp();
      return (
        <>
          <InvestmentsPage />
          <ImportHoldingsModal
            isOpen={importHoldings.isOpen}
            onClose={closeImportHoldings}
            initialMode={importHoldings.initialMode}
          />
        </>
      );
    }

    render(
      <AppProvider>
        <InvestmentsWithGlobalImport />
      </AppProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('Tata Motors')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /Scan Screenshot/i }));

    expect(await screen.findByText(/Snap Groww Holdings/i)).toBeInTheDocument();

    const fileInput = document.querySelector('input[type="file"][accept*="image/png"]') as HTMLInputElement;
    expect(fileInput).toBeTruthy();

    const pngFile = new File([new Uint8Array([137, 80, 78, 71])], 'groww-snap.png', {
      type: 'image/png',
    });
    await user.upload(fileInput, pngFile);

    expect(await screen.findByText('groww-snap.png')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Extract Holdings/i }));

    await waitFor(() => {
      expect(mockApi.investments.parseScreenshot).toHaveBeenCalledTimes(1);
    });

    expect(screen.getByText('1D +1.18%')).toBeInTheDocument();
    expect(screen.getByText('1D +0.51%')).toBeInTheDocument();

    const hdfcNameInput = screen.getByDisplayValue('HDFC Life Insurance');
    await user.click(hdfcNameInput);
    await user.type(hdfcNameInput, ' Ltd');
    expect(hdfcNameInput).toHaveValue('HDFC Life Insurance Ltd');
    expect(document.activeElement).toBe(hdfcNameInput);

    const hdfcQtyInput = screen.getByDisplayValue('50');
    await user.click(hdfcQtyInput);
    await user.clear(hdfcQtyInput);
    await user.type(hdfcQtyInput, '60');
    expect(hdfcQtyInput).toHaveValue(60);
    expect(document.activeElement).toBe(hdfcQtyInput);

    await user.click(screen.getByRole('button', { name: /Import 2 Holdings/i }));
    await waitFor(() => {
      expect(mockApi.investments.importBatch).toHaveBeenCalledWith(
        expect.objectContaining({
          mode: 'merge',
          items: [
            expect.objectContaining({
              name: 'HDFC Life Insurance Ltd',
              symbol: 'HDFCLIFE.NS',
              quantity: 60,
              dayChangePct: 1.18,
            }),
            expect.objectContaining({
              name: 'HCL Technologies',
              symbol: 'HCLTECH.NS',
              quantity: 20,
              dayChangePct: 0.51,
            }),
          ],
        })
      );
    });
  });

  it('supports switching to Text / CSV tab in ImportHoldingsModal, continuous typing, and batch import', async () => {
    const mockApi = installMockApi();
    const user = userEvent.setup();

    function InvestmentsWithGlobalImport() {
      const { importHoldings, closeImportHoldings } = useApp();
      return (
        <>
          <InvestmentsPage />
          <ImportHoldingsModal
            isOpen={importHoldings.isOpen}
            onClose={closeImportHoldings}
            initialMode={importHoldings.initialMode}
          />
        </>
      );
    }

    render(
      <AppProvider>
        <InvestmentsWithGlobalImport />
      </AppProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('Tata Motors')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /Paste Text \/ CSV/i }));

    const textarea = await screen.findByPlaceholderText(/Paste Groww Stocks/i);
    await new Promise((r) => setTimeout(r, 25));
    expect(document.activeElement).toBe(textarea);

    await user.type(textarea, 'Parag Parikh Flexi Cap Invested 7000 Current 8500');
    expect(textarea).toHaveValue('Parag Parikh Flexi Cap Invested 7000 Current 8500');
    expect(document.activeElement).toBe(textarea);

    await user.click(screen.getByRole('button', { name: /Parse Holdings/i }));

    const previewNameInput = await screen.findByDisplayValue('Parag Parikh Flexi Cap');
    await user.click(previewNameInput);
    await user.type(previewNameInput, ' Direct Growth');
    expect(previewNameInput).toHaveValue('Parag Parikh Flexi Cap Direct Growth');
    expect(document.activeElement).toBe(previewNameInput);

    const previewQtyInput = screen.getByDisplayValue('100');
    await user.click(previewQtyInput);
    await user.clear(previewQtyInput);
    await user.type(previewQtyInput, '120');
    expect(previewQtyInput).toHaveValue(120);
    expect(document.activeElement).toBe(previewQtyInput);

    await user.click(screen.getByRole('button', { name: /Import 1 Holding/i }));
    await waitFor(() => {
      expect(mockApi.investments.importBatch).toHaveBeenCalledWith(
        expect.objectContaining({
          mode: 'merge',
          items: [
            expect.objectContaining({
              name: 'Parag Parikh Flexi Cap Direct Growth',
              assetType: 'mutual_fund',
              symbol: '122639',
              quantity: 120,
              investedPaise: 840000,
              currentValuePaise: 1020000,
            }),
          ],
        })
      );
    });
  });

  it('supports continuous typing in HoldingModal and triggers Refresh Prices on InvestmentsPage', async () => {
    const mockApi = installMockApi();
    const user = userEvent.setup();

    render(
      <AppProvider>
        <InvestmentsPage />
      </AppProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('Tata Motors')).toBeInTheDocument();
    });

    // 1. Add Holding manually via HoldingModal
    expect(screen.queryByRole('button', { name: /\+ Add/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Add Holding$/i }));
    const nameInput = await screen.findByPlaceholderText(/Tata Motors/i);
    await new Promise((r) => setTimeout(r, 25));
    expect(document.activeElement).toBe(nameInput);

    await user.type(nameInput, 'HDFC Bank');
    expect(nameInput).toHaveValue('HDFC Bank');
    expect(document.activeElement).toBe(nameInput);

    const symbolInput = screen.getByPlaceholderText(/TATAMOTORS\.NS/i);
    await user.click(symbolInput);
    await user.type(symbolInput, 'HDFCBANK.NS');
    expect(symbolInput).toHaveValue('HDFCBANK.NS');
    expect(document.activeElement).toBe(symbolInput);

    const qtyInput = screen.getByPlaceholderText('0');
    await user.click(qtyInput);
    await user.type(qtyInput, '5');
    expect(qtyInput).toHaveValue(5);

    const zeroInputs = screen.getAllByPlaceholderText('0.00');
    // Order: avgBuyStr, currentPriceStr, investedStr, currentValueStr
    await user.click(zeroInputs[0]);
    await user.type(zeroInputs[0], '1500');
    await user.click(zeroInputs[1]);
    await user.type(zeroInputs[1], '1700');

    await user.click(screen.getByRole('button', { name: /^Save Holding$/i }));
    await waitFor(() => {
      expect(mockApi.investments.create).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'HDFC Bank',
          symbol: 'HDFCBANK.NS',
          assetType: 'stock',
          quantity: 5,
          avgBuyPricePaise: 150000,
          currentPricePaise: 170000,
          investedPaise: 750000,
          currentValuePaise: 850000,
        })
      );
    });

    // 2. Refresh Live Prices button
    await user.click(screen.getByRole('button', { name: /Refresh Live Prices/i }));
    await waitFor(() => {
      expect(mockApi.investments.refreshPrices).toHaveBeenCalledTimes(1);
    });
  });

  it('toggles IOUs & Debts feature in SettingsPage', async () => {
    const mockApi = installMockApi();
    const user = userEvent.setup();

    render(
      <AppProvider>
        <SettingsPage />
      </AppProvider>
    );

    const toggle = await screen.findByRole('switch', { name: /Toggle IOUs & Debts Tracker/i });
    expect(toggle).toHaveAttribute('aria-checked', 'true');

    await user.click(toggle);
    await waitFor(() => {
      expect(mockApi.settings.update).toHaveBeenCalledWith({ enableDebts: false });
    });
  });

  it('renders DebtsPage person netting, adds an IOU with optional Ledger sync, and settles partial/net balances', async () => {
    const mockApi = installMockApi();
    const user = userEvent.setup();

    render(
      <AppProvider>
        <DebtsPage />
      </AppProvider>
    );

    // Shows netted balance for Aarav: ₹450 owed to you - ₹150 you owe = Owes you ₹300
    expect(await screen.findByText('Owes you ₹300')).toBeInTheDocument();
    expect(screen.getByText('Swiggy biryani split')).toBeInTheDocument();
    expect(screen.getByText('Auto share')).toBeInTheDocument();

    // 1. Add a new IOU with Ledger checkbox enabled
    await user.click(screen.getByRole('button', { name: /^Add IOU$/i }));
    const personInput = await screen.findByPlaceholderText(/Aarav, Priya/i);
    await new Promise((r) => setTimeout(r, 25));
    expect(document.activeElement).toBe(personInput);

    await user.type(personInput, 'Meera');
    expect(personInput).toHaveValue('Meera');

    const amtInput = screen.getByPlaceholderText('0.00');
    await user.click(amtInput);
    await user.type(amtInput, '500');
    expect(amtInput).toHaveValue(500);

    const descInput = screen.getByPlaceholderText(/Dinner split/i);
    await user.click(descInput);
    await user.type(descInput, 'Bus ticket');
    expect(descInput).toHaveValue('Bus ticket');

    const logCheckbox = screen.getByRole('checkbox');
    await user.click(logCheckbox);
    expect(logCheckbox).toBeChecked();

    await user.click(screen.getByRole('button', { name: /^Save IOU$/i }));
    await waitFor(() => {
      expect(mockApi.debts.create).toHaveBeenCalledWith(
        expect.objectContaining({
          personName: 'Meera',
          direction: 'owed_to_me',
          amountPaise: 50000,
          description: 'Bus ticket',
          logToLedger: true,
          accountId: 'acc-upi',
        })
      );
    });

    // 2. Partial payment on single IOU
    await user.click(screen.getByRole('button', { name: /^Receive$/i }));
    const payAmtInput = await screen.findByPlaceholderText('0.00');
    await new Promise((r) => setTimeout(r, 25));
    expect(document.activeElement).toBe(payAmtInput);

    await user.clear(payAmtInput);
    await user.type(payAmtInput, '200');
    expect(payAmtInput).toHaveValue(200);

    await user.click(screen.getByRole('button', { name: /Record Partial Payment/i }));
    await waitFor(() => {
      expect(mockApi.debts.recordPayment).toHaveBeenCalledWith(
        expect.objectContaining({
          debtId: 'dbt-1',
          amountPaise: 20000,
          logToLedger: true,
          accountId: 'acc-upi',
        })
      );
    });

    // 3. Settle Net for Aarav
    await user.click(screen.getByRole('button', { name: /^Settle Net$/i }));
    await screen.findByText(/Settle Net with Aarav/i);
    await user.click(screen.getByRole('button', { name: /Settle All Open/i }));
    await waitFor(() => {
      expect(mockApi.debts.settlePerson).toHaveBeenCalledWith(
        expect.objectContaining({
          personName: 'Aarav',
          logToLedger: true,
          accountId: 'acc-upi',
        })
      );
    });
  });
});
