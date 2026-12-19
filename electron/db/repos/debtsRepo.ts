import { todayIso } from '../../../src/shared/format';
import type {
  CategoryKind,
  CreateDebtInput,
  DebtPayment,
  DebtRecord,
  DebtStatus,
  RecordDebtPaymentInput,
  SettlePersonInput,
  SettlePersonResult,
  TransactionWithJoins,
  UpdateDebtInput,
} from '../../../src/shared/types';
import { CashTrackDb } from '../database';
import {
  type DebtJoinRow,
  type DebtPaymentJoinRow,
  type DebtPaymentRow,
  type DebtRow,
  VALID_DEBT_DIRECTIONS,
  assertIntegerPaise,
  assertIsoDate,
  assertNonEmpty,
  genId,
  mapDebtPayment,
  mapDebtRecord,
  normalizePersonName,
  nowIso,
} from '../helpers';
import type { AccountsRepo } from './accountsRepo';
import type { TransactionsRepo } from './transactionsRepo';

export class DebtsRepo {
  constructor(
    private readonly db: CashTrackDb,
    private readonly accounts: AccountsRepo,
    private readonly transactions: TransactionsRepo,
  ) {}

  private resolveLedgerAccountId(preferredAccountId?: string | null): string {
    if (preferredAccountId) {
      const existing = this.accounts.getAccountById(preferredAccountId);
      if (existing) {
        return existing.id;
      }
      throw new Error(`Account not found: ${preferredAccountId}`);
    }
    const def = this.db.get<{ id: string }>(
      'SELECT id FROM accounts WHERE is_archived = 0 ORDER BY is_default DESC, sort_order ASC, created_at ASC LIMIT 1',
    );
    if (!def) {
      throw new Error('No active account available to log transaction');
    }
    return def.id;
  }

  private resolveLedgerCategoryId(
    kind: CategoryKind,
    preferredCategoryId?: string | null,
    defaultFallbackId?: string,
  ): string | null {
    if (preferredCategoryId) {
      const found = this.db.get<{ id: string }>('SELECT id FROM categories WHERE id = ?', [preferredCategoryId]);
      if (found) return found.id;
    }
    const fallbackIds =
      kind === 'expense'
        ? [defaultFallbackId ?? 'cat_personal_misc']
        : [defaultFallbackId ?? 'cat_other_income', 'cat_refund', 'cat_other_income'];
    for (const candidate of fallbackIds) {
      const found = this.db.get<{ id: string }>('SELECT id FROM categories WHERE id = ?', [candidate]);
      if (found) return found.id;
    }
    const anyKind = this.db.get<{ id: string }>(
      'SELECT id FROM categories WHERE kind = ? ORDER BY sort_order ASC LIMIT 1',
      [kind],
    );
    return anyKind?.id ?? null;
  }

  listDebts(referenceDate: string = todayIso()): DebtRecord[] {
    const rows = this.db.all<DebtJoinRow>(
      `SELECT d.*, a.name AS account_name
       FROM debts d
       LEFT JOIN accounts a ON d.account_id = a.id
       ORDER BY
         CASE WHEN d.status = 'open' THEN 0 ELSE 1 END,
         COALESCE(d.due_date, '9999-12-31') ASC,
         d.date DESC,
         d.created_at DESC`,
    );

    const paymentRows = this.db.all<DebtPaymentJoinRow>(
      `SELECT p.*, a.name AS account_name
       FROM debt_payments p
       LEFT JOIN accounts a ON p.account_id = a.id
       ORDER BY p.date DESC, p.created_at DESC`,
    );

    const paymentsByDebt = new Map<string, DebtPayment[]>();
    for (const pr of paymentRows) {
      const mapped = mapDebtPayment(pr);
      const list = paymentsByDebt.get(mapped.debtId);
      if (list) list.push(mapped);
      else paymentsByDebt.set(mapped.debtId, [mapped]);
    }

    return rows.map((row) => mapDebtRecord(row, paymentsByDebt.get(row.id) ?? [], referenceDate));
  }

  getDebtById(id: string, referenceDate: string = todayIso()): DebtRecord {
    const row = this.db.get<DebtJoinRow>(
      `SELECT d.*, a.name AS account_name
       FROM debts d
       LEFT JOIN accounts a ON d.account_id = a.id
       WHERE d.id = ?`,
      [id],
    );
    if (!row) {
      throw new Error(`Debt not found: ${id}`);
    }
    const paymentRows = this.db.all<DebtPaymentJoinRow>(
      `SELECT p.*, a.name AS account_name
       FROM debt_payments p
       LEFT JOIN accounts a ON p.account_id = a.id
       WHERE p.debt_id = ?
       ORDER BY p.date DESC, p.created_at DESC`,
      [id],
    );
    return mapDebtRecord(row, paymentRows.map(mapDebtPayment), referenceDate);
  }

