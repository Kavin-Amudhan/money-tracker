import { todayIso } from '../../../src/shared/format';
import type {
  Account,
  AccountWithBalance,
  Category,
  CreateAccountInput,
  CreateCategoryInput,
  ReconcileAccountInput,
  TransactionWithJoins,
  UpdateAccountInput,
  UpdateCategoryInput,
} from '../../../src/shared/types';
import { CashTrackDb } from '../database';
import {
  type AccountRow,
  type CategoryRow,
  assertIntegerPaise,
  assertIsoDate,
  assertNonEmpty,
  genId,
  mapAccount,
  mapCategory,
  nowIso,
} from '../helpers';
import type { TransactionsRepo } from './transactionsRepo';

export class AccountsRepo {
  constructor(
    private readonly db: CashTrackDb,
    private readonly transactions: TransactionsRepo,
  ) {}

  listAccounts(includeArchived = false, referenceDate: string = todayIso()): AccountWithBalance[] {
    const currentMonth = referenceDate.slice(0, 7);
    const whereClause = includeArchived ? '' : 'WHERE a.is_archived = 0';
    const rows = this.db.all<AccountRow>(
      `SELECT * FROM accounts a ${whereClause} ORDER BY a.is_archived ASC, a.sort_order ASC, a.created_at ASC`,
    );

    const balanceRows = this.db.all<{
      account_id: string;
      delta_paise: number;
      month_inflow: number;
      month_outflow: number;
    }>(
      `SELECT
         acc.id AS account_id,
         COALESCE(SUM(
           CASE
             WHEN t.type = 'income' AND t.account_id = acc.id THEN t.amount_paise
             WHEN t.type = 'expense' AND t.account_id = acc.id THEN -t.amount_paise
             WHEN t.type = 'transfer' AND t.account_id = acc.id THEN -t.amount_paise
             WHEN t.type = 'transfer' AND t.to_account_id = acc.id THEN t.amount_paise
             WHEN t.type = 'adjustment' AND t.account_id = acc.id THEN t.amount_paise
             ELSE 0
           END
         ), 0) AS delta_paise,
         COALESCE(SUM(
           CASE
             WHEN substr(t.date, 1, 7) = ? THEN
               CASE
                 WHEN t.type = 'income' AND t.account_id = acc.id THEN t.amount_paise
                 WHEN t.type = 'transfer' AND t.to_account_id = acc.id THEN t.amount_paise
                 WHEN t.type = 'adjustment' AND t.account_id = acc.id AND t.amount_paise > 0 THEN t.amount_paise
                 ELSE 0
               END
             ELSE 0
           END
         ), 0) AS month_inflow,
         COALESCE(SUM(
           CASE
             WHEN substr(t.date, 1, 7) = ? THEN
               CASE
                 WHEN t.type = 'expense' AND t.account_id = acc.id THEN t.amount_paise
                 WHEN t.type = 'transfer' AND t.account_id = acc.id THEN t.amount_paise
                 WHEN t.type = 'adjustment' AND t.account_id = acc.id AND t.amount_paise < 0 THEN -t.amount_paise
                 ELSE 0
               END
             ELSE 0
           END
         ), 0) AS month_outflow
       FROM accounts acc
       LEFT JOIN transactions t ON t.account_id = acc.id OR t.to_account_id = acc.id
       GROUP BY acc.id`,
      [currentMonth, currentMonth],
    );

    const metricsById = new Map(
      balanceRows.map((r) => [
        r.account_id,
        {
          deltaPaise: Number(r.delta_paise),
          monthInflowPaise: Number(r.month_inflow),
          monthOutflowPaise: Number(r.month_outflow),
        },
      ]),
    );

    return rows.map((row) => {
      const base = mapAccount(row);
      const m = metricsById.get(base.id) ?? { deltaPaise: 0, monthInflowPaise: 0, monthOutflowPaise: 0 };
      return {
        ...base,
        currentBalancePaise: base.openingBalancePaise + m.deltaPaise,
        monthInflowPaise: m.monthInflowPaise,
        monthOutflowPaise: m.monthOutflowPaise,
      };
    });
  }

  getAccountById(id: string): Account | null {
    const row = this.db.get<AccountRow>('SELECT * FROM accounts WHERE id = ?', [id]);
    return row ? mapAccount(row) : null;
  }

  getAccountWithBalanceById(id: string, referenceDate: string = todayIso()): AccountWithBalance {
    const found = this.listAccounts(true, referenceDate).find((a) => a.id === id);
    if (!found) {
      throw new Error(`Account not found: ${id}`);
    }
    return found;
  }

