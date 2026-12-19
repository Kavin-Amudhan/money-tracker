import type {
  InvestmentHolding,
  PriceRefreshItemResult,
  PriceRefreshResult,
} from '../../src/shared/types';

const FETCH_TIMEOUT_MS = 10_000;
const CONCURRENCY_LIMIT = 4;
const USER_AGENT = 'CashTrack/0.1 (Desktop Portfolio Tracker)';

export interface HoldingPriceUpdate {
  id: string;
  symbol: string | null;
  currentPricePaise: number;
  currentValuePaise: number;
  dayChangePct: number | null;
  priceUpdatedAt: string;
}

export const KNOWN_NSE_TICKERS: Record<string, string> = {
  'tata motors': 'TATAMOTORS.NS',
  tatamotors: 'TATAMOTORS.NS',
  reliance: 'RELIANCE.NS',
  'reliance industries': 'RELIANCE.NS',
  tcs: 'TCS.NS',
  'tata consultancy services': 'TCS.NS',
  infosys: 'INFY.NS',
  infy: 'INFY.NS',
  'hdfc bank': 'HDFCBANK.NS',
  hdfcbank: 'HDFCBANK.NS',
  'hdfc life': 'HDFCLIFE.NS',
  'hdfc life insurance': 'HDFCLIFE.NS',
  'hdfc standard life': 'HDFCLIFE.NS',
  'icici bank': 'ICICIBANK.NS',
  icicibank: 'ICICIBANK.NS',
  sbi: 'SBIN.NS',
  'state bank of india': 'SBIN.NS',
  itc: 'ITC.NS',
  'bharti airtel': 'BHARTIARTL.NS',
  airtel: 'BHARTIARTL.NS',
  'l&t': 'LT.NS',
  larsen: 'LT.NS',
  'larsen & toubro': 'LT.NS',
  'nifty bees': 'NIFTYBEES.NS',
  niftybees: 'NIFTYBEES.NS',
  'nifty 50 etf': 'NIFTYBEES.NS',
  'nifty 50 etf (niftybees)': 'NIFTYBEES.NS',
  'nippon india etf nifty 50 bees': 'NIFTYBEES.NS',
  'gold bees': 'GOLDBEES.NS',
  goldbees: 'GOLDBEES.NS',
  'junior bees': 'JUNIORBEES.NS',
  juniorbees: 'JUNIORBEES.NS',
  'bank bees': 'BANKBEES.NS',
  bankbees: 'BANKBEES.NS',
  zomato: 'ETERNAL.NS',
  eternal: 'ETERNAL.NS',
  wipro: 'WIPRO.NS',
  'hcl tech': 'HCLTECH.NS',
  hcltech: 'HCLTECH.NS',
  'hcl technologies': 'HCLTECH.NS',
  'bajaj finance': 'BAJFINANCE.NS',
  'bajaj finserv': 'BAJAJFINSV.NS',
  maruti: 'MARUTI.NS',
  'maruti suzuki': 'MARUTI.NS',
  'sun pharma': 'SUNPHARMA.NS',
  irctc: 'IRCTC.NS',
  hal: 'HAL.NS',
  'hindustan aeronautics': 'HAL.NS',
  bel: 'BEL.NS',
  'bharat electronics': 'BEL.NS',
  'axis bank': 'AXISBANK.NS',
  'kotak mahindra bank': 'KOTAKBANK.NS',
  'kotak bank': 'KOTAKBANK.NS',
  'asian paints': 'ASIANPAINT.NS',
  titan: 'TITAN.NS',
  'titan company': 'TITAN.NS',
  'ultratech cement': 'ULTRACEMCO.NS',
  'nestle india': 'NESTLEIND.NS',
  'tata steel': 'TATASTEEL.NS',
  'tata power': 'TATAPOWER.NS',
  ntpc: 'NTPC.NS',
  'power grid': 'POWERGRID.NS',
  'power grid corp': 'POWERGRID.NS',
  ongc: 'ONGC.NS',
  'coal india': 'COALINDIA.NS',
  'mahindra & mahindra': 'M&M.NS',
  'm&m': 'M&M.NS',
  'adani ports': 'ADANIPORTS.NS',
  'adani enterprises': 'ADANIENT.NS',
  'sbi life': 'SBILIFE.NS',
  'sbi life insurance': 'SBILIFE.NS',
  'dr reddy': 'DRREDDY.NS',
  'dr reddys': 'DRREDDY.NS',
  "dr reddy's laboratories": 'DRREDDY.NS',
  cipla: 'CIPLA.NS',
  'tech mahindra': 'TECHM.NS',
  'indusind bank': 'INDUSINDBK.NS',
  'jsw steel': 'JSWSTEEL.NS',
  grasim: 'GRASIM.NS',
  'grasim industries': 'GRASIM.NS',
  hindalco: 'HINDALCO.NS',
  'hindalco industries': 'HINDALCO.NS',
  'eicher motors': 'EICHERMOT.NS',
  'hero motocorp': 'HEROMOTOCO.NS',
  britannia: 'BRITANNIA.NS',
  'britannia industries': 'BRITANNIA.NS',
  'apollo hospitals': 'APOLLOHOSP.NS',
  'divis lab': 'DIVISLAB.NS',
  "divi's laboratories": 'DIVISLAB.NS',
  'shriram finance': 'SHRIRAMFIN.NS',
  'jio financial': 'JIOFIN.NS',
  'jio financial services': 'JIOFIN.NS',
  paytm: 'PAYTM.NS',
  'one 97 communications': 'PAYTM.NS',
  nykaa: 'NYKAA.NS',
  'fsn e-commerce': 'NYKAA.NS',
  irfc: 'IRFC.NS',
  'indian railway finance': 'IRFC.NS',
  rvnl: 'RVNL.NS',
  'rail vikas nigam': 'RVNL.NS',
  trent: 'TRENT.NS',
  swiggy: 'SWIGGY.NS',
  suzlon: 'SUZLON.NS',
  'suzlon energy': 'SUZLON.NS',
  'varun beverages': 'VBL.NS',
  'dixon technologies': 'DIXON.NS',
  dixon: 'DIXON.NS',
};

