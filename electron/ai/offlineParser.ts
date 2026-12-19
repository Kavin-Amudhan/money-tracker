import { randomUUID } from 'node:crypto';
import type { Account, Category, ParsedDraftTransaction } from '../../src/shared/types';
import { addDaysIso, parseRupeesToPaise } from '../../src/shared/format';

const KNOWN_MERCHANTS: Array<[RegExp, string]> = [
  [/\bswiggy\b/i, 'Swiggy'],
  [/\bzomato\b/i, 'Zomato'],
  [/\bspotify\b/i, 'Spotify'],
  [/\bnetflix\b/i, 'Netflix'],
  [/\bbookmyshow\b/i, 'BookMyShow'],
  [/\buber\b/i, 'Uber'],
  [/\bola\b/i, 'Ola'],
  [/\brapido\b/i, 'Rapido'],
  [/\bamazon\b/i, 'Amazon'],
  [/\bflipkart\b/i, 'Flipkart'],
  [/\bblinkit\b/i, 'Blinkit'],
  [/\bzepto\b/i, 'Zepto'],
  [/\binstamart\b/i, 'Instamart'],
  [/\bbigbasket\b/i, 'BigBasket'],
  [/\bdmart\b/i, 'DMart'],
  [/\bmyntra\b/i, 'Myntra'],
  [/\bnykaa\b/i, 'Nykaa'],
  [/\bajio\b/i, 'Ajio'],
  [/\bstarbucks\b/i, 'Starbucks'],
  [/\bapollo\b/i, 'Apollo'],
  [/\b1mg\b/i, '1mg'],
  [/\bpharmeasy\b/i, 'PharmEasy'],
  [/\bpvr\b/i, 'PVR'],
  [/\binox\b/i, 'INOX'],
  [/\birctc\b/i, 'IRCTC'],
  [/\bjio\b/i, 'Jio'],
  [/\bairtel\b/i, 'Airtel'],
  [/\byoutube\b/i, 'YouTube'],
  [/\bhotstar\b/i, 'Hotstar'],
  [/\bchatgpt\b/i, 'ChatGPT'],
  [/\bicloud\b/i, 'iCloud'],
];

const EXPENSE_CATEGORY_RULES: Array<{ categoryHints: string[]; keywords: RegExp }> = [
  {
    categoryHints: ['food', 'dining'],
    keywords:
      /\b(chai|tea|coffee|cafe|starbucks|swiggy|zomato|food|lunch|dinner|breakfast|brunch|snack|snacks|pizza|burger|biryani|dosa|idli|samosa|maggi|momos|restaurant|mess|canteen|bakery|ice\s*cream|juice|meal|eat|thali|roll|shawarma|chicken|rice|fried|noodles|parotta|roti|naan|mutton|fish|curry|pasta|sandwich|puff|puffs|cake|pastry|sweet|sweets|chocolate|biscuit|soda|coke|pepsi|lassi|shake|smoothie)\b/i,
  },
  {
    categoryHints: ['transport', 'commute', 'travel'],
    keywords:
      /\b(auto|uber|ola|rapido|metro|bus|train|cab|taxi|petrol|diesel|fuel|parking|toll|flight|irctc|ticket|commute|rickshaw|travel|ride)\b/i,
  },
  {
    categoryHints: ['grocer'],
    keywords:
      /\b(grocery|groceries|blinkit|zepto|instamart|bigbasket|dmart|supermarket|milk|bread|eggs|vegetables|veggies|fruits|ration|kirana|curd|paneer)\b/i,
  },
  {
    categoryHints: ['bill', 'subscription'],
    keywords:
      /\b(spotify|netflix|prime|youtube|hotstar|icloud|chatgpt|subscription|subscriptions|renewed|renew|bill|bills|electricity|water|wifi|internet|broadband|jio|airtel|vi|recharge|mobile|phone|rent|pg|hostel|gas|utility|emi)\b/i,
  },
  {
    categoryHints: ['shopping'],
    keywords:
      /\b(amazon|flipkart|myntra|ajio|nykaa|meesho|shopping|clothes|shirt|tshirt|shoes|jeans|bag|watch|electronics|gadget|gadgets|headphone|earphones|charger)\b/i,
  },
  {
    categoryHints: ['entertainment'],
    keywords:
      /\b(movie|movies|bookmyshow|pvr|inox|cinema|film|game|games|steam|concert|bowling|outing|party|pub|club|arcade)\b/i,
  },
  {
    categoryHints: ['health', 'medical'],
    keywords:
      /\b(medicine|medicines|meds|pharmacy|apollo|1mg|pharmeasy|doctor|hospital|clinic|gym|fitness|protein|health|dental|checkup|lab|tablet)\b/i,
  },
  {
    categoryHints: ['personal', 'misc'],
    keywords:
      /\b(haircut|salon|barber|laundry|stationery|stationary|books|book|print|xerox|gift|donation|misc)\b/i,
  },
];

