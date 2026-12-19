export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('upi_bank', 'cash', 'savings', 'card', 'wallet', 'other')),
  opening_balance_paise INTEGER NOT NULL DEFAULT 0,
  color TEXT NOT NULL,
  icon TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0,
  is_archived INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('expense', 'income')),
  color TEXT NOT NULL,
  icon TEXT NOT NULL,
  is_system INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS recurring_bills (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  amount_paise INTEGER NOT NULL,
  cadence TEXT NOT NULL CHECK (cadence IN ('weekly', 'monthly', 'yearly')),
  next_due_date TEXT NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  notes TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  last_paid_date TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('expense', 'income', 'transfer', 'adjustment')),
  amount_paise INTEGER NOT NULL,
  date TEXT NOT NULL,
  description TEXT NOT NULL,
  merchant TEXT,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  to_account_id TEXT REFERENCES accounts(id) ON DELETE RESTRICT,
  category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  recurring_id TEXT REFERENCES recurring_bills(id) ON DELETE SET NULL,
  notes TEXT,
  raw_input TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS investments (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  asset_type TEXT NOT NULL CHECK (asset_type IN ('stock', 'mutual_fund', 'etf')),
  symbol TEXT,
  isin TEXT,
  quantity REAL NOT NULL DEFAULT 0,
  avg_buy_price_paise INTEGER NOT NULL DEFAULT 0,
  current_price_paise INTEGER NOT NULL DEFAULT 0,
  invested_paise INTEGER NOT NULL DEFAULT 0,
  current_value_paise INTEGER NOT NULL DEFAULT 0,
  day_change_pct REAL,
  price_updated_at TEXT,
  source TEXT NOT NULL DEFAULT 'groww',
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS debts (
  id TEXT PRIMARY KEY,
  person_name TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('owed_to_me', 'i_owe')),
  amount_paise INTEGER NOT NULL,
  paid_paise INTEGER NOT NULL DEFAULT 0,
  date TEXT NOT NULL,
  due_date TEXT,
  description TEXT NOT NULL,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'settled')),
  account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  transaction_id TEXT REFERENCES transactions(id) ON DELETE SET NULL,
  settled_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS debt_payments (
  id TEXT PRIMARY KEY,
  debt_id TEXT NOT NULL REFERENCES debts(id) ON DELETE CASCADE,
  amount_paise INTEGER NOT NULL,
  date TEXT NOT NULL,
  account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
  transaction_id TEXT REFERENCES transactions(id) ON DELETE SET NULL,
  notes TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(date DESC);
CREATE INDEX IF NOT EXISTS idx_transactions_account ON transactions(account_id);
CREATE INDEX IF NOT EXISTS idx_transactions_to_account ON transactions(to_account_id);
CREATE INDEX IF NOT EXISTS idx_transactions_category ON transactions(category_id);
CREATE INDEX IF NOT EXISTS idx_transactions_type ON transactions(type);
CREATE INDEX IF NOT EXISTS idx_recurring_next_due ON recurring_bills(next_due_date);
CREATE INDEX IF NOT EXISTS idx_investments_asset_type ON investments(asset_type);
CREATE INDEX IF NOT EXISTS idx_debts_status ON debts(status);
CREATE INDEX IF NOT EXISTS idx_debts_person ON debts(person_name);
CREATE INDEX IF NOT EXISTS idx_debt_payments_debt ON debt_payments(debt_id);
`;

export interface SeedAccountDef {
  id: string;
  name: string;
  type: 'upi_bank' | 'cash' | 'savings' | 'card' | 'wallet' | 'other';
  openingBalancePaise: number;
  color: string;
  icon: string;
  isDefault: boolean;
  sortOrder: number;
}

export interface SeedCategoryDef {
  id: string;
  name: string;
  kind: 'expense' | 'income';
  color: string;
  icon: string;
  isSystem: boolean;
  sortOrder: number;
}

export const DEFAULT_ACCOUNTS: SeedAccountDef[] = [
  {
    id: 'acc_upi_bank',
    name: 'UPI / Bank',
    type: 'upi_bank',
    openingBalancePaise: 0,
    color: '#38bdf8',
    icon: 'landmark',
    isDefault: true,
    sortOrder: 1,
  },
  {
    id: 'acc_cash',
    name: 'Cash',
    type: 'cash',
    openingBalancePaise: 0,
    color: '#10b981',
    icon: 'banknote',
    isDefault: false,
    sortOrder: 2,
  },
];

export const DEFAULT_CATEGORIES: SeedCategoryDef[] = [
  {
    id: 'cat_food',
    name: 'Food & Dining',
    kind: 'expense',
    color: '#f97316',
    icon: 'utensils',
    isSystem: true,
    sortOrder: 1,
  },
  {
    id: 'cat_transport',
    name: 'Transport & Commute',
    kind: 'expense',
    color: '#38bdf8',
    icon: 'train',
    isSystem: true,
    sortOrder: 2,
  },
  {
    id: 'cat_groceries',
    name: 'Groceries',
    kind: 'expense',
    color: '#22c55e',
    icon: 'shopping-basket',
    isSystem: true,
    sortOrder: 3,
  },
  {
    id: 'cat_bills',
    name: 'Bills & Subscriptions',
    kind: 'expense',
    color: '#a855f7',
    icon: 'receipt',
    isSystem: true,
    sortOrder: 4,
  },
  {
    id: 'cat_shopping',
    name: 'Shopping',
    kind: 'expense',
    color: '#ec4899',
    icon: 'shopping-bag',
    isSystem: true,
    sortOrder: 5,
  },
  {
    id: 'cat_entertainment',
    name: 'Entertainment',
    kind: 'expense',
    color: '#eab308',
    icon: 'film',
    isSystem: true,
    sortOrder: 6,
  },
  {
    id: 'cat_health',
    name: 'Health',
    kind: 'expense',
    color: '#ef4444',
    icon: 'heart-pulse',
    isSystem: true,
    sortOrder: 7,
  },
  {
    id: 'cat_personal_misc',
    name: 'Personal & Misc',
    kind: 'expense',
    color: '#71717a',
    icon: 'package',
    isSystem: true,
    sortOrder: 8,
  },
  {
    id: 'cat_allowance',
    name: 'Allowance & Family',
    kind: 'income',
    color: '#10b981',
    icon: 'hand-coins',
    isSystem: true,
    sortOrder: 9,
  },
  {
    id: 'cat_salary',
    name: 'Salary & Stipend',
    kind: 'income',
    color: '#14b8a6',
    icon: 'briefcase',
    isSystem: true,
    sortOrder: 10,
  },
  {
    id: 'cat_refund',
    name: 'Refund & Cashback',
    kind: 'income',
    color: '#06b6d4',
    icon: 'rotate-ccw',
    isSystem: true,
    sortOrder: 11,
  },
  {
    id: 'cat_other_income',
    name: 'Other Income',
    kind: 'income',
    color: '#84cc16',
    icon: 'coins',
    isSystem: true,
    sortOrder: 12,
  },
];

export const DEFAULT_SETTINGS: Record<string, string> = {
  currencyCode: 'INR',
  currencySymbol: '₹',
  locale: 'en-IN',
  theme: 'dark',
  aiProvider: 'gemini',
  geminiModel: 'gemini-3.5-flash-lite',
  geminiApiKeyEnc: '',
  openAiBaseUrl: 'https://api.openai.com/v1',
  openAiModel: 'gpt-4o-mini',
  openAiApiKeyEnc: '',
  ollamaBaseUrl: 'http://127.0.0.1:11434',
  ollamaModel: 'llama3.2',
  onboardingCompleted: 'false',
  enableDebts: 'true',
};
