import crypto from 'node:crypto';
import type { SqlValue } from 'sql.js';
import { addDaysIso, advanceCadenceDate, formatMonthLabel, todayIso } from '../../src/shared/format';
import type {
  Account,
  AccountType,
  AccountWithBalance,
  AiProviderType,
  AiRuntimeConfig,
  AppSettings,
  Category,
  CategoryKind,
  CreateAccountInput,
  CreateCategoryInput,
  CreateDebtInput,
  CreateHoldingInput,
  CreateRecurringInput,
  CreateTransactionInput,
  DbInfo,
  DebtDirection,
  DebtPayment,
  DebtRecord,
  DebtStatus,
  ImportHoldingsInput,
  InvestmentAssetType,
  InvestmentHolding,
  OnboardingInput,
  OverviewStats,
  PayRecurringInput,
  RecordDebtPaymentInput,
  RecurringBill,
  RecurringBillWithJoins,
  RecurringCadence,
  ReconcileAccountInput,
  SettlePersonInput,
  SettlePersonResult,
  ThemeMode,
  Transaction,
  TransactionFilter,
  TransactionType,
  TransactionWithJoins,
  UpdateAccountInput,
  UpdateCategoryInput,
  UpdateDebtInput,
  UpdateHoldingInput,
  UpdateRecurringInput,
  UpdateSettingsInput,
  UpdateTransactionInput,
} from '../../src/shared/types';
import { CashTrackDb } from './database';
import { DEFAULT_ACCOUNTS, DEFAULT_CATEGORIES, DEFAULT_SETTINGS } from './schema';
import { buildSampleDataset } from './sampleData';
import { decryptSecret, encryptSecret } from '../security/secrets';

interface AccountRow {
  id: string;
  name: string;
  type: AccountType;
  opening_balance_paise: number;
  color: string;
  icon: string;
  is_default: number;
  is_archived: number;
  sort_order: number;
  created_at: string;
}

interface CategoryRow {
  id: string;
  name: string;
  kind: CategoryKind;
  color: string;
  icon: string;
  is_system: number;
  sort_order: number;
}

interface TransactionRow {
  id: string;
  type: TransactionType;
  amount_paise: number;
  date: string;
  description: string;
  merchant: string | null;
  account_id: string;
  to_account_id: string | null;
  category_id: string | null;
  recurring_id: string | null;
  notes: string | null;
  raw_input: string | null;
  created_at: string;
  updated_at: string;
}

interface TransactionJoinRow extends TransactionRow {
  account_name: string;
  to_account_name: string | null;
  category_name: string | null;
  category_color: string | null;
  category_icon: string | null;
}

interface RecurringRow {
  id: string;
  name: string;
  amount_paise: number;
  cadence: RecurringCadence;
  next_due_date: string;
  account_id: string;
  category_id: string;
  notes: string | null;
  is_active: number;
  last_paid_date: string | null;
  created_at: string;
}

interface RecurringJoinRow extends RecurringRow {
  account_name: string;
  category_name: string;
  category_color: string;
}

interface InvestmentRow {
  id: string;
  name: string;
  asset_type: InvestmentAssetType;
  symbol: string | null;
  isin: string | null;
  quantity: number;
  avg_buy_price_paise: number;
  current_price_paise: number;
  invested_paise: number;
  current_value_paise: number;
  day_change_pct: number | null;
  price_updated_at: string | null;
  source: string;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

interface DebtRow {
  id: string;
  person_name: string;
  direction: DebtDirection;
  amount_paise: number;
  paid_paise: number;
  date: string;
  due_date: string | null;
  description: string;
  notes: string | null;
  status: DebtStatus;
  account_id: string | null;
  transaction_id: string | null;
  settled_at: string | null;
  created_at: string;
  updated_at: string;
}

interface DebtJoinRow extends DebtRow {
  account_name: string | null;
}

interface DebtPaymentRow {
  id: string;
  debt_id: string;
  amount_paise: number;
  date: string;
  account_id: string | null;
  transaction_id: string | null;
  notes: string | null;
  created_at: string;
}

interface DebtPaymentJoinRow extends DebtPaymentRow {
  account_name: string | null;
}

interface BackupDebt {
  id: string;
  personName: string;
  direction: DebtDirection;
  amountPaise: number;
  paidPaise: number;
  date: string;
  dueDate: string | null;
  description: string;
  notes: string | null;
  status: DebtStatus;
  accountId: string | null;
  transactionId: string | null;
  settledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface BackupDebtPayment {
  id: string;
  debtId: string;
  amountPaise: number;
  date: string;
  accountId: string | null;
  transactionId: string | null;
  notes: string | null;
  createdAt: string;
}

interface BackupPayload {
  version: number;
  exportedAt: string;
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  recurringBills: RecurringBill[];
  investments?: InvestmentHolding[];
  debts?: BackupDebt[];
  debtPayments?: BackupDebtPayment[];
  settings?: Partial<Record<string, string>>;
}

function nowIso(): string {
  return new Date().toISOString();
}

function genId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
}

function mapAccount(row: AccountRow): Account {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    openingBalancePaise: Number(row.opening_balance_paise),
    color: row.color,
    icon: row.icon,
    isDefault: Boolean(row.is_default),
    isArchived: Boolean(row.is_archived),
    sortOrder: Number(row.sort_order),
    createdAt: row.created_at,
  };
}

function mapCategory(row: CategoryRow): Category {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    color: row.color,
    icon: row.icon,
    isSystem: Boolean(row.is_system),
    sortOrder: Number(row.sort_order),
  };
}