  insertDebtRow(
    input: CreateDebtInput,
    skipSave: boolean,
  ): { debtId: string; transactionId: string | null } {
    const personName = normalizePersonName(input.personName);
    if (!VALID_DEBT_DIRECTIONS.has(input.direction)) {
      throw new Error(`Invalid debt direction: ${String(input.direction)}`);
    }
    const amountPaise = assertIntegerPaise(input.amountPaise, 'IOU amount');
    if (amountPaise <= 0) {
      throw new Error('IOU amount must be positive');
    }
    const date = assertIsoDate(input.date, 'IOU date');
    const dueDate = input.dueDate && input.dueDate.trim() ? assertIsoDate(input.dueDate, 'Due date') : null;
    const description = assertNonEmpty(input.description, 'Description');
    const notes = input.notes?.trim() ? input.notes.trim() : null;

    let linkedAccountId: string | null = null;
    let linkedTransactionId: string | null = null;

    if (input.logToLedger) {
      linkedAccountId = this.resolveLedgerAccountId(input.accountId);
      const txType: 'expense' | 'income' = input.direction === 'owed_to_me' ? 'expense' : 'income';
      const categoryId = this.resolveLedgerCategoryId(
        txType,
        input.categoryId,
        txType === 'expense' ? 'cat_personal_misc' : 'cat_other_income',
      );
      const txDesc =
        input.direction === 'owed_to_me'
          ? `Lent to ${personName}: ${description}`
          : `Borrowed from ${personName}: ${description}`;
      const tx = this.transactions.insertTransactionRow(
        {
          type: txType,
          amountPaise,
          date,
          description: txDesc,
          merchant: personName,
          accountId: linkedAccountId,
          categoryId,
          notes,
        },
        true,
      );
      linkedTransactionId = tx.id;
    }

    const id = genId('dbt');
    const ts = nowIso();
    this.db.run(
      `INSERT INTO debts (
         id, person_name, direction, amount_paise, paid_paise, date, due_date,
         description, notes, status, account_id, transaction_id, settled_at, created_at, updated_at
       ) VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, 'open', ?, ?, NULL, ?, ?)`,
      [
        id,
        personName,
        input.direction,
        amountPaise,
        date,
        dueDate,
        description,
        notes,
        linkedAccountId,
        linkedTransactionId,
        ts,
        ts,
      ],
      { skipSave },
    );

    return { debtId: id, transactionId: linkedTransactionId };
  }

  createDebt(input: CreateDebtInput): { debt: DebtRecord; transaction: TransactionWithJoins | null } {
    let debtId = '';
    let transactionId: string | null = null;
    this.db.transaction(() => {
      const res = this.insertDebtRow(input, true);
      debtId = res.debtId;
      transactionId = res.transactionId;
    });

    return {
      debt: this.getDebtById(debtId),
      transaction: transactionId ? this.transactions.getTransactionWithJoinsById(transactionId) : null,
    };
  }

  updateDebt(input: UpdateDebtInput): DebtRecord {
    const existing = this.getDebtById(input.id);

    const nextPerson =
      input.personName !== undefined ? normalizePersonName(input.personName) : existing.personName;
    const nextDirection = input.direction ?? existing.direction;
    if (!VALID_DEBT_DIRECTIONS.has(nextDirection)) {
      throw new Error(`Invalid debt direction: ${String(nextDirection)}`);
    }
    const nextAmount =
      input.amountPaise !== undefined
        ? assertIntegerPaise(input.amountPaise, 'IOU amount')
        : existing.amountPaise;
    if (nextAmount <= 0) {
      throw new Error('IOU amount must be positive');
    }
    if (nextAmount < existing.paidPaise) {
      throw new Error('Amount cannot be less than the already settled amount');
    }
    const nextDate = input.date !== undefined ? assertIsoDate(input.date, 'IOU date') : existing.date;
    const nextDueDate =
      input.dueDate !== undefined
        ? input.dueDate && input.dueDate.trim()
          ? assertIsoDate(input.dueDate, 'Due date')
          : null
        : existing.dueDate;
    const nextDescription =
      input.description !== undefined ? assertNonEmpty(input.description, 'Description') : existing.description;
    const nextNotes =
      input.notes !== undefined ? (input.notes?.trim() ? input.notes.trim() : null) : existing.notes;

    const updatedAt = nowIso();
    const nextStatus: DebtStatus = existing.paidPaise >= nextAmount ? 'settled' : 'open';
    const nextSettledAt = nextStatus === 'settled' ? (existing.settledAt ?? updatedAt) : null;

    this.db.run(
      `UPDATE debts
       SET person_name = ?, direction = ?, amount_paise = ?, date = ?, due_date = ?,
           description = ?, notes = ?, status = ?, settled_at = ?, updated_at = ?
       WHERE id = ?`,
      [
        nextPerson,
        nextDirection,
        nextAmount,
        nextDate,
        nextDueDate,
        nextDescription,
        nextNotes,
        nextStatus,
        nextSettledAt,
        updatedAt,
        input.id,
      ],
    );

    return this.getDebtById(input.id);
  }

