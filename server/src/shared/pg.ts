import { Pool, type PoolClient } from 'pg';
import { env } from '../config/env.js';

export function createPgPool(database?: string): Pool {
  if (!env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not configured.');
  }
  const url = new URL(env.DATABASE_URL);
  if (database) {
    url.pathname = '/' + database;
    url.searchParams.delete('database');
    url.searchParams.delete('dbname');
  }
  const pool = new Pool({
    connectionString: url.href,
    ssl: env.DATABASE_SSL ? { rejectUnauthorized: true } : undefined,
    max: database ? 3 : 12,
    statement_timeout: 60_000,
    idle_in_transaction_session_timeout: 30_000,
    application_name: 'nestcrm',
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });
  pool.on('error', (err) => console.error('Idle database connection lost', err.name));
  return pool;
}

export async function withTransaction<T>(
  pool: Pool,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function pingDatabase(pool: Pool): Promise<boolean> {
  try {
    await pool.query('SELECT 1');
    return true;
  } catch {
    return false;
  }
}