function mapTransaction(row: TransactionRow): Transaction {
  return {
    id: row.id,
    type: row.type,
    amountPaise: Number(row.amount_paise),
    date: row.date,
    description: row.description,
    merchant: row.merchant ?? null,
    accountId: row.account_id,
    toAccountId: row.to_account_id ?? null,
    categoryId: row.category_id ?? null,
    recurringId: row.recurring_id ?? null,
    notes: row.notes ?? null,
    rawInput: row.raw_input ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapTransactionWithJoins(row: TransactionJoinRow): TransactionWithJoins {
  return {
    ...mapTransaction(row),
    accountName: row.account_name,
    toAccountName: row.to_account_name ?? null,
    categoryName: row.category_name ?? null,
    categoryColor: row.category_color ?? null,
    categoryIcon: row.category_icon ?? null,
  };
}

function mapRecurring(row: RecurringRow): RecurringBill {
  return {
    id: row.id,
    name: row.name,
    amountPaise: Number(row.amount_paise),
    cadence: row.cadence,
    nextDueDate: row.next_due_date,
    accountId: row.account_id,
    categoryId: row.category_id,
    notes: row.notes ?? null,
    isActive: Boolean(row.is_active),
    lastPaidDate: row.last_paid_date ?? null,
    createdAt: row.created_at,
  };
}

function mapInvestment(row: InvestmentRow): InvestmentHolding {
  return {
    id: row.id,
    name: row.name,
    assetType: row.asset_type,
    symbol: row.symbol ?? null,
    isin: row.isin ?? null,
    quantity: Number(row.quantity),
    avgBuyPricePaise: Number(row.avg_buy_price_paise),
    currentPricePaise: Number(row.current_price_paise),
    investedPaise: Number(row.invested_paise),
    currentValuePaise: Number(row.current_value_paise),
    dayChangePct: row.day_change_pct !== null && row.day_change_pct !== undefined ? Number(row.day_change_pct) : null,
    priceUpdatedAt: row.price_updated_at ?? null,
    source: row.source || 'groww',
    notes: row.notes ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function normalizeHoldingName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

function normalizeHoldingCode(code: string | null | undefined): string | null {
  const cleaned = code?.trim().toUpperCase();
  return cleaned ? cleaned : null;
}

function assertNonNegativeIntegerPaise(value: unknown, label: string): number {
  const n = assertIntegerPaise(value, label);
  if (n < 0) {
    throw new Error(`${label} cannot be negative`);
  }
  return n;
}

function assertNonNegativeQuantity(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new Error('Quantity must be a finite non-negative number');
  }
  return value;
}

const VALID_ASSET_TYPES = new Set<InvestmentAssetType>(['stock', 'mutual_fund', 'etf']);
const VALID_DEBT_DIRECTIONS = new Set<DebtDirection>(['owed_to_me', 'i_owe']);
const VALID_DEBT_STATUSES = new Set<DebtStatus>(['open', 'settled']);

function normalizePersonName(value: unknown): string {
  const cleaned = assertNonEmpty(value, 'Person name').replace(/\s+/g, ' ');
  return cleaned;
}

function mapDebtPayment(row: DebtPaymentJoinRow): DebtPayment {
  return {
    id: row.id,
    debtId: row.debt_id,
    amountPaise: Number(row.amount_paise),
    date: row.date,
    accountId: row.account_id ?? null,
    accountName: row.account_name ?? null,
    transactionId: row.transaction_id ?? null,
    notes: row.notes ?? null,
    createdAt: row.created_at,
  };
}

function mapDebtRecord(
  row: DebtJoinRow,
  payments: DebtPayment[],
  referenceDate: string
): DebtRecord {
  const amountPaise = Number(row.amount_paise);
  const paidPaise = Number(row.paid_paise);
  const remainingPaise = Math.max(0, amountPaise - paidPaise);
  return {
    id: row.id,
    personName: row.person_name,
    direction: row.direction,
    amountPaise,
    paidPaise,
    remainingPaise,
    date: row.date,
    dueDate: row.due_date ?? null,
    daysUntilDue: row.due_date ? diffDaysIso(referenceDate, row.due_date) : null,
    description: row.description,
    notes: row.notes ?? null,
    status: row.status,
    accountId: row.account_id ?? null,
    accountName: row.account_name ?? null,
    transactionId: row.transaction_id ?? null,
    settledAt: row.settled_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    payments,
  };
}

function mapBackupDebt(row: DebtRow): BackupDebt {
  return {
    id: row.id,
    personName: row.person_name,
    direction: row.direction,
    amountPaise: Number(row.amount_paise),
    paidPaise: Number(row.paid_paise),
    date: row.date,
    dueDate: row.due_date ?? null,
    description: row.description,
    notes: row.notes ?? null,
    status: row.status,
    accountId: row.account_id ?? null,
    transactionId: row.transaction_id ?? null,
    settledAt: row.settled_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapBackupDebtPayment(row: DebtPaymentRow): BackupDebtPayment {
  return {
    id: row.id,
    debtId: row.debt_id,
    amountPaise: Number(row.amount_paise),
    date: row.date,
    accountId: row.account_id ?? null,
    transactionId: row.transaction_id ?? null,
    notes: row.notes ?? null,
    createdAt: row.created_at,
  };
}

function validateAndNormalizeHoldingInput(input: CreateHoldingInput): {
  name: string;
  assetType: InvestmentAssetType;
  symbol: string | null;
  isin: string | null;
  quantity: number;
  avgBuyPricePaise: number;
  currentPricePaise: number;
  investedPaise: number;
  currentValuePaise: number;
  dayChangePct: number | null;
  notes: string | null;
} {
  const name = assertNonEmpty(input.name, 'Holding name');
  if (!VALID_ASSET_TYPES.has(input.assetType)) {
    throw new Error(`Invalid asset type: ${String(input.assetType)}`);
  }
  const symbol = input.symbol?.trim() ? input.symbol.trim() : null;
  const isin = input.isin?.trim() ? input.isin.trim().toUpperCase() : null;
  const quantity = assertNonNegativeQuantity(input.quantity);
  let avgBuyPricePaise = assertNonNegativeIntegerPaise(input.avgBuyPricePaise, 'Average buy price');
  let currentPricePaise = assertNonNegativeIntegerPaise(input.currentPricePaise, 'Current price');
  let investedPaise = assertNonNegativeIntegerPaise(input.investedPaise, 'Invested amount');
  let currentValuePaise = assertNonNegativeIntegerPaise(input.currentValuePaise, 'Current value');

  if (quantity > 0) {
    if (avgBuyPricePaise > 0 && investedPaise === 0) {
      investedPaise = Math.round(quantity * avgBuyPricePaise);
    } else if (investedPaise > 0 && avgBuyPricePaise === 0) {
      avgBuyPricePaise = Math.round(investedPaise / quantity);
    }
    if (currentPricePaise > 0 && currentValuePaise === 0) {
      currentValuePaise = Math.round(quantity * currentPricePaise);
    } else if (currentValuePaise > 0 && currentPricePaise === 0) {
      currentPricePaise = Math.round(currentValuePaise / quantity);
    }
  }

  const dayChangePct =
    input.dayChangePct !== undefined && input.dayChangePct !== null && Number.isFinite(input.dayChangePct)
      ? input.dayChangePct
      : null;

  return {
    name,
    assetType: input.assetType,
    symbol,
    isin,
    quantity,
    avgBuyPricePaise,
    currentPricePaise,
    investedPaise,
    currentValuePaise,
    dayChangePct,
    notes: input.notes?.trim() ? input.notes.trim() : null,
  };
}

function diffDaysIso(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  const fromUtc = Date.UTC(fy, fm - 1, fd);
  const toUtc = Date.UTC(ty, tm - 1, td);
  return Math.round((toUtc - fromUtc) / 86_400_000);
}

function shiftMonth(yyyyMm: string, deltaMonths: number): string {
  const [y, m] = yyyyMm.split('-').map(Number);
  const totalMonths = y * 12 + (m - 1) + deltaMonths;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1;
  return `${targetYear}-${String(targetMonth).padStart(2, '0')}`;
}

function escapeCsvField(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function assertIntegerPaise(value: unknown, label = 'Amount'): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value)) {
    throw new Error(`${label} must be a finite integer in paise`);
  }
  return value;
}

function assertIsoDate(value: unknown, label = 'Date'): string {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value.trim())) {
    throw new Error(`${label} must be in YYYY-MM-DD format`);
  }
  const trimmed = value.trim();
  const [y, m, d] = trimmed.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    throw new Error(`${label} is not a valid calendar date`);
  }
  return trimmed;
}

