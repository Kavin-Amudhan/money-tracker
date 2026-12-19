import type { SqlValue } from 'sql.js';
import { advanceCadenceDate, todayIso } from '../../../src/shared/format';
import type {
  CreateRecurringInput,
  CreateTransactionInput,
  PayRecurringInput,
  RecurringBillWithJoins,
  TransactionFilter,
  TransactionWithJoins,
  UpdateRecurringInput,
  UpdateTransactionInput,
} from '../../../src/shared/types';
import { CashTrackDb } from '../database';
import {
  type RecurringJoinRow,
  type RecurringRow,
  type TransactionJoinRow,
  type TransactionRow,
  assertIntegerPaise,
  assertIsoDate,
  assertNonEmpty,
  diffDaysIso,
  genId,
  mapRecurring,
  mapTransaction,
  mapTransactionWithJoins,
  nowIso,
} from '../helpers';

export class TransactionsRepo {
  constructor(private readonly db: CashTrackDb) {}

  listTransactions(filter: TransactionFilter = {}): TransactionWithJoins[] {
    const conditions: string[] = [];
    const params: SqlValue[] = [];

    if (filter.search && filter.search.trim()) {
      const pattern = `%${filter.search.trim()}%`;
      conditions.push(
        '(LOWER(t.description) LIKE LOWER(?) OR LOWER(COALESCE(t.merchant, \'\')) LIKE LOWER(?) OR LOWER(COALESCE(t.notes, \'\')) LIKE LOWER(?) OR LOWER(a.name) LIKE LOWER(?) OR LOWER(COALESCE(c.name, \'\')) LIKE LOWER(?))',
      );
      params.push(pattern, pattern, pattern, pattern, pattern);
    }

    if (filter.type && filter.type !== 'all') {
      conditions.push('t.type = ?');
      params.push(filter.type);
    }

    if (filter.accountId) {
      conditions.push('(t.account_id = ? OR t.to_account_id = ?)');
      params.push(filter.accountId, filter.accountId);
    }

    if (filter.categoryId) {
      conditions.push('t.category_id = ?');
      params.push(filter.categoryId);
    }

    if (filter.startDate) {
      conditions.push('t.date >= ?');
      params.push(filter.startDate);
    }

    if (filter.endDate) {
      conditions.push('t.date <= ?');
      params.push(filter.endDate);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    let limitClause = '';
    if (filter.limit !== undefined && filter.limit > 0) {
      limitClause = `LIMIT ${Math.floor(filter.limit)}`;
      if (filter.offset !== undefined && filter.offset > 0) {
        limitClause += ` OFFSET ${Math.floor(filter.offset)}`;
      }
    }

    const rows = this.db.all<TransactionJoinRow>(
      `SELECT
         t.*,
         a.name AS account_name,
         ta.name AS to_account_name,
         c.name AS category_name,
         c.color AS category_color,
         c.icon AS category_icon
       FROM transactions t
       JOIN accounts a ON t.account_id = a.id
       LEFT JOIN accounts ta ON t.to_account_id = ta.id
       LEFT JOIN categories c ON t.category_id = c.id
       ${whereClause}
       ORDER BY t.date DESC, t.created_at DESC
       ${limitClause}`,
      params,
    );

    return rows.map(mapTransactionWithJoins);
  }

  getTransactionWithJoinsById(id: string): TransactionWithJoins {
    const row = this.db.get<TransactionJoinRow>(
      `SELECT
         t.*,
         a.name AS account_name,
         ta.name AS to_account_name,
         c.name AS category_name,
         c.color AS category_color,
         c.icon AS category_icon
       FROM transactions t
       JOIN accounts a ON t.account_id = a.id
       LEFT JOIN accounts ta ON t.to_account_id = ta.id
       LEFT JOIN categories c ON t.category_id = c.id
       WHERE t.id = ?`,
      [id],
    );
    if (!row) {
      throw new Error(`Transaction not found: ${id}`);
    }
    return mapTransactionWithJoins(row);
  }

  insertTransactionRow(input: CreateTransactionInput, skipSave: boolean): TransactionWithJoins {
    const amountPaise = assertIntegerPaise(input.amountPaise, 'Transaction amount');
    if (input.type === 'adjustment') {
      if (amountPaise === 0) {
        throw new Error('Adjustment amount cannot be zero');
      }
    } else if (amountPaise <= 0) {
      throw new Error('Transaction amount must be positive');
    }

    const description = assertNonEmpty(input.description, 'Transaction description');
    const date = assertIsoDate(input.date, 'Transaction date');

    if (input.type === 'transfer') {
      if (!input.toAccountId) {
        throw new Error('Destination account is required for transfers');
      }
      if (input.toAccountId === input.accountId) {
        throw new Error('Source and destination accounts must be different');
      }
    }

    const id = genId('txn');
    const ts = nowIso();
    const toAccountId = input.type === 'transfer' ? (input.toAccountId ?? null) : null;
    const categoryId = input.type === 'transfer' || input.type === 'adjustment' ? null : (input.categoryId ?? null);

    this.db.run(
      `INSERT INTO transactions (
         id, type, amount_paise, date, description, merchant, account_id, to_account_id,
         category_id, recurring_id, notes, raw_input, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.type,
        amountPaise,
        date,
        description,
        input.merchant ?? null,
        input.accountId,
        toAccountId,
        categoryId,
        input.recurringId ?? null,
        input.notes ?? null,
        input.rawInput ?? null,
        ts,
        ts,
      ],
      { skipSave },
    );

    return this.getTransactionWithJoinsById(id);
  }

  createTransaction(input: CreateTransactionInput): TransactionWithJoins {
    return this.insertTransactionRow(input, false);
  }

  createTransactionsBatch(inputs: CreateTransactionInput[]): TransactionWithJoins[] {
    return this.db.transaction(() => inputs.map((item) => this.insertTransactionRow(item, true)));
  }

  updateTransaction(input: UpdateTransactionInput): TransactionWithJoins {
    const existingRow = this.db.get<TransactionRow>('SELECT * FROM transactions WHERE id = ?', [input.id]);
    if (!existingRow) {
      throw new Error(`Transaction not found: ${input.id}`);
    }
    const existing = mapTransaction(existingRow);

    const nextType = input.type ?? existing.type;
    const nextAmount =
      input.amountPaise !== undefined
        ? assertIntegerPaise(input.amountPaise, 'Transaction amount')
        : existing.amountPaise;
    const nextDate = input.date !== undefined ? assertIsoDate(input.date, 'Transaction date') : existing.date;
    const nextDescription =
      input.description !== undefined ? assertNonEmpty(input.description, 'Transaction description') : existing.description;
    const nextMerchant = input.merchant !== undefined ? input.merchant : existing.merchant;
    const nextAccountId = input.accountId ?? existing.accountId;
    const nextToAccountId =
      nextType === 'transfer' ? (input.toAccountId !== undefined ? input.toAccountId : existing.toAccountId) : null;
    const nextCategoryId =
      nextType === 'transfer' || nextType === 'adjustment'
        ? null
        : input.categoryId !== undefined
          ? input.categoryId
          : existing.categoryId;
    const nextNotes = input.notes !== undefined ? input.notes : existing.notes;

    if (nextType === 'adjustment') {
      if (nextAmount === 0) throw new Error('Adjustment amount cannot be zero');
    } else if (nextAmount <= 0) {
      throw new Error('Transaction amount must be positive');
    }
    if (nextType === 'transfer') {
      if (!nextToAccountId) throw new Error('Destination account is required for transfers');
      if (nextToAccountId === nextAccountId) throw new Error('Source and destination accounts must be different');
    }

    const updatedAt = nowIso();
    this.db.run(
      `UPDATE transactions
       SET type = ?, amount_paise = ?, date = ?, description = ?, merchant = ?,
           account_id = ?, to_account_id = ?, category_id = ?, notes = ?, updated_at = ?
       WHERE id = ?`,
      [
        nextType,
        nextAmount,
        nextDate,
        nextDescription,
        nextMerchant ?? null,
        nextAccountId,
        nextToAccountId ?? null,
        nextCategoryId ?? null,
        nextNotes ?? null,
        updatedAt,
        input.id,
      ],
    );

    return this.getTransactionWithJoinsById(input.id);
  }

  deleteTransaction(id: string): void {
    this.db.run('DELETE FROM transactions WHERE id = ?', [id]);
  }

  deleteTransactionsBatch(ids: string[]): void {
    if (ids.length === 0) return;
    this.db.transaction(() => {
      for (const id of ids) {
        this.db.run('DELETE FROM transactions WHERE id = ?', [id], { skipSave: true });
      }
    });
  }

  listRecurringBills(referenceDate: string = todayIso()): RecurringBillWithJoins[] {
    const rows = this.db.all<RecurringJoinRow>(
      `SELECT
         r.*,
         a.name AS account_name,
         c.name AS category_name,
         c.color AS category_color
       FROM recurring_bills r
       JOIN accounts a ON r.account_id = a.id
       JOIN categories c ON r.category_id = c.id
       ORDER BY r.is_active DESC, r.next_due_date ASC`,
    );

    return rows.map((row) => ({
      ...mapRecurring(row),
      accountName: row.account_name,
      categoryName: row.category_name,
      categoryColor: row.category_color,
      daysUntilDue: diffDaysIso(referenceDate, row.next_due_date),
    }));
  }

  getRecurringBillWithJoinsById(id: string, referenceDate: string = todayIso()): RecurringBillWithJoins {
    const row = this.db.get<RecurringJoinRow>(
      `SELECT
         r.*,
         a.name AS account_name,
         c.name AS category_name,
         c.color AS category_color
       FROM recurring_bills r
       JOIN accounts a ON r.account_id = a.id
       JOIN categories c ON r.category_id = c.id
       WHERE r.id = ?`,
      [id],
    );
    if (!row) {
      throw new Error(`Recurring bill not found: ${id}`);
    }
    return {
      ...mapRecurring(row),
      accountName: row.account_name,
      categoryName: row.category_name,
      categoryColor: row.category_color,
      daysUntilDue: diffDaysIso(referenceDate, row.next_due_date),
    };
  }

  createRecurringBill(input: CreateRecurringInput): RecurringBillWithJoins {
    const name = assertNonEmpty(input.name, 'Recurring bill name');
    const amountPaise = assertIntegerPaise(input.amountPaise, 'Recurring bill amount');
    if (amountPaise <= 0) throw new Error('Recurring bill amount must be positive');
    const nextDueDate = assertIsoDate(input.nextDueDate, 'Next due date');

    const id = genId('rec');
    const createdAt = nowIso();
    this.db.run(
      `INSERT INTO recurring_bills (
         id, name, amount_paise, cadence, next_due_date, account_id, category_id, notes, is_active, last_paid_date, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?)`,
      [
        id,
        name,
        amountPaise,
        input.cadence,
        nextDueDate,
        input.accountId,
        input.categoryId,
        input.notes ?? null,
        createdAt,
      ],
    );

    return this.getRecurringBillWithJoinsById(id);
  }

  updateRecurringBill(input: UpdateRecurringInput): RecurringBillWithJoins {
    const existingRow = this.db.get<RecurringRow>('SELECT * FROM recurring_bills WHERE id = ?', [input.id]);
    if (!existingRow) {
      throw new Error(`Recurring bill not found: ${input.id}`);
    }
    const existing = mapRecurring(existingRow);
    const nextName =
      input.name !== undefined ? assertNonEmpty(input.name, 'Recurring bill name') : existing.name;
    const nextAmount =
      input.amountPaise !== undefined
        ? assertIntegerPaise(input.amountPaise, 'Recurring bill amount')
        : existing.amountPaise;
    if (nextAmount <= 0) throw new Error('Recurring bill amount must be positive');
    const nextDueDate =
      input.nextDueDate !== undefined ? assertIsoDate(input.nextDueDate, 'Next due date') : existing.nextDueDate;

    this.db.run(
      `UPDATE recurring_bills
       SET name = ?, amount_paise = ?, cadence = ?, next_due_date = ?, account_id = ?, category_id = ?, notes = ?, is_active = ?
       WHERE id = ?`,
      [
        nextName,
        nextAmount,
        input.cadence ?? existing.cadence,
        nextDueDate,
        input.accountId ?? existing.accountId,
        input.categoryId ?? existing.categoryId,
        input.notes !== undefined ? input.notes : existing.notes,
        (input.isActive !== undefined ? input.isActive : existing.isActive) ? 1 : 0,
        input.id,
      ],
    );

    return this.getRecurringBillWithJoinsById(input.id);
  }

  deleteRecurringBill(id: string): void {
    this.db.run('DELETE FROM recurring_bills WHERE id = ?', [id]);
  }

  logRecurringPaid(input: PayRecurringInput): { transaction: TransactionWithJoins; bill: RecurringBillWithJoins } {
    let txId = '';
    this.db.transaction(() => {
      const row = this.db.get<RecurringRow>('SELECT * FROM recurring_bills WHERE id = ?', [input.id]);
      if (!row) {
        throw new Error(`Recurring bill not found: ${input.id}`);
      }
      const bill = mapRecurring(row);
      const paidDate = input.paidDate ? assertIsoDate(input.paidDate, 'Paid date') : todayIso();
      const amountPaise =
        input.amountPaise !== undefined
          ? assertIntegerPaise(input.amountPaise, 'Payment amount')
          : bill.amountPaise;
      const accountId = input.accountId ?? bill.accountId;

      const transaction = this.insertTransactionRow(
        {
          type: 'expense',
          amountPaise,
          date: paidDate,
          description: bill.name,
          accountId,
          categoryId: bill.categoryId,
          recurringId: bill.id,
          notes: bill.notes,
        },
        true,
      );
      txId = transaction.id;

      const nextDueDate = advanceCadenceDate(bill.nextDueDate, bill.cadence);
      this.db.run(
        'UPDATE recurring_bills SET last_paid_date = ?, next_due_date = ? WHERE id = ?',
        [paidDate, nextDueDate, bill.id],
        { skipSave: true },
      );
    });

    return {
      transaction: this.getTransactionWithJoinsById(txId),
      bill: this.getRecurringBillWithJoinsById(input.id),
    };
  }
}
