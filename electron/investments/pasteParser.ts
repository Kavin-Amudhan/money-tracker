import { randomUUID } from 'node:crypto';
import type {
  AiRuntimeConfig,
  InvestmentAssetType,
  ParsedDraftHolding,
  ParseHoldingsResult,
  ScreenshotImageInput,
} from '../../src/shared/types';
import { parseRupeesToPaise } from '../../src/shared/format';
import {
  AiProviderError,
  callAiProvider,
  extractGeminiResponseText,
  extractJsonPayload,
  validateProviderConfig,
} from '../ai/providers';
import { KNOWN_NSE_TICKERS } from './priceService';
import { extractTextFromImageWindowsOcr } from './windowsOcr';

interface RawAiHolding {
  name?: unknown;
  assetType?: unknown;
  symbol?: unknown;
  isin?: unknown;
  quantity?: unknown;
  avgBuyPriceRupees?: unknown;
  currentPriceRupees?: unknown;
  investedRupees?: unknown;
  currentValueRupees?: unknown;
  dayChangePct?: unknown;
  confidence?: unknown;
  rawSnippet?: unknown;
}

const VISION_REMOTE_TIMEOUT_MS = 30_000;
const VISION_OLLAMA_TIMEOUT_MS = 45_000;

const MUTUAL_FUND_KEYWORDS =
  /\b(fund|direct|growth|idcw|dividend|nifty\s*50\s*index|index\s+plan|elss|flexi\s*cap|mid\s*cap|midcap|small\s*cap|smallcap|large\s*cap|largecap|bluechip|liquid|tax\s*saver|multi\s*cap|multicap|balanced\s+advantage|hybrid|fof|scheme)\b/i;
const ETF_KEYWORDS = /\b(etf|bees|niftybees|goldbees|bankbees|juniorbees)\b/i;

const KNOWN_STOCK_SYMBOLS: Array<[RegExp, string]> = [
  [/\bhdfc\s+life(?:\s+insurance)?\b/i, 'HDFCLIFE.NS'],
  [/\bhcl\s*tech(?:nologies)?\b/i, 'HCLTECH.NS'],
  [/\btata\s+motors\b/i, 'TATAMOTORS.NS'],
  [/\breliance\b/i, 'RELIANCE.NS'],
  [/\btcs\b|\btata\s+consultancy\b/i, 'TCS.NS'],
  [/\binfosys\b|\binfy\b/i, 'INFY.NS'],
  [/\bhdfc\s+bank\b/i, 'HDFCBANK.NS'],
  [/\bicici\s+bank\b/i, 'ICICIBANK.NS'],
  [/\bsbi\s+life(?:\s+insurance)?\b/i, 'SBILIFE.NS'],
  [/\bsbi\b|\bstate\s+bank\s+of\s+india\b/i, 'SBIN.NS'],
  [/\bitc\b/i, 'ITC.NS'],
  [/\bbharti\s+airtel\b|\bairtel\b/i, 'BHARTIARTL.NS'],
  [/\bl\s*&\s*t\b|\blarsen\b/i, 'LT.NS'],
  [/\bnifty(?:\s*50)?\s*bees\b|\bnifty\s*50\s*etf\b/i, 'NIFTYBEES.NS'],
  [/\bgold\s*bees\b/i, 'GOLDBEES.NS'],
  [/\bbank\s*bees\b/i, 'BANKBEES.NS'],
  [/\bjunior\s*bees\b/i, 'JUNIORBEES.NS'],
  [/\bwipro\b/i, 'WIPRO.NS'],
  [/\bbajaj\s+finance\b/i, 'BAJFINANCE.NS'],
  [/\bbajaj\s+finserv\b/i, 'BAJAJFINSV.NS'],
  [/\bmaruti\b/i, 'MARUTI.NS'],
  [/\bsun\s+pharma\b/i, 'SUNPHARMA.NS'],
  [/\birctc\b/i, 'IRCTC.NS'],
  [/\bhal\b|\bhindustan\s+aeronautics\b/i, 'HAL.NS'],
  [/\bbel\b|\bbharat\s+electronics\b/i, 'BEL.NS'],
  [/\bzomato\b|\beternal\b/i, 'ETERNAL.NS'],
];

export function classifyAssetType(
  name: string,
  explicitType?: unknown
): InvestmentAssetType {
  if (explicitType === 'stock' || explicitType === 'mutual_fund' || explicitType === 'etf') {
    return explicitType;
  }
  if (typeof explicitType === 'string') {
    const low = explicitType.trim().toLowerCase();
    if (low === 'mf' || low.includes('mutual')) return 'mutual_fund';
    if (low.includes('etf')) return 'etf';
    if (low.includes('stock') || low.includes('equity')) return 'stock';
  }
  if (ETF_KEYWORDS.test(name)) return 'etf';
  if (MUTUAL_FUND_KEYWORDS.test(name)) return 'mutual_fund';
  return 'stock';
}

function inferSymbol(
  name: string,
  assetType: InvestmentAssetType,
  explicitSymbol?: string | null
): string | null {
  if (explicitSymbol && explicitSymbol.trim()) {
    const sym = explicitSymbol.trim().toUpperCase();
    if (assetType === 'mutual_fund') {
      return sym;
    }
    if (sym.endsWith('.NS') || sym.endsWith('.BO')) {
      return sym;
    }
    if (/^[A-Z0-9&-]{2,20}$/.test(sym)) {
      return `${sym}.NS`;
    }
    return sym;
  }

  if (assetType === 'mutual_fund') {
    return null;
  }

  const normalizedKey = name
    .toLowerCase()
    .replace(/\b(ltd|limited|india)\b\.?/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (KNOWN_NSE_TICKERS[name.trim().toLowerCase()]) {
    return KNOWN_NSE_TICKERS[name.trim().toLowerCase()];
  }
  if (KNOWN_NSE_TICKERS[normalizedKey]) {
    return KNOWN_NSE_TICKERS[normalizedKey];
  }

  for (const [regex, ticker] of KNOWN_STOCK_SYMBOLS) {
    if (regex.test(name)) {
      return ticker;
    }
  }

  const trimmed = name.trim();
  if (/^[A-Z][A-Z0-9&-]{1,15}$/.test(trimmed)) {
    return `${trimmed}.NS`;
  }

  return null;
}

function parsePositiveNumber(raw: unknown): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw * 1e6) / 1e6 : 0;
  }
  if (typeof raw === 'string') {
    const cleaned = raw.replace(/[,\s]/g, '').trim();
    if (!cleaned) return 0;
    const n = Number.parseFloat(cleaned);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 1e6) / 1e6 : 0;
  }
  return 0;
}

