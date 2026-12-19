import { contextBridge, ipcRenderer } from 'electron';
import { IPC_CHANNELS, type CashTrackApi } from '../src/shared/ipc';

const cashtrackApi: CashTrackApi = {
  accounts: {
    list: (includeArchived) => ipcRenderer.invoke(IPC_CHANNELS.accounts.list, includeArchived),
    create: (input) => ipcRenderer.invoke(IPC_CHANNELS.accounts.create, input),
    update: (input) => ipcRenderer.invoke(IPC_CHANNELS.accounts.update, input),
    archive: (id, isArchived) => ipcRenderer.invoke(IPC_CHANNELS.accounts.archive, id, isArchived),
    reconcile: (input) => ipcRenderer.invoke(IPC_CHANNELS.accounts.reconcile, input),
  },
  categories: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.categories.list),
    create: (input) => ipcRenderer.invoke(IPC_CHANNELS.categories.create, input),
    update: (input) => ipcRenderer.invoke(IPC_CHANNELS.categories.update, input),
    delete: (id) => ipcRenderer.invoke(IPC_CHANNELS.categories.delete, id),
  },
  transactions: {
    list: (filter) => ipcRenderer.invoke(IPC_CHANNELS.transactions.list, filter),
    create: (input) => ipcRenderer.invoke(IPC_CHANNELS.transactions.create, input),
    createBatch: (inputs) => ipcRenderer.invoke(IPC_CHANNELS.transactions.createBatch, inputs),
    update: (input) => ipcRenderer.invoke(IPC_CHANNELS.transactions.update, input),
    delete: (id) => ipcRenderer.invoke(IPC_CHANNELS.transactions.delete, id),
    deleteBatch: (ids) => ipcRenderer.invoke(IPC_CHANNELS.transactions.deleteBatch, ids),
  },
  recurring: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.recurring.list),
    create: (input) => ipcRenderer.invoke(IPC_CHANNELS.recurring.create, input),
    update: (input) => ipcRenderer.invoke(IPC_CHANNELS.recurring.update, input),
    delete: (id) => ipcRenderer.invoke(IPC_CHANNELS.recurring.delete, id),
    logPaid: (input) => ipcRenderer.invoke(IPC_CHANNELS.recurring.logPaid, input),
  },
  analytics: {
    getOverview: (referenceDate) => ipcRenderer.invoke(IPC_CHANNELS.analytics.getOverview, referenceDate),
  },
  ai: {
    parse: (text, referenceDate) => ipcRenderer.invoke(IPC_CHANNELS.ai.parse, text, referenceDate),
    testConnection: (overrideConfig) => ipcRenderer.invoke(IPC_CHANNELS.ai.testConnection, overrideConfig),
  },
  settings: {
    get: () => ipcRenderer.invoke(IPC_CHANNELS.settings.get),
    update: (input) => ipcRenderer.invoke(IPC_CHANNELS.settings.update, input),
    completeOnboarding: (input) => ipcRenderer.invoke(IPC_CHANNELS.settings.completeOnboarding, input),
  },
  data: {
    exportJson: () => ipcRenderer.invoke(IPC_CHANNELS.data.exportJson),
    importJson: () => ipcRenderer.invoke(IPC_CHANNELS.data.importJson),
    exportCsv: (filter) => ipcRenderer.invoke(IPC_CHANNELS.data.exportCsv, filter),
    loadSampleData: () => ipcRenderer.invoke(IPC_CHANNELS.data.loadSampleData),
    clearAllData: () => ipcRenderer.invoke(IPC_CHANNELS.data.clearAllData),
    getDbInfo: () => ipcRenderer.invoke(IPC_CHANNELS.data.getDbInfo),
    openDbFolder: () => ipcRenderer.invoke(IPC_CHANNELS.data.openDbFolder),
  },
  investments: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.investments.list),
    create: (input) => ipcRenderer.invoke(IPC_CHANNELS.investments.create, input),
    update: (input) => ipcRenderer.invoke(IPC_CHANNELS.investments.update, input),
    delete: (id) => ipcRenderer.invoke(IPC_CHANNELS.investments.delete, id),
    importBatch: (input) => ipcRenderer.invoke(IPC_CHANNELS.investments.importBatch, input),
    parsePaste: (text) => ipcRenderer.invoke(IPC_CHANNELS.investments.parsePaste, text),
    parseScreenshot: (images) => ipcRenderer.invoke(IPC_CHANNELS.INVESTMENTS_PARSE_SCREENSHOT, images),
    refreshPrices: (ids) => ipcRenderer.invoke(IPC_CHANNELS.investments.refreshPrices, ids),
  },
  debts: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.debts.list),
    create: (input) => ipcRenderer.invoke(IPC_CHANNELS.debts.create, input),
    update: (input) => ipcRenderer.invoke(IPC_CHANNELS.debts.update, input),
    delete: (id) => ipcRenderer.invoke(IPC_CHANNELS.debts.delete, id),
    recordPayment: (input) => ipcRenderer.invoke(IPC_CHANNELS.debts.recordPayment, input),
    deletePayment: (paymentId) => ipcRenderer.invoke(IPC_CHANNELS.debts.deletePayment, paymentId),
    reopen: (id) => ipcRenderer.invoke(IPC_CHANNELS.debts.reopen, id),
    settlePerson: (input) => ipcRenderer.invoke(IPC_CHANNELS.debts.settlePerson, input),
  },
};

contextBridge.exposeInMainWorld('cashtrack', cashtrackApi);
