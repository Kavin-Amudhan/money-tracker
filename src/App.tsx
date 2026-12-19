import React, { useEffect, useRef } from 'react';
import { ImportHoldingsModal } from './components/ImportHoldingsModal';
import { OnboardingModal } from './components/OnboardingModal';
import { QuickDumpModal } from './components/QuickDumpModal';
import { Sidebar } from './components/Sidebar';
import { ToastContainer } from './components/ui/ToastContainer';
import { AccountsPage } from './pages/AccountsPage';
import { DebtsPage } from './pages/DebtsPage';
import { LedgerPage } from './pages/LedgerPage';
import { OverviewPage } from './pages/OverviewPage';
import { SettingsPage } from './pages/SettingsPage';
import { SubscriptionsPage } from './pages/SubscriptionsPage';
import type { NavTab } from './shared/types';
import { AppProvider, useApp } from './state/AppContext';

const TAB_KEYS_WITH_DEBTS: Record<string, NavTab> = {
  '1': 'overview',
  '2': 'ledger',
  '3': 'accounts',
  '4': 'subscriptions',
  '5': 'debts',
  '6': 'settings',
};

const TAB_KEYS_WITHOUT_DEBTS: Record<string, NavTab> = {
  '1': 'overview',
  '2': 'ledger',
  '3': 'accounts',
  '4': 'subscriptions',
  '5': 'settings',
};

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  if (target.isContentEditable || target.closest('[contenteditable="true"]')) {
    return true;
  }
  return false;
}

function AppShell() {
  const {
    activeTab,
    navigateTo,
    quickDump,
    openQuickDump,
    closeQuickDump,
    importHoldings,
    openImportHoldings,
    closeImportHoldings,
    settings,
  } = useApp();

  const debtsEnabled = settings?.enableDebts ?? true;
  const ledgerSearchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const tabKeys = debtsEnabled ? TAB_KEYS_WITH_DEBTS : TAB_KEYS_WITHOUT_DEBTS;

    const handleKeyDown = (e: KeyboardEvent) => {
      const keyLower = e.key.toLowerCase();
      const hasOpenDialog = Boolean(document.querySelector('[role="dialog"]'));

      if ((e.ctrlKey || e.metaKey) && keyLower === 'k') {
        if (hasOpenDialog) return;
        e.preventDefault();
        openQuickDump('', false);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && keyLower === 'i') {
        if (hasOpenDialog) return;
        e.preventDefault();
        openImportHoldings('screenshot');
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isEditableTarget(e.target)) return;
      if (hasOpenDialog) return;

      if (keyLower === 'n') {
        e.preventDefault();
        openQuickDump('', false);
        return;
      }

      if (tabKeys[e.key]) {
        e.preventDefault();
        navigateTo(tabKeys[e.key]);
        return;
      }

      if (e.key === '/') {
        e.preventDefault();
        if (activeTab === 'ledger' && ledgerSearchRef.current) {
          ledgerSearchRef.current.focus();
        } else {
          navigateTo('ledger');
          window.setTimeout(() => {
            ledgerSearchRef.current?.focus();
          }, 20);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeTab, debtsEnabled, navigateTo, openImportHoldings, openQuickDump]);

  return (
    <div className="min-h-screen flex bg-[#fafafa] dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100 antialiased">
      <Sidebar />

      <main className="flex-1 min-w-0 flex flex-col">
        {/* Seamless 32px drag strip matching hidden Windows titleBarOverlay */}
        <div
          className="sticky top-0 z-20 h-8 shrink-0 bg-[#fafafa]/90 dark:bg-[#09090b]/90 backdrop-blur-sm"
          style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
        />

        <div className="flex-1 min-w-0">
          {activeTab === 'overview' && <OverviewPage />}
          {activeTab === 'ledger' && <LedgerPage searchInputRef={ledgerSearchRef} />}
          {(activeTab === 'accounts' || activeTab === 'investments') && <AccountsPage />}
          {activeTab === 'subscriptions' && <SubscriptionsPage />}
          {activeTab === 'debts' && debtsEnabled && <DebtsPage />}
          {activeTab === 'settings' && <SettingsPage />}
        </div>
      </main>

      <QuickDumpModal
        isOpen={quickDump.isOpen}
        onClose={closeQuickDump}
        initialText={quickDump.initialText}
        autoParse={quickDump.autoParse}
      />

      <ImportHoldingsModal
        isOpen={importHoldings.isOpen}
        onClose={closeImportHoldings}
        initialMode={importHoldings.initialMode}
      />

      <OnboardingModal />
      <ToastContainer />
    </div>
  );
}

export function App() {
  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
}

export default App;