function assertNonEmpty(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${label} is required`);
  }
  return value.trim();
}

export class CashTrackRepository {
  constructor(private readonly db: CashTrackDb) {}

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

  // ---- Accounts ----

  listAccounts(includeArchived = false, referenceDate: string = todayIso()): AccountWithBalance[] {
    const currentMonth = referenceDate.slice(0, 7);
    const whereClause = includeArchived ? '' : 'WHERE a.is_archived = 0';
    const rows = this.db.all<AccountRow>(
      `SELECT * FROM accounts a ${whereClause} ORDER BY a.is_archived ASC, a.sort_order ASC, a.created_at ASC`,
    );

    const balanceRows = this.db.all<{
      account_id: string;
      delta_paise: number;
      month_inflow: number;
      month_outflow: number;
    }>(
      `SELECT
         acc.id AS account_id,
         COALESCE(SUM(
           CASE
             WHEN t.type = 'income' AND t.account_id = acc.id THEN t.amount_paise
             WHEN t.type = 'expense' AND t.account_id = acc.id THEN -t.amount_paise
             WHEN t.type = 'transfer' AND t.account_id = acc.id THEN -t.amount_paise
             WHEN t.type = 'transfer' AND t.to_account_id = acc.id THEN t.amount_paise
             WHEN t.type = 'adjustment' AND t.account_id = acc.id THEN t.amount_paise
             ELSE 0
           END
         ), 0) AS delta_paise,
         COALESCE(SUM(
           CASE
             WHEN substr(t.date, 1, 7) = ? THEN
               CASE
                 WHEN t.type = 'income' AND t.account_id = acc.id THEN t.amount_paise
                 WHEN t.type = 'transfer' AND t.to_account_id = acc.id THEN t.amount_paise
                 WHEN t.type = 'adjustment' AND t.account_id = acc.id AND t.amount_paise > 0 THEN t.amount_paise
                 ELSE 0
               END
             ELSE 0
           END
         ), 0) AS month_inflow,
         COALESCE(SUM(
           CASE
             WHEN substr(t.date, 1, 7) = ? THEN
               CASE
                 WHEN t.type = 'expense' AND t.account_id = acc.id THEN t.amount_paise
                 WHEN t.type = 'transfer' AND t.account_id = acc.id THEN t.amount_paise
                 WHEN t.type = 'adjustment' AND t.account_id = acc.id AND t.amount_paise < 0 THEN -t.amount_paise
                 ELSE 0
               END
             ELSE 0
           END
         ), 0) AS month_outflow
       FROM accounts acc
       LEFT JOIN transactions t ON t.account_id = acc.id OR t.to_account_id = acc.id
       GROUP BY acc.id`,
      [currentMonth, currentMonth],
    );

    const metricsById = new Map(
      balanceRows.map((r) => [
        r.account_id,
        {
          deltaPaise: Number(r.delta_paise),
          monthInflowPaise: Number(r.month_inflow),
          monthOutflowPaise: Number(r.month_outflow),
        },
      ]),
    );

    return rows.map((row) => {
      const base = mapAccount(row);
      const m = metricsById.get(base.id) ?? { deltaPaise: 0, monthInflowPaise: 0, monthOutflowPaise: 0 };
      return {
        ...base,
        currentBalancePaise: base.openingBalancePaise + m.deltaPaise,
        monthInflowPaise: m.monthInflowPaise,
        monthOutflowPaise: m.monthOutflowPaise,
      };
    });
  }

  getAccountById(id: string): Account | null {
    const row = this.db.get<AccountRow>('SELECT * FROM accounts WHERE id = ?', [id]);
    return row ? mapAccount(row) : null;
  }

  getAccountWithBalanceById(id: string, referenceDate: string = todayIso()): AccountWithBalance {
    const found = this.listAccounts(true, referenceDate).find((a) => a.id === id);
    if (!found) {
      throw new Error(`Account not found: ${id}`);
    }
    return found;
  }

  getAccountCurrentBalance(accountId: string): number {
    const row = this.db.get<{ balance_paise: number }>(
      `SELECT
         a.opening_balance_paise + COALESCE(SUM(
           CASE
             WHEN t.type = 'income' AND t.account_id = a.id THEN t.amount_paise
             WHEN t.type = 'expense' AND t.account_id = a.id THEN -t.amount_paise
             WHEN t.type = 'transfer' AND t.account_id = a.id THEN -t.amount_paise
             WHEN t.type = 'transfer' AND t.to_account_id = a.id THEN t.amount_paise
             WHEN t.type = 'adjustment' AND t.account_id = a.id THEN t.amount_paise
             ELSE 0
           END
         ), 0) AS balance_paise
       FROM accounts a
       LEFT JOIN transactions t ON t.account_id = a.id OR t.to_account_id = a.id
       WHERE a.id = ?
       GROUP BY a.id`,
      [accountId],
    );
    if (!row) {
      throw new Error(`Account not found: ${accountId}`);
    }
    return Number(row.balance_paise);
  }

  createAccount(input: CreateAccountInput): AccountWithBalance {
    const name = assertNonEmpty(input.name, 'Account name');
    const openingPaise = assertIntegerPaise(input.openingBalancePaise, 'Opening balance');
    const id = genId('acc');
    const createdAt = nowIso();

    this.db.transaction(() => {
      if (input.isDefault) {
        this.db.run('UPDATE accounts SET is_default = 0', [], { skipSave: true });
      }
      const maxSort = this.db.get<{ max_sort: number | null }>('SELECT MAX(sort_order) AS max_sort FROM accounts');
      const sortOrder = (maxSort?.max_sort ?? 0) + 1;

      this.db.run(
        `INSERT INTO accounts (id, name, type, opening_balance_paise, color, icon, is_default, is_archived, sort_order, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
        [id, name, input.type, openingPaise, input.color, input.icon, input.isDefault ? 1 : 0, sortOrder, createdAt],
        { skipSave: true },
      );
    });

    return this.getAccountWithBalanceById(id);
  }

  updateAccount(input: UpdateAccountInput): AccountWithBalance {
    const existing = this.getAccountById(input.id);
    if (!existing) {
      throw new Error(`Account not found: ${input.id}`);
    }

    this.db.transaction(() => {
      const nextName = input.name !== undefined ? assertNonEmpty(input.name, 'Account name') : existing.name;
      const nextType = input.type ?? existing.type;
      const nextOpening =
        input.openingBalancePaise !== undefined
          ? assertIntegerPaise(input.openingBalancePaise, 'Opening balance')
          : existing.openingBalancePaise;
      const nextColor = input.color ?? existing.color;
      const nextIcon = input.icon ?? existing.icon;
      const nextIsDefault = input.isDefault !== undefined ? input.isDefault : existing.isDefault;
      const nextIsArchived = input.isArchived !== undefined ? input.isArchived : existing.isArchived;

      if (nextIsArchived && !existing.isArchived) {
        const otherActive = this.db.get<{ count: number }>(
          'SELECT COUNT(*) AS count FROM accounts WHERE is_archived = 0 AND id != ?',
          [input.id],
        );
        if (!otherActive || Number(otherActive.count) === 0) {
          throw new Error('Cannot archive the last remaining active account');
        }
      }

      if (input.isDefault) {
        this.db.run('UPDATE accounts SET is_default = 0 WHERE id != ?', [input.id], { skipSave: true });
      }

      this.db.run(
        `UPDATE accounts
         SET name = ?, type = ?, opening_balance_paise = ?, color = ?, icon = ?, is_default = ?, is_archived = ?
         WHERE id = ?`,
        [
          nextName,
          nextType,
          nextOpening,
          nextColor,
          nextIcon,
          nextIsDefault && !nextIsArchived ? 1 : 0,
          nextIsArchived ? 1 : 0,
          input.id,
        ],
        { skipSave: true },
      );

      if (nextIsArchived) {
        const hasDefault = this.db.get<{ id: string }>(
          'SELECT id FROM accounts WHERE is_archived = 0 AND is_default = 1 LIMIT 1',
        );
        if (!hasDefault) {
          const nextActive = this.db.get<{ id: string }>(
            'SELECT id FROM accounts WHERE is_archived = 0 ORDER BY sort_order ASC, created_at ASC LIMIT 1',
          );
          if (nextActive) {
            this.db.run('UPDATE accounts SET is_default = 1 WHERE id = ?', [nextActive.id], { skipSave: true });
          }
        }
      }
    });

    return this.getAccountWithBalanceById(input.id);
  }

  archiveAccount(id: string, isArchived = true): void {
    const existing = this.getAccountById(id);
    if (!existing) {
      throw new Error(`Account not found: ${id}`);
    }

    this.db.transaction(() => {
      if (isArchived) {
        if (!existing.isArchived) {
          const otherActive = this.db.get<{ count: number }>(
            'SELECT COUNT(*) AS count FROM accounts WHERE is_archived = 0 AND id != ?',
            [id],
          );
          if (!otherActive || Number(otherActive.count) === 0) {
            throw new Error('Cannot archive the last remaining active account');
          }
        }
        this.db.run('UPDATE accounts SET is_archived = 1, is_default = 0 WHERE id = ?', [id], { skipSave: true });
        const hasDefault = this.db.get<{ id: string }>(
          'SELECT id FROM accounts WHERE is_archived = 0 AND is_default = 1 LIMIT 1',
        );
        if (!hasDefault) {
          const nextActive = this.db.get<{ id: string }>(
            'SELECT id FROM accounts WHERE is_archived = 0 ORDER BY sort_order ASC, created_at ASC LIMIT 1',
          );
          if (nextActive) {
            this.db.run('UPDATE accounts SET is_default = 1 WHERE id = ?', [nextActive.id], { skipSave: true });
          }
        }
      } else {
        this.db.run('UPDATE accounts SET is_archived = 0 WHERE id = ?', [id], { skipSave: true });
      }
    });
  }

  reconcileAccount(input: ReconcileAccountInput): TransactionWithJoins | null {
    const currentBalancePaise = this.getAccountCurrentBalance(input.accountId);
    const targetPaise = assertIntegerPaise(input.actualBalancePaise, 'Actual balance');
    const diff = targetPaise - currentBalancePaise;
    if (diff === 0) {
      return null;
    }

    return this.createTransaction({
      type: 'adjustment',
      amountPaise: diff,
      date: input.date ? assertIsoDate(input.date, 'Reconciliation date') : todayIso(),
      description: 'Balance reconciliation',
      accountId: input.accountId,
      notes: input.notes ?? null,
    });
  }

  // ---- Categories ----

  listCategories(): Category[] {
    const rows = this.db.all<CategoryRow>(
      'SELECT * FROM categories ORDER BY kind ASC, sort_order ASC, name ASC',
    );
    return rows.map(mapCategory);
  }

  createCategory(input: CreateCategoryInput): Category {
    const name = assertNonEmpty(input.name, 'Category name');
    const id = genId('cat');
    return this.db.transaction(() => {
      const maxSort = this.db.get<{ max_sort: number | null }>(
        'SELECT MAX(sort_order) AS max_sort FROM categories WHERE kind = ?',
        [input.kind],
      );
      const sortOrder = (maxSort?.max_sort ?? 0) + 1;
      this.db.run(
        `INSERT INTO categories (id, name, kind, color, icon, is_system, sort_order)
         VALUES (?, ?, ?, ?, ?, 0, ?)`,
        [id, name, input.kind, input.color, input.icon, sortOrder],
        { skipSave: true },
      );
      const created = this.db.get<CategoryRow>('SELECT * FROM categories WHERE id = ?', [id]);
      if (!created) throw new Error('Failed to create category');
      return mapCategory(created);
    });
  }

  updateCategory(input: UpdateCategoryInput): Category {
    const existing = this.db.get<CategoryRow>('SELECT * FROM categories WHERE id = ?', [input.id]);
    if (!existing) {
      throw new Error(`Category not found: ${input.id}`);
    }
    const nextName = input.name !== undefined ? assertNonEmpty(input.name, 'Category name') : existing.name;
    const nextColor = input.color ?? existing.color;
    const nextIcon = input.icon ?? existing.icon;
    this.db.run('UPDATE categories SET name = ?, color = ?, icon = ? WHERE id = ?', [
      nextName,
      nextColor,
      nextIcon,
      input.id,
    ]);
    const updated = this.db.get<CategoryRow>('SELECT * FROM categories WHERE id = ?', [input.id]);
    if (!updated) throw new Error('Failed to update category');
    return mapCategory(updated);
  }

  deleteCategory(id: string): void {
    const existing = this.db.get<CategoryRow>('SELECT * FROM categories WHERE id = ?', [id]);
    if (!existing) {
      throw new Error(`Category not found: ${id}`);
    }
    if (existing.is_system) {
      throw new Error('System categories cannot be deleted');
    }

    const fallbackId = existing.kind === 'expense' ? 'cat_personal_misc' : 'cat_other_income';
    this.db.transaction(() => {
      const fallbackExists = this.db.get<{ id: string }>('SELECT id FROM categories WHERE id = ?', [fallbackId]);
      if (fallbackExists) {
        this.db.run('UPDATE recurring_bills SET category_id = ? WHERE category_id = ?', [fallbackId, id], {
          skipSave: true,
        });
        this.db.run('UPDATE transactions SET category_id = ? WHERE category_id = ?', [fallbackId, id], {
          skipSave: true,
        });
      }
      this.db.run('DELETE FROM categories WHERE id = ?', [id], { skipSave: true });
    });
  }

  // ---- Transactions ----

  listTransactions(filter: TransactionFilter = {}): TransactionWithJoins[] {
    const conditions: string[] = [];
    const params: SqlValue[] = [];

    if (filter.search && filter.search.trim()) {
      const pattern = `%${filter.search.trim()}%`;
      conditions.push(
        '(LOWER(t.description) LIKE LOWER(?) OR LOWER(COALESCE(t.merchant, \'\')) LIKE LOWER(?) OR LOWER(COALESCE(t.notes, \'\')) LIKE LOWER(?) OR LOWER(a.name) LIKE LOWER(?) OR LOWER(COALESCE(c.name, \'\')) LIKE LOWER(?))',
      );
      params.push(pattern, pattern, pattern, pattern, pattern);
    }

    if (filter.type && filter.type !== 'all') {
      conditions.push('t.type = ?');
      params.push(filter.type);
    }

    if (filter.accountId) {
      conditions.push('(t.account_id = ? OR t.to_account_id = ?)');
      params.push(filter.accountId, filter.accountId);
    }

    if (filter.categoryId) {
      conditions.push('t.category_id = ?');
      params.push(filter.categoryId);
    }

    if (filter.startDate) {
      conditions.push('t.date >= ?');
      params.push(filter.startDate);
    }

    if (filter.endDate) {
      conditions.push('t.date <= ?');
      params.push(filter.endDate);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    let limitClause = '';
    if (filter.limit !== undefined && filter.limit > 0) {
      limitClause = `LIMIT ${Math.floor(filter.limit)}`;
      if (filter.offset !== undefined && filter.offset > 0) {
        limitClause += ` OFFSET ${Math.floor(filter.offset)}`;
      }
    }

    const rows = this.db.all<TransactionJoinRow>(
      `SELECT
         t.*,
         a.name AS account_name,
         ta.name AS to_account_name,
         c.name AS category_name,
         c.color AS category_color,
         c.icon AS category_icon
       FROM transactions t
       JOIN accounts a ON t.account_id = a.id
       LEFT JOIN accounts ta ON t.to_account_id = ta.id
       LEFT JOIN categories c ON t.category_id = c.id
       ${whereClause}
       ORDER BY t.date DESC, t.created_at DESC
       ${limitClause}`,
      params,
    );

    return rows.map(mapTransactionWithJoins);
  }

  getTransactionWithJoinsById(id: string): TransactionWithJoins {
    const row = this.db.get<TransactionJoinRow>(
      `SELECT
         t.*,
         a.name AS account_name,
         ta.name AS to_account_name,
         c.name AS category_name,
         c.color AS category_color,
         c.icon AS category_icon
       FROM transactions t
       JOIN accounts a ON t.account_id = a.id
       LEFT JOIN accounts ta ON t.to_account_id = ta.id
       LEFT JOIN categories c ON t.category_id = c.id
       WHERE t.id = ?`,
      [id],
    );
    if (!row) {
      throw new Error(`Transaction not found: ${id}`);
    }
    return mapTransactionWithJoins(row);
  }

  private insertTransactionRow(input: CreateTransactionInput, skipSave: boolean): TransactionWithJoins {
    const amountPaise = assertIntegerPaise(input.amountPaise, 'Transaction amount');
    if (input.type === 'adjustment') {
      if (amountPaise === 0) {
        throw new Error('Adjustment amount cannot be zero');
      }
    } else if (amountPaise <= 0) {
      throw new Error('Transaction amount must be positive');
    }

    const description = assertNonEmpty(input.description, 'Transaction description');
    const date = assertIsoDate(input.date, 'Transaction date');

    if (input.type === 'transfer') {
      if (!input.toAccountId) {
        throw new Error('Destination account is required for transfers');
      }
      if (input.toAccountId === input.accountId) {
        throw new Error('Source and destination accounts must be different');
      }
    }

    const id = genId('txn');
    const ts = nowIso();
    const toAccountId = input.type === 'transfer' ? (input.toAccountId ?? null) : null;
    const categoryId = input.type === 'transfer' || input.type === 'adjustment' ? null : (input.categoryId ?? null);

    this.db.run(
      `INSERT INTO transactions (
         id, type, amount_paise, date, description, merchant, account_id, to_account_id,
         category_id, recurring_id, notes, raw_input, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.type,
        amountPaise,
        date,
        description,
        input.merchant ?? null,
        input.accountId,
        toAccountId,
        categoryId,
        input.recurringId ?? null,
        input.notes ?? null,
        input.rawInput ?? null,
        ts,
        ts,
      ],
      { skipSave },
    );

    return this.getTransactionWithJoinsById(id);
  }

  createTransaction(input: CreateTransactionInput): TransactionWithJoins {
    return this.insertTransactionRow(input, false);
  }

  createTransactionsBatch(inputs: CreateTransactionInput[]): TransactionWithJoins[] {
    return this.db.transaction(() => inputs.map((item) => this.insertTransactionRow(item, true)));
  }

  updateTransaction(input: UpdateTransactionInput): TransactionWithJoins {
    const existingRow = this.db.get<TransactionRow>('SELECT * FROM transactions WHERE id = ?', [input.id]);
    if (!existingRow) {
      throw new Error(`Transaction not found: ${input.id}`);
    }
    const existing = mapTransaction(existingRow);

    const nextType = input.type ?? existing.type;
    const nextAmount =
      input.amountPaise !== undefined
        ? assertIntegerPaise(input.amountPaise, 'Transaction amount')
        : existing.amountPaise;
    const nextDate = input.date !== undefined ? assertIsoDate(input.date, 'Transaction date') : existing.date;
    const nextDescription =
      input.description !== undefined ? assertNonEmpty(input.description, 'Transaction description') : existing.description;
    const nextMerchant = input.merchant !== undefined ? input.merchant : existing.merchant;
    const nextAccountId = input.accountId ?? existing.accountId;
    const nextToAccountId =
      nextType === 'transfer' ? (input.toAccountId !== undefined ? input.toAccountId : existing.toAccountId) : null;
    const nextCategoryId =
      nextType === 'transfer' || nextType === 'adjustment'
        ? null
        : input.categoryId !== undefined
          ? input.categoryId
          : existing.categoryId;
    const nextNotes = input.notes !== undefined ? input.notes : existing.notes;

    if (nextType === 'adjustment') {
      if (nextAmount === 0) throw new Error('Adjustment amount cannot be zero');
    } else if (nextAmount <= 0) {
      throw new Error('Transaction amount must be positive');
    }
    if (nextType === 'transfer') {
      if (!nextToAccountId) throw new Error('Destination account is required for transfers');
      if (nextToAccountId === nextAccountId) throw new Error('Source and destination accounts must be different');
    }

    const updatedAt = nowIso();
    this.db.run(
      `UPDATE transactions
       SET type = ?, amount_paise = ?, date = ?, description = ?, merchant = ?,
           account_id = ?, to_account_id = ?, category_id = ?, notes = ?, updated_at = ?
       WHERE id = ?`,
      [
        nextType,
        nextAmount,
        nextDate,
        nextDescription,
        nextMerchant ?? null,
        nextAccountId,
        nextToAccountId ?? null,
        nextCategoryId ?? null,
        nextNotes ?? null,
        updatedAt,
        input.id,
      ],
    );

    return this.getTransactionWithJoinsById(input.id);
  }

  deleteTransaction(id: string): void {
    this.db.run('DELETE FROM transactions WHERE id = ?', [id]);
  }

  deleteTransactionsBatch(ids: string[]): void {
    if (ids.length === 0) return;
    this.db.transaction(() => {
      for (const id of ids) {
        this.db.run('DELETE FROM transactions WHERE id = ?', [id], { skipSave: true });
      }
    });
  }

  // ---- Recurring Bills ----

  listRecurringBills(referenceDate: string = todayIso()): RecurringBillWithJoins[] {
    const rows = this.db.all<RecurringJoinRow>(
      `SELECT
         r.*,
         a.name AS account_name,
         c.name AS category_name,
         c.color AS category_color
       FROM recurring_bills r
       JOIN accounts a ON r.account_id = a.id
       JOIN categories c ON r.category_id = c.id
       ORDER BY r.is_active DESC, r.next_due_date ASC`,
    );

    return rows.map((row) => ({
      ...mapRecurring(row),
      accountName: row.account_name,
      categoryName: row.category_name,
      categoryColor: row.category_color,
      daysUntilDue: diffDaysIso(referenceDate, row.next_due_date),
    }));
  }

  getRecurringBillWithJoinsById(id: string, referenceDate: string = todayIso()): RecurringBillWithJoins {
    const row = this.db.get<RecurringJoinRow>(
      `SELECT
         r.*,
         a.name AS account_name,
         c.name AS category_name,
         c.color AS category_color
       FROM recurring_bills r
       JOIN accounts a ON r.account_id = a.id
       JOIN categories c ON r.category_id = c.id
       WHERE r.id = ?`,
      [id],
    );
    if (!row) {
      throw new Error(`Recurring bill not found: ${id}`);
    }
    return {
      ...mapRecurring(row),
      accountName: row.account_name,
      categoryName: row.category_name,
      categoryColor: row.category_color,
      daysUntilDue: diffDaysIso(referenceDate, row.next_due_date),
    };
  }

  createRecurringBill(input: CreateRecurringInput): RecurringBillWithJoins {
    const name = assertNonEmpty(input.name, 'Recurring bill name');
    const amountPaise = assertIntegerPaise(input.amountPaise, 'Recurring bill amount');
    if (amountPaise <= 0) throw new Error('Recurring bill amount must be positive');
    const nextDueDate = assertIsoDate(input.nextDueDate, 'Next due date');

    const id = genId('rec');
    const createdAt = nowIso();
    this.db.run(
      `INSERT INTO recurring_bills (
         id, name, amount_paise, cadence, next_due_date, account_id, category_id, notes, is_active, last_paid_date, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?)`,
      [
        id,
        name,
        amountPaise,
        input.cadence,
        nextDueDate,
        input.accountId,
        input.categoryId,
        input.notes ?? null,
        createdAt,
      ],
    );

    return this.getRecurringBillWithJoinsById(id);
  }

  updateRecurringBill(input: UpdateRecurringInput): RecurringBillWithJoins {
    const existingRow = this.db.get<RecurringRow>('SELECT * FROM recurring_bills WHERE id = ?', [input.id]);
    if (!existingRow) {
      throw new Error(`Recurring bill not found: ${input.id}`);
    }
    const existing = mapRecurring(existingRow);
    const nextName =
      input.name !== undefined ? assertNonEmpty(input.name, 'Recurring bill name') : existing.name;
    const nextAmount =
      input.amountPaise !== undefined
        ? assertIntegerPaise(input.amountPaise, 'Recurring bill amount')
        : existing.amountPaise;
    if (nextAmount <= 0) throw new Error('Recurring bill amount must be positive');
    const nextDueDate =
      input.nextDueDate !== undefined ? assertIsoDate(input.nextDueDate, 'Next due date') : existing.nextDueDate;

    this.db.run(
      `UPDATE recurring_bills
       SET name = ?, amount_paise = ?, cadence = ?, next_due_date = ?, account_id = ?, category_id = ?, notes = ?, is_active = ?
       WHERE id = ?`,
      [
        nextName,
        nextAmount,
        input.cadence ?? existing.cadence,
        nextDueDate,
        input.accountId ?? existing.accountId,
        input.categoryId ?? existing.categoryId,
        input.notes !== undefined ? input.notes : existing.notes,
        (input.isActive !== undefined ? input.isActive : existing.isActive) ? 1 : 0,
        input.id,
      ],
    );

    return this.getRecurringBillWithJoinsById(input.id);
  }

  deleteRecurringBill(id: string): void {
    this.db.run('DELETE FROM recurring_bills WHERE id = ?', [id]);
  }

  logRecurringPaid(input: PayRecurringInput): { transaction: TransactionWithJoins; bill: RecurringBillWithJoins } {
    let txId = '';
    this.db.transaction(() => {
      const row = this.db.get<RecurringRow>('SELECT * FROM recurring_bills WHERE id = ?', [input.id]);
      if (!row) {
        throw new Error(`Recurring bill not found: ${input.id}`);
      }
      const bill = mapRecurring(row);
      const paidDate = input.paidDate ? assertIsoDate(input.paidDate, 'Paid date') : todayIso();
      const amountPaise =
        input.amountPaise !== undefined
          ? assertIntegerPaise(input.amountPaise, 'Payment amount')
          : bill.amountPaise;
      const accountId = input.accountId ?? bill.accountId;

      const transaction = this.insertTransactionRow(
        {
          type: 'expense',
          amountPaise,
          date: paidDate,
          description: bill.name,
          accountId,
          categoryId: bill.categoryId,
          recurringId: bill.id,
          notes: bill.notes,
        },
        true,
      );
      txId = transaction.id;

      const nextDueDate = advanceCadenceDate(bill.nextDueDate, bill.cadence);
      this.db.run(
        'UPDATE recurring_bills SET last_paid_date = ?, next_due_date = ? WHERE id = ?',
        [paidDate, nextDueDate, bill.id],
        { skipSave: true },
      );
    });

    return {
      transaction: this.getTransactionWithJoinsById(txId),
      bill: this.getRecurringBillWithJoinsById(input.id),
    };
  }

  // ---- Analytics ----

  getOverview(referenceDate: string = todayIso()): OverviewStats {
    const accounts = this.listAccounts(false, referenceDate);
    const totalBalancePaise = accounts.reduce((sum, acc) => sum + acc.currentBalancePaise, 0);

    const cutoff30d = addDaysIso(referenceDate, 30);
    const upcomingRow = this.db.get<{ total_paise: number; bill_count: number }>(
      `SELECT COALESCE(SUM(amount_paise), 0) AS total_paise, COUNT(*) AS bill_count
       FROM recurring_bills
       WHERE is_active = 1 AND next_due_date <= ?`,
      [cutoff30d],
    );
    const upcomingBills30dPaise = Number(upcomingRow?.total_paise ?? 0);
    const upcomingBillsCount = Number(upcomingRow?.bill_count ?? 0);
    const netAfterBillsPaise = totalBalancePaise - upcomingBills30dPaise;

    const currentMonth = referenceDate.slice(0, 7);
    const prevMonth = shiftMonth(currentMonth, -1);

    const monthTotals = this.db.all<{ month: string; type: TransactionType; total: number }>(
      `SELECT substr(date, 1, 7) AS month, type, COALESCE(SUM(amount_paise), 0) AS total
       FROM transactions
       WHERE substr(date, 1, 7) IN (?, ?) AND type IN ('expense', 'income')
       GROUP BY substr(date, 1, 7), type`,
      [currentMonth, prevMonth],
    );

    let monthSpentPaise = 0;
    let prevMonthSpentPaise = 0;
    let monthIncomePaise = 0;

    for (const row of monthTotals) {
      const val = Number(row.total);
      if (row.month === currentMonth && row.type === 'expense') monthSpentPaise = val;
      if (row.month === prevMonth && row.type === 'expense') prevMonthSpentPaise = val;
      if (row.month === currentMonth && row.type === 'income') monthIncomePaise = val;
    }

    const start7d = addDaysIso(referenceDate, -6);
    const start30d = addDaysIso(referenceDate, -29);

    const spent7dRow = this.db.get<{ total: number }>(
      `SELECT COALESCE(SUM(amount_paise), 0) AS total
       FROM transactions
       WHERE type = 'expense' AND date >= ? AND date <= ?`,
      [start7d, referenceDate],
    );
    const avgDaily7dPaise = Math.round(Number(spent7dRow?.total ?? 0) / 7);

    const dailyRows = this.db.all<{ date: string; type: TransactionType; total: number }>(
      `SELECT date, type, COALESCE(SUM(amount_paise), 0) AS total
       FROM transactions
       WHERE type IN ('expense', 'income') AND date >= ? AND date <= ?
       GROUP BY date, type`,
      [start30d, referenceDate],
    );

    const dailyMap = new Map<string, { spentPaise: number; incomePaise: number }>();
    for (const row of dailyRows) {
      const entry = dailyMap.get(row.date) ?? { spentPaise: 0, incomePaise: 0 };
      if (row.type === 'expense') entry.spentPaise = Number(row.total);
      if (row.type === 'income') entry.incomePaise = Number(row.total);
      dailyMap.set(row.date, entry);
    }

    const dailyTrend: Array<{ date: string; spentPaise: number; incomePaise: number }> = [];
    let total30dSpent = 0;
    for (let i = 29; i >= 0; i -= 1) {
      const d = addDaysIso(referenceDate, -i);
      const val = dailyMap.get(d) ?? { spentPaise: 0, incomePaise: 0 };
      total30dSpent += val.spentPaise;
      dailyTrend.push({
        date: d,
        spentPaise: val.spentPaise,
        incomePaise: val.incomePaise,
      });
    }
    const avgDaily30dPaise = Math.round(total30dSpent / 30);

    const earliest6m = `${shiftMonth(currentMonth, -5)}-01`;
    const monthlyRows = this.db.all<{ month: string; type: TransactionType; total: number }>(
      `SELECT substr(date, 1, 7) AS month, type, COALESCE(SUM(amount_paise), 0) AS total
       FROM transactions
       WHERE type IN ('expense', 'income') AND date >= ? AND substr(date, 1, 7) <= ?
       GROUP BY substr(date, 1, 7), type`,
      [earliest6m, currentMonth],
    );

    const monthlyMap = new Map<string, { spentPaise: number; incomePaise: number }>();
    for (const row of monthlyRows) {
      const entry = monthlyMap.get(row.month) ?? { spentPaise: 0, incomePaise: 0 };
      if (row.type === 'expense') entry.spentPaise = Number(row.total);
      if (row.type === 'income') entry.incomePaise = Number(row.total);
      monthlyMap.set(row.month, entry);
    }

    const monthlyTrend: Array<{ month: string; label: string; spentPaise: number; incomePaise: number }> = [];
    for (let i = 5; i >= 0; i -= 1) {
      const m = shiftMonth(currentMonth, -i);
      const val = monthlyMap.get(m) ?? { spentPaise: 0, incomePaise: 0 };
      monthlyTrend.push({
        month: m,
        label: formatMonthLabel(m),
        spentPaise: val.spentPaise,
        incomePaise: val.incomePaise,
      });
    }

    const categoryRows = this.db.all<{
      category_id: string | null;
      name: string | null;
      color: string | null;
      total: number;
      cnt: number;
    }>(
      `SELECT
         t.category_id,
         c.name,
         c.color,
         COALESCE(SUM(t.amount_paise), 0) AS total,
         COUNT(*) AS cnt
       FROM transactions t
       LEFT JOIN categories c ON t.category_id = c.id
       WHERE t.type = 'expense' AND substr(t.date, 1, 7) = ?
       GROUP BY t.category_id
       ORDER BY total DESC`,
      [currentMonth],
    );

    const categoryBreakdown = categoryRows.map((row) => {
      const totalPaise = Number(row.total);
      const percentage =
        monthSpentPaise > 0 ? Math.round((totalPaise / monthSpentPaise) * 1000) / 10 : 0;
      return {
        categoryId: row.category_id ?? 'uncategorized',
        name: row.name ?? 'Uncategorized',
        color: row.color ?? '#71717a',
        totalPaise,
        count: Number(row.cnt),
        percentage,
      };
    });

    const investmentRow = this.db.get<{
      total_value: number;
      total_invested: number;
      cnt: number;
    }>(
      `SELECT
         COALESCE(SUM(current_value_paise), 0) AS total_value,
         COALESCE(SUM(invested_paise), 0) AS total_invested,
         COUNT(*) AS cnt
       FROM investments`,
    );
    const investmentsValuePaise = Number(investmentRow?.total_value ?? 0);
    const investmentsInvestedPaise = Number(investmentRow?.total_invested ?? 0);
    const investmentsPnlPaise = investmentsValuePaise - investmentsInvestedPaise;
    const investmentsCount = Number(investmentRow?.cnt ?? 0);
    const netWorthPaise = totalBalancePaise + investmentsValuePaise;

    const debtRow = this.db.get<{
      owed_to_me: number;
      i_owe: number;
      open_count: number;
      people_count: number;
    }>(
      `SELECT
         COALESCE(SUM(CASE WHEN direction = 'owed_to_me' THEN MAX(0, amount_paise - paid_paise) ELSE 0 END), 0) AS owed_to_me,
         COALESCE(SUM(CASE WHEN direction = 'i_owe' THEN MAX(0, amount_paise - paid_paise) ELSE 0 END), 0) AS i_owe,
         COUNT(*) AS open_count,
         COUNT(DISTINCT LOWER(TRIM(person_name))) AS people_count
       FROM debts
       WHERE status = 'open'`,
    );
    const debtsOwedToMePaise = Number(debtRow?.owed_to_me ?? 0);
    const debtsIOwePaise = Number(debtRow?.i_owe ?? 0);
    const debtsNetPaise = debtsOwedToMePaise - debtsIOwePaise;
    const debtsOpenCount = Number(debtRow?.open_count ?? 0);
    const debtsPeopleCount = Number(debtRow?.people_count ?? 0);

    return {
      totalBalancePaise,
      upcomingBills30dPaise,
      upcomingBillsCount,
      netAfterBillsPaise,
      monthSpentPaise,
      prevMonthSpentPaise,
      monthIncomePaise,
      avgDaily7dPaise,
      avgDaily30dPaise,
      dailyTrend,
      monthlyTrend,
      categoryBreakdown,
      investmentsValuePaise,
      investmentsInvestedPaise,
      investmentsPnlPaise,
      investmentsCount,
      netWorthPaise,
      debtsOwedToMePaise,
      debtsIOwePaise,
      debtsNetPaise,
      debtsOpenCount,
      debtsPeopleCount,
    };
  }

  // ---- Investments (Groww Holdings) ----

  listHoldings(): InvestmentHolding[] {
    const rows = this.db.all<InvestmentRow>(
      'SELECT * FROM investments ORDER BY current_value_paise DESC, name ASC',
    );
    return rows.map(mapInvestment);
  }

  getHoldingById(id: string): InvestmentHolding {
    const row = this.db.get<InvestmentRow>('SELECT * FROM investments WHERE id = ?', [id]);
    if (!row) {
      throw new Error(`Holding not found: ${id}`);
    }
    return mapInvestment(row);
  }

  private insertHoldingRow(input: CreateHoldingInput, skipSave: boolean): InvestmentHolding {
    const norm = validateAndNormalizeHoldingInput(input);
    const id = genId('inv');
    const ts = nowIso();
    this.db.run(
      `INSERT INTO investments (
         id, name, asset_type, symbol, isin, quantity, avg_buy_price_paise, current_price_paise,
         invested_paise, current_value_paise, day_change_pct, price_updated_at, source, notes, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'groww', ?, ?, ?)`,
      [
        id,
        norm.name,
        norm.assetType,
        norm.symbol,
        norm.isin,
        norm.quantity,
        norm.avgBuyPricePaise,
        norm.currentPricePaise,
        norm.investedPaise,
        norm.currentValuePaise,
        norm.dayChangePct,
        norm.currentPricePaise > 0 ? ts : null,
        norm.notes,
        ts,
        ts,
      ],
      { skipSave },
    );
    return this.getHoldingById(id);
  }

  createHolding(input: CreateHoldingInput): InvestmentHolding {
    return this.insertHoldingRow(input, false);
  }

  updateHolding(input: UpdateHoldingInput): InvestmentHolding {
    const existing = this.getHoldingById(input.id);
    const merged: CreateHoldingInput = {
      name: input.name !== undefined ? input.name : existing.name,
      assetType: input.assetType ?? existing.assetType,
      symbol: input.symbol !== undefined ? input.symbol : existing.symbol,
      isin: input.isin !== undefined ? input.isin : existing.isin,
      quantity: input.quantity !== undefined ? input.quantity : existing.quantity,
      avgBuyPricePaise: input.avgBuyPricePaise !== undefined ? input.avgBuyPricePaise : existing.avgBuyPricePaise,
      currentPricePaise: input.currentPricePaise !== undefined ? input.currentPricePaise : existing.currentPricePaise,
      investedPaise: input.investedPaise !== undefined ? input.investedPaise : existing.investedPaise,
      currentValuePaise: input.currentValuePaise !== undefined ? input.currentValuePaise : existing.currentValuePaise,
      dayChangePct: input.dayChangePct !== undefined ? input.dayChangePct : existing.dayChangePct,
      notes: input.notes !== undefined ? input.notes : existing.notes,
    };
    const norm = validateAndNormalizeHoldingInput(merged);
    const updatedAt = nowIso();
    const priceUpdatedAt =
      input.currentPricePaise !== undefined && norm.currentPricePaise !== existing.currentPricePaise
        ? updatedAt
        : existing.priceUpdatedAt;

    this.db.run(
      `UPDATE investments
       SET name = ?, asset_type = ?, symbol = ?, isin = ?, quantity = ?,
           avg_buy_price_paise = ?, current_price_paise = ?, invested_paise = ?, current_value_paise = ?,
           day_change_pct = ?, price_updated_at = ?, notes = ?, updated_at = ?
       WHERE id = ?`,
      [
        norm.name,
        norm.assetType,
        norm.symbol,
        norm.isin,
        norm.quantity,
        norm.avgBuyPricePaise,
        norm.currentPricePaise,
        norm.investedPaise,
        norm.currentValuePaise,
        norm.dayChangePct,
        priceUpdatedAt,
        norm.notes,
        updatedAt,
        input.id,
      ],
    );

    return this.getHoldingById(input.id);
  }

  deleteHolding(id: string): void {
    this.db.run('DELETE FROM investments WHERE id = ?', [id]);
  }

  importHoldingsBatch(input: ImportHoldingsInput): InvestmentHolding[] {
    if (input.mode !== 'merge' && input.mode !== 'replace') {
      throw new Error(`Invalid import mode: ${String(input.mode)}`);
    }
    const normalizedItems = input.items.map((item) => validateAndNormalizeHoldingInput(item));

    this.db.transaction(() => {
      if (input.mode === 'replace') {
        this.db.run('DELETE FROM investments', [], { skipSave: true });
        for (const item of normalizedItems) {
          this.insertHoldingRow(item, true);
        }
        return;
      }

      const existingRows = this.db.all<InvestmentRow>('SELECT * FROM investments').map(mapInvestment);
      const byIsin = new Map<string, InvestmentHolding>();
      const bySymbol = new Map<string, InvestmentHolding>();
      const byName = new Map<string, InvestmentHolding>();

      const indexHolding = (h: InvestmentHolding) => {
        const isinKey = normalizeHoldingCode(h.isin);
        const symKey = normalizeHoldingCode(h.symbol);
        const nameKey = normalizeHoldingName(h.name);
        if (isinKey) byIsin.set(isinKey, h);
        if (symKey) bySymbol.set(symKey, h);
        byName.set(nameKey, h);
      };

      for (const h of existingRows) {
        indexHolding(h);
      }

      for (const item of normalizedItems) {
        const isinKey = normalizeHoldingCode(item.isin);
        const symKey = normalizeHoldingCode(item.symbol);
        const nameKey = normalizeHoldingName(item.name);

        const match =
          (isinKey ? byIsin.get(isinKey) : undefined) ??
          (symKey ? bySymbol.get(symKey) : undefined) ??
          byName.get(nameKey);

        if (match) {
          const ts = nowIso();
          const nextSymbol = item.symbol ?? match.symbol;
          const nextIsin = item.isin ?? match.isin;
          const nextNotes = item.notes ?? match.notes;
          this.db.run(
            `UPDATE investments
             SET name = ?, asset_type = ?, symbol = ?, isin = ?, quantity = ?,
                 avg_buy_price_paise = ?, current_price_paise = ?, invested_paise = ?, current_value_paise = ?,
                 day_change_pct = ?, price_updated_at = ?, notes = ?, updated_at = ?
             WHERE id = ?`,
            [
              item.name,
              item.assetType,
              nextSymbol,
              nextIsin,
              item.quantity,
              item.avgBuyPricePaise,
              item.currentPricePaise,
              item.investedPaise,
              item.currentValuePaise,
              item.dayChangePct ?? match.dayChangePct,
              item.currentPricePaise > 0 ? ts : match.priceUpdatedAt,
              nextNotes,
              ts,
              match.id,
            ],
            { skipSave: true },
          );
          const updated = this.getHoldingById(match.id);
          indexHolding(updated);
        } else {
          const inserted = this.insertHoldingRow(item, true);
          indexHolding(inserted);
        }
      }
    });

    return this.listHoldings();
  }

  applyHoldingPriceUpdates(
    updates: Array<{
      id: string;
      symbol: string | null;
      currentPricePaise: number;
      currentValuePaise: number;
      dayChangePct: number | null;
      priceUpdatedAt: string;
    }>,
  ): void {
    if (updates.length === 0) return;
    this.db.transaction(() => {
      const updatedAt = nowIso();
      for (const u of updates) {
        const pricePaise = assertNonNegativeIntegerPaise(u.currentPricePaise, 'Current price');
        const valuePaise = assertNonNegativeIntegerPaise(u.currentValuePaise, 'Current value');
        const dayChange =
          u.dayChangePct !== null && u.dayChangePct !== undefined && Number.isFinite(u.dayChangePct)
            ? u.dayChangePct
            : null;
        this.db.run(
          `UPDATE investments
           SET symbol = COALESCE(?, symbol),
               current_price_paise = ?,
               current_value_paise = ?,
               day_change_pct = ?,
               price_updated_at = ?,
               updated_at = ?
           WHERE id = ?`,
          [u.symbol, pricePaise, valuePaise, dayChange, u.priceUpdatedAt, updatedAt, u.id],
          { skipSave: true },
        );
      }
    });
  }

  // ---- Debts & IOUs ----

  private resolveLedgerAccountId(preferredAccountId?: string | null): string {
    if (preferredAccountId) {
      const existing = this.getAccountById(preferredAccountId);
      if (existing) {
        return existing.id;
      }
      throw new Error(`Account not found: ${preferredAccountId}`);
    }
    const def = this.db.get<{ id: string }>(
      'SELECT id FROM accounts WHERE is_archived = 0 ORDER BY is_default DESC, sort_order ASC, created_at ASC LIMIT 1',
    );
    if (!def) {
      throw new Error('No active account available to log transaction');
    }
    return def.id;
  }

  private resolveLedgerCategoryId(
    kind: CategoryKind,
    preferredCategoryId?: string | null,
    defaultFallbackId?: string,
  ): string | null {
    if (preferredCategoryId) {
      const found = this.db.get<{ id: string }>('SELECT id FROM categories WHERE id = ?', [preferredCategoryId]);
      if (found) return found.id;
    }
    const fallbackIds =
      kind === 'expense'
        ? [defaultFallbackId ?? 'cat_personal_misc']
        : [defaultFallbackId ?? 'cat_other_income', 'cat_refund', 'cat_other_income'];
    for (const candidate of fallbackIds) {
      const found = this.db.get<{ id: string }>('SELECT id FROM categories WHERE id = ?', [candidate]);
      if (found) return found.id;
    }
    const anyKind = this.db.get<{ id: string }>(
      'SELECT id FROM categories WHERE kind = ? ORDER BY sort_order ASC LIMIT 1',
      [kind],
    );
    return anyKind?.id ?? null;
  }

  listDebts(referenceDate: string = todayIso()): DebtRecord[] {
    const rows = this.db.all<DebtJoinRow>(
      `SELECT d.*, a.name AS account_name
       FROM debts d
       LEFT JOIN accounts a ON d.account_id = a.id
       ORDER BY
         CASE WHEN d.status = 'open' THEN 0 ELSE 1 END,
         COALESCE(d.due_date, '9999-12-31') ASC,
         d.date DESC,
         d.created_at DESC`,
    );

    const paymentRows = this.db.all<DebtPaymentJoinRow>(
      `SELECT p.*, a.name AS account_name
       FROM debt_payments p
       LEFT JOIN accounts a ON p.account_id = a.id
       ORDER BY p.date DESC, p.created_at DESC`,
    );

    const paymentsByDebt = new Map<string, DebtPayment[]>();
    for (const pr of paymentRows) {
      const mapped = mapDebtPayment(pr);
      const list = paymentsByDebt.get(mapped.debtId);
      if (list) list.push(mapped);
      else paymentsByDebt.set(mapped.debtId, [mapped]);
    }

    return rows.map((row) => mapDebtRecord(row, paymentsByDebt.get(row.id) ?? [], referenceDate));
  }

  getDebtById(id: string, referenceDate: string = todayIso()): DebtRecord {
    const row = this.db.get<DebtJoinRow>(
      `SELECT d.*, a.name AS account_name
       FROM debts d
       LEFT JOIN accounts a ON d.account_id = a.id
       WHERE d.id = ?`,
      [id],
    );
    if (!row) {
      throw new Error(`Debt not found: ${id}`);
    }
    const paymentRows = this.db.all<DebtPaymentJoinRow>(
      `SELECT p.*, a.name AS account_name
       FROM debt_payments p
       LEFT JOIN accounts a ON p.account_id = a.id
       WHERE p.debt_id = ?
       ORDER BY p.date DESC, p.created_at DESC`,
      [id],
    );
    return mapDebtRecord(row, paymentRows.map(mapDebtPayment), referenceDate);
  }

  private insertDebtRow(
    input: CreateDebtInput,
    skipSave: boolean,
  ): { debtId: string; transactionId: string | null } {
    const personName = normalizePersonName(input.personName);
    if (!VALID_DEBT_DIRECTIONS.has(input.direction)) {
      throw new Error(`Invalid debt direction: ${String(input.direction)}`);
    }
    const amountPaise = assertIntegerPaise(input.amountPaise, 'IOU amount');
    if (amountPaise <= 0) {
      throw new Error('IOU amount must be positive');
    }
    const date = assertIsoDate(input.date, 'IOU date');
    const dueDate = input.dueDate && input.dueDate.trim() ? assertIsoDate(input.dueDate, 'Due date') : null;
    const description = assertNonEmpty(input.description, 'Description');
    const notes = input.notes?.trim() ? input.notes.trim() : null;

    let linkedAccountId: string | null = null;
    let linkedTransactionId: string | null = null;

    if (input.logToLedger) {
      linkedAccountId = this.resolveLedgerAccountId(input.accountId);
      const txType: 'expense' | 'income' = input.direction === 'owed_to_me' ? 'expense' : 'income';
      const categoryId = this.resolveLedgerCategoryId(
        txType,
        input.categoryId,
        txType === 'expense' ? 'cat_personal_misc' : 'cat_other_income',
      );
      const txDesc =
        input.direction === 'owed_to_me'
          ? `Lent to ${personName}: ${description}`
          : `Borrowed from ${personName}: ${description}`;
      const tx = this.insertTransactionRow(
        {
          type: txType,
          amountPaise,
          date,
          description: txDesc,
          merchant: personName,
          accountId: linkedAccountId,
          categoryId,
          notes,
        },
        true,
      );
      linkedTransactionId = tx.id;
    }

    const id = genId('dbt');
    const ts = nowIso();
    this.db.run(
      `INSERT INTO debts (
         id, person_name, direction, amount_paise, paid_paise, date, due_date,
         description, notes, status, account_id, transaction_id, settled_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, 'open', ?, ?, NULL, ?, ?)`,
      [
        id,
        personName,
        input.direction,
        amountPaise,
        date,
        dueDate,
        description,
        notes,
        linkedAccountId,
        linkedTransactionId,
        ts,
        ts,
      ],
      { skipSave },
    );

    return { debtId: id, transactionId: linkedTransactionId };
  }

  createDebt(input: CreateDebtInput): { debt: DebtRecord; transaction: TransactionWithJoins | null } {
    let debtId = '';
    let transactionId: string | null = null;
    this.db.transaction(() => {
      const res = this.insertDebtRow(input, true);
      debtId = res.debtId;
      transactionId = res.transactionId;
    });

    return {
      debt: this.getDebtById(debtId),
      transaction: transactionId ? this.getTransactionWithJoinsById(transactionId) : null,
    };
  }

  updateDebt(input: UpdateDebtInput): DebtRecord {
    const existing = this.getDebtById(input.id);

    const nextPerson =
      input.personName !== undefined ? normalizePersonName(input.personName) : existing.personName;
    const nextDirection = input.direction ?? existing.direction;
    if (!VALID_DEBT_DIRECTIONS.has(nextDirection)) {
      throw new Error(`Invalid debt direction: ${String(nextDirection)}`);
    }
    const nextAmount =
      input.amountPaise !== undefined
        ? assertIntegerPaise(input.amountPaise, 'IOU amount')
        : existing.amountPaise;
    if (nextAmount <= 0) {
      throw new Error('IOU amount must be positive');
    }
    if (nextAmount < existing.paidPaise) {
      throw new Error('Amount cannot be less than the already settled amount');
    }
    const nextDate = input.date !== undefined ? assertIsoDate(input.date, 'IOU date') : existing.date;
    const nextDueDate =
      input.dueDate !== undefined
        ? input.dueDate && input.dueDate.trim()
          ? assertIsoDate(input.dueDate, 'Due date')
          : null
        : existing.dueDate;
    const nextDescription =
      input.description !== undefined ? assertNonEmpty(input.description, 'Description') : existing.description;
    const nextNotes =
      input.notes !== undefined ? (input.notes?.trim() ? input.notes.trim() : null) : existing.notes;

    const updatedAt = nowIso();
    const nextStatus: DebtStatus = existing.paidPaise >= nextAmount ? 'settled' : 'open';
    const nextSettledAt = nextStatus === 'settled' ? (existing.settledAt ?? updatedAt) : null;

    this.db.run(
      `UPDATE debts
       SET person_name = ?, direction = ?, amount_paise = ?, date = ?, due_date = ?,
           description = ?, notes = ?, status = ?, settled_at = ?, updated_at = ?
       WHERE id = ?`,
      [
        nextPerson,
        nextDirection,
        nextAmount,
        nextDate,
        nextDueDate,
        nextDescription,
        nextNotes,
        nextStatus,
        nextSettledAt,
        updatedAt,
        input.id,
      ],
    );

    return this.getDebtById(input.id);
  }

  deleteDebt(id: string): void {
    this.db.run('DELETE FROM debts WHERE id = ?', [id]);
  }

  recordDebtPayment(
    input: RecordDebtPaymentInput,
  ): { debt: DebtRecord; payment: DebtPayment; transaction: TransactionWithJoins | null } {
    let paymentId = '';
    let transactionId: string | null = null;

    this.db.transaction(() => {
      const debt = this.getDebtById(input.debtId);
      if (debt.status === 'settled' || debt.remainingPaise <= 0) {
        throw new Error('This IOU is already settled');
      }
      const amountPaise = assertIntegerPaise(input.amountPaise, 'Settlement amount');
      if (amountPaise <= 0) {
        throw new Error('Settlement amount must be positive');
      }
      if (amountPaise > debt.remainingPaise) {
        throw new Error('Settlement amount cannot exceed remaining balance');
      }

      const date = input.date ? assertIsoDate(input.date, 'Settlement date') : todayIso();
      const notes = input.notes?.trim() ? input.notes.trim() : null;

      let linkedAccountId: string | null = null;
      if (input.logToLedger) {
        linkedAccountId = this.resolveLedgerAccountId(input.accountId);
        const txType: 'expense' | 'income' = debt.direction === 'owed_to_me' ? 'income' : 'expense';
        const categoryId = this.resolveLedgerCategoryId(
          txType,
          input.categoryId,
          txType === 'income' ? 'cat_refund' : 'cat_personal_misc',
        );
        const txDesc =
          debt.direction === 'owed_to_me'
            ? `Repayment from ${debt.personName}: ${debt.description}`
            : `Paid back ${debt.personName}: ${debt.description}`;
        const tx = this.insertTransactionRow(
          {
            type: txType,
            amountPaise,
            date,
            description: txDesc,
            merchant: debt.personName,
            accountId: linkedAccountId,
            categoryId,
            notes,
          },
          true,
        );
        transactionId = tx.id;
      }

      paymentId = genId('dpay');
      const ts = nowIso();
      this.db.run(
        `INSERT INTO debt_payments (id, debt_id, amount_paise, date, account_id, transaction_id, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [paymentId, debt.id, amountPaise, date, linkedAccountId, transactionId, notes, ts],
        { skipSave: true },
      );

      const nextPaid = debt.paidPaise + amountPaise;
      const isNowSettled = nextPaid >= debt.amountPaise;
      this.db.run(
        `UPDATE debts
         SET paid_paise = ?, status = ?, settled_at = ?, updated_at = ?
         WHERE id = ?`,
        [nextPaid, isNowSettled ? 'settled' : 'open', isNowSettled ? ts : null, ts, debt.id],
        { skipSave: true },
      );
    });

    const updatedDebt = this.getDebtById(input.debtId);
    const payment = updatedDebt.payments.find((p) => p.id === paymentId);
    if (!payment) {
      throw new Error('Failed to record payment');
    }
    return {
      debt: updatedDebt,
      payment,
      transaction: transactionId ? this.getTransactionWithJoinsById(transactionId) : null,
    };
  }

  deleteDebtPayment(paymentId: string): DebtRecord {
    let debtId = '';
    this.db.transaction(() => {
      const payRow = this.db.get<DebtPaymentRow>('SELECT * FROM debt_payments WHERE id = ?', [paymentId]);
      if (!payRow) {
        throw new Error(`Debt payment not found: ${paymentId}`);
      }
      debtId = payRow.debt_id;
      this.db.run('DELETE FROM debt_payments WHERE id = ?', [paymentId], { skipSave: true });

      const debtRow = this.db.get<DebtRow>('SELECT * FROM debts WHERE id = ?', [debtId]);
      if (!debtRow) {
        throw new Error(`Debt not found: ${debtId}`);
      }

      const sumRow = this.db.get<{ total: number }>(
        'SELECT COALESCE(SUM(amount_paise), 0) AS total FROM debt_payments WHERE debt_id = ?',
        [debtId],
      );
      const nextPaid = Math.max(0, Number(sumRow?.total ?? 0));
      const isSettled = nextPaid >= Number(debtRow.amount_paise);
      const ts = nowIso();
      this.db.run(
        `UPDATE debts
         SET paid_paise = ?, status = ?, settled_at = ?, updated_at = ?
         WHERE id = ?`,
        [nextPaid, isSettled ? 'settled' : 'open', isSettled ? (debtRow.settled_at ?? ts) : null, ts, debtId],
        { skipSave: true },
      );
    });

    return this.getDebtById(debtId);
  }

  reopenDebt(id: string): DebtRecord {
    this.db.transaction(() => {
      const existing = this.db.get<DebtRow>('SELECT * FROM debts WHERE id = ?', [id]);
      if (!existing) {
        throw new Error(`Debt not found: ${id}`);
      }
      this.db.run('DELETE FROM debt_payments WHERE debt_id = ?', [id], { skipSave: true });
      this.db.run(
        `UPDATE debts
         SET paid_paise = 0, status = 'open', settled_at = NULL, updated_at = ?
         WHERE id = ?`,
        [nowIso(), id],
        { skipSave: true },
      );
    });
    return this.getDebtById(id);
  }

  settlePerson(input: SettlePersonInput): SettlePersonResult {
    const personName = normalizePersonName(input.personName);
    const date = input.date ? assertIsoDate(input.date, 'Settlement date') : todayIso();
    const notes = input.notes?.trim() ? input.notes.trim() : null;

    let settledCount = 0;
    let netAmountPaise = 0;
    let transactionId: string | null = null;

    this.db.transaction(() => {
      const openRows = this.db.all<DebtRow>(
        `SELECT * FROM debts
         WHERE status = 'open' AND LOWER(TRIM(person_name)) = LOWER(TRIM(?))`,
        [personName],
      );
      if (openRows.length === 0) {
        return;
      }

      const displayName = openRows[0].person_name;
      let owedToMe = 0;
      let iOwe = 0;
      for (const row of openRows) {
        const rem = Math.max(0, Number(row.amount_paise) - Number(row.paid_paise));
        if (row.direction === 'owed_to_me') owedToMe += rem;
        else iOwe += rem;
      }
      netAmountPaise = owedToMe - iOwe;

      let linkedAccountId: string | null = null;
      if (input.logToLedger && netAmountPaise !== 0) {
        linkedAccountId = this.resolveLedgerAccountId(input.accountId);
        const txType: 'expense' | 'income' = netAmountPaise > 0 ? 'income' : 'expense';
        const categoryId = this.resolveLedgerCategoryId(
          txType,
          input.categoryId,
          txType === 'income' ? 'cat_refund' : 'cat_personal_misc',
        );
        const txDesc =
          netAmountPaise > 0
            ? `Net settlement from ${displayName}`
            : `Net settlement to ${displayName}`;
        const tx = this.insertTransactionRow(
          {
            type: txType,
            amountPaise: Math.abs(netAmountPaise),
            date,
            description: txDesc,
            merchant: displayName,
            accountId: linkedAccountId,
            categoryId,
            notes,
          },
          true,
        );
        transactionId = tx.id;
      }

      const ts = nowIso();
      const paymentNote = notes ?? 'Net person settlement';
      for (const row of openRows) {
        const rem = Math.max(0, Number(row.amount_paise) - Number(row.paid_paise));
        if (rem > 0) {
          this.db.run(
            `INSERT INTO debt_payments (id, debt_id, amount_paise, date, account_id, transaction_id, notes, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [genId('dpay'), row.id, rem, date, linkedAccountId, transactionId, paymentNote, ts],
            { skipSave: true },
          );
        }
        this.db.run(
          `UPDATE debts
           SET paid_paise = amount_paise, status = 'settled', settled_at = ?, updated_at = ?
           WHERE id = ?`,
          [ts, ts, row.id],
          { skipSave: true },
        );
      }
      settledCount = openRows.length;
    });

    return {
      settledCount,
      netAmountPaise,
      transaction: transactionId ? this.getTransactionWithJoinsById(transactionId) : null,
    };
  }

  // ---- Settings & Onboarding ----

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

  // ---- Data Export / Import / Sample / Clear ----

  private loadSampleDataInternal(referenceDate: string = todayIso()): void {
    const sample = buildSampleDataset(referenceDate);

    // Clear existing transactional, recurring, debt & investment state while keeping settings intact
    this.db.run('DELETE FROM debt_payments', [], { skipSave: true });
    this.db.run('DELETE FROM debts', [], { skipSave: true });
    this.db.run('DELETE FROM transactions', [], { skipSave: true });
    this.db.run('DELETE FROM recurring_bills', [], { skipSave: true });
    this.db.run('DELETE FROM investments', [], { skipSave: true });

    // Ensure default categories exist so sample data FK references always succeed
    for (const cat of DEFAULT_CATEGORIES) {
      this.db.run(
        `INSERT OR IGNORE INTO categories (id, name, kind, color, icon, is_system, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [cat.id, cat.name, cat.kind, cat.color, cat.icon, cat.isSystem ? 1 : 0, cat.sortOrder],
        { skipSave: true },
      );
    }

    // Ensure default accounts exist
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
      this.insertTransactionRow(txn, true);
    }

    for (const holding of sample.holdings) {
      this.insertHoldingRow(holding, true);
    }

    for (const debt of sample.debts) {
      this.insertDebtRow(debt, true);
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
    const categories = this.listCategories();
    const transactions = this.db
      .all<TransactionRow>('SELECT * FROM transactions ORDER BY date DESC, created_at DESC')
      .map(mapTransaction);
    const recurringBills = this.db
      .all<RecurringRow>('SELECT * FROM recurring_bills ORDER BY next_due_date ASC')
      .map(mapRecurring);
    const investments = this.listHoldings();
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
    const rows = this.listTransactions(filter);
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