function parseNullablePct(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? Number(raw.toFixed(2)) : null;
  }
  if (typeof raw === 'string') {
    const cleaned = raw.replace(/[%\s,()]/g, '').trim();
    if (!cleaned) return null;
    const n = Number.parseFloat(cleaned);
    return Number.isFinite(n) ? Number(n.toFixed(2)) : null;
  }
  return null;
}

function parseNonNegativeRupeesToPaise(raw: unknown): number {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw <= 0) return 0;
    return parseRupeesToPaise(raw);
  }
  if (typeof raw === 'string') {
    const cleaned = raw
      .replace(/(?<=^|\s|\d)(?:rs\.?|inr|rupees?)\.?(?=\s|\d|$|\/-)/gi, '')
      .replace(/\/-/g, '')
      .trim();
    const paise = parseRupeesToPaise(cleaned);
    return paise > 0 ? paise : 0;
  }
  return 0;
}

function reconcileHoldingMath(fields: {
  quantity: number;
  avgBuyPricePaise: number;
  currentPricePaise: number;
  investedPaise: number;
  currentValuePaise: number;
}): {
  quantity: number;
  avgBuyPricePaise: number;
  currentPricePaise: number;
  investedPaise: number;
  currentValuePaise: number;
} {
  const quantity = fields.quantity > 0 ? fields.quantity : 0;
  let { avgBuyPricePaise, currentPricePaise, investedPaise, currentValuePaise } = fields;

  if (quantity > 0 && avgBuyPricePaise > 0 && investedPaise === 0) {
    investedPaise = Math.round(quantity * avgBuyPricePaise);
  }
  if (quantity > 0 && currentPricePaise > 0 && currentValuePaise === 0) {
    currentValuePaise = Math.round(quantity * currentPricePaise);
  }
  if (quantity > 0 && investedPaise > 0 && avgBuyPricePaise === 0) {
    avgBuyPricePaise = Math.round(investedPaise / quantity);
  }
  if (quantity > 0 && currentValuePaise > 0 && currentPricePaise === 0) {
    currentPricePaise = Math.round(currentValuePaise / quantity);
  }

  return {
    quantity,
    avgBuyPricePaise,
    currentPricePaise,
    investedPaise,
    currentValuePaise,
  };
}

function splitCsvLine(line: string, delimiter: '\t' | ','): string[] {
  if (delimiter === '\t') {
    return line.split('\t').map((cell) => cell.trim());
  }

  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

type ColumnRole =
  | 'name'
  | 'symbol'
  | 'isin'
  | 'assetType'
  | 'quantity'
  | 'avgPrice'
  | 'invested'
  | 'currentPrice'
  | 'currentValue';

function matchHeaderRole(headerCell: string): ColumnRole | null {
  const h = headerCell.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!h) return null;

  if (/\bisin\b/.test(h)) return 'isin';
  if (/\b(symbol|ticker|scheme code|scrip)\b/.test(h)) return 'symbol';
  if (/\b(asset type|instrument type|category)\b/.test(h)) return 'assetType';
  if (/\b(stock name|scheme name|fund name|company|instrument|security name|particulars|holding|name)\b/.test(h)) {
    return 'name';
  }
  if (/\b(quantity|qty|shares|units|net qty|bal qty)\b/.test(h)) return 'quantity';
  if (/\b(average buy price|avg buy price|avg price|avg cost|buy price|avg)\b/.test(h)) {
    return 'avgPrice';
  }
  if (/\b(buy value|invested|invested value|invested amount|cost value|total buy)\b/.test(h)) {
    return 'invested';
  }
  if (/\b(closing price|ltp|last traded price|nav|current nav|market price|cmp|current price)\b/.test(h)) {
    return 'currentPrice';
  }
  if (/\b(closing value|current value|market value|present value|cur value|current)\b/.test(h)) {
    return 'currentValue';
  }
  return null;
}

function parseTabularHoldings(text: string): ParsedDraftHolding[] | null {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return null;

  let headerIdx = -1;
  let delimiter: '\t' | ',' = ',';
  let colMap = new Map<ColumnRole, number>();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const candidateDelims: Array<'\t' | ','> = line.includes('\t') ? ['\t', ','] : [','];

    for (const delim of candidateDelims) {
      const cells = splitCsvLine(line, delim);
      if (cells.length < 2) continue;

      const mapped = new Map<ColumnRole, number>();
      cells.forEach((cell, idx) => {
        const role = matchHeaderRole(cell);
        if (role && !mapped.has(role)) {
          mapped.set(role, idx);
        }
      });

      const hasNameOrSymbol = mapped.has('name') || mapped.has('symbol');
      const numericCols = ['quantity', 'avgPrice', 'invested', 'currentPrice', 'currentValue'].filter(
        (r) => mapped.has(r as ColumnRole)
      ).length;

      if (hasNameOrSymbol && numericCols >= 1) {
        headerIdx = i;
        delimiter = delim;
        colMap = mapped;
        break;
      }
    }
    if (headerIdx !== -1) break;
  }

  if (headerIdx === -1) return null;

  const drafts: ParsedDraftHolding[] = [];

  for (let i = headerIdx + 1; i < lines.length; i++) {
    const rawLine = lines[i];
    const cells = splitCsvLine(rawLine, delimiter);
    if (cells.length < 2) continue;

    const get = (role: ColumnRole): string => {
      const idx = colMap.get(role);
      return idx !== undefined ? (cells[idx] ?? '').trim() : '';
    };

    const rawName = get('name') || get('symbol');
    if (!rawName || /^(total|grand\s+total|summary)$/i.test(rawName) || /^\d+(\.\d+)?$/.test(rawName)) {
      continue;
    }

    const quantity = parsePositiveNumber(get('quantity'));
    const avgBuyPricePaise = parseNonNegativeRupeesToPaise(get('avgPrice'));
    const investedPaise = parseNonNegativeRupeesToPaise(get('invested'));
    const currentPricePaise = parseNonNegativeRupeesToPaise(get('currentPrice'));
    const currentValuePaise = parseNonNegativeRupeesToPaise(get('currentValue'));

    const math = reconcileHoldingMath({
      quantity,
      avgBuyPricePaise,
      currentPricePaise,
      investedPaise,
      currentValuePaise,
    });

    if (
      math.quantity === 0 &&
      math.investedPaise === 0 &&
      math.currentValuePaise === 0 &&
      math.currentPricePaise === 0
    ) {
      continue;
    }

    const assetType = classifyAssetType(rawName, get('assetType'));
    const rawIsin = get('isin').toUpperCase();
    const isin = /^IN[A-Z0-9]{10}$/.test(rawIsin) ? rawIsin : null;
    const symbol = inferSymbol(rawName, assetType, get('symbol') || null);

    drafts.push({
      tempId: randomUUID(),
      name: rawName,
      assetType,
      symbol,
      isin,
      ...math,
      dayChangePct: null,
      confidence: 'high',
      rawSnippet: rawLine,
    });
  }

  return drafts.length > 0 ? drafts : null;
}

