import { todayIso } from '../../../src/shared/format';
import type {
  AiProviderType,
  AiRuntimeConfig,
  AppSettings,
  DbInfo,
  OnboardingInput,
  ThemeMode,
  TransactionFilter,
  UpdateSettingsInput,
} from '../../../src/shared/types';
import { decryptSecret, encryptSecret } from '../../security/secrets';
import { CashTrackDb } from '../database';
import {
  type AccountRow,
  type BackupPayload,
  type DebtPaymentRow,
  type DebtRow,
  type RecurringRow,
  type TransactionRow,
  VALID_ASSET_TYPES,
  VALID_DEBT_DIRECTIONS,
  VALID_DEBT_STATUSES,
  assertIntegerPaise,
  assertIsoDate,
  assertNonEmpty,
  assertNonNegativeIntegerPaise,
  assertNonNegativeQuantity,
  escapeCsvField,
  genId,
  mapAccount,
  mapBackupDebt,
  mapBackupDebtPayment,
  mapRecurring,
  mapTransaction,
  nowIso,
} from '../helpers';
import { buildSampleDataset } from '../sampleData';
import { DEFAULT_ACCOUNTS, DEFAULT_CATEGORIES, DEFAULT_SETTINGS } from '../schema';
import type { AccountsRepo } from './accountsRepo';
import type { DebtsRepo } from './debtsRepo';
import type { InvestmentsRepo } from './investmentsRepo';
import type { TransactionsRepo } from './transactionsRepo';

export class SettingsBackupRepo {
  constructor(
    private readonly db: CashTrackDb,
    private readonly accounts: AccountsRepo,
    private readonly transactions: TransactionsRepo,
    private readonly investments: InvestmentsRepo,
    private readonly debts: DebtsRepo,
  ) {}

