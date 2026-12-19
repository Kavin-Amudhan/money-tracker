import type {
  CreateHoldingInput,
  ImportHoldingsInput,
  InvestmentHolding,
  UpdateHoldingInput,
} from '../../../src/shared/types';
import { CashTrackDb } from '../database';
import {
  type InvestmentRow,
  assertNonNegativeIntegerPaise,
  genId,
  mapInvestment,
  normalizeHoldingCode,
  normalizeHoldingName,
  nowIso,
  validateAndNormalizeHoldingInput,
} from '../helpers';

export class InvestmentsRepo {
  constructor(private readonly db: CashTrackDb) {}

  listHoldings(): InvestmentHolding[] {
    const rows = this.db.all<InvestmentRow>(
      'SELECT * FROM investments ORDER BY current_value_paise DESC, name ASC',
    );
    return rows.map(mapInvestment);
  }

  getHoldingById(id: string): InvestmentHolding {
    const row = this.db.get<InvestmentRow>('SELECT * FROM investments WHERE id = ?', [id]);
    if (!row) {
      throw new Error(`Holding not found: ${id}`);
    }
    return mapInvestment(row);
  }

  insertHoldingRow(input: CreateHoldingInput, skipSave: boolean): InvestmentHolding {
    const norm = validateAndNormalizeHoldingInput(input);
    const id = genId('inv');
    const ts = nowIso();
    this.db.run(
      `INSERT INTO investments (
         id, name, asset_type, symbol, isin, quantity, avg_buy_price_paise, current_price_paise,
         invested_paise, current_value_paise, day_change_pct, price_updated_at, source, notes, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'groww', ?, ?, ?)`,
      [
        id,
        norm.name,
        norm.assetType,
        norm.symbol,
        norm.isin,
        norm.quantity,
        norm.avgBuyPricePaise,
        norm.currentPricePaise,
        norm.investedPaise,
        norm.currentValuePaise,
        norm.dayChangePct,
        norm.currentPricePaise > 0 ? ts : null,
        norm.notes,
        ts,
        ts,
      ],
      { skipSave },
    );
    return this.getHoldingById(id);
  }

  createHolding(input: CreateHoldingInput): InvestmentHolding {
    return this.insertHoldingRow(input, false);
  }

  updateHolding(input: UpdateHoldingInput): InvestmentHolding {
    const existing = this.getHoldingById(input.id);
    const merged: CreateHoldingInput = {
      name: input.name !== undefined ? input.name : existing.name,
      assetType: input.assetType ?? existing.assetType,
      symbol: input.symbol !== undefined ? input.symbol : existing.symbol,
      isin: input.isin !== undefined ? input.isin : existing.isin,
      quantity: input.quantity !== undefined ? input.quantity : existing.quantity,
      avgBuyPricePaise: input.avgBuyPricePaise !== undefined ? input.avgBuyPricePaise : existing.avgBuyPricePaise,
      currentPricePaise: input.currentPricePaise !== undefined ? input.currentPricePaise : existing.currentPricePaise,
      investedPaise: input.investedPaise !== undefined ? input.investedPaise : existing.investedPaise,
      currentValuePaise: input.currentValuePaise !== undefined ? input.currentValuePaise : existing.currentValuePaise,
      dayChangePct: input.dayChangePct !== undefined ? input.dayChangePct : existing.dayChangePct,
      notes: input.notes !== undefined ? input.notes : existing.notes,
    };
    const norm = validateAndNormalizeHoldingInput(merged);
    const updatedAt = nowIso();
    const priceUpdatedAt =
      input.currentPricePaise !== undefined && norm.currentPricePaise !== existing.currentPricePaise
        ? updatedAt
        : existing.priceUpdatedAt;

    this.db.run(
      `UPDATE investments
       SET name = ?, asset_type = ?, symbol = ?, isin = ?, quantity = ?,
           avg_buy_price_paise = ?, current_price_paise = ?, invested_paise = ?, current_value_paise = ?,
           day_change_pct = ?, price_updated_at = ?, notes = ?, updated_at = ?
       WHERE id = ?`,
      [
        norm.name,
        norm.assetType,
        norm.symbol,
        norm.isin,
        norm.quantity,
        norm.avgBuyPricePaise,
        norm.currentPricePaise,
        norm.investedPaise,
        norm.currentValuePaise,
        norm.dayChangePct,
        priceUpdatedAt,
        norm.notes,
        updatedAt,
        input.id,
      ],
    );

    return this.getHoldingById(input.id);
  }

