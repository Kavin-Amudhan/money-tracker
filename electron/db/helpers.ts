import crypto from 'node:crypto';
import type {
  Account,
  AccountType,
  Category,
  CategoryKind,
  CreateHoldingInput,
  DebtDirection,
  DebtPayment,
  DebtRecord,
  DebtStatus,
  InvestmentAssetType,
  InvestmentHolding,
  RecurringBill,
  RecurringCadence,
  Transaction,
  TransactionType,
  TransactionWithJoins,
} from '../../src/shared/types';

export interface AccountRow {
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

export interface CategoryRow {
  id: string;
  name: string;
  kind: CategoryKind;
  color: string;
  icon: string;
  is_system: number;
  sort_order: number;
}

export interface TransactionRow {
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

export interface TransactionJoinRow extends TransactionRow {
  account_name: string;
  to_account_name: string | null;
  category_name: string | null;
  category_color: string | null;
  category_icon: string | null;
}

export interface RecurringRow {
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

export interface RecurringJoinRow extends RecurringRow {
  account_name: string;
  category_name: string;
  category_color: string;
}

export interface InvestmentRow {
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

export interface DebtRow {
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

export interface DebtJoinRow extends DebtRow {
  account_name: string | null;
}

export interface DebtPaymentRow {
  id: string;
  debt_id: string;
  amount_paise: number;
  date: string;
  account_id: string | null;
  transaction_id: string | null;
  notes: string | null;
  created_at: string;
}

export interface DebtPaymentJoinRow extends DebtPaymentRow {
  account_name: string | null;
}

export interface BackupDebt {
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

export interface BackupDebtPayment {
  id: string;
  debtId: string;
  amountPaise: number;
  date: string;
  accountId: string | null;
  transactionId: string | null;
  notes: string | null;
  createdAt: string;
}

export interface BackupPayload {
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

export const VALID_ASSET_TYPES = new Set<InvestmentAssetType>(['stock', 'mutual_fund', 'etf']);
export const VALID_DEBT_DIRECTIONS = new Set<DebtDirection>(['owed_to_me', 'i_owe']);
export const VALID_DEBT_STATUSES = new Set<DebtStatus>(['open', 'settled']);

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function nowIso(): string {
  return new Date().toISOString();
}

export function genId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  const fromUtc = Date.UTC(fy, fm - 1, fd);
  const toUtc = Date.UTC(ty, tm - 1, td);
  return Math.round((toUtc - fromUtc) / 86_400_000);
}

export function shiftMonth(yyyyMm: string, deltaMonths: number): string {
  const [y, m] = yyyyMm.split('-').map(Number);
  const totalMonths = y * 12 + (m - 1) + deltaMonths;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1;
  return `${targetYear}-${String(targetMonth).padStart(2, '0')}`;
}

export function escapeCsvField(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function assertIntegerPaise(value: unknown, label = 'Amount'): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value)) {
    throw new Error(`${label} must be a finite integer in paise`);
  }
  return value;
}

export function assertNonNegativeIntegerPaise(value: unknown, label: string): number {
  const n = assertIntegerPaise(value, label);
  if (n < 0) {
    throw new Error(`${label} cannot be negative`);
  }
  return n;
}

export function assertNonNegativeQuantity(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new Error('Quantity must be a finite non-negative number');
  }
  return value;
}

export function assertIsoDate(value: unknown, label = 'Date'): string {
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

export function assertNonEmpty(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${label} is required`);
  }
  return value.trim();
}

export function normalizeHoldingName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function normalizeHoldingCode(code: string | null | undefined): string | null {
  const cleaned = code?.trim().toUpperCase();
  return cleaned ? cleaned : null;
}

export function normalizePersonName(value: unknown): string {
  return assertNonEmpty(value, 'Person name').replace(/\s+/g, ' ');
}

export function validateAndNormalizeHoldingInput(input: CreateHoldingInput): {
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

export function mapAccount(row: AccountRow): Account {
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

export function mapCategory(row: CategoryRow): Category {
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

export function mapTransaction(row: TransactionRow): Transaction {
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

export function mapTransactionWithJoins(row: TransactionJoinRow): TransactionWithJoins {
  return {
    ...mapTransaction(row),
    accountName: row.account_name,
    toAccountName: row.to_account_name ?? null,
    categoryName: row.category_name ?? null,
    categoryColor: row.category_color ?? null,
    categoryIcon: row.category_icon ?? null,
  };
}

export function mapRecurring(row: RecurringRow): RecurringBill {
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

export function mapInvestment(row: InvestmentRow): InvestmentHolding {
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

export function mapDebtPayment(row: DebtPaymentJoinRow): DebtPayment {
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

export function mapDebtRecord(
  row: DebtJoinRow,
  payments: DebtPayment[],
  referenceDate: string,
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

export function mapBackupDebt(row: DebtRow): BackupDebt {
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

export function mapBackupDebtPayment(row: DebtPaymentRow): BackupDebtPayment {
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