  getAccountCurrentBalance(accountId: string): number {
    const row = this.db.get<{ balance_paise: number }>(
      `SELECT
         a.opening_balance_paise + COALESCE(SUM(
           CASE
             WHEN t.type = 'income' AND t.account_id = a.id THEN t.amount_paise
             WHEN t.type = 'expense' AND t.account_id = a.id THEN -t.amount_paise
             WHEN t.type = 'transfer' AND t.account_id = a.id THEN -t.amount_paise
             WHEN t.type = 'transfer' AND t.to_account_id = a.id THEN t.amount_paise
             WHEN t.type = 'adjustment' AND t.account_id = a.id THEN t.amount_paise
             ELSE 0
           END
         ), 0) AS balance_paise
       FROM accounts a
       LEFT JOIN transactions t ON t.account_id = a.id OR t.to_account_id = a.id
       WHERE a.id = ?
       GROUP BY a.id`,
      [accountId],
    );
    if (!row) {
      throw new Error(`Account not found: ${accountId}`);
    }
    return Number(row.balance_paise);
  }

  createAccount(input: CreateAccountInput): AccountWithBalance {
    const name = assertNonEmpty(input.name, 'Account name');
    const openingPaise = assertIntegerPaise(input.openingBalancePaise, 'Opening balance');
    const id = genId('acc');
    const createdAt = nowIso();

    this.db.transaction(() => {
      if (input.isDefault) {
        this.db.run('UPDATE accounts SET is_default = 0', [], { skipSave: true });
      }
      const maxSort = this.db.get<{ max_sort: number | null }>('SELECT MAX(sort_order) AS max_sort FROM accounts');
      const sortOrder = (maxSort?.max_sort ?? 0) + 1;

      this.db.run(
        `INSERT INTO accounts (id, name, type, opening_balance_paise, color, icon, is_default, is_archived, sort_order, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
        [id, name, input.type, openingPaise, input.color, input.icon, input.isDefault ? 1 : 0, sortOrder, createdAt],
        { skipSave: true },
      );
    });

    return this.getAccountWithBalanceById(id);
  }

  updateAccount(input: UpdateAccountInput): AccountWithBalance {
    const existing = this.getAccountById(input.id);
    if (!existing) {
      throw new Error(`Account not found: ${input.id}`);
    }

    this.db.transaction(() => {
      const nextName = input.name !== undefined ? assertNonEmpty(input.name, 'Account name') : existing.name;
      const nextType = input.type ?? existing.type;
      const nextOpening =
        input.openingBalancePaise !== undefined
          ? assertIntegerPaise(input.openingBalancePaise, 'Opening balance')
          : existing.openingBalancePaise;
      const nextColor = input.color ?? existing.color;
      const nextIcon = input.icon ?? existing.icon;
      const nextIsDefault = input.isDefault !== undefined ? input.isDefault : existing.isDefault;
      const nextIsArchived = input.isArchived !== undefined ? input.isArchived : existing.isArchived;

      if (nextIsArchived && !existing.isArchived) {
        const otherActive = this.db.get<{ count: number }>(
          'SELECT COUNT(*) AS count FROM accounts WHERE is_archived = 0 AND id != ?',
          [input.id],
        );
        if (!otherActive || Number(otherActive.count) === 0) {
          throw new Error('Cannot archive the last remaining active account');
        }
      }

      if (input.isDefault) {
        this.db.run('UPDATE accounts SET is_default = 0 WHERE id != ?', [input.id], { skipSave: true });
      }

      this.db.run(
        `UPDATE accounts
         SET name = ?, type = ?, opening_balance_paise = ?, color = ?, icon = ?, is_default = ?, is_archived = ?
         WHERE id = ?`,
        [
          nextName,
          nextType,
          nextOpening,
          nextColor,
          nextIcon,
          nextIsDefault && !nextIsArchived ? 1 : 0,
          nextIsArchived ? 1 : 0,
          input.id,
        ],
        { skipSave: true },
      );

      if (nextIsArchived) {
        const hasDefault = this.db.get<{ id: string }>(
          'SELECT id FROM accounts WHERE is_archived = 0 AND is_default = 1 LIMIT 1',
        );
        if (!hasDefault) {
          const nextActive = this.db.get<{ id: string }>(
            'SELECT id FROM accounts WHERE is_archived = 0 ORDER BY sort_order ASC, created_at ASC LIMIT 1',
          );
          if (nextActive) {
            this.db.run('UPDATE accounts SET is_default = 1 WHERE id = ?', [nextActive.id], { skipSave: true });
          }
        }
      }
    });

    return this.getAccountWithBalanceById(input.id);
  }

  archiveAccount(id: string, isArchived = true): void {
    const existing = this.getAccountById(id);
    if (!existing) {
      throw new Error(`Account not found: ${id}`);
    }

    this.db.transaction(() => {
      if (isArchived) {
        if (!existing.isArchived) {
          const otherActive = this.db.get<{ count: number }>(
            'SELECT COUNT(*) AS count FROM accounts WHERE is_archived = 0 AND id != ?',
            [id],
          );
          if (!otherActive || Number(otherActive.count) === 0) {
            throw new Error('Cannot archive the last remaining active account');
          }
        }
        this.db.run('UPDATE accounts SET is_archived = 1, is_default = 0 WHERE id = ?', [id], { skipSave: true });
        const hasDefault = this.db.get<{ id: string }>(
          'SELECT id FROM accounts WHERE is_archived = 0 AND is_default = 1 LIMIT 1',
        );
        if (!hasDefault) {
          const nextActive = this.db.get<{ id: string }>(
            'SELECT id FROM accounts WHERE is_archived = 0 ORDER BY sort_order ASC, created_at ASC LIMIT 1',
          );
          if (nextActive) {
            this.db.run('UPDATE accounts SET is_default = 1 WHERE id = ?', [nextActive.id], { skipSave: true });
          }
        }
      } else {
        this.db.run('UPDATE accounts SET is_archived = 0 WHERE id = ?', [id], { skipSave: true });
      }
    });
  }

  reconcileAccount(input: ReconcileAccountInput): TransactionWithJoins | null {
    const currentBalancePaise = this.getAccountCurrentBalance(input.accountId);
    const targetPaise = assertIntegerPaise(input.actualBalancePaise, 'Actual balance');
    const diff = targetPaise - currentBalancePaise;
    if (diff === 0) {
      return null;
    }

    return this.transactions.createTransaction({
      type: 'adjustment',
      amountPaise: diff,
      date: input.date ? assertIsoDate(input.date, 'Reconciliation date') : todayIso(),
      description: 'Balance reconciliation',
      accountId: input.accountId,
      notes: input.notes ?? null,
    });
  }

  listCategories(): Category[] {
    const rows = this.db.all<CategoryRow>(
      'SELECT * FROM categories ORDER BY kind ASC, sort_order ASC, name ASC',
    );
    return rows.map(mapCategory);
  }

  createCategory(input: CreateCategoryInput): Category {
    const name = assertNonEmpty(input.name, 'Category name');
    const id = genId('cat');
    return this.db.transaction(() => {
      const maxSort = this.db.get<{ max_sort: number | null }>(
        'SELECT MAX(sort_order) AS max_sort FROM categories WHERE kind = ?',
        [input.kind],
      );
      const sortOrder = (maxSort?.max_sort ?? 0) + 1;
      this.db.run(
        `INSERT INTO categories (id, name, kind, color, icon, is_system, sort_order)
         VALUES (?, ?, ?, ?, ?, 0, ?)`,
        [id, name, input.kind, input.color, input.icon, sortOrder],
        { skipSave: true },
      );
      const created = this.db.get<CategoryRow>('SELECT * FROM categories WHERE id = ?', [id]);
      if (!created) throw new Error('Failed to create category');
      return mapCategory(created);
    });
  }

  updateCategory(input: UpdateCategoryInput): Category {
    const existing = this.db.get<CategoryRow>('SELECT * FROM categories WHERE id = ?', [input.id]);
    if (!existing) {
      throw new Error(`Category not found: ${input.id}`);
    }
    const nextName = input.name !== undefined ? assertNonEmpty(input.name, 'Category name') : existing.name;
    const nextColor = input.color ?? existing.color;
    const nextIcon = input.icon ?? existing.icon;
    this.db.run('UPDATE categories SET name = ?, color = ?, icon = ? WHERE id = ?', [
      nextName,
      nextColor,
      nextIcon,
      input.id,
    ]);
    const updated = this.db.get<CategoryRow>('SELECT * FROM categories WHERE id = ?', [input.id]);
    if (!updated) throw new Error('Failed to update category');
    return mapCategory(updated);
  }

  deleteCategory(id: string): void {
    const existing = this.db.get<CategoryRow>('SELECT * FROM categories WHERE id = ?', [id]);
    if (!existing) {
      throw new Error(`Category not found: ${id}`);
    }
    if (existing.is_system) {
      throw new Error('System categories cannot be deleted');
    }

    const fallbackId = existing.kind === 'expense' ? 'cat_personal_misc' : 'cat_other_income';
    this.db.transaction(() => {
      const fallbackExists = this.db.get<{ id: string }>('SELECT id FROM categories WHERE id = ?', [fallbackId]);
      if (fallbackExists) {
        this.db.run('UPDATE recurring_bills SET category_id = ? WHERE category_id = ?', [fallbackId, id], {
          skipSave: true,
        });
        this.db.run('UPDATE transactions SET category_id = ? WHERE category_id = ?', [fallbackId, id], {
          skipSave: true,
        });
      }
      this.db.run('DELETE FROM categories WHERE id = ?', [id], { skipSave: true });
    });
  }
}
