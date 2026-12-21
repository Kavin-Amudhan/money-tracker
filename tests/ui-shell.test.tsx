import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { OnboardingModal } from '../src/components/OnboardingModal';
import { QuickDumpModal } from '../src/components/QuickDumpModal';
import { Modal } from '../src/components/ui/Modal';
import { ToastContainer } from '../src/components/ui/ToastContainer';
import { OverviewPage } from '../src/pages/OverviewPage';
import type { CashTrackApi } from '../src/shared/ipc';
import type {
  AccountWithBalance,
  AppSettings,
  Category,
  DebtRecord,
  InvestmentHolding,
  OverviewStats,
  RecurringBillWithJoins,
  TransactionWithJoins,
} from '../src/shared/types';
import { AppProvider } from '../src/state/AppContext';

// Polyfill ResizeObserver for Recharts ResponsiveContainer in jsdom
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

const SAMPLE_ACCOUNTS: AccountWithBalance[] = [
  {
    id: 'acc-upi',
    name: 'UPI / Bank',
    type: 'upi_bank',
    openingBalancePaise: 1000000,
    currentBalancePaise: 1000000,
    monthInflowPaise: 300000,
    monthOutflowPaise: 50000,
    color: '#38bdf8',
    icon: 'landmark',
    isDefault: true,
    isArchived: false,
    sortOrder: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
  },
  {
    id: 'acc-cash',
    name: 'Cash',
    type: 'cash',
    openingBalancePaise: 150000,
    currentBalancePaise: 150000,
    monthInflowPaise: 0,
    monthOutflowPaise: 10000,
    color: '#10b981',
    icon: 'banknote',
    isDefault: false,
    isArchived: false,
    sortOrder: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
  },
];

const SAMPLE_CATEGORIES: Category[] = [
  {
    id: 'cat-food',
    name: 'Food & Dining',
    kind: 'expense',
    color: '#f97316',
    icon: 'utensils',
    isSystem: true,
    sortOrder: 0,
  },
  {
    id: 'cat-allowance',
    name: 'Allowance & Family',
    kind: 'income',
    color: '#10b981',
    icon: 'gift',
    isSystem: true,
    sortOrder: 1,
  },
];

const BASE_SETTINGS: AppSettings = {
  currencyCode: 'INR',
  currencySymbol: '₹',
  locale: 'en-IN',
  theme: 'dark',
  aiProvider: 'offline',
  geminiModel: 'gemini-3.5-flash-lite',
  hasGeminiKey: false,
  openAiBaseUrl: 'https://api.openai.com/v1',
  openAiModel: 'gpt-4o-mini',
  hasOpenAiKey: false,
  ollamaBaseUrl: 'http://127.0.0.1:11434',
  ollamaModel: 'llama3.2',
  onboardingCompleted: true,
  enableDebts: true,
};

const EMPTY_OVERVIEW: OverviewStats = {
  totalBalancePaise: 0,
  upcomingBills30dPaise: 0,
  upcomingBillsCount: 0,
  netAfterBillsPaise: 0,
  monthSpentPaise: 0,
  prevMonthSpentPaise: 0,
  monthIncomePaise: 0,
  avgDaily7dPaise: 0,
  avgDaily30dPaise: 0,
  dailyTrend: [],
  monthlyTrend: [],
  categoryBreakdown: [],
  investmentsValuePaise: 0,
  investmentsInvestedPaise: 0,
  investmentsPnlPaise: 0,
  investmentsCount: 0,
  netWorthPaise: 0,
  debtsOwedToMePaise: 0,
  debtsIOwePaise: 0,
  debtsNetPaise: 0,
  debtsOpenCount: 0,
  debtsPeopleCount: 0,
};

