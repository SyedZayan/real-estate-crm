import { AsyncLocalStorage } from 'node:async_hooks';
import type { Pool } from 'pg';
export const branchContext = new AsyncLocalStorage<{ pool: Pool; id: string; code: string }>();
export const branchId = () => branchContext.getStore()?.id ?? '';
export function branchPool() {
  const pool = branchContext.getStore()?.pool;
  if (!pool) throw Error('Missing workspace');
  return pool;
}
