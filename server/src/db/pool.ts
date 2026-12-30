import pg from "pg";

export interface QueryResult<T> {
  rows: T[];
  rowCount: number | null;
}

export interface DbClient {
  query<T = Record<string, unknown>>(
    text: string,
    params?: unknown[]
  ): Promise<QueryResult<T>>;
}

export function createPool(connectionString: string): pg.Pool {
  return new pg.Pool({ connectionString });
}
