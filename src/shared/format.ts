import type { RecurringCadence } from './types';

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function parseIsoParts(dateIso: string): { year: number; month: number; day: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateIso ?? '').trim());
  if (!match) {
    const today = todayIso();
    const [y, m, d] = today.split('-').map(Number);
    return { year: y, month: m, day: d };
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    const today = todayIso();
    const [y, m, d] = today.split('-').map(Number);
    return { year: y, month: m, day: d };
  }
  return { year, month, day };
}

export function formatMoney(
  paise: number,
  symbol = '₹',
  locale = 'en-IN',
  opts?: { signed?: boolean; compact?: boolean }
): string {
  const safePaise = Number.isFinite(paise) ? Math.round(paise) : 0;
  const isNeg = safePaise < 0;
  const absRupees = Math.abs(safePaise) / 100;
  const hasFraction = Math.abs(safePaise) % 100 !== 0;

  const formatWithLocale = (loc: string): string => {
    if (opts?.compact && absRupees >= 1000) {
      return new Intl.NumberFormat(loc, {
        notation: 'compact',
        maximumFractionDigits: 1,
      }).format(absRupees);
    }
    return new Intl.NumberFormat(loc, {
      minimumFractionDigits: hasFraction ? 2 : 0,
      maximumFractionDigits: hasFraction ? 2 : 0,
    }).format(absRupees);
  };

  let formatted: string;
  try {
    formatted = formatWithLocale(locale);
  } catch {
    formatted = formatWithLocale('en-IN');
  }

  let prefix = '';
  if (isNeg) {
    prefix = '-';
  } else if (opts?.signed && safePaise > 0) {
    prefix = '+';
  }

  return `${prefix}${symbol}${formatted}`;
}

export function parseRupeesToPaise(value: string | number): number {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 0;
    return Math.round(value * 100);
  }

  const cleaned = String(value ?? '')
    .replace(/[₹$€£,\s]/g, '')
    .trim()
    .replace(/^([+-]?)(?:rs\.?|inr)/i, '$1')
    .replace(/\/-$/, '');

  if (!cleaned || !/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(cleaned)) {
    return 0;
  }

  const parsed = Number.parseFloat(cleaned);
  if (!Number.isFinite(parsed)) return 0;
  return Math.round(parsed * 100);
}

export function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

export function addDaysIso(dateIso: string, deltaDays: number): string {
  const { year, month, day } = parseIsoParts(dateIso);
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

export function advanceCadenceDate(dateIso: string, cadence: RecurringCadence): string {
  if (cadence === 'weekly') {
    return addDaysIso(dateIso, 7);
  }

  const { year, month, day } = parseIsoParts(dateIso);

  if (cadence === 'monthly') {
    const totalMonths = year * 12 + (month - 1) + 1;
    const targetYear = Math.floor(totalMonths / 12);
    const targetMonthIndex = totalMonths % 12; // 0-based
    const maxDay = new Date(Date.UTC(targetYear, targetMonthIndex + 1, 0)).getUTCDate();
    const clampedDay = Math.min(day, maxDay);
    return `${targetYear}-${pad2(targetMonthIndex + 1)}-${pad2(clampedDay)}`;
  }

  // yearly
  const targetYear = year + 1;
  const maxDay = new Date(Date.UTC(targetYear, month, 0)).getUTCDate();
  const clampedDay = Math.min(day, maxDay);
  return `${targetYear}-${pad2(month)}-${pad2(clampedDay)}`;
}

export function formatDateShort(dateIso: string): string {
  const today = todayIso();
  if (dateIso === today) return 'Today';
  if (dateIso === addDaysIso(today, -1)) return 'Yesterday';

  const { year, month, day } = parseIsoParts(dateIso);
  const monthName = SHORT_MONTHS[month - 1] ?? 'Jan';
  const currentYear = Number(today.slice(0, 4));
  if (year === currentYear) {
    return `${monthName} ${day}`;
  }
  return `${monthName} ${day}, ${year}`;
}

export function formatMonthLabel(yyyyMm: string): string {
  const match = /^(\d{4})-(\d{2})/.exec(yyyyMm.trim());
  if (!match) return yyyyMm;
  const yearShort = match[1].slice(-2);
  const monthIndex = Number(match[2]) - 1;
  const monthName = SHORT_MONTHS[monthIndex] ?? match[2];
  return `${monthName} '${yearShort}`;
}