const POPULATED_OVERVIEW: OverviewStats = {
  totalBalancePaise: 1150000,
  upcomingBills30dPaise: 19900,
  upcomingBillsCount: 1,
  netAfterBillsPaise: 1130100,
  monthSpentPaise: 60000,
  prevMonthSpentPaise: 50000,
  monthIncomePaise: 300000,
  avgDaily7dPaise: 8571,
  avgDaily30dPaise: 2000,
  dailyTrend: [
    { date: '2026-12-14', spentPaise: 12000, incomePaise: 0 },
    { date: '2026-12-15', spentPaise: 28000, incomePaise: 300000 },
  ],
  monthlyTrend: [
    { month: '2026-11', label: "Nov '26", spentPaise: 50000, incomePaise: 200000 },
    { month: '2026-12', label: "Dec '26", spentPaise: 60000, incomePaise: 300000 },
  ],
  categoryBreakdown: [
    {
      categoryId: 'cat-food',
      name: 'Food & Dining',
      color: '#f97316',
      totalPaise: 60000,
      count: 3,
      percentage: 100,
    },
  ],
  investmentsValuePaise: 500000,
  investmentsInvestedPaise: 400000,
  investmentsPnlPaise: 100000,
  investmentsCount: 2,
  netWorthPaise: 1650000,
  debtsOwedToMePaise: 57000,
  debtsIOwePaise: 20000,
  debtsNetPaise: 37000,
  debtsOpenCount: 2,
  debtsPeopleCount: 2,
};

const SAMPLE_HOLDINGS: InvestmentHolding[] = [
  {
    id: 'hold-1',
    name: 'HDFC Life Insurance',
    assetType: 'stock',
    symbol: 'HDFCLIFE.NS',
    isin: null,
    quantity: 50,
    avgBuyPricePaise: 60000,
    currentPricePaise: 60930,
    investedPaise: 3000000,
    currentValuePaise: 3046500,
    dayChangePct: 1.18,
    priceUpdatedAt: '2026-12-15T10:00:00.000Z',
    source: 'groww',
    notes: null,
    createdAt: '2026-12-15T00:00:00.000Z',
    updatedAt: '2026-12-15T10:00:00.000Z',
  },
];

