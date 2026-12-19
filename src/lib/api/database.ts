import { apiRequest, getApiToken, getApiBaseUrl } from './client';
type Options = { count?: string; head?: boolean };
type DataError = { message: string; code?: string; details?: string };
// The server accepts only named CRM operations and applies the authenticated PostgreSQL role.
// Dynamic selections vary by operation. Consumers can specify the response with returns<T>().
// eslint-disable-next-line @typescript-eslint/no-explicit-any
class Query<T = any> {
  private args: Record<string, unknown> = {};
  private filters: unknown[] = [];
  private sorts: unknown[] = [];
  private signal?: AbortSignal;
  constructor(
    private resource: string,
    values?: unknown,
  ) {
    this.args.values = values;
  }
  select(columns = '*', options?: Options) {
    Object.assign(this.args, { columns, ...options });
    return this;
  }
  private where(op: string, key: string, value: unknown) {
    this.filters.push([op, key, value]);
    return this;
  }
  eq(k: string, v: unknown) {
    return this.where('eq', k, v);
  }
  lt(k: string, v: unknown) {
    return this.where('lt', k, v);
  }
  gt(k: string, v: unknown) {
    return this.where('gt', k, v);
  }
  gte(k: string, v: unknown) {
    return this.where('gte', k, v);
  }
  lte(k: string, v: unknown) {
    return this.where('lte', k, v);
  }
  is(k: string, v: unknown) {
    return this.where('is', k, v);
  }
  not(k: string, _op: string, v: unknown) {
    return this.where('not', k, v);
  }
  ilike(k: string, v: string) {
    return this.where('ilike', k, v);
  }
  or(expression: string) {
    this.args.any = expression;
    return this;
  }
  order(k: string, options?: { ascending?: boolean; nullsFirst?: boolean }) {
    this.sorts.push([k, options?.ascending !== false, !!options?.nullsFirst]);
    return this;
  }
  range(start: number, end: number) {
    this.args.offset = start;
    return this.limit(end - start + 1);
  }
  limit(limit: number) {
    this.args.limit = limit;
    return this;
  }
  abortSignal(signal: AbortSignal) {
    this.signal = signal;
    return this;
  }
  returns<R>() {
    return this as unknown as Query<R>;
  }
  single() {
    this.args.one = 'required';
    return this;
  }
  maybeSingle() {
    this.args.one = 'optional';
    return this;
  }
  insert(data: unknown) {
    Object.assign(this.args, { action: 'insert', data });
    return this;
  }
  update(data: unknown) {
    Object.assign(this.args, { action: 'update', data });
    return this;
  }
  upsert(data: unknown, _options?: unknown) {
    Object.assign(this.args, { action: 'upsert', data });
    return this;
  }
  delete() {
    this.args.action = 'delete';
    return this;
  }
  private async run(): Promise<{ data: T; count: number | null; error: DataError | null }> {
    try {
      return await apiRequest('/crm/' + this.resource, {
        method: 'POST',
        signal: this.signal,
        body: JSON.stringify({ ...this.args, filters: this.filters, sorts: this.sorts }),
        auth: this.resource !== 'open_share',
      });
    } catch (e) {
      return { data: null as T, count: null, error: e as DataError };
    }
  }
  then = <A = Awaited<ReturnType<Query<T>['run']>>, B = never>(
    ok?: ((v: Awaited<ReturnType<Query<T>['run']>>) => A | PromiseLike<A>) | null,
    bad?: ((e: unknown) => B | PromiseLike<B>) | null,
  ) => this.run().then(ok, bad);
}
const media = {
  async upload(
    path: string,
    file: Blob,
    options: { contentType: string; cacheControl: string; upsert: boolean },
  ) {
    try {
      await apiRequest('/files/' + path, {
        method: 'PUT',
        headers: { 'Content-Type': options.contentType },
        body: file,
      });
      return { error: null };
    } catch (error) {
      return { error };
    }
  },
  async remove(keys: string[]) {
    try {
      await apiRequest('/files/remove', { method: 'POST', body: JSON.stringify({ keys }) });
      return { error: null };
    } catch (e) {
      return { error: e as Error };
    }
  },
  async createSignedUrls(paths: string[], _ttl: number) {
    try {
      const { links } = await apiRequest<{ links: string[] }>('/files/links', {
        method: 'POST',
        body: JSON.stringify({ paths }),
      });
      return {
        data: links.map((link, i) => ({
          path: paths[i],
          signedUrl: link ? getApiBaseUrl() + link : '',
        })),
        error: null,
      };
    } catch (e) {
      return { error: e, data: null };
    }
  },
};
const client = {
  from: (name: string) => new Query(name),
  rpc: (name: string, args: unknown = {}) => new Query(name, args),
  storage: { from: (_bucket: string) => media },
  auth: {
    async getSession() {
      const token = getApiToken();
      if (!token) return { data: { session: null } };
      const { user } = await apiRequest<{ user: { id: string } }>('/auth/me');
      return { data: { session: { user } } };
    },
  },
};
export const createClient = () => client;
