export type AccountType = 'upi_bank' | 'cash' | 'savings' | 'card' | 'wallet' | 'other';
export type CategoryKind = 'expense' | 'income';
export type TransactionType = 'expense' | 'income' | 'transfer' | 'adjustment';
export type RecurringCadence = 'weekly' | 'monthly' | 'yearly';
export type AiProviderType = 'gemini' | 'openai_compat' | 'ollama' | 'offline';
export type ThemeMode = 'dark' | 'light';
export type NavTab = 'overview' | 'ledger' | 'accounts' | 'subscriptions' | 'debts' | 'settings' | 'investments';
export type InvestmentAssetType = 'stock' | 'mutual_fund' | 'etf';
export type DebtDirection = 'owed_to_me' | 'i_owe';
export type DebtStatus = 'open' | 'settled';

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  openingBalancePaise: number;
  color: string;
  icon: string;
  isDefault: boolean;
  isArchived: boolean;
  sortOrder: number;
  createdAt: string;
}

export interface AccountWithBalance extends Account {
  currentBalancePaise: number;
  monthInflowPaise: number;
  monthOutflowPaise: number;
}

export interface Category {
  id: string;
  name: string;
  kind: CategoryKind;
  color: string;
  icon: string;
  isSystem: boolean;
  sortOrder: number;
}