const INCOME_CATEGORY_RULES: Array<{ categoryHints: string[]; keywords: RegExp }> = [
  {
    categoryHints: ['allowance', 'family'],
    keywords: /\b(allowance|pocket\s*money|mom|dad|parents|family|home)\b/i,
  },
  {
    categoryHints: ['salary', 'stipend'],
    keywords: /\b(salary|stipend|internship|paycheck|wages|freelance|client|consulting|bonus)\b/i,
  },
  {
    categoryHints: ['refund', 'cashback'],
    keywords: /\b(refund|cashback|reward|reimbursement|reimbursed|returned)\b/i,
  },
  {
    categoryHints: ['other income', 'other'],
    keywords: /\b(income|dividend|interest|sold|sale)\b/i,
  },
];

const INCOME_SIGNAL_REGEX =
  /\b(got|received|recv|credited|earned|salary|stipend|allowance|pocket\s*money|refund|cashback|reimbursement|reimbursed|bonus|dividend|freelance|income)\b/i;

const ATM_WITHDRAWAL_REGEX = /\b(withdrew|withdraw|took\s+\d|atm|cash\s+withdrawal)\b/i;

export function splitClauses(input: string): string[] {
  const lines = input.split(/\r?\n|;/);
  const clauses: string[] = [];

  for (const line of lines) {
    // Split on commas that are NOT strictly between digits (preserves 1,200 and 1,20,000)
    const commaParts = line.split(/(?<!\d),|,(?!\d)/);
    for (const rawPart of commaParts) {
      const cleaned = rawPart
        .trim()
        .replace(/^[-*•]\s+/, '')
        .replace(/^\d+\.\s+/, '')
        .trim();
      if (cleaned.length > 0) {
        clauses.push(cleaned);
      }
    }
  }

  return clauses;
}

export function isValidIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