function createMockApi(overrides?: {
  settings?: Partial<AppSettings>;
  overview?: OverviewStats;
  recurring?: RecurringBillWithJoins[];
  transactions?: TransactionWithJoins[];
  holdings?: InvestmentHolding[];
  debts?: DebtRecord[];
}): CashTrackApi {
  const settings: AppSettings = { ...BASE_SETTINGS, ...overrides?.settings };
  return {
    accounts: {
      list: vi.fn().mockResolvedValue(SAMPLE_ACCOUNTS),
      create: vi.fn(),
      update: vi.fn(),
      archive: vi.fn(),
      reconcile: vi.fn(),
    },
    categories: {
      list: vi.fn().mockResolvedValue(SAMPLE_CATEGORIES),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    transactions: {
      list: vi.fn().mockResolvedValue(overrides?.transactions ?? []),
      create: vi.fn(),
      createBatch: vi.fn().mockImplementation(async (inputs) =>
        inputs.map((inp: Record<string, unknown>, idx: number) => ({
          id: `tx-${idx + 1}`,
          ...inp,
          merchant: null,
          toAccountId: inp.toAccountId ?? null,
          categoryId: inp.categoryId ?? null,
          recurringId: null,
          notes: null,
          rawInput: null,
          createdAt: '2026-12-15T00:00:00.000Z',
          updatedAt: '2026-12-15T00:00:00.000Z',
          accountName: 'UPI / Bank',
          toAccountName: null,
          categoryName: 'Food & Dining',
          categoryColor: '#f97316',
          categoryIcon: 'utensils',
        }))
      ),
      update: vi.fn(),
      delete: vi.fn(),
      deleteBatch: vi.fn().mockResolvedValue(undefined),
    },
    recurring: {
      list: vi.fn().mockResolvedValue(overrides?.recurring ?? []),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      logPaid: vi.fn().mockResolvedValue({
        bill: overrides?.recurring?.[0],
        transaction: undefined,
      }),
    },
    investments: {
      list: vi.fn().mockResolvedValue(overrides?.holdings ?? []),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      importBatch: vi.fn().mockResolvedValue([]),
      parsePaste: vi.fn().mockResolvedValue({
        items: [],
        providerUsed: 'offline',
        usedFallback: false,
      }),
      parseScreenshot: vi.fn().mockResolvedValue({
        items: [],
        providerUsed: 'offline',
        usedFallback: false,
      }),
      refreshPrices: vi.fn().mockResolvedValue({
        updatedCount: 0,
        failedCount: 0,
        skippedCount: 0,
        results: [],
      }),
    },
    debts: {
      list: vi.fn().mockResolvedValue(overrides?.debts ?? []),
      create: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      recordPayment: vi.fn(),
      deletePayment: vi.fn(),
      reopen: vi.fn(),
      settlePerson: vi.fn(),
    },
    analytics: {
      getOverview: vi.fn().mockResolvedValue(overrides?.overview ?? EMPTY_OVERVIEW),
    },
    ai: {
      parse: vi.fn().mockResolvedValue({
        items: [
          {
            tempId: 'draft-1',
            type: 'expense',
            amountPaise: 4500,
            date: '2026-12-15',
            description: 'Chai',
            merchant: null,
            accountId: 'acc-cash',
            toAccountId: null,
            categoryId: 'cat-food',
            notes: null,
            confidence: 'high',
            rawSnippet: '45 chai in cash',
          },
        ],
        providerUsed: 'offline',
        usedFallback: false,
      }),
      testConnection: vi.fn().mockResolvedValue({
        ok: true,
        provider: 'offline',
        latencyMs: 0,
        message: 'Ready',
      }),
    },
    settings: {
      get: vi.fn().mockResolvedValue(settings),
      update: vi.fn().mockResolvedValue(settings),
      completeOnboarding: vi.fn().mockResolvedValue({
        ...settings,
        onboardingCompleted: true,
      }),
    },
    data: {
      exportJson: vi.fn(),
      importJson: vi.fn(),
      exportCsv: vi.fn(),
      loadSampleData: vi.fn(),
      clearAllData: vi.fn(),
      getDbInfo: vi.fn(),
      openDbFolder: vi.fn(),
    },
  };
}

describe('Modal focus & Escape stacking', () => {
  afterEach(() => {
    cleanup();
  });

  it('keeps focus on input during continuous typing even with inline onClose arrow prop', async () => {
    const user = userEvent.setup();

    function TestModalHost() {
      const [isOpen, setIsOpen] = useState(true);
      const [name, setName] = useState('');
      const [amount, setAmount] = useState('');

      return (
        <div>
          <button type="button" onClick={() => setIsOpen(true)}>
            Open
          </button>
          <Modal
            isOpen={isOpen}
            onClose={() => setIsOpen(false)}
            title="Add Recurring Bill"
          >
            <input
              aria-label="Bill Name"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <input
              aria-label="Bill Amount"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </Modal>
        </div>
      );
    }

    render(<TestModalHost />);

    const nameInput = screen.getByLabelText('Bill Name');
    const closeBtn = screen.getByLabelText('Close modal');

    await waitFor(() => {
      expect(document.activeElement).toBe(nameInput);
    });

    await user.type(nameInput, 'Google One Premium');
    expect(nameInput).toHaveValue('Google One Premium');
    expect(document.activeElement).toBe(nameInput);
    expect(document.activeElement).not.toBe(closeBtn);

    const amountInput = screen.getByLabelText('Bill Amount');
    await user.click(amountInput);
    await user.type(amountInput, '130');
    expect(amountInput).toHaveValue('130');
    expect(document.activeElement).toBe(amountInput);
  });

  it('closes only the topmost modal on Escape when stacked', async () => {
    const user = userEvent.setup();

    function StackedModalsHost() {
      const [outerOpen, setOuterOpen] = useState(true);
      const [innerOpen, setInnerOpen] = useState(true);

      return (
        <>
          <Modal
            isOpen={outerOpen}
            onClose={() => setOuterOpen(false)}
            title="Outer Modal"
          >
            <input aria-label="Outer Input" />
            <Modal
              isOpen={innerOpen}
              onClose={() => setInnerOpen(false)}
              title="Inner Modal"
            >
              <input aria-label="Inner Input" />
            </Modal>
          </Modal>
        </>
      );
    }

    render(<StackedModalsHost />);

    expect(screen.getByText('Outer Modal')).toBeInTheDocument();
    expect(screen.getByText('Inner Modal')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByText('Inner Modal')).not.toBeInTheDocument();
    expect(screen.getByText('Outer Modal')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByText('Outer Modal')).not.toBeInTheDocument();
  });
});

describe('QuickDumpModal', () => {
  let mockApi: CashTrackApi;

  beforeEach(() => {
    mockApi = createMockApi();
    window.cashtrack = mockApi;
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('supports continuous typing, parsing, editing draft fields, and batch saving with Undo', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(
      <AppProvider>
        <QuickDumpModal isOpen={true} onClose={onClose} />
        <ToastContainer />
      </AppProvider>
    );

    const textarea = await screen.findByPlaceholderText(/had 45 chai/i);
    await waitFor(() => {
      expect(document.activeElement).toBe(textarea);
    });

    await user.type(textarea, '45 chai in cash');
    expect(textarea).toHaveValue('45 chai in cash');
    expect(document.activeElement).toBe(textarea);

    const parseBtn = screen.getByRole('button', { name: /Parse/i });
    await user.click(parseBtn);

    const descInput = await screen.findByLabelText('Row 1 description');
    expect(descInput).toHaveValue('Chai');

    await user.clear(descInput);
    await user.type(descInput, 'Masala Chai');
    expect(descInput).toHaveValue('Masala Chai');
    expect(document.activeElement).toBe(descInput);

    const amountInput = screen.getByLabelText('Row 1 amount');
    await user.clear(amountInput);
    await user.type(amountInput, '55');
    expect(amountInput).toHaveValue(55);
    expect(document.activeElement).toBe(amountInput);

    const saveBtn = screen.getByRole('button', { name: /Save 1 Entry/i });
    await user.click(saveBtn);

    await waitFor(() => {
      expect(mockApi.transactions.createBatch).toHaveBeenCalledTimes(1);
    });

    expect(mockApi.transactions.createBatch).toHaveBeenCalledWith([
      expect.objectContaining({
        type: 'expense',
        amountPaise: 5500,
        description: 'Masala Chai',
        accountId: 'acc-cash',
        categoryId: 'cat-food',
      }),
    ]);
    expect(onClose).toHaveBeenCalledTimes(1);

    const undoBtn = await screen.findByRole('button', { name: 'Undo' });
    await user.click(undoBtn);
    await waitFor(() => {
      expect(mockApi.transactions.deleteBatch).toHaveBeenCalledWith(['tx-1']);
    });
  });
});

describe('OnboardingModal', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('allows continuous typing across starting balances and API key and submits cleanly', async () => {
    const user = userEvent.setup();
    const mockApi = createMockApi({
      settings: { onboardingCompleted: false },
    });
    window.cashtrack = mockApi;

    render(
      <AppProvider>
        <OnboardingModal />
      </AppProvider>
    );

    const upiInput = await screen.findByLabelText(/UPI \/ Bank Balance/i);
    await waitFor(() => {
      expect(document.activeElement).toBe(upiInput);
    });

    await user.clear(upiInput);
    await user.type(upiInput, '12500');
    expect(upiInput).toHaveValue(12500);
    expect(document.activeElement).toBe(upiInput);

    const cashInput = screen.getByLabelText(/Cash in Hand/i);
    await user.clear(cashInput);
    await user.type(cashInput, '1500');
    expect(cashInput).toHaveValue(1500);

    const keyInput = screen.getByLabelText(/Gemini API Key/i);
    await user.type(keyInput, 'AIzaTestKey123');
    expect(keyInput).toHaveValue('AIzaTestKey123');
    expect(document.activeElement).toBe(keyInput);

    await user.click(screen.getByRole('button', { name: /Start Tracking/i }));

    await waitFor(() => {
      expect(mockApi.settings.completeOnboarding).toHaveBeenCalledWith({
        upiBalancePaise: 1250000,
        cashBalancePaise: 150000,
        geminiApiKey: 'AIzaTestKey123',
        aiProvider: 'gemini',
        loadSampleData: false,
      });
    });
  });
});

describe('OverviewPage', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders empty state cleanly without NaN or errors', async () => {
    const mockApi = createMockApi({
      overview: EMPTY_OVERVIEW,
      recurring: [],
      transactions: [],
    });
    window.cashtrack = mockApi;

    render(
      <AppProvider>
        <OverviewPage />
      </AppProvider>
    );

    expect(
      await screen.findByText(/No income or expense activity recorded in this period yet/i)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/No categorized expenses recorded this month yet/i)
    ).toBeInTheDocument();
    expect(screen.queryByText(/Groww Portfolio Spotlight/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/NaN/)).not.toBeInTheDocument();
  });

  it('renders 4 hero KPIs (Net Worth, Liquid Cash & UPI, Groww Portfolio, Spent This Month) without Spotlight section', async () => {
    const user = userEvent.setup();
    const bills: RecurringBillWithJoins[] = [
      {
        id: 'bill-1',
        name: 'Spotify Duo',
        amountPaise: 19900,
        cadence: 'monthly',
        nextDueDate: '2026-12-16',
        accountId: 'acc-upi',
        categoryId: 'cat-food',
        notes: null,
        isActive: true,
        lastPaidDate: null,
        createdAt: '2026-12-01T00:00:00.000Z',
        accountName: 'UPI / Bank',
        categoryName: 'Bills & Subscriptions',
        categoryColor: '#6366f1',
        daysUntilDue: 1,
      },
    ];

    const mockApi = createMockApi({
      overview: POPULATED_OVERVIEW,
      recurring: bills,
      holdings: SAMPLE_HOLDINGS,
    });
    window.cashtrack = mockApi;

    render(
      <AppProvider>
        <OverviewPage />
      </AppProvider>
    );

    expect(await screen.findByText('Spotify Duo')).toBeInTheDocument();
    expect(screen.getByText(/\+20%/)).toBeInTheDocument();
    expect(screen.getByText('Total Net Worth')).toBeInTheDocument();
    expect(screen.getByText('₹16,500')).toBeInTheDocument();
    expect(screen.getByText('Liquid Cash & UPI')).toBeInTheDocument();
    expect(screen.getByText('₹11,500')).toBeInTheDocument();
    expect(screen.getByText('Groww Portfolio')).toBeInTheDocument();
    expect(screen.getByText('₹5,000')).toBeInTheDocument();
    expect(screen.getByText(/\+₹1,000/)).toBeInTheDocument();
    expect(screen.queryByText('Groww Portfolio Spotlight')).not.toBeInTheDocument();

    const logPaidBtn = screen.getByRole('button', { name: /Log Paid/i });
    await user.click(logPaidBtn);

    await waitFor(() => {
      expect(mockApi.recurring.logPaid).toHaveBeenCalledWith({ id: 'bill-1' });
    });
  });
});