export interface Transaction {
  id: string;
  type: TransactionType;
  amountPaise: number;
  date: string;
  description: string;
  merchant: string | null;
  accountId: string;
  toAccountId: string | null;
  categoryId: string | null;
  recurringId: string | null;
  notes: string | null;
  rawInput: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TransactionWithJoins extends Transaction {
  accountName: string;
  toAccountName: string | null;
  categoryName: string | null;
  categoryColor: string | null;
  categoryIcon: string | null;
}

export interface RecurringBill {
  id: string;
  name: string;
  amountPaise: number;
  cadence: RecurringCadence;
  nextDueDate: string;
  accountId: string;
  categoryId: string;
  notes: string | null;
  isActive: boolean;
  lastPaidDate: string | null;
  createdAt: string;
}

export interface RecurringBillWithJoins extends RecurringBill {
  accountName: string;
  categoryName: string;
  categoryColor: string;
  daysUntilDue: number;
}

export interface AppSettings {
  currencyCode: string;
  currencySymbol: string;
  locale: string;
  theme: ThemeMode;
  aiProvider: AiProviderType;
  geminiModel: string;
  hasGeminiKey: boolean;
  openAiBaseUrl: string;
  openAiModel: string;
  hasOpenAiKey: boolean;
  ollamaBaseUrl: string;
  ollamaModel: string;
  onboardingCompleted: boolean;
  enableDebts: boolean;
}

export interface UpdateSettingsInput {
  currencyCode?: string;
  currencySymbol?: string;
  locale?: string;
  theme?: ThemeMode;
  aiProvider?: AiProviderType;
  geminiModel?: string;
  geminiApiKey?: string;
  openAiBaseUrl?: string;
  openAiModel?: string;
  openAiApiKey?: string;
  ollamaBaseUrl?: string;
  ollamaModel?: string;
  onboardingCompleted?: boolean;
  enableDebts?: boolean;
}

export interface AiRuntimeConfig {
  provider: AiProviderType;
  geminiApiKey: string;
  geminiModel: string;
  openAiBaseUrl: string;
  openAiApiKey: string;
  openAiModel: string;
  ollamaBaseUrl: string;
  ollamaModel: string;
}

export interface ParsedDraftTransaction {
  tempId: string;
  type: 'expense' | 'income' | 'transfer';
  amountPaise: number;
  date: string;
  description: string;
  merchant: string | null;
  accountId: string;
  toAccountId: string | null;
  categoryId: string | null;
  notes: string | null;
  confidence: 'high' | 'medium' | 'low';
  rawSnippet: string;
}

export interface ParseResult {
  items: ParsedDraftTransaction[];
  providerUsed: AiProviderType;
  usedFallback: boolean;
  warning?: string;
}

export interface AiTestResult {
  ok: boolean;
  provider: AiProviderType;
  latencyMs: number;
  message: string;
}

export interface OverviewStats {
  totalBalancePaise: number;
  upcomingBills30dPaise: number;
  upcomingBillsCount: number;
  netAfterBillsPaise: number;
  monthSpentPaise: number;
  prevMonthSpentPaise: number;
  monthIncomePaise: number;
  avgDaily7dPaise: number;
  avgDaily30dPaise: number;
  dailyTrend: Array<{ date: string; spentPaise: number; incomePaise: number }>;
  monthlyTrend: Array<{ month: string; label: string; spentPaise: number; incomePaise: number }>;
  categoryBreakdown: Array<{
    categoryId: string;
    name: string;
    color: string;
    totalPaise: number;
    count: number;
    percentage: number;
  }>;
  investmentsValuePaise: number;
  investmentsInvestedPaise: number;
  investmentsPnlPaise: number;
  investmentsCount: number;
  netWorthPaise: number;
  debtsOwedToMePaise: number;
  debtsIOwePaise: number;
  debtsNetPaise: number;
  debtsOpenCount: number;
  debtsPeopleCount: number;
}

export interface TransactionFilter {
  search?: string;
  type?: TransactionType | 'all';
  accountId?: string;
  categoryId?: string;
  startDate?: string;
  endDate?: string;
  limit?: number;
  offset?: number;
}

export interface CreateAccountInput {
  name: string;
  type: AccountType;
  openingBalancePaise: number;
  color: string;
  icon: string;
  isDefault?: boolean;
}

export interface UpdateAccountInput {
  id: string;
  name?: string;
  type?: AccountType;
  openingBalancePaise?: number;
  color?: string;
  icon?: string;
  isDefault?: boolean;
  isArchived?: boolean;
}

export interface ReconcileAccountInput {
  accountId: string;
  actualBalancePaise: number;
  date?: string;
  notes?: string;
}

export interface CreateCategoryInput {
  name: string;
  kind: CategoryKind;
  color: string;
  icon: string;
}

export interface UpdateCategoryInput {
  id: string;
  name?: string;
  color?: string;
  icon?: string;
}

export interface CreateTransactionInput {
  type: TransactionType;
  amountPaise: number;
  date: string;
  description: string;
  merchant?: string | null;
  accountId: string;
  toAccountId?: string | null;
  categoryId?: string | null;
  recurringId?: string | null;
  notes?: string | null;
  rawInput?: string | null;
}

export interface UpdateTransactionInput extends Partial<CreateTransactionInput> {
  id: string;
}

export interface CreateRecurringInput {
  name: string;
  amountPaise: number;
  cadence: RecurringCadence;
  nextDueDate: string;
  accountId: string;
  categoryId: string;
  notes?: string | null;
}

export interface UpdateRecurringInput extends Partial<CreateRecurringInput> {
  id: string;
  isActive?: boolean;
}

export interface PayRecurringInput {
  id: string;
  paidDate?: string;
  amountPaise?: number;
  accountId?: string;
}

export interface OnboardingInput {
  upiBalancePaise: number;
  cashBalancePaise: number;
  geminiApiKey?: string;
  aiProvider?: AiProviderType;
  loadSampleData?: boolean;
}

export interface DbInfo {
  dbPath: string;
  sizeBytes: number;
  transactionCount: number;
  accountCount: number;
  holdingCount: number;
  debtCount: number;
}

export interface FileActionResult {
  canceled?: boolean;
  filePath?: string;
  message: string;
}

export interface InvestmentHolding {
  id: string;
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
  priceUpdatedAt: string | null;
  source: string;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateHoldingInput {
  name: string;
  assetType: InvestmentAssetType;
  symbol?: string | null;
  isin?: string | null;
  quantity: number;
  avgBuyPricePaise: number;
  currentPricePaise: number;
  investedPaise: number;
  currentValuePaise: number;
  dayChangePct?: number | null;
  notes?: string | null;
}

export interface UpdateHoldingInput extends Partial<CreateHoldingInput> {
  id: string;
}

export interface ParsedDraftHolding {
  tempId: string;
  name: string;
  assetType: InvestmentAssetType;
  symbol: string | null;
  isin: string | null;
  quantity: number;
  avgBuyPricePaise: number;
  currentPricePaise: number;
  investedPaise: number;
  currentValuePaise: number;
  dayChangePct?: number | null;
  confidence: 'high' | 'medium' | 'low';
  rawSnippet: string;
}

export interface ScreenshotImageInput {
  dataUrl: string; // data:image/png;base64,...
  mimeType: string; // image/png, image/jpeg, image/webp
  name?: string;
}

export interface ParseHoldingsResult {
  items: ParsedDraftHolding[];
  providerUsed: AiProviderType;
  usedFallback: boolean;
  warning?: string;
}

export interface ImportHoldingsInput {
  mode: 'merge' | 'replace';
  items: CreateHoldingInput[];
}

export interface PriceRefreshItemResult {
  id: string;
  name: string;
  ok: boolean;
  symbol: string | null;
  pricePaise: number | null;
  dayChangePct: number | null;
  message: string;
}

export interface PriceRefreshResult {
  updatedCount: number;
  failedCount: number;
  skippedCount: number;
  results: PriceRefreshItemResult[];
}

export interface DebtPayment {
  id: string;
  debtId: string;
  amountPaise: number;
  date: string;
  accountId: string | null;
  accountName: string | null;
  transactionId: string | null;
  notes: string | null;
  createdAt: string;
}

export interface DebtRecord {
  id: string;
  personName: string;
  direction: DebtDirection;
  amountPaise: number;
  paidPaise: number;
  remainingPaise: number;
  date: string;
  dueDate: string | null;
  daysUntilDue: number | null;
  description: string;
  notes: string | null;
  status: DebtStatus;
  accountId: string | null;
  accountName: string | null;
  transactionId: string | null;
  settledAt: string | null;
  createdAt: string;
  updatedAt: string;
  payments: DebtPayment[];
}

export interface CreateDebtInput {
  personName: string;
  direction: DebtDirection;
  amountPaise: number;
  date: string;
  dueDate?: string | null;
  description: string;
  notes?: string | null;
  logToLedger?: boolean;
  accountId?: string | null;
  categoryId?: string | null;
}

export interface UpdateDebtInput {
  id: string;
  personName?: string;
  direction?: DebtDirection;
  amountPaise?: number;
  date?: string;
  dueDate?: string | null;
  description?: string;
  notes?: string | null;
}

export interface RecordDebtPaymentInput {
  debtId: string;
  amountPaise: number;
  date?: string;
  notes?: string | null;
  logToLedger?: boolean;
  accountId?: string | null;
  categoryId?: string | null;
}

export interface SettlePersonInput {
  personName: string;
  date?: string;
  notes?: string | null;
  logToLedger?: boolean;
  accountId?: string | null;
  categoryId?: string | null;
}

export interface SettlePersonResult {
  settledCount: number;
  netAmountPaise: number;
  transaction: TransactionWithJoins | null;
}