  seedDefaults(): void {
    this.db.transaction(() => {
      const accountCount = this.db.get<{ count: number }>('SELECT COUNT(*) AS count FROM accounts');
      if (!accountCount || Number(accountCount.count) === 0) {
        const createdAt = nowIso();
        for (const acc of DEFAULT_ACCOUNTS) {
          this.db.run(
            `INSERT INTO accounts (id, name, type, opening_balance_paise, color, icon, is_default, is_archived, sort_order, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
            [
              acc.id,
              acc.name,
              acc.type,
              acc.openingBalancePaise,
              acc.color,
              acc.icon,
              acc.isDefault ? 1 : 0,
              acc.sortOrder,
              createdAt,
            ],
            { skipSave: true },
          );
        }
      }

      const categoryCount = this.db.get<{ count: number }>('SELECT COUNT(*) AS count FROM categories');
      if (!categoryCount || Number(categoryCount.count) === 0) {
        for (const cat of DEFAULT_CATEGORIES) {
          this.db.run(
            `INSERT INTO categories (id, name, kind, color, icon, is_system, sort_order)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [cat.id, cat.name, cat.kind, cat.color, cat.icon, cat.isSystem ? 1 : 0, cat.sortOrder],
            { skipSave: true },
          );
        }
      }

      for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
        this.db.run(
          `INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)`,
          [key, value],
          { skipSave: true },
        );
      }

      // Migrate deprecated Gemini Flash models in existing user databases automatically
      this.db.run(
        `UPDATE app_settings
         SET value = ?
         WHERE key = 'geminiModel'
           AND lower(trim(value)) IN ('gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-1.5-flash')`,
        [DEFAULT_SETTINGS.geminiModel],
        { skipSave: true },
      );
    });
  }

  private getRawSettingsMap(): Record<string, string> {
    const rows = this.db.all<{ key: string; value: string }>('SELECT key, value FROM app_settings');
    const result: Record<string, string> = { ...DEFAULT_SETTINGS };
    for (const row of rows) {
      result[row.key] = row.value;
    }
    return result;
  }

  getSettings(): AppSettings {
    const raw = this.getRawSettingsMap();
    const geminiKey = decryptSecret(raw.geminiApiKeyEnc);
    const openAiKey = decryptSecret(raw.openAiApiKeyEnc);

    return {
      currencyCode: raw.currencyCode,
      currencySymbol: raw.currencySymbol,
      locale: raw.locale,
      theme: (raw.theme === 'light' ? 'light' : 'dark') as ThemeMode,
      aiProvider: raw.aiProvider as AiProviderType,
      geminiModel: raw.geminiModel,
      hasGeminiKey: Boolean(geminiKey),
      openAiBaseUrl: raw.openAiBaseUrl,
      openAiModel: raw.openAiModel,
      hasOpenAiKey: Boolean(openAiKey),
      ollamaBaseUrl: raw.ollamaBaseUrl,
      ollamaModel: raw.ollamaModel,
      onboardingCompleted: raw.onboardingCompleted === 'true',
      enableDebts: raw.enableDebts !== 'false',
    };
  }

  getAiRuntimeConfig(): AiRuntimeConfig {
    const raw = this.getRawSettingsMap();
    return {
      provider: raw.aiProvider as AiProviderType,
      geminiApiKey: decryptSecret(raw.geminiApiKeyEnc),
      geminiModel: raw.geminiModel,
      openAiBaseUrl: raw.openAiBaseUrl,
      openAiApiKey: decryptSecret(raw.openAiApiKeyEnc),
      openAiModel: raw.openAiModel,
      ollamaBaseUrl: raw.ollamaBaseUrl,
      ollamaModel: raw.ollamaModel,
    };
  }

  private setSetting(key: string, value: string, skipSave: boolean): void {
    this.db.run(
      'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      [key, value],
      { skipSave },
    );
  }

  updateSettings(input: UpdateSettingsInput): AppSettings {
    this.db.transaction(() => {
      if (input.currencyCode !== undefined) this.setSetting('currencyCode', input.currencyCode, true);
      if (input.currencySymbol !== undefined) this.setSetting('currencySymbol', input.currencySymbol, true);
      if (input.locale !== undefined) this.setSetting('locale', input.locale, true);
      if (input.theme !== undefined) this.setSetting('theme', input.theme, true);
      if (input.aiProvider !== undefined) this.setSetting('aiProvider', input.aiProvider, true);
      if (input.geminiModel !== undefined) this.setSetting('geminiModel', input.geminiModel.trim(), true);
      if (input.geminiApiKey !== undefined) {
        const cleaned = input.geminiApiKey.trim();
        this.setSetting('geminiApiKeyEnc', cleaned ? encryptSecret(cleaned) : '', true);
      }
      if (input.openAiBaseUrl !== undefined) this.setSetting('openAiBaseUrl', input.openAiBaseUrl.trim(), true);
      if (input.openAiModel !== undefined) this.setSetting('openAiModel', input.openAiModel.trim(), true);
      if (input.openAiApiKey !== undefined) {
        const cleaned = input.openAiApiKey.trim();
        this.setSetting('openAiApiKeyEnc', cleaned ? encryptSecret(cleaned) : '', true);
      }
      if (input.ollamaBaseUrl !== undefined) this.setSetting('ollamaBaseUrl', input.ollamaBaseUrl.trim(), true);
      if (input.ollamaModel !== undefined) this.setSetting('ollamaModel', input.ollamaModel.trim(), true);
      if (input.onboardingCompleted !== undefined) {
        this.setSetting('onboardingCompleted', input.onboardingCompleted ? 'true' : 'false', true);
      }
      if (input.enableDebts !== undefined) {
        this.setSetting('enableDebts', input.enableDebts ? 'true' : 'false', true);
      }
    });
    return this.getSettings();
  }

  completeOnboarding(input: OnboardingInput): AppSettings {
    this.db.transaction(() => {
      if (input.loadSampleData) {
        this.loadSampleDataInternal();
      } else {
        const upiBalancePaise = assertIntegerPaise(input.upiBalancePaise, 'UPI opening balance');
        const cashBalancePaise = assertIntegerPaise(input.cashBalancePaise, 'Cash opening balance');
        const upiAccount = this.db.get<{ id: string }>(
          "SELECT id FROM accounts WHERE type = 'upi_bank' AND is_archived = 0 ORDER BY sort_order ASC LIMIT 1",
        );
        if (upiAccount) {
          this.db.run(
            'UPDATE accounts SET opening_balance_paise = ? WHERE id = ?',
            [upiBalancePaise, upiAccount.id],
            { skipSave: true },
          );
        }
        const cashAccount = this.db.get<{ id: string }>(
          "SELECT id FROM accounts WHERE type = 'cash' AND is_archived = 0 ORDER BY sort_order ASC LIMIT 1",
        );
        if (cashAccount) {
          this.db.run(
            'UPDATE accounts SET opening_balance_paise = ? WHERE id = ?',
            [cashBalancePaise, cashAccount.id],
            { skipSave: true },
          );
        }
      }

      if (input.aiProvider !== undefined) {
        this.setSetting('aiProvider', input.aiProvider, true);
      }
      if (input.geminiApiKey !== undefined && input.geminiApiKey.trim()) {
        this.setSetting('geminiApiKeyEnc', encryptSecret(input.geminiApiKey.trim()), true);
      }
      this.setSetting('onboardingCompleted', 'true', true);
    });
    return this.getSettings();
  }

  private loadSampleDataInternal(referenceDate: string = todayIso()): void {
    const sample = buildSampleDataset(referenceDate);

    this.db.run('DELETE FROM debt_payments', [], { skipSave: true });
    this.db.run('DELETE FROM debts', [], { skipSave: true });
    this.db.run('DELETE FROM transactions', [], { skipSave: true });
    this.db.run('DELETE FROM recurring_bills', [], { skipSave: true });
    this.db.run('DELETE FROM investments', [], { skipSave: true });

    for (const cat of DEFAULT_CATEGORIES) {
      this.db.run(
        `INSERT OR IGNORE INTO categories (id, name, kind, color, icon, is_system, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [cat.id, cat.name, cat.kind, cat.color, cat.icon, cat.isSystem ? 1 : 0, cat.sortOrder],
        { skipSave: true },
      );
    }

    this.db.run('DELETE FROM accounts', [], { skipSave: true });
    const createdAt = nowIso();
    for (const acc of DEFAULT_ACCOUNTS) {
      const opening =
        acc.id === 'acc_upi_bank'
          ? sample.upiOpeningBalancePaise
          : acc.id === 'acc_cash'
            ? sample.cashOpeningBalancePaise
            : acc.openingBalancePaise;
      this.db.run(
        `INSERT INTO accounts (id, name, type, opening_balance_paise, color, icon, is_default, is_archived, sort_order, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
        [acc.id, acc.name, acc.type, opening, acc.color, acc.icon, acc.isDefault ? 1 : 0, acc.sortOrder, createdAt],
        { skipSave: true },
      );
    }

    this.db.run(
      `INSERT INTO accounts (id, name, type, opening_balance_paise, color, icon, is_default, is_archived, sort_order, created_at)
       VALUES (?, ?, 'savings', ?, '#8b5cf6', 'piggy-bank', 0, 0, 3, ?)`,
      [sample.savingsAccount.id, sample.savingsAccount.name, sample.savingsAccount.openingBalancePaise, createdAt],
      { skipSave: true },
    );

    for (const bill of sample.recurringBills) {
      const id = genId('rec');
      this.db.run(
        `INSERT INTO recurring_bills (
           id, name, amount_paise, cadence, next_due_date, account_id, category_id, notes, is_active, last_paid_date, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?)`,
        [
          id,
          bill.name,
          bill.amountPaise,
          bill.cadence,
          bill.nextDueDate,
          bill.accountId,
          bill.categoryId,
          bill.notes ?? null,
          createdAt,
        ],
        { skipSave: true },
      );
    }

    for (const txn of sample.transactions) {
      this.transactions.insertTransactionRow(txn, true);
    }

    for (const holding of sample.holdings) {
      this.investments.insertHoldingRow(holding, true);
    }

    for (const debt of sample.debts) {
      this.debts.insertDebtRow(debt, true);
    }

    this.setSetting('onboardingCompleted', 'true', true);
  }

  loadSampleData(referenceDate: string = todayIso()): void {
    this.db.transaction(() => {
      this.loadSampleDataInternal(referenceDate);
    });
  }

  clearAllData(): void {
    this.db.transaction(() => {
      this.db.run('DELETE FROM debt_payments', [], { skipSave: true });
      this.db.run('DELETE FROM debts', [], { skipSave: true });
      this.db.run('DELETE FROM transactions', [], { skipSave: true });
      this.db.run('DELETE FROM recurring_bills', [], { skipSave: true });
      this.db.run('DELETE FROM investments', [], { skipSave: true });
      this.db.run('DELETE FROM categories', [], { skipSave: true });
      this.db.run('DELETE FROM accounts', [], { skipSave: true });
      this.db.run('DELETE FROM app_settings', [], { skipSave: true });
      this.seedDefaults();
    });
  }

  exportToJsonString(): string {
    const accounts = this.db
      .all<AccountRow>('SELECT * FROM accounts ORDER BY sort_order ASC, created_at ASC')
      .map(mapAccount);
    const categories = this.accounts.listCategories();
    const transactions = this.db
      .all<TransactionRow>('SELECT * FROM transactions ORDER BY date DESC, created_at DESC')
      .map(mapTransaction);
    const recurringBills = this.db
      .all<RecurringRow>('SELECT * FROM recurring_bills ORDER BY next_due_date ASC')
      .map(mapRecurring);
    const investments = this.investments.listHoldings();
    const debts = this.db
      .all<DebtRow>('SELECT * FROM debts ORDER BY date DESC, created_at DESC')
      .map(mapBackupDebt);
    const debtPayments = this.db
      .all<DebtPaymentRow>('SELECT * FROM debt_payments ORDER BY date DESC, created_at DESC')
      .map(mapBackupDebtPayment);

    const rawSettings = this.getRawSettingsMap();
    const safeSettings: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawSettings)) {
      if (k === 'geminiApiKeyEnc' || k === 'openAiApiKeyEnc') continue;
      safeSettings[k] = v;
    }

    const payload: BackupPayload = {
      version: 3,
      exportedAt: nowIso(),
      accounts,
      categories,
      transactions,
      recurringBills,
      investments,
      debts,
      debtPayments,
      settings: safeSettings,
    };
    return JSON.stringify(payload, null, 2);
  }

  importFromJsonString(jsonStr: string): {
    accountsCount: number;
    categoriesCount: number;
    transactionsCount: number;
    recurringCount: number;
    investmentsCount: number;
    debtsCount: number;
  } {
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonStr);
    } catch {
      throw new Error('Invalid JSON backup file');
    }

    if (!parsed || typeof parsed !== 'object') {
      throw new Error('Backup JSON must be an object');
    }

    const data = parsed as Partial<BackupPayload>;
    if (
      !Array.isArray(data.accounts) ||
      !Array.isArray(data.categories) ||
      !Array.isArray(data.transactions) ||
      !Array.isArray(data.recurringBills)
    ) {
      throw new Error('Backup JSON is missing required collections (accounts, categories, transactions, recurringBills)');
    }
    if (data.investments !== undefined && !Array.isArray(data.investments)) {
      throw new Error('Backup JSON investments field must be an array');
    }
    if (data.debts !== undefined && !Array.isArray(data.debts)) {
      throw new Error('Backup JSON debts field must be an array');
    }
    if (data.debtPayments !== undefined && !Array.isArray(data.debtPayments)) {
      throw new Error('Backup JSON debtPayments field must be an array');
    }

    const accounts = data.accounts;
    const categories = data.categories;
    const transactions = data.transactions;
    const recurringBills = data.recurringBills;
    const investments = data.investments ?? [];
    const debts = data.debts ?? [];
    const debtPayments = data.debtPayments ?? [];

    const validAccountTypes = new Set(['upi_bank', 'cash', 'savings', 'card', 'wallet', 'other']);
    const validCategoryKinds = new Set(['expense', 'income']);
    const validTxnTypes = new Set(['expense', 'income', 'transfer', 'adjustment']);
    const validCadences = new Set(['weekly', 'monthly', 'yearly']);

    for (const acc of accounts) {
      if (!acc || typeof acc !== 'object') throw new Error('Invalid account entry in backup');
      assertNonEmpty(acc.id, 'Account id');
      assertNonEmpty(acc.name, 'Account name');
      if (!validAccountTypes.has(acc.type)) throw new Error(`Invalid account type: ${String(acc.type)}`);
      assertIntegerPaise(acc.openingBalancePaise, 'Account opening balance');
    }

    for (const cat of categories) {
      if (!cat || typeof cat !== 'object') throw new Error('Invalid category entry in backup');
      assertNonEmpty(cat.id, 'Category id');
      assertNonEmpty(cat.name, 'Category name');
      if (!validCategoryKinds.has(cat.kind)) throw new Error(`Invalid category kind: ${String(cat.kind)}`);
    }

    for (const bill of recurringBills) {
      if (!bill || typeof bill !== 'object') throw new Error('Invalid recurring bill entry in backup');
      assertNonEmpty(bill.id, 'Recurring bill id');
      assertNonEmpty(bill.name, 'Recurring bill name');
      if (!validCadences.has(bill.cadence)) throw new Error(`Invalid recurring cadence: ${String(bill.cadence)}`);
      const billAmt = assertIntegerPaise(bill.amountPaise, 'Recurring bill amount');
      if (billAmt <= 0) throw new Error('Recurring bill amount must be positive');
      assertIsoDate(bill.nextDueDate, 'Recurring bill due date');
      assertNonEmpty(bill.accountId, 'Recurring bill accountId');
      assertNonEmpty(bill.categoryId, 'Recurring bill categoryId');
    }

    for (const txn of transactions) {
      if (!txn || typeof txn !== 'object') throw new Error('Invalid transaction entry in backup');
      assertNonEmpty(txn.id, 'Transaction id');
      if (!validTxnTypes.has(txn.type)) throw new Error(`Invalid transaction type: ${String(txn.type)}`);
      const txnAmt = assertIntegerPaise(txn.amountPaise, 'Transaction amount');
      if (txn.type === 'adjustment' ? txnAmt === 0 : txnAmt <= 0) {
        throw new Error(`Invalid transaction amount for ${txn.id}`);
      }
      assertIsoDate(txn.date, 'Transaction date');
      assertNonEmpty(txn.description, 'Transaction description');
      assertNonEmpty(txn.accountId, 'Transaction accountId');
      if (txn.type === 'transfer' && (!txn.toAccountId || txn.toAccountId === txn.accountId)) {
        throw new Error(`Invalid transfer target on transaction ${txn.id}`);
      }
    }

    for (const inv of investments) {
      if (!inv || typeof inv !== 'object') throw new Error('Invalid investment entry in backup');
      assertNonEmpty(inv.id, 'Investment id');
      assertNonEmpty(inv.name, 'Investment name');
      if (!VALID_ASSET_TYPES.has(inv.assetType)) {
        throw new Error(`Invalid investment asset type: ${String(inv.assetType)}`);
      }
      assertNonNegativeQuantity(inv.quantity);
      assertNonNegativeIntegerPaise(inv.avgBuyPricePaise, 'Investment avgBuyPricePaise');
      assertNonNegativeIntegerPaise(inv.currentPricePaise, 'Investment currentPricePaise');
      assertNonNegativeIntegerPaise(inv.investedPaise, 'Investment investedPaise');
      assertNonNegativeIntegerPaise(inv.currentValuePaise, 'Investment currentValuePaise');
    }

    for (const dbt of debts) {
      if (!dbt || typeof dbt !== 'object') throw new Error('Invalid debt entry in backup');
      assertNonEmpty(dbt.id, 'Debt id');
      assertNonEmpty(dbt.personName, 'Debt personName');
      if (!VALID_DEBT_DIRECTIONS.has(dbt.direction)) {
        throw new Error(`Invalid debt direction: ${String(dbt.direction)}`);
      }
      if (!VALID_DEBT_STATUSES.has(dbt.status)) {
        throw new Error(`Invalid debt status: ${String(dbt.status)}`);
      }
      const amt = assertIntegerPaise(dbt.amountPaise, 'Debt amountPaise');
      if (amt <= 0) throw new Error(`Invalid debt amount for ${dbt.id}`);
      assertNonNegativeIntegerPaise(dbt.paidPaise ?? 0, 'Debt paidPaise');
      assertIsoDate(dbt.date, 'Debt date');
      if (dbt.dueDate) assertIsoDate(dbt.dueDate, 'Debt dueDate');
      assertNonEmpty(dbt.description, 'Debt description');
    }

    for (const pay of debtPayments) {
      if (!pay || typeof pay !== 'object') throw new Error('Invalid debt payment entry in backup');
      assertNonEmpty(pay.id, 'Debt payment id');
      assertNonEmpty(pay.debtId, 'Debt payment debtId');
      const amt = assertIntegerPaise(pay.amountPaise, 'Debt payment amountPaise');
      if (amt <= 0) throw new Error(`Invalid debt payment amount for ${pay.id}`);
      assertIsoDate(pay.date, 'Debt payment date');
    }

    this.db.transaction(() => {
      this.db.run('DELETE FROM debt_payments', [], { skipSave: true });
      this.db.run('DELETE FROM debts', [], { skipSave: true });
      this.db.run('DELETE FROM transactions', [], { skipSave: true });
      this.db.run('DELETE FROM recurring_bills', [], { skipSave: true });
      this.db.run('DELETE FROM investments', [], { skipSave: true });
      this.db.run('DELETE FROM categories', [], { skipSave: true });
      this.db.run('DELETE FROM accounts', [], { skipSave: true });

      for (const acc of accounts) {
        this.db.run(
          `INSERT INTO accounts (id, name, type, opening_balance_paise, color, icon, is_default, is_archived, sort_order, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            acc.id,
            acc.name,
            acc.type,
            Math.round(acc.openingBalancePaise),
            acc.color,
            acc.icon,
            acc.isDefault ? 1 : 0,
            acc.isArchived ? 1 : 0,
            acc.sortOrder ?? 0,
            acc.createdAt || nowIso(),
          ],
          { skipSave: true },
        );
      }

      for (const cat of categories) {
        this.db.run(
          `INSERT INTO categories (id, name, kind, color, icon, is_system, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [cat.id, cat.name, cat.kind, cat.color, cat.icon, cat.isSystem ? 1 : 0, cat.sortOrder ?? 0],
          { skipSave: true },
        );
      }

      for (const bill of recurringBills) {
        this.db.run(
          `INSERT INTO recurring_bills (
             id, name, amount_paise, cadence, next_due_date, account_id, category_id, notes, is_active, last_paid_date, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            bill.id,
            bill.name,
            Math.round(bill.amountPaise),
            bill.cadence,
            bill.nextDueDate,
            bill.accountId,
            bill.categoryId,
            bill.notes ?? null,
            bill.isActive ? 1 : 0,
            bill.lastPaidDate ?? null,
            bill.createdAt || nowIso(),
          ],
          { skipSave: true },
        );
      }

      for (const txn of transactions) {
        this.db.run(
          `INSERT INTO transactions (
             id, type, amount_paise, date, description, merchant, account_id, to_account_id,
             category_id, recurring_id, notes, raw_input, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            txn.id,
            txn.type,
            Math.round(txn.amountPaise),
            txn.date,
            txn.description,
            txn.merchant ?? null,
            txn.accountId,
            txn.toAccountId ?? null,
            txn.categoryId ?? null,
            txn.recurringId ?? null,
            txn.notes ?? null,
            txn.rawInput ?? null,
            txn.createdAt || nowIso(),
            txn.updatedAt || nowIso(),
          ],
          { skipSave: true },
        );
      }

      for (const inv of investments) {
        this.db.run(
          `INSERT INTO investments (
             id, name, asset_type, symbol, isin, quantity, avg_buy_price_paise, current_price_paise,
             invested_paise, current_value_paise, day_change_pct, price_updated_at, source, notes, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            inv.id,
            inv.name.trim(),
            inv.assetType,
            inv.symbol ?? null,
            inv.isin ?? null,
            inv.quantity,
            Math.round(inv.avgBuyPricePaise),
            Math.round(inv.currentPricePaise),
            Math.round(inv.investedPaise),
            Math.round(inv.currentValuePaise),
            inv.dayChangePct ?? null,
            inv.priceUpdatedAt ?? null,
            inv.source || 'groww',
            inv.notes ?? null,
            inv.createdAt || nowIso(),
            inv.updatedAt || nowIso(),
          ],
          { skipSave: true },
        );
      }

      for (const dbt of debts) {
        this.db.run(
          `INSERT INTO debts (
             id, person_name, direction, amount_paise, paid_paise, date, due_date,
             description, notes, status, account_id, transaction_id, settled_at, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            dbt.id,
            dbt.personName.trim(),
            dbt.direction,
            Math.round(dbt.amountPaise),
            Math.round(dbt.paidPaise ?? 0),
            dbt.date,
            dbt.dueDate ?? null,
            dbt.description.trim(),
            dbt.notes ?? null,
            dbt.status,
            dbt.accountId ?? null,
            dbt.transactionId ?? null,
            dbt.settledAt ?? null,
            dbt.createdAt || nowIso(),
            dbt.updatedAt || nowIso(),
          ],
          { skipSave: true },
        );
      }

      for (const pay of debtPayments) {
        this.db.run(
          `INSERT INTO debt_payments (
             id, debt_id, amount_paise, date, account_id, transaction_id, notes, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            pay.id,
            pay.debtId,
            Math.round(pay.amountPaise),
            pay.date,
            pay.accountId ?? null,
            pay.transactionId ?? null,
            pay.notes ?? null,
            pay.createdAt || nowIso(),
          ],
          { skipSave: true },
        );
      }

      if (data.settings && typeof data.settings === 'object') {
        for (const [k, v] of Object.entries(data.settings)) {
          if (k === 'geminiApiKeyEnc' || k === 'openAiApiKeyEnc') continue;
          if (typeof v === 'string') {
            this.setSetting(k, v, true);
          }
        }
      }
    });

    return {
      accountsCount: accounts.length,
      categoriesCount: categories.length,
      transactionsCount: transactions.length,
      recurringCount: recurringBills.length,
      investmentsCount: investments.length,
      debtsCount: debts.length,
    };
  }

  exportToCsvString(filter?: TransactionFilter): string {
    const rows = this.transactions.listTransactions(filter);
    const header = [
      'Date',
      'Type',
      'Description',
      'Merchant',
      'Category',
      'Account',
      'To Account',
      'Amount (Rupees)',
      'Amount (Paise)',
      'Notes',
    ];
    const lines = [header.join(',')];
    for (const tx of rows) {
      lines.push(
        [
          escapeCsvField(tx.date),
          escapeCsvField(tx.type),
          escapeCsvField(tx.description),
          escapeCsvField(tx.merchant),
          escapeCsvField(tx.categoryName),
          escapeCsvField(tx.accountName),
          escapeCsvField(tx.toAccountName),
          escapeCsvField((tx.amountPaise / 100).toFixed(2)),
          escapeCsvField(tx.amountPaise),
          escapeCsvField(tx.notes),
        ].join(','),
      );
    }
    return lines.join('\r\n');
  }

  getDbInfo(): DbInfo {
    const txCount = this.db.get<{ count: number }>('SELECT COUNT(*) AS count FROM transactions');
    const accCount = this.db.get<{ count: number }>('SELECT COUNT(*) AS count FROM accounts');
    const invCount = this.db.get<{ count: number }>('SELECT COUNT(*) AS count FROM investments');
    const debtCount = this.db.get<{ count: number }>('SELECT COUNT(*) AS count FROM debts');
    return {
      dbPath: this.db.getDbPath() ?? ':memory:',
      sizeBytes: this.db.getFileSizeBytes(),
      transactionCount: Number(txCount?.count ?? 0),
      accountCount: Number(accCount?.count ?? 0),
      holdingCount: Number(invCount?.count ?? 0),
      debtCount: Number(debtCount?.count ?? 0),
    };
  }
}
