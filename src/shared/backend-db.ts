export interface BackendDBConfig {
  bot: string;
  backendApiUrl: string;
  internalApiSecret: string;
  timeoutMs?: number;
}

interface SQLResponse<T = Record<string, unknown>> {
  success: boolean;
  results?: T[];
  row?: T | null;
  meta: {
    changes: number;
    last_row_id: number;
    rows_read: number;
    rows_returned: number;
  };
  error?: { message?: string };
}

class BackendPreparedStatement {
  readonly sql: string;
  readonly params: unknown[];
  private readonly cfg: BackendDBConfig;

  constructor(cfg: BackendDBConfig, sql: string, params: unknown[] = []) {
    this.cfg = cfg;
    this.sql = sql;
    this.params = params;
  }

  bind(...values: unknown[]): BackendPreparedStatement {
    return new BackendPreparedStatement(this.cfg, this.sql, values);
  }

  async all<T = Record<string, unknown>>(): Promise<{ results: T[]; success: boolean; meta: SQLResponse['meta'] }> {
    const res = await this.exec<T>('all');
    return { results: res.results ?? [], success: res.success, meta: res.meta };
  }

  async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
    const res = await this.exec<T>('first');
    const row = res.row ?? null;
    if (!row) return null;
    if (colName) {
      return ((row as Record<string, unknown>)[colName] ?? null) as T | null;
    }
    return row;
  }

  async run<T = Record<string, unknown>>(): Promise<{ results: T[]; success: boolean; meta: SQLResponse['meta'] }> {
    const res = await this.exec<T>('run');
    return { results: res.results ?? [], success: res.success, meta: res.meta };
  }

  async raw<T = unknown[]>(): Promise<T[]> {
    const res = await this.exec<Record<string, unknown>>('all');
    return (res.results ?? []).map((r) => Object.values(r) as unknown as T);
  }

  private async exec<T>(mode: 'all' | 'first' | 'run'): Promise<SQLResponse<T>> {
    const base = this.cfg.backendApiUrl.replace(/\/+$/, '');
    const resp = await fetch(`${base}/v1/demo-bots/${encodeURIComponent(this.cfg.bot)}/sql`, {
      method: 'POST',
      signal: AbortSignal.timeout(this.cfg.timeoutMs ?? 15_000),
      headers: {
        'content-type': 'application/json',
        'X-Internal-Secret': this.cfg.internalApiSecret,
      },
      body: JSON.stringify({ sql: this.sql, params: this.params, mode }),
    });
    const data = (await resp.json().catch(() => ({}))) as SQLResponse<T>;
    if (!resp.ok) {
      throw new Error(`Demo bot DB error (${this.cfg.bot}): ${data?.error?.message || `HTTP ${resp.status}`}`);
    }
    return data;
  }
}

function inferStatementMode(sql: string): 'all' | 'run' {
  const normalized = sql.replace(/^\s*(?:--[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*/, '').trim();
  if (/^(SELECT|WITH|PRAGMA|EXPLAIN)\b/i.test(normalized) || /\bRETURNING\b/i.test(normalized)) {
    return 'all';
  }
  return 'run';
}

/**
 * D1-compatible client backed by the Go API isolated per-bot SQLite databases.
 */
export function createBackendDB(cfg: BackendDBConfig) {
  const base = cfg.backendApiUrl.replace(/\/+$/, '');

  return {
    prepare(sql: string) {
      return new BackendPreparedStatement(cfg, sql);
    },

    async batch<T = Record<string, unknown>>(statements: BackendPreparedStatement[]) {
      const resp = await fetch(`${base}/v1/demo-bots/${encodeURIComponent(cfg.bot)}/batch`, {
        method: 'POST',
        signal: AbortSignal.timeout(cfg.timeoutMs ?? 20_000),
        headers: {
          'content-type': 'application/json',
          'X-Internal-Secret': cfg.internalApiSecret,
        },
        body: JSON.stringify({
          statements: statements.map((s) => ({
            sql: s.sql,
            params: s.params,
            mode: inferStatementMode(s.sql),
          })),
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        results?: SQLResponse<T>[];
        error?: { message?: string };
      };
      if (!resp.ok) {
        throw new Error(`Demo bot batch error (${cfg.bot}): ${data?.error?.message || `HTTP ${resp.status}`}`);
      }
      return (data.results ?? []).map((item) => ({
        ...item,
        results: Array.isArray(item.results) ? item.results : [],
      }));
    },

    async exec(sql: string) {
      const stmt = new BackendPreparedStatement(cfg, sql);
      return stmt.run();
    },
  };
}
