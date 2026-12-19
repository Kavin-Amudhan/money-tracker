import type {
  Account,
  AccountWithBalance,
  AiRuntimeConfig,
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
  ImportHoldingsInput,
  InvestmentHolding,
  OnboardingInput,
  OverviewStats,
  PayRecurringInput,
  ReconcileAccountInput,
  RecordDebtPaymentInput,
  RecurringBillWithJoins,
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
} from '../../src/shared/types';
import { CashTrackDb } from './database';
import { AccountsRepo } from './repos/accountsRepo';
import { AnalyticsRepo } from './repos/analyticsRepo';
import { DebtsRepo } from './repos/debtsRepo';
import { InvestmentsRepo } from './repos/investmentsRepo';
import { SettingsBackupRepo } from './repos/settingsBackupRepo';
import { TransactionsRepo } from './repos/transactionsRepo';

/**
 * Unified repository facade composing focused domain repositories.
 */
export class CashTrackRepository {
  private readonly transactionsRepo: TransactionsRepo;
  private readonly accountsRepo: AccountsRepo;
  private readonly analyticsRepo: AnalyticsRepo;
  private readonly investmentsRepo: InvestmentsRepo;
  private readonly debtsRepo: DebtsRepo;
  private readonly settingsBackupRepo: SettingsBackupRepo;

  constructor(db: CashTrackDb) {
    this.transactionsRepo = new TransactionsRepo(db);
    this.accountsRepo = new AccountsRepo(db, this.transactionsRepo);
    this.analyticsRepo = new AnalyticsRepo(db, this.accountsRepo);
    this.investmentsRepo = new InvestmentsRepo(db);
    this.debtsRepo = new DebtsRepo(db, this.accountsRepo, this.transactionsRepo);
    this.settingsBackupRepo = new SettingsBackupRepo(
      db,
      this.accountsRepo,
      this.transactionsRepo,
      this.investmentsRepo,
      this.debtsRepo,
    );
  }

  seedDefaults(): void {
    this.settingsBackupRepo.seedDefaults();
  }

  // ---- Accounts & Categories ----

  listAccounts(includeArchived = false, referenceDate?: string): AccountWithBalance[] {
    return this.accountsRepo.listAccounts(includeArchived, referenceDate);
  }

  getAccountById(id: string): Account | null {
    return this.accountsRepo.getAccountById(id);
  }

  getAccountWithBalanceById(id: string, referenceDate?: string): AccountWithBalance {
    return this.accountsRepo.getAccountWithBalanceById(id, referenceDate);
  }

  getAccountCurrentBalance(accountId: string): number {
    return this.accountsRepo.getAccountCurrentBalance(accountId);
  }

  createAccount(input: CreateAccountInput): AccountWithBalance {
    return this.accountsRepo.createAccount(input);
  }

  updateAccount(input: UpdateAccountInput): AccountWithBalance {
    return this.accountsRepo.updateAccount(input);
  }

  archiveAccount(id: string, isArchived = true): void {
    this.accountsRepo.archiveAccount(id, isArchived);
  }

  reconcileAccount(input: ReconcileAccountInput): TransactionWithJoins | null {
    return this.accountsRepo.reconcileAccount(input);
  }

  listCategories(): Category[] {
    return this.accountsRepo.listCategories();
  }

  createCategory(input: CreateCategoryInput): Category {
    return this.accountsRepo.createCategory(input);
  }

  updateCategory(input: UpdateCategoryInput): Category {
    return this.accountsRepo.updateCategory(input);
  }

  deleteCategory(id: string): void {
    this.accountsRepo.deleteCategory(id);
  }

  // ---- Transactions & Recurring Bills ----

  listTransactions(filter?: TransactionFilter): TransactionWithJoins[] {
    return this.transactionsRepo.listTransactions(filter);
  }

  getTransactionWithJoinsById(id: string): TransactionWithJoins {
    return this.transactionsRepo.getTransactionWithJoinsById(id);
  }

  createTransaction(input: CreateTransactionInput): TransactionWithJoins {
    return this.transactionsRepo.createTransaction(input);
  }

  createTransactionsBatch(inputs: CreateTransactionInput[]): TransactionWithJoins[] {
    return this.transactionsRepo.createTransactionsBatch(inputs);
  }

  updateTransaction(input: UpdateTransactionInput): TransactionWithJoins {
    return this.transactionsRepo.updateTransaction(input);
  }

  deleteTransaction(id: string): void {
    this.transactionsRepo.deleteTransaction(id);
  }

  deleteTransactionsBatch(ids: string[]): void {
    this.transactionsRepo.deleteTransactionsBatch(ids);
  }

