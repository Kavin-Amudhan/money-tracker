import type {
  AccountWithBalance,
  AiTestResult,
  AppSettings,
  Category,
  CreateAccountInput,
  CreateCategoryInput,
  CreateDebtInput,
  CreateHoldingInput,
  CreateRecurringInput,
  CreateTransactionInput,
  DbInfo,
  DebtPayment,
  DebtRecord,
  FileActionResult,
  ImportHoldingsInput,
  InvestmentHolding,
  OnboardingInput,
  OverviewStats,
  ParseHoldingsResult,
  ParseResult,
  PayRecurringInput,
  PriceRefreshResult,
  ReconcileAccountInput,
  RecordDebtPaymentInput,
  RecurringBillWithJoins,
  ScreenshotImageInput,
  SettlePersonInput,
  SettlePersonResult,
  TransactionFilter,
  TransactionWithJoins,
  UpdateAccountInput,
  UpdateCategoryInput,
  UpdateDebtInput,
  UpdateHoldingInput,
  UpdateRecurringInput,
  UpdateSettingsInput,
  UpdateTransactionInput,
} from './types';

export const IPC_CHANNELS = {
  accounts: {
    list: 'cashtrack:accounts:list',
    create: 'cashtrack:accounts:create',
    update: 'cashtrack:accounts:update',
    archive: 'cashtrack:accounts:archive',
    reconcile: 'cashtrack:accounts:reconcile',
  },
  categories: {
    list: 'cashtrack:categories:list',
    create: 'cashtrack:categories:create',
    update: 'cashtrack:categories:update',
    delete: 'cashtrack:categories:delete',
  },
  transactions: {
    list: 'cashtrack:transactions:list',
    create: 'cashtrack:transactions:create',
    createBatch: 'cashtrack:transactions:createBatch',
    update: 'cashtrack:transactions:update',
    delete: 'cashtrack:transactions:delete',
    deleteBatch: 'cashtrack:transactions:deleteBatch',
  },
  recurring: {
    list: 'cashtrack:recurring:list',
    create: 'cashtrack:recurring:create',
    update: 'cashtrack:recurring:update',
    delete: 'cashtrack:recurring:delete',
    logPaid: 'cashtrack:recurring:logPaid',
  },
  analytics: {
    getOverview: 'cashtrack:analytics:getOverview',
  },
  ai: {
    parse: 'cashtrack:ai:parse',
    testConnection: 'cashtrack:ai:testConnection',
  },
  settings: {
    get: 'cashtrack:settings:get',
    update: 'cashtrack:settings:update',
    completeOnboarding: 'cashtrack:settings:completeOnboarding',
  },
  data: {
    exportJson: 'cashtrack:data:exportJson',
    importJson: 'cashtrack:data:importJson',
    exportCsv: 'cashtrack:data:exportCsv',
    loadSampleData: 'cashtrack:data:loadSampleData',
    clearAllData: 'cashtrack:data:clearAllData',
    getDbInfo: 'cashtrack:data:getDbInfo',
    openDbFolder: 'cashtrack:data:openDbFolder',
  },
  INVESTMENTS_LIST: 'investments:list',
  INVESTMENTS_CREATE: 'investments:create',
  INVESTMENTS_UPDATE: 'investments:update',
  INVESTMENTS_DELETE: 'investments:delete',
  INVESTMENTS_IMPORT_BATCH: 'investments:importBatch',
  INVESTMENTS_PARSE_PASTE: 'investments:parsePaste',
  INVESTMENTS_PARSE_SCREENSHOT: 'investments:parseScreenshot',
  INVESTMENTS_REFRESH_PRICES: 'investments:refreshPrices',
  investments: {
    list: 'investments:list',
    create: 'investments:create',
    update: 'investments:update',
    delete: 'investments:delete',
    importBatch: 'investments:importBatch',
    parsePaste: 'investments:parsePaste',
    parseScreenshot: 'investments:parseScreenshot',
    refreshPrices: 'investments:refreshPrices',
  },
  debts: {
    list: 'cashtrack:debts:list',
    create: 'cashtrack:debts:create',
    update: 'cashtrack:debts:update',
    delete: 'cashtrack:debts:delete',
    recordPayment: 'cashtrack:debts:recordPayment',
    deletePayment: 'cashtrack:debts:deletePayment',
    reopen: 'cashtrack:debts:reopen',
    settlePerson: 'cashtrack:debts:settlePerson',
  },
} as const;