  deleteHolding(id: string): void {
    this.db.run('DELETE FROM investments WHERE id = ?', [id]);
  }

  importHoldingsBatch(input: ImportHoldingsInput): InvestmentHolding[] {
    if (input.mode !== 'merge' && input.mode !== 'replace') {
      throw new Error(`Invalid import mode: ${String(input.mode)}`);
    }
    const normalizedItems = input.items.map((item) => validateAndNormalizeHoldingInput(item));

    this.db.transaction(() => {
      if (input.mode === 'replace') {
        this.db.run('DELETE FROM investments', [], { skipSave: true });
        for (const item of normalizedItems) {
          this.insertHoldingRow(item, true);
        }
        return;
      }

      const existingRows = this.db.all<InvestmentRow>('SELECT * FROM investments').map(mapInvestment);
      const byIsin = new Map<string, InvestmentHolding>();
      const bySymbol = new Map<string, InvestmentHolding>();
      const byName = new Map<string, InvestmentHolding>();

      const indexHolding = (h: InvestmentHolding) => {
        const isinKey = normalizeHoldingCode(h.isin);
        const symKey = normalizeHoldingCode(h.symbol);
        const nameKey = normalizeHoldingName(h.name);
        if (isinKey) byIsin.set(isinKey, h);
        if (symKey) bySymbol.set(symKey, h);
        byName.set(nameKey, h);
      };

      for (const h of existingRows) {
        indexHolding(h);
      }

      for (const item of normalizedItems) {
        const isinKey = normalizeHoldingCode(item.isin);
        const symKey = normalizeHoldingCode(item.symbol);
        const nameKey = normalizeHoldingName(item.name);

        const match =
          (isinKey ? byIsin.get(isinKey) : undefined) ??
          (symKey ? bySymbol.get(symKey) : undefined) ??
          byName.get(nameKey);

        if (match) {
          const ts = nowIso();
          const nextSymbol = item.symbol ?? match.symbol;
          const nextIsin = item.isin ?? match.isin;
          const nextNotes = item.notes ?? match.notes;
          this.db.run(
            `UPDATE investments
             SET name = ?, asset_type = ?, symbol = ?, isin = ?, quantity = ?,
                 avg_buy_price_paise = ?, current_price_paise = ?, invested_paise = ?, current_value_paise = ?,
                 day_change_pct = ?, price_updated_at = ?, notes = ?, updated_at = ?
             WHERE id = ?`,
            [
              item.name,
              item.assetType,
              nextSymbol,
              nextIsin,
              item.quantity,
              item.avgBuyPricePaise,
              item.currentPricePaise,
              item.investedPaise,
              item.currentValuePaise,
              item.dayChangePct ?? match.dayChangePct,
              item.currentPricePaise > 0 ? ts : match.priceUpdatedAt,
              nextNotes,
              ts,
              match.id,
            ],
            { skipSave: true },
          );
          const updated = this.getHoldingById(match.id);
          indexHolding(updated);
        } else {
          const inserted = this.insertHoldingRow(item, true);
          indexHolding(inserted);
        }
      }
    });

    return this.listHoldings();
  }

  applyHoldingPriceUpdates(
    updates: Array<{
      id: string;
      symbol: string | null;
      currentPricePaise: number;
      currentValuePaise: number;
      dayChangePct: number | null;
      priceUpdatedAt: string;
    }>,
  ): void {
    if (updates.length === 0) return;
    this.db.transaction(() => {
      const updatedAt = nowIso();
      for (const u of updates) {
        const pricePaise = assertNonNegativeIntegerPaise(u.currentPricePaise, 'Current price');
        const valuePaise = assertNonNegativeIntegerPaise(u.currentValuePaise, 'Current value');
        const dayChange =
          u.dayChangePct !== null && u.dayChangePct !== undefined && Number.isFinite(u.dayChangePct)
            ? u.dayChangePct
            : null;
        this.db.run(
          `UPDATE investments
           SET symbol = COALESCE(?, symbol),
               current_price_paise = ?,
               current_value_paise = ?,
               day_change_pct = ?,
               price_updated_at = ?,
               updated_at = ?
           WHERE id = ?`,
          [u.symbol, pricePaise, valuePaise, dayChange, u.priceUpdatedAt, updatedAt, u.id],
          { skipSave: true },
        );
      }
    });
  }
}