function extractDateFromClause(clause: string, referenceDate: string): {
  date: string;
  cleaned: string;
} {
  let working = clause;
  let resolvedDate = referenceDate;

  const dayBeforeYesterday = /\bday\s+before\s+yesterday\b/i;
  if (dayBeforeYesterday.test(working)) {
    resolvedDate = addDaysIso(referenceDate, -2);
    working = working.replace(dayBeforeYesterday, ' ');
    return { date: resolvedDate, cleaned: working };
  }

  const yesterdayOrLastNight = /\b(?:yesterday|yday|last\s+night)\b/i;
  if (yesterdayOrLastNight.test(working)) {
    resolvedDate = addDaysIso(referenceDate, -1);
    working = working.replace(yesterdayOrLastNight, ' ');
    return { date: resolvedDate, cleaned: working };
  }

  const today = /\btoday\b/i;
  if (today.test(working)) {
    resolvedDate = referenceDate;
    working = working.replace(today, ' ');
    return { date: resolvedDate, cleaned: working };
  }

  const daysAgo = /\b(\d{1,2})\s+days?\s+ago\b/i;
  const daysAgoMatch = working.match(daysAgo);
  if (daysAgoMatch) {
    const delta = parseInt(daysAgoMatch[1], 10);
    if (Number.isFinite(delta) && delta >= 0) {
      resolvedDate = addDaysIso(referenceDate, -delta);
      working = working.replace(daysAgo, ' ');
      return { date: resolvedDate, cleaned: working };
    }
  }

  const isoDate = /\b(\d{4}-\d{2}-\d{2})\b/;
  const isoMatch = working.match(isoDate);
  if (isoMatch && isValidIsoDate(isoMatch[1])) {
    resolvedDate = isoMatch[1];
    working = working.replace(isoDate, ' ');
    return { date: resolvedDate, cleaned: working };
  }

  const dmyDate = /\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b/;
  const dmyMatch = working.match(dmyDate);
  if (dmyMatch) {
    const dd = dmyMatch[1].padStart(2, '0');
    const mm = dmyMatch[2].padStart(2, '0');
    const yyyy = dmyMatch[3];
    const candidate = `${yyyy}-${mm}-${dd}`;
    if (isValidIsoDate(candidate)) {
      resolvedDate = candidate;
      working = working.replace(dmyDate, ' ');
    }
  }

  return { date: resolvedDate, cleaned: working };
}

function extractTags(clause: string): {
  accountTags: string[];
  categoryTags: string[];
  cleaned: string;
} {
  const accountTags: string[] = [];
  const categoryTags: string[] = [];

  let cleaned = clause.replace(/@([a-zA-Z0-9_-]+)/g, (_, tag: string) => {
    accountTags.push(tag.toLowerCase());
    return ' ';
  });

  cleaned = cleaned.replace(/#([a-zA-Z0-9_&-]+)/g, (_, tag: string) => {
    categoryTags.push(tag.toLowerCase());
    return ' ';
  });

  return { accountTags, categoryTags, cleaned };
}

function extractAmount(clause: string): {
  amountPaise: number;
  hasPlusPrefix: boolean;
  cleaned: string;
} {
  const amountRegex =
    /(?:^|\s)([+])?\s*(?:₹|rs\.?|inr)?\s*((?:\d{1,3}(?:,\d{2,3})+|\d+)(?:\.\d{1,2})?)\s*(k)?(?:\s*(?:\/-|rs\.?|inr|rupees?))?(?=\s|$|[.,!?;])/i;

  const match = clause.match(amountRegex);
  if (!match || !match[2]) {
    return { amountPaise: 0, hasPlusPrefix: false, cleaned: clause };
  }

  const hasPlusPrefix = match[1] === '+';
  const rawNumber = match[2].replace(/,/g, '');
  const numeric = Number.parseFloat(rawNumber);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return { amountPaise: 0, hasPlusPrefix, cleaned: clause };
  }

  const multiplier = match[3] ? 1000 : 1;
  const amountPaise = parseRupeesToPaise(numeric * multiplier);
  const cleaned = clause.replace(match[0], ' ');

  return { amountPaise, hasPlusPrefix, cleaned };
}

