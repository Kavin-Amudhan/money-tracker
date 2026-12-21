# CashTrack

A local-first, AI-assisted Windows desktop tracker for **daily Cash/UPI spending**, **Groww portfolio holdings**, **recurring bills**, and **personal IOUs** — built with **Electron**, **React**, **TypeScript**, **Tailwind CSS**, and **SQLite (`sql.js`)**.

![CashTrack Overview](docs/screenshots/overview.png)

## Why I Built This

Most personal finance apps either lock your transactions behind cloud subscriptions or ignore Indian workflows like splitting daily spending between Cash and UPI while holding stocks, ETFs, and mutual funds on Groww. CashTrack keeps everything in a local SQLite database on your machine, parses natural-language expense dumps in seconds, and scans Groww portfolio screenshots directly from the clipboard.

## Screenshots

| Accounts & Groww Portfolio | IOUs & Debts (Togglable) |
| --- | --- |
| ![Accounts & Groww Portfolio](docs/screenshots/accounts-groww.png) | ![IOUs & Debts](docs/screenshots/ious-debts.png) |

| Natural-Language Quick Dump (`Ctrl+K`) |
| --- |
| ![Quick Dump](docs/screenshots/quick-dump.png) |

## Core Features

- **Unified Overview** — Tracks Total Net Worth (`Liquid Cash & UPI + Groww Portfolio`), 30-day / 6-month cashflow trends, top expense categories, upcoming bills, recent transactions, and optional IOU net position.
- **Natural-Language Quick Dump (`Ctrl+K`)** — Type or paste free-form entries (e.g. `"had 45 chai in cash, paid 280 swiggy on upi, withdrew 500 cash from atm"`) and review projected account deltas before committing. Works with **Gemini**, **OpenAI-compatible APIs**, **local Ollama**, or the built-in deterministic **offline regex parser**.
- **Groww Screenshot Scanner & Live Prices (`Ctrl+I` / `Ctrl+V`)** — Paste a `Win+Shift+S` screenshot (or import Text / CSV) to extract Stocks, Mutual Funds, ETFs, quantities, average cost, LTP, and 1D% via Vision AI or an offline **Windows WinRT OCR** fallback. Refresh live NSE/BSE prices (`Yahoo Finance`) and AMFI NAVs (`mfapi.in`) on demand.
- **Reconcile & Transfers** — Adjust real bank or cash wallet balances without distorting spending analytics, and log ATM withdrawals or inter-account transfers cleanly.
- **Recurring Bills & Subscriptions** — Manage weekly, monthly, and yearly bills with 1-click **Log Paid** and net balance after upcoming 30-day obligations.
- **Togglable IOUs & Debts** — Track what others owe you and what you owe others with per-person netting, partial settlements, optional Ledger balance sync, and an instant show/hide toggle in **Settings**.
- **Encrypted Local Storage & Backup** — All data stays local in `%APPDATA%\CashTrack\cashtrack.db`, API keys are encrypted at rest with Electron `safeStorage`, and full state exports/imports via versioned JSON backups.

## Architecture & Engineering Decisions

- **Integer-paise arithmetic**: Every monetary amount is stored and aggregated as integer paise (`₹1 = 100`) to avoid floating-point rounding drift across balances, reconciliations, and splits.
- **Atomic SQLite persistence (`sql.js`)**: Database writes flush to a temporary file and atomically swap over `cashtrack.db` with Windows `EPERM`/`EBUSY` retry backoff, avoiding native C++ addon rebuild friction while protecting against corrupted writes.
- **Resilient AI + offline fallbacks**: Both Quick Dump and Groww screenshot scanning normalize provider responses through strict JSON extraction and fall back gracefully to local regex parsing and Windows WinRT OCR when offline or unconfigured.
- **Modular Electron main process**: Domain persistence is separated into focused repository modules (`accountsRepo`, `transactionsRepo`, `analyticsRepo`, `investmentsRepo`, `debtsRepo`, `settingsBackupRepo`) behind a typed IPC preload bridge (`contextIsolation: true`, `nodeIntegration: false`).

## Project Structure

```text
├── electron/
│   ├── main.ts                 # Window lifecycle, single-instance lock, titlebar theme sync
│   ├── preload.ts              # Typed contextBridge API exposed to renderer
│   ├── ipc/handlers.ts         # IPC route registration and validation
│   ├── db/
│   │   ├── database.ts         # sql.js lifecycle & atomic Windows-safe file persistence
│   │   ├── schema.ts           # SQLite tables & indexes
│   │   ├── helpers.ts          # Row mappers, validation guards, CSV helpers
│   │   ├── repositories.ts     # Facade composing domain repositories
│   │   └── repos/              # Domain modules (accounts, transactions, analytics, investments, debts, settings/backup)
│   └── services/
│       ├── aiParser.ts         # Gemini / OpenAI / Ollama / offline Quick Dump parser
│       ├── offlineParser.ts    # Deterministic natural-language parser
│       ├── growwImporter.ts    # Vision AI + Windows OCR + CSV Groww importer
│       ├── marketPrices.ts     # Yahoo Finance NSE/BSE & mfapi.in AMFI NAV refresher
│       └── secretStore.ts      # Electron safeStorage credential encryption
├── src/
│   ├── pages/                  # Overview, Ledger, Accounts, Subscriptions, Debts, Settings
│   ├── components/             # Modals (QuickDump, ImportHoldings, Reconcile, Transfer, Debt, Onboarding) & UI primitives
│   ├── state/AppContext.tsx    # App state & keyboard shortcuts
│   └── shared/                 # Shared TypeScript types and INR formatting utilities
├── tests/                      # Vitest unit, DB integration, parser, investment, and React UI suites (74 tests)
└── scripts/                    # Vite + esbuild build scripts and Windows shortcut creator
```

## Setup & Development

Requires **Node.js 20+** and **Windows 10/11** (also runs on macOS/Linux without the Windows WinRT OCR helper).

```powershell
# Install dependencies
npm install

# Run in development mode (Vite + Electron)
npm run dev

# Typecheck both renderer and Electron/Node configs
npm run typecheck

# Run full Vitest unit, DB, parser, and UI regression suite (74 tests)
npm test

# Production build (dist/ + dist-electron/)
npm run build

# Package Windows installer & portable executable
npm run package:win
```

## License

[MIT](LICENSE)
