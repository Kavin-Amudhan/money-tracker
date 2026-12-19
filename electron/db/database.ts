import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import initSqlJs, { type Database, type SqlJsStatic, type SqlValue } from 'sql.js';
import { SCHEMA_SQL } from './schema';

export interface CashTrackDbOptions {
  dbPath: string | null;
}

let sqlJsPromise: Promise<SqlJsStatic> | null = null;

function resolveSqlWasmPath(): string {
  const candidates: string[] = [];

  if (typeof require === 'function') {
    try {
      return require.resolve('sql.js/dist/sql-wasm.wasm');
    } catch {
      // continue to fallbacks
    }
  }

  try {
    const anchor = typeof __filename === 'string' ? __filename : path.join(process.cwd(), 'package.json');
    const req = createRequire(anchor);
    return req.resolve('sql.js/dist/sql-wasm.wasm');
  } catch {
    // continue to path checks
  }

  if (typeof __dirname === 'string') {
    candidates.push(
      path.resolve(__dirname, '../node_modules/sql.js/dist/sql-wasm.wasm'),
      path.resolve(__dirname, '../../node_modules/sql.js/dist/sql-wasm.wasm'),
    );
  }

  candidates.push(
    path.resolve(process.cwd(), 'node_modules/sql.js/dist/sql-wasm.wasm'),
    path.resolve(process.cwd(), 'cashtrack/node_modules/sql.js/dist/sql-wasm.wasm'),
  );

  if (process.resourcesPath) {
    candidates.push(
      path.resolve(process.resourcesPath, 'app.asar.unpacked/node_modules/sql.js/dist/sql-wasm.wasm'),
      path.resolve(process.resourcesPath, 'app.asar/node_modules/sql.js/dist/sql-wasm.wasm'),
      path.resolve(process.resourcesPath, 'sql-wasm.wasm'),
    );
  }

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error('Could not locate sql.js/dist/sql-wasm.wasm');
}

async function getSqlJs(): Promise<SqlJsStatic> {
  if (!sqlJsPromise) {
    sqlJsPromise = (async () => {
      const wasmPath = resolveSqlWasmPath();
      const wasmBuf = fs.readFileSync(wasmPath);
      const wasmBinary = wasmBuf.buffer.slice(wasmBuf.byteOffset, wasmBuf.byteOffset + wasmBuf.byteLength);
      return initSqlJs({ wasmBinary });
    })();
  }
  return sqlJsPromise;
}

export class CashTrackDb {
  private readonly dbPath: string | null;
  private readonly db: Database;
  private txDepth = 0;

  private constructor(db: Database, dbPath: string | null) {
    this.db = db;
    this.dbPath = dbPath;
  }

  static async create(options: CashTrackDbOptions): Promise<CashTrackDb> {
    const SQL = await getSqlJs();
    let db: Database;

    if (options.dbPath) {
      const dir = path.dirname(options.dbPath);
      fs.mkdirSync(dir, { recursive: true });
      if (fs.existsSync(options.dbPath)) {
        const bytes = fs.readFileSync(options.dbPath);
        db = new SQL.Database(bytes);
      } else {
        db = new SQL.Database();
      }
    } else {
      db = new SQL.Database();
    }

    const instance = new CashTrackDb(db, options.dbPath);
    instance.db.run('PRAGMA foreign_keys = ON;');
    instance.db.exec(SCHEMA_SQL);
    if (options.dbPath && !fs.existsSync(options.dbPath)) {
      instance.save();
    }
    return instance;
  }

  getDbPath(): string | null {
    return this.dbPath;
  }

  getFileSizeBytes(): number {
    if (!this.dbPath || !fs.existsSync(this.dbPath)) {
      return 0;
    }
    return fs.statSync(this.dbPath).size;
  }

  all<T = Record<string, SqlValue>>(sql: string, params: SqlValue[] = []): T[] {
    const stmt = this.db.prepare(sql);
    try {
      if (params.length > 0) {
        stmt.bind(params);
      }
      const rows: T[] = [];
      while (stmt.step()) {
        rows.push(stmt.getAsObject() as T);
      }
      return rows;
    } finally {
      stmt.free();
    }
  }

  get<T = Record<string, SqlValue>>(sql: string, params: SqlValue[] = []): T | null {
    const stmt = this.db.prepare(sql);
    try {
      if (params.length > 0) {
        stmt.bind(params);
      }
      if (stmt.step()) {
        return stmt.getAsObject() as T;
      }
      return null;
    } finally {
      stmt.free();
    }
  }

  run(sql: string, params: SqlValue[] = [], opts?: { skipSave?: boolean }): void {
    const stmt = this.db.prepare(sql);
    try {
      if (params.length > 0) {
        stmt.bind(params);
      }
      stmt.step();
    } finally {
      stmt.free();
    }
    if (!opts?.skipSave && this.txDepth === 0) {
      this.save();
    }
  }

  exec(sql: string, opts?: { skipSave?: boolean }): void {
    this.db.exec(sql);
    if (!opts?.skipSave && this.txDepth === 0) {
      this.save();
    }
  }

  transaction<T>(fn: () => T): T {
    const isOuter = this.txDepth === 0;
    if (isOuter) {
      this.db.run('BEGIN IMMEDIATE;');
    }
    this.txDepth += 1;
    try {
      const result = fn();
      this.txDepth -= 1;
      if (isOuter) {
        this.db.run('COMMIT;');
        this.save();
      }
      return result;
    } catch (err) {
      this.txDepth -= 1;
      if (isOuter) {
        try {
          this.db.run('ROLLBACK;');
        } catch {
          // Ignore rollback failure if no transaction is active
        }
      }
      throw err;
    }
  }

  save(): void {
    if (!this.dbPath) {
      return;
    }
    const dir = path.dirname(this.dbPath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${this.dbPath}.tmp-${process.pid}-${Date.now()}`;
    const data = Buffer.from(this.db.export());
    fs.writeFileSync(tmpPath, data);

    const maxAttempts = 5;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      try {
        fs.renameSync(tmpPath, this.dbPath);
        return;
      } catch (err) {
        const code = (err as NodeJS.ErrnoException | undefined)?.code;
        const retryable = code === 'EPERM' || code === 'EBUSY' || code === 'EACCES';
        if (!retryable || attempt === maxAttempts) {
          // Final fallback on Windows if target file has a transient reader lock
          try {
            fs.copyFileSync(tmpPath, this.dbPath);
            return;
          } finally {
            try {
              if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
            } catch {
              // ignore cleanup error
            }
          }
        }
        // Brief synchronous pause (~5-20ms) before retrying renameSync
        const until = Date.now() + attempt * 5;
        while (Date.now() < until) {
          // busy-wait for a few ms on Windows transient AV lock
        }
      }
    }
  }

  close(): void {
    this.db.close();
  }
}
