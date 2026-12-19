const TOKEN_STORAGE_KEY = 'nestcrm_node_api_token';

export function getApiBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1').replace(/\/+$/, '');
}

export function getApiToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setApiToken(token: string | null): void {
  if (typeof window === 'undefined') return;
  if (token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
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
  options: RequestInit & { auth?: boolean } = {},
): Promise<T> {
  const { auth = true, headers: extraHeaders, ...rest } = options;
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

  const res = await fetch(`${getApiBaseUrl()}${path.startsWith('/') ? path : `/${path}`}`, {
    ...rest,
    headers,
  });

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
