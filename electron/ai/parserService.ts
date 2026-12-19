import { randomUUID } from 'node:crypto';
import type {
  Account,
  AiRuntimeConfig,
  Category,
  ParsedDraftTransaction,
  ParseResult,
} from '../../src/shared/types';
import { parseRupeesToPaise } from '../../src/shared/format';
import { buildExtractionPrompt, type RawParsedItem } from './prompt';
import { callAiProvider, validateProviderConfig } from './providers';
import {
  isValidIsoDate,
  parseOffline,
  resolveAccountMatch,
  resolveCategoryMatch,
} from './offlineParser';

export { testAiConnection } from './providers';

function parseAmountRupeesToPaise(raw: unknown): number {
  if (typeof raw === 'number') {
    return parseRupeesToPaise(raw);
  }
  if (typeof raw === 'string') {
    const normalized = raw
      .replace(/(?<=^|\s|\d)(?:rs\.?|inr|rupees?)\.?(?=\s|\d|$|\/-)/gi, '')
      .replace(/\/-/g, '')
      .trim();
    return parseRupeesToPaise(normalized);
  }
  return 0;
}

function normalizeType(raw: unknown): 'expense' | 'income' | 'transfer' {
  if (raw === 'income' || raw === 'transfer' || raw === 'expense') {
    return raw;
  }
  return 'expense';
}

function normalizeConfidence(raw: unknown): 'high' | 'medium' | 'low' {
  if (raw === 'high' || raw === 'medium' || raw === 'low') {
    return raw;
  }
  return 'medium';
}

function normalizeAiItems(
  rawItems: RawParsedItem[],
  params: {
    referenceDate: string;
    accounts: Account[];
    categories: Category[];
  }
): ParsedDraftTransaction[] {
  const activeAccounts = params.accounts.filter((a) => !a.isArchived);
  const accountsPool = activeAccounts.length > 0 ? activeAccounts : params.accounts;
  if (accountsPool.length === 0) return [];

  const defaultAccount =
    accountsPool.find((a) => a.isDefault) ??
    accountsPool.find((a) => a.type === 'upi_bank') ??
    accountsPool[0];

  const normalized: ParsedDraftTransaction[] = [];

  for (const item of rawItems) {
    if (!item || typeof item !== 'object') continue;

    const amountPaise = parseAmountRupeesToPaise(item.amountRupees);
    if (!Number.isFinite(amountPaise) || amountPaise <= 0) {
      continue;
    }

    let type = normalizeType(item.type);
    const trimmedDate = typeof item.date === 'string' ? item.date.trim() : '';
    const date = isValidIsoDate(trimmedDate) ? trimmedDate : params.referenceDate;

    let account =
      resolveAccountMatch(item.accountName, accountsPool) ?? defaultAccount;

    let toAccountId: string | null = null;
    if (type === 'transfer') {
      const target = resolveAccountMatch(item.toAccountName, accountsPool);
      if (target && target.id !== account.id) {
        toAccountId = target.id;
      } else if (!target) {
        const alternative = accountsPool.find((a) => a.id !== account.id);
        if (alternative) {
          toAccountId = alternative.id;
        } else {
          type = 'expense';
        }
      } else {
        // target.id === account.id (self-transfer returned by AI)
        const isAtm = /\b(atm|withdraw|withdrew)\b/i.test(
          `${item.description ?? ''} ${item.rawSnippet ?? ''}`
        );
        if (isAtm && account.type === 'cash') {
          const bankAccount = accountsPool.find(
            (a) => a.type === 'upi_bank' && a.id !== account.id
          ) ?? accountsPool.find((a) => a.id !== account.id);
          if (bankAccount) {
            toAccountId = account.id;
            account = bankAccount;
          } else {
            type = 'expense';
          }
        } else {
          type = 'expense';
        }
      }
    }

    const categoryId =
      type === 'transfer'
        ? null
        : resolveCategoryMatch(item.categoryName, type, params.categories)?.id ?? null;

    const description =
      typeof item.description === 'string' && item.description.trim()
        ? item.description.trim()
        : type === 'transfer'
          ? 'Account transfer'
          : type === 'income'
            ? 'Income'
            : 'Expense';

    const merchant =
      typeof item.merchant === 'string' && item.merchant.trim()
        ? item.merchant.trim()
        : null;

    const notes =
      typeof item.notes === 'string' && item.notes.trim() ? item.notes.trim() : null;

    const rawSnippet =
      typeof item.rawSnippet === 'string' && item.rawSnippet.trim()
        ? item.rawSnippet.trim()
        : description;

    normalized.push({
      tempId: randomUUID(),
      type,
      amountPaise,
      date,
      description,
      merchant,
      accountId: account.id,
      toAccountId,
      categoryId,
      notes,
      confidence: normalizeConfidence(item.confidence),
      rawSnippet,
    });
  }

  return normalized;
}

function fallbackOfflineResult(
  params: {
    text: string;
    referenceDate: string;
    accounts: Account[];
    categories: Category[];
  },
  warning: string
): ParseResult {
  const items = parseOffline(params);
  return {
    items,
    providerUsed: 'offline',
    usedFallback: true,
    warning,
  };
}

export async function parseNaturalInput(params: {
  text: string;
  referenceDate: string;
  accounts: Account[];
  categories: Category[];
  config: AiRuntimeConfig;
}): Promise<ParseResult> {
  const trimmed = params.text.trim();
  if (!trimmed) {
    return {
      items: [],
      providerUsed: params.config.provider,
      usedFallback: false,
    };
  }

  if (params.config.provider === 'offline') {
    const items = parseOffline(params);
    return {
      items,
      providerUsed: 'offline',
      usedFallback: false,
    };
  }

  const configError = validateProviderConfig(params.config);
  if (configError) {
    return fallbackOfflineResult(
      params,
      `${configError} Used offline parser instead.`
    );
  }

  try {
    const { systemPrompt, userPrompt } = buildExtractionPrompt(params);
    const rawItems = await callAiProvider(params.config, systemPrompt, userPrompt);
    const items = normalizeAiItems(rawItems, params);

    if (items.length === 0) {
      return fallbackOfflineResult(
        params,
        'AI returned no valid transactions; used offline parser instead.'
      );
    }

    return {
      items,
      providerUsed: params.config.provider,
      usedFallback: false,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return fallbackOfflineResult(
      params,
      `AI parser failed (${message}). Used offline parser instead.`
    );
  }
}
