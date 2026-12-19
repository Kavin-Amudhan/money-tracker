import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CashTrackDb } from '../electron/db/database';
import { CashTrackRepository } from '../electron/db/repositories';
import { decryptSecret, encryptSecret } from '../electron/security/secrets';

const openDbs: CashTrackDb[] = [];
const tempDirs: string[] = [];

async function createTestRepo(dbPath: string | null = null): Promise<{ db: CashTrackDb; repo: CashTrackRepository }> {
  const db = await CashTrackDb.create({ dbPath });
  openDbs.push(db);
  const repo = new CashTrackRepository(db);
  repo.seedDefaults();
  return { db, repo };
}

afterEach(() => {
  while (openDbs.length > 0) {
    const db = openDbs.pop();
    try {
      db?.close();
    } catch {
      // ignore
    }
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('CashTrackDatabase & Repository', () => {
  it('seeds default accounts, categories, and settings idempotently', async () => {
    const { repo } = await createTestRepo();
    repo.seedDefaults(); // second call must not duplicate

    const accounts = repo.listAccounts(true);
    expect(accounts).toHaveLength(2);
    expect(accounts.map((a) => a.name)).toEqual(['UPI / Bank', 'Cash']);
    expect(accounts[0].isDefault).toBe(true);
    expect(accounts[0].type).toBe('upi_bank');
    expect(accounts[1].type).toBe('cash');

    const categories = repo.listCategories();
    const expenseCats = categories.filter((c) => c.kind === 'expense');
    const incomeCats = categories.filter((c) => c.kind === 'income');
    expect(expenseCats).toHaveLength(8);
    expect(incomeCats).toHaveLength(4);

    const settings = repo.getSettings();
    expect(settings.currencyCode).toBe('INR');
    expect(settings.currencySymbol).toBe('₹');
    expect(settings.locale).toBe('en-IN');
    expect(settings.theme).toBe('dark');
    expect(settings.aiProvider).toBe('gemini');
    expect(settings.geminiModel).toBe('gemini-3.5-flash-lite');
    expect(settings.hasGeminiKey).toBe(false);
    expect(settings.onboardingCompleted).toBe(false);
    expect(settings.enableDebts).toBe(true);
  });

  it('computes integer paise balances across income, expense, transfer, and reconciliation', async () => {
    const { repo } = await createTestRepo();
    repo.updateAccount({ id: 'acc_upi_bank', openingBalancePaise: 100000 }); // ₹1,000
    repo.updateAccount({ id: 'acc_cash', openingBalancePaise: 20000 }); // ₹200

    repo.createTransaction({
      type: 'income',
      amountPaise: 500000, // +₹5,000 to UPI
      date: '2026-12-01',
      description: 'Allowance',
      accountId: 'acc_upi_bank',
      categoryId: 'cat_allowance',
    });

    repo.createTransaction({
      type: 'expense',
      amountPaise: 28050, // -₹280.50 from UPI
      date: '2026-12-02',
      description: 'Swiggy',
      accountId: 'acc_upi_bank',
      categoryId: 'cat_food',
    });

    repo.createTransaction({
      type: 'transfer',
      amountPaise: 150000, // ₹1,500 UPI -> Cash
      date: '2026-12-03',
      description: 'ATM Withdrawal',
      accountId: 'acc_upi_bank',
      toAccountId: 'acc_cash',
    });

    repo.createTransaction({
      type: 'expense',
      amountPaise: 4500, // -₹45 from Cash
      date: '2026-12-04',
      description: 'Chai',
      accountId: 'acc_cash',
      categoryId: 'cat_food',
    });

    expect(repo.getAccountCurrentBalance('acc_upi_bank')).toBe(100000 + 500000 - 28050 - 150000); // 421950
    expect(repo.getAccountCurrentBalance('acc_cash')).toBe(20000 + 150000 - 4500); // 165500

    // No-op reconcile returns null
    const noop = repo.reconcileAccount({ accountId: 'acc_cash', actualBalancePaise: 165500, date: '2026-12-05' });
    expect(noop).toBeNull();

    // Negative adjustment reconcile
    const adjDown = repo.reconcileAccount({
      accountId: 'acc_cash',
      actualBalancePaise: 150000,
      date: '2026-12-05',
      notes: 'Missing ₹155 note',
    });
    expect(adjDown).not.toBeNull();
    expect(adjDown?.type).toBe('adjustment');
    expect(adjDown?.amountPaise).toBe(-15500);
    expect(adjDown?.description).toBe('Balance reconciliation');
    expect(repo.getAccountCurrentBalance('acc_cash')).toBe(150000);

    // Positive adjustment reconcile
    const adjUp = repo.reconcileAccount({
      accountId: 'acc_upi_bank',
      actualBalancePaise: 430000,
      date: '2026-12-05',
    });
    expect(adjUp?.amountPaise).toBe(8050);
    expect(repo.getAccountCurrentBalance('acc_upi_bank')).toBe(430000);
  });

  it('archives accounts cleanly and reassigns default account', async () => {
    const { repo } = await createTestRepo();
    const savings = repo.createAccount({
      name: 'Savings',
      type: 'savings',
      openingBalancePaise: 500000,
      color: '#8b5cf6',
      icon: 'piggy-bank',
    });

    repo.archiveAccount('acc_upi_bank');
    const active = repo.listAccounts(false);
    expect(active.map((a) => a.id)).not.toContain('acc_upi_bank');
    expect(active.some((a) => a.isDefault)).toBe(true);

    const all = repo.listAccounts(true);
    expect(all.find((a) => a.id === 'acc_upi_bank')?.isArchived).toBe(true);
    expect(all.find((a) => a.id === savings.id)?.isArchived).toBe(false);

    // Restore archived account
    repo.archiveAccount('acc_upi_bank', false);
    expect(repo.listAccounts(false).map((a) => a.id)).toContain('acc_upi_bank');
  });

  it('handles atomic batch creation, filtering, and category deletion fallback', async () => {
    const { repo } = await createTestRepo();
    const customCat = repo.createCategory({
      name: 'Books',
      kind: 'expense',
      color: '#3b82f6',
      icon: 'book',
    });

    expect(() =>
      repo.createTransactionsBatch([
        {
          type: 'expense',
          amountPaise: 10000,
          date: '2026-12-10',
          description: 'Clean entry',
          accountId: 'acc_upi_bank',
          categoryId: customCat.id,
        },
        {
          type: 'transfer',
          amountPaise: 5000,
          date: '2026-12-10',
          description: 'Invalid self transfer',
          accountId: 'acc_upi_bank',
          toAccountId: 'acc_upi_bank',
        },
      ]),
    ).toThrow();
    expect(repo.listTransactions()).toHaveLength(0);

    const created = repo.createTransactionsBatch([
      {
        type: 'expense',
        amountPaise: 25000,
        date: '2026-12-10',
        description: 'Clean Code book',
        merchant: 'Amazon',
        accountId: 'acc_upi_bank',
        categoryId: customCat.id,
      },
      {
        type: 'transfer',
        amountPaise: 50000,
        date: '2026-12-11',
        description: 'Pocket cash',
        accountId: 'acc_upi_bank',
        toAccountId: 'acc_cash',
      },
    ]);
    expect(created).toHaveLength(2);

    // Search filter & account filter (matching destination too)
    expect(repo.listTransactions({ search: 'amazon' })).toHaveLength(1);
    expect(repo.listTransactions({ accountId: 'acc_cash' })).toHaveLength(1);
    expect(repo.listTransactions({ type: 'transfer' })).toHaveLength(1);

    // System category delete rejected; custom category delete reassigns to Personal & Misc
    expect(() => repo.deleteCategory('cat_food')).toThrow();
    repo.deleteCategory(customCat.id);
    const afterCatDelete = repo.listTransactions({ search: 'Clean Code' });
    expect(afterCatDelete[0].categoryId).toBe('cat_personal_misc');

    repo.deleteTransactionsBatch(created.map((t) => t.id));
    expect(repo.listTransactions()).toHaveLength(0);
  });

  it('logs recurring payments atomically and clamps month-end due dates', async () => {
    const { repo } = await createTestRepo();
    const bill = repo.createRecurringBill({
      name: 'Rent',
      amountPaise: 850000,
      cadence: 'monthly',
      nextDueDate: '2026-01-31',
      accountId: 'acc_upi_bank',
      categoryId: 'cat_bills',
      notes: 'Monthly PG rent',
    });

    const listBefore = repo.listRecurringBills('2026-01-25');
    expect(listBefore[0].daysUntilDue).toBe(6);

    const paidResult = repo.logRecurringPaid({ id: bill.id, paidDate: '2026-01-31' });
    expect(paidResult.transaction.type).toBe('expense');
    expect(paidResult.transaction.amountPaise).toBe(850000);
    expect(paidResult.transaction.recurringId).toBe(bill.id);
    expect(paidResult.bill.lastPaidDate).toBe('2026-01-31');
    expect(paidResult.bill.nextDueDate).toBe('2026-02-28');

    // Leap year check
    const leapBill = repo.createRecurringBill({
      name: 'Leap Plan',
      amountPaise: 10000,
      cadence: 'monthly',
      nextDueDate: '2024-01-31',
      accountId: 'acc_upi_bank',
      categoryId: 'cat_bills',
    });
    const leapPaid = repo.logRecurringPaid({ id: leapBill.id, paidDate: '2024-01-31' });
    expect(leapPaid.bill.nextDueDate).toBe('2024-02-29');
  });

  it('computes overview analytics excluding transfers/adjustments and archived accounts', async () => {
    const { repo } = await createTestRepo();
    repo.updateAccount({ id: 'acc_upi_bank', openingBalancePaise: 1000000 }); // ₹10,000
    const archivedAcc = repo.createAccount({
      name: 'Old Card',
      type: 'card',
      openingBalancePaise: 999900,
      color: '#64748b',
      icon: 'credit-card',
    });
    repo.archiveAccount(archivedAcc.id);

    const ref = '2026-12-15';

    // Current month income & expenses
    repo.createTransactionsBatch([
      {
        type: 'income',
        amountPaise: 500000,
        date: '2026-12-05',
        description: 'Stipend',
        accountId: 'acc_upi_bank',
        categoryId: 'cat_salary',
      },
      {
        type: 'expense',
        amountPaise: 70000,
        date: '2026-12-15',
        description: 'Dinner',
        accountId: 'acc_upi_bank',
        categoryId: 'cat_food',
      },
      {
        type: 'expense',
        amountPaise: 30000,
        date: '2026-12-10',
        description: 'Metro',
        accountId: 'acc_upi_bank',
        categoryId: 'cat_transport',
      },
      // Previous month expense
      {
        type: 'expense',
        amountPaise: 200000,
        date: '2026-11-20',
        description: 'Last month spend',
        accountId: 'acc_upi_bank',
        categoryId: 'cat_shopping',
      },
      // Transfer and adjustment must NOT inflate monthSpentPaise or monthIncomePaise
      {
        type: 'transfer',
        amountPaise: 250000,
        date: '2026-12-12',
        description: 'ATM',
        accountId: 'acc_upi_bank',
        toAccountId: 'acc_cash',
      },
      {
        type: 'adjustment',
        amountPaise: -10000,
        date: '2026-12-13',
        description: 'Balance reconciliation',
        accountId: 'acc_cash',
      },
    ]);

    // Recurring bills: 1 overdue, 1 due in 10d, 1 due in 45d (excluded), 1 paused (excluded)
    repo.createRecurringBill({
      name: 'Overdue Bill',
      amountPaise: 10000,
      cadence: 'monthly',
      nextDueDate: '2026-12-14',
      accountId: 'acc_upi_bank',
      categoryId: 'cat_bills',
    });
    repo.createRecurringBill({
      name: 'Upcoming Bill',
      amountPaise: 20000,
      cadence: 'monthly',
      nextDueDate: '2026-12-25',
      accountId: 'acc_upi_bank',
      categoryId: 'cat_bills',
    });
    repo.createRecurringBill({
      name: 'Far Future Bill',
      amountPaise: 50000,
      cadence: 'monthly',
      nextDueDate: '2027-02-01',
      accountId: 'acc_upi_bank',
      categoryId: 'cat_bills',
    });
    const paused = repo.createRecurringBill({
      name: 'Paused Bill',
      amountPaise: 40000,
      cadence: 'monthly',
      nextDueDate: '2026-12-20',
      accountId: 'acc_upi_bank',
      categoryId: 'cat_bills',
    });
    repo.updateRecurringBill({ id: paused.id, isActive: false });

    const overview = repo.getOverview(ref);
    // UPI: 1000000 + 500000 - 70000 - 30000 - 200000 - 250000 = 950000
    // Cash: 0 + 250000 - 10000 = 240000
    // Total liquid (archived excluded) = 1190000
    expect(overview.totalBalancePaise).toBe(1190000);
    expect(overview.upcomingBillsCount).toBe(2);
    expect(overview.upcomingBills30dPaise).toBe(30000);
    expect(overview.netAfterBillsPaise).toBe(1160000);

    expect(overview.monthSpentPaise).toBe(100000);
    expect(overview.prevMonthSpentPaise).toBe(200000);
    expect(overview.monthIncomePaise).toBe(500000);
    expect(overview.avgDaily7dPaise).toBe(Math.round(100000 / 7));
    expect(overview.avgDaily30dPaise).toBe(Math.round(300000 / 30));

    expect(overview.dailyTrend).toHaveLength(30);
    expect(overview.dailyTrend[29]).toEqual({ date: '2026-12-15', spentPaise: 70000, incomePaise: 0 });
    expect(overview.monthlyTrend).toHaveLength(6);
    expect(overview.monthlyTrend[5].month).toBe('2026-12');
    expect(overview.categoryBreakdown).toHaveLength(2);
    expect(overview.categoryBreakdown[0].percentage).toBe(70);
    expect(overview.categoryBreakdown[1].percentage).toBe(30);
  });

  it('roundtrips JSON backup, exports escaped CSV, loads sample data, and persists to disk', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cashtrack-test-'));
    tempDirs.push(tmpDir);
    const dbPath = path.join(tmpDir, 'cashtrack.db');

    const { db, repo } = await createTestRepo(dbPath);
    repo.loadSampleData('2026-12-15');
    repo.createTransaction({
      type: 'expense',
      amountPaise: 12345,
      date: '2026-12-15',
      description: 'Coffee, "Special" Blend',
      merchant: 'Blue Tokai',
      accountId: 'acc_upi_bank',
      categoryId: 'cat_food',
      notes: 'Line 1\nLine 2',
    });

    const csv = repo.exportToCsvString();
    expect(csv).toContain('"Coffee, ""Special"" Blend"');
    expect(csv).toContain('123.45');
    expect(csv).toContain('"Line 1\nLine 2"');

    const json = repo.exportToJsonString();
    const beforeInfo = repo.getDbInfo();
    expect(beforeInfo.transactionCount).toBeGreaterThan(20);
    expect(beforeInfo.sizeBytes).toBeGreaterThan(0);

    repo.clearAllData();
    expect(repo.listTransactions()).toHaveLength(0);

    const imported = repo.importFromJsonString(json);
    expect(imported.transactionsCount).toBe(beforeInfo.transactionCount);
    expect(repo.getDbInfo().transactionCount).toBe(beforeInfo.transactionCount);

    db.close();

    // Reopen from disk
    const { repo: reopenedRepo } = await createTestRepo(dbPath);
    expect(reopenedRepo.listTransactions().length).toBe(beforeInfo.transactionCount);
    expect(reopenedRepo.getSettings().onboardingCompleted).toBe(true);
  });

  it('encrypts/decrypts secrets safely without leaking raw API keys to renderer settings', async () => {
    const { repo } = await createTestRepo();
    const cipher = encryptSecret('AIza-test-secret-key');
    expect(cipher.startsWith('b64:') || cipher.startsWith('enc:')).toBe(true);
    expect(decryptSecret(cipher)).toBe('AIza-test-secret-key');

    const updated = repo.updateSettings({
      geminiApiKey: 'AIza-my-secret',
      openAiApiKey: 'sk-test-123',
      theme: 'light',
    });
    expect(updated.hasGeminiKey).toBe(true);
    expect(updated.hasOpenAiKey).toBe(true);
    expect(updated.theme).toBe('light');
    expect(JSON.stringify(updated)).not.toContain('AIza-my-secret');
    expect(JSON.stringify(updated)).not.toContain('sk-test-123');

    const runtime = repo.getAiRuntimeConfig();
    expect(runtime.geminiApiKey).toBe('AIza-my-secret');
    expect(runtime.openAiApiKey).toBe('sk-test-123');

    const cleared = repo.updateSettings({ geminiApiKey: '' });
    expect(cleared.hasGeminiKey).toBe(false);
    expect(repo.getAiRuntimeConfig().geminiApiKey).toBe('');
  });

  it('rejects archiving the last remaining active account', async () => {
    const { repo } = await createTestRepo();
    repo.archiveAccount('acc_cash', true);
    expect(() => repo.archiveAccount('acc_upi_bank', true)).toThrow(/last remaining active account/i);
    expect(() => repo.updateAccount({ id: 'acc_upi_bank', isArchived: true })).toThrow(
      /last remaining active account/i,
    );
    expect(repo.listAccounts(false)).toHaveLength(1);
  });

  it('reassigns both transactions and recurring bills when deleting a custom category', async () => {
    const { repo } = await createTestRepo();
    const customExpense = repo.createCategory({
      name: 'Cloud Storage',
      kind: 'expense',
      color: '#38bdf8',
      icon: 'cloud',
    });
    const customIncome = repo.createCategory({
      name: 'Bug Bounty',
      kind: 'income',
      color: '#10b981',
      icon: 'award',
    });

    const bill = repo.createRecurringBill({
      name: 'Google One',
      amountPaise: 13000,
      cadence: 'monthly',
      nextDueDate: '2026-12-20',
      accountId: 'acc_upi_bank',
      categoryId: customExpense.id,
    });
    const txn = repo.createTransaction({
      type: 'expense',
      amountPaise: 13000,
      date: '2026-12-15',
      description: 'Google One Dec',
      accountId: 'acc_upi_bank',
      categoryId: customExpense.id,
    });
    const incTxn = repo.createTransaction({
      type: 'income',
      amountPaise: 50000,
      date: '2026-12-15',
      description: 'Bounty payout',
      accountId: 'acc_upi_bank',
      categoryId: customIncome.id,
    });

    repo.deleteCategory(customExpense.id);
    repo.deleteCategory(customIncome.id);

    const updatedBill = repo.listRecurringBills('2026-12-15').find((b) => b.id === bill.id);
    expect(updatedBill?.categoryId).toBe('cat_personal_misc');
    expect(repo.getTransactionWithJoinsById(txn.id).categoryId).toBe('cat_personal_misc');
    expect(repo.getTransactionWithJoinsById(incTxn.id).categoryId).toBe('cat_other_income');
  });

  it('validates integer paise amounts, dates, descriptions, and transfer constraints', async () => {
    const { repo } = await createTestRepo();

    // Non-integer / non-finite / non-positive amounts
    expect(() =>
      repo.createTransaction({
        type: 'expense',
        amountPaise: 12.5,
        date: '2026-12-15',
        description: 'Fractional paise',
        accountId: 'acc_upi_bank',
      }),
    ).toThrow(/finite integer/i);

    expect(() =>
      repo.createTransaction({
        type: 'expense',
        amountPaise: Number.NaN,
        date: '2026-12-15',
        description: 'NaN',
        accountId: 'acc_upi_bank',
      }),
    ).toThrow(/finite integer/i);

    expect(() =>
      repo.createTransaction({
        type: 'expense',
        amountPaise: 0,
        date: '2026-12-15',
        description: 'Zero expense',
        accountId: 'acc_upi_bank',
      }),
    ).toThrow(/positive/i);

    expect(() =>
      repo.createTransaction({
        type: 'adjustment',
        amountPaise: 0,
        date: '2026-12-15',
        description: 'Zero adj',
        accountId: 'acc_upi_bank',
      }),
    ).toThrow(/cannot be zero/i);

    // Invalid calendar dates & empty names
    expect(() =>
      repo.createTransaction({
        type: 'expense',
        amountPaise: 1000,
        date: '2026-02-30',
        description: 'Bad date',
        accountId: 'acc_upi_bank',
      }),
    ).toThrow(/valid calendar date/i);

    expect(() =>
      repo.createAccount({
        name: '   ',
        type: 'cash',
        openingBalancePaise: 0,
        color: '#10b981',
        icon: 'banknote',
      }),
    ).toThrow(/required/i);

    expect(() =>
      repo.createTransaction({
        type: 'transfer',
        amountPaise: 1000,
        date: '2026-12-15',
        description: 'Missing dest',
        accountId: 'acc_upi_bank',
        toAccountId: null,
      }),
    ).toThrow(/destination account/i);
  });

  it('computes overview trends and daysUntilDue accurately across year boundaries', async () => {
    const { repo } = await createTestRepo();
    repo.createTransactionsBatch([
      {
        type: 'expense',
        amountPaise: 15000,
        date: '2025-12-20',
        description: 'Dec expense',
        accountId: 'acc_upi_bank',
        categoryId: 'cat_food',
      },
      {
        type: 'expense',
        amountPaise: 25000,
        date: '2026-01-10',
        description: 'Jan expense',
        accountId: 'acc_upi_bank',
        categoryId: 'cat_food',
      },
    ]);

    repo.createRecurringBill({
      name: 'New Year Plan',
      amountPaise: 50000,
      cadence: 'yearly',
      nextDueDate: '2026-01-04',
      accountId: 'acc_upi_bank',
      categoryId: 'cat_bills',
    });

    const bills = repo.listRecurringBills('2025-12-30');
    expect(bills[0].daysUntilDue).toBe(5);

    const overview = repo.getOverview('2026-01-15');
    expect(overview.monthSpentPaise).toBe(25000);
    expect(overview.prevMonthSpentPaise).toBe(15000);
    expect(overview.monthlyTrend.map((m) => m.month)).toEqual([
      '2025-08',
      '2025-09',
      '2025-10',
      '2025-11',
      '2025-12',
      '2026-01',
    ]);
    expect(overview.dailyTrend[0].date).toBe('2025-12-17');
    expect(overview.dailyTrend[29].date).toBe('2026-01-15');
  });

  it('handles repeated sample data loads, onboarding, and rolls back invalid JSON imports', async () => {
    const { repo } = await createTestRepo();

    // Onboarding with starting balances
    const onboarded = repo.completeOnboarding({
      upiBalancePaise: 250000,
      cashBalancePaise: 50000,
      aiProvider: 'offline',
      loadSampleData: false,
    });
    expect(onboarded.onboardingCompleted).toBe(true);
    expect(onboarded.aiProvider).toBe('offline');
    expect(repo.getAccountCurrentBalance('acc_upi_bank')).toBe(250000);
    expect(repo.getAccountCurrentBalance('acc_cash')).toBe(50000);

    // Repeated loadSampleData is clean and idempotent
    repo.loadSampleData('2026-12-15');
    const firstCount = repo.listTransactions().length;
    repo.loadSampleData('2026-12-15');
    expect(repo.listTransactions().length).toBe(firstCount);

    // Invalid JSON import must throw and preserve live data untouched
    const badBackup = JSON.stringify({
      version: 1,
      accounts: [],
      categories: [],
      recurringBills: [],
      transactions: [{ id: 'bad', type: 'expense', amountPaise: -50, date: '2026-12-15', description: 'bad', accountId: 'acc_upi_bank' }],
    });
    expect(() => repo.importFromJsonString(badBackup)).toThrow();
    expect(repo.listTransactions().length).toBe(firstCount);

    // Even after importing a custom backup without default category IDs, loadSampleData must still succeed
    const customOnlyBackup = JSON.stringify({
      version: 1,
      exportedAt: '2026-12-15T00:00:00Z',
      accounts: [
        {
          id: 'acc_custom',
          name: 'Wallet',
          type: 'wallet',
          openingBalancePaise: 10000,
          color: '#10b981',
          icon: 'wallet',
          isDefault: true,
          isArchived: false,
          sortOrder: 1,
          createdAt: '2026-12-15T00:00:00Z',
        },
      ],
      categories: [
        {
          id: 'cat_only_custom',
          name: 'Misc',
          kind: 'expense',
          color: '#71717a',
          icon: 'package',
          isSystem: false,
          sortOrder: 1,
        },
      ],
      recurringBills: [],
      transactions: [],
    });
    repo.importFromJsonString(customOnlyBackup);
    expect(() => repo.loadSampleData('2026-12-15')).not.toThrow();
    expect(repo.listTransactions().length).toBe(firstCount);
  });

  it('supports Groww investment CRUD, validation, and live price persistence', async () => {
    const { repo } = await createTestRepo();

    // Auto-computes investedPaise & currentValuePaise from quantity * unit price when 0
    const created = repo.createHolding({
      name: 'Tata Motors',
      assetType: 'stock',
      symbol: 'TATAMOTORS.NS',
      isin: 'ine155a01022',
      quantity: 10,
      avgBuyPricePaise: 72050,
      currentPricePaise: 84500,
      investedPaise: 0,
      currentValuePaise: 0,
    });
    expect(created.isin).toBe('INE155A01022');
    expect(created.investedPaise).toBe(720500);
    expect(created.currentValuePaise).toBe(845000);

    // Lump-sum MF holding with quantity = 0
    const mf = repo.createHolding({
      name: 'Parag Parikh Flexi Cap Fund Direct Growth',
      assetType: 'mutual_fund',
      quantity: 0,
      avgBuyPricePaise: 0,
      currentPricePaise: 0,
      investedPaise: 2500000,
      currentValuePaise: 3142000,
    });
    expect(repo.listHoldings()).toHaveLength(2);
    expect(repo.getDbInfo().holdingCount).toBe(2);

    // Apply live price updates (preserving existing symbol if null)
    const syncedAt = '2026-12-15T10:00:00.000Z';
    repo.applyHoldingPriceUpdates([
      {
        id: created.id,
        symbol: null,
        currentPricePaise: 86000,
        currentValuePaise: 860000,
        dayChangePct: 1.78,
        priceUpdatedAt: syncedAt,
      },
      {
        id: mf.id,
        symbol: '122639',
        currentPricePaise: 8840,
        currentValuePaise: 3142000,
        dayChangePct: 0.42,
        priceUpdatedAt: syncedAt,
      },
    ]);

    const updatedTata = repo.getHoldingById(created.id);
    expect(updatedTata.symbol).toBe('TATAMOTORS.NS');
    expect(updatedTata.currentPricePaise).toBe(86000);
    expect(updatedTata.currentValuePaise).toBe(860000);
    expect(updatedTata.dayChangePct).toBe(1.78);
    expect(updatedTata.priceUpdatedAt).toBe(syncedAt);

    const updatedMf = repo.getHoldingById(mf.id);
    expect(updatedMf.symbol).toBe('122639');
    expect(updatedMf.currentPricePaise).toBe(8840);

    // Validation errors
    expect(() =>
      repo.createHolding({
        name: '  ',
        assetType: 'stock',
        quantity: 1,
        avgBuyPricePaise: 100,
        currentPricePaise: 100,
        investedPaise: 100,
        currentValuePaise: 100,
      }),
    ).toThrow(/required/i);
    expect(() =>
      repo.createHolding({
        name: 'Bad Qty',
        assetType: 'stock',
        quantity: -2,
        avgBuyPricePaise: 100,
        currentPricePaise: 100,
        investedPaise: 100,
        currentValuePaise: 100,
      }),
    ).toThrow(/non-negative/i);

    repo.deleteHolding(created.id);
    expect(repo.listHoldings()).toHaveLength(1);
  });

  it('imports holdings via merge (ISIN/symbol/name matching) and replace modes', async () => {
    const { repo } = await createTestRepo();

    const first = repo.createHolding({
      name: 'Tata Motors',
      assetType: 'stock',
      symbol: 'TATAMOTORS.NS',
      isin: 'INE155A01022',
      quantity: 10,
      avgBuyPricePaise: 70000,
      currentPricePaise: 80000,
      investedPaise: 700000,
      currentValuePaise: 800000,
    });
    const second = repo.createHolding({
      name: 'Parag Parikh Flexi Cap Fund Direct Growth',
      assetType: 'mutual_fund',
      symbol: '122639',
      quantity: 0,
      avgBuyPricePaise: 0,
      currentPricePaise: 0,
      investedPaise: 2500000,
      currentValuePaise: 3000000,
    });

    // Merge: match first by ISIN (preserving existing symbol when omitted), match second by normalized name, insert third
    const merged = repo.importHoldingsBatch({
      mode: 'merge',
      items: [
        {
          name: 'Tata Motors Ltd',
          assetType: 'stock',
          symbol: null,
          isin: 'ine155a01022',
          quantity: 15,
          avgBuyPricePaise: 72000,
          currentPricePaise: 85000,
          investedPaise: 1080000,
          currentValuePaise: 1275000,
        },
        {
          name: '  parag   parikh flexi cap fund direct growth ',
          assetType: 'mutual_fund',
          symbol: null,
          quantity: 0,
          avgBuyPricePaise: 0,
          currentPricePaise: 0,
          investedPaise: 3000000,
          currentValuePaise: 3600000,
        },
        {
          name: 'Nifty 50 ETF',
          assetType: 'etf',
          symbol: 'NIFTYBEES.NS',
          quantity: 20,
          avgBuyPricePaise: 25000,
          currentPricePaise: 26800,
          investedPaise: 500000,
          currentValuePaise: 536000,
        },
      ],
    });

    expect(merged).toHaveLength(3);
    const mergedTata = merged.find((h) => h.id === first.id);
    expect(mergedTata?.symbol).toBe('TATAMOTORS.NS');
    expect(mergedTata?.quantity).toBe(15);
    expect(mergedTata?.createdAt).toBe(first.createdAt);

    const mergedPp = merged.find((h) => h.id === second.id);
    expect(mergedPp?.symbol).toBe('122639');
    expect(mergedPp?.investedPaise).toBe(3000000);

    // Replace wipes existing and inserts only provided items
    const replaced = repo.importHoldingsBatch({
      mode: 'replace',
      items: [
        {
          name: 'HDFC Bank',
          assetType: 'stock',
          symbol: 'HDFCBANK.NS',
          quantity: 5,
          avgBuyPricePaise: 160000,
          currentPricePaise: 175000,
          investedPaise: 800000,
          currentValuePaise: 875000,
        },
      ],
    });
    expect(replaced).toHaveLength(1);
    expect(replaced[0].name).toBe('HDFC Bank');
  });

  it('computes Net Worth separately from Liquid Balance and supports v1/v2 JSON backups', async () => {
    const { repo } = await createTestRepo();
    repo.updateAccount({ id: 'acc_upi_bank', openingBalancePaise: 500000 }); // ₹5,000 liquid

    repo.createHolding({
      name: 'Tata Motors',
      assetType: 'stock',
      symbol: 'TATAMOTORS.NS',
      quantity: 10,
      avgBuyPricePaise: 70000,
      currentPricePaise: 85000,
      investedPaise: 700000,
      currentValuePaise: 850000,
    });

    const overview = repo.getOverview('2026-12-15');
    expect(overview.totalBalancePaise).toBe(500000); // Liquid stays strictly cash/UPI!
    expect(overview.investmentsCount).toBe(1);
    expect(overview.investmentsInvestedPaise).toBe(700000);
    expect(overview.investmentsValuePaise).toBe(850000);
    expect(overview.investmentsPnlPaise).toBe(150000);
    expect(overview.netWorthPaise).toBe(1350000);

    // Export v3 JSON with investments & debts
    const v3Json = repo.exportToJsonString();
    const parsedV3 = JSON.parse(v3Json) as { version: number; investments: unknown[] };
    expect(parsedV3.version).toBe(3);
    expect(parsedV3.investments).toHaveLength(1);

    // Clear and restore v3
    repo.clearAllData();
    expect(repo.listHoldings()).toHaveLength(0);
    const v3Summary = repo.importFromJsonString(v3Json);
    expect(v3Summary.investmentsCount).toBe(1);
    expect(repo.listHoldings()).toHaveLength(1);

    // Import legacy v1 JSON (no investments array) cleanly defaults investments to []
    const v1Json = JSON.stringify({
      version: 1,
      exportedAt: '2026-12-01T00:00:00Z',
      accounts: repo.listAccounts(true),
      categories: repo.listCategories(),
      transactions: [],
      recurringBills: [],
    });
    const v1Summary = repo.importFromJsonString(v1Json);
    expect(v1Summary.investmentsCount).toBe(0);
    expect(repo.listHoldings()).toHaveLength(0);

    // Sample data includes 4 Groww holdings
    repo.loadSampleData('2026-12-15');
    expect(repo.listHoldings()).toHaveLength(4);
    expect(repo.getDbInfo().holdingCount).toBe(4);
  });

  it('migrates deprecated Gemini Flash models on seedDefaults()', async () => {
    const { db, repo } = await createTestRepo();
    db.run(`UPDATE app_settings SET value = 'gemini-2.5-flash' WHERE key = 'geminiModel'`);
    expect(repo.getSettings().geminiModel).toBe('gemini-2.5-flash');

    repo.seedDefaults();
    expect(repo.getSettings().geminiModel).toBe('gemini-3.5-flash-lite');
  });

  it('tracks IOUs & Debts with partial payments, person netting, optional Ledger sync, and v3 backup roundtrip', async () => {
    const { repo } = await createTestRepo();
    repo.updateAccount({ id: 'acc_upi_bank', openingBalancePaise: 500000 }); // ₹5,000
    repo.updateAccount({ id: 'acc_cash', openingBalancePaise: 100000 }); // ₹1,000

    // Toggle setting off & back on
    expect(repo.updateSettings({ enableDebts: false }).enableDebts).toBe(false);
    expect(repo.updateSettings({ enableDebts: true }).enableDebts).toBe(true);

    // 1. Create owed_to_me WITH Ledger sync (deducts from UPI)
    const lent = repo.createDebt({
      personName: 'Aarav',
      direction: 'owed_to_me',
      amountPaise: 100000, // ₹1,000
      date: '2026-12-10',
      dueDate: '2026-12-20',
      description: 'Concert tickets',
      logToLedger: true,
      accountId: 'acc_upi_bank',
    });
    expect(lent.transaction).not.toBeNull();
    expect(lent.transaction?.type).toBe('expense');
    expect(lent.debt.status).toBe('open');
    expect(lent.debt.remainingPaise).toBe(100000);
    expect(repo.getAccountCurrentBalance('acc_upi_bank')).toBe(400000);

    // 2. Create i_owe WITHOUT Ledger sync (friend paid split)
    const owed = repo.createDebt({
      personName: '  aarav ',
      direction: 'i_owe',
      amountPaise: 25000, // ₹250
      date: '2026-12-11',
      description: 'Dinner split',
      logToLedger: false,
    });
    expect(owed.transaction).toBeNull();
    expect(repo.getAccountCurrentBalance('acc_upi_bank')).toBe(400000);

    // 3. Partial repayment on lent debt WITH Ledger sync (credits Cash)
    const partial = repo.recordDebtPayment({
      debtId: lent.debt.id,
      amountPaise: 40000, // ₹400
      date: '2026-12-12',
      notes: 'Cash part-payment',
      logToLedger: true,
      accountId: 'acc_cash',
    });
    expect(partial.transaction?.type).toBe('income');
    expect(partial.debt.status).toBe('open');
    expect(partial.debt.paidPaise).toBe(40000);
    expect(partial.debt.remainingPaise).toBe(60000);
    expect(partial.debt.payments).toHaveLength(1);
    expect(repo.getAccountCurrentBalance('acc_cash')).toBe(140000);

    // Cannot update amount below already paid
    expect(() =>
      repo.updateDebt({ id: lent.debt.id, amountPaise: 30000 }),
    ).toThrow(/already settled/i);

    // Overview stats reflect open remaining balances without polluting liquid balance
    const overview = repo.getOverview('2026-12-15');
    expect(overview.debtsOwedToMePaise).toBe(60000);
    expect(overview.debtsIOwePaise).toBe(25000);
    expect(overview.debtsNetPaise).toBe(35000);
    expect(overview.debtsOpenCount).toBe(2);
    expect(overview.debtsPeopleCount).toBe(1);
    expect(overview.totalBalancePaise).toBe(540000);

    // 4. Delete payment recalculates paidPaise & remainingPaise
    const afterDelPay = repo.deleteDebtPayment(partial.payment.id);
    expect(afterDelPay.paidPaise).toBe(0);
    expect(afterDelPay.remainingPaise).toBe(100000);
    expect(afterDelPay.status).toBe('open');

    // 5. Net settle person across both directions (100000 owed_to_me - 25000 i_owe = +75000 inflow)
    const settled = repo.settlePerson({
      personName: 'Aarav',
      date: '2026-12-15',
      notes: 'Settled on GPay',
      logToLedger: true,
      accountId: 'acc_upi_bank',
    });
    expect(settled.settledCount).toBe(2);
    expect(settled.netAmountPaise).toBe(75000);
    expect(settled.transaction?.type).toBe('income');
    expect(settled.transaction?.amountPaise).toBe(75000);
    expect(repo.getAccountCurrentBalance('acc_upi_bank')).toBe(475000);
    expect(repo.listDebts('2026-12-15').every((d) => d.status === 'settled')).toBe(true);

    // 6. Reopen a settled debt
    const reopened = repo.reopenDebt(owed.debt.id);
    expect(reopened.status).toBe('open');
    expect(reopened.paidPaise).toBe(0);
    expect(reopened.payments).toHaveLength(0);

    // 7. JSON v3 backup roundtrip preserves debts & debtPayments
    const backup = repo.exportToJsonString();
    repo.clearAllData();
    expect(repo.listDebts()).toHaveLength(0);
    const restored = repo.importFromJsonString(backup);
    expect(restored.debtsCount).toBe(2);
    expect(repo.listDebts()).toHaveLength(2);
    expect(repo.getDbInfo().debtCount).toBe(2);

    // Sample data populates sample debts too
    repo.loadSampleData('2026-12-15');
    expect(repo.listDebts('2026-12-15').length).toBeGreaterThanOrEqual(3);
  });
});