  listRecurringBills(referenceDate?: string): RecurringBillWithJoins[] {
    return this.transactionsRepo.listRecurringBills(referenceDate);
  }

  getRecurringBillWithJoinsById(id: string, referenceDate?: string): RecurringBillWithJoins {
    return this.transactionsRepo.getRecurringBillWithJoinsById(id, referenceDate);
  }

  createRecurringBill(input: CreateRecurringInput): RecurringBillWithJoins {
    return this.transactionsRepo.createRecurringBill(input);
  }

  updateRecurringBill(input: UpdateRecurringInput): RecurringBillWithJoins {
    return this.transactionsRepo.updateRecurringBill(input);
  }

  deleteRecurringBill(id: string): void {
    this.transactionsRepo.deleteRecurringBill(id);
  }

  logRecurringPaid(input: PayRecurringInput): { transaction: TransactionWithJoins; bill: RecurringBillWithJoins } {
    return this.transactionsRepo.logRecurringPaid(input);
  }

  // ---- Analytics ----

  getOverview(referenceDate?: string): OverviewStats {
    return this.analyticsRepo.getOverview(referenceDate);
  }

  // ---- Investments (Groww Holdings) ----

  listHoldings(): InvestmentHolding[] {
    return this.investmentsRepo.listHoldings();
  }

  getHoldingById(id: string): InvestmentHolding {
    return this.investmentsRepo.getHoldingById(id);
  }

  createHolding(input: CreateHoldingInput): InvestmentHolding {
    return this.investmentsRepo.createHolding(input);
  }

  updateHolding(input: UpdateHoldingInput): InvestmentHolding {
    return this.investmentsRepo.updateHolding(input);
  }

  deleteHolding(id: string): void {
    this.investmentsRepo.deleteHolding(id);
  }

  importHoldingsBatch(input: ImportHoldingsInput): InvestmentHolding[] {
    return this.investmentsRepo.importHoldingsBatch(input);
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
    this.investmentsRepo.applyHoldingPriceUpdates(updates);
  }

  // ---- Debts & IOUs ----

  listDebts(referenceDate?: string): DebtRecord[] {
    return this.debtsRepo.listDebts(referenceDate);
  }

  getDebtById(id: string, referenceDate?: string): DebtRecord {
    return this.debtsRepo.getDebtById(id, referenceDate);
  }

  createDebt(input: CreateDebtInput): { debt: DebtRecord; transaction: TransactionWithJoins | null } {
    return this.debtsRepo.createDebt(input);
  }

  updateDebt(input: UpdateDebtInput): DebtRecord {
    return this.debtsRepo.updateDebt(input);
  }

  deleteDebt(id: string): void {
    this.debtsRepo.deleteDebt(id);
  }

  recordDebtPayment(
    input: RecordDebtPaymentInput,
  ): { debt: DebtRecord; payment: DebtPayment; transaction: TransactionWithJoins | null } {
    return this.debtsRepo.recordDebtPayment(input);
  }

  deleteDebtPayment(paymentId: string): DebtRecord {
    return this.debtsRepo.deleteDebtPayment(paymentId);
  }

  reopenDebt(id: string): DebtRecord {
    return this.debtsRepo.reopenDebt(id);
  }

  settlePerson(input: SettlePersonInput): SettlePersonResult {
    return this.debtsRepo.settlePerson(input);
  }

  // ---- Settings, Onboarding & Backups ----

  getSettings(): AppSettings {
    return this.settingsBackupRepo.getSettings();
  }

  getAiRuntimeConfig(): AiRuntimeConfig {
    return this.settingsBackupRepo.getAiRuntimeConfig();
  }

  updateSettings(input: UpdateSettingsInput): AppSettings {
    return this.settingsBackupRepo.updateSettings(input);
  }

  completeOnboarding(input: OnboardingInput): AppSettings {
    return this.settingsBackupRepo.completeOnboarding(input);
  }

  loadSampleData(referenceDate?: string): void {
    this.settingsBackupRepo.loadSampleData(referenceDate);
  }

  clearAllData(): void {
    this.settingsBackupRepo.clearAllData();
  }

  exportToJsonString(): string {
    return this.settingsBackupRepo.exportToJsonString();
  }

  importFromJsonString(jsonStr: string): {
    accountsCount: number;
    categoriesCount: number;
    transactionsCount: number;
    recurringCount: number;
    investmentsCount: number;
    debtsCount: number;
  } {
    return this.settingsBackupRepo.importFromJsonString(jsonStr);
  }

  exportToCsvString(filter?: TransactionFilter): string {
    return this.settingsBackupRepo.exportToCsvString(filter);
  }

  getDbInfo(): DbInfo {
    return this.settingsBackupRepo.getDbInfo();
  }
}