export interface CashTrackApi {
  accounts: {
    list(includeArchived?: boolean): Promise<AccountWithBalance[]>;
    create(input: CreateAccountInput): Promise<AccountWithBalance>;
    update(input: UpdateAccountInput): Promise<AccountWithBalance>;
    archive(id: string, isArchived?: boolean): Promise<void>;
    reconcile(input: ReconcileAccountInput): Promise<TransactionWithJoins | null>;
  };
  categories: {
    list(): Promise<Category[]>;
    create(input: CreateCategoryInput): Promise<Category>;
    update(input: UpdateCategoryInput): Promise<Category>;
    delete(id: string): Promise<void>;
  };
  transactions: {
    list(filter?: TransactionFilter): Promise<TransactionWithJoins[]>;
    create(input: CreateTransactionInput): Promise<TransactionWithJoins>;
    createBatch(inputs: CreateTransactionInput[]): Promise<TransactionWithJoins[]>;
    update(input: UpdateTransactionInput): Promise<TransactionWithJoins>;
    delete(id: string): Promise<void>;
    deleteBatch(ids: string[]): Promise<void>;
  };
  recurring: {
    list(): Promise<RecurringBillWithJoins[]>;
    create(input: CreateRecurringInput): Promise<RecurringBillWithJoins>;
    update(input: UpdateRecurringInput): Promise<RecurringBillWithJoins>;
    delete(id: string): Promise<void>;
    logPaid(
      input: PayRecurringInput
    ): Promise<{ bill: RecurringBillWithJoins; transaction: TransactionWithJoins }>;
  };
  analytics: {
    getOverview(referenceDate?: string): Promise<OverviewStats>;
  };
  ai: {
    parse(text: string, referenceDate?: string): Promise<ParseResult>;
    testConnection(overrideConfig?: Partial<UpdateSettingsInput>): Promise<AiTestResult>;
  };
  settings: {
    get(): Promise<AppSettings>;
    update(input: UpdateSettingsInput): Promise<AppSettings>;
    completeOnboarding(input: OnboardingInput): Promise<AppSettings>;
  };
  data: {
    exportJson(): Promise<FileActionResult>;
    importJson(): Promise<FileActionResult>;
    exportCsv(filter?: TransactionFilter): Promise<FileActionResult>;
    loadSampleData(): Promise<FileActionResult>;
    clearAllData(): Promise<FileActionResult>;
    getDbInfo(): Promise<DbInfo>;
    openDbFolder(): Promise<FileActionResult>;
  };
  investments: {
    list: () => Promise<InvestmentHolding[]>;
    create: (input: CreateHoldingInput) => Promise<InvestmentHolding>;
    update: (input: UpdateHoldingInput) => Promise<InvestmentHolding>;
    delete: (id: string) => Promise<void>;
    importBatch: (input: ImportHoldingsInput) => Promise<InvestmentHolding[]>;
    parsePaste: (text: string) => Promise<ParseHoldingsResult>;
    parseScreenshot: (images: ScreenshotImageInput[]) => Promise<ParseHoldingsResult>;
    refreshPrices: (ids?: string[]) => Promise<PriceRefreshResult>;
  };
  debts: {
    list: () => Promise<DebtRecord[]>;
    create: (
      input: CreateDebtInput
    ) => Promise<{ debt: DebtRecord; transaction: TransactionWithJoins | null }>;
    update: (input: UpdateDebtInput) => Promise<DebtRecord>;
    delete: (id: string) => Promise<void>;
    recordPayment: (
      input: RecordDebtPaymentInput
    ) => Promise<{ debt: DebtRecord; payment: DebtPayment; transaction: TransactionWithJoins | null }>;
    deletePayment: (paymentId: string) => Promise<DebtRecord>;
    reopen: (id: string) => Promise<DebtRecord>;
    settlePerson: (input: SettlePersonInput) => Promise<SettlePersonResult>;
  };
}
