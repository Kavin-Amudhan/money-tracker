import fs from 'node:fs';
import path from 'node:path';
import { BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { todayIso } from '../../src/shared/format';
import { IPC_CHANNELS } from '../../src/shared/ipc';
import type {
  AiRuntimeConfig,
  CreateAccountInput,
  CreateCategoryInput,
  CreateDebtInput,
  CreateHoldingInput,
  CreateRecurringInput,
  CreateTransactionInput,
  ImportHoldingsInput,
  OnboardingInput,
  PayRecurringInput,
  ReconcileAccountInput,
  RecordDebtPaymentInput,
  ScreenshotImageInput,
  SettlePersonInput,
  ThemeMode,
  TransactionFilter,
  UpdateAccountInput,
  UpdateCategoryInput,
  UpdateDebtInput,
  UpdateHoldingInput,
  UpdateRecurringInput,
  UpdateSettingsInput,
  UpdateTransactionInput,
} from '../../src/shared/types';
import { parseNaturalInput, testAiConnection } from '../ai/parserService';
import { parseHoldingsPaste, parseHoldingsScreenshots } from '../investments/pasteParser';
import { refreshHoldingPrices } from '../investments/priceService';
import { CashTrackRepository } from '../db/repositories';

export interface RegisterIpcOptions {
  onThemeChanged?: (theme: ThemeMode) => void;
}

export function registerIpcHandlers(repo: CashTrackRepository, options?: RegisterIpcOptions): void {
  // Accounts
  ipcMain.handle(IPC_CHANNELS.accounts.list, (_event, includeArchived?: boolean) => {
    return repo.listAccounts(Boolean(includeArchived));
  });
  ipcMain.handle(IPC_CHANNELS.accounts.create, (_event, input: CreateAccountInput) => {
    return repo.createAccount(input);
  });
  ipcMain.handle(IPC_CHANNELS.accounts.update, (_event, input: UpdateAccountInput) => {
    return repo.updateAccount(input);
  });
  ipcMain.handle(IPC_CHANNELS.accounts.archive, (_event, id: string, isArchived = true) => {
    repo.archiveAccount(id, isArchived);
  });
  ipcMain.handle(IPC_CHANNELS.accounts.reconcile, (_event, input: ReconcileAccountInput) => {
    return repo.reconcileAccount(input);
  });

  // Categories
  ipcMain.handle(IPC_CHANNELS.categories.list, () => {
    return repo.listCategories();
  });
  ipcMain.handle(IPC_CHANNELS.categories.create, (_event, input: CreateCategoryInput) => {
    return repo.createCategory(input);
  });
  ipcMain.handle(IPC_CHANNELS.categories.update, (_event, input: UpdateCategoryInput) => {
    return repo.updateCategory(input);
  });
  ipcMain.handle(IPC_CHANNELS.categories.delete, (_event, id: string) => {
    repo.deleteCategory(id);
  });

  // Transactions
  ipcMain.handle(IPC_CHANNELS.transactions.list, (_event, filter?: TransactionFilter) => {
    return repo.listTransactions(filter);
  });
  ipcMain.handle(IPC_CHANNELS.transactions.create, (_event, input: CreateTransactionInput) => {
    return repo.createTransaction(input);
  });
  ipcMain.handle(IPC_CHANNELS.transactions.createBatch, (_event, inputs: CreateTransactionInput[]) => {
    return repo.createTransactionsBatch(inputs);
  });
  ipcMain.handle(IPC_CHANNELS.transactions.update, (_event, input: UpdateTransactionInput) => {
    return repo.updateTransaction(input);
  });
  ipcMain.handle(IPC_CHANNELS.transactions.delete, (_event, id: string) => {
    repo.deleteTransaction(id);
  });
  ipcMain.handle(IPC_CHANNELS.transactions.deleteBatch, (_event, ids: string[]) => {
    repo.deleteTransactionsBatch(ids);
  });

  // Recurring Bills
  ipcMain.handle(IPC_CHANNELS.recurring.list, () => {
    return repo.listRecurringBills();
  });
  ipcMain.handle(IPC_CHANNELS.recurring.create, (_event, input: CreateRecurringInput) => {
    return repo.createRecurringBill(input);
  });
  ipcMain.handle(IPC_CHANNELS.recurring.update, (_event, input: UpdateRecurringInput) => {
    return repo.updateRecurringBill(input);
  });
  ipcMain.handle(IPC_CHANNELS.recurring.delete, (_event, id: string) => {
    repo.deleteRecurringBill(id);
  });
  ipcMain.handle(IPC_CHANNELS.recurring.logPaid, (_event, input: PayRecurringInput) => {
    return repo.logRecurringPaid(input);
  });

  // Analytics
  ipcMain.handle(IPC_CHANNELS.analytics.getOverview, (_event, referenceDate?: string) => {
    return repo.getOverview(referenceDate);
  });

  // AI
  ipcMain.handle(IPC_CHANNELS.ai.parse, async (_event, text: string, referenceDate?: string) => {
    const accounts = repo.listAccounts(false);
    const categories = repo.listCategories();
    const config = repo.getAiRuntimeConfig();
    return parseNaturalInput({
      text,
      referenceDate: referenceDate || todayIso(),
      accounts,
      categories,
      config,
    });
  });

  ipcMain.handle(IPC_CHANNELS.ai.testConnection, async (_event, overrideConfig?: Partial<UpdateSettingsInput>) => {
    const base = repo.getAiRuntimeConfig();
    const merged: AiRuntimeConfig = {
      provider: overrideConfig?.aiProvider ?? base.provider,
      geminiApiKey:
        overrideConfig?.geminiApiKey !== undefined && overrideConfig.geminiApiKey.trim() !== ''
          ? overrideConfig.geminiApiKey.trim()
          : base.geminiApiKey,
      geminiModel: overrideConfig?.geminiModel?.trim() || base.geminiModel,
      openAiBaseUrl: overrideConfig?.openAiBaseUrl?.trim() || base.openAiBaseUrl,
      openAiApiKey:
        overrideConfig?.openAiApiKey !== undefined && overrideConfig.openAiApiKey.trim() !== ''
          ? overrideConfig.openAiApiKey.trim()
          : base.openAiApiKey,
      openAiModel: overrideConfig?.openAiModel?.trim() || base.openAiModel,
      ollamaBaseUrl: overrideConfig?.ollamaBaseUrl?.trim() || base.ollamaBaseUrl,
      ollamaModel: overrideConfig?.ollamaModel?.trim() || base.ollamaModel,
    };
    return testAiConnection(merged);
  });

  // Settings & Onboarding
  ipcMain.handle(IPC_CHANNELS.settings.get, () => {
    return repo.getSettings();
  });
  ipcMain.handle(IPC_CHANNELS.settings.update, (_event, input: UpdateSettingsInput) => {
    const updated = repo.updateSettings(input);
    if (input.theme !== undefined) {
      options?.onThemeChanged?.(updated.theme);
    }
    return updated;
  });
  ipcMain.handle(IPC_CHANNELS.settings.completeOnboarding, (_event, input: OnboardingInput) => {
    return repo.completeOnboarding(input);
  });

  // Data & Backup
  ipcMain.handle(IPC_CHANNELS.data.exportJson, async () => {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    const dialogOpts: Electron.SaveDialogOptions = {
      title: 'Export CashTrack JSON Backup',
      defaultPath: `cashtrack-backup-${todayIso()}.json`,
      filters: [{ name: 'JSON Files', extensions: ['json'] }],
    };
    const res = win ? await dialog.showSaveDialog(win, dialogOpts) : await dialog.showSaveDialog(dialogOpts);
    if (res.canceled || !res.filePath) {
      return { canceled: true, message: 'JSON export canceled' };
    }
    const content = repo.exportToJsonString();
    fs.writeFileSync(res.filePath, content, 'utf8');
    return { filePath: res.filePath, message: 'JSON backup exported successfully' };
  });

  ipcMain.handle(IPC_CHANNELS.data.importJson, async () => {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    const dialogOpts: Electron.OpenDialogOptions = {
      title: 'Import CashTrack JSON Backup',
      properties: ['openFile'],
      filters: [{ name: 'JSON Files', extensions: ['json'] }],
    };
    const res = win ? await dialog.showOpenDialog(win, dialogOpts) : await dialog.showOpenDialog(dialogOpts);
    if (res.canceled || res.filePaths.length === 0) {
      return { canceled: true, message: 'JSON import canceled' };
    }
    const filePath = res.filePaths[0];
    const content = fs.readFileSync(filePath, 'utf8');
    const summary = repo.importFromJsonString(content);
    const debtsSuffix = summary.debtsCount > 0 ? `, and ${summary.debtsCount} IOUs` : '';
    return {
      filePath,
      message: `Imported ${summary.transactionsCount} transactions, ${summary.accountsCount} accounts, ${summary.recurringCount} recurring bills${debtsSuffix}`,
    };
  });

  ipcMain.handle(IPC_CHANNELS.data.exportCsv, async (_event, filter?: TransactionFilter) => {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    const dialogOpts: Electron.SaveDialogOptions = {
      title: 'Export Transactions as CSV',
      defaultPath: `cashtrack-transactions-${todayIso()}.csv`,
      filters: [{ name: 'CSV Files', extensions: ['csv'] }],
    };
    const res = win ? await dialog.showSaveDialog(win, dialogOpts) : await dialog.showSaveDialog(dialogOpts);
    if (res.canceled || !res.filePath) {
      return { canceled: true, message: 'CSV export canceled' };
    }
    const content = repo.exportToCsvString(filter);
    fs.writeFileSync(res.filePath, content, 'utf8');
    return { filePath: res.filePath, message: 'CSV exported successfully' };
  });

  ipcMain.handle(IPC_CHANNELS.data.loadSampleData, () => {
    repo.loadSampleData();
    return { message: 'Sample data loaded (30 days of transactions and recurring bills)' };
  });

  ipcMain.handle(IPC_CHANNELS.data.clearAllData, () => {
    repo.clearAllData();
    return { message: 'All data cleared and defaults restored' };
  });

  ipcMain.handle(IPC_CHANNELS.data.getDbInfo, () => {
    return repo.getDbInfo();
  });

  ipcMain.handle(IPC_CHANNELS.data.openDbFolder, async () => {
    const info = repo.getDbInfo();
    if (info.dbPath && info.dbPath !== ':memory:') {
      if (fs.existsSync(info.dbPath)) {
        shell.showItemInFolder(info.dbPath);
      } else {
        await shell.openPath(path.dirname(info.dbPath));
      }
      return { filePath: info.dbPath, message: 'Opened database folder' };
    }
    return { message: 'In-memory database has no folder on disk' };
  });

  // Investments (Groww)
  ipcMain.handle(IPC_CHANNELS.investments.list, () => {
    return repo.listHoldings();
  });
  ipcMain.handle(IPC_CHANNELS.investments.create, (_event, input: CreateHoldingInput) => {
    return repo.createHolding(input);
  });
  ipcMain.handle(IPC_CHANNELS.investments.update, (_event, input: UpdateHoldingInput) => {
    return repo.updateHolding(input);
  });
  ipcMain.handle(IPC_CHANNELS.investments.delete, (_event, id: string) => {
    repo.deleteHolding(id);
  });
  ipcMain.handle(IPC_CHANNELS.investments.importBatch, (_event, input: ImportHoldingsInput) => {
    return repo.importHoldingsBatch(input);
  });
  ipcMain.handle(IPC_CHANNELS.investments.parsePaste, async (_event, text: string) => {
    const config = repo.getAiRuntimeConfig();
    return parseHoldingsPaste({ text, config });
  });
  ipcMain.handle(IPC_CHANNELS.INVESTMENTS_PARSE_SCREENSHOT, async (_event, images: ScreenshotImageInput[]) => {
    if (!Array.isArray(images) || images.length < 1 || images.length > 5) {
      throw new Error('Please provide between 1 and 5 screenshot images');
    }
    const maxDataUrlLen = 12 * 1024 * 1024;
    for (const img of images) {
      if (!img || typeof img.dataUrl !== 'string' || !img.dataUrl.startsWith('data:image/') || typeof img.mimeType !== 'string') {
        throw new Error('Invalid screenshot image payload');
      }
      if (img.dataUrl.length > maxDataUrlLen) {
        throw new Error('Screenshot image exceeds the 12 MB size limit');
      }
    }
    const config = repo.getAiRuntimeConfig();
    return parseHoldingsScreenshots({ images, config });
  });
  ipcMain.handle(IPC_CHANNELS.investments.refreshPrices, async (_event, ids?: string[]) => {
    const all = repo.listHoldings();
    const target = ids && ids.length > 0 ? all.filter((h) => ids.includes(h.id)) : all;
    if (target.length === 0) {
      return { updatedCount: 0, failedCount: 0, skippedCount: 0, results: [] };
    }
    const { result, updates } = await refreshHoldingPrices(target);
    if (updates.length > 0) {
      repo.applyHoldingPriceUpdates(updates);
    }
    return result;
  });

  // Debts & IOUs
  ipcMain.handle(IPC_CHANNELS.debts.list, () => {
    return repo.listDebts();
  });
  ipcMain.handle(IPC_CHANNELS.debts.create, (_event, input: CreateDebtInput) => {
    return repo.createDebt(input);
  });
  ipcMain.handle(IPC_CHANNELS.debts.update, (_event, input: UpdateDebtInput) => {
    return repo.updateDebt(input);
  });
  ipcMain.handle(IPC_CHANNELS.debts.delete, (_event, id: string) => {
    repo.deleteDebt(id);
  });
  ipcMain.handle(IPC_CHANNELS.debts.recordPayment, (_event, input: RecordDebtPaymentInput) => {
    return repo.recordDebtPayment(input);
  });
  ipcMain.handle(IPC_CHANNELS.debts.deletePayment, (_event, paymentId: string) => {
    return repo.deleteDebtPayment(paymentId);
  });
  ipcMain.handle(IPC_CHANNELS.debts.reopen, (_event, id: string) => {
    return repo.reopenDebt(id);
  });
  ipcMain.handle(IPC_CHANNELS.debts.settlePerson, (_event, input: SettlePersonInput) => {
    return repo.settlePerson(input);
  });
}
