import { addDaysIso, formatMonthLabel, todayIso } from '../../../src/shared/format';
import type { OverviewStats, TransactionType } from '../../../src/shared/types';
import { CashTrackDb } from '../database';
import { shiftMonth } from '../helpers';
import type { AccountsRepo } from './accountsRepo';

export class AnalyticsRepo {
  constructor(
    private readonly db: CashTrackDb,
    private readonly accounts: AccountsRepo,
  ) {}

  getOverview(referenceDate: string = todayIso()): OverviewStats {
    const accounts = this.accounts.listAccounts(false, referenceDate);
    const totalBalancePaise = accounts.reduce((sum, acc) => sum + acc.currentBalancePaise, 0);

    const cutoff30d = addDaysIso(referenceDate, 30);
    const upcomingRow = this.db.get<{ total_paise: number; bill_count: number }>(
      `SELECT COALESCE(SUM(amount_paise), 0) AS total_paise, COUNT(*) AS bill_count
       FROM recurring_bills
       WHERE is_active = 1 AND next_due_date <= ?`,
      [cutoff30d],
    );
    const upcomingBills30dPaise = Number(upcomingRow?.total_paise ?? 0);
    const upcomingBillsCount = Number(upcomingRow?.bill_count ?? 0);
    const netAfterBillsPaise = totalBalancePaise - upcomingBills30dPaise;

    const currentMonth = referenceDate.slice(0, 7);
    const prevMonth = shiftMonth(currentMonth, -1);

    const monthTotals = this.db.all<{ month: string; type: TransactionType; total: number }>(
      `SELECT substr(date, 1, 7) AS month, type, COALESCE(SUM(amount_paise), 0) AS total
       FROM transactions
       WHERE substr(date, 1, 7) IN (?, ?) AND type IN ('expense', 'income')
       GROUP BY substr(date, 1, 7), type`,
      [currentMonth, prevMonth],
    );

    let monthSpentPaise = 0;
    let prevMonthSpentPaise = 0;
    let monthIncomePaise = 0;

    for (const row of monthTotals) {
      const val = Number(row.total);
      if (row.month === currentMonth && row.type === 'expense') monthSpentPaise = val;
      if (row.month === prevMonth && row.type === 'expense') prevMonthSpentPaise = val;
      if (row.month === currentMonth && row.type === 'income') monthIncomePaise = val;
    }

    const start7d = addDaysIso(referenceDate, -6);
    const start30d = addDaysIso(referenceDate, -29);

    const spent7dRow = this.db.get<{ total: number }>(
      `SELECT COALESCE(SUM(amount_paise), 0) AS total
       FROM transactions
       WHERE type = 'expense' AND date >= ? AND date <= ?`,
      [start7d, referenceDate],
    );
    const avgDaily7dPaise = Math.round(Number(spent7dRow?.total ?? 0) / 7);

    const dailyRows = this.db.all<{ date: string; type: TransactionType; total: number }>(
      `SELECT date, type, COALESCE(SUM(amount_paise), 0) AS total
       FROM transactions
       WHERE type IN ('expense', 'income') AND date >= ? AND date <= ?
       GROUP BY date, type`,
      [start30d, referenceDate],
    );

    const dailyMap = new Map<string, { spentPaise: number; incomePaise: number }>();
    for (const row of dailyRows) {
      const entry = dailyMap.get(row.date) ?? { spentPaise: 0, incomePaise: 0 };
      if (row.type === 'expense') entry.spentPaise = Number(row.total);
      if (row.type === 'income') entry.incomePaise = Number(row.total);
      dailyMap.set(row.date, entry);
    }

    const dailyTrend: Array<{ date: string; spentPaise: number; incomePaise: number }> = [];
    let total30dSpent = 0;
    for (let i = 29; i >= 0; i -= 1) {
      const d = addDaysIso(referenceDate, -i);
      const val = dailyMap.get(d) ?? { spentPaise: 0, incomePaise: 0 };
      total30dSpent += val.spentPaise;
      dailyTrend.push({
        date: d,
        spentPaise: val.spentPaise,
        incomePaise: val.incomePaise,
      });
    }
    const avgDaily30dPaise = Math.round(total30dSpent / 30);

    const earliest6m = `${shiftMonth(currentMonth, -5)}-01`;
    const monthlyRows = this.db.all<{ month: string; type: TransactionType; total: number }>(
      `SELECT substr(date, 1, 7) AS month, type, COALESCE(SUM(amount_paise), 0) AS total
       FROM transactions
       WHERE type IN ('expense', 'income') AND date >= ? AND substr(date, 1, 7) <= ?
       GROUP BY substr(date, 1, 7), type`,
      [earliest6m, currentMonth],
    );

    const monthlyMap = new Map<string, { spentPaise: number; incomePaise: number }>();
    for (const row of monthlyRows) {
      const entry = monthlyMap.get(row.month) ?? { spentPaise: 0, incomePaise: 0 };
      if (row.type === 'expense') entry.spentPaise = Number(row.total);
      if (row.type === 'income') entry.incomePaise = Number(row.total);
      monthlyMap.set(row.month, entry);
    }

    const monthlyTrend: Array<{ month: string; label: string; spentPaise: number; incomePaise: number }> = [];
    for (let i = 5; i >= 0; i -= 1) {
      const m = shiftMonth(currentMonth, -i);
      const val = monthlyMap.get(m) ?? { spentPaise: 0, incomePaise: 0 };
      monthlyTrend.push({
        month: m,
        label: formatMonthLabel(m),
        spentPaise: val.spentPaise,
        incomePaise: val.incomePaise,
      });
    }

    const categoryRows = this.db.all<{
      category_id: string | null;
      name: string | null;
      color: string | null;
      total: number;
      cnt: number;
    }>(
      `SELECT
         t.category_id,
         c.name,
         c.color,
         COALESCE(SUM(t.amount_paise), 0) AS total,
         COUNT(*) AS cnt
       FROM transactions t
       LEFT JOIN categories c ON t.category_id = c.id
       WHERE t.type = 'expense' AND substr(t.date, 1, 7) = ?
       GROUP BY t.category_id
       ORDER BY total DESC`,
      [currentMonth],
    );

    const categoryBreakdown = categoryRows.map((row) => {
      const totalPaise = Number(row.total);
      const percentage =
        monthSpentPaise > 0 ? Math.round((totalPaise / monthSpentPaise) * 1000) / 10 : 0;
      return {
        categoryId: row.category_id ?? 'uncategorized',
        name: row.name ?? 'Uncategorized',
        color: row.color ?? '#71717a',
        totalPaise,
        count: Number(row.cnt),
        percentage,
      };
    });

    const investmentRow = this.db.get<{
      total_value: number;
      total_invested: number;
      cnt: number;
    }>(
      `SELECT
         COALESCE(SUM(current_value_paise), 0) AS total_value,
         COALESCE(SUM(invested_paise), 0) AS total_invested,
         COUNT(*) AS cnt
       FROM investments`,
    );
    const investmentsValuePaise = Number(investmentRow?.total_value ?? 0);
    const investmentsInvestedPaise = Number(investmentRow?.total_invested ?? 0);
    const investmentsPnlPaise = investmentsValuePaise - investmentsInvestedPaise;
    const investmentsCount = Number(investmentRow?.cnt ?? 0);
    const netWorthPaise = totalBalancePaise + investmentsValuePaise;

    const debtRow = this.db.get<{
      owed_to_me: number;
      i_owe: number;
      open_count: number;
      people_count: number;
    }>(
      `SELECT
         COALESCE(SUM(CASE WHEN direction = 'owed_to_me' THEN MAX(0, amount_paise - paid_paise) ELSE 0 END), 0) AS owed_to_me,
         COALESCE(SUM(CASE WHEN direction = 'i_owe' THEN MAX(0, amount_paise - paid_paise) ELSE 0 END), 0) AS i_owe,
         COUNT(*) AS open_count,
         COUNT(DISTINCT LOWER(TRIM(person_name))) AS people_count
       FROM debts
       WHERE status = 'open'`,
    );
    const debtsOwedToMePaise = Number(debtRow?.owed_to_me ?? 0);
    const debtsIOwePaise = Number(debtRow?.i_owe ?? 0);
    const debtsNetPaise = debtsOwedToMePaise - debtsIOwePaise;
    const debtsOpenCount = Number(debtRow?.open_count ?? 0);
    const debtsPeopleCount = Number(debtRow?.people_count ?? 0);

    return {
      totalBalancePaise,
      upcomingBills30dPaise,
      upcomingBillsCount,
      netAfterBillsPaise,
      monthSpentPaise,
      prevMonthSpentPaise,
      monthIncomePaise,
      avgDaily7dPaise,
      avgDaily30dPaise,
      dailyTrend,
      monthlyTrend,
      categoryBreakdown,
      investmentsValuePaise,
      investmentsInvestedPaise,
      investmentsPnlPaise,
      investmentsCount,
      netWorthPaise,
      debtsOwedToMePaise,
      debtsIOwePaise,
      debtsNetPaise,
      debtsOpenCount,
      debtsPeopleCount,
    };
  }
}