export function resolveAccountMatch(
  query: string | null | undefined,
  accounts: Account[]
): Account | null {
  if (!query || !query.trim() || accounts.length === 0) return null;
  const q = query.trim().toLowerCase();

  // 1. Exact name match
  const exact = accounts.find((a) => a.name.toLowerCase() === q);
  if (exact) return exact;

  // 2. Partial substring match (either direction)
  const partial = accounts.find(
    (a) => a.name.toLowerCase().includes(q) || q.includes(a.name.toLowerCase())
  );
  if (partial) return partial;

  // 3. Token overlap (e.g. "upi" -> "UPI / Bank", "bank" -> "UPI / Bank")
  const tokens = q.split(/[^a-z0-9]+/).filter((t) => t.length >= 2);
  for (const token of tokens) {
    const tokenMatch = accounts.find((a) => a.name.toLowerCase().includes(token));
    if (tokenMatch) return tokenMatch;
  }

  // 4. Keyword -> AccountType mapping
  if (/\b(upi|gpay|google\s*pay|phonepe|paytm|bhim|bank|hdfc|sbi|icici|axis|kotak)\b/i.test(q)) {
    const upiAcct = accounts.find((a) => a.type === 'upi_bank');
    if (upiAcct) return upiAcct;
  }
  if (/\bcash\b/i.test(q)) {
    const cashAcct = accounts.find((a) => a.type === 'cash');
    if (cashAcct) return cashAcct;
  }
  if (/\bsavings?\b/i.test(q)) {
    const savingsAcct = accounts.find((a) => a.type === 'savings');
    if (savingsAcct) return savingsAcct;
  }
  if (/\b(card|credit|debit)\b/i.test(q)) {
    const cardAcct = accounts.find((a) => a.type === 'card');
    if (cardAcct) return cardAcct;
  }
  if (/\bwallet\b/i.test(q)) {
    const walletAcct = accounts.find((a) => a.type === 'wallet');
    if (walletAcct) return walletAcct;
  }

  return null;
}

export function resolveCategoryMatch(
  query: string | null | undefined,
  kind: 'expense' | 'income',
  categories: Category[]
): Category | null {
  const sameKind = categories.filter((c) => c.kind === kind);
  const pool = sameKind.length > 0 ? sameKind : categories;
  if (pool.length === 0) return null;

  if (query && query.trim()) {
    const q = query.trim().toLowerCase();

    const exact = sameKind.find((c) => c.name.toLowerCase() === q);
    if (exact) return exact;

    const partial = sameKind.find(
      (c) => c.name.toLowerCase().includes(q) || q.includes(c.name.toLowerCase())
    );
    if (partial) return partial;

    const tokens = q.split(/[^a-z0-9]+/).filter((t) => t.length >= 3);
    for (const token of tokens) {
      const tokenMatch = sameKind.find((c) => c.name.toLowerCase().includes(token));
      if (tokenMatch) return tokenMatch;
    }

    // Also allow explicit tag matching across all categories if sameKind missed
    const anyExact = categories.find(
      (c) => c.name.toLowerCase() === q || c.name.toLowerCase().includes(q)
    );
    if (anyExact) return anyExact;
  }

  // Fallback category
  if (kind === 'expense') {
    return (
      sameKind.find((c) => /personal|misc/i.test(c.name)) ?? sameKind[0] ?? null
    );
  }
  return sameKind.find((c) => /other/i.test(c.name)) ?? sameKind[0] ?? null;
}

function detectCategoryFromText(
  text: string,
  kind: 'expense' | 'income',
  categories: Category[],
  categoryTags: string[]
): { category: Category | null; matchedExplicitly: boolean } {
  for (const tag of categoryTags) {
    const tagged = resolveCategoryMatch(tag, kind, categories);
    if (tagged) {
      return { category: tagged, matchedExplicitly: true };
    }
  }

  const rules = kind === 'income' ? INCOME_CATEGORY_RULES : EXPENSE_CATEGORY_RULES;
  for (const rule of rules) {
    if (rule.keywords.test(text)) {
      for (const hint of rule.categoryHints) {
        const matched = resolveCategoryMatch(hint, kind, categories);
        if (matched) {
          return { category: matched, matchedExplicitly: true };
        }
      }
    }
  }

  return {
    category: resolveCategoryMatch(null, kind, categories),
    matchedExplicitly: false,
  };
}

function extractMerchant(clause: string): string | null {
  for (const [regex, canonical] of KNOWN_MERCHANTS) {
    if (regex.test(clause)) {
      return canonical;
    }
  }
  return null;
}

function toTitleCase(text: string): string {
  const trimmed = text.replace(/\s+/g, ' ').trim();
  if (!trimmed) return '';
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
}