  deleteDebt(id: string): void {
    this.db.run('DELETE FROM debts WHERE id = ?', [id]);
  }

  recordDebtPayment(
    input: RecordDebtPaymentInput,
  ): { debt: DebtRecord; payment: DebtPayment; transaction: TransactionWithJoins | null } {
    let paymentId = '';
    let transactionId: string | null = null;

    this.db.transaction(() => {
      const debt = this.getDebtById(input.debtId);
      if (debt.status === 'settled' || debt.remainingPaise <= 0) {
        throw new Error('This IOU is already settled');
      }
      const amountPaise = assertIntegerPaise(input.amountPaise, 'Settlement amount');
      if (amountPaise <= 0) {
        throw new Error('Settlement amount must be positive');
      }
      if (amountPaise > debt.remainingPaise) {
        throw new Error('Settlement amount cannot exceed remaining balance');
      }

      const date = input.date ? assertIsoDate(input.date, 'Settlement date') : todayIso();
      const notes = input.notes?.trim() ? input.notes.trim() : null;

      let linkedAccountId: string | null = null;
      if (input.logToLedger) {
        linkedAccountId = this.resolveLedgerAccountId(input.accountId);
        const txType: 'expense' | 'income' = debt.direction === 'owed_to_me' ? 'income' : 'expense';
        const categoryId = this.resolveLedgerCategoryId(
          txType,
          input.categoryId,
          txType === 'income' ? 'cat_refund' : 'cat_personal_misc',
        );
        const txDesc =
          debt.direction === 'owed_to_me'
            ? `Repayment from ${debt.personName}: ${debt.description}`
            : `Paid back ${debt.personName}: ${debt.description}`;
        const tx = this.transactions.insertTransactionRow(
          {
            type: txType,
            amountPaise,
            date,
            description: txDesc,
            merchant: debt.personName,
            accountId: linkedAccountId,
            categoryId,
            notes,
          },
          true,
        );
        transactionId = tx.id;
      }

      paymentId = genId('dpay');
      const ts = nowIso();
      this.db.run(
        `INSERT INTO debt_payments (id, debt_id, amount_paise, date, account_id, transaction_id, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [paymentId, debt.id, amountPaise, date, linkedAccountId, transactionId, notes, ts],
        { skipSave: true },
      );

      const nextPaid = debt.paidPaise + amountPaise;
      const isNowSettled = nextPaid >= debt.amountPaise;
      this.db.run(
        `UPDATE debts
         SET paid_paise = ?, status = ?, settled_at = ?, updated_at = ?
         WHERE id = ?`,
        [nextPaid, isNowSettled ? 'settled' : 'open', isNowSettled ? ts : null, ts, debt.id],
        { skipSave: true },
      );
    });

    const updatedDebt = this.getDebtById(input.debtId);
    const payment = updatedDebt.payments.find((p) => p.id === paymentId);
    if (!payment) {
      throw new Error('Failed to record payment');
    }
    return {
      debt: updatedDebt,
      payment,
      transaction: transactionId ? this.transactions.getTransactionWithJoinsById(transactionId) : null,
    };
  }

  deleteDebtPayment(paymentId: string): DebtRecord {
    let debtId = '';
    this.db.transaction(() => {
      const payRow = this.db.get<DebtPaymentRow>('SELECT * FROM debt_payments WHERE id = ?', [paymentId]);
      if (!payRow) {
        throw new Error(`Debt payment not found: ${paymentId}`);
      }
      debtId = payRow.debt_id;
      this.db.run('DELETE FROM debt_payments WHERE id = ?', [paymentId], { skipSave: true });

      const debtRow = this.db.get<DebtRow>('SELECT * FROM debts WHERE id = ?', [debtId]);
      if (!debtRow) {
        throw new Error(`Debt not found: ${debtId}`);
      }

      const sumRow = this.db.get<{ total: number }>(
        'SELECT COALESCE(SUM(amount_paise), 0) AS total FROM debt_payments WHERE debt_id = ?',
        [debtId],
      );
      const nextPaid = Math.max(0, Number(sumRow?.total ?? 0));
      const isSettled = nextPaid >= Number(debtRow.amount_paise);
      const ts = nowIso();
      this.db.run(
        `UPDATE debts
         SET paid_paise = ?, status = ?, settled_at = ?, updated_at = ?
         WHERE id = ?`,
        [nextPaid, isSettled ? 'settled' : 'open', isSettled ? (debtRow.settled_at ?? ts) : null, ts, debtId],
        { skipSave: true },
      );
    });

    return this.getDebtById(debtId);
  }

  reopenDebt(id: string): DebtRecord {
    this.db.transaction(() => {
      const existing = this.db.get<DebtRow>('SELECT * FROM debts WHERE id = ?', [id]);
      if (!existing) {
        throw new Error(`Debt not found: ${id}`);
      }
      this.db.run('DELETE FROM debt_payments WHERE debt_id = ?', [id], { skipSave: true });
      this.db.run(
        `UPDATE debts
         SET paid_paise = 0, status = 'open', settled_at = NULL, updated_at = ?
         WHERE id = ?`,
        [nowIso(), id],
        { skipSave: true },
      );
    });
    return this.getDebtById(id);
  }

  settlePerson(input: SettlePersonInput): SettlePersonResult {
    const personName = normalizePersonName(input.personName);
    const date = input.date ? assertIsoDate(input.date, 'Settlement date') : todayIso();
    const notes = input.notes?.trim() ? input.notes.trim() : null;

    let settledCount = 0;
    let netAmountPaise = 0;
    let transactionId: string | null = null;

    this.db.transaction(() => {
      const openRows = this.db.all<DebtRow>(
        `SELECT * FROM debts
         WHERE status = 'open' AND LOWER(TRIM(person_name)) = LOWER(TRIM(?))`,
        [personName],
      );
      if (openRows.length === 0) {
        return;
      }

      const displayName = openRows[0].person_name;
      let owedToMe = 0;
      let iOwe = 0;
      for (const row of openRows) {
        const rem = Math.max(0, Number(row.amount_paise) - Number(row.paid_paise));
        if (row.direction === 'owed_to_me') owedToMe += rem;
        else iOwe += rem;
      }
      netAmountPaise = owedToMe - iOwe;

      let linkedAccountId: string | null = null;
      if (input.logToLedger && netAmountPaise !== 0) {
        linkedAccountId = this.resolveLedgerAccountId(input.accountId);
        const txType: 'expense' | 'income' = netAmountPaise > 0 ? 'income' : 'expense';
        const categoryId = this.resolveLedgerCategoryId(
          txType,
          input.categoryId,
          txType === 'income' ? 'cat_refund' : 'cat_personal_misc',
        );
        const txDesc =
          netAmountPaise > 0
            ? `Net settlement from ${displayName}`
            : `Net settlement to ${displayName}`;
        const tx = this.transactions.insertTransactionRow(
          {
            type: txType,
            amountPaise: Math.abs(netAmountPaise),
            date,
            description: txDesc,
            merchant: displayName,
            accountId: linkedAccountId,
            categoryId,
            notes,
          },
          true,
        );
        transactionId = tx.id;
      }

      const ts = nowIso();
      const paymentNote = notes ?? 'Net person settlement';
      for (const row of openRows) {
        const rem = Math.max(0, Number(row.amount_paise) - Number(row.paid_paise));
        if (rem > 0) {
          this.db.run(
            `INSERT INTO debt_payments (id, debt_id, amount_paise, date, account_id, transaction_id, notes, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [genId('dpay'), row.id, rem, date, linkedAccountId, transactionId, paymentNote, ts],
            { skipSave: true },
          );
        }
        this.db.run(
          `UPDATE debts
           SET paid_paise = amount_paise, status = 'settled', settled_at = ?, updated_at = ?
           WHERE id = ?`,
          [ts, ts, row.id],
          { skipSave: true },
        );
      }
      settledCount = openRows.length;
    });

    return {
      settledCount,
      netAmountPaise,
      transaction: transactionId ? this.transactions.getTransactionWithJoinsById(transactionId) : null,
    };
  }
}
