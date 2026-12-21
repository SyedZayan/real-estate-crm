import { useLive } from '@/lib/live';
import { useEffect, useState } from 'react';
import { createClient } from '@/lib/api/database';

type DB = NonNullable<ReturnType<typeof createClient>>;
export function useRows<T>(
  key: string,
  load: (db: DB) => PromiseLike<{ data: T[] | null; error: unknown }>,
  delay = 0,
) {
  const live = useLive('operations');
  const [state, set] = useState<{ key: string; rows: T[] | null }>();
  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const db = createClient();
        if (!db) throw Error();
        const { data, error } = await load(db);
        if (active) set({ key, rows: error ? null : data });
      } catch {
        if (active) set({ key, rows: null });
      }
    }, delay);
    return () => {
      active = false;
      clearTimeout(timer);
    };
    // Every input to load is included in the caller's query key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, delay, live]);
  return state?.key === key ? state.rows : undefined;
}
export function local(date: Date) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
export const field =
  'w-full min-w-0 rounded-xl border bg-background px-3 py-2 text-sm text-foreground';
export const panel = 'min-w-0 rounded-2xl border bg-card p-4 shadow-xs sm:p-5';
export const searchText = (s: string) =>
  s
    .replace(/[^\p{L}\p{N} -]/gu, '')
    .trim()
    .slice(0, 60);