const NOISE_LINE_REGEX =
  /^(?:holdings(?:\s*\(\d+\))?|stocks|mutual\s+funds|equity|sort\s+by|overview|watchlist|all\s+holdings|total\s+returns|1d\s+returns|id\s+returns|day'?s\s+p&l|current\s+value\s+invested|current\s+value|invested\s+value|invested\s+value\s+.*returns|market\s+price(?:\s*\([^)]*\))?|company|current\s*\(invested\)|returns(?:\s*\(%\))?|analyse|analyze|xirr|•|·|\*+)$/i;

const TABLE_HEADER_ROW_REGEX =
  /^(?:company|instrument|stock|fund)\b.*\b(?:market\s*price|returns|current|invested)\b/i;

function isDetailOrLabelLine(line: string): boolean {
  if (
    /^(?:[₹+\-]|[0-9])/.test(line) ||
    /\b(?:shares?|units?|avg\.?|ltp|nav|cmp|invested|current|returns?|p&l)\b/i.test(line) ||
    /\([+-]?\d+(?:\.\d+)?%\)/.test(line) ||
    /[★⭐]/.test(line)
  ) {
    return true;
  }
  return false;
}

function parseSingleLineShorthand(line: string): ParsedDraftHolding | null {
  const qtyFirstMatch = line.match(
    /^(\d+(?:,\d+)*(?:\.\d+)?)\s+(?!shares?\b|units?\b)([A-Za-z][A-Za-z0-9 &.'/-]{1,60}?)(?=\s+(?:@|avg\b|ltp\b|nav\b|cmp\b|invested\b|current\b|price\b)|$)/i
  );

  const nameWithKeywordsMatch = !qtyFirstMatch
    ? line.match(
        /^([A-Za-z][A-Za-z0-9 &.'/-]{1,80}?)\s+(?=(?:@|avg\b|ltp\b|nav\b|cmp\b|invested\b|current\b|units?\b|shares?\b|qty\b))/i
      )
    : null;

  const namePart = qtyFirstMatch?.[2]?.trim() ?? nameWithKeywordsMatch?.[1]?.trim();
  if (!namePart || /^(?:invested|current|returns|avg|ltp|nav|units|shares|qty)$/i.test(namePart)) {
    return null;
  }

  const rest = qtyFirstMatch
    ? line.slice(qtyFirstMatch[0].length)
    : line.slice(namePart.length);

  if (!/\d/.test(rest)) return null;

  let quantity = qtyFirstMatch ? parsePositiveNumber(qtyFirstMatch[1]) : 0;
  let avgBuyPricePaise = 0;
  let currentPricePaise = 0;
  let investedPaise = 0;
  let currentValuePaise = 0;

  const qtyMatch = rest.match(/\b(?:units?|shares?|qty)[:\s]*(\d+(?:,\d+)*(?:\.\d+)?)/i);
  if (qtyMatch && quantity === 0) {
    quantity = parsePositiveNumber(qtyMatch[1]);
  }

  const avgMatch = rest.match(
    /(?:@\s*|\bavg\.?(?:\s+buy)?(?:\s+price)?[:\s]*)(?:₹|rs\.?\s*)?([\d,]+(?:\.\d+)?)/i
  );
  if (avgMatch) {
    avgBuyPricePaise = parseNonNegativeRupeesToPaise(avgMatch[1]);
  }

  const ltpMatch = rest.match(/\b(?:ltp|nav|cmp|price)[:\s]*(?:₹|rs\.?\s*)?([\d,]+(?:\.\d+)?)/i);
  if (ltpMatch) {
    currentPricePaise = parseNonNegativeRupeesToPaise(ltpMatch[1]);
  }

  const investedMatch = rest.match(
    /\binvested(?:\s+(?:amount|value))?[:\s]*(?:₹|rs\.?\s*)?([\d,]+(?:\.\d+)?)/i
  );
  if (investedMatch) {
    investedPaise = parseNonNegativeRupeesToPaise(investedMatch[1]);
  }

  const currentValExplicitMatch = rest.match(
    /\bcurrent\s+(?:value|val)[:\s]*(?:₹|rs\.?\s*)?([\d,]+(?:\.\d+)?)/i
  );
  if (currentValExplicitMatch) {
    currentValuePaise = parseNonNegativeRupeesToPaise(currentValExplicitMatch[1]);
  } else {
    const currentMatch = rest.match(/\bcurrent[:\s]*(?:₹|rs\.?\s*)?([\d,]+(?:\.\d+)?)/i);
    if (currentMatch) {
      const valPaise = parseNonNegativeRupeesToPaise(currentMatch[1]);
      if (investedPaise > 0 && avgBuyPricePaise === 0) {
        currentValuePaise = valPaise;
      } else if (quantity > 0 && avgBuyPricePaise > 0 && valPaise < avgBuyPricePaise * 5) {
        currentPricePaise = valPaise;
      } else if (quantity > 0 && avgBuyPricePaise === 0 && investedPaise === 0) {
        currentPricePaise = valPaise;
      } else {
        currentValuePaise = valPaise;
      }
    }
  }

  const math = reconcileHoldingMath({
    quantity,
    avgBuyPricePaise,
    currentPricePaise,
    investedPaise,
    currentValuePaise,
  });

  if (
    math.quantity === 0 &&
    math.investedPaise === 0 &&
    math.currentValuePaise === 0 &&
    math.currentPricePaise === 0
  ) {
    return null;
  }

  const assetType = classifyAssetType(namePart);
  const symbol = inferSymbol(namePart, assetType);

  return {
    tempId: randomUUID(),
    name: namePart,
    assetType,
    symbol,
    isin: null,
    ...math,
    dayChangePct: null,
    confidence: 'high',
    rawSnippet: line,
  };
}

function extract1DChangePct(line: string): number | null {
  // e.g. "+7.10 (1.18%)" or "-7.10 (-1.18%)" or inline "...  +7.10 (1.18%)  1.55%"
  const dayMatch = line.match(
    /(?:^|\s)(?:1d\s+)?([+-])\s*(?!₹)\d+(?:,\d+)*(?:\.\d+)?\s*\(([+-]?\d+(?:\.\d+)?)%\)/i
  );
  if (dayMatch) {
    const sign = dayMatch[1];
    const pct = parseNullablePct(dayMatch[2]);
    if (pct === null) return null;
    if (sign === '-' && pct > 0) return -pct;
    return pct;
  }
  const explicit1D = line.match(/^1d\b.*?([+-]?\d+(?:\.\d+)?)%/i);
  if (explicit1D) {
    return parseNullablePct(explicit1D[1]);
  }
  return null;
}

function parseCardBlock(nameLine: string, detailLines: string[]): ParsedDraftHolding | null {
  if (detailLines.length === 0) return null;

  let quantity = 0;
  let avgBuyPricePaise = 0;
  let currentPricePaise = 0;
  let investedPaise = 0;
  let currentValuePaise = 0;
  let dayChangePct: number | null = null;

  let pendingLabel: 'invested' | 'current' | 'returns' | 'avg' | 'ltp' | 'qty' | null = null;
  const unlabeledCurrencyValues: number[] = [];

  for (const rawLine of detailLines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (/^invested(?:\s+(?:amount|value))?$/i.test(line)) {
      pendingLabel = 'invested';
      continue;
    }
    if (/^current(?:\s+value)?$/i.test(line)) {
      pendingLabel = 'current';
      continue;
    }
    if (/^(?:total\s+)?returns?$/i.test(line) || /^1d\s+returns?$/i.test(line)) {
      pendingLabel = 'returns';
      continue;
    }
    if (/^avg\.?(?:\s+price)?$/i.test(line)) {
      pendingLabel = 'avg';
      continue;
    }
    if (/^(?:ltp|nav|cmp)$/i.test(line)) {
      pendingLabel = 'ltp';
      continue;
    }
    if (/^(?:units?|shares?|qty)$/i.test(line)) {
      pendingLabel = 'qty';
      continue;
    }

    if (pendingLabel) {
      const isSignedReturn = /^[+-]/.test(line) || /%/.test(line);
      if (pendingLabel === 'returns') {
        pendingLabel = null;
        continue;
      }
      if (pendingLabel === 'qty') {
        const q = parsePositiveNumber(line);
        if (q > 0) quantity = q;
        pendingLabel = null;
        continue;
      }
      if (!isSignedReturn) {
        const paise = parseNonNegativeRupeesToPaise(line);
        if (paise > 0) {
          if (pendingLabel === 'invested') investedPaise = paise;
          else if (pendingLabel === 'current') currentValuePaise = paise;
          else if (pendingLabel === 'avg') avgBuyPricePaise = paise;
          else if (pendingLabel === 'ltp') currentPricePaise = paise;
          pendingLabel = null;
          continue;
        }
      }
      pendingLabel = null;
    }

    if (dayChangePct === null) {
      const pct = extract1DChangePct(line);
      if (pct !== null) {
        dayChangePct = pct;
        // Only skip further parsing of this line if it has no shares/units/avg/nav/invested/current tokens
        if (!/\b(?:shares?|units?|avg\.?|nav|ltp|cmp|invested|current)\b/i.test(line)) {
          continue;
        }
      }
    }

    const sharesMatch = line.match(/(\d+(?:,\d+)*(?:\.\d+)?)\s*(?:shares?|units?)\b/i);
    if (sharesMatch && quantity === 0) {
      quantity = parsePositiveNumber(sharesMatch[1]);
    }
    const unitsPrefixMatch = line.match(/\b(?:units?|shares?|qty)[:\s]+(\d+(?:,\d+)*(?:\.\d+)?)/i);
    if (unitsPrefixMatch && quantity === 0) {
      quantity = parsePositiveNumber(unitsPrefixMatch[1]);
    }

    const avgMatch = line.match(/\bavg\.?(?:\s+buy)?(?:\s+price)?[:\s]*₹?\s*([\d,]+(?:\.\d+)?)/i);
    if (avgMatch) {
      avgBuyPricePaise = parseNonNegativeRupeesToPaise(avgMatch[1]);
    }

    const navLtpMatch = line.match(/\b(?:nav|ltp|cmp)[:\s]*₹?\s*([\d,]+(?:\.\d+)?)/i);
    if (navLtpMatch) {
      currentPricePaise = parseNonNegativeRupeesToPaise(navLtpMatch[1]);
    }

    const investedMatch = line.match(
      /\binvested(?:\s+(?:amount|value))?[:\s]*₹?\s*([\d,]+(?:\.\d+)?)/i
    );
    if (investedMatch) {
      investedPaise = parseNonNegativeRupeesToPaise(investedMatch[1]);
    }

    const currentMatch = line.match(/\bcurrent(?:\s+value)?[:\s]*₹?\s*([\d,]+(?:\.\d+)?)/i);
    if (currentMatch) {
      currentValuePaise = parseNonNegativeRupeesToPaise(currentMatch[1]);
    }

    const isPnlOrPctLine =
      /^[+-]/.test(line) ||
      /\([+-]?\d+(?:\.\d+)?%\)/.test(line) ||
      /^\d+(?:\.\d+)?%$/.test(line) ||
      /\b1d\b/i.test(line);

    if (
      !isPnlOrPctLine &&
      !sharesMatch &&
      !unitsPrefixMatch &&
      !avgMatch &&
      !navLtpMatch &&
      !investedMatch &&
      !currentMatch
    ) {
      // Handle one or more unsigned ₹ amounts on a line (e.g., "₹609.30" or "₹30,465.00 ₹30,000.00")
      const matches = [...line.matchAll(/₹\s*([\d,]+(?:\.\d+)?)/g)];
      if (matches.length > 0) {
        for (const m of matches) {
          const paise = parseNonNegativeRupeesToPaise(m[1]);
          if (paise > 0) unlabeledCurrencyValues.push(paise);
        }
      } else {
        const standalone = line.match(/^([\d,]+(?:\.\d+)?)$/);
        if (standalone) {
          const paise = parseNonNegativeRupeesToPaise(standalone[1]);
          if (paise > 0) unlabeledCurrencyValues.push(paise);
        }
      }
    }
  }

  // Disambiguate unlabeled ₹ values (Groww screenshot rows may emit [MarketPrice, CurrentValue, InvestedValue])
  if (unlabeledCurrencyValues.length >= 3) {
    if (currentPricePaise === 0) currentPricePaise = unlabeledCurrencyValues[0];
    if (currentValuePaise === 0) currentValuePaise = unlabeledCurrencyValues[1];
    if (investedPaise === 0) investedPaise = unlabeledCurrencyValues[2];
  } else if (unlabeledCurrencyValues.length === 2) {
    const [first, second] = unlabeledCurrencyValues;
    const looksLikeUnitThenTotal =
      quantity > 1 &&
      avgBuyPricePaise > 0 &&
      Math.abs(first * quantity - second) <= Math.max(100, second * 0.05);
    if (looksLikeUnitThenTotal) {
      if (currentPricePaise === 0) currentPricePaise = first;
      if (currentValuePaise === 0) currentValuePaise = second;
    } else {
      if (currentValuePaise === 0) currentValuePaise = first;
      if (investedPaise === 0) investedPaise = second;
    }
  } else if (unlabeledCurrencyValues.length === 1) {
    const only = unlabeledCurrencyValues[0];
    const looksLikePerUnitPrice =
      quantity > 1 && avgBuyPricePaise > 0 && only < avgBuyPricePaise * 3;
    if (looksLikePerUnitPrice) {
      if (currentPricePaise === 0) currentPricePaise = only;
    } else if (currentValuePaise === 0) {
      currentValuePaise = only;
    }
  }

  const math = reconcileHoldingMath({
    quantity,
    avgBuyPricePaise,
    currentPricePaise,
    investedPaise,
    currentValuePaise,
  });

  if (
    math.quantity === 0 &&
    math.investedPaise === 0 &&
    math.currentValuePaise === 0 &&
    math.currentPricePaise === 0
  ) {
    return null;
  }

  const assetType = classifyAssetType(nameLine);
  const symbol = inferSymbol(nameLine, assetType);

  return {
    tempId: randomUUID(),
    name: nameLine.trim(),
    assetType,
    symbol,
    isin: null,
    ...math,
    dayChangePct,
    confidence: math.investedPaise > 0 || math.currentValuePaise > 0 ? 'high' : 'medium',
    rawSnippet: [nameLine, ...detailLines].join('\n'),
  };
}

function normalizeOcrText(text: string): string {
  return text
    .replace(/\u0007/g, ' ')
    .replace(/\*+(?=\d)/g, '₹')
    .replace(/(?<=\d)\.o{2}\b/gi, '.00');
}

function tryParseColumnarGrowwOcr(normalizedText: string): ParsedDraftHolding[] | null {
  const lines = normalizedText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const hasCompanyHeader = lines.some((l) => /^company$/i.test(l));
  const hasColumnSectionHeader = lines.some((l) =>
    /^(?:market\s*price(?:\s*\([^)]*\))?|returns(?:\s*\(%\))?|current\s*\(\s*invested\s*\))$/i.test(
      l
    )
  );
  if (!hasCompanyHeader || !hasColumnSectionHeader) {
    return null;
  }

  type Section =
    | 'preamble'
    | 'company'
    | 'summary'
    | 'market_price'
    | 'returns'
    | 'current_invested';

  let section: Section = 'preamble';

  const companyEntries: Array<{
    name: string;
    quantity: number;
    avgBuyPricePaise: number;
    snippets: string[];
  }> = [];
  const marketPrices: number[] = [];
  const dayChanges: number[] = [];
  const currentInvestedValues: number[] = [];

  for (const line of lines) {
    if (/^company$/i.test(line)) {
      section = 'company';
      continue;
    }
    if (/^(?:invested\s+value|current\s+value|(?:1d|id)\s+returns?|total\s+returns?|analyse|analyze|holdings(?:\s*\(\d+\))?)$/i.test(line)) {
      section = 'summary';
      continue;
    }
    if (/^market\s*price(?:\s*\([^)]*\))?$/i.test(line)) {
      section = 'market_price';
      continue;
    }
    if (/^returns(?:\s*\(%\))?$/i.test(line)) {
      section = 'returns';
      continue;
    }
    if (/^current\s*\(\s*invested\s*\)$/i.test(line)) {
      section = 'current_invested';
      continue;
    }

    if (section === 'company') {
      const sharesMatch = line.match(/(\d+(?:,\d+)*(?:\.\d+)?)\s*(?:shares?|units?)\b/i);
      const avgMatch = line.match(/\bavg\.?(?:\s+buy)?(?:\s+price)?[:\s]*₹?\s*([\d,]+(?:\.\d+)?)/i);
      const isSubDetail = Boolean(sharesMatch || /\bavg\.?/i.test(line) || isDetailOrLabelLine(line));

      if (isSubDetail && companyEntries.length > 0) {
        const last = companyEntries[companyEntries.length - 1];
        last.snippets.push(line);
        if (sharesMatch && last.quantity === 0) {
          last.quantity = parsePositiveNumber(sharesMatch[1]);
        }
        if (avgMatch && last.avgBuyPricePaise === 0) {
          last.avgBuyPricePaise = parseNonNegativeRupeesToPaise(avgMatch[1]);
        }
      } else if (!isSubDetail && !NOISE_LINE_REGEX.test(line)) {
        companyEntries.push({
          name: line,
          quantity: 0,
          avgBuyPricePaise: 0,
          snippets: [line],
        });
      }
      continue;
    }

    if (section === 'market_price') {
      const pct = extract1DChangePct(line);
      if (pct !== null) {
        dayChanges.push(pct);
        continue;
      }
      if (!/^[+-]/.test(line) && !/%/.test(line)) {
        const paise = parseNonNegativeRupeesToPaise(line);
        if (paise > 0) {
          marketPrices.push(paise);
        }
      }
      continue;
    }

    if (section === 'current_invested') {
      if (!/^[+-]/.test(line) && !/%/.test(line)) {
        const matches = [...line.matchAll(/₹\s*([\d,]+(?:\.\d+)?)/g)];
        if (matches.length > 0) {
          for (const m of matches) {
            const p = parseNonNegativeRupeesToPaise(m[1]);
            if (p > 0) currentInvestedValues.push(p);
          }
        } else {
          const p = parseNonNegativeRupeesToPaise(line);
          if (p > 0) currentInvestedValues.push(p);
        }
      }
    }
  }

  if (companyEntries.length === 0) return null;

  const drafts: ParsedDraftHolding[] = companyEntries.map((entry, idx) => {
    const currentPricePaise = idx < marketPrices.length ? marketPrices[idx] : 0;
    const dayChangePct = idx < dayChanges.length ? dayChanges[idx] : null;

    let currentValuePaise = 0;
    let investedPaise = 0;
    if (currentInvestedValues.length >= companyEntries.length * 2) {
      currentValuePaise = currentInvestedValues[idx * 2] ?? 0;
      investedPaise = currentInvestedValues[idx * 2 + 1] ?? 0;
    } else if (currentInvestedValues.length === companyEntries.length) {
      currentValuePaise = currentInvestedValues[idx] ?? 0;
    }

    const math = reconcileHoldingMath({
      quantity: entry.quantity,
      avgBuyPricePaise: entry.avgBuyPricePaise,
      currentPricePaise,
      investedPaise,
      currentValuePaise,
    });

    const assetType = classifyAssetType(entry.name);
    const symbol = inferSymbol(entry.name, assetType);

    return {
      tempId: randomUUID(),
      name: entry.name,
      assetType,
      symbol,
      isin: null,
      ...math,
      dayChangePct,
      confidence:
        math.investedPaise > 0 || math.currentValuePaise > 0 || math.currentPricePaise > 0
          ? 'high'
          : 'medium',
      rawSnippet: entry.snippets.join('\n'),
    };
  });

  return drafts.some(
    (d) => d.quantity > 0 || d.investedPaise > 0 || d.currentValuePaise > 0 || d.currentPricePaise > 0
  )
    ? drafts
    : null;
}

export function parseHoldingsOffline(text: string): ParsedDraftHolding[] {
  const trimmed = normalizeOcrText(text).trim();
  if (!trimmed) return [];

  const tabular = parseTabularHoldings(trimmed);
  if (tabular && tabular.length > 0) {
    return tabular;
  }

  const columnar = tryParseColumnarGrowwOcr(trimmed);
  if (columnar && columnar.length > 0) {
    return columnar;
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(
      (l) =>
        l.length > 0 &&
        !NOISE_LINE_REGEX.test(l) &&
        !TABLE_HEADER_ROW_REGEX.test(l)
    );

  const drafts: ParsedDraftHolding[] = [];
  let currentName: string | null = null;
  let currentDetails: string[] = [];

  const flushCard = () => {
    if (currentName) {
      const parsed = parseCardBlock(currentName, currentDetails);
      if (parsed) {
        drafts.push(parsed);
      }
    }
    currentName = null;
    currentDetails = [];
  };

  for (const line of lines) {
    if (isDetailOrLabelLine(line)) {
      if (currentName) {
        currentDetails.push(line);
      } else {
        const shorthand = parseSingleLineShorthand(line);
        if (shorthand) {
          drafts.push(shorthand);
        }
      }
      continue;
    }

    const shorthand = parseSingleLineShorthand(line);
    if (shorthand) {
      flushCard();
      drafts.push(shorthand);
      continue;
    }

    if (currentName && currentDetails.length === 0 && /[·•|]/.test(line) && !/\d/.test(line)) {
      currentDetails.push(line);
      continue;
    }

    if (currentName && currentDetails.length > 0) {
      flushCard();
    }

    // If a row-reconstructed OCR line has trailing columns like "HDFC Life Insurance  ₹609.30  +₹465.00",
    // split the company/fund name cleanly from the numeric column tokens.
    const trailingColsMatch = line.match(
      /^([A-Za-z][A-Za-z0-9 &.'()/-]{1,80}?)\s+(?=(?:[+-]?₹|\d+(?:,\d+)*(?:\.\d+)?%|[+-]\d+(?:\.\d+)?\s*\())(.*)$/
    );
    if (trailingColsMatch) {
      currentName = trailingColsMatch[1].trim();
      const extraTokens = trailingColsMatch[2]
        .split(/\s{2,}/)
        .map((t) => t.trim())
        .filter(Boolean);
      currentDetails = extraTokens;
    } else {
      currentName = line;
      currentDetails = [];
    }
  }

  flushCard();
  return drafts;
}

function buildHoldingsPrompt(text: string): { systemPrompt: string; userPrompt: string } {
  const systemPrompt = [
    'You are CashTrack Investment Parser. Extract Indian stock, mutual fund, and ETF holdings from Groww copy-pastes, CSV/TSV statements, or shorthand.',
    'Return STRICT JSON ONLY (no markdown fences, no commentary) matching:',
    '{',
    '  "items": [',
    '    {',
    '      "name": string,',
    '      "assetType": "stock" | "mutual_fund" | "etf",',
    '      "symbol": string | null,',
    '      "isin": string | null,',
    '      "quantity": number,',
    '      "avgBuyPriceRupees": number,',
    '      "currentPriceRupees": number,',
    '      "investedRupees": number,',
    '      "currentValueRupees": number,',
    '      "dayChangePct": number | null,',
    '      "confidence": "high" | "medium" | "low",',
    '      "rawSnippet": string',
    '    }',
    '  ]',
    '}',
    '',
    'Rules:',
    '- Classify ETFs (e.g. NIFTYBEES, GOLDBEES, ETF) as "etf", mutual funds (Fund, Direct, Growth, ELSS, Index, Flexi Cap) as "mutual_fund", equities as "stock".',
    '- For Indian NSE stocks/ETFs, provide the Yahoo NSE ticker with .NS suffix if obvious (e.g. "TATAMOTORS.NS", "HDFCBANK.NS", "HDFCLIFE.NS", "HCLTECH.NS", "NIFTYBEES.NS"); otherwise null.',
    '- Use 0 for unknown numeric fields (never negative). Compute missing invested/currentValue/avgBuyPrice/currentPrice when quantity and unit price or total are known.',
    '- Do NOT confuse P&L returns (+₹1,245 / +17.28%) with currentValueRupees.',
  ].join('\n');

  return {
    systemPrompt,
    userPrompt: `Parse these investment holdings:\n${text.trim()}`,
  };
}

function buildScreenshotVisionPrompt(): string {
  return [
    'You are CashTrack Vision Portfolio Extractor. Extract EVERY individual holding row from the attached Groww Web or Mobile portfolio screenshot(s).',
    'Return STRICT JSON ONLY (no markdown fences, no commentary) matching:',
    '{',
    '  "items": [',
    '    {',
    '      "name": string,',
    '      "assetType": "stock" | "mutual_fund" | "etf",',
    '      "symbol": string | null,',
    '      "isin": string | null,',
    '      "quantity": number,',
    '      "avgBuyPriceRupees": number,',
    '      "currentPriceRupees": number,',
    '      "investedRupees": number,',
    '      "currentValueRupees": number,',
    '      "dayChangePct": number | null,',
    '      "confidence": "high" | "medium" | "low",',
    '      "rawSnippet": string',
    '    }',
    '  ]',
    '}',
    '',
    'Groww Screenshot Layout Guide:',
    '- IGNORE summary header cards at the top (e.g. "HOLDINGS (2)", portfolio total "₹61,041", "Invested value ₹55,580", "1D returns", "Total returns"). Extract ONLY individual holding rows!',
    '- Groww Stocks / ETFs table rows look like:',
    '  Company: "HDFC Life Insurance" with sub-line "50 shares • Avg. ₹600.00" -> quantity = 50, avgBuyPriceRupees = 600',
    '  Market price: "₹609.30" with 1D change "+7.10 (1.18%)" -> currentPriceRupees = 609.3, dayChangePct = 1.18 (negative if minus)',
    '  Returns: "+₹465.00" / "1.55%" (this is total P&L, NOT currentValueRupees)',
    '  Current (Invested): top number "₹30,465.00" -> currentValueRupees = 30465; bottom muted number "₹30,000.00" -> investedRupees = 30000',
    '- Groww Mutual Funds rows/cards may show fund name, Units + Avg/NAV, or Invested + Current + Returns.',
    '- Classify ETFs (NIFTYBEES, GOLDBEES, ETF) as "etf", Mutual Funds (Fund, Direct, Growth, ELSS, Flexi Cap, Index) as "mutual_fund", Equities as "stock".',
    '- Provide the Yahoo NSE symbol with .NS suffix for Indian stocks/ETFs when confident (e.g. "HDFCLIFE.NS", "HCLTECH.NS", "TATAMOTORS.NS", "NIFTYBEES.NS"); otherwise null.',
    '- Never return negative numbers for prices/quantities/values; use 0 if unknown.',
  ].join('\n');
}

function normalizeAiHoldings(rawItems: RawAiHolding[]): ParsedDraftHolding[] {
  const normalized: ParsedDraftHolding[] = [];

  for (const item of rawItems) {
    if (!item || typeof item !== 'object') continue;
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    if (!name) continue;

    const assetType = classifyAssetType(name, item.assetType);
    const rawSymbol = typeof item.symbol === 'string' ? item.symbol.trim() : null;
    const symbol = inferSymbol(name, assetType, rawSymbol);

    const rawIsin = typeof item.isin === 'string' ? item.isin.trim().toUpperCase() : '';
    const isin = /^IN[A-Z0-9]{10}$/.test(rawIsin) ? rawIsin : null;

    const math = reconcileHoldingMath({
      quantity: parsePositiveNumber(item.quantity),
      avgBuyPricePaise: parseNonNegativeRupeesToPaise(item.avgBuyPriceRupees),
      currentPricePaise: parseNonNegativeRupeesToPaise(item.currentPriceRupees),
      investedPaise: parseNonNegativeRupeesToPaise(item.investedRupees),
      currentValuePaise: parseNonNegativeRupeesToPaise(item.currentValueRupees),
    });

    if (
      math.quantity === 0 &&
      math.investedPaise === 0 &&
      math.currentValuePaise === 0 &&
      math.currentPricePaise === 0
    ) {
      continue;
    }

    const dayChangePct = parseNullablePct(item.dayChangePct);

    const confidence =
      item.confidence === 'high' || item.confidence === 'medium' || item.confidence === 'low'
        ? item.confidence
        : 'medium';

    const rawSnippet =
      typeof item.rawSnippet === 'string' && item.rawSnippet.trim()
        ? item.rawSnippet.trim()
        : name;

    normalized.push({
      tempId: randomUUID(),
      name,
      assetType,
      symbol,
      isin,
      ...math,
      dayChangePct,
      confidence,
      rawSnippet,
    });
  }

  return normalized;
}

export async function parseHoldingsPaste(params: {
  text: string;
  config: AiRuntimeConfig;
}): Promise<ParseHoldingsResult> {
  const trimmed = params.text.trim();
  if (!trimmed) {
    return {
      items: [],
      providerUsed: params.config.provider,
      usedFallback: false,
    };
  }

  if (params.config.provider === 'offline') {
    return {
      items: parseHoldingsOffline(trimmed),
      providerUsed: 'offline',
      usedFallback: false,
    };
  }

  const configError = validateProviderConfig(params.config);
  if (configError) {
    return {
      items: parseHoldingsOffline(trimmed),
      providerUsed: 'offline',
      usedFallback: true,
      warning: `${configError} Used offline Groww parser instead.`,
    };
  }

  try {
    const { systemPrompt, userPrompt } = buildHoldingsPrompt(trimmed);
    const rawItems = (await callAiProvider(
      params.config,
      systemPrompt,
      userPrompt
    )) as unknown as RawAiHolding[];

    const items = normalizeAiHoldings(rawItems);
    if (items.length === 0) {
      return {
        items: parseHoldingsOffline(trimmed),
        providerUsed: 'offline',
        usedFallback: true,
        warning: 'AI returned no valid holdings; used offline Groww parser instead.',
      };
    }

    return {
      items,
      providerUsed: params.config.provider,
      usedFallback: false,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      items: parseHoldingsOffline(trimmed),
      providerUsed: 'offline',
      usedFallback: true,
      warning: `AI paste parser failed (${message}). Used offline Groww parser instead.`,
    };
  }
}

interface ValidatedScreenshotImage {
  dataUrl: string;
  mimeType: string;
  base64: string;
  original: ScreenshotImageInput;
}

function validateScreenshots(images: ScreenshotImageInput[]): ValidatedScreenshotImage[] {
  if (!Array.isArray(images)) return [];
  const valid: ValidatedScreenshotImage[] = [];

  for (const img of images) {
    if (!img || typeof img.dataUrl !== 'string') continue;
    const trimmed = img.dataUrl.trim();
    if (!trimmed) continue;

    const match = /^data:([^;]+);base64,(.+)$/i.exec(trimmed);
    const mimeType = (match?.[1] || img.mimeType || 'image/png').trim().toLowerCase();
    const base64 = (match?.[2] || trimmed).replace(/\s+/g, '');
    if (!base64) continue;

    const dataUrl = match ? trimmed : `data:${mimeType};base64,${base64}`;
    valid.push({ dataUrl, mimeType, base64, original: img });
  }

  return valid;
}

async function fetchVisionJson(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  config: AiRuntimeConfig
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    if (!res.ok) {
      let detail = '';
      try {
        detail = (await res.text()).slice(0, 220).trim();
      } catch {
        detail = '';
      }
      throw new AiProviderError(
        `HTTP ${res.status}${detail ? `: ${detail}` : ''}`,
        config.provider
      );
    }
    return await res.json();
  } catch (err) {
    if (err instanceof AiProviderError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      throw new AiProviderError(
        `Vision request timed out after ${Math.round(timeoutMs / 1000)}s.`,
        config.provider,
        true
      );
    }
    const msg = err instanceof Error ? err.message : String(err);
    throw new AiProviderError(msg || 'Network error', config.provider);
  } finally {
    clearTimeout(timer);
  }
}

async function callVisionProvider(
  config: AiRuntimeConfig,
  images: ValidatedScreenshotImage[]
): Promise<RawAiHolding[]> {
  const prompt = buildScreenshotVisionPrompt();
  let rawText = '';

  if (config.provider === 'gemini') {
    const model = config.geminiModel.trim();
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(config.geminiApiKey.trim())}`;

    const generationConfig: Record<string, unknown> = {
      temperature: 0.1,
      responseMimeType: 'application/json',
    };
    if (/^gemini-2\.5-flash/i.test(model)) {
      generationConfig.thinkingConfig = { thinkingBudget: 0 };
    }

    const data = (await fetchVisionJson(
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                { text: prompt },
                ...images.map((img) => ({
                  inlineData: {
                    mimeType: img.mimeType,
                    data: img.base64,
                  },
                })),
              ],
            },
          ],
          generationConfig,
        }),
      },
      VISION_REMOTE_TIMEOUT_MS,
      config
    )) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string; thought?: boolean }> };
      }>;
    };

    rawText = extractGeminiResponseText(data);
  } else if (config.provider === 'openai_compat') {
    const baseUrl = config.openAiBaseUrl.trim().replace(/\/$/, '');
    const url = `${baseUrl}/chat/completions`;

    const data = (await fetchVisionJson(
      url,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.openAiApiKey.trim()}`,
        },
        body: JSON.stringify({
          model: config.openAiModel.trim(),
          temperature: 0.1,
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: prompt },
                ...images.map((img) => ({
                  type: 'image_url',
                  image_url: { url: img.dataUrl },
                })),
              ],
            },
          ],
        }),
      },
      VISION_REMOTE_TIMEOUT_MS,
      config
    )) as {
      choices?: Array<{ message?: { content?: string | null } }>;
    };

    rawText = data?.choices?.[0]?.message?.content?.trim() ?? '';
  } else if (config.provider === 'ollama') {
    const baseUrl = config.ollamaBaseUrl.trim().replace(/\/$/, '');
    const url = `${baseUrl}/api/chat`;

    const data = (await fetchVisionJson(
      url,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: config.ollamaModel.trim(),
          stream: false,
          format: 'json',
          options: { temperature: 0.1 },
          messages: [
            {
              role: 'user',
              content: prompt,
              images: images.map((img) => img.base64),
            },
          ],
        }),
      },
      VISION_OLLAMA_TIMEOUT_MS,
      config
    )) as {
      message?: { content?: string };
    };

    rawText = data?.message?.content?.trim() ?? '';
  }

  if (!rawText) {
    throw new AiProviderError('Vision provider returned empty content.', config.provider);
  }

  const parsed = extractJsonPayload(rawText);
  if (Array.isArray(parsed)) {
    return parsed as RawAiHolding[];
  }
  if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown }).items)) {
    return (parsed as { items: RawAiHolding[] }).items;
  }
  throw new AiProviderError('Vision JSON must contain an "items" array.', config.provider);
}