function buildDescription(
  cleanedText: string,
  type: 'expense' | 'income' | 'transfer',
  merchant: string | null,
  toAccount: Account | null,
  isAtmWithdrawal: boolean
): string {
  if (type === 'transfer') {
    if (isAtmWithdrawal) {
      return 'ATM cash withdrawal';
    }
    if (toAccount) {
      return `Transfer to ${toAccount.name}`;
    }
    return 'Account transfer';
  }

  let desc = cleanedText
    .trim()
    // Remove leading action verbs
    .replace(
      /^(?:paid|had|spent|got|received|recv|credited|earned|bought|ordered|renewed|renew|for|at|on)\s+/i,
      ''
    )
    // Remove trailing account prepositions like "in cash", "on upi", "in bank", "via gpay"
    .replace(
      /\b(?:in|on|via|by|through|from|using|with|into)\s+(?:cash|upi|bank|gpay|google\s*pay|phonepe|paytm|card|wallet|savings)\b/gi,
      ' '
    )
    // Remove leftover leading prepositions
    .replace(/^(?:for|at|on|in|to|from)\s+/i, '')
    // Remove trailing standalone account word when preceded by a description
    .replace(/^(.+?)\s+(?:cash|upi|bank|savings|wallet)$/i, '$1')
    .replace(/\s+/g, ' ')
    .trim();

  if (desc.length > 0) {
    if (merchant) {
      desc = desc.replace(new RegExp(`\\b${merchant}\\b`, 'i'), merchant);
    }
    return toTitleCase(desc);
  }

  if (merchant) return merchant;
  return type === 'income' ? 'Income' : 'Expense';
}

function detectNonTransferAccount(
  clause: string,
  accountTags: string[],
  activeAccounts: Account[],
  defaultAccount: Account
): { account: Account; matchedExplicitly: boolean } {
  for (const tag of accountTags) {
    const matched = resolveAccountMatch(tag, activeAccounts);
    if (matched) {
      return { account: matched, matchedExplicitly: true };
    }
  }

  const prepRegex =
    /\b(?:in|on|via|by|through|from|using|with|into)\s+([a-z0-9/_-]+(?:\s+[a-z0-9/_-]+)?)/gi;
  let match: RegExpExecArray | null;
  while ((match = prepRegex.exec(clause)) !== null) {
    const phrase = match[1];
    const matched =
      resolveAccountMatch(phrase, activeAccounts) ??
      resolveAccountMatch(phrase.split(/\s+/)[0], activeAccounts);
    if (matched) {
      return { account: matched, matchedExplicitly: true };
    }
  }

  const inlineAccountWords = clause.match(
    /\b(cash|upi|gpay|google\s*pay|phonepe|paytm|bank|savings|card|wallet)\b/i
  );
  if (inlineAccountWords) {
    const matched = resolveAccountMatch(inlineAccountWords[1], activeAccounts);
    if (matched) {
      return { account: matched, matchedExplicitly: true };
    }
  }

  return { account: defaultAccount, matchedExplicitly: false };
}