const CURATED_INDIAN_TICKERS = KNOWN_NSE_TICKERS;

async function fetchJson(url: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Request timed out after 10s');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function normalizeEquityNameKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/\b(ltd|limited|india)\b\.?/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeUserTicker(symbol: string): string {
  const trimmed = symbol.trim().toUpperCase();
  if (trimmed.endsWith('.NS') || trimmed.endsWith('.BO')) {
    return trimmed;
  }
  return `${trimmed}.NS`;
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

function scoreMfCandidate(queryName: string, schemeName: string): number {
  const qLower = queryName.toLowerCase();
  const sLower = schemeName.toLowerCase();

  const qTokens = tokenize(queryName);
  const sTokens = new Set(tokenize(schemeName));

  let score = 0;
  for (const t of qTokens) {
    if (sTokens.has(t)) score += 12;
  }

  if (sLower.startsWith(qLower)) score += 20;

  const wantsRegular = /\bregular\b/.test(qLower);
  const wantsIdcw = /\b(idcw|dividend)\b/.test(qLower);

  if (!wantsRegular) {
    if (/\bdirect\b/.test(sLower)) score += 30;
    if (/\bregular\b/.test(sLower)) score -= 25;
  } else if (/\bregular\b/.test(sLower)) {
    score += 20;
  }

  if (!wantsIdcw) {
    if (/\bgrowth\b/.test(sLower)) score += 25;
    if (/\b(idcw|dividend)\b/.test(sLower)) score -= 25;
  } else if (/\b(idcw|dividend)\b/.test(sLower)) {
    score += 20;
  }

  return score;
}

async function refreshMutualFundHolding(
  holding: InvestmentHolding,
  nowIso: string
): Promise<{ itemResult: PriceRefreshItemResult; update: HoldingPriceUpdate | null }> {
  let schemeCode =
    holding.symbol && /^\d{5,7}$/.test(holding.symbol.trim())
      ? holding.symbol.trim()
      : null;

  if (!schemeCode) {
    const cleanQuery = holding.name
      .replace(/\((?:direct|regular|growth|idcw|g)\)/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const searchData = (await fetchJson(
      `https://api.mfapi.in/mf/search?q=${encodeURIComponent(cleanQuery)}`
    )) as Array<{ schemeCode?: number | string; schemeName?: string }>;

    if (!Array.isArray(searchData) || searchData.length === 0) {
      return {
        itemResult: {
          id: holding.id,
          name: holding.name,
          ok: false,
          symbol: holding.symbol,
          pricePaise: null,
          dayChangePct: null,
          message: `No AMFI scheme found for "${holding.name}".`,
        },
        update: null,
      };
    }

    let best = searchData[0];
    let bestScore = Number.NEGATIVE_INFINITY;
    for (const cand of searchData) {
      if (!cand?.schemeCode || !cand?.schemeName) continue;
      const score = scoreMfCandidate(holding.name, cand.schemeName);
      if (score > bestScore) {
        bestScore = score;
        best = cand;
      }
    }

    if (!best?.schemeCode) {
      return {
        itemResult: {
          id: holding.id,
          name: holding.name,
          ok: false,
          symbol: holding.symbol,
          pricePaise: null,
          dayChangePct: null,
          message: `Could not match AMFI scheme code for "${holding.name}".`,
        },
        update: null,
      };
    }
    schemeCode = String(best.schemeCode);
  }

  const mfResponse = (await fetchJson(`https://api.mfapi.in/mf/${encodeURIComponent(schemeCode)}`)) as {
    data?: Array<{ date?: string; nav?: string }>;
  };

  const navRows = mfResponse?.data;
  if (!Array.isArray(navRows) || navRows.length === 0) {
    return {
      itemResult: {
        id: holding.id,
        name: holding.name,
        ok: false,
        symbol: schemeCode,
        pricePaise: null,
        dayChangePct: null,
        message: `AMFI returned no NAV history for scheme ${schemeCode}.`,
      },
      update: null,
    };
  }

  const latestNav = Number.parseFloat(String(navRows[0]?.nav ?? ''));
  if (!Number.isFinite(latestNav) || latestNav <= 0) {
    return {
      itemResult: {
        id: holding.id,
        name: holding.name,
        ok: false,
        symbol: schemeCode,
        pricePaise: null,
        dayChangePct: null,
        message: `Invalid NAV returned for scheme ${schemeCode}.`,
      },
      update: null,
    };
  }

  const navPaise = Math.round(latestNav * 100);
  let dayChangePct: number | null = null;
  if (navRows.length >= 2) {
    const prevNav = Number.parseFloat(String(navRows[1]?.nav ?? ''));
    if (Number.isFinite(prevNav) && prevNav > 0) {
      dayChangePct = Number((((latestNav - prevNav) / prevNav) * 100).toFixed(2));
    }
  }

  const hasUnits = holding.quantity > 0;
  const currentValuePaise = hasUnits
    ? Math.round(holding.quantity * navPaise)
    : holding.currentValuePaise;

  const message = hasUnits
    ? `Updated NAV ₹${(navPaise / 100).toFixed(2)} (${schemeCode})`
    : 'Updated NAV; add units to auto-revalue';

  return {
    itemResult: {
      id: holding.id,
      name: holding.name,
      ok: true,
      symbol: schemeCode,
      pricePaise: navPaise,
      dayChangePct,
      message,
    },
    update: {
      id: holding.id,
      symbol: schemeCode,
      currentPricePaise: navPaise,
      currentValuePaise,
      dayChangePct,
      priceUpdatedAt: nowIso,
    },
  };
}

async function resolveEquitySymbol(holding: InvestmentHolding): Promise<string | null> {
  if (holding.symbol && holding.symbol.trim()) {
    return normalizeUserTicker(holding.symbol);
  }

  const exactKey = holding.name.trim().toLowerCase();
  const normalizedKey = normalizeEquityNameKey(holding.name);

  if (CURATED_INDIAN_TICKERS[exactKey]) {
    return CURATED_INDIAN_TICKERS[exactKey];
  }
  if (CURATED_INDIAN_TICKERS[normalizedKey]) {
    return CURATED_INDIAN_TICKERS[normalizedKey];
  }

  const query = normalizedKey || holding.name.trim();
  const searchRes = (await fetchJson(
    `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(
      query
    )}&quotesCount=6&newsCount=0`
  )) as {
    quotes?: Array<{ symbol?: string; exchange?: string; quoteType?: string }>;
  };

  const quotes = searchRes?.quotes ?? [];
  const nse = quotes.find((q) => typeof q?.symbol === 'string' && q.symbol.endsWith('.NS'));
  if (nse?.symbol) return nse.symbol;

  const bse = quotes.find((q) => typeof q?.symbol === 'string' && q.symbol.endsWith('.BO'));
  if (bse?.symbol) return bse.symbol;

  return null;
}

async function refreshEquityHolding(
  holding: InvestmentHolding,
  nowIso: string
): Promise<{ itemResult: PriceRefreshItemResult; update: HoldingPriceUpdate | null }> {
  const symbol = await resolveEquitySymbol(holding);
  if (!symbol) {
    return {
      itemResult: {
        id: holding.id,
        name: holding.name,
        ok: false,
        symbol: holding.symbol,
        pricePaise: null,
        dayChangePct: null,
        message: `Could not resolve NSE/BSE ticker for "${holding.name}".`,
      },
      update: null,
    };
  }

  const chartData = (await fetchJson(
    `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
      symbol
    )}?interval=1d&range=2d`
  )) as {
    chart?: {
      result?: Array<{
        meta?: {
          regularMarketPrice?: number;
          chartPreviousClose?: number;
          previousClose?: number;
        };
      }>;
      error?: { description?: string } | null;
    };
  };

  const meta = chartData?.chart?.result?.[0]?.meta;
  const price = meta?.regularMarketPrice;
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) {
    const apiErr = chartData?.chart?.error?.description;
    return {
      itemResult: {
        id: holding.id,
        name: holding.name,
        ok: false,
        symbol,
        pricePaise: null,
        dayChangePct: null,
        message: apiErr ? `Quote unavailable (${apiErr})` : `No market price returned for ${symbol}.`,
      },
      update: null,
    };
  }

  const pricePaise = Math.round(price * 100);
  const prevClose = meta?.chartPreviousClose ?? meta?.previousClose;
  let dayChangePct: number | null = null;
  if (typeof prevClose === 'number' && Number.isFinite(prevClose) && prevClose > 0) {
    dayChangePct = Number((((price - prevClose) / prevClose) * 100).toFixed(2));
  }

  const hasQuantity = holding.quantity > 0;
  const currentValuePaise = hasQuantity
    ? Math.round(holding.quantity * pricePaise)
    : holding.currentValuePaise;

  const message = hasQuantity
    ? `Updated ${symbol} ₹${(pricePaise / 100).toFixed(2)}`
    : `Updated LTP (${symbol}); add shares to auto-revalue`;

  return {
    itemResult: {
      id: holding.id,
      name: holding.name,
      ok: true,
      symbol,
      pricePaise,
      dayChangePct,
      message,
    },
    update: {
      id: holding.id,
      symbol,
      currentPricePaise: pricePaise,
      currentValuePaise,
      dayChangePct,
      priceUpdatedAt: nowIso,
    },
  };
}

async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function runWorker(): Promise<void> {
    while (nextIndex < items.length) {
      const idx = nextIndex++;
      results[idx] = await worker(items[idx]);
    }
  }

  const workerCount = Math.min(limit, items.length);
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}

