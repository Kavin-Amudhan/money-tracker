import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AiRuntimeConfig, InvestmentHolding } from '../src/shared/types';
import { parseHoldingsOffline, parseHoldingsPaste, parseHoldingsScreenshots } from '../electron/investments/pasteParser';
import { refreshHoldingPrices } from '../electron/investments/priceService';
import * as windowsOcr from '../electron/investments/windowsOcr';

function makeConfig(overrides: Partial<AiRuntimeConfig> = {}): AiRuntimeConfig {
  return {
    provider: 'offline',
    geminiApiKey: '',
    geminiModel: 'gemini-2.5-flash',
    openAiBaseUrl: 'https://api.openai.com/v1',
    openAiApiKey: '',
    openAiModel: 'gpt-4o-mini',
    ollamaBaseUrl: 'http://127.0.0.1:11434',
    ollamaModel: 'llama3.2',
    ...overrides,
  };
}

function makeHolding(overrides: Partial<InvestmentHolding> = {}): InvestmentHolding {
  return {
    id: 'hold-1',
    name: 'Tata Motors',
    assetType: 'stock',
    symbol: null,
    isin: null,
    quantity: 10,
    avgBuyPricePaise: 72050,
    currentPricePaise: 84500,
    investedPaise: 720500,
    currentValuePaise: 845000,
    dayChangePct: null,
    priceUpdatedAt: null,
    source: 'groww',
    notes: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('Groww pasteParser (offline)', () => {
  it('Format A: parses Groww web stocks multi-line card paste', () => {
    const paste = [
      'Tata Motors',
      '10 shares · Avg. ₹720.50',
      '₹8,450.00',
      '+₹1,245.00 (+17.28%)',
      'HDFC Bank',
      '5 shares • Avg ₹1,500.00',
      '₹8,200.00',
      '+₹700.00 (+9.33%)',
    ].join('\n');

    const items = parseHoldingsOffline(paste);
    expect(items).toHaveLength(2);

    expect(items[0]).toMatchObject({
      name: 'Tata Motors',
      assetType: 'stock',
      symbol: 'TATAMOTORS.NS',
      quantity: 10,
      avgBuyPricePaise: 72050,
      currentPricePaise: 84500,
      investedPaise: 720500,
      currentValuePaise: 845000,
    });

    expect(items[1]).toMatchObject({
      name: 'HDFC Bank',
      assetType: 'stock',
      symbol: 'HDFCBANK.NS',
      quantity: 5,
      avgBuyPricePaise: 150000,
      currentPricePaise: 164000,
      investedPaise: 750000,
      currentValuePaise: 820000,
    });
  });

  it('Format B: parses Groww web mutual funds paste (single-line & multi-line + units/NAV)', () => {
    const paste = [
      'Parag Parikh Flexi Cap Fund Direct Growth',
      'Invested ₹25,000  Current ₹31,420  +₹6,420 (+25.68%)',
      'Quant Small Cap Fund Direct Plan Growth',
      'Invested',
      '₹15,000',
      'Current',
      '₹19,500',
      'Returns',
      '+₹4,500 (+30.00%)',
      'Axis Bluechip Fund Direct Growth',
      'Units 285.42 · NAV ₹85.40',
    ].join('\n');

    const items = parseHoldingsOffline(paste);
    expect(items).toHaveLength(3);

    expect(items[0]).toMatchObject({
      name: 'Parag Parikh Flexi Cap Fund Direct Growth',
      assetType: 'mutual_fund',
      quantity: 0,
      investedPaise: 2500000,
      currentValuePaise: 3142000,
    });

    expect(items[1]).toMatchObject({
      name: 'Quant Small Cap Fund Direct Plan Growth',
      assetType: 'mutual_fund',
      investedPaise: 1500000,
      currentValuePaise: 1950000,
    });

    expect(items[2]).toMatchObject({
      name: 'Axis Bluechip Fund Direct Growth',
      assetType: 'mutual_fund',
      quantity: 285.42,
      currentPricePaise: 8540,
      currentValuePaise: Math.round(285.42 * 8540),
    });
  });

  it('Format C: parses CSV/TSV with Groww metadata preamble and computes missing math', () => {
    const csv = [
      'Client Name,Kavin Amudhan',
      'Holdings Statement as on 15 Dec 2026',
      '',
      'Stock Name,ISIN,Quantity,Average buy price,Buy value,Closing price,Closing value',
      '"Tata Motors Ltd",INE155A01022,10,720.50,,845.00,',
      '"Nippon India ETF Nifty 50 BeES",INF204KB14I2,50,245.00,12250.00,268.00,13400.00',
      'Total,,,,19455.00,,21850.00',
    ].join('\n');

    const items = parseHoldingsOffline(csv);
    expect(items).toHaveLength(2);

    expect(items[0]).toMatchObject({
      name: 'Tata Motors Ltd',
      assetType: 'stock',
      isin: 'INE155A01022',
      quantity: 10,
      avgBuyPricePaise: 72050,
      investedPaise: 720500,
      currentPricePaise: 84500,
      currentValuePaise: 845000,
    });

    expect(items[1]).toMatchObject({
      name: 'Nippon India ETF Nifty 50 BeES',
      assetType: 'etf',
      symbol: 'NIFTYBEES.NS',
      isin: 'INF204KB14I2',
      quantity: 50,
      avgBuyPricePaise: 24500,
      investedPaise: 1225000,
      currentPricePaise: 26800,
      currentValuePaise: 1340000,
    });

    const tsv = [
      'Scheme Name\tUnits\tInvested\tCurrent Value',
      'Parag Parikh Flexi Cap Fund Direct Growth\t100.5\t25000\t31420',
    ].join('\n');
    const tsvItems = parseHoldingsOffline(tsv);
    expect(tsvItems).toHaveLength(1);
    expect(tsvItems[0]).toMatchObject({
      assetType: 'mutual_fund',
      quantity: 100.5,
      investedPaise: 2500000,
      currentValuePaise: 3142000,
      avgBuyPricePaise: Math.round(2500000 / 100.5),
      currentPricePaise: Math.round(3142000 / 100.5),
    });
  });

  it('Format D: parses freeform single-line shorthand across stock, MF, and ETF', () => {
    const paste = [
      '10 TATAMOTORS avg 720 ltp 845',
      'Parag Parikh Flexi Cap Direct Growth invested 25000 current 31420',
      '50 NIFTYBEES @ 245 current 268',
    ].join('\n');

    const items = parseHoldingsOffline(paste);
    expect(items).toHaveLength(3);

    expect(items[0]).toMatchObject({
      name: 'TATAMOTORS',
      assetType: 'stock',
      symbol: 'TATAMOTORS.NS',
      quantity: 10,
      avgBuyPricePaise: 72000,
      currentPricePaise: 84500,
      investedPaise: 720000,
      currentValuePaise: 845000,
    });

    expect(items[1]).toMatchObject({
      name: 'Parag Parikh Flexi Cap Direct Growth',
      assetType: 'mutual_fund',
      investedPaise: 2500000,
      currentValuePaise: 3142000,
    });

    expect(items[2]).toMatchObject({
      name: 'NIFTYBEES',
      assetType: 'etf',
      symbol: 'NIFTYBEES.NS',
      quantity: 50,
      avgBuyPricePaise: 24500,
      currentPricePaise: 26800,
      investedPaise: 1225000,
      currentValuePaise: 1340000,
    });
  });

  it('parses Groww desktop screenshot OCR text (HDFC Life + HCL Technologies) and skips summary headers', () => {
    const ocrText = [
      'HOLDINGS (2)',
      '₹61,041',
      'Current value',
      'Invested value ₹55,580',
      '1D returns +₹474 (+0.78%)',
      'Total returns +₹5,461 (+9.83%)',
      'Company Market price Returns Current (Invested)',
      'HDFC Life Insurance',
      '50 shares • Avg. ₹600.00',
      '₹609.30',
      '+7.10 (1.18%)',
      '+₹465.00',
      '1.55%',
      '₹30,465.00',
      '₹30,000.00',
      'HCL Technologies',
      '20 shares • Avg. ₹1,279.00',
      '₹1,528.80',
      '+7.80 (0.51%)',
      '+₹4,996.00',
      '19.52%',
      '₹30,576.00',
      '₹25,580.00',
    ].join('\n');

    const items = parseHoldingsOffline(ocrText);
    expect(items).toHaveLength(2);

    expect(items[0]).toMatchObject({
      name: 'HDFC Life Insurance',
      assetType: 'stock',
      symbol: 'HDFCLIFE.NS',
      quantity: 50,
      avgBuyPricePaise: 60000,
      currentPricePaise: 60930,
      currentValuePaise: 3046500,
      investedPaise: 3000000,
      dayChangePct: 1.18,
    });

    expect(items[1]).toMatchObject({
      name: 'HCL Technologies',
      assetType: 'stock',
      symbol: 'HCLTECH.NS',
      quantity: 20,
      avgBuyPricePaise: 127900,
      currentPricePaise: 152880,
      currentValuePaise: 3057600,
      investedPaise: 2558000,
      dayChangePct: 0.51,
    });
  });

  it('parses real Windows OCR columnar output with *->₹ artifacts and summary noise', () => {
    const realOcrText = [
      'HOLDINGS (2)',
      'Invested value',
      'Company',
      'HDFC Life Insurance',
      '50 shares \u0007 Avg. *600.00',
      'HCL Technologies',
      '20 shares \u0007 Avg.',
      'ID returns',
      '+*511.oo (0.84%)',
      'Analyse',
      'Total returns',
      '(9.83%)',
      'Current (Invested)',
      'Market price (10%)',
      '*609.30',
      '+7.10 (1.18%)',
      '+7.80 (0.51%)',
      'Returns (%)',
      '1.55%',
      '19.53%',
    ].join('\n');

    const items = parseHoldingsOffline(realOcrText);
    expect(items).toHaveLength(2);

    expect(items[0]).toMatchObject({
      name: 'HDFC Life Insurance',
      assetType: 'stock',
      symbol: 'HDFCLIFE.NS',
      quantity: 50,
      avgBuyPricePaise: 60000,
      investedPaise: 3000000,
      currentPricePaise: 60930,
      currentValuePaise: 3046500,
      dayChangePct: 1.18,
    });

    expect(items[1]).toMatchObject({
      name: 'HCL Technologies',
      assetType: 'stock',
      symbol: 'HCLTECH.NS',
      quantity: 20,
      dayChangePct: 0.51,
    });
  });

  it('parses row-reconstructed 2x-upscaled Windows OCR output from Groww screenshot', () => {
    const rowReconstructedOcr = [
      'HOLDINGS (2)',
      'Analyse',
      'Invested value  ID returns  Total returns',
      '+*511.oo (0.84%)  (9.83%)',
      'Market price (ID%)',
      'Company  Returns (%)  Current (Invested)',
      'HDFC Life Insurance  *609.30  +*465.00',
      '50 shares    Avg. *600.00  +7.10 (1.18%)  1.55%',
      'HCL Technologies',
      '20 shares    Avg.  +7.80 (0.51%)  19.53%',
    ].join('\n');

    const items = parseHoldingsOffline(rowReconstructedOcr);
    expect(items).toHaveLength(2);

    expect(items[0]).toMatchObject({
      name: 'HDFC Life Insurance',
      assetType: 'stock',
      symbol: 'HDFCLIFE.NS',
      quantity: 50,
      avgBuyPricePaise: 60000,
      investedPaise: 3000000,
      currentPricePaise: 60930,
      currentValuePaise: 3046500,
      dayChangePct: 1.18,
    });

    expect(items[1]).toMatchObject({
      name: 'HCL Technologies',
      assetType: 'stock',
      symbol: 'HCLTECH.NS',
      quantity: 20,
      dayChangePct: 0.51,
    });
  });
});

describe('Groww pasteParser (AI + fallback) & priceService', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('parses AI Gemini paste response (ignoring thinking parts) and falls back cleanly on error', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  { thought: true, text: 'Let me inspect the paste...' },
                  {
                    text: JSON.stringify({
                      items: [
                        {
                          name: 'Infosys',
                          assetType: 'stock',
                          symbol: 'INFY',
                          isin: 'INE009A01021',
                          quantity: 4,
                          avgBuyPriceRupees: 1450,
                          currentPriceRupees: 1600,
                          investedRupees: 0,
                          currentValueRupees: 0,
                          confidence: 'high',
                          rawSnippet: '4 INFY avg 1450 ltp 1600',
                        },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    ) as unknown as typeof fetch;

    const aiRes = await parseHoldingsPaste({
      text: '4 INFY avg 1450 ltp 1600',
      config: makeConfig({ provider: 'gemini', geminiApiKey: 'test-key' }),
    });
    expect(aiRes.usedFallback).toBe(false);
    expect(aiRes.providerUsed).toBe('gemini');
    expect(aiRes.items[0]).toMatchObject({
      name: 'Infosys',
      symbol: 'INFY.NS',
      quantity: 4,
      investedPaise: 580000,
      currentValuePaise: 640000,
    });

    // Missing API key -> graceful offline fallback
    const fallbackRes = await parseHoldingsPaste({
      text: '10 TATAMOTORS avg 720 ltp 845',
      config: makeConfig({ provider: 'gemini', geminiApiKey: '' }),
    });
    expect(fallbackRes.usedFallback).toBe(true);
    expect(fallbackRes.providerUsed).toBe('offline');
    expect(fallbackRes.warning).toMatch(/Gemini API key is missing/i);
    expect(fallbackRes.items).toHaveLength(1);
    expect(fallbackRes.items[0].symbol).toBe('TATAMOTORS.NS');
  });

  it('refreshes MF NAV via api.mfapi.in preferring Direct Growth + computes dayChangePct', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('api.mfapi.in/mf/search')) {
        return new Response(
          JSON.stringify([
            { schemeCode: 122640, schemeName: 'Parag Parikh Flexi Cap Fund - Regular Plan - Growth' },
            { schemeCode: 122639, schemeName: 'Parag Parikh Flexi Cap Fund - Direct Plan - Growth' },
            { schemeCode: 122641, schemeName: 'Parag Parikh Flexi Cap Fund - Direct Plan - IDCW' },
          ]),
          { status: 200 }
        );
      }
      if (url.endsWith('/mf/122639')) {
        return new Response(
          JSON.stringify({
            data: [
              { date: '15-12-2026', nav: '88.5000' },
              { date: '14-12-2026', nav: '87.5000' },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response('Not found', { status: 404 });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const holdingWithUnits = makeHolding({
      id: 'mf-1',
      name: 'Parag Parikh Flexi Cap Fund Direct Growth',
      assetType: 'mutual_fund',
      symbol: null,
      quantity: 100,
      avgBuyPricePaise: 7000,
      currentPricePaise: 8500,
      investedPaise: 700000,
      currentValuePaise: 850000,
    });

    const holdingWithoutUnits = makeHolding({
      id: 'mf-2',
      name: 'Parag Parikh Flexi Cap Fund Direct Growth',
      assetType: 'mutual_fund',
      symbol: '122639',
      quantity: 0,
      avgBuyPricePaise: 0,
      currentPricePaise: 0,
      investedPaise: 2500000,
      currentValuePaise: 3142000,
    });

    const { result, updates } = await refreshHoldingPrices([holdingWithUnits, holdingWithoutUnits]);
    expect(result.updatedCount).toBe(2);
    expect(result.failedCount).toBe(0);
    expect(updates).toHaveLength(2);

    expect(updates[0]).toMatchObject({
      id: 'mf-1',
      symbol: '122639',
      currentPricePaise: 8850,
      currentValuePaise: 885000,
      dayChangePct: 1.14,
    });

    expect(updates[1]).toMatchObject({
      id: 'mf-2',
      symbol: '122639',
      currentPricePaise: 8850,
      currentValuePaise: 3142000,
    });
    expect(result.results[1].message).toContain('Updated NAV; add units to auto-revalue');
  });

  it('refreshes NSE stocks/ETFs via Yahoo chart + search fallback and handles partial failures', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/v8/finance/chart/TATAMOTORS.NS')) {
        return new Response(
          JSON.stringify({
            chart: {
              result: [
                {
                  meta: {
                    regularMarketPrice: 860.25,
                    chartPreviousClose: 840.0,
                  },
                },
              ],
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes('/v1/finance/search?q=kpit')) {
        return new Response(
          JSON.stringify({
            quotes: [
              { symbol: 'KPITTECH.BO', exchange: 'BSE' },
              { symbol: 'KPITTECH.NS', exchange: 'NSI' },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.includes('/v8/finance/chart/KPITTECH.NS')) {
        return new Response(
          JSON.stringify({
            chart: {
              result: [
                {
                  meta: {
                    regularMarketPrice: 1450.0,
                    chartPreviousClose: 1400.0,
                  },
                },
              ],
            },
          }),
          { status: 200 }
        );
      }
      if (url.includes('/v1/finance/search?q=unknown%20company')) {
        return new Response(JSON.stringify({ quotes: [] }), { status: 200 });
      }
      return new Response('Server error', { status: 500 });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { result, updates } = await refreshHoldingPrices([
      makeHolding({
        id: 'eq-1',
        name: 'Tata Motors',
        assetType: 'stock',
        symbol: 'TATAMOTORS',
        quantity: 10,
      }),
      makeHolding({
        id: 'eq-2',
        name: 'KPIT Technologies Ltd',
        assetType: 'stock',
        symbol: null,
        quantity: 5,
      }),
      makeHolding({
        id: 'eq-3',
        name: 'Unknown Company',
        assetType: 'stock',
        symbol: null,
        quantity: 2,
      }),
    ]);

    expect(result.updatedCount).toBe(2);
    expect(result.failedCount).toBe(1);
    expect(updates).toHaveLength(2);

    expect(updates[0]).toMatchObject({
      id: 'eq-1',
      symbol: 'TATAMOTORS.NS',
      currentPricePaise: 86025,
      currentValuePaise: 860250,
      dayChangePct: 2.41,
    });
    expect(updates[1]).toMatchObject({
      id: 'eq-2',
      symbol: 'KPITTECH.NS',
      currentPricePaise: 145000,
      currentValuePaise: 725000,
      dayChangePct: 3.57,
    });

    expect(result.results[2]).toMatchObject({
      id: 'eq-3',
      ok: false,
    });
  });

  it('resolves HDFC Life Insurance and HCL Technologies via curated NSE ticker dictionary', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/v8/finance/chart/HDFCLIFE.NS')) {
        return new Response(
          JSON.stringify({
            chart: { result: [{ meta: { regularMarketPrice: 609.3, chartPreviousClose: 602.2 } }] },
          }),
          { status: 200 }
        );
      }
      if (url.includes('/v8/finance/chart/HCLTECH.NS')) {
        return new Response(
          JSON.stringify({
            chart: { result: [{ meta: { regularMarketPrice: 1528.8, chartPreviousClose: 1521.0 } }] },
          }),
          { status: 200 }
        );
      }
      return new Response('Not found', { status: 404 });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { result, updates } = await refreshHoldingPrices([
      makeHolding({
        id: 'h-hdfc-life',
        name: 'HDFC Life Insurance',
        assetType: 'stock',
        symbol: null,
        quantity: 50,
      }),
      makeHolding({
        id: 'h-hcl',
        name: 'HCL Technologies',
        assetType: 'stock',
        symbol: null,
        quantity: 20,
      }),
    ]);

    expect(result.updatedCount).toBe(2);
    expect(updates[0]).toMatchObject({
      id: 'h-hdfc-life',
      symbol: 'HDFCLIFE.NS',
      currentPricePaise: 60930,
      currentValuePaise: 3046500,
      dayChangePct: 1.18,
    });
    expect(updates[1]).toMatchObject({
      id: 'h-hcl',
      symbol: 'HCLTECH.NS',
      currentPricePaise: 152880,
      currentValuePaise: 3057600,
      dayChangePct: 0.51,
    });
  });
});

describe('Groww screenshot Vision AI + Windows OCR fallback', () => {
  const originalFetch = globalThis.fetch;
  const SAMPLE_IMAGE = {
    dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    mimeType: 'image/png',
    name: 'groww.png',
  };

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('extracts Groww holdings via Gemini Vision (inlineData + dayChangePct + thinkingConfig)', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  { thought: true, text: 'Inspecting Groww holdings screenshot...' },
                  {
                    text: JSON.stringify({
                      items: [
                        {
                          name: 'HDFC Life Insurance',
                          assetType: 'stock',
                          symbol: 'HDFCLIFE.NS',
                          isin: null,
                          quantity: 50,
                          avgBuyPriceRupees: 600,
                          currentPriceRupees: 609.3,
                          investedRupees: 30000,
                          currentValueRupees: 30465,
                          dayChangePct: 1.18,
                          confidence: 'high',
                          rawSnippet: 'HDFC Life Insurance 50 shares Avg ₹600.00',
                        },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const res = await parseHoldingsScreenshots({
      images: [SAMPLE_IMAGE],
      config: makeConfig({
        provider: 'gemini',
        geminiApiKey: 'test-key',
        geminiModel: 'gemini-2.5-flash',
      }),
    });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    const body = JSON.parse(init.body as string);
    expect(body.generationConfig.thinkingConfig).toEqual({ thinkingBudget: 0 });
    expect(body.contents[0].parts[1]).toEqual({
      inlineData: {
        mimeType: 'image/png',
        data: SAMPLE_IMAGE.dataUrl.split(',')[1],
      },
    });

    expect(res.usedFallback).toBe(false);
    expect(res.providerUsed).toBe('gemini');
    expect(res.items).toHaveLength(1);
    expect(res.items[0]).toMatchObject({
      name: 'HDFC Life Insurance',
      symbol: 'HDFCLIFE.NS',
      quantity: 50,
      avgBuyPricePaise: 60000,
      currentPricePaise: 60930,
      investedPaise: 3000000,
      currentValuePaise: 3046500,
      dayChangePct: 1.18,
    });
  });

  it('extracts Groww holdings via OpenAI Vision (image_url) and Ollama Vision (images)', async () => {
    const openaiFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  items: [
                    {
                      name: 'HCL Technologies',
                      assetType: 'stock',
                      symbol: 'HCLTECH.NS',
                      isin: null,
                      quantity: 20,
                      avgBuyPriceRupees: 1279,
                      currentPriceRupees: 1528.8,
                      investedRupees: 25580,
                      currentValueRupees: 30576,
                      dayChangePct: 0.51,
                      confidence: 'high',
                      rawSnippet: 'HCL Technologies',
                    },
                  ],
                }),
              },
            },
          ],
        }),
        { status: 200 }
      )
    );
    globalThis.fetch = openaiFetch as unknown as typeof fetch;

    const openaiRes = await parseHoldingsScreenshots({
      images: [SAMPLE_IMAGE],
      config: makeConfig({ provider: 'openai_compat', openAiApiKey: 'sk-test' }),
    });
    const [, openAiInit] = openaiFetch.mock.calls[0] as [string, RequestInit];
    const openAiBody = JSON.parse(openAiInit.body as string);
    expect(openAiBody.messages[0].content[1]).toEqual({
      type: 'image_url',
      image_url: { url: SAMPLE_IMAGE.dataUrl },
    });
    expect(openaiRes.usedFallback).toBe(false);
    expect(openaiRes.items[0]).toMatchObject({
      symbol: 'HCLTECH.NS',
      dayChangePct: 0.51,
    });

    const ollamaFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          message: {
            content: JSON.stringify({
              items: [
                {
                  name: 'Tata Motors',
                  assetType: 'stock',
                  symbol: 'TATAMOTORS.NS',
                  quantity: 10,
                  avgBuyPriceRupees: 720,
                  currentPriceRupees: 845,
                  investedRupees: 7200,
                  currentValueRupees: 8450,
                  dayChangePct: -0.45,
                  confidence: 'high',
                  rawSnippet: 'Tata Motors',
                },
              ],
            }),
          },
        }),
        { status: 200 }
      )
    );
    globalThis.fetch = ollamaFetch as unknown as typeof fetch;

    const ollamaRes = await parseHoldingsScreenshots({
      images: [SAMPLE_IMAGE],
      config: makeConfig({ provider: 'ollama', ollamaModel: 'llama3.2-vision' }),
    });
    const [, ollamaInit] = ollamaFetch.mock.calls[0] as [string, RequestInit];
    const ollamaBody = JSON.parse(ollamaInit.body as string);
    expect(ollamaBody.messages[0].images).toEqual([SAMPLE_IMAGE.dataUrl.split(',')[1]]);
    expect(ollamaRes.usedFallback).toBe(false);
    expect(ollamaRes.items[0]).toMatchObject({
      symbol: 'TATAMOTORS.NS',
      dayChangePct: -0.45,
    });
  });

  it('falls back to Windows OCR when offline/no key, and gives clear guidance when OCR yields nothing', async () => {
    vi.spyOn(windowsOcr, 'extractTextFromImageWindowsOcr').mockResolvedValueOnce(
      [
        'HOLDINGS (1)',
        'HDFC Life Insurance',
        '50 shares • Avg. ₹600.00',
        '₹609.30',
        '+7.10 (1.18%)',
        '₹30,465.00',
        '₹30,000.00',
      ].join('\n')
    );

    const ocrRes = await parseHoldingsScreenshots({
      images: [SAMPLE_IMAGE],
      config: makeConfig({ provider: 'offline' }),
    });
    expect(ocrRes.usedFallback).toBe(true);
    expect(ocrRes.providerUsed).toBe('offline');
    expect(ocrRes.warning).toContain('Scanned offline via Windows OCR');
    expect(ocrRes.items).toHaveLength(1);
    expect(ocrRes.items[0]).toMatchObject({
      name: 'HDFC Life Insurance',
      symbol: 'HDFCLIFE.NS',
      quantity: 50,
      dayChangePct: 1.18,
    });

    vi.spyOn(windowsOcr, 'extractTextFromImageWindowsOcr').mockResolvedValueOnce(null);
    const noOcrRes = await parseHoldingsScreenshots({
      images: [SAMPLE_IMAGE],
      config: makeConfig({ provider: 'gemini', geminiApiKey: '' }),
    });
    expect(noOcrRes.usedFallback).toBe(true);
    expect(noOcrRes.providerUsed).toBe('offline');
    expect(noOcrRes.items).toEqual([]);
    expect(noOcrRes.warning).toMatch(/Gemini API key is missing/i);
    expect(noOcrRes.warning).toMatch(/Add a free Gemini API key in Settings/i);
  });
});
