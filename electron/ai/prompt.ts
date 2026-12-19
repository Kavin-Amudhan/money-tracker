import type { Account, Category } from '../../src/shared/types';

export interface RawParsedItem {
  type: 'expense' | 'income' | 'transfer';
  amountRupees: number;
  date: string;
  description: string;
  merchant: string | null;
  accountName: string;
  toAccountName: string | null;
  categoryName: string | null;
  notes: string | null;
  confidence: 'high' | 'medium' | 'low';
  rawSnippet: string;
}

export interface BuiltPrompt {
  systemPrompt: string;
  userPrompt: string;
}

export function buildExtractionPrompt(params: {
  text: string;
  referenceDate: string;
  accounts: Account[];
  categories: Category[];
}): BuiltPrompt {
  const activeAccounts = params.accounts.filter((a) => !a.isArchived);
  const accountList = (activeAccounts.length > 0 ? activeAccounts : params.accounts)
    .map((a) => `- "${a.name}" (${a.type}${a.isDefault ? ', default' : ''})`)
    .join('\n');

  const expenseCategories = params.categories
    .filter((c) => c.kind === 'expense')
    .map((c) => `"${c.name}"`)
    .join(', ');

  const incomeCategories = params.categories
    .filter((c) => c.kind === 'income')
    .map((c) => `"${c.name}"`)
    .join(', ');

  const systemPrompt = [
    'You are CashTrack Parser, an exact financial transaction extractor for Indian personal expenses, income, and transfers.',
    'Extract every distinct transaction mentioned in the user text and return STRICT JSON ONLY (no markdown fences, no commentary).',
    '',
    'Output schema:',
    '{',
    '  "items": [',
    '    {',
    '      "type": "expense" | "income" | "transfer",',
    '      "amountRupees": number,',
    '      "date": "YYYY-MM-DD",',
    '      "description": string,',
    '      "merchant": string | null,',
    '      "accountName": string,',
    '      "toAccountName": string | null,',
    '      "categoryName": string | null,',
    '      "notes": string | null,',
    '      "confidence": "high" | "medium" | "low",',
    '      "rawSnippet": string',
    '    }',
    '  ]',
    '}',
    '',
    'Rules:',
    `- Reference date ("today"): ${params.referenceDate} (YYYY-MM-DD). Resolve relative dates like "yesterday" or "2 days ago" relative to ${params.referenceDate}.`,
    '- "amountRupees" must be a positive number in INR (e.g. 45, 280, 1250.5).',
    '- Use "transfer" for moving money between accounts ("moved 2000 from upi to savings") AND ATM cash withdrawals ("withdrew 500 cash from atm" -> accountName: UPI/Bank account, toAccountName: Cash account, categoryName: null).',
    '- For "expense" or "income", "toAccountName" must be null and "categoryName" must be one of the matching categories below.',
    '- Match "accountName" and "toAccountName" to the exact account names listed below. If unspecified, use the default account.',
    '- Keep "description" concise and clean (e.g., "Chai", "Swiggy order", "ATM cash withdrawal", "Spotify renewal").',
    '',
    'Available accounts:',
    accountList || '- "UPI / Bank" (upi_bank, default)',
    '',
    `Expense categories: ${expenseCategories || '"Personal & Misc"'}`,
    `Income categories: ${incomeCategories || '"Other Income"'}`,
  ].join('\n');

  const userPrompt = `Extract transactions from:\n${params.text.trim()}`;

  return { systemPrompt, userPrompt };
}