export async function refreshHoldingPrices(
  holdings: InvestmentHolding[]
): Promise<{
  result: PriceRefreshResult;
  updates: HoldingPriceUpdate[];
}> {
  if (holdings.length === 0) {
    return {
      result: {
        updatedCount: 0,
        failedCount: 0,
        skippedCount: 0,
        results: [],
      },
      updates: [],
    };
  }

  const nowIso = new Date().toISOString();

  const perHolding = await runWithConcurrency(holdings, CONCURRENCY_LIMIT, async (holding) => {
    try {
      if (holding.assetType === 'mutual_fund') {
        return await refreshMutualFundHolding(holding, nowIso);
      }
      return await refreshEquityHolding(holding, nowIso);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        itemResult: {
          id: holding.id,
          name: holding.name,
          ok: false,
          symbol: holding.symbol,
          pricePaise: null,
          dayChangePct: null,
          message: msg || 'Failed to refresh price.',
        },
        update: null,
      };
    }
  });

  const updates: HoldingPriceUpdate[] = [];
  const results: PriceRefreshItemResult[] = [];
  let updatedCount = 0;
  let failedCount = 0;

  for (const entry of perHolding) {
    results.push(entry.itemResult);
    if (entry.itemResult.ok && entry.update) {
      updatedCount++;
      updates.push(entry.update);
    } else {
      failedCount++;
    }
  }

  return {
    result: {
      updatedCount,
      failedCount,
      skippedCount: 0,
      results,
    },
    updates,
  };
}
