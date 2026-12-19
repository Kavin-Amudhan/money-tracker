# CashTrack

Local-first AI-assisted desktop **Daily Cash/UPI + Groww Portfolio** tracker built with Electron, React, TypeScript, Tailwind CSS, and SQLite (`sql.js`).

## Core Pillars & Features

- **Twin Core Pillars — Daily Cash/UPI + Groww Portfolio**: Unified Overview command center tracking Total Net Worth (`Liquid Cash + Groww Portfolio`), spendable cash/UPI accounts, and equity/mutual fund returns side by side.
- **Natural-Language Quick Dump (`Ctrl+K`)**: Paste plain English or shorthand (e.g., `"had 45 chai in cash, paid 280 swiggy on upi, withdrew 500 cash from atm"`) via Gemini, OpenAI-compatible APIs, local Ollama, or the built-in deterministic offline parser.
- **Groww Screenshot AI Scanning (`Ctrl+I` / `Ctrl+V`)**: Capture Groww with `Win+Shift+S` and press `Ctrl+V` (or drag & drop screenshots, or paste text / `.csv`) to extract Stocks, Mutual Funds, ETFs, quantities, prices, and 1D% via Vision AI (Gemini, OpenAI-compatible, Ollama) or offline Windows OCR fallback, plus live NSE/BSE (`Yahoo Finance`) & AMFI NAV (`mfapi.in`) price refresh.
- **Reconcile & Transfers**: Adjust real wallet/bank balances without skewing spending analytics, and log cash withdrawals or transfers cleanly.
- **Recurring Bills & Subscriptions**: Track monthly, weekly, and yearly bills with 1-click **Log Paid** and net balance after upcoming 30-day obligations.
- **Togglable IOUs & Debts Tracker**: Track money others owe you and money you owe others with per-person netting, partial settlements, optional Ledger balance sync, and an instant on/off toggle in Settings.
- **Local-First & Encrypted**: SQLite database stored locally in your user data directory, with API keys encrypted via Electron `safeStorage`.

## Scripts

- `npm install` — Install dependencies
- `npm run dev` — Build Electron main/preload, start Vite dev server, and launch Electron
- `npm run build` — Build renderer (`dist/`) and Electron (`dist-electron/`)
- `npm run shortcut:win` — Create the Windows Start Menu shortcut (`CashTrack.lnk`) with custom icon
- `npm run typecheck` — Typecheck both renderer and Node/Electron TypeScript projects
- `npm test` — Run Vitest unit & integration tests
- `npm run package:win` — Build Windows installer and portable executable via `electron-builder`