async function fallbackScreenshotsViaWindowsOcr(
  images: ValidatedScreenshotImage[],
  failureReason: string | null
): Promise<ParseHoldingsResult> {
  const ocrTexts: string[] = [];
  for (const img of images) {
    const text = await extractTextFromImageWindowsOcr(img.original);
    if (text && text.trim()) {
      ocrTexts.push(text.trim());
    }
  }

  const combinedOcr = ocrTexts.join('\n').trim();
  const ocrItems = combinedOcr ? parseHoldingsOffline(combinedOcr) : [];

  if (ocrItems.length > 0) {
    return {
      items: ocrItems,
      providerUsed: 'offline',
      usedFallback: true,
      warning: failureReason
        ? `${failureReason} Scanned offline via Windows OCR. Add a free Gemini API key in Settings for higher Vision AI accuracy.`
        : 'Scanned offline via Windows OCR. Add a free Gemini API key in Settings for higher Vision AI accuracy.',
    };
  }

  const prefix = failureReason ? `${failureReason} ` : '';
  return {
    items: [],
    providerUsed: 'offline',
    usedFallback: true,
    warning: `${prefix}Add a free Gemini API key in Settings (or switch to Text / CSV Paste) to scan Groww screenshots with Vision AI.`,
  };
}

export async function parseHoldingsScreenshots(params: {
  images: ScreenshotImageInput[];
  config: AiRuntimeConfig;
}): Promise<ParseHoldingsResult> {
  const validImages = validateScreenshots(params.images);
  if (validImages.length === 0) {
    return {
      items: [],
      providerUsed: params.config.provider,
      usedFallback: false,
      warning: 'No valid screenshot images provided.',
    };
  }

  if (params.config.provider === 'offline') {
    return fallbackScreenshotsViaWindowsOcr(validImages, null);
  }

  const configError = validateProviderConfig(params.config);
  if (configError) {
    return fallbackScreenshotsViaWindowsOcr(validImages, configError);
  }

  try {
    const rawItems = await callVisionProvider(params.config, validImages);
    const items = normalizeAiHoldings(rawItems);
    if (items.length === 0) {
      return fallbackScreenshotsViaWindowsOcr(
        validImages,
        'Vision AI could not detect holdings in the screenshot.'
      );
    }

    return {
      items,
      providerUsed: params.config.provider,
      usedFallback: false,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return fallbackScreenshotsViaWindowsOcr(validImages, `Vision AI failed (${message}).`);
  }
}