describe('App global keyboard shortcuts', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('does not trigger Ctrl+K or Ctrl+I when OnboardingModal is open', async () => {
    const user = userEvent.setup();
    const mockApi = createMockApi({
      settings: { onboardingCompleted: false },
      overview: POPULATED_OVERVIEW,
    });
    window.cashtrack = mockApi;

    render(<App />);

    const upiInput = await screen.findByLabelText(/UPI \/ Bank Balance/i);
    await waitFor(() => {
      expect(document.activeElement).toBe(upiInput);
    });

    await user.keyboard('{Control>}k{/Control}');
    expect(screen.queryByRole('heading', { name: 'Quick Dump' })).not.toBeInTheDocument();

    await user.keyboard('{Control>}i{/Control}');
    expect(screen.queryByRole('heading', { name: /Import Groww/i })).not.toBeInTheDocument();
  });

  it('ignores 1-6 and / shortcuts while typing in Overview inline Quick Dump input, and handles / when blurred', async () => {
    const user = userEvent.setup();
    const mockApi = createMockApi({
      settings: { onboardingCompleted: true },
      overview: POPULATED_OVERVIEW,
    });
    window.cashtrack = mockApi;

    render(<App />);

    const inlineInput = await screen.findByPlaceholderText(/Quick dump:/i);
    await user.click(inlineInput);
    await user.type(inlineInput, '120 chai / cash n');
    expect(inlineInput).toHaveValue('120 chai / cash n');
    expect(screen.queryByRole('heading', { name: 'Quick Dump' })).not.toBeInTheDocument();

    (inlineInput as HTMLElement).blur();
    await user.keyboard('/');

    const ledgerSearch = await screen.findByPlaceholderText(
      /Search description, merchant, or notes/i
    );
    await waitFor(() => {
      expect(document.activeElement).toBe(ledgerSearch);
    });
  });

  it('shows 6 sidebar tabs & Overview IOUs summary when enableDebts is on, and 5 tabs without IOUs when toggled off', async () => {
    const user = userEvent.setup();
    const mockApi = createMockApi({
      settings: { onboardingCompleted: true, enableDebts: true },
      overview: POPULATED_OVERVIEW,
      holdings: SAMPLE_HOLDINGS,
    });
    mockApi.data.getDbInfo = vi.fn().mockResolvedValue({
      dbPath: 'C:\\mock\\cashtrack.db',
      sizeBytes: 4096,
      transactionCount: 0,
      accountCount: 2,
      holdingCount: 1,
      debtCount: 2,
    });
    window.cashtrack = mockApi;

    render(<App />);

    await screen.findByText('Total Net Worth');
    const nav = screen.getByRole('navigation', { name: 'Main navigation' });
    expect(nav.querySelectorAll('kbd').length).toBe(0);
    expect(nav.querySelectorAll('button').length).toBe(6);
    expect(screen.getByRole('button', { name: /IOUs & Debts/i })).toBeInTheDocument();
    expect(screen.getByText('₹570')).toBeInTheDocument(); // Owed to You on Overview strip
    expect(screen.queryByText('Cash/UPI')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Portfolio' })).not.toBeInTheDocument();

    await user.keyboard('2');
    expect(
      await screen.findByPlaceholderText(/Search description, merchant, or notes/i)
    ).toBeInTheDocument();

    await user.keyboard('5');
    expect(
      await screen.findByRole('heading', { name: /IOUs & Debts/i })
    ).toBeInTheDocument();

    await user.keyboard('6');
    expect(
      await screen.findByRole('heading', { name: /Settings/i })
    ).toBeInTheDocument();

    await user.keyboard('{Control>}i{/Control}');
    expect(await screen.findByRole('dialog')).toBeInTheDocument();

    cleanup();

    // When enableDebts is disabled, Sidebar shows 5 tabs, hides IOUs & Overview strip, and key 5 goes to Settings
    const disabledApi = createMockApi({
      settings: { onboardingCompleted: true, enableDebts: false },
      overview: POPULATED_OVERVIEW,
    });
    disabledApi.data.getDbInfo = vi.fn().mockResolvedValue({
      dbPath: 'C:\\mock\\cashtrack.db',
      sizeBytes: 4096,
      transactionCount: 0,
      accountCount: 2,
      holdingCount: 0,
      debtCount: 0,
    });
    window.cashtrack = disabledApi;

    render(<App />);
    await screen.findByText('Total Net Worth');
    const navDisabled = screen.getByRole('navigation', { name: 'Main navigation' });
    expect(navDisabled.querySelectorAll('button').length).toBe(5);
    expect(screen.queryByRole('button', { name: /IOUs & Debts/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Owed to You/i)).not.toBeInTheDocument();

    await user.keyboard('5');
    expect(
      await screen.findByRole('heading', { name: /Settings/i })
    ).toBeInTheDocument();
  });

  it('omits removed Sidebar and Overview action buttons while keeping Ctrl+K Quick Dump working', async () => {
    const user = userEvent.setup();
    const mockApi = createMockApi({
      settings: { onboardingCompleted: true },
      overview: POPULATED_OVERVIEW,
      holdings: SAMPLE_HOLDINGS,
    });
    window.cashtrack = mockApi;

    render(<App />);

    await screen.findByText('Total Net Worth');

    const sidebar = screen.getByRole('complementary');
    expect(within(sidebar).queryByRole('button', { name: /Quick Dump/i })).not.toBeInTheDocument();
    expect(within(sidebar).queryByRole('button', { name: /Scan Groww/i })).not.toBeInTheDocument();
    expect(sidebar.querySelectorAll('kbd').length).toBe(0);

    const main = screen.getByRole('main');
    expect(
      within(main).queryByRole('button', { name: /Scan Groww Screenshot/i })
    ).not.toBeInTheDocument();
    expect(within(main).queryByRole('button', { name: /Manual Entry/i })).not.toBeInTheDocument();
    expect(within(main).getByPlaceholderText(/Quick dump:/i)).toBeInTheDocument();

    await user.keyboard('{Control>}k{/Control}');
    expect(await screen.findByRole('heading', { name: 'Quick Dump' })).toBeInTheDocument();
    expect(await screen.findByPlaceholderText(/had 45 chai/i)).toBeInTheDocument();
  });
});
