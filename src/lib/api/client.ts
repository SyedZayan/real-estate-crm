const TOKEN_STORAGE_KEY = 'nestcrm_node_api_token';

export function workspace() {
  if (typeof window === 'undefined') return 'main';
  const external = location.pathname.startsWith('/share/') || location.pathname === '/portal';
  const code = external
    ? new URLSearchParams(location.search).get('w')
    : sessionStorage.getItem('nest-workspace');
  if (code === null) return 'main';
  return /^[a-z][a-z0-9-]{2,31}$/.test(code) ? code : '_invalid';
}
export function workspaceQuery() {
  const code = workspace();
  return code === 'main' ? '' : '?w=' + code;
}
function tokenKey() {
  return TOKEN_STORAGE_KEY + (workspace() === 'main' ? '' : ':' + workspace());
}
export function getApiBaseUrl(root = false): string {
  return (
    (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1').replace(/\/+$/, '') +
    (root || workspace() === 'main' ? '' : '/w/' + workspace())
  );
}

export function getApiToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(tokenKey());
}

export function setApiToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  if (token) {
    localStorage.setItem(tokenKey(), token);
  } else {
    localStorage.removeItem(tokenKey());
  }
}

export class ApiClientError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
    public readonly requestId?: string,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { root?: boolean; auth?: boolean } = {},
): Promise<T> {
  const { root = false, auth = true, headers: extraHeaders, ...rest } = options;
  const headers = new Headers(extraHeaders);

  if (!headers.has('Content-Type') && rest.body !== undefined) {
    headers.set('Content-Type', 'application/json');
  }
  const tokenUsed = auth ? getApiToken() : null;
  if (auth) {
    const token = getApiToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  const res = await fetch(
    `${getApiBaseUrl(root || path === '/companies')}${path.startsWith('/') ? path : `/${path}`}`,
    {
      ...rest,
      headers,
    },
  );

  const payload = await res.json().catch(() => null);
  if (!res.ok) {
    if (
      auth &&
      res.status === 401 &&
      typeof window !== 'undefined' &&
      getApiToken() === tokenUsed
    ) {
      setApiToken(null);
      if (location.pathname !== '/login') location.assign('/login');
    }
    throw new ApiClientError(
      res.status,
      payload?.error || `Request failed (${res.status})`,
      payload?.code,
      payload?.requestId,
    );
  }
  return payload as T;
}