export function parseOffline(params: {
  text: string;
  referenceDate: string;
  accounts: Account[];
  categories: Category[];
}): ParsedDraftTransaction[] {
  const activeAccounts = params.accounts.filter((a) => !a.isArchived);
  const accountsPool = activeAccounts.length > 0 ? activeAccounts : params.accounts;
  if (accountsPool.length === 0) return [];

  const defaultAccount =
    accountsPool.find((a) => a.isDefault) ??
    accountsPool.find((a) => a.type === 'upi_bank') ??
    accountsPool[0];

  const clauses = splitClauses(params.text);
  const drafts: ParsedDraftTransaction[] = [];

  for (const rawSnippet of clauses) {
    const dateStep = extractDateFromClause(rawSnippet, params.referenceDate);
    const tagStep = extractTags(dateStep.cleaned);
    const amountStep = extractAmount(tagStep.cleaned);

    if (amountStep.amountPaise <= 0) {
      continue;
    }

    const isAtmWithdrawal =
      ATM_WITHDRAWAL_REGEX.test(rawSnippet) &&
      (/\batm\b/i.test(rawSnippet) || /\bcash\b/i.test(rawSnippet));

    if (isAtmWithdrawal) {
      const cashAccount =
        accountsPool.find((a) => a.type === 'cash') ??
        resolveAccountMatch('cash', accountsPool);
      const explicitFrom = rawSnippet.match(/\bfrom\s+([a-z0-9/_-]+)\b/i);
      const explicitFromAcct =
        explicitFrom && !/^atm$/i.test(explicitFrom[1])
          ? resolveAccountMatch(explicitFrom[1], accountsPool)
          : null;
      const bankAccount =
        (explicitFromAcct && explicitFromAcct.id !== cashAccount?.id
          ? explicitFromAcct
          : null) ??
        accountsPool.find((a) => a.type === 'upi_bank' && a.id !== cashAccount?.id) ??
        accountsPool.find((a) => a.id !== cashAccount?.id) ??
        defaultAccount;

      if (cashAccount && bankAccount && cashAccount.id !== bankAccount.id) {
        drafts.push({
          tempId: randomUUID(),
          type: 'transfer',
          amountPaise: amountStep.amountPaise,
          date: dateStep.date,
          description: 'ATM cash withdrawal',
          merchant: null,
          accountId: bankAccount.id,
          toAccountId: cashAccount.id,
          categoryId: null,
          notes: null,
          confidence: 'high',
          rawSnippet,
        });
        continue;
      }
    }

    // Check explicit transfer syntax: "from X to Y" or "moved/transferred ... X to Y"
    const transferFromTo =
      amountStep.cleaned.match(/\bfrom\s+([a-z0-9/_ -]+?)\s+to\s+([a-z0-9/_ -]+)$/i) ??
      amountStep.cleaned.match(
        /\b(?:moved|transfer(?:red)?|shifted|sent)\s+([a-z0-9/_ -]+?)\s+(?:to|->)\s+([a-z0-9/_ -]+)$/i
      );

    if (transferFromTo) {
      const fromAcct = resolveAccountMatch(transferFromTo[1], accountsPool);
      const toAcct = resolveAccountMatch(transferFromTo[2], accountsPool);
      if (fromAcct && toAcct && fromAcct.id !== toAcct.id) {
        drafts.push({
          tempId: randomUUID(),
          type: 'transfer',
          amountPaise: amountStep.amountPaise,
          date: dateStep.date,
          description: buildDescription(amountStep.cleaned, 'transfer', null, toAcct, false),
          merchant: null,
          accountId: fromAcct.id,
          toAccountId: toAcct.id,
          categoryId: null,
          notes: null,
          confidence: 'high',
          rawSnippet,
        });
        continue;
      }
    }

    const type: 'expense' | 'income' =
      amountStep.hasPlusPrefix || INCOME_SIGNAL_REGEX.test(rawSnippet)
        ? 'income'
        : 'expense';

    const accountRes = detectNonTransferAccount(
      amountStep.cleaned,
      tagStep.accountTags,
      accountsPool,
      defaultAccount
    );

    const categoryRes = detectCategoryFromText(
      rawSnippet,
      type,
      params.categories,
      tagStep.categoryTags
    );

    const merchant = extractMerchant(rawSnippet);
    const description = buildDescription(
      amountStep.cleaned,
      type,
      merchant,
      null,
      false
    );

    const confidence: 'high' | 'medium' | 'low' =
      categoryRes.matchedExplicitly && accountRes.matchedExplicitly
        ? 'high'
        : categoryRes.matchedExplicitly || accountRes.matchedExplicitly
          ? 'medium'
          : 'medium';

    drafts.push({
      tempId: randomUUID(),
      type,
      amountPaise: amountStep.amountPaise,
      date: dateStep.date,
      description,
      merchant,
      accountId: accountRes.account.id,
      toAccountId: null,
      categoryId: categoryRes.category?.id ?? null,
      notes: null,
      confidence,
      rawSnippet,
    });
  }

  return drafts;
}
